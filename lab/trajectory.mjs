import { launchAtSpeed } from './flight.mjs'
import { testFlight } from './rounds.mjs'
import { makeTarget, strike } from './target.mjs'
import { rangeChanges, recordShot } from './recorder.mjs'

export function launchState(config) {
  const radius = config.diameter / 2
  return { ...config, ...launchAtSpeed(config.speed, config.angle), time: 0,
    aerodynamic: !config.weapon || config.dragCoefficient > 0, radius, area: Math.PI * radius ** 2 }
}

export function conditions(c) {
  return { gravity: c.gravity, wind: c.wind * c.exposure, airDensity: c.airDensity,
    surface: { resistance: c.resistance, friction: c.surfaceFriction, restitution: c.surfaceRestitution } }
}

export function edgesOf(ground) {
  return ground.slice(1).map((b, id) => ({ a: ground[id], b, id }))
}

// Upper bound includes simultaneous events and fractional contact ticks.
export function through(rows, time) {
  let lo = 0, hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (rows[mid].time <= time + 1e-9) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function sampleAt(rows, time) {
  return rows[through(rows, time) - 1]
}

function resume(initial, row) {
  return { ...initial, ...row, area: Math.PI * row.radius ** 2 }
}

// The recorder owns the fixed-step samples. A revised range keeps the completed
// prefix and restarts only the remaining ticks, including any surviving children.
export function predict(config, ground, previous, time = 0, until = 60) {
  config = { ...config }
  ground = ground.map(p => ({ ...p }))
  const start = launchState(config)
  const environment = conditions(config)
  let target = makeTarget(ground, config)
  const recorder = recordShot(config, environment, ground, target)
  const { paths, events } = recorder
  let initial = start, children
  let revisions = []
  if (previous) {
    const tick = Math.floor(time * 120 + 1e-8) / 120
    for (const [name, rows] of Object.entries(previous.paths)) {
      const count = through(rows, tick)
      if (count) paths[name] = rows.slice(0, count)
    }
    events.push(...previous.events.slice(0, through(previous.events, tick)))
    initial = resume(start, paths.primary.at(-1))
    if (paths.child1) {
      children = Object.keys(paths).filter(key => key.startsWith('child')).sort()
        .map(key => resume(start, paths[key].at(-1)))
      initial = { ...children[Math.floor(children.length/2)], stopped: false, time: tick }
    }
    revisions = previous.revisions.filter(r => r.time < tick)
    revisions.push({ time: tick, ground, target, changes: rangeChanges(previous.config, config) })
  }
  let knockback
  const observer = {
    ...recorder,
    sample(body, path) {
      if (!previous || body !== initial) recorder.sample(body, path)
    },
    contacts(hits) {
      recorder.contacts(hits)
      let moved
      for (const hit of hits) {
        if (hit.id !== 'target') continue
        const result = strike(target, hit, config)
        knockback = result.vx
        target = moved = makeTarget(ground, { ...config, targetX: result.targetX })
        events.push({ type: 'target', time: hit.incoming.time, target, knockback,
          path:hit.child == null ? 'primary' : 'child'+hit.child, energy:result.energy })
      }
      return moved
    },
  }
  const advance = testFlight(initial, environment, ground, edgesOf(ground), target, observer, children)
  let { state } = advance(Math.ceil((until - initial.time) * 120 + 1e-8) / 120)
  // Fractional contacts can shorten a step. Cross the next edit before trimming.
  while (until < 60 && state.time <= until + 1e-9 && !state.stopped && !state.finished)
    state = advance(1/120).state
  const result = paths.child1 ? 'MIRV · centre'
    : knockback != null ? 'Target · ' + knockback.toFixed(1) + ' m/s'
    : state.stopReason === 'airburst' ? 'Airburst ' + state.clearance.toFixed(1) + ' m'
    : state.penetrationDepth != null ? 'Burrow ' + state.penetrationDepth.toFixed(1) + ' m'
    : state.stopReason === 'settled' ? 'Roller settled'
    : state.landed != null ? 'Roller'
    : state.stopped ? 'Impact' : state.time >= 60 - 1e-9 ? 'Time limit' : 'Outside range'
  events.push({ type: 'end', time: state.time, x: state.x, y: state.y })
  const report = recorder.finish(result, state, target, knockback)
  report.revisions = revisions
  if (previous) {
    report.ground = previous.ground
    report.target = previous.target
    report.config = previous.config
  }
  return report
}

// Recompute each edited segment only up to the next change. Never play imported samples.
export function refire(config, ground, revisions = []) {
  let report = predict(config, ground, undefined, 0, revisions[0]?.time)
  for (const [i, revision] of revisions.entries()) {
    const { changes, ground, time } = revision
    if (time >= report.outcome.time) break
    report = predict({ ...config, ...changes }, ground, report, time, revisions[i+1]?.time)
  }
  return report
}
