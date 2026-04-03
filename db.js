'use strict';

const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'golf.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS games (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    code       TEXT    NOT NULL UNIQUE,
    name       TEXT    NOT NULL,
    par        TEXT    NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS game_groups (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id    INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    name       TEXT    NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    UNIQUE(game_id, name)
  );

  CREATE TABLE IF NOT EXISTS teams (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id   INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    group_id  INTEGER REFERENCES game_groups(id) ON DELETE SET NULL,
    name      TEXT    NOT NULL,
    color     TEXT    NOT NULL,
    joined_at INTEGER NOT NULL,
    UNIQUE(game_id, name)
  );

  CREATE TABLE IF NOT EXISTS scores (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    team_id    INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    game_id    INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    hole       INTEGER NOT NULL CHECK(hole BETWEEN 1 AND 18),
    strokes    INTEGER NOT NULL CHECK(strokes >= 1),
    entered_at INTEGER NOT NULL,
    UNIQUE(team_id, hole)
  );
`);

const COLORS = [
  '#2E7D32', // dark green
  '#1565C0', // dark blue
  '#F57F17', // amber
  '#6A1B9A', // purple
  '#C62828', // red
  '#00695C', // teal
  '#AD1457', // pink
  '#E65100', // deep orange
];

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function createGame(name, parArray) {
  let code;
  do {
    code = generateCode();
  } while (db.prepare('SELECT id FROM games WHERE code = ?').get(code));

  const info = db.prepare(
    'INSERT INTO games (code, name, par, created_at) VALUES (?, ?, ?, ?)'
  ).run(code, name, JSON.stringify(parArray), Date.now());

  return { id: info.lastInsertRowid, code };
}

function getGameByCode(code) {
  const row = db.prepare('SELECT * FROM games WHERE code = ?').get(code);
  if (!row) return null;
  return { ...row, par: JSON.parse(row.par) };
}

function joinTeam(gameId, teamName, groupName) {
  // Find or create group
  let groupId = null;
  if (groupName && groupName.trim()) {
    const trimmed = groupName.trim();
    const existing = db.prepare(
      'SELECT id FROM game_groups WHERE game_id = ? AND name = ?'
    ).get(gameId, trimmed);

    if (existing) {
      groupId = existing.id;
    } else {
      const count = db.prepare(
        'SELECT COUNT(*) as c FROM game_groups WHERE game_id = ?'
      ).get(gameId).c;
      const info = db.prepare(
        'INSERT INTO game_groups (game_id, name, sort_order) VALUES (?, ?, ?)'
      ).run(gameId, trimmed, count);
      groupId = info.lastInsertRowid;
    }
  }

  // Check if team already exists (idempotent rejoin)
  const existing = db.prepare(
    'SELECT * FROM teams WHERE game_id = ? AND name = ?'
  ).get(gameId, teamName);

  if (existing) {
    // Update group if provided
    if (groupId !== null && existing.group_id !== groupId) {
      db.prepare('UPDATE teams SET group_id = ? WHERE id = ?').run(groupId, existing.id);
    }
    return { id: existing.id, color: existing.color, groupId: groupId ?? existing.group_id, isNew: false };
  }

  // Assign next color
  const teamCount = db.prepare('SELECT COUNT(*) as c FROM teams WHERE game_id = ?').get(gameId).c;
  const color = COLORS[teamCount % COLORS.length];

  const info = db.prepare(
    'INSERT INTO teams (game_id, group_id, name, color, joined_at) VALUES (?, ?, ?, ?, ?)'
  ).run(gameId, groupId, teamName, color, Date.now());

  return { id: info.lastInsertRowid, color, groupId, isNew: true };
}

function getFullGameState(gameId) {
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!game) return null;
  game.par = JSON.parse(game.par);

  const groups = db.prepare(
    'SELECT * FROM game_groups WHERE game_id = ? ORDER BY sort_order ASC'
  ).all(gameId);

  const teams = db.prepare(
    'SELECT * FROM teams WHERE game_id = ? ORDER BY joined_at ASC'
  ).all(gameId);

  const scores = db.prepare(
    'SELECT * FROM scores WHERE game_id = ? ORDER BY hole ASC'
  ).all(gameId);

  return { game, groups, teams, scores };
}

function upsertScore(teamId, gameId, hole, strokes) {
  db.prepare(`
    INSERT INTO scores (team_id, game_id, hole, strokes, entered_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(team_id, hole) DO UPDATE SET strokes = excluded.strokes, entered_at = excluded.entered_at
  `).run(teamId, gameId, hole, strokes, Date.now());
}

function getTeamStats(teamId, par) {
  const scores = db.prepare(
    'SELECT hole, strokes FROM scores WHERE team_id = ? ORDER BY hole ASC'
  ).all(teamId);

  const currentHole = scores.length > 0 ? scores[scores.length - 1].hole : 0;
  const totalStrokes = scores.reduce((sum, s) => sum + s.strokes, 0);
  const totalPar = scores.reduce((sum, s) => sum + par[s.hole - 1], 0);
  const scoreToPar = totalStrokes - totalPar;

  return { totalStrokes, scoreToPar, currentHole };
}

function getCurrentHole(teamId) {
  const row = db.prepare(
    'SELECT MAX(hole) as maxHole FROM scores WHERE team_id = ?'
  ).get(teamId);
  return row.maxHole ?? 0;
}

function getGroupHoleWinners(groupId) {
  // Get all teams in this group
  const teams = db.prepare('SELECT id FROM teams WHERE group_id = ?').all(groupId);
  if (teams.length < 2) return {};

  const teamIds = teams.map(t => t.id);
  const placeholders = teamIds.map(() => '?').join(',');

  // Get all scores for teams in this group
  const scores = db.prepare(
    `SELECT team_id, hole, strokes FROM scores WHERE team_id IN (${placeholders})`
  ).all(...teamIds);

  // Group by hole
  const byHole = {};
  for (const s of scores) {
    if (!byHole[s.hole]) byHole[s.hole] = [];
    byHole[s.hole].push(s);
  }

  const winners = {};
  for (const [hole, holeScores] of Object.entries(byHole)) {
    // Only highlight winner if all teams in the group have scored this hole
    if (holeScores.length < teams.length) continue;
    const minStrokes = Math.min(...holeScores.map(s => s.strokes));
    winners[hole] = holeScores
      .filter(s => s.strokes === minStrokes)
      .map(s => s.team_id);
  }

  return winners;
}

function getTeamById(teamId) {
  return db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
}

module.exports = {
  createGame,
  getGameByCode,
  joinTeam,
  getFullGameState,
  upsertScore,
  getTeamStats,
  getCurrentHole,
  getGroupHoleWinners,
  getTeamById,
};
