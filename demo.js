// Scorched Again — weapon demo mini-battlefield
//
// Renders a self-contained animated mini-battlefield on a provided <canvas>
// element that demonstrates how a weapon behaves. No dependency on the main
// game state (G) — all state is local.

import * as Physics from './physics.js';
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
  const GROUND_Y = Math.round(H * 0.78);  // flat terrain at this y
  const TANK_H   = 10;
  const TANK_W   = 18;

  // Attacker on left, defender on right
  const atkX = Math.round(W * 0.14);
  const defX = Math.round(W * 0.80);
  const tankY = GROUND_Y - TANK_H;

  // ── Terrain simulation ────────────────────────────────────────────────────
  // Flat terrain — groundAt returns GROUND_Y everywhere.
  function groundAt(px) { return GROUND_Y; }

  // ── Scoring power for a given angle (in degrees, 0=right, 90=up) ─────────
  // Uses binary search: find power so the simulated shot lands near defX.
  function findPower(angleDeg) {
    let lo = 1, hi = 100;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      const landX = shotLandX(angleDeg, mid);
      if (landX === null) return null;
      if (landX < defX) lo = mid; else hi = mid;
    }
    const p = (lo + hi) / 2;
    // Validate — must land within ±25px of target
    const lx = shotLandX(angleDeg, p);
    if (lx === null || Math.abs(lx - defX) > 25) return null;
    return Math.round(p);
  }

  // Simulate a shot and return the x-coordinate of terrain impact.
  function shotLandX(angleDeg, power) {
    let landX = null;
    Physics.simulate({
      x: atkX, y: tankY,
      angleDeg, power,
      wind: 0, gravity: GRAVITY,
      canvasWidth: W, canvasHeight: H,
      onStep(px, py) {
        if (py >= GROUND_Y) { landX = px; return false; }
        if (px > W + 60 || px < -60) { return false; }
      },
    });
    return landX;
  }

  // ── State per shot ────────────────────────────────────────────────────────
  const info = WeaponInfo.getInfo(weaponId);
  const baseAngle = (info?.demoAngle) || 45;
  // Pull demoAngle from weapon-info if available; fall back to 45
  let currentAngle = baseAngle;
  let currentPower = findPower(currentAngle) || 50;
  let shotPhase = 'waiting';  // 'waiting' | 'flying' | 'exploding' | 'pausing'

  // Trail of shot positions for rendering
  let trail = [];
  let shotPos = null;
  let explosionAge = 0;
  let explosionX = 0, explosionY = 0;
  let explosionRadius = weapon.radius ? Math.min(weapon.radius * (W / 1400), 40) : 20;

  // Tank HP states for demo
  let defHp = 100;
  let atkHp = 100;

  // Mine state for mine-field demo
  let demoMines = [];

  // Pre-compute full trail for the initial shot
  function computeTrail(angleDeg, power) {
    const pts = [];
    Physics.simulate({
      x: atkX, y: tankY,
      angleDeg, power,
      wind: 0, gravity: GRAVITY,
      canvasWidth: W, canvasHeight: H,
      onStep(px, py) {
        pts.push({ x: px, y: py });
        if (py >= GROUND_Y) return false;
        if (px > W + 40 || px < -40) return false;
      },
    });
    return pts;
  }

  let trailPts = computeTrail(currentAngle, currentPower);
  let trailIdx = 0;
  const TRAIL_SPEED = 3; // points per frame

  // ── Rendering helpers ─────────────────────────────────────────────────────

  function drawBackground() {
    // Dark sky gradient
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#1a2440');
    grad.addColorStop(1, '#2a3a60');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  function drawTerrain() {
    ctx.fillStyle = '#5a4a3a';
    ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
    // Surface line
    ctx.strokeStyle = '#8a7a6a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    ctx.lineTo(W, GROUND_Y);
    ctx.stroke();
  }

  function drawTank(x, hp, isAttacker) {
    if (hp <= 0) return;
    const col = isAttacker ? '#4a9f4a' : '#c05050';
    const y = tankY;

    // Tank body
    ctx.fillStyle = col;
    ctx.fillRect(x - TANK_W / 2, y, TANK_W, TANK_H);

    // Gun barrel — attacker points right at currentAngle, defender faces left
    // Physics angles: 0=right, 90=up, 180=left. Canvas Y is inverted (up = -Y).
    const rad = currentAngle * Math.PI / 180;
    const bx = isAttacker ? Math.cos(rad) : -Math.cos(rad);
    const by = -Math.sin(rad);  // canvas Y inverted
    const barrelLen = 14;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y + 4);
    ctx.lineTo(x + bx * barrelLen, y + 4 + by * barrelLen);
    ctx.stroke();

    // HP label
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(hp + ' HP', x, y - 4);
  }

  function drawTrailSoFar(upToIdx) {
    if (trailPts.length === 0) return;
    ctx.strokeStyle = 'rgba(255, 200, 100, 0.6)';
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
    ctx.fillStyle = '#ffe080';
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
    // Inner flash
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
      ctx.fillStyle = '#ff4';
      ctx.beginPath();
      ctx.arc(m.x, GROUND_Y - 4, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#a80';
      ctx.lineWidth = 1;
      ctx.stroke();
    });
  }

  // ── Fire and loop logic ───────────────────────────────────────────────────

  function resetShot() {
    // Pick a new angle with ±15° offset from base, re-solve power
    const offset = (Math.random() * 30 - 15);
    let tryAngle = baseAngle + offset;
    tryAngle = Math.max(20, Math.min(80, tryAngle));
    const p = findPower(tryAngle);
    if (p !== null) {
      currentAngle = tryAngle;
      currentPower = p;
    } else {
      currentAngle = baseAngle;
      currentPower = findPower(baseAngle) || 50;
    }

    trailPts = computeTrail(currentAngle, currentPower);
    trailIdx  = 0;
    explosionAge = 0;
    shotPhase = 'flying';

    // Reset mine-field: scatter new mines around defX
    if (weapon.mineField) {
      demoMines = [];
      const count = weapon.mineCount || 3;
      const spread = W * 0.18;
      for (let i = 0; i < count; i++) {
        demoMines.push({ x: defX + (Math.random() - 0.5) * spread });
      }
    }
  }

  // Start first shot after a brief initial delay
  _timer = setTimeout(() => {
    _timer = null;

    // Set up initial mines if needed
    if (weapon.mineField) {
      demoMines = [];
      const count = weapon.mineCount || 3;
      const spread = W * 0.18;
      for (let i = 0; i < count; i++) {
        demoMines.push({ x: defX + (Math.random() - 0.5) * spread });
      }
    }

    shotPhase = 'flying';
    tick();
  }, 400);

  // ── Main animation tick ───────────────────────────────────────────────────
  function tick() {
    ctx.clearRect(0, 0, W, H);
    drawBackground();
    drawTerrain();
    drawMines();
    drawTank(atkX, atkHp, true);
    drawTank(defX, defHp, false);

    if (shotPhase === 'flying') {
      trailIdx = Math.min(trailIdx + TRAIL_SPEED, trailPts.length - 1);
      drawTrailSoFar(trailIdx);
      const pt = trailPts[trailIdx];
      drawShot(pt);

      if (trailIdx >= trailPts.length - 1) {
        // Impact
        explosionX = pt ? pt.x : defX;
        explosionY = pt ? pt.y : GROUND_Y;
        explosionAge = 0;

        // Deal demo damage to defender if close enough
        const hitDist = Math.abs(explosionX - defX);
        if (hitDist < explosionRadius) {
          const dmgFraction = 1 - hitDist / explosionRadius;
          const rawDmg = weapon.damage ? Math.round(weapon.damage * dmgFraction) : 0;
          defHp = Math.max(0, defHp - rawDmg);
        }
        shotPhase = 'exploding';
      }
    } else if (shotPhase === 'exploding') {
      drawTrailSoFar(trailPts.length);
      drawExplosion(explosionAge);
      explosionAge++;
      if (explosionAge > 30) {
        shotPhase = 'pausing';
        defHp = 100;
        drawHUD();
        _raf = null;
        _timer = setTimeout(() => {
          _timer = null;
          resetShot();
          tick();
        }, 2500);
        return;
      }
    }

    drawHUD();
    _raf = requestAnimationFrame(tick);
  }
}
