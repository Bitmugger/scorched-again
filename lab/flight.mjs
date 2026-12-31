export function launch(power, angleDeg, multiplier = 1) {
  if (![power, angleDeg, multiplier].every(Number.isFinite) || power < 0 || power > 100 || multiplier < 0)
    throw new RangeError('Invalid launch settings')
  const speed = 0.9 * power * multiplier
  const radians = angleDeg * Math.PI / 180
  return { vx: speed * Math.cos(radians), vy: speed * Math.sin(radians) }
}

export function acceleration(state, { wind = 0, gravity = 9.81 }) {
  const { density = 1 } = state
  if (!Number.isFinite(density) || density <= 0) throw new RangeError('Invalid density')
  return { ax: 0.12 * wind / density, ay: -gravity }
}
