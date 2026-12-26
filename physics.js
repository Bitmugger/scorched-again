// Scorched Again — ballistics simulation
//
// All physics computed internally in SI units (metres, seconds).
// Caller passes and receives canvas pixel coordinates; conversion is
// handled inside simulate() using the battlefield scale constants.
//
// Battlefield: 1 000 m wide × 600 m tall
//   At 1 400 px canvas width → 1 px ≈ 0.71 m
//
// Shot speed: power=100 → 90 m/s  (45° range ≈ 826 m on Earth gravity)
// Wind force: (wind_ms × WIND_DRAG) m/s²
//   100 km/h → 27.78 m/s → ×0.040 → 1.11 m/s² → ~100 m drift on max shot (10 % width)

export const FIELD_WIDTH_M  = 1000;   // metres
export const FIELD_HEIGHT_M = 600;
  const MAX_SPEED_MS   = 90;     // m/s at power = 100
  const WIND_DRAG      = 0.040;  // s⁻¹  (lateral drag coefficient; doubled for perceptible effect)

  // Simulate a projectile step-by-step.
  //
  // x, y          : start position in canvas pixels
  // angleDeg      : 0 = right, 90 = straight up, 180 = left
  // power         : 1–100
  // wind          : signed physics units (max ±70 ≡ ±100 km/h)
  // gravity       : m/s²  (9.8 = Earth; pass multiplier × 9.8 from caller)
  // canvasWidth,
  // canvasHeight  : current canvas dimensions in pixels
  //
  // onStep(px, py, vx_ms, vy_ms) called each tick in canvas-pixel coords.
  // Return false from onStep to stop early.
export function simulate({ x, y, angleDeg, power, wind, gravity,
                      canvasWidth, canvasHeight, onStep }) {
    const PX_PER_M  = canvasWidth / FIELD_WIDTH_M;
    const DT        = 0.1;    // seconds per tick
    const MAX_TICKS = 2000;

    // Convert start: canvas pixels → metres (y flipped: canvas top → metres bottom)
    let xm =  x / PX_PER_M;
    let ym  = (canvasHeight - y) / PX_PER_M;

    const SPEED_MS = MAX_SPEED_MS * power / 100;
    const rad      = angleDeg * Math.PI / 180;
    let vx =  Math.cos(rad) * SPEED_MS;  // m/s, positive = rightward
    let vy =  Math.sin(rad) * SPEED_MS;  // m/s, positive = upward

    // Wind: 70 internal units = 100 km/h = 27.78 m/s
    const windMs  = wind / 70 * 27.78;
    const windAcc = windMs * WIND_DRAG;   // m/s² lateral

    for (let i = 0; i < MAX_TICKS; i++) {
      vx += windAcc * DT;
      vy -= gravity * DT;   // gravity decreases upward velocity
      xm += vx * DT;
      ym += vy * DT;

      // Abort if shot goes more than 1500m above battlefield ceiling
      if (ym > FIELD_HEIGHT_M + 1500) break;

      // Convert back to canvas pixels for the callback
      const px = xm * PX_PER_M;
      const py = canvasHeight - ym * PX_PER_M;

      if (onStep(px, py, vx, vy) === false) break;
    }

    return {
      x: xm * PX_PER_M,
      y: canvasHeight - ym * PX_PER_M,
    };
  }

  // Format wind as km/h (70 internal units = 100 km/h).
export function windLabel(wind) {
    const kmh = Math.round(windKmh(wind));
    if (kmh < 2) return 'calm';
    return wind > 0 ? `→ ${kmh} km/h` : `← ${kmh} km/h`;
  }

  // Raw km/h magnitude for external callers (windsock, etc.).
export function windKmh(wind) {
    return Math.min(Math.abs(wind) / 70 * 100, 100);
  }

  // Split at apex: launch N sub-projectiles from (apexX, apexY).
  // Each follows a ballistic arc subject to wind and gravity.
  // onLand(px, py, idx) called when each sub-projectile hits terrain.
  // onStep(px, py, idx) called each tick for rendering (optional).
  // Returns array of trails for rendering.
export function splitAtApex({ apexX, apexY, numProjectiles, parentVx,
                         spreadDeg, kickSpeed,
                         wind, gravity, canvasWidth, canvasHeight,
                         terrainGroundAt, onLand, onStep }) {
    const PX_PER_M = canvasWidth / FIELD_WIDTH_M;
    const spread = spreadDeg || (numProjectiles >= 5 ? 55 : 40);
    const kick   = kickSpeed || 18; // m/s

    const trails = [];

    for (let i = 0; i < numProjectiles; i++) {
      // Spread angles evenly across [-spread, +spread]
      const t = numProjectiles === 1 ? 0 : (i / (numProjectiles - 1)) * 2 - 1; // -1 to 1
      const offsetDeg = t * spread;

      // Convert offset angle to velocity components.
      // Spread is symmetric around straight-down from the apex — no warhead inherits
      // the pre-split horizontal trajectory.  For odd N, the centremost warhead (t=0)
      // fires straight down; all others fan out symmetrically left and right.
      const vx_ms = Math.sin(offsetDeg * Math.PI / 180) * kick;
      const vy_ms = -kick * Math.cos(offsetDeg * Math.PI / 180); // downward in metres

      // Simulate from apex using raw physics
      const DT = 0.1;
      const MAX_TICKS = 1500;
      let xm = apexX / PX_PER_M;
      let ym = (canvasHeight - apexY) / PX_PER_M;
      let vx = vx_ms;
      let vy = vy_ms; // already negative = downward in metre-space (upward in canvas)

      const windMs  = wind / 70 * 27.78;
      const windAcc = windMs * WIND_DRAG;

      const trail = [];
      let landed = false;

      for (let tick = 0; tick < MAX_TICKS; tick++) {
        vx += windAcc * DT;
        vy -= gravity * DT;
        xm += vx * DT;
        ym += vy * DT;

        const px = xm * PX_PER_M;
        const py = canvasHeight - ym * PX_PER_M;

        trail.push({ x: px, y: py });

        if (onStep) onStep(px, py, i);

        if (px < -50 || px > canvasWidth + 50 || py > canvasHeight + 50) break;

        if (terrainGroundAt && py >= terrainGroundAt(px)) {
          if (onLand) onLand(px, py, i);
          landed = true;
          break;
        }
      }

      trails.push({ trail, landed, idx: i });
    }

    return trails;
  }

