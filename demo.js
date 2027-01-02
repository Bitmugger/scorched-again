// Scorched Again — weapon demo mini-battlefield
//
// Renders a self-contained animated mini-battlefield on a provided <canvas>
// element that demonstrates how a weapon behaves. No dependency on the main
// game state (G) — all state is local.

import * as Physics from './physics.js';
import { createRoller } from './battle-roller.mjs';
import { diggerEffect, drawAt, burrowEffect, endTime } from './lab/explosions.mjs';
import { carveBurrow } from './terrain.js';
import * as Weapons from './weapons.js';
import * as WeaponInfo from './weapon-info.js';

const FIELD_W = Physics.FIELD_WIDTH_M;   // 1000 m
const GRAVITY = 9.8;

// ── Demo state ────────────────────────────────────────────────────────────────
let _raf   = null;
let _timer = null;

// Stop any in-progress demo.
export function stop() {
  if (_raf)   { cancelAnimationFrame(_raf); _raf = null; }
  if (_timer) { clearTimeout(_timer); _timer = null; }
}

// Start a demo on `canvas` for `weaponId`.
export function start(canvas, weaponId) {
  stop();

  const weapon = Weapons.get(weaponId);
  if (!weapon) return;

  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext('2d');

  // ── Layout ────────────────────────────────────────────────────────────────
  const BASE_GROUND_Y = Math.round(H * 0.78);  // flat terrain reference
  const TANK_H   = 10;
  const TANK_W   = 18;

  // Attacker on left, defender on right
  const atkX = Math.round(W * 0.14);
  const defX = Math.round(W * 0.80);

  // ── Aim X adjustments per weapon type ────────────────────────────────────
  // Rollers: aim at flat elevated terrain so the roller rolls across flat then
  // down the full slope to the defender — longer visible roll (#331)
  const ROLLER_AIM_OFFSET = W * 0.37;
  const rollerAimX = weapon.roller ? defX - ROLLER_AIM_OFFSET : defX;

  // Digger lands just short of enemy to show terrain carving (#297)
  const diggerAimX = weapon.digger ? defX - 18 : defX;

  // Betty lands short so bounces carry it to the target (#299)
  const bettyAimX = weapon.betty ? defX - Math.round(W * 0.30) : defX;

  const _aimX = weapon.roller ? rollerAimX
              : weapon.gopher ? W * 0.58
              : weapon.digger ? diggerAimX
              : weapon.betty  ? bettyAimX
              : defX;

  // ── Terrain: shaped per weapon type ──────────────────────────────────────
  function groundAt(px) {
    if (weapon.napalm || weapon.mudFlow) {
      // Flat left of attacker; gentle slope from mid-canvas down to right edge
      const slopeStart = W * 0.42;
      if (px <= slopeStart) return BASE_GROUND_Y - 24;
      const t = (px - slopeStart) / (W - slopeStart);
      return (BASE_GROUND_Y - 24) + t * 28;  // slopes 28px lower at right
    }
    if (weapon.roller) {
      // Elevated flat zone; slope starts PAST the aim point so roller lands on flat,
      // then rolls across flat and down the full slope to the defender (#331)
      const slopeStart = rollerAimX + W * 0.04; // slope 4% past landing
      const slopeEnd   = defX - W * 0.02;
      if (px <= slopeStart) return BASE_GROUND_Y - 26;
      if (px >= slopeEnd)   return BASE_GROUND_Y + 10;
      const t = (px - slopeStart) / (slopeEnd - slopeStart);
      return (BASE_GROUND_Y - 26) + t * 40;  // 40px drop — more visible roll (#331)
    }
    return BASE_GROUND_Y;
  }

  const tankY_atk = groundAt(atkX) - TANK_H;
  const tankY_def = groundAt(defX) - TANK_H;

  // Build pixel-height terrain strip (mutable for digger crater animation)
  function buildTerrainStrip() {
    const strip = new Int32Array(W);
    for (let x = 0; x < W; x++) strip[x] = Math.round(groundAt(x));
    return strip;
  }
  const terrainStrip = buildTerrainStrip();
  const terrainBase  = Int32Array.from(terrainStrip);  // original values for reset

  // ── Power-finding helpers ─────────────────────────────────────────────────
  function shotLandX(angleDeg, power) {
    let landX = null;
    Physics.simulate({
      x: atkX, y: tankY_atk,
      angleDeg, power,
      wind: 0, gravity: GRAVITY, options: weapon, groundAt,
      canvasWidth: W, canvasHeight: H,
      onStep(px, py) {
        if (py >= groundAt(px)) { landX = px; return false; }
        if (px > W + 60 || px < -60) return false;
      },
    });
    return landX;
  }

  function findPower(angleDeg) {
    let lo = 1, hi = 100;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      const landX = shotLandX(angleDeg, mid);
      // At high tuned speeds the shot can exit before landing. Narrow the
      // search towards lower power instead of firing the same miss again.
      if (landX === null && !weapon.flight) return null;
      if (landX !== null && landX < _aimX) lo = mid; else hi = mid;
    }
    const p = (lo + hi) / 2;
    const lx = shotLandX(angleDeg, p);
    if (lx === null || Math.abs(lx - _aimX) > 25) return null;
    return Math.round(p);
  }

  // Find angle+power that makes the shot overshoot defX, bounce off right wall,
  // and return to land near defX — used for bank shot (#301).
  function findBouncePower() {
    for (let angle = 55; angle <= 80; angle += 5) {
      for (let p = 35; p <= 90; p += 3) {
        const pts = computeBounceTrail(angle, p);
        const hasWallBounce = pts.some(pt => pt.bounce);
        if (!hasWallBounce) continue;
        const last = pts[pts.length - 1];
        if (last && Math.abs(last.x - defX) < 70) return { angle, power: p };
      }
    }
    return null;
  }

  // ── State per shot ────────────────────────────────────────────────────────
  const info = WeaponInfo.getInfo(weaponId);
  const baseAngle = (info?.demoAngle) || 45;

  // Bank shot: use an angle+power combination that demonstrates overshoot+bounce
  let currentAngle, currentPower;
  if (weapon.bounce) {
    const bp = findBouncePower();
    currentAngle = bp ? bp.angle : baseAngle;
    currentPower = bp ? bp.power : 50;
  } else {
    currentAngle = baseAngle;
    currentPower = findPower(currentAngle) || 50;
  }

  // 'waiting' | 'flying' | 'exploding' | 'flowing' | 'filling' | 'pausing'
  // | 'rolling' | 'betty-bouncing' | 'digging' | 'sweeping' | 'sweeping-mine'
  let shotPhase = 'waiting';

  let trailPts = [];
  let trailIdx = 0;
  const TRAIL_SPEED = 3;

  let explosionAge = 0;
  const earth = weapon.digger ? diggerEffect(weapon) : null;
  let burrow;
  const burrowScale = W / 1400;
  let effectStart;
  let explosionX = 0, explosionY = 0;
  let explosionRadius = weapon.radius ? Math.min(weapon.radius * (W / 1400), 40) : 20;

  let defHp = 100;
  let atkHp = 100;

  // Mine state (mine field + mine sweeper)
  let demoMines = [];

  // MIRV sub-warhead trails
  let mirvTrails    = [];    // [{ pts, idx, exploded, x, y, age }]
  let mirvSplitDone = false;
  let mirvSplitIdx  = -1;   // trail index where split happened — trail stops here (#296)

  // Mine Field bomblet state (#296) — plays like MIRV but lands mines
  let mineFieldSplitDone = false;
  let mineBomblets = [];     // { pts, idx, landed, x, y }

  // Dirty Dan bomblet state (#328) — splits at apex, bomblets land as dirt domes
  let dirtyDanSplitDone = false;
  let dirtyBomblets = [];    // { pts, idx, landed, x, y }

  // Debris/mine sweeper sweep animation
  let sweepRadius = 0;
  let sweepMaxR   = Math.min((weapon.radius || 32) * (W / 1000) * 1.6, 80);

  // Mine sweeper sweep at impact point (#303)
  let mineSweepRadius = 0;
  let mineSweepX = 0, mineSweepY = 0;
  let mineSweepMaxR = weapon.sweep ? Math.min((weapon.sweepRadius || 60) * (W / 1000) * 1.6, 90) : 0;

  // Roller rolling state (#298)
  let rollerTick = null;

  // Betty bounce chain state (#299)
  const BETTY_BOUNCES = 3;
  let bettyBounceNum  = 0;
  let bettyArcPts     = [];  // pre-computed arc for current bounce
  let bettyArcIdx     = 0;
  let bettyExplodeAge = 0;
  let bettyExplodeX   = 0, bettyExplodeY = 0;
  let bettySmallRadius = Math.min(explosionRadius * 0.6, 16);

  // Digger crater state (#297)
  let craterX         = 0;
  let craterAge       = 0;
  const CRATER_MAX_AGE = 35;
  const craterR       = Math.min((weapon.radius || 35) * (W / 1400) * 1.1, 36);

  // Napalm / mud flow state
  let flowCells = [];      // { x, y, alpha, age }
  const FLOW_LIFE = 55;   // frames a cell shows

  // Dirt fill state (Dirt Ball, Dirty Dan ejecta)
  let fillDomes = [];      // { x, y, r, maxR, age }

  // ── Trail computation ─────────────────────────────────────────────────────
  function computeTrail(angleDeg, power) {
    const pts = [];
    Physics.simulate({
      x: atkX, y: tankY_atk,
      angleDeg, power,
      wind: 0, gravity: GRAVITY, options: weapon, groundAt,
      canvasWidth: W, canvasHeight: H,
      stopAtApex: weapon.warheads,
      onStep(px, py, vx, vy, event) {
        pts.push({ x: px, y: py, vx, vy, event });
        if (py >= groundAt(px)) return false;
        if (px > W + 40 || px < -40) return false;
      },
    });
    return pts;
  }

  // ── Bounce trail (for Bank Shot) ──────────────────────────────────────────
  function computeBounceTrail(angleDeg, power) {
    const DT = 0.1;
    const MAX_SPEED_MS = 90;
    const PX_PER_M = W / Physics.FIELD_WIDTH_M;
    let xm = atkX / PX_PER_M;
    let ym = (H - tankY_atk) / PX_PER_M;
    const SPEED = MAX_SPEED_MS * power / 100;
    const rad = angleDeg * Math.PI / 180;
    let vx = Math.cos(rad) * SPEED;
    let vy = Math.sin(rad) * SPEED;
    const pts = [];
    let bounces = 0;
    for (let i = 0; i < 2000 && bounces <= 5; i++) {
      vy -= GRAVITY * DT;
      xm += vx * DT;
      ym += vy * DT;
      const cpx = xm * PX_PER_M;
      const cpy = H - ym * PX_PER_M;
      let bounced = false;
      if (cpx < 0)  { xm = 0; vx =  Math.abs(vx); bounces++; bounced = true; }
      else if (cpx > W) { xm = W / PX_PER_M; vx = -Math.abs(vx); bounces++; bounced = true; }
      if (cpy < 0)  { ym = H / PX_PER_M; vy = -Math.abs(vy); bounces++; bounced = true; }
      const fpx = xm * PX_PER_M;
      const fpy = H - ym * PX_PER_M;
      pts.push({ x: fpx, y: fpy, bounce: bounced });
      if (fpy > H + 10) break;
      if (i >= 8 && fpy >= groundAt(fpx)) break;
    }
    return pts;
  }

  trailPts = weapon.bounce ? computeBounceTrail(currentAngle, currentPower)
                           : computeTrail(currentAngle, currentPower);

  // ── Rendering helpers ─────────────────────────────────────────────────────

  function drawBackground() {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#1a2440');
    grad.addColorStop(1, '#2a3a60');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  function drawTerrain() {
    // Fill terrain body
    ctx.fillStyle = '#5a4a3a';
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x < W; x++) ctx.lineTo(x, terrainStrip[x]);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
    // Surface line
    ctx.strokeStyle = '#8a7a6a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = 0; x < W; x++) {
      if (x === 0) ctx.moveTo(x, terrainStrip[x]);
      else ctx.lineTo(x, terrainStrip[x]);
    }
    ctx.stroke();
  }

  function drawTank(x, tankY, hp, isAttacker) {
    if (hp <= 0) return;
    const col = isAttacker ? '#4a9f4a' : '#c05050';

    ctx.fillStyle = col;
    ctx.fillRect(x - TANK_W / 2, tankY, TANK_W, TANK_H);

    const rad = currentAngle * Math.PI / 180;
    const bx = isAttacker ? Math.cos(rad) : -Math.cos(rad);
    const by = -Math.sin(rad);
    const barrelLen = 14;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, tankY + 4);
    ctx.lineTo(x + bx * barrelLen, tankY + 4 + by * barrelLen);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(hp + ' HP', x, tankY - 4);
  }

  function drawTrailSoFar(upToIdx) {
    if (trailPts.length === 0) return;
    ctx.strokeStyle = weapon.flight?.colour ?? 'rgba(255, 200, 100, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const end = Math.min(upToIdx, trailPts.length - 1);
    for (let i = 0; i <= end; i++) {
      if (i === 0) ctx.moveTo(trailPts[i].x, trailPts[i].y);
      else ctx.lineTo(trailPts[i].x, trailPts[i].y);
    }
    ctx.stroke();
  }

  function drawShot(pt) {
    if (!pt) return;
    ctx.fillStyle = weapon.flight?.colour ?? '#ffe080';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawExplosion(age) {
    const maxAge = 25;
    if (age > maxAge) return;
    const r = explosionRadius * (age / maxAge);
    const alpha = 1 - age / maxAge;
    ctx.strokeStyle = `rgba(255, 160, 50, ${alpha})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(explosionX, explosionY, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(255, 240, 160, ${alpha * 0.5})`;
    ctx.beginPath();
    ctx.arc(explosionX, explosionY, r * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawHUD() {
    const angleTxt = Math.round(currentAngle <= 90 ? currentAngle : 180 - currentAngle) + '°';
    const powerTxt = 'Pwr ' + Math.round(currentPower) + '%';
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Angle ' + angleTxt + '  ' + powerTxt, 6, 14);
  }

  function drawMines() {
    demoMines.forEach(m => {
      // Highlight mines being swept (#303)
      const beingSwept = weapon.sweep && mineSweepRadius > 0 &&
        Math.hypot(m.x - mineSweepX, (terrainStrip[Math.round(m.x)] - 4) - mineSweepY) < mineSweepRadius;
      ctx.fillStyle = beingSwept ? '#fff' : '#ff4';
      ctx.beginPath();
      ctx.arc(m.x, terrainStrip[Math.round(m.x)] - 4, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = beingSwept ? '#44ccff' : '#a80';
      ctx.lineWidth = 1;
      ctx.stroke();
    });
  }

  // ── Napalm / mud flow ─────────────────────────────────────────────────────
  function spawnFlow(startX) {
    flowCells = [];
    const isMud = weapon.mudFlow;
    for (let i = 0; i < 48; i++) {
      const dir = i < 36 ? 1 : -1;
      const delay = Math.floor(i * 1.2);
      flowCells.push({ x: startX, dir, delay, age: -delay, isMud });
    }
  }

  function tickFlow() {
    flowCells.forEach(c => {
      c.age++;
      if (c.age < 0) return;
      c.x += c.dir * 2;
      c.x = Math.max(0, Math.min(W - 1, c.x));
      if (Math.abs(c.x - defX) < 6 && c.age > 0 && c.age < 3) {
        defHp = Math.max(0, defHp - 4);
      }
    });
    flowCells = flowCells.filter(c => c.age < FLOW_LIFE);
  }

  function drawFlow() {
    flowCells.forEach(c => {
      if (c.age < 0) return;
      const alpha = Math.max(0, 1 - c.age / FLOW_LIFE);
      const groundY = terrainStrip[Math.round(c.x)] || BASE_GROUND_Y;
      ctx.fillStyle = c.isMud
        ? `rgba(100, 70, 40, ${alpha})`
        : `rgba(255, 100, 20, ${alpha * 0.85})`;
      ctx.fillRect(c.x - 1, groundY - 5, 3, 5);
      ctx.fillStyle = c.isMud
        ? `rgba(140, 100, 60, ${alpha * 0.6})`
        : `rgba(255, 200, 60, ${alpha * 0.6})`;
      ctx.fillRect(c.x - 1, groundY - 5, 3, 2);
    });
  }

  // ── Dirt fill domes ───────────────────────────────────────────────────────
  function spawnFillDomes(startX) {
    fillDomes = [];
    const count = weapon.fill ? 1 : Math.min(weapon.dirtBombCount || 5, 7);
    for (let i = 0; i < count; i++) {
      const spread = weapon.fill ? 0 : (Math.random() - 0.5) * 60;
      fillDomes.push({
        x: startX + spread,
        maxR: weapon.fill
          ? Math.min((weapon.radius || 30) * (W / 1400) * 0.9, 36)
          : Math.min((weapon.dirtBombRadius || 20) * (W / 1400) * 0.7, 20),
        r: 0,
        age: 0,
        delay: i * 4,
      });
    }
  }

  function tickFill() {
    fillDomes.forEach(d => {
      d.age++;
      if (d.age < d.delay) return;
      if (d.r < d.maxR) d.r += 1.2;
    });
  }

  function drawFill() {
    fillDomes.forEach(d => {
      if (d.r <= 0) return;
      const groundY = terrainStrip[Math.round(Math.max(0, Math.min(W - 1, d.x)))] || BASE_GROUND_Y;
      const alpha = Math.min(1, d.r / d.maxR) * 0.75;
      ctx.fillStyle = `rgba(100, 80, 55, ${alpha})`;
      ctx.beginPath();
      ctx.ellipse(d.x, groundY, d.r, d.r * 0.55, 0, 0, Math.PI, true);
      ctx.fill();
      ctx.strokeStyle = `rgba(140, 110, 75, ${alpha})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    });
  }

  // ── Betty bounce arc computation ──────────────────────────────────────────
  // Compute a parabolic arc from (x0, y0) to (x1, y1) with height h.
  function computeArc(x0, y0, x1, y1, h) {
    const steps = Math.max(20, Math.round(Math.abs(x1 - x0) * 0.8));
    const pts = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t - Math.sin(t * Math.PI) * h;
      pts.push({ x, y });
    }
    return pts;
  }

  // ── Fire and loop logic ───────────────────────────────────────────────────

  function resetShot() {
    // Restore the Demo strip without touching live terrain.
    if (weapon.digger || weapon.gopher) {
      for (let x = 0; x < W; x++) terrainStrip[x] = terrainBase[x];
    }

    // Reset state
    trailIdx       = 0;
    explosionAge   = 0;
    flowCells      = [];
    fillDomes      = [];
    mirvTrails     = [];
    mirvSplitDone  = false;
    mirvSplitIdx   = -1;
    mineFieldSplitDone = false;
    mineBomblets   = [];
    dirtyDanSplitDone = false;
    dirtyBomblets  = [];
    sweepRadius    = 0;
    mineSweepRadius = 0;
    rollerTick     = null;
    bettyBounceNum = 0;
    bettyArcPts    = [];
    bettyArcIdx    = 0;
    bettyExplodeAge = 0;
    craterX        = 0;
    craterAge      = 0;
    demoMines      = [];

    // For mine sweeper: pre-place mines near defX so sweeping is visible (#303)
    if (weapon.sweep) {
      const spread = Math.min(mineSweepMaxR * 0.9, W * 0.14);
      for (let i = 0; i < 4; i++) {
        demoMines.push({ x: defX + (Math.random() * 2 - 1) * spread });
      }
    }

    // Bank shot: recalculate angle/power for overshoot+bounce demo (#301)
    if (weapon.bounce) {
      const bp = findBouncePower();
      currentAngle = bp ? bp.angle : baseAngle;
      currentPower = bp ? bp.power : 50;
    } else {
      const offset = (Math.random() * 30 - 15);
      let tryAngle = Math.max(20, Math.min(80, baseAngle + offset));
      const p = findPower(tryAngle);
      if (p !== null) {
        currentAngle = tryAngle;
        currentPower = p;
      } else {
        currentAngle = baseAngle;
        currentPower = findPower(baseAngle) || 50;
      }
    }

    trailPts  = weapon.bounce ? computeBounceTrail(currentAngle, currentPower)
                              : computeTrail(currentAngle, currentPower);
    shotPhase = weapon.sweepHemi ? 'sweeping' : 'flying';
    defHp     = 100;
  }

  // Initial mine sweeper mines
  if (weapon.sweep) {
    const spread = Math.min(mineSweepMaxR * 0.9, W * 0.14);
    for (let i = 0; i < 4; i++) {
      demoMines.push({ x: defX + (Math.random() * 2 - 1) * spread });
    }
  }

  _timer = setTimeout(() => {
    _timer = null;
    shotPhase = weapon.sweepHemi ? 'sweeping' : 'flying';
    tick();
  }, 400);

  // ── Main animation tick ───────────────────────────────────────────────────
  function tick() {
    ctx.clearRect(0, 0, W, H);
    drawBackground();

    // Draw flow / fill under terrain surface line (behind terrain body)
    if (shotPhase === 'flowing') {
      drawTerrain();
      tickFlow();
      drawFlow();
    } else if (shotPhase === 'filling') {
      drawTerrain();
      tickFill();
      drawFill();
    } else {
      drawTerrain();
    }

    drawMines();
    drawTank(atkX, tankY_atk, atkHp, true);
    drawTank(defX, tankY_def, defHp, false);

    // ── Debris sweeper: in-place hemisphere sweep at attacker position ────
    if (shotPhase === 'sweeping') {
      sweepRadius += sweepMaxR / 30;
      const prog = sweepRadius / sweepMaxR;
      if (prog <= 1) {
        ctx.save();
        ctx.globalAlpha = 1 - prog;
        ctx.strokeStyle = '#44ccff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(atkX, tankY_atk + TANK_H, sweepRadius, Math.PI, 0);
        ctx.stroke();
        ctx.restore();
      }
      if (sweepRadius >= sweepMaxR) {
        shotPhase = 'pausing';
        _raf = null;
        _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 1800);
        return;
      }

    // ── Flying ────────────────────────────────────────────────────────────
    } else if (shotPhase === 'flying') {

      if (!mirvSplitDone && !mineFieldSplitDone) {
        // Advance trail
        trailIdx = Math.min(trailIdx + TRAIL_SPEED, trailPts.length - 1);
        drawTrailSoFar(trailIdx);
        const pt = trailPts[trailIdx];
        drawShot(pt);

        // Bank shot: flash at bounce waypoints (#301)
        if (weapon.bounce && trailIdx > 0) {
          const prevPt = trailPts[trailIdx - 1];
          if (pt && prevPt && pt.bounce) {
            ctx.save();
            ctx.globalAlpha = 0.9;
            ctx.strokeStyle = '#44aaff';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }

        // MIRV: split at apex (#296 fix — record split index, don't jump trailIdx)
        if (pt?.event === 'apex') {
          mirvSplitDone = true;
          mirvSplitIdx = trailIdx;
          mirvTrails = Physics.splitAtApex({
            apexX: pt.x, apexY: pt.y, parentVx: pt.vx, parentVy: 0,
            numProjectiles: weapon.warheads, options: weapon,
            wind: 0, gravity: GRAVITY, canvasWidth: W, canvasHeight: H, terrainGroundAt: groundAt,
          }).map(({ trail, landed }) => ({ pts: trail, landed, idx: 0, exploded: false }));
        } else if (weapon.warheads && !weapon.flight && trailIdx > 3) {
          const prev = trailPts[trailIdx - 1];
          const curr = trailPts[trailIdx];
          const pastApex = prev && curr && prev.y < curr.y;
          if (pastApex && mirvTrails.length === 0) {
            mirvSplitDone = true;
            mirvSplitIdx  = trailIdx;
            const nWarheads = Math.min(weapon.warheads || 3, 5);
            const baseSpread = W * 0.08;
            for (let w = 0; w < nWarheads; w++) {
              const targetX = defX - baseSpread * (nWarheads - 1) / 2 + w * baseSpread + (Math.random() * 20 - 10);
              const sx = curr.x, sy = curr.y;
              const groundY = terrainStrip[Math.round(Math.max(0, Math.min(W-1, targetX)))] || BASE_GROUND_Y;
              const dx = targetX - sx, dy = groundY - sy;
              const steps = Math.max(30, Math.abs(dx) + Math.abs(dy));
              const splitPts = [];
              for (let s = 0; s <= steps; s++) {
                const t = s / steps;
                splitPts.push({ x: sx + dx * t, y: sy + dy * t - Math.sin(t * Math.PI) * 40 });
              }
              mirvTrails.push({ pts: splitPts, idx: 0, exploded: false, x: 0, y: 0, age: 0 });
            }
          }
        }

        // Mine Field: split at apex into bomblets that land as mines (#296)
        if (weapon.mineField && trailIdx > 3) {
          const prev = trailPts[trailIdx - 1];
          const curr = trailPts[trailIdx];
          const pastApex = prev && curr && prev.y < curr.y;
          if (pastApex && mineBomblets.length === 0) {
            mineFieldSplitDone = true;
            mirvSplitIdx = trailIdx;
            const nMines   = weapon.mineCount || 3;
            const spread   = W * 0.18;
            const sx = curr.x, sy = curr.y;
            for (let m = 0; m < nMines; m++) {
              const targetX = defX + (m - (nMines - 1) / 2) * (spread / Math.max(nMines - 1, 1));
              const groundY = terrainStrip[Math.round(Math.max(0, Math.min(W-1, targetX)))] || BASE_GROUND_Y;
              const dx = targetX - sx, dy = groundY - sy;
              const steps = Math.max(30, Math.abs(dx) + Math.abs(dy));
              const pts = [];
              for (let s = 0; s <= steps; s++) {
                const t = s / steps;
                pts.push({ x: sx + dx * t, y: sy + dy * t - Math.sin(t * Math.PI) * 35 });
              }
              mineBomblets.push({ pts, idx: 0, landed: false, x: 0, y: 0 });
            }
          }
        }

        // Dirty Dan: split at apex into dirt bomb bomblets (#328)
        if (weapon.dirtyDan && !weapon.warheads && trailIdx > 3) {
          const prev = trailPts[trailIdx - 1];
          const curr = trailPts[trailIdx];
          const pastApex = prev && curr && prev.y < curr.y;
          if (pastApex && dirtyBomblets.length === 0) {
            dirtyDanSplitDone = true;
            mirvSplitIdx = trailIdx;
            const nBombs = Math.min(weapon.dirtBombCount || 5, 7);
            const spread = W * 0.22;
            const sx = curr.x, sy = curr.y;
            for (let b = 0; b < nBombs; b++) {
              const targetX = (defX - spread / 2) + b * (spread / Math.max(nBombs - 1, 1)) + (Math.random() * 20 - 10);
              const groundY = terrainStrip[Math.round(Math.max(0, Math.min(W-1, targetX)))] || BASE_GROUND_Y;
              const dx = targetX - sx, dy = groundY - sy;
              const steps = Math.max(30, Math.abs(dx) + Math.abs(dy));
              const pts = [];
              for (let s = 0; s <= steps; s++) {
                const t = s / steps;
                pts.push({ x: sx + dx * t, y: sy + dy * t - Math.sin(t * Math.PI) * 32 });
              }
              dirtyBomblets.push({ pts, idx: 0, landed: false, x: 0, y: 0 });
            }
          }
        }

        // Normal weapon: explode when trail ends
        if (trailIdx >= trailPts.length - 1 && (!weapon.warheads || (weapon.flight && !mirvSplitDone)) &&
            !weapon.mineField && !weapon.dirtyDan) {
          explosionX   = pt ? pt.x : defX;
          explosionY   = pt ? pt.y : (terrainStrip[defX] || BASE_GROUND_Y);
          explosionAge = 0;
          effectStart = performance.now();
          if (weapon.gopher) {
            burrow = burrowEffect(weapon, pt, W / Physics.FIELD_WIDTH_M / burrowScale);
            // The preview advances three 100 ms samples per frame.
            burrow.duration /= TRAIL_SPEED * 0.1 * 60;
          }
          if (weapon.roller) {
            rollerTick = createRoller({ weapon, impact:pt, canvasWidth:W, canvasHeight:H,
              gravity:GRAVITY, wind:0, groundAt });
            shotPhase = 'rolling';
          } else if (weapon.damage) {
            const hitDist = Math.abs(explosionX - defX);
            if (hitDist < explosionRadius) {
              defHp = Math.max(0, defHp - Math.round(weapon.damage * (1 - hitDist / explosionRadius)));
            }
          }
          if (!weapon.roller) shotPhase = 'exploding';
        }

      // ── MIRV sub-warheads ──────────────────────────────────────────────
      } else if (mirvSplitDone) {
        // Draw main trail only up to split point (fixes superacceleration #296)
        drawTrailSoFar(mirvSplitIdx);

        let allExploded = true;
        mirvTrails.forEach(mt => {
          if (!mt.exploded) {
            mt.idx = Math.min(mt.idx + TRAIL_SPEED, mt.pts.length - 1);
            const p = mt.pts[mt.idx];
            ctx.fillStyle = '#ff8844';
            ctx.beginPath();
            ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
            ctx.fill();
            if (mt.idx >= mt.pts.length - 1) {
              mt.exploded = true;
              if (mt.landed === false) { mt.age = 21; return; }
              mt.x = p.x; mt.y = p.y; mt.age = 0;
              const dist = Math.abs(p.x - defX);
              if (dist < explosionRadius * 1.5) {
                defHp = Math.max(0, defHp - Math.round((weapon.damage || 40) * 0.7 * (1 - dist / (explosionRadius * 1.5))));
              }
            } else {
              allExploded = false;
            }
          }
        });
        mirvTrails.forEach(mt => {
          if (mt.exploded && mt.age !== undefined) {
            mt.age++;
            if (mt.age < 20) {
              const r = explosionRadius * 0.6 * (mt.age / 20);
              const a = 1 - mt.age / 20;
              ctx.strokeStyle = `rgba(255,160,50,${a})`;
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.arc(mt.x, mt.y, r, 0, Math.PI * 2);
              ctx.stroke();
            }
          }
        });
        if (allExploded && mirvTrails.every(mt => mt.age > 20)) {
          shotPhase = 'pausing';
          _raf = null;
          _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 2000);
          return;
        }

      // ── Mine Field bomblets ────────────────────────────────────────────
      } else if (mineFieldSplitDone) {
        drawTrailSoFar(mirvSplitIdx);

        let allLanded = true;
        mineBomblets.forEach(mb => {
          if (!mb.landed) {
            mb.idx = Math.min(mb.idx + TRAIL_SPEED, mb.pts.length - 1);
            const p = mb.pts[mb.idx];
            ctx.fillStyle = '#ffcc44';
            ctx.beginPath();
            ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
            ctx.fill();
            if (mb.idx >= mb.pts.length - 1) {
              mb.landed = true;
              mb.x = p.x;
              mb.y = p.y;
              demoMines.push({ x: mb.x });
            } else {
              allLanded = false;
            }
          }
        });

        if (allLanded) {
          // Show mines for a moment, then reset
          shotPhase = 'pausing';
          _raf = null;
          _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 2500);
          return;
        }

      // ── Dirty Dan bomblets (#328) ─────────────────────────────────────
      } else if (dirtyDanSplitDone) {
        drawTrailSoFar(mirvSplitIdx);

        let allDirtyLanded = true;
        dirtyBomblets.forEach(db => {
          if (!db.landed) {
            db.idx = Math.min(db.idx + TRAIL_SPEED, db.pts.length - 1);
            const p = db.pts[db.idx];
            ctx.fillStyle = '#c8a060';
            ctx.beginPath();
            ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
            ctx.fill();
            if (db.idx >= db.pts.length - 1) {
              db.landed = true;
              db.x = p.x;
              db.y = p.y;
              // Spawn a small fill dome at landing position
              fillDomes.push({
                x: db.x,
                maxR: Math.min((weapon.dirtBombRadius || 20) * (W / 1400) * 0.7, 18),
                r: 0, age: 0, delay: 0,
              });
            } else {
              allDirtyLanded = false;
            }
          }
        });

        if (allDirtyLanded && fillDomes.length > 0) {
          // Transition to filling phase to show the domes growing
          shotPhase = 'filling';
        } else if (allDirtyLanded) {
          shotPhase = 'pausing';
          _raf = null;
          _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 2500);
          return;
        }
      }

    // ── Exploding ─────────────────────────────────────────────────────────
    } else if (shotPhase === 'exploding') {
      drawTrailSoFar(trailPts.length);
      const elapsed = (performance.now() - effectStart) / 1000;
      if (burrow) drawAt(ctx, burrow, elapsed, explosionX, explosionY, burrowScale);
      else if (earth) drawAt(ctx, earth, elapsed, explosionX, explosionY, craterR / earth.radius);
      else drawExplosion(explosionAge);
      explosionAge++;

      const effect = burrow ?? earth;
      const explodeDone = effect ? elapsed >= effect.duration : explosionAge > 22;
      if (explodeDone) {
        if (burrow) {
          carveBurrow(explosionX, explosionY, burrow, burrowScale, terrainStrip, H - 2);
          drawTerrain();
        }
        if (weapon.napalm || weapon.mudFlow) {
          spawnFlow(explosionX);
          shotPhase = 'flowing';
        } else if (weapon.fill) {
          spawnFillDomes(explosionX);
          shotPhase = 'filling';
        } else if (weapon.digger) {
          // Transition to terrain-carving phase (#297)
          craterX   = explosionX;
          craterAge = 0;
          shotPhase = 'digging';
        } else if (weapon.betty) {
          // Begin bounce chain (#299): first arc from impact toward defX
          const stepX = (defX - bettyAimX) / BETTY_BOUNCES;
          const startX = explosionX;
          const startY = terrainStrip[Math.round(Math.max(0, Math.min(W-1, startX)))] || BASE_GROUND_Y;
          const endX   = startX + stepX;
          const endY   = terrainStrip[Math.round(Math.max(0, Math.min(W-1, endX)))] || BASE_GROUND_Y;
          bettyArcPts   = computeArc(startX, startY, endX, endY, 28);
          bettyArcIdx   = 0;
          bettyBounceNum = 1;
          bettyExplodeAge = -1;
          shotPhase = 'betty-bouncing';
        } else if (weapon.sweep) {
          // Mine sweeper sweep at impact point (#303)
          mineSweepX    = explosionX;
          mineSweepY    = explosionY;
          mineSweepRadius = 0;
          shotPhase = 'sweeping-mine';
        } else {
          shotPhase = 'pausing';
          _raf = null;
          _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 2200);
          return;
        }
      }

    // ── Flowing (napalm/mud) ───────────────────────────────────────────────
    } else if (shotPhase === 'flowing') {
      drawTrailSoFar(trailPts.length);
      if (flowCells.length === 0) {
        shotPhase = 'pausing';
        _raf = null;
        _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 1800);
        return;
      }

    // ── Filling (dirt domes) ───────────────────────────────────────────────
    } else if (shotPhase === 'filling') {
      drawTrailSoFar(trailPts.length);
      const allDone = fillDomes.every(d => d.r >= d.maxR);
      if (allDone) {
        shotPhase = 'pausing';
        _raf = null;
        _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 2000);
        return;
      }

    // ── Rolling (#298) ────────────────────────────────────────────────────
    } else if (shotPhase === 'rolling') {
      for (let i = 0; i < TRAIL_SPEED * 12; i++) {
        const ball = rollerTick();
        if (ball.stopped || Math.hypot(ball.x - defX, ball.y - groundAt(defX)) < 8) {
          explosionX = ball.x;
          explosionY = ball.y;
          explosionAge = 0;
          const hitDist = Math.abs(explosionX - defX);
          if (hitDist < explosionRadius) {
            defHp = Math.max(0, defHp - Math.round(weapon.damage * (1 - hitDist / explosionRadius)));
          }
          shotPhase = 'exploding';
          break;
        }
        if (i === TRAIL_SPEED * 12 - 1) {
          ctx.fillStyle = '#ffe080';
          ctx.strokeStyle = '#cc8800';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(ball.x, ball.y - 5, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

    // ── Digging / crater (#297) ───────────────────────────────────────────
    } else if (shotPhase === 'digging') {
      craterAge++;
      const prog = Math.min(1, craterAge / CRATER_MAX_AGE);

      // Deepen terrain strip in a crater shape
      const cx = Math.round(craterX);
      const depth = craterR * prog;
      for (let dx = -Math.round(craterR); dx <= Math.round(craterR); dx++) {
        const xi = Math.max(0, Math.min(W - 1, cx + dx));
        const dist = Math.abs(dx);
        if (dist > craterR) continue;
        const dip = depth * Math.sqrt(1 - (dist / craterR) ** 2);
        terrainStrip[xi] = Math.round(terrainBase[xi] + dip);
      }

      // Draw glowing rim
      const glow = Math.max(0, 1 - prog);
      ctx.save();
      ctx.globalAlpha = glow * 0.7;
      ctx.strokeStyle = '#ff8844';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(craterX, terrainStrip[cx], craterR * prog, Math.PI, 0);
      ctx.stroke();
      ctx.restore();

      const elapsed = (performance.now() - effectStart) / 1000;
      drawAt(ctx, earth, elapsed, explosionX, explosionY, craterR / earth.radius);
      if (craterAge >= CRATER_MAX_AGE && elapsed >= endTime(earth)) {
        shotPhase = 'pausing';
        _raf = null;
        _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 2500);
        return;
      }

    // ── Betty bounce chain (#299) ─────────────────────────────────────────
    } else if (shotPhase === 'betty-bouncing') {
      const stepX = (defX - bettyAimX) / BETTY_BOUNCES;

      if (bettyExplodeAge < 0) {
        // Flying arc
        bettyArcIdx = Math.min(bettyArcIdx + TRAIL_SPEED, bettyArcPts.length - 1);
        const p = bettyArcPts[bettyArcIdx];
        if (p) {
          ctx.fillStyle = '#ffaa44';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        if (bettyArcIdx >= bettyArcPts.length - 1 && p) {
          bettyExplodeX   = p.x;
          bettyExplodeY   = p.y;
          bettyExplodeAge = 0;
          const hitDist = Math.abs(p.x - defX);
          if (hitDist < bettySmallRadius * 2) {
            defHp = Math.max(0, defHp - Math.round((weapon.damage || 45) * 0.5));
          }
        }
      } else {
        // Explosion ring at current bounce landing
        bettyExplodeAge++;
        const maxAge = 20;
        if (bettyExplodeAge <= maxAge) {
          const r = bettySmallRadius * (bettyExplodeAge / maxAge);
          const a = 1 - bettyExplodeAge / maxAge;
          ctx.strokeStyle = `rgba(255,160,50,${a})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(bettyExplodeX, bettyExplodeY, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (bettyExplodeAge > maxAge) {
          if (bettyBounceNum < BETTY_BOUNCES) {
            const prevX = bettyExplodeX;
            const prevY = terrainStrip[Math.round(Math.max(0, Math.min(W-1, prevX)))] || BASE_GROUND_Y;
            const nextX = prevX + stepX;
            const nextY = terrainStrip[Math.round(Math.max(0, Math.min(W-1, nextX)))] || BASE_GROUND_Y;
            const ht    = 28 - bettyBounceNum * 6;
            bettyArcPts  = computeArc(prevX, prevY, nextX, nextY, Math.max(ht, 10));
            bettyArcIdx  = 0;
            bettyExplodeAge = -1;
            bettyBounceNum++;
          } else {
            shotPhase = 'pausing';
            _raf = null;
            _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 2000);
            return;
          }
        }
      }

    // ── Mine sweeper sweep at impact (#303, #329) ────────────────────────
    } else if (shotPhase === 'sweeping-mine') {
      mineSweepRadius += mineSweepMaxR / 30;
      // Remove mines that the sweep radius has reached (#329)
      demoMines = demoMines.filter(m => {
        const mx = m.x, my = terrainStrip[Math.round(Math.max(0, Math.min(W-1, m.x)))] - 4;
        return Math.hypot(mx - mineSweepX, my - mineSweepY) > mineSweepRadius;
      });
      const prog = mineSweepRadius / mineSweepMaxR;
      if (prog <= 1) {
        ctx.save();
        ctx.globalAlpha = Math.max(0.1, 1 - prog);
        ctx.strokeStyle = '#44ccff';
        ctx.lineWidth   = 2.5;
        ctx.beginPath();
        ctx.arc(mineSweepX, mineSweepY, mineSweepRadius, 0, Math.PI * 2);
        ctx.stroke();
        // Inner fill glow
        ctx.globalAlpha = (1 - prog) * 0.12;
        ctx.fillStyle = '#44ccff';
        ctx.beginPath();
        ctx.arc(mineSweepX, mineSweepY, mineSweepRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (mineSweepRadius >= mineSweepMaxR) {
        shotPhase = 'pausing';
        _raf = null;
        _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 2200);
        return;
      }
    }

    drawHUD();
    _raf = requestAnimationFrame(tick);
  }
}
