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
//   100 km/h → 27.78 m/s → ×0.120 → 3.33 m/s² → ~300 m drift on max shot (30 % width)

import { launch } from './lab/flight.mjs';
import { step } from './lab/motion.mjs';

export const FIELD_WIDTH_M  = 1000;   // metres
export const FIELD_HEIGHT_M = 600;
  const MAX_SPEED_MS   = 90;     // m/s at power = 100
  const WIND_DRAG      = 0.120;  // s⁻¹  (lateral drag coefficient)

// The shared engine uses metres with positive y up. Convert once here so
// live fire, the Demo and aim solvers can all supply the same pixel terrain.
// With constant gravity and compatibility wind the engine advances exactly
// over each 0.1 s display sample. Sweep between samples to catch narrow ridges.
function flyProjectile({ x, y, velocity, wind, gravity, canvasWidth, canvasHeight,
                         options, groundAt, shotWrap, onStep, stopAtApex }) {
  const scale = canvasWidth / FIELD_WIDTH_M;
  const env = { wind: wind / 70 * 27.78, gravity };
  let body = { x: x / scale, y: (canvasHeight - y) / scale, ...velocity,
    mass: options.flight.mass, density: options.density, time: 0 };

  function sweep(from, to) {
    const dx = (to.x - from.x) * scale;
    const dy = (to.y - from.y) * scale;
    const count = Math.max(1, Math.ceil(Math.abs(dx)));
    let clearance = groundAt(from.x * scale) - (canvasHeight - from.y * scale);
    for (let i = 1; i <= count; i++) {
      const px = from.x * scale + dx * i / count;
      if (px < 0 || px >= canvasWidth) break;
      const next = groundAt(px) - (canvasHeight - from.y * scale - dy * i / count);
      if (next <= 0) {
        const part = clearance > 0 ? clearance / (clearance - next) : 0;
        return { fraction: (i - 1 + part) / count };
      }
      clearance = next;
    }
    return null;
  }

  for (let tick = 0; tick < 2000; tick++) {
    const apex = stopAtApex && gravity > 0 && body.vy >= 0 && body.vy <= gravity * 0.1;
    const dt = apex ? body.vy / gravity : 0.1;
    if (dt > 0) body = step(body, env, dt, groundAt ? sweep : null).state;
    if (body.y > FIELD_HEIGHT_M + 1500) break;
    let outside = body.x < 0 || body.x >= FIELD_WIDTH_M;
    let bounceX;
    if (outside && shotWrap === 'wrap') {
      body.x = (body.x + FIELD_WIDTH_M) % FIELD_WIDTH_M;
      outside = false;
    } else if (outside && shotWrap === 'bounce') {
      bounceX = body.x < 0 ? 0 : canvasWidth;
      body.x = body.x < 0 ? -body.x : 2 * FIELD_WIDTH_M - body.x;
      body.vx *= -1;
      outside = false;
    }
    const event = body.stopped ? 'ground' : outside ? 'outside' : apex ? 'apex' : null;
    x = body.x * scale;
    y = canvasHeight - body.y * scale;
    if (event === 'ground') y = groundAt(x);
    if (onStep(x, y, body.vx, body.vy, event, bounceX, body.time) === false || event || y > canvasHeight + 50) break;
  }
  // Keep the launch separate from the final velocity so Dev Mode can report
  // the actual shared-engine shot, including any launch speed adjustment.
  return { x, y, launchVelocity: velocity };
}

  // Simulate a projectile step-by-step.
  //
  // x, y          : start position in canvas pixels
  // angleDeg      : 0 = right, 90 = straight up, 180 = left
  // power         : 1–100
  // wind          : signed physics units (max ±70 ≡ ±100 km/h)
  // gravity       : m/s²  (9.8 = Earth; pass multiplier × 9.8 from caller)
  // canvasWidth,
  // canvasHeight  : current canvas dimensions in pixels
  // options       : weapon definition. Only migrated rounds have a flight profile.
  //
  // onStep(px, py, vx_ms, vy_ms, event, bounceX) called each tick in canvas-pixel coords.
  // bounceX identifies a wall crossed between samples without adding a simulation tick.
  // Return false from onStep to stop early.
export function simulate({ x, y, angleDeg, power, wind, gravity,
                      canvasWidth, canvasHeight, onStep, options, groundAt, shotWrap, stopAtApex }) {
    if (options?.flight) {
      const velocity = launch(power, angleDeg, options.flight.speed);
      return flyProjectile({ x, y, velocity, wind, gravity, canvasWidth, canvasHeight,
        onStep, options, groundAt, shotWrap, stopAtApex });
    }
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
    // Divide wind acceleration by projectile density (heavier = less wind drift)
    const density  = (options && options.density != null) ? options.density : 1.0;
    const windMs  = wind / 70 * 27.78;
    const windAcc = (windMs * WIND_DRAG) / density;   // m/s² lateral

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
export function splitAtApex({ apexX, apexY, numProjectiles, parentVx, parentVy,
                         spreadDeg, kickSpeed,
                         wind, gravity, canvasWidth, canvasHeight,
                         terrainGroundAt, onLand, onStep, options, shotWrap, craterPreview }) {
    const PX_PER_M = canvasWidth / FIELD_WIDTH_M;
    const spread = spreadDeg || (numProjectiles >= 5 ? 55 : 40);
    const kick   = kickSpeed ?? options?.flight?.kick ?? 18; // m/s
    const centreIdx = Math.floor(numProjectiles / 2); // centre warhead for odd N

    const trails = [];
    const pending = [];

    for (let i = 0; i < numProjectiles; i++) {
      // Spread angles evenly across [-spread, +spread]
      const t = numProjectiles === 1 ? 0 : (i / (numProjectiles - 1)) * 2 - 1; // -1 to 1
      const offsetDeg = t * spread;

      // Centre warhead continues on the parent's exact trajectory (#227).
      // All others spread symmetrically but keep parent horizontal velocity (#182).
      let vx, vy;
      if (i === centreIdx) {
        vx = parentVx || 0;
        vy = parentVy || 0;
      } else {
        const vx_ms = Math.sin(offsetDeg * Math.PI / 180) * kick;
        const vy_ms = -kick * Math.cos(offsetDeg * Math.PI / 180); // downward in metres
        vx = vx_ms + (parentVx || 0); // inherit parent horizontal velocity (#182)
        vy = vy_ms;
      }

      if (options?.flight) {
        // Split the mass evenly. Each warhead inherits the parent's wind
        // response so the centre continues along the predicted trajectory.
        const child = { density: options.density, flight: { mass: options.flight.mass / numProjectiles } };
        const predict = () => {
          const trail = [{ x: apexX, y: apexY }];
          let impactTime = Infinity;
          flyProjectile({ x: apexX, y: apexY, velocity: { vx, vy }, wind, gravity,
            canvasWidth, canvasHeight, groundAt: craterPreview?.groundAt ?? terrainGroundAt, options: child, shotWrap,
            onStep(x, y, vx, vy, event, bounceX, time) {
              trail.push(bounceX == null ? { x, y } : { x, y, bounceX });
              if (event === 'ground') impactTime = time;
            },
          });
          trails[i] = { trail, landed: Number.isFinite(impactTime), impactTime, idx:i };
        };
        predict();
        if (craterPreview && trails[i].landed) pending.push({ i, predict });
        continue;
      }

      // Legacy scatter weapons and reference recordings.
      const DT = 0.1;
      const MAX_TICKS = 1500;
      let xm = apexX / PX_PER_M;
      let ym = (canvasHeight - apexY) / PX_PER_M;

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

    // Resolve by swept contact time, even when several contacts share a
    // display tick. Simultaneous hits share the same pre-impact surface.
    while (pending.length) {
      pending.sort((a, b) => trails[a.i].impactTime - trails[b.i].impactTime);
      const first = trails[pending[0].i].impactTime;
      if (!Number.isFinite(first)) break;
      while (pending.length && trails[pending[0].i].impactTime <= first + 1e-9) {
        const { i } = pending.shift();
        const { x, y } = trails[i].trail.at(-1);
        craterPreview.carve(x, y, options.radius * PX_PER_M);
      }
      // Excavation only lowers ground. Paths that still hit their original
      // surface cannot have gained an earlier collision.
      for (const { i, predict } of pending) {
        const end = trails[i].trail.at(-1);
        if (trails[i].landed && end.y !== craterPreview.groundAt(end.x)) predict();
      }
    }
    // Only publish final paths. A prediction can be superseded by a crater.
    if (options?.flight) for (const { trail, landed, idx } of trails) {
      if (onStep) for (const { x, y } of trail.slice(1)) onStep(x, y, idx);
      if (landed) onLand?.(trail.at(-1).x, trail.at(-1).y, idx);
    }
    return trails;
  }

  // ── Aim solver (#545) ──────────────────────────────────────────────────────
  // Scan an angle × power grid and return the (angleDeg, power, dist) triplet
  // whose trajectory lands closest to (targetX, targetY).
  //
  // Parameters — all in canvas-pixel units unless stated:
  //   shooterX / shooterY  : firing position
  //   targetX  / targetY   : aim target position
  //   wind / gravity       : passed straight through to simulate()
  //   canvasWidth / canvasHeight
  //   groundAt(x)          : function returning terrain surface canvas-Y at x
  //
  // Returns { bestAngle, bestPower, bestDist } where bestDist is in pixels.
  // bestAngle and bestPower are always set (defaults 90 / 50) so the caller
  // can apply the closest-found solution even when no shot lands within the
  // 25 px proximity threshold (#545).
export function findAimSolution({ shooterX, shooterY, muzzleAt, targetX, targetY,
                                   wind, gravity, canvasWidth, canvasHeight,
                                   groundAt, options, shotWrap }) {
    const ANGLE_STEP = 5;
    const POWER_STEP = 10;
    let bestAngle = 90, bestPower = 50, bestDist = Infinity;

    for (let angleDeg = 10; angleDeg <= 170; angleDeg += ANGLE_STEP) {
      const origin = muzzleAt?.(angleDeg) ?? { x:shooterX, y:shooterY };
      if (muzzleAt && origin.y >= groundAt(origin.x)) continue;
      for (let power = 10; power <= 100; power += POWER_STEP) {
        let landX = shooterX, landY = shooterY;

        simulate({
          x: origin.x, y: origin.y,
          angleDeg, power,
          wind, gravity, canvasWidth, canvasHeight, groundAt, options, shotWrap,
          onStep(px, py) {
            landX = px; landY = py;
            if (px < 0 || px > canvasWidth) return false;
            if (py > canvasHeight + 50)     return false;
            if (py >= groundAt(px))          return false;  // hit terrain
            if (Math.hypot(px - targetX, py - targetY) < 25) return false;  // close enough
          }
        });

        const dist = Math.hypot(landX - targetX, landY - targetY);
        if (dist < bestDist) {
          bestDist  = dist;
          bestAngle = angleDeg;
          bestPower = power;
        }
      }
    }

    return { bestAngle, bestPower, bestDist };
  }

