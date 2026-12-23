// Scorched Again — main game controller
//
// State machine:
//   MENU → CONFIG (inline in MENU) → BUY → AIM → FIRE → RESOLVE → BUY | ENDROUND → ENDGAME

const Game = (() => {

  // ── State ────────────────────────────────────────────────────────────────
  let canvas, ctx;
  let state = 'MENU';
  let players = [];
  let activeIdx = 0;
  let round = 1;
  let totalRounds = 5;
  let wind = 0;
  let windLevel = 1;
  let gravity = 1;
  let killedThisRound = [];

  // ── Boot ──────────────────────────────────────────────────────────────────
  function init() {
    canvas = document.getElementById('game-canvas');
    ctx    = canvas.getContext('2d');

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    buildMenu();
    document.getElementById('start-btn').addEventListener('click', startGame);
    document.getElementById('fire-btn').addEventListener('click', onFire);
    document.getElementById('next-round-btn').addEventListener('click', startRound);

    document.getElementById('angle').addEventListener('input', e => {
      document.getElementById('angle-value').textContent = e.target.value;
    });
    document.getElementById('power').addEventListener('input', e => {
      document.getElementById('power-value').textContent = e.target.value;
    });
  }

  function resizeCanvas() {
    canvas.width  = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    if (state !== 'MENU') redraw();
  }

  // ── Menu ──────────────────────────────────────────────────────────────────
  const DEFAULT_PLAYERS = [
    { name: 'Player 1', type: 'human' },
    { name: 'Player 2', type: 'human' },
  ];

  let playerDefs = DEFAULT_PLAYERS.map(p => ({ ...p }));

  function buildMenu() {
    const rows = document.getElementById('player-rows');
    rows.innerHTML = '';
    playerDefs.forEach((p, i) => {
      const row = document.createElement('div');
      row.className = 'player-row';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.value = p.name;
      nameInput.addEventListener('input', e => { playerDefs[i].name = e.target.value; });

      const typeSelect = document.createElement('select');
      [{ v: 'human', l: 'Human' }, ...AI.list().map(a => ({ v: a.id, l: a.label }))]
        .forEach(opt => {
          const o = document.createElement('option');
          o.value = opt.v;
          o.textContent = opt.l;
          if (p.type === opt.v) o.selected = true;
          typeSelect.appendChild(o);
        });
      typeSelect.addEventListener('change', e => { playerDefs[i].type = e.target.value; });

      const removeBtn = document.createElement('button');
      removeBtn.className = 'remove-btn';
      removeBtn.textContent = '✕';
      removeBtn.addEventListener('click', () => {
        if (playerDefs.length > 2) {
          playerDefs.splice(i, 1);
          buildMenu();
        }
      });

      row.appendChild(nameInput);
      row.appendChild(typeSelect);
      row.appendChild(removeBtn);
      rows.appendChild(row);
    });

    document.getElementById('add-player-btn').onclick = () => {
      if (playerDefs.length < 10) {
        playerDefs.push({ name: `Player ${playerDefs.length + 1}`, type: 'human' });
        buildMenu();
      }
    };
  }

  // ── Game start ────────────────────────────────────────────────────────────
  const PLAYER_COLOURS = [
    '#e06060', '#60a0e0', '#60e060', '#e0c060',
    '#c060e0', '#60e0c0', '#e08060', '#a0a0e0',
    '#e060a0', '#80e080'
  ];

  function startGame() {
    totalRounds = parseInt(document.getElementById('opt-rounds').value, 10) || 5;
    windLevel   = parseInt(document.getElementById('opt-wind').value, 10);
    gravity     = parseFloat(document.getElementById('opt-gravity').value);

    players = playerDefs.map((def, i) => ({
      id:        i,
      name:      def.name || `Player ${i + 1}`,
      aiType:    def.type !== 'human' ? def.type : null,
      colour:    PLAYER_COLOURS[i % PLAYER_COLOURS.length],
      hp:        100,
      cash:      1000,
      inventory: Shop.initialInventory(),
      score:     0,
      x: 0, y: 0,   // set per-round in placetanks()
      aiMemory:  {},
      lastAttacker: null,
      _preferredTarget: null,
    }));

    round = 1;
    document.getElementById('menu-overlay').classList.add('hidden');
    startRound();
  }

  // ── Round lifecycle ───────────────────────────────────────────────────────
  function startRound() {
    document.getElementById('round-end-overlay').classList.add('hidden');

    wind = Physics.randomWind(windLevel);
    killedThisRound = [];

    // Reset HP for the new round
    players.forEach(p => { p.hp = 100; p.shield = 0; });

    Terrain.generate(canvas.width, canvas.height);
    placeRanks();
    redraw();

    activeIdx = 0;
    beginBuyPhase();
  }

  function placeRanks() {
    const n = players.length;
    players.forEach((p, i) => {
      // Spread tanks evenly across the map, avoiding the edges
      const margin = canvas.width * 0.08;
      p.x = margin + ((canvas.width - margin * 2) / (n - 1 || 1)) * i;
      p.y = Terrain.groundAt(p.x) - 8;   // sit on the surface
    });
  }

  // ── Buy phase ─────────────────────────────────────────────────────────────
  let buyQueue = [];

  function beginBuyPhase() {
    buyQueue = players.filter(p => p.hp > 0 && !p.aiType).slice();
    // AI players buy automatically
    players.filter(p => p.aiType).forEach(p => autoBuy(p));
    nextBuy();
  }

  function autoBuy(player) {
    // Simple AI buying: spend up to 30% of cash on weapons
    const budget = Math.floor(player.cash * 0.3);
    let spent = 0;
    const list = Weapons.shopList().filter(w => !w.utility && w.cost <= budget);
    list.sort((a, b) => b.cost - a.cost);
    for (const w of list) {
      if (spent + w.cost > budget) continue;
      if (Shop.buy(player, w.id)) spent += w.cost;
    }
  }

  function nextBuy() {
    if (!buyQueue.length) {
      beginAimPhase();
      return;
    }
    Shop.open(buyQueue.shift(), nextBuy);
  }

  // ── Aim phase ─────────────────────────────────────────────────────────────
  function beginAimPhase() {
    state = 'AIM';
    advanceToLivingPlayer();
    showHUD();
  }

  function advanceToLivingPlayer() {
    let tries = 0;
    while (players[activeIdx].hp <= 0 && tries < players.length) {
      activeIdx = (activeIdx + 1) % players.length;
      tries++;
    }
  }

  function showHUD() {
    const player = players[activeIdx];
    document.getElementById('hud').classList.remove('hidden');
    document.getElementById('player-name').textContent = player.name;
    document.getElementById('player-health').textContent = `HP: ${player.hp}`;
    document.getElementById('player-cash').textContent = `$${player.cash}`;
    document.getElementById('wind-value').textContent = Physics.windLabel(wind);
    populateWeaponSelect(player);

    // AI takes its turn automatically after a short delay
    if (player.aiType) {
      setTimeout(() => aiTakeTurn(player), 800);
    }
  }

  function populateWeaponSelect(player) {
    const sel = document.getElementById('weapon-select');
    sel.innerHTML = '';

    const addOpt = (id, label) => {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = label;
      sel.appendChild(o);
    };

    addOpt('baby-missile', 'Baby Missile (∞)');

    Object.keys(player.inventory).forEach(id => {
      const w = Weapons.get(id);
      if (w && !w.utility) {
        addOpt(id, `${w.name} (${player.inventory[id]})`);
      }
    });
  }

  function aiTakeTurn(player) {
    const snapshot = buildStateSnapshot();
    const shot = AI.choose(snapshot, player);

    document.getElementById('angle').value = Math.round(shot.angleDeg);
    document.getElementById('power').value = Math.round(shot.power);
    document.getElementById('angle-value').textContent = Math.round(shot.angleDeg);
    document.getElementById('power-value').textContent = Math.round(shot.power);

    // Set weapon if the AI chose one and it's available
    const sel = document.getElementById('weapon-select');
    if (shot.weaponId) {
      const opt = sel.querySelector(`option[value="${shot.weaponId}"]`);
      if (opt) sel.value = shot.weaponId;
    }

    setTimeout(onFire, 500);
  }

  function buildStateSnapshot() {
    return {
      players,
      env:         { wind, gravity },
      terrain:     Terrain,
      canvasWidth: canvas.width,
    };
  }

  // ── Fire ──────────────────────────────────────────────────────────────────
  function onFire() {
    if (state !== 'AIM') return;
    state = 'FIRE';
    document.getElementById('hud').classList.add('hidden');

    const player    = players[activeIdx];
    const angleDeg  = parseFloat(document.getElementById('angle').value);
    const power     = parseFloat(document.getElementById('power').value);
    const weaponId  = document.getElementById('weapon-select').value;
    const weapon    = Weapons.get(weaponId) || Weapons.get('baby-missile');

    Shop.consume(player, weaponId);

    animateShot(player, angleDeg, power, weapon);
  }

  // ── Shot animation ────────────────────────────────────────────────────────
  function animateShot(shooter, angleDeg, power, weapon, startX, startY) {
    const px0 = startX ?? shooter.x;
    const py0 = startY ?? shooter.y;
    const trail = [];
    let impact = null;

    Physics.simulate({
      x: px0, y: py0, angleDeg, power,
      wind, gravity,
      onStep(px, py) {
        trail.push({ x: px, y: py });

        // Off-screen: stop
        if (px < 0 || px > canvas.width || py > canvas.height + 50) return false;

        // Ground impact
        if (py >= Terrain.groundAt(px)) {
          impact = { x: px, y: py };
          return false;
        }

        // Direct tank hit
        const hit = players.find(p =>
          p.hp > 0 && Math.hypot(p.x - px, p.y - py) < 10
        );
        if (hit) {
          impact = { x: px, y: py, tankHit: hit };
          return false;
        }
      }
    });

    // Animate trail frame by frame
    let trailIdx = 0;
    const STEP = 3;

    function frame() {
      redraw();
      ctx.strokeStyle = '#ffcc44';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const start = Math.max(0, trailIdx - 30);
      ctx.moveTo(trail[start].x, trail[start].y);
      for (let i = start + 1; i <= trailIdx; i++) {
        ctx.lineTo(trail[i].x, trail[i].y);
      }
      ctx.stroke();

      // Draw projectile dot
      ctx.beginPath();
      ctx.arc(trail[trailIdx].x, trail[trailIdx].y, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffcc44';
      ctx.fill();

      trailIdx = Math.min(trailIdx + STEP, trail.length - 1);

      if (trailIdx < trail.length - 1) {
        requestAnimationFrame(frame);
      } else {
        onImpact(weapon, impact, shooter);
      }
    }

    requestAnimationFrame(frame);
  }

  // ── Impact ────────────────────────────────────────────────────────────────
  function onImpact(weapon, impact, shooter) {
    if (!impact) {
      nextTurn();
      return;
    }

    const ix = impact.x, iy = impact.y;

    // MIRV: split into sub-projectiles
    if (weapon.warheads) {
      const sub = Weapons.get('missile');
      let pending = weapon.warheads;
      for (let i = 0; i < weapon.warheads; i++) {
        const spreadAngle = 60 + (i / (weapon.warheads - 1)) * 60;  // 60–120°
        setTimeout(() => {
          animateSub(shooter, spreadAngle, 60, sub, ix, iy, () => {
            pending--;
            if (pending === 0) nextTurn();
          });
        }, i * 200);
      }
      return;
    }

    // Carve or fill terrain
    if (weapon.fill) {
      Terrain.fill(ix, iy, weapon.radius);
    } else {
      Terrain.carve(ix, iy, weapon.radius);
    }

    // Apply damage to tanks in blast radius
    players.forEach(p => {
      if (p.hp <= 0) return;
      const dist = Math.hypot(p.x - ix, p.y - iy);
      const dmg  = Weapons.damageAt(weapon, dist);
      if (dmg <= 0) return;

      // Shield absorbs first
      let actualDmg = dmg;
      if (p.shield > 0) {
        const absorbed = Math.min(p.shield, dmg);
        p.shield  -= absorbed;
        actualDmg -= absorbed;
      }

      p.hp -= actualDmg;
      p.lastAttacker = shooter.id;

      if (p.hp <= 0) {
        p.hp = 0;
        killedThisRound.push({ killer: shooter.id, victim: p.id });
      }
    });

    // Sink tanks into new terrain shape
    players.forEach(p => {
      if (p.hp > 0) p.y = Terrain.groundAt(p.x) - 8;
    });

    drawExplosion(ix, iy, weapon.radius, () => nextTurn());
  }

  function animateSub(shooter, angleDeg, power, weapon, x, y, done) {
    const trail = [];
    let impact = null;

    Physics.simulate({
      x, y, angleDeg, power,
      wind, gravity,
      onStep(px, py) {
        trail.push({ x: px, y: py });
        if (px < 0 || px > canvas.width || py > canvas.height + 50) return false;
        if (py >= Terrain.groundAt(px)) { impact = { x: px, y: py }; return false; }
        const hit = players.find(p => p.hp > 0 && Math.hypot(p.x - px, p.y - py) < 10);
        if (hit) { impact = { x: px, y: py }; return false; }
      }
    });

    let idx = 0;
    function frame() {
      redraw();
      ctx.strokeStyle = '#ff8844'; ctx.lineWidth = 1; ctx.beginPath();
      const start = Math.max(0, idx - 20);
      ctx.moveTo(trail[start].x, trail[start].y);
      for (let i = start + 1; i <= idx; i++) ctx.lineTo(trail[i].x, trail[i].y);
      ctx.stroke();
      idx = Math.min(idx + 4, trail.length - 1);
      if (idx < trail.length - 1) { requestAnimationFrame(frame); }
      else {
        if (impact) {
          Terrain.carve(impact.x, impact.y, weapon.radius);
          players.forEach(p => {
            if (p.hp <= 0) return;
            const dist = Math.hypot(p.x - impact.x, p.y - impact.y);
            const dmg  = Weapons.damageAt(weapon, dist);
            p.hp = Math.max(0, p.hp - dmg);
          });
        }
        done();
      }
    }
    requestAnimationFrame(frame);
  }

  // Simple radial explosion flash
  function drawExplosion(x, y, radius, done) {
    let r = 4;
    function frame() {
      redraw();
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0,   'rgba(255,220,100,0.9)');
      grad.addColorStop(0.4, 'rgba(255,100,30,0.7)');
      grad.addColorStop(1,   'rgba(255,50,10,0)');
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      r += radius * 0.08;
      if (r < radius) requestAnimationFrame(frame);
      else { redraw(); done(); }
    }
    requestAnimationFrame(frame);
  }

  // ── Turn / round management ───────────────────────────────────────────────
  function nextTurn() {
    redraw();

    const living = players.filter(p => p.hp > 0);
    if (living.length <= 1) {
      endRound(living[0] || null);
      return;
    }

    activeIdx = (activeIdx + 1) % players.length;
    advanceToLivingPlayer();
    state = 'AIM';
    showHUD();
  }

  function endRound(winner) {
    state = 'ENDROUND';

    const survivors = players.filter(p => p.hp > 0);
    Shop.applyPayouts(players, survivors, killedThisRound);

    if (winner) winner.score++;

    const overlay = document.getElementById('round-end-overlay');
    document.getElementById('round-end-title').textContent =
      winner ? `${winner.name} wins round ${round}!` : `Round ${round} — draw`;

    const scoresEl = document.getElementById('round-scores');
    scoresEl.innerHTML = '';
    players
      .slice()
      .sort((a, b) => b.score - a.score)
      .forEach(p => {
        const row = document.createElement('div');
        row.className = 'score-row';
        row.innerHTML = `<span style="color:${p.colour}">${p.name}</span>
                         <span>${p.score} wins · $${p.cash}</span>`;
        scoresEl.appendChild(row);
      });

    const nextBtn = document.getElementById('next-round-btn');
    if (round >= totalRounds) {
      nextBtn.textContent = 'View Final Scores';
      nextBtn.onclick = endGame;
    } else {
      nextBtn.textContent = 'Next Round';
      nextBtn.onclick = () => { round++; startRound(); };
    }

    overlay.classList.remove('hidden');
  }

  function endGame() {
    document.getElementById('round-end-overlay').classList.add('hidden');
    // For now, restart to the menu
    document.getElementById('menu-overlay').classList.remove('hidden');
    state = 'MENU';
  }

  // ── Render ────────────────────────────────────────────────────────────────
  function redraw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    Terrain.draw(ctx);
    drawTanks();
  }

  function drawTanks() {
    players.forEach(p => {
      if (p.hp <= 0) return;

      const x = p.x, y = p.y;
      const isActive = state === 'AIM' && players[activeIdx] === p;

      // Hull
      ctx.fillStyle = p.colour;
      ctx.fillRect(x - 12, y - 6, 24, 10);

      // Turret barrel (angle from HUD)
      const angle = isActive
        ? parseFloat(document.getElementById('angle').value)
        : 90;
      const rad = angle * Math.PI / 180;
      const bx = Math.cos(rad) * 16;
      const by = -Math.sin(rad) * 16;
      ctx.strokeStyle = p.colour;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, y - 3);
      ctx.lineTo(x + bx, y - 3 + by);
      ctx.stroke();

      // Turret dome
      ctx.beginPath();
      ctx.arc(x, y - 3, 5, Math.PI, 0);
      ctx.fill();

      // HP bar
      const barW = 28, barH = 4;
      ctx.fillStyle = '#333';
      ctx.fillRect(x - barW / 2, y - 16, barW, barH);
      ctx.fillStyle = p.hp > 50 ? '#60e060' : p.hp > 25 ? '#e0c060' : '#e06060';
      ctx.fillRect(x - barW / 2, y - 16, barW * (p.hp / 100), barH);

      // Name label
      ctx.fillStyle = isActive ? p.colour : 'rgba(255,255,255,0.5)';
      ctx.font = '10px Courier New';
      ctx.textAlign = 'center';
      ctx.fillText(p.name, x, y - 20);
    });
  }

  return { init };
})();

window.addEventListener('load', Game.init);
