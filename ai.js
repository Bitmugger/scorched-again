// Scorched Again — AI player archetypes
//
// Each archetype exposes a choose(state, player) function that returns
//   { angleDeg, power, weaponId }
// where state is the full game state snapshot passed by game.js.
//
// Original archetypes: Moron, Shooter, Tosser, Spoiler, Cyborg
// New personalities: Grunt, Ricochet, Recruit, Wildcard, Berserker, Wrecker, Marksman
// Plus: Random Computer (resolves to one of the 7 new types at game start)

const AI = (() => {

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
      return !w.utility && !w.fill && !w.mudFlow && !w.burrow && !w.sweep && !w.mineField && w.damage > 0;
    });
    if (candidates.length) return candidates[Math.floor(Math.random() * candidates.length)];
    return 'baby-missile';
  }

  function pickTerrainWeapon(player) {
    const inv = player.inventory || {};
    const candidates = Object.keys(inv).filter(id => {
      if (inv[id] <= 0) return false;
      var w = typeof Weapons !== 'undefined' ? Weapons.get(id) : null;
      if (!w) return false;
      return w.fill || w.mudFlow || w.burrow;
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
  function isCovered(state, player, firingAngleDeg) {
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

  function nearestObstacleX(state, player, firingAngleDeg) {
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
    const clearerWeapon = ['baby-digger', 'digger', 'baby-missile'].find(id =>
      id === 'baby-missile' || (player.inventory[id] > 0)
    );
    const dxToObst = obstX - player.x;
    const clearAngle = dxToObst > 0 ? 70 : 110;
    return { angleDeg: clearAngle, power: 20 + Math.random() * 20, weaponId: clearerWeapon || 'baby-missile' };
  }

  // ── Original archetypes ────────────────────────────────────────────────────

  function moron(state, player) {
    return {
      angleDeg: Math.random() * 178 + 1,
      power:    Math.random() * 99  + 1,
      weaponId: 'baby-missile'
    };
  }

  function shooter(state, player) {
    const target = pickTarget(state, player);
    if (!target) return moron(state, player);
    const dx = target.x - player.x;
    const dy = player.y - target.y;
    let angleDeg = Math.atan2(dy, Math.abs(dx)) * 180 / Math.PI;
    if (dx < 0) angleDeg = 180 - angleDeg;
    return { angleDeg, power: 50 + Math.random() * 20, weaponId: 'baby-missile' };
  }

  function tosser(state, player) {
    const target = pickTarget(state, player);
    if (!target) return moron(state, player);
    const mem = player.aiMemory || (player.aiMemory = { angleDeg: 90, power: 50, lastDeltaX: null });
    if (mem.lastDeltaX !== null) {
      if (Math.abs(mem.lastDeltaX) > 20) {
        mem.power = Math.min(100, Math.max(1, mem.power + (mem.lastDeltaX > 0 ? 3 : -3)));
      }
    }
    const dx = target.x - player.x;
    const dy = player.y - target.y;
    let baseAngle = Math.atan2(dy, Math.abs(dx)) * 180 / Math.PI;
    if (dx < 0) baseAngle = 180 - baseAngle;
    mem.angleDeg = baseAngle + (Math.random() - 0.5) * 10;
    return { angleDeg: Math.max(1, Math.min(179, mem.angleDeg)), power: mem.power, weaponId: 'baby-missile' };
  }

  function spoiler(state, player) {
    const target = pickTarget(state, player);
    if (!target) return moron(state, player);
    return solveWithNoise(state, player, target, 0, 0, 'baby-missile');
  }

  function cyborg(state, player) {
    if (player.lastAttacker) {
      const attacker = state.players.find(p => p.id === player.lastAttacker);
      if (attacker && attacker.hp > 0) player._preferredTarget = attacker.id;
    } else {
      const weakest = state.players.filter(p => p.id !== player.id && p.hp > 0).sort((a, b) => a.hp - b.hp)[0];
      if (weakest) player._preferredTarget = weakest.id;
    }
    return spoiler(state, player);
  }

  // ── New personalities ──────────────────────────────────────────────────────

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

    // Prefer bounce rounds if available
    const hasBounce = player.inventory['bounce-round'] && player.inventory['bounce-round'] > 0;
    if (hasBounce) {
      const noisePos = (Math.random() - 0.5) * 20;    // ±10m
      const noiseWind = (Math.random() - 0.5) * 6;     // ±3 km/h
      return solveWithNoise(state, player, target, noisePos, noiseWind, 'bounce-round');
    }

    // Fallback to grunt-style with wrap awareness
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
    }
    if (mem.mode === 'ricochet') return ricochet(state, player);
    return grunt(state, player);
  }

  // ── Berserker ──────────────────────────────────────────────────────────────
  function berserker(state, player) {
    const mem = ensureMemory(player);
    // Switch target every miss (misses >= 1)
    if (!mem.targetId || mem.misses >= 1) {
      // 25% chance of self-targeting
      if (Math.random() < 0.25) {
        // Aim in own direction but deliberately miss
        const t = pickRandomTarget(state, player);
        mem.targetId = t ? t.id : null;
      } else {
        const t = pickRandomTarget(state, player);
        mem.targetId = t ? t.id : null;
      }
      mem.misses = 0;
      mem.weaponId = pickDirectDamageWeapon(player);
    }
    const target = state.players.find(p => p.id === mem.targetId && p.hp > 0);
    if (!target) { mem.targetId = null; mem.misses = 0; return berserker(state, player); }

    if (mem.weaponId !== 'baby-missile' && (!player.inventory[mem.weaponId] || player.inventory[mem.weaponId] <= 0)) {
      mem.weaponId = pickDirectDamageWeapon(player);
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
  function marksman(state, player) {
    const mem = ensureMemory(player);
    if (!mem.targetId || mem.misses >= 3) {
      const t = pickClosestTarget(state, player);
      mem.targetId = t ? t.id : null;
      mem.misses = 0;
      mem.perfectMode = false;
      mem.weaponId = pickDirectDamageWeapon(player);
    }
    const target = state.players.find(p => p.id === mem.targetId && p.hp > 0);
    if (!target) { mem.targetId = null; mem.misses = 0; return marksman(state, player); }

    if (mem.weaponId !== 'baby-missile' && (!player.inventory[mem.weaponId] || player.inventory[mem.weaponId] <= 0)) {
      mem.weaponId = pickDirectDamageWeapon(player);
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

  // ── Public API ─────────────────────────────────────────────────────────────
  const ARCHETYPES = {
    moron:      { label: 'Moron',      fn: moron },
    shooter:    { label: 'Shooter',    fn: shooter },
    tosser:     { label: 'Tosser',     fn: tosser },
    spoiler:    { label: 'Spoiler',    fn: spoiler },
    cyborg:     { label: 'Cyborg',     fn: cyborg },
    grunt:      { label: 'Grunt',      fn: grunt },
    ricochet:   { label: 'Ricochet',   fn: ricochet },
    recruit:    { label: 'Recruit',    fn: recruit },
    wildcard:   { label: 'Wildcard',   fn: wildcard },
    berserker:  { label: 'Berserker',  fn: berserker },
    wrecker:    { label: 'Wrecker',    fn: wrecker },
    marksman:   { label: 'Marksman',   fn: marksman },
    'random-cpu': { label: 'Random Computer', fn: null },
  };

  const NEW_TYPES = ['grunt', 'ricochet', 'recruit', 'wildcard', 'berserker', 'wrecker', 'marksman'];

  function choose(state, player) {
    // Random Computer: resolve on first call
    if (player.aiType === 'random-cpu') {
      const mem = ensureMemory(player);
      if (!mem.resolvedType) {
        mem.resolvedType = NEW_TYPES[Math.floor(Math.random() * NEW_TYPES.length)];
      }
      player.aiType = mem.resolvedType;
    }

    const arch = ARCHETYPES[player.aiType] || ARCHETYPES.moron;
    if (!arch.fn) return moron(state, player);
    const shot = arch.fn(state, player);
    // Check terrain occlusion before firing
    const covered = handleCovered(state, player, shot.angleDeg);
    if (covered) return covered;
    return shot;
  }

  function list() {
    return Object.entries(ARCHETYPES).map(([id, a]) => ({ id, label: a.label }));
  }

  return { choose, list, ARCHETYPES, isCovered, nearestObstacleX };
})();
