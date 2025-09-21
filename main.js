import net from "net";
import Database from "better-sqlite3";
import chalk from "chalk";
import logger from "./cli/logger.js";



const db = new Database('chat.db');

db.prepare(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE
  )
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE,
    password TEXT
  )
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    room_id INTEGER,
    message TEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(room_id) REFERENCES rooms(id)
  )
`).run();

// ================== SERVER ==================
const clients = new Map(); 
const roomRoot = new Map();
const bannedUsers = new Map();

const server = net.createServer((socket) => {
  let clientName = null;
  let clientId = null;
  let roomId = null;

  function centerText(text) {
    const width = process.stdout.columns || 80;
    const leftPadding = Math.floor((width - text.length) / 2);
    return " ".repeat(Math.max(leftPadding, 0)) + text;
  }

  socket.write(chalk.cyan(centerText("Welcome to TCP Local Chat Server!\n")));
  socket.write(chalk.yellow("Enter your name: "));

  socket.on('data', (data) => {
    const message = data.toString().trim();
    const clientData = clients.get(clientName);

    // =================== BAN CHECK ===================
    if (clientData?.roomId && bannedUsers.has(clientData.roomId) && bannedUsers.get(clientData.roomId).has(clientName)) {
      socket.write(
        chalk.red("You are banned from this room.\n") +
        chalk.yellow("Type 'create' to create a room or 'join' to join an existing room: ")
      );
      clientData.roomId = null;
      clientData.nextAction = null;
      return;
    }

    // =================== NAME ASSIGNMENT ===================
    if (!clientName) {
      const user = db.prepare('SELECT * FROM users WHERE name = ?').get(message);
      if (user || clients.has(message)) {
        socket.write(chalk.red('Name already taken, try another: '));
        return;
      }
      const result = db.prepare('INSERT INTO users (name) VALUES (?)').run(message);
      clientId = result.lastInsertRowid;
      clientName = message;
      clients.set(clientName, { socket, roomId: null, nextAction: null, isRoot: false });

      socket.write(chalk.green(centerText(`Hello ${clientName}!`)) + "\n");

      const rooms = db.prepare('SELECT name FROM rooms').all();
      if (rooms.length > 0) {
        socket.write(chalk.blue(`Existing rooms: ${rooms.map(r => r.name).join(', ')}\n`));
        socket.write(chalk.yellow("Type 'join' to join a room or 'create' to create a new room: "));
      } else {
        socket.write(chalk.yellow("No rooms exist. Type 'create' to create a new room: "));
      }
      return;
    }

    // =================== ROOM CREATION / JOINING ===================
    if (!roomId) {
      if (message.toLowerCase() === 'create') {
        clientData.nextAction = 'create_room_name';
        socket.write(chalk.yellow("Enter room name: "));
        return;
      }
      if (message.toLowerCase() === 'join') {
        clientData.nextAction = 'join_room_name';
        socket.write(chalk.yellow("Enter room name to join (you will need the password): "));
        return;
      }

      if (clientData.nextAction === 'create_room_name') {
        clientData.roomName = message;
        clientData.nextAction = 'create_room_password';
        socket.write(chalk.yellow("Set room password: "));
        return;
      }
      if (clientData.nextAction === 'create_room_password') {
        const room = db.prepare('INSERT INTO rooms (name, password) VALUES (?, ?)').run(clientData.roomName, message);
        roomId = room.lastInsertRowid;
        clientData.roomId = roomId;
        clientData.nextAction = null;

        clientData.isRoot = true;
        roomRoot.set(roomId, clientName);

        const userCount = countUsersInRoom(roomId);
        socket.write(chalk.green(centerText(`Room '${clientData.roomName}' created! You are the root user.`)) + "\n");
        socket.write(chalk.blue(centerText(`Room Name: ${clientData.roomName} | Users in room: ${userCount}\n`)));

        broadcastRoom(chalk.green(`${clientName} joined the room!\n`), roomId, clientName);
        return;
      }

      if (clientData.nextAction === 'join_room_name') {
        const room = db.prepare('SELECT * FROM rooms WHERE name = ?').get(message);
        if (!room) {
          socket.write(chalk.red("Room not found. Try again: "));
          return;
        }
        clientData.roomTemp = room;
        clientData.nextAction = 'join_room_password';
        socket.write(chalk.yellow("Enter room password: "));
        return;
      }
      if (clientData.nextAction === 'join_room_password') {
        const room = clientData.roomTemp;
        if (room.password !== message) {
          socket.write(chalk.red("Incorrect password. Try again: "));
          return;
        }
        roomId = room.id;
        clientData.roomId = roomId;
        clientData.nextAction = null;

        if (!roomRoot.has(roomId)) {
          clientData.isRoot = true;
          roomRoot.set(roomId, clientName);
        }

        const userCount = countUsersInRoom(roomId);
        socket.write(chalk.green(centerText(`Welcome to room '${room.name}', ${clientName}!`)) + "\n");
        if (clientData.isRoot) socket.write(chalk.magenta(centerText("You are the root user! You can ban/kick users.\n")));
        socket.write(chalk.blue(centerText(`Room Name: ${room.name} | Users in room: ${userCount}\n`)));

        broadcastRoom(chalk.green(`${clientName} joined the room!\n`), roomId, clientName);
        return;
      }
      return;
    }

    // =================== COMMANDS ===================
    if (message === '/active') {
      const activeUsers = [...clients.entries()]
        .filter(([_, c]) => c.roomId === roomId)
        .map(([name, _]) => name)
        .join(', ');
      socket.write(chalk.cyan(`Active users in this room: ${activeUsers}\n`));
      return;
    }

    // =================== SAVE & BROADCAST ===================
    db.prepare('INSERT INTO messages (user_id, room_id, message) VALUES (?, ?, ?)').run(clientId, roomId, message);
    broadcastRoom(chalk.white(`${clientName}: ${message}\n`), roomId, clientName);
  });

  // =================== DISCONNECT ===================
  socket.on('end', () => {
    if (!clientName) return;
    const clientData = clients.get(clientName);

    clients.delete(clientName);

    if (roomId) {
      if (clientData.isRoot) {
        // Destroy room if root leaves
        broadcastRoom(chalk.red(`Room '${getRoomName(roomId)}' destroyed as root user left.\n`), roomId, null);
        // Reset all clients in this room
        for (const [name, c] of clients.entries()) {
          if (c.roomId === roomId) {
            c.roomId = null;
            c.nextAction = null;
            c.socket.write(chalk.yellow("Room destroyed. Type 'create' to create a room or 'join' to join an existing room: "));
          }
        }
        db.prepare('DELETE FROM messages WHERE room_id = ?').run(roomId);
        db.prepare('DELETE FROM rooms WHERE id = ?').run(roomId);
        roomRoot.delete(roomId);
        bannedUsers.delete(roomId);
      } else {
        broadcastRoom(chalk.yellow(`${clientName} left the room.\n`), roomId, clientName);
      }
    }
  });

  socket.on('error', (err) => logger.error('Socket error:', err));
});

function broadcastRoom(message, roomId, senderName) {
  for (const [name, c] of clients.entries()) {
    if (c.roomId === roomId && name !== senderName) {
      c.socket.write(message);
    }
  }
}

function countUsersInRoom(roomId) {
  return [...clients.values()].filter(c => c.roomId === roomId).length;
}

function getRoomName(roomId) {
  const room = db.prepare('SELECT name FROM rooms WHERE id = ?').get(roomId);
  return room ? room.name : "Unknown";
}

server.listen(8080, () => logger.info(chalk.green('Server listening on 127.0.0.1:8080')));
