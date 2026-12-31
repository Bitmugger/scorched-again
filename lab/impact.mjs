// Resolve a frictionless normal impact. The normal points from B towards A.
// Report impulse supplied by any fixed supports to the two-body system.
export function impact(a, b, normal, restitution = 0) {
  const length = Math.hypot(normal.x, normal.y)
  if (![length, a.mass, b.mass].every(v => Number.isFinite(v) && v > 0) ||
      !Number.isFinite(restitution) || restitution < 0 || restitution > 1)
    throw new RangeError('Invalid contact properties')
  const nx = normal.x / length, ny = normal.y / length
  const inverseMass = body => body.anchored ? 0 : 1 / body.mass
  const inverseSum = inverseMass(a) + inverseMass(b)
  const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
  const impulse = inverseSum ? (1 + restitution) * Math.max(0, closing) / inverseSum : 0

  function report(body, sign) {
    const delta = sign * impulse * inverseMass(body)
    const state = { ...body, vx: body.vx + delta * nx, vy: body.vy + delta * ny }
    return { state, before: measure(body), after: measure(state) }
  }
  const support = impulse * (Number(Boolean(b.anchored)) - Number(Boolean(a.anchored)))
  return {
    a: report(a, 1), b: report(b, -1),
    externalImpulse: { x: support * nx, y: support * ny },
  }
}

function measure({ mass, vx, vy }) {
  return {
    momentum: { x: mass * vx, y: mass * vy },
    kineticEnergy: mass * (vx * vx + vy * vy) / 2,
  }
}
