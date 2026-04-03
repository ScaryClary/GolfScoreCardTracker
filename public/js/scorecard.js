'use strict';

(function () {
  const params = new URLSearchParams(location.search);
  const gameCode = params.get('game');

  if (!gameCode) {
    location.href = '/';
    return;
  }

  const socket = io();
  let gameState = null; // { game, groups, teams, scores, teamStats, groupHoleWinners, myTeamId }

  // ── Helpers ────────────────────────────────────────────────────────────────

  function scoreToParText(diff) {
    if (diff === 0) return 'E';
    return diff > 0 ? `+${diff}` : `${diff}`;
  }

  function scoreToParClass(diff) {
    if (diff === 0) return 'par-even';
    return diff > 0 ? 'par-over' : 'par-under';
  }

  function cellId(teamId, hole) {
    return `cell-${teamId}-${hole}`;
  }

  function teamRowId(teamId) {
    return `row-${teamId}`;
  }

  // ── Build the table from scratch ───────────────────────────────────────────

  function buildTable(state) {
    gameState = state;
    const { game, groups, teams, scores, teamStats, groupHoleWinners, myTeamId } = state;

    document.getElementById('game-title').textContent = game.name;
    document.getElementById('game-code-display').textContent = game.code;

    // Build header holes
    const headerRow = document.getElementById('header-row');
    // Remove any existing hole headers (keep first col-team and last two cols)
    headerRow.querySelectorAll('.col-hole').forEach(el => el.remove());
    const totalTh = headerRow.querySelector('.col-total');
    for (let h = 1; h <= 18; h++) {
      const th = document.createElement('th');
      th.className = 'col-hole';
      th.textContent = `H${h}`;
      headerRow.insertBefore(th, totalTh);
    }

    const tbody = document.getElementById('scorecard-body');
    tbody.innerHTML = '';

    // Build score lookup: teamId -> { hole -> strokes }
    const scoreMap = buildScoreMap(scores);

    // Organise teams by group (ungrouped goes last)
    const groupedTeams = organiseByGroup(groups, teams);

    for (const { group, groupTeams } of groupedTeams) {
      // Group divider row
      const dividerRow = document.createElement('tr');
      dividerRow.className = 'group-divider';
      const dividerCell = document.createElement('td');
      dividerCell.colSpan = 21; // team + 18 holes + total + par
      dividerCell.textContent = group ? group.name : 'Other';
      dividerRow.appendChild(dividerCell);
      tbody.appendChild(dividerRow);

      // Par row inside each group
      const parRow = buildParRow(game.par);
      tbody.appendChild(parRow);

      // Winners for this group
      const winners = group ? (groupHoleWinners[group.id] || {}) : {};

      for (const team of groupTeams) {
        const stats = teamStats[team.id] || { totalStrokes: 0, scoreToPar: 0, currentHole: 0 };
        const row = buildTeamRow(team, game.par, scoreMap[team.id] || {}, stats, winners, myTeamId);
        tbody.appendChild(row);
      }
    }

    // Show/hide scorecard
    document.getElementById('loading-state').classList.add('hidden');
    document.getElementById('scorecard-wrap').classList.remove('hidden');

    // Rejoin banner for spectators
    if (!myTeamId) {
      const banner = document.getElementById('rejoin-banner');
      banner.classList.remove('hidden');
    }
  }

  function buildScoreMap(scores) {
    const map = {};
    for (const s of scores) {
      if (!map[s.team_id]) map[s.team_id] = {};
      map[s.team_id][s.hole] = s.strokes;
    }
    return map;
  }

  function organiseByGroup(groups, teams) {
    const result = [];
    // Named groups first, in order
    for (const group of groups) {
      const groupTeams = teams.filter(t => t.group_id === group.id);
      if (groupTeams.length > 0) {
        result.push({ group, groupTeams });
      }
    }
    // Ungrouped teams
    const ungrouped = teams.filter(t => t.group_id === null);
    if (ungrouped.length > 0) {
      result.push({ group: null, groupTeams: ungrouped });
    }
    return result;
  }

  function buildParRow(par) {
    const row = document.createElement('tr');
    row.className = 'par-row';
    const th = document.createElement('td');
    th.className = 'col-team par-label';
    th.textContent = 'Par';
    row.appendChild(th);
    let total = 0;
    for (let h = 1; h <= 18; h++) {
      const td = document.createElement('td');
      td.className = 'col-hole';
      td.textContent = par[h - 1];
      total += par[h - 1];
      row.appendChild(td);
    }
    const totalTd = document.createElement('td');
    totalTd.className = 'col-total';
    totalTd.textContent = total;
    row.appendChild(totalTd);
    const parTd = document.createElement('td');
    parTd.className = 'col-par';
    row.appendChild(parTd);
    return row;
  }

  function buildTeamRow(team, par, teamScores, stats, winners, myTeamId) {
    const isMe = team.id === myTeamId;
    const row = document.createElement('tr');
    row.id = teamRowId(team.id);
    row.className = 'team-row' + (isMe ? ' my-team' : '');
    row.style.setProperty('--team-color', team.color);

    // Team name cell
    const nameTd = document.createElement('td');
    nameTd.className = 'col-team';
    nameTd.textContent = team.name;
    row.appendChild(nameTd);

    // Score cells
    for (let h = 1; h <= 18; h++) {
      const td = document.createElement('td');
      td.id = cellId(team.id, h);
      td.className = 'col-hole score-cell';

      const strokes = teamScores[h];
      const isWinner = winners[h] && winners[h].includes(team.id);

      if (strokes !== undefined) {
        td.textContent = strokes;
        if (isWinner) td.classList.add('hole-winner');
        // Score vs par colouring
        const diff = strokes - par[h - 1];
        if (diff < 0) td.classList.add('score-under');
        else if (diff > 0) td.classList.add('score-over');
      } else if (isMe && h === stats.currentHole + 1) {
        td.appendChild(buildScoreInput(team.id, h));
        td.classList.add('active-hole');
      }

      row.appendChild(td);
    }

    // Total
    const totalTd = document.createElement('td');
    totalTd.id = `total-${team.id}`;
    totalTd.className = 'col-total';
    totalTd.textContent = stats.totalStrokes || '';
    row.appendChild(totalTd);

    // Score to par
    const parTd = document.createElement('td');
    parTd.id = `stp-${team.id}`;
    parTd.className = 'col-par ' + (stats.totalStrokes ? scoreToParClass(stats.scoreToPar) : '');
    parTd.textContent = stats.totalStrokes ? scoreToParText(stats.scoreToPar) : '';
    row.appendChild(parTd);

    return row;
  }

  function buildScoreInput(teamId, hole) {
    const input = document.createElement('input');
    input.type = 'number';
    input.min = 1;
    input.max = 20;
    input.className = 'score-input';
    input.placeholder = '—';
    input.dataset.hole = hole;
    input.setAttribute('aria-label', `Score for hole ${hole}`);

    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') submitScore(input);
    });
    input.addEventListener('blur', () => {
      if (input.value) submitScore(input);
    });

    // Auto-focus
    setTimeout(() => input.focus(), 50);
    return input;
  }

  function submitScore(input) {
    const hole = parseInt(input.dataset.hole, 10);
    const strokes = parseInt(input.value, 10);
    if (!strokes || strokes < 1) return;
    input.disabled = true;
    socket.emit('submit-score', { hole, strokes });
  }

  // ── Live update handlers ───────────────────────────────────────────────────

  socket.on('score-updated', (data) => {
    const { teamId, hole, strokes, totalStrokes, scoreToPar, currentHole, holeWinners, groupId } = data;
    if (!gameState) return;

    const par = gameState.game.par;

    // Update the score cell
    const cell = document.getElementById(cellId(teamId, hole));
    if (cell) {
      cell.innerHTML = '';
      cell.textContent = strokes;
      cell.classList.remove('active-hole', 'hole-winner', 'score-under', 'score-over');
      const diff = strokes - par[hole - 1];
      if (diff < 0) cell.classList.add('score-under');
      else if (diff > 0) cell.classList.add('score-over');
    }

    // Update hole winner highlights for the affected group
    if (holeWinners) {
      // Get all teams in this group
      const affectedTeams = gameState.teams.filter(t => t.group_id === groupId || (groupId === null && t.group_id === null));
      for (const team of affectedTeams) {
        for (let h = 1; h <= 18; h++) {
          const c = document.getElementById(cellId(team.id, h));
          if (!c || !c.textContent) continue;
          const isWinner = holeWinners[h] && holeWinners[h].includes(team.id);
          c.classList.toggle('hole-winner', !!isWinner);
        }
      }
      // Update stored winners
      if (groupId && gameState.groupHoleWinners) {
        gameState.groupHoleWinners[groupId] = holeWinners;
      }
    }

    // Update totals
    const totalEl = document.getElementById(`total-${teamId}`);
    if (totalEl) totalEl.textContent = totalStrokes || '';

    const stpEl = document.getElementById(`stp-${teamId}`);
    if (stpEl) {
      stpEl.textContent = totalStrokes ? scoreToParText(scoreToPar) : '';
      stpEl.className = 'col-par ' + (totalStrokes ? scoreToParClass(scoreToPar) : '');
    }

    // If this is my team, advance the input to the next hole
    if (teamId === gameState.myTeamId) {
      const nextHole = currentHole + 1;
      if (nextHole <= 18) {
        const nextCell = document.getElementById(cellId(teamId, nextHole));
        if (nextCell && !nextCell.textContent.trim()) {
          nextCell.innerHTML = '';
          nextCell.appendChild(buildScoreInput(teamId, nextHole));
          nextCell.classList.add('active-hole');
        }
      }
    }

    // Update stored scores
    if (gameState.scores) {
      const existing = gameState.scores.find(s => s.team_id === teamId && s.hole === hole);
      if (existing) {
        existing.strokes = strokes;
      } else {
        gameState.scores.push({ team_id: teamId, hole, strokes });
      }
    }
    if (gameState.teamStats) {
      gameState.teamStats[teamId] = { totalStrokes, scoreToPar, currentHole };
    }
  });

  socket.on('team-joined', (data) => {
    if (!gameState) return;
    // Reload full state so the new team row appears correctly
    loadAndRender();
  });

  socket.on('error', (data) => {
    alert(data.message || 'An error occurred.');
  });

  socket.on('connect', () => {
    socket.emit('join-game', { gameCode });
  });

  // ── Initial load ───────────────────────────────────────────────────────────

  async function loadAndRender() {
    try {
      const res = await fetch(`/api/games/${gameCode}`);
      if (!res.ok) {
        document.getElementById('loading-state').classList.add('hidden');
        document.getElementById('error-state').classList.remove('hidden');
        return;
      }
      const data = await res.json();
      buildTable(data);

      // Show rejoin banner if spectating
      if (!data.myTeamId) {
        document.getElementById('rejoin-banner').classList.remove('hidden');
      }
    } catch (_) {
      document.getElementById('loading-state').classList.add('hidden');
      document.getElementById('error-state').classList.remove('hidden');
    }
  }

  // ── Copy link ──────────────────────────────────────────────────────────────

  document.getElementById('copy-link-btn').addEventListener('click', () => {
    const url = `${location.origin}/scorecard.html?game=${gameCode}`;
    navigator.clipboard.writeText(url).then(() => {
      const btn = document.getElementById('copy-link-btn');
      btn.textContent = 'Copied!';
      setTimeout(() => btn.textContent = 'Copy Link', 2000);
    });
  });

  // ── Rejoin banner ──────────────────────────────────────────────────────────

  document.getElementById('rejoin-btn').addEventListener('click', () => {
    location.href = `/?join=${gameCode}`;
  });

  // ── Boot ───────────────────────────────────────────────────────────────────

  loadAndRender();
})();
