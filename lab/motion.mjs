// SI units. Right and up are positive. State belongs to the caller.
// A sweep returns null or the first {fraction, normal, ...} along the step.
// Stop at contact until the caller supplies a response and resumes motion.
export function step(state, environment, dt, sweep) {
  if (!(dt > 0 && Number.isFinite(dt))) throw new RangeError('Invalid time step')
  if (state.stopped) return { state, events: [] }
  const { gravity = 9.81 } = environment
  const at = t => ({
    ...state,
    time: (state.time ?? 0) + t,
    x: state.x + state.vx * t,
    y: state.y + state.vy * t - gravity * t * t / 2,
    vy: state.vy - gravity * t,
  })
  const end = at(dt)
  const hit = sweep?.(state, end)
  if (!hit) return { state: end, events: [] }
  if (!(hit.fraction >= 0 && hit.fraction <= 1)) throw new RangeError('Invalid contact fraction')
  const incoming = at(dt * hit.fraction)
  // Match the exact point on the swept segment.
  incoming.x = state.x + (end.x - state.x) * hit.fraction
  incoming.y = state.y + (end.y - state.y) * hit.fraction
  return {
    state: { ...incoming, stopped: true },
    events: [{ ...hit, type: 'contact', incoming }],
  }
}
