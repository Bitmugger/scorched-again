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

function drawTankBody(x, y, colour, angle) {
  const rad = angle * Math.PI / 180;
  x = Math.round(x); y = Math.round(y);

  // Determine facing direction from angle:
  // aimInternal ≤ 90 → firing right; > 90 → firing left.
  // When firing left we mirror the hull so the turret stays at the rear.
  const facingLeft = angle > 90;
  const mirror = facingLeft ? -1 : 1;  // scale factor for horizontal flip

  G.ctx.save();
  // Mirror around tank centre
  G.ctx.translate(x, 0);
  G.ctx.scale(mirror, 1);
  G.ctx.translate(-x, 0);

  // ── Tracks ──────────────────────────────────────────────────────────────
  G.ctx.fillStyle = '#28281e';
  G.ctx.beginPath();
  G.ctx.roundRect(x - 16, y, 32, 7, 3);
  G.ctx.fill();

  // Road-wheel nubs
  G.ctx.fillStyle = '#1c1c14';
  for (let i = 0; i < 5; i++) {
    const wx = x - 12 + i * 6;
    G.ctx.beginPath();
    G.ctx.arc(wx, y + 6, 2.4, 0, Math.PI * 2);
    G.ctx.fill();
  }

  // Track highlight
  G.ctx.fillStyle = 'rgba(255,255,255,0.09)';
  G.ctx.beginPath();
  G.ctx.roundRect(x - 15, y + 1, 30, 2, 1);
  G.ctx.fill();

  // ── Hull body — trapezoidal, chamfered front glacis ────────────────────
  const hBot = y;
  const hTop = y - 13;    // slightly taller hull for better proportions
  // Hull shape: front (right in unmirrored space) has a raked glacis plate
  G.ctx.fillStyle = colour;
  G.ctx.beginPath();
  G.ctx.moveTo(x - 14, hBot);       // rear-bottom
  G.ctx.lineTo(x + 14, hBot);       // front-bottom
  G.ctx.lineTo(x + 10, hTop);       // front-top (chamfered glacis)
  G.ctx.lineTo(x - 12, hTop);       // rear-top
  G.ctx.closePath();
  G.ctx.fill();

  // Hull top highlight
  G.ctx.fillStyle = 'rgba(255,255,255,0.22)';
  G.ctx.beginPath();
  G.ctx.moveTo(x - 12, hTop);
  G.ctx.lineTo(x + 10, hTop);
  G.ctx.lineTo(x + 8,  hTop + 3);
  G.ctx.lineTo(x - 10, hTop + 3);
  G.ctx.closePath();
  G.ctx.fill();

  // Hull lower shadow
  G.ctx.fillStyle = 'rgba(0,0,0,0.22)';
  G.ctx.beginPath();
  G.ctx.moveTo(x - 14, hBot);
  G.ctx.lineTo(x + 14, hBot);
  G.ctx.lineTo(x + 11, hBot - 3);
  G.ctx.lineTo(x - 11, hBot - 3);
  G.ctx.closePath();
  G.ctx.fill();

  // Glacis plate shadow (angled front face)
  G.ctx.fillStyle = 'rgba(0,0,0,0.18)';
  G.ctx.beginPath();
  G.ctx.moveTo(x + 14, hBot);
  G.ctx.lineTo(x + 10, hTop);
  G.ctx.lineTo(x + 8,  hTop);
  G.ctx.lineTo(x + 12, hBot);
  G.ctx.closePath();
  G.ctx.fill();

  // ── Turret — offset toward rear (~60% from front = x - 3 in unmirrored space) ──
  const turretX = x - 3;   // rear-biased; will be mirrored for left-facing shots
  const pivotY  = hTop - 1;

  // Barrel (drawn before dome so dome caps the root)
  G.ctx.save();
  G.ctx.translate(turretX, pivotY);
  // angle is aimInternal (1-179); for mirrored tank we must also mirror the barrel angle.
  // When mirrored (facingLeft), the displayed angle is 180-angle from straight-up.
  const barrelAngle = facingLeft ? -(Math.PI / 2 - rad) : (Math.PI / 2 - rad);
  G.ctx.rotate(barrelAngle);

  // Main barrel shaft — tapered: wider at root (3px), narrower at muzzle (2px)
  G.ctx.fillStyle = colour;
  G.ctx.beginPath();
  G.ctx.moveTo(-1.5, 0);       // root left
  G.ctx.lineTo( 1.5, 0);       // root right
  G.ctx.lineTo( 1.0, -24);     // muzzle right (tapered)
  G.ctx.lineTo(-1.0, -24);     // muzzle left (tapered)
  G.ctx.closePath();
  G.ctx.fill();

  // Muzzle brake — slightly wider cap at the tip
  G.ctx.fillRect(-2.8, -24, 5.6, 3.5);

  // Barrel shadow (right edge darkening for depth)
  G.ctx.fillStyle = 'rgba(0,0,0,0.30)';
  G.ctx.beginPath();
  G.ctx.moveTo(0.5,  0);
  G.ctx.lineTo(1.5,  0);
  G.ctx.lineTo(1.0, -20);
  G.ctx.lineTo(0.4, -20);
  G.ctx.closePath();
  G.ctx.fill();

  G.ctx.restore();

  // Turret dome base ring
  G.ctx.fillStyle = colour;
  G.ctx.beginPath();
  G.ctx.ellipse(turretX, pivotY, 10, 3.5, 0, 0, Math.PI * 2);
  G.ctx.fill();

  // Upper dome
  G.ctx.beginPath();
  G.ctx.ellipse(turretX, pivotY, 10, 8, 0, Math.PI, 0);
  G.ctx.fill();

  // Gleam
  G.ctx.fillStyle = 'rgba(255,255,255,0.28)';
  G.ctx.beginPath();
  G.ctx.ellipse(turretX - 3, pivotY - 3, 5, 3.5, -0.3, Math.PI, 0);
  G.ctx.fill();

  // Rim shadow
  G.ctx.fillStyle = 'rgba(0,0,0,0.20)';
  G.ctx.beginPath();
  G.ctx.ellipse(turretX, pivotY, 10, 3.5, 0, Math.PI, 0);
  G.ctx.fill();

  // Outline
  G.ctx.strokeStyle = 'rgba(0,0,0,0.30)';
  G.ctx.lineWidth = 0.8;
  G.ctx.beginPath();
  G.ctx.ellipse(turretX, pivotY, 10, 8, 0, Math.PI, 0);
  G.ctx.stroke();

  // Commander's cupola — small rounded hatch on top of turret
  const cupolaX = turretX + 3;
  const cupolaY = pivotY - 7;
  G.ctx.fillStyle = colour;
  G.ctx.beginPath();
  G.ctx.ellipse(cupolaX, cupolaY, 3.5, 2.5, 0, Math.PI, 0);
  G.ctx.fill();
  G.ctx.fillStyle = 'rgba(255,255,255,0.18)';
  G.ctx.beginPath();
  G.ctx.ellipse(cupolaX - 0.5, cupolaY - 0.5, 2, 1.2, -0.2, Math.PI, 0);
  G.ctx.fill();
  G.ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  G.ctx.lineWidth = 0.6;
  G.ctx.beginPath();
  G.ctx.ellipse(cupolaX, cupolaY, 3.5, 2.5, 0, Math.PI, 0);
  G.ctx.stroke();

  G.ctx.restore(); // undo mirror transform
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

      drawTankBody(x, y, p.colour, angle);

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
};
