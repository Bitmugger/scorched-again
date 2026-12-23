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
  // Iterative solver: fires test trajectories in a simplified sim to home in on target.
  function spoiler(state, player) {
    const target = pickTarget(state, player);
    if (!target) return moron(state, player);

    const { wind, gravity } = state.env;
    const DT = 0.5, SPEED = 0.6, MAX_TICKS = 4000;

    function landX(angleDeg, power) {
      const rad = angleDeg * Math.PI / 180;
      let vx = Math.cos(rad) * power * SPEED;
      let vy = -Math.sin(rad) * power * SPEED;
      let px = player.x, py = player.y;
      for (let i = 0; i < MAX_TICKS; i++) {
        vx += wind * DT; vy += gravity * DT;
        px += vx * DT;   py += vy * DT;
        if (py >= state.terrain.groundAt(px)) return px;
        if (px < 0 || px > state.canvasWidth) return px;
      }
      return px;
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
    return arch.fn(state, player);
  }

  function list() {
    return Object.entries(ARCHETYPES).map(([id, a]) => ({ id, label: a.label }));
  }

  return { choose, list, ARCHETYPES };
})();
