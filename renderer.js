// Scorched Again — renderer
// All draw/render functions. Imports G (mutable state), Terrain, Weapons, Physics.

import { G } from './state.js';
import * as Terrain from './terrain.js';
import * as Weapons from './weapons.js';
import * as Physics from './physics.js';

function generateBackground() {
  const types = ['stars', 'sunny', 'stormy'];
  const sel   = document.getElementById('opt-background');
  const pref  = sel ? sel.value : 'random';
  G.bgType = pref === 'random' ? types[Math.floor(Math.random() * 3)] : pref;
  // Backward compat: 'cloudy' -> 'stormy'
  if (G.bgType === 'cloudy') G.bgType = 'stormy';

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

      // Body row — overlapping circles spread horizontally
      for (let i = 0; i < n; i++) {
        const spread = (i - (n - 1) / 2) * base * 1.1;
        puffs.push({
          dx:  spread + (Math.random() - 0.5) * base * 0.3,
          dy:  (Math.random() - 0.5) * base * 0.25,
          r:   base * (0.75 + Math.random() * 0.5),
          lit: 0.95 + Math.random() * 0.05,  // bright top-body puffs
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
          lit: 1.0,  // brightest at the top
        });
      }

      // Underside wisps — slightly grey/darker
      const wisps = Math.floor(Math.random() * 3);
      for (let i = 0; i < wisps; i++) {
        puffs.push({
          dx:  (Math.random() - 0.5) * base * n * 0.7,
          dy:  base * (0.35 + Math.random() * 0.3),
          r:   base * (0.25 + Math.random() * 0.2),
          lit: 0.80 + Math.random() * 0.08,  // slightly grey underneath
        });
      }

      // Tag clouds for rendering style
      const isStormy = G.bgType === 'stormy';
      const isNight  = G.bgType === 'stars';
      const baseAlpha = isStormy ? 0.70 + Math.random() * 0.20
                      : isNight  ? 0.30 + Math.random() * 0.15
                      :            0.82 + Math.random() * 0.14;
      const maxR = puffs.reduce((m, p) => Math.max(m, Math.abs(p.dx) + p.r), 0);
      return { x, y, puffs, alpha: baseAlpha, maxR, stormy: isStormy, night: isNight };
    });
  } else {
    G.bgClouds = [];
  }
}

function drawSky() {
  const sky = G.ctx.createLinearGradient(0, 0, 0, G.canvas.height);
  if (G.bgType === 'stars') {
    sky.addColorStop(0, '#0a0a1a');
    sky.addColorStop(1, '#1a1a3a');
  } else if (G.bgType === 'stormy') {
    sky.addColorStop(0,   '#2a3540');
    sky.addColorStop(0.5, '#3a4550');
    sky.addColorStop(1,   '#4a5560');
  } else { // sunny
    sky.addColorStop(0,   '#1a4a90');
    sky.addColorStop(0.5, '#3a7ac0');
    sky.addColorStop(1,   '#70b0e0');
  }
  G.ctx.fillStyle = sky;
  G.ctx.fillRect(0, 0, G.canvas.width, G.canvas.height);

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

  // Sun (sunny sky) — 200 px diameter, upper-right quadrant
  if (G.bgType === 'sunny') {
    const sx = G.canvas.width * 0.80;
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
  if (G.bgType === 'stars') {
    const mx = G.canvas.width * 0.78;
    const my = G.canvas.height * 0.13;
    const mr = 60;
    G.ctx.save();
    G.ctx.translate(mx, my);
    G.ctx.rotate(-24 * Math.PI / 180);   // 24° counter-clockwise tilt
    G.ctx.fillStyle = '#e8e0c0';
    G.ctx.beginPath();
    G.ctx.arc(0, 0, mr, 0, Math.PI * 2);
    G.ctx.fill();
    // Cut-out circle to form crescent (offset determines crescent direction)
    G.ctx.globalCompositeOperation = 'destination-out';
    G.ctx.beginPath();
    G.ctx.arc(mr * 0.55, -mr * 0.1, mr * 0.82, 0, Math.PI * 2);
    G.ctx.fill();
    G.ctx.globalCompositeOperation = 'source-over';
    G.ctx.restore();
  }

  // Draw clouds for all backgrounds
  if (G.bgClouds.length) {
    G.bgClouds.forEach(c => {
      G.ctx.globalAlpha = c.alpha;
      c.puffs.forEach(puff => {
        let L;
        if (c.stormy) {
          L = Math.round(puff.lit * 110); // grey storm clouds
        } else if (c.night) {
          L = Math.round(puff.lit * 55);  // dark grey against night sky
        } else {
          L = Math.round(puff.lit * 245);
        }
        const col = c.stormy
          ? `rgb(${L + 10},${L + 10},${L + 20})`
          : c.night
          ? `rgb(${L},${L},${Math.min(255, L + 15)})`  // slight blue tint at night
          : `rgb(${L},${L},${Math.min(255, L + 10)})`;
        G.ctx.fillStyle = col;
        G.ctx.beginPath();
        G.ctx.arc(c.x + puff.dx, c.y + puff.dy, puff.r, 0, Math.PI * 2);
        G.ctx.fill();
      });
    });
    G.ctx.globalAlpha = 1;
  }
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

    G.ctx.restore();
  }
}

function drawAlienShip(b) {
  const sx = Math.round(b.x);
  const sy = Math.round(b.y);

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

    // Bright center beam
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
  wc.clearRect(0, 0, W, H);

  const kmh = Physics.windKmh(G.wind);
  const dir = G.wind >= 0 ? 1 : -1;
  // Quantise to 10 states (0 = calm, 9 = full gale)
  const st  = Math.min(9, Math.floor(kmh / 10));
  const t   = st / 9;

  const px   = W / 2;
  const topY = H * 0.12;
  const botY = H * 0.95;

  // Pole
  wc.strokeStyle = '#999';
  wc.lineWidth = 2;
  wc.beginPath();
  wc.moveTo(px, botY);
  wc.lineTo(px, topY);
  wc.stroke();

  // Mounting ring
  wc.beginPath();
  wc.arc(px, topY, 4, 0, Math.PI * 2);
  wc.strokeStyle = '#bbb';
  wc.lineWidth = 1.5;
  wc.stroke();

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

  // Animated wobble: tail oscillates perpendicular to sock axis
  // Amplitude scales with wind speed; frequency increases with wind
  const wobbleAmp   = H * 0.28 * t;               // zero at calm, 28% canvas height at gale
  const wobbleFreq  = 800 - t * 450;               // 800ms (1.25 Hz) calm → 350ms (2.85 Hz) gale
  const wobblePhase = Date.now() / wobbleFreq;
  const wobble      = Math.sin(wobblePhase) * wobbleAmp;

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
    const wf  = Math.sin(wobblePhase + f * Math.PI) * wobbleAmp * f; // stripe follows wobble
    const sx  = ax + Math.cos(angle) * sockLen * f + perpBaseX * wf;
    const sy  = ay + Math.sin(angle) * sockLen * f + perpBaseY * wf;
    const sr = openR * (1 - f) + closedR * f;
    wc.beginPath();
    wc.moveTo(sx + perpBaseX * sr, sy + perpBaseY * sr);
    wc.lineTo(sx - perpBaseX * sr, sy - perpBaseY * sr);
    wc.strokeStyle = 'rgba(255,255,255,0.45)';
    wc.lineWidth = 1.5;
    wc.stroke();
  }
}

function getLabelOpacity() {
  if (G.shiftHeld) return 1;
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

    // Round counter above mine
    G.ctx.globalAlpha = 1;
    G.ctx.font = 'bold 9px Courier New';
    G.ctx.textAlign = 'center';
    G.ctx.fillStyle = mine.roundsLeft === 1 ? '#ffcc00' : '#fff';
    G.ctx.fillText(String(mine.roundsLeft), mine.x, mine.y - r - 3);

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
    G.ctx.beginPath();
    t.pts.forEach((p, i) => {
      if (i === 0) G.ctx.moveTo(p.x, p.y); else G.ctx.lineTo(p.x, p.y);
    });
    G.ctx.stroke();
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
  Terrain.drawGround(G.ctx); // ground shape + grass
  drawDropCrates();        // supply crates falling with parachutes (#260)
  drawMud();               // mud flow layer (before tanks)
  drawNapalmLayer();       // napalm fire layer (before tanks)
  drawCharredTerrain();    // charred ground from tank deaths
  drawMines();             // mines between terrain and tanks
  drawTanks();             // tanks on the ground (hidden during BOMBING)
  drawBombs();             // Post Apocalypse in-flight bombs (above terrain, below UI)
  drawFuelIndicator();     // fuel movement indicator
  drawSweeps();            // sweep pulse animations
  drawMushrooms();         // mushroom clouds above everything
  drawShockwaves();        // shockwave rings (nuke detonations)
  drawMessages();          // prize/event messages on top of everything
  drawActiveTankMarker();  // active-tank chevrons on top of everything
  drawDamageNumbers();     // floating damage numbers — topmost layer
  drawTracerTrails();      // persistent tracer paths — in front of all game elements (#219)
  drawTargetingBanner();   // tank-pick mode banner — topmost canvas layer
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
  // Top arrow: downward-pointing triangle
  const topTipY = 18 + bobOffset;
  const topBaseY = 4 + bobOffset;
  G.ctx.fillStyle = colour;
  G.ctx.strokeStyle = '#000';
  G.ctx.lineWidth = 1.5;
  G.ctx.beginPath();
  G.ctx.moveTo(tx, topTipY);
  G.ctx.lineTo(tx - 9, topBaseY);
  G.ctx.lineTo(tx + 9, topBaseY);
  G.ctx.closePath();
  G.ctx.fill();
  G.ctx.stroke();

  // Bottom arrow: upward-pointing triangle
  const botTipY = G.canvas.height - 18 - bobOffset;
  const botBaseY = G.canvas.height - 4 - bobOffset;
  G.ctx.beginPath();
  G.ctx.moveTo(tx, botTipY);
  G.ctx.lineTo(tx - 9, botBaseY);
  G.ctx.lineTo(tx + 9, botBaseY);
  G.ctx.closePath();
  G.ctx.fill();
  G.ctx.stroke();

  // #265: 1px vertical line from arrow tip up to 5px below tank tread
  const lineBottom = botTipY;
  const lineTop    = ty + 8 + 5;   // tank y is centre-ish; +8 brings to tread; +5 gap
  if (lineTop < lineBottom) {
    G.ctx.beginPath();
    G.ctx.strokeStyle = colour;
    G.ctx.lineWidth   = 1;
    G.ctx.globalAlpha = 0.55;
    G.ctx.moveTo(tx, lineBottom);
    G.ctx.lineTo(tx, lineTop);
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
  tank1: {
    w: 32, h: 18,
    pivotCol: 13, pivotRow: 5,
    rects: [
      // ── Red turret + hull ───────────────────────────────────────────────
      [10,  0,  6,  2, 'R'],   // commander hatch cap (rows 0–1)
      [10,  2,  8,  1, 'R'],   // step out (row 2)
      [ 7,  3, 11,  1, 'R'],   // step out (row 3)
      [ 5,  4, 14,  4, 'R'],   // turret body (rows 4–7)
      [ 8,  8, 11,  1, 'R'],   // turret base step (row 8)
      [ 4,  9, 24,  1, 'R'],   // hull (row 9)
      [ 2, 10, 28,  1, 'R'],   // hull (row 10)
      [ 1, 11, 30,  1, 'R'],   // hull (row 11)
      [ 0, 12, 32,  1, 'R'],   // hull full width (row 12)
      [ 0, 13,  2,  1, 'R'],   // left hull overhang (row 13)
      [30, 13,  2,  1, 'R'],   // right hull overhang (row 13)
      // ── Black track ─────────────────────────────────────────────────────
      [ 2, 13, 28,  1, 'K'],   // track row 13
      [ 1, 14, 30,  1, 'K'],   // track row 14
      [ 1, 15,  5,  1, 'K'],   // row 15 — left of wheel gaps
      [ 9, 15,  3,  1, 'K'],   // row 15 — between gaps
      [15, 15,  3,  1, 'K'],   // row 15 — between gaps
      [20, 15,  4,  1, 'K'],   // row 15 — between gaps
      [26, 15,  5,  1, 'K'],   // row 15 — right of wheel gaps
      [ 2, 16, 28,  1, 'K'],   // track row 16
      [ 4, 17, 24,  1, 'K'],   // track row 17
      // Road wheel gaps (white holes in row 15) are simply undrawn — background shows through.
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
    ctx.fillStyle = ck === 'K' ? '#000000' : colour;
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
// player is optional; falls back to tank1 if no tankSpriteId assigned.
function drawTankBody(x, y, colour, angle, player) {
  const spriteId = player?.tankSpriteId ?? 'tank1';
  const sprite   = TANK_SPRITES[spriteId] ?? TANK_SPRITES.tank1;
  const s        = Math.min(1.25, Math.max(1.0, G.canvas.width / 1000));
  _drawTankSprite(G.ctx, sprite, x, y, colour, angle, s);
}

// DEV review panel helper — draws one sprite to an arbitrary canvas element.
// Sets canvas dimensions automatically to fit the sprite + barrel at given scale.
function renderTankSpriteToCanvas(canvasEl, spriteId, colour, angle, s) {
  const sprite  = TANK_SPRITES[spriteId] ?? TANK_SPRITES.tank1;
  const barrelH = 24 * s;
  const pad     = 4;
  canvasEl.width  = Math.ceil(sprite.w * s) + pad * 2;
  canvasEl.height = Math.ceil(sprite.h * s + barrelH) + pad * 2;
  const ctx = canvasEl.getContext('2d');
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
  _drawTankSprite(ctx, sprite, canvasEl.width / 2, canvasEl.height - pad, colour, angle, s);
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
      if (teleAlpha < 1) G.ctx.save(), G.ctx.globalAlpha = teleAlpha;

      // Find this specific tank's dropper — per-tank so every roster tank gets its own parachute
      const dropper = dropperByTank.get(tank) || null;

      if (dropper) {
        const sway = Math.sin(dropper.wobblePhase) * 5;
        drawParachute(x, y, p.colour, 26, 16, sway);
      }

      // Draw parachute during fall damage with equipped chute
      if (fallerChuteSet.has(p) && ti === p.activeTankIdx) {
        const sway = Math.sin(Date.now() * 0.005) * 4;
        drawParachute(x, y, p.colour, 24, 14, sway);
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

      if (teleAlpha < 1) G.ctx.restore();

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

export {
  generateBackground,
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
  drawTanks,
  drawBombs,
  MUSHROOM_SCALES,
  TANK_SPRITES,
  BALLOON_SPRITES,
  renderTankSpriteToCanvas,
};
