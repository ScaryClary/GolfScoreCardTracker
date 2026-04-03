'use strict';

const http = require('http');
const path = require('path');
const express = require('express');
const session = require('express-session');
const { Server } = require('socket.io');

const db = require('./db');
const apiRouter = require('./routes/api');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const SESSION_SECRET = process.env.SESSION_SECRET || 'golf-scorecard-secret-change-me';

const sessionMiddleware = session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 }, // 7 days
});

app.use(sessionMiddleware);
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', apiRouter);

// Share express-session with Socket.io
io.use((socket, next) => {
  sessionMiddleware(socket.request, socket.request.res || {}, next);
});

io.on('connection', (socket) => {
  const sess = socket.request.session;

  socket.on('join-game', ({ gameCode }) => {
    if (!gameCode) return;
    socket.join(`game:${gameCode}`);
  });

  socket.on('submit-score', ({ hole, strokes }) => {
    const teamId = sess.teamId;
    const gameCode = sess.gameCode;

    if (!teamId || !gameCode) {
      socket.emit('error', { message: 'Not logged in. Please rejoin the game.' });
      return;
    }

    // Validate inputs
    const holeNum = parseInt(hole, 10);
    const strokeNum = parseInt(strokes, 10);

    if (isNaN(holeNum) || holeNum < 1 || holeNum > 18) {
      socket.emit('error', { message: 'Invalid hole number.' });
      return;
    }
    if (isNaN(strokeNum) || strokeNum < 1 || strokeNum > 20) {
      socket.emit('error', { message: 'Strokes must be between 1 and 20.' });
      return;
    }

    // Validate sequencing: can only submit up to currentHole + 1
    const currentHole = db.getCurrentHole(teamId);
    if (holeNum > currentHole + 1) {
      socket.emit('error', { message: `Please complete hole ${currentHole + 1} first.` });
      return;
    }

    // Get game for par
    const game = db.getGameByCode(gameCode);
    if (!game) {
      socket.emit('error', { message: 'Game not found.' });
      return;
    }

    // Write score
    db.upsertScore(teamId, game.id, holeNum, strokeNum);

    // Recalculate stats
    const stats = db.getTeamStats(teamId, game.par);
    const team = db.getTeamById(teamId);

    // Recalculate hole winners for the team's group
    let holeWinners = {};
    if (team.group_id) {
      holeWinners = db.getGroupHoleWinners(team.group_id);
    }

    // Broadcast to all clients in the game room
    io.to(`game:${gameCode}`).emit('score-updated', {
      teamId,
      teamName: team.name,
      groupId: team.group_id,
      hole: holeNum,
      strokes: strokeNum,
      totalStrokes: stats.totalStrokes,
      scoreToPar: stats.scoreToPar,
      currentHole: stats.currentHole,
      holeWinners,
    });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Golf Scorecard running at http://localhost:${PORT}`);
});
