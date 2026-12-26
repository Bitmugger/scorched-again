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
  const BASE_GROUND_Y = Math.round(H * 0.78);  // flat terrain reference
  const TANK_H   = 10;
  const TANK_W   = 18;

  // Attacker on left, defender on right
  const atkX = Math.round(W * 0.14);
  const defX = Math.round(W * 0.80);

  // ── Terrain: shaped per weapon type ──────────────────────────────────────
  // For napalm/mud: slope downward from impact zone toward defender so the
  // liquid visibly flows downhill.  For everything else: flat.
  const impactX = defX; // approximate — refined below once power is known

  function groundAt(px) {
    if (weapon.napalm || weapon.mudFlow) {
      // Flat left of attacker; gentle slope from mid-canvas down to right edge
      const slopeStart = W * 0.42;
      if (px <= slopeStart) return BASE_GROUND_Y - 24;
      const t = (px - slopeStart) / (W - slopeStart);
      return (BASE_GROUND_Y - 24) + t * 28;  // slopes 28px lower at right
    }
    return BASE_GROUND_Y;
  }

  const tankY_atk = groundAt(atkX) - TANK_H;
  const tankY_def = groundAt(defX) - TANK_H;

  // Build pixel-height terrain strip for napalm/mud drawing
  function buildTerrainStrip() {
    const strip = new Int32Array(W);
    for (let x = 0; x < W; x++) strip[x] = Math.round(groundAt(x));
    return strip;
  }
  const terrainStrip = buildTerrainStrip();

  // ── Scoring power for a given angle (in degrees, 0=right, 90=up) ─────────
  function findPower(angleDeg) {
    let lo = 1, hi = 100;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      const landX = shotLandX(angleDeg, mid);
      if (landX === null) return null;
      if (landX < defX) lo = mid; else hi = mid;
    }
    const p = (lo + hi) / 2;
    const lx = shotLandX(angleDeg, p);
    if (lx === null || Math.abs(lx - defX) > 25) return null;
    return Math.round(p);
  }

  function shotLandX(angleDeg, power) {
    let landX = null;
    Physics.simulate({
      x: atkX, y: tankY_atk,
      angleDeg, power,
      wind: 0, gravity: GRAVITY,
      canvasWidth: W, canvasHeight: H,
      onStep(px, py) {
        if (py >= groundAt(px)) { landX = px; return false; }
        if (px > W + 60 || px < -60) return false;
      },
    });
    return landX;
  }

  // ── State per shot ────────────────────────────────────────────────────────
  const info = WeaponInfo.getInfo(weaponId);
  const baseAngle = (info?.demoAngle) || 45;
  let currentAngle = baseAngle;
  let currentPower = findPower(currentAngle) || 50;
  // 'waiting' | 'flying' | 'exploding' | 'flowing' | 'filling' | 'pausing'
  let shotPhase = 'waiting';

  let trailPts = [];
  let trailIdx = 0;
  const TRAIL_SPEED = 3;

  let explosionAge = 0;
  let explosionX = 0, explosionY = 0;
  let explosionRadius = weapon.radius ? Math.min(weapon.radius * (W / 1400), 40) : 20;

  let defHp = 100;
  let atkHp = 100;

  // Mine state
  let demoMines = [];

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
      wind: 0, gravity: GRAVITY,
      canvasWidth: W, canvasHeight: H,
      onStep(px, py) {
        pts.push({ x: px, y: py });
        if (py >= groundAt(px)) return false;
        if (px > W + 40 || px < -40) return false;
      },
    });
    return pts;
  }

  trailPts = computeTrail(currentAngle, currentPower);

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
      ctx.arc(m.x, terrainStrip[Math.round(m.x)] - 4, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#a80';
      ctx.lineWidth = 1;
      ctx.stroke();
    });
  }

  // ── Napalm / mud flow ─────────────────────────────────────────────────────
  // Spawns cells that flow downhill from the impact point.
  function spawnFlow(startX) {
    flowCells = [];
    const isMud = weapon.mudFlow;
    // Spawn cells outward in both directions, more to the right (downhill on slope)
    for (let i = 0; i < 48; i++) {
      const dir = i < 36 ? 1 : -1;  // 36 flow right, 12 flow left
      const delay = Math.floor(i * 1.2);
      flowCells.push({ x: startX, dir, delay, age: -delay, isMud });
    }
  }

  function tickFlow() {
    flowCells.forEach(c => {
      c.age++;
      if (c.age < 0) return;  // still delayed
      // Flow 2px per frame along the terrain surface
      c.x += c.dir * 2;
      c.x = Math.max(0, Math.min(W - 1, c.x));
      // Deal damage to defender when a cell passes over it
      if (Math.abs(c.x - defX) < 6 && c.age > 0 && c.age < 3) {
        defHp = Math.max(0, defHp - 4);
      }
    });
    // Remove expired cells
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
      // Bright top edge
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
      ctx.ellipse(d.x, groundY, d.r, d.r * 0.5, 0, Math.PI, 0); // upper half dome
      ctx.fill();
      ctx.strokeStyle = `rgba(140, 110, 75, ${alpha})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    });
  }

  // ── Fire and loop logic ───────────────────────────────────────────────────

  function resetShot() {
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

    trailPts = computeTrail(currentAngle, currentPower);
    trailIdx  = 0;
    explosionAge = 0;
    flowCells = [];
    fillDomes = [];
    shotPhase = 'flying';

    if (weapon.mineField) {
      demoMines = [];
      const count = weapon.mineCount || 3;
      const spread = W * 0.18;
      for (let i = 0; i < count; i++) {
        demoMines.push({ x: defX + (Math.random() - 0.5) * spread });
      }
    }
    defHp = 100;
  }

  // Initial mine setup
  if (weapon.mineField) {
    const count = weapon.mineCount || 3;
    const spread = W * 0.18;
    for (let i = 0; i < count; i++) {
      demoMines.push({ x: defX + (Math.random() - 0.5) * spread });
    }
  }

  _timer = setTimeout(() => {
    _timer = null;
    shotPhase = 'flying';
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

    if (shotPhase === 'flying') {
      trailIdx = Math.min(trailIdx + TRAIL_SPEED, trailPts.length - 1);
      drawTrailSoFar(trailIdx);
      const pt = trailPts[trailIdx];
      drawShot(pt);

      if (trailIdx >= trailPts.length - 1) {
        explosionX = pt ? pt.x : defX;
        explosionY = pt ? pt.y : (terrainStrip[defX] || BASE_GROUND_Y);
        explosionAge = 0;

        // Deal direct damage
        if (weapon.damage) {
          const hitDist = Math.abs(explosionX - defX);
          if (hitDist < explosionRadius) {
            defHp = Math.max(0, defHp - Math.round(weapon.damage * (1 - hitDist / explosionRadius)));
          }
        }
        shotPhase = 'exploding';
      }
    } else if (shotPhase === 'exploding') {
      drawTrailSoFar(trailPts.length);
      drawExplosion(explosionAge);
      explosionAge++;

      const explodeDone = explosionAge > 22;
      if (explodeDone) {
        // Transition to weapon-specific post-impact phase
        if (weapon.napalm || weapon.mudFlow) {
          spawnFlow(explosionX);
          shotPhase = 'flowing';
        } else if (weapon.fill || weapon.dirtyDan) {
          spawnFillDomes(explosionX);
          shotPhase = 'filling';
        } else {
          // No special post-impact — go straight to pause
          shotPhase = 'pausing';
          _raf = null;
          _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 2200);
          return;
        }
      }
    } else if (shotPhase === 'flowing') {
      drawTrailSoFar(trailPts.length);
      if (flowCells.length === 0) {
        // Flow finished
        shotPhase = 'pausing';
        _raf = null;
        _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 1800);
        return;
      }
    } else if (shotPhase === 'filling') {
      drawTrailSoFar(trailPts.length);
      const allDone = fillDomes.every(d => d.r >= d.maxR);
      if (allDone) {
        shotPhase = 'pausing';
        _raf = null;
        _timer = setTimeout(() => { _timer = null; resetShot(); tick(); }, 2000);
        return;
      }
    }

    drawHUD();
    _raf = requestAnimationFrame(tick);
  }
}
