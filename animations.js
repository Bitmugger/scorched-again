// Scorched Again — animation functions
// Extracted from game.js as part of #105 modularisation.
//
// All shot, explosion, death, and flow animations live here.
// Imports helpers from game.js (circular ES module import — safe at call time).

import * as Weapons from './weapons.js';
import * as Terrain from './terrain.js';
import * as Physics from './physics.js';
import { createRoller } from './battle-roller.mjs';
import { preset, drawAt } from './lab/explosions.mjs';
import { G } from './state.js';
import { redraw, strokeShotTrail, spawnMushroomCloud, spawnShockwave, spawnDamageNumber, drawTankBody, showTargetingBanner, hideTargetingBanner, showDropMessage, hideDropMessage } from './renderer.js';
import {
  applySplashDamage, forEachTank, findTankAt, snapTanksToTerrain,
  snapTanksToTerrainExcludingFallers,
  checkMineBurial, checkMineSupport, placeRanks, applyFallDamage, playSound,
  checkFallDamage, nextTurn, trackStat,
} from './game.js';

function animateBalloonFall(balloon, done) {
  balloon.state = 'falling';
  let vy = -0.8;    // brief upward kick from the hit
  let vx = G.wind * 0.015;

  function step() {
    vy += 0.35;     // gravity
    vx *= 0.97;     // slight drag
    balloon.x += vx + G.wind * 0.004;
    balloon.y += vy;

    // Wrap edges
    if (balloon.x < -70) balloon.x = G.canvas.width  + 70;
    if (balloon.x > G.canvas.width + 70) balloon.x   = -70;

    const groundY = Terrain.groundAt(balloon.x);
    if (balloon.y + 35 >= groundY) {
      balloon.state = 'landed';
      G.balloons = G.balloons.filter(b => b !== balloon);
      redraw();
      done();
      return;
    }

    redraw();
    requestAnimationFrame(step);
  }

  requestAnimationFrame(step);
}
// Trails have one sample per 100 ms of simulated flight. Read the rate each
// frame so a live adjustment affects only the remaining animation.
function shotPlayback() {
  let last;
  return now => {
    const elapsed = last == null ? 1000 / 60 : Math.min(100, now - last);
    last = now;
    return elapsed * G.shotPlaybackRate / 100;
  };
}

// MIRV warheads use the same tail and projectile dot as the main round.
function drawProjectileTrail(trail, end, colour, renderStart = 0, isTracer = false) {
  const ctx = G.ctx;
  const start = isTracer ? 0 : Math.max(renderStart, end - 30);
  ctx.strokeStyle = colour;
  ctx.lineWidth = isTracer ? 1.5 : 2;
  if (isTracer) ctx.setLineDash([6, 4]);
  const tip = strokeShotTrail(trail, start, end, isTracer);
  if (isTracer) ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(tip.x, tip.y, 3, 0, Math.PI * 2);
  ctx.fillStyle = colour;
  ctx.fill();
}

// Convert the Battlefield's ten samples per simulated second to the
// metre-based paths used by Proving Ground. Never join opposite walls.
function addSmokePath(smoke, trail, last, offset) {
  let path = [];
  smoke.paths.push(path);
  for (let i = 0; i <= last; i++) {
    const p = trail[i];
    if (i && G.shotWrap === 'wrap' && Math.abs(p.x - trail[i-1].x) > G.canvas.width / 2) {
      path = [];
      smoke.paths.push(path);
    }
    // Match the lab's 120 Hz puff spacing, including slow playback.
    if (path.length) {
      const prev = trail[i - 1];
      for (let j = 1; j < 12; j++) {
        const f = j / 12;
        path.push({ x: (prev.x + (p.x - prev.x) * f) / smoke.scale,
          y: 600 - (prev.y + (p.y - prev.y) * f) / smoke.scale,
          time: offset + (i - 1 + f) / 10 });
      }
    }
    path.push({ x: p.x / smoke.scale, y: 600 - p.y / smoke.scale, time: offset + i / 10 });
  }
}

function startsRolling(weapon, impact) {
  return weapon.roller && impact && !impact.tankHit && !impact.balloonHit && !impact.bannerHit;
}

function animateShot(shooter, angleDeg, power, weapon, control) {
  G.shotSmoke = null;
  const px0 = shooter.x;
  const py0 = shooter.y;
  const trail = [];
  let impact = null;
  let exited = false;
  let reflected = false;
  let apexIdx = -1;      // trail index where vy crosses zero (MIRV split point)
  let apexVx  = 0;       // horizontal velocity at apex in m/s
  let apexVy  = 0;       // vertical velocity at apex in m/s (≈0, used for centre warhead)
  let prevVy  = null;
  // Projectile is unarmed until this many simulation steps have elapsed.
  // Using a step counter (not euclidean distance) ensures arming works correctly
  // in wrap/bounce edge modes where the visual position can jump large distances.
  // 8 steps × 0.1 s/step × min-speed ≈ at least 2–3 tank-widths of travel.
  const ARM_STEPS = 8;
  let stepCount = 0;

  const shot = Physics.simulate({
    x: px0, y: py0, angleDeg, power,
    wind: G.wind, gravity: G.gravity,
    canvasWidth: G.canvas.width, canvasHeight: G.canvas.height,
    options: weapon, groundAt: Terrain.groundAt, shotWrap: G.shotWrap,
    stopAtApex: weapon.warheads,
    onStep(px, py, vx_ms, vy_ms, event, bounceX) {
      stepCount++;

      // Clip only the drawn path. An exit is a miss, never a wall impact.
      if (event === 'outside' || (G.shotWrap === 'off' && (px < 0 || px > G.canvas.width))) {
        const from = trail.at(-1) ?? { x: px0, y: py0 };
        const x = px < 0 ? 0 : G.canvas.width;
        const t = px === from.x ? 0 : (x - from.x) / (px - from.x);
        trail.push({ x, y: from.y + (py - from.y) * t });
        exited = true;
        return false;
      }

      // The original simulator leaves wrapping and reflection to the caller.
      if (!weapon.flight && G.shotWrap === 'wrap') {
        while (px < 0) px += G.canvas.width;
        while (px > G.canvas.width) px -= G.canvas.width;
      } else if (!weapon.flight && G.shotWrap === 'bounce') {
        const outside = px <= 0 || px >= G.canvas.width;
        if (outside !== reflected) bounceX = px < G.canvas.width / 2 ? 0 : G.canvas.width;
        reflected = outside;
        if (outside) {
          vx_ms = -vx_ms;
          px = px <= 0 ? -px : 2 * G.canvas.width - px;
        }
      }

      trail.push({ x: px, y: py, bounceX });

      // Detect apex (vy crosses from positive to negative in metre-space)
      if (event === 'apex' || (!weapon.flight && prevVy !== null && prevVy > 0 && vy_ms <= 0 && apexIdx < 0)) {
        apexIdx = trail.length - 1;
        apexVx  = vx_ms;
        apexVy  = vy_ms;
      }
      prevVy = vy_ms;

      if (py > G.canvas.height + 50) return false;

      // The engine has already swept the terrain, even on a short shot.
      if (event === 'ground') {
        impact = { x: px, y: py, vx: vx_ms, vy: vy_ms };
        return false;
      }
      // Skip other impact checks until the projectile has cleared the launch point.
      if (stepCount < ARM_STEPS) return;

      // Ground impact
      if (!weapon.flight && py >= Terrain.groundAt(px)) {
        impact = { x: px, y: py, vx: vx_ms, vy: vy_ms };
        return false;
      }

      // Alien Shield: check if projectile enters trigger zone of any non-shooter tank
      {
        const PX_PER_M_A = G.canvas.width / 1000;
        forEachTank(function(ap, atank) {
          if (!atank.activeShieldId || !atank.shieldStrength || atank.shieldStrength <= 0) return;
          if (atank.hp <= 0 || !atank.alive) return;
          if (ap.id === shooter.id) return;  // no friendly fire from own alien shield
          const shieldW = Weapons.get(atank.activeShieldId);
          if (!shieldW || !shieldW.alienShield) return;

          const distM = Math.hypot(atank.x - px, atank.y - py) / PX_PER_M_A;
          if (distM >= shieldW.alienTriggerRadius) return;

          // Check projectile angle relative to horizontal
          if (typeof vx_ms !== 'undefined' && typeof vy_ms !== 'undefined') {
            const angleDeg = Math.abs(Math.atan2(-vy_ms, Math.abs(vx_ms)) * 180 / Math.PI);
            if (angleDeg > shieldW.alienTriggerAngle) return;  // too steep — no trigger
          }

          // Trigger teleport
          control?.commit();
          const dir = Math.random() < 0.5 ? -1 : 1;
          const travelM = shieldW.alienTeleportMin + Math.random() * (shieldW.alienTeleportMax - shieldW.alienTeleportMin);
          let newX = atank.x + dir * travelM * PX_PER_M_A;
          const halfW = 15;
          newX = Math.max(halfW, Math.min(G.canvas.width - halfW, newX));
          const newY = Terrain.groundAt(newX);

          // Flash at origin
          G.floatingMessages.push({ text: '⚡ TELEPORT!', x: atank.x, y: atank.y - 40, age: 0, maxAge: 90, colour: '#c080ff' });

          // Move tank
          atank.x = newX;
          atank.y = newY;

          // Deduct per-tank shield strength (#271)
          atank.shieldStrength = Math.max(0, atank.shieldStrength - shieldW.alienStrengthCost);
          atank.shield = atank.shieldStrength;
          if (atank.shieldStrength <= 0) {
            atank.activeShieldId = null;
            atank.shield = 0;
          }
        });
      }

      // Direct tank hit (checks all tanks in all rosters)
      const hit = findTankAt(px, py, 16);
      if (hit) {
        impact = { x: px, y: py, tankHit: hit.player };
        return false;
      }

      // Flying craft hit — balloon (30px), plane body (28px), alien (22px)
      const craftHit = G.balloons.find(b => {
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
      const bannerHit = G.balloons.find(b => {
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
  const advance = shotPlayback();
  const splits = weapon.mineField || weapon.warheads;
  const lastIdx = splits && apexIdx >= 0 ? apexIdx : trail.length - 1;
  if (weapon.smoke) {
    G.shotSmoke = { settings: weapon.smoke, paths: [], time: 0,
      scale: G.canvas.width / 1000, wind: G.wind / 70 * 27.78 };
    addSmokePath(G.shotSmoke, trail, lastIdx, 0);
  }
  // Hide barrel overlap (#308), but show even a short path out of bounds.
  const renderStart = exited ? Math.max(0, Math.min(4, lastIdx - 1)) : 4;
  const isTracer = !!weapon.tracer;
  const trailColour = isTracer ? '#00e8ff' : (weapon.flight?.colour ?? '#ffcc44');

  function frame(now) {
    if (control?.cancelled) return;
    // Draw the sample we just reached, even when one frame spans several steps.
    trailIdx = Math.min(trailIdx + advance(now), lastIdx);
    if (G.shotSmoke) {
      G.shotSmoke.time = trailIdx / 10;
      if (trailIdx === lastIdx && !(splits && apexIdx >= 0)) G.shotSmoke.finished = now;
    }
    redraw();

    if (trailIdx >= renderStart) {
      drawProjectileTrail(trail, trailIdx, trailColour, renderStart, isTracer);
    }

    if (trailIdx < lastIdx) {
      requestAnimationFrame(frame);
      return;
    }

    // Mine Field: split at apex
    if (weapon.mineField && apexIdx >= 0 && trailIdx >= apexIdx) {
      const ap = trail[apexIdx];
      G.ctx.beginPath();
      G.ctx.arc(ap.x, ap.y, 10, 0, Math.PI * 2);
      G.ctx.fillStyle = 'rgba(200,200,200,0.8)';
      G.ctx.fill();
      animateMineFieldSplit(shooter, weapon, ap.x, ap.y, apexVx, control);
      return;
    }

    // MIRV: split at apex
    if (weapon.warheads && apexIdx >= 0 && trailIdx >= apexIdx) {
      const ap = trail[apexIdx];
      // Flash at apex
      G.ctx.beginPath();
      G.ctx.arc(ap.x, ap.y, 12, 0, Math.PI * 2);
      G.ctx.fillStyle = 'rgba(255,255,200,0.9)';
      G.ctx.fill();
      playSound('mirv-split');
      animateMirvSplit(shooter, weapon, ap.x, ap.y, apexVx, apexVy, control);
      return; // FIX #346: return here stops trail replay at apex — warheads animate from animateMirvSplit instead
    }

    // Ground contact starts a Roller's second cancellable phase.
    if (!startsRolling(weapon, impact)) control?.commit();

    // Tracer: persist the full path before calling onImpact (#219)
    if (isTracer && trail.length > 1) {
      const colour = shooter.colour || trailColour;
      shooter.lastTracerTrail = { pts: trail.slice(), colour };
      G.tracerTrails.push({ pts: trail.slice(), startTime: Date.now(), colour });
    }
    // nextTurn() redraws immediately. Give the browser a frame to paint the tip.
    requestAnimationFrame(() => {
      if (!control?.cancelled) onImpact(weapon, impact, shooter, power, control);
    });
  }

  requestAnimationFrame(frame);
  return shot;
}
function animateMirvSplit(shooter, weapon, apexX, apexY, parentVx, parentVy, control) {
  const PX_PER_M = G.canvas.width / 1000;
  const subTrails = Physics.splitAtApex({
    apexX, apexY,
    numProjectiles: weapon.warheads,
    parentVx, parentVy,
    spreadDeg: weapon.spreadDeg ?? (weapon.warheads >= 5 ? 55 : 40),
    kickSpeed: weapon.flight?.kick ?? 18,
    options: weapon, shotWrap: G.shotWrap,
    wind: G.wind, gravity: G.gravity,
    canvasWidth: G.canvas.width,
    canvasHeight: G.canvas.height,
    terrainGroundAt: (x) => Terrain.groundAt(x),
  });

  // Animate all sub-projectile trails simultaneously
  let subIdx = 0;
  const maxLen = Math.max(...subTrails.map(s => s.trail.length));
  const advance = shotPlayback();
  const resolved = new Array(weapon.warheads).fill(false);
  const splitColour = weapon.flight?.warheadColour;
  const smoke = G.shotSmoke;
  const splitTime = smoke?.time;
  if (smoke) {
    for (const { trail } of subTrails) addSmokePath(smoke, trail, trail.length - 1, splitTime);
  }

  function subFrame(now) {
    if (control?.cancelled) return;
    if (smoke) {
      smoke.time = splitTime + subIdx / 10;
      if (subIdx >= maxLen - 1) smoke.finished = now;
    }
    redraw();

    // Draw all sub-trails
    subTrails.forEach((s, si) => {
      const end = Math.min(subIdx, s.trail.length - 1);
      if (end <= 0) return;
      if (splitColour) {
        // Show the impact frame once. A spent warhead must not hover above its crater.
        if (resolved[si]) return;
        drawProjectileTrail(s.trail, end, splitColour);
      } else {
        // Keep the original Spike Strip and Dirty Dan trails.
        G.ctx.strokeStyle = weapon.spike ? '#44ffaa' : '#ff8844';
        G.ctx.globalAlpha = 0.7;
        G.ctx.lineWidth = 1.5;
        if (G.trajectoryTrails === false) drawProjectileTrail(s.trail, end, G.ctx.strokeStyle);
        else strokeShotTrail(s.trail, Math.max(0, end - 20), end);
        G.ctx.globalAlpha = 1;
      }

      // Check if this sub-projectile just landed
      if (!resolved[si] && end >= s.trail.length - 1 && s.landed) {
        control?.commit();
        resolved[si] = true;
        const lp = s.trail[s.trail.length - 1];
        if (weapon.spike) {
          // Spike Strip: raise a narrow terrain protrusion, trigger buried mines
          Terrain.spike(lp.x, weapon.spikeHeight || 16, weapon.spikeWidth || 3);
          checkMineBurial();
        } else {
          Terrain.carve(lp.x, lp.y, weapon.radius * PX_PER_M);
          checkMineSupport();
          // Apply damage to all tanks in all rosters
          applySplashDamage(lp.x, lp.y, weapon, shooter);
        }
        // #613: launch floating tanks via airborne physics; snap only settled tanks.
        snapTanksToTerrainExcludingFallers();
      }
    });

    // Process the last point even if this frame crossed several samples.
    if (subIdx >= maxLen - 1) {
      control?.commit();
      requestAnimationFrame(() => checkFallDamage(nextTurn));
      return;
    }
    subIdx = Math.min(subIdx + advance(now), maxLen - 1);
    requestAnimationFrame(subFrame);
  }
  requestAnimationFrame(subFrame);
}
function onImpact(weapon, impact, shooter, power, control) {
  const PX_PER_M = G.canvas.width / 1000;
  const radiusPx = (weapon.radius || 0) * PX_PER_M;

  if (!impact) {
    nextTurn();
    return;
  }

  // Banner hit: destroy banner, award small prize
  if (impact.bannerHit) {
    const plane = impact.bannerHit;
    let amount = 100 + Math.floor(Math.random() * 10) * 100;
    // If the taunted player is the shooter, full prize
    if (plane.bannerTargetId === shooter.id) amount = 1000;
    shooter.cash += amount;
    if (G.scoreMode === 'kills') shooter.score += 25;
    else if (G.scoreMode === 'damage') shooter.score += 25;
    plane.hasBanner = false;
    plane.bannerText = '';
    plane.bannerTargetId = null;
    trackStat(shooter.id, 'bannersShot');   // (#520)
    document.getElementById('player-cash').textContent = `$${shooter.cash}`;
    G.floatingMessages.push({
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
      trackStat(shooter.id, 'aliensShot');   // (#520)
    } else if (craft.type === 'plane') {
      amount = (1 + Math.floor(Math.random() * 5)) * 1000;
      label = 'airplane';
      trackStat(shooter.id, 'planesShot');   // (#520)
    } else {
      amount = (1 + Math.floor(Math.random() * 5)) * 1000;
      label = 'balloon';
      trackStat(shooter.id, 'balloonsShot'); // (#520)
    }
    shooter.cash += amount;
    if (G.scoreMode === 'kills' || G.scoreMode === 'damage') shooter.score += 250;
    playSound('balloon');
    document.getElementById('player-cash').textContent = `$${shooter.cash}`;

    G.floatingMessages.push({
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

  // Tracer round (#219): no damage, no terrain effects — log hit detection then next turn
  if (weapon.tracer) {
    const hitTank = impact?.tankHit;
    const targetName = hitTank
      ? (hitTank.tankRoster?.find(t => t.alive)?.name || hitTank.name)
      : null;
    G.battleLog.push({
      type: 'tracer',
      ts: Date.now(),
      round: G.round,
      playerName: shooter.name,
      targetName,
      text: targetName
        ? `${shooter.name} tracer — direct hit on ${targetName}`
        : `${shooter.name} tracer — no direct hit`,
    });
    nextTurn();
    return;
  }

  // Roller weapons: transition to rolling physics on terrain contact
  if (startsRolling(weapon, impact)) {
    animateRolling(weapon, impact, shooter, control);
    return;
  }

  // Sweep weapons: clear mines, no terrain damage
  if (weapon.sweep) {
    var PX_PER_M_S = G.canvas.width / 1000;
    var sweepRadiusPx = weapon.sweepRadius * PX_PER_M_S;
    // Remove mines in radius
    G.activeMines = G.activeMines.filter(function(mine) {
      return Math.hypot(mine.x - ix, mine.y - iy) >= sweepRadiusPx;
    });
    // Animated sweep visual
    playSound('sweep');
    G.activeSweeps.push({ x: ix, y: iy, radiusPx: sweepRadiusPx, startTime: Date.now(), duration: 600 });
    setTimeout(function() { nextTurn(); }, 700);
    return;
  }

  // Gopher Hole: carves a narrow tunnel at impact angle — no explosion, no mine detonation (#363)
  if (weapon.gopher) {
    if (impact.tankHit) {
      nextTurn();
      return;
    }
    // Travel along impact trajectory for gopherDepth pixels.
    // impact.vx/vy are physics-space m/s where positive vy = upward.
    // Canvas Y increases downward, so negate vy to get canvas-space direction (#604).
    const depthPx = weapon.gopherDepth;   // already in px per spec
    const cvx     = impact.vx || 0;
    const cvy     = -(impact.vy ?? -1);  // flip sign: physics-up → canvas-down; default digs straight down
    const totalVel = Math.hypot(cvx, cvy) || 1;
    const normVx   = cvx / totalVel;
    const normVy   = cvy / totalVel;    // positive = downward in canvas (into terrain)

    // Tunnel end point — no clamp; always travel depthPx along impact direction (#604)
    const endX = ix + normVx * depthPx;
    const endY = iy + normVy * depthPx;

    animateGopherBurrow(ix, iy, endX, endY, weapon, shooter);
    return;
  }

  // Tank Tosser: dud on terrain hit; one-shots and launches tank on direct hit
  if (weapon.tankTosser) {
    if (!impact.tankHit) {
      // Terrain hit — dud
      playSound('dud');
      nextTurn();
      return;
    }
    // Tank hit: standard explosion visual, then launch the tank
    applySplashDamage(ix, iy, weapon, shooter);
    // #613: launch floating tanks via airborne physics; snap only settled tanks.
    snapTanksToTerrainExcludingFallers();
    if (weapon.ejecta) spawnEjecta(ix, iy, weapon.ejecta, null);
    drawExplosion(ix, iy, radiusPx, () => {
      animateTankToss(impact.tankHit, shooter, nextTurn);
    });
    return;
  }

  // Digger weapons: terrain removal only, dud on tank hit
  if (weapon.digger) {
    if (impact.tankHit) {
      // Dud — no damage
      playSound('dud');
      nextTurn();
      return;
    }
    // Destroy any mines at impact point
    const diggerRadius = radiusPx;
    G.activeMines = G.activeMines.filter(mine => {
      const dist = Math.hypot(mine.x - ix, mine.y - iy);
      return dist >= diggerRadius;
    });
    // Remove terrain in radius
    Terrain.carve(ix, iy, radiusPx);
    checkMineSupport();
    // #613: do not snap floating tanks — checkFallDamage handles their fall.
    snapTanksToTerrainExcludingFallers();
    playSound('explosion', radiusPx);
    animateTerrainEffect(ix, iy, { ...preset('earth'), radius: weapon.radius }, PX_PER_M,
      () => checkFallDamage(nextTurn));
    return;
  }

  // Napalm weapons: brief impact flash then liquid fire flow
  if (weapon.napalm) {
    const napalmBurstR = (weapon.radius || 30) * 0.5;
    drawExplosion(ix, iy, napalmBurstR, () => {
      animateNapalmFlow(ix, weapon, shooter, () => {
        checkFallDamage(nextTurn);
      });
    });
    return;
  }

  // Mud flow weapons: brief impact flash then liquid mud flow
  if (weapon.mudFlow) {
    const mudBurstR = (weapon.radius || 30) * 0.5;
    drawExplosion(ix, iy, mudBurstR, () => {
      animateMudFlow(ix, weapon.mudVolume, () => {
        // #613: launch floating tanks via airborne physics; snap only settled tanks.
        snapTanksToTerrainExcludingFallers();
        checkFallDamage(nextTurn);
      });
    });
    return;
  }

  // Carve or fill terrain
  if (weapon.fill) {
    Terrain.fill(ix, iy, radiusPx);
    checkMineBurial();
  } else {
    Terrain.carve(ix, iy, radiusPx);
    checkMineSupport();
  }

  // Apply damage to all tanks in all rosters
  applySplashDamage(ix, iy, weapon, shooter);
  // #613: launch floating tanks via airborne physics; snap only settled tanks.
  snapTanksToTerrainExcludingFallers();

  // Spawn mushroom cloud, shockwave ring, and boom for nuclear weapons
  if (weapon.mushroom) {
    const wId = weapon.radius >= 200 ? 'nuke-xl' : weapon.radius >= 110 ? 'nuke' : 'nuke-sm';
    spawnMushroomCloud(ix, iy, wId);
    spawnShockwave(ix, iy, wId);
    playSound(wId);
  }

  drawExplosion(ix, iy, radiusPx, () => {
    const afterExplosion = () => {
      // Dirty Dan: scatter dirt bombs after explosion
      if (weapon.dirtyDan) {
        animateDirtyDanEjecta(ix, iy, weapon, shooter, () => {
          checkMineSupport();
          checkFallDamage(nextTurn);
        });
        return;
      }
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
  }, weapon.hitSound);  // #536 — per-weapon impact sound (falls back to 'explosion' in drawExplosion)
}

function animateDirtyDanEjecta(ix, iy, weapon, shooter, onDone) {
  const PX_PER_M = G.canvas.width / 1000;
  const count = weapon.dirtBombCount || 10;
  const fillRadius = weapon.dirtBombRadius || 20;
  const bombs = [];
  const spread = 180;

  for (let i = 0; i < count; i++) {
    const angleDeg = 70 + (Math.random() * spread - spread / 2);
    const power = 15 + Math.random() * 20;
    const pts = [];
    Physics.simulate({
      x: ix, y: iy,
      angleDeg, power,
      wind: G.wind, gravity: G.gravity,
      canvasWidth: G.canvas.width, canvasHeight: G.canvas.height,
      onStep(px, py) {
        pts.push({ x: px, y: py });
        if (py >= Terrain.groundAt(px)) return false;
        if (px < -20 || px > G.canvas.width + 20) return false;
      },
    });
    bombs.push({ pts, idx: 0, done: false });
  }

  const advance = shotPlayback();

  function tick(now) {
    const delta = advance(now);
    let allDone = true;

    bombs.forEach(bomb => {
      if (bomb.done) return;
      if (bomb.idx >= bomb.pts.length) { bomb.done = true; return; }
      allDone = false;
      bomb.idx = Math.min(bomb.idx + delta, bomb.pts.length - 1);
      const pt = bomb.pts[Math.floor(bomb.idx)];

      G.ctx.fillStyle = '#5a3a1a';
      G.ctx.beginPath();
      G.ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      G.ctx.fill();

      if (bomb.idx >= bomb.pts.length - 1) {
        playSound('dirt');
        Terrain.fill(pt.x, pt.y, fillRadius);
        checkMineSupport();
        // #613: launch floating tanks via airborne physics; snap only settled tanks.
        snapTanksToTerrainExcludingFallers();
        bomb.done = true;
      }
    });

    if (!allDone) {
      requestAnimationFrame(tick);
    } else {
      onDone();
    }
  }

  requestAnimationFrame(tick);
}
function animateTerrainEffect(x, y, effect, scale, done) {
  const start = performance.now();
  function frame(now) {
    const elapsed = Math.max(0, now - start) / 1000;
    redraw();
    if (elapsed >= effect.duration) return done();
    drawAt(G.ctx, effect, elapsed, x, y, scale);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function animateGopherBurrow(startX, startY, endX, endY, weapon, shooter) {
  // Animate the burrowing travel, then carve the tunnel — no explosion (#363).
  const steps    = 24;
  const halfW    = weapon.gopherWidth / 2;
  let step       = 0;

  // Play gopher-chewing sound at the start (#536 — uses weapon.hitSound if set)
  playSound(weapon.hitSound ?? 'gopher');

  function tick() {
    step++;
    const t  = step / steps;
    const cx = startX + (endX - startX) * t;
    const cy = startY + (endY - startY) * t;

    // Dirt particle along burrow path
    G.ctx.fillStyle = 'rgba(110,75,40,0.45)';
    G.ctx.beginPath();
    G.ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    G.ctx.fill();

    if (step < steps) {
      requestAnimationFrame(tick);
    } else {
      // Carve tunnel from impact to end point
      Terrain.carveTunnel(startX, startY, endX, endY, halfW);
      // #613: launch floating tanks via airborne physics; snap only settled tanks.
      snapTanksToTerrainExcludingFallers();
      checkMineSupport();
      checkFallDamage(nextTurn);
    }
  }

  requestAnimationFrame(tick);
}
// ── Roller weapon — terrain-following rolling physics ─────────────────────
function animateRolling(weapon, impact, shooter, control) {
  const PX_PER_M   = G.canvas.width / 1000;
  const RADIUS_PX = Math.max(5, Math.round(weapon.radius * PX_PER_M * 0.07));
  // The 120 Hz Roller has twelve simulation steps per 0.1 s trail sample.
  const advance = shotPlayback();
  let remaining = 0;
  const tick = createRoller({ weapon, impact, gravity:G.gravity, wind:G.wind,
    canvasWidth:G.canvas.width, canvasHeight:G.canvas.height, groundAt:Terrain.groundAt });
  let { x, y } = impact;
  let rotAngle = 0, speed = 0;

  // Rolling sound: persistent oscillator whose pitch/gain tracks |vx|
  let _rollOsc = null, _rollGain = null;
  function _startRollSound() {
    if (!G.audioCtx || !G.masterVolume || _rollOsc) return;
    try {
      _rollGain = G.audioCtx.createGain();
      _rollGain.gain.value = 0;
      _rollGain.connect(G.audioCtx.destination);
      _rollOsc = G.audioCtx.createOscillator();
      _rollOsc.type = 'sawtooth';
      _rollOsc.frequency.value = 80;
      const filt = G.audioCtx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 200;
      filt.Q.value = 1.2;
      _rollOsc.connect(filt);
      filt.connect(_rollGain);
      _rollOsc.start();
    } catch (_) {}
  }
  function _updateRollSound(absVx) {
    if (!_rollOsc || !_rollGain || !G.audioCtx) return;
    const t = G.audioCtx.currentTime;
    const freq = Math.max(60, Math.min(220, 60 + absVx * 25));
    const g    = Math.min(G.masterVolume * 0.28, G.masterVolume * 0.28 * Math.min(1, absVx / 2.5));
    _rollOsc.frequency.setTargetAtTime(freq, t, 0.05);
    _rollGain.gain.setTargetAtTime(g, t, 0.05);
  }
  function _stopRollSound() {
    if (!_rollOsc) return;
    try { _rollOsc.stop(); } catch (_) {}
    _rollOsc = null;
    _rollGain = null;
  }
  _startRollSound();
  if (control) control.stopSound = _stopRollSound;

  function explode() {
    control?.commit();
    _stopRollSound();
    const gy = y;
    Terrain.carve(x, gy, weapon.radius * PX_PER_M);
    checkMineSupport();
    applySplashDamage(x, gy, weapon, shooter);
    // #613: do not snap floating tanks — checkFallDamage handles their fall.
    snapTanksToTerrainExcludingFallers();
    drawExplosion(x, gy, weapon.radius * PX_PER_M, () => {
      checkFallDamage(nextTurn);
    });
  }

  function step(now) {
    if (control?.cancelled) return;
    remaining += advance(now) * 12;
    const steps = Math.floor(remaining);
    remaining -= steps;
    for (let i = 0; i < steps; i++) {
      const point = tick();
      if (!point.airborne) rotAngle += Math.sign(point.x - x) * Math.hypot(point.x - x, point.y - y) / RADIUS_PX;
      x = point.x;
      y = point.y;
      speed = point.airborne ? 0 : Math.abs(point.vx) * PX_PER_M * 0.1;

      if (findTankAt(x, y - RADIUS_PX, RADIUS_PX + 8)) return explode();

      // Mine proximity check — roller triggers any mine it rolls over
      if (G.activeMines && G.activeMines.length > 0) {
        const triggered = [];
        G.activeMines = G.activeMines.filter(mine => {
          const trigR = (mine.mineRadius || 20) * PX_PER_M;
          if (Math.hypot(mine.x - x, mine.y - y) < trigR) {
            triggered.push(mine);
            return false;
          }
          return true;
        });
        triggered.forEach(mine => {
          const mr = mine.mineRadius || 20;
          const md = mine.mineDamage || 55;
          const mineWeapon = { radius: mr, damage: md };
          const mineRadiusPx = mr * PX_PER_M;
          Terrain.carve(mine.x, mine.y, mineRadiusPx);
          checkMineSupport();
          applySplashDamage(mine.x, mine.y, mineWeapon, shooter);
          // #613: launch floating tanks via airborne physics; snap only settled tanks.
          snapTanksToTerrainExcludingFallers();
          drawExplosion(mine.x, mine.y, mineRadiusPx, () => {
            const mineEjecta = {
              count: Math.max(5, Math.round(md / 10)),
              maxHeightM: Math.min(mr * 6, 300),
              dustFraction: 0.55
            };
            spawnEjecta(mine.x, mine.y, mineEjecta, () => {});
          }, 'explosion-sm');
        });
        if (triggered.length) return explode();
      }
      if (point.stopped) return explode();
    }

    redraw();
    const cy = y - RADIUS_PX;

    G.ctx.save();
    G.ctx.translate(x, cy);
    G.ctx.rotate(rotAngle);

    // Ball body
    G.ctx.beginPath();
    G.ctx.arc(0, 0, RADIUS_PX, 0, Math.PI * 2);
    G.ctx.fillStyle = '#cc8822';
    G.ctx.fill();
    G.ctx.strokeStyle = '#884400';
    G.ctx.lineWidth = 1;
    G.ctx.stroke();

    // Asymmetric face stays readable through a reversal.
    G.ctx.beginPath();
    G.ctx.arc(0, 0, RADIUS_PX * 0.94, -Math.PI / 2, Math.PI / 2);
    G.ctx.fillStyle = '#30243a';
    G.ctx.fill();
    G.ctx.beginPath();
    G.ctx.arc(RADIUS_PX * 0.5, 0, RADIUS_PX * 0.26, 0, Math.PI * 2);
    G.ctx.fillStyle = '#cc2200';
    G.ctx.fill();

    G.ctx.restore();

    _updateRollSound(speed);
    requestAnimationFrame(step);
  }

  requestAnimationFrame(step);
}

// ── Bouncing Betty — pre-compute all bounces, then replay them quickly ─────
// #249: Pre-compute the full chain silently (no rendering), then replay each
// arc in rapid sequence with physically-correct terrain-slope reflections.

function _bettyComputeRelaunch(impactX, impactVx, impactVy, power) {
  // Compute relaunch direction via reflection of incoming velocity off terrain normal.
  // slope = rise per run (positive means ground rises right = terrain tilts left-up)
  const slope = Terrain.slopeAt(impactX);

  // Surface tangent vector (normalised): (1, -slope) / |...| — but we just need direction
  const tLen = Math.sqrt(1 + slope * slope);
  const tx = 1 / tLen, ty = -slope / tLen;
  // Surface normal (pointing up-left from canvas perspective): (-ty, tx) = (slope/tLen, 1/tLen)
  const nx = ty, ny = -tx;   // normal pointing upward (ny < 0 in canvas Y convention)

  // Reflect: r = v - 2(v·n)n
  const vDotN = impactVx * nx + impactVy * ny;
  const RESTITUTION = 0.65;
  let rvx = (impactVx - 2 * vDotN * nx) * RESTITUTION;
  let rvy = (impactVy - 2 * vDotN * ny) * RESTITUTION;

  // Add ±10° randomisation
  const jitter = (Math.random() - 0.5) * (20 * Math.PI / 180);
  const cosJ = Math.cos(jitter), sinJ = Math.sin(jitter);
  const rjvx = rvx * cosJ - rvy * sinJ;
  const rjvy = rvx * sinJ + rvy * cosJ;

  // Clamp to ensure the projectile actually goes upward (rjvy < 0 in canvas coords)
  const finalVy = Math.min(rjvy, -Math.abs(rjvy) * 0.3);

  // Convert back to angleDeg and power
  // angleDeg: aimInternal — angle from horizontal, measured in Physics space
  // Physics: vx = speed * cos(angleDeg° from horizontal), vy = speed * -sin(...)
  // We'll derive angleDeg from the reflected vector components
  const finalVx = rjvx;
  const speed = Math.sqrt(finalVx * finalVx + finalVy * finalVy);
  if (speed < 0.01) return { angleDeg: 90, power };

  // aimInternal: angle measured from straight up. finalVy < 0 = going up.
  // aimInternal 90 = straight up; < 90 = right; > 90 = left.
  const hAngle = Math.atan2(-finalVy, Math.abs(finalVx)) * (180 / Math.PI); // 0-90
  const aimInternal = finalVx >= 0 ? (90 - hAngle) : (90 + hAngle);
  return { angleDeg: Math.max(5, Math.min(175, aimInternal)), power };
}

function animateBettyChain(shooter, weapon, fromX, fromY, generation, power, lastHorizDir, done) {
  // (#377) Two-phase Betty animation:
  //   Phase 1 — draw the full bounce-chain trail (Tracer style) before any damage
  //   Phase 2 — detonate each impact point in sequence with a short delay between blasts
  const MAX_GEN = 6;

  // ── Pre-compute full chain silently ──────────────────────────────────────
  const hops = [];
  let curX = fromX, curY = fromY, curPower = power;
  let curHorizDir = lastHorizDir;
  let seedAngle = null;

  for (let gen = 1; gen <= MAX_GEN; gen++) {
    if (Math.random() > weapon.bettyP) break;

    const dmgScale = Math.pow(0.85, gen);
    const radScale = Math.pow(0.90, gen);
    const pwrScale = Math.pow(0.80, gen);
    const baseRadiusPx = weapon.radius * (G.canvas.width / 1000);
    const subDamage = Math.round(weapon.damage * dmgScale);
    const subRadius = Math.round(baseRadiusPx * radScale);
    const subPower  = Math.max(1, Math.round(curPower * pwrScale));

    let angleDeg;
    if (seedAngle !== null) {
      angleDeg = seedAngle;
      seedAngle = null;
    } else {
      const launchArc = 60 + Math.random() * 20;
      angleDeg = curHorizDir > 0 ? launchArc : (180 - launchArc);
    }

    const trail = [];
    let impact = null;
    let lastVx = 0, lastVy = 0;

    Physics.simulate({
      x: curX, y: curY, angleDeg, power: subPower,
      wind: G.wind, gravity: G.gravity,
      canvasWidth: G.canvas.width, canvasHeight: G.canvas.height,
      onStep(px, py, vx, vy) {
        trail.push({ x: px, y: py });
        lastVx = vx ?? 0; lastVy = vy ?? 0;
        if (px < 0 || px > G.canvas.width || py > G.canvas.height + 50) return false;
        if (py >= Terrain.groundAt(px)) { impact = { x: px, y: py }; return false; }
        const hit = findTankAt(px, py, 16);
        if (hit) { impact = { x: px, y: py }; return false; }
      }
    });

    if (!impact || trail.length === 0) break;

    hops.push({ gen, subPower, subRadius, subDamage, trail, impact, fromX: curX, fromY: curY });

    const { angleDeg: nextAngle } = _bettyComputeRelaunch(impact.x, lastVx, lastVy, subPower);
    seedAngle = nextAngle;
    curHorizDir = trail[trail.length - 1].x > trail[0].x ? 1 : -1;
    curX = impact.x;
    curY = impact.y;
    curPower = subPower;
  }

  if (hops.length === 0) { done(); return; }

  // Colour/opacity per generation — matches the original orange→red palette
  const TRAIL_COLOURS = ['#ffcc00', '#ff8800', '#ff5500', '#ff4400', '#ff4400', '#ff4400'];

  // ── Phase 1: Draw all hop trails sequentially ─────────────────────────────
  // Completed trails are re-rendered on every rAF frame so they persist while
  // subsequent hops are being drawn.
  const completedTrails = [];

  function _renderCompletedTrails() {
    if (G.trajectoryTrails === false) return;
    for (const ct of completedTrails) {
      G.ctx.save();
      G.ctx.strokeStyle = ct.colour;
      G.ctx.lineWidth = 1.5;
      G.ctx.globalAlpha = ct.opacity;
      G.ctx.setLineDash([6, 4]);
      G.ctx.beginPath();
      G.ctx.moveTo(ct.pts[0].x, ct.pts[0].y);
      for (let i = 1; i < ct.pts.length; i++) G.ctx.lineTo(ct.pts[i].x, ct.pts[i].y);
      G.ctx.stroke();
      // Small cross at impact point — shows where the detonation will land
      const ip = ct.impact;
      G.ctx.setLineDash([]);
      G.ctx.lineWidth = 1;
      G.ctx.globalAlpha = 0.65;
      G.ctx.beginPath();
      G.ctx.moveTo(ip.x - 5, ip.y); G.ctx.lineTo(ip.x + 5, ip.y);
      G.ctx.moveTo(ip.x, ip.y - 5); G.ctx.lineTo(ip.x, ip.y + 5);
      G.ctx.stroke();
      G.ctx.restore();
    }
  }

  function _drawTrailHop(hopIdx) {
    if (hopIdx >= hops.length) { _detonateChain(0); return; }

    const hop   = hops[hopIdx];
    const { gen, trail, impact } = hop;
    const colour  = TRAIL_COLOURS[Math.min(gen - 1, TRAIL_COLOURS.length - 1)];
    const opacity = Math.max(0.45, 1 - (gen - 1) * 0.12);
    const advance = shotPlayback();
    let idx = 0;

    function frame(now) {
      idx = Math.min(idx + advance(now), trail.length - 1);
      redraw();
      _renderCompletedTrails();

      // Growing trail for this hop (full path from hop origin → current pos)
      if (idx > 0) {
        G.ctx.save();
        G.ctx.strokeStyle = colour;
        G.ctx.lineWidth = 1.5;
        G.ctx.globalAlpha = opacity;
        G.ctx.setLineDash([6, 4]);
        const tip = strokeShotTrail(trail, 0, idx);
        G.ctx.setLineDash([]);
        G.ctx.restore();
        // Projectile dot at leading edge
        G.ctx.save();
        G.ctx.beginPath();
        G.ctx.arc(tip.x, tip.y, 3, 0, Math.PI * 2);
        G.ctx.fillStyle = colour;
        G.ctx.globalAlpha = opacity;
        G.ctx.fill();
        G.ctx.restore();
      }

      if (idx < trail.length - 1) {
        requestAnimationFrame(frame);
      } else {
        completedTrails.push({ pts: trail.slice(), colour, opacity, impact });
        setTimeout(() => _drawTrailHop(hopIdx + 1), 60);
      }
    }
    requestAnimationFrame(frame);
  }

  // ── Phase 2: Chain detonation ─────────────────────────────────────────────
  // Each impact fires in order. The trail naturally fades as drawExplosion calls
  // redraw() without _renderCompletedTrails — giving a "chain clearing" effect.
  const DETONATE_DELAY = 200;   // ms between consecutive blasts

  function _detonateChain(hopIdx) {
    if (hopIdx >= hops.length) { done(); return; }
    const { subRadius, subDamage, impact } = hops[hopIdx];

    Terrain.carve(impact.x, impact.y, subRadius);
    checkMineSupport();
    applySplashDamage(impact.x, impact.y, { radius: subRadius, damage: subDamage }, shooter);
    // #613: launch floating tanks via airborne physics; snap only settled tanks.
    snapTanksToTerrainExcludingFallers();

    drawExplosion(impact.x, impact.y, subRadius, () => {
      setTimeout(() => _detonateChain(hopIdx + 1), DETONATE_DELAY);
    });
  }

  _drawTrailHop(0);
}
// ── Tank Tosser — ballistic launch of a struck tank ────────────────────────
// Launches the tank at a random upward angle with random height (10-75m),
// adds wind drift, then drops with gravity until it hits terrain.
// Fall damage is applied by the caller via checkFallDamage.
function animateTankToss(struckPlayer, shooter, done) {
  const PX_PER_M = G.canvas.width / 1000;

  // Find the struck player's active tank
  const tank = struckPlayer.tankRoster[struckPlayer.activeTankIdx];
  if (!tank || !tank.alive || tank.hp <= 0) { if (done) done(); return; }

  // Record apex start position and compute initial velocity
  const startX = tank.x;
  const startY = tank.y;

  // Random upward launch: -15° to +15° from vertical, height 10-75m
  const heightM  = 10 + Math.random() * 65;
  const tiltDeg  = (Math.random() - 0.5) * 30;    // ±15°
  const tiltRad  = tiltDeg * Math.PI / 180;
  // vy (upward in canvas = negative) derived from height: v² = 2gh
  const vy0 = -Math.sqrt(2 * (G.gravity * PX_PER_M) * heightM * PX_PER_M) / PX_PER_M;
  // vx from tilt
  const vx0 = vy0 * Math.tan(tiltRad);  // px/frame units below

  // Convert to px/frame (assuming ~60fps, gravity 1px/frame²/G approx)
  // Actually let's use a simple pixel-space simulation:
  const GR_RATE = G.gravity / 9.8 * 0.25;   // gravity per frame in px
  const WIND_DRIFT = G.wind * 0.07;          // wind drift per frame in px
  // Initial vy in px/frame (upward = negative): approximated from height
  const initVyPx = -Math.sqrt(2 * GR_RATE * heightM * PX_PER_M);
  const initVxPx = initVyPx * Math.tan(tiltRad) + WIND_DRIFT * 2;

  let vx = initVxPx;
  let vy = initVyPx;
  let apexY = startY;  // track highest point (smallest canvas Y = highest up)

  function step() {
    vx += WIND_DRIFT * 0.1;
    vy += GR_RATE;
    tank.x += vx;
    tank.y += vy;

    // Track apex (highest = smallest canvas Y)
    if (tank.y < apexY) apexY = tank.y;

    // Clamp x to canvas
    tank.x = Math.max(10, Math.min(G.canvas.width - 10, tank.x));

    const groundY = Terrain.groundAt(tank.x);

    if (tank.y >= groundY) {
      tank.y = groundY;
      // Apply fall damage based on how high the tank went
      const fallHeightM = (groundY - apexY) / PX_PER_M;
      if (fallHeightM > 5 && tank.hp > 0) {
        const rawDamage = Math.floor(fallHeightM * (G.gravity / 9.8) * 1.5);
        const savedIdx = struckPlayer.activeTankIdx;
        applyFallDamage(struckPlayer, rawDamage);
        struckPlayer.activeTankIdx = savedIdx;
      }
      redraw();
      if (done) done();
    } else {
      redraw();
      requestAnimationFrame(step);
    }
  }

  requestAnimationFrame(step);
}

function animateSub(shooter, angleDeg, power, weapon, x, y, done) {
  const trail = [];
  let impact = null;

  Physics.simulate({
    x, y, angleDeg, power,
    wind: G.wind, gravity: G.gravity,
    canvasWidth: G.canvas.width, canvasHeight: G.canvas.height,
    onStep(px, py) {
      trail.push({ x: px, y: py });
      if (px < 0 || px > G.canvas.width || py > G.canvas.height + 50) return false;
      if (py >= Terrain.groundAt(px)) { impact = { x: px, y: py }; return false; }
      const hit = findTankAt(px, py, 16);
      if (hit) { impact = { x: px, y: py }; return false; }
    }
  });

  let idx = 0;
  const advance = shotPlayback();
  function frame(now) {
    idx = Math.min(idx + advance(now), trail.length - 1);
    redraw();
    G.ctx.strokeStyle = '#ff8844'; G.ctx.lineWidth = 1;
    if (G.trajectoryTrails === false) drawProjectileTrail(trail, idx, G.ctx.strokeStyle);
    else strokeShotTrail(trail, Math.max(0, idx - 20), idx);
    if (idx < trail.length - 1) { requestAnimationFrame(frame); }
    else {
      if (impact) {
        Terrain.carve(impact.x, impact.y, weapon.radius);
        checkMineSupport();
        applySplashDamage(impact.x, impact.y, weapon, shooter);
        // #613: launch floating tanks via airborne physics; snap only settled tanks.
        snapTanksToTerrainExcludingFallers();
      }
      done();
    }
  }
  requestAnimationFrame(frame);
}
// Simple radial explosion flash
// soundOverride: optional sound type to play instead of 'explosion'
function drawExplosion(x, y, radius, done, soundOverride) {
  playSound(soundOverride || 'explosion', radius);
  let r = 4;
  function frame() {
    redraw();
    const grad = G.ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0,   'rgba(255,220,100,0.9)');
    grad.addColorStop(0.4, 'rgba(255,100,30,0.7)');
    grad.addColorStop(1,   'rgba(255,50,10,0)');
    G.ctx.beginPath();
    G.ctx.arc(x, y, r, 0, Math.PI * 2);
    G.ctx.fillStyle = grad;
    G.ctx.fill();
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
  const { count = 22, maxHeightM = 50, dustFraction = 0.60, bigRocks = false } = opts;
  const PX_PER_M    = G.canvas.width / Physics.FIELD_WIDTH_M;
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

    // bigRocks: larger dirt chunks for nukes
    const rBase = bigRocks && !isDust ? 4 + Math.random() * 6 : (isDust ? 1 + Math.random() * 1.5 : 1.5 + Math.random() * 3);
    const hue = isDust ? 30 + Math.floor(Math.random() * 25) : 20 + Math.floor(Math.random() * 20);
    const lit = isDust ? 55 + Math.floor(Math.random() * 20) : 22 + Math.floor(Math.random() * 15);
    const col = `hsla(${hue},45%,${lit}%,${isDust ? 0.80 : 0.92})`;

    // Start just above the terrain surface so the first groundAt() check
    // doesn't immediately settle every particle (#39).
    const originY = Math.min(cy, Terrain.groundAt(cx) - 2);
    return { x: cx, y: originY, vx: vx0, vy: vy0, mass, isDust, r: rBase, col, settled: false };
  });

  function step() {
    let allSettled = true;
    ejecta.forEach(p => {
      if (p.settled) return;
      p.vy += G_BASE * (0.4 + 0.6 * p.mass);
      // Reduce wind influence: heavy chunks barely move in wind (0.05×), dust drifts slightly (0.15×)
      const windScale = p.isDust ? 0.15 : 0.05;
      p.vx += G.wind * W_BASE / p.mass * windScale;
      p.x  += p.vx;
      p.y  += p.vy;

      if (p.y >= Terrain.groundAt(p.x) || p.x < -20 || p.x > G.canvas.width + 20) {
        if (!p.isDust && p.x >= 0 && p.x < G.canvas.width) {
          Terrain.deposit(p.x, p.r * (bigRocks ? 1.2 : 0.8));
        }
        p.settled = true;
      } else {
        allSettled = false;
      }
    });

    redraw();
    ejecta.forEach(p => {
      if (p.settled) return;
      G.ctx.beginPath();
      G.ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      G.ctx.fillStyle = p.col;
      G.ctx.fill();
    });

    if (allSettled) { redraw(); done(); }
    else requestAnimationFrame(step);
  }

  requestAnimationFrame(step);
}

// ── Teleporter swap animation ──────────────────────────────────────────────
// Fades both tanks out of their origins and into their swapped destinations.
// Positions are actually swapped at the midpoint of the animation.
// Mine proximity is checked after the swap completes.
export function animateTeleporterSwap(p1, tank1, p2, tank2, done) {
  const TOTAL  = 36;
  const HALF   = 18;

  const ox1 = tank1.x, oy1 = tank1.y;
  const ox2 = tank2.x, oy2 = tank2.y;

  // Destinations: snap to terrain at the other tank's x coordinate
  const halfW = 15;
  const dest1X = Math.max(halfW, Math.min(G.canvas.width - halfW, ox2));
  const dest1Y = Terrain.groundAt(dest1X);
  const dest2X = Math.max(halfW, Math.min(G.canvas.width - halfW, ox1));
  const dest2Y = Terrain.groundAt(dest2X);

  let frame = 0;
  let swapped = false;

  function step() {
    frame++;

    if (frame >= HALF && !swapped) {
      swapped = true;
      tank1.x = dest1X; tank1.y = dest1Y;
      tank2.x = dest2X; tank2.y = dest2Y;
    }

    // 0→1 during fade-out phase, 0→1 during fade-in phase
    const alpha = frame < HALF
      ? 1 - (frame / HALF)
      : (frame - HALF) / HALF;

    tank1._teleportAlpha = alpha;
    tank2._teleportAlpha = alpha;

    redraw();

    // During fade-out: draw ghost outlines at destinations
    if (frame < HALF) {
      const ghostA = (frame / HALF) * 0.45;
      G.ctx.save();
      G.ctx.globalAlpha = ghostA;
      drawTankBody(dest1X, dest1Y, p1.colour, tank1.angle || 90);
      drawTankBody(dest2X, dest2Y, p2.colour, tank2.angle || 90);
      G.ctx.restore();
    }

    // Purple teleport rings on both tanks throughout
    const ctx = G.ctx;
    [[tank1, p1], [tank2, p2]].forEach(([t, p]) => {
      const ringAlpha = 0.7 * (1 - alpha * 0.5);
      ctx.save();
      ctx.globalAlpha = ringAlpha;
      ctx.strokeStyle = '#c080ff';
      ctx.lineWidth = 2 + (1 - alpha) * 3;
      ctx.beginPath();
      ctx.arc(t.x, t.y - 5, 18 + (1 - alpha) * 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });

    if (frame >= TOTAL) {
      delete tank1._teleportAlpha;
      delete tank2._teleportAlpha;
      redraw();

      // Check if either tank landed on a mine
      if (G.activeMines && G.activeMines.length > 0) {
        const PX_PER_M = G.canvas.width / 1000;
        [{ tank: tank1, p: p1 }, { tank: tank2, p: p2 }].forEach(({ tank, p }) => {
          G.activeMines = G.activeMines.filter(mine => {
            const trigR = (mine.mineRadius || 20) * PX_PER_M;
            if (Math.hypot(mine.x - tank.x, mine.y - tank.y) < trigR) {
              const mineW = { radius: mine.mineRadius || 20, damage: mine.mineDamage || 55 };
              const mineRpx = mineW.radius * PX_PER_M;
              Terrain.carve(mine.x, mine.y, mineRpx);
              applySplashDamage(mine.x, mine.y, mineW, p);
              // #613: launch floating tanks via airborne physics; snap only settled tanks.
              snapTanksToTerrainExcludingFallers();
              drawExplosion(mine.x, mine.y, mineRpx, () => {}, 'explosion-sm');
              return false;
            }
            return true;
          });
        });
      }

      done();
      return;
    }

    requestAnimationFrame(step);
  }

  requestAnimationFrame(step);
}

// ── Bounce Round animation ────────────────────────────────────────────────
function animateBounceShot(shooter, angleDeg, power, weapon, control) {
  const PX_PER_M   = G.canvas.width / Physics.FIELD_WIDTH_M;
  const DT         = 0.1;
  const MAX_SPEED_MS = 90;
  const WIND_DRAG  = 0.040;

  let xm = shooter.x / PX_PER_M;
  let ym = (G.canvas.height - shooter.y) / PX_PER_M;
  const SPEED = MAX_SPEED_MS * power / 100;
  const rad = angleDeg * Math.PI / 180;
  let vx = Math.cos(rad) * SPEED;
  let vy = Math.sin(rad) * SPEED;
  const windMs  = G.wind / 70 * 27.78;
  const windAcc = windMs * WIND_DRAG;

  const trail = [];
  let impact = null;
  let bounces = 0;
  const MAX_BOUNCES = 5;
  const ARM_STEPS   = 8; // skip ground detection for first N steps (same as animateShot)

  for (let i = 0; i < 3000 && bounces <= MAX_BOUNCES; i++) {
    vx += windAcc * DT;
    vy -= G.gravity * DT;
    xm += vx * DT;
    ym += vy * DT;

    const cpx = xm * PX_PER_M;
    const cpy = G.canvas.height - ym * PX_PER_M;

    // Bank Shot always ricochets off walls and ceiling regardless of shotWrap setting (#348)
    let bounced = false;
    if (cpx < 0)                   { xm = 0; vx = Math.abs(vx); bounces++; bounced = true; }
    else if (cpx > G.canvas.width) { xm = G.canvas.width / PX_PER_M; vx = -Math.abs(vx); bounces++; bounced = true; }
    if (cpy < 0)                   { ym = G.canvas.height / PX_PER_M; vy = -Math.abs(vy); bounces++; bounced = true; }

    const fpx = xm * PX_PER_M;
    const fpy = G.canvas.height - ym * PX_PER_M;

    trail.push({ x: fpx, y: fpy, bounce: bounced });

    if (fpy > G.canvas.height + 50) break;
    if (i >= ARM_STEPS && fpy >= Terrain.groundAt(fpx)) { impact = { x: fpx, y: fpy }; break; }
    if (i >= ARM_STEPS) {
      const hitResult = findTankAt(fpx, fpy, 16);
      if (hitResult) { impact = { x: fpx, y: fpy, tankHit: hitResult.player }; break; }
    }
  }

  let trailIdx = 0;
  const advance = shotPlayback();
  function frame(now) {
    if (control?.cancelled) return;
    const prevIdx = Math.floor(trailIdx);
    trailIdx = Math.min(trailIdx + advance(now), trail.length - 1);
    redraw();
    G.ctx.strokeStyle = '#44ccff'; G.ctx.lineWidth = 2;
    const tip = strokeShotTrail(trail, Math.max(0, trailIdx - 30), trailIdx);
    G.ctx.beginPath();
    G.ctx.arc(tip.x, tip.y, 3, 0, Math.PI * 2);
    G.ctx.fillStyle = '#44ccff'; G.ctx.fill();
    // Play ricochet sound when animation passes a wall-bounce point
    for (let j = prevIdx + 1; j <= trailIdx; j++) {
      if (trail[j]?.bounce) { playSound('boing'); break; }
    }
    if (trailIdx < trail.length - 1) requestAnimationFrame(frame);
    else {
      control?.commit();
      onImpact(weapon, impact, shooter, power);
    }
  }
  requestAnimationFrame(frame);
}
// ── Post-Apocalypse pre-battle bombardment ────────────────────────────────
function beginBombardment(done) {
  G.state = 'BOMBING';
  G.bombsInFlight = [];
  showTargetingBanner("IT'S AN APOCALYPSE!");
  showDropMessage("IT'S AN APOCALYPSE!"); // #284: bottom stripe during bombardment

  const NUM_BOMBS     = G.dev_apocStrikes ?? 10; // Dev Mode (#523): tunable via Advanced Settings Dev Mode tab
  const MAX_CONCURRENT = 3;
  const STAGGER_MS    = 180;  // ms between initial staggered launches

  let dropped = 0;
  let landed  = 0;

  function tryLaunch() {
    if (dropped >= NUM_BOMBS) return;
    if (G.bombsInFlight.length >= MAX_CONCURRENT) return;
    dropped++;

    const targetX  = G.canvas.width * (0.08 + Math.random() * 0.84);
    const targetY  = Terrain.groundAt(targetX);
    const startX   = Math.random() < 0.5 ? -50 : G.canvas.width + 50;
    const steps    = 40;
    // 60% crater (carve), 40% terrain deposit (fill)
    const isCrater = Math.random() < 0.6;

    const bomb = {
      bx: startX, by: -50,
      dxS: (targetX - startX) / steps,
      dyS: (targetY - (-50)) / steps,
      steps, step: 0,
      targetX, targetY, isCrater,
    };
    G.bombsInFlight.push(bomb);

    (function animBomb() {
      bomb.step++;
      bomb.bx += bomb.dxS;
      bomb.by += bomb.dyS;

      // Prepend current position to trail; cap at 7 entries (#584)
      if (!bomb.trail) bomb.trail = [];
      bomb.trail.unshift({ x: bomb.bx, y: bomb.by });
      if (bomb.trail.length > 7) bomb.trail.pop();

      if (bomb.step < bomb.steps) {
        requestAnimationFrame(animBomb);
        return;
      }

      // Remove from in-flight list; rendering handled by game loop via G.bombsInFlight
      const idx = G.bombsInFlight.indexOf(bomb);
      if (idx >= 0) G.bombsInFlight.splice(idx, 1);

      // Apply terrain: crater or deposit
      if (bomb.isCrater) {
        Terrain.carve(bomb.targetX, bomb.targetY, 90);
      } else {
        Terrain.fill(bomb.targetX, bomb.targetY, 90);
      }

      drawExplosion(bomb.targetX, bomb.targetY, 90, () => {
        landed++;
        if (landed >= NUM_BOMBS) {
          G.bombsInFlight = [];
          hideTargetingBanner();
          hideDropMessage(); // #284: clear bottom stripe after bombardment
          placeRanks();
          done();
        } else {
          tryLaunch();
        }
      });
    })();
  }

  // Stagger the first three launches
  tryLaunch();
  if (NUM_BOMBS > 1) setTimeout(tryLaunch, STAGGER_MS);
  if (NUM_BOMBS > 2) setTimeout(tryLaunch, STAGGER_MS * 2);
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
      wind: G.wind, gravity: G.gravity,
      canvasWidth: G.canvas.width, canvasHeight: G.canvas.height,
      onStep: function(px, py) {
        trail.push({ x: px, y: py });
        if (px < 0 || px > G.canvas.width || py > G.canvas.height + 50) return false;
        if (py >= Terrain.groundAt(px)) { impact = { x: px, y: py }; return false; }
      }
    });

    // Animate the launched projectile
    var trailIdx = 0;
    const advance = shotPlayback();
    function launchFrame(now) {
      trailIdx = Math.min(trailIdx + advance(now), trail.length - 1);
      redraw();
      G.ctx.strokeStyle = '#ff6600';
      G.ctx.lineWidth = 1.5;
      if (G.trajectoryTrails === false) drawProjectileTrail(trail, trailIdx, G.ctx.strokeStyle);
      else strokeShotTrail(trail, Math.max(0, trailIdx - 20), trailIdx);
      if (trailIdx < trail.length - 1) {
        requestAnimationFrame(launchFrame);
      } else {
        // Projectile landed — apply impact damage
        if (impact && weapon.radius) {
          Terrain.carve(impact.x, impact.y, weapon.radius || 18);
          checkMineSupport();
          applySplashDamage(impact.x, impact.y, weapon, player);
          // #613: launch floating tanks via airborne physics; snap only settled tanks.
          snapTanksToTerrainExcludingFallers();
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
      var PX_PER_M = G.canvas.width / 1000;
      var detonR = (detonWeapon.radius || 18) * (detonWeapon.radius > 100 ? 1 : 1);

      Terrain.carve(player.x, player.y, detonR);
      checkMineSupport();
      applySplashDamage(player.x, player.y, detonWeapon, player);

      // Mushroom cloud, shockwave ring, and boom for nuke-tier
      if (detonWeapon.mushroom) {
        var wId = detonR >= 200 ? 'nuke-xl' : detonR >= 110 ? 'nuke' : 'nuke-sm';
        spawnMushroomCloud(player.x, player.y, wId);
        spawnShockwave(player.x, player.y, wId);
        playSound(wId);
      }

      drawExplosion(player.x, player.y, detonR, function() {
        // Step 4: Terrain charring (visual) + permanent scorch crater
        if (G.terrain_charred) {
          for (var dx = -15; dx <= 15; dx++) {
            var col = Math.round(player.x) + dx;
            if (col >= 0 && col < G.canvas.width) G.terrain_charred[col] = 1;
          }
        }
        // Leave a small permanent crater/scorch mark regardless of weapon size
        Terrain.carve(player.x, player.y, 12);
        checkMineSupport();

        // Step 5: Remove tank (mark all roster tanks dead)
        player.tankRoster.forEach(function(t) { t.hp = 0; t.alive = false; });
        player._deathProcessed = true;

        // #613: launch floating tanks via airborne physics; snap only settled tanks.
        snapTanksToTerrainExcludingFallers();

        redraw();
        done();
      });
    }
  }, 800);
}
// ── Mine Field split animation ──────────────────────────────────────────
function animateMineFieldSplit(shooter, weapon, apexX, apexY, parentVx, control) {
  const PX_PER_M = G.canvas.width / 1000;
  const subTrails = Physics.splitAtApex({
    apexX, apexY,
    numProjectiles: weapon.mineCount,
    parentVx,
    spreadDeg: weapon.mineCount >= 5 ? 55 : 40,
    kickSpeed: 18,
    wind: G.wind, gravity: G.gravity,
    canvasWidth: G.canvas.width,
    canvasHeight: G.canvas.height,
    terrainGroundAt: (x) => Terrain.groundAt(x),
  });

  let subIdx = 0;
  const maxLen = Math.max(...subTrails.map(s => s.trail.length));
  const advance = shotPlayback(); // FIX #346: match the primary trail.
  const resolved = new Array(weapon.mineCount).fill(false);

  function subFrame(now) {
    if (control?.cancelled) return;
    redraw();

    subTrails.forEach((s, si) => {
      const end = Math.min(subIdx, s.trail.length - 1);
      if (end <= 0) return;
      G.ctx.strokeStyle = '#aaaaaa';
      G.ctx.globalAlpha = 0.7;
      G.ctx.lineWidth = 1.5;
      if (G.trajectoryTrails === false) drawProjectileTrail(s.trail, end, G.ctx.strokeStyle);
      else strokeShotTrail(s.trail, Math.max(0, end - 20), end);
      G.ctx.globalAlpha = 1;

      if (!resolved[si] && end >= s.trail.length - 1 && s.landed) {
        resolved[si] = true;
        const lp = s.trail[s.trail.length - 1];
        control?.commit();
        const landX = lp.x;
        const landY = lp.y;

        // Check if a tank is within 8m of landing
        const triggerR = 8 * PX_PER_M;
        const hitTankResult = findTankAt(landX, landY, triggerR);

        if (hitTankResult) {
          // Direct hit: apply Basic Tank Round stats (25 HP, 18m radius)
          var directRadius = 18 * PX_PER_M;
          Terrain.carve(landX, landY, directRadius);
          checkMineSupport();
          var directWeapon = { radius: directRadius, damage: 25 };
          applySplashDamage(landX, landY, directWeapon, shooter);
          // #613: launch floating tanks via airborne physics; snap only settled tanks.
          snapTanksToTerrainExcludingFallers();
        } else {
          // Embed mine at terrain surface
          var gY = Terrain.groundAt(landX);
          const mineMaxHp = weapon.mineType === 'heavy' ? 10 : 5;
          G.activeMines.push({
            x: landX,
            y: gY,
            type: weapon.mineType,
            mineDamage: weapon.mineDamage,
            mineRadius: weapon.mineRadius,
            roundsLeft: weapon.mineLifespan,
            hp: mineMaxHp,
            maxHp: mineMaxHp,
            decayPerRound: 1.0,
            owner: G.activeIdx
          });
        }
      }
    });

    if (subIdx >= maxLen - 1) {
      control?.commit();
      requestAnimationFrame(() => checkFallDamage(nextTurn));
      return;
    }
    subIdx = Math.min(subIdx + advance(now), maxLen - 1);
    requestAnimationFrame(subFrame);
  }
  requestAnimationFrame(subFrame);
}
// Return effective ground height at x, raised by nearby solid battlefield objects
// (DTH, supply crates, loot boxes) so napalm/mud flow around them (#369/#371).
function _effectiveGroundAt(x) {
  let gy = Terrain.groundAt(x);
  // Check destroyed hulls
  if (G.destroyedHulls) {
    for (const dth of G.destroyedHulls) {
      if (Math.abs(dth.x - x) < 18) gy = Math.min(gy, dth.y - 12);
    }
  }
  // Check supply crates
  if (G.supplyCrates) {
    for (const sc of G.supplyCrates) {
      if (sc.landed && !sc.collected && Math.abs(sc.x - x) < 10) gy = Math.min(gy, sc.y - 12);
    }
  }
  // Check loot boxes
  if (G.lootBoxes) {
    for (const lb of G.lootBoxes) {
      if (lb.landed && !lb.collected && Math.abs(lb.x - x) < 10) gy = Math.min(gy, lb.y - 12);
    }
  }
  return gy;
}

// One pass of the liquid-flow algorithm. Returns the max flow this pass.
function liquidFlowStep(liquid) {
  let maxFlow = 0;
  for (let x = 0; x < G.canvas.width; x++) {
    if (liquid[x] <= 0) continue;
    const surfC = _effectiveGroundAt(x) - liquid[x];
    if (x > 0) {
      const surfL = _effectiveGroundAt(x - 1) - liquid[x - 1];
      if (surfL > surfC) {
        const flow = Math.min(liquid[x], (surfL - surfC) / 2);
        liquid[x] -= flow;
        liquid[x - 1] += flow;
        if (flow > maxFlow) maxFlow = flow;
      }
    }
    if (x < G.canvas.width - 1) {
      const surfR = _effectiveGroundAt(x + 1) - liquid[x + 1];
      if (surfR > surfC) {
        const flow = Math.min(liquid[x], (surfR - surfC) / 2);
        liquid[x] -= flow;
        liquid[x + 1] += flow;
        if (flow > maxFlow) maxFlow = flow;
      }
    }
  }
  return maxFlow;
}

function animateMudFlow(impactX, volume, done) {
  playSound('pour');
  const liquid = new Float32Array(G.canvas.width);
  const xi = Math.round(Math.max(0, Math.min(G.canvas.width - 1, impactX)));
  liquid[xi] = volume;

  // Pre-settle without rendering so the first visible frame is terrain-hugging
  for (let p = 0; p < 30; p++) liquidFlowStep(liquid);

  const STEPS_PER_FRAME = 6;
  const MAX_ITER = 600;
  let iter = 30;

  function step() {
    let maxFlow = 0;
    for (let s = 0; s < STEPS_PER_FRAME && iter < MAX_ITER; s++, iter++) {
      maxFlow = Math.max(maxFlow, liquidFlowStep(liquid));
    }

    // Draw mud
    G.activeMud = liquid;
    redraw();

    if (iter < MAX_ITER && maxFlow >= 0.5) {
      requestAnimationFrame(step);
    } else {
      // Settle: deposit terrain
      for (let x = 0; x < G.canvas.width; x++) {
        if (liquid[x] > 0.5) {
          Terrain.deposit(x, liquid[x]);
        }
      }
      G.activeMud = null;
      checkMineBurial();
      redraw();
      done();
    }
  }
  requestAnimationFrame(step);
}

// ── Napalm flow animation ─────────────────────────────────────────────────
function animateNapalmFlow(impactX, weapon, shooter, done) {
  playSound('pour');
  const liquid = new Float32Array(G.canvas.width);
  const xi = Math.round(Math.max(0, Math.min(G.canvas.width - 1, impactX)));
  liquid[xi] = weapon.napalmVolume;

  // Pre-settle without rendering so the first visible frame is terrain-hugging
  for (let p = 0; p < 30; p++) liquidFlowStep(liquid);

  const STEPS_PER_FRAME = 8;
  const MAX_ITER = 600;
  let iter = 30;
  let frameCount = 0;
  const DMG_INTERVAL = 8;  // apply damage every N rAF frames while burning

  // Apply one round of burn damage to all tanks in the fire
  function burnTick() {
    forEachTank((p, tank) => {
      if (tank.hp <= 0 || !tank.alive) return;
      const depth = liquid[Math.round(tank.x)] || 0;
      if (depth < 1) return;
      const dmg = Math.round(weapon.napalmDmgPerPx * depth);
      if (dmg <= 0) return;
      let actualDmg = dmg;
      if (tank.shield > 0) {
        const absorbed = Math.min(tank.shield, dmg);
        tank.shield -= absorbed;
        actualDmg -= absorbed;
      }
      tank.hp -= actualDmg;
      p.lastAttacker = shooter.id;
      if (actualDmg > 0) spawnDamageNumber(tank.x, tank.y - 20, actualDmg, shooter.id === p.id);
      if (tank.hp <= 0) {
        tank.hp = 0;
        tank.alive = false;
        G.killedThisRound.push({ killer: shooter.id, victim: p.id });
        if (shooter.id !== p.id) {
          const reward = G.killReward || 1000;
          shooter.cash += reward;
          if (G.scoreMode === 'money') shooter.score += reward;
          if (G.scoreMode === 'kills') shooter.score += 100;
          G.killCount = (G.killCount || 0) + 1;
          if (G.rewardMode === 'progressive-kills') {
            G.killReward = Math.min(1000 + G.killCount * 100, 5000);
          }
        }
        p.killHistory = p.killHistory || [];
        p.killHistory.push({ killedBy: shooter.name, inRound: G.round, inCycle: G.turnCycle });
      }
    });
  }

  function step() {
    let maxFlow = 0;
    for (let s = 0; s < STEPS_PER_FRAME && iter < MAX_ITER; s++, iter++) {
      maxFlow = Math.max(maxFlow, liquidFlowStep(liquid));
    }

    // Draw napalm
    G.activeNapalm = liquid;
    redraw();

    // Periodic burn damage while fire is active
    frameCount++;
    if (frameCount % DMG_INTERVAL === 0) burnTick();

    if (iter < MAX_ITER && maxFlow >= 0.5) {
      requestAnimationFrame(step);
    } else {
      // Final burn tick at settlement
      burnTick();

      // Trigger mines within napalm liquid
      const PX_PER_M = G.canvas.width / 1000;
      if (G.activeMines && G.activeMines.length > 0) {
        const minesTrigger = [];
        G.activeMines = G.activeMines.filter(mine => {
          const depth = liquid[Math.round(mine.x)] || 0;
          if (depth > 0) {
            const radiusPx = weapon.napalmRadiusMPerPx * depth / PX_PER_M;
            if (radiusPx > 0) { minesTrigger.push(mine); return false; }
          }
          return true;
        });
        minesTrigger.forEach(mine => Terrain.carve(mine.x, mine.y, mine.radius || 20));
      }

      // Fade out napalm with crackle (#536 — uses weapon.hitSound if set)
      playSound(weapon.hitSound ?? 'crackle');
      setTimeout(() => {
        G.activeNapalm = null;
        redraw();
        done();
      }, 500);
    }
  }
  requestAnimationFrame(step);
}

export {
  animateBalloonFall,
  animateShot,
  animateMirvSplit,
  onImpact,
  animateBettyChain,
  animateSub,
  drawExplosion,
  spawnEjecta,
  animateBounceShot,
  beginBombardment,
  runDeathSequence,
  animateMineFieldSplit,
  animateMudFlow,
  animateNapalmFlow,
};
