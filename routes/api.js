'use strict';

const express = require('express');
const router = express.Router();
const db = require('../db');

// POST /api/games — create a new game
router.post('/games', (req, res) => {
  const { name, par } = req.body;

  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Game name is required.' });
  }

  // Validate par array: must be 18 integers between 1 and 9
  if (!Array.isArray(par) || par.length !== 18) {
    return res.status(400).json({ error: 'Par must be an array of 18 values.' });
  }
  const parInts = par.map(p => parseInt(p, 10));
  if (parInts.some(p => isNaN(p) || p < 1 || p > 9)) {
    return res.status(400).json({ error: 'Each par value must be between 1 and 9.' });
  }

  const game = db.createGame(name.trim(), parInts);
  res.json({ gameId: game.id, code: game.code });
});

// GET /api/games/:code — get full game state
router.get('/games/:code', (req, res) => {
  const game = db.getGameByCode(req.params.code);
  if (!game) {
    return res.status(404).json({ error: 'Game not found.' });
  }

  const state = db.getFullGameState(game.id);

  // Compute per-team stats and hole winners per group
  const teamStats = {};
  for (const team of state.teams) {
    teamStats[team.id] = db.getTeamStats(team.id, state.game.par);
  }

  const groupHoleWinners = {};
  for (const group of state.groups) {
    groupHoleWinners[group.id] = db.getGroupHoleWinners(group.id);
  }

  // Mark which team the current session belongs to
  const myTeamId = req.session.teamId || null;
  const myGameCode = req.session.gameCode || null;

  res.json({
    game: state.game,
    groups: state.groups,
    teams: state.teams,
    scores: state.scores,
    teamStats,
    groupHoleWinners,
    myTeamId: myGameCode === req.params.code ? myTeamId : null,
  });
});

// POST /api/games/:code/teams — join or rejoin a game as a team
router.post('/games/:code/teams', (req, res) => {
  const game = db.getGameByCode(req.params.code);
  if (!game) {
    return res.status(404).json({ error: 'Game not found.' });
  }

  const { teamName, groupName } = req.body;
  if (!teamName || typeof teamName !== 'string' || !teamName.trim()) {
    return res.status(400).json({ error: 'Team name is required.' });
  }

  const result = db.joinTeam(game.id, teamName.trim(), groupName);

  // Persist in session
  req.session.teamId = result.id;
  req.session.teamName = teamName.trim();
  req.session.gameCode = req.params.code;

  res.json({
    teamId: result.id,
    teamName: teamName.trim(),
    color: result.color,
    groupId: result.groupId,
    isNew: result.isNew,
  });
});

module.exports = router;
