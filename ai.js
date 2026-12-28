// Scorched Again — AI player archetypes
//
// Each archetype exposes a choose(state, player) function that returns
//   { angleDeg, power, weaponId }
// where state is the full game state snapshot passed by game.js.
//
// Personalities: Grunt, Ricochet, Recruit, Wildcard, Berserker, Wrecker, Marksman
// Plus: Random Computer (resolves to one of the 7 types at game start)

  // ── Shared helpers ────────────────────────────────────────────────────────

  function pickTarget(state, player) {
    const candidates = state.players.filter(p => p.id !== player.id && p.hp > 0);
    if (!candidates.length) return null;
    if (player._preferredTarget) {
      const pref = candidates.find(p => p.id === player._preferredTarget);
      if (pref) return pref;
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function pickClosestTarget(state, player) {
    const candidates = state.players.filter(p => p.id !== player.id && p.hp > 0);
    if (!candidates.length) return null;
    candidates.sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x));
    return candidates[0];
  }

  function pickRandomTarget(state, player) {
    const candidates = state.players.filter(p => p.id !== player.id && p.hp > 0);
    if (!candidates.length) return null;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function pickDirectDamageWeapon(player) {
    const inv = player.inventory || {};
    // Prefer non-utility, non-terrain weapons with positive damage
    const candidates = Object.keys(inv).filter(id => {
      if (inv[id] <= 0) return false;
      var w = typeof Weapons !== 'undefined' ? Weapons.get(id) : null;
      if (!w) return false;
      return !w.utility && !w.fill && !w.mudFlow && !w.digger && !w.sweep && !w.mineField && w.damage > 0;
    });
    if (candidates.length) return candidates[Math.floor(Math.random() * candidates.length)];
    return 'baby-missile';
  }

  // Marksman prefers HEAT (missile) first, then nukes — methodical precision (#359)
  function pickMarksmanWeapon(player) {
    const inv = player.inventory || {};
    const PRIORITY = ['missile', 'nuke-sm', 'nuke', 'nuke-xl'];
    for (const id of PRIORITY) {
      if ((inv[id] || 0) > 0) return id;
    }
    return pickDirectDamageWeapon(player);
  }

  function pickTerrainWeapon(player) {
    const inv = player.inventory || {};
    const candidates = Object.keys(inv).filter(id => {
      if (inv[id] <= 0) return false;
      var w = typeof Weapons !== 'undefined' ? Weapons.get(id) : null;
      if (!w) return false;
      return w.fill || w.mudFlow || w.digger;
    });
    if (candidates.length) return candidates[Math.floor(Math.random() * candidates.length)];
    return null;
  }

  // Solve for angle/power using spoiler grid search, with noise offsets
  function solveWithNoise(state, player, target, noisePosM, noiseWindKmh, weaponId) {
    const PX_PER_M = state.canvasWidth / 1000;
    const targetXNoisy = target.x + noisePosM * PX_PER_M;
    // Wind noise: convert km/h noise to internal wind units (70 = 100 km/h)
    const windNoisy = state.env.wind + (noiseWindKmh / 100 * 70);

    function landX(angleDeg, power) {
      var result = player.x;
      Physics.simulate({
        x: player.x, y: player.y, angleDeg: angleDeg, power: power,
        wind: windNoisy, gravity: state.env.gravity,
        canvasWidth: state.canvasWidth, canvasHeight: state.canvasHeight,
        onStep: function(px, py) {
          if (py >= state.terrain.groundAt(px)) { result = px; return false; }
          if (px < 0 || px > state.canvasWidth) { result = px; return false; }
        }
      });
      return result;
    }

    var best = null, bestDist = Infinity;
    for (var a = 5; a < 175; a += 5) {
      for (var p = 20; p <= 100; p += 10) {
        var lx = landX(a, p);
        var dist = Math.abs(lx - targetXNoisy);
        if (dist < bestDist) { bestDist = dist; best = { a: a, p: p }; }
      }
    }

    return {
      angleDeg: best ? best.a + (Math.random() - 0.5) * 4 : 90,
      power:    best ? best.p + (Math.random() - 0.5) * 4 : 50,
      weaponId: weaponId || 'baby-missile'
    };
  }

  // ── Terrain occlusion ("Covered" mechanic) ──────────────────────────────
export function isCovered(state, player, firingAngleDeg) {
    const PX_PER_M = state.canvasWidth / 1000;
    const barrelY = player.y - 12;
    const dir = firingAngleDeg <= 90 ? 1 : -1;
    for (let dm = 1; dm <= 10; dm++) {
      const checkX = player.x + dir * dm * PX_PER_M;
      if (checkX < 0 || checkX >= state.canvasWidth) break;
      if (state.terrain.groundAt(checkX) < barrelY) return true;
    }
    return false;
  }

export function nearestObstacleX(state, player, firingAngleDeg) {
    const PX_PER_M = state.canvasWidth / 1000;
    const dir = firingAngleDeg <= 90 ? 1 : -1;
    for (let dm = 1; dm <= 10; dm++) {
      const checkX = player.x + dir * dm * PX_PER_M;
      if (checkX < 0 || checkX >= state.canvasWidth) break;
      if (state.terrain.groundAt(checkX) < player.y - 12) return checkX;
    }
    return player.x + dir * 5 * PX_PER_M;
  }

  function handleCovered(state, player, tentativeAngle) {
    if (!isCovered(state, player, tentativeAngle)) return null;
    const obstX = nearestObstacleX(state, player, tentativeAngle);
    const clearerWeapon = ['digger-1', 'digger-2', 'digger-3', 'baby-missile'].find(id =>
      id === 'baby-missile' || (player.inventory[id] > 0)
    );
    const dxToObst = obstX - player.x;
    const clearAngle = dxToObst > 0 ? 70 : 110;
    return { angleDeg: clearAngle, power: 20 + Math.random() * 20, weaponId: clearerWeapon || 'baby-missile' };
  }

  // ── Fallback for unknown types ─────────────────────────────────────────────
  function randomFire(state, player) {
    return {
      angleDeg: Math.random() * 178 + 1,
      power:    Math.random() * 99  + 1,
      weaponId: 'baby-missile'
    };
  }

  // ── Personalities ──────────────────────────────────────────────────────────

  function ensureMemory(player) {
    if (!player.aiMemory || typeof player.aiMemory !== 'object') player.aiMemory = {};
    return player.aiMemory;
  }

  // ── Grunt ──────────────────────────────────────────────────────────────────
  function grunt(state, player) {
    const mem = ensureMemory(player);
    if (!mem.targetId || mem.misses >= 3) {
      const t = pickClosestTarget(state, player);
      mem.targetId = t ? t.id : null;
      mem.misses = 0;
      mem.weaponId = pickDirectDamageWeapon(player);
    }
    const target = state.players.find(p => p.id === mem.targetId && p.hp > 0);
    if (!target) { mem.targetId = null; mem.misses = 0; return grunt(state, player); }

    // Check ammo for chosen weapon
    if (mem.weaponId !== 'baby-missile' && (!player.inventory[mem.weaponId] || player.inventory[mem.weaponId] <= 0)) {
      mem.weaponId = pickDirectDamageWeapon(player);
    }

    const noisePos = (Math.random() - 0.5) * 100;    // ±50m
    const noiseWind = (Math.random() - 0.5) * 20;     // ±10 km/h
    return solveWithNoise(state, player, target, noisePos, noiseWind, mem.weaponId);
  }

  // ── Ricochet ───────────────────────────────────────────────────────────────
  function ricochet(state, player) {
    const mem = ensureMemory(player);
    if (!mem.targetId || mem.misses >= 3) {
      const t = pickClosestTarget(state, player);
      mem.targetId = t ? t.id : null;
      mem.misses = 0;
    }
    const target = state.players.find(p => p.id === mem.targetId && p.hp > 0);
    if (!target) { mem.targetId = null; mem.misses = 0; return ricochet(state, player); }

    const hasBounce = player.inventory['bounce-round'] && player.inventory['bounce-round'] > 0;

    // When bouncy walls are active, prefer Bank Shot and attempt wall-bounce shots
    if (state.shotWrap === 'bounce') {
      const weaponId = hasBounce ? 'bounce-round' : pickDirectDamageWeapon(player);
      // Aim toward the nearest wall at a steep angle so the shot bounces back toward the target
      const nearestWall = player.x < state.canvasWidth / 2 ? 0 : state.canvasWidth;
      const aimTowardLeft = nearestWall === 0;
      // Steep angle toward the wall: ~20–45° on the wall side
      const baseSteepAngle = aimTowardLeft ? 20 + Math.random() * 25 : 135 + Math.random() * 25;
      const power = 50 + Math.random() * 40;
      const noiseAngle = (Math.random() - 0.5) * 10;
      return {
        angleDeg: baseSteepAngle + noiseAngle,
        power,
        weaponId,
      };
    }

    // Prefer bounce rounds if available (non-bounce-wall mode)
    if (hasBounce) {
      const noisePos = (Math.random() - 0.5) * 20;    // ±10m
      const noiseWind = (Math.random() - 0.5) * 6;     // ±3 km/h
      return solveWithNoise(state, player, target, noisePos, noiseWind, 'bounce-round');
    }

    // No bounce walls and no bank shot: prefer rollers/napalm/small nukes, near-miss style (#357)
    const inv = player.inventory || {};
    const indirectPrefer = ['roller-s', 'roller-m', 'napalm-s', 'napalm', 'nuke-sm', 'betty-s'];
    const indirectWeapon = indirectPrefer.find(id => inv[id] > 0);
    if (indirectWeapon) {
      // Near-miss: aim slightly past the target to let weapon spread/flow do the work
      const nearMissOffset = (Math.random() < 0.5 ? 1 : -1) * (15 + Math.random() * 20);
      const noiseWind = (Math.random() - 0.5) * 10;
      return solveWithNoise(state, player, target, nearMissOffset, noiseWind, indirectWeapon);
    }

    // Ultimate fallback: grunt-style direct fire
    if (!mem.weaponId || mem.weaponId === 'bounce-round') mem.weaponId = pickDirectDamageWeapon(player);
    const noisePos = (Math.random() - 0.5) * 100;
    const noiseWind = (Math.random() - 0.5) * 20;
    return solveWithNoise(state, player, target, noisePos, noiseWind, mem.weaponId);
  }

  // ── Recruit ────────────────────────────────────────────────────────────────
  function recruit(state, player) {
    const mem = ensureMemory(player);
    if (!mem.targetId || mem.misses >= 3) {
      const t = pickRandomTarget(state, player);
      mem.targetId = t ? t.id : null;
      mem.misses = 0;
      mem.weaponId = pickDirectDamageWeapon(player);
    }
    const target = state.players.find(p => p.id === mem.targetId && p.hp > 0);
    if (!target) { mem.targetId = null; mem.misses = 0; return recruit(state, player); }

    if (mem.weaponId !== 'baby-missile' && (!player.inventory[mem.weaponId] || player.inventory[mem.weaponId] <= 0)) {
      mem.weaponId = pickDirectDamageWeapon(player);
    }

    const noisePos = (Math.random() - 0.5) * 200;     // ±100m
    const noiseWind = (Math.random() - 0.5) * 40;      // ±20 km/h
    return solveWithNoise(state, player, target, noisePos, noiseWind, mem.weaponId);
  }

  // ── Wildcard ───────────────────────────────────────────────────────────────
  function wildcard(state, player) {
    const mem = ensureMemory(player);
    if (!mem.targetId || mem.misses >= 3) {
      const t = pickClosestTarget(state, player);
      mem.targetId = t ? t.id : null;
      mem.misses = 0;
      mem.mode = Math.random() < 0.5 ? 'ricochet' : 'grunt';
      mem.hasMoved = false;
    }

    // If fuel available and hasn't moved yet this target session, move before firing (#361)
    const hasFuel = player.inventory && player.inventory['fuel'] > 0;
    if (hasFuel && !mem.hasMoved) {
      mem.hasMoved = true;
      const PX_PER_M = state.canvasWidth / 1000;
      const moveM = 20 + Math.random() * 60; // 20–80 m
      const dir = Math.random() < 0.5 ? -1 : 1;
      const newX = Math.max(20, Math.min(state.canvasWidth - 20, player.x + dir * moveM * PX_PER_M));
      return { action: 'fuel-move', targetX: newX, fuelItem: { movesM: 50 } };
    }

    if (mem.mode === 'ricochet') return ricochet(state, player);
    return grunt(state, player);
  }

  // ── Berserker weapon picker ────────────────────────────────────────────────
  function pickBerserkerWeapon(player) {
    const chaosOrder = [
      'mirv-3-light', 'mirv-3-heavy', 'mirv-5-light', 'mirv-5-heavy',
      'dirty-dan-1', 'dirty-dan-2', 'dirty-dan-3', 'dirty-dan-carpet-1', 'dirty-dan-carpet-2',
      'betty-s', 'betty-l', 'betty-chain', 'betty-super',
      'napalm-l', 'napalm', 'napalm-s',
      'roller-l', 'roller-m', 'roller-s',
    ];
    for (const id of chaosOrder) {
      if (player.inventory[id] && player.inventory[id] > 0) return id;
    }
    return pickDirectDamageWeapon(player);
  }

  // ── Berserker ──────────────────────────────────────────────────────────────
  // Pick a chaos weapon for Berserker — preferring MIRV, betty, dirty-dan, rollers, napalm (#358)
  function pickBerserkerWeapon(player) {
    const inv = player.inventory || {};
    const chaosWeapons = ['mirv-3-light', 'mirv-3-heavy', 'mirv-5-light', 'mirv-5-heavy',
                          'betty-s', 'betty-l', 'betty-chain', 'betty-super',
                          'dirty-dan-1', 'dirty-dan-2', 'dirty-dan-3',
                          'roller-s', 'roller-m', 'roller-l',
                          'napalm-s', 'napalm', 'napalm-l'];
    const owned = chaosWeapons.filter(id => inv[id] > 0);
    if (owned.length) return owned[Math.floor(Math.random() * owned.length)];
    return pickDirectDamageWeapon(player);
  }

  function berserker(state, player) {
    const mem = ensureMemory(player);
    // Switch target every miss (misses >= 1)
    if (!mem.targetId || mem.misses >= 1) {
      // 25% chance of self-targeting (#339)
      if (Math.random() < 0.25) {
        mem.targetId = player.id; // aim at own tank
      } else {
        const t = pickRandomTarget(state, player);
        mem.targetId = t ? t.id : null;
      }
      mem.misses = 0;
      mem.weaponId = pickBerserkerWeapon(player);
    }
    const target = state.players.find(p => p.id === mem.targetId && p.hp > 0);
    if (!target) { mem.targetId = null; mem.misses = 0; return berserker(state, player); }

    if (mem.weaponId !== 'baby-missile' && (!player.inventory[mem.weaponId] || player.inventory[mem.weaponId] <= 0)) {
      mem.weaponId = pickBerserkerWeapon(player);
    }

    const noisePos = (Math.random() - 0.5) * 200;
    const noiseWind = (Math.random() - 0.5) * 40;
    return solveWithNoise(state, player, target, noisePos, noiseWind, mem.weaponId);
  }

  // ── Wrecker ────────────────────────────────────────────────────────────────
  function wrecker(state, player) {
    const mem = ensureMemory(player);
    if (!mem.targetId || mem.misses >= 3) {
      const t = pickClosestTarget(state, player);
      mem.targetId = t ? t.id : null;
      mem.misses = 0;
      mem.terrainShotsLeft = 0;
    }
    const target = state.players.find(p => p.id === mem.targetId && p.hp > 0);
    if (!target) { mem.targetId = null; mem.misses = 0; return wrecker(state, player); }

    // 25% chance of terrain weapon
    if (mem.terrainShotsLeft > 0) {
      mem.terrainShotsLeft--;
      const tw = pickTerrainWeapon(player);
      if (tw) {
        const noisePos = (Math.random() - 0.5) * 100;
        const noiseWind = (Math.random() - 0.5) * 20;
        return solveWithNoise(state, player, target, noisePos / 2, noiseWind, tw);
      }
    }
    if (Math.random() < 0.25) {
      const tw = pickTerrainWeapon(player);
      if (tw) {
        mem.terrainShotsLeft = 2; // fire up to 3 times total
        const noisePos = (Math.random() - 0.5) * 100;
        const noiseWind = (Math.random() - 0.5) * 20;
        return solveWithNoise(state, player, target, noisePos / 2, noiseWind, tw);
      }
    }

    if (!mem.weaponId) mem.weaponId = pickDirectDamageWeapon(player);
    if (mem.weaponId !== 'baby-missile' && (!player.inventory[mem.weaponId] || player.inventory[mem.weaponId] <= 0)) {
      mem.weaponId = pickDirectDamageWeapon(player);
    }

    const noisePos = (Math.random() - 0.5) * 100;
    const noiseWind = (Math.random() - 0.5) * 20;
    return solveWithNoise(state, player, target, noisePos, noiseWind, mem.weaponId);
  }

  // ── Marksman ───────────────────────────────────────────────────────────────
  function pickMarksmanWeapon(player) {
    const inv = player.inventory || {};
    // Prefer HEAT (missile) and small/med nukes; fall back to baby-missile (#359)
    const preferred = ['missile', 'nuke-sm', 'nuke'];
    for (const id of preferred) {
      if (inv[id] > 0) return id;
    }
    return 'baby-missile';
  }

  function marksman(state, player) {
    const mem = ensureMemory(player);
    if (!mem.targetId || mem.misses >= 3) {
      const t = pickClosestTarget(state, player);
      mem.targetId = t ? t.id : null;
      mem.misses = 0;
      mem.perfectMode = false;
      mem.weaponId = pickMarksmanWeapon(player);   // (#359) prefer HEAT/nukes
    }
    const target = state.players.find(p => p.id === mem.targetId && p.hp > 0);
    if (!target) { mem.targetId = null; mem.misses = 0; return marksman(state, player); }

    if (mem.weaponId !== 'baby-missile' && (!player.inventory[mem.weaponId] || player.inventory[mem.weaponId] <= 0)) {
      mem.weaponId = pickMarksmanWeapon(player);   // (#359) re-select on ammo depletion
    }

    // 25% chance of perfect solve, or if already in perfect mode
    if (mem.perfectMode || Math.random() < 0.25) {
      mem.perfectMode = true;
      return solveWithNoise(state, player, target, 0, 0, mem.weaponId);
    }

    // Normal grunt-level noise
    const noisePos = (Math.random() - 0.5) * 100;
    const noiseWind = (Math.random() - 0.5) * 20;
    return solveWithNoise(state, player, target, noisePos, noiseWind, mem.weaponId);
  }

  // ── Shield deployment logic ────────────────────────────────────────────────
  // Returns true if the AI should deploy a shield before firing this turn.
  // The caller is responsible for checking inventory and performing the deployment.
export function shouldDeployShield(player) {
    const aiType = player.aiType || 'recruit';

    // Berserker never deploys shields
    if (aiType === 'berserker') return false;

    // Need a shield item in inventory
    const shieldIds = ['shield', 'shield-2', 'one-hit-wonder'];
    const hasShield = shieldIds.some(id => player.inventory && player.inventory[id] > 0);
    if (!hasShield) return false;

    // Check if a shield is already active on the current tank
    const activeTank = player.tankRoster && player.tankRoster[player.activeTankIdx];
    if (activeTank && activeTank.activeShieldId && activeTank.shieldStrength > 0) return false;

    const hp = player.hp;

    // Recruit: flat 30% regardless of HP
    if (aiType === 'recruit') return Math.random() < 0.30;

    // HP-based probability table
    let chance;
    if (hp >= 75)      chance = 0.10;
    else if (hp >= 50) chance = 0.30;
    else if (hp >= 25) chance = 0.60;
    else               chance = 0.85;

    // Per-personality modifiers
    if (aiType === 'marksman') {
      // Shields up early — higher chance at all HP levels
      chance = Math.min(1.0, chance + 0.15);
    } else if (aiType === 'grunt') {
      // Shields when things get rough — no modifier beyond table
    } else if (aiType === 'ricochet') {
      // Moderate shield tendency — slight boost
      chance = Math.min(1.0, chance + 0.05);
    } else if (aiType === 'wildcard') {
      // Slightly reduced tendency
      chance = Math.max(0, chance - 0.05);
    } else if (aiType === 'wrecker') {
      // Shields up when things are serious — no modifier
    }

    return Math.random() < chance;
  }

  // ── Public API ─────────────────────────────────────────────────────────────
export const ARCHETYPES = {
    grunt:      { label: 'Grunt',           fn: grunt },
    ricochet:   { label: 'Ricochet',        fn: ricochet },
    recruit:    { label: 'Recruit',         fn: recruit },
    wildcard:   { label: 'Wildcard',        fn: wildcard },
    berserker:  { label: 'Berserker',       fn: berserker },
    wrecker:    { label: 'Wrecker',         fn: wrecker },
    marksman:   { label: 'Marksman',        fn: marksman },
    'random-cpu':       { label: 'Random Computer', fn: null },
    'practice-target':  { label: 'Practice Target', fn: null },
  };

  const NEW_TYPES = ['grunt', 'ricochet', 'recruit', 'wildcard', 'berserker', 'wrecker', 'marksman'];

export function choose(state, player) {
    // Random Computer: resolve on first call
    if (player.aiType === 'random-cpu') {
      const mem = ensureMemory(player);
      if (!mem.resolvedType) {
        mem.resolvedType = NEW_TYPES[Math.floor(Math.random() * NEW_TYPES.length)];
      }
      player.aiType = mem.resolvedType;
    }

    const arch = ARCHETYPES[player.aiType] || ARCHETYPES.recruit;
    if (!arch.fn) return randomFire(state, player);
    const shot = arch.fn(state, player);
    // Check terrain occlusion before firing
    const covered = handleCovered(state, player, shot.angleDeg);
    if (covered) return covered;
    return shot;
  }

export function list() {
    return Object.entries(ARCHETYPES).map(([id, a]) => ({ id, label: a.label }));
  }
