import { acceleration } from './flight.mjs'

// SI units. Right and up are positive. State belongs to the caller.
// A sweep returns null or the first {fraction, normal, ...} along the step.
// Stop at contact until the caller supplies a response and resumes motion.
export function step(state, environment, dt, sweep) {
  if (!(dt > 0 && Number.isFinite(dt))) throw new RangeError('Invalid time step')
  if (state.stopped) return { state, events: [] }
  const { ax, ay, chuteOpen = false } = acceleration(state, environment, dt)
  const at = t => ({
    ...state,
    chuteOpen,
    time: (state.time ?? 0) + t,
    x: state.x + state.vx * t + ax * t * t / 2,
    y: state.y + state.vy * t + ay * t * t / 2,
    vx: state.vx + ax * t,
    vy: state.vy + ay * t,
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

// Advance by elapsed playback time. Count complete ticks, retaining the remainder.
export function createClock(initial, environment, sweep, hz = 120, finished, integrate = step) {
  if (!Number.isFinite(hz) || hz <= 0) throw new RangeError('Invalid frequency')
  let state = initial
  let ticks = 0
  let elapsed = 0
  return function advance(seconds, speed = 1) {
    if (![seconds, speed].every(v => Number.isFinite(v) && v >= 0))
      throw new RangeError('Invalid playback interval')
    elapsed += seconds * speed
    const due = Math.floor(elapsed * hz + 1e-8)
    if (!Number.isSafeInteger(due)) throw new RangeError('Invalid tick count')
    const events = []
    while (ticks < due && !state.stopped && !state.finished) {
      const result = integrate(state, environment, 1 / hz, sweep)
      const distance = (state.distance ?? 0) + Math.hypot(result.state.x - state.x, result.state.y - state.y)
      state = { ...result.state, distance }
      events.push(...result.events)
      ticks++
      if (finished?.(state)) {
        state = { ...state, finished: true }
        break
      }
    }
    return { state, events }
  }
}
