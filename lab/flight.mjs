const fullPowerSpeed = 90

// Bound the wait on nearly stationary impacts, in simulated seconds.
export const maxBurrowTime = 50

export function tunnelRadius(profile, fraction) {
  return (profile.startDiameter + (profile.endDiameter-profile.startDiameter)*fraction)/2
}

// Constant travel speed. A circular arc turns the incoming heading to level
// over the remaining distance. Works in either y convention.
export function tunnelPoint(angle, length, bend, distance) {
  const straight = length*bend
  const turned = Math.max(0, distance-straight)
  const delta = turned ? angle*turned/(length-straight) : 0
  const chord = delta ? 2*turned*Math.sin(delta/2)/delta : turned
  return {
    x: Math.min(distance,straight)*Math.cos(angle) + chord*Math.cos(angle-delta/2),
    y: Math.min(distance,straight)*Math.sin(angle) + chord*Math.sin(angle-delta/2),
    heading: angle-delta,
  }
}

// The lab accepts velocities outside the live game's 1–100 Power range.
export function equivalentPower(speed) {
  return speed * 100 / fullPowerSpeed
}

export function launch(power, angleDeg, multiplier = 1) {
  if (![power, angleDeg, multiplier].every(Number.isFinite) || power < 0 || power > 100 || multiplier < 0)
    throw new RangeError('Invalid launch settings')
  return launchAtSpeed(fullPowerSpeed * power / 100 * multiplier, angleDeg)
}

export function launchAtSpeed(speed, angleDeg) {
  const radians = angleDeg * Math.PI / 180
  return { vx: speed * Math.cos(radians), vy: speed * Math.sin(radians) }
}

export function acceleration(state, environment, dt = 1 / 120) {
  const { wind = 0, gravity = 9.81 } = environment
  const { density = 1, mass = 1, area = 0, dragCoefficient = 0, parachute } = state
  if (!Number.isFinite(density) || density <= 0) throw new RangeError('Invalid density')
  // Compatibility wind and air-relative drag are mutually exclusive.
  const chuteOpen = Boolean(parachute && state.vy < 0)
  if (!chuteOpen && !state.aerodynamic)
    return { ax: 0.12 * wind / density, ay: -gravity }

  const { airDensity = 1.225 } = environment
  const surface = chuteOpen ? parachute : { area, dragCoefficient }
  if (![airDensity, surface.area, surface.dragCoefficient, mass].every(v => Number.isFinite(v) && v >= 0) || mass === 0)
    throw new RangeError('Invalid drag settings')
  const relativeX = state.vx - wind
  const speed = Math.hypot(relativeX, state.vy)
  const rate = airDensity * surface.dragCoefficient * surface.area * speed / (2 * mass)
  // A large canopy must not reverse the airflow in a single tick.
  const drag = Math.min(rate, 1 / dt)
  return { ax: -relativeX * drag, ay: -gravity - state.vy * drag, chuteOpen }
}
