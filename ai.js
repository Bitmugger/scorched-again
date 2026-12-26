// Scorched Again — AI player archetypes
//
// Each archetype exposes a choose(state, player) function that returns
//   { angleDeg, power, weaponId }
// where state is the full game state snapshot passed by game.js.
//
// Archetypes match the original Scorched Earth personalities:
//   Moron    — fires randomly
//   Shooter  — aims directly at a target, ignores wind/gravity
//   Tosser   — corrects angle based on where the last shot landed
//   Spoiler  — accounts for wind and gravity with a simple solver
//   Cyborg   — Spoiler + targets whoever attacked it last or lowest HP

const AI = (() => {

  // ── Moron ──────────────────────────────────────────────────────────────────
  function moron(state, player) {
    return {
      angleDeg: Math.random() * 178 + 1,
      power:    Math.random() * 99  + 1,
      weaponId: 'baby-missile'
    };
  }

  // ── Shooter ────────────────────────────────────────────────────────────────
  // Aims the barrel directly at a target tank; ignores projectile physics.
  function shooter(state, player) {
    const target = pickTarget(state, player);
    if (!target) return moron(state, player);

    const dx = target.x - player.x;
    const dy = player.y - target.y;   // canvas Y is flipped
    let angleDeg = Math.atan2(dy, Math.abs(dx)) * 180 / Math.PI;
    if (dx < 0) angleDeg = 180 - angleDeg;

    return { angleDeg, power: 50 + Math.random() * 20, weaponId: 'baby-missile' };
  }

  // ── Tosser ─────────────────────────────────────────────────────────────────
  // Remembers its last shot result and nudges angle/power toward the target.
  // `player.aiMemory` is a small object we hang on the player for state.
  function tosser(state, player) {
    const target = pickTarget(state, player);
    if (!target) return moron(state, player);

    const mem = player.aiMemory || (player.aiMemory = {
      angleDeg: 90, power: 50, lastDeltaX: null
    });

    if (mem.lastDeltaX !== null) {
      // Landed short → more power; long → less
      if (Math.abs(mem.lastDeltaX) > 20) {
        mem.power = Math.min(100, Math.max(1, mem.power + (mem.lastDeltaX > 0 ? 3 : -3)));
      }
    }

    // Recompute base angle toward target
    const dx = target.x - player.x;
    const dy = player.y - target.y;
    let baseAngle = Math.atan2(dy, Math.abs(dx)) * 180 / Math.PI;
    if (dx < 0) baseAngle = 180 - baseAngle;
    mem.angleDeg = baseAngle + (Math.random() - 0.5) * 10;

    return {
      angleDeg: Math.max(1, Math.min(179, mem.angleDeg)),
      power:    mem.power,
      weaponId: 'baby-missile'
    };
  }

  // ── Spoiler ────────────────────────────────────────────────────────────────
  // Iterative solver: fires test trajectories using the real physics engine.
  function spoiler(state, player) {
    const target = pickTarget(state, player);
    if (!target) return moron(state, player);

    function landX(angleDeg, power) {
      let result = player.x;
      Physics.simulate({
        x: player.x, y: player.y, angleDeg, power,
        wind:        state.env.wind,
        gravity:     state.env.gravity,
        canvasWidth:  state.canvasWidth,
        canvasHeight: state.canvasHeight,
        onStep(px, py) {
          if (py >= state.terrain.groundAt(px)) { result = px; return false; }
          if (px < 0 || px > state.canvasWidth)  { result = px; return false; }
        }
      });
      return result;
    }

    // Grid search over angles; pick closest landing
    let best = null, bestDist = Infinity;
    for (let a = 5; a < 175; a += 5) {
      for (let p = 20; p <= 100; p += 10) {
        const lx = landX(a, p);
        const dist = Math.abs(lx - target.x);
        if (dist < bestDist) { bestDist = dist; best = { a, p }; }
      }
    }

    return {
      angleDeg: best ? best.a + (Math.random() - 0.5) * 4 : 90,
      power:    best ? best.p + (Math.random() - 0.5) * 4 : 50,
      weaponId: 'baby-missile'
    };
  }

  // ── Cyborg ─────────────────────────────────────────────────────────────────
  // Spoiler accuracy + preferentially targets whoever shot it last or the weakest tank.
  function cyborg(state, player) {
    // Override target selection before delegating to spoiler's solver
    if (player.lastAttacker) {
      const attacker = state.players.find(p => p.id === player.lastAttacker);
      if (attacker && attacker.hp > 0) {
        player._preferredTarget = attacker.id;
      }
    } else {
      // Target weakest
      const weakest = state.players
        .filter(p => p.id !== player.id && p.hp > 0)
        .sort((a, b) => a.hp - b.hp)[0];
      if (weakest) player._preferredTarget = weakest.id;
    }
    return spoiler(state, player);
  }

  // ── Terrain occlusion ("Covered" mechanic) ──────────────────────────────
  // Returns true if terrain within ±10m of tank's x is higher than barrel
  // in the direction of the intended shot.
  function isCovered(state, player, firingAngleDeg) {
    const PX_PER_M = state.canvasWidth / 1000;
    const coverCheckM = 10;
    const barrelY = player.y - 12;
    const dir = firingAngleDeg <= 90 ? 1 : -1;

    for (let dm = 1; dm <= coverCheckM; dm++) {
      const checkX = player.x + dir * dm * PX_PER_M;
      if (checkX < 0 || checkX >= state.canvasWidth) break;
      if (state.terrain.groundAt(checkX) < barrelY) return true;
    }
    return false;
  }

  // Returns x position of the nearest obstructing terrain column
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

  // If covered, return a shot to clear the obstruction; otherwise null.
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

  // ── Helpers ────────────────────────────────────────────────────────────────
  function pickTarget(state, player) {
    const candidates = state.players.filter(p => p.id !== player.id && p.hp > 0);
    if (!candidates.length) return null;
    if (player._preferredTarget) {
      const pref = candidates.find(p => p.id === player._preferredTarget);
      if (pref) return pref;
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  // ── Public API ─────────────────────────────────────────────────────────────
  const ARCHETYPES = {
    moron:   { label: 'Moron',   fn: moron },
    shooter: { label: 'Shooter', fn: shooter },
    tosser:  { label: 'Tosser',  fn: tosser },
    spoiler: { label: 'Spoiler', fn: spoiler },
    cyborg:  { label: 'Cyborg',  fn: cyborg },
  };

  function choose(state, player) {
    const arch = ARCHETYPES[player.aiType] || ARCHETYPES.moron;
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
