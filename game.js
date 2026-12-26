// Scorched Again — main game controller
//
// State machine:
//   MENU → CONFIG (inline in MENU) → BUY → DROPPING → AIM → FIRE → RESOLVE → BUY | ENDROUND → ENDGAME
//
// ── Status bar placement principle ──────────────────────────────────────────
// TOP BAR (#top-bar): "What is the state of this battle?"
//   ✓ Battle name, round number, turn cycle   (persistent game context)
//   ✓ All-player roster: names, lives, cash, score
//   ✗ Aim controls, wind readout, action buttons  (use bottom HUD)
//
// BOTTOM HUD (#hud): "What am I about to do?"
//   ✓ Angle, power, weapon, wind, HP, cash   (current-shot parameters)
//   ✓ Fire, Shop, Surrender, Settings        (action triggers)
//   ✗ Other players' stats, battle/round     (use top bar)
//
// Rule: "How is the battle going?" → top bar.
//       "What should I fire?" → bottom HUD.

import * as Weapons from './weapons.js';
import * as Terrain from './terrain.js';
import * as Physics from './physics.js';
import * as AI from './ai.js';
import * as Shop from './shop.js';

  // ── State ────────────────────────────────────────────────────────────────
  let canvas, ctx;
  let state = 'MENU';
  let players = [];
  let activeIdx = 0;
  let round = 1;
  let wind          = 0;
  let windMinKmh    = 0;   // km/h
  let windMaxKmh    = 30;
  let gravity       = 1;
  let tanksPerPlayer = 3;  // lives per player; game ends when a player runs out
  let killedThisRound = [];
  let terrainProfile = 'hilly';
  let aimInternal = 90;   // 0 = right, 90 = up, 179 = left
  let aimDir      = 'R'; // 'R' or 'L' — independent direction, matters at exactly 90°
  let particles       = [];
  let gameLoopId      = null;
  let labelShowTime   = 0;      // Date.now() when current turn started
  let shiftHeld       = false;
  let shiftReleaseTime = null;  // Date.now() when Shift was last released

  // ── Extended state variables ──────────────────────────────────────────────
  let balloonMaxWindKmh  = 20;
  let shotWrap           = 'off';
  let enableDebris       = true;
  let cloudDensity       = 'light';
  let postApocalypse     = false;
  let maxTanksOnScreen   = 6;
  let interestRate       = 0.05;
  let weaponPriceInflation = false;
  let weaponPrices       = {};
  let roundPurchases     = {};
  let scoreMode          = 'battle-wins';
  let turnCycle          = 1;
  let turnsThisCycle     = 0;
  let livingAtCycleStart = 0;

  // ── Audio ─────────────────────────────────────────────────────────────────
  let audioCtx    = null;
  let masterVolume = 0.5;

  // ── Battle name ───────────────────────────────────────────────────────────
  let battleName          = '';
  let generatedBattleName = '';

  // ── Background ────────────────────────────────────────────────────────────
  let bgType   = 'stars'; // 'stars' | 'sunny' | 'cloudy'
  let bgStars  = [];
  let bgClouds = [];

  // ── Flying craft system ───────────────────────────────────────────────────
  let balloons         = [];   // shared array for all craft types
  let floatingMessages = [];
  let flyingCraftEnabled = true;

  // ── FSC (Firing Solution Computer) state ──
  let fscUsedThisTurn = false;
  let fscPicking      = false;   // true when in target-pick mode
  let fscWeaponId     = null;    // which FSC tier is being used

  // ── Multi-tank helpers ────────────────────────────────────────────────────
  // Iterate every individual tank across all players. callback(player, tank, rosterIdx)
  function forEachTank(callback) {
    players.forEach(p => {
      p.tankRoster.forEach((t, ri) => {
        callback(p, t, ri);
      });
    });
  }

  // Find the tank closest to (px, py) within radius. Returns {player, tank, rosterIdx} or null.
  function findTankAt(px, py, radius) {
    let best = null, bestDist = radius;
    forEachTank((player, tank, ri) => {
      if (tank.hp <= 0 || !tank.alive) return;
      const d = Math.hypot(tank.x - px, tank.y - py);
      if (d < bestDist) { bestDist = d; best = { player, tank, rosterIdx: ri }; }
    });
    return best;
  }

  // Apply splash damage at (cx, cy) for a weapon. Handles shields, kills, scoring.
  function applySplashDamage(cx, cy, weapon, shooter) {
    forEachTank((p, tank) => {
      if (tank.hp <= 0 || !tank.alive) return;
      const dist = Math.hypot(tank.x - cx, tank.y - cy);
      const dmg = Weapons.damageAt(weapon, dist);
      if (dmg <= 0) return;
      let actualDmg = dmg;
      if (p.shield > 0) {
        const absorbed = Math.min(p.shield, dmg);
        p.shield -= absorbed;
        actualDmg -= absorbed;
      }
      tank.hp -= actualDmg;
      p.lastAttacker = shooter ? shooter.id : null;
      if (tank.hp <= 0) {
        tank.hp = 0;
        tank.alive = false;
        killedThisRound.push({ killer: shooter ? shooter.id : -1, victim: p.id });
        if (shooter && (scoreMode === 'kills' || scoreMode === 'kills-bonuses')) shooter.score += 10;
        p.killHistory = p.killHistory || [];
        p.killHistory.push({ killedBy: shooter ? shooter.name : 'environment', inRound: round, inCycle: turnCycle });
      }
    });
  }

  // Snap all living tanks to terrain after explosions
  function snapTanksToTerrain() {
    forEachTank((p, tank) => {
      if (tank.hp <= 0 || !tank.alive) return;
      const groundY = Terrain.groundAt(tank.x) - 8;
      if (tank.y >= groundY - 2) tank.y = groundY;
    });
  }

  const BALLOON_PALETTES = [
    ['#e03020', '#f8f8f0'],           // red & white
    ['#2050d0', '#f0d020'],           // blue & yellow
    ['#30a030', '#f8f8f0'],           // green & white
    ['#e06010', '#1a3080'],           // orange & navy
    ['#c020a0', '#f0f040'],           // magenta & yellow
    ['#e03020', '#f0d020', '#2050d0'],// red / yellow / blue
    ['#20a080', '#f0f0f0'],           // teal & white
    ['#e08020', '#6020c0'],           // amber & purple
  ];

  const BANNER_TAUNTS = [
    '{name} is afraid of heights',
    '{name} couldn\'t hit a barn',
    'Nice shot, {name}. Not.',
    '{name} fires blanks',
    '{name} aims like a potato',
    'Surrender now, {name}!',
    '{name} brought a spoon to a tank fight',
    '{name} has never won anything',
  ];

  // ── Active mines (populated by mine field weapons when implemented) ──────
  let activeMines = [];

  // ── Active sweep animations ──────────────────────────────────────────────
  let activeSweeps = [];

  // ── Tank death sequence state ────────────────────────────────────────────
  let diedThisTurn = [];
  let terrain_charred = null; // Uint8Array, set on terrain generate

  // ── Active mud / napalm flows ────────────────────────────────────────────
  let activeMud    = null;   // Float32Array during animation, null otherwise
  let activeNapalm = null;   // Float32Array during animation, null otherwise

  // ── Mushroom cloud state ──────────────────────────────────────────────────
  let mushrooms = [];  // { cx, cy, scale, startTime, duration }

  // ── Fall damage state ─────────────────────────────────────────────────────
  let fallers = [];    // per-tank { p, startY, vy, done }

  // ── Parachute drop-in state ──────────────────────────────────────────────
  let droppers = [];   // per-player { p, dropY, vx, vy, wobblePhase, delay, done }

  // ── Surrender state ───────────────────────────────────────────────────────
  let surrenderPending = false;
  let surrenderTimer   = null;

  // ── Save/load ─────────────────────────────────────────────────────────────
  const SAVE_KEY = 'scorched-again-saves';

  // ── Environment presets ──────────────────────────────────────────────────
  const ENV_PRESETS = {
    'classic':        { terrain: 'hilly',     background: 'sunny',  windPreset: 'mild',   windMin: 0,  windMax: 30,  cloudDensity: 'light', shotWrap: 'off',  postApocalypse: 'off' },
    'mountain-siege': { terrain: 'mountains', background: 'stormy', windPreset: 'strong', windMin: 10, windMax: 60,  cloudDensity: 'medium', shotWrap: 'off', postApocalypse: 'off' },
    'canyon-duel':    { terrain: 'canyon',    background: 'sunny',  windPreset: 'mild',   windMin: 0,  windMax: 30,  cloudDensity: 'light', shotWrap: 'off',  postApocalypse: 'off' },
    'night-raid':     { terrain: 'hilly',     background: 'stars',  windPreset: 'strong', windMin: 10, windMax: 60,  cloudDensity: 'off',   shotWrap: 'off',  postApocalypse: 'off' },
    'wasteland':      { terrain: 'plains',    background: 'stars',  windPreset: 'mild',   windMin: 0,  windMax: 30,  cloudDensity: 'off',   shotWrap: 'off',  postApocalypse: 'on' },
    'chaos':          { terrain: 'chaos',     background: 'stormy', windPreset: 'gale',   windMin: 30, windMax: 100, cloudDensity: 'heavy', shotWrap: 'wrap', postApocalypse: 'on' },
    'alien-front':    { terrain: 'mountains', background: 'stars',  windPreset: 'gale',   windMin: 30, windMax: 100, cloudDensity: 'off',   shotWrap: 'wrap', postApocalypse: 'on' },
  };

  function applyEnvironmentPreset(presetId) {
    const p = ENV_PRESETS[presetId];
    if (!p) return;
    document.getElementById('opt-terrain').value       = p.terrain;
    document.getElementById('opt-background').value     = p.background;
    document.getElementById('opt-wind-preset').value    = p.windPreset;
    document.getElementById('opt-wind-min').value       = p.windMin;
    document.getElementById('opt-wind-max').value       = p.windMax;
    document.getElementById('opt-cloud-density').value  = p.cloudDensity;
    document.getElementById('opt-shot-wrap').value      = p.shotWrap;
    document.getElementById('opt-post-apocalypse').value = p.postApocalypse;
    regenBattleName();
  }

  function resolveEnvironment() {
    const envSel = document.getElementById('opt-environment');
    if (!envSel) return;
    let env = envSel.value;
    if (env === 'random') {
      const keys = Object.keys(ENV_PRESETS);
      env = keys[Math.floor(Math.random() * keys.length)];
    }
    if (ENV_PRESETS[env]) {
      applyEnvironmentPreset(env);
    }
    // 'custom' — leave all controls as the user set them
  }

  // ── Battle name generator ─────────────────────────────────────────────────
  function generateBattleName(profile) {
    const r = arr => arr[Math.floor(Math.random() * arr.length)];

    const tn = r(({
      mountains: ['Peak','Summit','Crag','Pinnacle','Spire','Crown','Ridge','Throne','Citadel','Escarpment','Heights','Rampart'],
      canyon:    ['Hollow','Gulch','Gorge','Chasm','Abyss','Ravine','Rift','Maw','Cleft','Gully','Depths','Cut'],
      hilly:     ['Hill','Rise','Knoll','Mound','Bluff','Heath','Brow','Tor','Fell','Downs','Slope','Moorland'],
      plains:    ['Plain','Flats','Basin','Steppe','Moor','Waste','Expanse','Lowlands','Range','Steppes','Drift'],
      chaos:     ['Ruin','Crucible','Inferno','Maelstrom','Void','Wreckage','Carnage','Hellscape','Fracture','Pyre'],
    })[profile] || ['Ground','Land','Territory','Wasteland','Field']);

    const adj = r(['Iron','Blood','Thunder','Dark','Broken','Crimson','Ash','Stone','Black','Steel','Ghost','Forsaken','Ancient','Shattered','Grim','Blasted','Howling','Burning','Frozen','Cursed','Lost','Scarred','Jagged','Hollow','Dread','Bitter','Fallen','Dire','Ruined','Desolate','Bleak','Withered','Sunken','Scorched','Wrathful','Nameless']);

    const nm = r(['Gorgon','Morn','Drake','Keld','Vex','Thane','Raven','Soren','Holt','Brak','Vorn','Ashen','Dusk','Kane','Thorn','Marr','Fang','Blane','Corvin','Vael','Rael','Dorn','Krath','Sable','Creel','Mael','Thresh','Mord','Frell','Skade','Blunt','Grue','Usk','Wraith']);

    const templates = [
      () => `The Battle of ${adj} ${tn}`,
      () => `The Battle of ${nm}'s ${tn}`,
      () => `The Siege of ${adj} ${tn}`,
      () => `The Siege of ${nm}'s ${tn}`,
      () => `The Fall of ${adj} ${tn}`,
      () => `The Fall of ${nm}'s ${tn}`,
      () => `The Assault on ${adj} ${tn}`,
      () => `Operation ${adj} ${nm}`,
      () => `Operation ${adj} ${tn}`,
      () => `Operation ${nm}`,
      () => `The Last Stand at ${adj} ${tn}`,
      () => `The Last Stand at ${nm}'s ${tn}`,
      () => `The ${nm} Conflict`,
      () => `The ${adj} ${tn} Conflict`,
      () => `The ${adj} Reckoning`,
      () => `${nm}'s Folly`,
      () => `${nm}'s Last Gambit`,
      () => `No Quarter at ${adj} ${tn}`,
      () => `No Quarter at ${nm}'s ${tn}`,
      () => `Death at ${adj} ${tn}`,
      () => `Carnage at ${adj} ${tn}`,
      () => `Blood on ${nm}'s ${tn}`,
      () => `${adj} ${tn}: The Final Hour`,
      () => `${adj} ${tn}: No Quarter`,
      () => `${adj} ${tn}: Last Blood`,
      () => `${nm}'s ${tn}: The Final Hour`,
      () => `The ${adj} Siege`,
      () => `The ${adj} Crucible`,
      () => `The ${adj} Gambit`,
      () => `The Hour of ${adj} ${tn}`,
      () => `Into the ${adj} ${tn}`,
      () => `Beyond the ${adj} ${tn}`,
      () => `Ash and ${tn}`,
      () => `${adj} ${tn} Burns`,
      () => `Twilight at ${adj} ${tn}`,
      () => `The ${nm} Offensive`,
      () => `The ${adj} ${tn} Campaign`,
      () => `The Ruin of ${nm}'s ${tn}`,
      () => `Scorched ${tn}`,
      () => `${nm}'s ${adj} ${tn}`,
    ];

    return r(templates)();
  }

  function regenBattleName() {
    const profile = document.getElementById('opt-terrain').value || 'hilly';
    generatedBattleName = generateBattleName(profile);
    const input = document.getElementById('opt-battle-name');
    input.value = '';
    input.placeholder = generatedBattleName;
  }

  function randomizeTerrain() {
    const profiles = Terrain.profileNames();
    const sel = document.getElementById('opt-terrain');
    sel.value = profiles[Math.floor(Math.random() * profiles.length)];
    regenBattleName();
  }

  // ── Background generator ──────────────────────────────────────────────────
  function generateBackground() {
    const types = ['stars', 'sunny', 'stormy'];
    const sel   = document.getElementById('opt-background');
    const pref  = sel ? sel.value : 'random';
    bgType = pref === 'random' ? types[Math.floor(Math.random() * 3)] : pref;
    // Backward compat: 'cloudy' -> 'stormy'
    if (bgType === 'cloudy') bgType = 'stormy';

    if (bgType === 'stars') {
      bgStars = Array.from({ length: 130 }, () => ({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height * 0.75,
        r: 0.5 + Math.random() * 1.5,
        a: 0.4 + Math.random() * 0.6,
      }));
    } else {
      bgStars = [];
    }

    // Generate clouds based on cloudDensity setting (for all backgrounds)
    const cloudCounts = { light: [2, 4], medium: [5, 9], heavy: [10, 16], off: [0, 0] };
    const [minC, maxC] = cloudCounts[cloudDensity] || [2, 4];
    const numClouds = minC + Math.floor(Math.random() * (maxC - minC + 1));

    if (numClouds > 0 && cloudDensity !== 'off') {
      bgClouds = Array.from({ length: numClouds }, () => {
        const x    = Math.random() * canvas.width;
        const y    = canvas.height * (0.04 + Math.random() * 0.18);
        const base = 28 + Math.random() * 42;   // base puff radius
        const n    = 3 + Math.floor(Math.random() * 3); // body puffs
        const puffs = [];

        // Body row — overlapping circles spread horizontally
        for (let i = 0; i < n; i++) {
          const spread = (i - (n - 1) / 2) * base * 1.1;
          puffs.push({
            dx:  spread + (Math.random() - 0.5) * base * 0.3,
            dy:  (Math.random() - 0.5) * base * 0.25,
            r:   base * (0.75 + Math.random() * 0.5),
            lit: 0.95 + Math.random() * 0.05,  // bright top-body puffs
          });
        }

        // Cap puffs — smaller, sit above the body centre
        const caps = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < caps; i++) {
          const spread = (i - (caps - 1) / 2) * base * 0.75;
          puffs.push({
            dx:  spread + (Math.random() - 0.5) * base * 0.2,
            dy:  -(base * (0.55 + Math.random() * 0.4)),
            r:   base * (0.45 + Math.random() * 0.35),
            lit: 1.0,  // brightest at the top
          });
        }

        // Underside wisps — slightly grey/darker
        const wisps = Math.floor(Math.random() * 3);
        for (let i = 0; i < wisps; i++) {
          puffs.push({
            dx:  (Math.random() - 0.5) * base * n * 0.7,
            dy:  base * (0.35 + Math.random() * 0.3),
            r:   base * (0.25 + Math.random() * 0.2),
            lit: 0.80 + Math.random() * 0.08,  // slightly grey underneath
          });
        }

        // For stormy: use grey tones
        const isStormy = bgType === 'stormy';
        const baseAlpha = isStormy ? 0.70 + Math.random() * 0.20 : 0.82 + Math.random() * 0.14;
        const maxR = puffs.reduce((m, p) => Math.max(m, Math.abs(p.dx) + p.r), 0);
        return { x, y, puffs, alpha: baseAlpha, maxR, stormy: isStormy };
      });
    } else {
      bgClouds = [];
    }
  }

  function drawSky() {
    const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
    if (bgType === 'stars') {
      sky.addColorStop(0, '#0a0a1a');
      sky.addColorStop(1, '#1a1a3a');
    } else if (bgType === 'stormy') {
      sky.addColorStop(0,   '#2a3540');
      sky.addColorStop(0.5, '#3a4550');
      sky.addColorStop(1,   '#4a5560');
    } else { // sunny
      sky.addColorStop(0,   '#1a4a90');
      sky.addColorStop(0.5, '#3a7ac0');
      sky.addColorStop(1,   '#70b0e0');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (bgType === 'stars' && bgStars.length) {
      bgStars.forEach(s => {
        ctx.globalAlpha = s.a;
        ctx.fillStyle   = '#ffffff';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
    }

    // Draw clouds for all backgrounds
    if (bgClouds.length) {
      bgClouds.forEach(c => {
        ctx.globalAlpha = c.alpha;
        c.puffs.forEach(puff => {
          let L;
          if (c.stormy) {
            L = Math.round(puff.lit * 110); // grey storm clouds
          } else {
            L = Math.round(puff.lit * 245);
          }
          const col = c.stormy
            ? `rgb(${L + 10},${L + 10},${L + 20})`
            : `rgb(${L},${L},${Math.min(255, L + 10)})`;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(c.x + puff.dx, c.y + puff.dy, puff.r, 0, Math.PI * 2);
          ctx.fill();
        });
      });
      ctx.globalAlpha = 1;
    }
  }

  // Drift clouds with the wind each frame; wraps at screen edges
  function updateClouds() {
    if (!bgClouds.length || Math.abs(wind) < 0.5) return;
    const dx = wind * 0.08;  // match debris particle drift speed
    bgClouds.forEach(c => {
      c.x += dx;
      if (dx > 0 && c.x - c.maxR > canvas.width) c.x = -c.maxR;
      if (dx < 0 && c.x + c.maxR < 0)            c.x = canvas.width + c.maxR;
    });
  }

  // ── Flying craft system ───────────────────────────────────────────────────

  function generateBannerText() {
    const living = players.filter(p => p.alive);
    if (living.length > 0 && Math.random() < 0.6) {
      const target = living[Math.floor(Math.random() * living.length)];
      const tpl = BANNER_TAUNTS[Math.floor(Math.random() * BANNER_TAUNTS.length)];
      return { text: tpl.replace('{name}', target.name), targetId: target.id };
    }
    return { text: battleName || 'SCORCHED AGAIN', targetId: null };
  }

  function maybeSpawnCraft() {
    if (!flyingCraftEnabled) return;
    if (balloons.filter(b => b.state === 'float').length >= 1) return;

    // Determine eligible craft types based on background
    const eligible = [];
    if (bgType === 'sunny' || bgType === 'stormy') {
      if (Physics.windKmh(wind) < balloonMaxWindKmh) eligible.push('balloon');
      eligible.push('plane');
    }
    if (bgType === 'stars') {
      eligible.push('alien');
    }
    if (!eligible.length) return;

    // Weighted random selection
    const roll = Math.random();
    let type;
    if (eligible.length === 1) {
      type = eligible[0];
    } else if (eligible.includes('balloon') && eligible.includes('plane')) {
      type = roll < 0.65 ? 'balloon' : 'plane';
    } else {
      type = eligible[Math.floor(Math.random() * eligible.length)];
    }

    if (type === 'balloon') {
      const palette = BALLOON_PALETTES[Math.floor(Math.random() * BALLOON_PALETTES.length)];
      let spawnX;
      const kmh = Physics.windKmh(wind);
      if (kmh < 2) {
        spawnX = Math.random() < 0.5 ? -60 : canvas.width + 60;
      } else if (wind > 0) {
        spawnX = -60;
      } else {
        spawnX = canvas.width + 60;
      }
      balloons.push({
        type: 'balloon', x: spawnX, y: canvas.height * (0.06 + Math.random() * 0.24),
        vy: 0, state: 'float', bobPhase: Math.random() * Math.PI * 2,
        bobAmp: 4 + Math.random() * 5, palette,
      });
    } else if (type === 'plane') {
      const dir = Math.random() < 0.5 ? 1 : -1;
      const spawnX = dir > 0 ? -80 : canvas.width + 80;
      const banner = generateBannerText();
      const hasBanner = Math.random() >= 0.10;
      balloons.push({
        type: 'plane', x: spawnX, y: canvas.height * (0.08 + Math.random() * 0.18),
        vy: 0, state: 'float', dir, speed: 1.8 + Math.random() * 0.6,
        hasBanner, bannerText: hasBanner ? banner.text : '',
        bannerTargetId: hasBanner ? banner.targetId : null,
        looping: false, loopPhase: 0, loopTimer: 0,
        nextLoopAt: Date.now() + 10000 + Math.random() * 20000,
      });
    } else if (type === 'alien') {
      const dir = Math.random() < 0.5 ? 1 : -1;
      const spawnX = dir > 0 ? -50 : canvas.width + 50;
      balloons.push({
        type: 'alien', x: spawnX, y: canvas.height * (0.06 + Math.random() * 0.16),
        vy: 0, state: 'float', dir, speed: 2.4 + Math.random() * 0.8,
        sinePhase: Math.random() * Math.PI * 2, baseY: canvas.height * (0.06 + Math.random() * 0.16),
        laserTimer: 0, laserActive: false, laserY: 0,
      });
    }
  }

  // Keep old name as alias for backward compat
  function maybeSpawnBalloon() { maybeSpawnCraft(); }

  function updateBalloons() {
    // Age and cull floating messages each frame
    floatingMessages.forEach(m => m.age++);
    floatingMessages = floatingMessages.filter(m => m.age < m.maxAge);

    if (!balloons.length) return;
    const driftX = wind * 0.07;

    balloons.forEach(b => {
      if (b.state !== 'float') return;

      if (b.state === 'waiting') {
        if (Date.now() > b.waitUntil) {
          b.state = 'float';
          // Re-enter from an edge
          if (b.type === 'plane' || b.type === 'alien') {
            const reverseChance = b.type === 'alien' ? 0.4 : 0.2;
            if (Math.random() < reverseChance) b.dir = -b.dir;
            b.x = b.dir > 0 ? -80 : canvas.width + 80;
            if (b.type === 'plane') {
              const banner = generateBannerText();
              b.hasBanner = Math.random() >= 0.10;
              b.bannerText = b.hasBanner ? banner.text : '';
              b.bannerTargetId = b.hasBanner ? banner.targetId : null;
              b.looping = false;
              b.nextLoopAt = Date.now() + 10000 + Math.random() * 20000;
            }
          } else {
            // Balloon re-enters from opposite side of wind
            b.x = wind > 0 ? -60 : canvas.width + 60;
          }
        }
        return;
      }

      if (b.type === 'balloon' || !b.type) {
        // Original balloon behaviour
        b.x        += driftX;
        b.bobPhase += 0.022;
        const groundBelow  = Terrain.groundAt(b.x);
        const basketBottom = b.y + 32;
        if (groundBelow - basketBottom < 70) {
          b.vy -= 0.30;
        } else if (b.y > canvas.height * 0.44) {
          b.vy -= 0.18;
        } else if (b.y < canvas.height * 0.07) {
          b.vy += 0.10;
        } else {
          b.vy *= 0.90;
        }
        b.vy  = Math.max(-2.2, Math.min(1.2, b.vy));
        b.y  += b.vy;
        b.y   = Math.max(canvas.height * 0.04, Math.min(canvas.height * 0.47, b.y));

        // Off-screen pause
        if (b.x < -60 || b.x > canvas.width + 60) {
          b.state = 'waiting';
          b.waitUntil = Date.now() + 2000 + Math.random() * 3000;
        }
      } else if (b.type === 'plane') {
        // Loop-de-loop for bannerless planes
        if (!b.hasBanner && !b.looping && Date.now() > b.nextLoopAt) {
          b.looping = true;
          b.loopPhase = 0;
        }
        if (b.looping) {
          b.loopPhase += 0.04;
          b.x += b.dir * b.speed * Math.cos(b.loopPhase);
          b.y += -b.speed * 1.5 * Math.sin(b.loopPhase);
          if (b.loopPhase >= Math.PI * 2) {
            b.looping = false;
            b.nextLoopAt = Date.now() + 10000 + Math.random() * 20000;
          }
        } else {
          b.x += b.dir * b.speed;
        }
        // Terrain avoidance
        const groundY = Terrain.groundAt(b.x);
        if (b.y > groundY - 60) b.y = groundY - 60;
        b.y = Math.max(canvas.height * 0.04, Math.min(canvas.height * 0.42, b.y));

        // Off-screen pause
        if ((b.dir > 0 && b.x > canvas.width + 80) || (b.dir < 0 && b.x < -80)) {
          b.state = 'waiting';
          b.waitUntil = Date.now() + 2000 + Math.random() * 3000;
        }
      } else if (b.type === 'alien') {
        b.sinePhase += 0.03;
        b.x += b.dir * b.speed;
        b.y = b.baseY + Math.sin(b.sinePhase) * 30;
        // Terrain avoidance
        const groundY = Terrain.groundAt(b.x);
        if (b.y > groundY - 50) b.y = groundY - 50;
        b.y = Math.max(canvas.height * 0.04, Math.min(canvas.height * 0.35, b.y));

        // Occasional laser (cosmetic)
        b.laserTimer++;
        if (!b.laserActive && b.laserTimer > 120 + Math.random() * 180) {
          b.laserActive = true;
          b.laserTimer = 0;
          b.laserY = Terrain.groundAt(b.x);
        }
        if (b.laserActive && b.laserTimer > 15) {
          b.laserActive = false;
          b.laserTimer = 0;
        }

        // Off-screen pause
        if ((b.dir > 0 && b.x > canvas.width + 50) || (b.dir < 0 && b.x < -50)) {
          b.state = 'waiting';
          b.waitUntil = Date.now() + 2000 + Math.random() * 3000;
        }
      }
    });
  }

  // Draw one balloon at its current position.
  // The bob offset is cosmetic only (not used for collision).
  function drawBalloon(b) {
    const bx = Math.round(b.x);
    const by = Math.round(b.y + Math.sin(b.bobPhase) * (b.bobAmp * 0.25));
    const rx = 22, ry = 30;    // envelope semi-axes (slightly larger)

    // Calculate wind lean
    const kmh = Physics.windKmh(wind);
    let lean = 0;
    if (kmh > 10 && kmh < 20) {
      lean = (kmh - 10) / 10 * 0.08 * (wind > 0 ? 1 : -1);
    } else if (kmh >= 20) {
      lean = (0.08 + (kmh - 20) / 80 * 0.12) * (wind > 0 ? 1 : -1);
    }

    // Apply lean rotation (wind lean or falling tilt) around balloon centre
    const tilt = b.state === 'falling' ? Math.sin(Date.now() * 0.01) * 0.3 + 0.5 : lean;
    if (tilt !== 0) {
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(tilt);
      ctx.translate(-bx, -by);
    }

    // ── Envelope with vertical colour stripes (clipped to ellipse) ──────
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(bx, by, rx, ry, 0, 0, Math.PI * 2);
    ctx.clip();

    const cols   = b.palette;
    const nS     = cols.length * 2;
    const sw     = (rx * 2) / nS;
    for (let i = 0; i < nS; i++) {
      ctx.fillStyle = cols[i % cols.length];
      ctx.fillRect(bx - rx + i * sw, by - ry, sw + 0.5, ry * 2);
    }

    // Top gleam
    const gleam = ctx.createRadialGradient(bx - 7, by - 12, 1, bx - 4, by - 9, 13);
    gleam.addColorStop(0, 'rgba(255,255,255,0.50)');
    gleam.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gleam;
    ctx.fillRect(bx - rx, by - ry, rx * 2, ry * 2);

    ctx.restore();

    // Envelope outline
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth   = 1.5;
    ctx.beginPath();
    ctx.ellipse(bx, by, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    // ── Ropes ────────────────────────────────────────────────────────────
    const ropeTopY  = by + ry * 0.55;
    const basketY   = by + ry + 7;
    const basketW   = 12;
    const ropeAnch  = [[-rx * 0.45, -basketW * 0.5], [rx * 0.45, basketW * 0.5],
                       [-rx * 0.45,  basketW * 0.5], [rx * 0.45, -basketW * 0.5]];
    ctx.strokeStyle = 'rgba(90,55,10,0.75)';
    ctx.lineWidth   = 0.9;
    ropeAnch.forEach(([ex, bx2]) => {
      ctx.beginPath();
      ctx.moveTo(bx + ex, ropeTopY);
      ctx.lineTo(bx + bx2, basketY);
      ctx.stroke();
    });

    // ── Basket ───────────────────────────────────────────────────────────
    ctx.fillStyle   = '#7a5215';
    ctx.fillRect(bx - basketW / 2, basketY, basketW, 8);
    ctx.strokeStyle = 'rgba(0,0,0,0.38)';
    ctx.lineWidth   = 1;
    ctx.strokeRect(bx - basketW / 2, basketY, basketW, 8);
    // Wicker lines
    ctx.strokeStyle = 'rgba(0,0,0,0.20)';
    ctx.lineWidth   = 0.6;
    for (const ly of [basketY + 2.5, basketY + 5]) {
      ctx.beginPath();
      ctx.moveTo(bx - basketW / 2, ly);
      ctx.lineTo(bx + basketW / 2, ly);
      ctx.stroke();
    }

    // Close lean/tilt rotation if applied
    if (tilt !== 0) {
      ctx.restore();
    }
  }

  function drawPlane(b) {
    const px = Math.round(b.x);
    const py = Math.round(b.y);
    const flip = b.dir < 0 ? -1 : 1;

    ctx.save();
    ctx.translate(px, py);
    if (flip < 0) ctx.scale(-1, 1);

    // Fuselage
    ctx.fillStyle = '#ccc';
    ctx.beginPath();
    ctx.ellipse(0, 0, 24, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Wings
    ctx.fillStyle = '#aaa';
    ctx.beginPath();
    ctx.moveTo(-4, -3);
    ctx.lineTo(-10, -16);
    ctx.lineTo(8, -16);
    ctx.lineTo(6, -3);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-4, 3);
    ctx.lineTo(-10, 16);
    ctx.lineTo(8, 16);
    ctx.lineTo(6, 3);
    ctx.closePath();
    ctx.fill();

    // Tail
    ctx.fillStyle = '#999';
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(-28, -10);
    ctx.lineTo(-18, -10);
    ctx.closePath();
    ctx.fill();

    // Cockpit
    ctx.fillStyle = '#5090d0';
    ctx.beginPath();
    ctx.ellipse(14, -1, 6, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Banner (drawn in world-space, not flipped)
    if (b.hasBanner && b.bannerText) {
      const ropeLen = 40;
      const bannerX = px - flip * (28 + ropeLen);
      const bannerY = py + 4;
      // Rope
      ctx.strokeStyle = 'rgba(100,100,100,0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px - flip * 24, py);
      ctx.lineTo(bannerX + (flip > 0 ? 0 : b.bannerText.length * 6), bannerY);
      ctx.stroke();
      // Banner rectangle
      const tw = b.bannerText.length * 6 + 10;
      const bx = flip > 0 ? bannerX - tw : bannerX;
      ctx.fillStyle = 'rgba(255,255,240,0.9)';
      ctx.fillRect(bx, bannerY - 8, tw, 16);
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.strokeRect(bx, bannerY - 8, tw, 16);
      ctx.fillStyle = '#333';
      ctx.font = '10px Courier New';
      ctx.textAlign = 'center';
      ctx.fillText(b.bannerText, bx + tw / 2, bannerY + 3);
    }
  }

  function drawAlienShip(b) {
    const sx = Math.round(b.x);
    const sy = Math.round(b.y);

    ctx.save();
    // Dome
    ctx.fillStyle = '#80c0ff';
    ctx.beginPath();
    ctx.ellipse(sx, sy - 4, 8, 6, 0, Math.PI, 0);
    ctx.fill();
    // Saucer body
    ctx.fillStyle = '#99aacc';
    ctx.beginPath();
    ctx.ellipse(sx, sy, 18, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // Underside glow
    ctx.fillStyle = 'rgba(100,200,255,0.3)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + 3, 12, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Laser beam (cosmetic)
    if (b.laserActive) {
      ctx.save();
      ctx.strokeStyle = 'rgba(100,255,100,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy + 6);
      ctx.lineTo(sx, b.laserY);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBalloons() {
    balloons.forEach(b => {
      if (b.state === 'landed') return;
      if (b.state === 'waiting') return;
      if (b.type === 'plane') drawPlane(b);
      else if (b.type === 'alien') drawAlienShip(b);
      else drawBalloon(b);
    });
  }

  // Floating on-canvas messages (prize announcements etc.)
  function drawMessages() {
    if (!floatingMessages.length) return;
    floatingMessages.forEach(m => {
      const t     = m.age / m.maxAge;
      const alpha = t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45;
      const y     = m.y - m.age * 0.35;   // float upward over time

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font        = 'bold 13px Courier New';
      ctx.textAlign   = 'center';
      ctx.lineWidth   = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.fillStyle   = m.colour || '#ffd700';
      ctx.strokeText(m.text, m.x, y);
      ctx.fillText(m.text, m.x, y);
      ctx.restore();
    });
  }

  // Animate a balloon falling after being shot; calls done() when it lands.
  function animateBalloonFall(balloon, done) {
    balloon.state = 'falling';
    let vy = -0.8;    // brief upward kick from the hit
    let vx = wind * 0.015;

    function step() {
      vy += 0.35;     // gravity
      vx *= 0.97;     // slight drag
      balloon.x += vx + wind * 0.004;
      balloon.y += vy;

      // Wrap edges
      if (balloon.x < -70) balloon.x = canvas.width  + 70;
      if (balloon.x > canvas.width + 70) balloon.x   = -70;

      const groundY = Terrain.groundAt(balloon.x);
      if (balloon.y + 35 >= groundY) {
        balloon.state = 'landed';
        balloons = balloons.filter(b => b !== balloon);
        redraw();
        done();
        return;
      }

      redraw();
      requestAnimationFrame(step);
    }

    requestAnimationFrame(step);
  }

  // ── Surrender logic ───────────────────────────────────────────────────────
  const SURRENDER_REMARKS = [
    "Rumour has it cowards live longer. Sometimes.",
    "Your enemies will tell this story for years.",
    "Tactical retreat. That's what we'll call it.",
    "Bold move — mostly in a 'completely wrong direction' kind of way.",
    "History is written by the survivors. You will not be writing it.",
    "Every legend needs a cautionary tale. Congratulations.",
    "On the bright side, you can't do worse next time.",
    "They say discretion is the better part of valour. They are wrong.",
    "Your tank thanks you. It was not looking forward to the explosion.",
    "Statistical inevitability finally catches up.",
    "Even the most glorious defeat beats this. Usually.",
    "Some call it strategy. Others call it Thursday.",
    "Future generations will not speak of this. By choice.",
    "Wise? Possibly. Impressive? Absolutely not.",
    "The battlefield salutes your departure with indifference.",
    "An elegant solution to the problem of trying.",
    "Your tank's feelings have been recorded. They are complicated.",
  ];

  function onSurrender() {
    if (state !== 'AIM') return;

    const living  = players.filter(p => p.alive);
    const others  = living.filter(p => p.id !== players[activeIdx].id);
    const remark  = SURRENDER_REMARKS[Math.floor(Math.random() * SURRENDER_REMARKS.length)];
    let full;

    if (others.length === 1) {
      full = `${remark} This hands the win to ${others[0].name}. Hope it was worth it.`;
    } else if (others.length === 0) {
      full = `${remark} Nobody wins. Everyone loses. Impressive achievement.`;
    } else {
      full = remark;
    }

    document.getElementById('surrender-remark').textContent = full;
    document.getElementById('surrender-dialog').classList.remove('hidden');
  }

  // ── In-game settings panel ────────────────────────────────────────────────
  const WIND_PRESETS_S = { none: [0,0], mild: [0,30], strong: [10,60], gale: [30,100] };

  function openSettingsPanel() {
    if (state !== 'AIM') return;

    // Populate player rows
    const rows = document.getElementById('settings-player-rows');
    rows.innerHTML = '';
    players.forEach((p, i) => {
      const row = document.createElement('div');
      row.className = 'player-row';

      const label = document.createElement('span');
      label.textContent = p.name;
      label.style.flex  = '1';
      label.style.color = p.colour;

      const sel = document.createElement('select');
      [{ v: 'human', l: 'Human' }, ...AI.list().map(a => ({ v: a.id, l: a.label }))]
        .forEach(opt => {
          const o = document.createElement('option');
          o.value = opt.v; o.textContent = opt.l;
          if ((p.aiType || 'human') === opt.v) o.selected = true;
          sel.appendChild(o);
        });
      sel.dataset.playerIdx = i;

      row.appendChild(label);
      row.appendChild(sel);
      rows.appendChild(row);
    });

    // Populate wind preset — find which preset matches current min/max (if any)
    const windSel = document.getElementById('settings-wind-preset');
    const matchW  = Object.entries(WIND_PRESETS_S).find(
      ([, v]) => v[0] === windMinKmh && v[1] === windMaxKmh
    );
    windSel.value = matchW ? matchW[0] : 'custom';
    document.getElementById('settings-wind-min').value = windMinKmh;
    document.getElementById('settings-wind-max').value = windMaxKmh;
    document.getElementById('settings-wind-custom')
      .classList.toggle('hidden', windSel.value !== 'custom');

    // Populate gravity preset
    const gravSel = document.getElementById('settings-gravity-preset');
    const knownG  = ['1.62','9.8','19.6','24.8'];
    gravSel.value = knownG.includes(String(gravity)) ? String(gravity) : 'custom';
    document.getElementById('settings-gravity-ms2').value = gravity;
    document.getElementById('settings-gravity-custom')
      .classList.toggle('hidden', gravSel.value !== 'custom');

    document.getElementById('settings-overlay').classList.remove('hidden');
  }

  function applySettings() {
    // Apply player type changes
    document.getElementById('settings-player-rows').querySelectorAll('select').forEach(sel => {
      const i = parseInt(sel.dataset.playerIdx, 10);
      players[i].aiType = sel.value !== 'human' ? sel.value : null;
    });

    // Apply wind changes
    const windSel = document.getElementById('settings-wind-preset').value;
    if (windSel !== 'custom') {
      const p  = WIND_PRESETS_S[windSel] || [0, 30];
      windMinKmh = p[0]; windMaxKmh = p[1];
    } else {
      windMinKmh = Math.max(0, parseInt(document.getElementById('settings-wind-min').value,  10) || 0);
      windMaxKmh = Math.max(windMinKmh, parseInt(document.getElementById('settings-wind-max').value, 10) || 30);
    }
    // Reroll wind immediately with new settings
    wind = randomInitialWind();
    updateWindDisplay();
    drawWindsock();

    // Apply gravity changes
    const gravSel = document.getElementById('settings-gravity-preset').value;
    gravity = gravSel === 'custom'
      ? Math.max(0.1, parseFloat(document.getElementById('settings-gravity-ms2').value) || 9.8)
      : parseFloat(gravSel);

    document.getElementById('settings-overlay').classList.add('hidden');
    redraw();
  }

  function executeSurrender() {
    if (state !== 'AIM') return;
    state = 'FIRE';
    document.getElementById('hud').classList.add('inactive');

    const player = players[activeIdx];
    player.hp = 0;
    killedThisRound.push({ killer: null, victim: player.id });
    player.killHistory = player.killHistory || [];
    player.killHistory.push({ killedBy: 'Surrender', inRound: round, inCycle: turnCycle });

    player.tankRoster.forEach(function(t) { t.hp = 0; t.alive = false; });
    player._deathProcessed = true;
    drawExplosion(player.x, player.y, 30, () => {
      snapTanksToTerrain();
      const living = players.filter(p => p.alive);
      if (living.length <= 1) {
        endRound(living[0] || null);
      } else {
        evolveWind();
        activeIdx = (activeIdx + 1) % players.length;
        advanceToLivingPlayer();
        state = 'AIM';
        showHUD();
      }
    });
  }

  // ── Save / Load ───────────────────────────────────────────────────────────
  function saveGame() {
    const save = {
      v:              1,
      battleName:     battleName,
      savedAt:        new Date().toISOString(),
      savedRound:     round,
      tanksPerPlayer: tanksPerPlayer,
      gravity:        gravity,
      windMinKmh:     windMinKmh,
      windMaxKmh:     windMaxKmh,
      terrainProfile: terrainProfile,
      players: players.map(p => ({
        id:        p.id,
        name:      p.name,
        aiType:    p.aiType,
        colour:    p.colour,
        score:     p.score,
        lives:     p.lives,
        cash:      p.cash,
        inventory: { ...p.inventory },
      })),
    };

    const saves = JSON.parse(localStorage.getItem(SAVE_KEY) || '[]');
    saves.unshift(save);
    saves.splice(10); // keep latest 10
    localStorage.setItem(SAVE_KEY, JSON.stringify(saves));

    const btn = document.getElementById('save-game-btn');
    btn.textContent = '✓ Saved';
    setTimeout(() => { btn.textContent = 'Save Game'; }, 2000);
  }

  function getSaves() {
    return JSON.parse(localStorage.getItem(SAVE_KEY) || '[]');
  }

  function renderSaveList() {
    const saves  = getSaves();
    const list   = document.getElementById('save-list');
    list.innerHTML = '';

    if (!saves.length) {
      list.innerHTML = '<div class="save-empty">No saved games found.</div>';
      return;
    }

    saves.forEach((save, i) => {
      const entry  = document.createElement('div');
      entry.className = 'save-entry';

      const when  = new Date(save.savedAt).toLocaleString(undefined, {
        month: 'short', day: 'numeric', year: 'numeric',
        hour: 'numeric', minute: '2-digit',
      });

      entry.innerHTML = `
        <div class="save-info">
          <strong>${save.battleName || 'Untitled Battle'}</strong>
          <span>${when} · After battle ${save.savedRound} · ${save.tanksPerPlayer || '?'} tank${save.tanksPerPlayer !== 1 ? 's' : ''} each</span>
        </div>
        <div class="save-actions">
          <button class="load-btn">Load</button>
          <button class="delete-btn">×</button>
        </div>`;

      entry.querySelector('.load-btn').addEventListener('click', () => doLoadGame(save));
      entry.querySelector('.delete-btn').addEventListener('click', () => {
        const all = getSaves();
        all.splice(i, 1);
        localStorage.setItem(SAVE_KEY, JSON.stringify(all));
        renderSaveList();
      });

      list.appendChild(entry);
    });
  }

  function doLoadGame(save) {
    battleName      = save.battleName    || '';
    round           = save.savedRound + 1; // start the next round
    tanksPerPlayer  = save.tanksPerPlayer || 3;
    gravity         = save.gravity;
    windMinKmh      = save.windMinKmh;
    windMaxKmh      = save.windMaxKmh;
    terrainProfile  = save.terrainProfile;

    players = save.players.map(p => ({
      ...p,
      hp:               100,
      shield:           0,
      lives:            p.lives !== undefined ? p.lives : tanksPerPlayer,
      x:                0,
      y:                0,
      aiMemory:         {},
      lastAttacker:     null,
      _preferredTarget: null,
    }));

    document.getElementById('menu-overlay').classList.add('hidden');
    document.getElementById('save-list').classList.add('hidden');
    startGameLoop();
    generateBackground();
    startRound();
  }

  // ── Audio (Web Audio API procedural sounds) ───────────────────────────────
  function ensureAudio() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return audioCtx;
  }

  function playSound(type) {
    if (masterVolume === 0) return;
    try {
      const ctx2 = ensureAudio();
      const gain = ctx2.createGain();
      gain.gain.setValueAtTime(masterVolume * 0.5, ctx2.currentTime);
      gain.connect(ctx2.destination);

      switch (type) {
        case 'fire': {
          const osc = ctx2.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(220, ctx2.currentTime);
          osc.frequency.exponentialRampToValueAtTime(80, ctx2.currentTime + 0.15);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.15);
          osc.connect(gain);
          osc.start();
          osc.stop(ctx2.currentTime + 0.15);
          break;
        }
        case 'explosion': {
          const bufSize = ctx2.sampleRate * 0.4;
          const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
          const data = buf.getChannelData(0);
          for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
          const src = ctx2.createBufferSource();
          src.buffer = buf;
          const filter = ctx2.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = 400;
          src.connect(filter);
          filter.connect(gain);
          gain.gain.setValueAtTime(masterVolume, ctx2.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.4);
          src.start();
          break;
        }
        case 'balloon': {
          const osc = ctx2.createOscillator();
          osc.frequency.setValueAtTime(800, ctx2.currentTime);
          osc.frequency.exponentialRampToValueAtTime(200, ctx2.currentTime + 0.08);
          gain.gain.setValueAtTime(masterVolume * 0.6, ctx2.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.08);
          osc.connect(gain);
          osc.start();
          osc.stop(ctx2.currentTime + 0.1);
          break;
        }
        case 'buy': {
          const osc = ctx2.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(1200, ctx2.currentTime);
          osc.frequency.setValueAtTime(1600, ctx2.currentTime + 0.05);
          gain.gain.setValueAtTime(masterVolume * 0.3, ctx2.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.15);
          osc.connect(gain);
          osc.start();
          osc.stop(ctx2.currentTime + 0.15);
          break;
        }
      }
    } catch (e) {}
  }

  // ── Help system ───────────────────────────────────────────────────────────
  function openHelp(tab) {
    const overlay = document.getElementById('help-overlay');
    overlay.classList.remove('hidden');
    renderHelpTab(tab || 'overview');

    document.querySelectorAll('.help-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.help-tab').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderHelpTab(btn.dataset.tab);
      });
    });
  }

  function renderHelpTab(tab) {
    const el = document.getElementById('help-content');
    if (tab === 'overview') {
      el.innerHTML = `
        <p>Scorched Again is a turn-based artillery game. Players take turns aiming and firing at each other. The last tank standing wins the battle.</p>
        <h3>How it works</h3>
        <ul style="margin:8px 0 0 16px;line-height:1.8">
          <li><strong>Turn</strong> — one player aims and fires once</li>
          <li><strong>Round</strong> — every living player takes one turn (a full cycle)</li>
          <li><strong>Battle</strong> — all rounds until one player (or none) is left standing</li>
        </ul>
        <p style="margin-top:8px">Each player has a number of tanks (lives). Lose a tank each time you are eliminated in a battle. The match continues with new battles until only one player has tanks remaining.</p>
        <h3>Controls</h3>
        <ul style="margin:8px 0 0 16px;line-height:1.8">
          <li>Arrow Left/Right — adjust aim angle</li>
          <li>Arrow Up/Down — adjust power</li>
          <li>Space — fire</li>
          <li>Click the angle display — flip direction</li>
          <li>Shop button — buy/sell equipment between turns</li>
        </ul>
        <h3>Economy</h3>
        <p>Earn cash by killing enemies (+$500) and surviving a battle (+$200). Spend it at the Shop on weapons and equipment.</p>`;
    } else if (tab === 'environments') {
      el.innerHTML = `
        <p>Choose an environment preset to set terrain, weather, and battlefield conditions in one click. Select <strong>Custom</strong> to mix and match in Advanced Settings.</p>
        <h3>Classic</h3>
        <p><em>Rolling hills, blue skies, and a gentle breeze. The ideal proving ground.</em></p>
        <p>Hilly terrain with moderate elevation changes. Mild wind keeps shots predictable. A clean, balanced battlefield for learning the game or settling grudges without excuses.</p>
        <h3>Mountain Siege</h3>
        <p><em>Dramatic peaks, howling gales, and storm clouds. Tactical positioning is everything.</em></p>
        <p>Towering asymmetric peaks force players into awkward angles. Strong, shifting winds punish careless aim. Storm clouds obscure the sky. Holding the high ground matters until someone caves it out from under you.</p>
        <h3>Canyon Duel</h3>
        <p><em>Deep ravines and sunny skies. Find the high ground or die trying.</em></p>
        <p>Steep-walled canyons split the battlefield. Shots from the canyon floor have to clear the walls. The high plateaus offer range and visibility at the cost of exposure. Wind is gentle but terrain is unforgiving.</p>
        <h3>Night Raid</h3>
        <p><em>Darkness, stars, and a stiff crosswind. Your enemies are out there somewhere.</em></p>
        <p>Hilly terrain under a starfield with no cloud cover. Strong wind drifts shots sideways in the dark. No rain, no clouds, just the occasional twinkle and the sound of incoming ordnance.</p>
        <h3>Wasteland</h3>
        <p><em>A scorched, cratered plain under a cold night sky. Someone already had a bad day here.</em></p>
        <p>Flat plains terrain offers no cover. The battlefield is pre-cratered before the battle starts, creating improvised cover and hazard in equal measure. Stars overhead, mild wind, no clouds.</p>
        <h3>Chaos</h3>
        <p><em>Total madness. Violent storms, wrapping shots, and a pre-battle bombardment.</em></p>
        <p>Jagged chaos terrain with no flat ground. Gale-force winds constantly evolving. Heavy storm clouds. Shots wrap around the screen edges. The terrain is pre-cratered. Bring a plan and abandon it immediately.</p>
        <h3>Alien Front</h3>
        <p><em>Jagged alien mountains, airless sky, and shots that wrap the globe.</em></p>
        <p>Dramatic mountain terrain under a star-filled alien sky. No atmosphere means no clouds, no debris. Gale-force winds from some alien magnetism. Shots wrap at both edges. The landscape is pre-cratered before battle.</p>`;
    } else if (tab === 'scoring') {
      el.innerHTML = `
        <p>Three scoring modes are available. Points are tallied at the end of each battle.</p>
        <ul style="margin:8px 0 0 16px;line-height:1.8">
          <li><strong>Battle Wins</strong> — 1 point for winning a battle (default)</li>
          <li><strong>Kills</strong> — 10 points per enemy tank destroyed</li>
          <li><strong>Kills + Bonuses</strong> — 10 pts per kill, 5 pts for surviving a battle, 25 pts for a balloon hit</li>
        </ul>`;
    } else if (tab === 'weapons') {
      function dmgRating(d) {
        if (!d || d <= 0) return '-';
        if (d <= 30) return 'Weak';
        if (d <= 60) return 'Moderate';
        if (d <= 150) return 'Strong';
        return 'Devastating';
      }
      function radRating(r) {
        if (!r || r <= 0) return 'None';
        if (r <= 20) return 'Small';
        if (r <= 50) return 'Medium';
        if (r <= 120) return 'Large';
        return 'Massive';
      }
      function weaponDesc(w) {
        if (w.bounce) return 'Bounces off walls and ceiling';
        if (w.warheads) return 'Splits into ' + w.warheads + ' sub-missiles at apex';
        if (w.napalm) return 'Liquid fire flows downhill, burning everything it touches';
        if (w.fill) return 'Fills terrain instead of carving it';
        if (w.mudFlow) return 'Mud flow fills low terrain';
        if (w.burrow) return 'Burrows into ground before detonating';
        if (w.betty) return 'Bounces after impact, chaining explosions';
        if (w.mushroom) return 'Nuclear blast with mushroom cloud';
        if (w.mineField) return 'Splits at apex, embeds ' + w.mineCount + ' mines in terrain';
        if (w.sweep) return 'Clears nearby mines without terrain damage';
        if (w.chute) return 'Passive: reduces fall damage when equipped';
        if (w.repairHp) return 'Restores ' + (w.repairHp >= 100 ? 'full' : 'some') + ' tank HP';
        if (w.shieldHp) return (w.deflects ? 'Deflects projectiles; ' : '') + 'Absorbs incoming damage';
        if (w.recharge) return 'Recharges shield energy';
        if (w.moves) return 'Allows tank repositioning before firing';
        if (w.roller) return 'Rolls downhill after impact';
        return 'Standard explosive projectile';
      }

      var allWeapons = [{ id: 'baby-missile', ...Weapons.get('baby-missile'), unlimited: true }]
        .concat(Weapons.shopList());

      var rows = allWeapons.map(function(w) {
        return '<tr><td>' + w.name + '</td><td>' +
          (w.unlimited ? 'Free' : '$' + w.cost) + '</td><td>' +
          dmgRating(w.damage || w.mineDamage) + '</td><td>' +
          radRating(w.radius || (w.mineRadius ? w.mineRadius : 0) || (w.sweepRadius ? w.sweepRadius : 0)) + '</td><td>' +
          weaponDesc(w) + '</td></tr>';
      }).join('');
      el.innerHTML = '<table><tr><th>Weapon</th><th>Cost</th><th>Damage</th><th>Radius</th><th>Effect</th></tr>' + rows + '</table>';
    } else if (tab === 'history') {
      var history = [];
      try { history = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch (e) {}
      if (!history.length) {
        el.innerHTML = '<p>No match history yet. Complete a match to see results here.</p>';
      } else {
        var rows2 = history.slice(0, 10).map(function(h) {
          var d = new Date(h.date);
          var dateStr = d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          var playerList = (h.players || []).map(function(p) {
            return p.name + ' (' + p.score + 'pt, ' + p.kills + 'k)';
          }).join(', ');
          return '<tr><td>' + dateStr + '</td><td>' + (h.battleName || 'Untitled') + '</td><td>' +
            (h.winner || 'Draw') + '</td><td>' + playerList + '</td></tr>';
        }).join('');
        el.innerHTML = '<table><tr><th>Date</th><th>Battle</th><th>Winner</th><th>Players</th></tr>' + rows2 + '</table>';
      }
    }
  }

  // ── Boot ──────────────────────────────────────────────────────────────────
  function init() {
    canvas = document.getElementById('game-canvas');
    ctx    = canvas.getContext('2d');

    resizeCanvas();
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(resizeCanvas, 250);
    });

    buildMenu();
    document.getElementById('start-btn').addEventListener('click', startGame);

    // Environment preset selector
    document.getElementById('opt-environment').addEventListener('change', e => {
      if (e.target.value !== 'custom' && e.target.value !== 'random') {
        applyEnvironmentPreset(e.target.value);
      }
    });

    // Wind preset → populate min/max; editing min/max → switch to Custom
    const WIND_PRESETS = { none: [0,0], mild: [0,30], strong: [10,60], gale: [30,100] };
    document.getElementById('opt-wind-preset').addEventListener('change', e => {
      const p = WIND_PRESETS[e.target.value];
      if (p) {
        document.getElementById('opt-wind-min').value = p[0];
        document.getElementById('opt-wind-max').value = p[1];
      }
    });
    ['opt-wind-min','opt-wind-max'].forEach(id => {
      document.getElementById(id).addEventListener('input', () => {
        document.getElementById('opt-wind-preset').value = 'custom';
      });
    });

    // Gravity: preset populates the custom input; editing input → Custom
    document.getElementById('opt-gravity').addEventListener('change', e => {
      if (e.target.value !== 'custom') {
        document.getElementById('opt-gravity-ms2').value = e.target.value;
      }
    });
    document.getElementById('opt-gravity-ms2').addEventListener('input', () => {
      document.getElementById('opt-gravity').value = 'custom';
    });
    document.getElementById('fire-btn').addEventListener('click', onFire);
    document.getElementById('use-equipment-btn').addEventListener('click', () => {
      if (state !== 'AIM') return;
      const player = players[activeIdx];
      if (!player || player.aiType) return;
      openEquipmentOverlay(player);
    });
    document.getElementById('equipment-close-btn').addEventListener('click', () => {
      document.getElementById('equipment-overlay').classList.add('hidden');
    });
    document.getElementById('passive-equip-btn').addEventListener('click', () => {
      if (state !== 'AIM') return;
      const player = players[activeIdx];
      if (!player || player.aiType) return;
      openPassiveEquipOverlay(player);
    });
    document.getElementById('passive-equip-close-btn').addEventListener('click', () => {
      document.getElementById('passive-equip-overlay').classList.add('hidden');
    });
    document.getElementById('shop-btn').addEventListener('click', () => {
      if (state !== 'AIM') return;
      const player = players[activeIdx];
      if (!player || player.aiType) return;
      openShopForPlayer(player);
    });
    document.getElementById('surrender-btn').addEventListener('click', onSurrender);
    document.getElementById('surrender-confirm').addEventListener('click', () => {
      document.getElementById('surrender-dialog').classList.add('hidden');
      executeSurrender();
    });
    document.getElementById('surrender-cancel').addEventListener('click', () => {
      document.getElementById('surrender-dialog').classList.add('hidden');
    });

    // ── In-game settings panel ─────────────────────────────────────────────
    document.getElementById('settings-btn').addEventListener('click', openSettingsPanel);
    document.getElementById('settings-apply-btn').addEventListener('click', applySettings);

    // Wind preset → show/hide custom inputs
    document.getElementById('settings-wind-preset').addEventListener('change', e => {
      document.getElementById('settings-wind-custom')
        .classList.toggle('hidden', e.target.value !== 'custom');
    });

    // Gravity preset → show/hide custom input
    document.getElementById('settings-gravity-preset').addEventListener('change', e => {
      document.getElementById('settings-gravity-custom')
        .classList.toggle('hidden', e.target.value !== 'custom');
    });
    document.getElementById('next-round-btn').addEventListener('click', startRound);
    document.getElementById('save-game-btn').addEventListener('click', saveGame);
    document.getElementById('load-game-btn').addEventListener('click', () => {
      const list = document.getElementById('save-list');
      if (list.classList.contains('hidden')) {
        renderSaveList();
        list.classList.remove('hidden');
      } else {
        list.classList.add('hidden');
      }
    });
    document.getElementById('regen-name-btn').addEventListener('click', regenBattleName);
    document.getElementById('opt-terrain').addEventListener('change', regenBattleName);

    document.getElementById('angle').addEventListener('input', onAngleSlider);
    document.getElementById('power').addEventListener('input', e => {
      // Enforce power cap
      if (state === 'AIM' && players[activeIdx]) {
        const maxPower = Math.max(20, players[activeIdx].hp);
        if (parseInt(e.target.value) > maxPower) e.target.value = maxPower;
      }
      document.getElementById('power-value').textContent = e.target.value;
    });
    document.getElementById('angle-indicator').addEventListener('click', flipAimDir);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', e => {
      if (e.key === 'Shift') {
        shiftHeld        = false;
        shiftReleaseTime = Date.now();
      }
    });

    // Advanced settings panel slide
    document.getElementById('advanced-toggle-btn').addEventListener('click', () => {
      const mainOpts = document.getElementById('main-opts');
      const advOpts  = document.getElementById('advanced-opts');
      mainOpts.classList.add('slide-out');
      advOpts.classList.remove('hidden');
      setTimeout(() => advOpts.classList.add('slide-in'), 10);
    });
    document.getElementById('advanced-back-btn').addEventListener('click', () => {
      const mainOpts = document.getElementById('main-opts');
      const advOpts  = document.getElementById('advanced-opts');
      advOpts.classList.remove('slide-in');
      setTimeout(() => {
        advOpts.classList.add('hidden');
        mainOpts.classList.remove('slide-out');
      }, 250);
    });

    // Help system
    document.getElementById('help-btn').addEventListener('click', () => openHelp('overview'));
    document.getElementById('help-close-btn').addEventListener('click', () => {
      document.getElementById('help-overlay').classList.add('hidden');
    });

    // Volume slider
    const volSlider = document.getElementById('settings-volume');
    const volValue  = document.getElementById('settings-volume-value');
    if (volSlider) {
      volSlider.addEventListener('input', e => {
        masterVolume = parseInt(e.target.value, 10) / 100;
        volValue.textContent = e.target.value + '%';
        localStorage.setItem('scorched-volume', e.target.value);
      });
      const savedVol = localStorage.getItem('scorched-volume');
      if (savedVol) {
        masterVolume = parseInt(savedVol, 10) / 100;
        volSlider.value = savedVol;
        volValue.textContent = savedVol + '%';
      }
    }

    // Randomise terrain dropdown and generate initial battle name on page load
    randomizeTerrain();
  }

  // ── Particle system ───────────────────────────────────────────────────────
  function makeParticle(randomX) {
    const entryX = wind >= 0 ? -10 : canvas.width + 10;
    const baseY  = Math.random() * canvas.height * 0.52;
    return {
      x:    randomX ? Math.random() * canvas.width : entryX,
      y:    baseY,
      baseY,                            // centre of vertical oscillation
      w:    3 + Math.random() * 5,      // 3–8 px wide
      h:    1.5 + Math.random() * 1.5,  // 1.5–3 px tall
      rot:  Math.random() * Math.PI,
      spd:  0.5 + Math.random() * 0.9,
      opa:  0.3 + Math.random() * 0.4,  // 0.3–0.7
      phase: Math.random() * Math.PI * 2,  // sine-wave start phase
      freq:  0.02 + Math.random() * 0.04, // oscillation cycles per frame
    };
  }

  function initParticles() {
    particles = Array.from({ length: 13 }, () => makeParticle(true));
  }

  function updateParticles() {
    if (!canvas || Math.abs(wind) < 0.5) return;
    const dx        = wind * 0.1;                       // horizontal px/frame
    const amplitude = Math.min(Math.abs(wind) / 70, 1) * 8; // vertical bob height (0–8 px)
    particles.forEach(p => {
      p.x     += dx * p.spd;
      p.phase += p.freq;
      p.y      = p.baseY + Math.sin(p.phase) * amplitude * p.spd;
      p.rot   += wind * 0.002 * p.spd;
      // Respawn at the upwind edge when particle exits
      if (p.x < -15)               { p.x = canvas.width + 10;  p.baseY = Math.random() * canvas.height * 0.52; p.y = p.baseY; }
      if (p.x > canvas.width + 15) { p.x = -10;                p.baseY = Math.random() * canvas.height * 0.52; p.y = p.baseY; }
    });
  }

  function drawParticles() {
    if (!enableDebris) return;
    if (!particles.length || Math.abs(wind) < 0.5) return;
    // Use a darker colour on blue-sky backgrounds so debris is visible
    const dustColour = bgType === 'stars' ? '#8a6040' : '#3a2010';
    ctx.save();
    particles.forEach(p => {
      ctx.globalAlpha = p.opa;
      ctx.fillStyle = dustColour;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    });
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // ── Windsock ──────────────────────────────────────────────────────────────
  function drawWindsock() {
    const ws = document.getElementById('windsock-canvas');
    if (!ws) return;
    const wc = ws.getContext('2d');
    const W  = ws.width, H = ws.height;
    wc.clearRect(0, 0, W, H);

    const kmh = Physics.windKmh(wind);
    const dir = wind >= 0 ? 1 : -1;
    // Quantise to 10 states (0 = calm, 9 = full gale)
    const st  = Math.min(9, Math.floor(kmh / 10));
    const t   = st / 9;

    const px   = W / 2;
    const topY = H * 0.12;
    const botY = H * 0.95;

    // Pole
    wc.strokeStyle = '#999';
    wc.lineWidth = 2;
    wc.beginPath();
    wc.moveTo(px, botY);
    wc.lineTo(px, topY);
    wc.stroke();

    // Mounting ring
    wc.beginPath();
    wc.arc(px, topY, 4, 0, Math.PI * 2);
    wc.strokeStyle = '#bbb';
    wc.lineWidth = 1.5;
    wc.stroke();

    // Sock angle in canvas coords (y+ is down):
    //   t=0 (calm)  → π/2 (sock hangs straight down)
    //   t=1 (gale)  → 0 (sock extends right) or π (sock extends left)
    const angle = dir === 1
      ? (Math.PI / 2) * (1 - t)
      : (Math.PI / 2) + (Math.PI / 2) * t;

    const sockLen = H * 0.56;
    const openR   = H * 0.14;
    const closedR = H * 0.035;

    const ax   = px, ay = topY;
    const tipX = ax + Math.cos(angle) * sockLen;
    const tipY = ay + Math.sin(angle) * sockLen;

    // Unit vector perpendicular to sock axis
    const perpX = -Math.sin(angle);
    const perpY =  Math.cos(angle);

    const o1x = ax + perpX * openR,     o1y = ay + perpY * openR;
    const o2x = ax - perpX * openR,     o2y = ay - perpY * openR;
    const c1x = tipX + perpX * closedR, c1y = tipY + perpY * closedR;
    const c2x = tipX - perpX * closedR, c2y = tipY - perpY * closedR;

    // Orange gradient along sock length
    const grad = wc.createLinearGradient(ax, ay, tipX, tipY);
    grad.addColorStop(0,    '#e06030');
    grad.addColorStop(0.45, '#c03010');
    grad.addColorStop(0.55, '#ff8844');
    grad.addColorStop(1,    '#ffaa66');

    wc.beginPath();
    wc.moveTo(o1x, o1y);
    wc.lineTo(c1x, c1y);
    wc.lineTo(c2x, c2y);
    wc.lineTo(o2x, o2y);
    wc.closePath();
    wc.fillStyle = grad;
    wc.fill();
    wc.strokeStyle = 'rgba(255,120,60,0.6)';
    wc.lineWidth = 1;
    wc.stroke();

    // Three white stripe marks perpendicular to sock axis
    for (let i = 1; i <= 3; i++) {
      const f  = i / 4;
      const sx = ax + Math.cos(angle) * sockLen * f;
      const sy = ay + Math.sin(angle) * sockLen * f;
      const sr = openR * (1 - f) + closedR * f;
      wc.beginPath();
      wc.moveTo(sx + perpX * sr, sy + perpY * sr);
      wc.lineTo(sx - perpX * sr, sy - perpY * sr);
      wc.strokeStyle = 'rgba(255,255,255,0.45)';
      wc.lineWidth = 1.5;
      wc.stroke();
    }
  }

  // ── Tank label opacity ────────────────────────────────────────────────────
  // Labels show for 5 s at turn start, fade over 1 s.
  // Shift held = full opacity; Shift released = fade from that moment.
  function getLabelOpacity() {
    if (shiftHeld) return 1;
    if (shiftReleaseTime !== null) {
      // Stay full for 2 s after Shift release, then fade over 1 s
      const elapsed = (Date.now() - shiftReleaseTime) / 1000;
      if (elapsed < 2) return 1;
      const f = elapsed - 2;
      return f < 1 ? 1 - f : 0;
    }
    const elapsed = (Date.now() - labelShowTime) / 1000;
    if (elapsed < 5) return 1;
    const f = elapsed - 5;
    return f < 1 ? 1 - f : 0;
  }

  // ── Wind simulation ───────────────────────────────────────────────────────
  const KMH_TO_PHYS = 70 / 100;  // 100 km/h → 70 physics units (max gale)

  function randomInitialWind() {
    const minP = windMinKmh * KMH_TO_PHYS;
    const maxP = windMaxKmh * KMH_TO_PHYS;
    if (maxP === 0) return 0;
    const mag  = minP + Math.random() * (maxP - minP);
    return (Math.random() < 0.5 ? 1 : -1) * mag;
  }

  // Called after each shot resolves. Applies a small bounded random walk so
  // wind drifts gradually — direction changes are possible but never abrupt.
  function evolveWind() {
    const maxP     = windMaxKmh * KMH_TO_PHYS;
    const minP     = windMinKmh * KMH_TO_PHYS;
    if (maxP === 0) return;
    const maxDelta = maxP * 0.2;  // at most 20 % of max range per shot
    wind += (Math.random() * 2 - 1) * maxDelta;
    // Clamp to configured magnitude ceiling
    wind = Math.max(-maxP, Math.min(maxP, wind));
    // Enforce minimum magnitude if set
    if (minP > 0 && Math.abs(wind) < minP) {
      wind = wind >= 0 ? minP : -minP;
    }
  }

  // ── Wind display ──────────────────────────────────────────────────────────
  function updateWindDisplay() {
    const kmh     = Math.round(Physics.windKmh(wind));
    const arrowEl = document.getElementById('wind-arrow');
    const kmhEl   = document.getElementById('wind-kmh');

    const desc = kmh === 0 ? 'calm'
               : kmh <= 10 ? 'light'
               : kmh <= 20 ? 'breezy'
               : kmh <= 40 ? 'windy'
               : kmh <= 60 ? 'strong'
               : kmh <= 80 ? 'gale'
               : 'storm';

    if (kmh < 2) {
      arrowEl.textContent = '';
    } else {
      arrowEl.textContent = wind > 0 ? '▶' : '◀';
    }
    kmhEl.innerHTML = `${kmh} km/h <span style="font-size:1em;font-weight:bold;opacity:0.80">· ${desc}</span>`;
  }

  // ── Game loop (drives particle animation during AIM / DROPPING) ─────────
  function startGameLoop() {
    if (gameLoopId) return;
    (function loop() {
      updateParticles();
      updateClouds();
      updateBalloons();
      if (state === 'DROPPING') {
        updateDroppers();
        redraw();
      } else if (state === 'AIM' || state === 'BOMBING') {
        redraw();
      }
      gameLoopId = requestAnimationFrame(loop);
    })();
  }

  function stopGameLoop() {
    if (gameLoopId) { cancelAnimationFrame(gameLoopId); gameLoopId = null; }
  }

  // ── Aim helpers ───────────────────────────────────────────────────────────
  // Bidirectional slider: value 1 (hard left) = firing left, value 90 = straight up,
  // value 179 (hard right) = firing right.  Formula: aimInternal = 180 − sliderValue.
  function updateAimDisplay() {
    const disp = aimInternal <= 90 ? aimInternal : 180 - aimInternal;
    // Derive direction from angle position — no separate state required
    aimDir = aimInternal <= 90 ? 'R' : 'L';
    document.getElementById('angle-readout').textContent = disp + '°';
    document.getElementById('angle').value = 180 - aimInternal;  // map to slider position
    document.getElementById('angle-dir-l').classList.toggle('active', aimDir === 'L');
    document.getElementById('angle-dir-r').classList.toggle('active', aimDir === 'R');
    redraw();
  }

  function flipAimDir() {
    if (state !== 'AIM') return;
    // Mirror across vertical axis; at exactly 90° nudge left so flip is visible
    aimInternal = aimInternal === 90 ? 91 : 180 - aimInternal;
    updateAimDisplay();
  }

  function onAngleSlider(e) {
    // Slider position → aimInternal: centre (90) = straight up
    aimInternal = Math.max(1, Math.min(179, 180 - parseInt(e.target.value, 10)));
    updateAimDisplay();
  }

  function onKeyDown(e) {
    if (e.key === 'Shift') {
      shiftHeld        = true;
      shiftReleaseTime = null;
      return;
    }
    if (state !== 'AIM') return;
    if (players[activeIdx] && players[activeIdx].aiType) return;

    // Block input during FSC target-pick (Escape handled by its own listener)
    if (fscPicking) return;

    // Fuel movement mode intercepts arrow keys
    if (fuelMoving) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleFuelMove(players[activeIdx], -1);
        return;
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleFuelMove(players[activeIdx], 1);
        return;
      } else if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        endFuelMove();
        return;
      }
      return; // block other keys during fuel move
    }

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      aimInternal = Math.min(179, aimInternal + 1);
      updateAimDisplay();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      aimInternal = Math.max(1, aimInternal - 1);
      updateAimDisplay();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const el = document.getElementById('power');
      const maxPower = Math.max(20, players[activeIdx].hp);
      el.value = Math.min(maxPower, parseInt(el.value, 10) + 1);
      document.getElementById('power-value').textContent = el.value;
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const el = document.getElementById('power');
      el.value = Math.max(1, parseInt(el.value, 10) - 1);
      document.getElementById('power-value').textContent = el.value;
    } else if (e.key === ' ') {
      e.preventDefault();
      onFire();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      cycleTank(e.shiftKey ? -1 : 1);
    }
  }

  // Cycle active tank within the current player's roster
  function cycleTank(dir) {
    const p = players[activeIdx];
    if (!p || p.aiType) return;
    const roster = p.tankRoster;
    const aliveIndices = roster.map((t, i) => t.alive && t.hp > 0 ? i : -1).filter(i => i >= 0);
    if (aliveIndices.length <= 1) return;

    // Save current tank's aim state before switching
    const curTank = roster[p.activeTankIdx];
    if (curTank) {
      curTank.angle    = aimInternal;
      curTank.power    = parseInt(document.getElementById('power').value, 10);
      curTank.weaponId = document.getElementById('weapon-select').value;
    }

    // Find current position in alive list and advance
    const curPos = aliveIndices.indexOf(p.activeTankIdx);
    const nextPos = ((curPos + dir) % aliveIndices.length + aliveIndices.length) % aliveIndices.length;
    p.activeTankIdx = aliveIndices[nextPos];

    // Restore new tank's aim state
    const newTank = roster[p.activeTankIdx];
    aimInternal = newTank.angle || 90;
    updateAimDisplay();
    const powerEl = document.getElementById('power');
    powerEl.value = newTank.power || 50;
    document.getElementById('power-value').textContent = powerEl.value;

    // Restore weapon selection
    const weaponSel = document.getElementById('weapon-select');
    if (newTank.weaponId && weaponSel.querySelector(`option[value="${newTank.weaponId}"]`)) {
      weaponSel.value = newTank.weaponId;
    } else {
      weaponSel.value = 'baby-missile';
    }

    redraw();
  }

  function resizeCanvas() {
    canvas.width  = canvas.clientWidth;
    canvas.height = canvas.clientHeight;

    if (state === 'MENU') return;

    if (state === 'AIM' || state === 'ENDROUND') {
      // Full refresh: new canvas size means new terrain, background, and particle positions
      Terrain.generate(canvas.width, canvas.height, terrainProfile);
      generateBackground();
      initParticles();
      placeRanks();
      if (state === 'AIM') {
        updateAimDisplay();
        updateWindDisplay();
        drawWindsock();
      }
    }

    redraw();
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

      const tanksInput = document.createElement('input');
      tanksInput.type = 'number';
      tanksInput.min = 1;
      tanksInput.max = 10;
      tanksInput.value = p.tanks || '';
      tanksInput.placeholder = '—';
      tanksInput.title = 'Tanks for this player (blank = use global setting)';
      tanksInput.className = 'player-tanks-input';
      tanksInput.addEventListener('input', e => {
        var v = parseInt(e.target.value, 10);
        if (v >= 1 && v <= 10) { playerDefs[i].tanks = v; }
        else { delete playerDefs[i].tanks; }
      });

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
      row.appendChild(tanksInput);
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
    resolveEnvironment();
    tanksPerPlayer = parseInt(document.getElementById('opt-tanks').value, 10) || 3;
    terrainProfile = document.getElementById('opt-terrain').value || 'hilly';
    const nameInput  = document.getElementById('opt-battle-name').value.trim();
    battleName       = nameInput || generatedBattleName;
    const startCash  = parseInt(document.getElementById('opt-starting-cash').value, 10) || 0;
    const packBudget = parseInt(document.getElementById('opt-weapon-pack').value, 10) || 0;
    generateBackground();
    windMinKmh  = Math.max(0, parseInt(document.getElementById('opt-wind-min').value, 10) || 0);
    windMaxKmh  = Math.max(windMinKmh, parseInt(document.getElementById('opt-wind-max').value, 10) || 30);
    const gravSel = document.getElementById('opt-gravity').value;
    gravity = gravSel === 'custom'
      ? Math.max(0.1, parseFloat(document.getElementById('opt-gravity-ms2').value) || 9.8)
      : parseFloat(gravSel);

    // Read new advanced settings
    flyingCraftEnabled   = document.getElementById('opt-flying-craft').value !== 'off';
    balloonMaxWindKmh    = parseInt(document.getElementById('opt-balloon-wind').value, 10) || 20;
    shotWrap             = document.getElementById('opt-shot-wrap').value;
    enableDebris         = document.getElementById('opt-debris').value !== 'off';
    cloudDensity         = document.getElementById('opt-cloud-density').value;
    postApocalypse       = document.getElementById('opt-post-apocalypse').value === 'on';
    maxTanksOnScreen     = parseInt(document.getElementById('opt-max-tanks').value, 10) || 6;
    interestRate         = Math.max(0, Math.min(20, parseInt(document.getElementById('opt-interest-rate').value, 10) || 5)) / 100;
    weaponPriceInflation = document.getElementById('opt-price-inflation').value === 'on';
    weaponPrices         = {};
    scoreMode            = document.getElementById('opt-score-mode').value;
    roundPurchases       = {};

    // Validate maxTanksOnScreen vs player count
    const nPlayers = playerDefs.length;
    if (maxTanksOnScreen % nPlayers !== 0) {
      const lower = Math.floor(maxTanksOnScreen / nPlayers) * nPlayers || nPlayers;
      const upper = Math.ceil(maxTanksOnScreen / nPlayers) * nPlayers;
      const correction = Math.abs(lower - maxTanksOnScreen) <= Math.abs(upper - maxTanksOnScreen) ? lower : upper;
      const yes = confirm(`Max tanks on screen (${maxTanksOnScreen}) is not a multiple of player count (${nPlayers}).\n\nCorrect to ${correction}?`);
      if (yes) {
        maxTanksOnScreen = correction;
        document.getElementById('opt-max-tanks').value = correction;
      }
    }

    players = playerDefs.map((def, i) => {
      const p = {
        id:          i,
        name:        def.name || `Player ${i + 1}`,
        aiType:      def.type !== 'human' ? def.type : null,
        colour:      PLAYER_COLOURS[i % PLAYER_COLOURS.length],
        lives:       def.tanks || tanksPerPlayer,
        totalTanks:  def.tanks || tanksPerPlayer,
        cash:        startCash,
        inventory:   Shop.initialInventory(),
        score:       0,
        killHistory: [],
        aiMemory:  {},
        lastAttacker: null,
        _preferredTarget: null,
        activeChuteId: null,
        chuteUsedThisTurn: false,
        shield:      0,
        deflector:   false,
        burning:     false,
        // ── Multi-tank roster ──
        tankRoster:    [{ x: 0, y: 0, hp: 100, alive: true, angle: 90, power: 50, weaponId: 'baby-missile' }],
        activeTankIdx: 0,
      };
      // Convenience getters/setters that delegate to the active tank in the roster
      Object.defineProperty(p, 'x', {
        get() { const t = this.tankRoster[this.activeTankIdx]; return t ? t.x : 0; },
        set(v) { const t = this.tankRoster[this.activeTankIdx]; if (t) t.x = v; },
        enumerable: true, configurable: true,
      });
      Object.defineProperty(p, 'y', {
        get() { const t = this.tankRoster[this.activeTankIdx]; return t ? t.y : 0; },
        set(v) { const t = this.tankRoster[this.activeTankIdx]; if (t) t.y = v; },
        enumerable: true, configurable: true,
      });
      Object.defineProperty(p, 'hp', {
        get() { const t = this.tankRoster[this.activeTankIdx]; return t ? t.hp : 0; },
        set(v) { const t = this.tankRoster[this.activeTankIdx]; if (t) t.hp = v; },
        enumerable: true, configurable: true,
      });
      Object.defineProperty(p, 'alive', {
        get() { return this.tankRoster.some(t => t.alive && t.hp > 0); },
        set(v) {
          const t = this.tankRoster[this.activeTankIdx];
          if (t) t.alive = v;
        },
        enumerable: true, configurable: true,
      });
      return p;
    });

    round = 1;
    giveStarterPack(packBudget);
    document.getElementById('menu-overlay').classList.add('hidden');
    startGameLoop();
    startRound();
  }

  // Give every player the same randomly-assembled weapon pack worth up to `budget`.
  // Pack value is not deducted from their cash.
  function giveStarterPack(budget) {
    if (!budget || budget <= 0) return;

    const pool = Weapons.shopList().filter(w => !w.utility && w.cost <= budget);
    if (!pool.length) return;

    // Fisher-Yates shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    // Fill up to budget, picking random quantities (1-3 of each)
    const pack = {};
    let remaining = budget;
    for (const w of pool) {
      if (w.cost > remaining) continue;
      const maxQty = Math.min(3, Math.floor(remaining / w.cost));
      const qty    = 1 + Math.floor(Math.random() * maxQty);
      pack[w.id]   = qty;
      remaining   -= w.cost * qty;
      if (remaining < Math.min(...pool.map(x => x.cost))) break;
    }

    // Apply identical pack to every player
    players.forEach(p => {
      Object.entries(pack).forEach(([id, qty]) => {
        p.inventory[id] = (p.inventory[id] || 0) + qty;
      });
    });
  }

  // ── Round lifecycle ───────────────────────────────────────────────────────
  function startRound() {
    document.getElementById('round-end-overlay').classList.add('hidden');

    wind = randomInitialWind();
    killedThisRound = [];
    activeMines     = [];
    initParticles();
    balloons        = [];
    floatingMessages = [];

    // Build tank rosters for each living player
    const numLivingPlayers = players.filter(p => p.lives > 0).length;
    players.forEach(p => {
      if (p.lives > 0) {
        const slots = Math.max(1, Math.min(p.lives, Math.floor(maxTanksOnScreen / (numLivingPlayers || 1))));
        p.tankRoster = Array.from({ length: slots }, () => ({
          x: 0, y: 0, hp: 100, alive: true,
          angle: 90, power: 50, weaponId: 'baby-missile',
        }));
        p.activeTankIdx = 0;
        p.shield = 0; p.deflector = false; p.burning = false; p._deathProcessed = false;
      } else {
        p.tankRoster = [{ x: 0, y: 0, hp: 0, alive: false, angle: 90, power: 50, weaponId: 'baby-missile' }];
        p.activeTankIdx = 0;
      }
    });

    // Reset turn cycle tracking
    turnCycle          = 1;
    turnsThisCycle     = 0;
    livingAtCycleStart = players.filter(p => p.lives > 0).length;

    Terrain.generate(canvas.width, canvas.height, terrainProfile);
    terrain_charred = new Uint8Array(canvas.width);
    diedThisTurn = [];
    placeRanks();

    // Spawn 0 or 1 balloon at round start (40% chance)
    const startBalloons = Math.random() < 0.4 ? 1 : 0;
    for (let i = 0; i < startBalloons; i++) maybeSpawnBalloon();

    redraw();

    activeIdx = 0;

    if (postApocalypse) {
      beginBombardment(() => {
        redraw();
        beginBuyPhase();
      });
      return;
    }

    beginBuyPhase();
  }

  function placeRanks() {
    // Only place players who still have tanks
    const active = players.filter(p => p.lives > 0);
    const n      = active.length;
    const margin = canvas.width * 0.08;
    const usableWidth = canvas.width - margin * 2;

    active.forEach((p, i) => {
      const zoneStart = margin + (usableWidth / n) * i;
      const zoneEnd   = margin + (usableWidth / n) * (i + 1);
      const zoneW     = zoneEnd - zoneStart;
      const rosterCount = p.tankRoster.filter(t => t.alive).length;

      p.tankRoster.forEach((t, ti) => {
        if (!t.alive) return;
        // Space tanks evenly within the player's zone
        const spacing = zoneW / (rosterCount + 1);
        const aliveIdx = p.tankRoster.slice(0, ti + 1).filter(tt => tt.alive).length;
        t.x = zoneStart + spacing * aliveIdx;
        t.y = Terrain.groundAt(t.x) - 8;
      });
    });
  }

  // ── Buy phase ─────────────────────────────────────────────────────────────
  let buyQueue = [];

  function beginBuyPhase() {
    // AI auto-buys; humans can open the shop manually via the Shop button
    players.filter(p => p.lives > 0 && p.aiType).forEach(p => autoBuy(p));
    // Reset round purchases for inflation tracking
    roundPurchases = {};
    // Jump straight to drop phase — human players use the Shop button during aim
    beginDropPhase();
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

  function openShopForPlayer(player) {
    Shop.open(player, () => {
      // After shop closes, re-show HUD
      showHUD();
    }, (weaponId, qty) => {
      // Track purchases for price inflation
      roundPurchases[weaponId] = (roundPurchases[weaponId] || 0) + qty;
    });
  }

  // ── Parachute drop-in phase ───────────────────────────────────────────────
  function beginDropPhase() {
    state = 'DROPPING';
    setTopBarVisible(true);
    updateTopBar();

    // Position all tanks just above the top of the screen; each will fall to its
    // terrain-computed y position.  placeRanks() already set tank.x and tank.y, so
    // we just need a temporary drop y-coordinate per dropper.
    const active = players.filter(p => p.lives > 0);
    let dropIdx = 0;
    droppers = [];
    active.forEach(p => {
      p.tankRoster.forEach((tank, ti) => {
        if (!tank.alive) return;
        const startY = -70 - dropIdx * 15;
        tank.y = startY;
        droppers.push({
          p,
          tank,
          dropY:        startY,
          vx:           0,
          vy:           0.6,
          wobblePhase:  Math.random() * Math.PI * 2,
          delay:        dropIdx * 18,
          frameCount:   0,
          done:         false,
        });
        dropIdx++;
      });
    });
  }

  function updateDroppers() {
    if (!droppers.length) return;

    const windPx    = wind * 0.012;  // subtle horizontal drift from wind
    const terminalV = 3.5;           // px/frame top speed
    const gravity_d = 0.08;          // px/frame² drop acceleration

    droppers.forEach(d => {
      if (d.done) return;

      d.frameCount++;
      if (d.frameCount <= d.delay) return;  // still waiting

      // Accelerate downward, drift sideways with wind + wobble
      d.vy = Math.min(d.vy + gravity_d, terminalV);
      d.vx += (windPx - d.vx) * 0.04;        // lag toward wind speed
      d.wobblePhase += 0.07;

      const tank = d.tank || d.p.tankRoster[d.p.activeTankIdx];
      d.dropY += d.vy;
      tank.x  += d.vx + Math.sin(d.wobblePhase) * 0.4;

      // Clamp x to canvas so wind doesn't push off-screen
      tank.x = Math.max(20, Math.min(canvas.width - 20, tank.x));

      const groundY = Terrain.groundAt(tank.x) - 8;

      if (d.dropY >= groundY) {
        // Landed — snap to terrain
        d.dropY = groundY;
        tank.y  = groundY;
        d.done  = true;
      } else {
        tank.y = d.dropY;
      }
    });

    // All down? Transition to aim phase.
    if (droppers.every(d => d.done)) {
      droppers = [];
      beginAimPhase();
    }
  }

  // ── Fall damage system ───────────────────────────────────────────────────
  // Check if any living tanks are now airborne after terrain was carved.
  // Returns a Promise that resolves after all fall animations complete.
  function checkFallDamage(done) {
    const newFallers = [];
    forEachTank((p, tank, ri) => {
      if (tank.hp <= 0 || !tank.alive) return;
      const groundY = Terrain.groundAt(tank.x) - 8;
      if (tank.y < groundY - 2) {
        // Tank is airborne — ground was carved from beneath
        newFallers.push({ p, tank, rosterIdx: ri, startY: tank.y, vy: 2, done: false });
      }
    });

    if (newFallers.length === 0) {
      if (done) done();
      return;
    }

    fallers = newFallers;
    animateFallers(done);
  }

  function animateFallers(done) {
    function step() {
      let allDone = true;
      fallers.forEach(f => {
        if (f.done) return;
        const tank = f.tank || f.p.tankRoster[f.rosterIdx || f.p.activeTankIdx];
        f.vy += 0.15;
        tank.y += f.vy;
        const groundY = Terrain.groundAt(tank.x) - 8;
        if (tank.y >= groundY) {
          tank.y = groundY;
          f.done = true;
          // Apply fall damage (parachute may reduce)
          const PX_PER_M = canvas.width / 1000;
          const fallHeight_m = (groundY - f.startY) / PX_PER_M;
          const damage = Math.floor(fallHeight_m * (gravity / 9.8) * 1.5);
          if (damage > 0 && tank.hp > 0) {
            // Temporarily point activeTankIdx at the falling tank so applyFallDamage works
            const savedIdx = f.p.activeTankIdx;
            if (f.rosterIdx !== undefined) f.p.activeTankIdx = f.rosterIdx;
            f.chuteDeployed = applyFallDamage(f.p, damage);
            f.p.activeTankIdx = savedIdx;
            tank.hp = Math.max(0, tank.hp);
            if (tank.hp <= 0) {
              tank.hp = 0;
              tank.alive = false;
              // Award kill to last attacker if any
              if (f.p.lastAttacker !== null && f.p.lastAttacker !== undefined) {
                killedThisRound.push({ killer: f.p.lastAttacker, victim: f.p.id });
                const killer = players.find(k => k.id === f.p.lastAttacker);
                if (killer && (scoreMode === 'kills' || scoreMode === 'kills-bonuses')) {
                  killer.score += 10;
                }
              }
              f.p.killHistory = f.p.killHistory || [];
              f.p.killHistory.push({ killedBy: 'Fall damage', inRound: round, inCycle: turnCycle });
            }
          }
        } else {
          allDone = false;
        }
      });

      redraw();
      if (allDone) {
        fallers = [];
        if (done) done();
      } else {
        requestAnimationFrame(step);
      }
    }
    requestAnimationFrame(step);
  }

  // ── Aim phase ─────────────────────────────────────────────────────────────
  function beginAimPhase() {
    state = 'AIM';
    advanceToLivingPlayer();
    showHUD();
  }

  function advanceToLivingPlayer() {
    let tries = 0;
    while ((!players[activeIdx].alive || players[activeIdx].lives <= 0) && tries < players.length) {
      activeIdx = (activeIdx + 1) % players.length;
      tries++;
    }
    // Ensure activeTankIdx points to a living tank in the roster
    const p = players[activeIdx];
    if (p && p.tankRoster) {
      const curTank = p.tankRoster[p.activeTankIdx];
      if (!curTank || !curTank.alive || curTank.hp <= 0) {
        const firstAlive = p.tankRoster.findIndex(t => t.alive && t.hp > 0);
        if (firstAlive >= 0) p.activeTankIdx = firstAlive;
      }
    }
  }

  function showHUD() {
    const player = players[activeIdx];
    player.chuteUsedThisTurn = false;
    fscUsedThisTurn = false;
    fscPicking      = false;
    fscWeaponId     = null;
    document.getElementById('hud').classList.remove('invisible', 'inactive');
    document.getElementById('player-name').textContent   = player.name;
    document.getElementById('player-health').textContent = `HP: ${player.hp}`;
    document.getElementById('player-cash').textContent   = `$${player.cash}`;
    document.getElementById('player-score').textContent  = `Score: ${player.score}`;
    document.getElementById('turn-cycle-display').textContent = '';

    // Life icons with kill history tooltips
    const totalTanks = player.totalTanks || tanksPerPlayer;
    if (totalTanks > 10) {
      document.getElementById('player-lives').innerHTML =
        `<span class="lives-count">${player.lives}/${totalTanks}</span>`;
    } else {
      const history = player.killHistory || [];
      let livesHTML = '';
      for (let i = 0; i < player.lives; i++) {
        livesHTML += `<span class="life-icon alive" title="Alive">■</span>`;
      }
      const deadCount = totalTanks - player.lives;
      for (let i = 0; i < deadCount; i++) {
        const h = history[i];
        const tip = h ? `Killed by ${h.killedBy} in Round ${h.inCycle}` : 'Destroyed';
        livesHTML += `<span class="life-icon dead" title="${tip}">✕</span>`;
      }
      document.getElementById('player-lives').innerHTML = livesHTML;
    }

    // Show/hide shop and equipment buttons based on AI status
    const shopBtn = document.getElementById('shop-btn');
    if (shopBtn) shopBtn.classList.toggle('hidden', !!player.aiType);
    const equipBtn = document.getElementById('use-equipment-btn');
    if (equipBtn) equipBtn.classList.toggle('hidden', !!player.aiType);
    const passiveBtn = document.getElementById('passive-equip-btn');
    if (passiveBtn) passiveBtn.classList.toggle('hidden', !!player.aiType);

    updateWindDisplay();
    drawWindsock();
    labelShowTime    = Date.now();
    shiftReleaseTime = null;
    populateWeaponSelect(player);

    // Restore aim from the active tank's per-tank memory
    const activeTank = player.tankRoster[player.activeTankIdx];
    aimInternal = activeTank ? activeTank.angle : (player.lastAimInternal !== undefined ? player.lastAimInternal : 90);
    const lastPower = activeTank ? activeTank.power : (player.lastPower !== undefined ? player.lastPower : 50);
    document.getElementById('power').value = lastPower;
    document.getElementById('power-value').textContent = lastPower;
    updateAimDisplay();

    // Apply power cap based on HP
    updatePowerCap(player);

    // Restore last weapon selection from per-tank memory
    const lastWeaponId = activeTank ? activeTank.weaponId : player.lastWeaponId;
    if (lastWeaponId) {
      const sel = document.getElementById('weapon-select');
      const opt = sel.querySelector(`option[value="${lastWeaponId}"]`);
      if (opt) sel.value = lastWeaponId;
    }

    // Update top bar
    setTopBarVisible(true);
    updateTopBar();

    // AI takes its turn automatically after a short delay
    if (player.aiType) {
      setTimeout(() => aiTakeTurn(player), 800);
    }
  }

  // ── Top status bar ─────────────────────────────────────────────────────────
  function updateTopBar() {
    var topBar = document.getElementById('top-bar');
    if (!topBar) return;

    document.getElementById('top-battle-name').textContent = battleName ? 'Battle: ' + battleName : '';
    document.getElementById('top-round').textContent = 'Round ' + turnCycle;
    document.getElementById('top-turn-cycle').textContent = turnCycle > 1 ? 'Cycle ' + turnCycle : '';

    var centre = document.getElementById('top-bar-centre');
    centre.innerHTML = '';
    players.forEach(function(p, i) {
      var tile = document.createElement('div');
      tile.className = 'top-player-tile' + (i === activeIdx ? ' active-player' : '');
      tile.style.color = p.colour;

      var swatch = document.createElement('span');
      swatch.className = 'top-colour-swatch';
      swatch.style.background = p.colour;

      var name = document.createElement('span');
      name.textContent = p.name.length > 10 ? p.name.slice(0, 10) + '\u2026' : p.name;

      var tanks = document.createElement('span');
      var totalT = p.totalTanks || tanksPerPlayer;
      if (totalT > 6) {
        tanks.textContent = p.lives + '/' + totalT;
      } else {
        for (var t = 0; t < totalT; t++) {
          var icon = document.createElement('span');
          icon.className = 'top-tank-icon' + (t < p.lives ? '' : ' dead');
          icon.textContent = t < p.lives ? '\u25A0' : '\u25A1';
          tanks.appendChild(icon);
        }
      }

      var cash = document.createElement('span');
      cash.textContent = '$' + p.cash.toLocaleString();

      var score = document.createElement('span');
      score.textContent = p.score + 'pt';

      tile.appendChild(swatch);
      tile.appendChild(name);
      tile.appendChild(tanks);
      tile.appendChild(cash);
      tile.appendChild(score);
      centre.appendChild(tile);
    });
  }

  function setTopBarVisible(visible) {
    var topBar = document.getElementById('top-bar');
    if (topBar) {
      if (visible) {
        topBar.classList.remove('invisible');
      } else {
        topBar.classList.add('invisible');
      }
    }
  }

  // ── Power cap based on HP ──────────────────────────────────────────────────
  function updatePowerCap(player) {
    const maxPower = Math.max(20, player.hp);
    const powerSlider = document.getElementById('power');
    powerSlider.max = maxPower;
    if (parseInt(powerSlider.value) > maxPower) {
      powerSlider.value = maxPower;
      document.getElementById('power-value').textContent = maxPower;
    }
    // Visual gradient: blue up to maxPower%, grey above
    const maxPct = (maxPower / 100) * 100;
    powerSlider.style.background = `linear-gradient(to right, #4a9eff 0%, #4a9eff ${maxPct}%, #444 ${maxPct}%, #444 100%)`;
  }

  // ── Equipment overlay ────────────────────────────────────────────────────
  function openEquipmentOverlay(player) {
    const overlay = document.getElementById('equipment-overlay');
    const itemsEl = document.getElementById('equipment-items');
    overlay.classList.remove('hidden');

    function refresh() {
      itemsEl.innerHTML = '';
      // List utility items that have repairHp, fuel, shields, recharge, or FSC
      const usableItems = Object.keys(player.inventory).filter(id => {
        const w = Weapons.get(id);
        return w && w.utility && (w.repairHp || w.moves || w.shieldHp || w.recharge || w.fsc);
      });

      if (usableItems.length === 0) {
        itemsEl.innerHTML = '<p style="opacity:0.6;font-size:0.85em">No usable equipment available.</p>';
        return;
      }

      usableItems.forEach(id => {
        const w = Weapons.get(id);
        const qty = player.inventory[id] || 0;
        const div = document.createElement('div');
        div.className = 'equip-item';

        div.innerHTML = `<span class="item-name">${w.name}</span><span class="item-qty">x${qty}</span>`;

        const useBtn = document.createElement('button');
        useBtn.textContent = 'Use';

        if (w.repairHp) {
          useBtn.disabled = qty <= 0 || player.hp >= 100;
          useBtn.addEventListener('click', () => {
            if (player.hp >= 100) return;
            player.hp = Math.min(100, player.hp + w.repairHp);
            Shop.consume(player, id);
            document.getElementById('player-health').textContent = `HP: ${player.hp}`;
            updatePowerCap(player);
            refresh();
          });
        } else if (w.moves) {
          useBtn.disabled = qty <= 0;
          useBtn.addEventListener('click', () => {
            document.getElementById('equipment-overlay').classList.add('hidden');
            startFuelMove(player, w);
          });
        } else if (w.shieldHp) {
          useBtn.disabled = qty <= 0 || player.shield >= w.shieldHp;
          useBtn.addEventListener('click', () => {
            player.shield = w.shieldHp;
            player.deflector = !!w.deflects;
            Shop.consume(player, id);
            refresh();
          });
        } else if (w.recharge) {
          useBtn.disabled = qty <= 0 || player.shield <= 0;
          useBtn.addEventListener('click', () => {
            player.shield = Math.min(player.shield + w.recharge, 100);
            Shop.consume(player, id);
            refresh();
          });
        } else if (w.fsc) {
          useBtn.disabled = qty <= 0 || fscUsedThisTurn;
          if (fscUsedThisTurn) useBtn.title = 'Already used this turn';
          useBtn.addEventListener('click', () => {
            fscWeaponId = id;
            document.getElementById('equipment-overlay').classList.add('hidden');
            enterFscTargetPick(player);
          });
        } else {
          useBtn.disabled = true;
        }
        div.appendChild(useBtn);

        // Repair Max button for standard repair kits
        if (w.repairHp && w.repairHp < 100 && qty > 1) {
          const maxBtn = document.createElement('button');
          maxBtn.textContent = 'Repair Max';
          maxBtn.disabled = player.hp >= 100;
          maxBtn.addEventListener('click', () => {
            if (player.hp >= 100) return;
            const kitsNeeded = Math.ceil((100 - player.hp) / w.repairHp);
            const available = player.inventory[id] || 0;
            const toUse = Math.min(kitsNeeded, available);
            for (let i = 0; i < toUse; i++) {
              player.hp = Math.min(100, player.hp + w.repairHp);
              Shop.consume(player, id);
            }
            document.getElementById('player-health').textContent = `HP: ${player.hp}`;
            updatePowerCap(player);
            refresh();
          });
          div.appendChild(maxBtn);
        }

        itemsEl.appendChild(div);
      });
    }

    refresh();
  }

  // ── Fuel can movement state ──────────────────────────────────────────────
  let fuelMoving = false;
  let fuelUsed = 0;
  let fuelMax = 0;

  function startFuelMove(player, fuelItem) {
    var PX_PER_M = canvas.width / 1000;
    fuelMoving = true;
    fuelUsed = 0;
    fuelMax = fuelItem.moves * PX_PER_M;

    // Consume the fuel can
    Shop.consume(player, 'fuel');

    // Show movement hint
    floatingMessages.push({
      text: 'Use arrow keys to move. ' + fuelItem.moves + 'm available.',
      x: player.x,
      y: player.y - 60,
      age: 0,
      maxAge: 180,
      colour: '#44ccff',
    });
    redraw();
  }

  function handleFuelMove(player, direction) {
    if (!fuelMoving) return;
    var PX_PER_M = canvas.width / 1000;
    var stepPx = 5 * PX_PER_M;
    var remaining = fuelMax - fuelUsed;
    if (remaining <= 0) return;

    var movePx = Math.min(stepPx, remaining);
    player.x += direction * movePx;
    // Clamp to canvas
    player.x = Math.max(20, Math.min(canvas.width - 20, player.x));
    player.y = Terrain.groundAt(player.x) - 8;
    fuelUsed += movePx;

    // Check mine proximity at new position
    checkMineProximity();

    updateAimDisplay();
    redraw();

    if (fuelUsed >= fuelMax) {
      endFuelMove();
    }
  }

  function endFuelMove() {
    fuelMoving = false;
    fuelUsed = 0;
    fuelMax = 0;
  }

  // ── FSC target-pick and solution-finding ─────────────────────────────────
  function enterFscTargetPick(player) {
    fscPicking = true;
    canvas.style.cursor = 'crosshair';

    floatingMessages.push({
      text: 'Click a tank to target',
      x: canvas.width / 2,
      y: 40,
      age: 0,
      maxAge: 300,
      colour: '#44ccff',
    });
    redraw();

    // One-shot click handler
    function onCanvasClick(e) {
      if (!fscPicking) { canvas.removeEventListener('click', onCanvasClick); return; }
      const rect = canvas.getBoundingClientRect();
      const mx = (e.clientX - rect.left) * (canvas.width / rect.width);
      const my = (e.clientY - rect.top) * (canvas.height / rect.height);

      // Find closest living tank within 20 px click radius
      // Find closest living tank within click radius
      const targetResult = findTankAt(mx, my, 30);
      const target = targetResult ? targetResult.player : null;

      if (!target) return; // clicked empty space, stay in pick mode

      canvas.removeEventListener('click', onCanvasClick);
      canvas.style.cursor = '';
      fscPicking = false;
      fscUsedThisTurn = true;
      runFscSolver(player, target);
    }

    canvas.addEventListener('click', onCanvasClick);

    // Escape cancels
    function onEscCancel(e) {
      if (e.key === 'Escape' && fscPicking) {
        fscPicking = false;
        canvas.style.cursor = '';
        canvas.removeEventListener('click', onCanvasClick);
        document.removeEventListener('keydown', onEscCancel);
      }
    }
    document.addEventListener('keydown', onEscCancel);
  }

  function runFscSolver(player, target) {
    const fsc = Weapons.get(fscWeaponId);
    if (!fsc) return;

    const PX_PER_M = canvas.width / 1000;
    const weaponId = document.getElementById('weapon-select').value;
    const weapon   = Weapons.get(weaponId) || Weapons.get('baby-missile');
    const hitRadius = (weapon.radius || 18) * PX_PER_M;

    // Noise bounds for this tier (wind in km/h, pos in metres)
    const windNoiseKmh = fsc.fscNoise.wind;
    const posNoiseM    = fsc.fscNoise.pos;
    const tries        = fsc.fscTries;

    // Convert wind noise from km/h to internal wind units (70 = 100 km/h)
    const windNoiseInternal = windNoiseKmh * 70 / 100;

    let bestSolution = null;

    for (let attempt = 0; attempt < tries; attempt++) {
      // Sample noisy wind and target position
      const noisyWind = wind + (Math.random() * 2 - 1) * windNoiseInternal;
      const noisyTargetX = target.x + (Math.random() * 2 - 1) * posNoiseM * PX_PER_M;
      const noisyTargetY = target.y;

      // Try a range of angles and powers
      for (let angleDeg = 10; angleDeg <= 170; angleDeg += 2) {
        for (let power = 10; power <= 100; power += 2) {
          // Cap power at player HP
          if (power > Math.max(20, player.hp)) continue;

          let impactX = null, impactY = null;
          let blocked = false;

          Physics.simulate({
            x: player.x, y: player.y,
            angleDeg, power,
            wind: noisyWind, gravity,
            canvasWidth: canvas.width, canvasHeight: canvas.height,
            onStep(px, py) {
              // Check terrain collision
              const groundY = Terrain.groundAt(px);
              if (py >= groundY) {
                impactX = px;
                impactY = py;
                // Check if this impact is near the target
                const dx = px - noisyTargetX;
                const dy = py - noisyTargetY;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist > hitRadius) blocked = true;
                return false; // stop simulation
              }
              // Off-screen checks
              if (px < -50 || px > canvas.width + 50 || py > canvas.height + 100) {
                blocked = true;
                return false;
              }
            }
          });

          if (impactX !== null && !blocked) {
            const dx = impactX - noisyTargetX;
            const dy = impactY - noisyTargetY;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist <= hitRadius) {
              bestSolution = { angleDeg, power };
              break;
            }
          }
        }
        if (bestSolution) break;
      }
      if (bestSolution) break;
    }

    if (bestSolution) {
      // Set the angle and power sliders
      aimInternal = bestSolution.angleDeg;
      updateAimDisplay();
      const powerEl = document.getElementById('power');
      powerEl.value = bestSolution.power;
      document.getElementById('power-value').textContent = bestSolution.power;

      // Consume one FSC item
      Shop.consume(player, fscWeaponId);

      floatingMessages.push({
        text: 'Solution found!',
        x: player.x,
        y: player.y - 60,
        age: 0,
        maxAge: 120,
        colour: '#44ff88',
      });
    } else {
      floatingMessages.push({
        text: 'No solution found',
        x: player.x,
        y: player.y - 60,
        age: 0,
        maxAge: 120,
        colour: '#ff6644',
      });
    }

    fscWeaponId = null;
    redraw();
  }

  // ── Passive equipment overlay (parachutes) ──────────────────────────────
  function openPassiveEquipOverlay(player) {
    const overlay = document.getElementById('passive-equip-overlay');
    const itemsEl = document.getElementById('passive-equip-items');
    overlay.classList.remove('hidden');

    itemsEl.innerHTML = '';

    // Find owned parachute types
    const chuteTypes = Object.keys(player.inventory).filter(id => {
      const w = Weapons.get(id);
      return w && w.chute;
    });

    // "None" option
    const noneRow = document.createElement('div');
    noneRow.className = 'passive-equip-row';
    const noneLabel = document.createElement('label');
    const noneRadio = document.createElement('input');
    noneRadio.type = 'radio';
    noneRadio.name = 'passive-chute';
    noneRadio.value = '';
    noneRadio.checked = !player.activeChuteId;
    noneRadio.addEventListener('change', () => { player.activeChuteId = null; });
    noneLabel.appendChild(noneRadio);
    noneLabel.appendChild(document.createTextNode(' None'));
    noneRow.appendChild(noneLabel);
    itemsEl.appendChild(noneRow);

    chuteTypes.forEach(id => {
      const w = Weapons.get(id);
      const qty = player.inventory[id] || 0;
      const row = document.createElement('div');
      row.className = 'passive-equip-row';
      const label = document.createElement('label');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'passive-chute';
      radio.value = id;
      radio.checked = player.activeChuteId === id;
      radio.addEventListener('change', () => { player.activeChuteId = id; });
      label.appendChild(radio);
      label.appendChild(document.createTextNode(` ${w.name} (x${qty})`));
      row.appendChild(label);
      itemsEl.appendChild(row);
    });

    if (chuteTypes.length === 0) {
      const msg = document.createElement('p');
      msg.style.opacity = '0.6';
      msg.style.fontSize = '0.85em';
      msg.textContent = 'No parachutes in inventory. Buy some at the Shop.';
      itemsEl.appendChild(msg);
    }
  }

  // ── Parachute fall damage integration ──────────────────────────────────
  function applyFallDamage(player, rawDamage) {
    const chuteId = player.activeChuteId;
    const chute = chuteId ? Weapons.get(chuteId) : null;
    if (!chute || !(player.inventory[chuteId] > 0)) {
      player.hp -= rawDamage;
      return false; // no chute deployed
    }

    var deploys = false;
    if (chute.chuteAlways) deploys = true;
    if (chute.chuteOnLethal && rawDamage >= player.hp) deploys = true;
    if (chute.chuteThreshold && rawDamage / 100 > chute.chuteThreshold) deploys = true;

    if (deploys) {
      if (!player.chuteUsedThisTurn) {
        player.inventory[chuteId]--;
        if (player.inventory[chuteId] <= 0) delete player.inventory[chuteId];
        player.chuteUsedThisTurn = true;
      }
      var finalDamage = Math.round(rawDamage * (1 - chute.chuteReduction));
      player.hp -= finalDamage;
      return true; // chute deployed
    } else {
      player.hp -= rawDamage;
      return false;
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

    addOpt('baby-missile', `${Weapons.get('baby-missile').name} (∞)`);

    Object.keys(player.inventory).forEach(id => {
      const w = Weapons.get(id);
      if (w && !w.utility) {
        addOpt(id, `${w.name} (${player.inventory[id]})`);
      }
    });
  }

  function aiTakeTurn(player) {
    // AI uses repair kits if HP < 60
    if (player.hp < 60) {
      // Try super repair kit first
      if (player.inventory['repair-kit-super'] > 0) {
        player.hp = Math.min(100, player.hp + 100);
        Shop.consume(player, 'repair-kit-super');
        document.getElementById('player-health').textContent = `HP: ${player.hp}`;
        updatePowerCap(player);
      } else if (player.inventory['repair-kit'] > 0) {
        player.hp = Math.min(100, player.hp + 5);
        Shop.consume(player, 'repair-kit');
        document.getElementById('player-health').textContent = `HP: ${player.hp}`;
        updatePowerCap(player);
      }
    }

    const snapshot = buildStateSnapshot();
    const shot = AI.choose(snapshot, player);

    aimInternal = Math.max(1, Math.min(179, Math.round(shot.angleDeg)));
    updateAimDisplay();
    const maxPower = Math.max(20, player.hp);
    const aiPower = Math.min(maxPower, Math.round(shot.power));
    document.getElementById('power').value = aiPower;
    document.getElementById('power-value').textContent = aiPower;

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
      env:          { wind, gravity },
      terrain:      Terrain,
      canvasWidth:  canvas.width,
      canvasHeight: canvas.height,
    };
  }

  // ── Fire ──────────────────────────────────────────────────────────────────
  function onFire() {
    if (state !== 'AIM') return;
    if (fscPicking) return; // block fire during FSC target selection
    state = 'FIRE';
    document.getElementById('hud').classList.add('inactive');

    const player    = players[activeIdx];
    const angleDeg  = aimInternal;
    const power     = parseFloat(document.getElementById('power').value);
    const weaponId  = document.getElementById('weapon-select').value;
    const weapon    = Weapons.get(weaponId) || Weapons.get('baby-missile');

    // Remember settings for this player's next turn
    player.lastAimInternal = aimInternal;
    player.lastPower       = power;
    player.lastWeaponId    = weaponId;

    // Save aim state to the active tank in the roster
    const activeTank = player.tankRoster[player.activeTankIdx];
    if (activeTank) {
      activeTank.angle    = aimInternal;
      activeTank.power    = power;
      activeTank.weaponId = weaponId;
    }

    Shop.consume(player, weaponId);
    playSound('fire');

    if (weapon.bounce) {
      animateBounceShot(player, angleDeg, power, weapon);
      return;
    }

    animateShot(player, angleDeg, power, weapon);
  }

  // ── Shot animation ────────────────────────────────────────────────────────
  function animateShot(shooter, angleDeg, power, weapon, startX, startY) {
    const px0 = startX ?? shooter.x;
    const py0 = startY ?? shooter.y;
    const trail = [];
    let impact = null;
    let apexIdx = -1;      // trail index where vy crosses zero (MIRV split point)
    let apexVx  = 0;       // horizontal velocity at apex in m/s
    let prevVy  = null;

    Physics.simulate({
      x: px0, y: py0, angleDeg, power,
      wind, gravity,
      canvasWidth: canvas.width, canvasHeight: canvas.height,
      onStep(px, py, vx_ms, vy_ms) {
        // Shot edge modes: wrap, bounce, or fall off
        if (shotWrap === 'wrap') {
          while (px < 0) px += canvas.width;
          while (px > canvas.width) px -= canvas.width;
        } else if (shotWrap === 'bounce') {
          if (px <= 0 || px >= canvas.width) {
            vx_ms = -vx_ms;
            px = px <= 0 ? -px : 2 * canvas.width - px;
          }
        }

        trail.push({ x: px, y: py });

        // Detect apex (vy crosses from positive to negative in metre-space)
        if (prevVy !== null && prevVy > 0 && vy_ms <= 0 && apexIdx < 0) {
          apexIdx = trail.length - 1;
          apexVx  = vx_ms;
        }
        prevVy = vy_ms;

        // Off-screen: stop (when no wrap/bounce, stop at edges)
        if (shotWrap === 'off' && (px < 0 || px > canvas.width)) return false;
        if (py > canvas.height + 50) return false;

        // Ground impact
        if (py >= Terrain.groundAt(px)) {
          impact = { x: px, y: py };
          return false;
        }

        // Deflector shield check: reflect projectile if it enters a deflector bubble
        var PX_PER_M_D = canvas.width / 1000;
        var deflectRadius = 15 * PX_PER_M_D;
        var deflected = false;
        forEachTank(function(dp, tank) {
          if (deflected) return;
          if (tank.hp <= 0 || !tank.alive || dp.id === shooter.id) return;
          if (dp.shield > 0 && dp.deflector) {
            var dist = Math.hypot(tank.x - px, tank.y - py);
            if (dist < deflectRadius) {
              impact = { x: px, y: py, deflected: true, deflectorPlayer: dp };
              deflected = true;
            }
          }
        });
        if (deflected) return false;

        // Direct tank hit (checks all tanks in all rosters)
        const hit = findTankAt(px, py, 16);
        if (hit) {
          impact = { x: px, y: py, tankHit: hit.player };
          return false;
        }

        // Flying craft hit — balloon (30px), plane body (28px), alien (22px)
        const craftHit = balloons.find(b => {
          if (b.state !== 'float') return false;
          if (b.type === 'plane') return Math.hypot(b.x - px, b.y - py) < 28;
          if (b.type === 'alien') return Math.hypot(b.x - px, b.y - py) < 22;
          return Math.hypot(b.x - px, b.y - py) < 30; // balloon
        });
        if (craftHit) {
          impact = { x: px, y: py, balloonHit: craftHit };
          return false;
        }
        // Plane banner hit (separate from body)
        const bannerHit = balloons.find(b => {
          if (b.state !== 'float' || b.type !== 'plane' || !b.hasBanner) return false;
          const flip = b.dir < 0 ? -1 : 1;
          const ropeLen = 40;
          const bannerX = b.x - flip * (28 + ropeLen);
          const tw = b.bannerText.length * 6 + 10;
          const bx = flip > 0 ? bannerX - tw : bannerX;
          return px >= bx && px <= bx + tw && py >= b.y - 4 && py <= b.y + 12;
        });
        if (bannerHit) {
          impact = { x: px, y: py, bannerHit };
          return false;
        }
      }
    });

    // Animate trail frame by frame
    let trailIdx = 0;
    const STEP = 2;  // frames advanced per rAF tick — reduced for slower visual flight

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

      // Mine Field: split at apex
      if (weapon.mineField && apexIdx >= 0 && trailIdx >= apexIdx) {
        const ap = trail[apexIdx];
        ctx.beginPath();
        ctx.arc(ap.x, ap.y, 10, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(200,200,200,0.8)';
        ctx.fill();
        animateMineFieldSplit(shooter, weapon, ap.x, ap.y, apexVx);
        return;
      }

      // MIRV: split at apex
      if (weapon.warheads && apexIdx >= 0 && trailIdx >= apexIdx) {
        const ap = trail[apexIdx];
        // Flash at apex
        ctx.beginPath();
        ctx.arc(ap.x, ap.y, 12, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,200,0.9)';
        ctx.fill();
        animateMirvSplit(shooter, weapon, ap.x, ap.y, apexVx);
        return;
      }

      if (trailIdx < trail.length - 1) {
        requestAnimationFrame(frame);
      } else {
        onImpact(weapon, impact, shooter);
      }
    }

    requestAnimationFrame(frame);
  }

  // ── MIRV split animation ─────────────────────────────────────────────────
  function animateMirvSplit(shooter, weapon, apexX, apexY, parentVx) {
    const subTrails = Physics.splitAtApex({
      apexX, apexY,
      numProjectiles: weapon.warheads,
      parentVx,
      spreadDeg: weapon.warheads >= 5 ? 55 : 40,
      kickSpeed: 18,
      wind, gravity,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      terrainGroundAt: (x) => Terrain.groundAt(x),
    });

    // Animate all sub-projectile trails simultaneously
    let subIdx = 0;
    const maxLen = Math.max(...subTrails.map(s => s.trail.length));
    let pending = weapon.warheads;
    const resolved = new Array(weapon.warheads).fill(false);

    function subFrame() {
      redraw();

      // Draw all sub-trails
      subTrails.forEach((s, si) => {
        const end = Math.min(subIdx, s.trail.length - 1);
        if (end < 1) return;
        ctx.strokeStyle = '#ff8844';
        ctx.globalAlpha = 0.7;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const start = Math.max(0, end - 20);
        ctx.moveTo(s.trail[start].x, s.trail[start].y);
        for (let i = start + 1; i <= end; i++) ctx.lineTo(s.trail[i].x, s.trail[i].y);
        ctx.stroke();
        ctx.globalAlpha = 1;

        // Check if this sub-projectile just landed
        if (!resolved[si] && end >= s.trail.length - 1 && s.landed) {
          resolved[si] = true;
          const lp = s.trail[s.trail.length - 1];
          Terrain.carve(lp.x, lp.y, weapon.radius);
          // Apply damage to all tanks in all rosters
          applySplashDamage(lp.x, lp.y, weapon, shooter);
          snapTanksToTerrain();
          pending--;
        }
      });

      subIdx += 3;
      if (subIdx < maxLen || pending > 0) {
        if (subIdx >= maxLen && pending > 0) {
          // All trails done but some didn't land — finish
          checkFallDamage(nextTurn);
        } else {
          requestAnimationFrame(subFrame);
        }
      } else {
        checkFallDamage(nextTurn);
      }
    }
    requestAnimationFrame(subFrame);
  }

  // ── Impact ────────────────────────────────────────────────────────────────
  function onImpact(weapon, impact, shooter) {
    if (!impact) {
      nextTurn();
      return;
    }

    // Deflector shield reflection: re-launch projectile with reversed angle
    if (impact.deflected && impact.deflectorPlayer) {
      var dp = impact.deflectorPlayer;
      dp.shield -= 15;
      if (dp.shield <= 0) {
        dp.shield = 0;
        dp.deflector = false;
      }
      // Flash at deflection point
      floatingMessages.push({
        text: 'DEFLECTED!',
        x: impact.x,
        y: impact.y - 20,
        age: 0,
        maxAge: 90,
        colour: '#c080ff',
      });
      // Re-launch with reversed horizontal direction
      var reversedAngle = 180 - aimInternal;
      var power = parseFloat(document.getElementById('power').value);
      animateShot(shooter, reversedAngle, power * 0.6, weapon, impact.x, impact.y);
      return;
    }

    // Banner hit: destroy banner, award small prize
    if (impact.bannerHit) {
      const plane = impact.bannerHit;
      let amount = 100 + Math.floor(Math.random() * 10) * 100;
      // If the taunted player is the shooter, full prize
      if (plane.bannerTargetId === shooter.id) amount = 1000;
      shooter.cash += amount;
      if (scoreMode === 'kills-bonuses') shooter.score += 5;
      plane.hasBanner = false;
      plane.bannerText = '';
      plane.bannerTargetId = null;
      document.getElementById('player-cash').textContent = `$${shooter.cash}`;
      floatingMessages.push({
        text: `Banner shot down! +$${amount.toLocaleString()}!`,
        x: impact.x, y: impact.y - 30, age: 0, maxAge: 180, colour: '#c0e0ff',
      });
      nextTurn();
      return;
    }

    // Flying craft hit: balloon, plane, or alien
    if (impact.balloonHit) {
      const craft = impact.balloonHit;
      let amount, label;
      if (craft.type === 'alien') {
        amount = 3000 + Math.floor(Math.random() * 5) * 1000;
        label = 'alien ship';
      } else if (craft.type === 'plane') {
        amount = (1 + Math.floor(Math.random() * 5)) * 1000;
        label = 'airplane';
      } else {
        amount = (1 + Math.floor(Math.random() * 5)) * 1000;
        label = 'balloon';
      }
      shooter.cash += amount;
      if (scoreMode === 'kills-bonuses') shooter.score += (craft.type === 'alien' ? 50 : 25);
      playSound('balloon');
      document.getElementById('player-cash').textContent = `$${shooter.cash}`;

      floatingMessages.push({
        text:   `${shooter.name} shoots down the ${label}! +$${amount.toLocaleString()}!`,
        x:      craft.x,
        y:      craft.y - 40,
        age:    0,
        maxAge: 230,
        colour: craft.type === 'alien' ? '#80ffcc' : '#ffd700',
      });

      animateBalloonFall(craft, nextTurn);
      return;
    }

    const ix = impact.x, iy = impact.y;

    // Sweep weapons: clear mines, no terrain damage
    if (weapon.sweep) {
      var PX_PER_M_S = canvas.width / 1000;
      var sweepRadiusPx = weapon.sweepRadius * PX_PER_M_S;
      // Remove mines in radius
      activeMines = activeMines.filter(function(mine) {
        return Math.hypot(mine.x - ix, mine.y - iy) >= sweepRadiusPx;
      });
      // Animated sweep visual
      activeSweeps.push({ x: ix, y: iy, radiusPx: sweepRadiusPx, startTime: Date.now(), duration: 600 });
      setTimeout(function() { nextTurn(); }, 700);
      return;
    }

    // Napalm weapons: liquid fire flow
    if (weapon.napalm) {
      animateNapalmFlow(ix, weapon, shooter, () => {
        checkFallDamage(nextTurn);
      });
      return;
    }

    // Mud flow weapons: animate flow then deposit terrain
    if (weapon.mudFlow) {
      animateMudFlow(ix, weapon.mudVolume, () => {
        // Snap tanks after terrain deposits
        snapTanksToTerrain();
        checkFallDamage(nextTurn);
      });
      return;
    }

    // Carve or fill terrain
    if (weapon.fill) {
      Terrain.fill(ix, iy, weapon.radius);
      checkMineBurial();
    } else {
      Terrain.carve(ix, iy, weapon.radius);
    }

    // Apply damage to all tanks in all rosters
    applySplashDamage(ix, iy, weapon, shooter);
    snapTanksToTerrain();

    // Spawn mushroom cloud for nuclear weapons
    if (weapon.mushroom) {
      // Determine weapon ID from scale constants
      const wId = weapon.radius >= 200 ? 'mega-nuke' : weapon.radius >= 110 ? 'nuke' : 'baby-nuke';
      spawnMushroomCloud(ix, iy, wId);
    }

    drawExplosion(ix, iy, weapon.radius, () => {
      const afterExplosion = () => {
        // Betty: chain bounce after explosion
        if (weapon.betty) {
          animateBettyChain(shooter, weapon, ix, iy, 1, power, 1, () => {
            checkFallDamage(nextTurn);
          });
          return;
        }
        checkFallDamage(nextTurn);
      };
      if (weapon.ejecta) {
        spawnEjecta(ix, iy, weapon.ejecta, afterExplosion);
      } else {
        afterExplosion();
      }
    });
  }

  // ── Bouncing Betty chain animation ───────────────────────────────────────
  function animateBettyChain(shooter, weapon, fromX, fromY, generation, power, lastHorizDir, done) {
    const MAX_GEN = 6;
    // Check if chain continues
    if (generation >= MAX_GEN || Math.random() > weapon.bettyP) {
      done();
      return;
    }

    // 20% chance to reverse direction
    const dirMult = Math.random() < 0.2 ? -1 : 1;
    const horizDir = dirMult * lastHorizDir;

    // Diminishing parameters
    const dmgScale = Math.pow(0.85, generation);
    const radScale = Math.pow(0.90, generation);
    const pwrScale = Math.pow(0.80, generation);

    const subDamage = Math.round(weapon.damage * dmgScale);
    const subRadius = Math.round(weapon.radius * radScale);
    const subPower  = Math.max(1, Math.round(power * pwrScale));

    // Launch angle: 60-80 degrees from horizontal
    const launchAngle = 60 + Math.random() * 20;
    const angleDeg = horizDir > 0 ? launchAngle : (180 - launchAngle);

    // Trail colour shifts per generation
    const trailColours = ['#ffcc00', '#ff8800', '#ff4400', '#ff4400', '#ff4400', '#ff4400'];
    const trailColour = trailColours[Math.min(generation, trailColours.length - 1)];

    // Simulate sub-projectile
    const trail = [];
    let impact = null;

    Physics.simulate({
      x: fromX, y: fromY, angleDeg, power: subPower,
      wind, gravity,
      canvasWidth: canvas.width, canvasHeight: canvas.height,
      onStep(px, py) {
        trail.push({ x: px, y: py });
        if (px < 0 || px > canvas.width || py > canvas.height + 50) return false;
        if (py >= Terrain.groundAt(px)) { impact = { x: px, y: py }; return false; }
        const hit = findTankAt(px, py, 16);
        if (hit) { impact = { x: px, y: py }; return false; }
      }
    });

    // Animate
    let idx = 0;
    function frame() {
      redraw();

      // Draw bounce spark at origin
      if (idx < 8) {
        ctx.save();
        ctx.globalAlpha = 1 - idx / 8;
        ctx.fillStyle = '#fff';
        for (let r = 0; r < 5; r++) {
          const ang = (r / 5) * Math.PI * 2 + idx * 0.3;
          const len = 6 + idx * 2;
          ctx.fillRect(fromX + Math.cos(ang) * len - 1, fromY + Math.sin(ang) * len - 1, 2, 2);
        }
        ctx.restore();
      }

      // Draw trail
      const opacity = Math.max(0.3, 1 - generation * 0.15);
      ctx.globalAlpha = opacity;
      ctx.strokeStyle = trailColour;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const start = Math.max(0, idx - 20);
      if (trail.length > start) {
        ctx.moveTo(trail[start].x, trail[start].y);
        for (let i = start + 1; i <= Math.min(idx, trail.length - 1); i++) {
          ctx.lineTo(trail[i].x, trail[i].y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      idx = Math.min(idx + 3, trail.length - 1);

      if (idx < trail.length - 1) {
        requestAnimationFrame(frame);
      } else {
        // Impact
        if (impact) {
          Terrain.carve(impact.x, impact.y, subRadius);
          var bettyWeapon = { radius: subRadius, damage: subDamage };
          applySplashDamage(impact.x, impact.y, bettyWeapon, shooter);
          snapTanksToTerrain();

          drawExplosion(impact.x, impact.y, subRadius, () => {
            // Determine new horizontal direction from last trajectory
            const newDir = trail.length > 1 ? (trail[trail.length - 1].x > trail[0].x ? 1 : -1) : horizDir;
            animateBettyChain(shooter, weapon, impact.x, impact.y, generation + 1, power, newDir, done);
          });
        } else {
          done();
        }
      }
    }
    requestAnimationFrame(frame);
  }

  function animateSub(shooter, angleDeg, power, weapon, x, y, done) {
    const trail = [];
    let impact = null;

    Physics.simulate({
      x, y, angleDeg, power,
      wind, gravity,
      canvasWidth: canvas.width, canvasHeight: canvas.height,
      onStep(px, py) {
        trail.push({ x: px, y: py });
        if (px < 0 || px > canvas.width || py > canvas.height + 50) return false;
        if (py >= Terrain.groundAt(px)) { impact = { x: px, y: py }; return false; }
        const hit = findTankAt(px, py, 16);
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
          applySplashDamage(impact.x, impact.y, weapon, shooter);
          snapTanksToTerrain();
        }
        done();
      }
    }
    requestAnimationFrame(frame);
  }

  // Simple radial explosion flash
  function drawExplosion(x, y, radius, done) {
    playSound('explosion');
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

  // ── Explosion ejecta (physics-driven debris particles) ────────────────────
  // Spawns mass-weighted particles that arc through the air, affected by wind
  // and gravity, then deposit heavier pieces onto the terrain on landing.
  //
  //   cx, cy         : impact point in canvas pixels
  //   opts.count     : number of particles
  //   opts.maxHeightM: peak height in metres (scaled to canvas)
  //   opts.dustFraction: fraction of particles that are light dust (rest = rocks)
  //   done()         : called when all particles have settled
  function spawnEjecta(cx, cy, opts, done) {
    const { count = 22, maxHeightM = 50, dustFraction = 0.60 } = opts;
    const PX_PER_M    = canvas.width / Physics.FIELD_WIDTH_M;
    const maxHeightPx = maxHeightM * PX_PER_M;

    const G_BASE  = 0.35;    // px/frame² gravity for heaviest rock
    const W_BASE  = 0.004;   // wind → extra px/frame² per unit / mass

    const ejecta = Array.from({ length: count }, () => {
      const isDust = Math.random() < dustFraction;
      const mass   = isDust
        ? 0.05 + Math.random() * 0.15   // dust: 0.05–0.20
        : 0.30 + Math.random() * 0.70;  // rocks: 0.30–1.00

      const hFrac = 0.2 + Math.random() * 0.8;
      const targH = maxHeightPx * hFrac;
      const gEff  = G_BASE * (0.4 + 0.6 * mass);
      const speed = Math.sqrt(2 * gEff * targH);

      // Launch in an upward hemisphere; heavier rocks spray less horizontally
      const angle  = Math.random() * Math.PI;
      const hScale = 1 - mass * 0.4;
      const vx0    = Math.cos(angle) * speed * hScale;
      const vy0    = -Math.abs(Math.sin(angle)) * speed; // upward in canvas

      const r   = isDust ? 1 + Math.random() * 1.5 : 1.5 + Math.random() * 3;
      const hue = isDust ? 30 + Math.floor(Math.random() * 25) : 20 + Math.floor(Math.random() * 20);
      const lit = isDust ? 55 + Math.floor(Math.random() * 20) : 22 + Math.floor(Math.random() * 15);
      const col = `hsla(${hue},45%,${lit}%,${isDust ? 0.80 : 0.92})`;

      // Start just above the terrain surface so the first groundAt() check
      // doesn't immediately settle every particle (#39).
      const originY = Math.min(cy, Terrain.groundAt(cx) - 2);
      return { x: cx, y: originY, vx: vx0, vy: vy0, mass, isDust, r, col, settled: false };
    });

    function step() {
      let allSettled = true;
      ejecta.forEach(p => {
        if (p.settled) return;
        p.vy += G_BASE * (0.4 + 0.6 * p.mass);
        p.vx += wind * W_BASE / p.mass;
        p.x  += p.vx;
        p.y  += p.vy;

        if (p.y >= Terrain.groundAt(p.x) || p.x < -20 || p.x > canvas.width + 20) {
          if (!p.isDust && p.x >= 0 && p.x < canvas.width) {
            Terrain.deposit(p.x, p.r * 0.8);
          }
          p.settled = true;
        } else {
          allSettled = false;
        }
      });

      redraw();
      ejecta.forEach(p => {
        if (p.settled) return;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.col;
        ctx.fill();
      });

      if (allSettled) { redraw(); done(); }
      else requestAnimationFrame(step);
    }

    requestAnimationFrame(step);
  }

  // ── Bounce Round animation ────────────────────────────────────────────────
  function animateBounceShot(shooter, angleDeg, power, weapon) {
    const PX_PER_M   = canvas.width / Physics.FIELD_WIDTH_M;
    const DT         = 0.1;
    const MAX_SPEED_MS = 90;
    const WIND_DRAG  = 0.040;

    let xm = shooter.x / PX_PER_M;
    let ym = (canvas.height - shooter.y) / PX_PER_M;
    const SPEED = MAX_SPEED_MS * power / 100;
    const rad = angleDeg * Math.PI / 180;
    let vx = Math.cos(rad) * SPEED;
    let vy = Math.sin(rad) * SPEED;
    const windMs  = wind / 70 * 27.78;
    const windAcc = windMs * WIND_DRAG;

    const trail = [];
    let impact = null;
    let bounces = 0;
    const MAX_BOUNCES = 5;

    for (let i = 0; i < 3000 && bounces <= MAX_BOUNCES; i++) {
      vx += windAcc * DT;
      vy -= gravity * DT;
      xm += vx * DT;
      ym += vy * DT;

      const cpx = xm * PX_PER_M;
      const cpy = canvas.height - ym * PX_PER_M;

      // Bounce off walls
      if (cpx < 0)              { xm = 0; vx = Math.abs(vx); bounces++; }
      else if (cpx > canvas.width) { xm = canvas.width / PX_PER_M; vx = -Math.abs(vx); bounces++; }

      // Bounce off ceiling
      if (cpy < 0) { ym = canvas.height / PX_PER_M; vy = -Math.abs(vy); bounces++; }

      const fpx = xm * PX_PER_M;
      const fpy = canvas.height - ym * PX_PER_M;

      trail.push({ x: fpx, y: fpy });

      if (fpy > canvas.height + 50) break;
      if (fpy >= Terrain.groundAt(fpx)) { impact = { x: fpx, y: fpy }; break; }
      const hitResult = findTankAt(fpx, fpy, 16);
      if (hitResult) { impact = { x: fpx, y: fpy, tankHit: hitResult.player }; break; }
    }

    let trailIdx = 0;
    const STEP = 2;
    function frame() {
      redraw();
      ctx.strokeStyle = '#44ccff'; ctx.lineWidth = 2;
      ctx.beginPath();
      const start = Math.max(0, trailIdx - 30);
      ctx.moveTo(trail[start].x, trail[start].y);
      for (let i = start + 1; i <= trailIdx; i++) ctx.lineTo(trail[i].x, trail[i].y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(trail[trailIdx].x, trail[trailIdx].y, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#44ccff'; ctx.fill();
      trailIdx = Math.min(trailIdx + STEP, trail.length - 1);
      if (trailIdx < trail.length - 1) requestAnimationFrame(frame);
      else onImpact(weapon, impact, shooter);
    }
    requestAnimationFrame(frame);
  }

  // ── Post-Apocalypse pre-battle bombardment ────────────────────────────────
  function beginBombardment(done) {
    state = 'BOMBING';
    const NUM_BOMBS  = 10;
    const INTERVAL   = 400;  // ms between each bomb
    let dropped = 0;

    function dropBomb() {
      if (dropped >= NUM_BOMBS) {
        placeRanks();
        done();
        return;
      }
      dropped++;

      // Random target on-screen
      const targetX = canvas.width  * (0.08 + Math.random() * 0.84);
      const targetY = Terrain.groundAt(targetX);
      // Start from a random edge position high above
      const startX  = Math.random() < 0.5 ? -50 : canvas.width + 50;
      const startY  = -50;

      // Animate a simple linear path
      const steps  = 40;
      let   step   = 0;
      const dxS    = (targetX - startX) / steps;
      const dyS    = (targetY - startY) / steps;
      let   bx     = startX, by = startY;

      function animBomb() {
        step++;
        bx += dxS;
        by += dyS;
        redraw();
        // Draw bomb projectile
        ctx.beginPath();
        ctx.arc(bx, by, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#ff4400';
        ctx.fill();

        if (step < steps) {
          requestAnimationFrame(animBomb);
        } else {
          // Impact
          Terrain.carve(targetX, targetY, 90);
          drawExplosion(targetX, targetY, 90, () => {
            placeRanks();
            setTimeout(dropBomb, INTERVAL);
          });
        }
      }
      requestAnimationFrame(animBomb);
    }

    dropBomb();
  }

  // ── Shield visual rendering ────────────────────────────────────────────
  function drawShieldBubble(x, y, shieldHp, isDeflector) {
    var PX_PER_M = canvas.width / 1000;
    var r = PX_PER_M * 15;
    var maxShield = 100; // max shield HP
    var ratio = Math.min(1, shieldHp / maxShield);

    ctx.save();

    // Translucent bubble
    var fillColour = isDeflector ? 'rgba(160, 80, 255, 0.25)' : 'rgba(80, 160, 255, 0.35)';
    var strokeColour = isDeflector ? 'rgba(180, 100, 255, 0.8)' : 'rgba(100, 180, 255, 0.8)';

    ctx.beginPath();
    ctx.arc(x, y - 5, r, 0, Math.PI * 2);
    ctx.fillStyle = fillColour;
    ctx.fill();

    // Arc proportional to shield HP
    ctx.beginPath();
    var startAngle = -Math.PI / 2;
    var endAngle = startAngle + Math.PI * 2 * ratio;
    ctx.arc(x, y - 5, r, startAngle, endAngle);
    ctx.strokeStyle = strokeColour;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Shield HP text
    ctx.font = '8px Courier New';
    ctx.textAlign = 'center';
    ctx.fillStyle = isDeflector ? '#c080ff' : '#80c0ff';
    ctx.fillText(Math.round(shieldHp), x, y - 5 - r - 3);

    ctx.restore();
  }

  // ── Fuel movement indicator ─────────────────────────────────────────────
  function drawFuelIndicator() {
    if (!fuelMoving || !players[activeIdx]) return;
    var p = players[activeIdx];
    var PX_PER_M = canvas.width / 1000;
    var movedM = Math.round(fuelUsed / PX_PER_M);
    var maxM = Math.round(fuelMax / PX_PER_M);

    ctx.save();
    ctx.font = 'bold 11px Courier New';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#44ccff';
    ctx.fillText('MOVING: ' + movedM + 'm / ' + maxM + 'm', p.x, p.y - 55);

    // Progress bar
    var barW = 50;
    var barH = 4;
    var progress = fuelMax > 0 ? (1 - fuelUsed / fuelMax) : 0;
    ctx.fillStyle = '#333';
    ctx.fillRect(p.x - barW / 2, p.y - 48, barW, barH);
    ctx.fillStyle = '#44ccff';
    ctx.fillRect(p.x - barW / 2, p.y - 48, barW * progress, barH);
    ctx.restore();
  }

  // ── Charred terrain rendering ───────────────────────────────────────────
  function drawCharredTerrain() {
    if (!terrain_charred) return;
    ctx.fillStyle = '#1a1a14';
    for (var col = 0; col < canvas.width; col++) {
      if (terrain_charred[col]) {
        var groundY = Terrain.groundAt(col);
        ctx.fillRect(col, groundY, 1, 5);
      }
    }
  }

  // ── Tank death explosion sequence ─────────────────────────────────────────
  function collectNewlyDead() {
    var newDead = [];
    players.forEach(function(p, i) {
      // Player is "newly dead" when all tanks in roster are dead and not yet processed
      const allDead = p.tankRoster.every(function(t) { return t.hp <= 0 || !t.alive; });
      if (allDead && !p._deathProcessed && !diedThisTurn.includes(i)) {
        newDead.push(i);
      }
    });
    return newDead;
  }

  function processDiedThisTurn(done) {
    if (diedThisTurn.length === 0) {
      done();
      return;
    }
    var idx = diedThisTurn.shift();
    var player = players[idx];
    if (!player || player.alive === false) {
      processDiedThisTurn(done);
      return;
    }
    runDeathSequence(player, function() {
      // Re-check for chain reactions
      var newDead = collectNewlyDead();
      newDead.forEach(function(i) { diedThisTurn.push(i); });
      processDiedThisTurn(done);
    });
  }

  function runDeathSequence(player, done) {
    // Step 1: Burn (0.8s)
    player.burning = true;
    redraw();
    setTimeout(function() {
      player.burning = false;

      // Step 2: Inventory launch
      var pool = Object.keys(player.inventory).filter(function(id) {
        return id !== 'repair-kit' && id !== 'repair-kit-super';
      });
      var weaponId = pool.length ? pool[Math.floor(Math.random() * pool.length)] : 'baby-missile';
      var weapon = Weapons.get(weaponId) || Weapons.get('baby-missile');
      var angle = 85 + Math.random() * 5;
      var side = Math.random() < 0.5 ? 1 : -1;
      var launchAngle = side === 1 ? angle : (180 - angle);
      var power = 1 + Math.random() * 19;

      // Launch the projectile (simplified - just simulate and show trail)
      var trail = [];
      var impact = null;
      Physics.simulate({
        x: player.x, y: player.y, angleDeg: launchAngle, power: power,
        wind: wind, gravity: gravity,
        canvasWidth: canvas.width, canvasHeight: canvas.height,
        onStep: function(px, py) {
          trail.push({ x: px, y: py });
          if (px < 0 || px > canvas.width || py > canvas.height + 50) return false;
          if (py >= Terrain.groundAt(px)) { impact = { x: px, y: py }; return false; }
        }
      });

      // Animate the launched projectile
      var trailIdx = 0;
      function launchFrame() {
        redraw();
        ctx.strokeStyle = '#ff6600';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        var start = Math.max(0, trailIdx - 20);
        ctx.moveTo(trail[start].x, trail[start].y);
        for (var i = start + 1; i <= trailIdx; i++) ctx.lineTo(trail[i].x, trail[i].y);
        ctx.stroke();
        trailIdx = Math.min(trailIdx + 3, trail.length - 1);
        if (trailIdx < trail.length - 1) {
          requestAnimationFrame(launchFrame);
        } else {
          // Projectile landed — apply impact damage
          if (impact && weapon.radius) {
            Terrain.carve(impact.x, impact.y, weapon.radius || 18);
            applySplashDamage(impact.x, impact.y, weapon, player);
            snapTanksToTerrain();
          }
          doSelfDetonation();
        }
      }

      if (trail.length > 0) {
        requestAnimationFrame(launchFrame);
      } else {
        doSelfDetonation();
      }

      function doSelfDetonation() {
        // Step 3: Self detonation
        var detonPool = pool.length ? pool : ['baby-missile'];
        var detonId = detonPool[Math.floor(Math.random() * detonPool.length)];
        var detonWeapon = Weapons.get(detonId) || Weapons.get('baby-missile');
        var PX_PER_M = canvas.width / 1000;
        var detonR = (detonWeapon.radius || 18) * (detonWeapon.radius > 100 ? 1 : 1);

        Terrain.carve(player.x, player.y, detonR);
        applySplashDamage(player.x, player.y, detonWeapon, player);

        // Mushroom cloud for nuke-tier
        if (detonWeapon.mushroom) {
          var wId = detonR >= 200 ? 'mega-nuke' : detonR >= 110 ? 'nuke' : 'baby-nuke';
          spawnMushroomCloud(player.x, player.y, wId);
        }

        drawExplosion(player.x, player.y, detonR, function() {
          // Step 4: Terrain charring
          if (terrain_charred) {
            for (var dx = -15; dx <= 15; dx++) {
              var col = Math.round(player.x) + dx;
              if (col >= 0 && col < canvas.width) terrain_charred[col] = 1;
            }
          }

          // Step 5: Remove tank (mark all roster tanks dead)
          player.tankRoster.forEach(function(t) { t.hp = 0; t.alive = false; });
          player._deathProcessed = true;

          // Snap remaining tanks
          snapTanksToTerrain();

          redraw();
          done();
        });
      }
    }, 800);
  }

  // Draw burning flames on a tank
  function drawBurningFlames(x, y) {
    var t = Date.now() * 0.01;
    ctx.save();
    for (var i = 0; i < 4; i++) {
      var fx = x + Math.sin(t + i * 1.5) * 6;
      var fy = y - 14 - Math.abs(Math.sin(t * 0.7 + i)) * 12;
      var fr = 3 + Math.random() * 2;
      var grad = ctx.createRadialGradient(fx, fy, 0, fx, fy, fr);
      grad.addColorStop(0, 'rgba(255,255,100,0.9)');
      grad.addColorStop(0.5, 'rgba(255,100,20,0.7)');
      grad.addColorStop(1, 'rgba(255,30,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(fx, fy, fr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ── Mine Field split animation ──────────────────────────────────────────
  function animateMineFieldSplit(shooter, weapon, apexX, apexY, parentVx) {
    const PX_PER_M = canvas.width / 1000;
    const subTrails = Physics.splitAtApex({
      apexX, apexY,
      numProjectiles: weapon.mineCount,
      parentVx,
      spreadDeg: weapon.mineCount >= 5 ? 55 : 40,
      kickSpeed: 18,
      wind, gravity,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      terrainGroundAt: (x) => Terrain.groundAt(x),
    });

    let subIdx = 0;
    const maxLen = Math.max(...subTrails.map(s => s.trail.length));
    let pending = weapon.mineCount;
    const resolved = new Array(weapon.mineCount).fill(false);

    function subFrame() {
      redraw();

      subTrails.forEach((s, si) => {
        const end = Math.min(subIdx, s.trail.length - 1);
        if (end < 1) return;
        ctx.strokeStyle = '#aaaaaa';
        ctx.globalAlpha = 0.7;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const start = Math.max(0, end - 20);
        ctx.moveTo(s.trail[start].x, s.trail[start].y);
        for (var i = start + 1; i <= end; i++) ctx.lineTo(s.trail[i].x, s.trail[i].y);
        ctx.stroke();
        ctx.globalAlpha = 1;

        if (!resolved[si] && end >= s.trail.length - 1 && s.landed) {
          resolved[si] = true;
          const lp = s.trail[s.trail.length - 1];
          const landX = lp.x;
          const landY = lp.y;

          // Check if a tank is within 8m of landing
          const triggerR = 8 * PX_PER_M;
          const hitTankResult = findTankAt(landX, landY, triggerR);

          if (hitTankResult) {
            // Direct hit: apply Basic Tank Round stats (25 HP, 18m radius)
            var directRadius = 18 * PX_PER_M;
            Terrain.carve(landX, landY, directRadius);
            var directWeapon = { radius: directRadius, damage: 25 };
            applySplashDamage(landX, landY, directWeapon, shooter);
            snapTanksToTerrain();
          } else {
            // Embed mine at terrain surface
            var gY = Terrain.groundAt(landX);
            activeMines.push({
              x: landX,
              y: gY,
              type: weapon.mineType,
              mineDamage: weapon.mineDamage,
              mineRadius: weapon.mineRadius,
              roundsLeft: weapon.mineLifespan,
              owner: activeIdx
            });
          }
          pending--;
        }
      });

      subIdx += 3;
      if (subIdx < maxLen || pending > 0) {
        if (subIdx >= maxLen && pending > 0) {
          checkFallDamage(nextTurn);
        } else {
          requestAnimationFrame(subFrame);
        }
      } else {
        checkFallDamage(nextTurn);
      }
    }
    requestAnimationFrame(subFrame);
  }

  // ── Mine proximity check ──────────────────────────────────────────────────
  function checkMineProximity() {
    if (!activeMines || activeMines.length === 0) return;
    var PX_PER_M = canvas.width / 1000;
    var triggered = [];
    activeMines = activeMines.filter(function(mine) {
      var triggerR = (mine.type === 'heavy' ? 12 : 8) * PX_PER_M;
      var hit = findTankAt(mine.x, mine.y, triggerR);
      if (hit) {
        triggered.push(mine);
        return false;
      }
      return true;
    });
    triggered.forEach(function(mine) {
      detonateMine(mine);
    });
  }

  function detonateMine(mine) {
    var PX_PER_M = canvas.width / 1000;
    var radiusPx = mine.mineRadius * PX_PER_M;
    Terrain.carve(mine.x, mine.y, radiusPx);
    var mineWeapon = { radius: radiusPx, damage: mine.mineDamage };
    var mineOwner = players[mine.owner] || null;
    applySplashDamage(mine.x, mine.y, mineWeapon, mineOwner);
    snapTanksToTerrain();
  }

  function decrementMineLifespans() {
    if (!activeMines || activeMines.length === 0) return;
    var expired = [];
    activeMines = activeMines.filter(function(mine) {
      mine.roundsLeft--;
      if (mine.roundsLeft <= 0) {
        expired.push(mine);
        return false;
      }
      return true;
    });
    expired.forEach(function(mine) {
      detonateMine(mine);
    });
  }

  // ── Sweep visual rendering ──────────────────────────────────────────────
  function drawSweeps() {
    if (!activeSweeps || activeSweeps.length === 0) return;
    var now = Date.now();
    activeSweeps = activeSweeps.filter(function(sweep) {
      var elapsed = now - sweep.startTime;
      var progress = elapsed / sweep.duration;
      if (progress > 1) return false;

      var currentR = sweep.radiusPx * progress;
      var alpha = 1 - progress;

      ctx.save();

      // 2-3 concentric rings
      for (var i = 0; i < 3; i++) {
        var ringR = currentR * (0.6 + i * 0.2);
        if (ringR < 2) continue;
        ctx.globalAlpha = alpha * (1 - i * 0.3);
        ctx.strokeStyle = i === 0 ? '#44ccff' : (i === 1 ? '#2299dd' : '#0088ff');
        ctx.lineWidth = 2.5 - i * 0.6;
        ctx.beginPath();
        ctx.arc(sweep.x, sweep.y, ringR, 0, Math.PI * 2);
        ctx.stroke();
      }

      // "CLEAR" text
      if (progress < 0.8) {
        ctx.globalAlpha = progress < 0.3 ? 1 : (1 - (progress - 0.3) / 0.5);
        ctx.font = 'bold 14px Courier New';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('CLEAR', sweep.x, sweep.y - 10);
      }

      ctx.restore();
      return true;
    });
  }

  // ── Mine rendering ────────────────────────────────────────────────────────
  function drawMines() {
    if (!activeMines || activeMines.length === 0) return;
    var PX_PER_M = canvas.width / 1000;
    var t = Date.now() * 0.003;
    activeMines.forEach(function(mine) {
      var isLight = mine.type === 'light';
      var r = isLight ? 6 : 9;
      var opacity = 0.7 + 0.3 * Math.abs(Math.sin(t + mine.x * 0.1));

      ctx.save();
      ctx.globalAlpha = opacity;

      // Disc
      ctx.beginPath();
      ctx.arc(mine.x, mine.y, r, 0, Math.PI * 2);
      var ownerColour = players[mine.owner] ? players[mine.owner].colour : '#888';
      ctx.fillStyle = isLight ? '#888' : '#444';
      ctx.fill();

      // Owner tint ring
      ctx.strokeStyle = ownerColour;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Crosshair / X mark
      ctx.strokeStyle = isLight ? '#ccc' : '#ff4444';
      ctx.lineWidth = 1;
      if (isLight) {
        // Crosshair
        ctx.beginPath();
        ctx.moveTo(mine.x - r * 0.6, mine.y);
        ctx.lineTo(mine.x + r * 0.6, mine.y);
        ctx.moveTo(mine.x, mine.y - r * 0.6);
        ctx.lineTo(mine.x, mine.y + r * 0.6);
        ctx.stroke();
      } else {
        // X mark
        ctx.beginPath();
        ctx.moveTo(mine.x - r * 0.5, mine.y - r * 0.5);
        ctx.lineTo(mine.x + r * 0.5, mine.y + r * 0.5);
        ctx.moveTo(mine.x + r * 0.5, mine.y - r * 0.5);
        ctx.lineTo(mine.x - r * 0.5, mine.y + r * 0.5);
        ctx.stroke();
      }

      // Round counter above mine
      ctx.globalAlpha = 1;
      ctx.font = 'bold 9px Courier New';
      ctx.textAlign = 'center';
      ctx.fillStyle = mine.roundsLeft === 1 ? '#ffcc00' : '#fff';
      ctx.fillText(String(mine.roundsLeft), mine.x, mine.y - r - 3);

      ctx.restore();
    });
  }

  // ── Turn / round management ───────────────────────────────────────────────
  function nextTurn() {
    evolveWind();

    // Check mine proximity after resolution
    checkMineProximity();

    // Collect newly dead tanks and process death sequences
    var newDead = collectNewlyDead();
    if (newDead.length > 0) {
      newDead.forEach(function(i) { diedThisTurn.push(i); });
      processDiedThisTurn(function() {
        checkFallDamage(function() { continueNextTurn(); });
      });
      return;
    }

    continueNextTurn();
  }

  function continueNextTurn() {
    // AI miss tracking: if the current player is AI, check if target was hit
    var currentP = players[activeIdx];
    if (currentP && currentP.aiType && currentP.aiMemory && currentP.aiMemory.targetId != null) {
      var aiTarget = state.players ? null : null;
      // Check if the target took damage this turn (killed = hp <= 0 from before)
      var targetPlayer = players.find(function(p) { return p.id === currentP.aiMemory.targetId; });
      if (targetPlayer && targetPlayer.hp > 0) {
        // Target is still alive — count as miss (we don't track damage deltas, so this is approximate)
        currentP.aiMemory.misses = (currentP.aiMemory.misses || 0) + 1;
      } else if (targetPlayer && targetPlayer.hp <= 0) {
        // Target was destroyed — reset
        currentP.aiMemory.targetId = null;
        currentP.aiMemory.misses = 0;
        // Marksman: if target destroyed during perfect mode, keep it on
      }
      // Marksman: if in perfect mode and missed, revert
      if (currentP.aiMemory.perfectMode && targetPlayer && targetPlayer.hp > 0) {
        // Check if any kills happened this turn — if the target is still alive, it's a miss
        currentP.aiMemory.perfectMode = false;
      }
    }

    // 25% chance to drift in a new balloon each turn if conditions allow
    if (Math.random() < 0.25) maybeSpawnBalloon();

    redraw();

    const living = players.filter(p => p.alive);
    if (living.length <= 1) {
      endRound(living[0] || null);
      return;
    }

    // Track turn cycle
    turnsThisCycle++;
    if (turnsThisCycle >= living.length) {
      turnCycle++;
      turnsThisCycle = 0;
      livingAtCycleStart = living.length;
      // Decrement mine lifespans at end of full round
      decrementMineLifespans();
    }

    activeIdx = (activeIdx + 1) % players.length;
    advanceToLivingPlayer();
    state = 'AIM';
    showHUD();
  }

  function endRound(battleWinner) {
    state = 'ENDROUND';

    const survivors = players.filter(p => p.alive);
    Shop.applyPayouts(players, survivors, killedThisRound, interestRate);

    // Apply scoring based on scoreMode
    if (battleWinner && scoreMode === 'battle-wins') battleWinner.score++;
    if (scoreMode === 'kills-bonuses') {
      survivors.forEach(p => { p.score += 5; });
    }

    // Apply weapon price inflation
    if (weaponPriceInflation) {
      Object.entries(roundPurchases).forEach(([id, qty]) => {
        const base = Weapons.getPrice(id);
        if (qty > 0) {
          Weapons.setPriceOverride(id, Math.round(base * (1 + 0.05 * qty)));
        } else if (qty < 0) {
          Weapons.setPriceOverride(id, Math.round(base * (1 + 0.025 * qty)));
        }
      });
      roundPurchases = {};
    }

    // Deduct a life for each dead tank in the roster
    players.forEach(p => {
      const deadCount = p.tankRoster.filter(t => !t.alive || t.hp <= 0).length;
      p.lives = Math.max(0, p.lives - deadCount);
    });

    // Who still has tanks?
    const inMatch = players.filter(p => p.lives > 0);
    const matchOver = inMatch.length <= 1;

    const overlay = document.getElementById('round-end-overlay');
    if (matchOver) {
      const matchWinner = inMatch[0] || null;
      document.getElementById('round-end-title').textContent =
        matchWinner ? `${matchWinner.name} wins the match!` : 'Match over — no survivors';
    } else {
      document.getElementById('round-end-title').textContent =
        battleWinner
          ? `${battleWinner.name} wins battle ${round}!`
          : `Battle ${round} — draw`;
    }
    document.getElementById('round-battle-name').textContent = battleName;

    // Save button: available whenever match isn't over
    const saveBtn = document.getElementById('save-game-btn');
    saveBtn.classList.toggle('hidden', matchOver);
    saveBtn.textContent = 'Save Game';

    // Scores: show lives remaining (tank pips) + cash + score
    const scoresEl = document.getElementById('round-scores');
    scoresEl.innerHTML = '';
    players
      .slice()
      .sort((a, b) => b.lives - a.lives || b.score - a.score)
      .forEach(p => {
        const pips  = '▪'.repeat(p.lives) + (p.lives === 0 ? '— eliminated' : '');
        const row   = document.createElement('div');
        row.className = 'score-row';
        row.innerHTML = `<span style="color:${p.colour}">${p.name}</span>
                         <span>${pips} &nbsp;$${p.cash} &nbsp;Score:${p.score}</span>`;
        scoresEl.appendChild(row);
      });

    const nextBtn = document.getElementById('next-round-btn');
    if (matchOver) {
      nextBtn.textContent = 'Back to Menu';
      nextBtn.onclick = endGame;
    } else {
      nextBtn.textContent = 'Next Battle';
      nextBtn.onclick = () => { round++; startRound(); };
    }

    overlay.classList.remove('hidden');
  }

  const HISTORY_KEY = 'scorched-history';

  function saveMatchHistory() {
    try {
      const inMatch = players.filter(p => p.lives > 0);
      const winner = inMatch[0] || null;

      // Count kills per player: each time a player's name appears as killedBy in another's killHistory
      var killCounts = {};
      players.forEach(function(p) { killCounts[p.id] = 0; });
      players.forEach(function(victim) {
        (victim.killHistory || []).forEach(function(entry) {
          var killer = players.find(function(k) {
            return entry.killedBy === k.name || entry.killedBy === k.name + ' (death)';
          });
          if (killer && killer.id !== victim.id) killCounts[killer.id]++;
        });
      });

      var entry = {
        date:       new Date().toISOString(),
        battleName: battleName,
        players:    players.map(function(p) {
          return { name: p.name, score: p.score, kills: killCounts[p.id] || 0 };
        }),
        winner: winner ? winner.name : null
      };

      var history = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      history.unshift(entry);
      history.splice(20); // cap at 20
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch (e) {}
  }

  function endGame() {
    // Persist match result to history
    saveMatchHistory();

    document.getElementById('round-end-overlay').classList.add('hidden');
    document.getElementById('menu-overlay').classList.remove('hidden');
    document.getElementById('hud').classList.add('invisible');
    setTopBarVisible(false);
    state = 'MENU';
    stopGameLoop();
    randomizeTerrain(); // fresh name for next game
  }

  // ── Liquid flow helper (shared by mud bomb and napalm) ────────────────────
  function flowLiquid(volume, impactX, canvasWidth) {
    const liquid = new Float32Array(canvasWidth);
    const xi = Math.round(Math.max(0, Math.min(canvasWidth - 1, impactX)));
    liquid[xi] = volume;

    for (let iter = 0; iter < 200; iter++) {
      let maxFlow = 0;
      for (let x = 0; x < canvasWidth; x++) {
        if (liquid[x] <= 0) continue;
        const surfC = Terrain.groundAt(x) - liquid[x];
        // Flow left
        if (x > 0) {
          const surfL = Terrain.groundAt(x - 1) - liquid[x - 1];
          if (surfL > surfC) {
            const flow = Math.min(liquid[x], (surfL - surfC) / 2);
            liquid[x] -= flow;
            liquid[x - 1] += flow;
            if (flow > maxFlow) maxFlow = flow;
          }
        }
        // Flow right
        if (x < canvasWidth - 1) {
          const surfR = Terrain.groundAt(x + 1) - liquid[x + 1];
          if (surfR > surfC) {
            const flow = Math.min(liquid[x], (surfR - surfC) / 2);
            liquid[x] -= flow;
            liquid[x + 1] += flow;
            if (flow > maxFlow) maxFlow = flow;
          }
        }
      }
      if (maxFlow < 0.5) break;
    }

    return liquid;
  }

  // ── Mine burial check ───────────────────────────────────────────────────
  function checkMineBurial() {
    if (!activeMines || activeMines.length === 0) return;
    const toTrigger = [];
    activeMines = activeMines.filter(mine => {
      if (Terrain.groundAt(mine.x) <= mine.y) {
        toTrigger.push(mine);
        return false;
      }
      return true;
    });
    // Trigger buried mines (normal explosion)
    toTrigger.forEach(mine => {
      Terrain.carve(mine.x, mine.y, mine.radius || 20);
      var buriedWeapon = { radius: mine.radius || 20, damage: mine.damage || 30 };
      applySplashDamage(mine.x, mine.y, buriedWeapon, null);
    });
  }

  // ── Mud bomb animation ──────────────────────────────────────────────────
  function animateMudFlow(impactX, volume, done) {
    const liquid = new Float32Array(canvas.width);
    const xi = Math.round(Math.max(0, Math.min(canvas.width - 1, impactX)));
    liquid[xi] = volume;
    let iter = 0;

    function step() {
      let maxFlow = 0;
      for (let x = 0; x < canvas.width; x++) {
        if (liquid[x] <= 0) continue;
        const surfC = Terrain.groundAt(x) - liquid[x];
        if (x > 0) {
          const surfL = Terrain.groundAt(x - 1) - liquid[x - 1];
          if (surfL > surfC) {
            const flow = Math.min(liquid[x], (surfL - surfC) / 2);
            liquid[x] -= flow;
            liquid[x - 1] += flow;
            if (flow > maxFlow) maxFlow = flow;
          }
        }
        if (x < canvas.width - 1) {
          const surfR = Terrain.groundAt(x + 1) - liquid[x + 1];
          if (surfR > surfC) {
            const flow = Math.min(liquid[x], (surfR - surfC) / 2);
            liquid[x] -= flow;
            liquid[x + 1] += flow;
            if (flow > maxFlow) maxFlow = flow;
          }
        }
      }
      iter++;

      // Draw mud
      activeMud = liquid;
      redraw();

      if (iter < 200 && maxFlow >= 0.5) {
        requestAnimationFrame(step);
      } else {
        // Settle: deposit terrain
        for (let x = 0; x < canvas.width; x++) {
          if (liquid[x] > 0.5) {
            Terrain.deposit(x, liquid[x]);
          }
        }
        activeMud = null;
        checkMineBurial();
        redraw();
        done();
      }
    }
    requestAnimationFrame(step);
  }

  function drawMud() {
    if (!activeMud) return;
    ctx.fillStyle = '#5a3010';
    for (let x = 0; x < canvas.width; x++) {
      if (activeMud[x] > 0.5) {
        const groundY = Terrain.groundAt(x);
        ctx.fillRect(x, groundY - activeMud[x], 1, activeMud[x]);
      }
    }
  }

  // ── Napalm flow animation ─────────────────────────────────────────────────
  function animateNapalmFlow(impactX, weapon, shooter, done) {
    const liquid = new Float32Array(canvas.width);
    const xi = Math.round(Math.max(0, Math.min(canvas.width - 1, impactX)));
    liquid[xi] = weapon.napalmVolume;
    let iter = 0;

    function step() {
      let maxFlow = 0;
      for (let x = 0; x < canvas.width; x++) {
        if (liquid[x] <= 0) continue;
        const surfC = Terrain.groundAt(x) - liquid[x];
        if (x > 0) {
          const surfL = Terrain.groundAt(x - 1) - liquid[x - 1];
          if (surfL > surfC) {
            const flow = Math.min(liquid[x], (surfL - surfC) / 2);
            liquid[x] -= flow;
            liquid[x - 1] += flow;
            if (flow > maxFlow) maxFlow = flow;
          }
        }
        if (x < canvas.width - 1) {
          const surfR = Terrain.groundAt(x + 1) - liquid[x + 1];
          if (surfR > surfC) {
            const flow = Math.min(liquid[x], (surfR - surfC) / 2);
            liquid[x] -= flow;
            liquid[x + 1] += flow;
            if (flow > maxFlow) maxFlow = flow;
          }
        }
      }
      iter++;

      // Draw napalm
      activeNapalm = liquid;
      redraw();

      if (iter < 200 && maxFlow >= 0.5) {
        requestAnimationFrame(step);
      } else {
        // Apply damage based on liquid depth at each tank
        const PX_PER_M = canvas.width / 1000;
        forEachTank((p, tank) => {
          if (tank.hp <= 0 || !tank.alive) return;
          const depth = liquid[Math.round(tank.x)] || 0;
          if (depth <= 0) return;
          const dmg = Math.round(weapon.napalmDmgPerPx * depth);
          if (dmg <= 0) return;
          let actualDmg = dmg;
          if (p.shield > 0) {
            const absorbed = Math.min(p.shield, dmg);
            p.shield -= absorbed;
            actualDmg -= absorbed;
          }
          tank.hp -= actualDmg;
          p.lastAttacker = shooter.id;
          if (tank.hp <= 0) {
            tank.hp = 0;
            tank.alive = false;
            killedThisRound.push({ killer: shooter.id, victim: p.id });
            if (scoreMode === 'kills' || scoreMode === 'kills-bonuses') shooter.score += 10;
            p.killHistory = p.killHistory || [];
            p.killHistory.push({ killedBy: shooter.name, inRound: round, inCycle: turnCycle });
          }
        });

        // Trigger mines within napalm damage radius
        if (activeMines && activeMines.length > 0) {
          const minesTrigger = [];
          activeMines = activeMines.filter(mine => {
            const depth = liquid[Math.round(mine.x)] || 0;
            if (depth > 0) {
              const radiusPx = weapon.napalmRadiusMPerPx * depth / PX_PER_M;
              if (radiusPx > 0) {
                minesTrigger.push(mine);
                return false;
              }
            }
            return true;
          });
          minesTrigger.forEach(mine => {
            Terrain.carve(mine.x, mine.y, mine.radius || 20);
          });
        }

        // Fade out napalm after a short delay
        setTimeout(() => {
          activeNapalm = null;
          redraw();
          done();
        }, 500);
      }
    }
    requestAnimationFrame(step);
  }

  function drawNapalmLayer() {
    // Implemented in napalm rework (Part I)
    if (!activeNapalm) return;
    const time = Date.now() * 0.003;
    for (let x = 0; x < canvas.width; x++) {
      if (activeNapalm[x] > 0.5) {
        const groundY = Terrain.groundAt(x);
        const depth = activeNapalm[x];
        // Fire colour cycling
        const r = 255;
        const g = Math.floor(68 + 100 * (0.5 + 0.5 * Math.sin(time + x * 0.1)));
        const b = 0;
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(x, groundY - depth, 1, depth);
      }
    }
    ctx.globalAlpha = 1;
  }

  // ── Mushroom cloud ────────────────────────────────────────────────────────
  const MUSHROOM_SCALES = {
    'baby-nuke': 0.55,
    'nuke':      1.0,
    'mega-nuke': 1.6,
  };

  function spawnMushroomCloud(cx, cy, weaponId) {
    const scale = MUSHROOM_SCALES[weaponId] || 1.0;
    mushrooms.push({
      cx, cy, scale,
      startTime: Date.now(),
      duration: 3500, // 3.5 seconds
    });
  }

  function drawMushroomCloud(mc) {
    const elapsed = (Date.now() - mc.startTime) / mc.duration;
    if (elapsed > 1) return false; // done

    const progress = Math.min(1, elapsed);
    const scale = mc.scale;
    const cx = mc.cx;
    const cy = mc.cy;

    // Overall alpha: full until 0.75, then fade
    const alpha = progress < 0.75 ? 1.0 : 1.0 - (progress - 0.75) / 0.25;
    ctx.save();
    ctx.globalAlpha = alpha;

    // Phase 1 (0–0.3): rising fireball
    if (progress < 0.6) {
      const fireP = Math.min(1, progress / 0.3);
      const fireR = 20 * scale + 40 * scale * fireP;
      const fireY = cy - progress * 280 * scale;
      const grad = ctx.createRadialGradient(cx, fireY, 0, cx, fireY, fireR);
      grad.addColorStop(0, 'rgba(255,255,220,0.95)');
      grad.addColorStop(0.3, 'rgba(255,180,50,0.85)');
      grad.addColorStop(0.7, 'rgba(255,100,20,0.6)');
      grad.addColorStop(1, 'rgba(180,40,10,0)');
      ctx.beginPath();
      ctx.arc(cx, fireY, fireR, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // Phase 2 (0.2–0.7): cap forms — flattened ellipse
    if (progress >= 0.2 && progress <= 1.0) {
      const capP = Math.min(1, (progress - 0.2) / 0.5);
      const capW = 80 * scale * capP;
      const capH = capW * 0.55;
      const capY = cy - 280 * scale * Math.min(1, progress / 0.6);
      const capGrad = ctx.createRadialGradient(cx, capY, 0, cx, capY, capW);
      capGrad.addColorStop(0, 'rgba(255,255,200,0.9)');
      capGrad.addColorStop(0.3, 'rgba(255,160,40,0.8)');
      capGrad.addColorStop(0.7, 'rgba(200,60,10,0.6)');
      capGrad.addColorStop(1, 'rgba(100,30,10,0)');
      ctx.beginPath();
      ctx.ellipse(cx, capY, capW, capH, 0, 0, Math.PI * 2);
      ctx.fillStyle = capGrad;
      ctx.fill();
    }

    // Phase 3 (0.3–1.0): stem — tapered trapezoid
    if (progress >= 0.3) {
      const stemP = Math.min(1, (progress - 0.3) / 0.7);
      const capY = cy - 280 * scale * Math.min(1, progress / 0.6);
      const baseW = 40 * scale * 0.25;
      const waistW = 40 * scale * 0.10;
      const stemAlpha = alpha * 0.7;
      ctx.globalAlpha = stemAlpha;
      ctx.beginPath();
      ctx.moveTo(cx - baseW, cy);
      ctx.lineTo(cx + baseW, cy);
      ctx.lineTo(cx + waistW, capY + 20 * scale);
      ctx.lineTo(cx - waistW, capY + 20 * scale);
      ctx.closePath();
      ctx.fillStyle = 'rgba(140,50,10,0.6)';
      ctx.fill();
      ctx.globalAlpha = alpha;
    }

    // Phase 4 (0.2–0.5): dust ring
    if (progress >= 0.2 && progress <= 0.8) {
      const ringP = Math.min(1, (progress - 0.2) / 0.3);
      const ringR = 80 * scale * 2.5 * ringP;
      const ringAlpha = alpha * (1 - ringP) * 0.4;
      ctx.globalAlpha = ringAlpha;
      ctx.beginPath();
      ctx.ellipse(cx, cy, ringR, ringR * 0.15, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#c8a060';
      ctx.fill();
      ctx.globalAlpha = alpha;
    }

    ctx.restore();
    return true; // still active
  }

  function drawMushrooms() {
    mushrooms = mushrooms.filter(mc => drawMushroomCloud(mc));
  }

  // ── Render ────────────────────────────────────────────────────────────────
  function redraw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawSky();               // sky gradient + stars/clouds
    drawParticles();         // wind debris in the sky
    drawBalloons();          // balloons behind terrain (high altitude)
    Terrain.drawGround(ctx); // ground shape + grass
    drawMud();               // mud flow layer (before tanks)
    drawNapalmLayer();       // napalm fire layer (before tanks)
    drawCharredTerrain();    // charred ground from tank deaths
    drawMines();             // mines between terrain and tanks
    drawTanks();             // tanks on the ground
    drawFuelIndicator();     // fuel movement indicator
    drawSweeps();            // sweep pulse animations
    drawMushrooms();         // mushroom clouds above everything
    drawMessages();          // prize/event messages on top of everything
    drawActiveTankMarker();  // active-tank chevrons on top of everything
  }

  // ── Active-tank marker (top/bottom chevrons) ─────────────────────────────
  function drawActiveTankMarker() {
    if (state !== 'AIM' && state !== 'FIRE' && state !== 'DROPPING') return;
    const p = players[activeIdx];
    if (!p || !p.alive) return;
    const tank = p.tankRoster[p.activeTankIdx];
    if (!tank || !tank.alive) return;

    const tx = tank.x;
    const bobOffset = Math.sin(Date.now() * 0.006) * 3; // +-3px at ~1Hz
    const colour = p.colour;

    ctx.save();
    // Top arrow: downward-pointing triangle
    const topTipY = 18 + bobOffset;
    const topBaseY = 4 + bobOffset;
    ctx.fillStyle = colour;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tx, topTipY);
    ctx.lineTo(tx - 9, topBaseY);
    ctx.lineTo(tx + 9, topBaseY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bottom arrow: upward-pointing triangle
    const botTipY = canvas.height - 18 - bobOffset;
    const botBaseY = canvas.height - 4 - bobOffset;
    ctx.beginPath();
    ctx.moveTo(tx, botTipY);
    ctx.lineTo(tx - 9, botBaseY);
    ctx.lineTo(tx + 9, botBaseY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Draw a single tank at canvas coords (x, y) where y is ~8px above the terrain.
  // Layers (back to front): tracks → hull → barrel → turret dome → labels.
  function drawTankBody(x, y, colour, angle) {
    const rad = angle * Math.PI / 180;
    x = Math.round(x); y = Math.round(y);

    // ── Tracks ──────────────────────────────────────────────────────────────
    // Rounded dark band; wheel nubs along the bottom edge.
    ctx.fillStyle = '#28281e';
    ctx.beginPath();
    ctx.roundRect(x - 15, y, 30, 7, 3);
    ctx.fill();

    // Individual road-wheel nubs (5 small discs peaking below the track)
    ctx.fillStyle = '#1c1c14';
    for (let i = 0; i < 5; i++) {
      const wx = x - 11 + i * 5.5;
      ctx.beginPath();
      ctx.arc(wx, y + 6, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Thin highlight strip along the top of the track
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.beginPath();
    ctx.roundRect(x - 14, y + 1, 28, 2, 1);
    ctx.fill();

    // ── Hull body (slight trapezoid — wider at base) ───────────────────────
    const hBot = y;          // hull bottom flush with track top
    const hTop = y - 10;    // hull top
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(x - 14, hBot);
    ctx.lineTo(x + 14, hBot);
    ctx.lineTo(x + 11, hTop);
    ctx.lineTo(x - 11, hTop);
    ctx.closePath();
    ctx.fill();

    // Hull top-face highlight (lit from above)
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.moveTo(x - 11, hTop);
    ctx.lineTo(x + 11, hTop);
    ctx.lineTo(x + 9,  hTop + 3);
    ctx.lineTo(x - 9,  hTop + 3);
    ctx.closePath();
    ctx.fill();

    // Hull lower shadow band
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.moveTo(x - 14, hBot);
    ctx.lineTo(x + 14, hBot);
    ctx.lineTo(x + 11, hBot - 3);
    ctx.lineTo(x - 11, hBot - 3);
    ctx.closePath();
    ctx.fill();

    // ── Barrel (drawn before the turret dome so dome sits over its base) ───
    const pivotY = hTop - 1;
    ctx.save();
    ctx.translate(x, pivotY);
    ctx.rotate(Math.PI / 2 - rad);  // 90° aimInternal → straight up

    // Main shaft
    ctx.fillStyle = colour;
    ctx.fillRect(-1.5, -17, 3, 17);

    // Muzzle brake (wider cap at the tip)
    ctx.fillRect(-2.5, -17, 5, 3.5);

    // Shadow along one side of the barrel for depth
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.fillRect(0.5, -13, 1.2, 11);

    ctx.restore();

    // ── Turret dome ──────────────────────────────────────────────────────────
    // Flat ring base first so the barrel root is hidden
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.ellipse(x, pivotY, 10, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Upper dome (half-ellipse)
    ctx.beginPath();
    ctx.ellipse(x, pivotY, 10, 8, 0, Math.PI, 0);
    ctx.fill();

    // Top-left gleam
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.ellipse(x - 3, pivotY - 3, 5, 3.5, -0.3, Math.PI, 0);
    ctx.fill();

    // Lower rim shadow
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.beginPath();
    ctx.ellipse(x, pivotY, 10, 3.5, 0, Math.PI, 0);
    ctx.fill();

    // Crisp outline
    ctx.strokeStyle = 'rgba(0,0,0,0.30)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.ellipse(x, pivotY, 10, 8, 0, Math.PI, 0);
    ctx.stroke();
  }

  // Draw a parachute above a tank at canvas (x, y).
  // canopyRx/canopyRy controls the ellipse size; sway offsets the whole chute sideways.
  function drawParachute(x, y, colour, canopyRx, canopyRy, sway) {
    const topY    = y - canopyRy - 42;   // top of canopy above the tank
    const centreX = x + sway;

    // Canopy fill — semi-transparent white with a colour tint at the crown
    const grad = ctx.createRadialGradient(centreX, topY + canopyRy * 0.3, 0, centreX, topY + canopyRy * 0.5, canopyRx);
    grad.addColorStop(0, colour);
    grad.addColorStop(0.4, 'rgba(255,255,255,0.90)');
    grad.addColorStop(1, 'rgba(255,255,255,0.65)');

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(centreX, topY + canopyRy, canopyRx, canopyRy, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Panel dividers (3 ribs on the visible face)
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1;
    for (let i = -1; i <= 1; i++) {
      const ribX = centreX + (canopyRx * 0.45) * i;
      ctx.beginPath();
      ctx.moveTo(ribX, topY + canopyRy);
      ctx.quadraticCurveTo(centreX + (canopyRx * 0.15) * i, topY + canopyRy * 0.4, centreX, topY + canopyRy * 0.1);
      ctx.stroke();
    }

    // Canopy outline
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(centreX, topY + canopyRy, canopyRx, canopyRy, 0, Math.PI, 0);
    ctx.closePath();
    ctx.stroke();

    // 4 ropes from canopy rim corners down to tank top
    const ropeAnchors = [-0.9, -0.4, 0.4, 0.9];
    ctx.strokeStyle = 'rgba(200,200,200,0.75)';
    ctx.lineWidth = 0.8;
    ropeAnchors.forEach(t => {
      ctx.beginPath();
      ctx.moveTo(centreX + canopyRx * t, topY + canopyRy);
      ctx.lineTo(x, y - 18);
      ctx.stroke();
    });

    ctx.restore();
  }

  function drawTanks() {
    const lopa = getLabelOpacity();

    // Build a quick lookup of which players are still dropping
    const droppingSet = new Set(droppers.filter(d => !d.done).map(d => d.p));
    // Build a quick lookup of which players are actively falling with chute
    const fallerChuteSet = new Set(fallers.filter(f => !f.done && f.p.activeChuteId && Weapons.get(f.p.activeChuteId) && (f.p.inventory[f.p.activeChuteId] > 0)).map(f => f.p));

    players.forEach(p => {
      if (!p.alive) return;

      p.tankRoster.forEach((tank, ti) => {
        if (tank.hp <= 0 && !p.burning) return;
        if (!tank.alive && !p.burning) return;

        const x = tank.x, y = tank.y;
        const isActiveTank = state === 'AIM' && players[activeIdx] === p && ti === p.activeTankIdx;
        const angle = isActiveTank ? aimInternal : (tank.angle || 90);

        // Find this player's dropper (if still in DROPPING state)
        const dropper = droppingSet.has(p)
          ? droppers.find(d => d.p === p)
          : null;

        if (dropper && ti === 0) {
          // Draw parachute behind the tank body (only for first tank during drop)
          const sway = Math.sin(dropper.wobblePhase) * 5;
          drawParachute(x, y, p.colour, 26, 16, sway);
        }

        // Draw parachute during fall damage with equipped chute
        if (fallerChuteSet.has(p) && ti === p.activeTankIdx) {
          const sway = Math.sin(Date.now() * 0.005) * 4;
          drawParachute(x, y, p.colour, 24, 14, sway);
        }

        drawTankBody(x, y, p.colour, angle);

        // Draw burning flames
        if (p.burning && ti === p.activeTankIdx) {
          drawBurningFlames(x, y);
        }

        // Draw shield visual on all living tanks for the player
        if (p.shield > 0 && tank.alive) {
          drawShieldBubble(x, y, p.shield, p.deflector);
        }

        // Name label and HP bar — fades after 5 s, Shift to reveal
        if (lopa > 0) {
          ctx.save();
          ctx.globalAlpha = lopa;

          // HP bar
          const barW = 32, barH = 4;
          ctx.fillStyle = '#222';
          ctx.fillRect(x - barW / 2, y - 38, barW, barH);
          ctx.fillStyle = tank.hp > 50 ? '#60e060' : tank.hp > 25 ? '#e0c060' : '#e06060';
          ctx.fillRect(x - barW / 2, y - 38, barW * (tank.hp / 100), barH);

          // Name label (show on first alive tank only to avoid clutter)
          if (ti === p.activeTankIdx || p.tankRoster.length === 1) {
            ctx.fillStyle = isActiveTank ? p.colour : 'rgba(255,255,255,0.7)';
            ctx.font = '10px Courier New';
            ctx.textAlign = 'center';
            ctx.fillText(p.name, x, y - 42);
          }

          ctx.restore();
        }
      });
    });
  }

window.addEventListener('load', init);
