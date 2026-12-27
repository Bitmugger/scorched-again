// Scorched Again — per-frame entity update functions
// Extracted from game.js as part of #105 modularisation.
//
// Flying craft (balloons, planes, aliens), particles, and floating messages.

import * as Physics from './physics.js';
import * as Terrain from './terrain.js';
import { G } from './state.js';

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

function generateBannerText() {
  const living = G.players.filter(p => p.alive);
  if (living.length > 0 && Math.random() < 0.6) {
    const target = living[Math.floor(Math.random() * living.length)];
    const tpl = BANNER_TAUNTS[Math.floor(Math.random() * BANNER_TAUNTS.length)];
    return { text: tpl.replace('{name}', target.name), targetId: target.id };
  }
  return { text: G.battleName || 'SCORCHED AGAIN', targetId: null };
}

function maybeSpawnCraft() {
  if (!G.flyingCraftEnabled) return;
  if (G.balloons.filter(b => b.state === 'float').length >= 1) return;

  // Determine eligible craft types based on background
  const eligible = [];
  if (G.bgType === 'sunny' || G.bgType === 'stormy') {
    if (Physics.windKmh(G.wind) < G.balloonMaxWindKmh) eligible.push('balloon');
    eligible.push('plane');
  }
  if (G.bgType === 'stars') {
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
    let spawnX, dir;
    const kmh = Physics.windKmh(G.wind);
    if (kmh < 2) {
      dir = Math.random() < 0.5 ? 1 : -1;
      spawnX = dir > 0 ? -60 : G.canvas.width + 60;
    } else if (G.wind > 0) {
      dir = 1;
      spawnX = -60;
    } else {
      dir = -1;
      spawnX = G.canvas.width + 60;
    }
    G.balloons.push({
      type: 'balloon', x: spawnX, y: G.canvas.height * (0.06 + Math.random() * 0.24),
      vy: 0, state: 'float', bobPhase: Math.random() * Math.PI * 2,
      bobAmp: 4 + Math.random() * 5, palette, dir,
    });
  } else if (type === 'plane') {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const spawnX = dir > 0 ? -80 : G.canvas.width + 80;
    const banner = generateBannerText();
    const hasBanner = Math.random() >= 0.10;
    G.balloons.push({
      type: 'plane', x: spawnX, y: G.canvas.height * (0.08 + Math.random() * 0.18),
      vy: 0, state: 'float', dir, speed: 1.8 + Math.random() * 0.6,
      hasBanner, bannerText: hasBanner ? banner.text : '',
      bannerTargetId: hasBanner ? banner.targetId : null,
      looping: false, loopPhase: 0, loopTimer: 0,
      nextLoopAt: Date.now() + 10000 + Math.random() * 20000,
    });
  } else if (type === 'alien') {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const spawnX = dir > 0 ? -50 : G.canvas.width + 50;
    G.balloons.push({
      type: 'alien', x: spawnX, y: G.canvas.height * (0.06 + Math.random() * 0.16),
      vy: 0, state: 'float', dir, speed: 2.4 + Math.random() * 0.8,
      sinePhase: Math.random() * Math.PI * 2, baseY: G.canvas.height * (0.06 + Math.random() * 0.16),
      laserTimer: 0, laserActive: false, laserY: 0,
    });
  }
}

// Keep old name as alias for backward compat
function maybeSpawnBalloon() { maybeSpawnCraft(); }

function updateBalloons() {
  // Age and cull floating messages each frame
  G.floatingMessages.forEach(m => m.age++);
  G.floatingMessages = G.floatingMessages.filter(m => m.age < m.maxAge);

  if (!G.balloons.length) return;
  const driftX = G.wind * 0.07;

  G.balloons.forEach(b => {
    // Process waiting state first — must come before the 'float' guard below.
    if (b.state === 'waiting') {
      if (Date.now() > b.waitUntil) {
        b.state = 'float';
        // Re-enter from an edge
        if (b.type === 'plane' || b.type === 'alien') {
          const reverseChance = b.type === 'alien' ? 0.4 : 0.2;
          if (Math.random() < reverseChance) b.dir = -b.dir;
          b.x = b.dir > 0 ? -80 : G.canvas.width + 80;
          if (b.type === 'plane') {
            const banner = generateBannerText();
            b.hasBanner = Math.random() >= 0.10;
            b.bannerText = b.hasBanner ? banner.text : '';
            b.bannerTargetId = b.hasBanner ? banner.targetId : null;
            b.looping = false;
            b.nextLoopAt = Date.now() + 10000 + Math.random() * 20000;
          }
        } else {
          // Balloon re-enters from the stored dir edge (calm-safe — no reliance on G.wind sign)
          const balloonDir = b.dir || (G.wind >= 0 ? 1 : -1);
          if (Math.random() < 0.15) b.dir = -balloonDir; // occasional direction flip
          else b.dir = balloonDir;
          b.x = b.dir > 0 ? -60 : G.canvas.width + 60;
        }
      }
      return;
    }

    if (b.state !== 'float') return;

    if (b.type === 'balloon' || !b.type) {
      // Drift with wind; minimum speed so balloon always crosses in calm weather
      const balloonDir = b.dir || 1;
      const effectiveDrift = Math.abs(driftX) >= 0.35 ? driftX : balloonDir * 0.45;
      b.x        += effectiveDrift;
      b.bobPhase += 0.022;
      const groundBelow  = Terrain.groundAt(b.x);
      const basketBottom = b.y + 32;
      if (groundBelow - basketBottom < 70) {
        b.vy -= 0.30;
      } else if (b.y > G.canvas.height * 0.44) {
        b.vy -= 0.18;
      } else if (b.y < G.canvas.height * 0.07) {
        b.vy += 0.10;
      } else {
        b.vy *= 0.90;
      }
      b.vy  = Math.max(-2.2, Math.min(1.2, b.vy));
      b.y  += b.vy;
      b.y   = Math.max(G.canvas.height * 0.04, Math.min(G.canvas.height * 0.47, b.y));

      // Off-screen pause
      if (b.x < -60 || b.x > G.canvas.width + 60) {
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
      b.y = Math.max(G.canvas.height * 0.04, Math.min(G.canvas.height * 0.42, b.y));

      // Off-screen pause
      if ((b.dir > 0 && b.x > G.canvas.width + 80) || (b.dir < 0 && b.x < -80)) {
        b.state = 'waiting';
        b.waitUntil = Date.now() + 2000 + Math.random() * 3000;
      }
    } else if (b.type === 'alien') {
      b.sinePhase += 0.03;
      b.x += b.dir * b.speed;
      b.y = b.baseY + Math.sin(b.sinePhase) * 30;
      // Terrain avoidance — look 100 px ahead to find the highest obstacle
      const LOOKAHEAD_PX  = 100;
      const CLEARANCE_PX  = 80;
      const CLIMB_RATE    = 1.8; // px per frame descent/ascent
      let minGroundY = G.canvas.height;
      for (let look = 0; look <= LOOKAHEAD_PX; look += 4) {
        const gY = Terrain.groundAt(b.x + b.dir * look);
        if (gY < minGroundY) minGroundY = gY;
      }
      const targetY = minGroundY - CLEARANCE_PX;
      if (b.y > targetY) {
        b.y = Math.max(b.y - CLIMB_RATE, targetY);
      } else {
        // Gradually return to natural sine-wave altitude when clear of obstacles
        const naturalY = b.baseY + Math.sin(b.sinePhase) * 30;
        if (b.y < naturalY) b.y = Math.min(b.y + CLIMB_RATE * 0.3, naturalY);
      }
      b.y = Math.max(G.canvas.height * 0.04, Math.min(G.canvas.height * 0.35, b.y));

      // Occasional laser cone (cosmetic)
      b.laserTimer++;
      if (!b.laserActive && b.laserTimer > 120 + Math.random() * 180) {
        b.laserActive = true;
        b.laserTimer = 0;
        // Random angle -15..+15 degrees from vertical (downward)
        const angleDeg = Math.random() * 30 - 15;
        b.laserAngleDeg = angleDeg;
        // Trace center beam to terrain contact
        const sinA = Math.sin(angleDeg * Math.PI / 180);
        const cosA = Math.cos(angleDeg * Math.PI / 180);
        let tx = b.x, ty = b.y + 6;
        for (let s = 0; s < 1200; s++) {
          tx += sinA * 2;
          ty += cosA * 2;
          if (tx < 0 || tx > G.canvas.width || ty > G.canvas.height) break;
          if (ty >= Terrain.groundAt(tx)) break;
        }
        b.laserEndX = tx;
        b.laserEndY = ty;

        // Damage tanks inside the laser cone (10 HP, bypasses shields, once per activation)
        const LASER_DAMAGE  = 10;
        const CONE_HALF_RAD = 6 * Math.PI / 180;
        const ox = b.x, oy = b.y + 6;
        const beamDist = Math.hypot(b.laserEndX - ox, b.laserEndY - oy);
        G.players.forEach(p => {
          p.tankRoster.forEach(tank => {
            if (!tank.alive || tank.hp <= 0) return;
            const dx = tank.x - ox, dy = tank.y - oy;
            const proj = dx * sinA + dy * cosA;
            if (proj <= 0 || proj > beamDist) return;
            const perp = Math.abs(dx * cosA - dy * sinA);
            if (perp > proj * Math.tan(CONE_HALF_RAD)) return;
            tank.hp = Math.max(0, tank.hp - LASER_DAMAGE);
            if (!G.floatingMessages) G.floatingMessages = [];
            G.floatingMessages.push({ text: `-${LASER_DAMAGE}`, x: tank.x, y: tank.y - 30, age: 0, maxAge: 90, colour: '#80ffcc' });
          });
        });
      }
      if (b.laserActive && b.laserTimer > 15) {
        b.laserActive = false;
        b.laserTimer = 0;
      }

      // Off-screen pause
      if ((b.dir > 0 && b.x > G.canvas.width + 50) || (b.dir < 0 && b.x < -50)) {
        b.state = 'waiting';
        b.waitUntil = Date.now() + 2000 + Math.random() * 3000;
      }
    }
  });
}
function makeParticle(randomX) {
  const entryX = G.wind >= 0 ? -10 : G.canvas.width + 10;
  const baseY  = Math.random() * G.canvas.height * 0.52;
  return {
    x:    randomX ? Math.random() * G.canvas.width : entryX,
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
  G.particles = Array.from({ length: 13 }, () => makeParticle(true));
}

function updateParticles() {
  if (!G.canvas || Math.abs(G.wind) < 0.5) return;
  const dx        = G.wind * 0.1;                       // horizontal px/frame
  const amplitude = Math.min(Math.abs(G.wind) / 70, 1) * 8; // vertical bob height (0–8 px)
  G.particles.forEach(p => {
    p.x     += dx * p.spd;
    p.phase += p.freq;
    p.y      = p.baseY + Math.sin(p.phase) * amplitude * p.spd;
    p.rot   += G.wind * 0.002 * p.spd;
    // Respawn at the upwind edge when particle exits
    if (p.x < -15)               { p.x = G.canvas.width + 10;  p.baseY = Math.random() * G.canvas.height * 0.52; p.y = p.baseY; }
    if (p.x > G.canvas.width + 15) { p.x = -10;                p.baseY = Math.random() * G.canvas.height * 0.52; p.y = p.baseY; }
  });
}

export {
  BALLOON_PALETTES,
  BANNER_TAUNTS,
  generateBannerText,
  maybeSpawnCraft,
  maybeSpawnBalloon,
  updateBalloons,
  makeParticle,
  initParticles,
  updateParticles,
};
