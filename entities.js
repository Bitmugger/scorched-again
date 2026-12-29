// Scorched Again — per-frame entity update functions
// Extracted from game.js as part of #105 modularisation.
//
// Flying craft (balloons, planes, aliens), particles, and floating messages.

import * as Physics from './physics.js';
import * as Terrain from './terrain.js';
import { G } from './state.js';
import * as Weapons from './weapons.js';
import { BALLOON_SPRITES, AIRPLANE_SPRITES, ALIEN_SPRITES } from './renderer.js';

// ── Alien audio helpers (use G.audioCtx directly — can't import playSound from
//    game.js without creating a circular dependency) ────────────────────────────

function _alienThrum() {
  if (!G.audioCtx || !G.masterVolume) return;
  try {
    const ctx = G.audioCtx;
    const now = ctx.currentTime;
    const vol = G.masterVolume * 0.15;
    // Two pulses ("thrum … thrum") 290 ms apart, each a soft sine pair
    [0, 0.29].forEach(offset => {
      [78, 118].forEach(freq => {
        const osc = ctx.createOscillator();
        const g   = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + offset);
        osc.frequency.setValueAtTime(freq * 1.07, now + offset + 0.11);
        osc.frequency.setValueAtTime(freq,         now + offset + 0.24);
        g.gain.setValueAtTime(0, now + offset);
        g.gain.linearRampToValueAtTime(vol, now + offset + 0.05);
        g.gain.setValueAtTime(vol,   now + offset + 0.14);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.28);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.28);
      });
    });
  } catch (_) {}
}

function _alienLaser() {
  if (!G.audioCtx || !G.masterVolume) return;
  try {
    const ctx = G.audioCtx;
    const now = ctx.currentTime;
    const vol = G.masterVolume * 0.07;
    const dur = 0.42;
    // Electric sweep: sawtooth through bandpass, pitched down
    const osc    = ctx.createOscillator();
    const filt   = ctx.createBiquadFilter();
    const oscGain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1900, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + dur);
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(1400, now);
    filt.frequency.exponentialRampToValueAtTime(380, now + dur);
    filt.Q.value = 2.2;
    oscGain.gain.setValueAtTime(vol, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(filt);
    filt.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
    // Noise crackle on top
    const bufSize = Math.floor(ctx.sampleRate * dur * 0.4);
    const buf     = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data    = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
    const nSrc  = ctx.createBufferSource();
    nSrc.buffer = buf;
    const nHp   = ctx.createBiquadFilter();
    nHp.type = 'highpass';
    nHp.frequency.value = 2200;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(vol * 0.35, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.4);
    nSrc.connect(nHp);
    nHp.connect(nGain);
    nGain.connect(ctx.destination);
    nSrc.start(now);
  } catch (_) {}
}

// Return a safe craft Y: at least 30px above the highest terrain point, clamped to [minY, maxY] (#259).
function _safeCraftY(minY, maxY) {
  let maxTerrainY = G.canvas.height;
  if (G.canvas.width > 0) {
    for (let sx = 0; sx <= G.canvas.width; sx += 8) {
      const gy = Terrain.groundAt(sx);
      if (gy < maxTerrainY) maxTerrainY = gy;
    }
  }
  const safeMin = Math.min(maxTerrainY - 30, maxY);
  return Math.max(minY, Math.min(maxY, safeMin - Math.random() * (maxY - minY) * 0.3));
}

// Continuous plane motor: start once when plane enters float, stop when it leaves.
// Using persistent oscillator + looping noise so there are no gaps or buzzer artefacts.
function _planeMotorStart(b) {
  if (!G.audioCtx || !G.masterVolume) return;
  if (b._motorNodes) return; // already running
  try {
    const ctx = G.audioCtx;

    // Sawtooth engine drone at 40 Hz — warm, distant prop sound
    const engine = ctx.createOscillator();
    engine.type = 'sawtooth';
    engine.frequency.value = 40;

    // Looping white-noise prop wash (2 s buffer)
    const bufSize = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) nd[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    noise.loop = true;

    // 150 Hz lowpass — muffles the harsh synth content, makes it sound distant
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 150;

    // Very slow LFO (0.15 Hz) wobbles engine pitch by ±0.75 Hz — slight air-pocket feel
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    lfo.frequency.value = 0.15;
    lfoDepth.gain.value = 0.75;
    lfo.connect(lfoDepth);
    lfoDepth.connect(engine.frequency);

    // Balance noise against engine
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.35;

    // Master — very quiet background ambience
    const master = ctx.createGain();
    master.gain.value = G.masterVolume * 0.022;

    engine.connect(filter);
    noise.connect(noiseGain);
    noiseGain.connect(filter);
    filter.connect(master);
    master.connect(ctx.destination);

    engine.start();
    noise.start();
    lfo.start();

    b._motorNodes = { engine, noise, lfo };
  } catch (_) {}
}

function _planeMotorStop(b) {
  if (!b._motorNodes) return;
  try {
    b._motorNodes.engine.stop();
    b._motorNodes.noise.stop();
    b._motorNodes.lfo.stop();
  } catch (_) {}
  b._motorNodes = null;
}

// Colour schemes for plane passes — each entry: { body, accent }
const PLANE_PALETTES = [
  { body: '#d8e4f0', accent: '#1a4a8a' },  // white/blue
  { body: '#f0d4d4', accent: '#c02020' },  // red/white
  { body: '#f0e830', accent: '#505050' },  // yellow/grey
  { body: '#ccdcb4', accent: '#304820' },  // green/cream
  { body: '#f0d090', accent: '#c06010' },  // orange/cream
  { body: '#8a9e70', accent: '#2a3820' },  // olive (original)
];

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
  if (G.state === 'DROPPING' || G.state === 'BOMBING') return;
  // Never overlap: no plane or alien already on screen or waiting to return (#254)
  if (G.balloons.some(b => b.type === 'plane' || b.type === 'alien')) return;
  // 1–3 minute spawn interval (#254)
  if (Date.now() < G.nextCraftSpawnAt) return;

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
    const _bKeys = Object.keys(BALLOON_SPRITES);
    const spriteId = _bKeys[Math.floor(Math.random() * _bKeys.length)];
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
      bobAmp: 4 + Math.random() * 5, palette, dir, spriteId,
    });
  } else if (type === 'plane') {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const spawnX = dir > 0 ? -80 : G.canvas.width + 80;
    const banner = generateBannerText();
    const safeY = _safeCraftY(G.canvas.height * 0.08, G.canvas.height * 0.26);
    const palette = PLANE_PALETTES[Math.floor(Math.random() * PLANE_PALETTES.length)];
    const DROP_WEAPONS = ['baby-missile', 'roller-s', 'dirt-ball-s', 'mud-bomb-s', 'dirty-dan-1'];
    const dropWeapon = DROP_WEAPONS[Math.floor(Math.random() * DROP_WEAPONS.length)];
    const dropX = G.canvas.width * (0.2 + Math.random() * 0.6);
    const _pKeys = Object.keys(AIRPLANE_SPRITES);
    const planeSpriteId = _pKeys[Math.floor(Math.random() * _pKeys.length)];
    const _ps = AIRPLANE_SPRITES[planeSpriteId];
    const isJet = _ps.isJet;
    // Per-sprite speed ranges; isJet retained for banner eligibility check only
    const baseSpeed = _ps.speedMin + Math.random() * (_ps.speedMax - _ps.speedMin);
    const hasBanner = !isJet && !!_ps.bannerAt && Math.random() >= 0.10;
    G.balloons.push({
      type: 'plane', x: spawnX, y: safeY,
      vy: 0, state: 'float', dir, speed: baseSpeed,
      hasBanner, bannerText: hasBanner ? banner.text : '',
      bannerTargetId: hasBanner ? banner.targetId : null,
      palette, propAngle: 0,
      pitchAngle: 0, pitchTarget: 0,
      targetY: safeY, nextAltChangeAt: Date.now() + 6000 + Math.random() * 8000,
      dropWeapon: hasBanner ? null : dropWeapon,
      dropX: hasBanner ? null : dropX,
      dropped: false, spriteId: planeSpriteId,
    });
  } else if (type === 'alien') {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const spawnX = dir > 0 ? -50 : G.canvas.width + 50;
    const safeY = _safeCraftY(G.canvas.height * 0.06, G.canvas.height * 0.22);
    const _aKeys = Object.keys(ALIEN_SPRITES);
    const alienSpriteId = _aKeys[Math.floor(Math.random() * _aKeys.length)];
    G.balloons.push({
      type: 'alien', x: spawnX, y: safeY,
      vy: 0, state: 'float', dir,
      speed: ((_as) => _as.speedMin + Math.random() * (_as.speedMax - _as.speedMin))(ALIEN_SPRITES[alienSpriteId]),
      sinePhase: Math.random() * Math.PI * 2, baseY: safeY,
      laserTimer: 0, laserActive: false, laserY: 0, thrumTimer: 0,
      spriteId: alienSpriteId,
    });
  }
}

// Keep old name as alias for backward compat
function maybeSpawnBalloon() { maybeSpawnCraft(); }

function updateBalloons() {
  // Age and cull floating messages each frame (runs even while paused)
  G.floatingMessages.forEach(m => m.age++);
  G.floatingMessages = G.floatingMessages.filter(m => m.age < m.maxAge);

  if (G.paused || !G.balloons.length) return;
  const driftX = G.wind * 0.07;

  G.balloons.forEach(b => {
    // Stop plane motor if the plane is no longer floating (shot down, waiting, etc.)
    if (b.type === 'plane' && b._motorNodes && b.state !== 'float') _planeMotorStop(b);

    // Process waiting state first — must come before the 'float' guard below.
    if (b.state === 'waiting') {
      if (Date.now() > b.waitUntil) {
        b.state = 'float';
        // Re-enter from an edge
        if (b.type === 'plane' || b.type === 'alien') {
          const reverseChance = b.type === 'alien' ? 0.4 : 0.2;
          if (Math.random() < reverseChance) b.dir = -b.dir;
          b.x = b.dir > 0 ? -80 : G.canvas.width + 80;
          // Re-enter at safe altitude (#259)
          if (b.type === 'plane') {
            b.y = _safeCraftY(G.canvas.height * 0.08, G.canvas.height * 0.26);
            const banner = generateBannerText();
            b.hasBanner = Math.random() >= 0.10;
            b.bannerText = b.hasBanner ? banner.text : '';
            b.bannerTargetId = b.hasBanner ? banner.targetId : null;
            b.palette = PLANE_PALETTES[Math.floor(Math.random() * PLANE_PALETTES.length)];
            b.propAngle = 0;
            b.pitchAngle = 0; b.pitchTarget = 0;
            b.targetY = b.y; b.nextAltChangeAt = Date.now() + 6000 + Math.random() * 8000;
            const DROP_WEAPONS = ['baby-missile', 'roller-s', 'dirt-ball-s', 'mud-bomb-s', 'dirty-dan-1'];
            b.dropWeapon = b.hasBanner ? null : DROP_WEAPONS[Math.floor(Math.random() * DROP_WEAPONS.length)];
            b.dropX = b.hasBanner ? null : G.canvas.width * (0.2 + Math.random() * 0.6);
            b.dropped = false;
          } else {
            b.y = _safeCraftY(G.canvas.height * 0.06, G.canvas.height * 0.22);
            b.baseY = b.y;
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
      // Start continuous motor sound as soon as audio context is available (no-op if already running)
      _planeMotorStart(b);

      // Propeller spin
      b.propAngle = (b.propAngle || 0) + 0.35;

      if (!b.hasBanner) {
        // Occasional dive/climb (#260)
        if (Date.now() > (b.nextAltChangeAt || 0)) {
          const change = (Math.random() < 0.5 ? -1 : 1) * (40 + Math.random() * 80);
          b.targetY = Math.max(G.canvas.height * 0.05, Math.min(G.canvas.height * 0.35, b.y + change));
          b.nextAltChangeAt = Date.now() + 8000 + Math.random() * 12000;
        }
        // Ease toward targetY; tilt nose to match climb/dive direction
        const dy = (b.targetY || b.y) - b.y;
        if (Math.abs(dy) > 1) {
          const spd = Math.min(Math.abs(dy), 1.2) * Math.sign(dy);
          b.y += spd;
          b.pitchTarget = -spd * 0.07;   // positive dy → nose down (pitch +); negative → nose up
        } else {
          b.targetY = b.y;
          b.pitchTarget = 0;
        }

        // Weapon drop (#260 / #343): trigger once when plane passes dropX.
        // 25% chance of ordnance (ballistic bomb) vs supply crate.
        if (!b.dropped && b.dropX !== null) {
          const passed = (b.dir > 0 && b.x >= b.dropX) || (b.dir < 0 && b.x <= b.dropX);
          if (passed) {
            b.dropped = true;
            if (!G.dropCrates) G.dropCrates = [];
            const isOrdnance = Math.random() < 0.25;  // #343
            if (isOrdnance) {
              // Bomb inherits plane's horizontal velocity and falls ballistically
              G.dropCrates.push({ x: b.x, y: b.y + 10, vx: b.dir * b.speed * 0.6, vy: 0.5, type: 'ordnance' });
            } else {
              G.dropCrates.push({ x: b.x, y: b.y + 10, vx: 0, vy: 0.4, type: 'supply', weapon: b.dropWeapon });
            }
            // No warning — looks like a supply drop to players (#343)
            G.floatingMessages.push({ text: 'SUPPLY DROP', x: b.x, y: b.y - 20, age: 0, maxAge: 50, colour: '#ffd700' });
          }
        }
      } else {
        // Banner plane stays level
        b.pitchTarget = 0;
      }
      // Smooth pitch easing
      b.pitchAngle = (b.pitchAngle || 0) + ((b.pitchTarget || 0) - (b.pitchAngle || 0)) * 0.08;

      b.x += b.dir * b.speed;

      // Terrain avoidance
      const groundY = Terrain.groundAt(b.x);
      if (b.y > groundY - 60) b.y = groundY - 60;
      b.y = Math.max(G.canvas.height * 0.04, Math.min(G.canvas.height * 0.42, b.y));

      // Off-screen pause — at least 10 s before returning (#248)
      if ((b.dir > 0 && b.x > G.canvas.width + 80) || (b.dir < 0 && b.x < -80)) {
        _planeMotorStop(b);
        b.state = 'waiting';
        b.waitUntil = Date.now() + 10000 + Math.random() * 8000;
        G.nextCraftSpawnAt = Date.now() + 60000 + Math.random() * 120000; // 1–3 min from exit (#273)
      }
    } else if (b.type === 'alien') {
      b.sinePhase += 0.03;
      // Thrum sound every ~65 frames (~1.1 s at 60 fps)
      b.thrumTimer = (b.thrumTimer || 0) + 1;
      if (b.thrumTimer >= 65) { b.thrumTimer = 0; _alienThrum(); }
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
        _alienLaser();
        // Random angle -15..+15 degrees from vertical (downward)
        const angleDeg = Math.random() * 30 - 15;
        b.laserAngleDeg = angleDeg;
        // Trace centre beam to terrain contact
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
            if (tank.hp <= 0) {
              tank.hp = 0;
              tank.alive = false;
              G.needsVictoryCheck = true;
            }
            if (!G.floatingMessages) G.floatingMessages = [];
            G.floatingMessages.push({ text: `-${LASER_DAMAGE}`, x: tank.x, y: tank.y - 30, age: 0, maxAge: 90, colour: '#80ffcc' });
          });
        });
      }
      if (b.laserActive && b.laserTimer > 15) {
        b.laserActive = false;
        b.laserTimer = 0;
      }

      // Off-screen pause — at least 10 s before returning (#248)
      if ((b.dir > 0 && b.x > G.canvas.width + 50) || (b.dir < 0 && b.x < -50)) {
        b.state = 'waiting';
        b.waitUntil = Date.now() + 10000 + Math.random() * 8000;
        G.nextCraftSpawnAt = Date.now() + 60000 + Math.random() * 120000; // 1–3 min from exit (#273)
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

// Supply crates and ordnance dropped by planes (#260, #343)
function updateDropCrates() {
  if (!G.dropCrates || !G.dropCrates.length) return;
  const PX_PER_M = G.canvas ? G.canvas.width / 1000 : 1;
  for (const c of G.dropCrates) {
    if (c.type === 'ordnance') {
      // Ballistic bomb — real gravity, wind influence, no chute
      c.vy += 0.45;
      c.vx = (c.vx || 0) + (G.wind || 0) * 0.0004 * PX_PER_M;
      c.x += c.vx;
      c.y += c.vy;
      const gy = Terrain.groundAt(c.x);
      // Check tank hit (direct impact)
      let hitTank = false;
      if (G.players) {
        for (const p of G.players) {
          if (!p.alive) continue;
          for (const tank of (p.tanks || [p])) {
            if (tank.hp <= 0) continue;
            if (Math.hypot(tank.x - c.x, tank.y - c.y) < 18) {
              hitTank = true;
              break;
            }
          }
          if (hitTank) break;
        }
      }
      if (c.y >= gy - 4 || hitTank) {
        c.landed = true;
        // Queue explosion for game.js to process (can't call applySplashDamage here — circular dep)
        if (!G.pendingOrdnanceHits) G.pendingOrdnanceHits = [];
        G.pendingOrdnanceHits.push({ x: c.x, y: Math.min(c.y, gy) });
      }
    } else {
      // Supply crate — gentle parachute descent (type: 'supply' or legacy undefined)
      c.vy += 0.18;                    // gentle gravity — parachute brakes fall
      c.vy = Math.min(c.vy, 2.8);     // terminal velocity with chute
      c.y += c.vy;
      const gy = Terrain.groundAt(c.x);
      if (c.y >= gy - 4) {
        c.landed = true;
        // Instead of granting immediately, place a supply crate on the terrain (#369)
        if (!G.supplyCrates) G.supplyCrates = [];
        G.supplyCrates.push({
          x: c.x,
          y: gy,
          hp: 10,
          maxHp: 10,
          decayPerRound: 3.0,
          weapon: c.weapon,
          hasParachute: true,
          chuteDeploy: true,  // already deployed — it just landed
          vy: 0,
          landed: true,
          collected: false,
        });
      }
    }
  }
  G.dropCrates = G.dropCrates.filter(c => !c.landed);
}

// ── Destroyed Tank Hulls per-frame update (#369) ─────────────────────────────
// Called each frame from the game loop. Snaps hulls to terrain.
// Round-start decay is handled separately via decayDestroyedHulls() called from startRound.
function updateDestroyedHulls() {
  if (!G.destroyedHulls || !G.destroyedHulls.length) return;
  G.destroyedHulls.forEach(dth => {
    dth.y = Terrain.groundAt(dth.x);
  });
}

// Called at round start to apply HP decay and queue detonations for spent hulls.
function decayDestroyedHulls() {
  if (!G.destroyedHulls || !G.destroyedHulls.length) return;
  G.destroyedHulls = G.destroyedHulls.filter(dth => {
    dth.hp -= dth.decayPerRound;
    if (dth.hp <= 0) {
      // Queue sabot explosion before removal
      if (!G.pendingOrdnanceHits) G.pendingOrdnanceHits = [];
      // 'sabot' is not a registry ID — the weapon is registered as 'baby-missile' (Sabot Tank Round)
      G.pendingOrdnanceHits.push({ x: dth.x, y: dth.y, weaponId: 'baby-missile' });
      return false;
    }
    return true;
  });
}

// ── Supply Crates per-frame update (#369) ─────────────────────────────────────
// Handles gravity/fall for airborne supply crates and proximity grant to tanks.
function updateSupplyCrates() {
  if (!G.supplyCrates || !G.supplyCrates.length) return;
  for (const crate of G.supplyCrates) {
    if (crate.collected || crate.landed) continue;
    // Deploy parachute when falling (vy >= 0)
    if (!crate.chuteDeploy && crate.vy >= 0) crate.chuteDeploy = true;
    // Apply gravity
    crate.vy += crate.chuteDeploy ? 0.18 : 0.45;
    crate.vy = Math.min(crate.vy, crate.chuteDeploy ? 2.8 : 999);
    crate.y += crate.vy;
    // Land check
    const gy = Terrain.groundAt(crate.x);
    if (crate.y >= gy) {
      crate.y = gy;
      crate.vy = 0;
      crate.landed = true;
    }
  }
  // Proximity check: grant to any living tank within 18px
  if (G.players) {
    supplyLoop: for (const crate of G.supplyCrates) {
      if (crate.collected || !crate.weapon) continue;
      for (const p of G.players) {
        if (!p.alive) continue;
        const roster = p.tankRoster || [p];
        for (const tank of roster) {
          if (!tank || tank.hp <= 0 || !tank.alive) continue;
          if (Math.hypot(tank.x - crate.x, tank.y - crate.y) < 18) {
            p.inventory = p.inventory || {};
            p.inventory[crate.weapon] = (p.inventory[crate.weapon] || 0) + 1;
            const wName = (Weapons.get(crate.weapon) || {}).name || crate.weapon;
            G.floatingMessages.push({
              text: `${p.name} picks up ${wName}!`,
              x: crate.x, y: crate.y - 20, age: 0, maxAge: 120, colour: '#ffd700',
            });
            crate.collected = true;
            continue supplyLoop;
          }
        }
      }
    }
  }
  G.supplyCrates = G.supplyCrates.filter(c => !c.collected);
}

// Called at round start to decay supply crate hp
function decaySupplyCrates() {
  if (!G.supplyCrates || !G.supplyCrates.length) return;
  G.supplyCrates = G.supplyCrates.filter(crate => {
    crate.hp -= crate.decayPerRound;
    return crate.hp > 0;
  });
}

// ── Loot Boxes per-frame update (#371) ───────────────────────────────────────
function updateLootBoxes() {
  if (!G.lootBoxes || !G.lootBoxes.length) return;
  const PX_PER_M = G.canvas ? G.canvas.width / 1000 : 1;
  for (const box of G.lootBoxes) {
    if (box.collected || box.landed) continue;
    // Deploy parachute on descent
    if (!box.chuteDeploy && box.vy >= 0) box.chuteDeploy = true;
    // Apply gravity
    box.vy += box.chuteDeploy ? 0.18 : 0.45;
    box.vy = Math.min(box.vy, box.chuteDeploy ? 2.8 : 999);
    // Apply wind drift
    box.vx = (box.vx || 0) + (G.wind || 0) * 0.0003 * PX_PER_M;
    box.x += box.vx;
    box.y += box.vy;
    // Land check
    const gy = Terrain.groundAt(box.x);
    if (box.y >= gy) {
      box.y = gy;
      box.vy = 0;
      box.vx = 0;
      box.chuteDeploy = true;
      box.landed = true;
    }
  }
  // Proximity check: grant to any living tank within 16px
  if (G.players) {
    lootLoop: for (const box of G.lootBoxes) {
      if (box.collected || !box.weapon) continue;
      for (const p of G.players) {
        if (!p.alive) continue;
        const roster = p.tankRoster || [p];
        for (const tank of roster) {
          if (!tank || tank.hp <= 0 || !tank.alive) continue;
          if (Math.hypot(tank.x - box.x, tank.y - box.y) < 16) {
            p.inventory = p.inventory || {};
            p.inventory[box.weapon] = (p.inventory[box.weapon] || 0) + 1;
            const wName = (Weapons.get(box.weapon) || {}).name || box.weapon;
            G.floatingMessages.push({
              text: `${p.name} loots ${wName}!`,
              x: box.x, y: box.y - 20, age: 0, maxAge: 120, colour: '#c8a800',
            });
            box.collected = true;
            continue lootLoop;
          }
        }
      }
    }
  }
  G.lootBoxes = G.lootBoxes.filter(b => !b.collected);
}

// Called at round start to decay loot box hp
function decayLootBoxes() {
  if (!G.lootBoxes || !G.lootBoxes.length) return;
  G.lootBoxes = G.lootBoxes.filter(box => {
    box.hp -= box.decayPerRound;
    return box.hp > 0;
  });
}

function initParticles() {
  G.particles = Array.from({ length: 13 }, () => makeParticle(true));
}

function updateParticles() {
  if (G.paused || !G.canvas || Math.abs(G.wind) < 0.5) return;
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

// Dev-mode: spawn a specific craft immediately, bypassing spawn timers (#332).
// type: 'balloon' | 'plane' | 'alien'
// spriteId: key from BALLOON_SPRITES / AIRPLANE_SPRITES / ALIEN_SPRITES, or null for random
// withBanner: boolean (plane only)
function spawnCraftNow(type, spriteId, withBanner) {
  const dir = Math.random() < 0.5 ? 1 : -1;

  if (type === 'balloon') {
    const palette  = BALLOON_PALETTES[Math.floor(Math.random() * BALLOON_PALETTES.length)];
    const id       = spriteId || Object.keys(BALLOON_SPRITES)[Math.floor(Math.random() * Object.keys(BALLOON_SPRITES).length)];
    const spawnX   = dir > 0 ? -60 : G.canvas.width + 60;
    G.balloons.push({
      type: 'balloon', x: spawnX,
      y: G.canvas.height * (0.06 + Math.random() * 0.24),
      vy: 0, state: 'float',
      bobPhase: Math.random() * Math.PI * 2,
      bobAmp: 4 + Math.random() * 5,
      palette, dir, spriteId: id,
    });

  } else if (type === 'plane') {
    const id      = spriteId || Object.keys(AIRPLANE_SPRITES)[Math.floor(Math.random() * Object.keys(AIRPLANE_SPRITES).length)];
    const _ps     = AIRPLANE_SPRITES[id];
    const isJet   = _ps.isJet;
    const spawnX  = dir > 0 ? -80 : G.canvas.width + 80;
    const safeY   = _safeCraftY(G.canvas.height * 0.08, G.canvas.height * 0.26);
    const palette = PLANE_PALETTES[Math.floor(Math.random() * PLANE_PALETTES.length)];
    const banner  = generateBannerText();
    // Per-sprite speed ranges; isJet retained for banner eligibility check only
    const baseSpeed = _ps.speedMin + Math.random() * (_ps.speedMax - _ps.speedMin);
    const hasBanner = !isJet && !!_ps.bannerAt && withBanner;
    const DROP_WEAPONS = ['baby-missile', 'roller-s', 'dirt-ball-s', 'mud-bomb-s', 'dirty-dan-1'];
    const dropWeapon = DROP_WEAPONS[Math.floor(Math.random() * DROP_WEAPONS.length)];
    const dropX = G.canvas.width * (0.2 + Math.random() * 0.6);
    G.balloons.push({
      type: 'plane', x: spawnX, y: safeY,
      vy: 0, state: 'float', dir, speed: baseSpeed,
      hasBanner, bannerText: hasBanner ? banner.text : '',
      bannerTargetId: hasBanner ? banner.targetId : null,
      palette, propAngle: 0,
      pitchAngle: 0, pitchTarget: 0,
      targetY: safeY, nextAltChangeAt: Date.now() + 6000 + Math.random() * 8000,
      dropWeapon: hasBanner ? null : dropWeapon,
      dropX: hasBanner ? null : dropX,
      dropped: false, spriteId: id,
    });

  } else if (type === 'alien') {
    const id     = spriteId || Object.keys(ALIEN_SPRITES)[Math.floor(Math.random() * Object.keys(ALIEN_SPRITES).length)];
    const _as    = ALIEN_SPRITES[id];
    const spawnX = dir > 0 ? -50 : G.canvas.width + 50;
    const safeY  = _safeCraftY(G.canvas.height * 0.06, G.canvas.height * 0.22);
    G.balloons.push({
      type: 'alien', x: spawnX, y: safeY,
      vy: 0, state: 'float', dir,
      speed: _as.speedMin + Math.random() * (_as.speedMax - _as.speedMin),
      sinePhase: Math.random() * Math.PI * 2, baseY: safeY,
      laserTimer: 0, laserActive: false, laserY: 0, thrumTimer: 0,
      spriteId: id,
    });
  }
}

export {
  BALLOON_PALETTES,
  PLANE_PALETTES,
  BANNER_TAUNTS,
  generateBannerText,
  spawnCraftNow,
  maybeSpawnCraft,
  maybeSpawnBalloon,
  updateBalloons,
  updateDropCrates,
  makeParticle,
  initParticles,
  updateParticles,
  updateDestroyedHulls,
  decayDestroyedHulls,
  updateSupplyCrates,
  decaySupplyCrates,
  updateLootBoxes,
  decayLootBoxes,
};
