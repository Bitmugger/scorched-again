// Scorched Again — destructible terrain
// Heights array: heights[x] = canvas Y coordinate of the ground surface at column x.
// Smaller Y = higher ground (canvas origin is top-left).

const Terrain = (() => {
  let heights = [];   // length === canvas.width
  let width = 0;
  let canvasHeight = 0;

  // Midpoint displacement (diamond-square in 1D) for natural-looking hills.
  function generate(w, h) {
    width = w;
    canvasHeight = h;
    heights = new Float32Array(w);

    const baseline = h * 0.6;   // average ground level
    const roughness = 0.55;

    // Seed endpoints
    heights[0]     = baseline + (Math.random() - 0.5) * h * 0.3;
    heights[w - 1] = baseline + (Math.random() - 0.5) * h * 0.3;

    let step = w - 1;
    let scale = h * 0.4;

    while (step > 1) {
      const half = step >> 1;
      for (let x = 0; x < w - 1; x += step) {
        const mid = x + half;
        heights[mid] = (heights[x] + heights[x + step]) / 2
                     + (Math.random() - 0.5) * scale;
        // Clamp so ground stays on screen with some headroom
        heights[mid] = Math.max(h * 0.15, Math.min(h * 0.9, heights[mid]));
      }
      step = half;
      scale *= roughness;
    }

    // Fill any gaps left by integer rounding
    for (let x = 0; x < w; x++) {
      if (!heights[x]) heights[x] = baseline;
    }
  }

  // Draw terrain onto ctx. Sky is a gradient; ground is a solid fill below the heightmap.
  function draw(ctx) {
    // Sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, canvasHeight);
    sky.addColorStop(0, '#0a0a1a');
    sky.addColorStop(1, '#1a1a3a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, canvasHeight);

    // Ground shape
    ctx.beginPath();
    ctx.moveTo(0, canvasHeight);
    for (let x = 0; x < width; x++) {
      ctx.lineTo(x, heights[x]);
    }
    ctx.lineTo(width, canvasHeight);
    ctx.closePath();

    const ground = ctx.createLinearGradient(0, canvasHeight * 0.5, 0, canvasHeight);
    ground.addColorStop(0, '#5c3a1e');
    ground.addColorStop(1, '#3a2010');
    ctx.fillStyle = ground;
    ctx.fill();

    // Grass line
    ctx.beginPath();
    ctx.moveTo(0, heights[0]);
    for (let x = 1; x < width; x++) ctx.lineTo(x, heights[x]);
    ctx.strokeStyle = '#4a7a30';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Carve a circular crater centred at (cx, cy) with the given radius.
  // Any column within the circle has its surface raised by the chord height at that x.
  function carve(cx, cy, radius) {
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(width - 1, Math.ceil(cx + radius));

    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dy2 = r2 - dx * dx;
      if (dy2 < 0) continue;
      const dy = Math.sqrt(dy2);
      // The top of the crater arc at this column
      const arcTop = cy - dy;
      // If the arc top is above the current surface, raise the surface
      if (arcTop < heights[x]) {
        heights[x] = Math.max(arcTop, canvasHeight * 0.1);
      }
    }
  }

  // Fill a circular area with dirt (defensive weapon).
  function fill(cx, cy, radius) {
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(width - 1, Math.ceil(cx + radius));

    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dy2 = r2 - dx * dx;
      if (dy2 < 0) continue;
      const arcBottom = cy + Math.sqrt(dy2);
      if (arcBottom > heights[x]) {
        heights[x] = Math.min(arcBottom, canvasHeight * 0.95);
      }
    }
  }

  // Returns the ground Y at a given x (clamped to valid range).
  function groundAt(x) {
    const xi = Math.round(x);
    if (xi < 0 || xi >= width) return canvasHeight;
    return heights[xi];
  }

  return { generate, draw, carve, fill, groundAt };
})();
