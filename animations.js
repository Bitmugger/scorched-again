// Scorched Again — animation functions
// Extracted from game.js as part of #105 modularisation.
//
// All shot, explosion, death, and flow animations live here.
// Imports helpers from game.js (circular ES module import — safe at call time).

import * as Weapons from './weapons.js';
import * as Terrain from './terrain.js';
import * as Physics from './physics.js';
import { G } from './state.js';
import { redraw, spawnMushroomCloud, spawnShockwave, spawnDamageNumber, drawTankBody } from './renderer.js';
import {
  applySplashDamage, forEachTank, findTankAt, snapTanksToTerrain,
  checkMineBurial, checkMineSupport, placeRanks, applyFallDamage, playSound,
  checkFallDamage, nextTurn,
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
function animateShot(shooter, angleDeg, power, weapon, startX, startY) {
  const px0 = startX ?? shooter.x;
  const py0 = startY ?? shooter.y;
  const trail = [];
  let impact = null;
  let apexIdx = -1;      // trail index where vy crosses zero (MIRV split point)
  let apexVx  = 0;       // horizontal velocity at apex in m/s
  let prevVy  = null;
  // Projectile is unarmed until this many simulation steps have elapsed.
  // Using a step counter (not euclidean distance) ensures arming works correctly
  // in wrap/bounce edge modes where the visual position can jump large distances.
  // 8 steps × 0.1 s/step × min-speed ≈ at least 2–3 tank-widths of travel.
  const ARM_STEPS = 8;
  let stepCount = 0;

  Physics.simulate({
    x: px0, y: py0, angleDeg, power,
    wind: G.wind, gravity: G.gravity,
    canvasWidth: G.canvas.width, canvasHeight: G.canvas.height,
    onStep(px, py, vx_ms, vy_ms) {
      stepCount++;

      // Shot edge modes: wrap, bounce, or fall off
      if (G.shotWrap === 'wrap') {
        while (px < 0) px += G.canvas.width;
        while (px > G.canvas.width) px -= G.canvas.width;
      } else if (G.shotWrap === 'bounce') {
        if (px <= 0 || px >= G.canvas.width) {
          vx_ms = -vx_ms;
          px = px <= 0 ? -px : 2 * G.canvas.width - px;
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
      if (G.shotWrap === 'off' && (px < 0 || px > G.canvas.width)) return false;
      if (py > G.canvas.height + 50) return false;

      // Skip all impact checks until the projectile has cleared the launch point.
      if (stepCount < ARM_STEPS) return;

      // Ground impact
      if (py >= Terrain.groundAt(px)) {
        impact = { x: px, y: py, vx: vx_ms, vy: vy_ms };
        return false;
      }

      // Alien Shield: check if projectile enters trigger zone of any non-shooter tank
      {
        const PX_PER_M_A = G.canvas.width / 1000;
        forEachTank(function(ap, atank) {
          if (!ap.activeShieldId || !ap.shieldStrength || ap.shieldStrength <= 0) return;
          if (atank.hp <= 0 || !atank.alive) return;
          if (ap.id === shooter.id) return;  // no friendly fire from own alien shield
          const shieldW = Weapons.get(ap.activeShieldId);
          if (!shieldW || !shieldW.alienShield) return;

          const distM = Math.hypot(atank.x - px, atank.y - py) / PX_PER_M_A;
          if (distM >= shieldW.alienTriggerRadius) return;

          // Check projectile angle relative to horizontal
          if (typeof vx_ms !== 'undefined' && typeof vy_ms !== 'undefined') {
            const angleDeg = Math.abs(Math.atan2(-vy_ms, Math.abs(vx_ms)) * 180 / Math.PI);
            if (angleDeg > shieldW.alienTriggerAngle) return;  // too steep — no trigger
          }

          // Trigger teleport
          const dir = Math.random() < 0.5 ? -1 : 1;
          const travelM = shieldW.alienTeleportMin + Math.random() * (shieldW.alienTeleportMax - shieldW.alienTeleportMin);
          let newX = atank.x + dir * travelM * PX_PER_M_A;
          const halfW = 15;
          newX = Math.max(halfW, Math.min(G.canvas.width - halfW, newX));
          const newY = Terrain.groundAt(newX) - 8;

          // Flash at origin
          G.floatingMessages.push({ text: '⚡ TELEPORT!', x: atank.x, y: atank.y - 40, age: 0, maxAge: 90, colour: '#c080ff' });

          // Move tank
          atank.x = newX;
          atank.y = newY;

          // Deduct shield strength
          ap.shieldStrength = Math.max(0, ap.shieldStrength - shieldW.alienStrengthCost);
          ap.shield = ap.shieldStrength;
          if (ap.shieldStrength <= 0) {
            ap.activeShieldId = null;
            ap.shield = 0;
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
  const STEP = 2;  // frames advanced per rAF tick — reduced for slower visual flight

  function frame() {
    redraw();
    G.ctx.strokeStyle = '#ffcc44';
    G.ctx.lineWidth = 2;
    G.ctx.beginPath();
    const start = Math.max(0, trailIdx - 30);
    G.ctx.moveTo(trail[start].x, trail[start].y);
    for (let i = start + 1; i <= trailIdx; i++) {
      G.ctx.lineTo(trail[i].x, trail[i].y);
    }
    G.ctx.stroke();

    // Draw projectile dot
    G.ctx.beginPath();
    G.ctx.arc(trail[trailIdx].x, trail[trailIdx].y, 3, 0, Math.PI * 2);
    G.ctx.fillStyle = '#ffcc44';
    G.ctx.fill();

    trailIdx = Math.min(trailIdx + STEP, trail.length - 1);

    // Mine Field: split at apex
    if (weapon.mineField && apexIdx >= 0 && trailIdx >= apexIdx) {
      const ap = trail[apexIdx];
      G.ctx.beginPath();
      G.ctx.arc(ap.x, ap.y, 10, 0, Math.PI * 2);
      G.ctx.fillStyle = 'rgba(200,200,200,0.8)';
      G.ctx.fill();
      animateMineFieldSplit(shooter, weapon, ap.x, ap.y, apexVx);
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
      animateMirvSplit(shooter, weapon, ap.x, ap.y, apexVx);
      return;
    }

    if (trailIdx < trail.length - 1) {
      requestAnimationFrame(frame);
    } else {
      onImpact(weapon, impact, shooter, power);
    }
  }

  requestAnimationFrame(frame);
}
function animateMirvSplit(shooter, weapon, apexX, apexY, parentVx) {
  const PX_PER_M = G.canvas.width / 1000;
  const subTrails = Physics.splitAtApex({
    apexX, apexY,
    numProjectiles: weapon.warheads,
    parentVx,
    spreadDeg: weapon.warheads >= 5 ? 55 : 40,
    kickSpeed: 18,
    wind: G.wind, gravity: G.gravity,
    canvasWidth: G.canvas.width,
    canvasHeight: G.canvas.height,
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
      G.ctx.strokeStyle = '#ff8844';
      G.ctx.globalAlpha = 0.7;
      G.ctx.lineWidth = 1.5;
      G.ctx.beginPath();
      const start = Math.max(0, end - 20);
      G.ctx.moveTo(s.trail[start].x, s.trail[start].y);
      for (let i = start + 1; i <= end; i++) G.ctx.lineTo(s.trail[i].x, s.trail[i].y);
      G.ctx.stroke();
      G.ctx.globalAlpha = 1;

      // Check if this sub-projectile just landed
      if (!resolved[si] && end >= s.trail.length - 1 && s.landed) {
        resolved[si] = true;
        const lp = s.trail[s.trail.length - 1];
        Terrain.carve(lp.x, lp.y, weapon.radius * PX_PER_M);
        checkMineSupport();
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
function onImpact(weapon, impact, shooter, power) {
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
    } else if (craft.type === 'plane') {
      amount = (1 + Math.floor(Math.random() * 5)) * 1000;
      label = 'airplane';
    } else {
      amount = (1 + Math.floor(Math.random() * 5)) * 1000;
      label = 'balloon';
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

  // Roller weapons: transition to rolling physics on terrain contact
  if (weapon.roller && !impact.tankHit && !impact.balloonHit && !impact.bannerHit) {
    animateRolling(weapon, impact, shooter);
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
    G.activeSweeps.push({ x: ix, y: iy, radiusPx: sweepRadiusPx, startTime: Date.now(), duration: 600 });
    setTimeout(function() { nextTurn(); }, 700);
    return;
  }

  // Gopher Hole: burrows through terrain, detonates from inside
  if (weapon.gopher) {
    if (impact.tankHit) {
      nextTurn();
      return;
    }
    // Destroy equipment at impact point
    const gopherRadPx = weapon.radius * (G.canvas.width / 1000);
    G.activeMines = G.activeMines.filter(mine =>
      Math.hypot(mine.x - ix, mine.y - iy) >= gopherRadPx
    );
    // Burrow underground: continue along impact trajectory for gopherTravel metres
    const PX_PER_M_G = G.canvas.width / 1000;
    const travelPx = weapon.gopherTravel * PX_PER_M_G;
    const totalVel = Math.hypot(impact.vx || 1, impact.vy || 1);
    const normVx = (impact.vx || 0) / totalVel;
    const normVy = (impact.vy || 1) / totalVel;

    // Final underground detonation point
    const detX = ix + normVx * travelPx;
    const detY = Math.min(iy + Math.abs(normVy) * travelPx, Terrain.groundAt(ix + normVx * travelPx) + 20);

    // Animate burrowing travel then detonate
    animateGopherBurrow(ix, iy, detX, detY, weapon, shooter);
    return;
  }

  // Digger weapons: terrain removal only, dud on tank hit
  if (weapon.digger) {
    if (impact.tankHit) {
      // Dud — no damage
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
    snapTanksToTerrain();
    drawExplosion(ix, iy, radiusPx, () => {
      checkFallDamage(nextTurn);
    });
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
        // Snap tanks after terrain deposits
        snapTanksToTerrain();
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
  snapTanksToTerrain();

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
  });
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

  const SPEED = 4;

  function tick() {
    let allDone = true;

    bombs.forEach(bomb => {
      if (bomb.done) return;
      if (bomb.idx >= bomb.pts.length) { bomb.done = true; return; }
      allDone = false;
      bomb.idx = Math.min(bomb.idx + SPEED, bomb.pts.length - 1);
      const pt = bomb.pts[bomb.idx];

      G.ctx.fillStyle = '#5a3a1a';
      G.ctx.beginPath();
      G.ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      G.ctx.fill();

      if (bomb.idx >= bomb.pts.length - 1) {
        Terrain.fill(pt.x, pt.y, fillRadius);
        checkMineSupport();
        snapTanksToTerrain();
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
function animateGopherBurrow(startX, startY, endX, endY, weapon, shooter) {
  const steps = 20;
  let step = 0;

  function tick() {
    step++;
    const t = step / steps;
    const cx = startX + (endX - startX) * t;
    const cy = startY + (endY - startY) * t;

    G.ctx.fillStyle = 'rgba(100,70,40,0.4)';
    G.ctx.beginPath();
    G.ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    G.ctx.fill();

    if (step < steps) {
      requestAnimationFrame(tick);
    } else {
      // Underground detonation: carve terrain from inside
      Terrain.carve(endX, endY, weapon.radius * (G.canvas.width / 1000));
      snapTanksToTerrain();
      checkMineSupport();
      drawExplosion(endX, endY, weapon.radius * (G.canvas.width / 1000), () => {
        checkFallDamage(nextTurn);
      });
    }
  }

  requestAnimationFrame(tick);
}
// ── Roller weapon — terrain-following rolling physics ─────────────────────
function animateRolling(weapon, impact, shooter) {
  const PX_PER_M   = G.canvas.width / 1000;
  const DT         = 0.1;    // seconds per physics tick (matches ballistic)
  const STEPS_PER_FRAME = 2; // physics steps per animation frame
  const RADIUS_PX  = Math.max(5, Math.round(weapon.radius * PX_PER_M * 0.07));  // visual radius

  // Convert ballistic impact velocity to canvas-pixel rolling velocity
  let vx = (impact.vx || 0) * PX_PER_M * DT;  // px per tick
  let x  = impact.x;

  const friction = weapon.rollerFriction || 0.015;
  const gravAccPx = G.gravity * PX_PER_M * DT * DT;  // px per tick²

  let rotAngle         = 0;
  let prevDir          = Math.sign(vx) || 1;
  let reversals        = 0;
  let reversalCooldown = 0;  // suppress stall check while physics builds post-reversal speed
  const STOP_SPEED = 0.3;  // px per tick — below this speed, explode

  function explode() {
    const gy = Terrain.groundAt(x);
    Terrain.carve(x, gy, weapon.radius * PX_PER_M);
    checkMineSupport();
    applySplashDamage(x, gy, weapon, shooter);
    snapTanksToTerrain();
    drawExplosion(x, gy, weapon.radius * PX_PER_M, () => {
      checkFallDamage(nextTurn);
    });
  }

  function step() {
    let shouldExplode = false;

    for (let i = 0; i < STEPS_PER_FRAME; i++) {
      // Slope: canvas y increases downward, so slope>0 means terrain drops to the right
      const dy = (Terrain.groundAt(x + 1) - Terrain.groundAt(x - 1)) / 2;
      // Gravity component along slope (positive slope → acceleration in +x direction)
      const slopeForce = gravAccPx * dy / PX_PER_M;
      vx += slopeForce;

      // Extra uphill drag — climbing should cost momentum aggressively (#214)
      const isClimbing = (vx > 0 && dy < 0) || (vx < 0 && dy > 0);
      if (isClimbing) {
        const extraDrag = Math.min(0.20, Math.abs(dy) * 0.12);
        vx *= (1 - extraDrag);
      }

      // Friction (reversal-penalty applied)
      const eff = friction * (1 + reversals * 0.4);
      vx *= (1 - eff);

      x += vx;

      // Clamp to canvas edges with energy loss
      if (x < 2) { x = 2; vx = Math.abs(vx) * 0.4; }
      if (x > G.canvas.width - 2) { x = G.canvas.width - 2; vx = -Math.abs(vx) * 0.4; }

      // Direction reversal tracking
      const newDir = Math.sign(vx);
      if (newDir !== 0 && newDir !== prevDir) {
        reversals++;
        prevDir = newDir;
      }

      // Visual spin
      rotAngle += vx * 0.15;

      // Tank hit check (at ground level, small detection radius)
      const gy = Terrain.groundAt(x);
      const hitResult = findTankAt(x, gy - RADIUS_PX, RADIUS_PX + 8);
      if (hitResult) { shouldExplode = true; break; }

      // Mine proximity check — roller triggers any mine it rolls over
      if (G.activeMines && G.activeMines.length > 0) {
        const triggered = [];
        G.activeMines = G.activeMines.filter(mine => {
          const trigR = (mine.mineRadius || 20) * PX_PER_M;
          if (Math.hypot(mine.x - x, mine.y - gy) < trigR) {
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
          snapTanksToTerrain();
          drawExplosion(mine.x, mine.y, mineRadiusPx, () => {
            const mineEjecta = {
              count: Math.max(5, Math.round(md / 10)),
              maxHeightM: Math.min(mr * 6, 300),
              dustFraction: 0.55
            };
            spawnEjecta(mine.x, mine.y, mineEjecta, () => {});
          });
        });
      }

      // Stall check — reverse direction if uphill; let gravity/physics take over (#217)
      if (reversalCooldown > 0) {
        reversalCooldown--;
      } else if (Math.abs(vx) < STOP_SPEED) {
        const aheadX   = x + (Math.sign(vx) || 1) * 3;
        const isUphill = Terrain.groundAt(Math.round(aheadX)) < Terrain.groundAt(Math.round(x));
        if (isUphill && reversals < 5) {
          vx = -vx;  // pure physics reversal — slope force will accelerate it downhill
          prevDir = Math.sign(vx);
          reversals++;
          reversalCooldown = 20; // suppress re-check while momentum rebuilds
        } else {
          shouldExplode = true; break;
        }
      }
    }

    if (shouldExplode) {
      explode();
      return;
    }

    // Draw
    redraw();
    const gy = Terrain.groundAt(x);
    const cy = gy - RADIUS_PX;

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

    // Spin marker line
    G.ctx.beginPath();
    G.ctx.moveTo(0, 0);
    G.ctx.lineTo(RADIUS_PX, 0);
    G.ctx.strokeStyle = '#ff6600';
    G.ctx.lineWidth = 1.5;
    G.ctx.stroke();

    G.ctx.restore();

    requestAnimationFrame(step);
  }

  requestAnimationFrame(step);
}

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

  const baseRadiusPx = weapon.radius * (G.canvas.width / 1000);
  const subDamage = Math.round(weapon.damage * dmgScale);
  const subRadius = Math.round(baseRadiusPx * radScale);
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

  // Animate
  let idx = 0;
  function frame() {
    redraw();

    // Draw bounce spark at origin
    if (idx < 8) {
      G.ctx.save();
      G.ctx.globalAlpha = 1 - idx / 8;
      G.ctx.fillStyle = '#fff';
      for (let r = 0; r < 5; r++) {
        const ang = (r / 5) * Math.PI * 2 + idx * 0.3;
        const len = 6 + idx * 2;
        G.ctx.fillRect(fromX + Math.cos(ang) * len - 1, fromY + Math.sin(ang) * len - 1, 2, 2);
      }
      G.ctx.restore();
    }

    // Draw trail
    const opacity = Math.max(0.3, 1 - generation * 0.15);
    G.ctx.globalAlpha = opacity;
    G.ctx.strokeStyle = trailColour;
    G.ctx.lineWidth = 1.5;
    G.ctx.beginPath();
    const start = Math.max(0, idx - 20);
    if (trail.length > start) {
      G.ctx.moveTo(trail[start].x, trail[start].y);
      for (let i = start + 1; i <= Math.min(idx, trail.length - 1); i++) {
        G.ctx.lineTo(trail[i].x, trail[i].y);
      }
      G.ctx.stroke();
    }
    G.ctx.globalAlpha = 1;

    idx = Math.min(idx + 3, trail.length - 1);

    if (idx < trail.length - 1) {
      requestAnimationFrame(frame);
    } else {
      // Impact
      if (impact) {
        Terrain.carve(impact.x, impact.y, subRadius);
        checkMineSupport();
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
  function frame() {
    redraw();
    G.ctx.strokeStyle = '#ff8844'; G.ctx.lineWidth = 1; G.ctx.beginPath();
    const start = Math.max(0, idx - 20);
    G.ctx.moveTo(trail[start].x, trail[start].y);
    for (let i = start + 1; i <= idx; i++) G.ctx.lineTo(trail[i].x, trail[i].y);
    G.ctx.stroke();
    idx = Math.min(idx + 4, trail.length - 1);
    if (idx < trail.length - 1) { requestAnimationFrame(frame); }
    else {
      if (impact) {
        Terrain.carve(impact.x, impact.y, weapon.radius);
        checkMineSupport();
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
  const { count = 22, maxHeightM = 50, dustFraction = 0.60 } = opts;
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
      // Reduce wind influence: heavy chunks barely move in wind (0.05×), dust drifts slightly (0.15×)
      const windScale = p.isDust ? 0.15 : 0.05;
      p.vx += G.wind * W_BASE / p.mass * windScale;
      p.x  += p.vx;
      p.y  += p.vy;

      if (p.y >= Terrain.groundAt(p.x) || p.x < -20 || p.x > G.canvas.width + 20) {
        if (!p.isDust && p.x >= 0 && p.x < G.canvas.width) {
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
  const dest1Y = Terrain.groundAt(dest1X) - 8;
  const dest2X = Math.max(halfW, Math.min(G.canvas.width - halfW, ox1));
  const dest2Y = Terrain.groundAt(dest2X) - 8;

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
              snapTanksToTerrain();
              drawExplosion(mine.x, mine.y, mineRpx, () => {});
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
function animateBounceShot(shooter, angleDeg, power, weapon) {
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

  for (let i = 0; i < 3000 && bounces <= MAX_BOUNCES; i++) {
    vx += windAcc * DT;
    vy -= G.gravity * DT;
    xm += vx * DT;
    ym += vy * DT;

    const cpx = xm * PX_PER_M;
    const cpy = G.canvas.height - ym * PX_PER_M;

    // Bounce off walls
    if (cpx < 0)              { xm = 0; vx = Math.abs(vx); bounces++; }
    else if (cpx > G.canvas.width) { xm = G.canvas.width / PX_PER_M; vx = -Math.abs(vx); bounces++; }

    // Bounce off ceiling
    if (cpy < 0) { ym = G.canvas.height / PX_PER_M; vy = -Math.abs(vy); bounces++; }

    const fpx = xm * PX_PER_M;
    const fpy = G.canvas.height - ym * PX_PER_M;

    trail.push({ x: fpx, y: fpy });

    if (fpy > G.canvas.height + 50) break;
    if (fpy >= Terrain.groundAt(fpx)) { impact = { x: fpx, y: fpy }; break; }
    const hitResult = findTankAt(fpx, fpy, 16);
    if (hitResult) { impact = { x: fpx, y: fpy, tankHit: hitResult.player }; break; }
  }

  let trailIdx = 0;
  const STEP = 2;
  function frame() {
    redraw();
    G.ctx.strokeStyle = '#44ccff'; G.ctx.lineWidth = 2;
    G.ctx.beginPath();
    const start = Math.max(0, trailIdx - 30);
    G.ctx.moveTo(trail[start].x, trail[start].y);
    for (let i = start + 1; i <= trailIdx; i++) G.ctx.lineTo(trail[i].x, trail[i].y);
    G.ctx.stroke();
    G.ctx.beginPath();
    G.ctx.arc(trail[trailIdx].x, trail[trailIdx].y, 3, 0, Math.PI * 2);
    G.ctx.fillStyle = '#44ccff'; G.ctx.fill();
    trailIdx = Math.min(trailIdx + STEP, trail.length - 1);
    if (trailIdx < trail.length - 1) requestAnimationFrame(frame);
    else onImpact(weapon, impact, shooter, power);
  }
  requestAnimationFrame(frame);
}
// ── Post-Apocalypse pre-battle bombardment ────────────────────────────────
function beginBombardment(done) {
  G.state = 'BOMBING';
  G.bombsInFlight = [];

  const NUM_BOMBS     = 10;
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
    function launchFrame() {
      redraw();
      G.ctx.strokeStyle = '#ff6600';
      G.ctx.lineWidth = 1.5;
      G.ctx.beginPath();
      var start = Math.max(0, trailIdx - 20);
      G.ctx.moveTo(trail[start].x, trail[start].y);
      for (var i = start + 1; i <= trailIdx; i++) G.ctx.lineTo(trail[i].x, trail[i].y);
      G.ctx.stroke();
      trailIdx = Math.min(trailIdx + 3, trail.length - 1);
      if (trailIdx < trail.length - 1) {
        requestAnimationFrame(launchFrame);
      } else {
        // Projectile landed — apply impact damage
        if (impact && weapon.radius) {
          Terrain.carve(impact.x, impact.y, weapon.radius || 18);
          checkMineSupport();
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

        // Snap remaining tanks
        snapTanksToTerrain();

        redraw();
        done();
      });
    }
  }, 800);
}
// ── Mine Field split animation ──────────────────────────────────────────
function animateMineFieldSplit(shooter, weapon, apexX, apexY, parentVx) {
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
  let pending = weapon.mineCount;
  const resolved = new Array(weapon.mineCount).fill(false);

  function subFrame() {
    redraw();

    subTrails.forEach((s, si) => {
      const end = Math.min(subIdx, s.trail.length - 1);
      if (end < 1) return;
      G.ctx.strokeStyle = '#aaaaaa';
      G.ctx.globalAlpha = 0.7;
      G.ctx.lineWidth = 1.5;
      G.ctx.beginPath();
      const start = Math.max(0, end - 20);
      G.ctx.moveTo(s.trail[start].x, s.trail[start].y);
      for (var i = start + 1; i <= end; i++) G.ctx.lineTo(s.trail[i].x, s.trail[i].y);
      G.ctx.stroke();
      G.ctx.globalAlpha = 1;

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
          checkMineSupport();
          var directWeapon = { radius: directRadius, damage: 25 };
          applySplashDamage(landX, landY, directWeapon, shooter);
          snapTanksToTerrain();
        } else {
          // Embed mine at terrain surface
          var gY = Terrain.groundAt(landX);
          G.activeMines.push({
            x: landX,
            y: gY,
            type: weapon.mineType,
            mineDamage: weapon.mineDamage,
            mineRadius: weapon.mineRadius,
            roundsLeft: weapon.mineLifespan,
            owner: G.activeIdx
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
// One pass of the liquid-flow algorithm. Returns the max flow this pass.
function liquidFlowStep(liquid) {
  let maxFlow = 0;
  for (let x = 0; x < G.canvas.width; x++) {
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
    if (x < G.canvas.width - 1) {
      const surfR = Terrain.groundAt(x + 1) - liquid[x + 1];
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
      if (p.shield > 0) {
        const absorbed = Math.min(p.shield, dmg);
        p.shield -= absorbed;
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

      // Fade out napalm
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
