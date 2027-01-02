// Scorched Again — renderer
// All draw/render functions. Imports G (mutable state), Terrain, Weapons, Physics.

import { G } from './state.js';
import { drawScenery } from './lab/scenery.mjs';
import { drawSmoke } from './lab/smoke.mjs';
import * as Terrain from './terrain.js';
import * as Weapons from './weapons.js';
import * as Physics from './physics.js';

function generateBackground() {
  const types = ['stars', 'sunny', 'stormy', 'pre-dawn'];
  const sel   = document.getElementById('opt-background');
  const pref  = sel ? sel.value : 'random';
  G.bgType = pref === 'random' ? types[Math.floor(Math.random() * types.length)] : pref;
  // Backward compat: 'cloudy' -> 'stormy'
  if (G.bgType === 'cloudy') G.bgType = 'stormy';

  // Randomise sun X position for sunny backgrounds (Y height stays constant)
  G.bgSunXFrac = 0.55 + Math.random() * 0.35; // anywhere from 55% to 90% across

  if (G.bgType === 'stars') {
    G.bgStars = Array.from({ length: 130 }, () => ({
      x: Math.random() * G.canvas.width,
      y: Math.random() * G.canvas.height * 0.75,
      r: 0.5 + Math.random() * 1.5,
      a: 0.4 + Math.random() * 0.6,
    }));
  } else {
    G.bgStars = [];
  }

  // Generate clouds based on cloudDensity setting (for all backgrounds)
  const cloudCounts = { light: [2, 4], medium: [5, 9], heavy: [10, 16], off: [0, 0] };
  const [minC, maxC] = cloudCounts[G.cloudDensity] || [2, 4];
  const numClouds = minC + Math.floor(Math.random() * (maxC - minC + 1));

  if (numClouds > 0 && G.cloudDensity !== 'off') {
    G.bgClouds = Array.from({ length: numClouds }, () => {
      const x    = Math.random() * G.canvas.width;
      const y    = G.canvas.height * (0.04 + Math.random() * 0.18);
      const base = 28 + Math.random() * 42;   // base puff radius
      const n    = 3 + Math.floor(Math.random() * 3); // body puffs
      const puffs = [];

      // Tag clouds for rendering style (determined before puff generation)
      const isStormy = G.bgType === 'stormy';
      const isNight  = G.bgType === 'stars';

      // Single lit value per cloud — all puffs within a cloud share this brightness
      const lit = isStormy ? 0.60 + Math.random() * 0.30
                : isNight  ? 0.40 + Math.random() * 0.30
                :            0.85 + Math.random() * 0.15;

      // Body row — overlapping circles spread horizontally
      for (let i = 0; i < n; i++) {
        const spread = (i - (n - 1) / 2) * base * 1.1;
        puffs.push({
          dx:  spread + (Math.random() - 0.5) * base * 0.3,
          dy:  (Math.random() - 0.5) * base * 0.25,
          r:   base * (0.75 + Math.random() * 0.5),
        });
      }

      // Cap puffs — smaller, sit above the body centre
      const caps = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < caps; i++) {
        const spread = (i - (caps - 1) / 2) * base * 0.75;
        puffs.push({
          dx:  spread + (Math.random() - 0.5) * base * 0.2,
          dy:  -(base * (0.55 + Math.random() * 0.4)),
          r:   base * (0.45 + Math.random() * 0.35),
        });
      }

      // Underside wisps
      const wisps = Math.floor(Math.random() * 3);
      for (let i = 0; i < wisps; i++) {
        puffs.push({
          dx:  (Math.random() - 0.5) * base * n * 0.7,
          dy:  base * (0.35 + Math.random() * 0.3),
          r:   base * (0.25 + Math.random() * 0.2),
        });
      }

      const baseAlpha = isStormy ? 0.70 + Math.random() * 0.20
                      : isNight  ? 0.40 + Math.random() * 0.20
                      :            0.82 + Math.random() * 0.14;
      const maxR = puffs.reduce((m, p) => Math.max(m, Math.abs(p.dx) + p.r), 0);
      return { x, y, puffs, alpha: baseAlpha, lit, maxR, stormy: isStormy, night: isNight };
    });
  } else {
    G.bgClouds = [];
  }
}

// ── Static background clouds (#407) ─────────────────────────────────────────
// 6 large, fixed clouds for stormy (cloudy) sky — generated once per battle,
// positioned partially off the top edge, drawn behind wind-driven clouds.
function generateStaticBgClouds(canvas) {
  const count    = 6;
  const slotW    = canvas.width / count;
  const jitter   = slotW * 0.06;
  const clouds   = [];

  for (let i = 0; i < count; i++) {
    const r  = (canvas.width * 0.12 / 2) + Math.random() * (canvas.width * 0.20 / 2 - canvas.width * 0.12 / 2);
    const cx = slotW * (i + 0.5) + (Math.random() * 2 - 1) * jitter;
    const cy = -(r * 0.3 + Math.random() * (r * 0.5 - r * 0.3));
    const numPuffs = 5 + Math.floor(Math.random() * 5); // 5–9 puffs
    const puffs = [];

    // Body row
    const bodyCount = 3 + Math.floor(Math.random() * 3);
    for (let j = 0; j < bodyCount; j++) {
      const spread = (j - (bodyCount - 1) / 2) * r * 1.1;
      puffs.push({
        dx: spread + (Math.random() - 0.5) * r * 0.3,
        dy: (Math.random() - 0.5) * r * 0.25,
        r:  r * (0.75 + Math.random() * 0.5),
      });
    }

    // Fill up to numPuffs with cap puffs
    const remaining = numPuffs - bodyCount;
    for (let j = 0; j < remaining; j++) {
      const spread = (j - (remaining - 1) / 2) * r * 0.75;
      puffs.push({
        dx: spread + (Math.random() - 0.5) * r * 0.2,
        dy: -(r * (0.55 + Math.random() * 0.4)),
        r:  r * (0.45 + Math.random() * 0.35),
      });
    }

    const alpha = 0.60 + Math.random() * 0.10;
    clouds.push({ cx, cy, puffs, r, alpha });
  }
  return clouds;
}

function drawStaticBgClouds(ctx, canvas, G) {
  if (G.bgType !== 'stormy') return;
  if (!G.staticBgClouds || !G.staticBgClouds.length) return;

  G.staticBgClouds.forEach(c => {
    ctx.globalAlpha = c.alpha;
    ctx.fillStyle   = 'rgba(190,200,210,1)';  // cool grey-blue to match stormy palette
    c.puffs.forEach(puff => {
      ctx.beginPath();
      ctx.arc(c.cx + puff.dx, c.cy + puff.dy, puff.r, 0, Math.PI * 2);
      ctx.fill();
    });
  });
  ctx.globalAlpha = 1;
}

function drawSkyGradient() {
  const sky = G.ctx.createLinearGradient(0, 0, 0, G.canvas.height);
  if (G.bgType === 'stars') {
    sky.addColorStop(0, '#0a0a1a');
    sky.addColorStop(1, '#1a1a3a');
  } else if (G.bgType === 'stormy') {
    sky.addColorStop(0,   '#2a3540');
    sky.addColorStop(0.45, '#85939e');
    sky.addColorStop(1,    '#adb6be');
  } else { // sunny
    sky.addColorStop(0,   '#1a4a90');
    sky.addColorStop(0.5, '#3a7ac0');
    sky.addColorStop(1,   '#70b0e0');
  }
  G.ctx.fillStyle = sky;
  G.ctx.fillRect(0, 0, G.canvas.width, G.canvas.height);
}

function drawSky() {
  if (G.bgType !== 'pre-dawn') drawSkyGradient();

  if (G.bgType === 'stars' && G.bgStars.length) {
    G.bgStars.forEach(s => {
      G.ctx.globalAlpha = s.a;
      G.ctx.fillStyle   = '#ffffff';
      G.ctx.beginPath();
      G.ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      G.ctx.fill();
    });
    G.ctx.globalAlpha = 1;
  }

  // Sun (sunny sky) — 200 px diameter, upper portion at randomised X position
  if (G.bgType === 'sunny') {
    const sx = G.canvas.width * (G.bgSunXFrac ?? 0.80);
    const sy = G.canvas.height * 0.14;
    const sr = 100;
    const sunGrad = G.ctx.createRadialGradient(sx, sy, sr * 0.3, sx, sy, sr);
    sunGrad.addColorStop(0,   'rgba(255,255,180,1)');
    sunGrad.addColorStop(0.5, 'rgba(255,220,80,0.9)');
    sunGrad.addColorStop(1,   'rgba(255,180,0,0)');
    G.ctx.beginPath();
    G.ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    G.ctx.fillStyle = sunGrad;
    G.ctx.fill();
  }

  // Crescent moon (starry night) — 120 px diameter, upper-right
  // Tilted 24° to reflect Earth's axial tilt (#269)
  // Uses an offscreen canvas so destination-out doesn't punch through the main scene (#460)
  if (G.bgType === 'stars') {
    const mx = G.canvas.width * 0.78;
    const my = G.canvas.height * 0.13;
    const mr = 60;
    const oc = mr * 2;                       // moon centre in offscreen canvas coords
    const offCanvas = document.createElement('canvas');
    offCanvas.width  = mr * 4;
    offCanvas.height = mr * 4;
    const offCtx = offCanvas.getContext('2d');
    offCtx.fillStyle = '#e8e0c0';
    offCtx.beginPath();
    offCtx.arc(oc, oc, mr, 0, Math.PI * 2);
    offCtx.fill();
    // Cut-out circle — 25% larger radius than before (mr*0.82 → mr*1.025)
    offCtx.globalCompositeOperation = 'destination-out';
    offCtx.beginPath();
    offCtx.arc(oc + mr * 0.55, oc - mr * 0.1, mr * 1.025, 0, Math.PI * 2);
    offCtx.fill();
    // Stamp the crescent onto the main canvas at the correct position and tilt
    G.ctx.save();
    G.ctx.translate(mx, my);
    G.ctx.rotate(-24 * Math.PI / 180);       // 24° counter-clockwise tilt
    G.ctx.drawImage(offCanvas, -oc, -oc);
    G.ctx.restore();
  }

  // Keep the Stormy ridgeline in front of the low cloud bank.
  if (G.bgType !== 'stormy') drawScenery(G.ctx, G.bgType);

  // Draw large static background clouds (stormy sky only, #407) — behind drifting clouds
  drawStaticBgClouds(G.ctx, G.canvas, G);

  // Draw clouds for all backgrounds
  if (G.bgClouds.length) {
    G.bgClouds.forEach(c => {
      G.ctx.globalAlpha = c.alpha;
      // Uniform colour per cloud — compute once from cloud-level lit value
      const L = c.stormy ? Math.round(c.lit * 110)
              : c.night  ? Math.round(c.lit * 90)
              :             Math.round(c.lit * 245);
      G.ctx.fillStyle = c.stormy
        ? `rgb(${L + 10},${L + 10},${L + 20})`
        : c.night
        ? `rgb(${L},${L},${Math.min(255, L + 15)})`
        : `rgb(${L},${L},${Math.min(255, L + 10)})`;
      c.puffs.forEach(puff => {
        G.ctx.beginPath();
        G.ctx.arc(c.x + puff.dx, c.y + puff.dy, puff.r, 0, Math.PI * 2);
        G.ctx.fill();
      });
    });
    G.ctx.globalAlpha = 1;
  }
  if (G.bgType === 'stormy') drawScenery(G.ctx, G.bgType);
}

function updateClouds() {
  if (G.paused || !G.bgClouds.length) return;
  const dx = G.wind * 0.25;
  G.bgClouds.forEach(c => {
    c.x += dx;
    if (c.x - c.maxR > G.canvas.width) c.x = -c.maxR;
    if (c.x + c.maxR < 0)             c.x = G.canvas.width + c.maxR;
  });
}

// Build a teardrop/onion envelope path centred at (cx, cy).
// The shape is wide at the equator (~0.4 * h from top), tapering to a pointed
// crown and flaring into a short skirt at the bottom.
//   h  = total envelope height
//   rMax = maximum half-width (at equator)
function _balloonEnvelopePath(ctx, cx, cy, h, rMax) {
  // key Y positions (relative to top of envelope)
  const top     = cy - h * 0.50;   // crown (apex)
  const eq      = cy - h * 0.08;   // equator (widest point, slightly above centre)
  const skirtT  = cy + h * 0.42;   // top of skirt flare
  const skirtB  = cy + h * 0.50;   // bottom of skirt (widest part of flare)

  ctx.beginPath();
  // Crown → right equator (right side, top half)
  ctx.moveTo(cx, top);
  ctx.bezierCurveTo(
    cx + rMax * 0.55, top,
    cx + rMax,        eq - h * 0.25,
    cx + rMax,        eq
  );
  // Right equator → right skirt top
  ctx.bezierCurveTo(
    cx + rMax,        eq + h * 0.22,
    cx + rMax * 0.70, skirtT,
    cx + rMax * 0.62, skirtT
  );
  // Right skirt flare
  ctx.bezierCurveTo(
    cx + rMax * 0.70, skirtT + (skirtB - skirtT) * 0.3,
    cx + rMax * 0.50, skirtB,
    cx,               skirtB
  );
  // Mirror left side
  ctx.bezierCurveTo(
    cx - rMax * 0.50, skirtB,
    cx - rMax * 0.70, skirtT + (skirtB - skirtT) * 0.3,
    cx - rMax * 0.62, skirtT
  );
  ctx.bezierCurveTo(
    cx - rMax * 0.70, skirtT,
    cx - rMax,        eq + h * 0.22,
    cx - rMax,        eq
  );
  ctx.bezierCurveTo(
    cx - rMax,        eq - h * 0.25,
    cx - rMax * 0.55, top,
    cx,               top
  );
  ctx.closePath();
}

function drawBalloon(b) {
  const bx = Math.round(b.x);
  const by = Math.round(b.y + Math.sin(b.bobPhase) * (b.bobAmp * 0.25));
  const ENV_H    = 62;   // total envelope height (px)
  const ENV_RMAX = 24;   // max half-width at equator

  // ── Wind lean / falling tilt ─────────────────────────────────────────
  const kmh = Physics.windKmh(G.wind);
  let lean = 0;
  if (kmh > 10 && kmh < 20) {
    lean = (kmh - 10) / 10 * 0.08 * (G.wind > 0 ? 1 : -1);
  } else if (kmh >= 20) {
    lean = (0.08 + (kmh - 20) / 80 * 0.12) * (G.wind > 0 ? 1 : -1);
  }
  const tilt = b.state === 'falling' ? Math.sin(Date.now() * 0.01) * 0.3 + 0.5 : lean;
  if (tilt !== 0) {
    G.ctx.save();
    G.ctx.translate(bx, by);
    G.ctx.rotate(tilt);
    G.ctx.translate(-bx, -by);
  }

  // ── Sprite-based rendering (when balloon has a spriteId) ────────────
  const sprite = b.spriteId ? BALLOON_SPRITES[b.spriteId] : null;
  if (sprite) {
    // Sprite is centred horizontally on bx; centred vertically on by.
    const originX = bx - Math.round(sprite.w / 2);
    const originY = by - Math.round(sprite.h / 2);
    for (const [col, row, rw, rh, colour] of sprite.rects) {
      G.ctx.fillStyle = colour;
      G.ctx.fillRect(originX + col, originY + row, rw, rh);
    }
    // Ropes: each anchor → basket corner (left of midpoint → basket-left, else basket-right)
    const basketW = 14;
    const basketH = 10;
    const basketY = originY + sprite.h + 6;
    const halfW   = sprite.w / 2;
    G.ctx.strokeStyle = 'rgba(90,55,10,0.80)';
    G.ctx.lineWidth   = 0.9;
    for (const anchor of sprite.ropeAnchors) {
      const ax = originX + anchor.x;
      const ay = originY + anchor.y;
      const targetX = anchor.x < halfW ? bx - basketW * 0.5 : bx + basketW * 0.5;
      G.ctx.beginPath();
      G.ctx.moveTo(ax, ay);
      G.ctx.lineTo(targetX, basketY);
      G.ctx.stroke();
    }
    // Basket
    G.ctx.fillStyle = '#7a5215';
    G.ctx.fillRect(bx - basketW / 2, basketY, basketW, basketH);
    G.ctx.strokeStyle = 'rgba(0,0,0,0.40)';
    G.ctx.lineWidth   = 1;
    G.ctx.strokeRect(bx - basketW / 2, basketY, basketW, basketH);
    G.ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    G.ctx.lineWidth   = 0.6;
    for (const ly of [basketY + 3, basketY + 6]) {
      G.ctx.beginPath(); G.ctx.moveTo(bx - basketW / 2, ly); G.ctx.lineTo(bx + basketW / 2, ly); G.ctx.stroke();
    }
    for (const lx of [bx - basketW * 0.25, bx, bx + basketW * 0.25]) {
      G.ctx.beginPath(); G.ctx.moveTo(lx, basketY); G.ctx.lineTo(lx, basketY + basketH); G.ctx.stroke();
    }
    if (tilt !== 0) G.ctx.restore();
    return;
  }

  const envTop    = by - ENV_H * 0.50;
  const skirtBotY = by + ENV_H * 0.50;

  // ── Clipped wavy horizontal colour bands ────────────────────────────
  G.ctx.save();
  _balloonEnvelopePath(G.ctx, bx, by, ENV_H, ENV_RMAX);
  G.ctx.clip();

  const cols   = b.palette;
  const nBands = cols.length;
  const bandH  = ENV_H / nBands;
  const waveAmp = 2.5;
  const waveFreq = Math.PI * 2.4 / (ENV_RMAX * 2);

  // Fill entire envelope with the last colour first so any inter-band gap
  // shows that colour rather than transparent sky.
  G.ctx.fillStyle = cols[(nBands - 1) % cols.length];
  G.ctx.fillRect(bx - ENV_RMAX, envTop, ENV_RMAX * 2, ENV_H);

  for (let i = 0; i < nBands; i++) {
    const bandTop = envTop + i * bandH;
    G.ctx.fillStyle = cols[i % cols.length];
    // Wavy top edge; extend bottom 3 px past nominal boundary to prevent gaps
    const bandBottom = bandTop + bandH + waveAmp + 3;
    G.ctx.beginPath();
    for (let sx = -ENV_RMAX; sx <= ENV_RMAX; sx += 2) {
      const wy = bandTop + waveAmp * Math.sin(sx * waveFreq + i * 1.1);
      if (sx === -ENV_RMAX) G.ctx.moveTo(bx + sx, wy);
      else G.ctx.lineTo(bx + sx, wy);
    }
    G.ctx.lineTo(bx + ENV_RMAX, bandBottom);
    for (let sx = ENV_RMAX; sx >= -ENV_RMAX; sx -= 2) {
      G.ctx.lineTo(bx + sx, bandBottom);
    }
    G.ctx.closePath();
    G.ctx.fill();
  }

  // Top gleam
  const gleam = G.ctx.createRadialGradient(bx - 8, envTop + 6, 1, bx - 4, envTop + 10, 14);
  gleam.addColorStop(0, 'rgba(255,255,255,0.52)');
  gleam.addColorStop(1, 'rgba(255,255,255,0)');
  G.ctx.fillStyle = gleam;
  G.ctx.fillRect(bx - ENV_RMAX, envTop, ENV_RMAX * 2, ENV_H);

  G.ctx.restore();

  // ── Gore seam lines ──────────────────────────────────────────────────
  const nGores = cols.length * 2;
  G.ctx.save();
  _balloonEnvelopePath(G.ctx, bx, by, ENV_H, ENV_RMAX);
  G.ctx.clip();
  G.ctx.strokeStyle = 'rgba(0,0,0,0.13)';
  G.ctx.lineWidth   = 0.8;
  for (let g = 0; g < nGores; g++) {
    const gx = bx - ENV_RMAX + (g + 0.5) * (ENV_RMAX * 2 / nGores);
    G.ctx.beginPath();
    G.ctx.moveTo(gx, envTop);
    G.ctx.lineTo(gx, skirtBotY);
    G.ctx.stroke();
  }
  G.ctx.restore();

  // ── Envelope outline ─────────────────────────────────────────────────
  G.ctx.strokeStyle = 'rgba(0,0,0,0.30)';
  G.ctx.lineWidth   = 1.5;
  _balloonEnvelopePath(G.ctx, bx, by, ENV_H, ENV_RMAX);
  G.ctx.stroke();

  // ── Ropes (4 lines from skirt bottom to basket corners) ──────────────
  const basketW  = 14;
  const basketH  = 10;
  const basketY  = skirtBotY + 6;
  const ropeAnch = [
    [bx - ENV_RMAX * 0.42, skirtBotY - 4,  bx - basketW * 0.5, basketY],
    [bx + ENV_RMAX * 0.42, skirtBotY - 4,  bx + basketW * 0.5, basketY],
    [bx - ENV_RMAX * 0.18, skirtBotY,       bx - basketW * 0.2, basketY],
    [bx + ENV_RMAX * 0.18, skirtBotY,       bx + basketW * 0.2, basketY],
  ];
  G.ctx.strokeStyle = 'rgba(90,55,10,0.80)';
  G.ctx.lineWidth   = 0.9;
  ropeAnch.forEach(([x1, y1, x2, y2]) => {
    G.ctx.beginPath();
    G.ctx.moveTo(x1, y1);
    G.ctx.lineTo(x2, y2);
    G.ctx.stroke();
  });

  // ── Basket ───────────────────────────────────────────────────────────
  G.ctx.fillStyle   = '#7a5215';
  G.ctx.fillRect(bx - basketW / 2, basketY, basketW, basketH);
  G.ctx.strokeStyle = 'rgba(0,0,0,0.40)';
  G.ctx.lineWidth   = 1;
  G.ctx.strokeRect(bx - basketW / 2, basketY, basketW, basketH);
  // Wicker lines
  G.ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  G.ctx.lineWidth   = 0.6;
  for (const ly of [basketY + 3, basketY + 6]) {
    G.ctx.beginPath();
    G.ctx.moveTo(bx - basketW / 2, ly);
    G.ctx.lineTo(bx + basketW / 2, ly);
    G.ctx.stroke();
  }
  // Vertical wicker lines
  for (const lx of [bx - basketW * 0.25, bx, bx + basketW * 0.25]) {
    G.ctx.beginPath();
    G.ctx.moveTo(lx, basketY);
    G.ctx.lineTo(lx, basketY + basketH);
    G.ctx.stroke();
  }

  // Close lean/tilt rotation if applied
  if (tilt !== 0) {
    G.ctx.restore();
  }
}

function drawPlane(b) {
  const px = Math.round(b.x);
  const py = Math.round(b.y);
  const flip = b.dir < 0 ? -1 : 1;
  const pal = b.palette || { body: '#d8e4f0', accent: '#1a4a8a' };

  G.ctx.save();
  G.ctx.translate(px, py);
  if (flip < 0) G.ctx.scale(-1, 1);

  // Pitch tilt for dive/climb manoeuvres (#260)
  if (b.pitchAngle) G.ctx.rotate(b.pitchAngle);

  // ── Sprite-based rendering ───────────────────────────────────────────────
  const _planeSprite = b.spriteId ? AIRPLANE_SPRITES[b.spriteId] : null;
  if (_planeSprite) {
    const ox = -Math.round(_planeSprite.w / 2);
    const oy = -Math.round(_planeSprite.h / 2);
    for (const [col, row, rw, rh, colour] of _planeSprite.rects) {
      G.ctx.fillStyle = colour;
      G.ctx.fillRect(ox + col, oy + row, rw, rh);
    }
    // Propeller (animated, at propellerAt coords in sprite space)
    if (_planeSprite.propellerAt) {
      const ppx = ox + _planeSprite.propellerAt.x;
      const ppy = oy + _planeSprite.propellerAt.y;
      G.ctx.save();
      G.ctx.translate(ppx, ppy);
      G.ctx.rotate(b.propAngle || 0);
      G.ctx.strokeStyle = 'rgba(60,60,60,0.85)';
      G.ctx.lineWidth = 2.5;
      G.ctx.lineCap = 'round';
      G.ctx.beginPath();
      G.ctx.moveTo(0, -11); G.ctx.lineTo(0, 11);
      G.ctx.stroke();
      G.ctx.restore();
    }
    G.ctx.restore();  // close translate+flip
    // Banner in world-space using bannerAt coords
    if (b.hasBanner && b.bannerText && _planeSprite.bannerAt) {
      const tailX = px + flip * (ox + _planeSprite.bannerAt.x);
      const tailY = py + oy + _planeSprite.bannerAt.y;
      const ropeLen = 55;
      const bannerX = tailX - flip * ropeLen;
      const bannerY = tailY + 6;
      G.ctx.strokeStyle = 'rgba(100,100,100,0.7)';
      G.ctx.lineWidth = 1.5;
      G.ctx.beginPath();
      G.ctx.moveTo(tailX, tailY);
      G.ctx.lineTo(bannerX + (flip > 0 ? 0 : b.bannerText.length * 10), bannerY);
      G.ctx.stroke();
      const tw = b.bannerText.length * 10 + 16;
      const bh = 28;
      const bxr = flip > 0 ? bannerX - tw : bannerX;
      G.ctx.fillStyle = 'rgba(255,255,240,0.95)';
      G.ctx.fillRect(bxr, bannerY - bh / 2, tw, bh);
      G.ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      G.ctx.lineWidth = 1.5;
      G.ctx.strokeRect(bxr, bannerY - bh / 2, tw, bh);
      G.ctx.fillStyle = '#222';
      G.ctx.font = 'bold 16px Courier New';
      G.ctx.textAlign = 'center';
      G.ctx.fillText(b.bannerText, bxr + tw / 2, bannerY + 6);
    }
    return;
  }

  // ── Fuselage (drawn first — everything else layers on top) ───────────────
  G.ctx.beginPath();
  G.ctx.moveTo(32, 1);                                       // nose tip
  G.ctx.bezierCurveTo(26, -2, 18, -5, 10, -5);              // upper nose to cabin front
  G.ctx.lineTo(0, -5);                                       // cabin lower front
  G.ctx.bezierCurveTo(-12, -5, -22, -4, -30, -2);           // upper rear
  G.ctx.lineTo(-34, 0);                                      // tail tip
  G.ctx.bezierCurveTo(-28, 4, -10, 5, 8, 4);                // lower fuselage
  G.ctx.bezierCurveTo(20, 3, 28, 2, 32, 1);                 // lower nose
  G.ctx.closePath();
  G.ctx.fillStyle = pal.body;
  G.ctx.fill();
  G.ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  G.ctx.lineWidth = 1;
  G.ctx.stroke();

  // ── Horizontal stabiliser (at tail, behind fin) ───────────────────────────
  G.ctx.beginPath();
  G.ctx.moveTo(-24, 0);
  G.ctx.lineTo(-22, -6);
  G.ctx.lineTo(-38, -5);
  G.ctx.lineTo(-36, 1);
  G.ctx.closePath();
  G.ctx.fillStyle = pal.accent;
  G.ctx.fill();
  G.ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  G.ctx.lineWidth = 1;
  G.ctx.stroke();

  // ── Vertical tail fin ────────────────────────────────────────────────────
  G.ctx.beginPath();
  G.ctx.moveTo(-22, -2);
  G.ctx.lineTo(-26, -18);
  G.ctx.lineTo(-34, -13);
  G.ctx.lineTo(-34, 0);
  G.ctx.closePath();
  G.ctx.fillStyle = pal.accent;
  G.ctx.fill();
  G.ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  G.ctx.lineWidth = 1;
  G.ctx.stroke();

  // ── High wing (drawn AFTER fuselage so it renders on top) ────────────────
  G.ctx.beginPath();
  G.ctx.moveTo(18, -5);    // leading edge root (at fuselage top)
  G.ctx.lineTo(22, -14);   // leading edge tip
  G.ctx.lineTo(-10, -13);  // trailing edge tip
  G.ctx.lineTo(-14, -5);   // trailing edge root
  G.ctx.closePath();
  G.ctx.fillStyle = pal.accent;
  G.ctx.fill();
  G.ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  G.ctx.lineWidth = 1;
  G.ctx.stroke();

  // ── Cabin / cockpit area (on top of wing root) ───────────────────────────
  G.ctx.beginPath();
  G.ctx.moveTo(16, -5);
  G.ctx.lineTo(14, -14);
  G.ctx.bezierCurveTo(10, -16, 2, -16, -2, -14);
  G.ctx.lineTo(-6, -5);
  G.ctx.closePath();
  G.ctx.fillStyle = pal.body;
  G.ctx.fill();
  G.ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  G.ctx.lineWidth = 1;
  G.ctx.stroke();

  // Windows
  G.ctx.fillStyle = 'rgba(140,210,255,0.78)';
  G.ctx.beginPath(); G.ctx.rect(5, -14, 7, 7); G.ctx.fill();
  G.ctx.beginPath(); G.ctx.rect(-3, -14, 7, 7); G.ctx.fill();
  G.ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  G.ctx.lineWidth = 0.8;
  G.ctx.strokeRect(5, -14, 7, 7);
  G.ctx.strokeRect(-3, -14, 7, 7);

  // ── Propeller (animated 2-blade) ─────────────────────────────────────────
  G.ctx.save();
  G.ctx.translate(32, 1);
  G.ctx.rotate(b.propAngle || 0);
  G.ctx.strokeStyle = pal.accent;
  G.ctx.lineWidth = 2.5;
  G.ctx.lineCap = 'round';
  G.ctx.beginPath();
  G.ctx.moveTo(0, -11); G.ctx.lineTo(0, 11);
  G.ctx.stroke();
  G.ctx.restore();

  G.ctx.restore();

  // Banner (drawn in world-space, not flipped)
  if (b.hasBanner && b.bannerText) {
    const ropeLen = 55;
    const bannerX = px - flip * (28 + ropeLen);
    const bannerY = py + 6;
    // Rope
    G.ctx.strokeStyle = 'rgba(100,100,100,0.7)';
    G.ctx.lineWidth = 1.5;
    G.ctx.beginPath();
    G.ctx.moveTo(px - flip * 24, py);
    G.ctx.lineTo(bannerX + (flip > 0 ? 0 : b.bannerText.length * 10), bannerY);
    G.ctx.stroke();
    // Banner rectangle
    const tw = b.bannerText.length * 10 + 16;
    const bh = 28;
    const bx = flip > 0 ? bannerX - tw : bannerX;
    G.ctx.fillStyle = 'rgba(255,255,240,0.95)';
    G.ctx.fillRect(bx, bannerY - bh / 2, tw, bh);
    G.ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    G.ctx.lineWidth = 1.5;
    G.ctx.strokeRect(bx, bannerY - bh / 2, tw, bh);
    G.ctx.fillStyle = '#222';
    G.ctx.font = 'bold 16px Courier New';
    G.ctx.textAlign = 'center';
    G.ctx.fillText(b.bannerText, bx + tw / 2, bannerY + 6);
  }
}

// Supply crate with parachute, dropped by planes (#260)
function drawDropCrates() {
  if (!G.dropCrates || !G.dropCrates.length) return;
  for (const c of G.dropCrates) {
    const cx = Math.round(c.x);
    const cy = Math.round(c.y);

    G.ctx.save();

    if (c.type === 'ordnance') {
      // Dark bomb silhouette — teardrop shape, no parachute (#343)
      // Fin
      G.ctx.fillStyle = '#1a1a1a';
      G.ctx.beginPath();
      G.ctx.moveTo(cx,     cy + 10);
      G.ctx.lineTo(cx - 5, cy + 4);
      G.ctx.lineTo(cx + 5, cy + 4);
      G.ctx.closePath();
      G.ctx.fill();
      // Body (teardrop: round nose up, tapering tail)
      G.ctx.beginPath();
      G.ctx.ellipse(cx, cy - 1, 5, 9, 0, 0, Math.PI * 2);
      G.ctx.fillStyle = '#222222';
      G.ctx.fill();
      G.ctx.strokeStyle = '#555555';
      G.ctx.lineWidth = 0.8;
      G.ctx.stroke();
      // Nose highlight
      G.ctx.beginPath();
      G.ctx.arc(cx - 1, cy - 7, 2, 0, Math.PI * 2);
      G.ctx.fillStyle = 'rgba(100,100,100,0.6)';
      G.ctx.fill();
    } else {
      // Supply crate with parachute (type: 'supply' or legacy undefined)

      // Parachute canopy
      G.ctx.fillStyle = 'rgba(255,255,220,0.72)';
      G.ctx.strokeStyle = 'rgba(180,160,80,0.9)';
      G.ctx.lineWidth = 1.2;
      G.ctx.beginPath();
      G.ctx.arc(cx, cy - 24, 14, Math.PI, 0);
      G.ctx.fill();
      G.ctx.stroke();
      // Risers
      G.ctx.strokeStyle = 'rgba(180,160,80,0.75)';
      G.ctx.lineWidth = 0.8;
      G.ctx.beginPath();
      G.ctx.moveTo(cx - 14, cy - 24); G.ctx.lineTo(cx - 5, cy - 8);
      G.ctx.moveTo(cx,      cy - 38); G.ctx.lineTo(cx,     cy - 8);
      G.ctx.moveTo(cx + 14, cy - 24); G.ctx.lineTo(cx + 5, cy - 8);
      G.ctx.stroke();

      // Crate body
      G.ctx.fillStyle = '#8b6914';
      G.ctx.fillRect(cx - 7, cy - 8, 14, 10);
      G.ctx.strokeStyle = '#5a4000';
      G.ctx.lineWidth = 1.2;
      G.ctx.strokeRect(cx - 7, cy - 8, 14, 10);
      // Cross banding
      G.ctx.strokeStyle = '#5a4000';
      G.ctx.lineWidth = 0.8;
      G.ctx.beginPath();
      G.ctx.moveTo(cx, cy - 8); G.ctx.lineTo(cx, cy + 2);
      G.ctx.moveTo(cx - 7, cy - 3); G.ctx.lineTo(cx + 7, cy - 3);
      G.ctx.stroke();
    }

    G.ctx.restore();
  }
}

function drawAlienShip(b) {
  const sx = Math.round(b.x);
  const sy = Math.round(b.y);

  // ── Sprite-based rendering ───────────────────────────────────────────────
  const _alienSprite = b.spriteId ? ALIEN_SPRITES[b.spriteId] : null;
  if (_alienSprite) {
    const originX = sx - Math.round(_alienSprite.w / 2);
    const originY = sy - Math.round(_alienSprite.h / 2);
    for (const [col, row, rw, rh, colour] of _alienSprite.rects) {
      G.ctx.fillStyle = colour;
      G.ctx.fillRect(originX + col, originY + row, rw, rh);
    }
    // Beam origin derived from sprite's beamAt point
    if (b.laserActive) {
      const CONE_HALF = 6 * Math.PI / 180;
      const ox = originX + _alienSprite.beamAt.x;
      const oy = originY + _alienSprite.beamAt.y;
      const ex = b.laserEndX ?? sx;
      const ey = b.laserEndY ?? (b.laserY ?? oy + 80);
      const centerRad = (b.laserAngleDeg || 0) * Math.PI / 180;
      const dist = Math.hypot(ex - ox, ey - oy);
      const lx = ox + Math.sin(centerRad - CONE_HALF) * dist;
      const ly = oy + Math.cos(centerRad - CONE_HALF) * dist;
      const rx = ox + Math.sin(centerRad + CONE_HALF) * dist;
      const ry = oy + Math.cos(centerRad + CONE_HALF) * dist;
      G.ctx.save();
      const grad = G.ctx.createLinearGradient(ox, oy, ex, ey);
      grad.addColorStop(0,   'rgba(140,255,140,0.55)');
      grad.addColorStop(0.4, 'rgba(100,255,100,0.25)');
      grad.addColorStop(1,   'rgba(80,255,80,0.05)');
      G.ctx.beginPath(); G.ctx.moveTo(ox, oy); G.ctx.lineTo(lx, ly); G.ctx.lineTo(rx, ry); G.ctx.closePath();
      G.ctx.fillStyle = grad; G.ctx.fill();
      G.ctx.strokeStyle = 'rgba(120,255,120,0.45)'; G.ctx.lineWidth = 1;
      G.ctx.beginPath(); G.ctx.moveTo(ox, oy); G.ctx.lineTo(lx, ly); G.ctx.moveTo(ox, oy); G.ctx.lineTo(rx, ry); G.ctx.stroke();
      const cgrad = G.ctx.createLinearGradient(ox, oy, ex, ey);
      cgrad.addColorStop(0, 'rgba(200,255,200,0.9)'); cgrad.addColorStop(1, 'rgba(80,255,80,0.2)');
      G.ctx.strokeStyle = cgrad; G.ctx.lineWidth = 1.5;
      G.ctx.beginPath(); G.ctx.moveTo(ox, oy); G.ctx.lineTo(ex, ey); G.ctx.stroke();
      G.ctx.restore();
    }
    return;
  }

  G.ctx.save();
  // Dome
  G.ctx.fillStyle = '#80c0ff';
  G.ctx.beginPath();
  G.ctx.ellipse(sx, sy - 4, 8, 6, 0, Math.PI, 0);
  G.ctx.fill();
  // Saucer body
  G.ctx.fillStyle = '#99aacc';
  G.ctx.beginPath();
  G.ctx.ellipse(sx, sy, 18, 6, 0, 0, Math.PI * 2);
  G.ctx.fill();
  G.ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  G.ctx.lineWidth = 1;
  G.ctx.stroke();
  // Underside glow
  G.ctx.fillStyle = 'rgba(100,200,255,0.3)';
  G.ctx.beginPath();
  G.ctx.ellipse(sx, sy + 3, 12, 3, 0, 0, Math.PI * 2);
  G.ctx.fill();
  G.ctx.restore();

  // Laser cone (cosmetic) — angled -15..+15° from vertical, widens toward terrain
  if (b.laserActive) {
    const CONE_HALF = 6 * Math.PI / 180;   // ±6° cone half-angle
    const ox = sx, oy = sy + 6;            // origin: underside of ship
    const ex = b.laserEndX ?? sx;
    const ey = b.laserEndY ?? (b.laserY ?? oy + 80);
    const centerRad = (b.laserAngleDeg || 0) * Math.PI / 180;
    const dist = Math.hypot(ex - ox, ey - oy);

    // Left and right edge endpoints
    const lx = ox + Math.sin(centerRad - CONE_HALF) * dist;
    const ly = oy + Math.cos(centerRad - CONE_HALF) * dist;
    const rx = ox + Math.sin(centerRad + CONE_HALF) * dist;
    const ry = oy + Math.cos(centerRad + CONE_HALF) * dist;

    G.ctx.save();

    // Filled cone body — fades outward with a radial-like gradient via clip
    const grad = G.ctx.createLinearGradient(ox, oy, ex, ey);
    grad.addColorStop(0,   'rgba(140,255,140,0.55)');
    grad.addColorStop(0.4, 'rgba(100,255,100,0.25)');
    grad.addColorStop(1,   'rgba(80,255,80,0.05)');
    G.ctx.beginPath();
    G.ctx.moveTo(ox, oy);
    G.ctx.lineTo(lx, ly);
    G.ctx.lineTo(rx, ry);
    G.ctx.closePath();
    G.ctx.fillStyle = grad;
    G.ctx.fill();

    // Edge lines
    G.ctx.strokeStyle = 'rgba(120,255,120,0.45)';
    G.ctx.lineWidth = 1;
    G.ctx.beginPath();
    G.ctx.moveTo(ox, oy); G.ctx.lineTo(lx, ly);
    G.ctx.moveTo(ox, oy); G.ctx.lineTo(rx, ry);
    G.ctx.stroke();

    // Bright centre beam
    const cgrad = G.ctx.createLinearGradient(ox, oy, ex, ey);
    cgrad.addColorStop(0,   'rgba(200,255,200,0.9)');
    cgrad.addColorStop(1,   'rgba(80,255,80,0.2)');
    G.ctx.strokeStyle = cgrad;
    G.ctx.lineWidth = 1.5;
    G.ctx.beginPath();
    G.ctx.moveTo(ox, oy);
    G.ctx.lineTo(ex, ey);
    G.ctx.stroke();

    G.ctx.restore();
  }
}

function drawBalloons() {
  G.balloons.forEach(b => {
    if (b.state === 'landed') return;
    if (b.state === 'waiting') return;
    if (b.type === 'plane') drawPlane(b);
    else if (b.type === 'alien') drawAlienShip(b);
    else drawBalloon(b);
  });
}

function drawMessages() {
  if (!G.floatingMessages.length) return;
  G.floatingMessages.forEach(m => {
    const t     = m.age / m.maxAge;
    const alpha = t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45;
    const y     = m.y - m.age * 0.35;   // float upward over time

    G.ctx.save();
    G.ctx.globalAlpha = alpha;
    G.ctx.font        = 'bold 13px Courier New';
    G.ctx.textAlign   = 'center';
    G.ctx.lineWidth   = 3;
    G.ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    G.ctx.fillStyle   = m.colour || '#ffd700';
    G.ctx.strokeText(m.text, m.x, y);
    G.ctx.fillText(m.text, m.x, y);
    G.ctx.restore();
  });
}

function drawParticles() {
  if (Physics.windKmh(G.wind) < 60) return;
  if (!G.particles.length || Math.abs(G.wind) < 0.5) return;
  // Use a darker colour on blue-sky backgrounds so debris is visible
  const dustColour = G.bgType === 'stars' ? '#8a6040' : '#3a2010';
  G.ctx.save();
  G.particles.forEach(p => {
    G.ctx.globalAlpha = p.opa;
    G.ctx.fillStyle = dustColour;
    G.ctx.translate(p.x, p.y);
    G.ctx.rotate(p.rot);
    G.ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    G.ctx.setTransform(1, 0, 0, 1, 0, 0);
  });
  G.ctx.globalAlpha = 1;
  G.ctx.restore();
}

function drawWindsock() {
  const ws = document.getElementById('windsock-canvas');
  if (!ws) return;
  const wc = ws.getContext('2d');
  const W  = ws.width, H = ws.height;

  // #519: transparent background — HUD dark panel shows through for contrast
  wc.clearRect(0, 0, W, H);

  const kmh = Physics.windKmh(G.wind);
  const dir = G.wind >= 0 ? 1 : -1;
  // #524: continuous sqrt curve — more deflection at low speeds, full horizontal at 90 km/h
  // sqrt(kmh/90): 10 km/h → t≈0.33 (30°), 30 km/h → t≈0.58 (52°), 90 km/h → t=1 (90°)
  const t = Math.min(1, Math.sqrt(kmh / 90));

  const px     = W / 2;
  const topY   = H * 0.12;
  const grassH = H * 0.30;
  // #590: pole extends into the grass so it looks planted. #595: depth capped at the
  // vertical midpoint of the grass layer — not the full bottom — to avoid over-extension.
  // Drawing the pole AFTER the grass layer (below) ensures it renders on top of grass.
  const terrainY = H - grassH;           // surface where pole enters ground
  const botY     = terrainY + grassH / 2; // #595: midpoint of grass, not full depth

  // Sock angle in canvas coords (y+ is down):
  //   t=0 (calm)  → π/2 (sock hangs straight down)
  //   t=1 (gale)  → 0 (sock extends right) or π (sock extends left)
  const angle = dir === 1
    ? (Math.PI / 2) * (1 - t)
    : (Math.PI / 2) + (Math.PI / 2) * t;

  const sockLen = H * 0.56;
  const openR   = H * 0.14;
  const closedR = H * 0.035;

  const ax   = px, ay = topY;

  // Animated wobble: tail oscillates perpendicular to sock axis (#437)
  // Below 5 km/h: completely stationary; 5–90+ km/h: cycle 1500ms → 150ms
  const wobbleAmp = H * 0.28 * t;                           // zero at calm, 28% canvas height at gale
  let wobble;
  if (kmh < 5) {
    wobble = 0;                                              // truly stationary — no Math.sin, no phase ticking
  } else {
    const tSpeed     = Math.min(1, (kmh - 5) / 85);         // 0 at 5 km/h, 1 at 90 km/h
    const wobbleFreq = 1500 - tSpeed * 1350;                 // 1500ms slow → 150ms fast
    wobble = Math.sin(Date.now() / wobbleFreq) * wobbleAmp;
  }

  // Tip displaced by wobble perpendicular to main axis
  const perpBaseX = -Math.sin(angle);
  const perpBaseY =  Math.cos(angle);
  const tipX = ax + Math.cos(angle) * sockLen + perpBaseX * wobble;
  const tipY = ay + Math.sin(angle) * sockLen + perpBaseY * wobble;

  // Recompute perpendicular using actual tip direction for a natural drape
  const dxS = tipX - ax, dyS = tipY - ay;
  const dLen = Math.sqrt(dxS * dxS + dyS * dyS) || 1;
  const perpX = -dyS / dLen;
  const perpY =  dxS / dLen;

  const o1x = ax + perpBaseX * openR,  o1y = ay + perpBaseY * openR;
  const o2x = ax - perpBaseX * openR,  o2y = ay - perpBaseY * openR;
  const c1x = tipX + perpX * closedR,  c1y = tipY + perpY * closedR;
  const c2x = tipX - perpX * closedR,  c2y = tipY - perpY * closedR;

  // Orange gradient along sock length
  const grad = wc.createLinearGradient(ax, ay, tipX, tipY);
  grad.addColorStop(0,    '#e06030');
  grad.addColorStop(0.45, '#c03010');
  grad.addColorStop(0.55, '#ff8844');
  grad.addColorStop(1,    '#ffaa66');

  // Grass strip — drawn first (back) (#590 Fix 2, #595 Fix 3: grass behind everything).
  wc.fillStyle = '#3d7a35';
  wc.fillRect(0, H - grassH, W, grassH);
  // Slightly lighter highlight on top edge of grass
  wc.fillStyle = 'rgba(100,200,80,0.3)';
  wc.fillRect(0, H - grassH, W, 2);

  // Pole-base ellipse — drawn after grass, before the pole (#595).
  // Width 16 px, height 10 px; centred at the bottom pixel of the pole (botY). (#595 Fix 1, Fix 2)
  const poleBase = { cx: px, cy: botY, rx: 8, ry: 5 };
  wc.beginPath();
  wc.ellipse(poleBase.cx, poleBase.cy, poleBase.rx, poleBase.ry, 0, 0, Math.PI * 2);
  wc.fillStyle = '#cccccc';
  wc.fill();
  wc.strokeStyle = '#000000';
  wc.lineWidth = 1;
  wc.stroke();

  // Pole — drawn after grass and poleBase ellipse (#590 Fix 2, #595 Fix 3).
  // White outline pass first (visible on dark HUD and green grass),
  // then darker pole interior on top for clear contrast.
  // botY = terrainY + grassH/2: pole extends to midpoint of grass layer (#595).
  wc.lineCap = 'round';
  wc.strokeStyle = 'rgba(255,255,255,0.85)';  // bright white ring — shows on any background
  wc.lineWidth = 5;
  wc.beginPath();
  wc.moveTo(px, botY);
  wc.lineTo(px, topY);
  wc.stroke();
  wc.strokeStyle = '#6b5a3e';  // warm dark brown — contrasts against the white ring
  wc.lineWidth = 2;
  wc.beginPath();
  wc.moveTo(px, botY);
  wc.lineTo(px, topY);
  wc.stroke();

  // Windsock animation — drawn last (front) so it renders on top of the pole (#595 Fix 3).
  wc.beginPath();
  wc.moveTo(o1x, o1y);
  wc.quadraticCurveTo(
    ax + Math.cos(angle) * sockLen * 0.5 + perpBaseX * wobble * 0.5,
    ay + Math.sin(angle) * sockLen * 0.5 + perpBaseY * wobble * 0.5,
    c1x, c1y
  );
  wc.lineTo(c2x, c2y);
  wc.quadraticCurveTo(
    ax + Math.cos(angle) * sockLen * 0.5 - perpBaseX * wobble * 0.5,
    ay + Math.sin(angle) * sockLen * 0.5 - perpBaseY * wobble * 0.5,
    o2x, o2y
  );
  wc.closePath();
  wc.fillStyle = grad;
  wc.fill();
  wc.strokeStyle = 'rgba(255,120,60,0.6)';
  wc.lineWidth = 1;
  wc.stroke();

  // Three white stripe marks perpendicular to sock axis
  for (let i = 1; i <= 3; i++) {
    const f   = i / 4;
    const wf  = wobble * f; // stripe follows sock wobble proportionally (#315)
    const sx  = ax + Math.cos(angle) * sockLen * f + perpBaseX * wf;
    const sy  = ay + Math.sin(angle) * sockLen * f + perpBaseY * wf;
    const sr = openR * (1 - f) + closedR * f;
    wc.beginPath();
    wc.moveTo(sx + perpBaseX * sr, sy + perpBaseY * sr);
    wc.lineTo(sx - perpBaseX * sr, sy - perpBaseY * sr);
    wc.strokeStyle = '#ffffff'; // #519: full white for visibility
    wc.lineWidth = 2;
    wc.stroke();
  }

  // Mounting ring
  wc.beginPath();
  wc.arc(px, topY, 4, 0, Math.PI * 2);
  wc.strokeStyle = '#bbb';
  wc.lineWidth = 1.5;
  wc.stroke();
}

function getLabelOpacity() {
  // #642: key-repeat fires immediately after the drop→AIM transition and would pin labels at
  // opacity 1 (shiftHeld=true) until the user physically releases Shift.  Ignore shiftHeld
  // for 500 ms after the drop phase ends so the shiftReleaseTime-based fade (set by
  // beginAimPhase) can take effect.  After the grace window, Shift works normally in AIM.
  const postDrop = G.dropEndTime && (Date.now() - G.dropEndTime) < 500;
  if (G.shiftHeld && !postDrop) return 1;
  if (G.shiftReleaseTime !== null) {
    // Stay full for 2 s after Shift release, then fade over 1 s
    const elapsed = (Date.now() - G.shiftReleaseTime) / 1000;
    if (elapsed < 2) return 1;
    const f = elapsed - 2;
    return f < 1 ? 1 - f : 0;
  }
  const elapsed = (Date.now() - G.labelShowTime) / 1000;
  if (elapsed < 5) return 1;
  const f = elapsed - 5;
  return f < 1 ? 1 - f : 0;
}

function drawShieldBubble(x, y, shieldStrength, activeShieldId) {
  if (!activeShieldId || shieldStrength <= 0) return;
  const PX_PER_M = G.canvas.width / 1000;
  const r = PX_PER_M * 22;
  const cy = y - 5;
  const str = Math.max(0, Math.min(100, shieldStrength));
  const opacity = str / 100;

  G.ctx.save();

  if (activeShieldId === 'alien-shield' || activeShieldId === 'alien-shield-2') {
    // Pulse speed scales with deterioration: slow when full, fast when nearly depleted (#271)
    // period ranges 2000ms (full) → 300ms (empty)
    const period = 300 + str * 17;
    const pulse = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(Date.now() / period));
    // Colour shifts toward red/orange below 15% (#271)
    let baseR = activeShieldId === 'alien-shield-2' ? 200 : 160;
    let baseG = activeShieldId === 'alien-shield-2' ? 100 : 80;
    let baseB = 255;
    if (str < 15) {
      const t = 1 - str / 15;
      baseR = Math.round(baseR + t * (240 - baseR));
      baseG = Math.round(baseG + t * (40  - baseG));
      baseB = Math.round(baseB + t * (180 - baseB));
    }
    const hue = `${baseR}, ${baseG}, ${baseB}`;
    // Faint fill
    G.ctx.beginPath();
    G.ctx.arc(x, cy, r, 0, Math.PI * 2);
    G.ctx.fillStyle = `rgba(${hue}, ${0.15 * opacity})`;
    G.ctx.fill();
    // Outer ring with pulse
    G.ctx.beginPath();
    G.ctx.arc(x, cy, r, 0, Math.PI * 2);
    G.ctx.strokeStyle = `rgba(${hue}, ${pulse})`;
    G.ctx.lineWidth = 2.5;
    G.ctx.stroke();
  } else if (activeShieldId === 'one-hit-wonder') {
    // Red ring, full opacity
    G.ctx.beginPath();
    G.ctx.arc(x, cy, r, 0, Math.PI * 2);
    G.ctx.strokeStyle = 'rgba(255, 60, 60, 0.9)';
    G.ctx.lineWidth = 2;
    G.ctx.stroke();
  } else {
    // Shield Mark 1 / Mark 2 — yellow/gold ring, opacity scales with strength
    const col = activeShieldId === 'shield-2' ? '255, 215, 0' : '255, 230, 50';
    G.ctx.beginPath();
    G.ctx.arc(x, cy, r, 0, Math.PI * 2);
    G.ctx.strokeStyle = `rgba(${col}, ${opacity})`;
    G.ctx.lineWidth = 2;
    G.ctx.stroke();
  }

  G.ctx.restore();
}

function drawFuelIndicator() {
  if (!G.fuelMoving || !G.players[G.activeIdx]) return;
  var p = G.players[G.activeIdx];
  var PX_PER_M = G.canvas.width / 1000;
  var movedM = Math.round(G.fuelUsed / PX_PER_M);
  var maxM = Math.round(G.fuelMax / PX_PER_M);

  G.ctx.save();
  G.ctx.font = 'bold 11px Courier New';
  G.ctx.textAlign = 'center';
  G.ctx.fillStyle = '#44ccff';
  G.ctx.fillText('MOVING: ' + movedM + 'm / ' + maxM + 'm', p.x, p.y - 55);

  // Progress bar
  var barW = 50;
  var barH = 4;
  var progress = G.fuelMax > 0 ? (1 - G.fuelUsed / G.fuelMax) : 0;
  G.ctx.fillStyle = '#333';
  G.ctx.fillRect(p.x - barW / 2, p.y - 48, barW, barH);
  G.ctx.fillStyle = '#44ccff';
  G.ctx.fillRect(p.x - barW / 2, p.y - 48, barW * progress, barH);
  G.ctx.restore();
}

function drawCharredTerrain() {
  if (!G.terrain_charred) return;
  G.ctx.fillStyle = '#1a1a14';
  for (var col = 0; col < G.canvas.width; col++) {
    if (G.terrain_charred[col]) {
      var groundY = Terrain.groundAt(col);
      G.ctx.fillRect(col, groundY, 1, 5);
    }
  }
}

function drawBurningFlames(x, y) {
  var t = Date.now() * 0.01;
  G.ctx.save();
  for (var i = 0; i < 4; i++) {
    var fx = x + Math.sin(t + i * 1.5) * 6;
    var fy = y - 14 - Math.abs(Math.sin(t * 0.7 + i)) * 12;
    var fr = 3 + Math.random() * 2;
    var grad = G.ctx.createRadialGradient(fx, fy, 0, fx, fy, fr);
    grad.addColorStop(0, 'rgba(255,255,100,0.9)');
    grad.addColorStop(0.5, 'rgba(255,100,20,0.7)');
    grad.addColorStop(1, 'rgba(255,30,0,0)');
    G.ctx.fillStyle = grad;
    G.ctx.beginPath();
    G.ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    G.ctx.fill();
  }
  G.ctx.restore();
}

function drawSweeps() {
  if (!G.activeSweeps || G.activeSweeps.length === 0) return;
  var now = Date.now();
  G.activeSweeps = G.activeSweeps.filter(function(sweep) {
    var elapsed = now - sweep.startTime;
    var progress = elapsed / sweep.duration;
    if (progress > 1) return false;

    var currentR = sweep.radiusPx * progress;
    var alpha = 1 - progress;

    G.ctx.save();

    // 2-3 concentric rings
    for (var i = 0; i < 3; i++) {
      var ringR = currentR * (0.6 + i * 0.2);
      if (ringR < 2) continue;
      G.ctx.globalAlpha = alpha * (1 - i * 0.3);
      G.ctx.strokeStyle = i === 0 ? '#44ccff' : (i === 1 ? '#2299dd' : '#0088ff');
      G.ctx.lineWidth = 2.5 - i * 0.6;
      G.ctx.beginPath();
      G.ctx.arc(sweep.x, sweep.y, ringR, 0, Math.PI * 2);
      G.ctx.stroke();
    }

    // "CLEAR" text
    if (progress < 0.8) {
      G.ctx.globalAlpha = progress < 0.3 ? 1 : (1 - (progress - 0.3) / 0.5);
      G.ctx.font = 'bold 14px Courier New';
      G.ctx.textAlign = 'center';
      G.ctx.fillStyle = '#ffffff';
      G.ctx.fillText('CLEAR', sweep.x, sweep.y - 10);
    }

    G.ctx.restore();
    return true;
  });
}

function drawMines() {
  if (!G.activeMines || G.activeMines.length === 0) return;
  var PX_PER_M = G.canvas.width / 1000;
  var t = Date.now() * 0.003;
  G.activeMines.forEach(function(mine) {
    var isLight = mine.type === 'light';
    var r = isLight ? 6 : 9;
    var opacity = 0.7 + 0.3 * Math.abs(Math.sin(t + mine.x * 0.1));

    G.ctx.save();
    G.ctx.globalAlpha = opacity;

    // Disc
    G.ctx.beginPath();
    G.ctx.arc(mine.x, mine.y, r, 0, Math.PI * 2);
    var ownerColour = G.players[mine.owner] ? G.players[mine.owner].colour : '#888';
    G.ctx.fillStyle = isLight ? '#888' : '#444';
    G.ctx.fill();

    // Owner tint ring
    G.ctx.strokeStyle = ownerColour;
    G.ctx.lineWidth = 1.5;
    G.ctx.stroke();

    // Crosshair / X mark
    G.ctx.strokeStyle = isLight ? '#ccc' : '#ff4444';
    G.ctx.lineWidth = 1;
    if (isLight) {
      // Crosshair
      G.ctx.beginPath();
      G.ctx.moveTo(mine.x - r * 0.6, mine.y);
      G.ctx.lineTo(mine.x + r * 0.6, mine.y);
      G.ctx.moveTo(mine.x, mine.y - r * 0.6);
      G.ctx.lineTo(mine.x, mine.y + r * 0.6);
      G.ctx.stroke();
    } else {
      // X mark
      G.ctx.beginPath();
      G.ctx.moveTo(mine.x - r * 0.5, mine.y - r * 0.5);
      G.ctx.lineTo(mine.x + r * 0.5, mine.y + r * 0.5);
      G.ctx.moveTo(mine.x + r * 0.5, mine.y - r * 0.5);
      G.ctx.lineTo(mine.x - r * 0.5, mine.y + r * 0.5);
      G.ctx.stroke();
    }

    // HP counter above mine (shows hp if available, falls back to roundsLeft)
    const mineHp = mine.hp != null ? Math.ceil(mine.hp) : mine.roundsLeft;
    const mineMaxHp = mine.maxHp != null ? mine.maxHp : (mine.type === 'heavy' ? 10 : 5);
    G.ctx.globalAlpha = 1;
    G.ctx.font = 'bold 9px Courier New';
    G.ctx.textAlign = 'center';
    G.ctx.fillStyle = mineHp <= Math.ceil(mineMaxHp * 0.3) ? '#ffcc00' : '#fff';
    G.ctx.fillText(String(mineHp), mine.x, mine.y - r - 3);

    G.ctx.restore();
  });
}

function drawMud() {
  if (!G.activeMud) return;
  G.ctx.fillStyle = '#5a3010';
  for (let x = 0; x < G.canvas.width; x++) {
    if (G.activeMud[x] > 0.5) {
      const groundY = Terrain.groundAt(x);
      G.ctx.fillRect(x, groundY - G.activeMud[x], 1, G.activeMud[x]);
    }
  }
}

function drawNapalmLayer() {
  // Implemented in napalm rework (Part I)
  if (!G.activeNapalm) return;
  const time = Date.now() * 0.003;
  for (let x = 0; x < G.canvas.width; x++) {
    if (G.activeNapalm[x] > 0.5) {
      const groundY = Terrain.groundAt(x);
      const depth = G.activeNapalm[x];
      // Fire colour cycling
      const r = 255;
      const g = Math.floor(68 + 100 * (0.5 + 0.5 * Math.sin(time + x * 0.1)));
      const b = 0;
      G.ctx.globalAlpha = 0.85;
      G.ctx.fillStyle = `rgb(${r},${g},${b})`;
      G.ctx.fillRect(x, groundY - depth, 1, depth);
    }
  }
  G.ctx.globalAlpha = 1;
}

const MUSHROOM_SCALES = {
  'nuke-sm':   0.55,
  'nuke':      1.0,
  'nuke-xl':   1.6,
};

function spawnMushroomCloud(cx, cy, weaponId) {
  const scale = MUSHROOM_SCALES[weaponId] || 1.0;
  G.mushrooms.push({
    cx, cy, scale,
    startTime: Date.now(),
    duration: 3500, // 3.5 seconds
  });
}

function drawMushroomCloud(mc) {
  const elapsed = (Date.now() - mc.startTime) / mc.duration;
  if (elapsed > 1) return false; // done

  const progress = Math.min(1, elapsed);
  const scale = mc.scale;
  const cx = mc.cx;
  const cy = mc.cy;

  // Overall alpha: full until 0.75, then fade
  const alpha = progress < 0.75 ? 1.0 : 1.0 - (progress - 0.75) / 0.25;
  G.ctx.save();
  G.ctx.globalAlpha = alpha;

  // Phase 1 (0–0.3): rising fireball
  if (progress < 0.6) {
    const fireP = Math.min(1, progress / 0.3);
    const fireR = 20 * scale + 40 * scale * fireP;
    const fireY = cy - progress * 280 * scale;
    const grad = G.ctx.createRadialGradient(cx, fireY, 0, cx, fireY, fireR);
    grad.addColorStop(0, 'rgba(255,255,220,0.95)');
    grad.addColorStop(0.3, 'rgba(255,180,50,0.85)');
    grad.addColorStop(0.7, 'rgba(255,100,20,0.6)');
    grad.addColorStop(1, 'rgba(180,40,10,0)');
    G.ctx.beginPath();
    G.ctx.arc(cx, fireY, fireR, 0, Math.PI * 2);
    G.ctx.fillStyle = grad;
    G.ctx.fill();
  }

  // Phase 2 (0.2–0.7): cap forms — flattened ellipse
  if (progress >= 0.2 && progress <= 1.0) {
    const capP = Math.min(1, (progress - 0.2) / 0.5);
    const capW = 80 * scale * capP;
    const capH = capW * 0.55;
    const capY = cy - 280 * scale * Math.min(1, progress / 0.6);
    const capGrad = G.ctx.createRadialGradient(cx, capY, 0, cx, capY, capW);
    capGrad.addColorStop(0, 'rgba(255,255,200,0.9)');
    capGrad.addColorStop(0.3, 'rgba(255,160,40,0.8)');
    capGrad.addColorStop(0.7, 'rgba(200,60,10,0.6)');
    capGrad.addColorStop(1, 'rgba(100,30,10,0)');
    G.ctx.beginPath();
    G.ctx.ellipse(cx, capY, capW, capH, 0, 0, Math.PI * 2);
    G.ctx.fillStyle = capGrad;
    G.ctx.fill();
  }

  // Phase 3 (0.3–1.0): stem — tapered trapezoid
  if (progress >= 0.3) {
    const stemP = Math.min(1, (progress - 0.3) / 0.7);
    const capY = cy - 280 * scale * Math.min(1, progress / 0.6);
    const baseW = 40 * scale * 0.25;
    const waistW = 40 * scale * 0.10;
    const stemAlpha = alpha * 0.7;
    G.ctx.globalAlpha = stemAlpha;
    G.ctx.beginPath();
    G.ctx.moveTo(cx - baseW, cy);
    G.ctx.lineTo(cx + baseW, cy);
    G.ctx.lineTo(cx + waistW, capY + 20 * scale);
    G.ctx.lineTo(cx - waistW, capY + 20 * scale);
    G.ctx.closePath();
    G.ctx.fillStyle = 'rgba(140,50,10,0.6)';
    G.ctx.fill();
    G.ctx.globalAlpha = alpha;
  }

  // Phase 4 (0.2–0.5): dust ring
  if (progress >= 0.2 && progress <= 0.8) {
    const ringP = Math.min(1, (progress - 0.2) / 0.3);
    const ringR = 80 * scale * 2.5 * ringP;
    const ringAlpha = alpha * (1 - ringP) * 0.4;
    G.ctx.globalAlpha = ringAlpha;
    G.ctx.beginPath();
    G.ctx.ellipse(cx, cy, ringR, ringR * 0.15, 0, 0, Math.PI * 2);
    G.ctx.fillStyle = '#c8a060';
    G.ctx.fill();
    G.ctx.globalAlpha = alpha;
  }

  G.ctx.restore();
  return true; // still active
}

function drawMushrooms() {
  G.mushrooms = G.mushrooms.filter(mc => drawMushroomCloud(mc));
}

// ── Shockwave rings ───────────────────────────────────────────────────────
const SHOCKWAVE_MAX_RADIUS = {
  'nuke-sm': 140,
  'nuke':    230,
  'nuke-xl': 370,
};

export function spawnShockwave(cx, cy, weaponId) {
  G.shockwaves.push({
    cx, cy,
    maxR: SHOCKWAVE_MAX_RADIUS[weaponId] || 230,
    frame: 0,
    totalFrames: 55,
  });
}

function drawShockwaves() {
  G.shockwaves = G.shockwaves.filter(sw => {
    sw.frame++;
    const t = sw.frame / sw.totalFrames;   // 0 → 1
    if (t >= 1) return false;

    const r     = sw.maxR * t;
    const alpha = (1 - t) * 0.75;
    const lw    = Math.max(1, 6 * (1 - t));

    G.ctx.save();
    G.ctx.globalAlpha = alpha;
    G.ctx.lineWidth   = lw;

    // Outer ring: white → faint orange gradient stroke
    const grad = G.ctx.createRadialGradient(sw.cx, sw.cy, Math.max(0, r - lw), sw.cx, sw.cy, r + lw);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(1, 'rgba(255,160,40,0.0)');
    G.ctx.strokeStyle = grad;
    G.ctx.beginPath();
    G.ctx.arc(sw.cx, sw.cy, r, 0, Math.PI * 2);
    G.ctx.stroke();

    // Inner bright core ring (thinner, slightly smaller radius)
    if (t < 0.6) {
      G.ctx.globalAlpha = alpha * 0.5;
      G.ctx.lineWidth   = Math.max(1, lw * 0.4);
      G.ctx.strokeStyle = 'rgba(255,255,220,0.95)';
      G.ctx.beginPath();
      G.ctx.arc(sw.cx, sw.cy, r * 0.85, 0, Math.PI * 2);
      G.ctx.stroke();
    }

    G.ctx.restore();
    return true;
  });
}

// ── Floating damage numbers ───────────────────────────────────────────────
// 60 fps × 2 s = 120 frames
const DAMAGE_NUMBER_LIFE = 120;
// NOTE: spawnDamageNumber uses `export function` above — do NOT also list it
// in the export{} block at the bottom of this file or it will be a duplicate
// export SyntaxError that kills the entire module graph silently.

export function spawnDamageNumber(x, y, amount, isSelf) {
  if (!G.floatingDamageNumbers) G.floatingDamageNumbers = [];
  // Offset numbers that land very close to each other so they don't fully overlap.
  const nearby = G.floatingDamageNumbers.filter(n => Math.abs(n.x - x) < 24 && n.age < 20);
  const offsetX = nearby.length * 20 - nearby.length * 10;
  G.floatingDamageNumbers.push({ x: x + offsetX, y, amount, isSelf, age: 0, maxAge: DAMAGE_NUMBER_LIFE });
}

function drawDamageNumbers() {
  if (!G.floatingDamageNumbers || !G.floatingDamageNumbers.length) return;
  const ctx = G.ctx;
  ctx.save();
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';

  G.floatingDamageNumbers = G.floatingDamageNumbers.filter(n => {
    const progress = n.age / n.maxAge;      // 0 → 1
    const alpha = Math.max(0, 1 - progress);
    const floatY = n.y - progress * 60;     // rise 60 px over lifetime

    ctx.globalAlpha = alpha;
    ctx.fillStyle = n.isSelf ? '#ffaa00' : '#ff4444';
    // Outline for readability
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 3;
    const label = `-${Math.round(n.amount)}`;
    ctx.strokeText(label, n.x, floatY);
    ctx.fillText(label, n.x, floatY);

    n.age++;
    return n.age < n.maxAge;
  });

  ctx.globalAlpha = 1;
  ctx.restore();
}

const TRACER_PERSIST_MS = 5000;  // full opacity for 5 s
const TRACER_FADE_MS    = 1000;  // then fade over 1 s

// Include the point on the wall between samples. A wrapped path resumes at
// the opposite edge at the same height, without a line across the field.
export function strokeShotTrail(points, start = 0, end = points.length - 1, ranging = false) {
  const { ctx, canvas, shotWrap } = G;
  // Interpolate the tip between samples for smooth slow-motion playback.
  start = Math.floor(start);
  let tip = points[start];
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  for (let i = start + 1; i <= Math.ceil(end); i++) {
    const p = points[i], prev = points[i - 1];
    const fraction = Math.min(1, end - (i - 1));
    tip = p;
    const wrap = shotWrap === 'wrap' && Math.abs(p.x - prev.x) > canvas.width / 2;
    if (wrap || p.bounceX != null) {
      const wall = wrap ? (p.x < prev.x ? canvas.width : 0) : p.bounceX;
      const entry = wrap ? canvas.width - wall : wall;
      const before = Math.abs(wall - prev.x);
      const distance = before + Math.abs(p.x - entry);
      const crossing = distance ? before / distance : 0;
      if (fraction >= crossing) {
        const y = prev.y + (p.y - prev.y) * crossing;
        ctx.lineTo(wall, y);
        if (wrap) ctx.moveTo(entry, y);
      }
      if (fraction < 1) {
        const x = fraction < crossing
          ? prev.x + Math.sign(wall - prev.x) * distance * fraction
          : entry + Math.sign(p.x - entry) * (distance * fraction - before);
        tip = { x, y: prev.y + (p.y - prev.y) * fraction };
      }
    } else if (fraction < 1) {
      tip = { x: prev.x + (p.x - prev.x) * fraction, y: prev.y + (p.y - prev.y) * fraction };
    }
    ctx.lineTo(tip.x, tip.y);
  }
  if (ranging || G.trajectoryTrails !== false) ctx.stroke();
  return tip;
}

function drawTracerTrails() {
  if (!G.tracerTrails || !G.tracerTrails.length) return;
  const now = Date.now();
  G.tracerTrails = G.tracerTrails.filter(t => {
    const elapsed = now - t.startTime;
    if (elapsed > TRACER_PERSIST_MS + TRACER_FADE_MS) return false;
    const alpha = elapsed < TRACER_PERSIST_MS
      ? 1
      : 1 - (elapsed - TRACER_PERSIST_MS) / TRACER_FADE_MS;
    G.ctx.save();
    G.ctx.globalAlpha = Math.max(0, alpha) * 0.75;
    G.ctx.strokeStyle = t.colour;
    G.ctx.lineWidth = 1.5;
    G.ctx.setLineDash([6, 4]);
    strokeShotTrail(t.pts, 0, t.pts.length - 1, true);
    G.ctx.setLineDash([]);
    G.ctx.restore();
    return true;
  });
}

function redraw() {
  G.ctx.clearRect(0, 0, G.canvas.width, G.canvas.height);
  drawSky();               // sky gradient + stars/clouds
  drawParticles();         // wind debris in the sky
  drawBalloons();          // balloons behind terrain (high altitude)
  Terrain.drawGround(G.ctx); // surface rim and soil layers
  drawDropCrates();        // supply crates falling with parachutes (#260)
  drawMud();               // mud flow layer (before tanks)
  drawNapalmLayer();       // napalm fire layer (before tanks)
  drawCharredTerrain();    // charred ground from tank deaths
  drawMines();             // mines between terrain and tanks
  drawTanks();             // tanks on the ground (hidden during BOMBING)
  drawDestroyedHulls();    // destroyed tank hulls resting on terrain (#369)
  drawSupplyCrates();      // landed supply crates waiting for pickup (#369)
  drawLootBoxes();         // loot boxes dropped from dead tanks (#371)
  drawBombs();             // Post Apocalypse in-flight bombs (above terrain, below UI)
  drawFuelIndicator();     // fuel movement indicator
  drawSweeps();            // sweep pulse animations
  drawMushrooms();         // mushroom clouds above everything
  drawShockwaves();        // shockwave rings (nuke detonations)
  drawMessages();          // prize/event messages on top of everything
  drawActiveTankMarker();  // active-tank chevrons on top of everything
  drawDamageNumbers();     // floating damage numbers — topmost layer
  const smoke = G.shotSmoke;
  if (smoke) {
    const elapsed = smoke.finished == null ? 0 :
      Math.max(0, performance.now() - smoke.finished) * G.shotPlaybackRate / 1000;
    if (elapsed >= smoke.settings.persistence) G.shotSmoke = null;
    else {
      G.ctx.save();
      G.ctx.scale(smoke.scale, smoke.scale);
      drawSmoke(G.ctx, smoke.paths, smoke.time + elapsed, smoke.settings, smoke.wind);
      G.ctx.restore();
    }
  }
  drawTracerTrails();      // persistent tracer paths — in front of all game elements (#219)
  drawTargetingBanner();   // tank-pick mode banner — topmost canvas layer
  drawPadRings();          // dirt displacement rings when tanks carve pads on landing (#549)
  if (G.devMode) drawDevScreenDims(); // dev overlay — usable canvas dimensions (#548)
}

// ── Pad dirt rings (#549, #653) ───────────────────────────────────────────
// Small expanding rings emitted when a tank carves its flat pad on landing.
// Simulates displaced dirt: earthy brown tones, 2.5 → 5 px radius, staggered.
//
// Each ring: { cx, cy, r0, r1, life, maxLife, colour, ringWidth, yOffset }
//   r0        — starting radius (px)
//   r1        — ending radius (px)
//   life / maxLife — ageing counter (0 → maxLife)
//   ringWidth — base stroke width multiplier (1 at scale 0)
//   yOffset   — bubble-up: ring renders at terrain surface minus this value (px)
//
// spawnPadRings(x, y, halfWidth, scale) — called from game.js at the landing moment.
// scale is optional (default 0); valid range 0–3. Controls ring count, radius,
// lifetime, ring width, bubble-up frequency, and colour group selection.
//
// Scale table (linearly interpolated):
//   Scale | Count | Max radius | Max life | Bubble-up     | Ring width
//   0     | 10    | 5 px       | ~21      | none (0%)     | 1× (base 2px)
//   1     | 16    | ~6 px      | ~25      | 10%, up to 1px| 1×
//   2     | 24    | ~7.5 px    | ~31      | 30%, up to 3px| ~1.3×
//   3     | 36    | 10 px      | ~42      | 60%, up to 5px| up to 2×
//
// Colour groups (each ring picks one at random, equal probability):
//   1. Dark brown  — '#4a2a0e', '#3b1f08', '#5c3312', '#2e1606', '#4f2d10'
//   2. White/cream — rgba(255,255,255,0.5)
//   3. Green       — '#5a9030' (terrain grass surface line colour)
export function spawnPadRings(cx, cy, halfWidth, scale = 0) {
  if (!G.padRings) G.padRings = [];

  // Clamp scale to 0–3
  const s = Math.max(0, Math.min(3, scale));

  // Linear interpolation helper
  const lerp = (a, b, t) => a + (b - a) * t;

  // Scale breakpoints: [s0, s1, s2, s3]
  const COUNT_AT     = [10, 16, 24, 36];
  const MAX_R1_AT    = [5,   6,  7.5, 10];   // ending radius (px)
  const MAX_LIFE_AT  = [21, 25,  31,  42];   // maxLife base value
  const WIDTH_AT     = [1,   1,  1.3,  2];   // ring width multiplier
  const BUBBLE_P_AT  = [0,  0.1, 0.3, 0.6]; // bubble-up probability
  const BUBBLE_H_AT  = [0,   1,   3,   5];  // max bubble-up height (px)

  // Piecewise linear interpolation across 4 breakpoints at s=0,1,2,3
  function plerp(arr) {
    if (s <= 0) return arr[0];
    if (s >= 3) return arr[3];
    const i = Math.floor(s);
    return lerp(arr[i], arr[i + 1], s - i);
  }

  const count      = Math.round(plerp(COUNT_AT));
  const r1Base     = plerp(MAX_R1_AT);
  const maxLifeBase = plerp(MAX_LIFE_AT);
  const widthMult  = plerp(WIDTH_AT);
  const bubbleProb = plerp(BUBBLE_P_AT);
  const bubbleMax  = plerp(BUBBLE_H_AT);

  // Colour groups (#653)
  const BROWN_TONES = ['#4a2a0e', '#3b1f08', '#5c3312', '#2e1606', '#4f2d10'];
  const GRASS_COLOUR = '#5a9030';  // terrain surface grass line colour

  function pickColour() {
    const group = Math.random();
    if (group < 1 / 3) {
      // Group 1: dark brown
      return BROWN_TONES[Math.floor(Math.random() * BROWN_TONES.length)];
    } else if (group < 2 / 3) {
      // Group 2: white/cream at ~50% opacity
      return 'rgba(255,255,255,0.5)';
    } else {
      // Group 3: terrain grass surface colour
      return GRASS_COLOUR;
    }
  }

  for (let i = 0; i < count; i++) {
    const delay   = i * 2;              // stagger launch by 2 frames each
    const spread  = halfWidth * 0.9;    // rings spread across the pad width
    const offX    = (Math.random() * 2 - 1) * spread;
    const offY    = (Math.random() - 0.3) * 4;  // slight upward bias

    // Bubble-up: randomly assigned yOffset based on scale (#653)
    const yOffset = (bubbleProb > 0 && Math.random() < bubbleProb)
      ? Math.random() * bubbleMax
      : 0;

    G.padRings.push({
      cx:        cx + offX,
      cy:        cy + offY,
      r0:        2.5,
      r1:        r1Base * (0.8 + Math.random() * 0.4),   // slight variance per ring
      life:      -delay,                  // negative life = pending
      maxLife:   Math.round(maxLifeBase + Math.random() * 6),
      colour:    pickColour(),
      ringWidth: widthMult,
      yOffset:   yOffset,
    });
  }
}

function drawPadRings() {
  if (!G.padRings || !G.padRings.length) return;
  const ctx = G.ctx;

  G.padRings = G.padRings.filter(ring => {
    ring.life++;
    if (ring.life < 0) return true;  // still pending — keep but don't draw
    if (ring.life >= ring.maxLife) return false;

    const t     = ring.life / ring.maxLife;         // 0 → 1
    const r     = ring.r0 + (ring.r1 - ring.r0) * t;
    const alpha = (1 - t) * 0.7;

    // ringWidth multiplier from scale (#653); default 1 for legacy rings
    const widthMult = ring.ringWidth !== undefined ? ring.ringWidth : 1;
    // yOffset: bubble-up lift in px (#653); default 0 for legacy rings
    const yOff      = ring.yOffset  !== undefined ? ring.yOffset  : 0;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineWidth   = Math.max(0.8, 2 * (1 - t) * widthMult);
    ctx.strokeStyle = ring.colour;
    ctx.beginPath();
    ctx.arc(ring.cx, ring.cy - yOff, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    return true;
  });
}

// ── Dev screen-dimensions overlay (#548) ─────────────────────────────────
// Shown in dev mode only. Displays the current canvas pixel dimensions in the
// upper-left corner of the Battlefield so layout testing at different window
// sizes is easy.
function drawDevScreenDims() {
  const ctx  = G.ctx;
  const w    = G.canvas.width;
  const h    = G.canvas.height;
  const text = `${w} × ${h} px`;

  ctx.save();
  ctx.font         = 'bold 13px "Courier New", monospace';
  ctx.textBaseline = 'top';
  ctx.textAlign    = 'left';

  const pad  = 5;
  const tw   = ctx.measureText(text).width;
  const bx   = 8, by = 18;  // #550: nudged down 10 px so overlay clears canvas top edge
  const bw   = tw + pad * 2, bh = 18;

  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(bx, by, bw, bh);

  ctx.fillStyle = '#c8e060';   // muted lime — readable but unobtrusive
  ctx.fillText(text, bx + pad, by + 3);
  ctx.restore();
}

// ── Targeting banner ──────────────────────────────────────────────────────
// Full-width stripe in the upper 1/5 of the canvas shown during target-pick
// modes (FSC, Teleporter, etc.). Fades out over ~1 s when dismissed.
function drawTargetingBanner() {
  if (!G.targetingBanner) return;
  const tb = G.targetingBanner;

  // Fade-out tick (60 frames ≈ 1 s)
  if (tb.fading) {
    tb.alpha -= 1 / 60;
    if (tb.alpha <= 0) { G.targetingBanner = null; return; }
  }

  const ctx    = G.ctx;
  const w      = G.canvas.width;
  const h      = Math.round(G.canvas.height / 5);
  const cy     = Math.round(h / 2);
  const fontSize = Math.round(Math.max(18, G.canvas.width / 32));

  ctx.save();
  ctx.globalAlpha = tb.alpha;

  // Background stripe
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(0, 0, w, h);

  // Message text — bold, accent colour, centred
  ctx.font      = `bold ${fontSize}px 'Courier New', monospace`;
  ctx.fillStyle = '#e8c060';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tb.message, w / 2, cy);

  ctx.restore();
}

export function showTargetingBanner(message) {
  G.targetingBanner = { message, alpha: 1, fading: false };
}

export function hideTargetingBanner() {
  if (G.targetingBanner) G.targetingBanner.fading = true;
}

// ── Drop-phase message stripe ─────────────────────────────────────────────
// Shows the opening-sequence flavour text in the bottom HTML stripe, not
// overlaid on the canvas (#293).
export function showDropMessage(text) {
  const el = document.getElementById('drop-message');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
}

export function hideDropMessage() {
  const el = document.getElementById('drop-message');
  if (el) el.classList.add('hidden');
}

function drawActiveTankMarker() {
  if (G.state !== 'AIM' && G.state !== 'FIRE') return;
  const p = G.players[G.activeIdx];
  if (!p || !p.alive) return;
  const tank = p.tankRoster[p.activeTankIdx];
  if (!tank || !tank.alive) return;

  const tx = tank.x;
  const ty = tank.y;
  const bobOffset = Math.sin(Date.now() * 0.006) * 3; // +-3px at ~1Hz
  const colour = p.colour;

  // #233: cosmetic shockwave pulse when SHIFT is held
  if (G.shiftHeld) {
    const phase = (Date.now() % 1000) / 1000;  // 0→1 cycle every 1 s
    const maxR  = 60;
    const r     = phase * maxR;
    const alpha = 1 - phase;
    G.ctx.save();
    G.ctx.globalAlpha = alpha * 0.65;
    G.ctx.strokeStyle = colour;
    G.ctx.lineWidth   = 2.5;
    G.ctx.beginPath();
    G.ctx.arc(tx, ty, r, 0, Math.PI * 2);
    G.ctx.stroke();
    G.ctx.restore();
  }

  G.ctx.save();

  // 3 upward-pointing arrows below terrain (#439)
  const groundY = Terrain.groundAt(Math.round(tx));
  const arrowBaseY = groundY + 15;        // 15px below terrain surface
  const arrowSpacing = 12;                // vertical gap between arrows
  const arrowHalfW = 7;                   // half-width of each arrow
  const arrowH = 8;                       // height of each arrow

  G.ctx.fillStyle = colour;
  G.ctx.strokeStyle = '#000';
  G.ctx.lineWidth = 1.2;

  for (let i = 0; i < 3; i++) {
    const baseY = arrowBaseY + i * arrowSpacing + bobOffset;
    const tipY  = baseY - arrowH;
    G.ctx.beginPath();
    G.ctx.moveTo(tx, tipY);               // tip points UP (toward tank)
    G.ctx.lineTo(tx - arrowHalfW, baseY);
    G.ctx.lineTo(tx + arrowHalfW, baseY);
    G.ctx.closePath();
    G.ctx.fill();
    G.ctx.stroke();
  }

  G.ctx.restore();
}

// ── Tank sprite system (#290) ─────────────────────────────────────────────
// Each sprite is a 32×18 logical grid decoded from the reference pixel art.
// Shapes are expressed as [col, row, width, height, colourKey] rectangles so
// they scale cleanly to any canvas size (multiply all coords by scale factor s).
// colourKey: 'R' = team colour, 'K' = black (treads).
// Barrel pivot: pivotCol/pivotRow (the green pixel in the source PNG).
const TANK_SPRITES = {
  // tank1: commented out (#630) — restore by removing these comment markers
  // tank1: {
  //   w: 32, h: 18,
  //   pivotCol: 13, pivotRow: 5,
  //   rects: [
  //     // ── Red turret + hull ───────────────────────────────────────────────
  //     [10,  0,  6,  2, 'R'],   // commander hatch cap (rows 0–1)
  //     [10,  2,  8,  1, 'R'],   // step out (row 2)
  //     [ 7,  3, 11,  1, 'R'],   // step out (row 3)
  //     [ 5,  4, 14,  4, 'R'],   // turret body (rows 4–7)
  //     [ 8,  8, 11,  1, 'R'],   // turret base step (row 8)
  //     [ 4,  9, 24,  1, 'R'],   // hull (row 9)
  //     [ 2, 10, 28,  1, 'R'],   // hull (row 10)
  //     [ 1, 11, 30,  1, 'R'],   // hull (row 11)
  //     [ 0, 12, 32,  1, 'R'],   // hull full width (row 12)
  //     [ 0, 13,  2,  1, 'R'],   // left hull overhang (row 13)
  //     [30, 13,  2,  1, 'R'],   // right hull overhang (row 13)
  //     // ── Black track ─────────────────────────────────────────────────────
  //     [ 2, 13, 28,  1, 'K'],   // track row 13
  //     [ 1, 14, 30,  1, 'K'],   // track row 14
  //     [ 1, 15,  5,  1, 'K'],   // row 15 — left of wheel gaps
  //     [ 9, 15,  3,  1, 'K'],   // row 15 — between gaps
  //     [15, 15,  3,  1, 'K'],   // row 15 — between gaps
  //     [20, 15,  4,  1, 'K'],   // row 15 — between gaps
  //     [26, 15,  5,  1, 'K'],   // row 15 — right of wheel gaps
  //     [ 2, 16, 28,  1, 'K'],   // track row 16
  //     [ 4, 17, 24,  1, 'K'],   // track row 17
  //     // Road wheel gaps (white holes in row 15) are simply undrawn — background shows through.
  //   ],
  // },
  'm3-stuart': {
    w:48, h:27,
    pivotCol:21, pivotRow:9,
    name:"M3 Stuart",
    description:"American light tank used widely by Allied forces.",
    category:"tank",
    era:"WWII",
    rects: [
      [19,3,6,1,'R'],  // row 3
      [19,4,6,1,'R'],  // row 4
      [16,5,11,1,'R'],  // row 5
      [15,6,13,1,'R'],  // row 6
      [13,7,17,1,'R'],  // row 7
      [12,8,19,1,'R'],  // row 8
      [12,9,9,1,'R'], [22,9,9,1,'R'],  // row 9
      [12,10,19,1,'R'],  // row 10
      [12,11,20,1,'R'],  // row 11
      [12,12,20,1,'R'],  // row 12
      [7,13,33,1,'R'],  // row 13
      [4,14,38,1,'R'],  // row 14
      [1,15,43,1,'R'],  // row 15
      [1,16,44,1,'R'],  // row 16
      [1,17,45,1,'R'],  // row 17
      [0,18,47,1,'R'],  // row 18
      [0,19,48,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,42,1,'R'], [45,20,2,1,'K'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,4,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,2,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'm24-chaffee': {
    w:48, h:27,
    pivotCol:23, pivotRow:11,
    name:"M24 Chaffee",
    description:"Late-war American light tank with a low, sloped hull.",
    category:"tank",
    era:"WWII",
    rects: [
      [21,5,5,1,'R'],  // row 5
      [21,6,5,1,'R'],  // row 6
      [17,7,12,1,'R'],  // row 7
      [15,8,15,1,'R'],  // row 8
      [12,9,20,1,'R'],  // row 9
      [11,10,22,1,'R'],  // row 10
      [11,11,12,1,'R'], [24,11,10,1,'R'],  // row 11
      [10,12,24,1,'R'],  // row 12
      [11,13,24,1,'R'],  // row 13
      [12,14,23,1,'R'],  // row 14
      [7,15,29,1,'R'],  // row 15
      [4,16,40,1,'R'],  // row 16
      [0,17,45,1,'R'],  // row 17
      [1,18,46,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,42,1,'R'], [45,20,2,1,'K'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,4,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,2,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'm4-sherman': {
    w:48, h:27,
    pivotCol:23, pivotRow:9,
    name:"M4 Sherman",
    description:"Iconic American medium tank with a rounded turret and tall hull.",
    category:"tank",
    era:"WWII",
    rects: [
      [16,1,6,1,'R'],  // row 1
      [16,2,7,1,'R'],  // row 2
      [16,3,9,1,'R'],  // row 3
      [16,4,12,1,'R'],  // row 4
      [13,5,18,1,'R'],  // row 5
      [12,6,20,1,'R'],  // row 6
      [11,7,23,1,'R'],  // row 7
      [10,8,25,1,'R'],  // row 8
      [10,9,13,1,'R'], [24,9,11,1,'R'],  // row 9
      [10,10,26,1,'R'],  // row 10
      [10,11,26,1,'R'],  // row 11
      [11,12,23,1,'R'],  // row 12
      [10,13,28,1,'R'],  // row 13
      [5,14,35,1,'R'],  // row 14
      [3,15,40,1,'R'],  // row 15
      [2,16,42,1,'R'],  // row 16
      [0,17,45,1,'R'],  // row 17
      [1,18,45,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,45,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,5,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,3,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'm26-pershing': {
    w:48, h:27,
    pivotCol:24, pivotRow:10,
    name:"M26 Pershing",
    description:"American heavy tank introduced near the end of WWII.",
    category:"tank",
    era:"WWII",
    rects: [
      [18,3,6,1,'R'],  // row 3
      [18,4,6,1,'R'],  // row 4
      [18,5,11,1,'R'],  // row 5
      [15,6,16,1,'R'],  // row 6
      [12,7,22,1,'R'],  // row 7
      [11,8,24,1,'R'],  // row 8
      [11,9,24,1,'R'],  // row 9
      [10,10,14,1,'R'], [25,10,11,1,'R'],  // row 10
      [9,11,28,1,'R'],  // row 11
      [9,12,28,1,'R'],  // row 12
      [10,13,26,1,'R'],  // row 13
      [10,14,26,1,'R'],  // row 14
      [6,15,33,1,'R'],  // row 15
      [3,16,39,1,'R'],  // row 16
      [0,17,45,1,'R'],  // row 17
      [1,18,45,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,45,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,5,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,3,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'panzer-ii': {
    w:48, h:27,
    pivotCol:26, pivotRow:11,
    name:"Panzer II",
    description:"Early German light tank with a small, offset turret.",
    category:"tank",
    era:"WWII",
    rects: [
      [24,5,5,1,'R'],  // row 5
      [24,6,5,1,'R'],  // row 6
      [21,7,10,1,'R'],  // row 7
      [20,8,12,1,'R'],  // row 8
      [18,9,16,1,'R'],  // row 9
      [18,10,16,1,'R'],  // row 10
      [18,11,8,1,'R'], [27,11,7,1,'R'],  // row 11
      [18,12,16,1,'R'],  // row 12
      [18,13,16,1,'R'],  // row 13
      [6,14,10,1,'R'], [18,14,16,1,'R'],  // row 14
      [4,15,36,1,'R'],  // row 15
      [3,16,40,1,'R'],  // row 16
      [1,17,45,1,'R'],  // row 17
      [2,18,45,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,45,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,4,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,2,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'panzer-iii': {
    w:48, h:27,
    pivotCol:24, pivotRow:10,
    name:"Panzer III",
    description:"German medium tank prominent in early and mid-war campaigns.",
    category:"tank",
    era:"WWII",
    rects: [
      [19,3,5,1,'R'],  // row 3
      [19,4,5,1,'R'],  // row 4
      [19,5,6,1,'R'],  // row 5
      [15,6,17,1,'R'],  // row 6
      [14,7,19,1,'R'],  // row 7
      [14,8,21,1,'R'],  // row 8
      [13,9,23,1,'R'],  // row 9
      [12,10,12,1,'R'], [25,10,11,1,'R'],  // row 10
      [12,11,24,1,'R'],  // row 11
      [13,12,23,1,'R'],  // row 12
      [13,13,23,1,'R'],  // row 13
      [5,14,37,1,'R'],  // row 14
      [3,15,41,1,'R'],  // row 15
      [2,16,44,1,'R'],  // row 16
      [0,17,47,1,'R'],  // row 17
      [1,18,46,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,43,1,'R'], [46,20,1,1,'K'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,5,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,3,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'panzer-iv': {
    w:48, h:27,
    pivotCol:24, pivotRow:10,
    name:"Panzer IV",
    description:"German medium tank recognisable by its boxy turret and hull.",
    category:"tank",
    era:"WWII",
    rects: [
      [17,2,6,1,'R'],  // row 2
      [17,3,6,1,'R'],  // row 3
      [17,4,7,1,'R'],  // row 4
      [17,5,15,1,'R'],  // row 5
      [15,6,19,1,'R'],  // row 6
      [12,7,24,1,'R'],  // row 7
      [11,8,25,1,'R'],  // row 8
      [11,9,25,1,'R'],  // row 9
      [10,10,14,1,'R'], [25,10,12,1,'R'],  // row 10
      [9,11,28,1,'R'],  // row 11
      [9,12,28,1,'R'],  // row 12
      [10,13,26,1,'R'],  // row 13
      [4,14,39,1,'R'],  // row 14
      [3,15,41,1,'R'],  // row 15
      [1,16,44,1,'R'],  // row 16
      [0,17,47,1,'R'],  // row 17
      [1,18,47,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,45,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,48,1,'K'],  // row 22
      [1,23,5,1,'K'], [8,23,3,1,'K'], [13,23,3,1,'K'], [18,23,3,1,'K'], [23,23,3,1,'K'], [28,23,3,1,'K'], [33,23,3,1,'K'], [38,23,3,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,3,1,'K'], [8,24,3,1,'K'], [13,24,3,1,'K'], [18,24,3,1,'K'], [23,24,3,1,'K'], [28,24,3,1,'K'], [33,24,3,1,'K'], [38,24,3,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'panther': {
    w:48, h:27,
    pivotCol:24, pivotRow:10,
    name:"Panther",
    description:"German medium tank with prominent sloping hull and tapered turret.",
    category:"tank",
    era:"WWII",
    rects: [
      [17,2,5,1,'R'],  // row 2
      [17,3,5,1,'R'],  // row 3
      [17,4,6,1,'R'],  // row 4
      [17,5,6,1,'R'], [26,5,1,1,'R'],  // row 5
      [14,6,19,1,'R'],  // row 6
      [13,7,21,1,'R'],  // row 7
      [13,8,22,1,'R'],  // row 8
      [12,9,23,1,'R'],  // row 9
      [11,10,13,1,'R'], [25,10,11,1,'R'],  // row 10
      [12,11,25,1,'R'],  // row 11
      [12,12,25,1,'R'],  // row 12
      [13,13,23,1,'R'],  // row 13
      [5,14,31,1,'R'],  // row 14
      [4,15,38,1,'R'],  // row 15
      [3,16,40,1,'R'],  // row 16
      [1,17,43,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [0,20,4,1,'K'], [4,20,44,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,48,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,3,1,'K'], [13,23,3,1,'K'], [18,23,3,1,'K'], [23,23,3,1,'K'], [28,23,3,1,'K'], [33,23,3,1,'K'], [38,23,3,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,3,1,'K'], [13,24,3,1,'K'], [18,24,3,1,'K'], [23,24,3,1,'K'], [28,24,3,1,'K'], [33,24,3,1,'K'], [38,24,3,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'tiger-i': {
    w:48, h:27,
    pivotCol:23, pivotRow:8,
    name:"Tiger I",
    description:"German heavy tank with slab-sided hull and large rounded turret.",
    category:"tank",
    era:"WWII",
    rects: [
      [14,1,7,1,'R'],  // row 1
      [14,2,7,1,'R'],  // row 2
      [14,3,7,1,'R'],  // row 3
      [13,4,17,1,'R'],  // row 4
      [11,5,22,1,'R'],  // row 5
      [9,6,27,1,'R'],  // row 6
      [9,7,28,1,'R'],  // row 7
      [8,8,15,1,'R'], [24,8,14,1,'R'],  // row 8
      [8,9,31,1,'R'],  // row 9
      [7,10,32,1,'R'],  // row 10
      [8,11,31,1,'R'],  // row 11
      [8,12,31,1,'R'],  // row 12
      [3,13,42,1,'R'],  // row 13
      [2,14,44,1,'R'],  // row 14
      [1,15,46,1,'R'],  // row 15
      [0,16,48,1,'R'],  // row 16
      [1,17,47,1,'R'],  // row 17
      [2,18,46,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,48,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,3,1,'K'], [13,23,3,1,'K'], [18,23,3,1,'K'], [23,23,3,1,'K'], [28,23,3,1,'K'], [33,23,3,1,'K'], [38,23,3,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,3,1,'K'], [13,24,3,1,'K'], [18,24,3,1,'K'], [23,24,3,1,'K'], [28,24,3,1,'K'], [33,24,3,1,'K'], [38,24,3,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'tiger-ii': {
    w:48, h:27,
    pivotCol:22, pivotRow:9,
    name:"Tiger II",
    description:"Late-war German heavy tank with a long sloped hull and imposing turret.",
    category:"tank",
    era:"WWII",
    rects: [
      [13,1,6,1,'R'],  // row 1
      [13,2,6,1,'R'],  // row 2
      [13,3,7,1,'R'],  // row 3
      [12,4,14,1,'R'],  // row 4
      [10,5,19,1,'R'],  // row 5
      [9,6,23,1,'R'],  // row 6
      [7,7,26,1,'R'],  // row 7
      [7,8,27,1,'R'],  // row 8
      [7,9,15,1,'R'], [23,9,12,1,'R'],  // row 9
      [7,10,29,1,'R'],  // row 10
      [7,11,30,1,'R'],  // row 11
      [7,12,31,1,'R'],  // row 12
      [7,13,30,1,'R'],  // row 13
      [4,14,32,1,'R'],  // row 14
      [3,15,39,1,'R'],  // row 15
      [1,16,42,1,'R'],  // row 16
      [0,17,44,1,'R'],  // row 17
      [1,18,45,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,48,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,2,1,'K'], [12,23,3,1,'K'], [17,23,2,1,'K'], [21,23,3,1,'K'], [26,23,2,1,'K'], [30,23,2,1,'K'], [34,23,3,1,'K'], [39,23,2,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,2,1,'K'], [12,24,3,1,'K'], [17,24,2,1,'K'], [21,24,3,1,'K'], [26,24,2,1,'K'], [30,24,2,1,'K'], [34,24,3,1,'K'], [39,24,2,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  't-26': {
    w:48, h:27,
    pivotCol:25, pivotRow:10,
    name:"T-26",
    description:"Soviet light infantry-support tank of the early war.",
    category:"tank",
    era:"WWII",
    rects: [
      [23,3,5,1,'R'],  // row 3
      [23,4,5,1,'R'],  // row 4
      [20,5,11,1,'R'],  // row 5
      [18,6,14,1,'R'],  // row 6
      [16,7,18,1,'R'],  // row 7
      [16,8,18,1,'R'],  // row 8
      [16,9,18,1,'R'],  // row 9
      [16,10,9,1,'R'], [26,10,8,1,'R'],  // row 10
      [17,11,17,1,'R'],  // row 11
      [17,12,17,1,'R'],  // row 12
      [17,13,17,1,'R'],  // row 13
      [17,14,17,1,'R'],  // row 14
      [6,15,39,1,'R'],  // row 15
      [3,16,43,1,'R'],  // row 16
      [0,17,46,1,'R'],  // row 17
      [1,18,46,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,42,1,'R'], [45,20,2,1,'K'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,48,1,'K'],  // row 22
      [1,23,5,1,'K'], [8,23,3,1,'K'], [13,23,3,1,'K'], [18,23,3,1,'K'], [23,23,3,1,'K'], [28,23,3,1,'K'], [33,23,3,1,'K'], [38,23,3,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,3,1,'K'], [8,24,3,1,'K'], [13,24,3,1,'K'], [18,24,3,1,'K'], [23,24,3,1,'K'], [28,24,3,1,'K'], [33,24,3,1,'K'], [38,24,3,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'bt-7': {
    w:48, h:27,
    pivotCol:25, pivotRow:11,
    name:"BT-7",
    description:"Fast Soviet tank with large road wheels and a low, narrow hull.",
    category:"tank",
    era:"WWII",
    rects: [
      [23,4,4,1,'R'],  // row 4
      [23,5,4,1,'R'],  // row 5
      [17,6,12,1,'R'],  // row 6
      [17,7,13,1,'R'],  // row 7
      [16,8,15,1,'R'],  // row 8
      [16,9,17,1,'R'],  // row 9
      [15,10,19,1,'R'],  // row 10
      [15,11,10,1,'R'], [26,11,8,1,'R'],  // row 11
      [16,12,18,1,'R'],  // row 12
      [16,13,19,1,'R'],  // row 13
      [17,14,18,1,'R'],  // row 14
      [4,15,35,1,'R'],  // row 15
      [3,16,39,1,'R'],  // row 16
      [1,17,44,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,45,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,9,1,'K'], [20,22,8,1,'K'], [31,22,9,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,4,1,'K'], [8,23,9,1,'K'], [20,23,8,1,'K'], [31,23,9,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,2,1,'K'], [8,24,9,1,'K'], [20,24,8,1,'K'], [31,24,9,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  't-34-76': {
    w:48, h:27,
    pivotCol:27, pivotRow:10,
    name:"T-34/76",
    description:"Early-war Soviet medium tank with a compact turret and sloped hull.",
    category:"tank",
    era:"WWII",
    rects: [
      [22,4,6,1,'R'],  // row 4
      [22,5,6,1,'R'],  // row 5
      [19,6,12,1,'R'],  // row 6
      [18,7,15,1,'R'],  // row 7
      [18,8,16,1,'R'],  // row 8
      [17,9,19,1,'R'],  // row 9
      [16,10,11,1,'R'], [28,10,8,1,'R'],  // row 10
      [17,11,19,1,'R'],  // row 11
      [17,12,20,1,'R'],  // row 12
      [18,13,19,1,'R'],  // row 13
      [6,14,31,1,'R'],  // row 14
      [5,15,36,1,'R'],  // row 15
      [3,16,39,1,'R'],  // row 16
      [2,17,42,1,'R'],  // row 17
      [0,18,45,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [1,20,3,1,'K'], [4,20,44,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,4,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,2,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  't-34-85': {
    w:48, h:27,
    pivotCol:25, pivotRow:9,
    name:"T-34/85",
    description:"Later T-34 variant distinguished by its larger rounded turret.",
    category:"tank",
    era:"WWII",
    rects: [
      [16,1,6,1,'R'],  // row 1
      [16,2,6,1,'R'],  // row 2
      [16,3,7,1,'R'],  // row 3
      [16,4,14,1,'R'],  // row 4
      [14,5,18,1,'R'],  // row 5
      [13,6,21,1,'R'],  // row 6
      [11,7,25,1,'R'],  // row 7
      [11,8,26,1,'R'],  // row 8
      [11,9,14,1,'R'], [26,9,11,1,'R'],  // row 9
      [10,10,28,1,'R'],  // row 10
      [10,11,29,1,'R'],  // row 11
      [11,12,27,1,'R'],  // row 12
      [12,13,26,1,'R'],  // row 13
      [6,14,31,1,'R'],  // row 14
      [5,15,37,1,'R'],  // row 15
      [3,16,40,1,'R'],  // row 16
      [2,17,42,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [1,20,3,1,'K'], [4,20,44,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,4,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,2,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'kv-1': {
    w:48, h:27,
    pivotCol:24, pivotRow:8,
    name:"KV-1",
    description:"Soviet heavy tank with a broad turret and prominent hull.",
    category:"tank",
    era:"WWII",
    rects: [
      [18,2,6,1,'R'],  // row 2
      [18,3,6,1,'R'],  // row 3
      [16,4,17,1,'R'],  // row 4
      [14,5,20,1,'R'],  // row 5
      [11,6,24,1,'R'],  // row 6
      [11,7,25,1,'R'],  // row 7
      [11,8,13,1,'R'], [25,8,12,1,'R'],  // row 8
      [11,9,26,1,'R'],  // row 9
      [11,10,26,1,'R'],  // row 10
      [11,11,27,1,'R'],  // row 11
      [11,12,27,1,'R'],  // row 12
      [4,13,39,1,'R'],  // row 13
      [3,14,41,1,'R'],  // row 14
      [2,15,43,1,'R'],  // row 15
      [1,16,46,1,'R'],  // row 16
      [0,17,48,1,'R'],  // row 17
      [1,18,47,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'is-2': {
    w:48, h:27,
    pivotCol:24, pivotRow:10,
    name:"IS-2",
    description:"Soviet heavy breakthrough tank with a large rounded turret.",
    category:"tank",
    era:"WWII",
    rects: [
      [15,2,6,1,'R'],  // row 2
      [15,3,6,1,'R'],  // row 3
      [15,4,15,1,'R'],  // row 4
      [13,5,19,1,'R'],  // row 5
      [12,6,23,1,'R'],  // row 6
      [10,7,27,1,'R'],  // row 7
      [10,8,28,1,'R'],  // row 8
      [9,9,29,1,'R'],  // row 9
      [9,10,15,1,'R'], [25,10,14,1,'R'],  // row 10
      [8,11,32,1,'R'],  // row 11
      [8,12,31,1,'R'],  // row 12
      [9,13,30,1,'R'],  // row 13
      [9,14,29,1,'R'],  // row 14
      [6,15,32,1,'R'],  // row 15
      [4,16,37,1,'R'],  // row 16
      [2,17,41,1,'R'],  // row 17
      [0,18,44,1,'R'],  // row 18
      [2,19,44,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'matilda-ii': {
    w:48, h:27,
    pivotCol:24, pivotRow:9,
    name:"Matilda II",
    description:"British infantry tank with a rounded hull and heavy side protection.",
    category:"tank",
    era:"WWII",
    rects: [
      [21,2,6,1,'R'],  // row 2
      [21,3,6,1,'R'],  // row 3
      [19,4,11,1,'R'],  // row 4
      [17,5,14,1,'R'],  // row 5
      [14,6,18,1,'R'],  // row 6
      [14,7,20,1,'R'],  // row 7
      [13,8,22,1,'R'],  // row 8
      [13,9,11,1,'R'], [25,9,10,1,'R'],  // row 9
      [12,10,23,1,'R'],  // row 10
      [13,11,23,1,'R'],  // row 11
      [13,12,23,1,'R'],  // row 12
      [5,13,33,1,'R'],  // row 13
      [3,14,38,1,'R'], [41,14,2,1,'K'],  // row 14
      [2,15,41,1,'R'], [43,15,1,1,'K'],  // row 15
      [0,16,46,1,'R'],  // row 16
      [1,17,45,1,'R'], [46,17,1,1,'K'],  // row 17
      [1,18,1,1,'K'], [2,18,45,1,'R'],  // row 18
      [1,19,1,1,'K'], [2,19,45,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,4,1,'K'], [14,22,4,1,'K'], [20,22,4,1,'K'], [26,22,3,1,'K'], [31,22,4,1,'K'], [37,22,4,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,5,1,'K'], [8,23,4,1,'K'], [14,23,4,1,'K'], [20,23,4,1,'K'], [26,23,3,1,'K'], [31,23,4,1,'K'], [37,23,4,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,3,1,'K'], [8,24,4,1,'K'], [14,24,4,1,'K'], [20,24,4,1,'K'], [26,24,3,1,'K'], [31,24,4,1,'K'], [37,24,4,1,'K'], [43,24,3,1,'K'],  // row 24
      [4,25,41,1,'K'],  // row 25
      [5,26,39,1,'K'],  // row 26
    ],
  },
  'valentine': {
    w:48, h:27,
    pivotCol:23, pivotRow:11,
    name:"Valentine",
    description:"British infantry tank with a compact turret and simple hull.",
    category:"tank",
    era:"WWII",
    rects: [
      [18,5,5,1,'R'],  // row 5
      [18,6,5,1,'R'],  // row 6
      [16,7,12,1,'R'],  // row 7
      [15,8,15,1,'R'],  // row 8
      [14,9,18,1,'R'],  // row 9
      [13,10,19,1,'R'],  // row 10
      [13,11,10,1,'R'], [24,11,8,1,'R'],  // row 11
      [13,12,19,1,'R'],  // row 12
      [14,13,19,1,'R'],  // row 13
      [14,14,19,1,'R'],  // row 14
      [5,15,33,1,'R'],  // row 15
      [3,16,39,1,'R'],  // row 16
      [2,17,44,1,'R'],  // row 17
      [0,18,47,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,45,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,5,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,3,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'crusader': {
    w:48, h:27,
    pivotCol:24, pivotRow:12,
    name:"Crusader",
    description:"British cruiser tank with a low silhouette and angular turret.",
    category:"tank",
    era:"WWII",
    rects: [
      [22,5,5,1,'R'],  // row 5
      [22,6,5,1,'R'],  // row 6
      [22,7,6,1,'R'],  // row 7
      [15,8,15,1,'R'],  // row 8
      [14,9,18,1,'R'],  // row 9
      [13,10,22,1,'R'],  // row 10
      [12,11,23,1,'R'],  // row 11
      [11,12,13,1,'R'], [25,12,11,1,'R'],  // row 12
      [10,13,26,1,'R'],  // row 13
      [11,14,25,1,'R'],  // row 14
      [13,15,24,1,'R'],  // row 15
      [5,16,32,1,'R'],  // row 16
      [3,17,41,1,'R'],  // row 17
      [2,18,43,1,'R'],  // row 18
      [0,19,47,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,45,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,4,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,2,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'cromwell': {
    w:48, h:27,
    pivotCol:23, pivotRow:11,
    name:"Cromwell",
    description:"British cruiser tank with a boxy turret and large road wheels.",
    category:"tank",
    era:"WWII",
    rects: [
      [17,3,6,1,'R'],  // row 3
      [17,4,6,1,'R'],  // row 4
      [17,5,6,1,'R'],  // row 5
      [14,6,20,1,'R'],  // row 6
      [11,7,24,1,'R'],  // row 7
      [11,8,25,1,'R'],  // row 8
      [11,9,25,1,'R'],  // row 9
      [11,10,25,1,'R'],  // row 10
      [11,11,12,1,'R'], [24,11,12,1,'R'],  // row 11
      [11,12,25,1,'R'],  // row 12
      [11,13,25,1,'R'],  // row 13
      [11,14,25,1,'R'],  // row 14
      [4,15,40,1,'R'],  // row 15
      [3,16,42,1,'R'],  // row 16
      [1,17,46,1,'R'],  // row 17
      [0,18,48,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,45,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,4,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,2,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'churchill-vii': {
    w:48, h:27,
    pivotCol:24, pivotRow:8,
    name:"Churchill Mk VII",
    description:"British infantry tank with distinctive high wraparound tracks.",
    category:"tank",
    era:"WWII",
    rects: [
      [18,1,6,1,'R'],  // row 1
      [18,2,6,1,'R'],  // row 2
      [15,3,17,1,'R'],  // row 3
      [14,4,20,1,'R'],  // row 4
      [12,5,23,1,'R'],  // row 5
      [11,6,26,1,'R'],  // row 6
      [11,7,26,1,'R'],  // row 7
      [11,8,13,1,'R'], [25,8,12,1,'R'],  // row 8
      [11,9,26,1,'R'],  // row 9
      [4,10,7,1,'K'], [11,10,26,1,'R'], [37,10,6,1,'K'],  // row 10
      [2,11,9,1,'K'], [11,11,26,1,'R'], [37,11,8,1,'K'],  // row 11
      [0,12,11,1,'K'], [11,12,26,1,'R'], [37,12,9,1,'K'],  // row 12
      [0,13,4,1,'K'], [4,13,40,1,'R'], [44,13,4,1,'K'],  // row 13
      [0,14,4,1,'K'], [4,14,40,1,'R'], [44,14,4,1,'K'],  // row 14
      [0,15,4,1,'K'], [4,15,40,1,'R'], [44,15,4,1,'K'],  // row 15
      [0,16,4,1,'K'], [4,16,40,1,'R'], [44,16,4,1,'K'],  // row 16
      [0,17,4,1,'K'], [4,17,41,1,'R'], [45,17,3,1,'K'],  // row 17
      [0,18,4,1,'K'], [4,18,41,1,'R'], [45,18,3,1,'K'],  // row 18
      [0,19,4,1,'K'], [4,19,41,1,'R'], [45,19,3,1,'K'],  // row 19
      [0,20,4,1,'K'], [4,20,41,1,'R'], [45,20,3,1,'K'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,48,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,2,1,'K'], [12,23,2,1,'K'], [16,23,2,1,'K'], [20,23,2,1,'K'], [24,23,1,1,'K'], [27,23,2,1,'K'], [31,23,2,1,'K'], [35,23,2,1,'K'], [39,23,2,1,'K'], [43,23,4,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,2,1,'K'], [12,24,2,1,'K'], [16,24,2,1,'K'], [20,24,2,1,'K'], [24,24,1,1,'K'], [27,24,2,1,'K'], [31,24,2,1,'K'], [35,24,2,1,'K'], [39,24,2,1,'K'], [43,24,3,1,'K'],  // row 24
      [3,25,42,1,'K'],  // row 25
      [4,26,40,1,'K'],  // row 26
    ],
  },
  'type-97-chi-ha': {
    w:48, h:27,
    pivotCol:25, pivotRow:11,
    name:"Type 97 Chi-Ha",
    description:"Japanese medium tank with an asymmetric turret and compact hull.",
    category:"tank",
    era:"WWII",
    rects: [
      [19,5,6,1,'R'],  // row 5
      [19,6,6,1,'R'],  // row 6
      [19,7,10,1,'R'],  // row 7
      [18,8,13,1,'R'],  // row 8
      [16,9,17,1,'R'],  // row 9
      [15,10,18,1,'R'],  // row 10
      [15,11,10,1,'R'], [26,11,8,1,'R'],  // row 11
      [15,12,19,1,'R'],  // row 12
      [16,13,19,1,'R'],  // row 13
      [5,14,30,1,'R'],  // row 14
      [3,15,32,1,'R'],  // row 15
      [2,16,39,1,'R'],  // row 16
      [0,17,43,1,'R'],  // row 17
      [1,18,45,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,42,1,'R'], [45,20,2,1,'K'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,5,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,3,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'm10-wolverine': {
    w:48, h:27,
    pivotCol:24, pivotRow:11,
    name:"M10 Wolverine",
    description:"American turreted tank destroyer with an angular open-top turret.",
    category:"tank_destroyer",
    era:"WWII",
    rects: [
      [16,6,13,1,'R'],  // row 6
      [13,7,18,1,'R'],  // row 7
      [10,8,23,1,'R'],  // row 8
      [10,9,25,1,'R'],  // row 9
      [9,10,28,1,'R'],  // row 10
      [9,11,15,1,'R'], [25,11,12,1,'R'],  // row 11
      [9,12,28,1,'R'],  // row 12
      [9,13,28,1,'R'],  // row 13
      [8,14,29,1,'R'],  // row 14
      [6,15,31,1,'R'],  // row 15
      [4,16,38,1,'R'],  // row 16
      [2,17,41,1,'R'],  // row 17
      [0,18,45,1,'R'],  // row 18
      [2,19,44,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,45,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,5,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,3,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'm18-hellcat': {
    w:48, h:27,
    pivotCol:24, pivotRow:12,
    name:"M18 Hellcat",
    description:"American fast tank destroyer with a compact, low hull.",
    category:"tank_destroyer",
    era:"WWII",
    rects: [
      [13,8,16,1,'R'],  // row 8
      [12,9,19,1,'R'],  // row 9
      [11,10,23,1,'R'],  // row 10
      [11,11,24,1,'R'],  // row 11
      [10,12,14,1,'R'], [25,12,11,1,'R'],  // row 12
      [9,13,28,1,'R'],  // row 13
      [10,14,26,1,'R'],  // row 14
      [11,15,25,1,'R'],  // row 15
      [5,16,33,1,'R'],  // row 16
      [3,17,38,1,'R'],  // row 17
      [2,18,43,1,'R'],  // row 18
      [0,19,46,1,'R'],  // row 19
      [1,20,3,1,'K'], [4,20,44,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,4,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,2,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'm36-jackson': {
    w:48, h:27,
    pivotCol:23, pivotRow:10,
    name:"M36 Jackson",
    description:"American turreted tank destroyer with a prominent rounded turret bustle.",
    category:"tank_destroyer",
    era:"WWII",
    rects: [
      [21,5,1,1,'R'],  // row 5
      [7,6,23,1,'R'],  // row 6
      [6,7,26,1,'R'],  // row 7
      [5,8,29,1,'R'],  // row 8
      [5,9,31,1,'R'],  // row 9
      [4,10,19,1,'R'], [24,10,13,1,'R'],  // row 10
      [3,11,34,1,'R'],  // row 11
      [3,12,35,1,'R'],  // row 12
      [4,13,34,1,'R'],  // row 13
      [4,14,35,1,'R'],  // row 14
      [4,15,36,1,'R'],  // row 15
      [3,16,39,1,'R'],  // row 16
      [1,17,43,1,'R'],  // row 17
      [0,18,45,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,45,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,5,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,3,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'stug-iii': {
    w:48, h:27,
    pivotCol:34, pivotRow:12,
    name:"StuG III",
    description:"German casemate assault gun widely used in the tank-destroyer role.",
    category:"assault_gun",
    era:"WWII",
    rects: [
      [24,6,6,1,'R'],  // row 6
      [24,7,6,1,'R'],  // row 7
      [22,8,15,1,'R'],  // row 8
      [18,9,20,1,'R'],  // row 9
      [14,10,24,1,'R'],  // row 10
      [14,11,25,1,'R'],  // row 11
      [14,12,20,1,'R'], [35,12,5,1,'R'],  // row 12
      [13,13,27,1,'R'],  // row 13
      [13,14,28,1,'R'],  // row 14
      [4,15,38,1,'R'],  // row 15
      [3,16,41,1,'R'],  // row 16
      [1,17,44,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,45,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,5,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,3,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'jagdpanther': {
    w:48, h:27,
    pivotCol:35, pivotRow:12,
    name:"Jagdpanther",
    description:"German casemate tank destroyer built on the Panther chassis.",
    category:"tank_destroyer",
    era:"WWII",
    rects: [
      [22,4,6,1,'R'],  // row 4
      [22,5,6,1,'R'],  // row 5
      [16,6,16,1,'R'],  // row 6
      [16,7,17,1,'R'],  // row 7
      [16,8,18,1,'R'],  // row 8
      [15,9,20,1,'R'],  // row 9
      [15,10,21,1,'R'],  // row 10
      [15,11,23,1,'R'],  // row 11
      [15,12,20,1,'R'], [36,12,3,1,'R'],  // row 12
      [14,13,26,1,'R'],  // row 13
      [14,14,27,1,'R'],  // row 14
      [4,15,38,1,'R'],  // row 15
      [3,16,40,1,'R'],  // row 16
      [2,17,42,1,'R'],  // row 17
      [1,18,45,1,'R'],  // row 18
      [0,19,47,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,48,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,3,1,'K'], [13,23,3,1,'K'], [18,23,3,1,'K'], [23,23,3,1,'K'], [28,23,3,1,'K'], [33,23,3,1,'K'], [38,23,3,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,3,1,'K'], [13,24,3,1,'K'], [18,24,3,1,'K'], [23,24,3,1,'K'], [28,24,3,1,'K'], [33,24,3,1,'K'], [38,24,3,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'jagdpanzer-38t-hetzer': {
    w:48, h:27,
    pivotCol:34, pivotRow:13,
    name:"Jagdpanzer 38(t) Hetzer",
    description:"Compact German tank destroyer with a sharply sloped casemate.",
    category:"tank_destroyer",
    era:"WWII",
    rects: [
      [18,7,6,1,'R'],  // row 7
      [18,8,6,1,'R'], [29,8,1,1,'R'],  // row 8
      [14,9,18,1,'R'],  // row 9
      [13,10,20,1,'R'],  // row 10
      [12,11,23,1,'R'],  // row 11
      [11,12,26,1,'R'],  // row 12
      [10,13,24,1,'R'], [35,13,4,1,'R'],  // row 13
      [9,14,31,1,'R'],  // row 14
      [8,15,34,1,'R'],  // row 15
      [4,16,39,1,'R'],  // row 16
      [3,17,41,1,'R'],  // row 17
      [1,18,45,1,'R'],  // row 18
      [0,19,47,1,'R'],  // row 19
      [1,20,3,1,'K'], [4,20,44,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,9,1,'K'], [20,22,8,1,'K'], [31,22,9,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,4,1,'K'], [8,23,9,1,'K'], [20,23,8,1,'K'], [31,23,9,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,2,1,'K'], [8,24,9,1,'K'], [20,24,8,1,'K'], [31,24,9,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'su-85': {
    w:48, h:27,
    pivotCol:36, pivotRow:12,
    name:"SU-85",
    description:"Soviet T-34-based casemate tank destroyer.",
    category:"tank_destroyer",
    era:"WWII",
    rects: [
      [31,8,1,1,'R'],  // row 8
      [16,9,18,1,'R'],  // row 9
      [15,10,21,1,'R'],  // row 10
      [15,11,23,1,'R'],  // row 11
      [14,12,22,1,'R'], [37,12,3,1,'R'],  // row 12
      [13,13,28,1,'R'],  // row 13
      [13,14,29,1,'R'],  // row 14
      [5,15,38,1,'R'],  // row 15
      [3,16,41,1,'R'],  // row 16
      [2,17,43,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [1,20,2,1,'K'], [3,20,45,1,'R'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,4,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,2,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'isu-152': {
    w:48, h:27,
    pivotCol:35, pivotRow:10,
    name:"ISU-152",
    description:"Soviet heavy assault gun with a tall fixed superstructure.",
    category:"assault_gun",
    era:"WWII",
    rects: [
      [20,2,7,1,'R'],  // row 2
      [20,3,7,1,'R'],  // row 3
      [15,4,19,1,'R'],  // row 4
      [15,5,20,1,'R'],  // row 5
      [15,6,22,1,'R'],  // row 6
      [15,7,23,1,'R'],  // row 7
      [15,8,25,1,'R'],  // row 8
      [15,9,25,1,'R'],  // row 9
      [14,10,21,1,'R'], [36,10,5,1,'R'],  // row 10
      [14,11,27,1,'R'],  // row 11
      [14,12,27,1,'R'],  // row 12
      [14,13,27,1,'R'],  // row 13
      [14,14,28,1,'R'],  // row 14
      [5,15,37,1,'R'],  // row 15
      [3,16,40,1,'R'],  // row 16
      [2,17,42,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'm48-patton': {
    w:48, h:27,
    pivotCol:24, pivotRow:10,
    name:"M48 Patton",
    description:"American Cold War tank with a rounded cast turret and curved hull.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [17,1,6,1,'R'],  // row 1
      [17,2,6,1,'R'],  // row 2
      [17,3,7,1,'R'],  // row 3
      [17,4,12,1,'R'],  // row 4
      [14,5,17,1,'R'],  // row 5
      [13,6,20,1,'R'],  // row 6
      [11,7,24,1,'R'],  // row 7
      [10,8,26,1,'R'],  // row 8
      [10,9,27,1,'R'],  // row 9
      [10,10,14,1,'R'], [25,10,12,1,'R'],  // row 10
      [9,11,29,1,'R'],  // row 11
      [9,12,30,1,'R'],  // row 12
      [10,13,28,1,'R'],  // row 13
      [10,14,27,1,'R'],  // row 14
      [5,15,32,1,'R'],  // row 15
      [3,16,41,1,'R'],  // row 16
      [0,17,45,1,'R'],  // row 17
      [1,18,46,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,41,1,'R'], [44,20,3,1,'K'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'm60-patton': {
    w:48, h:27,
    pivotCol:24, pivotRow:9,
    name:"M60 Patton",
    description:"American main battle tank distinguished by its large turret and tall cupola.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [16,1,7,1,'R'],  // row 1
      [16,2,8,1,'R'],  // row 2
      [16,3,8,1,'R'],  // row 3
      [16,4,13,1,'R'],  // row 4
      [15,5,16,1,'R'],  // row 5
      [12,6,20,1,'R'],  // row 6
      [11,7,23,1,'R'],  // row 7
      [11,8,24,1,'R'],  // row 8
      [10,9,14,1,'R'], [25,9,11,1,'R'],  // row 9
      [9,10,28,1,'R'],  // row 10
      [9,11,29,1,'R'],  // row 11
      [10,12,29,1,'R'],  // row 12
      [10,13,30,1,'R'],  // row 13
      [5,14,31,1,'R'],  // row 14
      [3,15,36,1,'R'],  // row 15
      [2,16,42,1,'R'],  // row 16
      [0,17,45,1,'R'],  // row 17
      [1,18,46,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,42,1,'R'], [45,20,2,1,'K'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'm1a2-abrams': {
    w:48, h:27,
    pivotCol:27, pivotRow:11,
    name:"M1A2 Abrams",
    description:"Modern American main battle tank with a long angular turret bustle.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [21,5,7,1,'R'],  // row 5
      [21,6,7,1,'R'],  // row 6
      [21,7,8,1,'R'],  // row 7
      [14,8,17,1,'R'],  // row 8
      [4,9,30,1,'R'],  // row 9
      [4,10,32,1,'R'],  // row 10
      [4,11,23,1,'R'], [28,11,11,1,'R'],  // row 11
      [4,12,38,1,'R'],  // row 12
      [4,13,38,1,'R'],  // row 13
      [4,14,37,1,'R'],  // row 14
      [4,15,37,1,'R'],  // row 15
      [3,16,41,1,'R'],  // row 16
      [2,17,43,1,'R'],  // row 17
      [0,18,47,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,42,1,'R'], [45,20,2,1,'K'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,4,1,'K'], [14,22,4,1,'K'], [20,22,4,1,'K'], [26,22,3,1,'K'], [31,22,4,1,'K'], [37,22,4,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,4,1,'K'], [14,23,4,1,'K'], [20,23,4,1,'K'], [26,23,3,1,'K'], [31,23,4,1,'K'], [37,23,4,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,4,1,'K'], [14,24,4,1,'K'], [20,24,4,1,'K'], [26,24,3,1,'K'], [31,24,4,1,'K'], [37,24,4,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'centurion': {
    w:48, h:27,
    pivotCol:24, pivotRow:10,
    name:"Centurion",
    description:"British postwar main battle tank with a tall turret and substantial hull.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [16,2,6,1,'R'],  // row 2
      [16,3,6,1,'R'],  // row 3
      [16,4,14,1,'R'],  // row 4
      [11,5,21,1,'R'],  // row 5
      [10,6,23,1,'R'],  // row 6
      [10,7,25,1,'R'],  // row 7
      [9,8,28,1,'R'],  // row 8
      [9,9,28,1,'R'],  // row 9
      [8,10,16,1,'R'], [25,10,12,1,'R'],  // row 10
      [8,11,29,1,'R'],  // row 11
      [9,12,29,1,'R'],  // row 12
      [9,13,29,1,'R'],  // row 13
      [4,14,39,1,'R'],  // row 14
      [3,15,41,1,'R'],  // row 15
      [1,16,44,1,'R'],  // row 16
      [0,17,47,1,'R'],  // row 17
      [1,18,47,1,'R'],  // row 18
      [2,19,44,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,42,1,'R'], [45,20,2,1,'K'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'chieftain': {
    w:48, h:27,
    pivotCol:25, pivotRow:11,
    name:"Chieftain",
    description:"British Cold War main battle tank with a low, strongly sloped turret.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [18,4,6,1,'R'],  // row 4
      [18,5,6,1,'R'],  // row 5
      [15,6,14,1,'R'],  // row 6
      [13,7,17,1,'R'],  // row 7
      [12,8,20,1,'R'],  // row 8
      [10,9,23,1,'R'],  // row 9
      [8,10,27,1,'R'],  // row 10
      [8,11,17,1,'R'], [26,11,10,1,'R'],  // row 11
      [7,12,31,1,'R'],  // row 12
      [7,13,32,1,'R'],  // row 13
      [6,14,35,1,'R'],  // row 14
      [6,15,33,1,'R'],  // row 15
      [5,16,34,1,'R'],  // row 16
      [3,17,40,1,'R'],  // row 17
      [2,18,43,1,'R'],  // row 18
      [0,19,46,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'challenger-2': {
    w:48, h:27,
    pivotCol:26, pivotRow:11,
    name:"Challenger 2",
    description:"British main battle tank with a large faceted turret.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [20,5,6,1,'R'],  // row 5
      [20,6,6,1,'R'],  // row 6
      [10,7,20,1,'R'],  // row 7
      [5,8,28,1,'R'],  // row 8
      [5,9,32,1,'R'],  // row 9
      [5,10,35,1,'R'],  // row 10
      [5,11,21,1,'R'], [27,11,13,1,'R'],  // row 11
      [5,12,35,1,'R'],  // row 12
      [5,13,36,1,'R'],  // row 13
      [5,14,36,1,'R'],  // row 14
      [4,15,37,1,'R'],  // row 15
      [3,16,39,1,'R'],  // row 16
      [1,17,44,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'leopard-1': {
    w:48, h:27,
    pivotCol:26, pivotRow:12,
    name:"Leopard 1",
    description:"West German Cold War main battle tank with a relatively slim hull.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [18,5,5,1,'R'],  // row 5
      [18,6,5,1,'R'],  // row 6
      [18,7,13,1,'R'],  // row 7
      [14,8,18,1,'R'],  // row 8
      [13,9,21,1,'R'],  // row 9
      [12,10,23,1,'R'],  // row 10
      [11,11,26,1,'R'],  // row 11
      [10,12,16,1,'R'], [27,12,11,1,'R'],  // row 12
      [11,13,27,1,'R'],  // row 13
      [11,14,27,1,'R'],  // row 14
      [12,15,26,1,'R'],  // row 15
      [4,16,34,1,'R'],  // row 16
      [3,17,41,1,'R'],  // row 17
      [1,18,44,1,'R'],  // row 18
      [0,19,47,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,4,1,'K'], [14,22,4,1,'K'], [20,22,4,1,'K'], [26,22,3,1,'K'], [31,22,4,1,'K'], [37,22,4,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,4,1,'K'], [14,23,4,1,'K'], [20,23,4,1,'K'], [26,23,3,1,'K'], [31,23,4,1,'K'], [37,23,4,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,4,1,'K'], [14,24,4,1,'K'], [20,24,4,1,'K'], [26,24,3,1,'K'], [31,24,4,1,'K'], [37,24,4,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'leopard-2a6': {
    w:48, h:27,
    pivotCol:28, pivotRow:11,
    name:"Leopard 2A6",
    description:"German main battle tank with distinctive wedge-shaped turret front.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [21,5,6,1,'R'],  // row 5
      [21,6,6,1,'R'],  // row 6
      [10,7,18,1,'R'],  // row 7
      [5,8,29,1,'R'],  // row 8
      [5,9,31,1,'R'],  // row 9
      [5,10,34,1,'R'],  // row 10
      [5,11,23,1,'R'], [29,11,12,1,'R'],  // row 11
      [5,12,39,1,'R'],  // row 12
      [5,13,38,1,'R'],  // row 13
      [5,14,36,1,'R'],  // row 14
      [4,15,37,1,'R'],  // row 15
      [3,16,40,1,'R'],  // row 16
      [1,17,44,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,4,1,'K'], [14,22,4,1,'K'], [20,22,4,1,'K'], [26,22,3,1,'K'], [31,22,4,1,'K'], [37,22,4,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,4,1,'K'], [14,23,4,1,'K'], [20,23,4,1,'K'], [26,23,3,1,'K'], [31,23,4,1,'K'], [37,23,4,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,4,1,'K'], [14,24,4,1,'K'], [20,24,4,1,'K'], [26,24,3,1,'K'], [31,24,4,1,'K'], [37,24,4,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  't-55': {
    w:48, h:27,
    pivotCol:24, pivotRow:11,
    name:"T-55",
    description:"Soviet Cold War main battle tank with a small domed turret.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [19,4,5,1,'R'],  // row 4
      [19,5,5,1,'R'],  // row 5
      [19,6,8,1,'R'],  // row 6
      [16,7,14,1,'R'],  // row 7
      [13,8,20,1,'R'],  // row 8
      [12,9,22,1,'R'],  // row 9
      [12,10,23,1,'R'],  // row 10
      [11,11,13,1,'R'], [25,11,11,1,'R'],  // row 11
      [10,12,27,1,'R'],  // row 12
      [11,13,27,1,'R'],  // row 13
      [11,14,26,1,'R'],  // row 14
      [5,15,36,1,'R'],  // row 15
      [4,16,39,1,'R'],  // row 16
      [3,17,42,1,'R'],  // row 17
      [1,18,45,1,'R'],  // row 18
      [0,19,47,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,5,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,4,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  't-62': {
    w:48, h:27,
    pivotCol:24, pivotRow:11,
    name:"T-62",
    description:"Soviet main battle tank with a broad rounded turret and low profile.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [15,4,6,1,'R'],  // row 4
      [15,5,6,1,'R'],  // row 5
      [15,6,14,1,'R'],  // row 6
      [15,7,16,1,'R'],  // row 7
      [13,8,20,1,'R'],  // row 8
      [11,9,24,1,'R'],  // row 9
      [11,10,25,1,'R'],  // row 10
      [10,11,14,1,'R'], [25,11,12,1,'R'],  // row 11
      [10,12,28,1,'R'],  // row 12
      [9,13,30,1,'R'],  // row 13
      [10,14,28,1,'R'],  // row 14
      [5,15,35,1,'R'],  // row 15
      [3,16,39,1,'R'],  // row 16
      [2,17,43,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,5,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,4,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  't-72': {
    w:48, h:27,
    pivotCol:24, pivotRow:12,
    name:"T-72",
    description:"Soviet-designed main battle tank with a low hull and broad, squat turret.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [18,5,6,1,'R'],  // row 5
      [18,6,6,1,'R'],  // row 6
      [18,7,11,1,'R'],  // row 7
      [17,8,15,1,'R'],  // row 8
      [13,9,23,1,'R'],  // row 9
      [12,10,25,1,'R'],  // row 10
      [11,11,27,1,'R'],  // row 11
      [9,12,15,1,'R'], [25,12,14,1,'R'],  // row 12
      [8,13,32,1,'R'],  // row 13
      [8,14,32,1,'R'],  // row 14
      [9,15,30,1,'R'],  // row 15
      [5,16,35,1,'R'],  // row 16
      [3,17,41,1,'R'],  // row 17
      [2,18,43,1,'R'],  // row 18
      [0,19,47,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  't-80': {
    w:48, h:27,
    pivotCol:25, pivotRow:11,
    name:"T-80",
    description:"Soviet main battle tank with a low turret and compact silhouette.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [14,5,6,1,'R'],  // row 5
      [14,6,6,1,'R'],  // row 6
      [14,7,16,1,'R'],  // row 7
      [15,8,17,1,'R'],  // row 8
      [12,9,23,1,'R'],  // row 9
      [10,10,27,1,'R'],  // row 10
      [10,11,15,1,'R'], [26,11,12,1,'R'],  // row 11
      [9,12,31,1,'R'],  // row 12
      [9,13,33,1,'R'],  // row 13
      [8,14,32,1,'R'],  // row 14
      [5,15,34,1,'R'],  // row 15
      [3,16,39,1,'R'],  // row 16
      [2,17,43,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  't-90': {
    w:48, h:27,
    pivotCol:25, pivotRow:11,
    name:"T-90",
    description:"Russian main battle tank with a compact profile and angular turret armour.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [18,4,6,1,'R'],  // row 4
      [18,5,6,1,'R'],  // row 5
      [18,6,6,1,'R'], [30,6,1,1,'R'],  // row 6
      [15,7,18,1,'R'],  // row 7
      [13,8,22,1,'R'],  // row 8
      [12,9,26,1,'R'],  // row 9
      [10,10,30,1,'R'],  // row 10
      [8,11,17,1,'R'], [26,11,15,1,'R'],  // row 11
      [8,12,34,1,'R'],  // row 12
      [8,13,35,1,'R'],  // row 13
      [7,14,34,1,'R'],  // row 14
      [5,15,35,1,'R'],  // row 15
      [3,16,39,1,'R'],  // row 16
      [2,17,43,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  't-14-armata': {
    w:48, h:27,
    pivotCol:25, pivotRow:10,
    name:"T-14 Armata",
    description:"Russian tank design featuring an unmanned turret and a long hull.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [23,3,4,1,'R'],  // row 3
      [23,4,4,1,'R'],  // row 4
      [21,5,1,1,'R'], [23,5,5,1,'R'],  // row 5
      [16,6,14,1,'R'],  // row 6
      [15,7,16,1,'R'],  // row 7
      [14,8,19,1,'R'],  // row 8
      [14,9,20,1,'R'],  // row 9
      [13,10,12,1,'R'], [26,10,10,1,'R'],  // row 10
      [12,11,24,1,'R'],  // row 11
      [13,12,23,1,'R'],  // row 12
      [13,13,23,1,'R'],  // row 13
      [4,14,39,1,'R'],  // row 14
      [3,15,41,1,'R'],  // row 15
      [1,16,44,1,'R'],  // row 16
      [0,17,47,1,'R'],  // row 17
      [1,18,47,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,4,1,'K'], [14,22,4,1,'K'], [20,22,4,1,'K'], [26,22,3,1,'K'], [31,22,4,1,'K'], [37,22,4,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,4,1,'K'], [14,23,4,1,'K'], [20,23,4,1,'K'], [26,23,3,1,'K'], [31,23,4,1,'K'], [37,23,4,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,4,1,'K'], [14,24,4,1,'K'], [20,24,4,1,'K'], [26,24,3,1,'K'], [31,24,4,1,'K'], [37,24,4,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'amx-30': {
    w:48, h:27,
    pivotCol:24, pivotRow:10,
    name:"AMX-30",
    description:"French Cold War main battle tank with a compact rounded turret.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [17,2,6,1,'R'],  // row 2
      [17,3,6,1,'R'],  // row 3
      [17,4,7,1,'R'],  // row 4
      [17,5,13,1,'R'],  // row 5
      [16,6,16,1,'R'],  // row 6
      [14,7,20,1,'R'],  // row 7
      [12,8,24,1,'R'],  // row 8
      [12,9,24,1,'R'],  // row 9
      [11,10,13,1,'R'], [25,10,11,1,'R'],  // row 10
      [11,11,26,1,'R'],  // row 11
      [10,12,27,1,'R'],  // row 12
      [11,13,25,1,'R'],  // row 13
      [12,14,24,1,'R'],  // row 14
      [6,15,32,1,'R'],  // row 15
      [5,16,36,1,'R'],  // row 16
      [3,17,42,1,'R'],  // row 17
      [2,18,44,1,'R'],  // row 18
      [0,19,47,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,5,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,4,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'leclerc': {
    w:48, h:27,
    pivotCol:25, pivotRow:10,
    name:"Leclerc",
    description:"French modern main battle tank with a compact angular turret.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [18,4,6,1,'R'],  // row 4
      [18,5,6,1,'R'],  // row 5
      [13,6,19,1,'R'],  // row 6
      [9,7,25,1,'R'],  // row 7
      [9,8,27,1,'R'],  // row 8
      [9,9,29,1,'R'],  // row 9
      [9,10,16,1,'R'], [26,10,14,1,'R'],  // row 10
      [9,11,31,1,'R'],  // row 11
      [9,12,31,1,'R'],  // row 12
      [9,13,32,1,'R'],  // row 13
      [4,14,37,1,'R'],  // row 14
      [3,15,39,1,'R'],  // row 15
      [2,16,43,1,'R'],  // row 16
      [1,17,45,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'merkava-iv': {
    w:48, h:27,
    pivotCol:23, pivotRow:10,
    name:"Merkava Mk IV",
    description:"Israeli main battle tank with a distinctive faceted turret and front-engine hull.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [14,4,7,1,'R'],  // row 4
      [14,5,7,1,'R'],  // row 5
      [12,6,15,1,'R'],  // row 6
      [10,7,20,1,'R'],  // row 7
      [8,8,25,1,'R'],  // row 8
      [6,9,30,1,'R'],  // row 9
      [4,10,19,1,'R'], [24,10,13,1,'R'],  // row 10
      [4,11,34,1,'R'],  // row 11
      [4,12,35,1,'R'],  // row 12
      [4,13,36,1,'R'],  // row 13
      [4,14,40,1,'R'],  // row 14
      [4,15,41,1,'R'],  // row 15
      [3,16,43,1,'R'],  // row 16
      [0,17,47,1,'R'],  // row 17
      [1,18,47,1,'R'],  // row 18
      [2,19,44,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,42,1,'R'], [45,20,2,1,'K'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'type-99a': {
    w:48, h:27,
    pivotCol:25, pivotRow:11,
    name:"Type 99A",
    description:"Chinese main battle tank with a broad wedge-shaped turret.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [22,4,6,1,'R'],  // row 4
      [22,5,6,1,'R'],  // row 5
      [22,6,7,1,'R'], [31,6,1,1,'R'],  // row 6
      [12,7,22,1,'R'],  // row 7
      [9,8,27,1,'R'],  // row 8
      [5,9,32,1,'R'],  // row 9
      [5,10,34,1,'R'],  // row 10
      [5,11,20,1,'R'], [26,11,15,1,'R'],  // row 11
      [5,12,38,1,'R'],  // row 12
      [5,13,37,1,'R'],  // row 13
      [5,14,35,1,'R'],  // row 14
      [5,15,36,1,'R'],  // row 15
      [3,16,40,1,'R'],  // row 16
      [2,17,44,1,'R'],  // row 17
      [0,18,47,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'k2-black-panther': {
    w:48, h:27,
    pivotCol:26, pivotRow:11,
    name:"K2 Black Panther",
    description:"South Korean modern main battle tank with a low angular turret.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [22,5,7,1,'R'],  // row 5
      [22,6,7,1,'R'],  // row 6
      [12,7,19,1,'R'],  // row 7
      [10,8,24,1,'R'],  // row 8
      [7,9,30,1,'R'],  // row 9
      [7,10,33,1,'R'],  // row 10
      [7,11,19,1,'R'], [27,11,14,1,'R'],  // row 11
      [8,12,33,1,'R'],  // row 12
      [8,13,34,1,'R'],  // row 13
      [8,14,35,1,'R'],  // row 14
      [5,15,35,1,'R'],  // row 15
      [3,16,39,1,'R'],  // row 16
      [2,17,43,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,6,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,5,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'type-10': {
    w:48, h:27,
    pivotCol:26, pivotRow:11,
    name:"Type 10",
    description:"Japanese modern main battle tank with a compact turret and modular armour.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [18,5,6,1,'R'],  // row 5
      [18,6,6,1,'R'],  // row 6
      [15,7,15,1,'R'],  // row 7
      [13,8,20,1,'R'],  // row 8
      [10,9,25,1,'R'],  // row 9
      [10,10,28,1,'R'],  // row 10
      [10,11,16,1,'R'], [27,11,14,1,'R'],  // row 11
      [11,12,29,1,'R'],  // row 12
      [11,13,29,1,'R'],  // row 13
      [11,14,28,1,'R'],  // row 14
      [4,15,36,1,'R'],  // row 15
      [3,16,39,1,'R'],  // row 16
      [1,17,44,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [2,19,45,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,5,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,4,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'pt-76': {
    w:48, h:27,
    pivotCol:24, pivotRow:12,
    name:"PT-76",
    description:"Soviet amphibious light tank with a boat-like hull.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [26,8,1,1,'R'],  // row 8
      [17,9,12,1,'R'],  // row 9
      [16,10,16,1,'R'],  // row 10
      [15,11,17,1,'R'],  // row 11
      [14,12,10,1,'R'], [25,12,8,1,'R'],  // row 12
      [15,13,18,1,'R'],  // row 13
      [15,14,19,1,'R'],  // row 14
      [4,15,30,1,'R'],  // row 15
      [3,16,38,1,'R'],  // row 16
      [1,17,42,1,'R'],  // row 17
      [0,18,46,1,'R'],  // row 18
      [3,19,45,1,'R'],  // row 19
      [1,20,4,1,'K'], [5,20,38,1,'R'], [43,20,4,1,'K'],  // row 20
      [1,21,46,1,'K'],  // row 21
      [0,22,6,1,'K'], [8,22,5,1,'K'], [15,22,5,1,'K'], [22,22,5,1,'K'], [29,22,5,1,'K'], [36,22,5,1,'K'], [43,22,5,1,'K'],  // row 22
      [1,23,5,1,'K'], [8,23,5,1,'K'], [15,23,5,1,'K'], [22,23,5,1,'K'], [29,23,5,1,'K'], [36,23,5,1,'K'], [43,23,4,1,'K'],  // row 23
      [3,24,3,1,'K'], [8,24,5,1,'K'], [15,24,5,1,'K'], [22,24,5,1,'K'], [29,24,5,1,'K'], [36,24,5,1,'K'], [43,24,2,1,'K'],  // row 24
      [4,25,40,1,'K'],  // row 25
      [5,26,38,1,'K'],  // row 26
    ],
  },
  'amx-13': {
    w:48, h:27,
    pivotCol:20, pivotRow:12,
    name:"AMX-13",
    description:"French light tank with its characteristic oscillating turret.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [11,5,6,1,'R'],  // row 5
      [11,6,6,1,'R'],  // row 6
      [8,7,13,1,'R'],  // row 7
      [7,8,16,1,'R'],  // row 8
      [6,9,20,1,'R'],  // row 9
      [5,10,25,1,'R'],  // row 10
      [4,11,30,1,'R'],  // row 11
      [4,12,16,1,'R'], [21,12,13,1,'R'],  // row 12
      [4,13,29,1,'R'],  // row 13
      [5,14,28,1,'R'],  // row 14
      [5,15,28,1,'R'],  // row 15
      [5,16,34,1,'R'],  // row 16
      [3,17,39,1,'R'],  // row 17
      [2,18,43,1,'R'],  // row 18
      [0,19,46,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,45,1,'R'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,5,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,4,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'strv-103': {
    w:48, h:27,
    pivotCol:37, pivotRow:15,
    name:"Stridsvagn 103",
    description:"Swedish turretless main battle tank; gun-position marker is on the fixed hull.",
    category:"tank",
    era:"Cold War / modern",
    rects: [
      [12,8,7,1,'R'],  // row 8
      [12,9,7,1,'R'],  // row 9
      [12,10,8,1,'R'], [26,10,1,1,'R'],  // row 10
      [12,11,20,1,'R'],  // row 11
      [14,12,23,1,'R'],  // row 12
      [9,13,30,1,'R'],  // row 13
      [4,14,36,1,'R'],  // row 14
      [2,15,35,1,'R'], [38,15,4,1,'R'],  // row 15
      [0,16,43,1,'R'],  // row 16
      [1,17,44,1,'R'],  // row 17
      [2,18,44,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,42,1,'R'], [45,20,2,1,'K'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,9,1,'K'], [20,22,8,1,'K'], [31,22,9,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,5,1,'K'], [8,23,9,1,'K'], [20,23,8,1,'K'], [31,23,9,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,4,1,'K'], [8,24,9,1,'K'], [20,24,8,1,'K'], [31,24,9,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'kanonenjagdpanzer': {
    w:48, h:27,
    pivotCol:35, pivotRow:14,
    name:"Kanonenjagdpanzer",
    description:"West German Cold War casemate tank destroyer.",
    category:"tank_destroyer",
    era:"Cold War / modern",
    rects: [
      [14,10,16,1,'R'],  // row 10
      [13,11,21,1,'R'],  // row 11
      [12,12,26,1,'R'],  // row 12
      [12,13,27,1,'R'],  // row 13
      [11,14,24,1,'R'], [36,14,5,1,'R'],  // row 14
      [5,15,37,1,'R'],  // row 15
      [3,16,41,1,'R'],  // row 16
      [2,17,43,1,'R'],  // row 17
      [0,18,47,1,'R'],  // row 18
      [2,19,46,1,'R'],  // row 19
      [0,20,3,1,'K'], [3,20,42,1,'R'], [45,20,2,1,'K'],  // row 20
      [0,21,48,1,'K'],  // row 21
      [0,22,5,1,'K'], [8,22,6,1,'K'], [17,22,6,1,'K'], [26,22,5,1,'K'], [34,22,6,1,'K'], [43,22,5,1,'K'],  // row 22
      [0,23,5,1,'K'], [8,23,6,1,'K'], [17,23,6,1,'K'], [26,23,5,1,'K'], [34,23,6,1,'K'], [43,23,5,1,'K'],  // row 23
      [1,24,4,1,'K'], [8,24,6,1,'K'], [17,24,6,1,'K'], [26,24,5,1,'K'], [34,24,6,1,'K'], [43,24,4,1,'K'],  // row 24
      [3,25,43,1,'K'],  // row 25
      [4,26,41,1,'K'],  // row 26
    ],
  },
  'm8-greyhound': {
    w:48, h:27,
    pivotCol:24, pivotRow:11,
    name:"M8 Greyhound",
    description:"American WWII six-wheeled armoured reconnaissance car.",
    category:"wheeled_armoured_vehicle",
    era:"WWII",
    rects: [
      [17,7,12,1,'R'],  // row 7
      [16,8,14,1,'R'],  // row 8
      [15,9,17,1,'R'],  // row 9
      [14,10,19,1,'R'],  // row 10
      [13,11,11,1,'R'], [25,11,8,1,'R'],  // row 11
      [14,12,20,1,'R'],  // row 12
      [4,13,8,1,'R'], [14,13,20,1,'R'],  // row 13
      [3,14,32,1,'R'],  // row 14
      [2,15,39,1,'R'],  // row 15
      [1,16,42,1,'R'],  // row 16
      [0,17,44,1,'R'],  // row 17
      [2,18,44,1,'R'],  // row 18
      [1,19,3,1,'K'], [4,19,44,1,'R'],  // row 19
      [1,20,11,1,'K'], [13,20,11,1,'K'], [35,20,11,1,'K'],  // row 20
      [1,21,11,1,'K'], [13,21,11,1,'K'], [35,21,11,1,'K'],  // row 21
      [1,22,11,1,'K'], [13,22,11,1,'K'], [35,22,11,1,'K'],  // row 22
      [1,23,11,1,'K'], [13,23,11,1,'K'], [35,23,11,1,'K'],  // row 23
      [2,24,9,1,'K'], [14,24,9,1,'K'], [36,24,9,1,'K'],  // row 24
      [3,25,7,1,'K'], [15,25,7,1,'K'], [37,25,7,1,'K'],  // row 25
      [4,26,5,1,'K'], [16,26,5,1,'K'], [38,26,5,1,'K'],  // row 26
    ],
  },
  'sdkfz-234-2-puma': {
    w:48, h:27,
    pivotCol:24, pivotRow:10,
    name:"Sd.Kfz. 234/2 Puma",
    description:"German WWII eight-wheeled reconnaissance car with a turret.",
    category:"wheeled_armoured_vehicle",
    era:"WWII",
    rects: [
      [17,6,13,1,'R'],  // row 6
      [16,7,15,1,'R'],  // row 7
      [15,8,17,1,'R'],  // row 8
      [14,9,20,1,'R'],  // row 9
      [13,10,11,1,'R'], [25,10,10,1,'R'],  // row 10
      [13,11,22,1,'R'],  // row 11
      [14,12,21,1,'R'],  // row 12
      [14,13,21,1,'R'],  // row 13
      [6,14,32,1,'R'],  // row 14
      [4,15,39,1,'R'],  // row 15
      [2,16,43,1,'R'],  // row 16
      [0,17,46,1,'R'],  // row 17
      [2,18,46,1,'R'],  // row 18
      [1,19,3,1,'K'], [4,19,40,1,'R'], [44,19,3,1,'K'],  // row 19
      [1,20,22,1,'K'], [25,20,22,1,'K'],  // row 20
      [1,21,22,1,'K'], [25,21,22,1,'K'],  // row 21
      [1,22,22,1,'K'], [25,22,22,1,'K'],  // row 22
      [1,23,22,1,'K'], [25,23,22,1,'K'],  // row 23
      [2,24,9,1,'K'], [13,24,9,1,'K'], [26,24,9,1,'K'], [37,24,9,1,'K'],  // row 24
      [3,25,7,1,'K'], [14,25,7,1,'K'], [27,25,7,1,'K'], [38,25,7,1,'K'],  // row 25
      [4,26,5,1,'K'], [15,26,5,1,'K'], [28,26,5,1,'K'], [39,26,5,1,'K'],  // row 26
    ],
  },
  'ba-64': {
    w:48, h:27,
    pivotCol:24, pivotRow:7,
    name:"BA-64",
    description:"Small Soviet WWII armoured reconnaissance car with an angular body.",
    category:"wheeled_armoured_vehicle",
    era:"WWII",
    rects: [
      [21,3,1,1,'R'],  // row 3
      [19,4,10,1,'R'],  // row 4
      [17,5,13,1,'R'],  // row 5
      [17,6,13,1,'R'],  // row 6
      [17,7,7,1,'R'], [25,7,6,1,'R'],  // row 7
      [17,8,14,1,'R'],  // row 8
      [13,9,1,1,'R'], [17,9,14,1,'R'],  // row 9
      [11,10,20,1,'R'],  // row 10
      [10,11,23,1,'R'],  // row 11
      [8,12,26,1,'R'],  // row 12
      [6,13,30,1,'R'],  // row 13
      [5,14,33,1,'R'],  // row 14
      [4,15,36,1,'R'],  // row 15
      [2,16,41,1,'R'],  // row 16
      [1,17,44,1,'R'],  // row 17
      [0,18,48,1,'R'],  // row 18
      [2,19,2,1,'K'], [4,19,40,1,'R'], [44,19,2,1,'K'],  // row 19
      [2,20,11,1,'K'], [35,20,11,1,'K'],  // row 20
      [2,21,11,1,'K'], [35,21,11,1,'K'],  // row 21
      [2,22,11,1,'K'], [35,22,11,1,'K'],  // row 22
      [2,23,11,1,'K'], [35,23,11,1,'K'],  // row 23
      [3,24,9,1,'K'], [36,24,9,1,'K'],  // row 24
      [4,25,7,1,'K'], [37,25,7,1,'K'],  // row 25
      [5,26,5,1,'K'], [38,26,5,1,'K'],  // row 26
    ],
  },
  'btr-80': {
    w:48, h:27,
    pivotCol:28, pivotRow:10,
    name:"BTR-80",
    description:"Soviet-designed eight-wheeled armoured personnel carrier.",
    category:"wheeled_armoured_vehicle",
    era:"Cold War / modern",
    rects: [
      [24,7,7,1,'R'],  // row 7
      [23,8,9,1,'R'],  // row 8
      [22,9,12,1,'R'],  // row 9
      [21,10,7,1,'R'], [29,10,6,1,'R'],  // row 10
      [21,11,14,1,'R'],  // row 11
      [22,12,13,1,'R'],  // row 12
      [4,13,31,1,'R'],  // row 13
      [3,14,35,1,'R'],  // row 14
      [2,15,40,1,'R'],  // row 15
      [1,16,42,1,'R'], [43,16,1,1,'K'],  // row 16
      [0,17,45,1,'R'],  // row 17
      [2,18,44,1,'R'],  // row 18
      [1,19,3,1,'K'], [4,19,44,1,'R'],  // row 19
      [1,20,22,1,'K'], [25,20,22,1,'K'],  // row 20
      [1,21,22,1,'K'], [25,21,22,1,'K'],  // row 21
      [1,22,22,1,'K'], [25,22,22,1,'K'],  // row 22
      [1,23,22,1,'K'], [25,23,22,1,'K'],  // row 23
      [2,24,9,1,'K'], [13,24,9,1,'K'], [26,24,9,1,'K'], [37,24,9,1,'K'],  // row 24
      [3,25,7,1,'K'], [14,25,7,1,'K'], [27,25,7,1,'K'], [38,25,7,1,'K'],  // row 25
      [4,26,5,1,'K'], [15,26,5,1,'K'], [28,26,5,1,'K'], [39,26,5,1,'K'],  // row 26
    ],
  },
  // 'brdm-2': commented out (#630) — restore by removing these comment markers
  // 'brdm-2': {
  //   w:48, h:27,
  //   pivotCol:25, pivotRow:8,
  //   name:"BRDM-2",
  //   description:"Soviet four-wheeled amphibious reconnaissance vehicle.",
  //   category:"wheeled_armoured_vehicle",
  //   era:"Cold War / modern",
  //   rects: [
  //     [21,5,8,1,'R'],  // row 5
  //     [20,6,10,1,'R'],  // row 6
  //     [19,7,12,1,'R'],  // row 7
  //     [18,8,7,1,'R'], [26,8,6,1,'R'],  // row 8
  //     [18,9,14,1,'R'],  // row 9
  //     [19,10,13,1,'R'],  // row 10
  //     [15,11,19,1,'R'],  // row 11
  //     [5,12,31,1,'R'],  // row 12
  //     [4,13,34,1,'R'],  // row 13
  //     [3,14,38,1,'R'], [41,14,2,1,'K'],  // row 14
  //     [2,15,41,1,'R'], [43,15,1,1,'K'],  // row 15
  //     [1,16,43,1,'R'], [44,16,1,1,'K'],  // row 16
  //     [0,17,45,1,'R'], [45,17,1,1,'K'],  // row 17
  //     [1,18,1,1,'K'], [2,18,45,1,'R'],  // row 18
  //     [1,19,3,1,'K'], [4,19,44,1,'R'],  // row 19
  //     [1,20,13,1,'K'], [34,20,13,1,'K'],  // row 20
  //     [1,21,13,1,'K'], [34,21,13,1,'K'],  // row 21
  //     [1,22,13,1,'K'], [34,22,13,1,'K'],  // row 22
  //     [2,23,11,1,'K'], [35,23,11,1,'K'],  // row 23
  //     [3,24,9,1,'K'], [36,24,9,1,'K'],  // row 24
  //     [4,25,7,1,'K'], [37,25,7,1,'K'],  // row 25
  //     [5,26,5,1,'K'], [38,26,5,1,'K'],  // row 26
  //   ],
  // },
  // 'panhard-aml-90': commented out (#630) — restore by removing these comment markers
  // 'panhard-aml-90': {
  //   w:48, h:27,
  //   pivotCol:24, pivotRow:9,
  //   name:"Panhard AML-90",
  //   description:"French compact four-wheeled reconnaissance and fire-support car.",
  //   category:"wheeled_armoured_vehicle",
  //   era:"Cold War / modern",
  //   rects: [
  //     [24,4,1,1,'R'],  // row 4
  //     [13,5,15,1,'R'],  // row 5
  //     [12,6,18,1,'R'],  // row 6
  //     [11,7,22,1,'R'],  // row 7
  //     [10,8,24,1,'R'],  // row 8
  //     [9,9,15,1,'R'], [25,9,10,1,'R'],  // row 9
  //     [9,10,26,1,'R'],  // row 10
  //     [10,11,26,1,'R'],  // row 11
  //     [10,12,27,1,'R'],  // row 12
  //     [9,13,26,1,'R'],  // row 13
  //     [5,14,33,1,'R'], [38,14,5,1,'K'],  // row 14
  //     [4,15,37,1,'R'], [41,15,3,1,'K'],  // row 15
  //     [3,16,41,1,'R'], [44,16,1,1,'K'],  // row 16
  //     [1,17,44,1,'R'], [45,17,1,1,'K'],  // row 17
  //     [0,18,47,1,'R'],  // row 18
  //     [1,19,3,1,'K'], [4,19,44,1,'R'],  // row 19
  //     [1,20,13,1,'K'], [34,20,13,1,'K'],  // row 20
  //     [1,21,13,1,'K'], [34,21,13,1,'K'],  // row 21
  //     [1,22,13,1,'K'], [34,22,13,1,'K'],  // row 22
  //     [2,23,11,1,'K'], [35,23,11,1,'K'],  // row 23
  //     [3,24,9,1,'K'], [36,24,9,1,'K'],  // row 24
  //     [4,25,7,1,'K'], [37,25,7,1,'K'],  // row 25
  //     [5,26,5,1,'K'], [38,26,5,1,'K'],  // row 26
  //   ],
  // },
  'lav-25': {
    w:48, h:27,
    pivotCol:27, pivotRow:9,
    name:"LAV-25",
    description:"Eight-wheeled light armoured reconnaissance vehicle.",
    category:"wheeled_armoured_vehicle",
    era:"Cold War / modern",
    rects: [
      [20,5,11,1,'R'],  // row 5
      [19,6,13,1,'R'],  // row 6
      [18,7,16,1,'R'],  // row 7
      [17,8,18,1,'R'],  // row 8
      [17,9,10,1,'R'], [28,9,7,1,'R'],  // row 9
      [18,10,17,1,'R'],  // row 10
      [18,11,18,1,'R'],  // row 11
      [4,12,33,1,'R'],  // row 12
      [3,13,36,1,'R'],  // row 13
      [2,14,39,1,'R'],  // row 14
      [2,15,41,1,'R'],  // row 15
      [1,16,44,1,'R'],  // row 16
      [0,17,46,1,'R'],  // row 17
      [2,18,46,1,'R'],  // row 18
      [1,19,3,1,'K'], [4,19,40,1,'R'], [44,19,3,1,'K'],  // row 19
      [1,20,22,1,'K'], [25,20,22,1,'K'],  // row 20
      [1,21,22,1,'K'], [25,21,22,1,'K'],  // row 21
      [1,22,22,1,'K'], [25,22,22,1,'K'],  // row 22
      [1,23,22,1,'K'], [25,23,22,1,'K'],  // row 23
      [2,24,9,1,'K'], [13,24,9,1,'K'], [26,24,9,1,'K'], [37,24,9,1,'K'],  // row 24
      [3,25,7,1,'K'], [14,25,7,1,'K'], [27,25,7,1,'K'], [38,25,7,1,'K'],  // row 25
      [4,26,5,1,'K'], [15,26,5,1,'K'], [28,26,5,1,'K'], [39,26,5,1,'K'],  // row 26
    ],
  },
  'stryker-mgs': {
    w:48, h:27,
    pivotCol:27, pivotRow:11,
    name:"M1128 Stryker MGS",
    description:"American eight-wheeled direct-fire support vehicle with a low weapon mount.",
    category:"wheeled_fire_support",
    era:"Cold War / modern",
    rects: [
      [20,8,12,1,'R'],  // row 8
      [19,9,15,1,'R'],  // row 9
      [17,10,18,1,'R'],  // row 10
      [17,11,10,1,'R'], [28,11,9,1,'R'],  // row 11
      [17,12,20,1,'R'],  // row 12
      [4,13,33,1,'R'],  // row 13
      [3,14,37,1,'R'],  // row 14
      [2,15,41,1,'R'],  // row 15
      [1,16,43,1,'R'],  // row 16
      [0,17,45,1,'R'],  // row 17
      [2,18,45,1,'R'],  // row 18
      [1,19,3,1,'K'], [4,19,44,1,'R'],  // row 19
      [1,20,22,1,'K'], [25,20,22,1,'K'],  // row 20
      [1,21,22,1,'K'], [25,21,22,1,'K'],  // row 21
      [1,22,22,1,'K'], [25,22,22,1,'K'],  // row 22
      [1,23,22,1,'K'], [25,23,22,1,'K'],  // row 23
      [2,24,9,1,'K'], [13,24,9,1,'K'], [26,24,9,1,'K'], [37,24,9,1,'K'],  // row 24
      [3,25,7,1,'K'], [14,25,7,1,'K'], [27,25,7,1,'K'], [38,25,7,1,'K'],  // row 25
      [4,26,5,1,'K'], [15,26,5,1,'K'], [28,26,5,1,'K'], [39,26,5,1,'K'],  // row 26
    ],
  },
  'centauro': {
    w:48, h:27,
    pivotCol:22, pivotRow:10,
    name:"B1 Centauro",
    description:"Italian eight-wheeled fire-support and anti-armour vehicle.",
    category:"wheeled_tank_destroyer",
    era:"Cold War / modern",
    rects: [
      [12,6,14,1,'R'],  // row 6
      [8,7,20,1,'R'],  // row 7
      [3,8,28,1,'R'],  // row 8
      [3,9,30,1,'R'],  // row 9
      [3,10,19,1,'R'], [23,10,13,1,'R'],  // row 10
      [3,11,33,1,'R'],  // row 11
      [3,12,34,1,'R'],  // row 12
      [3,13,34,1,'R'],  // row 13
      [3,14,35,1,'R'],  // row 14
      [3,15,38,1,'R'],  // row 15
      [2,16,42,1,'R'],  // row 16
      [1,17,44,1,'R'],  // row 17
      [0,18,47,1,'R'],  // row 18
      [1,19,3,1,'K'], [4,19,44,1,'R'],  // row 19
      [1,20,22,1,'K'], [25,20,22,1,'K'],  // row 20
      [1,21,22,1,'K'], [25,21,22,1,'K'],  // row 21
      [1,22,22,1,'K'], [25,22,22,1,'K'],  // row 22
      [1,23,22,1,'K'], [25,23,22,1,'K'],  // row 23
      [2,24,9,1,'K'], [13,24,9,1,'K'], [26,24,9,1,'K'], [37,24,9,1,'K'],  // row 24
      [3,25,7,1,'K'], [14,25,7,1,'K'], [27,25,7,1,'K'], [38,25,7,1,'K'],  // row 25
      [4,26,5,1,'K'], [15,26,5,1,'K'], [28,26,5,1,'K'], [39,26,5,1,'K'],  // row 26
    ],
  },
  'amx-10rc': {
    w:48, h:27,
    pivotCol:24, pivotRow:10,
    name:"AMX-10 RC",
    description:"French six-wheeled reconnaissance and fire-support vehicle.",
    category:"wheeled_fire_support",
    era:"Cold War / modern",
    rects: [
      [13,6,14,1,'R'],  // row 6
      [12,7,19,1,'R'],  // row 7
      [11,8,24,1,'R'],  // row 8
      [9,9,27,1,'R'],  // row 9
      [8,10,16,1,'R'], [25,10,11,1,'R'],  // row 10
      [8,11,29,1,'R'],  // row 11
      [9,12,28,1,'R'],  // row 12
      [9,13,29,1,'R'],  // row 13
      [5,14,33,1,'R'],  // row 14
      [4,15,37,1,'R'],  // row 15
      [3,16,41,1,'R'],  // row 16
      [1,17,44,1,'R'],  // row 17
      [0,18,47,1,'R'],  // row 18
      [2,19,2,1,'K'], [4,19,44,1,'R'],  // row 19
      [2,20,11,1,'K'], [18,20,11,1,'K'], [35,20,11,1,'K'],  // row 20
      [2,21,11,1,'K'], [18,21,11,1,'K'], [35,21,11,1,'K'],  // row 21
      [2,22,11,1,'K'], [18,22,11,1,'K'], [35,22,11,1,'K'],  // row 22
      [2,23,11,1,'K'], [18,23,11,1,'K'], [35,23,11,1,'K'],  // row 23
      [3,24,9,1,'K'], [19,24,9,1,'K'], [36,24,9,1,'K'],  // row 24
      [4,25,7,1,'K'], [20,25,7,1,'K'], [37,25,7,1,'K'],  // row 25
      [5,26,5,1,'K'], [21,26,5,1,'K'], [38,26,5,1,'K'],  // row 26
    ],
  },
  'rooikat': {
    w:48, h:27,
    pivotCol:25, pivotRow:10,
    name:"Rooikat",
    description:"South African eight-wheeled armoured reconnaissance and fire-support vehicle.",
    category:"wheeled_fire_support",
    era:"Cold War / modern",
    rects: [
      [14,6,15,1,'R'],  // row 6
      [12,7,19,1,'R'],  // row 7
      [10,8,22,1,'R'],  // row 8
      [8,9,26,1,'R'],  // row 9
      [8,10,17,1,'R'], [26,10,9,1,'R'],  // row 10
      [8,11,29,1,'R'],  // row 11
      [9,12,28,1,'R'],  // row 12
      [9,13,27,1,'R'],  // row 13
      [5,14,32,1,'R'],  // row 14
      [4,15,36,1,'R'],  // row 15
      [3,16,41,1,'R'],  // row 16
      [1,17,44,1,'R'],  // row 17
      [0,18,47,1,'R'],  // row 18
      [1,19,3,1,'K'], [4,19,44,1,'R'],  // row 19
      [1,20,22,1,'K'], [25,20,22,1,'K'],  // row 20
      [1,21,22,1,'K'], [25,21,22,1,'K'],  // row 21
      [1,22,22,1,'K'], [25,22,22,1,'K'],  // row 22
      [1,23,22,1,'K'], [25,23,22,1,'K'],  // row 23
      [2,24,9,1,'K'], [13,24,9,1,'K'], [26,24,9,1,'K'], [37,24,9,1,'K'],  // row 24
      [3,25,7,1,'K'], [14,25,7,1,'K'], [27,25,7,1,'K'], [38,25,7,1,'K'],  // row 25
      [4,26,5,1,'K'], [15,26,5,1,'K'], [28,26,5,1,'K'], [39,26,5,1,'K'],  // row 26
    ],
  },
  'type-16-mcv': {
    w:48, h:27,
    pivotCol:25, pivotRow:10,
    name:"Type 16 Maneuver Combat Vehicle",
    description:"Japanese eight-wheeled mobile fire-support vehicle.",
    category:"wheeled_fire_support",
    era:"Cold War / modern",
    rects: [
      [13,6,17,1,'R'],  // row 6
      [10,7,22,1,'R'],  // row 7
      [6,8,28,1,'R'],  // row 8
      [6,9,30,1,'R'],  // row 9
      [6,10,19,1,'R'], [26,10,12,1,'R'],  // row 10
      [7,11,32,1,'R'],  // row 11
      [7,12,32,1,'R'],  // row 12
      [5,13,35,1,'R'],  // row 13
      [4,14,36,1,'R'],  // row 14
      [3,15,39,1,'R'],  // row 15
      [2,16,42,1,'R'],  // row 16
      [1,17,44,1,'R'],  // row 17
      [0,18,47,1,'R'],  // row 18
      [1,19,3,1,'K'], [4,19,44,1,'R'],  // row 19
      [1,20,22,1,'K'], [25,20,22,1,'K'],  // row 20
      [1,21,22,1,'K'], [25,21,22,1,'K'],  // row 21
      [1,22,22,1,'K'], [25,22,22,1,'K'],  // row 22
      [1,23,22,1,'K'], [25,23,22,1,'K'],  // row 23
      [2,24,9,1,'K'], [13,24,9,1,'K'], [26,24,9,1,'K'], [37,24,9,1,'K'],  // row 24
      [3,25,7,1,'K'], [14,25,7,1,'K'], [27,25,7,1,'K'], [38,25,7,1,'K'],  // row 25
      [4,26,5,1,'K'], [15,26,5,1,'K'], [28,26,5,1,'K'], [39,26,5,1,'K'],  // row 26
    ],
  },

};

const BALLOON_SPRITES = {
  'carnival-stripes': {
    w:48, h:56, name:"Carnival Stripes", description:"Traditional balloon with warm red and golden yellow alternating fabric gores.", category:"hot_air_balloon", era:"Modern",
    ropeAnchors:[{x:17,y:55}, {x:21,y:55}, {x:26,y:55}, {x:30,y:55}],
    rects:[
      [20, 0, 8, 1, '#51302B'], [16, 1, 4, 1, '#51302B'], [20, 1, 2, 1, '#F45B4F'], [22, 1, 1, 2, '#FFE07B'],
      [23, 1, 1, 2, '#F3BB3E'], [24, 1, 2, 2, '#D9383B'], [26, 1, 2, 1, '#F3BB3E'], [28, 1, 4, 1, '#51302B'],
      [14, 2, 2, 1, '#51302B'], [16, 2, 1, 1, '#D9383B'], [17, 2, 2, 1, '#FFE07B'], [19, 2, 3, 1, '#F45B4F'],
      [26, 2, 3, 2, '#F3BB3E'], [29, 2, 1, 1, '#D9383B'], [30, 2, 1, 1, '#9A272E'], [31, 2, 1, 1, '#B77D22'],
      [32, 2, 2, 1, '#51302B'], [11, 3, 3, 1, '#51302B'], [14, 3, 3, 2, '#FFE07B'], [17, 3, 3, 1, '#F45B4F'],
      [20, 3, 2, 1, '#FFE07B'], [22, 3, 1, 1, '#F3BB3E'], [23, 3, 3, 1, '#D9383B'], [29, 3, 2, 1, '#D9383B'],
      [31, 3, 1, 1, '#9A272E'], [32, 3, 2, 1, '#B77D22'], [34, 3, 2, 1, '#51302B'], [10, 4, 1, 1, '#51302B'],
      [11, 4, 3, 1, '#D9383B'], [17, 4, 4, 1, '#F45B4F'], [21, 4, 1, 1, '#FFE07B'], [22, 4, 2, 2, '#F3BB3E'],
      [24, 4, 3, 1, '#D9383B'], [27, 4, 4, 1, '#F3BB3E'], [31, 4, 2, 2, '#D9383B'], [33, 4, 1, 1, '#9A272E'],
      [34, 4, 2, 1, '#B77D22'], [36, 4, 2, 1, '#51302B'], [9, 5, 1, 1, '#51302B'], [10, 5, 3, 1, '#D9383B'],
      [13, 5, 4, 1, '#FFE07B'], [17, 5, 3, 1, '#F45B4F'], [20, 5, 2, 1, '#FFE07B'], [24, 5, 4, 1, '#D9383B'],
      [28, 5, 3, 1, '#F3BB3E'], [33, 5, 2, 1, '#9A272E'], [35, 5, 3, 1, '#B77D22'], [38, 5, 1, 1, '#51302B'],
      [7, 6, 2, 1, '#51302B'], [9, 6, 2, 1, '#D9383B'], [11, 6, 4, 2, '#FFE07B'], [15, 6, 4, 2, '#F45B4F'],
      [19, 6, 2, 4, '#FFE07B'], [21, 6, 2, 5, '#F3BB3E'], [23, 6, 4, 1, '#D9383B'], [27, 6, 4, 1, '#F3BB3E'],
      [31, 6, 3, 1, '#D9383B'], [34, 6, 1, 1, '#9A272E'], [35, 6, 4, 1, '#B77D22'], [39, 6, 1, 1, '#51302B'],
      [6, 7, 1, 1, '#51302B'], [7, 7, 4, 1, '#D9383B'], [23, 7, 5, 4, '#D9383B'], [28, 7, 4, 2, '#F3BB3E'],
      [32, 7, 2, 1, '#D9383B'], [34, 7, 2, 1, '#9A272E'], [36, 7, 4, 1, '#B77D22'], [40, 7, 1, 1, '#51302B'],
      [5, 8, 1, 1, '#51302B'], [6, 8, 4, 1, '#D9383B'], [10, 8, 4, 1, '#FFE07B'], [14, 8, 5, 2, '#F45B4F'],
      [32, 8, 3, 1, '#D9383B'], [35, 8, 2, 1, '#9A272E'], [37, 8, 4, 1, '#B77D22'], [41, 8, 1, 1, '#51302B'],
      [4, 9, 1, 1, '#51302B'], [5, 9, 4, 1, '#D9383B'], [9, 9, 5, 1, '#FFE07B'], [28, 9, 5, 2, '#F3BB3E'],
      [33, 9, 3, 2, '#D9383B'], [36, 9, 2, 2, '#9A272E'], [38, 9, 4, 1, '#B77D22'], [42, 9, 1, 1, '#51302B'],
      [3, 10, 1, 2, '#51302B'], [4, 10, 4, 1, '#D9383B'], [8, 10, 5, 1, '#FFE07B'], [13, 10, 5, 1, '#F45B4F'],
      [18, 10, 3, 1, '#FFE07B'], [38, 10, 5, 1, '#B77D22'], [43, 10, 1, 1, '#51302B'], [4, 11, 3, 1, '#9A272E'],
      [7, 11, 1, 1, '#D9383B'], [8, 11, 1, 1, '#F45B4F'], [9, 11, 5, 1, '#FFE07B'], [14, 11, 5, 1, '#F45B4F'],
      [19, 11, 2, 1, '#FFE07B'], [21, 11, 3, 1, '#F3BB3E'], [24, 11, 5, 1, '#D9383B'], [29, 11, 5, 2, '#F3BB3E'],
      [34, 11, 3, 2, '#D9383B'], [37, 11, 2, 2, '#9A272E'], [39, 11, 5, 2, '#B77D22'], [44, 11, 1, 2, '#51302B'],
      [2, 12, 1, 2, '#51302B'], [3, 12, 3, 2, '#9A272E'], [6, 12, 2, 2, '#D9383B'], [8, 12, 5, 2, '#FFE07B'],
      [13, 12, 5, 1, '#F45B4F'], [18, 12, 3, 1, '#FFE07B'], [21, 12, 2, 1, '#F3BB3E'], [23, 12, 6, 1, '#D9383B'],
      [13, 13, 6, 1, '#F45B4F'], [19, 13, 2, 1, '#FFE07B'], [21, 13, 3, 1, '#F3BB3E'], [24, 13, 5, 1, '#D9383B'],
      [29, 13, 6, 1, '#F3BB3E'], [35, 13, 3, 1, '#D9383B'], [38, 13, 2, 2, '#9A272E'], [40, 13, 5, 2, '#B77D22'],
      [45, 13, 1, 2, '#51302B'], [1, 14, 1, 3, '#51302B'], [2, 14, 3, 1, '#9A272E'], [5, 14, 2, 1, '#D9383B'],
      [7, 14, 5, 1, '#FFE07B'], [12, 14, 6, 1, '#F45B4F'], [18, 14, 2, 1, '#FFE07B'], [20, 14, 3, 1, '#F3BB3E'],
      [23, 14, 6, 1, '#D9383B'], [29, 14, 5, 1, '#F3BB3E'], [34, 14, 4, 1, '#D9383B'], [2, 15, 4, 2, '#9A272E'],
      [6, 15, 1, 2, '#D9383B'], [7, 15, 6, 2, '#FFE07B'], [13, 15, 5, 2, '#F45B4F'], [18, 15, 3, 2, '#FFE07B'],
      [21, 15, 3, 2, '#F3BB3E'], [24, 15, 6, 2, '#D9383B'], [30, 15, 5, 2, '#F3BB3E'], [35, 15, 3, 3, '#D9383B'],
      [38, 15, 3, 3, '#9A272E'], [41, 15, 5, 3, '#B77D22'], [46, 15, 1, 3, '#51302B'], [0, 17, 1, 11, '#51302B'],
      [1, 17, 4, 11, '#9A272E'], [5, 17, 1, 11, '#D9383B'], [6, 17, 6, 11, '#FFE07B'], [12, 17, 6, 11, '#F45B4F'],
      [18, 17, 2, 1, '#FFE07B'], [20, 17, 3, 1, '#F3BB3E'], [23, 17, 6, 1, '#D9383B'], [29, 17, 6, 1, '#F3BB3E'],
      [18, 18, 3, 8, '#FFE07B'], [21, 18, 3, 8, '#F3BB3E'], [24, 18, 6, 8, '#D9383B'], [30, 18, 6, 8, '#F3BB3E'],
      [36, 18, 3, 8, '#D9383B'], [39, 18, 3, 8, '#9A272E'], [42, 18, 5, 8, '#B77D22'], [47, 18, 1, 8, '#51302B'],
      [18, 26, 2, 2, '#FFE07B'], [20, 26, 3, 2, '#F3BB3E'], [23, 26, 6, 2, '#D9383B'], [29, 26, 6, 2, '#F3BB3E'],
      [35, 26, 3, 4, '#D9383B'], [38, 26, 3, 4, '#9A272E'], [41, 26, 5, 4, '#B77D22'], [46, 26, 1, 4, '#51302B'],
      [1, 28, 1, 3, '#51302B'], [2, 28, 4, 2, '#9A272E'], [6, 28, 1, 2, '#D9383B'], [7, 28, 6, 2, '#FFE07B'],
      [13, 28, 5, 2, '#F45B4F'], [18, 28, 3, 2, '#FFE07B'], [21, 28, 3, 2, '#F3BB3E'], [24, 28, 6, 2, '#D9383B'],
      [30, 28, 5, 2, '#F3BB3E'], [2, 30, 3, 1, '#9A272E'], [5, 30, 2, 1, '#D9383B'], [7, 30, 5, 1, '#FFE07B'],
      [12, 30, 6, 1, '#F45B4F'], [18, 30, 2, 1, '#FFE07B'], [20, 30, 3, 1, '#F3BB3E'], [23, 30, 6, 1, '#D9383B'],
      [29, 30, 5, 1, '#F3BB3E'], [34, 30, 4, 1, '#D9383B'], [38, 30, 2, 3, '#9A272E'], [40, 30, 5, 3, '#B77D22'],
      [45, 30, 1, 3, '#51302B'], [2, 31, 1, 3, '#51302B'], [3, 31, 3, 3, '#9A272E'], [6, 31, 2, 3, '#D9383B'],
      [8, 31, 5, 3, '#FFE07B'], [13, 31, 6, 2, '#F45B4F'], [19, 31, 2, 2, '#FFE07B'], [21, 31, 3, 2, '#F3BB3E'],
      [24, 31, 5, 2, '#D9383B'], [29, 31, 6, 2, '#F3BB3E'], [35, 31, 3, 2, '#D9383B'], [13, 33, 5, 1, '#F45B4F'],
      [18, 33, 3, 1, '#FFE07B'], [21, 33, 2, 1, '#F3BB3E'], [23, 33, 6, 1, '#D9383B'], [29, 33, 5, 2, '#F3BB3E'],
      [34, 33, 3, 2, '#D9383B'], [37, 33, 2, 2, '#9A272E'], [39, 33, 5, 2, '#B77D22'], [44, 33, 1, 2, '#51302B'],
      [3, 34, 1, 2, '#51302B'], [4, 34, 3, 2, '#9A272E'], [7, 34, 1, 2, '#D9383B'], [8, 34, 1, 1, '#F45B4F'],
      [9, 34, 5, 1, '#FFE07B'], [14, 34, 5, 1, '#F45B4F'], [19, 34, 2, 1, '#FFE07B'], [21, 34, 3, 1, '#F3BB3E'],
      [24, 34, 5, 1, '#D9383B'], [8, 35, 5, 1, '#FFE07B'], [13, 35, 5, 1, '#F45B4F'], [18, 35, 3, 1, '#FFE07B'],
      [21, 35, 2, 1, '#F3BB3E'], [23, 35, 5, 1, '#D9383B'], [28, 35, 5, 1, '#F3BB3E'], [33, 35, 3, 1, '#D9383B'],
      [36, 35, 2, 1, '#9A272E'], [38, 35, 5, 1, '#B77D22'], [43, 35, 1, 2, '#51302B'], [4, 36, 1, 1, '#51302B'],
      [5, 36, 3, 1, '#9A272E'], [8, 36, 1, 1, '#D9383B'], [9, 36, 5, 1, '#FFE07B'], [14, 36, 5, 1, '#F45B4F'],
      [19, 36, 2, 3, '#FFE07B'], [21, 36, 3, 2, '#F3BB3E'], [24, 36, 5, 2, '#D9383B'], [29, 36, 5, 1, '#F3BB3E'],
      [34, 36, 2, 1, '#D9383B'], [36, 36, 3, 1, '#9A272E'], [39, 36, 4, 1, '#B77D22'], [5, 37, 1, 2, '#51302B'],
      [6, 37, 3, 2, '#9A272E'], [9, 37, 1, 2, '#D9383B'], [10, 37, 5, 1, '#FFE07B'], [15, 37, 4, 1, '#F45B4F'],
      [29, 37, 4, 1, '#F3BB3E'], [33, 37, 3, 1, '#D9383B'], [36, 37, 2, 1, '#9A272E'], [38, 37, 4, 1, '#B77D22'],
      [42, 37, 1, 1, '#51302B'], [10, 38, 4, 1, '#FFE07B'], [14, 38, 5, 1, '#F45B4F'], [21, 38, 2, 1, '#F3BB3E'],
      [23, 38, 5, 1, '#D9383B'], [28, 38, 4, 1, '#F3BB3E'], [32, 38, 3, 1, '#D9383B'], [35, 38, 2, 2, '#9A272E'],
      [37, 38, 4, 2, '#B77D22'], [41, 38, 1, 2, '#51302B'], [6, 39, 1, 1, '#51302B'], [7, 39, 3, 1, '#9A272E'],
      [10, 39, 1, 3, '#D9383B'], [11, 39, 4, 1, '#FFE07B'], [15, 39, 5, 1, '#F45B4F'], [20, 39, 2, 2, '#FFE07B'],
      [22, 39, 2, 2, '#F3BB3E'], [24, 39, 4, 2, '#D9383B'], [28, 39, 5, 1, '#F3BB3E'], [33, 39, 2, 1, '#D9383B'],
      [7, 40, 1, 2, '#51302B'], [8, 40, 2, 2, '#9A272E'], [11, 40, 1, 1, '#F45B4F'], [12, 40, 4, 1, '#FFE07B'],
      [16, 40, 4, 1, '#F45B4F'], [28, 40, 4, 1, '#F3BB3E'], [32, 40, 3, 1, '#D9383B'], [35, 40, 1, 1, '#9A272E'],
      [36, 40, 4, 1, '#B77D22'], [40, 40, 1, 1, '#51302B'], [11, 41, 4, 1, '#FFE07B'], [15, 41, 4, 1, '#F45B4F'],
      [19, 41, 2, 1, '#FFE07B'], [21, 41, 2, 2, '#F3BB3E'], [23, 41, 4, 2, '#D9383B'], [27, 41, 4, 2, '#F3BB3E'],
      [31, 41, 3, 1, '#D9383B'], [34, 41, 1, 1, '#9A272E'], [35, 41, 4, 1, '#B77D22'], [39, 41, 1, 1, '#51302B'],
      [8, 42, 1, 1, '#51302B'], [9, 42, 2, 1, '#9A272E'], [11, 42, 1, 1, '#D9383B'], [12, 42, 4, 1, '#FFE07B'],
      [16, 42, 4, 1, '#F45B4F'], [20, 42, 1, 1, '#FFE07B'], [31, 42, 2, 3, '#D9383B'], [33, 42, 2, 2, '#9A272E'],
      [35, 42, 3, 2, '#B77D22'], [38, 42, 1, 2, '#51302B'], [9, 43, 1, 1, '#51302B'], [10, 43, 2, 1, '#9A272E'],
      [12, 43, 1, 1, '#D9383B'], [13, 43, 4, 1, '#FFE07B'], [17, 43, 3, 1, '#F45B4F'], [20, 43, 2, 1, '#FFE07B'],
      [22, 43, 2, 1, '#F3BB3E'], [24, 43, 4, 1, '#D9383B'], [28, 43, 3, 1, '#F3BB3E'], [10, 44, 1, 1, '#51302B'],
      [11, 44, 2, 1, '#9A272E'], [13, 44, 1, 1, '#D9383B'], [14, 44, 3, 1, '#F3BB3E'], [17, 44, 4, 1, '#D9383B'],
      [21, 44, 3, 4, '#F3BB3E'], [24, 44, 3, 4, '#D9383B'], [27, 44, 4, 1, '#F3BB3E'], [33, 44, 1, 1, '#9A272E'],
      [34, 44, 3, 1, '#B77D22'], [37, 44, 1, 1, '#51302B'], [11, 45, 1, 1, '#51302B'], [12, 45, 2, 1, '#9A272E'],
      [14, 45, 1, 1, '#D9383B'], [15, 45, 3, 2, '#F3BB3E'], [18, 45, 3, 2, '#D9383B'], [27, 45, 3, 2, '#F3BB3E'],
      [30, 45, 2, 1, '#D9383B'], [32, 45, 1, 1, '#9A272E'], [33, 45, 3, 1, '#B77D22'], [36, 45, 1, 1, '#51302B'],
      [12, 46, 1, 1, '#51302B'], [13, 46, 2, 1, '#9A272E'], [30, 46, 1, 1, '#D9383B'], [31, 46, 2, 1, '#9A272E'],
      [33, 46, 2, 1, '#B77D22'], [35, 46, 1, 1, '#51302B'], [13, 47, 1, 1, '#51302B'], [14, 47, 1, 1, '#9A272E'],
      [15, 47, 1, 1, '#D9383B'], [16, 47, 3, 1, '#F3BB3E'], [19, 47, 2, 1, '#D9383B'], [27, 47, 2, 1, '#F3BB3E'],
      [29, 47, 2, 1, '#D9383B'], [31, 47, 1, 1, '#9A272E'], [32, 47, 2, 1, '#B77D22'], [34, 47, 1, 1, '#51302B'],
      [14, 48, 1, 1, '#51302B'], [15, 48, 1, 1, '#9A272E'], [16, 48, 1, 1, '#D9383B'], [17, 48, 2, 1, '#F3BB3E'],
      [19, 48, 3, 1, '#D9383B'], [22, 48, 2, 3, '#F3BB3E'], [24, 48, 2, 3, '#D9383B'], [26, 48, 3, 1, '#F3BB3E'],
      [29, 48, 1, 1, '#D9383B'], [30, 48, 1, 1, '#9A272E'], [31, 48, 2, 1, '#B77D22'], [33, 48, 1, 1, '#51302B'],
      [15, 49, 1, 1, '#51302B'], [16, 49, 1, 1, '#9A272E'], [17, 49, 1, 1, '#D9383B'], [18, 49, 2, 2, '#F3BB3E'],
      [20, 49, 2, 2, '#D9383B'], [26, 49, 2, 2, '#F3BB3E'], [28, 49, 1, 2, '#D9383B'], [29, 49, 1, 2, '#9A272E'],
      [30, 49, 2, 1, '#B77D22'], [32, 49, 1, 1, '#51302B'], [16, 50, 1, 1, '#51302B'], [17, 50, 1, 1, '#9A272E'],
      [30, 50, 1, 1, '#B77D22'], [31, 50, 1, 1, '#51302B'], [17, 51, 1, 2, '#51302B'], [18, 51, 1, 2, '#693624'],
      [19, 51, 9, 2, '#AA6636'], [28, 51, 2, 2, '#693624'], [30, 51, 1, 3, '#51302B'], [16, 53, 1, 3, '#51302B'],
      [17, 53, 13, 1, '#693624'], [17, 54, 14, 1, '#693624'], [31, 54, 1, 2, '#51302B'], [18, 55, 3, 1, '#51302B'],
      [22, 55, 4, 1, '#51302B'], [27, 55, 3, 1, '#51302B'],
    ],
  },
  'rainbow-festival': {
    w:48, h:56, name:"Rainbow Festival", description:"Bright multicoloured vertical gores with a dark blue skirt.", category:"hot_air_balloon", era:"Modern",
    ropeAnchors:[{x:17,y:55}, {x:20,y:55}, {x:22,y:55}, {x:25,y:55}, {x:27,y:55}, {x:30,y:55}],
    rects:[
      [20, 0, 8, 1, '#34304B'], [16, 1, 4, 1, '#34304B'], [20, 1, 1, 1, '#FFA344'], [21, 1, 3, 1, '#F9DA51'],
      [24, 1, 2, 1, '#56C69A'], [26, 1, 2, 1, '#4BAEE0'], [28, 1, 4, 1, '#34304B'], [13, 2, 3, 1, '#34304B'],
      [16, 2, 1, 1, '#EF5361'], [17, 2, 3, 1, '#FFA344'], [20, 2, 3, 1, '#F9DA51'], [23, 2, 4, 1, '#56C69A'],
      [27, 2, 3, 1, '#4BAEE0'], [30, 2, 2, 1, '#674A93'], [32, 2, 2, 1, '#34304B'], [11, 3, 2, 1, '#34304B'],
      [13, 3, 3, 1, '#EF5361'], [16, 3, 4, 1, '#FFA344'], [20, 3, 4, 1, '#F9DA51'], [24, 3, 4, 1, '#56C69A'],
      [28, 3, 4, 2, '#4BAEE0'], [32, 3, 2, 1, '#674A93'], [34, 3, 3, 1, '#34304B'], [9, 4, 2, 1, '#34304B'],
      [11, 4, 3, 1, '#EF5361'], [14, 4, 5, 2, '#FFA344'], [19, 4, 4, 1, '#F9DA51'], [23, 4, 5, 1, '#56C69A'],
      [32, 4, 1, 1, '#286A92'], [33, 4, 4, 1, '#674A93'], [37, 4, 1, 1, '#34304B'], [8, 5, 1, 1, '#34304B'],
      [9, 5, 5, 1, '#EF5361'], [19, 5, 5, 1, '#F9DA51'], [24, 5, 5, 1, '#56C69A'], [29, 5, 5, 2, '#4BAEE0'],
      [34, 5, 4, 1, '#674A93'], [38, 5, 2, 1, '#34304B'], [6, 6, 2, 1, '#34304B'], [8, 6, 4, 1, '#EF5361'],
      [12, 6, 6, 1, '#FFA344'], [18, 6, 5, 1, '#F9DA51'], [23, 6, 6, 2, '#56C69A'], [34, 6, 1, 1, '#286A92'],
      [35, 6, 5, 1, '#674A93'], [40, 6, 1, 1, '#34304B'], [5, 7, 1, 2, '#34304B'], [6, 7, 5, 1, '#EF5361'],
      [11, 7, 6, 1, '#FFA344'], [17, 7, 6, 1, '#F9DA51'], [29, 7, 6, 1, '#4BAEE0'], [35, 7, 6, 1, '#674A93'],
      [41, 7, 1, 1, '#34304B'], [6, 8, 6, 1, '#EF5361'], [12, 8, 6, 1, '#FFA344'], [18, 8, 6, 1, '#F9DA51'],
      [24, 8, 6, 2, '#56C69A'], [30, 8, 6, 2, '#4BAEE0'], [36, 8, 6, 1, '#674A93'], [42, 8, 1, 1, '#34304B'],
      [4, 9, 1, 1, '#34304B'], [5, 9, 6, 1, '#EF5361'], [11, 9, 6, 1, '#FFA344'], [17, 9, 7, 2, '#F9DA51'],
      [36, 9, 1, 1, '#286A92'], [37, 9, 6, 1, '#674A93'], [43, 9, 1, 1, '#34304B'], [3, 10, 1, 1, '#34304B'],
      [4, 10, 6, 1, '#EF5361'], [10, 10, 7, 1, '#FFA344'], [24, 10, 7, 1, '#56C69A'], [31, 10, 6, 1, '#4BAEE0'],
      [37, 10, 1, 1, '#286A92'], [38, 10, 6, 1, '#674A93'], [44, 10, 1, 2, '#34304B'], [2, 11, 1, 2, '#34304B'],
      [3, 11, 3, 2, '#A13549'], [6, 11, 3, 1, '#EF5361'], [9, 11, 7, 1, '#FFA344'], [16, 11, 7, 1, '#F9DA51'],
      [23, 11, 7, 1, '#56C69A'], [30, 11, 7, 1, '#4BAEE0'], [37, 11, 7, 1, '#674A93'], [6, 12, 4, 1, '#EF5361'],
      [10, 12, 7, 1, '#FFA344'], [17, 12, 7, 1, '#F9DA51'], [24, 12, 7, 1, '#56C69A'], [31, 12, 7, 5, '#4BAEE0'],
      [38, 12, 7, 2, '#674A93'], [45, 12, 1, 2, '#34304B'], [1, 13, 1, 2, '#34304B'], [2, 13, 3, 1, '#A13549'],
      [5, 13, 4, 1, '#EF5361'], [9, 13, 7, 2, '#FFA344'], [16, 13, 7, 1, '#F9DA51'], [23, 13, 8, 1, '#56C69A'],
      [2, 14, 4, 1, '#A13549'], [6, 14, 3, 1, '#EF5361'], [16, 14, 8, 1, '#F9DA51'], [24, 14, 7, 1, '#56C69A'],
      [38, 14, 1, 3, '#286A92'], [39, 14, 7, 3, '#674A93'], [46, 14, 1, 3, '#34304B'], [0, 15, 1, 13, '#34304B'],
      [1, 15, 4, 13, '#A13549'], [5, 15, 3, 13, '#EF5361'], [8, 15, 8, 13, '#FFA344'], [16, 15, 7, 2, '#F9DA51'],
      [23, 15, 8, 2, '#56C69A'], [16, 17, 8, 10, '#F9DA51'], [24, 17, 8, 10, '#56C69A'], [32, 17, 7, 10, '#4BAEE0'],
      [39, 17, 1, 10, '#286A92'], [40, 17, 7, 10, '#674A93'], [47, 17, 1, 10, '#34304B'], [16, 27, 7, 1, '#F9DA51'],
      [23, 27, 8, 1, '#56C69A'], [31, 27, 7, 6, '#4BAEE0'], [38, 27, 1, 4, '#286A92'], [39, 27, 7, 4, '#674A93'],
      [46, 27, 1, 4, '#34304B'], [1, 28, 1, 4, '#34304B'], [2, 28, 4, 3, '#A13549'], [6, 28, 3, 3, '#EF5361'],
      [9, 28, 7, 4, '#FFA344'], [16, 28, 8, 3, '#F9DA51'], [24, 28, 7, 3, '#56C69A'], [2, 31, 3, 1, '#A13549'],
      [5, 31, 4, 1, '#EF5361'], [16, 31, 7, 1, '#F9DA51'], [23, 31, 8, 1, '#56C69A'], [38, 31, 7, 2, '#674A93'],
      [45, 31, 1, 2, '#34304B'], [2, 32, 1, 2, '#34304B'], [3, 32, 3, 2, '#A13549'], [6, 32, 4, 1, '#EF5361'],
      [10, 32, 7, 1, '#FFA344'], [17, 32, 7, 1, '#F9DA51'], [24, 32, 7, 1, '#56C69A'], [6, 33, 3, 1, '#EF5361'],
      [9, 33, 7, 1, '#FFA344'], [16, 33, 7, 1, '#F9DA51'], [23, 33, 7, 1, '#56C69A'], [30, 33, 7, 1, '#4BAEE0'],
      [37, 33, 7, 1, '#674A93'], [44, 33, 1, 2, '#34304B'], [3, 34, 1, 2, '#34304B'], [4, 34, 3, 2, '#A13549'],
      [7, 34, 3, 2, '#EF5361'], [10, 34, 7, 2, '#FFA344'], [17, 34, 7, 1, '#F9DA51'], [24, 34, 7, 1, '#56C69A'],
      [31, 34, 6, 1, '#4BAEE0'], [37, 34, 1, 1, '#286A92'], [38, 34, 6, 1, '#674A93'], [17, 35, 6, 1, '#F9DA51'],
      [23, 35, 7, 1, '#56C69A'], [30, 35, 6, 3, '#4BAEE0'], [36, 35, 1, 2, '#286A92'], [37, 35, 6, 2, '#674A93'],
      [43, 35, 1, 2, '#34304B'], [4, 36, 1, 2, '#34304B'], [5, 36, 3, 2, '#A13549'], [8, 36, 3, 2, '#EF5361'],
      [11, 36, 6, 3, '#FFA344'], [17, 36, 7, 1, '#F9DA51'], [24, 36, 6, 1, '#56C69A'], [17, 37, 6, 2, '#F9DA51'],
      [23, 37, 7, 1, '#56C69A'], [36, 37, 6, 1, '#674A93'], [42, 37, 1, 1, '#34304B'], [5, 38, 1, 1, '#34304B'],
      [6, 38, 3, 1, '#A13549'], [9, 38, 2, 1, '#EF5361'], [23, 38, 6, 1, '#56C69A'], [29, 38, 6, 1, '#4BAEE0'],
      [35, 38, 6, 1, '#674A93'], [41, 38, 1, 2, '#34304B'], [6, 39, 1, 1, '#34304B'], [7, 39, 3, 1, '#A13549'],
      [10, 39, 2, 1, '#EF5361'], [12, 39, 6, 1, '#FFA344'], [18, 39, 6, 2, '#F9DA51'], [24, 39, 6, 1, '#56C69A'],
      [30, 39, 5, 1, '#4BAEE0'], [35, 39, 1, 1, '#286A92'], [36, 39, 5, 1, '#674A93'], [7, 40, 1, 2, '#34304B'],
      [8, 40, 2, 2, '#A13549'], [10, 40, 3, 2, '#EF5361'], [13, 40, 5, 3, '#FFA344'], [24, 40, 5, 1, '#56C69A'],
      [29, 40, 6, 1, '#4BAEE0'], [35, 40, 5, 1, '#674A93'], [40, 40, 1, 1, '#34304B'], [18, 41, 5, 2, '#F9DA51'],
      [23, 41, 6, 1, '#56C69A'], [29, 41, 5, 1, '#4BAEE0'], [34, 41, 5, 1, '#674A93'], [39, 41, 1, 1, '#34304B'],
      [8, 42, 1, 1, '#34304B'], [9, 42, 2, 1, '#A13549'], [11, 42, 2, 1, '#EF5361'], [23, 42, 5, 1, '#56C69A'],
      [28, 42, 5, 1, '#4BAEE0'], [33, 42, 5, 1, '#674A93'], [38, 42, 1, 2, '#34304B'], [9, 43, 1, 1, '#34304B'],
      [10, 43, 2, 1, '#A13549'], [12, 43, 2, 1, '#EF5361'], [14, 43, 5, 1, '#FFA344'], [19, 43, 5, 2, '#F9DA51'],
      [24, 43, 5, 1, '#56C69A'], [29, 43, 4, 1, '#4BAEE0'], [33, 43, 1, 1, '#286A92'], [34, 43, 4, 1, '#674A93'],
      [10, 44, 1, 2, '#34304B'], [11, 44, 2, 2, '#A13549'], [13, 44, 2, 2, '#EF5361'], [15, 44, 4, 3, '#FFA344'],
      [24, 44, 4, 1, '#56C69A'], [28, 44, 5, 1, '#4BAEE0'], [33, 44, 4, 1, '#674A93'], [37, 44, 1, 1, '#34304B'],
      [19, 45, 4, 2, '#F9DA51'], [23, 45, 5, 1, '#56C69A'], [28, 45, 4, 1, '#4BAEE0'], [32, 45, 4, 1, '#674A93'],
      [36, 45, 1, 1, '#34304B'], [11, 46, 1, 1, '#34304B'], [12, 46, 2, 1, '#A13549'], [14, 46, 1, 1, '#EF5361'],
      [23, 46, 4, 2, '#56C69A'], [27, 46, 4, 2, '#4BAEE0'], [31, 46, 4, 1, '#674A93'], [35, 46, 1, 1, '#34304B'],
      [12, 47, 2, 1, '#34304B'], [14, 47, 2, 1, '#EF5361'], [16, 47, 4, 1, '#FFA344'], [20, 47, 3, 1, '#F9DA51'],
      [31, 47, 3, 1, '#674A93'], [34, 47, 1, 1, '#34304B'], [14, 48, 1, 1, '#34304B'], [15, 48, 1, 1, '#A13549'],
      [16, 48, 2, 1, '#EF5361'], [18, 48, 3, 2, '#FFA344'], [21, 48, 3, 3, '#F9DA51'], [24, 48, 3, 2, '#56C69A'],
      [27, 48, 3, 1, '#4BAEE0'], [30, 48, 3, 1, '#674A93'], [33, 48, 1, 1, '#34304B'], [15, 49, 1, 1, '#34304B'],
      [16, 49, 1, 1, '#A13549'], [17, 49, 1, 1, '#EF5361'], [27, 49, 2, 1, '#4BAEE0'], [29, 49, 1, 1, '#286A92'],
      [30, 49, 2, 1, '#674A93'], [32, 49, 1, 1, '#34304B'], [16, 50, 1, 6, '#34304B'], [17, 50, 1, 1, '#A13549'],
      [18, 50, 1, 1, '#EF5361'], [19, 50, 2, 1, '#FFA344'], [24, 50, 2, 1, '#56C69A'], [26, 50, 3, 1, '#4BAEE0'],
      [29, 50, 2, 1, '#674A93'], [31, 50, 1, 6, '#34304B'], [17, 51, 1, 2, '#303D72'], [18, 51, 11, 2, '#4B568F'],
      [29, 51, 2, 2, '#303D72'], [17, 53, 14, 2, '#303D72'], [18, 55, 2, 1, '#34304B'], [21, 55, 1, 1, '#34304B'],
      [23, 55, 2, 1, '#34304B'], [26, 55, 1, 1, '#34304B'], [28, 55, 2, 1, '#34304B'],
    ],
  },
  'blue-diamond': {
    w:48, h:56, name:"Blue Diamond", description:"A blue-and-ivory balloon with a repeating diamond-shaped fabric pattern.", category:"hot_air_balloon", era:"Modern",
    ropeAnchors:[{x:17,y:55}, {x:21,y:55}, {x:26,y:55}, {x:30,y:55}],
    rects:[
      [20, 0, 8, 1, '#213752'], [16, 1, 4, 1, '#213752'], [20, 1, 1, 2, '#78B5E1'], [21, 1, 2, 2, '#FFF7E6'],
      [23, 1, 1, 1, '#4387BD'], [24, 1, 2, 1, '#E6E8DB'], [26, 1, 1, 1, '#4387BD'], [27, 1, 1, 1, '#E6E8DB'],
      [28, 1, 3, 1, '#213752'], [14, 2, 2, 1, '#213752'], [16, 2, 1, 1, '#4387BD'], [17, 2, 3, 1, '#FFF7E6'],
      [23, 2, 2, 3, '#4387BD'], [25, 2, 2, 1, '#E6E8DB'], [27, 2, 1, 1, '#4387BD'], [28, 2, 2, 1, '#E6E8DB'],
      [30, 2, 1, 1, '#B9C9D5'], [31, 2, 3, 1, '#213752'], [12, 3, 2, 1, '#213752'], [14, 3, 1, 1, '#4387BD'],
      [15, 3, 1, 1, '#78B5E1'], [16, 3, 2, 1, '#FFF7E6'], [18, 3, 2, 2, '#78B5E1'], [20, 3, 2, 4, '#FFF7E6'],
      [22, 3, 1, 2, '#E6E8DB'], [25, 3, 3, 2, '#E6E8DB'], [28, 3, 2, 2, '#4387BD'], [30, 3, 1, 1, '#E6E8DB'],
      [31, 3, 1, 1, '#B9C9D5'], [32, 3, 2, 1, '#275580'], [34, 3, 2, 1, '#213752'], [11, 4, 1, 1, '#213752'],
      [12, 4, 1, 1, '#E6E8DB'], [13, 4, 2, 1, '#4387BD'], [15, 4, 3, 1, '#FFF7E6'], [30, 4, 2, 1, '#E6E8DB'],
      [32, 4, 1, 2, '#B9C9D5'], [33, 4, 2, 1, '#275580'], [35, 4, 1, 1, '#B9C9D5'], [36, 4, 1, 1, '#213752'],
      [9, 5, 2, 1, '#213752'], [11, 5, 2, 1, '#4387BD'], [13, 5, 1, 1, '#78B5E1'], [14, 5, 2, 1, '#FFF7E6'],
      [16, 5, 4, 1, '#78B5E1'], [22, 5, 3, 1, '#4387BD'], [25, 5, 2, 1, '#E6E8DB'], [27, 5, 4, 1, '#4387BD'],
      [31, 5, 1, 1, '#E6E8DB'], [33, 5, 4, 1, '#275580'], [37, 5, 1, 1, '#213752'], [8, 6, 1, 1, '#213752'],
      [9, 6, 3, 1, '#4387BD'], [12, 6, 2, 1, '#78B5E1'], [14, 6, 1, 1, '#FFF7E6'], [15, 6, 5, 1, '#78B5E1'],
      [22, 6, 4, 1, '#4387BD'], [26, 6, 2, 1, '#E6E8DB'], [28, 6, 5, 1, '#4387BD'], [33, 6, 1, 1, '#E6E8DB'],
      [34, 6, 4, 1, '#275580'], [38, 6, 2, 1, '#213752'], [7, 7, 1, 1, '#213752'], [8, 7, 3, 1, '#4387BD'],
      [11, 7, 9, 1, '#78B5E1'], [20, 7, 1, 1, '#FFF7E6'], [21, 7, 1, 1, '#78B5E1'], [22, 7, 5, 1, '#4387BD'],
      [27, 7, 1, 1, '#E6E8DB'], [28, 7, 7, 1, '#4387BD'], [35, 7, 5, 1, '#275580'], [40, 7, 1, 1, '#213752'],
      [6, 8, 1, 1, '#213752'], [7, 8, 4, 1, '#4387BD'], [11, 8, 11, 1, '#78B5E1'], [22, 8, 13, 1, '#4387BD'],
      [35, 8, 6, 2, '#275580'], [41, 8, 1, 2, '#213752'], [5, 9, 1, 1, '#213752'], [6, 9, 4, 1, '#4387BD'],
      [10, 9, 11, 1, '#78B5E1'], [21, 9, 14, 1, '#4387BD'], [4, 10, 1, 2, '#213752'], [5, 10, 4, 1, '#4387BD'],
      [9, 10, 12, 2, '#78B5E1'], [21, 10, 15, 2, '#4387BD'], [36, 10, 6, 1, '#275580'], [42, 10, 1, 1, '#213752'],
      [5, 11, 3, 1, '#275580'], [8, 11, 1, 1, '#4387BD'], [36, 11, 7, 1, '#275580'], [43, 11, 1, 1, '#213752'],
      [3, 12, 1, 1, '#213752'], [4, 12, 3, 1, '#275580'], [7, 12, 1, 1, '#4387BD'], [8, 12, 3, 1, '#78B5E1'],
      [11, 12, 1, 1, '#FFF7E6'], [12, 12, 7, 1, '#78B5E1'], [19, 12, 2, 1, '#FFF7E6'], [21, 12, 6, 3, '#4387BD'],
      [27, 12, 2, 2, '#E6E8DB'], [29, 12, 7, 1, '#4387BD'], [36, 12, 1, 1, '#E6E8DB'], [37, 12, 7, 1, '#275580'],
      [44, 12, 1, 2, '#213752'], [2, 13, 1, 3, '#213752'], [3, 13, 1, 2, '#B9C9D5'], [4, 13, 2, 2, '#275580'],
      [6, 13, 2, 3, '#4387BD'], [8, 13, 2, 1, '#78B5E1'], [10, 13, 2, 1, '#FFF7E6'], [12, 13, 6, 1, '#78B5E1'],
      [18, 13, 2, 1, '#FFF7E6'], [20, 13, 1, 1, '#78B5E1'], [29, 13, 6, 1, '#4387BD'], [35, 13, 2, 1, '#E6E8DB'],
      [37, 13, 6, 1, '#275580'], [43, 13, 1, 1, '#B9C9D5'], [8, 14, 1, 2, '#78B5E1'], [9, 14, 4, 2, '#FFF7E6'],
      [13, 14, 5, 2, '#78B5E1'], [18, 14, 3, 2, '#FFF7E6'], [27, 14, 3, 1, '#E6E8DB'], [30, 14, 5, 2, '#4387BD'],
      [35, 14, 3, 2, '#E6E8DB'], [38, 14, 1, 3, '#B9C9D5'], [39, 14, 5, 1, '#275580'], [44, 14, 1, 1, '#B9C9D5'],
      [45, 14, 1, 3, '#213752'], [3, 15, 2, 1, '#B9C9D5'], [5, 15, 1, 1, '#275580'], [21, 15, 1, 1, '#E6E8DB'],
      [22, 15, 4, 1, '#4387BD'], [26, 15, 4, 1, '#E6E8DB'], [39, 15, 4, 2, '#275580'], [43, 15, 2, 2, '#B9C9D5'],
      [1, 16, 1, 3, '#213752'], [2, 16, 2, 1, '#B9C9D5'], [4, 16, 1, 1, '#275580'], [5, 16, 2, 1, '#4387BD'],
      [7, 16, 1, 1, '#78B5E1'], [8, 16, 5, 1, '#FFF7E6'], [13, 16, 3, 1, '#78B5E1'], [16, 16, 4, 1, '#FFF7E6'],
      [20, 16, 2, 1, '#E6E8DB'], [22, 16, 3, 1, '#4387BD'], [25, 16, 6, 1, '#E6E8DB'], [31, 16, 3, 1, '#4387BD'],
      [34, 16, 4, 5, '#E6E8DB'], [2, 17, 3, 2, '#B9C9D5'], [5, 17, 1, 2, '#275580'], [6, 17, 1, 2, '#4387BD'],
      [7, 17, 7, 2, '#FFF7E6'], [14, 17, 2, 2, '#78B5E1'], [16, 17, 5, 2, '#FFF7E6'], [21, 17, 2, 2, '#E6E8DB'],
      [23, 17, 2, 2, '#4387BD'], [25, 17, 7, 3, '#E6E8DB'], [32, 17, 2, 3, '#4387BD'], [38, 17, 3, 3, '#B9C9D5'],
      [41, 17, 2, 3, '#275580'], [43, 17, 3, 4, '#B9C9D5'], [46, 17, 1, 4, '#213752'], [0, 19, 1, 13, '#213752'],
      [1, 19, 3, 2, '#B9C9D5'], [4, 19, 1, 2, '#275580'], [5, 19, 1, 13, '#4387BD'], [6, 19, 7, 1, '#FFF7E6'],
      [13, 19, 2, 1, '#78B5E1'], [15, 19, 5, 1, '#FFF7E6'], [20, 19, 2, 2, '#E6E8DB'], [22, 19, 3, 2, '#4387BD'],
      [6, 20, 1, 2, '#78B5E1'], [7, 20, 6, 2, '#FFF7E6'], [13, 20, 3, 1, '#78B5E1'], [16, 20, 4, 1, '#FFF7E6'],
      [25, 20, 6, 1, '#E6E8DB'], [31, 20, 3, 1, '#4387BD'], [38, 20, 2, 1, '#B9C9D5'], [40, 20, 3, 1, '#275580'],
      [1, 21, 2, 2, '#B9C9D5'], [3, 21, 2, 2, '#275580'], [13, 21, 4, 1, '#78B5E1'], [17, 21, 4, 2, '#FFF7E6'],
      [21, 21, 1, 1, '#E6E8DB'], [22, 21, 4, 1, '#4387BD'], [26, 21, 5, 1, '#E6E8DB'], [31, 21, 4, 1, '#4387BD'],
      [35, 21, 4, 1, '#E6E8DB'], [39, 21, 2, 1, '#B9C9D5'], [41, 21, 4, 1, '#275580'], [45, 21, 2, 2, '#B9C9D5'],
      [47, 21, 1, 9, '#213752'], [6, 22, 2, 2, '#78B5E1'], [8, 22, 4, 2, '#FFF7E6'], [12, 22, 5, 1, '#78B5E1'],
      [21, 22, 6, 2, '#4387BD'], [27, 22, 4, 1, '#E6E8DB'], [31, 22, 5, 1, '#4387BD'], [36, 22, 3, 2, '#E6E8DB'],
      [39, 22, 1, 2, '#B9C9D5'], [40, 22, 5, 1, '#275580'], [1, 23, 1, 2, '#B9C9D5'], [2, 23, 3, 2, '#275580'],
      [12, 23, 6, 1, '#78B5E1'], [18, 23, 3, 1, '#FFF7E6'], [27, 23, 3, 1, '#E6E8DB'], [30, 23, 6, 1, '#4387BD'],
      [40, 23, 6, 1, '#275580'], [46, 23, 1, 2, '#B9C9D5'], [6, 24, 3, 2, '#78B5E1'], [9, 24, 2, 1, '#FFF7E6'],
      [11, 24, 7, 1, '#78B5E1'], [18, 24, 2, 1, '#FFF7E6'], [20, 24, 1, 2, '#78B5E1'], [21, 24, 7, 2, '#4387BD'],
      [28, 24, 2, 1, '#E6E8DB'], [30, 24, 7, 1, '#4387BD'], [37, 24, 2, 1, '#E6E8DB'], [39, 24, 7, 1, '#275580'],
      [1, 25, 4, 6, '#275580'], [9, 25, 1, 1, '#FFF7E6'], [10, 25, 9, 1, '#78B5E1'], [19, 25, 1, 1, '#FFF7E6'],
      [28, 25, 1, 1, '#E6E8DB'], [29, 25, 9, 1, '#4387BD'], [38, 25, 1, 1, '#E6E8DB'], [39, 25, 8, 5, '#275580'],
      [6, 26, 15, 4, '#78B5E1'], [21, 26, 18, 4, '#4387BD'], [6, 30, 3, 2, '#78B5E1'], [9, 30, 1, 1, '#FFF7E6'],
      [10, 30, 8, 1, '#78B5E1'], [18, 30, 1, 1, '#FFF7E6'], [19, 30, 1, 1, '#78B5E1'], [20, 30, 8, 1, '#4387BD'],
      [28, 30, 1, 1, '#E6E8DB'], [29, 30, 8, 1, '#4387BD'], [37, 30, 1, 1, '#E6E8DB'], [38, 30, 8, 1, '#275580'],
      [46, 30, 1, 4, '#213752'], [1, 31, 1, 1, '#B9C9D5'], [2, 31, 3, 1, '#275580'], [9, 31, 2, 1, '#FFF7E6'],
      [11, 31, 7, 1, '#78B5E1'], [18, 31, 2, 1, '#FFF7E6'], [20, 31, 7, 1, '#4387BD'], [27, 31, 2, 1, '#E6E8DB'],
      [29, 31, 7, 1, '#4387BD'], [36, 31, 2, 2, '#E6E8DB'], [38, 31, 7, 1, '#275580'], [45, 31, 1, 2, '#B9C9D5'],
      [1, 32, 1, 3, '#213752'], [2, 32, 1, 1, '#B9C9D5'], [3, 32, 3, 1, '#275580'], [6, 32, 1, 2, '#4387BD'],
      [7, 32, 2, 1, '#78B5E1'], [9, 32, 3, 1, '#FFF7E6'], [12, 32, 6, 1, '#78B5E1'], [18, 32, 3, 1, '#FFF7E6'],
      [21, 32, 6, 1, '#4387BD'], [27, 32, 3, 1, '#E6E8DB'], [30, 32, 6, 1, '#4387BD'], [38, 32, 1, 1, '#B9C9D5'],
      [39, 32, 6, 1, '#275580'], [2, 33, 2, 2, '#B9C9D5'], [4, 33, 2, 1, '#275580'], [7, 33, 1, 2, '#78B5E1'],
      [8, 33, 5, 2, '#FFF7E6'], [13, 33, 4, 2, '#78B5E1'], [17, 33, 4, 1, '#FFF7E6'], [21, 33, 1, 1, '#E6E8DB'],
      [22, 33, 4, 1, '#4387BD'], [26, 33, 5, 1, '#E6E8DB'], [31, 33, 4, 1, '#4387BD'], [35, 33, 3, 1, '#E6E8DB'],
      [38, 33, 2, 1, '#B9C9D5'], [40, 33, 4, 1, '#275580'], [44, 33, 2, 1, '#B9C9D5'], [4, 34, 1, 1, '#275580'],
      [5, 34, 2, 1, '#4387BD'], [17, 34, 3, 1, '#FFF7E6'], [20, 34, 2, 1, '#E6E8DB'], [22, 34, 3, 1, '#4387BD'],
      [25, 34, 5, 1, '#E6E8DB'], [30, 34, 4, 1, '#4387BD'], [34, 34, 4, 3, '#E6E8DB'], [38, 34, 1, 1, '#B9C9D5'],
      [39, 34, 4, 1, '#275580'], [43, 34, 2, 2, '#B9C9D5'], [45, 34, 1, 3, '#213752'], [2, 35, 1, 3, '#213752'],
      [3, 35, 2, 1, '#B9C9D5'], [5, 35, 1, 1, '#275580'], [6, 35, 2, 2, '#4387BD'], [8, 35, 6, 3, '#FFF7E6'],
      [14, 35, 3, 1, '#78B5E1'], [17, 35, 4, 1, '#FFF7E6'], [21, 35, 2, 4, '#E6E8DB'], [23, 35, 2, 2, '#4387BD'],
      [25, 35, 6, 1, '#E6E8DB'], [31, 35, 3, 1, '#4387BD'], [38, 35, 2, 2, '#B9C9D5'], [40, 35, 3, 1, '#275580'],
      [3, 36, 3, 2, '#B9C9D5'], [14, 36, 2, 2, '#78B5E1'], [16, 36, 5, 2, '#FFF7E6'], [25, 36, 7, 1, '#E6E8DB'],
      [32, 36, 2, 1, '#4387BD'], [40, 36, 2, 1, '#275580'], [42, 36, 3, 1, '#B9C9D5'], [6, 37, 1, 1, '#4387BD'],
      [7, 37, 1, 1, '#E6E8DB'], [23, 37, 1, 1, '#4387BD'], [24, 37, 7, 1, '#E6E8DB'], [31, 37, 2, 2, '#4387BD'],
      [33, 37, 4, 2, '#E6E8DB'], [37, 37, 3, 1, '#B9C9D5'], [40, 37, 1, 1, '#275580'], [41, 37, 3, 1, '#B9C9D5'],
      [44, 37, 1, 2, '#213752'], [3, 38, 1, 2, '#213752'], [4, 38, 2, 2, '#B9C9D5'], [6, 38, 1, 2, '#275580'],
      [7, 38, 1, 2, '#4387BD'], [8, 38, 1, 2, '#78B5E1'], [9, 38, 6, 1, '#FFF7E6'], [15, 38, 2, 1, '#78B5E1'],
      [17, 38, 4, 2, '#FFF7E6'], [23, 38, 2, 1, '#4387BD'], [25, 38, 6, 1, '#E6E8DB'], [37, 38, 2, 1, '#B9C9D5'],
      [39, 38, 3, 1, '#275580'], [42, 38, 2, 1, '#B9C9D5'], [9, 39, 5, 1, '#FFF7E6'], [14, 39, 3, 1, '#78B5E1'],
      [21, 39, 1, 3, '#E6E8DB'], [22, 39, 3, 2, '#4387BD'], [25, 39, 5, 1, '#E6E8DB'], [30, 39, 3, 1, '#4387BD'],
      [33, 39, 3, 2, '#E6E8DB'], [36, 39, 2, 1, '#B9C9D5'], [38, 39, 3, 1, '#275580'], [41, 39, 2, 1, '#B9C9D5'],
      [43, 39, 1, 1, '#213752'], [4, 40, 1, 1, '#213752'], [5, 40, 1, 1, '#B9C9D5'], [6, 40, 2, 1, '#275580'],
      [8, 40, 1, 1, '#4387BD'], [9, 40, 1, 1, '#78B5E1'], [10, 40, 4, 1, '#FFF7E6'], [14, 40, 4, 1, '#78B5E1'],
      [18, 40, 3, 1, '#FFF7E6'], [25, 40, 4, 1, '#E6E8DB'], [29, 40, 4, 1, '#4387BD'], [36, 40, 1, 1, '#B9C9D5'],
      [37, 40, 4, 1, '#275580'], [41, 40, 1, 2, '#B9C9D5'], [42, 40, 1, 2, '#213752'], [5, 41, 1, 1, '#213752'],
      [6, 41, 1, 1, '#B9C9D5'], [7, 41, 2, 1, '#275580'], [9, 41, 1, 1, '#4387BD'], [10, 41, 2, 1, '#78B5E1'],
      [12, 41, 2, 1, '#FFF7E6'], [14, 41, 5, 1, '#78B5E1'], [19, 41, 2, 1, '#FFF7E6'], [22, 41, 4, 1, '#4387BD'],
      [26, 41, 3, 1, '#E6E8DB'], [29, 41, 5, 1, '#4387BD'], [34, 41, 2, 1, '#E6E8DB'], [36, 41, 5, 1, '#275580'],
      [6, 42, 1, 2, '#213752'], [7, 42, 3, 2, '#275580'], [10, 42, 1, 2, '#4387BD'], [11, 42, 2, 2, '#78B5E1'],
      [13, 42, 1, 2, '#FFF7E6'], [14, 42, 6, 2, '#78B5E1'], [20, 42, 1, 2, '#FFF7E6'], [21, 42, 1, 1, '#78B5E1'],
      [22, 42, 5, 1, '#4387BD'], [27, 42, 1, 1, '#E6E8DB'], [28, 42, 6, 1, '#4387BD'], [34, 42, 1, 1, '#E6E8DB'],
      [35, 42, 6, 1, '#275580'], [41, 42, 1, 1, '#213752'], [21, 43, 5, 1, '#4387BD'], [26, 43, 1, 1, '#E6E8DB'],
      [27, 43, 6, 1, '#4387BD'], [33, 43, 1, 1, '#E6E8DB'], [34, 43, 6, 1, '#275580'], [40, 43, 1, 1, '#213752'],
      [7, 44, 2, 1, '#213752'], [9, 44, 1, 1, '#275580'], [10, 44, 24, 1, '#4387BD'], [34, 44, 5, 1, '#275580'],
      [39, 44, 1, 1, '#213752'], [9, 45, 1, 1, '#213752'], [10, 45, 2, 1, '#275580'], [12, 45, 21, 1, '#4387BD'],
      [33, 45, 5, 1, '#275580'], [38, 45, 1, 1, '#213752'], [10, 46, 1, 1, '#213752'], [11, 46, 2, 1, '#275580'],
      [13, 46, 20, 1, '#4387BD'], [33, 46, 4, 1, '#275580'], [37, 46, 1, 1, '#213752'], [11, 47, 1, 1, '#213752'],
      [12, 47, 2, 1, '#275580'], [14, 47, 18, 1, '#4387BD'], [32, 47, 4, 1, '#275580'], [36, 47, 1, 1, '#213752'],
      [12, 48, 1, 1, '#213752'], [13, 48, 2, 1, '#275580'], [15, 48, 16, 1, '#4387BD'], [31, 48, 3, 1, '#275580'],
      [34, 48, 2, 1, '#213752'], [13, 49, 2, 1, '#213752'], [15, 49, 2, 1, '#4387BD'], [17, 49, 1, 1, '#E6E8DB'],
      [18, 49, 3, 1, '#4387BD'], [21, 49, 1, 1, '#E6E8DB'], [22, 49, 3, 1, '#4387BD'], [25, 49, 1, 2, '#E6E8DB'],
      [26, 49, 3, 2, '#4387BD'], [29, 49, 1, 1, '#E6E8DB'], [30, 49, 3, 1, '#275580'], [33, 49, 1, 1, '#213752'],
      [15, 50, 1, 1, '#213752'], [16, 50, 1, 1, '#275580'], [17, 50, 1, 1, '#4387BD'], [18, 50, 1, 1, '#E6E8DB'],
      [19, 50, 3, 1, '#4387BD'], [22, 50, 1, 1, '#E6E8DB'], [23, 50, 2, 1, '#4387BD'], [29, 50, 1, 1, '#B9C9D5'],
      [30, 50, 2, 1, '#275580'], [32, 50, 1, 1, '#213752'], [16, 51, 1, 5, '#213752'], [17, 51, 1, 2, '#263B60'],
      [18, 51, 11, 2, '#355A8B'], [29, 51, 2, 2, '#263B60'], [31, 51, 1, 5, '#213752'], [17, 53, 14, 2, '#263B60'],
      [18, 55, 3, 1, '#213752'], [22, 55, 4, 1, '#213752'], [27, 55, 3, 1, '#213752'],
    ],
  },
  'firestorm': {
    w:48, h:56, name:"Firestorm", description:"Scarlet envelope with stepped gold and orange flame motifs climbing from the skirt.", category:"hot_air_balloon", era:"Modern",
    ropeAnchors:[{x:17,y:55}, {x:20,y:55}, {x:22,y:55}, {x:25,y:55}, {x:27,y:55}, {x:30,y:55}],
    rects:[
      [20, 0, 8, 1, '#542425'], [16, 1, 4, 1, '#542425'], [20, 1, 3, 1, '#ED5342'], [23, 1, 5, 1, '#CE352C'],
      [28, 1, 4, 1, '#542425'], [14, 2, 2, 1, '#542425'], [16, 2, 1, 1, '#CE352C'], [17, 2, 6, 1, '#ED5342'],
      [23, 2, 7, 1, '#CE352C'], [30, 2, 2, 1, '#9E292B'], [32, 2, 2, 1, '#542425'], [11, 3, 3, 1, '#542425'],
      [14, 3, 8, 2, '#ED5342'], [22, 3, 9, 1, '#CE352C'], [31, 3, 3, 1, '#9E292B'], [34, 3, 2, 1, '#542425'],
      [10, 4, 1, 1, '#542425'], [11, 4, 3, 1, '#CE352C'], [22, 4, 11, 2, '#CE352C'], [33, 4, 3, 1, '#9E292B'],
      [36, 4, 2, 1, '#542425'], [9, 5, 1, 1, '#542425'], [10, 5, 3, 1, '#CE352C'], [13, 5, 9, 1, '#ED5342'],
      [33, 5, 5, 1, '#9E292B'], [38, 5, 1, 1, '#542425'], [7, 6, 2, 1, '#542425'], [9, 6, 2, 1, '#CE352C'],
      [11, 6, 10, 2, '#ED5342'], [21, 6, 13, 2, '#CE352C'], [34, 6, 5, 1, '#9E292B'], [39, 6, 1, 1, '#542425'],
      [6, 7, 1, 1, '#542425'], [7, 7, 4, 1, '#CE352C'], [34, 7, 6, 1, '#9E292B'], [40, 7, 1, 1, '#542425'],
      [5, 8, 1, 1, '#542425'], [6, 8, 4, 1, '#CE352C'], [10, 8, 11, 1, '#ED5342'], [21, 8, 14, 1, '#CE352C'],
      [35, 8, 6, 1, '#9E292B'], [41, 8, 1, 1, '#542425'], [4, 9, 1, 1, '#542425'], [5, 9, 4, 1, '#CE352C'],
      [9, 9, 2, 1, '#ED5342'], [11, 9, 1, 1, '#FFAA4D'], [12, 9, 9, 1, '#ED5342'], [21, 9, 9, 1, '#CE352C'],
      [30, 9, 1, 1, '#F27927'], [31, 9, 5, 1, '#CE352C'], [36, 9, 6, 1, '#9E292B'], [42, 9, 1, 1, '#542425'],
      [3, 10, 1, 2, '#542425'], [4, 10, 4, 1, '#CE352C'], [8, 10, 2, 2, '#ED5342'], [10, 10, 2, 2, '#FFAA4D'],
      [12, 10, 8, 1, '#ED5342'], [20, 10, 1, 1, '#FFAA4D'], [21, 10, 1, 4, '#F27927'], [22, 10, 8, 1, '#CE352C'],
      [30, 10, 2, 1, '#F27927'], [32, 10, 4, 1, '#CE352C'], [36, 10, 4, 1, '#9E292B'], [40, 10, 2, 1, '#B64C21'],
      [42, 10, 1, 1, '#9E292B'], [43, 10, 1, 1, '#542425'], [4, 11, 3, 1, '#9E292B'], [7, 11, 1, 1, '#CE352C'],
      [12, 11, 9, 1, '#ED5342'], [22, 11, 9, 1, '#CE352C'], [31, 11, 1, 1, '#F27927'], [32, 11, 5, 2, '#CE352C'],
      [37, 11, 4, 2, '#9E292B'], [41, 11, 2, 2, '#B64C21'], [43, 11, 1, 2, '#9E292B'], [44, 11, 1, 2, '#542425'],
      [2, 12, 1, 2, '#542425'], [3, 12, 3, 2, '#9E292B'], [6, 12, 2, 2, '#CE352C'], [8, 12, 1, 2, '#ED5342'],
      [9, 12, 2, 1, '#FFAA4D'], [11, 12, 9, 1, '#ED5342'], [20, 12, 1, 2, '#FFAA4D'], [22, 12, 8, 1, '#CE352C'],
      [30, 12, 2, 1, '#F27927'], [9, 13, 3, 1, '#FFAA4D'], [12, 13, 8, 1, '#ED5342'], [22, 13, 9, 2, '#CE352C'],
      [31, 13, 2, 2, '#F27927'], [33, 13, 5, 2, '#CE352C'], [38, 13, 4, 5, '#9E292B'], [42, 13, 2, 2, '#B64C21'],
      [44, 13, 1, 2, '#9E292B'], [45, 13, 1, 2, '#542425'], [1, 14, 1, 3, '#542425'], [2, 14, 3, 1, '#9E292B'],
      [5, 14, 2, 1, '#CE352C'], [7, 14, 2, 2, '#ED5342'], [9, 14, 2, 2, '#FFAA4D'], [11, 14, 9, 3, '#ED5342'],
      [20, 14, 2, 1, '#F27927'], [2, 15, 4, 2, '#9E292B'], [6, 15, 1, 2, '#CE352C'], [20, 15, 1, 2, '#FFAA4D'],
      [21, 15, 2, 2, '#F27927'], [23, 15, 8, 2, '#CE352C'], [31, 15, 3, 2, '#F27927'], [34, 15, 4, 3, '#CE352C'],
      [42, 15, 3, 3, '#B64C21'], [45, 15, 1, 3, '#9E292B'], [46, 15, 1, 3, '#542425'], [7, 16, 1, 1, '#ED5342'],
      [8, 16, 3, 1, '#FFAA4D'], [0, 17, 1, 11, '#542425'], [1, 17, 4, 11, '#9E292B'], [5, 17, 1, 11, '#CE352C'],
      [6, 17, 1, 8, '#ED5342'], [7, 17, 4, 1, '#FFAA4D'], [11, 17, 8, 4, '#ED5342'], [19, 17, 1, 1, '#FFAA4D'],
      [20, 17, 2, 1, '#F27927'], [22, 17, 8, 1, '#CE352C'], [30, 17, 4, 1, '#F27927'], [7, 18, 2, 2, '#FFAA4D'],
      [9, 18, 1, 2, '#FFE69B'], [10, 18, 1, 3, '#FFAA4D'], [19, 18, 2, 1, '#FFAA4D'], [21, 18, 1, 6, '#FFD349'],
      [22, 18, 1, 5, '#F27927'], [23, 18, 8, 4, '#CE352C'], [31, 18, 1, 4, '#F27927'], [32, 18, 1, 1, '#FFD349'],
      [33, 18, 2, 1, '#F27927'], [35, 18, 4, 6, '#CE352C'], [39, 18, 4, 2, '#9E292B'], [43, 18, 1, 2, '#B64C21'],
      [44, 18, 1, 2, '#BA8C2C'], [45, 18, 1, 1, '#B64C21'], [46, 18, 1, 1, '#9E292B'], [47, 18, 1, 8, '#542425'],
      [19, 19, 1, 5, '#FFAA4D'], [20, 19, 1, 5, '#FFE69B'], [32, 19, 2, 4, '#FFD349'], [34, 19, 1, 5, '#F27927'],
      [45, 19, 2, 1, '#B64C21'], [7, 20, 1, 5, '#FFAA4D'], [8, 20, 2, 2, '#FFE69B'], [39, 20, 3, 6, '#9E292B'],
      [42, 20, 2, 1, '#B64C21'], [44, 20, 2, 1, '#BA8C2C'], [46, 20, 1, 6, '#B64C21'], [10, 21, 2, 1, '#FFAA4D'],
      [12, 21, 7, 3, '#ED5342'], [42, 21, 1, 5, '#B64C21'], [43, 21, 3, 5, '#BA8C2C'], [8, 22, 3, 4, '#FFE69B'],
      [11, 22, 1, 6, '#FFAA4D'], [23, 22, 7, 1, '#CE352C'], [30, 22, 2, 1, '#F27927'], [22, 23, 2, 1, '#F27927'],
      [24, 23, 6, 3, '#CE352C'], [30, 23, 1, 3, '#F27927'], [31, 23, 3, 2, '#FFD349'], [12, 24, 6, 3, '#ED5342'],
      [18, 24, 1, 3, '#FFAA4D'], [19, 24, 2, 2, '#FFE69B'], [21, 24, 2, 2, '#FFD349'], [23, 24, 1, 2, '#F27927'],
      [34, 24, 2, 1, '#F27927'], [36, 24, 3, 2, '#CE352C'], [6, 25, 2, 1, '#FFAA4D'], [31, 25, 4, 1, '#FFD349'],
      [35, 25, 1, 1, '#F27927'], [6, 26, 1, 2, '#FFAA4D'], [7, 26, 4, 2, '#FFE69B'], [19, 26, 1, 2, '#FFE69B'],
      [20, 26, 2, 1, '#FFD349'], [22, 26, 2, 1, '#F27927'], [24, 26, 5, 2, '#CE352C'], [29, 26, 1, 3, '#F27927'],
      [30, 26, 4, 3, '#FFD349'], [34, 26, 1, 2, '#F27927'], [35, 26, 3, 2, '#CE352C'], [38, 26, 3, 1, '#9E292B'],
      [41, 26, 1, 1, '#B64C21'], [42, 26, 3, 1, '#BA8C2C'], [45, 26, 1, 1, '#B64C21'], [46, 26, 1, 4, '#542425'],
      [12, 27, 5, 1, '#ED5342'], [17, 27, 2, 1, '#FFAA4D'], [20, 27, 3, 1, '#FFD349'], [23, 27, 1, 1, '#F27927'],
      [38, 27, 2, 2, '#9E292B'], [40, 27, 2, 2, '#B64C21'], [42, 27, 4, 3, '#BA8C2C'], [1, 28, 1, 3, '#542425'],
      [2, 28, 4, 1, '#9E292B'], [6, 28, 1, 2, '#F27927'], [7, 28, 1, 3, '#FFAA4D'], [8, 28, 4, 3, '#FFE69B'],
      [12, 28, 1, 1, '#FFAA4D'], [13, 28, 5, 1, '#ED5342'], [18, 28, 1, 1, '#FFAA4D'], [19, 28, 2, 2, '#FFE69B'],
      [21, 28, 2, 2, '#FFD349'], [23, 28, 2, 2, '#F27927'], [25, 28, 4, 1, '#CE352C'], [34, 28, 2, 1, '#F27927'],
      [36, 28, 2, 1, '#CE352C'], [2, 29, 3, 2, '#B64C21'], [5, 29, 1, 1, '#9E292B'], [12, 29, 7, 2, '#FFAA4D'],
      [25, 29, 1, 1, '#CE352C'], [26, 29, 4, 1, '#F27927'], [30, 29, 5, 1, '#FFD349'], [35, 29, 3, 1, '#F27927'],
      [38, 29, 4, 1, '#B64C21'], [5, 30, 2, 1, '#F27927'], [19, 30, 1, 1, '#FFE69B'], [20, 30, 3, 1, '#FFD349'],
      [23, 30, 7, 1, '#F27927'], [30, 30, 4, 2, '#FFD349'], [34, 30, 4, 2, '#F27927'], [38, 30, 3, 2, '#B64C21'],
      [41, 30, 4, 2, '#BA8C2C'], [45, 30, 1, 3, '#542425'], [2, 31, 1, 3, '#542425'], [3, 31, 3, 3, '#B64C21'],
      [6, 31, 2, 3, '#F27927'], [8, 31, 5, 3, '#FFE69B'], [13, 31, 6, 2, '#FFAA4D'], [19, 31, 2, 2, '#FFE69B'],
      [21, 31, 3, 2, '#FFD349'], [24, 31, 6, 2, '#F27927'], [30, 32, 5, 1, '#FFD349'], [35, 32, 3, 1, '#F27927'],
      [38, 32, 2, 1, '#B64C21'], [40, 32, 5, 1, '#BA8C2C'], [13, 33, 5, 1, '#FFAA4D'], [18, 33, 3, 1, '#FFE69B'],
      [21, 33, 2, 1, '#FFD349'], [23, 33, 6, 1, '#F27927'], [29, 33, 5, 2, '#FFD349'], [34, 33, 3, 2, '#F27927'],
      [37, 33, 2, 2, '#B64C21'], [39, 33, 5, 2, '#BA8C2C'], [44, 33, 1, 2, '#542425'], [3, 34, 1, 2, '#542425'],
      [4, 34, 3, 2, '#B64C21'], [7, 34, 1, 2, '#F27927'], [8, 34, 1, 1, '#FFAA4D'], [9, 34, 5, 1, '#FFE69B'],
      [14, 34, 5, 1, '#FFAA4D'], [19, 34, 2, 1, '#FFE69B'], [21, 34, 3, 3, '#FFD349'], [24, 34, 5, 1, '#F27927'],
      [8, 35, 6, 1, '#FFE69B'], [14, 35, 4, 1, '#FFAA4D'], [18, 35, 3, 1, '#FFE69B'], [24, 35, 4, 2, '#F27927'],
      [28, 35, 6, 3, '#FFD349'], [34, 35, 2, 2, '#F27927'], [36, 35, 2, 2, '#B64C21'], [38, 35, 5, 2, '#BA8C2C'],
      [43, 35, 1, 2, '#542425'], [4, 36, 1, 1, '#542425'], [5, 36, 3, 1, '#B64C21'], [8, 36, 1, 1, '#F27927'],
      [9, 36, 6, 1, '#FFE69B'], [15, 36, 4, 1, '#FFAA4D'], [19, 36, 2, 2, '#FFE69B'], [5, 37, 1, 2, '#542425'],
      [6, 37, 1, 1, '#B64C21'], [7, 37, 1, 1, '#BA8C2C'], [8, 37, 1, 1, '#B64C21'], [9, 37, 1, 2, '#FFD349'],
      [10, 37, 6, 1, '#FFE69B'], [16, 37, 1, 1, '#FFAA4D'], [17, 37, 1, 1, '#FFE69B'], [18, 37, 1, 1, '#FFAA4D'],
      [21, 37, 4, 1, '#FFD349'], [25, 37, 1, 1, '#F27927'], [26, 37, 1, 1, '#FFD349'], [27, 37, 1, 1, '#F27927'],
      [34, 37, 1, 1, '#F27927'], [35, 37, 1, 1, '#FFD349'], [36, 37, 1, 1, '#B64C21'], [37, 37, 5, 1, '#BA8C2C'],
      [42, 37, 1, 1, '#542425'], [6, 38, 3, 1, '#BA8C2C'], [10, 38, 11, 1, '#FFE69B'], [21, 38, 14, 1, '#FFD349'],
      [35, 38, 6, 2, '#BA8C2C'], [41, 38, 1, 2, '#542425'], [6, 39, 1, 1, '#542425'], [7, 39, 3, 1, '#BA8C2C'],
      [10, 39, 1, 3, '#FFD349'], [11, 39, 11, 2, '#FFE69B'], [22, 39, 13, 2, '#FFD349'], [7, 40, 1, 2, '#542425'],
      [8, 40, 2, 2, '#BA8C2C'], [35, 40, 5, 1, '#BA8C2C'], [40, 40, 1, 1, '#542425'], [11, 41, 10, 1, '#FFE69B'],
      [21, 41, 13, 1, '#FFD349'], [34, 41, 5, 1, '#BA8C2C'], [39, 41, 1, 1, '#542425'], [8, 42, 1, 1, '#542425'],
      [9, 42, 2, 1, '#BA8C2C'], [11, 42, 1, 1, '#FFD349'], [12, 42, 9, 1, '#FFE69B'], [21, 42, 12, 1, '#FFD349'],
      [33, 42, 5, 2, '#BA8C2C'], [38, 42, 1, 2, '#542425'], [9, 43, 1, 1, '#542425'], [10, 43, 2, 1, '#BA8C2C'],
      [12, 43, 1, 1, '#FFD349'], [13, 43, 9, 1, '#FFE69B'], [22, 43, 11, 1, '#FFD349'], [10, 44, 1, 1, '#542425'],
      [11, 44, 2, 1, '#BA8C2C'], [13, 44, 20, 1, '#FFD349'], [33, 44, 4, 1, '#BA8C2C'], [37, 44, 1, 1, '#542425'],
      [11, 45, 1, 1, '#542425'], [12, 45, 2, 1, '#BA8C2C'], [14, 45, 18, 1, '#FFD349'], [32, 45, 4, 1, '#BA8C2C'],
      [36, 45, 1, 1, '#542425'], [12, 46, 1, 1, '#542425'], [13, 46, 2, 1, '#BA8C2C'], [15, 46, 16, 2, '#FFD349'],
      [31, 46, 4, 1, '#BA8C2C'], [35, 46, 1, 1, '#542425'], [13, 47, 1, 1, '#542425'], [14, 47, 1, 1, '#BA8C2C'],
      [31, 47, 3, 1, '#BA8C2C'], [34, 47, 1, 1, '#542425'], [14, 48, 1, 1, '#542425'], [15, 48, 1, 1, '#BA8C2C'],
      [16, 48, 14, 1, '#FFD349'], [30, 48, 3, 1, '#BA8C2C'], [33, 48, 1, 1, '#542425'], [15, 49, 1, 1, '#542425'],
      [16, 49, 1, 1, '#BA8C2C'], [17, 49, 12, 1, '#FFD349'], [29, 49, 3, 1, '#BA8C2C'], [32, 49, 1, 1, '#542425'],
      [16, 50, 1, 1, '#542425'], [17, 50, 1, 1, '#BA8C2C'], [18, 50, 11, 1, '#FFD349'], [29, 50, 2, 1, '#BA8C2C'],
      [31, 50, 1, 1, '#542425'], [17, 51, 1, 2, '#542425'], [18, 51, 1, 2, '#572D32'], [19, 51, 9, 2, '#853F3E'],
      [28, 51, 2, 2, '#572D32'], [30, 51, 1, 3, '#542425'], [16, 53, 1, 3, '#542425'], [17, 53, 13, 1, '#572D32'],
      [17, 54, 14, 1, '#572D32'], [31, 54, 1, 2, '#542425'], [18, 55, 2, 1, '#542425'], [21, 55, 1, 1, '#542425'],
      [23, 55, 2, 1, '#542425'], [26, 55, 1, 1, '#542425'], [28, 55, 2, 1, '#542425'],
    ],
  },
  'pastel-checker': {
    w:48, h:56, name:"Pastel Checker", description:"A cheerful checked envelope in mint, coral, lavender and cream.", category:"hot_air_balloon", era:"Modern",
    ropeAnchors:[{x:17,y:55}, {x:21,y:55}, {x:26,y:55}, {x:30,y:55}],
    rects:[
      [20, 0, 8, 1, '#60566C'], [16, 1, 4, 1, '#60566C'], [20, 1, 2, 1, '#BCE7D0'], [22, 1, 1, 1, '#F5D0BC'],
      [23, 1, 1, 1, '#EAA6A2'], [24, 1, 2, 1, '#8FC9B7'], [26, 1, 2, 2, '#EAA6A2'], [28, 1, 4, 1, '#60566C'],
      [13, 2, 3, 1, '#60566C'], [16, 2, 2, 1, '#F5D0BC'], [18, 2, 3, 2, '#BCE7D0'], [21, 2, 1, 2, '#F5D0BC'],
      [22, 2, 1, 1, '#EAA6A2'], [23, 2, 3, 1, '#8FC9B7'], [28, 2, 2, 1, '#8FC9B7'], [30, 2, 1, 1, '#65988E'],
      [31, 2, 1, 1, '#AE7779'], [32, 2, 2, 1, '#60566C'], [11, 3, 2, 1, '#60566C'], [13, 3, 2, 1, '#8FC9B7'],
      [15, 3, 3, 1, '#F5D0BC'], [22, 3, 2, 1, '#EAA6A2'], [24, 3, 3, 1, '#8FC9B7'], [27, 3, 3, 2, '#EAA6A2'],
      [30, 3, 2, 2, '#8FC9B7'], [32, 3, 1, 1, '#65988E'], [33, 3, 1, 1, '#AE7779'], [34, 3, 3, 1, '#60566C'],
      [9, 4, 2, 1, '#60566C'], [11, 4, 2, 1, '#8FC9B7'], [13, 4, 3, 1, '#F5D0BC'], [16, 4, 4, 2, '#BCE7D0'],
      [20, 4, 2, 2, '#F5D0BC'], [22, 4, 1, 1, '#EAA6A2'], [23, 4, 4, 1, '#8FC9B7'], [32, 4, 2, 1, '#65988E'],
      [34, 4, 3, 1, '#AE7779'], [37, 4, 1, 1, '#60566C'], [8, 5, 1, 1, '#60566C'], [9, 5, 3, 1, '#8FC9B7'],
      [12, 5, 4, 1, '#F5D0BC'], [22, 5, 2, 1, '#EAA6A2'], [24, 5, 4, 1, '#8FC9B7'], [28, 5, 4, 3, '#EAA6A2'],
      [32, 5, 2, 2, '#8FC9B7'], [34, 5, 2, 2, '#65988E'], [36, 5, 2, 1, '#AE7779'], [38, 5, 2, 1, '#60566C'],
      [6, 6, 2, 1, '#60566C'], [8, 6, 3, 1, '#8FC9B7'], [11, 6, 4, 1, '#F5D0BC'], [15, 6, 4, 1, '#BCE7D0'],
      [19, 6, 2, 2, '#F5D0BC'], [21, 6, 2, 2, '#EAA6A2'], [23, 6, 5, 2, '#8FC9B7'], [36, 6, 4, 1, '#AE7779'],
      [40, 6, 1, 1, '#60566C'], [5, 7, 1, 2, '#60566C'], [6, 7, 4, 1, '#8FC9B7'], [10, 7, 4, 1, '#F5D0BC'],
      [14, 7, 5, 1, '#BCE7D0'], [32, 7, 3, 1, '#8FC9B7'], [35, 7, 2, 1, '#65988E'], [37, 7, 4, 1, '#AE7779'],
      [41, 7, 1, 1, '#60566C'], [6, 8, 4, 1, '#B9AED5'], [10, 8, 5, 1, '#FFF4DB'], [15, 8, 4, 1, '#DACFED'],
      [19, 8, 2, 3, '#FFF4DB'], [21, 8, 3, 3, '#EFE3C8'], [24, 8, 5, 3, '#B9AED5'], [29, 8, 4, 1, '#EFE3C8'],
      [33, 8, 3, 1, '#B9AED5'], [36, 8, 2, 1, '#887FA9'], [38, 8, 4, 1, '#B6A990'], [42, 8, 1, 1, '#60566C'],
      [4, 9, 1, 1, '#60566C'], [5, 9, 4, 1, '#B9AED5'], [9, 9, 5, 2, '#FFF4DB'], [14, 9, 5, 2, '#DACFED'],
      [29, 9, 5, 3, '#EFE3C8'], [34, 9, 2, 1, '#B9AED5'], [36, 9, 3, 1, '#887FA9'], [39, 9, 4, 1, '#B6A990'],
      [43, 9, 1, 1, '#60566C'], [3, 10, 1, 1, '#60566C'], [4, 10, 4, 1, '#B9AED5'], [8, 10, 1, 1, '#DACFED'],
      [34, 10, 3, 2, '#B9AED5'], [37, 10, 2, 2, '#887FA9'], [39, 10, 5, 2, '#B6A990'], [44, 10, 1, 2, '#60566C'],
      [2, 11, 1, 2, '#60566C'], [3, 11, 3, 2, '#887FA9'], [6, 11, 2, 2, '#B9AED5'], [8, 11, 5, 2, '#FFF4DB'],
      [13, 11, 5, 1, '#DACFED'], [18, 11, 3, 1, '#FFF4DB'], [21, 11, 2, 1, '#EFE3C8'], [23, 11, 6, 1, '#B9AED5'],
      [13, 12, 6, 1, '#DACFED'], [19, 12, 2, 1, '#FFF4DB'], [21, 12, 3, 1, '#EFE3C8'], [24, 12, 5, 1, '#B9AED5'],
      [29, 12, 6, 1, '#EFE3C8'], [35, 12, 3, 1, '#B9AED5'], [38, 12, 2, 2, '#887FA9'], [40, 12, 5, 2, '#B6A990'],
      [45, 12, 1, 2, '#60566C'], [1, 13, 1, 2, '#60566C'], [2, 13, 3, 1, '#887FA9'], [5, 13, 2, 1, '#B9AED5'],
      [7, 13, 5, 1, '#FFF4DB'], [12, 13, 6, 1, '#DACFED'], [18, 13, 2, 1, '#FFF4DB'], [20, 13, 3, 1, '#EFE3C8'],
      [23, 13, 6, 1, '#B9AED5'], [29, 13, 5, 1, '#EFE3C8'], [34, 13, 4, 1, '#B9AED5'], [2, 14, 4, 1, '#887FA9'],
      [6, 14, 1, 1, '#B9AED5'], [7, 14, 6, 1, '#FFF4DB'], [13, 14, 5, 1, '#DACFED'], [18, 14, 3, 1, '#FFF4DB'],
      [21, 14, 3, 1, '#EFE3C8'], [24, 14, 6, 1, '#B9AED5'], [30, 14, 5, 1, '#EFE3C8'], [35, 14, 3, 2, '#B9AED5'],
      [38, 14, 3, 2, '#887FA9'], [41, 14, 5, 2, '#B6A990'], [46, 14, 1, 3, '#60566C'], [0, 15, 1, 13, '#60566C'],
      [1, 15, 4, 1, '#887FA9'], [5, 15, 1, 1, '#B9AED5'], [6, 15, 6, 1, '#FFF4DB'], [12, 15, 6, 1, '#DACFED'],
      [18, 15, 2, 1, '#FFF4DB'], [20, 15, 3, 1, '#EFE3C8'], [23, 15, 6, 1, '#B9AED5'], [29, 15, 6, 1, '#EFE3C8'],
      [1, 16, 4, 8, '#65988E'], [5, 16, 1, 8, '#8FC9B7'], [6, 16, 6, 8, '#F5D0BC'], [12, 16, 6, 8, '#BCE7D0'],
      [18, 16, 2, 1, '#F5D0BC'], [20, 16, 3, 1, '#EAA6A2'], [23, 16, 6, 1, '#8FC9B7'], [29, 16, 6, 1, '#EAA6A2'],
      [35, 16, 3, 1, '#8FC9B7'], [38, 16, 3, 1, '#65988E'], [41, 16, 5, 1, '#AE7779'], [18, 17, 3, 7, '#F5D0BC'],
      [21, 17, 3, 7, '#EAA6A2'], [24, 17, 6, 7, '#8FC9B7'], [30, 17, 6, 7, '#EAA6A2'], [36, 17, 3, 7, '#8FC9B7'],
      [39, 17, 3, 7, '#65988E'], [42, 17, 5, 7, '#AE7779'], [47, 17, 1, 10, '#60566C'], [1, 24, 4, 4, '#887FA9'],
      [5, 24, 1, 4, '#B9AED5'], [6, 24, 6, 4, '#FFF4DB'], [12, 24, 6, 4, '#DACFED'], [18, 24, 3, 3, '#FFF4DB'],
      [21, 24, 3, 3, '#EFE3C8'], [24, 24, 6, 3, '#B9AED5'], [30, 24, 6, 3, '#EFE3C8'], [36, 24, 3, 3, '#B9AED5'],
      [39, 24, 3, 3, '#887FA9'], [42, 24, 5, 3, '#B6A990'], [18, 27, 2, 1, '#FFF4DB'], [20, 27, 3, 1, '#EFE3C8'],
      [23, 27, 6, 1, '#B9AED5'], [29, 27, 6, 1, '#EFE3C8'], [35, 27, 3, 4, '#B9AED5'], [38, 27, 3, 4, '#887FA9'],
      [41, 27, 5, 4, '#B6A990'], [46, 27, 1, 4, '#60566C'], [1, 28, 1, 4, '#60566C'], [2, 28, 4, 3, '#887FA9'],
      [6, 28, 1, 3, '#B9AED5'], [7, 28, 6, 3, '#FFF4DB'], [13, 28, 5, 3, '#DACFED'], [18, 28, 3, 3, '#FFF4DB'],
      [21, 28, 3, 3, '#EFE3C8'], [24, 28, 6, 3, '#B9AED5'], [30, 28, 5, 3, '#EFE3C8'], [2, 31, 3, 1, '#887FA9'],
      [5, 31, 2, 1, '#B9AED5'], [7, 31, 5, 1, '#FFF4DB'], [12, 31, 6, 1, '#DACFED'], [18, 31, 2, 1, '#FFF4DB'],
      [20, 31, 3, 1, '#EFE3C8'], [23, 31, 6, 1, '#B9AED5'], [29, 31, 5, 1, '#EFE3C8'], [34, 31, 4, 1, '#B9AED5'],
      [38, 31, 2, 1, '#887FA9'], [40, 31, 5, 1, '#B6A990'], [45, 31, 1, 2, '#60566C'], [2, 32, 1, 2, '#60566C'],
      [3, 32, 3, 2, '#65988E'], [6, 32, 2, 2, '#8FC9B7'], [8, 32, 5, 2, '#F5D0BC'], [13, 32, 6, 1, '#BCE7D0'],
      [19, 32, 2, 1, '#F5D0BC'], [21, 32, 3, 1, '#EAA6A2'], [24, 32, 5, 1, '#8FC9B7'], [29, 32, 6, 1, '#EAA6A2'],
      [35, 32, 3, 1, '#8FC9B7'], [38, 32, 2, 1, '#65988E'], [40, 32, 5, 1, '#AE7779'], [13, 33, 5, 1, '#BCE7D0'],
      [18, 33, 3, 1, '#F5D0BC'], [21, 33, 2, 1, '#EAA6A2'], [23, 33, 6, 1, '#8FC9B7'], [29, 33, 5, 2, '#EAA6A2'],
      [34, 33, 3, 2, '#8FC9B7'], [37, 33, 2, 2, '#65988E'], [39, 33, 5, 2, '#AE7779'], [44, 33, 1, 2, '#60566C'],
      [3, 34, 1, 2, '#60566C'], [4, 34, 3, 2, '#65988E'], [7, 34, 1, 2, '#8FC9B7'], [8, 34, 1, 1, '#BCE7D0'],
      [9, 34, 5, 1, '#F5D0BC'], [14, 34, 5, 1, '#BCE7D0'], [19, 34, 2, 1, '#F5D0BC'], [21, 34, 3, 1, '#EAA6A2'],
      [24, 34, 5, 1, '#8FC9B7'], [8, 35, 5, 1, '#F5D0BC'], [13, 35, 5, 1, '#BCE7D0'], [18, 35, 3, 1, '#F5D0BC'],
      [21, 35, 2, 1, '#EAA6A2'], [23, 35, 5, 1, '#8FC9B7'], [28, 35, 5, 1, '#EAA6A2'], [33, 35, 3, 1, '#8FC9B7'],
      [36, 35, 2, 1, '#65988E'], [38, 35, 5, 1, '#AE7779'], [43, 35, 1, 2, '#60566C'], [4, 36, 1, 2, '#60566C'],
      [5, 36, 3, 2, '#65988E'], [8, 36, 1, 2, '#8FC9B7'], [9, 36, 5, 2, '#F5D0BC'], [14, 36, 5, 3, '#BCE7D0'],
      [19, 36, 2, 3, '#F5D0BC'], [21, 36, 3, 1, '#EAA6A2'], [24, 36, 5, 1, '#8FC9B7'], [29, 36, 5, 1, '#EAA6A2'],
      [34, 36, 2, 1, '#8FC9B7'], [36, 36, 3, 1, '#65988E'], [39, 36, 4, 1, '#AE7779'], [21, 37, 2, 2, '#EAA6A2'],
      [23, 37, 5, 2, '#8FC9B7'], [28, 37, 5, 1, '#EAA6A2'], [33, 37, 3, 1, '#8FC9B7'], [36, 37, 2, 1, '#65988E'],
      [38, 37, 4, 1, '#AE7779'], [42, 37, 1, 1, '#60566C'], [5, 38, 1, 1, '#60566C'], [6, 38, 3, 1, '#65988E'],
      [9, 38, 1, 1, '#8FC9B7'], [10, 38, 4, 1, '#F5D0BC'], [28, 38, 4, 1, '#EAA6A2'], [32, 38, 3, 1, '#8FC9B7'],
      [35, 38, 2, 2, '#65988E'], [37, 38, 4, 2, '#AE7779'], [41, 38, 1, 2, '#60566C'], [6, 39, 1, 1, '#60566C'],
      [7, 39, 3, 1, '#65988E'], [10, 39, 1, 1, '#8FC9B7'], [11, 39, 4, 1, '#F5D0BC'], [15, 39, 5, 1, '#BCE7D0'],
      [20, 39, 2, 1, '#F5D0BC'], [22, 39, 2, 1, '#EAA6A2'], [24, 39, 4, 1, '#8FC9B7'], [28, 39, 5, 1, '#EAA6A2'],
      [33, 39, 2, 1, '#8FC9B7'], [7, 40, 1, 2, '#60566C'], [8, 40, 2, 2, '#887FA9'], [10, 40, 1, 2, '#B9AED5'],
      [11, 40, 1, 1, '#DACFED'], [12, 40, 4, 1, '#FFF4DB'], [16, 40, 4, 1, '#DACFED'], [20, 40, 2, 1, '#FFF4DB'],
      [22, 40, 2, 1, '#EFE3C8'], [24, 40, 4, 1, '#B9AED5'], [28, 40, 4, 1, '#EFE3C8'], [32, 40, 3, 1, '#B9AED5'],
      [35, 40, 1, 1, '#887FA9'], [36, 40, 4, 1, '#B6A990'], [40, 40, 1, 1, '#60566C'], [11, 41, 4, 1, '#FFF4DB'],
      [15, 41, 4, 1, '#DACFED'], [19, 41, 2, 1, '#FFF4DB'], [21, 41, 2, 2, '#EFE3C8'], [23, 41, 4, 2, '#B9AED5'],
      [27, 41, 4, 2, '#EFE3C8'], [31, 41, 3, 1, '#B9AED5'], [34, 41, 1, 1, '#887FA9'], [35, 41, 4, 1, '#B6A990'],
      [39, 41, 1, 1, '#60566C'], [8, 42, 1, 1, '#60566C'], [9, 42, 2, 1, '#887FA9'], [11, 42, 1, 1, '#B9AED5'],
      [12, 42, 4, 1, '#FFF4DB'], [16, 42, 4, 1, '#DACFED'], [20, 42, 1, 1, '#FFF4DB'], [31, 42, 2, 3, '#B9AED5'],
      [33, 42, 2, 2, '#887FA9'], [35, 42, 3, 2, '#B6A990'], [38, 42, 1, 2, '#60566C'], [9, 43, 1, 1, '#60566C'],
      [10, 43, 2, 1, '#887FA9'], [12, 43, 1, 1, '#B9AED5'], [13, 43, 4, 1, '#FFF4DB'], [17, 43, 3, 1, '#DACFED'],
      [20, 43, 2, 1, '#FFF4DB'], [22, 43, 2, 1, '#EFE3C8'], [24, 43, 4, 1, '#B9AED5'], [28, 43, 3, 1, '#EFE3C8'],
      [10, 44, 1, 2, '#60566C'], [11, 44, 2, 2, '#887FA9'], [13, 44, 1, 2, '#B9AED5'], [14, 44, 3, 3, '#EFE3C8'],
      [17, 44, 4, 1, '#B9AED5'], [21, 44, 3, 1, '#EFE3C8'], [24, 44, 3, 1, '#B9AED5'], [27, 44, 4, 1, '#EFE3C8'],
      [33, 44, 1, 1, '#887FA9'], [34, 44, 3, 1, '#B6A990'], [37, 44, 1, 1, '#60566C'], [17, 45, 3, 2, '#B9AED5'],
      [20, 45, 3, 2, '#EFE3C8'], [23, 45, 4, 1, '#B9AED5'], [27, 45, 3, 1, '#EFE3C8'], [30, 45, 2, 1, '#B9AED5'],
      [32, 45, 1, 1, '#887FA9'], [33, 45, 3, 1, '#B6A990'], [36, 45, 1, 1, '#60566C'], [11, 46, 1, 1, '#60566C'],
      [12, 46, 2, 1, '#887FA9'], [23, 46, 3, 2, '#B9AED5'], [26, 46, 3, 2, '#EFE3C8'], [29, 46, 2, 2, '#B9AED5'],
      [31, 46, 1, 2, '#887FA9'], [32, 46, 3, 1, '#B6A990'], [35, 46, 1, 1, '#60566C'], [12, 47, 2, 1, '#60566C'],
      [14, 47, 1, 1, '#B9AED5'], [15, 47, 3, 1, '#EFE3C8'], [18, 47, 3, 1, '#B9AED5'], [21, 47, 2, 1, '#EFE3C8'],
      [32, 47, 2, 1, '#B6A990'], [34, 47, 1, 1, '#60566C'], [14, 48, 1, 1, '#60566C'], [15, 48, 1, 1, '#65988E'],
      [16, 48, 1, 1, '#8FC9B7'], [17, 48, 2, 1, '#EAA6A2'], [19, 48, 3, 1, '#8FC9B7'], [22, 48, 2, 3, '#EAA6A2'],
      [24, 48, 2, 3, '#8FC9B7'], [26, 48, 3, 1, '#EAA6A2'], [29, 48, 1, 1, '#8FC9B7'], [30, 48, 1, 1, '#65988E'],
      [31, 48, 2, 1, '#AE7779'], [33, 48, 1, 1, '#60566C'], [15, 49, 1, 1, '#60566C'], [16, 49, 1, 1, '#65988E'],
      [17, 49, 1, 1, '#8FC9B7'], [18, 49, 2, 2, '#EAA6A2'], [20, 49, 2, 2, '#8FC9B7'], [26, 49, 2, 2, '#EAA6A2'],
      [28, 49, 1, 2, '#8FC9B7'], [29, 49, 1, 2, '#65988E'], [30, 49, 2, 1, '#AE7779'], [32, 49, 1, 1, '#60566C'],
      [16, 50, 1, 6, '#60566C'], [17, 50, 1, 1, '#65988E'], [30, 50, 1, 1, '#AE7779'], [31, 50, 1, 6, '#60566C'],
      [17, 51, 1, 2, '#B6A990'], [18, 51, 11, 2, '#EFE3C8'], [29, 51, 2, 2, '#B6A990'], [17, 53, 14, 2, '#B6A990'],
      [18, 55, 3, 1, '#60566C'], [22, 55, 4, 1, '#60566C'], [27, 55, 3, 1, '#60566C'],
    ],
  },
  'ocean-bands': {
    w:48, h:56, name:"Ocean Bands", description:"A teal balloon with broad cream and navy horizontal bands.", category:"hot_air_balloon", era:"Modern",
    ropeAnchors:[{x:17,y:55}, {x:20,y:55}, {x:22,y:55}, {x:25,y:55}, {x:27,y:55}, {x:30,y:55}],
    rects:[
      [19, 0, 10, 1, '#1C4854'], [15, 1, 4, 1, '#1C4854'], [19, 1, 4, 1, '#68C8BD'], [23, 1, 6, 1, '#2BA9A9'],
      [29, 1, 4, 1, '#1C4854'], [12, 2, 3, 1, '#1C4854'], [15, 2, 7, 1, '#68C8BD'], [22, 2, 9, 1, '#2BA9A9'],
      [31, 2, 2, 1, '#197881'], [33, 2, 2, 1, '#1C4854'], [10, 3, 2, 1, '#1C4854'], [12, 3, 2, 1, '#2BA9A9'],
      [14, 3, 8, 1, '#68C8BD'], [22, 3, 11, 1, '#2BA9A9'], [33, 3, 2, 1, '#197881'], [35, 3, 3, 1, '#1C4854'],
      [8, 4, 2, 1, '#1C4854'], [10, 4, 2, 1, '#2BA9A9'], [12, 4, 9, 1, '#68C8BD'], [21, 4, 12, 1, '#2BA9A9'],
      [33, 4, 5, 1, '#197881'], [38, 4, 1, 1, '#1C4854'], [7, 5, 1, 1, '#1C4854'], [8, 5, 3, 1, '#2BA9A9'],
      [11, 5, 10, 1, '#68C8BD'], [21, 5, 13, 1, '#2BA9A9'], [34, 5, 5, 1, '#197881'], [39, 5, 1, 1, '#1C4854'],
      [6, 6, 1, 1, '#1C4854'], [7, 6, 4, 1, '#2BA9A9'], [11, 6, 11, 1, '#68C8BD'], [22, 6, 13, 1, '#2BA9A9'],
      [35, 6, 5, 1, '#197881'], [40, 6, 2, 1, '#1C4854'], [5, 7, 1, 1, '#1C4854'], [6, 7, 4, 1, '#2BA9A9'],
      [10, 7, 11, 1, '#68C8BD'], [21, 7, 15, 2, '#2BA9A9'], [36, 7, 6, 1, '#197881'], [42, 7, 1, 1, '#1C4854'],
      [4, 8, 1, 1, '#1C4854'], [5, 8, 4, 1, '#2BA9A9'], [9, 8, 12, 1, '#68C8BD'], [36, 8, 7, 1, '#197881'],
      [43, 8, 1, 1, '#1C4854'], [3, 9, 1, 1, '#1C4854'], [4, 9, 4, 1, '#2BA9A9'], [8, 9, 13, 2, '#68C8BD'],
      [21, 9, 16, 1, '#2BA9A9'], [37, 9, 7, 1, '#197881'], [44, 9, 1, 1, '#1C4854'], [2, 10, 1, 1, '#1C4854'],
      [3, 10, 5, 1, '#2BA9A9'], [21, 10, 17, 1, '#2BA9A9'], [38, 10, 7, 2, '#197881'], [45, 10, 1, 2, '#1C4854'],
      [1, 11, 1, 2, '#1C4854'], [2, 11, 3, 1, '#197881'], [5, 11, 2, 1, '#2BA9A9'], [7, 11, 13, 1, '#68C8BD'],
      [20, 11, 18, 1, '#2BA9A9'], [2, 12, 4, 1, '#197881'], [6, 12, 1, 1, '#2BA9A9'], [7, 12, 14, 1, '#68C8BD'],
      [21, 12, 17, 1, '#2BA9A9'], [38, 12, 8, 2, '#197881'], [46, 12, 1, 2, '#1C4854'], [0, 13, 1, 13, '#1C4854'],
      [1, 13, 4, 6, '#197881'], [5, 13, 1, 6, '#2BA9A9'], [6, 13, 14, 1, '#68C8BD'], [20, 13, 18, 1, '#2BA9A9'],
      [6, 14, 15, 5, '#68C8BD'], [21, 14, 18, 5, '#2BA9A9'], [39, 14, 8, 5, '#197881'], [47, 14, 1, 10, '#1C4854'],
      [1, 19, 4, 6, '#ADAA88'], [5, 19, 1, 6, '#F5E8BB'], [6, 19, 15, 5, '#FFF4DB'], [21, 19, 18, 5, '#F5E8BB'],
      [39, 19, 8, 5, '#ADAA88'], [6, 24, 14, 1, '#FFF4DB'], [20, 24, 18, 1, '#F5E8BB'], [38, 24, 8, 1, '#ADAA88'],
      [46, 24, 1, 4, '#1C4854'], [1, 25, 4, 1, '#273D70'], [5, 25, 1, 1, '#36588A'], [6, 25, 14, 1, '#638EB8'],
      [20, 25, 18, 1, '#36588A'], [38, 25, 8, 3, '#273D70'], [1, 26, 1, 4, '#1C4854'], [2, 26, 4, 2, '#273D70'],
      [6, 26, 1, 2, '#36588A'], [7, 26, 14, 2, '#638EB8'], [21, 26, 17, 2, '#36588A'], [2, 28, 3, 2, '#273D70'],
      [5, 28, 2, 2, '#36588A'], [7, 28, 13, 2, '#638EB8'], [20, 28, 18, 2, '#36588A'], [38, 28, 7, 3, '#273D70'],
      [45, 28, 1, 3, '#1C4854'], [2, 30, 1, 3, '#1C4854'], [3, 30, 3, 3, '#273D70'], [6, 30, 2, 3, '#36588A'],
      [8, 30, 13, 5, '#638EB8'], [21, 30, 17, 1, '#36588A'], [21, 31, 16, 3, '#36588A'], [37, 31, 7, 3, '#273D70'],
      [44, 31, 1, 3, '#1C4854'], [3, 33, 1, 2, '#1C4854'], [4, 33, 3, 2, '#273D70'], [7, 33, 1, 2, '#36588A'],
      [21, 34, 15, 2, '#36588A'], [36, 34, 7, 2, '#273D70'], [43, 34, 1, 2, '#1C4854'], [4, 35, 1, 1, '#1C4854'],
      [5, 35, 3, 1, '#273D70'], [8, 35, 1, 1, '#36588A'], [9, 35, 12, 1, '#638EB8'], [5, 36, 1, 2, '#1C4854'],
      [6, 36, 3, 2, '#ADAA88'], [9, 36, 1, 2, '#F5E8BB'], [10, 36, 11, 2, '#FFF4DB'], [21, 36, 15, 1, '#F5E8BB'],
      [36, 36, 6, 1, '#ADAA88'], [42, 36, 1, 1, '#1C4854'], [21, 37, 14, 1, '#F5E8BB'], [35, 37, 6, 2, '#ADAA88'],
      [41, 37, 1, 2, '#1C4854'], [6, 38, 1, 2, '#1C4854'], [7, 38, 3, 2, '#ADAA88'], [10, 38, 1, 3, '#F5E8BB'],
      [11, 38, 11, 1, '#FFF4DB'], [22, 38, 13, 1, '#F5E8BB'], [11, 39, 10, 2, '#FFF4DB'], [21, 39, 13, 2, '#F5E8BB'],
      [34, 39, 6, 1, '#ADAA88'], [40, 39, 1, 1, '#1C4854'], [7, 40, 1, 1, '#1C4854'], [8, 40, 2, 1, '#ADAA88'],
      [34, 40, 5, 1, '#ADAA88'], [39, 40, 1, 2, '#1C4854'], [8, 41, 1, 2, '#1C4854'], [9, 41, 2, 2, '#197881'],
      [11, 41, 1, 2, '#2BA9A9'], [12, 41, 10, 1, '#68C8BD'], [22, 41, 12, 1, '#2BA9A9'], [34, 41, 5, 1, '#197881'],
      [12, 42, 9, 1, '#68C8BD'], [21, 42, 12, 1, '#2BA9A9'], [33, 42, 5, 1, '#197881'], [38, 42, 1, 1, '#1C4854'],
      [9, 43, 1, 1, '#1C4854'], [10, 43, 2, 1, '#197881'], [12, 43, 1, 1, '#2BA9A9'], [13, 43, 9, 1, '#68C8BD'],
      [22, 43, 10, 1, '#2BA9A9'], [32, 43, 5, 1, '#197881'], [37, 43, 1, 2, '#1C4854'], [10, 44, 1, 1, '#1C4854'],
      [11, 44, 2, 1, '#197881'], [13, 44, 20, 1, '#2BA9A9'], [33, 44, 4, 1, '#197881'], [11, 45, 1, 1, '#1C4854'],
      [12, 45, 2, 1, '#197881'], [14, 45, 18, 1, '#2BA9A9'], [32, 45, 4, 1, '#197881'], [36, 45, 1, 1, '#1C4854'],
      [12, 46, 1, 1, '#1C4854'], [13, 46, 2, 1, '#197881'], [15, 46, 16, 2, '#2BA9A9'], [31, 46, 4, 1, '#197881'],
      [35, 46, 1, 1, '#1C4854'], [13, 47, 1, 1, '#1C4854'], [14, 47, 1, 1, '#197881'], [31, 47, 3, 1, '#197881'],
      [34, 47, 1, 1, '#1C4854'], [14, 48, 1, 1, '#1C4854'], [15, 48, 1, 1, '#197881'], [16, 48, 14, 1, '#2BA9A9'],
      [30, 48, 3, 1, '#197881'], [33, 48, 1, 1, '#1C4854'], [15, 49, 1, 1, '#1C4854'], [16, 49, 1, 1, '#197881'],
      [17, 49, 12, 1, '#2BA9A9'], [29, 49, 3, 1, '#197881'], [32, 49, 1, 1, '#1C4854'], [16, 50, 1, 1, '#1C4854'],
      [17, 50, 1, 1, '#197881'], [18, 50, 11, 1, '#2BA9A9'], [29, 50, 2, 1, '#197881'], [31, 50, 1, 1, '#1C4854'],
      [17, 51, 1, 2, '#1C4854'], [18, 51, 1, 2, '#273D70'], [19, 51, 9, 2, '#36588A'], [28, 51, 2, 2, '#273D70'],
      [30, 51, 1, 3, '#1C4854'], [16, 53, 1, 3, '#1C4854'], [17, 53, 13, 1, '#273D70'], [17, 54, 14, 1, '#273D70'],
      [31, 54, 1, 2, '#1C4854'], [18, 55, 2, 1, '#1C4854'], [21, 55, 1, 1, '#1C4854'], [23, 55, 2, 1, '#1C4854'],
      [26, 55, 1, 1, '#1C4854'], [28, 55, 2, 1, '#1C4854'],
    ],
  },
  'desert-sunset': {
    w:48, h:56, name:"Desert Sunset", description:"Layered sunset colours from pale gold to deep purple with discrete fabric shading.", category:"hot_air_balloon", era:"Modern",
    ropeAnchors:[{x:17,y:55}, {x:21,y:55}, {x:26,y:55}, {x:30,y:55}],
    rects:[
      [20, 0, 8, 1, '#542B4E'], [16, 1, 4, 1, '#542B4E'], [20, 1, 8, 1, '#F9D778'], [28, 1, 3, 1, '#542B4E'],
      [14, 2, 2, 1, '#542B4E'], [16, 2, 14, 1, '#F9D778'], [30, 2, 1, 1, '#C99648'], [31, 2, 3, 1, '#542B4E'],
      [12, 3, 2, 1, '#542B4E'], [14, 3, 17, 1, '#F9D778'], [31, 3, 3, 1, '#C99648'], [34, 3, 2, 1, '#542B4E'],
      [11, 4, 1, 1, '#542B4E'], [12, 4, 20, 1, '#F9D778'], [32, 4, 4, 1, '#C99648'], [36, 4, 1, 1, '#542B4E'],
      [9, 5, 2, 1, '#542B4E'], [11, 5, 21, 1, '#F9D778'], [32, 5, 5, 1, '#C99648'], [37, 5, 1, 1, '#542B4E'],
      [8, 6, 1, 1, '#542B4E'], [9, 6, 25, 1, '#F9D778'], [34, 6, 4, 1, '#C99648'], [38, 6, 2, 1, '#542B4E'],
      [7, 7, 1, 1, '#542B4E'], [8, 7, 27, 1, '#F9D778'], [35, 7, 5, 1, '#C99648'], [40, 7, 1, 1, '#542B4E'],
      [6, 8, 1, 1, '#542B4E'], [7, 8, 28, 1, '#F9D778'], [35, 8, 6, 2, '#C99648'], [41, 8, 1, 2, '#542B4E'],
      [5, 9, 1, 1, '#542B4E'], [6, 9, 29, 1, '#F9D778'], [4, 10, 1, 2, '#542B4E'], [5, 10, 31, 1, '#F9D778'],
      [36, 10, 6, 1, '#C99648'], [42, 10, 1, 1, '#542B4E'], [5, 11, 3, 1, '#CC713D'], [8, 11, 28, 1, '#F5A95E'],
      [36, 11, 7, 1, '#CC713D'], [43, 11, 1, 1, '#542B4E'], [3, 12, 1, 1, '#542B4E'], [4, 12, 3, 1, '#CC713D'],
      [7, 12, 30, 1, '#F5A95E'], [37, 12, 7, 2, '#CC713D'], [44, 12, 1, 2, '#542B4E'], [2, 13, 1, 3, '#542B4E'],
      [3, 13, 3, 3, '#CC713D'], [6, 13, 31, 1, '#F5A95E'], [6, 14, 32, 2, '#F5A95E'], [38, 14, 7, 3, '#CC713D'],
      [45, 14, 1, 3, '#542B4E'], [1, 16, 1, 3, '#542B4E'], [2, 16, 3, 1, '#CC713D'], [5, 16, 33, 1, '#F5A95E'],
      [2, 17, 4, 2, '#CC713D'], [6, 17, 32, 2, '#F5A95E'], [38, 17, 8, 4, '#CC713D'], [46, 17, 1, 4, '#542B4E'],
      [0, 19, 1, 13, '#542B4E'], [1, 19, 4, 3, '#CC713D'], [5, 19, 33, 2, '#F5A95E'], [5, 21, 34, 1, '#F5A95E'],
      [39, 21, 8, 1, '#CC713D'], [47, 21, 1, 9, '#542B4E'], [1, 22, 4, 10, '#AD484E'], [5, 22, 34, 8, '#EA7771'],
      [39, 22, 8, 8, '#AD484E'], [5, 30, 33, 2, '#EA7771'], [38, 30, 8, 3, '#AD484E'], [46, 30, 1, 4, '#542B4E'],
      [1, 32, 1, 3, '#542B4E'], [2, 32, 4, 1, '#AD484E'], [6, 32, 32, 1, '#EA7771'], [2, 33, 4, 1, '#963E66'],
      [6, 33, 32, 1, '#CF618B'], [38, 33, 8, 1, '#963E66'], [2, 34, 3, 1, '#963E66'], [5, 34, 33, 1, '#CF618B'],
      [38, 34, 7, 3, '#963E66'], [45, 34, 1, 3, '#542B4E'], [2, 35, 1, 3, '#542B4E'], [3, 35, 3, 3, '#963E66'],
      [6, 35, 32, 2, '#CF618B'], [6, 37, 31, 1, '#CF618B'], [37, 37, 7, 2, '#963E66'], [44, 37, 1, 2, '#542B4E'],
      [3, 38, 1, 2, '#542B4E'], [4, 38, 3, 2, '#963E66'], [7, 38, 30, 1, '#CF618B'], [7, 39, 29, 1, '#CF618B'],
      [36, 39, 7, 1, '#963E66'], [43, 39, 1, 1, '#542B4E'], [4, 40, 1, 1, '#542B4E'], [5, 40, 3, 1, '#963E66'],
      [8, 40, 28, 1, '#CF618B'], [36, 40, 6, 2, '#963E66'], [42, 40, 1, 2, '#542B4E'], [5, 41, 1, 1, '#542B4E'],
      [6, 41, 3, 1, '#963E66'], [9, 41, 27, 1, '#CF618B'], [6, 42, 1, 2, '#542B4E'], [7, 42, 3, 2, '#963E66'],
      [10, 42, 25, 1, '#CF618B'], [35, 42, 6, 1, '#963E66'], [41, 42, 1, 1, '#542B4E'], [10, 43, 24, 1, '#CF618B'],
      [34, 43, 6, 1, '#963E66'], [40, 43, 1, 1, '#542B4E'], [7, 44, 2, 1, '#542B4E'], [9, 44, 1, 1, '#523B78'],
      [10, 44, 24, 1, '#8C62A9'], [34, 44, 5, 1, '#523B78'], [39, 44, 1, 1, '#542B4E'], [9, 45, 1, 1, '#542B4E'],
      [10, 45, 2, 1, '#523B78'], [12, 45, 21, 1, '#8C62A9'], [33, 45, 5, 1, '#523B78'], [38, 45, 1, 1, '#542B4E'],
      [10, 46, 1, 1, '#542B4E'], [11, 46, 2, 1, '#523B78'], [13, 46, 20, 1, '#8C62A9'], [33, 46, 4, 1, '#523B78'],
      [37, 46, 1, 1, '#542B4E'], [11, 47, 1, 1, '#542B4E'], [12, 47, 2, 1, '#523B78'], [14, 47, 18, 1, '#8C62A9'],
      [32, 47, 4, 1, '#523B78'], [36, 47, 1, 1, '#542B4E'], [12, 48, 1, 1, '#542B4E'], [13, 48, 2, 1, '#523B78'],
      [15, 48, 16, 1, '#8C62A9'], [31, 48, 3, 1, '#523B78'], [34, 48, 2, 1, '#542B4E'], [13, 49, 2, 1, '#542B4E'],
      [15, 49, 15, 1, '#8C62A9'], [30, 49, 3, 1, '#523B78'], [33, 49, 1, 1, '#542B4E'], [15, 50, 1, 1, '#542B4E'],
      [16, 50, 1, 1, '#523B78'], [17, 50, 12, 1, '#8C62A9'], [29, 50, 3, 1, '#523B78'], [32, 50, 1, 1, '#542B4E'],
      [16, 51, 1, 5, '#542B4E'], [17, 51, 1, 2, '#382F5D'], [18, 51, 11, 2, '#504375'], [29, 51, 2, 2, '#382F5D'],
      [31, 51, 1, 5, '#542B4E'], [17, 53, 14, 2, '#382F5D'], [18, 55, 3, 1, '#542B4E'], [22, 55, 4, 1, '#542B4E'],
      [27, 55, 3, 1, '#542B4E'],
    ],
  },
  'midnight-stars': {
    w:48, h:56, name:"Midnight Stars", description:"Deep blue envelope embellished with tiny gold stars and a golden skirt.", category:"hot_air_balloon", era:"Modern",
    ropeAnchors:[{x:17,y:55}, {x:20,y:55}, {x:22,y:55}, {x:25,y:55}, {x:27,y:55}, {x:30,y:55}],
    rects:[
      [20, 0, 8, 1, '#192B48'], [16, 1, 4, 1, '#192B48'], [20, 1, 2, 1, '#5579AA'], [22, 1, 1, 2, '#456492'],
      [23, 1, 1, 2, '#293D70'], [24, 1, 2, 2, '#324D7B'], [26, 1, 2, 1, '#293D70'], [28, 1, 4, 1, '#192B48'],
      [14, 2, 2, 1, '#192B48'], [16, 2, 1, 1, '#324D7B'], [17, 2, 2, 1, '#456492'], [19, 2, 3, 1, '#5579AA'],
      [26, 2, 3, 2, '#293D70'], [29, 2, 1, 1, '#324D7B'], [30, 2, 1, 1, '#253456'], [31, 2, 1, 1, '#1D3157'],
      [32, 2, 2, 1, '#192B48'], [11, 3, 3, 1, '#192B48'], [14, 3, 3, 2, '#456492'], [17, 3, 3, 1, '#5579AA'],
      [20, 3, 2, 1, '#456492'], [22, 3, 1, 1, '#293D70'], [23, 3, 3, 1, '#324D7B'], [29, 3, 2, 1, '#324D7B'],
      [31, 3, 1, 1, '#253456'], [32, 3, 2, 1, '#1D3157'], [34, 3, 2, 1, '#192B48'], [10, 4, 1, 1, '#192B48'],
      [11, 4, 3, 1, '#324D7B'], [17, 4, 4, 1, '#5579AA'], [21, 4, 1, 1, '#456492'], [22, 4, 2, 2, '#293D70'],
      [24, 4, 3, 1, '#324D7B'], [27, 4, 4, 1, '#293D70'], [31, 4, 2, 2, '#324D7B'], [33, 4, 1, 1, '#253456'],
      [34, 4, 2, 1, '#1D3157'], [36, 4, 2, 1, '#192B48'], [9, 5, 1, 1, '#192B48'], [10, 5, 3, 1, '#324D7B'],
      [13, 5, 4, 1, '#456492'], [17, 5, 3, 1, '#5579AA'], [20, 5, 2, 1, '#456492'], [24, 5, 4, 1, '#324D7B'],
      [28, 5, 3, 1, '#293D70'], [33, 5, 2, 1, '#253456'], [35, 5, 3, 1, '#1D3157'], [38, 5, 1, 1, '#192B48'],
      [7, 6, 2, 1, '#192B48'], [9, 6, 2, 1, '#324D7B'], [11, 6, 4, 2, '#456492'], [15, 6, 4, 2, '#5579AA'],
      [19, 6, 2, 4, '#456492'], [21, 6, 2, 5, '#293D70'], [23, 6, 4, 1, '#324D7B'], [27, 6, 4, 1, '#293D70'],
      [31, 6, 3, 1, '#324D7B'], [34, 6, 1, 1, '#253456'], [35, 6, 4, 1, '#1D3157'], [39, 6, 1, 1, '#192B48'],
      [6, 7, 1, 1, '#192B48'], [7, 7, 4, 1, '#324D7B'], [23, 7, 5, 3, '#324D7B'], [28, 7, 4, 2, '#293D70'],
      [32, 7, 2, 1, '#324D7B'], [34, 7, 2, 1, '#253456'], [36, 7, 4, 1, '#1D3157'], [40, 7, 1, 1, '#192B48'],
      [5, 8, 1, 1, '#192B48'], [6, 8, 4, 1, '#324D7B'], [10, 8, 4, 1, '#456492'], [14, 8, 5, 2, '#5579AA'],
      [32, 8, 3, 1, '#324D7B'], [35, 8, 2, 1, '#253456'], [37, 8, 4, 1, '#1D3157'], [41, 8, 1, 1, '#192B48'],
      [4, 9, 1, 1, '#192B48'], [5, 9, 4, 1, '#324D7B'], [9, 9, 5, 1, '#456492'], [28, 9, 1, 1, '#FFE1A2'],
      [29, 9, 4, 1, '#293D70'], [33, 9, 3, 2, '#324D7B'], [36, 9, 2, 2, '#253456'], [38, 9, 4, 1, '#1D3157'],
      [42, 9, 1, 1, '#192B48'], [3, 10, 1, 2, '#192B48'], [4, 10, 4, 1, '#324D7B'], [8, 10, 5, 1, '#456492'],
      [13, 10, 5, 1, '#5579AA'], [18, 10, 3, 1, '#456492'], [23, 10, 4, 1, '#324D7B'], [27, 10, 3, 1, '#FFE1A2'],
      [30, 10, 3, 1, '#293D70'], [38, 10, 5, 1, '#1D3157'], [43, 10, 1, 1, '#192B48'], [4, 11, 3, 1, '#253456'],
      [7, 11, 1, 1, '#324D7B'], [8, 11, 1, 1, '#5579AA'], [9, 11, 5, 1, '#456492'], [14, 11, 5, 1, '#5579AA'],
      [19, 11, 2, 1, '#456492'], [21, 11, 3, 1, '#293D70'], [24, 11, 4, 1, '#324D7B'], [28, 11, 1, 1, '#FFE1A2'],
      [29, 11, 5, 2, '#293D70'], [34, 11, 3, 2, '#324D7B'], [37, 11, 2, 2, '#253456'], [39, 11, 5, 2, '#1D3157'],
      [44, 11, 1, 2, '#192B48'], [2, 12, 1, 2, '#192B48'], [3, 12, 3, 2, '#253456'], [6, 12, 2, 2, '#324D7B'],
      [8, 12, 5, 1, '#456492'], [13, 12, 1, 1, '#FFE1A2'], [14, 12, 4, 1, '#5579AA'], [18, 12, 3, 1, '#456492'],
      [21, 12, 2, 1, '#293D70'], [23, 12, 6, 1, '#324D7B'], [8, 13, 4, 1, '#456492'], [12, 13, 3, 1, '#FFE1A2'],
      [15, 13, 4, 1, '#5579AA'], [19, 13, 2, 1, '#456492'], [21, 13, 3, 1, '#293D70'], [24, 13, 5, 1, '#324D7B'],
      [29, 13, 6, 1, '#293D70'], [35, 13, 3, 1, '#324D7B'], [38, 13, 2, 2, '#253456'], [40, 13, 5, 2, '#1D3157'],
      [45, 13, 1, 2, '#192B48'], [1, 14, 1, 3, '#192B48'], [2, 14, 3, 1, '#253456'], [5, 14, 2, 1, '#324D7B'],
      [7, 14, 5, 1, '#456492'], [12, 14, 1, 1, '#5579AA'], [13, 14, 1, 1, '#FFE1A2'], [14, 14, 4, 1, '#5579AA'],
      [18, 14, 2, 1, '#456492'], [20, 14, 3, 1, '#293D70'], [23, 14, 6, 1, '#324D7B'], [29, 14, 5, 1, '#293D70'],
      [34, 14, 4, 1, '#324D7B'], [2, 15, 4, 2, '#253456'], [6, 15, 1, 2, '#324D7B'], [7, 15, 6, 2, '#456492'],
      [13, 15, 5, 2, '#5579AA'], [18, 15, 3, 2, '#456492'], [21, 15, 3, 2, '#293D70'], [24, 15, 6, 2, '#324D7B'],
      [30, 15, 5, 2, '#293D70'], [35, 15, 3, 3, '#324D7B'], [38, 15, 3, 3, '#253456'], [41, 15, 5, 3, '#1D3157'],
      [46, 15, 1, 3, '#192B48'], [0, 17, 1, 11, '#192B48'], [1, 17, 4, 11, '#253456'], [5, 17, 1, 11, '#324D7B'],
      [6, 17, 6, 9, '#456492'], [12, 17, 6, 6, '#5579AA'], [18, 17, 2, 1, '#456492'], [20, 17, 3, 1, '#293D70'],
      [23, 17, 6, 1, '#324D7B'], [29, 17, 6, 1, '#293D70'], [18, 18, 3, 4, '#456492'], [21, 18, 3, 8, '#293D70'],
      [24, 18, 6, 8, '#324D7B'], [30, 18, 6, 2, '#293D70'], [36, 18, 3, 1, '#324D7B'], [39, 18, 3, 8, '#253456'],
      [42, 18, 5, 8, '#1D3157'], [47, 18, 1, 8, '#192B48'], [36, 19, 1, 1, '#FFE1A2'], [37, 19, 2, 1, '#324D7B'],
      [30, 20, 5, 1, '#293D70'], [35, 20, 3, 1, '#FFE1A2'], [38, 20, 1, 1, '#324D7B'], [30, 21, 6, 5, '#293D70'],
      [36, 21, 1, 1, '#FFE1A2'], [37, 21, 2, 1, '#324D7B'], [18, 22, 1, 1, '#FFE1A2'], [19, 22, 2, 1, '#456492'],
      [36, 22, 3, 4, '#324D7B'], [12, 23, 5, 1, '#5579AA'], [17, 23, 3, 1, '#FFE1A2'], [20, 23, 1, 1, '#456492'],
      [12, 24, 6, 4, '#5579AA'], [18, 24, 1, 1, '#FFE1A2'], [19, 24, 2, 1, '#456492'], [18, 25, 3, 1, '#456492'],
      [6, 26, 1, 1, '#456492'], [7, 26, 1, 1, '#FFE1A2'], [8, 26, 4, 1, '#456492'], [18, 26, 2, 2, '#456492'],
      [20, 26, 3, 2, '#293D70'], [23, 26, 6, 2, '#324D7B'], [29, 26, 6, 2, '#293D70'], [35, 26, 3, 4, '#324D7B'],
      [38, 26, 3, 4, '#253456'], [41, 26, 5, 4, '#1D3157'], [46, 26, 1, 4, '#192B48'], [6, 27, 3, 1, '#FFE1A2'],
      [9, 27, 3, 1, '#456492'], [1, 28, 1, 3, '#192B48'], [2, 28, 4, 2, '#253456'], [6, 28, 1, 2, '#324D7B'],
      [7, 28, 1, 1, '#FFE1A2'], [8, 28, 5, 1, '#456492'], [13, 28, 5, 2, '#5579AA'], [18, 28, 3, 2, '#456492'],
      [21, 28, 3, 2, '#293D70'], [24, 28, 6, 2, '#324D7B'], [30, 28, 5, 2, '#293D70'], [7, 29, 6, 1, '#456492'],
      [2, 30, 3, 1, '#253456'], [5, 30, 2, 1, '#324D7B'], [7, 30, 5, 1, '#456492'], [12, 30, 6, 1, '#5579AA'],
      [18, 30, 2, 1, '#456492'], [20, 30, 3, 1, '#293D70'], [23, 30, 6, 1, '#324D7B'], [29, 30, 1, 1, '#FFE1A2'],
      [30, 30, 4, 1, '#293D70'], [34, 30, 4, 1, '#324D7B'], [38, 30, 2, 3, '#253456'], [40, 30, 5, 3, '#1D3157'],
      [45, 30, 1, 3, '#192B48'], [2, 31, 1, 3, '#192B48'], [3, 31, 3, 3, '#253456'], [6, 31, 2, 3, '#324D7B'],
      [8, 31, 5, 3, '#456492'], [13, 31, 6, 2, '#5579AA'], [19, 31, 2, 2, '#456492'], [21, 31, 3, 2, '#293D70'],
      [24, 31, 4, 1, '#324D7B'], [28, 31, 3, 1, '#FFE1A2'], [31, 31, 4, 1, '#293D70'], [35, 31, 3, 2, '#324D7B'],
      [24, 32, 5, 1, '#324D7B'], [29, 32, 1, 1, '#FFE1A2'], [30, 32, 5, 1, '#293D70'], [13, 33, 5, 1, '#5579AA'],
      [18, 33, 3, 1, '#456492'], [21, 33, 2, 1, '#293D70'], [23, 33, 6, 1, '#324D7B'], [29, 33, 5, 2, '#293D70'],
      [34, 33, 3, 1, '#324D7B'], [37, 33, 1, 1, '#FFE1A2'], [38, 33, 1, 1, '#253456'], [39, 33, 5, 2, '#1D3157'],
      [44, 33, 1, 2, '#192B48'], [3, 34, 1, 2, '#192B48'], [4, 34, 3, 2, '#253456'], [7, 34, 1, 2, '#324D7B'],
      [8, 34, 1, 1, '#5579AA'], [9, 34, 5, 1, '#456492'], [14, 34, 5, 1, '#5579AA'], [19, 34, 2, 1, '#456492'],
      [21, 34, 3, 1, '#293D70'], [24, 34, 5, 1, '#324D7B'], [34, 34, 2, 1, '#324D7B'], [36, 34, 3, 1, '#FFE1A2'],
      [8, 35, 5, 1, '#456492'], [13, 35, 5, 1, '#5579AA'], [18, 35, 3, 1, '#456492'], [21, 35, 2, 1, '#293D70'],
      [23, 35, 5, 1, '#324D7B'], [28, 35, 5, 1, '#293D70'], [33, 35, 3, 1, '#324D7B'], [36, 35, 1, 1, '#253456'],
      [37, 35, 1, 1, '#FFE1A2'], [38, 35, 5, 1, '#1D3157'], [43, 35, 1, 2, '#192B48'], [4, 36, 1, 1, '#192B48'],
      [5, 36, 3, 1, '#253456'], [8, 36, 1, 1, '#324D7B'], [9, 36, 5, 1, '#456492'], [14, 36, 5, 1, '#5579AA'],
      [19, 36, 2, 3, '#456492'], [21, 36, 3, 2, '#293D70'], [24, 36, 5, 2, '#324D7B'], [29, 36, 5, 1, '#293D70'],
      [34, 36, 2, 1, '#324D7B'], [36, 36, 3, 1, '#253456'], [39, 36, 4, 1, '#1D3157'], [5, 37, 1, 2, '#192B48'],
      [6, 37, 3, 2, '#253456'], [9, 37, 1, 2, '#324D7B'], [10, 37, 5, 1, '#456492'], [15, 37, 4, 1, '#5579AA'],
      [29, 37, 4, 1, '#293D70'], [33, 37, 3, 1, '#324D7B'], [36, 37, 2, 1, '#253456'], [38, 37, 4, 1, '#1D3157'],
      [42, 37, 1, 1, '#192B48'], [10, 38, 4, 1, '#456492'], [14, 38, 5, 1, '#5579AA'], [21, 38, 2, 1, '#293D70'],
      [23, 38, 5, 1, '#324D7B'], [28, 38, 4, 1, '#293D70'], [32, 38, 3, 1, '#324D7B'], [35, 38, 2, 2, '#253456'],
      [37, 38, 4, 2, '#1D3157'], [41, 38, 1, 2, '#192B48'], [6, 39, 1, 1, '#192B48'], [7, 39, 3, 1, '#253456'],
      [10, 39, 1, 3, '#324D7B'], [11, 39, 4, 1, '#456492'], [15, 39, 5, 1, '#5579AA'], [20, 39, 1, 1, '#456492'],
      [21, 39, 1, 1, '#FFE1A2'], [22, 39, 2, 1, '#293D70'], [24, 39, 4, 2, '#324D7B'], [28, 39, 5, 1, '#293D70'],
      [33, 39, 2, 1, '#324D7B'], [7, 40, 1, 2, '#192B48'], [8, 40, 2, 2, '#253456'], [11, 40, 1, 1, '#5579AA'],
      [12, 40, 4, 1, '#456492'], [16, 40, 4, 1, '#5579AA'], [20, 40, 3, 1, '#FFE1A2'], [23, 40, 1, 1, '#293D70'],
      [28, 40, 4, 1, '#293D70'], [32, 40, 3, 1, '#324D7B'], [35, 40, 1, 1, '#253456'], [36, 40, 4, 1, '#1D3157'],
      [40, 40, 1, 1, '#192B48'], [11, 41, 4, 1, '#456492'], [15, 41, 4, 1, '#5579AA'], [19, 41, 2, 1, '#456492'],
      [21, 41, 1, 1, '#FFE1A2'], [22, 41, 1, 1, '#293D70'], [23, 41, 4, 2, '#324D7B'], [27, 41, 4, 2, '#293D70'],
      [31, 41, 3, 1, '#324D7B'], [34, 41, 1, 1, '#253456'], [35, 41, 4, 1, '#1D3157'], [39, 41, 1, 1, '#192B48'],
      [8, 42, 1, 1, '#192B48'], [9, 42, 2, 1, '#253456'], [11, 42, 1, 1, '#324D7B'], [12, 42, 4, 1, '#456492'],
      [16, 42, 4, 1, '#5579AA'], [20, 42, 1, 1, '#456492'], [21, 42, 2, 1, '#293D70'], [31, 42, 2, 3, '#324D7B'],
      [33, 42, 2, 2, '#253456'], [35, 42, 3, 2, '#1D3157'], [38, 42, 1, 2, '#192B48'], [9, 43, 1, 1, '#192B48'],
      [10, 43, 2, 1, '#253456'], [12, 43, 1, 1, '#324D7B'], [13, 43, 4, 1, '#456492'], [17, 43, 3, 1, '#5579AA'],
      [20, 43, 2, 1, '#456492'], [22, 43, 2, 1, '#293D70'], [24, 43, 4, 1, '#324D7B'], [28, 43, 3, 1, '#293D70'],
      [10, 44, 1, 1, '#192B48'], [11, 44, 2, 1, '#253456'], [13, 44, 1, 1, '#324D7B'], [14, 44, 3, 1, '#293D70'],
      [17, 44, 4, 1, '#324D7B'], [21, 44, 3, 4, '#293D70'], [24, 44, 3, 4, '#324D7B'], [27, 44, 4, 1, '#293D70'],
      [33, 44, 1, 1, '#253456'], [34, 44, 3, 1, '#1D3157'], [37, 44, 1, 1, '#192B48'], [11, 45, 1, 1, '#192B48'],
      [12, 45, 2, 1, '#253456'], [14, 45, 1, 1, '#324D7B'], [15, 45, 3, 2, '#293D70'], [18, 45, 3, 2, '#324D7B'],
      [27, 45, 3, 2, '#293D70'], [30, 45, 2, 1, '#324D7B'], [32, 45, 1, 1, '#253456'], [33, 45, 3, 1, '#1D3157'],
      [36, 45, 1, 1, '#192B48'], [12, 46, 1, 1, '#192B48'], [13, 46, 2, 1, '#253456'], [30, 46, 1, 1, '#324D7B'],
      [31, 46, 2, 1, '#253456'], [33, 46, 2, 1, '#1D3157'], [35, 46, 1, 1, '#192B48'], [13, 47, 1, 1, '#192B48'],
      [14, 47, 1, 1, '#253456'], [15, 47, 1, 1, '#324D7B'], [16, 47, 3, 1, '#293D70'], [19, 47, 2, 1, '#324D7B'],
      [27, 47, 2, 1, '#293D70'], [29, 47, 2, 1, '#324D7B'], [31, 47, 1, 1, '#253456'], [32, 47, 2, 1, '#1D3157'],
      [34, 47, 1, 1, '#192B48'], [14, 48, 1, 1, '#192B48'], [15, 48, 1, 1, '#253456'], [16, 48, 1, 1, '#324D7B'],
      [17, 48, 2, 1, '#293D70'], [19, 48, 3, 1, '#324D7B'], [22, 48, 2, 3, '#293D70'], [24, 48, 2, 3, '#324D7B'],
      [26, 48, 3, 1, '#293D70'], [29, 48, 1, 1, '#324D7B'], [30, 48, 1, 1, '#253456'], [31, 48, 2, 1, '#1D3157'],
      [33, 48, 1, 1, '#192B48'], [15, 49, 1, 1, '#192B48'], [16, 49, 1, 1, '#253456'], [17, 49, 1, 1, '#324D7B'],
      [18, 49, 2, 2, '#293D70'], [20, 49, 2, 2, '#324D7B'], [26, 49, 2, 2, '#293D70'], [28, 49, 1, 2, '#324D7B'],
      [29, 49, 1, 2, '#253456'], [30, 49, 2, 1, '#1D3157'], [32, 49, 1, 1, '#192B48'], [16, 50, 1, 1, '#192B48'],
      [17, 50, 1, 1, '#253456'], [30, 50, 1, 1, '#1D3157'], [31, 50, 1, 1, '#192B48'], [17, 51, 1, 2, '#192B48'],
      [18, 51, 1, 2, '#AD813C'], [19, 51, 9, 2, '#ECC15F'], [28, 51, 2, 2, '#AD813C'], [30, 51, 1, 3, '#192B48'],
      [16, 53, 1, 3, '#192B48'], [17, 53, 13, 1, '#AD813C'], [17, 54, 14, 1, '#AD813C'], [31, 54, 1, 2, '#192B48'],
      [18, 55, 2, 1, '#192B48'], [21, 55, 1, 1, '#192B48'], [23, 55, 2, 1, '#192B48'], [26, 55, 1, 1, '#192B48'],
      [28, 55, 2, 1, '#192B48'],
    ],
  },
  'tricolour-sport': {
    w:48, h:56, name:"Tricolour Sport", description:"Sporting balloon with sweeping red, white and blue diagonal bands.", category:"hot_air_balloon", era:"Modern",
    ropeAnchors:[{x:17,y:55}, {x:21,y:55}, {x:26,y:55}, {x:30,y:55}],
    rects:[
      [19, 0, 10, 1, '#303C5A'], [15, 1, 4, 1, '#303C5A'], [19, 1, 2, 1, '#F47468'], [21, 1, 2, 1, '#FFF9E8'],
      [23, 1, 3, 1, '#E0E6E9'], [26, 1, 3, 1, '#3479BE'], [29, 1, 4, 1, '#303C5A'], [12, 2, 3, 1, '#303C5A'],
      [15, 2, 4, 1, '#F47468'], [19, 2, 3, 1, '#FFF9E8'], [22, 2, 4, 2, '#E0E6E9'], [26, 2, 5, 1, '#3479BE'],
      [31, 2, 1, 1, '#244B84'], [32, 2, 1, 1, '#9A3540'], [33, 2, 2, 1, '#303C5A'], [10, 3, 2, 1, '#303C5A'],
      [12, 3, 2, 1, '#D8464B'], [14, 3, 4, 1, '#F47468'], [18, 3, 4, 1, '#FFF9E8'], [26, 3, 7, 2, '#3479BE'],
      [33, 3, 2, 2, '#244B84'], [35, 3, 3, 1, '#303C5A'], [8, 4, 2, 1, '#303C5A'], [10, 4, 2, 1, '#D8464B'],
      [12, 4, 4, 1, '#F47468'], [16, 4, 5, 1, '#FFF9E8'], [21, 4, 5, 1, '#E0E6E9'], [35, 4, 3, 1, '#9A3540'],
      [38, 4, 1, 1, '#303C5A'], [7, 5, 1, 1, '#303C5A'], [8, 5, 3, 1, '#D8464B'], [11, 5, 4, 1, '#F47468'],
      [15, 5, 6, 1, '#FFF9E8'], [21, 5, 4, 1, '#E0E6E9'], [25, 5, 9, 1, '#3479BE'], [34, 5, 1, 1, '#244B84'],
      [35, 5, 4, 1, '#9A3540'], [39, 5, 1, 1, '#303C5A'], [6, 6, 1, 1, '#303C5A'], [7, 6, 4, 1, '#D8464B'],
      [11, 6, 3, 1, '#F47468'], [14, 6, 8, 1, '#FFF9E8'], [22, 6, 3, 1, '#E0E6E9'], [25, 6, 10, 1, '#3479BE'],
      [35, 6, 1, 1, '#244B84'], [36, 6, 4, 1, '#9A3540'], [40, 6, 2, 1, '#303C5A'], [5, 7, 1, 1, '#303C5A'],
      [6, 7, 4, 1, '#D8464B'], [10, 7, 3, 1, '#F47468'], [13, 7, 8, 1, '#FFF9E8'], [21, 7, 4, 1, '#E0E6E9'],
      [25, 7, 11, 1, '#3479BE'], [36, 7, 6, 1, '#9A3540'], [42, 7, 1, 1, '#303C5A'], [4, 8, 1, 1, '#303C5A'],
      [5, 8, 4, 1, '#D8464B'], [9, 8, 3, 1, '#F47468'], [12, 8, 9, 1, '#FFF9E8'], [21, 8, 3, 2, '#E0E6E9'],
      [24, 8, 12, 1, '#3479BE'], [36, 8, 1, 1, '#244B84'], [37, 8, 6, 1, '#9A3540'], [43, 8, 1, 1, '#303C5A'],
      [3, 9, 1, 1, '#303C5A'], [4, 9, 4, 1, '#D8464B'], [8, 9, 3, 1, '#F47468'], [11, 9, 10, 1, '#FFF9E8'],
      [24, 9, 13, 1, '#3479BE'], [37, 9, 7, 1, '#9A3540'], [44, 9, 1, 1, '#303C5A'], [2, 10, 1, 1, '#303C5A'],
      [3, 10, 5, 1, '#D8464B'], [8, 10, 2, 1, '#F47468'], [10, 10, 11, 1, '#FFF9E8'], [21, 10, 2, 1, '#E0E6E9'],
      [23, 10, 14, 1, '#3479BE'], [37, 10, 1, 1, '#D8464B'], [38, 10, 7, 2, '#9A3540'], [45, 10, 1, 2, '#303C5A'],
      [1, 11, 1, 2, '#303C5A'], [2, 11, 3, 1, '#9A3540'], [5, 11, 2, 1, '#D8464B'], [7, 11, 1, 2, '#F47468'],
      [8, 11, 12, 1, '#FFF9E8'], [20, 11, 2, 1, '#E0E6E9'], [22, 11, 14, 2, '#3479BE'], [36, 11, 2, 2, '#D8464B'],
      [2, 12, 4, 1, '#9A3540'], [6, 12, 1, 1, '#D8464B'], [8, 12, 13, 1, '#FFF9E8'], [21, 12, 1, 1, '#E0E6E9'],
      [38, 12, 8, 2, '#9A3540'], [46, 12, 1, 2, '#303C5A'], [0, 13, 1, 13, '#303C5A'], [1, 13, 4, 3, '#9A3540'],
      [5, 13, 1, 2, '#D8464B'], [6, 13, 14, 3, '#FFF9E8'], [20, 13, 1, 1, '#E0E6E9'], [21, 13, 14, 2, '#3479BE'],
      [35, 13, 3, 1, '#D8464B'], [20, 14, 1, 2, '#6FB3DD'], [35, 14, 4, 1, '#D8464B'], [39, 14, 8, 5, '#9A3540'],
      [47, 14, 1, 10, '#303C5A'], [5, 15, 1, 11, '#E0E6E9'], [21, 15, 13, 2, '#3479BE'], [34, 15, 5, 2, '#D8464B'],
      [1, 16, 3, 2, '#9A3540'], [4, 16, 1, 2, '#B8BDC7'], [6, 16, 13, 1, '#FFF9E8'], [19, 16, 2, 1, '#6FB3DD'],
      [6, 17, 12, 2, '#FFF9E8'], [18, 17, 3, 2, '#6FB3DD'], [21, 17, 12, 1, '#3479BE'], [33, 17, 6, 1, '#D8464B'],
      [1, 18, 2, 1, '#9A3540'], [3, 18, 2, 1, '#B8BDC7'], [21, 18, 11, 2, '#3479BE'], [32, 18, 7, 2, '#D8464B'],
      [1, 19, 1, 2, '#9A3540'], [2, 19, 3, 2, '#B8BDC7'], [6, 19, 11, 1, '#FFF9E8'], [17, 19, 4, 1, '#6FB3DD'],
      [39, 19, 7, 2, '#9A3540'], [46, 19, 1, 2, '#B8BDC7'], [6, 20, 10, 2, '#FFF9E8'], [16, 20, 5, 2, '#6FB3DD'],
      [21, 20, 10, 1, '#3479BE'], [31, 20, 8, 1, '#D8464B'], [1, 21, 4, 5, '#B8BDC7'], [21, 21, 9, 2, '#3479BE'],
      [30, 21, 9, 2, '#D8464B'], [39, 21, 6, 1, '#9A3540'], [45, 21, 2, 1, '#B8BDC7'], [6, 22, 9, 1, '#FFF9E8'],
      [15, 22, 6, 1, '#6FB3DD'], [39, 22, 5, 2, '#9A3540'], [44, 22, 3, 2, '#B8BDC7'], [6, 23, 8, 1, '#FFF9E8'],
      [14, 23, 7, 1, '#6FB3DD'], [21, 23, 8, 1, '#3479BE'], [29, 23, 10, 1, '#D8464B'], [6, 24, 7, 2, '#FFF9E8'],
      [13, 24, 7, 2, '#6FB3DD'], [20, 24, 8, 1, '#3479BE'], [28, 24, 10, 1, '#D8464B'], [38, 24, 4, 1, '#9A3540'],
      [42, 24, 4, 1, '#B8BDC7'], [46, 24, 1, 4, '#303C5A'], [20, 25, 7, 1, '#3479BE'], [27, 25, 11, 2, '#D8464B'],
      [38, 25, 3, 2, '#9A3540'], [41, 25, 5, 2, '#B8BDC7'], [1, 26, 1, 4, '#303C5A'], [2, 26, 4, 2, '#B8BDC7'],
      [6, 26, 1, 2, '#E0E6E9'], [7, 26, 6, 1, '#FFF9E8'], [13, 26, 8, 1, '#6FB3DD'], [21, 26, 6, 1, '#3479BE'],
      [7, 27, 5, 1, '#FFF9E8'], [12, 27, 9, 1, '#6FB3DD'], [21, 27, 5, 1, '#3479BE'], [26, 27, 12, 1, '#D8464B'],
      [38, 27, 2, 1, '#9A3540'], [40, 27, 6, 1, '#B8BDC7'], [2, 28, 3, 2, '#B8BDC7'], [5, 28, 2, 2, '#E0E6E9'],
      [7, 28, 4, 1, '#FFF9E8'], [11, 28, 9, 1, '#6FB3DD'], [20, 28, 5, 1, '#3479BE'], [25, 28, 13, 1, '#D8464B'],
      [38, 28, 1, 1, '#9A3540'], [39, 28, 6, 1, '#B8BDC7'], [45, 28, 1, 3, '#303C5A'], [7, 29, 3, 1, '#FFF9E8'],
      [10, 29, 10, 1, '#6FB3DD'], [20, 29, 4, 1, '#3479BE'], [24, 29, 14, 1, '#D8464B'], [38, 29, 7, 2, '#B8BDC7'],
      [2, 30, 1, 3, '#303C5A'], [3, 30, 3, 3, '#B8BDC7'], [6, 30, 2, 3, '#E0E6E9'], [8, 30, 3, 1, '#FFF9E8'],
      [11, 30, 10, 1, '#6FB3DD'], [21, 30, 3, 1, '#3479BE'], [24, 30, 13, 1, '#D8464B'], [37, 30, 1, 1, '#E0E6E9'],
      [8, 31, 2, 1, '#FFF9E8'], [10, 31, 11, 1, '#6FB3DD'], [21, 31, 2, 1, '#3479BE'], [23, 31, 13, 1, '#D8464B'],
      [36, 31, 1, 1, '#E0E6E9'], [37, 31, 7, 3, '#B8BDC7'], [44, 31, 1, 3, '#303C5A'], [8, 32, 1, 3, '#FFF9E8'],
      [9, 32, 12, 4, '#6FB3DD'], [21, 32, 1, 2, '#3479BE'], [22, 32, 13, 2, '#D8464B'], [35, 32, 2, 2, '#E0E6E9'],
      [3, 33, 1, 2, '#303C5A'], [4, 33, 3, 2, '#B8BDC7'], [7, 33, 1, 2, '#E0E6E9'], [21, 34, 13, 1, '#D8464B'],
      [34, 34, 2, 1, '#E0E6E9'], [36, 34, 7, 2, '#B8BDC7'], [43, 34, 1, 2, '#303C5A'], [4, 35, 1, 1, '#303C5A'],
      [5, 35, 3, 1, '#B8BDC7'], [8, 35, 1, 1, '#E0E6E9'], [21, 35, 12, 1, '#D8464B'], [33, 35, 3, 1, '#E0E6E9'],
      [5, 36, 1, 2, '#303C5A'], [6, 36, 3, 2, '#B8BDC7'], [9, 36, 1, 2, '#3479BE'], [10, 36, 11, 1, '#6FB3DD'],
      [21, 36, 11, 1, '#D8464B'], [32, 36, 4, 1, '#E0E6E9'], [36, 36, 6, 1, '#B8BDC7'], [42, 36, 1, 1, '#303C5A'],
      [10, 37, 10, 1, '#6FB3DD'], [20, 37, 1, 1, '#F47468'], [21, 37, 10, 1, '#D8464B'], [31, 37, 4, 2, '#E0E6E9'],
      [35, 37, 6, 2, '#B8BDC7'], [41, 37, 1, 2, '#303C5A'], [6, 38, 1, 2, '#303C5A'], [7, 38, 2, 1, '#B8BDC7'],
      [9, 38, 1, 1, '#244B84'], [10, 38, 1, 3, '#3479BE'], [11, 38, 9, 1, '#6FB3DD'], [20, 38, 2, 1, '#F47468'],
      [22, 38, 9, 1, '#D8464B'], [7, 39, 1, 1, '#B8BDC7'], [8, 39, 2, 1, '#244B84'], [11, 39, 8, 2, '#6FB3DD'],
      [19, 39, 2, 2, '#F47468'], [21, 39, 9, 1, '#D8464B'], [30, 39, 4, 1, '#E0E6E9'], [34, 39, 6, 1, '#B8BDC7'],
      [40, 39, 1, 1, '#303C5A'], [7, 40, 1, 1, '#303C5A'], [8, 40, 1, 1, '#B8BDC7'], [9, 40, 1, 1, '#244B84'],
      [21, 40, 8, 1, '#D8464B'], [29, 40, 5, 2, '#E0E6E9'], [34, 40, 5, 1, '#B8BDC7'], [39, 40, 1, 2, '#303C5A'],
      [8, 41, 1, 2, '#303C5A'], [9, 41, 2, 2, '#244B84'], [11, 41, 1, 2, '#3479BE'], [12, 41, 7, 1, '#6FB3DD'],
      [19, 41, 3, 1, '#F47468'], [22, 41, 7, 1, '#D8464B'], [34, 41, 4, 1, '#B8BDC7'], [38, 41, 1, 1, '#244B84'],
      [12, 42, 6, 1, '#6FB3DD'], [18, 42, 3, 1, '#F47468'], [21, 42, 7, 1, '#D8464B'], [28, 42, 5, 1, '#E0E6E9'],
      [33, 42, 4, 1, '#B8BDC7'], [37, 42, 1, 1, '#244B84'], [38, 42, 1, 1, '#303C5A'], [9, 43, 1, 1, '#303C5A'],
      [10, 43, 2, 1, '#244B84'], [12, 43, 1, 1, '#3479BE'], [13, 43, 5, 1, '#6FB3DD'], [18, 43, 4, 1, '#F47468'],
      [22, 43, 5, 1, '#D8464B'], [27, 43, 5, 1, '#E0E6E9'], [32, 43, 4, 1, '#B8BDC7'], [36, 43, 1, 1, '#244B84'],
      [37, 43, 1, 2, '#303C5A'], [10, 44, 1, 1, '#303C5A'], [11, 44, 2, 1, '#244B84'], [13, 44, 6, 1, '#3479BE'],
      [19, 44, 8, 1, '#D8464B'], [27, 44, 6, 1, '#E0E6E9'], [33, 44, 2, 1, '#B8BDC7'], [35, 44, 2, 1, '#244B84'],
      [11, 45, 1, 1, '#303C5A'], [12, 45, 2, 1, '#244B84'], [14, 45, 5, 1, '#3479BE'], [19, 45, 7, 2, '#D8464B'],
      [26, 45, 6, 1, '#E0E6E9'], [32, 45, 2, 1, '#B8BDC7'], [34, 45, 2, 1, '#244B84'], [36, 45, 1, 1, '#303C5A'],
      [12, 46, 1, 1, '#303C5A'], [13, 46, 2, 1, '#244B84'], [15, 46, 4, 2, '#3479BE'], [26, 46, 5, 1, '#E0E6E9'],
      [31, 46, 2, 1, '#B8BDC7'], [33, 46, 2, 1, '#244B84'], [35, 46, 1, 1, '#303C5A'], [13, 47, 1, 1, '#303C5A'],
      [14, 47, 1, 1, '#244B84'], [19, 47, 6, 3, '#D8464B'], [25, 47, 6, 1, '#E0E6E9'], [31, 47, 1, 1, '#B8BDC7'],
      [32, 47, 2, 1, '#244B84'], [34, 47, 1, 1, '#303C5A'], [14, 48, 1, 1, '#303C5A'], [15, 48, 1, 1, '#244B84'],
      [16, 48, 3, 1, '#3479BE'], [25, 48, 5, 1, '#E0E6E9'], [30, 48, 1, 1, '#B8BDC7'], [31, 48, 2, 1, '#244B84'],
      [33, 48, 1, 1, '#303C5A'], [15, 49, 1, 1, '#303C5A'], [16, 49, 1, 1, '#244B84'], [17, 49, 2, 1, '#3479BE'],
      [25, 49, 4, 1, '#E0E6E9'], [29, 49, 1, 1, '#B8BDC7'], [30, 49, 2, 1, '#244B84'], [32, 49, 1, 1, '#303C5A'],
      [16, 50, 1, 1, '#303C5A'], [17, 50, 1, 1, '#244B84'], [18, 50, 2, 1, '#3479BE'], [20, 50, 4, 1, '#D8464B'],
      [24, 50, 5, 1, '#E0E6E9'], [29, 50, 2, 1, '#244B84'], [31, 50, 1, 1, '#303C5A'], [17, 51, 1, 2, '#303C5A'],
      [18, 51, 1, 2, '#244B84'], [19, 51, 9, 2, '#3479BE'], [28, 51, 2, 2, '#244B84'], [30, 51, 1, 3, '#303C5A'],
      [16, 53, 1, 3, '#303C5A'], [17, 53, 13, 1, '#244B84'], [17, 54, 14, 1, '#244B84'], [31, 54, 1, 2, '#303C5A'],
      [18, 55, 3, 1, '#303C5A'], [22, 55, 4, 1, '#303C5A'], [27, 55, 3, 1, '#303C5A'],
    ],
  },
  'royal-montgolfiere': {
    w:48, h:52, name:"Royal Montgolfi\u00e8re", description:"Historical-inspired blue and gold envelope with ornate fabric bands and medallions.", category:"historical_balloon", era:"18th-century inspired",
    ropeAnchors:[{x:17,y:51}, {x:20,y:51}, {x:22,y:51}, {x:25,y:51}, {x:27,y:51}, {x:30,y:51}],
    rects:[
      [19, 0, 10, 1, '#392F4E'], [15, 1, 4, 1, '#392F4E'], [19, 1, 4, 1, '#5E85BC'], [23, 1, 6, 1, '#335AA0'],
      [29, 1, 4, 1, '#392F4E'], [12, 2, 3, 1, '#392F4E'], [15, 2, 7, 1, '#5E85BC'], [22, 2, 9, 1, '#335AA0'],
      [31, 2, 2, 1, '#233F80'], [33, 2, 3, 1, '#392F4E'], [9, 3, 3, 1, '#392F4E'], [12, 3, 1, 1, '#335AA0'],
      [13, 3, 9, 1, '#5E85BC'], [22, 3, 10, 1, '#335AA0'], [32, 3, 4, 1, '#233F80'], [36, 3, 2, 1, '#392F4E'],
      [8, 4, 1, 1, '#392F4E'], [9, 4, 3, 1, '#335AA0'], [12, 4, 10, 1, '#5E85BC'], [22, 4, 12, 1, '#335AA0'],
      [34, 4, 4, 1, '#233F80'], [38, 4, 2, 1, '#392F4E'], [6, 5, 2, 1, '#392F4E'], [8, 5, 3, 1, '#335AA0'],
      [11, 5, 10, 1, '#5E85BC'], [21, 5, 13, 1, '#335AA0'], [34, 5, 6, 1, '#233F80'], [40, 5, 1, 1, '#392F4E'],
      [5, 6, 1, 1, '#392F4E'], [6, 6, 4, 1, '#335AA0'], [10, 6, 11, 1, '#5E85BC'], [21, 6, 15, 3, '#335AA0'],
      [36, 6, 5, 1, '#233F80'], [41, 6, 2, 1, '#392F4E'], [4, 7, 1, 1, '#392F4E'], [5, 7, 4, 1, '#335AA0'],
      [9, 7, 12, 1, '#5E85BC'], [36, 7, 7, 2, '#233F80'], [43, 7, 1, 2, '#392F4E'], [3, 8, 1, 2, '#392F4E'],
      [4, 8, 4, 2, '#335AA0'], [8, 8, 13, 2, '#5E85BC'], [21, 9, 16, 1, '#335AA0'], [37, 9, 7, 1, '#233F80'],
      [44, 9, 1, 1, '#392F4E'], [2, 10, 1, 1, '#392F4E'], [3, 10, 3, 1, '#927038'], [6, 10, 2, 1, '#D3A94D'],
      [8, 10, 13, 1, '#F2D384'], [21, 10, 17, 1, '#D3A94D'], [38, 10, 7, 2, '#927038'], [45, 10, 1, 2, '#392F4E'],
      [1, 11, 1, 2, '#392F4E'], [2, 11, 3, 1, '#927038'], [5, 11, 2, 1, '#D3A94D'], [7, 11, 13, 1, '#F2D384'],
      [20, 11, 18, 1, '#D3A94D'], [2, 12, 4, 1, '#233F80'], [6, 12, 1, 1, '#335AA0'], [7, 12, 14, 1, '#5E85BC'],
      [21, 12, 17, 1, '#335AA0'], [38, 12, 8, 2, '#233F80'], [46, 12, 1, 2, '#392F4E'], [0, 13, 1, 14, '#392F4E'],
      [1, 13, 4, 14, '#233F80'], [5, 13, 1, 14, '#335AA0'], [6, 13, 14, 1, '#5E85BC'], [20, 13, 18, 1, '#335AA0'],
      [6, 14, 11, 1, '#5E85BC'], [17, 14, 1, 1, '#F9E6C0'], [18, 14, 3, 1, '#5E85BC'], [21, 14, 9, 1, '#335AA0'],
      [30, 14, 1, 1, '#F9E6C0'], [31, 14, 8, 1, '#335AA0'], [39, 14, 8, 10, '#233F80'], [47, 14, 1, 10, '#392F4E'],
      [6, 15, 15, 8, '#5E85BC'], [21, 15, 18, 7, '#335AA0'], [21, 22, 2, 1, '#335AA0'], [23, 22, 1, 1, '#F2D384'],
      [24, 22, 15, 1, '#335AA0'], [6, 23, 3, 1, '#5E85BC'], [9, 23, 1, 1, '#F2D384'], [10, 23, 11, 1, '#5E85BC'],
      [21, 23, 17, 1, '#335AA0'], [38, 23, 1, 1, '#F2D384'], [6, 24, 14, 1, '#5E85BC'], [20, 24, 2, 1, '#335AA0'],
      [22, 24, 3, 3, '#F2D384'], [25, 24, 13, 1, '#335AA0'], [38, 24, 8, 1, '#233F80'], [46, 24, 1, 5, '#392F4E'],
      [6, 25, 2, 1, '#5E85BC'], [8, 25, 3, 3, '#F2D384'], [11, 25, 9, 1, '#5E85BC'], [20, 25, 1, 1, '#F2D384'],
      [21, 25, 1, 1, '#335AA0'], [25, 25, 1, 1, '#335AA0'], [26, 25, 1, 1, '#F2D384'], [27, 25, 10, 1, '#335AA0'],
      [37, 25, 3, 3, '#F2D384'], [40, 25, 6, 1, '#233F80'], [6, 26, 1, 1, '#F2D384'], [7, 26, 1, 2, '#5E85BC'],
      [11, 26, 1, 1, '#5E85BC'], [12, 26, 1, 1, '#F2D384'], [13, 26, 7, 1, '#5E85BC'], [20, 26, 2, 1, '#335AA0'],
      [25, 26, 10, 1, '#335AA0'], [35, 26, 1, 1, '#F2D384'], [36, 26, 1, 1, '#335AA0'], [40, 26, 1, 1, '#233F80'],
      [41, 26, 1, 1, '#F2D384'], [42, 26, 4, 1, '#233F80'], [1, 27, 1, 3, '#392F4E'], [2, 27, 4, 2, '#233F80'],
      [6, 27, 1, 2, '#335AA0'], [11, 27, 10, 1, '#5E85BC'], [21, 27, 16, 1, '#335AA0'], [40, 27, 6, 1, '#233F80'],
      [7, 28, 14, 1, '#5E85BC'], [21, 28, 2, 1, '#335AA0'], [23, 28, 1, 1, '#F2D384'], [24, 28, 14, 1, '#335AA0'],
      [38, 28, 8, 1, '#233F80'], [2, 29, 3, 1, '#233F80'], [5, 29, 2, 1, '#335AA0'], [7, 29, 2, 1, '#5E85BC'],
      [9, 29, 1, 1, '#F2D384'], [10, 29, 10, 1, '#5E85BC'], [20, 29, 18, 1, '#335AA0'], [38, 29, 1, 1, '#F2D384'],
      [39, 29, 6, 1, '#233F80'], [45, 29, 1, 2, '#392F4E'], [2, 30, 1, 2, '#392F4E'], [3, 30, 3, 2, '#233F80'],
      [6, 30, 2, 2, '#335AA0'], [8, 30, 13, 4, '#5E85BC'], [21, 30, 17, 1, '#335AA0'], [38, 30, 7, 1, '#233F80'],
      [21, 31, 16, 2, '#335AA0'], [37, 31, 7, 2, '#233F80'], [44, 31, 1, 2, '#392F4E'], [3, 32, 1, 2, '#392F4E'],
      [4, 32, 3, 2, '#233F80'], [7, 32, 1, 2, '#335AA0'], [21, 33, 15, 2, '#335AA0'], [36, 33, 7, 2, '#233F80'],
      [43, 33, 1, 2, '#392F4E'], [4, 34, 1, 1, '#392F4E'], [5, 34, 3, 1, '#233F80'], [8, 34, 1, 1, '#335AA0'],
      [9, 34, 12, 1, '#5E85BC'], [5, 35, 1, 2, '#392F4E'], [6, 35, 3, 2, '#233F80'], [9, 35, 1, 2, '#335AA0'],
      [10, 35, 7, 1, '#5E85BC'], [17, 35, 1, 1, '#F9E6C0'], [18, 35, 3, 1, '#5E85BC'], [21, 35, 9, 1, '#335AA0'],
      [30, 35, 1, 1, '#F9E6C0'], [31, 35, 5, 1, '#335AA0'], [36, 35, 6, 1, '#233F80'], [42, 35, 1, 1, '#392F4E'],
      [10, 36, 11, 1, '#5E85BC'], [21, 36, 14, 1, '#335AA0'], [35, 36, 6, 1, '#233F80'], [41, 36, 1, 1, '#392F4E'],
      [6, 37, 1, 1, '#392F4E'], [7, 37, 3, 1, '#233F80'], [10, 37, 1, 1, '#335AA0'], [11, 37, 10, 1, '#5E85BC'],
      [21, 37, 13, 1, '#335AA0'], [34, 37, 6, 1, '#233F80'], [40, 37, 1, 2, '#392F4E'], [7, 38, 1, 1, '#392F4E'],
      [8, 38, 2, 1, '#927038'], [10, 38, 1, 1, '#D3A94D'], [11, 38, 11, 1, '#F2D384'], [22, 38, 13, 1, '#D3A94D'],
      [35, 38, 5, 1, '#927038'], [8, 39, 1, 1, '#392F4E'], [9, 39, 2, 1, '#927038'], [11, 39, 1, 1, '#D3A94D'],
      [12, 39, 10, 1, '#F2D384'], [22, 39, 12, 1, '#D3A94D'], [34, 39, 5, 1, '#927038'], [39, 39, 1, 1, '#392F4E'],
      [9, 40, 1, 2, '#392F4E'], [10, 40, 2, 1, '#927038'], [12, 40, 1, 1, '#D3A94D'], [13, 40, 9, 1, '#F2D384'],
      [22, 40, 11, 1, '#D3A94D'], [33, 40, 5, 1, '#927038'], [38, 40, 1, 1, '#392F4E'], [10, 41, 2, 1, '#7A4735'],
      [12, 41, 20, 1, '#B47A45'], [32, 41, 5, 1, '#7A4735'], [37, 41, 1, 1, '#392F4E'], [10, 42, 1, 1, '#392F4E'],
      [11, 42, 2, 1, '#7A4735'], [13, 42, 19, 1, '#B47A45'], [32, 42, 4, 1, '#7A4735'], [36, 42, 1, 1, '#392F4E'],
      [11, 43, 1, 1, '#392F4E'], [12, 43, 2, 1, '#7A4735'], [14, 43, 17, 1, '#B47A45'], [31, 43, 4, 1, '#7A4735'],
      [35, 43, 1, 1, '#392F4E'], [12, 44, 1, 1, '#392F4E'], [13, 44, 1, 1, '#233F80'], [14, 44, 17, 1, '#335AA0'],
      [31, 44, 3, 2, '#233F80'], [34, 44, 1, 2, '#392F4E'], [13, 45, 1, 1, '#392F4E'], [14, 45, 1, 1, '#233F80'],
      [15, 45, 16, 1, '#335AA0'], [14, 46, 1, 1, '#392F4E'], [15, 46, 1, 1, '#233F80'], [16, 46, 14, 1, '#335AA0'],
      [30, 46, 3, 1, '#233F80'], [33, 46, 1, 1, '#392F4E'], [15, 47, 1, 3, '#392F4E'], [16, 47, 1, 2, '#927038'],
      [17, 47, 12, 2, '#D3A94D'], [29, 47, 3, 2, '#927038'], [32, 47, 1, 2, '#392F4E'], [16, 49, 15, 1, '#927038'],
      [31, 49, 1, 3, '#392F4E'], [16, 50, 1, 2, '#392F4E'], [17, 50, 14, 1, '#927038'], [18, 51, 2, 1, '#392F4E'],
      [21, 51, 1, 1, '#392F4E'], [23, 51, 2, 1, '#392F4E'], [26, 51, 1, 1, '#392F4E'], [28, 51, 2, 1, '#392F4E'],
    ],
  },
  'vintage-gas-balloon': {
    w:48, h:50, name:"Vintage Gas Balloon", description:"Rounded early gas-balloon silhouette with cream, burgundy and ochre gores.", category:"historical_balloon", era:"19th-century inspired",
    ropeAnchors:[{x:17,y:49}, {x:21,y:49}, {x:26,y:49}, {x:30,y:49}],
    rects:[
      [20, 0, 8, 1, '#5A4136'], [16, 1, 4, 1, '#5A4136'], [20, 1, 3, 1, '#FFF1CA'], [23, 1, 1, 2, '#E4D0AA'],
      [24, 1, 2, 1, '#AD5756'], [26, 1, 2, 1, '#E4D0AA'], [28, 1, 4, 1, '#5A4136'], [13, 2, 3, 1, '#5A4136'],
      [16, 2, 3, 1, '#D18172'], [19, 2, 4, 1, '#FFF1CA'], [24, 2, 3, 1, '#AD5756'], [27, 2, 2, 1, '#E4D0AA'],
      [29, 2, 2, 1, '#AD5756'], [31, 2, 1, 1, '#793B40'], [32, 2, 3, 1, '#5A4136'], [10, 3, 3, 1, '#5A4136'],
      [13, 3, 1, 1, '#E4D0AA'], [14, 3, 3, 1, '#D18172'], [17, 3, 5, 2, '#FFF1CA'], [22, 3, 1, 1, '#E4D0AA'],
      [23, 3, 4, 1, '#AD5756'], [27, 3, 3, 1, '#E4D0AA'], [30, 3, 2, 1, '#AD5756'], [32, 3, 1, 1, '#793B40'],
      [33, 3, 2, 1, '#B49B78'], [35, 3, 2, 1, '#5A4136'], [9, 4, 1, 1, '#5A4136'], [10, 4, 3, 1, '#E4D0AA'],
      [13, 4, 4, 1, '#D18172'], [22, 4, 2, 1, '#E4D0AA'], [24, 4, 4, 1, '#AD5756'], [28, 4, 3, 1, '#E4D0AA'],
      [31, 4, 2, 1, '#AD5756'], [33, 4, 2, 1, '#793B40'], [35, 4, 2, 1, '#B49B78'], [37, 4, 2, 1, '#5A4136'],
      [7, 5, 2, 1, '#5A4136'], [9, 5, 2, 1, '#E4D0AA'], [11, 5, 4, 2, '#D18172'], [15, 5, 6, 1, '#FFF1CA'],
      [21, 5, 2, 1, '#E4D0AA'], [23, 5, 4, 1, '#AD5756'], [27, 5, 4, 1, '#E4D0AA'], [31, 5, 3, 1, '#AD5756'],
      [34, 5, 1, 1, '#793B40'], [35, 5, 4, 1, '#B49B78'], [39, 5, 1, 1, '#5A4136'], [6, 6, 1, 1, '#5A4136'],
      [7, 6, 4, 1, '#E4D0AA'], [15, 6, 7, 1, '#FFF1CA'], [22, 6, 2, 1, '#E4D0AA'], [24, 6, 4, 1, '#AD5756'],
      [28, 6, 5, 1, '#E4D0AA'], [33, 6, 2, 1, '#AD5756'], [35, 6, 2, 1, '#793B40'], [37, 6, 3, 1, '#B49B78'],
      [40, 6, 2, 1, '#5A4136'], [5, 7, 1, 1, '#5A4136'], [6, 7, 4, 1, '#E4D0AA'], [10, 7, 5, 1, '#D18172'],
      [15, 7, 6, 1, '#FFF1CA'], [21, 7, 3, 2, '#E4D0AA'], [24, 7, 5, 2, '#AD5756'], [29, 7, 4, 1, '#E4D0AA'],
      [33, 7, 3, 1, '#AD5756'], [36, 7, 2, 1, '#793B40'], [38, 7, 4, 1, '#B49B78'], [42, 7, 1, 1, '#5A4136'],
      [4, 8, 1, 1, '#5A4136'], [5, 8, 4, 1, '#E4D0AA'], [9, 8, 5, 1, '#D18172'], [14, 8, 7, 1, '#FFF1CA'],
      [29, 8, 5, 1, '#E4D0AA'], [34, 8, 2, 1, '#AD5756'], [36, 8, 3, 1, '#793B40'], [39, 8, 4, 1, '#B49B78'],
      [43, 8, 1, 2, '#5A4136'], [3, 9, 1, 1, '#5A4136'], [4, 9, 4, 1, '#E4D0AA'], [8, 9, 5, 3, '#D18172'],
      [13, 9, 8, 3, '#FFF1CA'], [21, 9, 2, 2, '#E4D0AA'], [23, 9, 5, 1, '#AD5756'], [28, 9, 5, 1, '#E4D0AA'],
      [33, 9, 3, 1, '#AD5756'], [36, 9, 2, 1, '#793B40'], [38, 9, 5, 1, '#B49B78'], [2, 10, 1, 2, '#5A4136'],
      [3, 10, 3, 2, '#B49B78'], [6, 10, 2, 2, '#E4D0AA'], [23, 10, 6, 1, '#AD5756'], [29, 10, 5, 1, '#E4D0AA'],
      [34, 10, 3, 1, '#AD5756'], [37, 10, 2, 1, '#793B40'], [39, 10, 5, 1, '#B49B78'], [44, 10, 1, 1, '#5A4136'],
      [21, 11, 3, 1, '#E4D0AA'], [24, 11, 5, 1, '#AD5756'], [29, 11, 6, 1, '#E4D0AA'], [35, 11, 3, 1, '#AD5756'],
      [38, 11, 2, 2, '#793B40'], [40, 11, 5, 2, '#B49B78'], [45, 11, 1, 2, '#5A4136'], [1, 12, 1, 2, '#5A4136'],
      [2, 12, 3, 1, '#B49B78'], [5, 12, 2, 1, '#E4D0AA'], [7, 12, 5, 1, '#D18172'], [12, 12, 8, 1, '#FFF1CA'],
      [20, 12, 3, 1, '#E4D0AA'], [23, 12, 6, 1, '#AD5756'], [29, 12, 5, 1, '#E4D0AA'], [34, 12, 4, 1, '#AD5756'],
      [2, 13, 4, 1, '#B49B78'], [6, 13, 1, 1, '#E4D0AA'], [7, 13, 6, 1, '#D18172'], [13, 13, 8, 1, '#FFF1CA'],
      [21, 13, 3, 1, '#E4D0AA'], [24, 13, 6, 1, '#AD5756'], [30, 13, 5, 1, '#E4D0AA'], [35, 13, 3, 2, '#AD5756'],
      [38, 13, 3, 2, '#793B40'], [41, 13, 5, 2, '#B49B78'], [46, 13, 1, 2, '#5A4136'], [0, 14, 1, 12, '#5A4136'],
      [1, 14, 4, 12, '#B49B78'], [5, 14, 1, 12, '#E4D0AA'], [6, 14, 6, 12, '#D18172'], [12, 14, 8, 1, '#FFF1CA'],
      [20, 14, 3, 1, '#E4D0AA'], [23, 14, 6, 1, '#AD5756'], [29, 14, 6, 1, '#E4D0AA'], [12, 15, 9, 10, '#FFF1CA'],
      [21, 15, 3, 10, '#E4D0AA'], [24, 15, 6, 10, '#AD5756'], [30, 15, 6, 10, '#E4D0AA'], [36, 15, 3, 10, '#AD5756'],
      [39, 15, 3, 10, '#793B40'], [42, 15, 5, 10, '#B49B78'], [47, 15, 1, 10, '#5A4136'], [12, 25, 8, 1, '#FFF1CA'],
      [20, 25, 3, 1, '#E4D0AA'], [23, 25, 6, 1, '#AD5756'], [29, 25, 6, 1, '#E4D0AA'], [35, 25, 3, 4, '#AD5756'],
      [38, 25, 3, 4, '#793B40'], [41, 25, 5, 4, '#B49B78'], [46, 25, 1, 4, '#5A4136'], [1, 26, 1, 4, '#5A4136'],
      [2, 26, 4, 3, '#B49B78'], [6, 26, 1, 3, '#E4D0AA'], [7, 26, 6, 3, '#D18172'], [13, 26, 8, 3, '#FFF1CA'],
      [21, 26, 3, 3, '#E4D0AA'], [24, 26, 6, 3, '#AD5756'], [30, 26, 5, 3, '#E4D0AA'], [2, 29, 3, 1, '#B49B78'],
      [5, 29, 2, 1, '#E4D0AA'], [7, 29, 5, 1, '#D18172'], [12, 29, 8, 1, '#FFF1CA'], [20, 29, 3, 1, '#E4D0AA'],
      [23, 29, 6, 1, '#AD5756'], [29, 29, 5, 1, '#E4D0AA'], [34, 29, 4, 1, '#AD5756'], [38, 29, 2, 2, '#793B40'],
      [40, 29, 5, 2, '#B49B78'], [45, 29, 1, 2, '#5A4136'], [2, 30, 1, 2, '#5A4136'], [3, 30, 3, 2, '#B49B78'],
      [6, 30, 2, 2, '#E4D0AA'], [8, 30, 5, 3, '#D18172'], [13, 30, 8, 3, '#FFF1CA'], [21, 30, 3, 1, '#E4D0AA'],
      [24, 30, 5, 1, '#AD5756'], [29, 30, 6, 1, '#E4D0AA'], [35, 30, 3, 1, '#AD5756'], [21, 31, 2, 2, '#E4D0AA'],
      [23, 31, 6, 1, '#AD5756'], [29, 31, 5, 1, '#E4D0AA'], [34, 31, 3, 1, '#AD5756'], [37, 31, 2, 1, '#793B40'],
      [39, 31, 5, 1, '#B49B78'], [44, 31, 1, 1, '#5A4136'], [3, 32, 1, 1, '#5A4136'], [4, 32, 3, 1, '#B49B78'],
      [7, 32, 1, 1, '#E4D0AA'], [23, 32, 5, 1, '#AD5756'], [28, 32, 5, 1, '#E4D0AA'], [33, 32, 3, 1, '#AD5756'],
      [36, 32, 2, 1, '#793B40'], [38, 32, 5, 1, '#B49B78'], [43, 32, 1, 2, '#5A4136'], [4, 33, 1, 2, '#5A4136'],
      [5, 33, 3, 2, '#B49B78'], [8, 33, 1, 2, '#E4D0AA'], [9, 33, 5, 2, '#D18172'], [14, 33, 7, 3, '#FFF1CA'],
      [21, 33, 3, 1, '#E4D0AA'], [24, 33, 5, 1, '#AD5756'], [29, 33, 5, 1, '#E4D0AA'], [34, 33, 2, 1, '#AD5756'],
      [36, 33, 3, 1, '#793B40'], [39, 33, 4, 1, '#B49B78'], [21, 34, 2, 3, '#E4D0AA'], [23, 34, 5, 3, '#AD5756'],
      [28, 34, 5, 1, '#E4D0AA'], [33, 34, 3, 1, '#AD5756'], [36, 34, 2, 1, '#793B40'], [38, 34, 4, 1, '#B49B78'],
      [42, 34, 1, 1, '#5A4136'], [5, 35, 1, 1, '#5A4136'], [6, 35, 3, 1, '#B49B78'], [9, 35, 1, 1, '#E4D0AA'],
      [10, 35, 4, 1, '#D18172'], [28, 35, 4, 4, '#E4D0AA'], [32, 35, 3, 1, '#AD5756'], [35, 35, 2, 1, '#793B40'],
      [37, 35, 4, 1, '#B49B78'], [41, 35, 1, 1, '#5A4136'], [6, 36, 1, 1, '#5A4136'], [7, 36, 3, 1, '#B49B78'],
      [10, 36, 1, 2, '#E4D0AA'], [11, 36, 4, 1, '#D18172'], [15, 36, 6, 1, '#FFF1CA'], [32, 36, 2, 1, '#AD5756'],
      [34, 36, 2, 1, '#793B40'], [36, 36, 4, 2, '#B49B78'], [40, 36, 1, 2, '#5A4136'], [7, 37, 1, 1, '#5A4136'],
      [8, 37, 2, 1, '#B49B78'], [11, 37, 1, 1, '#FFF1CA'], [12, 37, 4, 2, '#D18172'], [16, 37, 6, 2, '#FFF1CA'],
      [22, 37, 2, 2, '#E4D0AA'], [24, 37, 4, 3, '#AD5756'], [32, 37, 3, 1, '#AD5756'], [35, 37, 1, 1, '#793B40'],
      [8, 38, 1, 1, '#5A4136'], [9, 38, 2, 1, '#B49B78'], [11, 38, 1, 1, '#E4D0AA'], [32, 38, 2, 1, '#AD5756'],
      [34, 38, 2, 1, '#793B40'], [36, 38, 3, 1, '#B49B78'], [39, 38, 1, 1, '#5A4136'], [9, 39, 1, 1, '#5A4136'],
      [10, 39, 2, 1, '#B49B78'], [12, 39, 1, 1, '#E4D0AA'], [13, 39, 4, 1, '#AD5756'], [17, 39, 7, 2, '#E4D0AA'],
      [28, 39, 3, 1, '#E4D0AA'], [31, 39, 2, 2, '#AD5756'], [33, 39, 2, 1, '#793B40'], [35, 39, 3, 1, '#B49B78'],
      [38, 39, 1, 1, '#5A4136'], [10, 40, 1, 1, '#5A4136'], [11, 40, 2, 1, '#B49B78'], [13, 40, 1, 1, '#E4D0AA'],
      [14, 40, 3, 1, '#AD5756'], [24, 40, 3, 4, '#AD5756'], [27, 40, 4, 1, '#E4D0AA'], [33, 40, 1, 1, '#793B40'],
      [34, 40, 3, 1, '#B49B78'], [37, 40, 1, 1, '#5A4136'], [11, 41, 1, 1, '#5A4136'], [12, 41, 2, 1, '#B49B78'],
      [14, 41, 1, 1, '#E4D0AA'], [15, 41, 3, 2, '#AD5756'], [18, 41, 6, 2, '#E4D0AA'], [27, 41, 3, 2, '#E4D0AA'],
      [30, 41, 2, 1, '#AD5756'], [32, 41, 1, 1, '#793B40'], [33, 41, 3, 1, '#B49B78'], [36, 41, 1, 1, '#5A4136'],
      [12, 42, 1, 1, '#5A4136'], [13, 42, 2, 1, '#B49B78'], [30, 42, 1, 1, '#AD5756'], [31, 42, 2, 1, '#793B40'],
      [33, 42, 2, 1, '#B49B78'], [35, 42, 1, 1, '#5A4136'], [13, 43, 1, 1, '#5A4136'], [14, 43, 1, 1, '#B49B78'],
      [15, 43, 1, 1, '#E4D0AA'], [16, 43, 3, 1, '#AD5756'], [19, 43, 5, 2, '#E4D0AA'], [27, 43, 2, 1, '#E4D0AA'],
      [29, 43, 2, 1, '#AD5756'], [31, 43, 1, 1, '#793B40'], [32, 43, 2, 1, '#B49B78'], [34, 43, 1, 1, '#5A4136'],
      [14, 44, 1, 1, '#5A4136'], [15, 44, 1, 1, '#B49B78'], [16, 44, 1, 1, '#E4D0AA'], [17, 44, 2, 1, '#AD5756'],
      [24, 44, 2, 1, '#AD5756'], [26, 44, 3, 1, '#E4D0AA'], [29, 44, 1, 1, '#AD5756'], [30, 44, 1, 1, '#793B40'],
      [31, 44, 2, 1, '#B49B78'], [33, 44, 1, 1, '#5A4136'], [15, 45, 1, 1, '#5A4136'], [16, 45, 1, 1, '#9C7839'],
      [17, 45, 12, 1, '#D9AF5B'], [29, 45, 3, 1, '#9C7839'], [32, 45, 1, 1, '#5A4136'], [16, 46, 1, 1, '#5A4136'],
      [17, 46, 1, 1, '#9C7839'], [18, 46, 11, 1, '#D9AF5B'], [29, 46, 2, 1, '#9C7839'], [31, 46, 1, 1, '#5A4136'],
      [17, 47, 1, 1, '#5A4136'], [18, 47, 12, 1, '#9C7839'], [30, 47, 1, 2, '#5A4136'], [16, 48, 1, 2, '#5A4136'],
      [17, 48, 13, 1, '#9C7839'], [18, 49, 3, 1, '#5A4136'], [22, 49, 4, 1, '#5A4136'], [27, 49, 3, 1, '#5A4136'],
      [31, 49, 1, 1, '#5A4136'],
    ],
  },
  'silver-zeppelin': {
    w:48, h:24, name:"Silver Zeppelin", description:"A classic streamlined airship envelope with silver fabric ribs and blue-grey fins; no gondola.", category:"airship", era:"Early 20th-century inspired",
    ropeAnchors:[{x:13,y:20}, {x:17,y:21}, {x:21,y:22}, {x:27,y:22}, {x:31,y:21}, {x:35,y:20}],
    rects:[
      [2, 1, 2, 1, '#384B60'], [2, 2, 1, 4, '#384B60'], [3, 2, 1, 1, '#547B9E'], [4, 2, 3, 1, '#384B60'],
      [25, 2, 1, 1, '#384B60'], [3, 3, 4, 1, '#547B9E'], [7, 3, 2, 1, '#384B60'], [14, 3, 11, 1, '#384B60'],
      [25, 3, 1, 1, '#D8E2E1'], [26, 3, 10, 1, '#384B60'], [3, 4, 6, 1, '#547B9E'], [9, 4, 1, 1, '#384B60'],
      [11, 4, 3, 1, '#384B60'], [14, 4, 1, 1, '#D8E2E1'], [15, 4, 1, 5, '#ADC2CB'], [16, 4, 7, 5, '#D8E2E1'],
      [23, 4, 1, 5, '#ADC2CB'], [24, 4, 7, 5, '#D8E2E1'], [31, 4, 1, 5, '#ADC2CB'], [32, 4, 4, 1, '#D8E2E1'],
      [36, 4, 3, 1, '#384B60'], [3, 5, 7, 1, '#547B9E'], [10, 5, 1, 1, '#384B60'], [11, 5, 4, 1, '#D8E2E1'],
      [32, 5, 7, 4, '#D8E2E1'], [39, 5, 4, 1, '#384B60'], [3, 6, 1, 2, '#384B60'], [4, 6, 7, 2, '#547B9E'],
      [11, 6, 1, 2, '#384B60'], [12, 6, 3, 2, '#D8E2E1'], [39, 6, 1, 3, '#ADC2CB'], [40, 6, 3, 1, '#D8E2E1'],
      [43, 6, 1, 1, '#384B60'], [40, 7, 4, 1, '#D8E2E1'], [44, 7, 2, 1, '#384B60'], [2, 8, 2, 1, '#384B60'],
      [4, 8, 8, 1, '#547B9E'], [12, 8, 1, 1, '#384B60'], [13, 8, 2, 1, '#D8E2E1'], [40, 8, 6, 1, '#D8E2E1'],
      [46, 8, 1, 2, '#384B60'], [1, 9, 1, 2, '#384B60'], [2, 9, 1, 2, '#A3B5BE'], [3, 9, 1, 1, '#384B60'],
      [4, 9, 5, 1, '#547B9E'], [9, 9, 5, 1, '#384B60'], [14, 9, 1, 1, '#A3B5BE'], [15, 9, 1, 7, '#6E879D'],
      [16, 9, 7, 7, '#A3B5BE'], [23, 9, 1, 7, '#6E879D'], [24, 9, 7, 7, '#A3B5BE'], [31, 9, 1, 7, '#6E879D'],
      [32, 9, 7, 7, '#A3B5BE'], [39, 9, 1, 7, '#6E879D'], [40, 9, 6, 1, '#A3B5BE'], [3, 10, 6, 1, '#384B60'],
      [9, 10, 6, 6, '#A3B5BE'], [40, 10, 7, 4, '#A3B5BE'], [47, 10, 1, 4, '#384B60'], [0, 11, 1, 4, '#384B60'],
      [1, 11, 7, 4, '#A3B5BE'], [8, 11, 1, 4, '#6E879D'], [40, 14, 6, 1, '#A3B5BE'], [46, 14, 1, 1, '#384B60'],
      [1, 15, 1, 1, '#384B60'], [2, 15, 1, 1, '#A3B5BE'], [3, 15, 6, 1, '#384B60'], [40, 15, 5, 1, '#A3B5BE'],
      [45, 15, 1, 2, '#384B60'], [2, 16, 2, 1, '#384B60'], [4, 16, 5, 1, '#3C5879'], [9, 16, 5, 1, '#384B60'],
      [14, 16, 1, 1, '#687E8F'], [15, 16, 1, 5, '#4A5F76'], [16, 16, 7, 5, '#687E8F'], [23, 16, 1, 6, '#4A5F76'],
      [24, 16, 7, 5, '#687E8F'], [31, 16, 1, 5, '#4A5F76'], [32, 16, 7, 3, '#687E8F'], [39, 16, 1, 3, '#4A5F76'],
      [40, 16, 5, 1, '#687E8F'], [3, 17, 1, 6, '#384B60'], [4, 17, 8, 1, '#3C5879'], [12, 17, 1, 1, '#384B60'],
      [13, 17, 2, 1, '#687E8F'], [40, 17, 3, 1, '#687E8F'], [43, 17, 2, 1, '#384B60'], [4, 18, 7, 1, '#3C5879'],
      [11, 18, 1, 1, '#384B60'], [12, 18, 3, 1, '#687E8F'], [40, 18, 3, 1, '#384B60'], [4, 19, 6, 1, '#3C5879'],
      [10, 19, 1, 1, '#384B60'], [11, 19, 4, 1, '#687E8F'], [32, 19, 6, 1, '#687E8F'], [38, 19, 2, 1, '#384B60'],
      [4, 20, 5, 1, '#3C5879'], [9, 20, 4, 1, '#384B60'], [14, 20, 1, 1, '#687E8F'], [32, 20, 1, 1, '#687E8F'],
      [33, 20, 2, 1, '#384B60'], [36, 20, 2, 1, '#384B60'], [4, 21, 3, 1, '#3C5879'], [7, 21, 2, 1, '#384B60'],
      [14, 21, 3, 1, '#384B60'], [18, 21, 5, 1, '#687E8F'], [24, 21, 4, 1, '#687E8F'], [28, 21, 3, 1, '#384B60'],
      [32, 21, 1, 1, '#384B60'], [4, 22, 1, 1, '#3C5879'], [5, 22, 2, 1, '#384B60'], [18, 22, 3, 1, '#384B60'],
      [22, 22, 5, 1, '#384B60'], [3, 23, 2, 1, '#384B60'],
    ],
  },
};

const AIRPLANE_SPRITES = {
  'cessna-172-sky-blue': {
    w:48, h:24, isJet:false, propellerAt:{x:47,y:10}, bannerAt:{x:0,y:12}, speedMin:1.8, speedMax:2.2,
    name:"Cessna 172 Skyhawk \u2013 Sky Blue", description:"A classic high-wing civilian aircraft in a blue-and-white paint scheme.", category:"general_aviation", era:"Modern classic",
    rects:[
      [5, 1, 4, 1, '#293A4B'], [5, 2, 3, 1, '#286EAE'], [8, 2, 1, 1, '#F1EBDD'], [9, 2, 1, 2, '#293A4B'],
      [5, 3, 2, 2, '#286EAE'], [7, 3, 1, 4, '#51A4D2'], [8, 3, 1, 2, '#286EAE'], [22, 3, 14, 1, '#293A4B'],
      [9, 4, 1, 1, '#F1EBDD'], [10, 4, 1, 1, '#293A4B'], [12, 4, 2, 1, '#293A4B'], [14, 4, 20, 1, '#FFF9EB'],
      [34, 4, 2, 1, '#F1EBDD'], [36, 4, 5, 1, '#293A4B'], [5, 5, 1, 1, '#293A4B'], [6, 5, 1, 2, '#286EAE'],
      [8, 5, 2, 1, '#286EAE'], [10, 5, 1, 1, '#F1EBDD'], [11, 5, 2, 1, '#293A4B'], [13, 5, 25, 1, '#F1EBDD'],
      [38, 5, 2, 1, '#293A4B'], [4, 6, 1, 3, '#293A4B'], [5, 6, 1, 3, '#F1EBDD'], [8, 6, 3, 1, '#286EAE'],
      [11, 6, 4, 1, '#293A4B'], [15, 6, 20, 1, '#286EAE'], [35, 6, 3, 1, '#293A4B'], [6, 7, 5, 1, '#286EAE'],
      [11, 7, 1, 1, '#F1EBDD'], [12, 7, 1, 1, '#293A4B'], [15, 7, 7, 1, '#293A4B'], [22, 7, 1, 1, '#C4D1D7'],
      [23, 7, 5, 1, '#293A4B'], [28, 7, 3, 1, '#527D98'], [31, 7, 1, 3, '#293A4B'], [32, 7, 1, 3, '#F1EBDD'],
      [33, 7, 5, 1, '#293A4B'], [6, 8, 6, 1, '#286EAE'], [12, 8, 1, 1, '#F1EBDD'], [13, 8, 3, 1, '#293A4B'],
      [19, 8, 1, 1, '#293A4B'], [20, 8, 2, 1, '#F1EBDD'], [22, 8, 1, 1, '#293A4B'], [23, 8, 1, 1, '#C4D1D7'],
      [24, 8, 7, 1, '#527D98'], [33, 8, 1, 2, '#293A4B'], [34, 8, 2, 2, '#527D98'], [36, 8, 1, 1, '#293A4B'],
      [37, 8, 1, 1, '#F1EBDD'], [38, 8, 7, 1, '#293A4B'], [3, 9, 8, 1, '#293A4B'], [11, 9, 5, 1, '#F1EBDD'],
      [16, 9, 3, 1, '#293A4B'], [19, 9, 4, 1, '#F1EBDD'], [23, 9, 1, 1, '#293A4B'], [24, 9, 1, 1, '#C4D1D7'],
      [25, 9, 6, 1, '#527D98'], [36, 9, 2, 1, '#293A4B'], [38, 9, 1, 1, '#F1EBDD'], [39, 9, 5, 1, '#FFF9EB'],
      [44, 9, 1, 1, '#F1EBDD'], [45, 9, 2, 1, '#293A4B'], [0, 10, 5, 1, '#293A4B'], [5, 10, 6, 1, '#F1EBDD'],
      [11, 10, 3, 1, '#293A4B'], [14, 10, 5, 1, '#286EAE'], [19, 10, 5, 1, '#F1EBDD'], [24, 10, 1, 1, '#293A4B'],
      [25, 10, 2, 1, '#C4D1D7'], [27, 10, 5, 1, '#293A4B'], [32, 10, 1, 1, '#286EAE'], [33, 10, 3, 1, '#293A4B'],
      [36, 10, 10, 1, '#286EAE'], [46, 10, 1, 1, '#F1EBDD'], [0, 11, 11, 1, '#293A4B'], [11, 11, 5, 1, '#C4D1D7'],
      [16, 11, 3, 1, '#F1EBDD'], [19, 11, 6, 1, '#286EAE'], [25, 11, 2, 1, '#293A4B'], [27, 11, 1, 1, '#C4D1D7'],
      [28, 11, 4, 1, '#286EAE'], [32, 11, 10, 1, '#F1EBDD'], [42, 11, 1, 1, '#C4D1D7'], [43, 11, 4, 1, '#F1EBDD'],
      [47, 11, 1, 1, '#293A4B'], [1, 12, 1, 1, '#293A4B'], [2, 12, 25, 1, '#C4D1D7'], [27, 12, 1, 1, '#293A4B'],
      [28, 12, 18, 1, '#C4D1D7'], [46, 12, 1, 1, '#293A4B'], [6, 13, 4, 1, '#293A4B'], [10, 13, 18, 1, '#C4D1D7'],
      [28, 13, 1, 1, '#293A4B'], [29, 13, 14, 1, '#C4D1D7'], [43, 13, 2, 1, '#293A4B'], [15, 14, 4, 1, '#293A4B'],
      [19, 14, 10, 1, '#C4D1D7'], [29, 14, 1, 1, '#293A4B'], [30, 14, 10, 1, '#C4D1D7'], [40, 14, 2, 1, '#293A4B'],
      [23, 15, 4, 1, '#293A4B'], [27, 15, 1, 1, '#C4D1D7'], [28, 15, 6, 1, '#293A4B'], [39, 15, 1, 1, '#293A4B'],
      [27, 16, 1, 1, '#293A4B'], [40, 16, 1, 2, '#293A4B'], [26, 17, 1, 1, '#293A4B'], [25, 18, 3, 1, '#27313B'],
      [40, 18, 1, 1, '#27313B'], [24, 19, 5, 1, '#27313B'], [39, 19, 1, 1, '#27313B'], [40, 19, 1, 1, '#9AAEBC'],
      [41, 19, 1, 1, '#27313B'], [24, 20, 2, 1, '#27313B'], [26, 20, 1, 1, '#9AAEBC'], [27, 20, 2, 1, '#27313B'],
      [40, 20, 1, 1, '#27313B'], [24, 21, 5, 1, '#27313B'], [25, 22, 3, 1, '#27313B'],
    ],
  },
  'cessna-172-scarlet': {
    w:48, h:24, isJet:false, propellerAt:{x:47,y:10}, bannerAt:{x:0,y:12}, speedMin:1.8, speedMax:2.2,
    name:"Cessna 172 Skyhawk \u2013 Scarlet", description:"The familiar high-wing trainer in a red-and-cream paint scheme.", category:"general_aviation", era:"Modern classic",
    rects:[
      [5, 1, 4, 1, '#51383A'], [5, 2, 3, 1, '#B83833'], [8, 2, 1, 1, '#F8E7D0'], [9, 2, 1, 2, '#51383A'],
      [5, 3, 2, 2, '#B83833'], [7, 3, 1, 4, '#EF735D'], [8, 3, 1, 2, '#B83833'], [22, 3, 14, 1, '#51383A'],
      [9, 4, 1, 1, '#F8E7D0'], [10, 4, 1, 1, '#51383A'], [12, 4, 2, 1, '#51383A'], [14, 4, 20, 1, '#FFF5DB'],
      [34, 4, 2, 1, '#F8E7D0'], [36, 4, 5, 1, '#51383A'], [5, 5, 1, 1, '#51383A'], [6, 5, 1, 2, '#B83833'],
      [8, 5, 2, 1, '#B83833'], [10, 5, 1, 1, '#F8E7D0'], [11, 5, 2, 1, '#51383A'], [13, 5, 25, 1, '#F8E7D0'],
      [38, 5, 2, 1, '#51383A'], [4, 6, 1, 3, '#51383A'], [5, 6, 1, 3, '#F8E7D0'], [8, 6, 3, 1, '#B83833'],
      [11, 6, 4, 1, '#51383A'], [15, 6, 20, 1, '#B83833'], [35, 6, 3, 1, '#51383A'], [6, 7, 5, 1, '#B83833'],
      [11, 7, 1, 1, '#F8E7D0'], [12, 7, 1, 1, '#51383A'], [15, 7, 7, 1, '#51383A'], [22, 7, 1, 1, '#D9C4B5'],
      [23, 7, 5, 1, '#51383A'], [28, 7, 3, 1, '#537781'], [31, 7, 1, 3, '#51383A'], [32, 7, 1, 3, '#F8E7D0'],
      [33, 7, 5, 1, '#51383A'], [6, 8, 6, 1, '#B83833'], [12, 8, 1, 1, '#F8E7D0'], [13, 8, 3, 1, '#51383A'],
      [19, 8, 1, 1, '#51383A'], [20, 8, 2, 1, '#F8E7D0'], [22, 8, 1, 1, '#51383A'], [23, 8, 1, 1, '#D9C4B5'],
      [24, 8, 7, 1, '#537781'], [33, 8, 1, 2, '#51383A'], [34, 8, 2, 2, '#537781'], [36, 8, 1, 1, '#51383A'],
      [37, 8, 1, 1, '#F8E7D0'], [38, 8, 7, 1, '#51383A'], [3, 9, 8, 1, '#51383A'], [11, 9, 5, 1, '#F8E7D0'],
      [16, 9, 3, 1, '#51383A'], [19, 9, 4, 1, '#F8E7D0'], [23, 9, 1, 1, '#51383A'], [24, 9, 1, 1, '#D9C4B5'],
      [25, 9, 6, 1, '#537781'], [36, 9, 2, 1, '#51383A'], [38, 9, 1, 1, '#F8E7D0'], [39, 9, 5, 1, '#FFF5DB'],
      [44, 9, 1, 1, '#F8E7D0'], [45, 9, 2, 1, '#51383A'], [0, 10, 5, 1, '#51383A'], [5, 10, 6, 1, '#F8E7D0'],
      [11, 10, 3, 1, '#51383A'], [14, 10, 5, 1, '#B83833'], [19, 10, 5, 1, '#F8E7D0'], [24, 10, 1, 1, '#51383A'],
      [25, 10, 2, 1, '#D9C4B5'], [27, 10, 5, 1, '#51383A'], [32, 10, 1, 1, '#B83833'], [33, 10, 3, 1, '#51383A'],
      [36, 10, 10, 1, '#B83833'], [46, 10, 1, 1, '#F8E7D0'], [0, 11, 11, 1, '#51383A'], [11, 11, 5, 1, '#D9C4B5'],
      [16, 11, 3, 1, '#F8E7D0'], [19, 11, 6, 1, '#B83833'], [25, 11, 2, 1, '#51383A'], [27, 11, 1, 1, '#D9C4B5'],
      [28, 11, 4, 1, '#B83833'], [32, 11, 10, 1, '#F8E7D0'], [42, 11, 1, 1, '#D9C4B5'], [43, 11, 4, 1, '#F8E7D0'],
      [47, 11, 1, 1, '#51383A'], [1, 12, 1, 1, '#51383A'], [2, 12, 25, 1, '#D9C4B5'], [27, 12, 1, 1, '#51383A'],
      [28, 12, 18, 1, '#D9C4B5'], [46, 12, 1, 1, '#51383A'], [6, 13, 4, 1, '#51383A'], [10, 13, 18, 1, '#D9C4B5'],
      [28, 13, 1, 1, '#51383A'], [29, 13, 14, 1, '#D9C4B5'], [43, 13, 2, 1, '#51383A'], [15, 14, 4, 1, '#51383A'],
      [19, 14, 10, 1, '#D9C4B5'], [29, 14, 1, 1, '#51383A'], [30, 14, 10, 1, '#D9C4B5'], [40, 14, 2, 1, '#51383A'],
      [23, 15, 4, 1, '#51383A'], [27, 15, 1, 1, '#D9C4B5'], [28, 15, 6, 1, '#51383A'], [39, 15, 1, 1, '#51383A'],
      [27, 16, 1, 1, '#51383A'], [40, 16, 1, 2, '#51383A'], [26, 17, 1, 1, '#51383A'], [25, 18, 3, 1, '#2D3036'],
      [40, 18, 1, 1, '#2D3036'], [24, 19, 5, 1, '#2D3036'], [39, 19, 1, 1, '#2D3036'], [40, 19, 1, 1, '#B0B2AF'],
      [41, 19, 1, 1, '#2D3036'], [24, 20, 2, 1, '#2D3036'], [26, 20, 1, 1, '#B0B2AF'], [27, 20, 2, 1, '#2D3036'],
      [40, 20, 1, 1, '#2D3036'], [24, 21, 5, 1, '#2D3036'], [25, 22, 3, 1, '#2D3036'],
    ],
  },
  'piper-j3-cub': {
    w:48, h:23, isJet:false, propellerAt:{x:47,y:10}, bannerAt:{x:0,y:11}, speedMin:1.5, speedMax:1.9,
    name:"Piper J-3 Cub", description:"Iconic yellow fabric-covered taildragger with braced high wings.", category:"general_aviation", era:"1930s classic",
    rects:[
      [6, 1, 2, 1, '#57442E'], [6, 2, 1, 3, '#57442E'], [7, 2, 1, 1, '#F6CB48'], [8, 2, 3, 1, '#57442E'],
      [23, 2, 14, 1, '#57442E'], [7, 3, 4, 1, '#F6CB48'], [11, 3, 3, 1, '#57442E'], [14, 3, 20, 1, '#FFE699'],
      [34, 3, 3, 1, '#F6CB48'], [37, 3, 3, 1, '#57442E'], [7, 4, 1, 1, '#D49338'], [8, 4, 3, 1, '#F6CB48'],
      [11, 4, 1, 1, '#57442E'], [12, 4, 25, 1, '#F6CB48'], [37, 4, 2, 1, '#57442E'], [5, 5, 1, 3, '#57442E'],
      [6, 5, 2, 1, '#F6CB48'], [8, 5, 1, 1, '#D49338'], [9, 5, 1, 1, '#F6CB48'], [10, 5, 4, 1, '#57442E'],
      [14, 5, 1, 1, '#F6CB48'], [15, 5, 20, 1, '#D49338'], [35, 5, 2, 1, '#57442E'], [6, 6, 3, 1, '#F6CB48'],
      [9, 6, 1, 1, '#D49338'], [10, 6, 3, 1, '#F6CB48'], [13, 6, 9, 1, '#57442E'], [22, 6, 1, 1, '#CC9839'],
      [23, 6, 4, 1, '#57442E'], [27, 6, 2, 1, '#577D91'], [29, 6, 1, 4, '#57442E'], [30, 6, 1, 4, '#F6CB48'],
      [31, 6, 1, 4, '#57442E'], [32, 6, 1, 1, '#577D91'], [33, 6, 4, 1, '#57442E'], [6, 7, 4, 1, '#F6CB48'],
      [10, 7, 1, 1, '#D49338'], [11, 7, 2, 1, '#F6CB48'], [13, 7, 1, 1, '#57442E'], [17, 7, 3, 1, '#57442E'],
      [20, 7, 2, 1, '#F6CB48'], [22, 7, 1, 2, '#57442E'], [23, 7, 1, 1, '#CC9839'], [24, 7, 5, 1, '#577D91'],
      [32, 7, 3, 2, '#577D91'], [35, 7, 1, 2, '#57442E'], [36, 7, 1, 1, '#F6CB48'], [37, 7, 8, 1, '#57442E'],
      [4, 8, 9, 1, '#57442E'], [13, 8, 1, 1, '#F6CB48'], [14, 8, 3, 1, '#57442E'], [17, 8, 3, 1, '#F6CB48'],
      [20, 8, 1, 1, '#57442E'], [21, 8, 1, 1, '#F6CB48'], [23, 8, 1, 2, '#577D91'], [24, 8, 1, 2, '#CC9839'],
      [25, 8, 4, 2, '#577D91'], [36, 8, 4, 1, '#F6CB48'], [40, 8, 5, 1, '#FFE699'], [45, 8, 2, 1, '#57442E'],
      [0, 9, 5, 1, '#57442E'], [5, 9, 8, 1, '#F6CB48'], [13, 9, 3, 1, '#57442E'], [16, 9, 5, 1, '#F6CB48'],
      [21, 9, 2, 1, '#57442E'], [32, 9, 2, 1, '#577D91'], [34, 9, 3, 1, '#57442E'], [37, 9, 4, 1, '#F6CB48'],
      [41, 9, 5, 1, '#312E32'], [46, 9, 1, 1, '#F6CB48'], [47, 9, 1, 1, '#57442E'], [0, 10, 6, 1, '#57442E'],
      [6, 10, 3, 1, '#F6CB48'], [9, 10, 12, 1, '#312E32'], [21, 10, 1, 1, '#F6CB48'], [22, 10, 3, 1, '#57442E'],
      [25, 10, 1, 1, '#CC9839'], [26, 10, 4, 1, '#57442E'], [30, 10, 1, 1, '#312E32'], [31, 10, 3, 1, '#57442E'],
      [34, 10, 7, 1, '#312E32'], [41, 10, 2, 1, '#F6CB48'], [43, 10, 1, 1, '#CC9839'], [44, 10, 3, 1, '#F6CB48'],
      [1, 11, 2, 1, '#57442E'], [3, 11, 3, 1, '#CC9839'], [6, 11, 6, 1, '#57442E'], [12, 11, 3, 1, '#CC9839'],
      [15, 11, 3, 1, '#312E32'], [18, 11, 1, 1, '#F6CB48'], [19, 11, 5, 1, '#312E32'], [24, 11, 1, 1, '#57442E'],
      [25, 11, 1, 1, '#312E32'], [26, 11, 1, 1, '#CC9839'], [27, 11, 3, 1, '#312E32'], [30, 11, 5, 1, '#F6CB48'],
      [35, 11, 11, 1, '#CC9839'], [46, 11, 2, 1, '#57442E'], [4, 12, 4, 1, '#57442E'], [8, 12, 12, 1, '#CC9839'],
      [20, 12, 5, 1, '#F6CB48'], [25, 12, 1, 1, '#57442E'], [26, 12, 1, 1, '#F6CB48'], [27, 12, 1, 1, '#CC9839'],
      [28, 12, 2, 1, '#F6CB48'], [30, 12, 11, 1, '#CC9839'], [41, 12, 5, 1, '#57442E'], [5, 13, 1, 2, '#57442E'],
      [10, 13, 3, 1, '#57442E'], [13, 13, 13, 1, '#CC9839'], [26, 13, 1, 1, '#57442E'], [27, 13, 9, 1, '#CC9839'],
      [36, 13, 4, 1, '#57442E'], [17, 14, 3, 1, '#57442E'], [20, 14, 7, 1, '#CC9839'], [27, 14, 1, 1, '#57442E'],
      [28, 14, 3, 1, '#CC9839'], [31, 14, 2, 1, '#57442E'], [5, 15, 1, 1, '#2C3033'], [23, 15, 3, 1, '#57442E'],
      [26, 15, 1, 1, '#CC9839'], [27, 15, 2, 1, '#57442E'], [31, 15, 1, 1, '#57442E'], [4, 16, 1, 1, '#2C3033'],
      [5, 16, 1, 1, '#A4A1A0'], [6, 16, 1, 1, '#2C3033'], [25, 16, 1, 1, '#57442E'], [30, 16, 1, 1, '#57442E'],
      [5, 17, 1, 1, '#2C3033'], [26, 17, 2, 1, '#57442E'], [29, 17, 3, 1, '#2C3033'], [28, 18, 5, 1, '#2C3033'],
      [28, 19, 2, 1, '#2C3033'], [30, 19, 1, 1, '#A4A1A0'], [31, 19, 2, 1, '#2C3033'], [28, 20, 5, 1, '#2C3033'],
      [29, 21, 3, 1, '#2C3033'],
    ],
  },
  'piper-pa18-super-cub': {
    w:48, h:23, isJet:false, propellerAt:{x:47,y:10}, bannerAt:{x:0,y:11}, speedMin:1.7, speedMax:2.1,
    name:"Piper PA-18 Super Cub", description:"A versatile light utility and banner-towing aircraft in red and cream.", category:"general_aviation", era:"Postwar classic",
    rects:[
      [6, 1, 2, 1, '#4E3535'], [6, 2, 4, 1, '#C64643'], [10, 2, 1, 1, '#4E3535'], [23, 2, 14, 1, '#4E3535'],
      [6, 3, 5, 2, '#C64643'], [11, 3, 3, 1, '#4E3535'], [14, 3, 20, 1, '#FFF4DD'], [34, 3, 3, 1, '#F6E8C6'],
      [37, 3, 3, 1, '#4E3535'], [11, 4, 1, 1, '#4E3535'], [12, 4, 25, 1, '#F6E8C6'], [37, 4, 2, 1, '#4E3535'],
      [5, 5, 1, 3, '#4E3535'], [6, 5, 1, 3, '#F6E8C6'], [7, 5, 3, 1, '#C64643'], [10, 5, 4, 1, '#4E3535'],
      [14, 5, 1, 1, '#F6E8C6'], [15, 5, 20, 1, '#EE7B65'], [35, 5, 2, 1, '#4E3535'], [7, 6, 5, 1, '#C64643'],
      [12, 6, 1, 1, '#F6E8C6'], [13, 6, 9, 1, '#4E3535'], [22, 6, 1, 1, '#C9B6A3'], [23, 6, 4, 1, '#4E3535'],
      [27, 6, 2, 1, '#536D87'], [29, 6, 1, 4, '#4E3535'], [30, 6, 1, 4, '#F6E8C6'], [31, 6, 1, 4, '#4E3535'],
      [32, 6, 1, 1, '#536D87'], [33, 6, 4, 1, '#4E3535'], [7, 7, 6, 1, '#C64643'], [13, 7, 1, 1, '#4E3535'],
      [17, 7, 3, 1, '#4E3535'], [20, 7, 2, 1, '#F6E8C6'], [22, 7, 1, 2, '#4E3535'], [23, 7, 1, 1, '#C9B6A3'],
      [24, 7, 5, 1, '#536D87'], [32, 7, 3, 2, '#536D87'], [35, 7, 1, 2, '#4E3535'], [36, 7, 1, 1, '#F6E8C6'],
      [37, 7, 8, 1, '#4E3535'], [4, 8, 9, 1, '#4E3535'], [13, 8, 1, 1, '#F6E8C6'], [14, 8, 3, 1, '#4E3535'],
      [17, 8, 3, 1, '#F6E8C6'], [20, 8, 1, 1, '#4E3535'], [21, 8, 1, 1, '#F6E8C6'], [23, 8, 1, 2, '#536D87'],
      [24, 8, 1, 2, '#C9B6A3'], [25, 8, 4, 2, '#536D87'], [36, 8, 4, 1, '#F6E8C6'], [40, 8, 5, 1, '#FFF4DD'],
      [45, 8, 2, 1, '#4E3535'], [0, 9, 5, 1, '#4E3535'], [5, 9, 8, 1, '#F6E8C6'], [13, 9, 3, 1, '#4E3535'],
      [16, 9, 5, 1, '#F6E8C6'], [21, 9, 2, 1, '#4E3535'], [32, 9, 2, 1, '#536D87'], [34, 9, 3, 1, '#4E3535'],
      [37, 9, 4, 1, '#F6E8C6'], [41, 9, 5, 1, '#C64643'], [46, 9, 1, 1, '#F6E8C6'], [47, 9, 1, 1, '#4E3535'],
      [0, 10, 6, 1, '#4E3535'], [6, 10, 6, 1, '#F6E8C6'], [12, 10, 2, 1, '#4E3535'], [14, 10, 5, 1, '#C64643'],
      [19, 10, 3, 1, '#F6E8C6'], [22, 10, 3, 1, '#4E3535'], [25, 10, 1, 1, '#C9B6A3'], [26, 10, 4, 1, '#4E3535'],
      [30, 10, 1, 1, '#C64643'], [31, 10, 3, 1, '#4E3535'], [34, 10, 7, 1, '#C64643'], [41, 10, 2, 1, '#F6E8C6'],
      [43, 10, 1, 1, '#C9B6A3'], [44, 10, 3, 1, '#F6E8C6'], [1, 11, 2, 1, '#4E3535'], [3, 11, 3, 1, '#C9B6A3'],
      [6, 11, 6, 1, '#4E3535'], [12, 11, 3, 1, '#C9B6A3'], [15, 11, 4, 1, '#F6E8C6'], [19, 11, 5, 1, '#C64643'],
      [24, 11, 1, 1, '#4E3535'], [25, 11, 1, 1, '#C64643'], [26, 11, 1, 1, '#C9B6A3'], [27, 11, 3, 1, '#C64643'],
      [30, 11, 5, 1, '#F6E8C6'], [35, 11, 11, 1, '#C9B6A3'], [46, 11, 2, 1, '#4E3535'], [4, 12, 4, 1, '#4E3535'],
      [8, 12, 12, 1, '#C9B6A3'], [20, 12, 5, 1, '#F6E8C6'], [25, 12, 1, 1, '#4E3535'], [26, 12, 1, 1, '#F6E8C6'],
      [27, 12, 1, 1, '#C9B6A3'], [28, 12, 2, 1, '#F6E8C6'], [30, 12, 11, 1, '#C9B6A3'], [41, 12, 5, 1, '#4E3535'],
      [5, 13, 1, 2, '#4E3535'], [10, 13, 3, 1, '#4E3535'], [13, 13, 13, 1, '#C9B6A3'], [26, 13, 1, 1, '#4E3535'],
      [27, 13, 9, 1, '#C9B6A3'], [36, 13, 4, 1, '#4E3535'], [17, 14, 3, 1, '#4E3535'], [20, 14, 7, 1, '#C9B6A3'],
      [27, 14, 1, 1, '#4E3535'], [28, 14, 3, 1, '#C9B6A3'], [31, 14, 2, 1, '#4E3535'], [5, 15, 1, 1, '#2B3137'],
      [23, 15, 3, 1, '#4E3535'], [26, 15, 1, 1, '#C9B6A3'], [27, 15, 2, 1, '#4E3535'], [31, 15, 1, 1, '#4E3535'],
      [4, 16, 1, 1, '#2B3137'], [5, 16, 1, 1, '#9B9B99'], [6, 16, 1, 1, '#2B3137'], [25, 16, 1, 1, '#4E3535'],
      [30, 16, 1, 1, '#4E3535'], [5, 17, 1, 1, '#2B3137'], [26, 17, 2, 1, '#4E3535'], [29, 17, 3, 1, '#2B3137'],
      [28, 18, 5, 1, '#2B3137'], [28, 19, 2, 1, '#2B3137'], [30, 19, 1, 1, '#9B9B99'], [31, 19, 2, 1, '#2B3137'],
      [28, 20, 5, 1, '#2B3137'], [29, 21, 3, 1, '#2B3137'],
    ],
  },
  'boeing-stearman': {
    w:48, h:25, isJet:false, propellerAt:{x:47,y:12}, bannerAt:{x:0,y:14}, speedMin:1.3, speedMax:1.7,
    name:"Boeing-Stearman Model 75", description:"A classic two-seat biplane in blue and yellow trainer colours.", category:"biplane", era:"WWII / classic",
    rects:[
      [10, 1, 28, 1, '#33394B'], [8, 2, 2, 1, '#33394B'], [10, 2, 2, 1, '#F3C346'], [12, 2, 24, 1, '#5B8BB9'],
      [36, 2, 2, 1, '#F3C346'], [38, 2, 3, 1, '#33394B'], [7, 3, 2, 1, '#33394B'], [9, 3, 29, 1, '#F3C346'],
      [38, 3, 2, 1, '#33394B'], [5, 4, 7, 1, '#33394B'], [12, 4, 14, 1, '#F3C346'], [26, 4, 12, 1, '#33394B'],
      [5, 5, 4, 1, '#F3C346'], [9, 5, 1, 1, '#31588D'], [10, 5, 1, 2, '#33394B'], [12, 5, 14, 1, '#33394B'],
      [30, 5, 1, 1, '#A1B5C6'], [33, 5, 1, 4, '#33394B'], [5, 6, 5, 1, '#F3C346'], [17, 6, 2, 3, '#33394B'],
      [22, 6, 1, 1, '#A1B5C6'], [29, 6, 1, 1, '#A1B5C6'], [5, 7, 6, 1, '#F3C346'], [11, 7, 1, 1, '#33394B'],
      [23, 7, 1, 1, '#A1B5C6'], [28, 7, 1, 1, '#A1B5C6'], [4, 8, 1, 3, '#33394B'], [5, 8, 1, 3, '#31588D'],
      [6, 8, 5, 1, '#F3C346'], [11, 8, 1, 1, '#31588D'], [12, 8, 1, 2, '#33394B'], [24, 8, 1, 1, '#A1B5C6'],
      [25, 8, 1, 1, '#33394B'], [27, 8, 1, 1, '#A1B5C6'], [28, 8, 1, 1, '#799CAD'], [31, 8, 1, 1, '#33394B'],
      [34, 8, 1, 1, '#799CAD'], [35, 8, 9, 1, '#33394B'], [6, 9, 6, 1, '#F3C346'], [18, 9, 2, 1, '#33394B'],
      [21, 9, 14, 1, '#33394B'], [35, 9, 3, 1, '#31588D'], [38, 9, 1, 4, '#33394B'], [39, 9, 1, 1, '#F3C346'],
      [40, 9, 2, 1, '#5B8BB9'], [42, 9, 2, 1, '#F3C346'], [44, 9, 2, 1, '#33394B'], [6, 10, 7, 1, '#F3C346'],
      [13, 10, 3, 1, '#33394B'], [18, 10, 3, 1, '#33394B'], [21, 10, 2, 1, '#31588D'], [23, 10, 5, 2, '#33394B'],
      [28, 10, 2, 2, '#31588D'], [30, 10, 4, 2, '#33394B'], [34, 10, 4, 2, '#31588D'], [39, 10, 3, 1, '#F3C346'],
      [42, 10, 3, 1, '#5B8BB9'], [45, 10, 1, 1, '#F3C346'], [46, 10, 1, 1, '#33394B'], [3, 11, 9, 1, '#33394B'],
      [12, 11, 4, 1, '#31588D'], [16, 11, 4, 1, '#33394B'], [20, 11, 3, 1, '#31588D'], [39, 11, 2, 3, '#F3C346'],
      [41, 11, 1, 4, '#CC9630'], [42, 11, 5, 2, '#F3C346'], [47, 11, 1, 1, '#33394B'], [0, 12, 5, 1, '#33394B'],
      [5, 12, 7, 1, '#F3C346'], [12, 12, 3, 1, '#33394B'], [15, 12, 4, 1, '#5B8BB9'], [19, 12, 1, 2, '#33394B'],
      [20, 12, 1, 1, '#5B8BB9'], [21, 12, 10, 1, '#31588D'], [31, 12, 1, 1, '#5B8BB9'], [32, 12, 1, 1, '#33394B'],
      [33, 12, 5, 1, '#5B8BB9'], [0, 13, 12, 1, '#33394B'], [12, 13, 5, 1, '#243B67'], [17, 13, 2, 1, '#31588D'],
      [20, 13, 1, 1, '#31588D'], [21, 13, 3, 1, '#5B8BB9'], [24, 13, 15, 1, '#33394B'], [42, 13, 4, 2, '#F3C346'],
      [46, 13, 1, 2, '#33394B'], [1, 14, 6, 1, '#33394B'], [7, 14, 1, 1, '#31588D'], [8, 14, 4, 1, '#243B67'],
      [12, 14, 12, 1, '#33394B'], [24, 14, 14, 1, '#F3C346'], [38, 14, 2, 1, '#33394B'], [40, 14, 1, 1, '#F3C346'],
      [5, 15, 1, 2, '#33394B'], [7, 15, 5, 1, '#33394B'], [12, 15, 28, 1, '#F3C346'], [40, 15, 2, 1, '#33394B'],
      [42, 15, 2, 1, '#F3C346'], [44, 15, 2, 1, '#33394B'], [9, 16, 3, 1, '#33394B'], [12, 16, 2, 1, '#F3C346'],
      [14, 16, 23, 1, '#CC9630'], [37, 16, 1, 1, '#F3C346'], [38, 16, 6, 1, '#33394B'], [5, 17, 1, 1, '#292C35'],
      [12, 17, 26, 1, '#33394B'], [4, 18, 1, 1, '#292C35'], [5, 18, 1, 1, '#A5A5A8'], [6, 18, 1, 1, '#292C35'],
      [26, 18, 1, 1, '#33394B'], [29, 18, 1, 1, '#33394B'], [5, 19, 1, 1, '#292C35'], [27, 19, 1, 1, '#33394B'],
      [28, 19, 3, 1, '#292C35'], [27, 20, 5, 1, '#292C35'], [27, 21, 2, 1, '#292C35'], [29, 21, 1, 1, '#A5A5A8'],
      [30, 21, 2, 1, '#292C35'], [27, 22, 5, 1, '#292C35'], [28, 23, 3, 1, '#292C35'],
    ],
  },
  'de-havilland-tiger-moth': {
    w:48, h:26, isJet:false, propellerAt:{x:47,y:13}, bannerAt:null, speedMin:1.2, speedMax:1.6,
    name:"de Havilland DH.82 Tiger Moth", description:"A distinctive early training biplane with a narrow in-line engine cowling.", category:"biplane", era:"1930s classic",
    rects:[
      [25, 1, 13, 1, '#554035'], [14, 2, 11, 1, '#554035'], [25, 2, 10, 1, '#DBC495'], [35, 2, 3, 1, '#8D383D'],
      [38, 2, 3, 1, '#554035'], [12, 3, 2, 1, '#554035'], [14, 3, 2, 1, '#8D383D'], [16, 3, 9, 1, '#DBC495'],
      [25, 3, 13, 1, '#8D383D'], [38, 3, 2, 1, '#554035'], [10, 4, 2, 1, '#554035'], [12, 4, 20, 1, '#8D383D'],
      [32, 4, 6, 1, '#554035'], [5, 5, 5, 1, '#554035'], [12, 5, 4, 1, '#554035'], [16, 5, 6, 1, '#8D383D'],
      [22, 5, 10, 1, '#554035'], [33, 5, 1, 5, '#554035'], [5, 6, 4, 1, '#8D383D'], [9, 6, 1, 1, '#DBA348'],
      [10, 6, 1, 2, '#554035'], [16, 6, 6, 1, '#554035'], [30, 6, 1, 1, '#DBC495'], [5, 7, 5, 1, '#8D383D'],
      [17, 7, 2, 3, '#554035'], [22, 7, 1, 1, '#DBC495'], [29, 7, 1, 1, '#DBC495'], [5, 8, 6, 1, '#8D383D'],
      [11, 8, 1, 1, '#554035'], [23, 8, 1, 1, '#DBC495'], [28, 8, 1, 1, '#DBC495'], [4, 9, 1, 3, '#554035'],
      [5, 9, 1, 3, '#DBA348'], [6, 9, 5, 1, '#8D383D'], [11, 9, 1, 1, '#DBA348'], [12, 9, 1, 2, '#554035'],
      [24, 9, 1, 1, '#DBC495'], [25, 9, 1, 1, '#554035'], [27, 9, 1, 1, '#DBC495'], [28, 9, 1, 1, '#547383'],
      [31, 9, 1, 1, '#554035'], [34, 9, 1, 1, '#547383'], [35, 9, 9, 1, '#554035'], [6, 10, 6, 1, '#8D383D'],
      [18, 10, 2, 1, '#554035'], [21, 10, 14, 1, '#554035'], [35, 10, 2, 1, '#DBA348'], [37, 10, 4, 1, '#554035'],
      [41, 10, 3, 1, '#DBA348'], [44, 10, 2, 1, '#554035'], [6, 11, 7, 1, '#8D383D'], [13, 11, 3, 1, '#554035'],
      [18, 11, 3, 1, '#554035'], [21, 11, 2, 1, '#DBA348'], [23, 11, 5, 2, '#554035'], [28, 11, 2, 2, '#DBA348'],
      [30, 11, 4, 2, '#554035'], [34, 11, 3, 2, '#DBA348'], [37, 11, 1, 4, '#554035'], [38, 11, 1, 1, '#8D383D'],
      [39, 11, 3, 1, '#F1CC79'], [42, 11, 5, 1, '#554035'], [3, 12, 9, 1, '#554035'], [12, 12, 4, 1, '#DBA348'],
      [16, 12, 4, 1, '#554035'], [20, 12, 3, 1, '#DBA348'], [38, 12, 4, 1, '#8D383D'], [42, 12, 3, 1, '#F1CC79'],
      [45, 12, 1, 1, '#8D383D'], [46, 12, 2, 1, '#554035'], [0, 13, 5, 1, '#554035'], [5, 13, 7, 1, '#8D383D'],
      [12, 13, 3, 1, '#554035'], [15, 13, 4, 1, '#F1CC79'], [19, 13, 1, 2, '#554035'], [20, 13, 1, 1, '#F1CC79'],
      [21, 13, 10, 1, '#DBA348'], [31, 13, 1, 1, '#F1CC79'], [32, 13, 1, 1, '#554035'], [33, 13, 4, 1, '#F1CC79'],
      [38, 13, 9, 1, '#8D383D'], [0, 14, 12, 1, '#554035'], [12, 14, 5, 1, '#A77C3B'], [17, 14, 2, 1, '#DBA348'],
      [20, 14, 1, 1, '#DBA348'], [21, 14, 1, 1, '#F1CC79'], [22, 14, 13, 1, '#554035'], [35, 14, 2, 1, '#DBA348'],
      [38, 14, 4, 1, '#8D383D'], [42, 14, 5, 1, '#554035'], [0, 15, 1, 1, '#DBA348'], [1, 15, 6, 1, '#554035'],
      [7, 15, 1, 1, '#DBA348'], [8, 15, 4, 1, '#A77C3B'], [12, 15, 10, 1, '#554035'], [22, 15, 13, 1, '#8D383D'],
      [35, 15, 7, 1, '#554035'], [42, 15, 1, 1, '#DBA348'], [43, 15, 2, 1, '#A77C3B'], [45, 15, 1, 1, '#DBA348'],
      [46, 15, 1, 1, '#554035'], [5, 16, 1, 2, '#554035'], [7, 16, 5, 1, '#554035'], [12, 16, 24, 1, '#8D383D'],
      [36, 16, 2, 1, '#554035'], [38, 16, 7, 1, '#A77C3B'], [45, 16, 1, 1, '#554035'], [10, 17, 3, 1, '#554035'],
      [13, 17, 12, 1, '#8D383D'], [25, 17, 11, 1, '#554035'], [36, 17, 1, 1, '#A77C3B'], [37, 17, 7, 1, '#554035'],
      [5, 18, 1, 1, '#2B3034'], [13, 18, 16, 1, '#554035'], [29, 18, 1, 1, '#A77C3B'], [30, 18, 6, 1, '#554035'],
      [4, 19, 1, 1, '#2B3034'], [5, 19, 1, 1, '#AAA291'], [6, 19, 1, 1, '#2B3034'], [26, 19, 1, 1, '#554035'],
      [29, 19, 1, 1, '#554035'], [5, 20, 1, 1, '#2B3034'], [27, 20, 1, 1, '#554035'], [28, 20, 3, 1, '#2B3034'],
      [27, 21, 5, 1, '#2B3034'], [27, 22, 2, 1, '#2B3034'], [29, 22, 1, 1, '#AAA291'], [30, 22, 2, 1, '#2B3034'],
      [27, 23, 5, 1, '#2B3034'], [28, 24, 3, 1, '#2B3034'],
    ],
  },
  'pitts-special': {
    w:48, h:26, isJet:false, propellerAt:{x:47,y:13}, bannerAt:null, speedMin:1.5, speedMax:2.0,
    name:"Pitts Special", description:"Compact aerobatic biplane in red and white sporting colours.", category:"biplane", era:"Postwar / modern",
    rects:[
      [22, 1, 14, 1, '#4C2836'], [10, 2, 12, 1, '#4C2836'], [22, 2, 14, 1, '#F1E8D8'], [36, 2, 3, 1, '#4C2836'],
      [8, 3, 2, 1, '#4C2836'], [10, 3, 1, 1, '#F1E8D8'], [11, 3, 25, 1, '#BD3947'], [36, 3, 3, 1, '#F1E8D8'],
      [39, 3, 2, 1, '#4C2836'], [7, 4, 2, 1, '#4C2836'], [9, 4, 28, 1, '#F1E8D8'], [37, 4, 2, 1, '#4C2836'],
      [5, 5, 6, 1, '#4C2836'], [11, 5, 13, 1, '#F1E8D8'], [24, 5, 13, 1, '#4C2836'], [5, 6, 4, 1, '#F1E8D8'],
      [9, 6, 1, 1, '#BD3947'], [10, 6, 14, 1, '#4C2836'], [30, 6, 1, 1, '#F4BCAB'], [33, 6, 1, 4, '#4C2836'],
      [5, 7, 5, 1, '#F1E8D8'], [10, 7, 1, 1, '#4C2836'], [17, 7, 2, 3, '#4C2836'], [22, 7, 1, 1, '#F4BCAB'],
      [29, 7, 1, 1, '#F4BCAB'], [5, 8, 6, 1, '#F1E8D8'], [11, 8, 1, 1, '#4C2836'], [23, 8, 1, 1, '#F4BCAB'],
      [28, 8, 1, 1, '#F4BCAB'], [4, 9, 1, 3, '#4C2836'], [5, 9, 1, 3, '#BD3947'], [6, 9, 5, 1, '#F1E8D8'],
      [11, 9, 1, 1, '#BD3947'], [12, 9, 1, 2, '#4C2836'], [24, 9, 1, 1, '#F4BCAB'], [25, 9, 1, 1, '#4C2836'],
      [27, 9, 1, 1, '#F4BCAB'], [28, 9, 1, 1, '#455C77'], [34, 9, 1, 1, '#455C77'], [35, 9, 9, 1, '#4C2836'],
      [6, 10, 6, 1, '#F1E8D8'], [18, 10, 2, 1, '#4C2836'], [21, 10, 13, 1, '#4C2836'], [34, 10, 4, 1, '#BD3947'],
      [38, 10, 1, 5, '#4C2836'], [39, 10, 1, 1, '#F1E8D8'], [40, 10, 2, 1, '#F16C64'], [42, 10, 2, 1, '#F1E8D8'],
      [44, 10, 2, 1, '#4C2836'], [6, 11, 7, 1, '#F1E8D8'], [13, 11, 3, 1, '#4C2836'], [18, 11, 3, 1, '#4C2836'],
      [21, 11, 2, 1, '#BD3947'], [23, 11, 5, 2, '#4C2836'], [28, 11, 4, 2, '#BD3947'], [32, 11, 1, 3, '#4C2836'],
      [33, 11, 5, 2, '#BD3947'], [39, 11, 3, 1, '#F1E8D8'], [42, 11, 3, 1, '#F16C64'], [45, 11, 1, 1, '#F1E8D8'],
      [46, 11, 1, 1, '#4C2836'], [3, 12, 9, 1, '#4C2836'], [12, 12, 4, 1, '#BD3947'], [16, 12, 4, 1, '#4C2836'],
      [20, 12, 3, 1, '#BD3947'], [39, 12, 2, 3, '#F1E8D8'], [41, 12, 1, 4, '#D4C9B9'], [42, 12, 5, 2, '#F1E8D8'],
      [47, 12, 1, 1, '#4C2836'], [0, 13, 5, 1, '#4C2836'], [5, 13, 7, 1, '#F1E8D8'], [12, 13, 3, 1, '#4C2836'],
      [15, 13, 4, 1, '#F16C64'], [19, 13, 1, 2, '#4C2836'], [20, 13, 1, 1, '#F16C64'], [21, 13, 10, 1, '#BD3947'],
      [31, 13, 1, 1, '#F16C64'], [33, 13, 5, 1, '#F16C64'], [0, 14, 12, 1, '#4C2836'], [12, 14, 5, 1, '#92313A'],
      [17, 14, 2, 1, '#BD3947'], [20, 14, 1, 1, '#BD3947'], [21, 14, 15, 1, '#4C2836'], [36, 14, 2, 1, '#BD3947'],
      [42, 14, 4, 2, '#F1E8D8'], [46, 14, 1, 2, '#4C2836'], [0, 15, 1, 1, '#BD3947'], [1, 15, 6, 1, '#4C2836'],
      [7, 15, 1, 1, '#BD3947'], [8, 15, 2, 1, '#92313A'], [10, 15, 11, 1, '#4C2836'], [21, 15, 15, 1, '#F1E8D8'],
      [36, 15, 5, 1, '#4C2836'], [5, 16, 1, 2, '#4C2836'], [7, 16, 4, 1, '#4C2836'], [11, 16, 3, 1, '#F1E8D8'],
      [14, 16, 19, 1, '#BD3947'], [33, 16, 5, 1, '#F1E8D8'], [38, 16, 3, 1, '#4C2836'], [41, 16, 3, 1, '#F1E8D8'],
      [44, 16, 2, 1, '#4C2836'], [9, 17, 4, 1, '#4C2836'], [13, 17, 23, 1, '#F1E8D8'], [36, 17, 8, 1, '#4C2836'],
      [5, 18, 1, 1, '#292D34'], [13, 18, 23, 1, '#4C2836'], [4, 19, 1, 1, '#292D34'], [5, 19, 1, 1, '#9CA5AC'],
      [6, 19, 1, 1, '#292D34'], [26, 19, 1, 1, '#4C2836'], [29, 19, 1, 1, '#4C2836'], [5, 20, 1, 1, '#292D34'],
      [27, 20, 1, 1, '#4C2836'], [28, 20, 3, 1, '#292D34'], [27, 21, 5, 1, '#292D34'], [27, 22, 2, 1, '#292D34'],
      [29, 22, 1, 1, '#9CA5AC'], [30, 22, 2, 1, '#292D34'], [27, 23, 5, 1, '#292D34'], [28, 24, 3, 1, '#292D34'],
    ],
  },
  'supermarine-spitfire': {
    w:48, h:22, isJet:false, propellerAt:{x:47,y:10}, bannerAt:null, speedMin:2.6, speedMax:3.2,
    name:"Supermarine Spitfire", description:"British WWII fighter with an elliptical wing and earth-green camouflage.", category:"propeller_fighter", era:"WWII",
    rects:[
      [7, 1, 2, 1, '#333E3A'], [5, 2, 2, 1, '#333E3A'], [7, 2, 2, 1, '#637C59'], [9, 2, 1, 1, '#333E3A'],
      [5, 3, 1, 2, '#333E3A'], [6, 3, 1, 2, '#637C59'], [7, 3, 1, 1, '#8B7957'], [8, 3, 2, 1, '#637C59'],
      [10, 3, 1, 1, '#333E3A'], [7, 4, 2, 1, '#8B7957'], [9, 4, 2, 1, '#637C59'], [11, 4, 1, 2, '#333E3A'],
      [26, 4, 5, 1, '#333E3A'], [4, 5, 1, 3, '#BA4A45'], [5, 5, 1, 3, '#F0E8D5'], [6, 5, 1, 3, '#344B78'],
      [7, 5, 1, 3, '#637C59'], [8, 5, 3, 1, '#8B7957'], [25, 5, 2, 1, '#333E3A'], [27, 5, 4, 1, '#A8C4C1'],
      [31, 5, 1, 1, '#333E3A'], [8, 6, 4, 1, '#8B7957'], [12, 6, 1, 1, '#333E3A'], [24, 6, 2, 1, '#333E3A'],
      [26, 6, 6, 1, '#527481'], [32, 6, 2, 1, '#333E3A'], [8, 7, 5, 1, '#8B7957'], [13, 7, 3, 1, '#333E3A'],
      [21, 7, 3, 1, '#333E3A'], [24, 7, 1, 1, '#637C59'], [25, 7, 1, 1, '#333E3A'], [26, 7, 4, 1, '#527481'],
      [30, 7, 4, 1, '#333E3A'], [34, 7, 1, 1, '#8B7957'], [35, 7, 8, 1, '#333E3A'], [3, 8, 2, 1, '#333E3A'],
      [5, 8, 1, 1, '#637C59'], [6, 8, 6, 1, '#333E3A'], [12, 8, 11, 1, '#8B7957'], [23, 8, 3, 1, '#637C59'],
      [26, 8, 4, 1, '#333E3A'], [30, 8, 1, 1, '#637C59'], [31, 8, 9, 1, '#8B7957'], [40, 8, 1, 1, '#637C59'],
      [41, 8, 2, 1, '#82976D'], [43, 8, 3, 1, '#333E3A'], [0, 9, 6, 2, '#333E3A'], [6, 9, 6, 1, '#637C59'],
      [12, 9, 2, 1, '#333E3A'], [14, 9, 7, 1, '#8B7957'], [21, 9, 10, 1, '#637C59'], [31, 9, 10, 1, '#8B7957'],
      [41, 9, 2, 1, '#637C59'], [43, 9, 2, 1, '#82976D'], [45, 9, 1, 1, '#637C59'], [46, 9, 1, 1, '#333E3A'],
      [6, 10, 7, 1, '#637C59'], [13, 10, 3, 1, '#333E3A'], [16, 10, 3, 1, '#637C59'], [19, 10, 1, 1, '#8B7957'],
      [20, 10, 9, 1, '#637C59'], [29, 10, 5, 1, '#333E3A'], [34, 10, 8, 1, '#8B7957'], [42, 10, 5, 1, '#637C59'],
      [0, 11, 1, 1, '#333E3A'], [1, 11, 2, 1, '#637C59'], [3, 11, 3, 1, '#BAC4B6'], [6, 11, 7, 1, '#333E3A'],
      [13, 11, 3, 1, '#BAC4B6'], [16, 11, 9, 1, '#637C59'], [25, 11, 4, 1, '#333E3A'], [29, 11, 5, 1, '#637C59'],
      [34, 11, 4, 1, '#333E3A'], [38, 11, 1, 1, '#8B7957'], [39, 11, 5, 1, '#637C59'], [44, 11, 1, 1, '#BAC4B6'],
      [45, 11, 2, 1, '#637C59'], [47, 11, 1, 1, '#333E3A'], [0, 12, 5, 1, '#333E3A'], [5, 12, 1, 1, '#637C59'],
      [6, 12, 15, 1, '#BAC4B6'], [21, 12, 4, 1, '#333E3A'], [25, 12, 10, 1, '#637C59'], [35, 12, 2, 1, '#333E3A'],
      [37, 12, 7, 1, '#BAC4B6'], [44, 12, 1, 1, '#637C59'], [45, 12, 2, 1, '#333E3A'], [5, 13, 3, 1, '#333E3A'],
      [8, 13, 9, 1, '#BAC4B6'], [17, 13, 4, 1, '#333E3A'], [21, 13, 3, 1, '#637C59'], [24, 13, 6, 1, '#8B7957'],
      [30, 13, 3, 1, '#637C59'], [33, 13, 2, 1, '#333E3A'], [35, 13, 9, 1, '#BAC4B6'], [44, 13, 1, 1, '#333E3A'],
      [12, 14, 5, 1, '#333E3A'], [17, 14, 1, 1, '#637C59'], [18, 14, 4, 1, '#344B78'], [22, 14, 6, 1, '#8B7957'],
      [28, 14, 3, 1, '#637C59'], [31, 14, 2, 1, '#333E3A'], [33, 14, 1, 1, '#BAC4B6'], [34, 14, 5, 1, '#333E3A'],
      [12, 15, 2, 1, '#333E3A'], [14, 15, 1, 1, '#637C59'], [15, 15, 2, 1, '#8B7957'], [17, 15, 2, 1, '#344B78'],
      [19, 15, 2, 1, '#F0E8D5'], [21, 15, 2, 1, '#344B78'], [23, 15, 3, 1, '#8B7957'], [26, 15, 3, 1, '#637C59'],
      [29, 15, 2, 1, '#333E3A'], [10, 16, 2, 1, '#333E3A'], [12, 16, 2, 1, '#637C59'], [14, 16, 3, 1, '#8B7957'],
      [17, 16, 1, 1, '#344B78'], [18, 16, 1, 1, '#F0E8D5'], [19, 16, 1, 1, '#BA4A45'], [20, 16, 2, 1, '#F0E8D5'],
      [22, 16, 1, 1, '#344B78'], [23, 16, 2, 1, '#8B7957'], [25, 16, 1, 1, '#637C59'], [26, 16, 3, 1, '#333E3A'],
      [9, 17, 1, 2, '#333E3A'], [10, 17, 3, 1, '#637C59'], [13, 17, 4, 1, '#8B7957'], [17, 17, 2, 1, '#344B78'],
      [19, 17, 2, 1, '#F0E8D5'], [21, 17, 2, 1, '#344B78'], [23, 17, 1, 1, '#637C59'], [24, 17, 2, 1, '#333E3A'],
      [10, 18, 2, 1, '#637C59'], [12, 18, 5, 1, '#8B7957'], [17, 18, 1, 1, '#637C59'], [18, 18, 4, 1, '#344B78'],
      [22, 18, 2, 1, '#333E3A'], [10, 19, 4, 1, '#333E3A'], [14, 19, 5, 1, '#637C59'], [19, 19, 2, 1, '#333E3A'],
      [14, 20, 5, 1, '#333E3A'],
    ],
  },
  'p51-mustang': {
    w:48, h:22, isJet:false, propellerAt:{x:47,y:10}, bannerAt:null, speedMin:2.8, speedMax:3.4,
    name:"North American P-51 Mustang", description:"American WWII fighter in a silver finish with a red nose.", category:"propeller_fighter", era:"WWII",
    rects:[
      [6, 1, 2, 1, '#43505E'], [4, 2, 2, 1, '#43505E'], [6, 2, 2, 1, '#AFC0C9'], [8, 2, 1, 1, '#43505E'],
      [4, 3, 1, 3, '#43505E'], [5, 3, 1, 1, '#B43F3D'], [6, 3, 3, 1, '#AFC0C9'], [9, 3, 1, 1, '#43505E'],
      [26, 3, 6, 1, '#43505E'], [5, 4, 1, 1, '#AFC0C9'], [6, 4, 2, 1, '#B43F3D'], [8, 4, 2, 1, '#AFC0C9'],
      [10, 4, 1, 2, '#43505E'], [26, 4, 7, 1, '#43505E'], [5, 5, 5, 1, '#AFC0C9'], [25, 5, 2, 2, '#43505E'],
      [27, 5, 5, 1, '#B6D8DF'], [32, 5, 3, 1, '#43505E'], [3, 6, 1, 4, '#43505E'], [4, 6, 7, 1, '#AFC0C9'],
      [11, 6, 1, 1, '#43505E'], [27, 6, 7, 1, '#45667D'], [34, 6, 2, 1, '#43505E'], [4, 7, 8, 1, '#AFC0C9'],
      [12, 7, 4, 1, '#43505E'], [22, 7, 4, 1, '#43505E'], [26, 7, 8, 1, '#45667D'], [34, 7, 1, 1, '#43505E'],
      [35, 7, 1, 1, '#AFC0C9'], [36, 7, 1, 1, '#43505E'], [4, 8, 12, 1, '#AFC0C9'], [16, 8, 6, 1, '#43505E'],
      [22, 8, 4, 1, '#AFC0C9'], [26, 8, 9, 1, '#43505E'], [35, 8, 4, 1, '#ECF0E9'], [39, 8, 5, 1, '#43505E'],
      [4, 9, 1, 1, '#AFC0C9'], [5, 9, 7, 1, '#43505E'], [12, 9, 1, 1, '#AFC0C9'], [13, 9, 17, 1, '#ECF0E9'],
      [30, 9, 9, 1, '#AFC0C9'], [39, 9, 3, 1, '#ECF0E9'], [42, 9, 1, 4, '#43505E'], [43, 9, 1, 1, '#B43F3D'],
      [44, 9, 1, 1, '#E47761'], [45, 9, 1, 1, '#43505E'], [0, 10, 5, 2, '#43505E'], [5, 10, 7, 2, '#AFC0C9'],
      [12, 10, 2, 1, '#43505E'], [14, 10, 28, 1, '#AFC0C9'], [43, 10, 2, 1, '#B43F3D'], [45, 10, 2, 1, '#E47761'],
      [12, 11, 4, 1, '#43505E'], [16, 11, 1, 1, '#7C92A1'], [17, 11, 11, 1, '#AFC0C9'], [28, 11, 6, 1, '#43505E'],
      [34, 11, 8, 1, '#AFC0C9'], [43, 11, 4, 1, '#B43F3D'], [47, 11, 1, 1, '#43505E'], [0, 12, 12, 1, '#43505E'],
      [12, 12, 10, 1, '#7C92A1'], [22, 12, 6, 1, '#43505E'], [28, 12, 6, 1, '#AFC0C9'], [34, 12, 4, 1, '#43505E'],
      [38, 12, 4, 1, '#7C92A1'], [43, 12, 3, 1, '#B43F3D'], [46, 12, 2, 1, '#43505E'], [5, 13, 3, 1, '#43505E'],
      [8, 13, 10, 1, '#7C92A1'], [18, 13, 4, 1, '#43505E'], [22, 13, 12, 1, '#AFC0C9'], [34, 13, 2, 1, '#43505E'],
      [36, 13, 6, 1, '#7C92A1'], [42, 13, 4, 1, '#43505E'], [14, 14, 4, 1, '#43505E'], [18, 14, 2, 1, '#AFC0C9'],
      [20, 14, 1, 1, '#ECF0E9'], [21, 14, 2, 1, '#324D73'], [23, 14, 2, 1, '#ECF0E9'], [25, 14, 7, 1, '#AFC0C9'],
      [32, 14, 2, 1, '#43505E'], [34, 14, 1, 1, '#7C92A1'], [35, 14, 5, 1, '#43505E'], [13, 15, 2, 1, '#43505E'],
      [15, 15, 3, 1, '#B43F3D'], [18, 15, 1, 1, '#ECF0E9'], [19, 15, 1, 2, '#F0EEE0'], [20, 15, 1, 1, '#324D73'],
      [21, 15, 1, 1, '#F0EEE0'], [22, 15, 2, 1, '#324D73'], [24, 15, 1, 2, '#F0EEE0'], [25, 15, 5, 1, '#AFC0C9'],
      [30, 15, 2, 1, '#43505E'], [32, 15, 2, 1, '#7C92A1'], [34, 15, 1, 1, '#43505E'], [11, 16, 2, 1, '#43505E'],
      [13, 16, 4, 1, '#B43F3D'], [17, 16, 2, 1, '#ECF0E9'], [20, 16, 4, 1, '#324D73'], [25, 16, 2, 1, '#AFC0C9'],
      [27, 16, 3, 1, '#43505E'], [30, 16, 3, 1, '#7C92A1'], [33, 16, 1, 1, '#43505E'], [10, 17, 6, 1, '#B43F3D'],
      [16, 17, 5, 1, '#ECF0E9'], [21, 17, 2, 1, '#324D73'], [23, 17, 1, 1, '#AFC0C9'], [24, 17, 3, 1, '#43505E'],
      [27, 17, 5, 1, '#7C92A1'], [10, 18, 5, 1, '#B43F3D'], [15, 18, 4, 1, '#ECF0E9'], [19, 18, 1, 1, '#AFC0C9'],
      [20, 18, 4, 1, '#43505E'], [9, 19, 1, 1, '#43505E'], [10, 19, 4, 1, '#B43F3D'], [14, 19, 4, 1, '#ECF0E9'],
      [18, 19, 2, 1, '#43505E'], [13, 20, 4, 1, '#43505E'],
    ],
  },
  'f4u-corsair': {
    w:48, h:21, isJet:false, propellerAt:{x:47,y:9}, bannerAt:null, speedMin:2.6, speedMax:3.2,
    name:"Vought F4U Corsair", description:"WWII naval fighter with a dark blue finish and distinctive gull wing.", category:"propeller_fighter", era:"WWII",
    rects:[
      [5, 1, 6, 1, '#23334D'], [5, 2, 1, 3, '#23334D'], [6, 2, 1, 1, '#3A5780'], [7, 2, 1, 1, '#6689AD'],
      [8, 2, 3, 1, '#3A5780'], [11, 2, 1, 2, '#23334D'], [6, 3, 2, 1, '#3A5780'], [8, 3, 2, 1, '#6689AD'],
      [10, 3, 1, 1, '#3A5780'], [26, 3, 5, 1, '#23334D'], [6, 4, 4, 1, '#3A5780'], [10, 4, 1, 1, '#6689AD'],
      [11, 4, 1, 1, '#3A5780'], [12, 4, 1, 1, '#23334D'], [25, 4, 2, 2, '#23334D'], [27, 4, 4, 1, '#9FC2CF'],
      [31, 4, 1, 1, '#23334D'], [4, 5, 1, 3, '#23334D'], [5, 5, 8, 2, '#3A5780'], [13, 5, 1, 2, '#23334D'],
      [27, 5, 5, 1, '#244D67'], [32, 5, 2, 1, '#23334D'], [37, 5, 5, 1, '#23334D'], [24, 6, 2, 1, '#23334D'],
      [26, 6, 7, 1, '#244D67'], [33, 6, 4, 1, '#23334D'], [37, 6, 1, 1, '#3A5780'], [38, 6, 7, 1, '#23334D'],
      [5, 7, 9, 1, '#3A5780'], [14, 7, 10, 1, '#23334D'], [24, 7, 1, 1, '#3A5780'], [25, 7, 1, 1, '#23334D'],
      [26, 7, 4, 1, '#244D67'], [30, 7, 4, 1, '#23334D'], [34, 7, 4, 1, '#3A5780'], [38, 7, 1, 3, '#23334D'],
      [39, 7, 1, 1, '#3A5780'], [40, 7, 2, 1, '#6689AD'], [42, 7, 3, 1, '#3A5780'], [45, 7, 2, 1, '#23334D'],
      [3, 8, 2, 1, '#23334D'], [5, 8, 1, 1, '#3A5780'], [6, 8, 7, 1, '#23334D'], [13, 8, 13, 1, '#3A5780'],
      [26, 8, 4, 1, '#23334D'], [30, 8, 8, 1, '#3A5780'], [39, 8, 3, 1, '#3A5780'], [42, 8, 3, 1, '#6689AD'],
      [45, 8, 2, 1, '#3A5780'], [47, 8, 1, 1, '#23334D'], [0, 9, 6, 1, '#23334D'], [6, 9, 7, 1, '#3A5780'],
      [13, 9, 3, 1, '#23334D'], [16, 9, 15, 1, '#3A5780'], [31, 9, 4, 1, '#23334D'], [35, 9, 3, 1, '#3A5780'],
      [39, 9, 8, 1, '#3A5780'], [0, 10, 5, 1, '#23334D'], [5, 10, 6, 1, '#3A5780'], [11, 10, 3, 1, '#23334D'],
      [14, 10, 3, 1, '#3A5780'], [17, 10, 1, 1, '#294263'], [18, 10, 11, 1, '#3A5780'], [29, 10, 2, 1, '#23334D'],
      [31, 10, 4, 1, '#3A5780'], [35, 10, 5, 1, '#23334D'], [40, 10, 7, 2, '#3A5780'], [47, 10, 1, 2, '#23334D'],
      [0, 11, 3, 1, '#23334D'], [3, 11, 2, 1, '#294263'], [5, 11, 6, 1, '#23334D'], [11, 11, 16, 1, '#294263'],
      [27, 11, 2, 1, '#23334D'], [29, 11, 4, 1, '#3A5780'], [33, 11, 1, 1, '#6689AD'], [34, 11, 2, 1, '#3A5780'],
      [36, 11, 2, 1, '#23334D'], [38, 11, 1, 1, '#294263'], [39, 11, 1, 2, '#23334D'], [6, 12, 4, 1, '#23334D'],
      [10, 12, 16, 1, '#294263'], [26, 12, 1, 1, '#23334D'], [27, 12, 4, 1, '#3A5780'], [31, 12, 2, 1, '#6689AD'],
      [33, 12, 2, 1, '#3A5780'], [35, 12, 1, 1, '#23334D'], [36, 12, 3, 1, '#294263'], [40, 12, 5, 1, '#3A5780'],
      [45, 12, 2, 1, '#23334D'], [15, 13, 7, 1, '#23334D'], [22, 13, 3, 1, '#294263'], [25, 13, 1, 1, '#23334D'],
      [26, 13, 4, 1, '#3A5780'], [30, 13, 1, 1, '#6689AD'], [31, 13, 2, 1, '#3A5780'], [33, 13, 2, 1, '#23334D'],
      [35, 13, 4, 1, '#294263'], [39, 13, 6, 1, '#23334D'], [14, 14, 4, 1, '#23334D'], [18, 14, 2, 1, '#3A5780'],
      [20, 14, 2, 1, '#223A62'], [22, 14, 3, 1, '#23334D'], [25, 14, 4, 1, '#3A5780'], [29, 14, 1, 1, '#6689AD'],
      [30, 14, 2, 1, '#3A5780'], [32, 14, 1, 1, '#23334D'], [33, 14, 7, 1, '#294263'], [40, 14, 2, 1, '#23334D'],
      [12, 15, 2, 1, '#23334D'], [14, 15, 3, 1, '#6689AD'], [17, 15, 2, 2, '#F0EBDB'], [19, 15, 1, 1, '#223A62'],
      [20, 15, 1, 1, '#F0EBDB'], [21, 15, 2, 1, '#223A62'], [23, 15, 2, 2, '#F0EBDB'], [25, 15, 2, 1, '#3A5780'],
      [27, 15, 2, 1, '#6689AD'], [29, 15, 1, 1, '#3A5780'], [30, 15, 2, 1, '#23334D'], [12, 16, 1, 1, '#23334D'],
      [13, 16, 4, 1, '#3A5780'], [19, 16, 4, 1, '#223A62'], [25, 16, 1, 1, '#3A5780'], [26, 16, 1, 1, '#6689AD'],
      [27, 16, 2, 1, '#3A5780'], [29, 16, 1, 1, '#23334D'], [13, 17, 2, 1, '#23334D'], [15, 17, 5, 1, '#3A5780'],
      [20, 17, 2, 1, '#223A62'], [22, 17, 1, 1, '#3A5780'], [23, 17, 3, 1, '#6689AD'], [26, 17, 2, 1, '#3A5780'],
      [28, 17, 1, 1, '#23334D'], [15, 18, 4, 1, '#23334D'], [19, 18, 7, 1, '#3A5780'], [26, 18, 2, 1, '#23334D'],
      [19, 19, 7, 1, '#23334D'],
    ],
  },
  'f86-sabre': {
    w:48, h:23, isJet:true, propellerAt:null, bannerAt:null, speedMin:3.8, speedMax:4.5,
    name:"North American F-86 Sabre", description:"Early swept-wing jet fighter in a silver-and-yellow livery.", category:"jet_fighter", era:"Cold War",
    rects:[
      [7, 1, 5, 1, '#444951'], [7, 2, 4, 1, '#E4B841'], [11, 2, 1, 1, '#B7C0C7'], [12, 2, 1, 2, '#444951'],
      [6, 3, 1, 4, '#444951'], [7, 3, 5, 1, '#E4B841'], [7, 4, 1, 3, '#B7C0C7'], [8, 4, 4, 1, '#E4B841'],
      [12, 4, 1, 1, '#B7C0C7'], [13, 4, 1, 1, '#444951'], [34, 4, 5, 1, '#444951'], [8, 5, 5, 1, '#E4B841'],
      [13, 5, 1, 1, '#B7C0C7'], [14, 5, 1, 2, '#444951'], [32, 5, 2, 1, '#444951'], [34, 5, 1, 1, '#B7C0C7'],
      [35, 5, 3, 1, '#B2D0D7'], [38, 5, 1, 1, '#45667F'], [39, 5, 1, 1, '#444951'], [8, 6, 6, 1, '#E4B841'],
      [31, 6, 1, 1, '#444951'], [32, 6, 2, 1, '#B7C0C7'], [34, 6, 1, 2, '#444951'], [35, 6, 4, 1, '#45667F'],
      [39, 6, 2, 1, '#444951'], [5, 7, 1, 1, '#444951'], [6, 7, 9, 1, '#B7C0C7'], [15, 7, 5, 1, '#444951'],
      [28, 7, 3, 1, '#444951'], [31, 7, 3, 1, '#B7C0C7'], [35, 7, 3, 1, '#45667F'], [38, 7, 8, 1, '#444951'],
      [4, 8, 7, 1, '#444951'], [11, 8, 9, 1, '#B7C0C7'], [20, 8, 8, 1, '#444951'], [28, 8, 7, 1, '#B7C0C7'],
      [35, 8, 3, 1, '#444951'], [38, 8, 5, 1, '#B7C0C7'], [43, 8, 1, 4, '#E6EBE8'], [44, 8, 1, 1, '#2C343C'],
      [45, 8, 2, 1, '#444951'], [0, 9, 5, 2, '#444951'], [5, 9, 6, 1, '#B7C0C7'], [11, 9, 2, 1, '#444951'],
      [13, 9, 4, 1, '#B7C0C7'], [17, 9, 13, 1, '#E6EBE8'], [30, 9, 13, 1, '#B7C0C7'], [44, 9, 3, 1, '#2C343C'],
      [47, 9, 1, 4, '#444951'], [5, 10, 7, 1, '#B7C0C7'], [12, 10, 3, 1, '#444951'], [15, 10, 28, 1, '#B7C0C7'],
      [44, 10, 1, 3, '#444951'], [45, 10, 2, 3, '#2C343C'], [0, 11, 2, 1, '#444951'], [2, 11, 3, 1, '#8395A1'],
      [5, 11, 7, 1, '#444951'], [12, 11, 3, 1, '#8395A1'], [15, 11, 11, 1, '#B7C0C7'], [26, 11, 7, 1, '#444951'],
      [33, 11, 10, 1, '#B7C0C7'], [3, 12, 2, 1, '#444951'], [5, 12, 16, 1, '#8395A1'], [21, 12, 5, 1, '#444951'],
      [26, 12, 3, 1, '#B7C0C7'], [29, 12, 2, 1, '#E6EBE8'], [31, 12, 2, 1, '#B7C0C7'], [33, 12, 4, 1, '#444951'],
      [37, 12, 7, 1, '#8395A1'], [9, 13, 2, 1, '#444951'], [11, 13, 8, 1, '#8395A1'], [19, 13, 2, 1, '#444951'],
      [21, 13, 5, 1, '#B7C0C7'], [26, 13, 3, 1, '#E6EBE8'], [29, 13, 3, 1, '#B7C0C7'], [32, 13, 3, 1, '#444951'],
      [35, 13, 4, 1, '#AC8135'], [39, 13, 6, 1, '#8395A1'], [45, 13, 2, 1, '#444951'], [15, 14, 4, 1, '#444951'],
      [19, 14, 4, 1, '#B7C0C7'], [23, 14, 3, 1, '#E6EBE8'], [26, 14, 4, 1, '#B7C0C7'], [30, 14, 1, 1, '#444951'],
      [31, 14, 4, 1, '#AC8135'], [35, 14, 10, 1, '#8395A1'], [14, 15, 2, 1, '#444951'], [16, 15, 5, 1, '#B7C0C7'],
      [21, 15, 2, 1, '#E6EBE8'], [23, 15, 4, 1, '#B7C0C7'], [27, 15, 5, 1, '#444951'], [32, 15, 1, 1, '#8395A1'],
      [33, 15, 6, 1, '#444951'], [12, 16, 2, 1, '#444951'], [14, 16, 3, 1, '#B7C0C7'], [17, 16, 3, 1, '#E4B841'],
      [20, 16, 1, 1, '#E6EBE8'], [21, 16, 3, 1, '#B7C0C7'], [24, 16, 3, 1, '#444951'], [10, 17, 2, 1, '#444951'],
      [12, 17, 2, 1, '#B7C0C7'], [14, 17, 5, 1, '#E4B841'], [19, 17, 3, 1, '#B7C0C7'], [22, 17, 2, 1, '#444951'],
      [9, 18, 1, 1, '#444951'], [10, 18, 3, 1, '#B7C0C7'], [13, 18, 4, 1, '#E4B841'], [17, 18, 3, 1, '#B7C0C7'],
      [20, 18, 2, 1, '#444951'], [8, 19, 1, 1, '#444951'], [9, 19, 3, 1, '#B7C0C7'], [12, 19, 4, 1, '#E4B841'],
      [16, 19, 1, 1, '#B7C0C7'], [17, 19, 3, 1, '#444951'], [7, 20, 4, 1, '#444951'], [11, 20, 4, 1, '#E4B841'],
      [15, 20, 2, 1, '#444951'], [11, 21, 4, 1, '#444951'],
    ],
  },
  'mig15': {
    w:48, h:24, isJet:true, propellerAt:null, bannerAt:null, speedMin:3.8, speedMax:4.5,
    name:"Mikoyan-Gurevich MiG-15", description:"Early swept-wing jet with an elevated tailplane and red markings.", category:"jet_fighter", era:"Cold War",
    rects:[
      [7, 1, 5, 1, '#414B51'], [7, 2, 1, 2, '#414B51'], [8, 2, 4, 1, '#AEBCC2'], [12, 2, 1, 1, '#414B51'],
      [8, 3, 2, 1, '#AEBCC2'], [10, 3, 1, 1, '#B64144'], [11, 3, 2, 1, '#AEBCC2'], [13, 3, 1, 1, '#414B51'],
      [5, 4, 4, 1, '#414B51'], [9, 4, 3, 1, '#B64144'], [12, 4, 2, 1, '#AEBCC2'], [14, 4, 1, 1, '#414B51'],
      [33, 4, 2, 1, '#414B51'], [2, 5, 3, 1, '#414B51'], [5, 5, 5, 1, '#AEBCC2'], [10, 5, 1, 1, '#B64144'],
      [11, 5, 1, 1, '#AEBCC2'], [12, 5, 5, 1, '#414B51'], [31, 5, 2, 1, '#414B51'], [33, 5, 1, 1, '#AEBCC2'],
      [34, 5, 4, 1, '#414B51'], [2, 6, 1, 1, '#414B51'], [3, 6, 11, 1, '#AEBCC2'], [14, 6, 3, 1, '#414B51'],
      [30, 6, 1, 1, '#414B51'], [31, 6, 2, 1, '#AEBCC2'], [33, 6, 1, 1, '#414B51'], [34, 6, 3, 1, '#B8D2D6'],
      [37, 6, 2, 1, '#414B51'], [3, 7, 11, 1, '#414B51'], [14, 7, 3, 1, '#AEBCC2'], [17, 7, 4, 1, '#414B51'],
      [27, 7, 3, 1, '#414B51'], [30, 7, 2, 1, '#AEBCC2'], [32, 7, 1, 2, '#414B51'], [33, 7, 5, 1, '#41647D'],
      [38, 7, 2, 1, '#414B51'], [5, 8, 2, 1, '#414B51'], [7, 8, 14, 1, '#AEBCC2'], [21, 8, 6, 1, '#414B51'],
      [27, 8, 5, 1, '#AEBCC2'], [33, 8, 4, 1, '#41647D'], [37, 8, 9, 1, '#414B51'], [3, 9, 2, 1, '#414B51'],
      [5, 9, 28, 1, '#AEBCC2'], [33, 9, 4, 1, '#414B51'], [37, 9, 6, 1, '#AEBCC2'], [43, 9, 1, 5, '#E5E9E4'],
      [44, 9, 3, 1, '#414B51'], [1, 10, 2, 1, '#414B51'], [3, 10, 40, 1, '#AEBCC2'], [44, 10, 1, 1, '#414B51'],
      [45, 10, 2, 1, '#303640'], [47, 10, 1, 4, '#414B51'], [0, 11, 1, 1, '#414B51'], [1, 11, 25, 1, '#AEBCC2'],
      [26, 11, 4, 1, '#414B51'], [30, 11, 13, 1, '#AEBCC2'], [44, 11, 1, 2, '#AEBCC2'], [45, 11, 1, 3, '#414B51'],
      [46, 11, 1, 3, '#303640'], [0, 12, 2, 1, '#414B51'], [2, 12, 1, 1, '#AEBCC2'], [3, 12, 15, 1, '#7E949F'],
      [18, 12, 4, 1, '#AEBCC2'], [22, 12, 4, 1, '#414B51'], [26, 12, 4, 1, '#AEBCC2'], [30, 12, 4, 1, '#414B51'],
      [34, 12, 9, 1, '#AEBCC2'], [2, 13, 3, 1, '#414B51'], [5, 13, 14, 1, '#7E949F'], [19, 13, 3, 1, '#414B51'],
      [22, 13, 8, 1, '#AEBCC2'], [30, 13, 2, 1, '#E5E9E4'], [32, 13, 2, 1, '#AEBCC2'], [34, 13, 2, 1, '#414B51'],
      [36, 13, 1, 1, '#AEBCC2'], [37, 13, 6, 1, '#7E949F'], [44, 13, 1, 1, '#7E949F'], [6, 14, 1, 1, '#414B51'],
      [7, 14, 10, 1, '#7E949F'], [17, 14, 2, 1, '#414B51'], [19, 14, 7, 1, '#AEBCC2'], [26, 14, 4, 1, '#E5E9E4'],
      [30, 14, 2, 1, '#AEBCC2'], [32, 14, 2, 1, '#414B51'], [34, 14, 10, 1, '#7E949F'], [44, 14, 3, 1, '#414B51'],
      [11, 15, 3, 1, '#414B51'], [14, 15, 1, 1, '#7E949F'], [15, 15, 2, 1, '#414B51'], [17, 15, 6, 1, '#AEBCC2'],
      [23, 15, 3, 1, '#E5E9E4'], [26, 15, 4, 1, '#AEBCC2'], [30, 15, 2, 1, '#414B51'], [32, 15, 12, 1, '#7E949F'],
      [44, 15, 1, 1, '#414B51'], [14, 16, 1, 1, '#414B51'], [15, 16, 6, 1, '#AEBCC2'], [21, 16, 2, 1, '#E5E9E4'],
      [23, 16, 4, 1, '#AEBCC2'], [27, 16, 3, 1, '#414B51'], [30, 16, 10, 1, '#7E949F'], [40, 16, 2, 1, '#414B51'],
      [12, 17, 2, 1, '#414B51'], [14, 17, 4, 1, '#AEBCC2'], [18, 17, 3, 1, '#E5E9E4'], [21, 17, 4, 1, '#AEBCC2'],
      [25, 17, 2, 1, '#414B51'], [28, 17, 7, 1, '#414B51'], [35, 17, 1, 1, '#7E949F'], [36, 17, 2, 1, '#414B51'],
      [11, 18, 1, 1, '#414B51'], [12, 18, 3, 1, '#AEBCC2'], [15, 18, 1, 1, '#B64144'], [16, 18, 2, 1, '#E5E9E4'],
      [18, 18, 4, 1, '#AEBCC2'], [22, 18, 3, 1, '#414B51'], [10, 19, 1, 1, '#414B51'], [11, 19, 3, 1, '#AEBCC2'],
      [14, 19, 3, 1, '#B64144'], [17, 19, 3, 1, '#AEBCC2'], [20, 19, 2, 1, '#414B51'], [9, 20, 1, 1, '#414B51'],
      [10, 20, 2, 1, '#AEBCC2'], [12, 20, 2, 1, '#E5E9E4'], [14, 20, 1, 1, '#AEBCC2'], [15, 20, 1, 1, '#B64144'],
      [16, 20, 1, 1, '#AEBCC2'], [17, 20, 3, 1, '#414B51'], [8, 21, 3, 1, '#414B51'], [11, 21, 4, 1, '#AEBCC2'],
      [15, 21, 2, 1, '#414B51'], [11, 22, 4, 1, '#414B51'],
    ],
  },
  'f4-phantom-ii': {
    w:48, h:24, isJet:true, propellerAt:null, bannerAt:null, speedMin:4.2, speedMax:5.0,
    name:"McDonnell Douglas F-4 Phantom II", description:"Classic twin-engine jet fighter with a two-seat canopy.", category:"jet_fighter", era:"Cold War",
    rects:[
      [6, 1, 5, 1, '#363C40'], [6, 2, 5, 1, '#7A866D'], [11, 2, 1, 1, '#363C40'], [6, 3, 6, 1, '#7A866D'],
      [12, 3, 1, 1, '#363C40'], [5, 4, 1, 4, '#363C40'], [6, 4, 1, 2, '#A2A7A1'], [7, 4, 5, 1, '#7A866D'],
      [12, 4, 1, 1, '#A2A7A1'], [13, 4, 1, 1, '#363C40'], [7, 5, 6, 1, '#7A866D'], [13, 5, 1, 1, '#A2A7A1'],
      [14, 5, 1, 2, '#363C40'], [30, 5, 6, 1, '#363C40'], [6, 6, 2, 2, '#A2A7A1'], [8, 6, 6, 2, '#7A866D'],
      [29, 6, 1, 1, '#363C40'], [30, 6, 3, 1, '#A8B7BB'], [33, 6, 1, 4, '#363C40'], [34, 6, 2, 1, '#A8B7BB'],
      [36, 6, 2, 1, '#363C40'], [14, 7, 1, 1, '#A2A7A1'], [15, 7, 1, 1, '#363C40'], [28, 7, 1, 1, '#363C40'],
      [29, 7, 4, 1, '#3E5868'], [34, 7, 3, 1, '#3E5868'], [37, 7, 3, 1, '#363C40'], [4, 8, 1, 2, '#363C40'],
      [5, 8, 4, 3, '#A2A7A1'], [9, 8, 6, 1, '#7A866D'], [15, 8, 1, 1, '#A2A7A1'], [16, 8, 1, 1, '#363C40'],
      [25, 8, 3, 1, '#363C40'], [28, 8, 5, 2, '#3E5868'], [34, 8, 5, 1, '#3E5868'], [39, 8, 3, 1, '#363C40'],
      [9, 9, 1, 1, '#7A866D'], [10, 9, 6, 1, '#A2A7A1'], [16, 9, 1, 1, '#7A866D'], [17, 9, 8, 1, '#363C40'],
      [25, 9, 1, 1, '#A2A7A1'], [26, 9, 2, 1, '#363C40'], [34, 9, 3, 1, '#3E5868'], [37, 9, 2, 1, '#363C40'],
      [39, 9, 2, 1, '#A2A7A1'], [41, 9, 4, 1, '#363C40'], [3, 10, 2, 1, '#363C40'], [9, 10, 16, 1, '#7A866D'],
      [25, 10, 3, 1, '#A2A7A1'], [28, 10, 9, 1, '#363C40'], [37, 10, 4, 1, '#A2A7A1'], [41, 10, 1, 2, '#363C40'],
      [42, 10, 1, 1, '#30383C'], [43, 10, 4, 1, '#363C40'], [1, 11, 2, 1, '#363C40'], [3, 11, 7, 1, '#A2A7A1'],
      [10, 11, 14, 1, '#7A866D'], [24, 11, 17, 1, '#A2A7A1'], [42, 11, 4, 1, '#30383C'], [46, 11, 2, 1, '#363C40'],
      [0, 12, 1, 2, '#363C40'], [1, 12, 7, 1, '#A2A7A1'], [8, 12, 5, 1, '#363C40'], [13, 12, 10, 1, '#7A866D'],
      [23, 12, 3, 1, '#A2A7A1'], [26, 12, 7, 1, '#363C40'], [33, 12, 7, 1, '#A2A7A1'], [40, 12, 1, 1, '#363C40'],
      [41, 12, 5, 1, '#30383C'], [46, 12, 1, 1, '#363C40'], [1, 13, 1, 1, '#A2A7A1'], [2, 13, 2, 1, '#363C40'],
      [4, 13, 1, 2, '#819294'], [5, 13, 3, 1, '#363C40'], [8, 13, 5, 1, '#666F72'], [13, 13, 1, 1, '#363C40'],
      [14, 13, 7, 1, '#7A866D'], [21, 13, 5, 1, '#363C40'], [26, 13, 7, 1, '#A2A7A1'], [33, 13, 4, 1, '#363C40'],
      [37, 13, 2, 1, '#A2A7A1'], [39, 13, 1, 1, '#666F72'], [40, 13, 6, 1, '#363C40'], [0, 14, 3, 1, '#363C40'],
      [3, 14, 1, 1, '#30383C'], [5, 14, 1, 1, '#30383C'], [6, 14, 1, 1, '#363C40'], [7, 14, 7, 1, '#666F72'],
      [14, 14, 2, 1, '#363C40'], [16, 14, 3, 1, '#666F72'], [19, 14, 2, 1, '#363C40'], [21, 14, 13, 1, '#A2A7A1'],
      [34, 14, 2, 1, '#363C40'], [36, 14, 3, 1, '#666F72'], [39, 14, 3, 1, '#363C40'], [2, 15, 5, 1, '#363C40'],
      [7, 15, 8, 1, '#666F72'], [15, 15, 4, 1, '#363C40'], [19, 15, 2, 1, '#A2A7A1'], [21, 15, 5, 1, '#B5A17F'],
      [26, 15, 6, 1, '#A2A7A1'], [32, 15, 2, 1, '#363C40'], [34, 15, 3, 1, '#666F72'], [37, 15, 1, 1, '#363C40'],
      [2, 16, 1, 1, '#363C40'], [3, 16, 10, 1, '#666F72'], [13, 16, 4, 1, '#363C40'], [17, 16, 2, 1, '#A2A7A1'],
      [19, 16, 6, 1, '#B5A17F'], [25, 16, 5, 1, '#A2A7A1'], [30, 16, 2, 1, '#363C40'], [32, 16, 4, 1, '#666F72'],
      [2, 17, 4, 1, '#363C40'], [6, 17, 5, 1, '#666F72'], [11, 17, 2, 1, '#363C40'], [13, 17, 1, 1, '#666F72'],
      [14, 17, 1, 1, '#363C40'], [15, 17, 1, 1, '#A2A7A1'], [16, 17, 2, 1, '#B5A17F'], [18, 17, 2, 1, '#DFDFD1'],
      [20, 17, 1, 1, '#4F6475'], [21, 17, 2, 1, '#DFDFD1'], [23, 17, 5, 1, '#A2A7A1'], [28, 17, 2, 1, '#363C40'],
      [30, 17, 1, 1, '#666F72'], [31, 17, 2, 1, '#363C40'], [6, 18, 5, 1, '#363C40'], [12, 18, 2, 1, '#363C40'],
      [14, 18, 4, 1, '#B5A17F'], [18, 18, 5, 1, '#DFDFD1'], [23, 18, 3, 1, '#A2A7A1'], [26, 18, 3, 1, '#363C40'],
      [10, 19, 2, 1, '#363C40'], [12, 19, 1, 1, '#A2A7A1'], [13, 19, 8, 1, '#B5A17F'], [21, 19, 1, 1, '#A2A7A1'],
      [22, 19, 4, 1, '#363C40'], [8, 20, 2, 1, '#363C40'], [10, 20, 3, 1, '#A2A7A1'], [13, 20, 4, 1, '#B5A17F'],
      [17, 20, 1, 1, '#A2A7A1'], [18, 20, 4, 1, '#363C40'], [7, 21, 3, 1, '#363C40'], [10, 21, 2, 1, '#A2A7A1'],
      [12, 21, 1, 1, '#B5A17F'], [13, 21, 1, 1, '#A2A7A1'], [14, 21, 4, 1, '#363C40'], [10, 22, 4, 1, '#363C40'],
    ],
  },
  'f16-fighting-falcon': {
    w:48, h:24, isJet:true, propellerAt:null, bannerAt:null, speedMin:4.5, speedMax:5.5,
    name:"General Dynamics F-16 Fighting Falcon", description:"Light modern jet fighter with a bubble canopy and undernose intake.", category:"jet_fighter", era:"Modern",
    rects:[
      [6, 1, 5, 1, '#333E49'], [6, 2, 1, 4, '#333E49'], [7, 2, 1, 1, '#A6AFB9'], [8, 2, 1, 1, '#D1D9DB'],
      [9, 2, 2, 1, '#A6AFB9'], [11, 2, 1, 1, '#333E49'], [7, 3, 2, 1, '#A6AFB9'], [9, 3, 2, 1, '#D1D9DB'],
      [11, 3, 1, 1, '#A6AFB9'], [12, 3, 1, 1, '#333E49'], [7, 4, 6, 2, '#A6AFB9'], [13, 4, 1, 2, '#333E49'],
      [32, 5, 5, 1, '#333E49'], [5, 6, 1, 4, '#333E49'], [6, 6, 8, 1, '#A6AFB9'], [14, 6, 1, 1, '#333E49'],
      [31, 6, 2, 1, '#333E49'], [33, 6, 4, 1, '#B9B5A1'], [37, 6, 1, 1, '#333E49'], [6, 7, 9, 1, '#A6AFB9'],
      [15, 7, 1, 1, '#333E49'], [30, 7, 1, 1, '#333E49'], [31, 7, 1, 1, '#A6AFB9'], [32, 7, 1, 1, '#333E49'],
      [33, 7, 5, 1, '#525664'], [38, 7, 2, 1, '#333E49'], [6, 8, 10, 1, '#A6AFB9'], [16, 8, 3, 1, '#333E49'],
      [29, 8, 1, 1, '#333E49'], [30, 8, 1, 1, '#A6AFB9'], [31, 8, 1, 2, '#333E49'], [32, 8, 7, 1, '#525664'],
      [39, 8, 3, 1, '#333E49'], [6, 9, 2, 1, '#A6AFB9'], [8, 9, 4, 1, '#333E49'], [12, 9, 7, 1, '#A6AFB9'],
      [19, 9, 10, 1, '#333E49'], [29, 9, 2, 1, '#A6AFB9'], [32, 9, 6, 1, '#525664'], [38, 9, 1, 1, '#333E49'],
      [39, 9, 1, 1, '#A6AFB9'], [40, 9, 2, 1, '#BBC4CB'], [42, 9, 2, 1, '#333E49'], [3, 10, 5, 1, '#333E49'],
      [8, 10, 4, 1, '#BBC4CB'], [12, 10, 2, 1, '#333E49'], [14, 10, 18, 1, '#A6AFB9'], [32, 10, 6, 1, '#333E49'],
      [38, 10, 4, 1, '#A6AFB9'], [42, 10, 3, 1, '#BBC4CB'], [45, 10, 1, 1, '#333E49'], [0, 11, 3, 1, '#333E49'],
      [3, 11, 11, 1, '#BBC4CB'], [14, 11, 2, 1, '#333E49'], [16, 11, 10, 1, '#A6AFB9'], [26, 11, 6, 1, '#333E49'],
      [32, 11, 14, 1, '#A6AFB9'], [46, 11, 2, 1, '#333E49'], [0, 12, 1, 2, '#333E49'], [1, 12, 4, 2, '#2D333C'],
      [5, 12, 6, 1, '#BBC4CB'], [11, 12, 3, 1, '#333E49'], [14, 12, 3, 1, '#697B8D'], [17, 12, 5, 1, '#A6AFB9'],
      [22, 12, 4, 1, '#333E49'], [26, 12, 3, 1, '#7E8C9E'], [29, 12, 2, 1, '#D1D9DB'], [31, 12, 1, 1, '#7E8C9E'],
      [32, 12, 4, 1, '#333E49'], [36, 12, 2, 1, '#A6AFB9'], [38, 12, 1, 1, '#697B8D'], [39, 12, 6, 1, '#A6AFB9'],
      [45, 12, 2, 1, '#333E49'], [5, 13, 6, 1, '#333E49'], [11, 13, 8, 1, '#697B8D'], [19, 13, 3, 1, '#333E49'],
      [22, 13, 5, 1, '#7E8C9E'], [27, 13, 2, 1, '#D1D9DB'], [29, 13, 4, 1, '#7E8C9E'], [33, 13, 2, 1, '#333E49'],
      [35, 13, 3, 1, '#697B8D'], [38, 13, 3, 1, '#A6AFB9'], [41, 13, 4, 1, '#333E49'], [3, 14, 2, 1, '#333E49'],
      [5, 14, 12, 1, '#697B8D'], [17, 14, 2, 1, '#333E49'], [19, 14, 5, 1, '#7E8C9E'], [24, 14, 3, 1, '#D1D9DB'],
      [27, 14, 4, 1, '#7E8C9E'], [31, 14, 4, 1, '#333E49'], [35, 14, 2, 1, '#697B8D'], [37, 14, 4, 1, '#333E49'],
      [10, 15, 3, 1, '#333E49'], [13, 15, 2, 1, '#697B8D'], [15, 15, 2, 1, '#333E49'], [17, 15, 5, 1, '#7E8C9E'],
      [22, 15, 2, 1, '#D1D9DB'], [24, 15, 5, 1, '#7E8C9E'], [29, 15, 2, 1, '#333E49'], [31, 15, 2, 1, '#2D333C'],
      [33, 15, 1, 1, '#333E49'], [34, 15, 2, 1, '#697B8D'], [13, 16, 2, 1, '#333E49'], [15, 16, 5, 1, '#7E8C9E'],
      [20, 16, 2, 1, '#D1D9DB'], [22, 16, 5, 1, '#7E8C9E'], [27, 16, 2, 1, '#333E49'], [29, 16, 3, 1, '#2D333C'],
      [32, 16, 1, 1, '#333E49'], [33, 16, 1, 1, '#697B8D'], [34, 16, 1, 1, '#333E49'], [11, 17, 2, 1, '#333E49'],
      [13, 17, 5, 1, '#7E8C9E'], [18, 17, 2, 1, '#D1D9DB'], [20, 17, 5, 1, '#7E8C9E'], [25, 17, 7, 1, '#333E49'],
      [32, 17, 1, 1, '#697B8D'], [10, 18, 1, 1, '#333E49'], [11, 18, 5, 1, '#7E8C9E'], [16, 18, 2, 1, '#D1D9DB'],
      [18, 18, 5, 1, '#7E8C9E'], [23, 18, 2, 1, '#333E49'], [9, 19, 1, 2, '#333E49'], [10, 19, 4, 1, '#7E8C9E'],
      [14, 19, 2, 1, '#D1D9DB'], [16, 19, 5, 1, '#7E8C9E'], [21, 19, 2, 1, '#333E49'], [10, 20, 8, 1, '#7E8C9E'],
      [18, 20, 3, 1, '#333E49'], [8, 21, 4, 1, '#333E49'], [12, 21, 4, 1, '#7E8C9E'], [16, 21, 2, 1, '#333E49'],
      [12, 22, 4, 1, '#333E49'],
    ],
  },
  'learjet-35': {
    w:48, h:23, isJet:true, propellerAt:null, bannerAt:null, speedMin:4.0, speedMax:4.6,
    name:"Learjet 35", description:"Classic small business jet with a T-tail and rear-mounted engines.", category:"business_jet", era:"Modern classic",
    rects:[
      [6, 1, 6, 1, '#3E4854'], [3, 2, 3, 1, '#3E4854'], [6, 2, 6, 1, '#F3F0E4'], [12, 2, 4, 1, '#3E4854'],
      [4, 3, 4, 1, '#3E4854'], [8, 3, 3, 1, '#285A8B'], [11, 3, 4, 1, '#3E4854'], [7, 4, 1, 3, '#3E4854'],
      [8, 4, 4, 2, '#285A8B'], [12, 4, 1, 1, '#3E4854'], [12, 5, 1, 1, '#F3F0E4'], [13, 5, 1, 2, '#3E4854'],
      [8, 6, 1, 1, '#F3F0E4'], [9, 6, 4, 1, '#285A8B'], [6, 7, 1, 1, '#3E4854'], [7, 7, 2, 2, '#F3F0E4'],
      [9, 7, 3, 1, '#285A8B'], [12, 7, 2, 1, '#3E4854'], [14, 7, 4, 1, '#5790B8'], [18, 7, 22, 1, '#3E4854'],
      [5, 8, 2, 1, '#3E4854'], [9, 8, 1, 1, '#285A8B'], [10, 8, 2, 1, '#3E4854'], [12, 8, 7, 1, '#FFFCF2'],
      [19, 8, 1, 1, '#C2CCD0'], [20, 8, 1, 1, '#3E4854'], [21, 8, 18, 1, '#F3F0E4'], [39, 8, 5, 1, '#3E4854'],
      [3, 9, 2, 1, '#3E4854'], [5, 9, 4, 1, '#F3F0E4'], [9, 9, 1, 3, '#3E4854'], [10, 9, 11, 1, '#C2CCD0'],
      [21, 9, 1, 2, '#3E4854'], [22, 9, 1, 1, '#3E617B'], [23, 9, 2, 1, '#F3F0E4'], [25, 9, 1, 1, '#3E617B'],
      [26, 9, 2, 1, '#F3F0E4'], [28, 9, 1, 1, '#3E617B'], [29, 9, 2, 1, '#F3F0E4'], [31, 9, 1, 1, '#3E617B'],
      [32, 9, 2, 1, '#F3F0E4'], [34, 9, 1, 1, '#3E617B'], [35, 9, 2, 1, '#F3F0E4'], [37, 9, 1, 1, '#3E617B'],
      [38, 9, 1, 1, '#F3F0E4'], [39, 9, 1, 1, '#3E4854'], [40, 9, 3, 1, '#3E617B'], [43, 9, 3, 1, '#3E4854'],
      [1, 10, 2, 1, '#3E4854'], [3, 10, 6, 1, '#F3F0E4'], [10, 10, 1, 2, '#2D3542'], [11, 10, 10, 1, '#C2CCD0'],
      [22, 10, 17, 1, '#F3F0E4'], [39, 10, 5, 1, '#3E4854'], [44, 10, 1, 1, '#285A8B'], [45, 10, 1, 2, '#F3F0E4'],
      [46, 10, 2, 1, '#3E4854'], [0, 11, 1, 1, '#3E4854'], [1, 11, 8, 1, '#F3F0E4'], [11, 11, 9, 1, '#C2CCD0'],
      [20, 11, 1, 1, '#3E4854'], [21, 11, 5, 1, '#285A8B'], [26, 11, 6, 1, '#3E4854'], [32, 11, 10, 1, '#285A8B'],
      [42, 11, 2, 1, '#F3F0E4'], [44, 11, 1, 1, '#C2CCD0'], [46, 11, 1, 1, '#3E4854'], [0, 12, 3, 1, '#3E4854'],
      [3, 12, 6, 1, '#C2CCD0'], [9, 12, 2, 1, '#3E4854'], [11, 12, 6, 1, '#C2CCD0'], [17, 12, 9, 1, '#3E4854'],
      [26, 12, 3, 1, '#F3F0E4'], [29, 12, 2, 1, '#FFFCF2'], [31, 12, 1, 1, '#F3F0E4'], [32, 12, 4, 1, '#3E4854'],
      [36, 12, 9, 1, '#C2CCD0'], [45, 12, 1, 1, '#3E4854'], [4, 13, 3, 1, '#3E4854'], [7, 13, 4, 1, '#C2CCD0'],
      [11, 13, 6, 1, '#3E4854'], [17, 13, 2, 1, '#C2CCD0'], [19, 13, 2, 1, '#3E4854'], [21, 13, 5, 1, '#F3F0E4'],
      [26, 13, 3, 1, '#FFFCF2'], [29, 13, 3, 1, '#F3F0E4'], [32, 13, 2, 1, '#3E4854'], [34, 13, 9, 1, '#C2CCD0'],
      [43, 13, 1, 1, '#3E4854'], [13, 14, 6, 1, '#3E4854'], [19, 14, 4, 1, '#F3F0E4'], [23, 14, 3, 1, '#FFFCF2'],
      [26, 14, 4, 1, '#F3F0E4'], [30, 14, 2, 1, '#3E4854'], [32, 14, 9, 1, '#C2CCD0'], [41, 14, 1, 1, '#3E4854'],
      [15, 15, 2, 1, '#3E4854'], [17, 15, 4, 1, '#F3F0E4'], [21, 15, 2, 1, '#FFFCF2'], [23, 15, 5, 1, '#F3F0E4'],
      [28, 15, 2, 1, '#3E4854'], [13, 16, 2, 1, '#3E4854'], [15, 16, 3, 1, '#F3F0E4'], [18, 16, 3, 1, '#FFFCF2'],
      [21, 16, 5, 1, '#F3F0E4'], [26, 16, 2, 1, '#3E4854'], [12, 17, 1, 1, '#3E4854'], [13, 17, 3, 1, '#F3F0E4'],
      [16, 17, 2, 1, '#FFFCF2'], [18, 17, 5, 1, '#F3F0E4'], [23, 17, 3, 1, '#3E4854'], [11, 18, 1, 1, '#3E4854'],
      [12, 18, 2, 1, '#F3F0E4'], [14, 18, 2, 1, '#FFFCF2'], [16, 18, 4, 1, '#F3F0E4'], [20, 18, 3, 1, '#3E4854'],
      [10, 19, 1, 1, '#3E4854'], [11, 19, 7, 1, '#F3F0E4'], [18, 19, 2, 1, '#3E4854'], [9, 20, 3, 1, '#3E4854'],
      [12, 20, 3, 1, '#F3F0E4'], [15, 20, 3, 1, '#3E4854'], [12, 21, 3, 1, '#3E4854'],
    ],
  },
  'boeing-737': {
    w:48, h:24, isJet:true, propellerAt:null, bannerAt:null, speedMin:4.0, speedMax:4.6,
    name:"Boeing 737", description:"Short-haul passenger jet with a white-and-teal airline-style livery.", category:"airliner", era:"Modern classic",
    rects:[
      [6, 1, 5, 1, '#414E58'], [6, 2, 4, 1, '#218B91'], [10, 2, 1, 1, '#F0EFE7'], [11, 2, 1, 1, '#414E58'],
      [6, 3, 1, 1, '#218B91'], [7, 3, 2, 1, '#75B6B3'], [9, 3, 2, 1, '#218B91'], [11, 3, 1, 1, '#F0EFE7'],
      [12, 3, 1, 1, '#414E58'], [5, 4, 1, 4, '#414E58'], [6, 4, 3, 1, '#218B91'], [9, 4, 2, 1, '#75B6B3'],
      [11, 4, 1, 1, '#218B91'], [12, 4, 1, 1, '#F0EFE7'], [13, 4, 1, 2, '#414E58'], [6, 5, 7, 1, '#218B91'],
      [6, 6, 8, 1, '#218B91'], [14, 6, 1, 1, '#414E58'], [6, 7, 9, 1, '#218B91'], [15, 7, 24, 1, '#414E58'],
      [4, 8, 1, 1, '#414E58'], [5, 8, 1, 1, '#F0EFE7'], [6, 8, 6, 1, '#218B91'], [12, 8, 27, 1, '#F0EFE7'],
      [39, 8, 4, 1, '#414E58'], [3, 9, 8, 1, '#414E58'], [11, 9, 30, 1, '#F0EFE7'], [41, 9, 4, 1, '#414E58'],
      [0, 10, 5, 1, '#414E58'], [5, 10, 6, 1, '#F0EFE7'], [11, 10, 2, 1, '#414E58'], [13, 10, 1, 1, '#F0EFE7'],
      [14, 10, 1, 1, '#456779'], [15, 10, 1, 1, '#F0EFE7'], [16, 10, 1, 1, '#456779'], [17, 10, 1, 1, '#F0EFE7'],
      [18, 10, 1, 1, '#456779'], [19, 10, 1, 1, '#F0EFE7'], [20, 10, 1, 1, '#456779'], [21, 10, 1, 1, '#F0EFE7'],
      [22, 10, 1, 1, '#456779'], [23, 10, 1, 1, '#F0EFE7'], [24, 10, 1, 1, '#456779'], [25, 10, 1, 1, '#F0EFE7'],
      [26, 10, 1, 1, '#456779'], [27, 10, 1, 1, '#F0EFE7'], [28, 10, 1, 1, '#456779'], [29, 10, 1, 1, '#F0EFE7'],
      [30, 10, 1, 1, '#456779'], [31, 10, 1, 1, '#F0EFE7'], [32, 10, 1, 1, '#456779'], [33, 10, 1, 1, '#F0EFE7'],
      [34, 10, 1, 1, '#456779'], [35, 10, 1, 1, '#F0EFE7'], [36, 10, 1, 1, '#456779'], [37, 10, 1, 1, '#F0EFE7'],
      [38, 10, 1, 1, '#456779'], [39, 10, 1, 1, '#F0EFE7'], [40, 10, 2, 1, '#414E58'], [42, 10, 1, 1, '#456779'],
      [43, 10, 4, 1, '#414E58'], [0, 11, 1, 1, '#414E58'], [1, 11, 12, 1, '#F0EFE7'], [13, 11, 2, 1, '#414E58'],
      [15, 11, 27, 1, '#F0EFE7'], [42, 11, 4, 1, '#414E58'], [46, 11, 1, 2, '#F0EFE7'], [47, 11, 1, 2, '#414E58'],
      [0, 12, 13, 1, '#414E58'], [13, 12, 29, 1, '#F0EFE7'], [42, 12, 3, 1, '#218B91'], [45, 12, 1, 1, '#BCC7CA'],
      [0, 13, 4, 1, '#414E58'], [4, 13, 1, 1, '#F0EFE7'], [5, 13, 4, 1, '#BCC7CA'], [9, 13, 3, 1, '#F0EFE7'],
      [12, 13, 13, 1, '#218B91'], [25, 13, 7, 1, '#414E58'], [32, 13, 10, 1, '#218B91'], [42, 13, 1, 1, '#F0EFE7'],
      [43, 13, 3, 1, '#BCC7CA'], [46, 13, 1, 1, '#414E58'], [4, 14, 2, 1, '#414E58'], [6, 14, 14, 1, '#BCC7CA'],
      [20, 14, 5, 1, '#414E58'], [25, 14, 4, 1, '#F0EFE7'], [29, 14, 2, 1, '#FFFDF1'], [31, 14, 1, 1, '#F0EFE7'],
      [32, 14, 4, 1, '#414E58'], [36, 14, 10, 1, '#BCC7CA'], [9, 15, 1, 1, '#414E58'], [10, 15, 8, 1, '#BCC7CA'],
      [18, 15, 2, 1, '#414E58'], [20, 15, 5, 1, '#F0EFE7'], [25, 15, 4, 1, '#FFFDF1'], [29, 15, 4, 1, '#F0EFE7'],
      [33, 15, 2, 1, '#414E58'], [35, 15, 9, 1, '#BCC7CA'], [44, 15, 1, 1, '#414E58'], [13, 16, 1, 1, '#414E58'],
      [14, 16, 2, 1, '#BCC7CA'], [16, 16, 2, 1, '#414E58'], [18, 16, 4, 1, '#F0EFE7'], [22, 16, 3, 1, '#FFFDF1'],
      [25, 16, 2, 1, '#F0EFE7'], [27, 16, 7, 1, '#414E58'], [34, 16, 8, 1, '#BCC7CA'], [42, 16, 1, 1, '#414E58'],
      [14, 17, 2, 1, '#414E58'], [16, 17, 4, 1, '#F0EFE7'], [20, 17, 2, 1, '#FFFDF1'], [22, 17, 3, 1, '#F0EFE7'],
      [25, 17, 2, 1, '#414E58'], [27, 17, 7, 1, '#FFFDF1'], [34, 17, 2, 1, '#414E58'], [12, 18, 2, 1, '#414E58'],
      [14, 18, 3, 1, '#F0EFE7'], [17, 18, 3, 1, '#FFFDF1'], [20, 18, 4, 1, '#F0EFE7'], [24, 18, 1, 1, '#414E58'],
      [25, 18, 1, 3, '#218B91'], [26, 18, 9, 3, '#BCC7CA'], [35, 18, 1, 3, '#303942'], [36, 18, 1, 3, '#414E58'],
      [11, 19, 1, 1, '#414E58'], [12, 19, 3, 1, '#F0EFE7'], [15, 19, 2, 1, '#FFFDF1'], [17, 19, 6, 1, '#F0EFE7'],
      [23, 19, 2, 1, '#414E58'], [10, 20, 1, 1, '#414E58'], [11, 20, 2, 1, '#F0EFE7'], [13, 20, 2, 1, '#FFFDF1'],
      [15, 20, 5, 1, '#F0EFE7'], [20, 20, 3, 1, '#414E58'], [24, 20, 1, 1, '#414E58'], [9, 21, 4, 1, '#414E58'],
      [13, 21, 4, 1, '#F0EFE7'], [17, 21, 3, 1, '#414E58'], [25, 21, 1, 1, '#414E58'], [26, 21, 8, 1, '#BCC7CA'],
      [34, 21, 2, 1, '#414E58'], [13, 22, 4, 1, '#414E58'], [26, 22, 8, 1, '#414E58'],
    ],
  },
  'a10-thunderbolt-ii': {
    w:48, h:23, isJet:true, propellerAt:null, bannerAt:null, speedMin:3.0, speedMax:3.6,
    name:"Fairchild Republic A-10 Thunderbolt II", description:"Distinctive American close-support jet with straight wings, twin high-mounted engines and twin tail fins.", category:"attack_jet", era:"Modern",
    rects:[
      [4, 1, 4, 1, '#3D4548'], [3, 2, 3, 1, '#3D4548'], [6, 2, 2, 1, '#6E787C'], [8, 2, 1, 1, '#3D4548'],
      [15, 2, 9, 1, '#3D4548'], [1, 3, 2, 1, '#3D4548'], [3, 3, 1, 1, '#CDD0C8'], [4, 3, 2, 1, '#A3A7A4'],
      [6, 3, 2, 1, '#3D4548'], [8, 3, 1, 1, '#6E787C'], [9, 3, 11, 1, '#3D4548'], [20, 3, 3, 1, '#CDD0C8'],
      [23, 3, 1, 1, '#6E787C'], [24, 3, 2, 1, '#3D4548'], [1, 4, 1, 6, '#3D4548'], [2, 4, 1, 1, '#CDD0C8'],
      [3, 4, 1, 1, '#A3A7A4'], [4, 4, 2, 1, '#CDD0C8'], [6, 4, 1, 1, '#A3A7A4'], [7, 4, 3, 1, '#3D4548'],
      [10, 4, 10, 1, '#CDD0C8'], [20, 4, 3, 1, '#3D4548'], [23, 4, 3, 1, '#6E787C'], [26, 4, 1, 4, '#3D4548'],
      [34, 4, 5, 1, '#3D4548'], [2, 5, 6, 2, '#A3A7A4'], [8, 5, 1, 2, '#3D4548'], [9, 5, 11, 2, '#A3A7A4'],
      [20, 5, 1, 4, '#8E9B9E'], [21, 5, 2, 4, '#31383B'], [23, 5, 1, 3, '#3D4548'], [24, 5, 2, 3, '#6E787C'],
      [33, 5, 1, 1, '#3D4548'], [34, 5, 1, 1, '#495C6C'], [35, 5, 4, 1, '#B8C8CA'], [39, 5, 1, 1, '#3D4548'],
      [32, 6, 2, 1, '#3D4548'], [34, 6, 6, 1, '#495C6C'], [40, 6, 1, 1, '#3D4548'], [2, 7, 7, 2, '#A3A7A4'],
      [9, 7, 1, 2, '#3D4548'], [10, 7, 10, 2, '#A3A7A4'], [30, 7, 3, 1, '#3D4548'], [33, 7, 8, 1, '#495C6C'],
      [41, 7, 2, 1, '#3D4548'], [23, 8, 7, 1, '#3D4548'], [30, 8, 2, 1, '#A3A7A4'], [32, 8, 1, 1, '#3D4548'],
      [33, 8, 7, 1, '#495C6C'], [40, 8, 1, 1, '#3D4548'], [41, 8, 2, 1, '#A3A7A4'], [43, 8, 3, 1, '#3D4548'],
      [2, 9, 8, 1, '#A3A7A4'], [10, 9, 1, 1, '#3D4548'], [11, 9, 10, 1, '#6E787C'], [21, 9, 3, 1, '#3D4548'],
      [24, 9, 9, 1, '#A3A7A4'], [33, 9, 8, 1, '#3D4548'], [41, 9, 1, 1, '#A3A7A4'], [42, 9, 2, 1, '#CDD0C8'],
      [44, 9, 2, 1, '#A3A7A4'], [46, 9, 1, 1, '#3D4548'], [0, 10, 4, 1, '#3D4548'], [4, 10, 5, 1, '#A3A7A4'],
      [9, 10, 5, 1, '#3D4548'], [14, 10, 8, 1, '#6E787C'], [22, 10, 1, 1, '#3D4548'], [23, 10, 12, 1, '#A3A7A4'],
      [35, 10, 5, 1, '#7F8C88'], [40, 10, 4, 1, '#A3A7A4'], [44, 10, 2, 1, '#CDD0C8'], [46, 10, 1, 1, '#A3A7A4'],
      [47, 10, 1, 3, '#3D4548'], [0, 11, 1, 1, '#3D4548'], [1, 11, 3, 1, '#A3A7A4'], [4, 11, 5, 1, '#3D4548'],
      [9, 11, 3, 1, '#A3A7A4'], [12, 11, 1, 1, '#3D4548'], [13, 11, 8, 1, '#6E787C'], [21, 11, 9, 1, '#3D4548'],
      [30, 11, 16, 1, '#A3A7A4'], [46, 11, 1, 1, '#6E787C'], [0, 12, 5, 1, '#3D4548'], [5, 12, 5, 1, '#A3A7A4'],
      [10, 12, 2, 1, '#3D4548'], [12, 12, 3, 1, '#6E787C'], [15, 12, 3, 1, '#A3A7A4'], [18, 12, 1, 2, '#3D4548'],
      [19, 12, 6, 1, '#A3A7A4'], [25, 12, 2, 1, '#CDD0C8'], [27, 12, 1, 1, '#A3A7A4'], [28, 12, 1, 2, '#3D4548'],
      [29, 12, 11, 1, '#A3A7A4'], [40, 12, 6, 1, '#6E787C'], [46, 12, 1, 1, '#A3A7A4'], [0, 13, 10, 1, '#3D4548'],
      [10, 13, 8, 1, '#6E787C'], [19, 13, 3, 1, '#A3A7A4'], [22, 13, 3, 1, '#CDD0C8'], [25, 13, 3, 1, '#A3A7A4'],
      [29, 13, 16, 1, '#6E787C'], [45, 13, 1, 1, '#31383B'], [46, 13, 1, 1, '#3D4548'], [6, 14, 4, 1, '#3D4548'],
      [10, 14, 7, 1, '#6E787C'], [17, 14, 1, 1, '#3D4548'], [18, 14, 2, 1, '#A3A7A4'], [20, 14, 2, 1, '#CDD0C8'],
      [22, 14, 2, 1, '#A3A7A4'], [24, 14, 1, 1, '#6E787C'], [25, 14, 2, 2, '#A3A7A4'], [27, 14, 1, 2, '#3D4548'],
      [28, 14, 12, 1, '#6E787C'], [40, 14, 5, 1, '#3D4548'], [13, 15, 4, 1, '#3D4548'], [17, 15, 1, 1, '#A3A7A4'],
      [18, 15, 2, 1, '#CDD0C8'], [20, 15, 1, 1, '#A3A7A4'], [21, 15, 4, 1, '#6E787C'], [28, 15, 7, 1, '#6E787C'],
      [35, 15, 5, 1, '#3D4548'], [15, 16, 1, 1, '#3D4548'], [16, 16, 1, 1, '#A3A7A4'], [17, 16, 7, 1, '#6E787C'],
      [24, 16, 2, 1, '#A3A7A4'], [26, 16, 2, 1, '#3D4548'], [14, 17, 1, 1, '#3D4548'], [15, 17, 1, 1, '#A3A7A4'],
      [16, 17, 2, 1, '#6E787C'], [18, 17, 2, 1, '#526A7B'], [20, 17, 4, 1, '#6E787C'], [24, 17, 1, 1, '#A3A7A4'],
      [25, 17, 1, 2, '#3D4548'], [13, 18, 1, 1, '#3D4548'], [14, 18, 1, 1, '#A3A7A4'], [15, 18, 1, 1, '#6E787C'],
      [16, 18, 1, 2, '#E5E6DC'], [17, 18, 1, 1, '#526A7B'], [18, 18, 1, 1, '#E5E6DC'], [19, 18, 2, 1, '#526A7B'],
      [21, 18, 1, 2, '#E5E6DC'], [22, 18, 1, 1, '#6E787C'], [23, 18, 2, 1, '#A3A7A4'], [12, 19, 1, 1, '#3D4548'],
      [13, 19, 1, 1, '#A3A7A4'], [14, 19, 2, 1, '#6E787C'], [17, 19, 4, 1, '#526A7B'], [22, 19, 2, 1, '#A3A7A4'],
      [24, 19, 1, 1, '#3D4548'], [13, 20, 1, 1, '#3D4548'], [14, 20, 4, 1, '#6E787C'], [18, 20, 2, 1, '#526A7B'],
      [20, 20, 4, 1, '#3D4548'], [14, 21, 5, 1, '#3D4548'],
    ],
  },
  'fa18-hornet': {
    w:48, h:23, isJet:true, propellerAt:null, bannerAt:null, speedMin:4.5, speedMax:5.5,
    name:"McDonnell Douglas F/A-18 Hornet", description:"Carrier-capable multirole fighter with swept wings, twin engines and canted tail fins.", category:"jet_fighter", era:"Modern",
    rects:[
      [12, 1, 4, 1, '#37434E'], [12, 2, 1, 2, '#37434E'], [13, 2, 3, 1, '#8496A4'], [16, 2, 1, 1, '#37434E'],
      [7, 3, 3, 1, '#37434E'], [13, 3, 4, 1, '#8496A4'], [17, 3, 1, 1, '#37434E'], [5, 4, 2, 1, '#37434E'],
      [7, 4, 1, 2, '#8496A4'], [8, 4, 2, 1, '#A5B3BD'], [10, 4, 3, 1, '#37434E'], [13, 4, 5, 1, '#8496A4'],
      [18, 4, 1, 1, '#37434E'], [5, 5, 1, 6, '#37434E'], [6, 5, 1, 1, '#A5B3BD'], [8, 5, 2, 1, '#D5DEE0'],
      [10, 5, 1, 1, '#8496A4'], [11, 5, 1, 1, '#A5B3BD'], [12, 5, 1, 1, '#37434E'], [13, 5, 1, 1, '#6D8194'],
      [14, 5, 4, 1, '#8496A4'], [18, 5, 1, 1, '#6D8194'], [19, 5, 1, 1, '#37434E'], [6, 6, 2, 3, '#A5B3BD'],
      [8, 6, 2, 1, '#8496A4'], [10, 6, 2, 1, '#D5DEE0'], [12, 6, 1, 1, '#A5B3BD'], [13, 6, 1, 1, '#37434E'],
      [14, 6, 5, 1, '#8496A4'], [19, 6, 1, 1, '#6D8194'], [20, 6, 1, 1, '#37434E'], [32, 6, 4, 1, '#37434E'],
      [8, 7, 5, 1, '#8496A4'], [13, 7, 1, 1, '#A5B3BD'], [14, 7, 2, 1, '#37434E'], [16, 7, 4, 1, '#8496A4'],
      [20, 7, 1, 1, '#6D8194'], [21, 7, 1, 1, '#37434E'], [31, 7, 1, 1, '#37434E'], [32, 7, 1, 1, '#45596E'],
      [33, 7, 3, 1, '#AEC7D1'], [36, 7, 2, 1, '#37434E'], [8, 8, 6, 1, '#8496A4'], [14, 8, 2, 1, '#A5B3BD'],
      [16, 8, 1, 1, '#37434E'], [17, 8, 5, 1, '#6D8194'], [22, 8, 1, 1, '#37434E'], [29, 8, 3, 1, '#37434E'],
      [32, 8, 6, 2, '#45596E'], [38, 8, 1, 1, '#37434E'], [6, 9, 11, 1, '#A5B3BD'], [17, 9, 1, 1, '#37434E'],
      [18, 9, 5, 1, '#6D8194'], [23, 9, 1, 1, '#37434E'], [25, 9, 4, 1, '#37434E'], [29, 9, 1, 1, '#A5B3BD'],
      [30, 9, 2, 1, '#37434E'], [38, 9, 2, 1, '#37434E'], [6, 10, 12, 1, '#A5B3BD'], [18, 10, 7, 1, '#37434E'],
      [25, 10, 7, 1, '#D5DEE0'], [32, 10, 7, 1, '#37434E'], [39, 10, 1, 1, '#A5B3BD'], [40, 10, 2, 1, '#D5DEE0'],
      [3, 11, 9, 1, '#37434E'], [12, 11, 5, 1, '#A5B3BD'], [17, 11, 1, 1, '#37434E'], [18, 11, 3, 1, '#A5B3BD'],
      [21, 11, 4, 1, '#D5DEE0'], [25, 11, 2, 1, '#8496A4'], [27, 11, 3, 1, '#D5DEE0'], [30, 11, 6, 1, '#8496A4'],
      [36, 11, 6, 1, '#A5B3BD'], [42, 11, 3, 1, '#D5DEE0'], [45, 11, 1, 1, '#37434E'], [0, 12, 2, 1, '#37434E'],
      [2, 12, 1, 1, '#91A5B2'], [3, 12, 1, 1, '#37434E'], [4, 12, 2, 1, '#A5B3BD'], [6, 12, 12, 1, '#37434E'],
      [18, 12, 4, 1, '#8496A4'], [22, 12, 4, 1, '#37434E'], [26, 12, 4, 1, '#29343F'], [30, 12, 3, 1, '#8496A4'],
      [33, 12, 11, 1, '#A5B3BD'], [44, 12, 1, 1, '#6D8194'], [45, 12, 1, 1, '#A5B3BD'], [46, 12, 2, 1, '#37434E'],
      [0, 13, 6, 1, '#37434E'], [6, 13, 2, 1, '#A5B3BD'], [8, 13, 4, 1, '#D5DEE0'], [12, 13, 4, 1, '#37434E'],
      [16, 13, 2, 1, '#A5B3BD'], [18, 13, 2, 1, '#8496A4'], [20, 13, 2, 1, '#37434E'], [22, 13, 1, 1, '#A5B3BD'],
      [23, 13, 2, 1, '#D5DEE0'], [25, 13, 3, 1, '#8496A4'], [28, 13, 2, 1, '#37434E'], [30, 13, 8, 1, '#A5B3BD'],
      [38, 13, 8, 1, '#6D8194'], [0, 14, 2, 1, '#37434E'], [2, 14, 1, 1, '#91A5B2'], [3, 14, 1, 1, '#37434E'],
      [4, 14, 4, 1, '#D5DEE0'], [8, 14, 6, 1, '#A5B3BD'], [14, 14, 1, 1, '#37434E'], [15, 14, 3, 1, '#6D8194'],
      [18, 14, 2, 1, '#37434E'], [20, 14, 1, 1, '#A5B3BD'], [21, 14, 2, 1, '#D5DEE0'], [23, 14, 4, 1, '#8496A4'],
      [27, 14, 1, 1, '#A5B3BD'], [28, 14, 1, 1, '#37434E'], [29, 14, 2, 1, '#29343F'], [31, 14, 9, 1, '#6D8194'],
      [40, 14, 2, 1, '#37434E'], [0, 15, 4, 1, '#37434E'], [4, 15, 8, 1, '#A5B3BD'], [12, 15, 2, 1, '#37434E'],
      [14, 15, 2, 1, '#6D8194'], [16, 15, 2, 1, '#37434E'], [18, 15, 1, 1, '#A5B3BD'], [19, 15, 2, 1, '#D5DEE0'],
      [21, 15, 5, 1, '#8496A4'], [26, 15, 1, 1, '#A5B3BD'], [27, 15, 1, 1, '#37434E'], [28, 15, 6, 1, '#6D8194'],
      [34, 15, 3, 1, '#37434E'], [3, 16, 5, 1, '#37434E'], [8, 16, 3, 1, '#A5B3BD'], [11, 16, 1, 1, '#37434E'],
      [12, 16, 3, 1, '#6D8194'], [15, 16, 1, 1, '#37434E'], [16, 16, 1, 1, '#A5B3BD'], [17, 16, 2, 1, '#D5DEE0'],
      [19, 16, 6, 1, '#8496A4'], [25, 16, 1, 1, '#A5B3BD'], [26, 16, 1, 1, '#37434E'], [27, 16, 1, 1, '#6D8194'],
      [28, 16, 3, 1, '#37434E'], [8, 17, 3, 1, '#37434E'], [14, 17, 1, 1, '#37434E'], [15, 17, 2, 1, '#D5DEE0'],
      [17, 17, 1, 1, '#8496A4'], [18, 17, 1, 1, '#465F76'], [19, 17, 5, 1, '#8496A4'], [24, 17, 2, 1, '#37434E'],
      [13, 18, 1, 1, '#37434E'], [14, 18, 1, 1, '#D5DEE0'], [15, 18, 1, 1, '#8496A4'], [16, 18, 1, 2, '#E9E9E4'],
      [17, 18, 1, 1, '#465F76'], [18, 18, 1, 1, '#E9E9E4'], [19, 18, 1, 1, '#465F76'], [20, 18, 1, 2, '#E9E9E4'],
      [21, 18, 2, 1, '#8496A4'], [23, 18, 1, 1, '#37434E'], [12, 19, 1, 2, '#37434E'], [13, 19, 1, 1, '#A5B3BD'],
      [14, 19, 2, 1, '#8496A4'], [17, 19, 3, 1, '#465F76'], [21, 19, 1, 1, '#37434E'], [13, 20, 5, 1, '#8496A4'],
      [18, 20, 1, 1, '#465F76'], [19, 20, 2, 1, '#37434E'], [11, 21, 8, 1, '#37434E'],
    ],
  },
  'saab-35-draken': {
    w:48, h:23, isJet:true, propellerAt:null, bannerAt:null, speedMin:4.2, speedMax:5.0,
    name:"Saab 35 Draken", description:"Swedish Cold War fighter with a distinctive double-delta wing and muted camouflage.", category:"jet_fighter", era:"Cold War",
    rects:[
      [5, 1, 5, 1, '#36433E'], [5, 2, 1, 1, '#485666'], [6, 2, 4, 1, '#A3AD8B'], [10, 2, 2, 1, '#36433E'],
      [5, 3, 5, 1, '#485666'], [10, 3, 2, 1, '#A3AD8B'], [12, 3, 1, 1, '#36433E'], [4, 4, 1, 4, '#36433E'],
      [5, 4, 7, 1, '#485666'], [12, 4, 2, 1, '#A3AD8B'], [14, 4, 1, 1, '#36433E'], [5, 5, 1, 3, '#74836A'],
      [6, 5, 8, 1, '#485666'], [14, 5, 1, 1, '#A3AD8B'], [15, 5, 2, 1, '#36433E'], [33, 5, 4, 1, '#36433E'],
      [6, 6, 9, 1, '#485666'], [15, 6, 2, 1, '#74836A'], [17, 6, 1, 1, '#36433E'], [31, 6, 2, 1, '#36433E'],
      [33, 6, 4, 1, '#A8C3C3'], [37, 6, 1, 1, '#36433E'], [6, 7, 11, 1, '#485666'], [17, 7, 1, 1, '#74836A'],
      [18, 7, 2, 1, '#36433E'], [28, 7, 3, 1, '#36433E'], [31, 7, 1, 1, '#74836A'], [32, 7, 1, 1, '#36433E'],
      [33, 7, 5, 1, '#466A77'], [38, 7, 1, 1, '#36433E'], [3, 8, 1, 2, '#36433E'], [4, 8, 5, 1, '#74836A'],
      [9, 8, 1, 1, '#485666'], [10, 8, 8, 1, '#74836A'], [18, 8, 1, 1, '#485666'], [19, 8, 1, 1, '#74836A'],
      [20, 8, 7, 1, '#36433E'], [27, 8, 4, 1, '#485666'], [31, 8, 1, 1, '#36433E'], [32, 8, 7, 1, '#466A77'],
      [39, 8, 2, 1, '#36433E'], [4, 9, 8, 1, '#74836A'], [12, 9, 10, 1, '#485666'], [22, 9, 8, 1, '#A3AD8B'],
      [30, 9, 2, 1, '#74836A'], [32, 9, 7, 1, '#36433E'], [39, 9, 1, 1, '#74836A'], [40, 9, 2, 1, '#A3AD8B'],
      [42, 9, 2, 1, '#36433E'], [1, 10, 2, 1, '#36433E'], [3, 10, 11, 1, '#74836A'], [14, 10, 8, 1, '#A3AD8B'],
      [22, 10, 6, 1, '#485666'], [28, 10, 1, 1, '#263431'], [29, 10, 1, 1, '#81948B'], [30, 10, 12, 1, '#74836A'],
      [42, 10, 3, 1, '#A3AD8B'], [45, 10, 1, 1, '#36433E'], [0, 11, 2, 1, '#36433E'], [2, 11, 1, 2, '#81948B'],
      [3, 11, 1, 2, '#36433E'], [4, 11, 6, 1, '#74836A'], [10, 11, 4, 1, '#A3AD8B'], [14, 11, 3, 1, '#74836A'],
      [17, 11, 1, 1, '#485666'], [18, 11, 9, 1, '#74836A'], [27, 11, 4, 1, '#263431'], [31, 11, 4, 1, '#526861'],
      [35, 11, 11, 1, '#74836A'], [46, 11, 2, 1, '#36433E'], [0, 12, 1, 1, '#36433E'], [1, 12, 1, 1, '#263431'],
      [4, 12, 7, 1, '#526861'], [11, 12, 11, 1, '#74836A'], [22, 12, 5, 1, '#485666'], [27, 12, 1, 1, '#74836A'],
      [28, 12, 2, 1, '#263431'], [30, 12, 5, 1, '#526861'], [35, 12, 10, 1, '#74836A'], [45, 12, 2, 1, '#36433E'],
      [0, 13, 4, 1, '#36433E'], [4, 13, 5, 1, '#526861'], [9, 13, 7, 1, '#74836A'], [16, 13, 9, 1, '#485666'],
      [25, 13, 1, 1, '#74836A'], [26, 13, 9, 1, '#526861'], [35, 13, 10, 1, '#36433E'], [1, 14, 5, 1, '#526861'],
      [6, 14, 8, 1, '#74836A'], [14, 14, 9, 1, '#485666'], [23, 14, 7, 1, '#526861'], [30, 14, 3, 1, '#36433E'],
      [2, 15, 1, 1, '#36433E'], [3, 15, 1, 1, '#526861'], [4, 15, 8, 1, '#74836A'], [12, 15, 9, 1, '#485666'],
      [21, 15, 4, 1, '#526861'], [25, 15, 2, 1, '#36433E'], [4, 16, 6, 1, '#74836A'], [10, 16, 2, 1, '#485666'],
      [12, 16, 4, 1, '#355D8A'], [16, 16, 3, 1, '#485666'], [19, 16, 4, 1, '#526861'], [23, 16, 1, 1, '#36433E'],
      [4, 17, 3, 1, '#74836A'], [7, 17, 4, 1, '#485666'], [11, 17, 2, 1, '#355D8A'], [13, 17, 1, 1, '#E4BF58'],
      [14, 17, 1, 1, '#355D8A'], [15, 17, 1, 1, '#E4BF58'], [16, 17, 1, 1, '#355D8A'], [17, 17, 1, 1, '#485666'],
      [18, 17, 3, 1, '#526861'], [21, 17, 1, 1, '#36433E'], [3, 18, 1, 2, '#526861'], [4, 18, 1, 1, '#74836A'],
      [5, 18, 6, 1, '#485666'], [11, 18, 6, 1, '#355D8A'], [17, 18, 3, 1, '#526861'], [4, 19, 3, 1, '#74836A'],
      [7, 19, 4, 1, '#485666'], [11, 19, 3, 1, '#355D8A'], [14, 19, 1, 1, '#E4BF58'], [15, 19, 2, 1, '#355D8A'],
      [17, 19, 1, 1, '#526861'], [5, 20, 2, 1, '#526861'], [7, 20, 1, 1, '#74836A'], [8, 20, 1, 1, '#485666'],
      [9, 20, 3, 1, '#526861'], [12, 20, 4, 1, '#355D8A'], [7, 21, 1, 1, '#526861'], [8, 21, 2, 1, '#36433E'],
    ],
  },
};

const ALIEN_SPRITES = {
  'glint-saucer': {
    w:48, h:30, beamAt:{x:23,y:28}, speedMin:1.8, speedMax:2.2,
    name:"Glint Saucer", description:"Polished silver scouting disc with a cyan canopy and an alien pilot.", category:"flying_saucer",
    rects:[
      [19, 1, 10, 1, '#263B4D'], [16, 2, 3, 1, '#263B4D'], [19, 2, 10, 1, '#356D88'], [29, 2, 3, 1, '#263B4D'],
      [14, 3, 2, 1, '#263B4D'], [16, 3, 4, 1, '#356D88'], [20, 3, 8, 1, '#69AFC3'], [28, 3, 4, 1, '#356D88'],
      [32, 3, 2, 1, '#263B4D'], [13, 4, 1, 1, '#263B4D'], [14, 4, 3, 1, '#356D88'], [17, 4, 6, 1, '#69AFC3'],
      [23, 4, 1, 1, '#D0F3E7'], [24, 4, 7, 1, '#69AFC3'], [31, 4, 3, 1, '#356D88'], [34, 4, 1, 1, '#263B4D'],
      [12, 5, 1, 1, '#263B4D'], [13, 5, 2, 1, '#356D88'], [15, 5, 1, 1, '#69AFC3'], [16, 5, 7, 1, '#D0F3E7'],
      [23, 5, 6, 1, '#263B4D'], [29, 5, 4, 1, '#69AFC3'], [33, 5, 2, 1, '#356D88'], [35, 5, 1, 1, '#263B4D'],
      [11, 6, 1, 1, '#263B4D'], [12, 6, 2, 1, '#356D88'], [14, 6, 1, 1, '#69AFC3'], [15, 6, 7, 1, '#D0F3E7'],
      [22, 6, 1, 1, '#263B4D'], [23, 6, 6, 1, '#A5CE72'], [29, 6, 1, 1, '#263B4D'], [30, 6, 4, 1, '#69AFC3'],
      [34, 6, 2, 1, '#356D88'], [36, 6, 1, 1, '#263B4D'], [10, 7, 1, 2, '#263B4D'], [11, 7, 2, 2, '#356D88'],
      [13, 7, 2, 1, '#69AFC3'], [15, 7, 6, 1, '#D0F3E7'], [21, 7, 1, 1, '#263B4D'], [22, 7, 1, 1, '#A5CE72'],
      [23, 7, 1, 1, '#263B4D'], [24, 7, 4, 1, '#A5CE72'], [28, 7, 1, 1, '#263B4D'], [29, 7, 1, 1, '#A5CE72'],
      [30, 7, 1, 1, '#263B4D'], [31, 7, 4, 1, '#69AFC3'], [35, 7, 2, 2, '#356D88'], [37, 7, 1, 2, '#263B4D'],
      [13, 8, 1, 1, '#69AFC3'], [14, 8, 6, 1, '#D0F3E7'], [20, 8, 1, 3, '#263B4D'], [21, 8, 1, 2, '#A5CE72'],
      [22, 8, 1, 1, '#263B4D'], [23, 8, 1, 1, '#D0F3E7'], [24, 8, 1, 1, '#263B4D'], [25, 8, 2, 2, '#A5CE72'],
      [27, 8, 1, 1, '#263B4D'], [28, 8, 1, 1, '#D0F3E7'], [29, 8, 1, 1, '#263B4D'], [30, 8, 1, 2, '#A5CE72'],
      [31, 8, 1, 3, '#263B4D'], [32, 8, 3, 1, '#69AFC3'], [9, 9, 1, 3, '#263B4D'], [10, 9, 2, 3, '#356D88'],
      [12, 9, 1, 1, '#69AFC3'], [13, 9, 6, 1, '#D0F3E7'], [19, 9, 1, 1, '#69AFC3'], [22, 9, 3, 1, '#263B4D'],
      [27, 9, 3, 1, '#263B4D'], [32, 9, 4, 2, '#69AFC3'], [36, 9, 2, 3, '#356D88'], [38, 9, 1, 3, '#263B4D'],
      [12, 10, 5, 1, '#69AFC3'], [17, 10, 1, 1, '#D0F3E7'], [18, 10, 2, 1, '#69AFC3'], [21, 10, 2, 1, '#A5CE72'],
      [23, 10, 1, 1, '#263B4D'], [24, 10, 4, 1, '#A5CE72'], [28, 10, 1, 1, '#263B4D'], [29, 10, 2, 1, '#A5CE72'],
      [12, 11, 24, 1, '#263B4D'], [8, 12, 4, 1, '#263B4D'], [12, 12, 24, 1, '#9FBAC7'], [36, 12, 4, 1, '#263B4D'],
      [5, 13, 3, 1, '#263B4D'], [8, 13, 32, 1, '#9FBAC7'], [40, 13, 3, 1, '#263B4D'], [3, 14, 2, 1, '#263B4D'],
      [5, 14, 5, 1, '#9FBAC7'], [10, 14, 28, 1, '#E0F0E8'], [38, 14, 5, 1, '#9FBAC7'], [43, 14, 2, 1, '#263B4D'],
      [1, 15, 2, 1, '#263B4D'], [3, 15, 3, 1, '#9FBAC7'], [6, 15, 4, 1, '#E0F0E8'], [10, 15, 28, 1, '#9FBAC7'],
      [38, 15, 4, 1, '#E0F0E8'], [42, 15, 3, 1, '#9FBAC7'], [45, 15, 2, 1, '#263B4D'], [0, 16, 1, 4, '#263B4D'],
      [1, 16, 3, 1, '#9FBAC7'], [4, 16, 2, 1, '#E0F0E8'], [6, 16, 36, 1, '#9FBAC7'], [42, 16, 2, 1, '#E0F0E8'],
      [44, 16, 3, 1, '#9FBAC7'], [47, 16, 1, 4, '#263B4D'], [1, 17, 45, 1, '#9FBAC7'], [46, 17, 1, 1, '#587D98'],
      [1, 18, 1, 1, '#587D98'], [2, 18, 42, 1, '#9FBAC7'], [44, 18, 3, 2, '#587D98'], [1, 19, 4, 1, '#587D98'],
      [5, 19, 3, 1, '#9FBAC7'], [8, 19, 2, 2, '#79EDF1'], [10, 19, 5, 1, '#36526C'], [15, 19, 2, 2, '#79EDF1'],
      [17, 19, 5, 1, '#36526C'], [22, 19, 2, 2, '#79EDF1'], [24, 19, 5, 1, '#36526C'], [29, 19, 2, 2, '#79EDF1'],
      [31, 19, 5, 1, '#36526C'], [36, 19, 2, 2, '#79EDF1'], [38, 19, 1, 1, '#36526C'], [39, 19, 3, 1, '#9FBAC7'],
      [42, 19, 2, 2, '#79EDF1'], [1, 20, 1, 1, '#263B4D'], [2, 20, 6, 1, '#587D98'], [10, 20, 5, 1, '#9FBAC7'],
      [17, 20, 5, 1, '#9FBAC7'], [24, 20, 5, 1, '#9FBAC7'], [31, 20, 5, 1, '#9FBAC7'], [38, 20, 2, 1, '#9FBAC7'],
      [40, 20, 2, 1, '#587D98'], [44, 20, 2, 1, '#587D98'], [46, 20, 1, 1, '#263B4D'], [3, 21, 1, 1, '#263B4D'],
      [4, 21, 40, 1, '#587D98'], [44, 21, 1, 1, '#263B4D'], [5, 22, 38, 1, '#587D98'], [8, 23, 2, 1, '#263B4D'],
      [10, 23, 6, 1, '#587D98'], [16, 23, 16, 1, '#9FBAC7'], [32, 23, 6, 1, '#587D98'], [38, 23, 2, 1, '#263B4D'],
      [12, 24, 2, 1, '#263B4D'], [14, 24, 20, 1, '#587D98'], [34, 24, 2, 1, '#263B4D'], [16, 25, 1, 1, '#263B4D'],
      [17, 25, 2, 1, '#36526C'], [19, 25, 1, 1, '#263B4D'], [20, 25, 8, 1, '#79EDF1'], [28, 25, 1, 1, '#263B4D'],
      [29, 25, 2, 1, '#36526C'], [31, 25, 1, 2, '#263B4D'], [16, 26, 2, 1, '#263B4D'], [18, 26, 2, 1, '#36526C'],
      [20, 26, 1, 1, '#263B4D'], [21, 26, 6, 1, '#79EDF1'], [27, 26, 1, 1, '#263B4D'], [28, 26, 3, 1, '#36526C'],
      [18, 27, 10, 1, '#263B4D'], [28, 27, 1, 1, '#36526C'], [29, 27, 2, 1, '#263B4D'], [20, 28, 3, 1, '#263B4D'],
      [24, 28, 5, 1, '#263B4D'],
    ],
  },
  'gloop-hopper': {
    w:48, h:30, beamAt:{x:23,y:28}, speedMin:1.3, speedMax:1.7,
    name:"Gloop Hopper", description:"A gold-and-plum cartoon saucer with a curious purple alien peering from its bubble canopy.", category:"flying_saucer",
    rects:[
      [21, 1, 6, 1, '#4B354D'], [18, 2, 3, 1, '#4B354D'], [21, 2, 6, 1, '#587898'], [27, 2, 3, 1, '#4B354D'],
      [17, 3, 1, 1, '#4B354D'], [18, 3, 3, 1, '#587898'], [21, 3, 6, 1, '#8DB8C5'], [27, 3, 3, 1, '#587898'],
      [30, 3, 1, 1, '#4B354D'], [15, 4, 2, 1, '#4B354D'], [17, 4, 2, 1, '#587898'], [19, 4, 1, 1, '#8DB8C5'],
      [20, 4, 2, 1, '#E8F4DD'], [22, 4, 7, 1, '#8DB8C5'], [29, 4, 2, 1, '#587898'], [31, 4, 2, 1, '#4B354D'],
      [14, 5, 1, 2, '#4B354D'], [15, 5, 3, 1, '#587898'], [18, 5, 1, 1, '#E8F4DD'], [19, 5, 3, 1, '#4B354D'],
      [22, 5, 5, 1, '#8DB8C5'], [27, 5, 3, 1, '#4B354D'], [30, 5, 3, 1, '#587898'], [33, 5, 1, 2, '#4B354D'],
      [15, 6, 2, 1, '#587898'], [17, 6, 1, 2, '#E8F4DD'], [18, 6, 1, 3, '#4B354D'], [19, 6, 3, 1, '#E8F4DD'],
      [22, 6, 1, 3, '#4B354D'], [23, 6, 3, 3, '#8DB8C5'], [26, 6, 1, 3, '#4B354D'], [27, 6, 3, 1, '#E8F4DD'],
      [30, 6, 1, 3, '#4B354D'], [31, 6, 2, 1, '#587898'], [13, 7, 1, 2, '#4B354D'], [14, 7, 2, 2, '#587898'],
      [16, 7, 1, 1, '#8DB8C5'], [19, 7, 1, 1, '#E8F4DD'], [20, 7, 1, 1, '#4B354D'], [21, 7, 1, 1, '#E8F4DD'],
      [27, 7, 1, 1, '#E8F4DD'], [28, 7, 1, 1, '#4B354D'], [29, 7, 1, 1, '#E8F4DD'], [31, 7, 1, 2, '#8DB8C5'],
      [32, 7, 2, 2, '#587898'], [34, 7, 1, 2, '#4B354D'], [16, 8, 1, 2, '#E8F4DD'], [17, 8, 1, 1, '#8DB8C5'],
      [19, 8, 3, 1, '#E8F4DD'], [27, 8, 3, 1, '#E8F4DD'], [12, 9, 1, 5, '#4B354D'], [13, 9, 2, 4, '#587898'],
      [15, 9, 1, 1, '#8DB8C5'], [17, 9, 2, 1, '#8DB8C5'], [19, 9, 3, 1, '#4B354D'], [22, 9, 4, 1, '#8DB8C5'],
      [26, 9, 1, 1, '#C685D1'], [27, 9, 3, 1, '#4B354D'], [30, 9, 3, 1, '#8DB8C5'], [33, 9, 2, 4, '#587898'],
      [35, 9, 1, 5, '#4B354D'], [15, 10, 5, 2, '#8DB8C5'], [20, 10, 2, 1, '#C685D1'], [22, 10, 4, 1, '#4B354D'],
      [26, 10, 2, 1, '#C685D1'], [28, 10, 5, 1, '#8DB8C5'], [20, 11, 2, 1, '#4B354D'], [22, 11, 5, 1, '#C685D1'],
      [27, 11, 2, 1, '#4B354D'], [29, 11, 4, 1, '#8DB8C5'], [15, 12, 2, 1, '#8DB8C5'], [17, 12, 14, 1, '#4B354D'],
      [31, 12, 2, 1, '#8DB8C5'], [13, 13, 1, 1, '#587898'], [14, 13, 3, 1, '#4B354D'], [17, 13, 14, 1, '#E9AD47'],
      [31, 13, 3, 1, '#4B354D'], [34, 13, 1, 1, '#587898'], [9, 14, 5, 1, '#4B354D'], [14, 14, 20, 1, '#E9AD47'],
      [34, 14, 5, 1, '#4B354D'], [5, 15, 4, 1, '#4B354D'], [9, 15, 3, 1, '#E9AD47'], [12, 15, 24, 1, '#FFE094'],
      [36, 15, 3, 1, '#E9AD47'], [39, 15, 4, 1, '#4B354D'], [3, 16, 2, 1, '#4B354D'], [5, 16, 3, 1, '#E9AD47'],
      [8, 16, 4, 1, '#FFE094'], [12, 16, 24, 1, '#E9AD47'], [36, 16, 4, 1, '#FFE094'], [40, 16, 3, 1, '#E9AD47'],
      [43, 16, 2, 1, '#4B354D'], [1, 17, 2, 1, '#4B354D'], [3, 17, 2, 1, '#E9AD47'], [5, 17, 2, 1, '#FFE094'],
      [7, 17, 4, 1, '#4B354D'], [11, 17, 26, 1, '#E9AD47'], [37, 17, 4, 1, '#4B354D'], [41, 17, 2, 1, '#FFE094'],
      [43, 17, 2, 1, '#E9AD47'], [45, 17, 2, 1, '#4B354D'], [0, 18, 1, 4, '#4B354D'], [1, 18, 4, 1, '#E9AD47'],
      [5, 18, 2, 1, '#4B354D'], [7, 18, 4, 1, '#B768B7'], [11, 18, 3, 1, '#4B354D'], [14, 18, 20, 2, '#E9AD47'],
      [34, 18, 3, 1, '#4B354D'], [37, 18, 4, 1, '#B768B7'], [41, 18, 2, 1, '#4B354D'], [43, 18, 4, 1, '#E9AD47'],
      [47, 18, 1, 4, '#4B354D'], [1, 19, 2, 2, '#E9AD47'], [3, 19, 2, 1, '#4B354D'], [5, 19, 8, 1, '#B768B7'],
      [13, 19, 1, 1, '#4B354D'], [34, 19, 1, 1, '#4B354D'], [35, 19, 8, 1, '#B768B7'], [43, 19, 2, 1, '#4B354D'],
      [45, 19, 2, 1, '#E9AD47'], [3, 20, 1, 1, '#4B354D'], [4, 20, 8, 1, '#B768B7'], [12, 20, 1, 1, '#4B354D'],
      [13, 20, 22, 2, '#E9AD47'], [35, 20, 1, 1, '#4B354D'], [36, 20, 8, 1, '#B768B7'], [44, 20, 1, 1, '#4B354D'],
      [45, 20, 1, 1, '#E9AD47'], [46, 20, 1, 1, '#AA6336'], [1, 21, 2, 1, '#AA6336'], [3, 21, 3, 1, '#4B354D'],
      [6, 21, 4, 1, '#B768B7'], [10, 21, 3, 1, '#4B354D'], [35, 21, 3, 1, '#4B354D'], [38, 21, 5, 1, '#B768B7'],
      [43, 21, 2, 1, '#4B354D'], [45, 21, 2, 1, '#AA6336'], [1, 22, 2, 1, '#4B354D'], [3, 22, 2, 1, '#AA6336'],
      [5, 22, 1, 1, '#E9AD47'], [6, 22, 1, 1, '#4B354D'], [7, 22, 2, 2, '#FFD271'], [9, 22, 1, 1, '#4B354D'],
      [10, 22, 6, 1, '#E9AD47'], [16, 22, 2, 2, '#FFD271'], [18, 22, 6, 2, '#E9AD47'], [24, 22, 2, 2, '#FFD271'],
      [26, 22, 6, 2, '#E9AD47'], [32, 22, 2, 2, '#FFD271'], [34, 22, 4, 1, '#E9AD47'], [38, 22, 2, 1, '#4B354D'],
      [40, 22, 2, 2, '#FFD271'], [42, 22, 1, 1, '#4B354D'], [43, 22, 2, 1, '#AA6336'], [45, 22, 2, 1, '#4B354D'],
      [3, 23, 1, 1, '#4B354D'], [4, 23, 3, 1, '#AA6336'], [9, 23, 7, 1, '#E9AD47'], [34, 23, 6, 1, '#E9AD47'],
      [42, 23, 2, 1, '#AA6336'], [44, 23, 1, 1, '#4B354D'], [5, 24, 1, 1, '#4B354D'], [6, 24, 36, 1, '#AA6336'],
      [42, 24, 1, 1, '#4B354D'], [7, 25, 34, 1, '#AA6336'], [13, 26, 4, 1, '#4B354D'], [17, 26, 14, 1, '#AA6336'],
      [31, 26, 5, 1, '#4B354D'], [18, 27, 1, 1, '#4B354D'], [19, 27, 1, 1, '#5D3464'], [20, 27, 8, 1, '#4B354D'],
      [28, 27, 1, 1, '#5D3464'], [29, 27, 1, 1, '#4B354D'], [19, 28, 4, 1, '#4B354D'], [24, 28, 5, 1, '#4B354D'],
    ],
  },
  'vanta-razor': {
    w:48, h:23, beamAt:{x:27,y:21}, speedMin:3.5, speedMax:5.5,
    name:"Vanta Razor", description:"A low obsidian wedge with violet running lights and a sharply swept bow.", category:"stealth_skimmer",
    rects:[
      [15, 1, 7, 1, '#202238'], [13, 2, 2, 1, '#202238'], [15, 2, 1, 1, '#676887'], [16, 2, 5, 1, '#202238'],
      [21, 2, 1, 1, '#676887'], [22, 2, 1, 1, '#202238'], [11, 3, 2, 1, '#202238'], [13, 3, 1, 1, '#676887'],
      [14, 3, 1, 1, '#202238'], [15, 3, 5, 1, '#D4C6F5'], [20, 3, 1, 1, '#6559A4'], [21, 3, 1, 1, '#202238'],
      [22, 3, 1, 1, '#676887'], [23, 3, 2, 1, '#202238'], [7, 4, 4, 1, '#202238'], [11, 4, 1, 1, '#676887'],
      [12, 4, 2, 1, '#202238'], [14, 4, 8, 1, '#6559A4'], [22, 4, 1, 1, '#202238'], [23, 4, 2, 1, '#676887'],
      [25, 4, 1, 1, '#202238'], [6, 5, 3, 1, '#202238'], [9, 5, 2, 1, '#676887'], [11, 5, 2, 1, '#202238'],
      [13, 5, 10, 1, '#6559A4'], [23, 5, 1, 1, '#202238'], [24, 5, 2, 1, '#676887'], [26, 5, 1, 1, '#202238'],
      [5, 6, 3, 1, '#202238'], [8, 6, 5, 1, '#676887'], [13, 6, 4, 1, '#202238'], [17, 6, 5, 1, '#6559A4'],
      [22, 6, 3, 1, '#202238'], [25, 6, 2, 1, '#676887'], [27, 6, 3, 1, '#202238'], [3, 7, 2, 1, '#202238'],
      [5, 7, 3, 1, '#44445D'], [8, 7, 2, 1, '#202238'], [10, 7, 7, 1, '#676887'], [17, 7, 5, 1, '#202238'],
      [22, 7, 5, 1, '#676887'], [27, 7, 7, 1, '#202238'], [2, 8, 1, 1, '#202238'], [3, 8, 7, 1, '#44445D'],
      [10, 8, 10, 1, '#202238'], [20, 8, 2, 1, '#676887'], [22, 8, 5, 1, '#202238'], [27, 8, 7, 1, '#44445D'],
      [34, 8, 3, 1, '#202238'], [1, 9, 1, 1, '#202238'], [2, 9, 7, 1, '#44445D'], [9, 9, 3, 1, '#202238'],
      [12, 9, 7, 1, '#9B6EE0'], [19, 9, 1, 1, '#676887'], [20, 9, 8, 1, '#202238'], [28, 9, 9, 1, '#44445D'],
      [37, 9, 2, 1, '#202238'], [0, 10, 2, 2, '#202238'], [2, 10, 1, 2, '#E6ABF0'], [3, 10, 1, 2, '#202238'],
      [4, 10, 2, 1, '#44445D'], [6, 10, 2, 1, '#202238'], [8, 10, 4, 1, '#9B6EE0'], [12, 10, 7, 1, '#676887'],
      [19, 10, 7, 1, '#9B6EE0'], [26, 10, 2, 1, '#676887'], [28, 10, 5, 1, '#202238'], [33, 10, 6, 1, '#44445D'],
      [39, 10, 2, 1, '#202238'], [4, 11, 5, 1, '#2E314D'], [9, 11, 4, 1, '#202238'], [13, 11, 13, 1, '#676887'],
      [26, 11, 5, 1, '#9B6EE0'], [31, 11, 2, 1, '#676887'], [33, 11, 2, 1, '#202238'], [35, 11, 6, 1, '#44445D'],
      [41, 11, 3, 1, '#202238'], [0, 12, 1, 1, '#2E314D'], [1, 12, 3, 1, '#202238'], [4, 12, 9, 1, '#2E314D'],
      [13, 12, 8, 1, '#202238'], [21, 12, 10, 1, '#676887'], [31, 12, 4, 1, '#9B6EE0'], [35, 12, 3, 1, '#202238'],
      [38, 12, 6, 1, '#44445D'], [44, 12, 2, 1, '#202238'], [2, 13, 19, 1, '#2E314D'], [21, 13, 14, 1, '#202238'],
      [35, 13, 3, 1, '#9B6EE0'], [38, 13, 2, 1, '#202238'], [40, 13, 8, 1, '#2E314D'], [4, 14, 8, 1, '#2E314D'],
      [12, 14, 22, 1, '#9C9BB5'], [34, 14, 12, 1, '#2E314D'], [46, 14, 1, 1, '#202238'], [6, 15, 10, 1, '#2E314D'],
      [16, 15, 1, 1, '#E6ABF0'], [17, 15, 4, 1, '#2E314D'], [21, 15, 1, 1, '#E6ABF0'], [22, 15, 4, 1, '#2E314D'],
      [26, 15, 1, 1, '#E6ABF0'], [27, 15, 4, 1, '#2E314D'], [31, 15, 1, 1, '#E6ABF0'], [32, 15, 2, 1, '#2E314D'],
      [34, 15, 5, 1, '#9C9BB5'], [39, 15, 6, 1, '#2E314D'], [9, 16, 2, 1, '#202238'], [11, 16, 29, 1, '#2E314D'],
      [40, 16, 2, 1, '#202238'], [13, 17, 2, 1, '#202238'], [15, 17, 20, 1, '#2E314D'], [35, 17, 2, 1, '#202238'],
      [19, 18, 1, 1, '#202238'], [20, 18, 3, 1, '#2E314D'], [23, 18, 1, 1, '#202238'], [24, 18, 7, 1, '#9B6EE0'],
      [31, 18, 1, 1, '#202238'], [32, 18, 2, 1, '#2E314D'], [34, 18, 1, 1, '#202238'], [19, 19, 2, 1, '#202238'],
      [21, 19, 3, 1, '#2E314D'], [24, 19, 1, 1, '#202238'], [25, 19, 5, 1, '#9B6EE0'], [30, 19, 1, 1, '#202238'],
      [31, 19, 2, 2, '#2E314D'], [33, 19, 1, 2, '#202238'], [21, 20, 2, 1, '#202238'], [23, 20, 1, 1, '#2E314D'],
      [24, 20, 7, 1, '#202238'], [23, 21, 4, 1, '#202238'], [28, 21, 5, 1, '#202238'],
    ],
  },
  'nacre-ray': {
    w:48, h:25, beamAt:{x:23,y:23}, speedMin:3.5, speedMax:5.5,
    name:"Nacre Ray", description:"A teal ray-shaped organic vessel with wing-like fins and a central glowing canopy.", category:"organic_glider",
    rects:[
      [18, 1, 12, 1, '#183B49'], [15, 2, 3, 1, '#183B49'], [18, 2, 12, 1, '#3E9B9D'], [30, 2, 3, 1, '#183B49'],
      [12, 3, 3, 1, '#183B49'], [15, 3, 4, 1, '#3E9B9D'], [19, 3, 1, 1, '#70B9B3'], [20, 3, 7, 1, '#183B49'],
      [27, 3, 2, 1, '#70B9B3'], [29, 3, 4, 1, '#3E9B9D'], [33, 3, 2, 1, '#183B49'], [10, 4, 2, 1, '#183B49'],
      [12, 4, 4, 1, '#3E9B9D'], [16, 4, 2, 1, '#70B9B3'], [18, 4, 2, 1, '#183B49'], [20, 4, 1, 1, '#4F5B91'],
      [21, 4, 6, 1, '#C1EDE2'], [27, 4, 2, 1, '#183B49'], [29, 4, 3, 1, '#70B9B3'], [32, 4, 3, 1, '#3E9B9D'],
      [35, 4, 2, 1, '#183B49'], [0, 5, 4, 1, '#183B49'], [8, 5, 2, 1, '#183B49'], [10, 5, 3, 1, '#3E9B9D'],
      [13, 5, 4, 1, '#70B9B3'], [17, 5, 1, 3, '#183B49'], [18, 5, 2, 1, '#4F5B91'], [20, 5, 1, 1, '#C1EDE2'],
      [21, 5, 8, 1, '#4F5B91'], [29, 5, 2, 1, '#183B49'], [31, 5, 4, 1, '#70B9B3'], [35, 5, 2, 1, '#3E9B9D'],
      [37, 5, 2, 1, '#183B49'], [44, 5, 4, 1, '#183B49'], [0, 6, 1, 3, '#183B49'], [1, 6, 3, 1, '#3E9B9D'],
      [4, 6, 4, 1, '#183B49'], [8, 6, 2, 1, '#3E9B9D'], [10, 6, 7, 1, '#70B9B3'], [18, 6, 12, 2, '#4F5B91'],
      [30, 6, 1, 3, '#183B49'], [31, 6, 7, 1, '#70B9B3'], [38, 6, 1, 1, '#3E9B9D'], [39, 6, 5, 1, '#183B49'],
      [44, 6, 3, 1, '#3E9B9D'], [47, 6, 1, 2, '#183B49'], [1, 7, 7, 1, '#3E9B9D'], [8, 7, 9, 1, '#70B9B3'],
      [31, 7, 9, 1, '#70B9B3'], [40, 7, 7, 1, '#3E9B9D'], [1, 8, 4, 1, '#3E9B9D'], [5, 8, 4, 1, '#70B9B3'],
      [9, 8, 7, 1, '#71E1D6'], [16, 8, 1, 1, '#70B9B3'], [17, 8, 2, 1, '#183B49'], [19, 8, 11, 1, '#4F5B91'],
      [31, 8, 1, 1, '#70B9B3'], [32, 8, 7, 1, '#71E1D6'], [39, 8, 4, 1, '#70B9B3'], [43, 8, 3, 1, '#3E9B9D'],
      [46, 8, 1, 1, '#183B49'], [1, 9, 1, 1, '#2C6676'], [2, 9, 4, 1, '#3E9B9D'], [6, 9, 3, 1, '#71E1D6'],
      [9, 9, 10, 1, '#70B9B3'], [19, 9, 2, 1, '#183B49'], [21, 9, 7, 1, '#4F5B91'], [28, 9, 2, 1, '#183B49'],
      [30, 9, 9, 1, '#70B9B3'], [39, 9, 3, 1, '#71E1D6'], [42, 9, 4, 1, '#3E9B9D'], [46, 9, 1, 1, '#2C6676'],
      [1, 10, 1, 2, '#183B49'], [2, 10, 2, 1, '#2C6676'], [4, 10, 2, 1, '#71E1D6'], [6, 10, 4, 1, '#3E9B9D'],
      [10, 10, 11, 1, '#70B9B3'], [21, 10, 7, 1, '#183B49'], [28, 10, 10, 1, '#70B9B3'], [38, 10, 4, 1, '#3E9B9D'],
      [42, 10, 2, 1, '#71E1D6'], [44, 10, 2, 1, '#2C6676'], [46, 10, 1, 2, '#183B49'], [2, 11, 7, 1, '#2C6676'],
      [9, 11, 3, 1, '#3E9B9D'], [12, 11, 24, 1, '#70B9B3'], [36, 11, 3, 1, '#3E9B9D'], [39, 11, 7, 1, '#2C6676'],
      [2, 12, 1, 2, '#183B49'], [3, 12, 3, 1, '#2C6676'], [6, 12, 2, 1, '#7F7DB9'], [8, 12, 11, 1, '#2C6676'],
      [19, 12, 10, 1, '#70B9B3'], [29, 12, 11, 1, '#2C6676'], [40, 12, 2, 1, '#7F7DB9'], [42, 12, 3, 1, '#2C6676'],
      [45, 12, 1, 1, '#183B49'], [3, 13, 5, 1, '#2C6676'], [8, 13, 4, 1, '#7F7DB9'], [12, 13, 24, 1, '#2C6676'],
      [36, 13, 4, 1, '#7F7DB9'], [40, 13, 5, 1, '#2C6676'], [3, 14, 1, 1, '#183B49'], [4, 14, 8, 1, '#2C6676'],
      [12, 14, 3, 1, '#7F7DB9'], [15, 14, 17, 1, '#2C6676'], [32, 14, 4, 1, '#7F7DB9'], [36, 14, 8, 1, '#2C6676'],
      [44, 14, 1, 1, '#183B49'], [4, 15, 11, 1, '#2C6676'], [15, 15, 3, 1, '#7F7DB9'], [18, 15, 12, 1, '#2C6676'],
      [30, 15, 2, 1, '#7F7DB9'], [32, 15, 12, 1, '#2C6676'], [6, 16, 2, 1, '#183B49'], [8, 16, 4, 1, '#2C6676'],
      [12, 16, 1, 1, '#F7C18A'], [13, 16, 3, 1, '#2C6676'], [16, 16, 1, 1, '#F7C18A'], [17, 16, 14, 1, '#2C6676'],
      [31, 16, 1, 1, '#F7C18A'], [32, 16, 3, 1, '#2C6676'], [35, 16, 1, 1, '#F7C18A'], [36, 16, 4, 1, '#2C6676'],
      [40, 16, 2, 1, '#183B49'], [10, 17, 1, 1, '#183B49'], [11, 17, 26, 1, '#2C6676'], [37, 17, 1, 1, '#183B49'],
      [14, 18, 2, 1, '#183B49'], [16, 18, 16, 1, '#2C6676'], [32, 18, 2, 1, '#183B49'], [16, 19, 1, 1, '#183B49'],
      [17, 19, 4, 1, '#2C6676'], [21, 19, 6, 1, '#C1EDE2'], [27, 19, 4, 1, '#2C6676'], [31, 19, 1, 1, '#183B49'],
      [17, 20, 1, 2, '#183B49'], [18, 20, 12, 1, '#2C6676'], [30, 20, 1, 1, '#183B49'], [18, 21, 11, 1, '#2C6676'],
      [29, 21, 1, 2, '#183B49'], [18, 22, 1, 1, '#183B49'], [19, 22, 2, 1, '#2C6676'], [21, 22, 6, 1, '#183B49'],
      [27, 22, 2, 1, '#2C6676'], [19, 23, 4, 1, '#183B49'], [24, 23, 5, 1, '#183B49'],
    ],
  },
  'khex-sentinel': {
    w:48, h:27, beamAt:{x:23,y:25}, speedMin:3.5, speedMax:5.5,
    name:"Khex Sentinel", description:"An armoured hexagonal drone with two lateral drive pods and amber reactor lights.", category:"armoured_drone",
    rects:[
      [17, 1, 14, 1, '#2E343D'], [16, 2, 1, 2, '#2E343D'], [17, 2, 14, 1, '#677A80'], [31, 2, 1, 2, '#2E343D'],
      [5, 3, 3, 1, '#2E343D'], [17, 3, 1, 1, '#677A80'], [18, 3, 1, 1, '#879491'], [19, 3, 10, 1, '#677A80'],
      [29, 3, 1, 1, '#879491'], [30, 3, 1, 1, '#677A80'], [40, 3, 3, 1, '#2E343D'], [3, 4, 2, 1, '#2E343D'],
      [5, 4, 3, 1, '#879491'], [8, 4, 4, 1, '#2E343D'], [15, 4, 1, 1, '#2E343D'], [16, 4, 2, 1, '#879491'],
      [18, 4, 2, 1, '#677A80'], [20, 4, 8, 1, '#2E343D'], [28, 4, 2, 1, '#677A80'], [30, 4, 1, 1, '#879491'],
      [31, 4, 1, 1, '#677A80'], [32, 4, 1, 1, '#2E343D'], [36, 4, 4, 1, '#2E343D'], [40, 4, 3, 1, '#879491'],
      [43, 4, 2, 1, '#2E343D'], [1, 5, 2, 1, '#2E343D'], [3, 5, 9, 1, '#879491'], [12, 5, 3, 1, '#2E343D'],
      [15, 5, 1, 2, '#879491'], [16, 5, 3, 1, '#677A80'], [19, 5, 1, 1, '#2E343D'], [20, 5, 8, 1, '#364450'],
      [28, 5, 1, 1, '#2E343D'], [29, 5, 2, 1, '#677A80'], [31, 5, 1, 1, '#879491'], [32, 5, 1, 1, '#677A80'],
      [33, 5, 3, 1, '#2E343D'], [36, 5, 9, 1, '#879491'], [45, 5, 2, 1, '#2E343D'], [0, 6, 1, 3, '#2E343D'],
      [1, 6, 12, 1, '#879491'], [13, 6, 1, 2, '#2E343D'], [14, 6, 1, 1, '#677A80'], [16, 6, 2, 1, '#677A80'],
      [18, 6, 1, 1, '#2E343D'], [19, 6, 2, 1, '#364450'], [21, 6, 6, 1, '#2E343D'], [27, 6, 2, 1, '#364450'],
      [29, 6, 1, 1, '#2E343D'], [30, 6, 2, 1, '#677A80'], [32, 6, 1, 1, '#879491'], [33, 6, 1, 1, '#677A80'],
      [34, 6, 1, 2, '#2E343D'], [35, 6, 12, 1, '#879491'], [47, 6, 1, 3, '#2E343D'], [1, 7, 5, 1, '#879491'],
      [6, 7, 3, 1, '#2E343D'], [9, 7, 4, 1, '#879491'], [14, 7, 1, 2, '#879491'], [15, 7, 2, 1, '#677A80'],
      [17, 7, 1, 1, '#2E343D'], [18, 7, 1, 1, '#364450'], [19, 7, 2, 1, '#2E343D'], [21, 7, 2, 1, '#4A8091'],
      [23, 7, 4, 1, '#D6EEE2'], [27, 7, 2, 1, '#2E343D'], [29, 7, 1, 1, '#364450'], [30, 7, 1, 1, '#2E343D'],
      [31, 7, 2, 1, '#677A80'], [33, 7, 1, 1, '#879491'], [35, 7, 4, 1, '#879491'], [39, 7, 3, 1, '#2E343D'],
      [42, 7, 5, 1, '#879491'], [1, 8, 2, 1, '#879491'], [3, 8, 3, 1, '#2E343D'], [6, 8, 3, 1, '#364450'],
      [9, 8, 4, 1, '#2E343D'], [13, 8, 1, 1, '#677A80'], [15, 8, 1, 1, '#677A80'], [16, 8, 1, 6, '#2E343D'],
      [17, 8, 1, 5, '#364450'], [18, 8, 1, 5, '#2E343D'], [19, 8, 1, 1, '#4A8091'], [20, 8, 3, 1, '#D6EEE2'],
      [23, 8, 6, 1, '#4A8091'], [29, 8, 1, 5, '#2E343D'], [30, 8, 1, 5, '#364450'], [31, 8, 1, 6, '#2E343D'],
      [32, 8, 3, 6, '#677A80'], [35, 8, 4, 1, '#2E343D'], [39, 8, 3, 1, '#364450'], [42, 8, 3, 1, '#2E343D'],
      [45, 8, 2, 1, '#879491'], [0, 9, 3, 1, '#2E343D'], [3, 9, 9, 1, '#364450'], [12, 9, 1, 7, '#2E343D'],
      [13, 9, 1, 2, '#879491'], [14, 9, 2, 2, '#677A80'], [19, 9, 10, 4, '#4A8091'], [35, 9, 1, 7, '#2E343D'],
      [36, 9, 9, 1, '#364450'], [45, 9, 3, 1, '#2E343D'], [0, 10, 2, 5, '#2E343D'], [2, 10, 10, 1, '#364450'],
      [36, 10, 10, 1, '#364450'], [46, 10, 2, 5, '#2E343D'], [2, 11, 1, 3, '#364450'], [3, 11, 1, 2, '#2E343D'],
      [4, 11, 6, 1, '#FFCF69'], [10, 11, 1, 2, '#2E343D'], [11, 11, 1, 3, '#364450'], [13, 11, 3, 3, '#677A80'],
      [36, 11, 1, 3, '#364450'], [37, 11, 1, 2, '#2E343D'], [38, 11, 6, 1, '#FFCF69'], [44, 11, 1, 2, '#2E343D'],
      [45, 11, 1, 3, '#364450'], [4, 12, 6, 1, '#CB7438'], [38, 12, 6, 1, '#CB7438'], [3, 13, 8, 1, '#2E343D'],
      [17, 13, 2, 1, '#364450'], [19, 13, 2, 1, '#2E343D'], [21, 13, 6, 1, '#4A8091'], [27, 13, 2, 1, '#2E343D'],
      [29, 13, 2, 1, '#364450'], [37, 13, 8, 1, '#2E343D'], [2, 14, 10, 1, '#364450'], [13, 14, 4, 1, '#677A80'],
      [17, 14, 2, 1, '#2E343D'], [19, 14, 2, 1, '#364450'], [21, 14, 6, 1, '#2E343D'], [27, 14, 3, 1, '#364450'],
      [30, 14, 1, 1, '#2E343D'], [31, 14, 4, 1, '#677A80'], [36, 14, 10, 1, '#364450'], [0, 15, 3, 1, '#2E343D'],
      [3, 15, 9, 1, '#364450'], [13, 15, 1, 2, '#495A69'], [14, 15, 3, 2, '#CB7438'], [17, 15, 2, 1, '#677A80'],
      [19, 15, 1, 1, '#2E343D'], [20, 15, 8, 1, '#364450'], [28, 15, 2, 1, '#2E343D'], [30, 15, 1, 1, '#677A80'],
      [31, 15, 3, 2, '#CB7438'], [34, 15, 1, 2, '#495A69'], [36, 15, 9, 1, '#364450'], [45, 15, 3, 1, '#2E343D'],
      [0, 16, 2, 1, '#2E343D'], [2, 16, 1, 1, '#879491'], [3, 16, 2, 1, '#2E343D'], [5, 16, 6, 1, '#364450'],
      [11, 16, 2, 1, '#2E343D'], [17, 16, 3, 1, '#677A80'], [20, 16, 8, 1, '#2E343D'], [28, 16, 3, 1, '#677A80'],
      [35, 16, 2, 1, '#2E343D'], [37, 16, 6, 1, '#364450'], [43, 16, 2, 1, '#2E343D'], [45, 16, 1, 1, '#879491'],
      [46, 16, 2, 1, '#2E343D'], [2, 17, 2, 1, '#2E343D'], [4, 17, 1, 1, '#879491'], [5, 17, 2, 1, '#2E343D'],
      [7, 17, 2, 1, '#364450'], [9, 17, 2, 1, '#2E343D'], [11, 17, 1, 1, '#879491'], [12, 17, 1, 1, '#2E343D'],
      [13, 17, 5, 1, '#495A69'], [18, 17, 12, 1, '#677A80'], [30, 17, 5, 1, '#495A69'], [35, 17, 1, 1, '#2E343D'],
      [36, 17, 1, 1, '#879491'], [37, 17, 2, 1, '#2E343D'], [39, 17, 2, 1, '#364450'], [41, 17, 2, 1, '#2E343D'],
      [43, 17, 1, 1, '#879491'], [44, 17, 2, 1, '#2E343D'], [4, 18, 2, 1, '#2E343D'], [6, 18, 1, 1, '#879491'],
      [7, 18, 2, 1, '#2E343D'], [9, 18, 3, 1, '#879491'], [12, 18, 2, 1, '#2E343D'], [14, 18, 20, 1, '#495A69'],
      [34, 18, 2, 1, '#2E343D'], [36, 18, 3, 1, '#879491'], [39, 18, 2, 1, '#2E343D'], [41, 18, 1, 1, '#879491'],
      [42, 18, 2, 1, '#2E343D'], [6, 19, 2, 1, '#2E343D'], [8, 19, 2, 1, '#879491'], [10, 19, 2, 1, '#2E343D'],
      [14, 19, 1, 1, '#2E343D'], [15, 19, 18, 1, '#495A69'], [33, 19, 1, 1, '#2E343D'], [36, 19, 2, 1, '#2E343D'],
      [38, 19, 2, 1, '#879491'], [40, 19, 2, 1, '#2E343D'], [8, 20, 2, 1, '#2E343D'], [16, 20, 16, 1, '#495A69'],
      [32, 20, 1, 1, '#2E343D'], [38, 20, 2, 1, '#2E343D'], [17, 21, 14, 1, '#495A69'], [18, 22, 12, 1, '#495A69'],
      [19, 23, 10, 1, '#2E343D'], [19, 24, 1, 1, '#2E343D'], [20, 24, 8, 1, '#364450'], [28, 24, 1, 1, '#2E343D'],
      [20, 25, 3, 1, '#2E343D'], [24, 25, 4, 1, '#2E343D'],
    ],
  },
  'orryx-crown': {
    w:48, h:31, beamAt:{x:23,y:29}, speedMin:3.5, speedMax:5.5,
    name:"Orryx Crown", description:"A regal angular crown ship made of golden plates and purple crystal-like panels.", category:"crown_ship",
    rects:[
      [20, 1, 1, 1, '#53384C'], [27, 1, 1, 1, '#53384C'], [18, 2, 2, 1, '#53384C'], [20, 2, 1, 1, '#D5A24B'],
      [21, 2, 1, 2, '#53384C'], [26, 2, 1, 2, '#53384C'], [27, 2, 1, 1, '#D5A24B'], [28, 2, 1, 1, '#53384C'],
      [17, 3, 1, 1, '#53384C'], [18, 3, 2, 1, '#D5A24B'], [20, 3, 1, 1, '#FFE09A'], [27, 3, 1, 1, '#FFE09A'],
      [28, 3, 1, 1, '#D5A24B'], [29, 3, 2, 1, '#53384C'], [16, 4, 1, 2, '#53384C'], [17, 4, 1, 1, '#D5A24B'],
      [18, 4, 2, 1, '#FFE09A'], [20, 4, 1, 1, '#D5A24B'], [21, 4, 1, 2, '#FFE09A'], [22, 4, 1, 2, '#53384C'],
      [25, 4, 1, 2, '#53384C'], [26, 4, 1, 1, '#D5A24B'], [27, 4, 3, 1, '#FFE09A'], [30, 4, 1, 1, '#D5A24B'],
      [31, 4, 1, 2, '#53384C'], [17, 5, 1, 1, '#FFE09A'], [18, 5, 3, 1, '#D5A24B'], [26, 5, 1, 2, '#FFE09A'],
      [27, 5, 3, 1, '#D5A24B'], [30, 5, 1, 1, '#FFE09A'], [15, 6, 1, 4, '#53384C'], [16, 6, 6, 1, '#D5A24B'],
      [22, 6, 1, 1, '#FFE09A'], [23, 6, 2, 1, '#53384C'], [25, 6, 1, 1, '#D5A24B'], [27, 6, 5, 1, '#D5A24B'],
      [32, 6, 1, 4, '#53384C'], [16, 7, 16, 1, '#D5A24B'], [7, 8, 1, 1, '#53384C'], [16, 8, 5, 1, '#D5A24B'],
      [21, 8, 6, 1, '#53384C'], [27, 8, 5, 1, '#D5A24B'], [40, 8, 1, 1, '#53384C'], [6, 9, 1, 1, '#53384C'],
      [7, 9, 1, 1, '#D5A24B'], [8, 9, 1, 2, '#53384C'], [16, 9, 4, 1, '#D5A24B'], [20, 9, 1, 1, '#53384C'],
      [21, 9, 2, 1, '#D5A24B'], [23, 9, 2, 1, '#53384C'], [25, 9, 2, 1, '#D5A24B'], [27, 9, 1, 1, '#53384C'],
      [28, 9, 4, 1, '#D5A24B'], [40, 9, 2, 1, '#53384C'], [5, 10, 1, 1, '#53384C'], [6, 10, 2, 1, '#D5A24B'],
      [14, 10, 1, 2, '#53384C'], [15, 10, 3, 1, '#D5A24B'], [18, 10, 2, 1, '#53384C'], [20, 10, 2, 1, '#D5A24B'],
      [22, 10, 1, 1, '#53384C'], [23, 10, 2, 1, '#72468A'], [25, 10, 1, 1, '#53384C'], [26, 10, 2, 1, '#D5A24B'],
      [28, 10, 2, 1, '#53384C'], [30, 10, 3, 1, '#D5A24B'], [33, 10, 1, 2, '#53384C'], [39, 10, 1, 2, '#53384C'],
      [40, 10, 2, 1, '#D5A24B'], [42, 10, 1, 1, '#53384C'], [4, 11, 1, 2, '#53384C'], [5, 11, 4, 2, '#D5A24B'],
      [9, 11, 1, 2, '#53384C'], [15, 11, 2, 1, '#D5A24B'], [17, 11, 1, 1, '#53384C'], [18, 11, 3, 1, '#D5A24B'],
      [21, 11, 1, 1, '#53384C'], [22, 11, 1, 1, '#72468A'], [23, 11, 2, 1, '#EAA2D9'], [25, 11, 1, 1, '#72468A'],
      [26, 11, 1, 1, '#53384C'], [27, 11, 3, 1, '#D5A24B'], [30, 11, 1, 1, '#53384C'], [31, 11, 2, 1, '#D5A24B'],
      [40, 11, 3, 1, '#D5A24B'], [43, 11, 1, 1, '#53384C'], [12, 12, 2, 1, '#53384C'], [14, 12, 2, 1, '#D5A24B'],
      [16, 12, 1, 1, '#FFE09A'], [17, 12, 3, 1, '#D5A24B'], [20, 12, 1, 1, '#53384C'], [21, 12, 1, 1, '#72468A'],
      [22, 12, 4, 1, '#EAA2D9'], [26, 12, 1, 1, '#72468A'], [27, 12, 1, 1, '#53384C'], [28, 12, 3, 1, '#D5A24B'],
      [31, 12, 1, 1, '#FFE09A'], [32, 12, 2, 1, '#D5A24B'], [34, 12, 1, 1, '#53384C'], [38, 12, 1, 2, '#53384C'],
      [39, 12, 5, 2, '#D5A24B'], [44, 12, 1, 2, '#53384C'], [3, 13, 1, 2, '#53384C'], [4, 13, 6, 2, '#D5A24B'],
      [10, 13, 2, 1, '#53384C'], [12, 13, 3, 1, '#D5A24B'], [15, 13, 1, 1, '#FFE09A'], [16, 13, 3, 1, '#D5A24B'],
      [19, 13, 1, 1, '#53384C'], [20, 13, 1, 1, '#72468A'], [21, 13, 5, 1, '#EAA2D9'], [26, 13, 2, 1, '#72468A'],
      [28, 13, 1, 1, '#53384C'], [29, 13, 3, 1, '#D5A24B'], [32, 13, 1, 1, '#FFE09A'], [33, 13, 2, 1, '#D5A24B'],
      [35, 13, 2, 1, '#53384C'], [10, 14, 1, 1, '#53384C'], [11, 14, 2, 1, '#D5A24B'], [13, 14, 2, 1, '#FFE09A'],
      [15, 14, 3, 1, '#D5A24B'], [18, 14, 1, 1, '#53384C'], [19, 14, 1, 1, '#72468A'], [20, 14, 7, 1, '#EAA2D9'],
      [27, 14, 2, 1, '#72468A'], [29, 14, 1, 1, '#53384C'], [30, 14, 3, 1, '#D5A24B'], [33, 14, 2, 1, '#FFE09A'],
      [35, 14, 2, 1, '#D5A24B'], [37, 14, 1, 1, '#53384C'], [38, 14, 7, 1, '#D5A24B'], [45, 14, 1, 2, '#53384C'],
      [2, 15, 1, 2, '#53384C'], [3, 15, 9, 1, '#D5A24B'], [12, 15, 1, 1, '#FFE09A'], [13, 15, 6, 1, '#D5A24B'],
      [19, 15, 1, 1, '#53384C'], [20, 15, 2, 1, '#72468A'], [22, 15, 4, 1, '#EAA2D9'], [26, 15, 2, 1, '#72468A'],
      [28, 15, 1, 1, '#53384C'], [29, 15, 6, 1, '#D5A24B'], [35, 15, 1, 1, '#FFE09A'], [36, 15, 9, 1, '#D5A24B'],
      [3, 16, 7, 1, '#D5A24B'], [10, 16, 2, 1, '#FFE09A'], [12, 16, 8, 1, '#D5A24B'], [20, 16, 2, 1, '#53384C'],
      [22, 16, 1, 1, '#72468A'], [23, 16, 2, 1, '#EAA2D9'], [25, 16, 1, 1, '#72468A'], [26, 16, 2, 1, '#53384C'],
      [28, 16, 8, 1, '#D5A24B'], [36, 16, 2, 1, '#FFE09A'], [38, 16, 8, 1, '#D5A24B'], [46, 16, 1, 2, '#53384C'],
      [1, 17, 1, 2, '#53384C'], [2, 17, 5, 1, '#D5A24B'], [7, 17, 3, 1, '#FFE09A'], [10, 17, 2, 1, '#D5A24B'],
      [12, 17, 2, 1, '#53384C'], [14, 17, 8, 1, '#D5A24B'], [22, 17, 1, 1, '#53384C'], [23, 17, 2, 1, '#72468A'],
      [25, 17, 1, 1, '#53384C'], [26, 17, 9, 1, '#D5A24B'], [35, 17, 1, 1, '#53384C'], [36, 17, 2, 1, '#D5A24B'],
      [38, 17, 3, 1, '#FFE09A'], [41, 17, 5, 1, '#D5A24B'], [2, 18, 3, 1, '#D5A24B'], [5, 18, 2, 1, '#FFE09A'],
      [7, 18, 7, 1, '#D5A24B'], [14, 18, 1, 1, '#53384C'], [15, 18, 8, 1, '#D5A24B'], [23, 18, 2, 1, '#53384C'],
      [25, 18, 8, 1, '#D5A24B'], [33, 18, 2, 1, '#53384C'], [35, 18, 6, 1, '#D5A24B'], [41, 18, 2, 1, '#FFE09A'],
      [43, 18, 4, 1, '#D5A24B'], [47, 18, 1, 2, '#53384C'], [0, 19, 1, 1, '#53384C'], [1, 19, 11, 1, '#D5A24B'],
      [12, 19, 3, 1, '#9D6238'], [15, 19, 18, 1, '#53384C'], [33, 19, 3, 1, '#9D6238'], [36, 19, 11, 1, '#D5A24B'],
      [1, 20, 1, 1, '#53384C'], [2, 20, 1, 1, '#D5A24B'], [3, 20, 42, 1, '#9D6238'], [45, 20, 1, 1, '#D5A24B'],
      [46, 20, 1, 1, '#53384C'], [2, 21, 1, 1, '#53384C'], [3, 21, 1, 1, '#D5A24B'], [4, 21, 3, 2, '#9D6238'],
      [7, 21, 2, 2, '#72468A'], [9, 21, 4, 2, '#9D6238'], [13, 21, 2, 2, '#72468A'], [15, 21, 4, 2, '#9D6238'],
      [19, 21, 2, 2, '#72468A'], [21, 21, 7, 2, '#9D6238'], [28, 21, 2, 2, '#72468A'], [30, 21, 4, 2, '#9D6238'],
      [34, 21, 2, 2, '#72468A'], [36, 21, 4, 2, '#9D6238'], [40, 21, 2, 2, '#72468A'], [42, 21, 2, 2, '#9D6238'],
      [44, 21, 1, 1, '#D5A24B'], [45, 21, 1, 1, '#53384C'], [3, 22, 1, 1, '#53384C'], [44, 22, 1, 1, '#53384C'],
      [5, 23, 2, 1, '#53384C'], [7, 23, 8, 1, '#9D6238'], [15, 23, 18, 1, '#FFE09A'], [33, 23, 8, 1, '#9D6238'],
      [41, 23, 2, 1, '#53384C'], [8, 24, 1, 1, '#53384C'], [9, 24, 30, 1, '#9D6238'], [39, 24, 1, 1, '#53384C'],
      [11, 25, 1, 1, '#53384C'], [12, 25, 24, 1, '#9D6238'], [36, 25, 1, 1, '#53384C'], [16, 26, 1, 1, '#53384C'],
      [17, 26, 3, 1, '#694263'], [20, 26, 1, 1, '#53384C'], [21, 26, 6, 1, '#EAA2D9'], [27, 26, 1, 1, '#53384C'],
      [28, 26, 3, 1, '#694263'], [31, 26, 1, 1, '#53384C'], [17, 27, 1, 2, '#53384C'], [18, 27, 3, 1, '#694263'],
      [21, 27, 1, 1, '#53384C'], [22, 27, 4, 1, '#EAA2D9'], [26, 27, 1, 1, '#53384C'], [27, 27, 3, 1, '#694263'],
      [30, 27, 1, 2, '#53384C'], [18, 28, 4, 1, '#694263'], [22, 28, 4, 1, '#53384C'], [26, 28, 4, 1, '#694263'],
      [18, 29, 5, 1, '#53384C'], [24, 29, 6, 1, '#53384C'],
    ],
  },
  'mycel-sporebell': {
    w:48, h:31, beamAt:{x:23,y:29}, speedMin:3.5, speedMax:5.5,
    name:"Mycel Sporebell", description:"A scalloped biomechanical vessel with a glowing central eye and luminous bead-like ports.", category:"biomechanical",
    rects:[
      [17, 1, 13, 1, '#3E3557'], [13, 2, 4, 1, '#3E3557'], [17, 2, 7, 1, '#9A7BB2'], [24, 2, 1, 1, '#C2A5CF'],
      [25, 2, 5, 1, '#9A7BB2'], [30, 2, 5, 1, '#3E3557'], [11, 3, 2, 1, '#3E3557'], [13, 3, 7, 1, '#9A7BB2'],
      [20, 3, 3, 1, '#C2A5CF'], [23, 3, 3, 1, '#F4E7D6'], [26, 3, 3, 1, '#C2A5CF'], [29, 3, 6, 1, '#9A7BB2'],
      [35, 3, 2, 1, '#3E3557'], [9, 4, 2, 1, '#3E3557'], [11, 4, 4, 1, '#9A7BB2'], [15, 4, 2, 1, '#C2A5CF'],
      [17, 4, 3, 1, '#F4E7D6'], [20, 4, 1, 1, '#C2A5CF'], [21, 4, 2, 1, '#F4E7D6'], [23, 4, 3, 1, '#C2A5CF'],
      [26, 4, 2, 1, '#F4E7D6'], [28, 4, 2, 1, '#C2A5CF'], [30, 4, 1, 1, '#9A7BB2'], [31, 4, 1, 1, '#C2A5CF'],
      [32, 4, 5, 1, '#9A7BB2'], [37, 4, 2, 1, '#3E3557'], [7, 5, 2, 1, '#3E3557'], [9, 5, 4, 1, '#9A7BB2'],
      [13, 5, 1, 1, '#C2A5CF'], [14, 5, 3, 1, '#F4E7D6'], [17, 5, 18, 1, '#C2A5CF'], [35, 5, 4, 1, '#9A7BB2'],
      [39, 5, 2, 1, '#3E3557'], [6, 6, 1, 1, '#3E3557'], [7, 6, 3, 1, '#9A7BB2'], [10, 6, 2, 1, '#C2A5CF'],
      [12, 6, 2, 1, '#F4E7D6'], [14, 6, 23, 1, '#C2A5CF'], [37, 6, 4, 1, '#9A7BB2'], [41, 6, 1, 1, '#3E3557'],
      [5, 7, 1, 1, '#3E3557'], [6, 7, 2, 1, '#9A7BB2'], [8, 7, 2, 1, '#C2A5CF'], [10, 7, 2, 1, '#F4E7D6'],
      [12, 7, 9, 1, '#C2A5CF'], [21, 7, 6, 1, '#3E3557'], [27, 7, 13, 1, '#C2A5CF'], [40, 7, 2, 1, '#9A7BB2'],
      [42, 7, 1, 1, '#3E3557'], [4, 8, 1, 1, '#3E3557'], [5, 8, 2, 1, '#9A7BB2'], [7, 8, 1, 1, '#C2A5CF'],
      [8, 8, 2, 1, '#F4E7D6'], [10, 8, 9, 1, '#C2A5CF'], [19, 8, 2, 1, '#3E3557'], [21, 8, 6, 1, '#3D567D'],
      [27, 8, 2, 1, '#3E3557'], [29, 8, 12, 1, '#C2A5CF'], [41, 8, 2, 1, '#9A7BB2'], [43, 8, 1, 1, '#3E3557'],
      [3, 9, 1, 1, '#3E3557'], [4, 9, 2, 1, '#9A7BB2'], [6, 9, 12, 1, '#C2A5CF'], [18, 9, 1, 1, '#3E3557'],
      [19, 9, 10, 1, '#3D567D'], [29, 9, 1, 1, '#3E3557'], [30, 9, 2, 1, '#C2A5CF'], [32, 9, 1, 1, '#9A7BB2'],
      [33, 9, 9, 1, '#C2A5CF'], [42, 9, 2, 1, '#9A7BB2'], [44, 9, 1, 1, '#3E3557'], [2, 10, 1, 2, '#3E3557'],
      [3, 10, 2, 1, '#9A7BB2'], [5, 10, 9, 1, '#C2A5CF'], [14, 10, 3, 1, '#9A7BB2'], [17, 10, 1, 3, '#3E3557'],
      [18, 10, 4, 1, '#3D567D'], [22, 10, 4, 1, '#92F2CF'], [26, 10, 4, 1, '#3D567D'], [30, 10, 1, 3, '#3E3557'],
      [31, 10, 1, 1, '#C2A5CF'], [32, 10, 2, 1, '#9A7BB2'], [34, 10, 9, 1, '#C2A5CF'], [43, 10, 2, 1, '#9A7BB2'],
      [45, 10, 1, 2, '#3E3557'], [3, 11, 1, 1, '#9A7BB2'], [4, 11, 9, 1, '#C2A5CF'], [13, 11, 4, 1, '#9A7BB2'],
      [18, 11, 3, 2, '#3D567D'], [21, 11, 1, 1, '#92F2CF'], [22, 11, 1, 1, '#F4E7D6'], [23, 11, 4, 1, '#92F2CF'],
      [27, 11, 3, 2, '#3D567D'], [31, 11, 3, 1, '#9A7BB2'], [34, 11, 10, 1, '#C2A5CF'], [44, 11, 1, 1, '#9A7BB2'],
      [1, 12, 1, 2, '#3E3557'], [2, 12, 2, 1, '#9A7BB2'], [4, 12, 7, 1, '#C2A5CF'], [11, 12, 6, 1, '#9A7BB2'],
      [21, 12, 6, 1, '#92F2CF'], [31, 12, 4, 1, '#9A7BB2'], [35, 12, 9, 1, '#C2A5CF'], [44, 12, 2, 1, '#9A7BB2'],
      [46, 12, 1, 2, '#3E3557'], [2, 13, 3, 1, '#9A7BB2'], [5, 13, 3, 1, '#C2A5CF'], [8, 13, 10, 1, '#9A7BB2'],
      [18, 13, 1, 1, '#3E3557'], [19, 13, 3, 1, '#3D567D'], [22, 13, 4, 1, '#92F2CF'], [26, 13, 3, 1, '#3D567D'],
      [29, 13, 1, 1, '#3E3557'], [30, 13, 9, 1, '#9A7BB2'], [39, 13, 4, 1, '#C2A5CF'], [43, 13, 3, 1, '#9A7BB2'],
      [0, 14, 1, 6, '#3E3557'], [1, 14, 4, 1, '#9A7BB2'], [5, 14, 1, 1, '#3E3557'], [6, 14, 13, 1, '#9A7BB2'],
      [19, 14, 2, 1, '#3E3557'], [21, 14, 6, 1, '#3D567D'], [27, 14, 2, 1, '#3E3557'], [29, 14, 13, 1, '#9A7BB2'],
      [42, 14, 1, 1, '#3E3557'], [43, 14, 4, 1, '#9A7BB2'], [47, 14, 1, 6, '#3E3557'], [1, 15, 3, 1, '#9A7BB2'],
      [4, 15, 1, 1, '#3E3557'], [5, 15, 1, 1, '#92F2CF'], [6, 15, 1, 1, '#3E3557'], [7, 15, 4, 1, '#9A7BB2'],
      [11, 15, 1, 1, '#3E3557'], [12, 15, 9, 1, '#9A7BB2'], [21, 15, 6, 1, '#3E3557'], [27, 15, 9, 1, '#9A7BB2'],
      [36, 15, 1, 1, '#3E3557'], [37, 15, 4, 1, '#9A7BB2'], [41, 15, 1, 1, '#3E3557'], [42, 15, 1, 1, '#92F2CF'],
      [43, 15, 1, 1, '#3E3557'], [44, 15, 3, 1, '#9A7BB2'], [1, 16, 4, 1, '#9A7BB2'], [5, 16, 1, 1, '#3E3557'],
      [6, 16, 1, 1, '#9A7BB2'], [7, 16, 1, 1, '#674E91'], [8, 16, 2, 1, '#9A7BB2'], [10, 16, 1, 1, '#3E3557'],
      [11, 16, 1, 1, '#92F2CF'], [12, 16, 1, 1, '#3E3557'], [13, 16, 4, 1, '#9A7BB2'], [17, 16, 1, 1, '#3E3557'],
      [18, 16, 4, 1, '#9A7BB2'], [22, 16, 1, 1, '#3E3557'], [23, 16, 1, 1, '#92F2CF'], [24, 16, 1, 1, '#3E3557'],
      [25, 16, 5, 1, '#9A7BB2'], [30, 16, 1, 1, '#3E3557'], [31, 16, 4, 1, '#9A7BB2'], [35, 16, 1, 1, '#3E3557'],
      [36, 16, 1, 1, '#92F2CF'], [37, 16, 1, 1, '#3E3557'], [38, 16, 2, 1, '#9A7BB2'], [40, 16, 1, 1, '#674E91'],
      [41, 16, 1, 1, '#9A7BB2'], [42, 16, 1, 1, '#3E3557'], [43, 16, 4, 1, '#9A7BB2'], [1, 17, 10, 1, '#674E91'],
      [11, 17, 1, 1, '#3E3557'], [12, 17, 3, 1, '#9A7BB2'], [15, 17, 1, 1, '#674E91'], [16, 17, 1, 1, '#3E3557'],
      [17, 17, 1, 1, '#92F2CF'], [18, 17, 1, 1, '#3E3557'], [19, 17, 4, 1, '#674E91'], [23, 17, 1, 1, '#3E3557'],
      [24, 17, 5, 1, '#674E91'], [29, 17, 1, 1, '#3E3557'], [30, 17, 1, 1, '#92F2CF'], [31, 17, 1, 1, '#3E3557'],
      [32, 17, 1, 1, '#674E91'], [33, 17, 3, 1, '#9A7BB2'], [36, 17, 1, 1, '#3E3557'], [37, 17, 10, 1, '#674E91'],
      [1, 18, 16, 1, '#674E91'], [17, 18, 1, 1, '#3E3557'], [18, 18, 12, 1, '#674E91'], [30, 18, 1, 1, '#3E3557'],
      [31, 18, 16, 1, '#674E91'], [1, 19, 46, 1, '#674E91'], [2, 20, 1, 1, '#3E3557'], [3, 20, 42, 1, '#674E91'],
      [45, 20, 2, 1, '#3E3557'], [4, 21, 1, 1, '#674E91'], [5, 21, 2, 1, '#3E3557'], [10, 21, 28, 1, '#674E91'],
      [41, 21, 2, 1, '#3E3557'], [43, 21, 1, 1, '#674E91'], [44, 21, 1, 1, '#3E3557'], [12, 22, 4, 1, '#674E91'],
      [16, 22, 1, 2, '#3E3557'], [17, 22, 2, 1, '#674E91'], [19, 22, 1, 1, '#3E3557'], [20, 22, 8, 1, '#674E91'],
      [28, 22, 1, 1, '#3E3557'], [29, 22, 2, 1, '#674E91'], [31, 22, 1, 2, '#3E3557'], [32, 22, 4, 1, '#674E91'],
      [36, 22, 1, 1, '#3E3557'], [13, 23, 1, 1, '#674E91'], [14, 23, 1, 1, '#3E3557'], [17, 23, 4, 1, '#674E91'],
      [21, 23, 1, 1, '#3E3557'], [22, 23, 4, 1, '#674E91'], [26, 23, 1, 1, '#3E3557'], [27, 23, 4, 1, '#674E91'],
      [34, 23, 1, 1, '#674E91'], [17, 24, 1, 2, '#3E3557'], [18, 24, 2, 2, '#674E91'], [20, 24, 8, 1, '#3E3557'],
      [28, 24, 2, 2, '#674E91'], [30, 24, 1, 2, '#3E3557'], [20, 25, 8, 1, '#F4E7D6'], [18, 26, 1, 2, '#3E3557'],
      [19, 26, 1, 2, '#674E91'], [20, 26, 1, 1, '#3E3557'], [21, 26, 6, 1, '#92F2CF'], [27, 26, 1, 1, '#3E3557'],
      [28, 26, 1, 2, '#674E91'], [29, 26, 1, 2, '#3E3557'], [20, 27, 8, 1, '#3E3557'], [19, 28, 2, 1, '#3E3557'],
      [21, 28, 6, 1, '#674E91'], [27, 28, 2, 1, '#3E3557'], [21, 29, 2, 1, '#3E3557'], [24, 29, 3, 1, '#3E3557'],
    ],
  },
  'vekk-halo': {
    w:48, h:28, beamAt:{x:23,y:26}, speedMin:3.5, speedMax:5.5,
    name:"Vekk Halo", description:"An annular starship with two visible open ring sections and a suspended blue command capsule.", category:"ring_ship",
    rects:[
      [22, 1, 4, 1, '#2D4654'], [20, 2, 2, 1, '#2D4654'], [22, 2, 4, 1, '#6C8B9F'], [26, 2, 2, 1, '#2D4654'],
      [18, 3, 2, 1, '#2D4654'], [20, 3, 2, 1, '#6C8B9F'], [22, 3, 4, 1, '#2D4654'], [26, 3, 2, 1, '#6C8B9F'],
      [28, 3, 2, 1, '#2D4654'], [17, 4, 2, 1, '#2D4654'], [19, 4, 1, 1, '#6C8B9F'], [20, 4, 2, 1, '#2D4654'],
      [22, 4, 2, 1, '#E3F1E5'], [24, 4, 2, 1, '#436EAB'], [26, 4, 2, 1, '#2D4654'], [28, 4, 1, 1, '#6C8B9F'],
      [29, 4, 2, 1, '#2D4654'], [11, 5, 7, 1, '#2D4654'], [18, 5, 2, 1, '#6C8B9F'], [20, 5, 1, 1, '#2D4654'],
      [21, 5, 1, 1, '#E3F1E5'], [22, 5, 2, 1, '#436EAB'], [24, 5, 2, 1, '#E3F1E5'], [26, 5, 2, 1, '#436EAB'],
      [28, 5, 1, 2, '#2D4654'], [29, 5, 1, 2, '#6C8B9F'], [30, 5, 7, 1, '#2D4654'], [8, 6, 3, 1, '#2D4654'],
      [11, 6, 6, 1, '#8FADB8'], [17, 6, 1, 1, '#2D4654'], [18, 6, 1, 2, '#6C8B9F'], [19, 6, 1, 2, '#2D4654'],
      [20, 6, 8, 1, '#436EAB'], [30, 6, 1, 1, '#2D4654'], [31, 6, 6, 1, '#8FADB8'], [37, 6, 3, 1, '#2D4654'],
      [6, 7, 2, 1, '#2D4654'], [8, 7, 3, 1, '#8FADB8'], [11, 7, 7, 1, '#2D4654'], [20, 7, 9, 1, '#436EAB'],
      [29, 7, 8, 1, '#2D4654'], [37, 7, 3, 1, '#8FADB8'], [40, 7, 2, 1, '#2D4654'], [4, 8, 2, 1, '#2D4654'],
      [6, 8, 2, 1, '#8FADB8'], [8, 8, 3, 1, '#2D4654'], [11, 8, 5, 1, '#6C8B9F'], [16, 8, 1, 1, '#2D4654'],
      [17, 8, 1, 1, '#6C8B9F'], [18, 8, 1, 1, '#2D4654'], [19, 8, 10, 1, '#436EAB'], [29, 8, 1, 1, '#2D4654'],
      [30, 8, 1, 1, '#6C8B9F'], [31, 8, 1, 1, '#2D4654'], [32, 8, 5, 1, '#6C8B9F'], [37, 8, 3, 1, '#2D4654'],
      [40, 8, 2, 1, '#8FADB8'], [42, 8, 2, 1, '#2D4654'], [3, 9, 1, 1, '#2D4654'], [4, 9, 2, 1, '#8FADB8'],
      [6, 9, 2, 1, '#2D4654'], [8, 9, 4, 1, '#6C8B9F'], [12, 9, 5, 1, '#2D4654'], [17, 9, 2, 2, '#6C8B9F'],
      [19, 9, 1, 2, '#2D4654'], [20, 9, 8, 2, '#436EAB'], [28, 9, 1, 2, '#2D4654'], [29, 9, 2, 2, '#6C8B9F'],
      [31, 9, 5, 1, '#2D4654'], [36, 9, 4, 1, '#6C8B9F'], [40, 9, 2, 1, '#2D4654'], [42, 9, 2, 1, '#8FADB8'],
      [44, 9, 1, 1, '#2D4654'], [2, 10, 1, 1, '#2D4654'], [3, 10, 2, 1, '#8FADB8'], [5, 10, 1, 1, '#2D4654'],
      [6, 10, 4, 1, '#6C8B9F'], [10, 10, 2, 1, '#2D4654'], [16, 10, 1, 7, '#2D4654'], [31, 10, 1, 7, '#2D4654'],
      [36, 10, 2, 1, '#2D4654'], [38, 10, 4, 1, '#6C8B9F'], [42, 10, 1, 1, '#2D4654'], [43, 10, 2, 1, '#8FADB8'],
      [45, 10, 1, 1, '#2D4654'], [1, 11, 1, 1, '#2D4654'], [2, 11, 2, 1, '#8FADB8'], [4, 11, 1, 1, '#2D4654'],
      [5, 11, 3, 1, '#6C8B9F'], [8, 11, 2, 1, '#2D4654'], [17, 11, 3, 1, '#6C8B9F'], [20, 11, 8, 1, '#2D4654'],
      [28, 11, 3, 1, '#6C8B9F'], [38, 11, 2, 1, '#2D4654'], [40, 11, 3, 1, '#6C8B9F'], [43, 11, 1, 1, '#2D4654'],
      [44, 11, 2, 1, '#8FADB8'], [46, 11, 1, 1, '#2D4654'], [0, 12, 1, 4, '#2D4654'], [1, 12, 2, 3, '#8FADB8'],
      [3, 12, 1, 3, '#2D4654'], [4, 12, 3, 3, '#6C8B9F'], [7, 12, 1, 3, '#2D4654'], [17, 12, 14, 2, '#6C8B9F'],
      [40, 12, 1, 3, '#2D4654'], [41, 12, 3, 3, '#6C8B9F'], [44, 12, 1, 3, '#2D4654'], [45, 12, 2, 3, '#8FADB8'],
      [47, 12, 1, 4, '#2D4654'], [17, 14, 3, 1, '#6C8B9F'], [20, 14, 8, 2, '#2D4654'], [28, 14, 3, 1, '#6C8B9F'],
      [1, 15, 3, 1, '#8FADB8'], [4, 15, 1, 1, '#2D4654'], [5, 15, 3, 1, '#6C8B9F'], [8, 15, 2, 1, '#2D4654'],
      [17, 15, 1, 1, '#4D6D81'], [18, 15, 2, 1, '#6C8B9F'], [28, 15, 2, 1, '#6C8B9F'], [30, 15, 1, 1, '#4D6D81'],
      [38, 15, 2, 1, '#2D4654'], [40, 15, 3, 1, '#6C8B9F'], [43, 15, 1, 1, '#2D4654'], [44, 15, 3, 1, '#8FADB8'],
      [0, 16, 2, 1, '#2D4654'], [2, 16, 3, 1, '#8FADB8'], [5, 16, 1, 1, '#2D4654'], [6, 16, 4, 1, '#6C8B9F'],
      [10, 16, 2, 1, '#2D4654'], [17, 16, 2, 1, '#4D6D81'], [19, 16, 10, 1, '#6C8B9F'], [29, 16, 2, 1, '#4D6D81'],
      [36, 16, 2, 1, '#2D4654'], [38, 16, 4, 1, '#6C8B9F'], [42, 16, 1, 1, '#2D4654'], [43, 16, 2, 1, '#8FADB8'],
      [45, 16, 3, 1, '#2D4654'], [0, 17, 1, 2, '#2D4654'], [1, 17, 1, 1, '#4D6D81'], [2, 17, 2, 1, '#2D4654'],
      [4, 17, 2, 1, '#C3DBDA'], [6, 17, 2, 1, '#2D4654'], [8, 17, 4, 1, '#6C8B9F'], [12, 17, 5, 1, '#2D4654'],
      [17, 17, 14, 2, '#4D6D81'], [31, 17, 5, 1, '#2D4654'], [36, 17, 4, 1, '#6C8B9F'], [40, 17, 2, 1, '#2D4654'],
      [42, 17, 2, 1, '#C3DBDA'], [44, 17, 1, 1, '#2D4654'], [45, 17, 2, 1, '#4D6D81'], [47, 17, 1, 3, '#2D4654'],
      [1, 18, 3, 1, '#4D6D81'], [4, 18, 1, 1, '#F3CB65'], [5, 18, 1, 1, '#2D4654'], [6, 18, 2, 1, '#C3DBDA'],
      [8, 18, 3, 1, '#2D4654'], [11, 18, 6, 1, '#6C8B9F'], [31, 18, 6, 1, '#6C8B9F'], [37, 18, 2, 1, '#2D4654'],
      [39, 18, 3, 1, '#C3DBDA'], [42, 18, 1, 1, '#2D4654'], [43, 18, 1, 1, '#F3CB65'], [44, 18, 3, 1, '#4D6D81'],
      [0, 19, 2, 1, '#2D4654'], [2, 19, 4, 1, '#4D6D81'], [6, 19, 2, 1, '#2D4654'], [8, 19, 3, 1, '#C3DBDA'],
      [11, 19, 6, 1, '#2D4654'], [17, 19, 1, 1, '#6C8B9F'], [18, 19, 12, 2, '#4D6D81'], [30, 19, 1, 1, '#6C8B9F'],
      [31, 19, 6, 1, '#2D4654'], [37, 19, 2, 1, '#C3DBDA'], [39, 19, 3, 1, '#2D4654'], [42, 19, 5, 1, '#4D6D81'],
      [2, 20, 2, 1, '#2D4654'], [4, 20, 6, 1, '#4D6D81'], [10, 20, 1, 1, '#2D4654'], [11, 20, 7, 1, '#C3DBDA'],
      [30, 20, 7, 1, '#C3DBDA'], [37, 20, 1, 1, '#2D4654'], [38, 20, 7, 1, '#4D6D81'], [45, 20, 2, 1, '#2D4654'],
      [4, 21, 2, 1, '#2D4654'], [6, 21, 5, 1, '#4D6D81'], [11, 21, 1, 1, '#F3CB65'], [12, 21, 3, 1, '#4D6D81'],
      [15, 21, 13, 1, '#2D4654'], [28, 21, 1, 1, '#4D6D81'], [29, 21, 3, 1, '#2D4654'], [32, 21, 4, 1, '#4D6D81'],
      [36, 21, 1, 1, '#F3CB65'], [37, 21, 5, 1, '#4D6D81'], [42, 21, 3, 1, '#2D4654'], [6, 22, 4, 1, '#2D4654'],
      [10, 22, 8, 1, '#4D6D81'], [18, 22, 1, 1, '#2D4654'], [19, 22, 9, 1, '#354B64'], [28, 22, 2, 1, '#2D4654'],
      [30, 22, 8, 1, '#4D6D81'], [38, 22, 4, 1, '#2D4654'], [10, 23, 9, 1, '#2D4654'], [19, 23, 2, 1, '#354B64'],
      [21, 23, 6, 1, '#2D4654'], [27, 23, 1, 2, '#354B64'], [28, 23, 10, 1, '#2D4654'], [19, 24, 1, 2, '#2D4654'],
      [20, 24, 1, 2, '#354B64'], [21, 24, 1, 1, '#2D4654'], [22, 24, 4, 1, '#E3F1E5'], [26, 24, 1, 1, '#2D4654'],
      [28, 24, 1, 1, '#2D4654'], [21, 25, 7, 1, '#2D4654'], [20, 26, 3, 1, '#2D4654'], [24, 26, 4, 1, '#2D4654'],
    ],
  },
};

// Core sprite renderer — context-agnostic so the DEV review panel can call it too.
// x/y = canvas position of sprite bottom-centre. s = scale factor (px per sprite unit).
function _drawTankSprite(ctx, sprite, x, y, colour, angle, s) {
  const { w, h, pivotCol, pivotRow, rects } = sprite;
  const facingLeft = angle > 90;
  const rad = angle * Math.PI / 180;

  x = Math.round(x); y = Math.round(y);

  ctx.save();
  ctx.translate(x, 0);
  ctx.scale(facingLeft ? -1 : 1, 1);   // mirror around tank centre for left-facing aim
  ctx.translate(-x, 0);

  const ox = x - (w / 2) * s;   // sprite left edge
  const oy = y - h * s;          // sprite top edge (tank.y = ground = sprite bottom)

  for (const [col, row, rw, rh, ck] of rects) {
    ctx.fillStyle = ck === 'K' ? '#242424' : colour;
    ctx.fillRect(ox + col * s, oy + row * s, rw * s, rh * s);
  }

  // ── Barrel — rotated around pivot, drawn on top of sprite ────────────────
  const pivotX = ox + (pivotCol + 0.5) * s;
  const pivotY = oy + (pivotRow + 0.5) * s;

  ctx.save();
  ctx.translate(pivotX, pivotY);
  // aimInternal: 90° = straight up. Mirror flips the angle for left-facing.
  ctx.rotate(facingLeft ? -(Math.PI / 2 - rad) : (Math.PI / 2 - rad));

  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(-1.5 * s,      0);   // root left
  ctx.lineTo( 1.5 * s,      0);   // root right
  ctx.lineTo( 1.0 * s, -24 * s);  // muzzle right (tapered)
  ctx.lineTo(-1.0 * s, -24 * s);  // muzzle left
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(-2.8 * s, -24 * s, 5.6 * s, 3.5 * s);  // muzzle brake

  ctx.restore();
  ctx.restore();
}

// Game-facing wrapper — uses G.ctx and auto-scales to canvas width.
// player is optional; falls back to m3-stuart if no tankSpriteId assigned (#630).
function drawTankBody(x, y, colour, angle, player) {
  const spriteId = player?.tankSpriteId ?? 'm3-stuart';
  const sprite   = TANK_SPRITES[spriteId] ?? TANK_SPRITES['m3-stuart'];
  // Normalize all sprites to the reference width of 32px at canvas=1000 so that
  // sprites with larger native w values don't render proportionally wider on screen.
  // Removing the old Math.max(1.0, …) floor lets size scale down correctly on small canvases.
  const TANK_REF_W = 32;  // reference width (was tank1.w — tank1 commented out in #630)
  const s = Math.min(1.25, G.canvas.width / 1000) * (TANK_REF_W / sprite.w);
  _drawTankSprite(G.ctx, sprite, x, y, colour, angle, s);
}

// DEV review panel helper — draws one sprite to an arbitrary canvas element.
// Sets canvas dimensions automatically to fit the sprite + barrel at given scale.
function renderTankSpriteToCanvas(canvasEl, spriteId, colour, angle, s) {
  const sprite  = TANK_SPRITES[spriteId] ?? TANK_SPRITES['m3-stuart'];
  const barrelH = 24 * s;
  const pad     = 4;
  canvasEl.width  = Math.ceil(sprite.w * s) + pad * 2;
  canvasEl.height = Math.ceil(sprite.h * s + barrelH) + pad * 2;
  const ctx = canvasEl.getContext('2d');
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
  _drawTankSprite(ctx, sprite, canvasEl.width / 2, canvasEl.height - pad, colour, angle, s);
}

// Render a balloon sprite + basket onto an off-screen canvas for the DEV review panel.
function renderBalloonSpriteToCanvas(canvasEl, spriteId, s) {
  const sprite   = BALLOON_SPRITES[spriteId];
  if (!sprite) return;
  const basketH  = 10;
  const basketGap = 6;
  const pad      = 10;
  const W        = Math.ceil(sprite.w * s) + pad * 2;
  const H        = Math.ceil((sprite.h + basketGap + basketH) * s) + pad * 2;
  canvasEl.width  = W;
  canvasEl.height = H;
  const ctx = canvasEl.getContext('2d');
  // Sky background
  ctx.fillStyle = '#5ba3d4';
  ctx.fillRect(0, 0, W, H);

  const originX = pad;
  const originY = pad;
  // Draw sprite rects
  for (const [col, row, rw, rh, colour] of sprite.rects) {
    ctx.fillStyle = colour;
    ctx.fillRect((originX + col) * s, (originY + row) * s, rw * s, rh * s);
  }
  // Basket position
  const basketW  = 14;
  const basketY  = originY + sprite.h + basketGap;
  const bxCenter = originX + sprite.w / 2;
  // Ropes
  const halfW = sprite.w / 2;
  ctx.strokeStyle = 'rgba(90,55,10,0.80)';
  ctx.lineWidth   = 0.9 * s;
  for (const anchor of sprite.ropeAnchors) {
    const ax = (originX + anchor.x) * s;
    const ay = (originY + anchor.y) * s;
    const targetX = anchor.x < halfW
      ? (bxCenter - basketW * 0.5) * s
      : (bxCenter + basketW * 0.5) * s;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(targetX, basketY * s);
    ctx.stroke();
    // Anchor dot
    ctx.fillStyle = '#00cc00';
    ctx.fillRect(ax - 1.5 * s, ay - 1.5 * s, 3 * s, 3 * s);
  }
  // Basket
  ctx.fillStyle = '#7a5215';
  ctx.fillRect((bxCenter - basketW / 2) * s, basketY * s, basketW * s, basketH * s);
  ctx.strokeStyle = 'rgba(0,0,0,0.40)';
  ctx.lineWidth = 1 * s;
  ctx.strokeRect((bxCenter - basketW / 2) * s, basketY * s, basketW * s, basketH * s);
}

// Render a plane sprite onto a canvas for the DEV review panel.
// flip: 1 = right-facing, -1 = left-facing.
function renderPlaneSpriteToCanvas(canvasEl, spriteId, s, flip) {
  const sprite = AIRPLANE_SPRITES[spriteId];
  if (!sprite) return;
  const pad   = 10;
  const W     = Math.ceil(sprite.w * s) + pad * 2;
  const H     = Math.ceil(sprite.h * s) + pad * 2;
  canvasEl.width  = W;
  canvasEl.height = H;
  const ctx = canvasEl.getContext('2d');
  // Sky background
  ctx.fillStyle = '#5ba3d4';
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  const cx = W / 2;
  const cy = H / 2;
  ctx.translate(cx, cy);
  if (flip < 0) ctx.scale(-1, 1);

  const ox = -Math.round(sprite.w / 2);
  const oy = -Math.round(sprite.h / 2);
  for (const [col, row, rw, rh, colour] of sprite.rects) {
    ctx.fillStyle = colour;
    ctx.fillRect((ox + col) * s, (oy + row) * s, rw * s, rh * s);
  }
  // Propeller marker
  if (sprite.propellerAt) {
    const ppx = (ox + sprite.propellerAt.x) * s;
    const ppy = (oy + sprite.propellerAt.y) * s;
    ctx.strokeStyle = 'rgba(60,60,60,0.85)';
    ctx.lineWidth = 2 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ppx, ppy - 8 * s);
    ctx.lineTo(ppx, ppy + 8 * s);
    ctx.stroke();
    ctx.fillStyle = '#ff6600';
    ctx.beginPath();
    ctx.arc(ppx, ppy, 2.5 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  // Banner attachment marker
  if (sprite.bannerAt) {
    const bpx = (ox + sprite.bannerAt.x) * s;
    const bpy = (oy + sprite.bannerAt.y) * s;
    ctx.fillStyle = '#ffe000';
    ctx.beginPath();
    ctx.arc(bpx, bpy, 2.5 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// Render an alien sprite onto a canvas for the DEV review panel.
function renderAlienSpriteToCanvas(canvasEl, spriteId, s) {
  const sprite = ALIEN_SPRITES[spriteId];
  if (!sprite) return;
  const pad = 10;
  const W   = Math.ceil(sprite.w * s) + pad * 2;
  const H   = Math.ceil(sprite.h * s) + pad * 2;
  canvasEl.width  = W;
  canvasEl.height = H;
  const ctx = canvasEl.getContext('2d');
  // Space background
  ctx.fillStyle = '#0d0d1a';
  ctx.fillRect(0, 0, W, H);

  const originX = pad / 2;
  const originY = pad / 2;
  for (const [col, row, rw, rh, colour] of sprite.rects) {
    ctx.fillStyle = colour;
    ctx.fillRect((originX + col) * s, (originY + row) * s, rw * s, rh * s);
  }
  // Beam origin marker
  if (sprite.beamAt) {
    const bx = (originX + sprite.beamAt.x) * s;
    const by = (originY + sprite.beamAt.y) * s;
    ctx.fillStyle = '#00ff88';
    ctx.beginPath();
    ctx.arc(bx, by, 2.5 * s, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Map chuteReduction (0.5–1.0) to a canopy scale multiplier (#617)
// 0.5 → 0.65×  (Emergency Parachute — smallest canopy)
// 0.8 → 0.85×  (Standard / Smart Parachute)
// 1.0 → 1.0×   (Mark 2 variants — largest canopy, baseline)
function chuteScale(reduction) {
  if (reduction <= 0.5) return 0.65;
  if (reduction >= 1.0) return 1.0;
  return 0.65 + (reduction - 0.5) / 0.5 * 0.35;
}

function drawParachute(x, y, colour, canopyRx, canopyRy, sway) {
  const topY    = y - canopyRy - 42;   // top of canopy above the tank
  const centreX = x + sway;

  // Canopy fill — semi-transparent white with a colour tint at the crown
  const grad = G.ctx.createRadialGradient(centreX, topY + canopyRy * 0.3, 0, centreX, topY + canopyRy * 0.5, canopyRx);
  grad.addColorStop(0, colour);
  grad.addColorStop(0.4, 'rgba(255,255,255,0.90)');
  grad.addColorStop(1, 'rgba(255,255,255,0.65)');

  G.ctx.save();
  G.ctx.beginPath();
  G.ctx.ellipse(centreX, topY + canopyRy, canopyRx, canopyRy, 0, Math.PI, 0);
  G.ctx.closePath();
  G.ctx.fillStyle = grad;
  G.ctx.fill();

  // Panel dividers (3 ribs on the visible face)
  G.ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  G.ctx.lineWidth = 1;
  for (let i = -1; i <= 1; i++) {
    const ribX = centreX + (canopyRx * 0.45) * i;
    G.ctx.beginPath();
    G.ctx.moveTo(ribX, topY + canopyRy);
    G.ctx.quadraticCurveTo(centreX + (canopyRx * 0.15) * i, topY + canopyRy * 0.4, centreX, topY + canopyRy * 0.1);
    G.ctx.stroke();
  }

  // Canopy outline
  G.ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  G.ctx.lineWidth = 1.2;
  G.ctx.beginPath();
  G.ctx.ellipse(centreX, topY + canopyRy, canopyRx, canopyRy, 0, Math.PI, 0);
  G.ctx.closePath();
  G.ctx.stroke();

  // 4 ropes from canopy rim corners down to tank top
  const ropeAnchors = [-0.9, -0.4, 0.4, 0.9];
  G.ctx.strokeStyle = 'rgba(200,200,200,0.75)';
  G.ctx.lineWidth = 0.8;
  ropeAnchors.forEach(t => {
    G.ctx.beginPath();
    G.ctx.moveTo(centreX + canopyRx * t, topY + canopyRy);
    G.ctx.lineTo(x, y - 18);
    G.ctx.stroke();
  });

  G.ctx.restore();
}

function drawBombs() {
  if (!G.bombsInFlight.length) return;
  G.ctx.save();
  G.bombsInFlight.forEach(b => {
    // Draw fading trail behind the projectile (#584)
    if (b.trail && b.trail.length > 1) {
      b.trail.forEach((pt, i) => {
        const alpha = (1 - i / b.trail.length) * 0.7;
        G.ctx.globalAlpha = alpha;
        G.ctx.fillStyle = '#ff6600';
        G.ctx.beginPath();
        G.ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
        G.ctx.fill();
      });
      G.ctx.globalAlpha = 1;
    }
    // Draw the projectile itself
    G.ctx.beginPath();
    G.ctx.arc(b.bx, b.by, 5, 0, Math.PI * 2);
    G.ctx.fillStyle = '#ff4400';
    G.ctx.fill();
  });
  G.ctx.restore();
}

function drawTanks() {
  if (G.state === 'BOMBING') return;  // tanks hidden during Post Apocalypse bombing run
  const lopa = getLabelOpacity();

  // Build a per-tank dropper lookup (only non-done entries) for precise parachute drawing
  const dropperByTank = new Map();
  G.droppers.forEach(d => { if (!d.done) dropperByTank.set(d.tank, d); });
  // Build a quick lookup of which players are actively falling with chute
  const fallerChuteSet = new Set(G.fallers.filter(f => !f.done && f.p.activeChuteId && Weapons.get(f.p.activeChuteId) && (f.p.inventory[f.p.activeChuteId] > 0)).map(f => f.p));

  G.players.forEach(p => {
    if (!p.alive) return;

    p.tankRoster.forEach((tank, ti) => {
      if (tank.hp <= 0 && !p.burning) return;
      if (!tank.alive && !p.burning) return;

      const x = tank.x, y = tank.y;
      const isActiveTank = G.state === 'AIM' && G.players[G.activeIdx] === p && ti === p.activeTankIdx;
      const angle = isActiveTank ? G.aimInternal : (tank.angle || 90);

      // Teleporter fade: _teleportAlpha is set during the swap animation
      const teleAlpha = (tank._teleportAlpha !== undefined) ? tank._teleportAlpha : 1;
      // Dev drag: render dragged tank at 60% opacity to signal active repositioning (#596)
      const isDragging = G.devMode && G.devDrag && G.devDrag.tank === tank;
      if (teleAlpha < 1 || isDragging) {
        G.ctx.save();
        G.ctx.globalAlpha = (isDragging ? 0.6 : 1) * teleAlpha;
      }

      // Find this specific tank's dropper — per-tank so every roster tank gets its own parachute
      const dropper = dropperByTank.get(tank) || null;

      if (dropper) {
        const sway = Math.sin(dropper.wobblePhase) * 5;
        drawParachute(x, y, p.colour, 26, 16, sway);
      }

      // Draw parachute during fall damage with equipped chute (#617: scale by chuteReduction)
      if (fallerChuteSet.has(p) && ti === p.activeTankIdx) {
        const sway = Math.sin(Date.now() * 0.005) * 4;
        const reduction = (p.activeChuteId && Weapons.get(p.activeChuteId)?.chuteReduction) ?? 1.0;
        const sc = chuteScale(reduction);
        drawParachute(x, y, p.colour, 24 * sc, 14 * sc, sway);
      }

      // #533: Draw parachute while tank is in toss/airborne state with chute deployed (#617: scale by chuteReduction)
      if (tank.airborne?.parachute) {
        const sway = Math.sin(Date.now() * 0.005) * 4;
        const reduction = (p.activeChuteId && Weapons.get(p.activeChuteId)?.chuteReduction) ?? 1.0;
        const sc = chuteScale(reduction);
        drawParachute(x, y, p.colour, 24 * sc, 14 * sc, sway);
      }

      drawTankBody(x, y, p.colour, angle, p);

      // Draw burning flames
      if (p.burning && ti === p.activeTankIdx) {
        drawBurningFlames(x, y);
      }

      // Draw per-tank shield bubble (#271)
      if (tank.activeShieldId && tank.shieldStrength > 0 && tank.alive) {
        drawShieldBubble(x, y, tank.shieldStrength, tank.activeShieldId);
      }

      if (teleAlpha < 1 || isDragging) G.ctx.restore();

      // Name label and HP bar — fades after 5 s, Shift to reveal
      if (lopa > 0) {
        G.ctx.save();
        G.ctx.globalAlpha = lopa * teleAlpha;

        // Scale UI elements with canvas size (baseline 800 px wide)
        const sc   = Math.min(2, Math.max(1, G.canvas.width / 800));
        const barW = Math.round(44 * sc);
        const barH = Math.round(6  * sc);
        const barY = y - Math.round(40 * sc);

        // HP bar
        G.ctx.fillStyle = '#222';
        G.ctx.fillRect(x - barW / 2, barY, barW, barH);
        G.ctx.fillStyle = tank.hp > 50 ? '#60e060' : tank.hp > 25 ? '#e0c060' : '#e06060';
        G.ctx.fillRect(x - barW / 2, barY, barW * (tank.hp / 100), barH);

        // Per-tank shield HP bar — below shield bubble, SHIFT-triggered (#272)
        if (tank.activeShieldId && tank.shieldStrength > 0) {
          const PX_PER_M_S = G.canvas.width / 1000;
          const shieldR = PX_PER_M_S * 22;
          const sbY = y - 5 + shieldR + Math.round(5 * sc);  // just below shield bubble
          const str = tank.shieldStrength;
          G.ctx.fillStyle = '#222';
          G.ctx.fillRect(x - barW / 2, sbY, barW, barH);
          G.ctx.fillStyle = str > 50 ? '#a060ff' : str > 20 ? '#e0a040' : '#e05050';
          G.ctx.fillRect(x - barW / 2, sbY, barW * (str / 100), barH);
        }

        // Name labels — tank name + team name shown on every tank
        G.ctx.textAlign = 'center';
        G.ctx.shadowColor = '#090d1c';
        G.ctx.shadowBlur = 3 * sc;
        G.ctx.shadowOffsetY = sc;
        if (tank.name) {
          G.ctx.font = `${Math.round(13 * sc)}px Courier New`;
          G.ctx.fillStyle = isActiveTank ? p.colour : 'rgba(255,255,255,0.75)';
          G.ctx.fillText(tank.name, x, barY - Math.round(5 * sc));
        }
        G.ctx.font = `${Math.round(11 * sc)}px Courier New`;
        G.ctx.fillStyle = isActiveTank ? p.colour : 'rgba(255,255,255,0.45)';
        G.ctx.fillText(p.name, x, barY - Math.round(5 * sc) - Math.round(14 * sc));

        G.ctx.restore();
      }
    });
  });
}

// ── Destroyed Tank Hulls (#369) ───────────────────────────────────────────────
// Draw all DTHs: tank sprite rects in #444444, compressed to 60% height, no barrel.
function drawDestroyedHulls() {
  if (!G.destroyedHulls || !G.destroyedHulls.length) return;
  const s = Math.min(1.25, Math.max(1.0, G.canvas.width / 1000));
  const HEIGHT_CRUSH = 0.6;
  for (const dth of G.destroyedHulls) {
    const sprite = TANK_SPRITES[dth.spriteId] ?? TANK_SPRITES['m3-stuart'];
    const { w, h, rects } = sprite;
    const x = Math.round(dth.x);
    const y = Math.round(dth.y);
    const ox = x - (w / 2) * s;
    const oy = y - h * s * HEIGHT_CRUSH;
    G.ctx.save();
    G.ctx.globalAlpha = 0.85;
    for (const [col, row, rw, rh] of rects) {
      G.ctx.fillStyle = '#444444';
      G.ctx.fillRect(ox + col * s, oy + row * s * HEIGHT_CRUSH, rw * s, rh * s * HEIGHT_CRUSH);
    }
    G.ctx.restore();
  }
}

// ── Supply Crates (landed, terrain-sitting) (#369) ────────────────────────────
// Draws supply crates that have landed on the terrain waiting for pickup.
function drawSupplyCrates() {
  if (!G.supplyCrates || !G.supplyCrates.length) return;
  for (const crate of G.supplyCrates) {
    if (crate.collected) continue;
    const cx = Math.round(crate.x);
    const cy = Math.round(crate.y);
    G.ctx.save();
    if (!crate.landed) {
      // Parachute canopy (still falling — same as dropCrates supply style)
      G.ctx.fillStyle = 'rgba(255,255,220,0.72)';
      G.ctx.strokeStyle = 'rgba(180,160,80,0.9)';
      G.ctx.lineWidth = 1.2;
      G.ctx.beginPath();
      G.ctx.arc(cx, cy - 24, 14, Math.PI, 0);
      G.ctx.fill();
      G.ctx.stroke();
      G.ctx.strokeStyle = 'rgba(180,160,80,0.75)';
      G.ctx.lineWidth = 0.8;
      G.ctx.beginPath();
      G.ctx.moveTo(cx - 14, cy - 24); G.ctx.lineTo(cx - 5, cy - 8);
      G.ctx.moveTo(cx,      cy - 38); G.ctx.lineTo(cx,     cy - 8);
      G.ctx.moveTo(cx + 14, cy - 24); G.ctx.lineTo(cx + 5, cy - 8);
      G.ctx.stroke();
    }
    // Crate body (always shown)
    G.ctx.fillStyle = '#8b6914';
    G.ctx.fillRect(cx - 7, cy - 10, 14, 10);
    G.ctx.strokeStyle = '#5a4000';
    G.ctx.lineWidth = 1.2;
    G.ctx.strokeRect(cx - 7, cy - 10, 14, 10);
    G.ctx.strokeStyle = '#5a4000';
    G.ctx.lineWidth = 0.8;
    G.ctx.beginPath();
    G.ctx.moveTo(cx, cy - 10); G.ctx.lineTo(cx, cy);
    G.ctx.moveTo(cx - 7, cy - 5); G.ctx.lineTo(cx + 7, cy - 5);
    G.ctx.stroke();
    G.ctx.restore();
  }
}

// ── Loot Boxes (#371) ──────────────────────────────────────────────────────────
// Same shape as supply crate but with gold/yellow tint.
function drawLootBoxes() {
  if (!G.lootBoxes || !G.lootBoxes.length) return;
  for (const box of G.lootBoxes) {
    if (box.collected) continue;
    const cx = Math.round(box.x);
    const cy = Math.round(box.y);
    G.ctx.save();
    // Draw parachute if airborne
    if (!box.landed) {
      G.ctx.fillStyle = 'rgba(255,220,0,0.72)';
      G.ctx.strokeStyle = 'rgba(200,168,0,0.9)';
      G.ctx.lineWidth = 1.2;
      G.ctx.beginPath();
      G.ctx.arc(cx, cy - 24, 14, Math.PI, 0);
      G.ctx.fill();
      G.ctx.stroke();
      G.ctx.strokeStyle = 'rgba(200,168,0,0.75)';
      G.ctx.lineWidth = 0.8;
      G.ctx.beginPath();
      G.ctx.moveTo(cx - 14, cy - 24); G.ctx.lineTo(cx - 5, cy - 8);
      G.ctx.moveTo(cx,      cy - 38); G.ctx.lineTo(cx,     cy - 8);
      G.ctx.moveTo(cx + 14, cy - 24); G.ctx.lineTo(cx + 5, cy - 8);
      G.ctx.stroke();
    }
    // Gold box body
    G.ctx.fillStyle = '#c8a800';
    G.ctx.fillRect(cx - 7, cy - 10, 14, 10);
    G.ctx.strokeStyle = '#7a6400';
    G.ctx.lineWidth = 1.2;
    G.ctx.strokeRect(cx - 7, cy - 10, 14, 10);
    G.ctx.strokeStyle = '#7a6400';
    G.ctx.lineWidth = 0.8;
    G.ctx.beginPath();
    G.ctx.moveTo(cx, cy - 10); G.ctx.lineTo(cx, cy);
    G.ctx.moveTo(cx - 7, cy - 5); G.ctx.lineTo(cx + 7, cy - 5);
    G.ctx.stroke();
    // Star marker
    G.ctx.fillStyle = '#fff8d0';
    G.ctx.font = 'bold 8px sans-serif';
    G.ctx.textAlign = 'center';
    G.ctx.fillText('★', cx, cy - 3);
    G.ctx.restore();
  }
}

export {
  generateBackground,
  generateStaticBgClouds,
  drawSky,
  updateClouds,
  drawBalloon,
  drawPlane,
  drawAlienShip,
  drawBalloons,
  drawDropCrates,
  drawMessages,
  drawParticles,
  drawWindsock,
  getLabelOpacity,
  drawShieldBubble,
  drawFuelIndicator,
  drawCharredTerrain,
  drawBurningFlames,
  drawSweeps,
  drawMines,
  drawMud,
  drawNapalmLayer,
  spawnMushroomCloud,
  drawMushroomCloud,
  drawMushrooms,
  redraw,
  drawActiveTankMarker,
  drawTankBody,
  drawParachute,
  chuteScale,
  drawTanks,
  drawBombs,
  MUSHROOM_SCALES,
  TANK_SPRITES,
  BALLOON_SPRITES,
  AIRPLANE_SPRITES,
  ALIEN_SPRITES,
  renderTankSpriteToCanvas,
  renderBalloonSpriteToCanvas,
  renderPlaneSpriteToCanvas,
  renderAlienSpriteToCanvas,
  drawDestroyedHulls,
  drawSupplyCrates,
  drawLootBoxes,
};
