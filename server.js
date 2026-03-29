// server.js  —  Node.js + Socket.IO multiplayer FPS backend
// Run: node server.js
// Then open: http://localhost:3000/?username=player1&game=1

const express = require('express');
const http    = require('http');
const { Server } = require('socket.io');
const path    = require('path');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server);

// Serve the game's index.html from the same folder
app.use(express.static(path.join(__dirname, '.')));

// games[gameId] = { [socketId]: { username, hp, position, rotation, alive } }
const games = {};

io.on('connection', (socket) => {
  console.log('Socket connected:', socket.id);

  // ── JOIN ────────────────────────────────────────────────────────────────────
  socket.on('joinGame', ({ username, gameId }) => {
    if (!games[gameId]) games[gameId] = {};

    const room = games[gameId];

    // Reject if room already has 2 players and this socket isn't one of them
    if (Object.keys(room).length >= 2 && !room[socket.id]) {
      socket.emit('gameFull');
      return;
    }

    // Register this player
    room[socket.id] = {
      username,
      hp:       100,
      alive:    true,
      position: { x: 0, y: 1.7, z: 5 },
      rotation: { x: 0, y: 0 }
    };

    socket.join(gameId);
    socket.gameId = gameId; // remember for disconnect cleanup

    console.log(`[${gameId}] ${username} (${socket.id}) joined. Players: ${Object.keys(room).length}`);

    // ── KEY FIX ──────────────────────────────────────────────────────────────
    // Emit playerJoined to EVERY socket in the room individually so that
    // each one receives *its own* socket.id in the `yourId` field.
    // Broadcasting a single event with a shared `yourId` is what caused
    // Player 2 to receive Player 1's ID as their own identity.
    for (const [sid] of Object.entries(room)) {
      io.to(sid).emit('playerJoined', {
        yourId:  sid,          // ← always this socket's own ID
        players: room          // full snapshot for everyone
      });
    }
  });

  // ── POSITION UPDATE ─────────────────────────────────────────────────────────
  socket.on('updatePlayer', (data) => {
    const room = games[socket.gameId];
    if (!room || !room[socket.id]) return;

    Object.assign(room[socket.id], {
      position: data.position,
      rotation: data.rotation,
      hp:       data.hp,
      alive:    data.alive
    });

    // Broadcast to everyone else in the room
    socket.to(socket.gameId).emit('playerUpdated', {
      playerId: socket.id,
      ...data
    });
  });

  // ── SHOOTING ────────────────────────────────────────────────────────────────
  socket.on('shoot', (data) => {
    socket.to(socket.gameId).emit('bulletFired', {
      playerId:  socket.id,
      startPos:  data.startPos,
      direction: data.direction
    });
  });

  // ── HIT DETECTION ───────────────────────────────────────────────────────────
  socket.on('hitEnemy', ({ enemyId, damage }) => {
    const room = games[socket.gameId];
    if (!room || !room[enemyId]) return;

    room[enemyId].hp = Math.max(0, room[enemyId].hp - damage);

    // Tell the hit player their HP dropped
    io.to(enemyId).emit('playerHit', {
      playerId: enemyId,
      hp:       room[enemyId].hp
    });

    // Kill if HP reached 0
    if (room[enemyId].hp <= 0) {
      room[enemyId].alive = false;
      io.to(socket.gameId).emit('playerDied', {
        playerId:  enemyId,
        shooterId: socket.id
      });
    }
  });

  // ── DISCONNECT ──────────────────────────────────────────────────────────────
  socket.on('disconnect', () => {
    const gameId = socket.gameId;
    if (!gameId || !games[gameId]) return;

    console.log(`[${gameId}] ${socket.id} disconnected`);
    delete games[gameId][socket.id];

    // Notify remaining players
    socket.to(gameId).emit('playerLeft', { playerId: socket.id });

    // Clean up empty rooms
    if (Object.keys(games[gameId]).length === 0) {
      delete games[gameId];
      console.log(`[${gameId}] Room deleted (empty)`);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));