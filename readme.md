# TCP Local Chat Server

A **Node.js terminal chat application** for local networks. Users can create or join password-protected chat rooms, chat in real-time, and manage room permissions. Root users have special privileges to ban or kick users. Data is stored in a local SQLite database.

---

## Features

* Multi-user chat in local network
* Create/join password-protected rooms
* Root user controls: ban, kick, destroy room
* Ban/Kick system
* SQLite database for users, rooms, messages
* Colorized terminal output using `chalk`
* Commands:

  * `/active` — show active users in room
  * `/root` — show root user
  * `/ban <username>` — ban a user (root only)
  * `/kick <username>` — kick a user (root only)

---

## Requirements

* Node.js >= 18
* NPM
* Dependencies:

  * `better-sqlite3`
  * `chalk`
  * `pino` (optional)

---

## Installation

```bash
npm install better-sqlite3 chalk pino pino-pretty
node main.js
```

Server listens on `127.0.0.1:8080`.
Clients connect via:

```bash
nc 127.0.0.1 8080
```

---

## Demo Workflow (3 Terminals)

### Server

```bash
node main.js
```

Output:

```
Welcome to TCP Local Chat Server!
Server listening on 127.0.0.1:8080
```

### First Client (Terminal 2)

```bash
nc 127.0.0.1 8080
```

```
Enter your name: sakin
Welcome, sakin!
Type 'create' to create a room or 'join' to join an existing room:
create
Enter room name: FunRoom
Set room password: 123
Room 'FunRoom' created! You are the root user!
Room Name: FunRoom, Users in room: 1
```

### Second Client (Terminal 3)

```bash
nc 127.0.0.1 8080
```

```
Enter your name: mahid
Welcome, mahid!
Type 'create' to create a room or 'join' to join an existing room:
join
Enter room name: FunRoom
Enter room password: 123
Joined room 'FunRoom' successfully!
Room Name: FunRoom, Users in room: 2
```

### Chatting

```
- sakin: Hello mahid! → mahid sees: sakin: Hello mahid!
- mahid: Hi sakin! → sakin sees: mahid: Hi sakin!
```

### Commands

```
/active → List users in room
/root   → Show root user
/ban <username> → Ban user (root only)
/kick <username> → Kick user (root only)
```

**Notes:**

* Banned users cannot send messages.
* Kicked users can rejoin using the password.
* If root leaves, the room is destroyed.

---

## Database (SQLite)

* **Users table**: stores usernames
* **Rooms table**: stores room names and passwords
* **Messages table**: stores messages per user and room

---

## Optional Logging

Use **Pino** for structured logging:

```js
import logger from './logger.js';
logger.info("Server started on 127.0.0.1:8080");
```

---

## Notes

* Local / LAN only
* Root user is first to join the room
* Database persists all data
* Use `nc` or `telnet` for clients
