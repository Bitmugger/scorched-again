// Scorched Again — destructible terrain
// Heights array: heights[x] = canvas Y coordinate of the ground surface at column x.
// Smaller Y = higher ground (canvas origin is top-left).
//
// draw() is intentionally split into drawGround() — sky is handled by game.js
// so wind debris can be layered between sky and ground.

import { G } from './state.js'; // Dev Mode tuning values (#523)

let heights = [];   // length === canvas.width
let width = 0;
let canvasHeight = 0;

// Top 20% of canvas is always sky — terrain never intrudes above this line (#204).
const TERRAIN_CEILING_FRAC = 0.20;

// Bottom 20px of canvas are indestructible — explosions cannot carve below this floor (#266).
export const TERRAIN_FLOOR_PX = 20;

  // ── Shared helpers ────────────────────────────────────────────────────────

  // Smooth cosine bump centred at cx.
  //   dx < 0  → uses leftW as the half-width
  //   dx >= 0 → uses rightW
  // Returns a value in [0, amplitude]; 0 outside the half-width zone.
  function bumpAt(x, cx, leftW, rightW, amplitude) {
    const dx    = x - cx;
    const halfW = dx < 0 ? leftW : rightW;
    if (halfW <= 0 || Math.abs(dx) >= halfW) return 0;
    const t = Math.abs(dx) / halfW;
    return amplitude * (1 + Math.cos(Math.PI * t)) * 0.5;
  }

  // Overlay gentle sine-wave noise to roughen smooth sections.
  // Uses three harmonics with random phases and a base frequency between 2–5.
  function addNoise(arr, w, amplitude) {
    const f1 = 2 + Math.random() * 3;
    const p1 = Math.random() * Math.PI * 2;
    const p2 = Math.random() * Math.PI * 2;
    const p3 = Math.random() * Math.PI * 2;
    for (let x = 0; x < w; x++) {
      const t = x / (w - 1);
      arr[x] += amplitude * (
        0.50 * Math.sin(t * Math.PI * 2 * f1       + p1) +
        0.30 * Math.sin(t * Math.PI * 2 * f1 * 2   + p2) +
        0.20 * Math.sin(t * Math.PI * 2 * f1 * 4   + p3)
      );
    }
  }

  function clamp(arr, w, minPx, maxPx) {
    for (let x = 0; x < w; x++) arr[x] = Math.max(minPx, Math.min(maxPx, arr[x]));
  }

  // Smooth shoulders of flat-topped peaks caused by ceiling clamp (#781).
  // Detects runs of columns pinned to ceilPx (wider than minRunLen) and applies
  // a cosine taper on each shoulder so peaks blend into the ceiling rather than
  // cutting off with a hard flat edge.
  function smoothCeilingShoulders(arr, w, ceilPx, shoulderWidth = 10, minRunLen = 3) {
    let runStart = -1;
    function blendShoulder(edgeX, direction) {
      // direction: -1 = left shoulder (edgeX is left edge of run), +1 = right shoulder
      for (let s = 1; s <= shoulderWidth; s++) {
        const xi = edgeX + direction * s;
        if (xi < 0 || xi >= w) break;
        if (arr[xi] <= ceilPx + 1) break; // already at ceiling — stop
        const t = s / (shoulderWidth + 1); // 0→1 as we move away from flat top
        // cosine taper: 0 at flat edge, full original height at shoulderWidth
        const taper = (1 - Math.cos(t * Math.PI)) / 2; // 0 → 1
        arr[xi] = Math.min(arr[xi], ceilPx + (arr[xi] - ceilPx) * taper);
      }
    }
    for (let x = 0; x <= w; x++) {
      const atCeil = x < w && arr[x] <= ceilPx + 1;
      if (atCeil && runStart < 0) {
        runStart = x;
      } else if (!atCeil && runStart >= 0) {
        const runLen = x - runStart;
        if (runLen >= minRunLen) {
          blendShoulder(runStart, -1); // left shoulder — step left from run start
          blendShoulder(x - 1,   +1); // right shoulder — step right from run end
        }
        runStart = -1;
      }
    }
  }

  // Lightly-hilly baseline — used as the starting canvas for Mountains and Canyon
  // so that inter-feature terrain is rolling rather than dead flat.
  //   baseline : centre Y in pixels
  //   n        : number of small bumps
  //   ampMin/Max : amplitude range as fraction of h
  function hillyBase(w, h, baseline, n, ampMin, ampMax) {
    const arr = new Float32Array(w).fill(baseline);
    for (let i = 0; i < n; i++) {
      const segW     = w / n;
      const cx       = segW * i + segW * (0.10 + Math.random() * 0.80);
      const amplitude = h * (ampMin + Math.random() * (ampMax - ampMin));
      const lW       = w * (0.05 + Math.random() * 0.14);
      const rW       = w * (0.05 + Math.random() * 0.14);
      for (let x = 0; x < w; x++) {
        arr[x] -= bumpAt(x, cx, lW, rW, amplitude); // push surface UP
      }
    }
    return arr;
  }

  // ── Mountains ─────────────────────────────────────────────────────────────
  // 1–3 large peaks on a gently rolling base; each with an independent left
  // and right slope width, giving asymmetric steepness.
  function genMountains(w, h) {
    const baseline = h * 0.74;
    const numPeaks = 1 + Math.floor(Math.random() * 3);   // 1–3

    // Lightly hilly background (3–8 % amplitude) so inter-peak terrain rolls
    const arr = hillyBase(w, h, baseline, 3 + Math.floor(Math.random() * 4), 0.03, 0.08);

    for (let i = 0; i < numPeaks; i++) {
      const segW      = w / numPeaks;
      const cx        = segW * i + segW * (0.15 + Math.random() * 0.70);
      const peakY     = h * (0.07 + Math.random() * 0.22); // 7–29 % from top of canvas
      const amplitude = baseline - peakY;                   // rise above baseline
      const leftW     = w * (0.07 + Math.random() * 0.18); // 7–25 % of map width
      const rightW    = w * (0.07 + Math.random() * 0.18); // asymmetric slope

      for (let x = 0; x < w; x++) {
        const rise = bumpAt(x, cx, leftW, rightW, amplitude);
        if (rise > 0) arr[x] = Math.min(arr[x], baseline - rise); // push surface UP (lower Y)
      }
    }

    addNoise(arr, w, h * 0.020);
    clamp(arr, w, h * TERRAIN_CEILING_FRAC, h * 0.90);
    smoothCeilingShoulders(arr, w, h * TERRAIN_CEILING_FRAC); // #781: blend flat-top shoulders
    return arr;
  }

  // ── Canyon ────────────────────────────────────────────────────────────────
  // 1–3 deep valleys cut into a gently undulating high plateau.
  function genCanyon(w, h) {
    const baseline   = h * 0.27;
    const numValleys = 1 + Math.floor(Math.random() * 3);  // 1–3

    // Mildly hilly plateau (2–5 % amplitude) for natural inter-valley terrain
    const arr = hillyBase(w, h, baseline, 2 + Math.floor(Math.random() * 3), 0.02, 0.05);

    for (let i = 0; i < numValleys; i++) {
      const segW      = w / numValleys;
      const cx        = segW * i + segW * (0.15 + Math.random() * 0.70);
      const valleyY   = h * (0.60 + Math.random() * 0.22); // 60–82 % from top (deep floor)
      const amplitude = valleyY - baseline;                  // drop below baseline
      const leftW     = w * (0.05 + Math.random() * 0.14);  // 5–19 % of width (can be sheer)
      const rightW    = w * (0.05 + Math.random() * 0.14);

      for (let x = 0; x < w; x++) {
        const drop = bumpAt(x, cx, leftW, rightW, amplitude);
        if (drop > 0) arr[x] = Math.max(arr[x], baseline + drop); // push surface DOWN (higher Y)
      }
    }

    addNoise(arr, w, h * 0.015);
    clamp(arr, w, h * TERRAIN_CEILING_FRAC, h * 0.92);
    smoothCeilingShoulders(arr, w, h * TERRAIN_CEILING_FRAC); // #781: blend flat-top shoulders
    return arr;
  }

  // ── Hilly ─────────────────────────────────────────────────────────────────
  // 3–8 moderate hills on a sloped baseline.
  // The baseline tilts left-to-right (or right-to-left) so the two edges are
  // never at the same height — slope magnitude is 5–20 % of canvas height.
  function genHilly(w, h) {
    const numHills = 3 + Math.floor(Math.random() * 6);    // 3–8

    const slopeMag = h * (0.05 + Math.random() * 0.15);    // 5–20 % height difference
    const leftBase = h * (0.60 + Math.random() * 0.08);    // 60–68 % from top
    const sign     = Math.random() < 0.5 ? 1 : -1;
    const arr      = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      arr[x] = leftBase + sign * slopeMag * (x / (w - 1));
    }

    for (let i = 0; i < numHills; i++) {
      const segW      = w / numHills;
      const cx        = segW * i + segW * (0.10 + Math.random() * 0.80);
      const amplitude = h * (0.06 + Math.random() * 0.12); // 6–18 % of h
      const leftW     = w * (0.04 + Math.random() * 0.10);
      const rightW    = w * (0.04 + Math.random() * 0.10);
      for (let x = 0; x < w; x++) {
        arr[x] -= bumpAt(x, cx, leftW, rightW, amplitude);
      }
    }

    addNoise(arr, w, h * 0.015);
    clamp(arr, w, h * 0.22, h * 0.86);
    return arr;
  }

  // ── Plains & Chaos (midpoint displacement) ────────────────────────────────
  const MD_PROFILES = {
    plains: { baseline: 0.72, scale: 0.10, roughness: 0.35, minY: 0.52, maxY: 0.88 },
    chaos:  { baseline: 0.55, scale: 0.32, roughness: 0.62, minY: TERRAIN_CEILING_FRAC, maxY: 0.90 },
  };

  function genMidpoint(w, h, prof) {
    const N        = 512;
    const pts      = new Float32Array(N + 1);
    const baseline = h * prof.baseline;
    const minPx    = h * prof.minY;
    const maxPx    = h * prof.maxY;

    pts[0] = baseline + (Math.random() - 0.5) * h * prof.scale * 0.5;
    pts[N] = baseline + (Math.random() - 0.5) * h * prof.scale * 0.5;

    let step = N, scale = h * prof.scale;
    while (step > 1) {
      const half = step >> 1;
      for (let x = 0; x < N; x += step) {
        const mid = x + half;
        pts[mid] = (pts[x] + pts[x + step]) / 2 + (Math.random() - 0.5) * scale;
        pts[mid] = Math.max(minPx, Math.min(maxPx, pts[mid]));
      }
      step = half;
      scale *= prof.roughness;
    }

    const arr = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const t = (x / (w - 1)) * N;
      const i = Math.min(Math.floor(t), N - 1);
      const f = t - i;
      arr[x] = pts[i] * (1 - f) + pts[i + 1] * f;
    }
    return arr;
  }

  // ── Entry point ───────────────────────────────────────────────────────────
export function generate(w, h, profileName) {
    width        = w;
    canvasHeight = h;
    switch (profileName) {
      case 'mountains': heights = genMountains(w, h); break;
      case 'canyon':    heights = genCanyon(w, h);    break;
      case 'hilly':     heights = genHilly(w, h);     break;
      case 'plains':    heights = genMidpoint(w, h, MD_PROFILES.plains); break;
      case 'chaos':     heights = genMidpoint(w, h, MD_PROFILES.chaos);  break;
      default:          heights = genHilly(w, h);
    }
  }

  // ── Render: ground only (sky drawn separately by game.js) ─────────────────
  // This allows wind debris to be layered between sky and ground.
// Surface cover follows the resolved world. Custom worlds use the sky's rim.
const worldRims = {
  classic: '#83c946',
  'mountain-siege': '#c3c6b8',
  'canyon-duel': '#efa65e',
  'night-raid': '#709d83',
  wasteland: '#b99976',
  chaos: '#d97349',
  'alien-front': '#5ad6b2',
  'rolling-thunder': '#69ad53',
  'dead-zone': '#c289cd',
};

// Lit edge, topsoil, subsoil and deep earth under each sky.
const soilColours = {
  sunny:      ['#91ce50', '#946034', '#694126', '#39261e'],
  stormy:     ['#83ab67', '#705746', '#50403b', '#2b2930'],
  stars:      ['#aba2c4', '#665066', '#443648', '#242134'],
  'pre-dawn': ['#d29d62', '#79503b', '#523a34', '#342b30'],
};

let soilLayer;
let settling;

export function drawGround(ctx) {
  const colours = soilColours[G.bgType] || soilColours.sunny;
  const surface = worldRims[G.worldPreset] || colours[0];
  if (!soilLayer || soilLayer.canvas.width !== width ||
      soilLayer.canvas.height !== canvasHeight || soilLayer.colours !== colours ||
      soilLayer.surface !== surface) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = canvasHeight;
    const scale = Math.max(0.75, Math.min(1.5, width / 1280));
    const columns = Array.from({ length: width }, (_, x) => {
      // Anchor the grain to the landscape without consuming game randomness.
      const u = x / scale;
      const grain = Math.sin(x * 78.233) * 43758.5453;
      const noise = grain - Math.floor(grain);
      return {
        y: NaN,
        rim: Math.round(scale * (4 + 2 * noise)),
        upper: Math.round(scale * (15 + 3 * Math.sin(u / 25) + 2 * Math.sin(u / 7) + noise)),
        lower: Math.round(scale * (41 + 7 * Math.sin(u / 43) + 4 * Math.cos(u / 13) + 2 * noise)),
      };
    });
    soilLayer = { canvas, colours, surface, columns, paint: canvas.getContext('2d') };
  }

  // Rebuild only changed columns. Clearing the entire old column also removes
  // the rim when a crater opens or a tunnel roof settles beneath it.
  const { canvas, columns, paint } = soilLayer;
  for (let x = 0; x < width; x++) {
    const column = columns[x];
    const drop = settling?.surface === heights ? settling.remaining.get(x) ?? 0 : 0;
    const y = Math.round(heights[x] - drop);
    if (column.y === y) continue;
    column.y = y;
    const { rim, upper, lower } = column;
    paint.clearRect(x, 0, 1, canvasHeight);
    paint.fillStyle = surface;
    paint.fillRect(x, y, 1, rim);
    paint.fillStyle = 'rgba(255,255,255,0.25)';
    paint.fillRect(x, y, 1, 1);
    paint.fillStyle = colours[1];
    paint.fillRect(x, y + rim, 1, upper - rim);
    paint.fillStyle = colours[2];
    paint.fillRect(x, y + upper, 1, lower - upper);
    paint.fillStyle = colours[3];
    paint.fillRect(x, y + lower, 1, canvasHeight);
  }
  ctx.drawImage(canvas, 0, 0);
}

  // ── Carve / fill ──────────────────────────────────────────────────────────
// A straight swept circle is convex. Each column intersects it in one
// interval, even where the end caps overlap. Settle the roof once per cut.
function excavate(sx, sy, ex, ey, radius, surface = heights, floor = canvasHeight - TERRAIN_FLOOR_PX, cuts, endRadius = radius) {
  const dx = ex - sx, dy = ey - sy;
  const length = Math.hypot(dx, dy);
  const dr = endRadius - radius;
  // The swept outline has two common tangents unless one cap contains the other.
  const sides = [];
  if (length > Math.abs(dr)) {
    const tangent = Math.sqrt(length*length - dr*dr);
    for (const sign of [-1,1]) {
      const nx = (-dx*dr - sign*dy*tangent) / (length*length);
      const ny = (-dy*dr + sign*dx*tangent) / (length*length);
      sides.push({ x:sx+nx*radius, y:sy+ny*radius, dx:dx+nx*dr, dy:dy+ny*dr });
    }
  }
  const left = Math.max(0, Math.ceil(Math.min(sx-radius, ex-endRadius)));
  const right = Math.min(surface.length - 1, Math.floor(Math.max(sx+radius, ex+endRadius)));
  for (let x = left; x <= right; x++) {
    let top = Infinity, bottom = -Infinity;
    for (let end = 0; end <= 1; end++) {
      const cx = end ? ex : sx, cy = end ? ey : sy;
      const r = end ? endRadius : radius;
      const d2 = r * r - (x - cx) ** 2;
      if (d2 >= 0) {
        const h = Math.sqrt(d2);
        top = Math.min(top, cy - h);
        bottom = Math.max(bottom, cy + h);
      }
      if (!length && !dr) break;
    }
    for (const side of sides) {
      if (!side.dx) continue;
      const t = (x - side.x) / side.dx;
      if (t >= 0 && t <= 1) {
        const y = side.y + t * side.dy;
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    const removed = Math.min(bottom, floor) - Math.max(top, surface[x]);
    if (removed <= 0) continue;
    if (!cuts) surface[x] += removed;
    else {
      if (!cuts.has(x)) cuts.set(x, []);
      cuts.get(x).push([Math.max(top, surface[x]), Math.min(bottom, floor)]);
    }
  }
}

// Settle only the union of the swept segments. Adjacent caps overlap.
export function carveBurrow(x, y, effect, scale = 1, surface = heights, floor = canvasHeight - TERRAIN_FLOOR_PX) {
  const cuts = new Map();
  for (let i = 1; i < effect.path.length; i++) {
    const a = effect.path[i-1], b = effect.path[i];
    excavate(x+a.x*scale, y+a.y*scale, x+b.x*scale, y+b.y*scale,
      a.radius*scale, surface, floor, cuts, b.radius*scale);
  }
  for (const [column, spans] of cuts) {
    let end = surface[column];
    for (const [top, bottom] of spans.sort((a,b) => a[0]-b[0])) {
      surface[column] += Math.max(0, bottom - Math.max(top, end));
      end = Math.max(bottom, end);
    }
  }
}

// Excavate once, then draw the roof catching up to the final surface.
export function collapseBurrow(x, y, effect, done, redraw) {
  const before = heights.slice();
  carveBurrow(x, y, effect);
  const drops = [];
  for (let i = 0; i < width; i++) {
    if (heights[i] > before[i]) drops.push([i, heights[i]-before[i]]);
  }
  if (!drops.length) return done();
  const layer = { surface:heights, remaining:new Map(drops) };
  settling = layer;
  const start = performance.now();
  function frame(now) {
    if (settling !== layer) return;
    // Columns farther from the entry point begin to drop a little later.
    const elapsed = Math.max(0, now-start);
    for (const [i, drop] of drops) {
      const delay = Math.min(120, Math.abs(i-x)*1.2);
      const t = Math.max(0, Math.min(1, (elapsed-delay)/300));
      layer.remaining.set(i, drop*(1-t*t));
    }
    if (elapsed >= 420 || heights !== layer.surface) {
      settling = null;
      redraw();
      done();
    } else {
      redraw();
      requestAnimationFrame(frame);
    }
  }
  requestAnimationFrame(frame);
}

// Plan successive blasts without changing the live surface before playback.
export function craterPreview() {
  const surface = heights.slice();
  return {
    groundAt: x => surface[Math.round(x)] ?? canvasHeight,
    carve: (x, y, radius) => excavate(x, y, x, y, radius, surface),
  };
}

export function carve(cx, cy, radius) {
  excavate(cx, cy, cx, cy, radius);
}

export function carveTunnel(sx, sy, ex, ey, halfWidth, surface, floor) {
  if (Math.hypot(ex - sx, ey - sy) < 1) return;
  excavate(sx, sy, ex, ey, halfWidth, surface, floor);
}

const TAPER_WIDTH = 40; // px on each side outside the flat pad (default; overridable via G.dev_taperWidth)

// ── carvePlatform ─────────────────────────────────────────────────────────────
// Generic: carve a flat strip at padY and apply a cosine taper on both sides.
//
// Parameters (all explicit — no dev-mode magic, safe to call from weapons):
//   cx        — centre X of the platform (canvas pixels)
//   padY      — canvas Y coordinate of the flat surface (smaller = higher ground)
//   halfWidth — half-width of the flat section in pixels
//   taperW    — width of the cosine blend zone on each side (pixels); 0 = no taper
//
// Taper behaviour:
//   Into a hillside (terrain higher than pad): blend cuts down toward padY — no jagged ledge
//   Exposed dropoff (terrain lower than pad):  blend raises up toward padY — no jagged cliff
//   t = i / taperW, blendY = padY + (originalY − padY) × (1 − cos(t × π)) / 2
//
// padY is clamped to the terrain floor/ceiling limits before carving.
// Safe to call multiple times on overlapping regions — uses min/max to avoid
// undoing a neighbouring platform's taper.
export function carvePlatform(cx, padY, halfWidth, taperW) {
  padY = Math.min(canvasHeight - TERRAIN_FLOOR_PX,
                  Math.max(canvasHeight * TERRAIN_CEILING_FRAC, padY));

  const x0 = Math.max(0, Math.floor(cx - halfWidth));
  const x1 = Math.min(width - 1, Math.ceil(cx + halfWidth));

  // Snapshot original terrain in the taper zones before the flat carve changes anything.
  // origLeft[i]  = height at column (x0 - 1 - i), i=0 adjacent to left pad edge.
  // origRight[i] = height at column (x1 + 1 + i), i=0 adjacent to right pad edge.
  const origLeft  = new Float64Array(taperW);
  const origRight = new Float64Array(taperW);
  for (let i = 0; i < taperW; i++) {
    const lx = x0 - 1 - i;
    origLeft[i]  = lx >= 0 ? heights[lx] : padY;
    const rx = x1 + 1 + i;
    origRight[i] = rx < width ? heights[rx] : padY;
  }

  // Carve the flat pad strip.
  for (let x = x0; x <= x1; x++) heights[x] = padY;

  // Apply cosine taper on both sides.
  //   originalY < padY (INTO hillside): Math.max lowers the high terrain toward padY near the edge.
  //   originalY > padY (EXPOSED dropoff): Math.min raises the low terrain toward padY near the edge.
  function applyTaperSide(origArr, startCol, step) {
    for (let i = 0; i < taperW; i++) {
      const col = startCol + step * i;
      if (col < 0 || col >= width) continue;
      const originalY = origArr[i];
      if (originalY === padY) continue;
      const t      = i / taperW;
      const blendY = padY + (originalY - padY) * (1 - Math.cos(t * Math.PI)) / 2;
      heights[col] = originalY < padY
        ? Math.max(heights[col], blendY)   // INTO hillside
        : Math.min(heights[col], blendY);  // EXPOSED dropoff
    }
  }

  applyTaperSide(origLeft,  x0 - 1, -1);  // left side: step outward (decreasing x)
  applyTaperSide(origRight, x1 + 1, +1);  // right side: step outward (increasing x)
}

// ── flatPad ───────────────────────────────────────────────────────────────────
// Wrapper used for tank landing pads. Resolves dev-mode overrides then delegates
// to carvePlatform. Call carvePlatform directly from weapons for full control.
export function flatPad(cx, baseY, halfWidth) {
  const taperW = (G.devMode && G.dev_taperWidth != null) ? G.dev_taperWidth : TAPER_WIDTH;
  carvePlatform(cx, baseY, halfWidth, taperW);
}

// Flatten/clear debris in a half-circle below baseY — raises terrain to baseY
// within the circle, leaving a flat-bottomed landing zone.
export function carveHemisphere(cx, baseY, radius) {
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(width - 1, Math.ceil(cx + radius));
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx > r2) continue;
      // Only affect columns where terrain is above baseY (there is debris to clear)
      if (heights[x] < baseY) {
        heights[x] = Math.min(baseY, canvasHeight - TERRAIN_FLOOR_PX);
      }
    }
  }

export function fill(cx, cy, radius) {
    // Deposit terrain: raise the surface at each column (decrease heights[x]),
    // using the top arc of the fill circle.
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(width - 1, Math.ceil(cx + radius));
    for (let x = x0; x <= x1; x++) {
      const dx  = x - cx;
      const dy2 = r2 - dx * dx;
      if (dy2 < 0) continue;
      const arcTop = cy - Math.sqrt(dy2);
      if (arcTop < heights[x]) {
        heights[x] = Math.max(arcTop, canvasHeight * TERRAIN_CEILING_FRAC);
      }
    }
  }

// Raise a narrow triangular spike centred at cx.
// heightPx: how many pixels tall the spike is at its peak.
// halfWidthPx: half-width of the spike base in pixels (default 3).
export function spike(cx, heightPx, halfWidthPx = 3) {
    if (halfWidthPx <= 0) return;
    const x0 = Math.max(0, Math.round(cx - halfWidthPx));
    const x1 = Math.min(width - 1, Math.round(cx + halfWidthPx));
    for (let x = x0; x <= x1; x++) {
      const t    = Math.abs(x - cx) / halfWidthPx;
      const rise = heightPx * (1 - t);  // linear taper: full at centre, 0 at edge
      heights[x] = Math.max(canvasHeight * TERRAIN_CEILING_FRAC, heights[x] - rise);
    }
  }

export function groundAt(x) {
    const xi = Math.round(x);
    if (xi < 0 || xi >= width) return canvasHeight;
    return heights[xi];
  }

// Terrain slope at x — rise per run in pixel units (positive = ground rises to the right).
// Used by Betty relaunch angle computation.
export function slopeAt(x) {
    const xi = Math.round(x);
    const h0 = heights[Math.max(0, xi - 1)] ?? canvasHeight;
    const h1 = heights[Math.min(width - 1, xi + 1)] ?? canvasHeight;
    return (h0 - h1) / 2;  // h decreases as ground rises (canvas Y)
  }

// Terrain slope angle at x in degrees from horizontal (#589).
// Positive = ground rises to the right; negative = ground rises to the left.
// Uses a 2 px sample window on each side of x.
export function terrainSlopeAngle(x) {
    const dx = 2;
    const y1 = groundAt(x - dx);
    const y2 = groundAt(x + dx);
    // y1 - y2: positive when right side is higher in canvas coords (lower Y = higher ground)
    return Math.atan2(y1 - y2, 2 * dx) * (180 / Math.PI);
  }

  // Raise terrain at column x by heightPx (simulate debris deposit).
  // Spreads to adjacent columns with falloff so the deposit looks natural.
export function deposit(x, heightPx) {
    const xi = Math.round(x);
    if (xi < 0 || xi >= width) return;
    heights[xi] = Math.max(canvasHeight * 0.05, heights[xi] - heightPx);
    const spread = [[1, 0.40], [2, 0.15]];
    spread.forEach(([d, f]) => {
      if (xi - d >= 0)     heights[xi - d] = Math.max(canvasHeight * 0.05, heights[xi - d] - heightPx * f);
      if (xi + d < width)  heights[xi + d] = Math.max(canvasHeight * 0.05, heights[xi + d] - heightPx * f);
    });
  }

export function profileNames() {
    return ['mountains', 'hilly', 'plains', 'canyon', 'chaos'];
  }

  // Rescale the existing terrain to a new canvas size without regenerating it.
  // Resamples the heights array horizontally (bilinear) and scales Y values
  // proportionally so craters and hills retain their shapes.
export function rescale(newW, newH) {
    if (!heights.length || !width || !canvasHeight) return;
    const oldW = width;
    const oldH = canvasHeight;
    const scaleX = oldW / newW;
    const scaleY = newH / oldH;

    const newHeights = new Array(newW);
    for (let nx = 0; nx < newW; nx++) {
      // Map new pixel column back to old coordinate (fractional)
      const ox = nx * scaleX;
      const ox0 = Math.floor(ox);
      const ox1 = Math.min(ox0 + 1, oldW - 1);
      const t   = ox - ox0;
      // Bilinear interpolation between adjacent columns, then scale Y
      const oldY = heights[ox0] * (1 - t) + heights[ox1] * t;
      newHeights[nx] = oldY * scaleY;
    }

    heights      = newHeights;
    width        = newW;
    canvasHeight = newH;
  }
