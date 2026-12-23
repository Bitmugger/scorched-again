// Scorched Again — ballistics simulation
// All simulation is done in canvas-pixel space.
// Positive Y is downward (canvas convention).

const Physics = (() => {

  // Simulate a projectile step-by-step.
  //
  // angleDeg : firing angle in degrees (0 = right, 90 = straight up, 180 = left)
  // power    : 1–100 scalar
  // wind     : signed pixels/s² horizontal acceleration (positive = rightward)
  // gravity  : pixels/s² downward acceleration (positive = downward)
  //
  // onStep(x, y, vx, vy) is called each physics tick.
  // Return false from onStep to stop the simulation early (e.g. impact detected).
  //
  // Returns the final {x, y} position.
  function simulate({ x, y, angleDeg, power, wind, gravity, onStep }) {
    const DT        = 0.5;    // seconds per tick
    const MAX_TICKS = 4000;
    const SPEED     = power * 0.6;  // pixels per second at power=100

    const rad = angleDeg * Math.PI / 180;
    let vx = Math.cos(rad) * SPEED;
    let vy = -Math.sin(rad) * SPEED;  // negative = upward in canvas space
    let px = x;
    let py = y;

    for (let i = 0; i < MAX_TICKS; i++) {
      vx += wind    * DT;
      vy += gravity * DT;
      px += vx * DT;
      py += vy * DT;

      if (onStep(px, py, vx, vy) === false) break;
    }

    return { x: px, y: py };
  }

  // Convert a wind level (0–3) to a randomised wind value each round.
  function randomWind(level) {
    const max = [0, 15, 35, 70][level] || 0;
    return (Math.random() * 2 - 1) * max;
  }

  // Format wind for display: "→ 12" or "← 8" or "calm"
  function windLabel(wind) {
    const abs = Math.abs(wind).toFixed(1);
    if (Math.abs(wind) < 0.5) return 'calm';
    return wind > 0 ? `→ ${abs}` : `← ${abs}`;
  }

  return { simulate, randomWind, windLabel };
})();
