'use strict';

(function () {
  const params = new URLSearchParams(location.search);
  const joinCode = params.get('join');

  // --- Build par inputs ---
  function buildParInputs() {
    const front = document.getElementById('par-front');
    const back = document.getElementById('par-back');
    for (let i = 1; i <= 18; i++) {
      const wrapper = document.createElement('div');
      wrapper.className = 'par-cell';
      const label = document.createElement('span');
      label.className = 'hole-label';
      label.textContent = i;
      const input = document.createElement('input');
      input.type = 'number';
      input.min = 1;
      input.max = 9;
      input.value = 4;
      input.dataset.hole = i;
      input.className = 'par-input';
      input.addEventListener('input', updateParTotal);
      wrapper.appendChild(label);
      wrapper.appendChild(input);
      (i <= 9 ? front : back).appendChild(wrapper);
    }
    updateParTotal();
  }

  function updateParTotal() {
    const inputs = document.querySelectorAll('.par-input');
    let total = 0;
    inputs.forEach(inp => {
      const v = parseInt(inp.value, 10);
      total += isNaN(v) ? 0 : v;
    });
    document.getElementById('par-total').textContent = total;
  }

  function getParValues() {
    return Array.from(document.querySelectorAll('.par-input')).map(inp => parseInt(inp.value, 10) || 4);
  }

  // --- Show error ---
  function showError(id, msg) {
    const el = document.getElementById(id);
    el.textContent = msg;
    el.classList.remove('hidden');
  }
  function hideError(id) {
    document.getElementById(id).classList.add('hidden');
  }

  // --- Tab switching ---
  function setupTabs() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const target = btn.dataset.tab;
        document.querySelectorAll('.tab-content').forEach(panel => {
          panel.classList.toggle('hidden', panel.dataset.panel !== target);
        });
      });
    });
  }

  // --- Join existing game via URL param ---
  async function setupJoinPanel() {
    const panel = document.getElementById('join-panel');
    panel.classList.remove('hidden');

    // Try to fetch game name
    try {
      const res = await fetch(`/api/games/${joinCode}`);
      if (res.ok) {
        const data = await res.json();
        document.getElementById('join-game-name').textContent = data.game.name;
      }
    } catch (_) {}

    document.getElementById('join-btn').addEventListener('click', async () => {
      hideError('join-error');
      const teamName = document.getElementById('join-team-name').value.trim();
      const groupName = document.getElementById('join-group-name').value.trim();
      if (!teamName) { showError('join-error', 'Please enter your team name.'); return; }

      try {
        const res = await fetch(`/api/games/${joinCode}/teams`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ teamName, groupName }),
        });
        const data = await res.json();
        if (!res.ok) { showError('join-error', data.error || 'Failed to join game.'); return; }
        location.href = `/scorecard.html?game=${joinCode}`;
      } catch (_) {
        showError('join-error', 'Network error. Please try again.');
      }
    });

    document.getElementById('join-team-name').addEventListener('keydown', e => {
      if (e.key === 'Enter') document.getElementById('join-btn').click();
    });
  }

  // --- Create game ---
  async function setupCreatePanel() {
    buildParInputs();

    document.getElementById('create-btn').addEventListener('click', async () => {
      hideError('create-error');
      const gameName = document.getElementById('game-name').value.trim();
      const teamName = document.getElementById('create-team-name').value.trim();
      const groupName = document.getElementById('create-group-name').value.trim();
      const par = getParValues();

      if (!gameName) { showError('create-error', 'Please enter a game name.'); return; }
      if (!teamName) { showError('create-error', 'Please enter your team name.'); return; }

      try {
        // 1. Create game
        const gameRes = await fetch('/api/games', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: gameName, par }),
        });
        const gameData = await gameRes.json();
        if (!gameRes.ok) { showError('create-error', gameData.error || 'Failed to create game.'); return; }

        // 2. Join as first team
        const teamRes = await fetch(`/api/games/${gameData.code}/teams`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ teamName, groupName }),
        });
        const teamData = await teamRes.json();
        if (!teamRes.ok) { showError('create-error', teamData.error || 'Failed to join game.'); return; }

        location.href = `/scorecard.html?game=${gameData.code}`;
      } catch (_) {
        showError('create-error', 'Network error. Please try again.');
      }
    });
  }

  // --- Join by code ---
  function setupJoinByCode() {
    const codeInput = document.getElementById('game-code-input');
    codeInput.addEventListener('input', () => {
      codeInput.value = codeInput.value.toUpperCase();
    });

    document.getElementById('join-code-btn').addEventListener('click', async () => {
      hideError('join-code-error');
      const code = document.getElementById('game-code-input').value.trim().toUpperCase();
      const teamName = document.getElementById('code-team-name').value.trim();
      const groupName = document.getElementById('code-group-name').value.trim();

      if (!code || code.length !== 6) { showError('join-code-error', 'Please enter a 6-character game code.'); return; }
      if (!teamName) { showError('join-code-error', 'Please enter your team name.'); return; }

      try {
        const res = await fetch(`/api/games/${code}/teams`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ teamName, groupName }),
        });
        const data = await res.json();
        if (!res.ok) { showError('join-code-error', data.error || 'Failed to join game.'); return; }
        location.href = `/scorecard.html?game=${code}`;
      } catch (_) {
        showError('join-code-error', 'Network error. Please try again.');
      }
    });
  }

  // --- Init ---
  if (joinCode) {
    setupJoinPanel();
    // Also show the create option below
    document.getElementById('tab-bar').classList.add('hidden');
    document.getElementById('create-panel').classList.remove('hidden');
    buildParInputs();
    setupCreatePanel();
    document.getElementById('create-panel').querySelector('h2').textContent = 'Or Create Your Own Game';
  } else {
    document.getElementById('tab-bar').classList.remove('hidden');
    setupTabs();
    setupCreatePanel();
    setupJoinByCode();
  }
})();
