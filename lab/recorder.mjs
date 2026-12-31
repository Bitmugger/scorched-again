import { sampleSlope } from './terrain.mjs'

const format = 'proving-ground/1'
const engine = new URL(import.meta.url).searchParams.get('v') ?? 'development'

// Keep only the changing quantities per step. All coordinates are in metres, y up.
export function recordShot(config, environment, ground, target) {
  const id = 'PG-' + Array.from(crypto.getRandomValues(new Uint8Array(6)),
    byte => byte.toString(16).padStart(2, '0')).join('')
  const report = {
    format, engine, id, created: new Date().toISOString(), observation: '',
    config, environment, ground, target, hz: 120,
    units: 'SI, y up. Slope in radians. Acceleration is the velocity change over the preceding step.',
    paths: {}, events: [],
  }
  const paths = report.paths
  let direction = 0

  function sample(body, path = 'primary') {
    const { time = 0, x, y, vx, vy, mass, rollingSpeed, penetrationDepth } = body
    const samples = paths[path] ??= []
    const previous = samples.at(-1)
    const dt = previous ? time - previous.time : 0
    const slope = sampleSlope(ground, x, config.offset)
    const row = {
      time, x, y, vx, vy, mass, radius: body.radius, stopped: body.stopped,
      landed: body.landed, stopReason: body.stopReason, bounces: body.bounces,
      distance: previous ? previous.distance + Math.hypot(x-previous.x, y-previous.y) : body.distance ?? 0,
      ax: dt > 0 ? (vx - previous.vx) / dt : null,
      ay: dt > 0 ? (vy - previous.vy) / dt : null,
      energy: mass * (vx*vx + vy*vy) / 2,
      slope: slope?.angle, penetrationDepth, penetrationWork:body.penetrationWork, rollingSpeed,
    }
    if (rollingSpeed != null) {
      if (body.stopReason === 'settled') report.events.push({ type:'rest', time, x, y })
      row.rest = body.rest
      row.rolling = body.rollingDiagnostics
      const sign = Math.sign(rollingSpeed)
      if (direction && sign && sign !== direction)
        report.events.push({ type: 'reversal', time, x, y })
      if (sign) direction = sign
    }
    if (path === 'primary' && previous?.vy > 0 && vy <= 0 && rollingSpeed == null) {
      const f = previous.vy / (previous.vy - vy)
      report.events.push({ type: 'apex', time: previous.time + dt*f,
        x: previous.x + f*(x-previous.x), y: previous.y + f*(y-previous.y) })
    }
    if (body.stopped && penetrationDepth > 0)
      report.events.push({ type:'penetration', time,x,y, penetrationDepth, work:body.penetrationWork,
        remaining:row.energy, reason:body.stopReason })
    if (body.stopReason === 'airburst') {
      row.clearance = body.clearance
      report.events.push({ type:'airburst', time, path, x,y, clearance:body.clearance })
    }
    samples.push(row)
    if (body.stopped || x < 0 || x > 1000 || y < 0 || time >= 60 - 1e-9) {
      const reason = body.stopReason ?? (body.stopped ? 'contact' : time >= 60 - 1e-9 ? 'time limit' : 'outside range')
      report.events.push({ type: 'stop', path, time, x, y, reason })
    }
  }
  function contacts(events) {
    for (const { id, normal, tangent, incoming, child, bounce } of events) {
      const { x,y,time,vx,vy,radius } = incoming
      report.events.push({ type: 'contact', path: child == null ? 'primary' : 'child' + child,
        id, time, vx, vy, normal, tangent, x: x-normal.x*radius, y: y-normal.y*radius })
      if (bounce) report.events.push({ type:'bounce', path:child == null ? 'primary' : 'child'+child,
        time, x, y, ...bounce })
    }
  }
  return {
    paths, events: report.events, sample, contacts,
    departure({ time,x,y,vx,vy }) {
      report.events.push({ type:'takeoff', time,x,y,vx,vy })
    },
    split(apex, children) {
      sample(apex)
      report.events.push({ type: 'split', time: apex.time, x: apex.x, y: apex.y })
      children.forEach((child,i) => sample({ ...child, distance: paths.primary.at(-1).distance }, 'child' + i))
    },
    finish(result, state, finalTarget, knockback) {
      const order = { target: 1, stop: 2, end: 3 }
      report.events.sort((a,b) => a.time - b.time || (order[a.type] ?? 0) - (order[b.type] ?? 0))
      report.outcome = { result, time: state.time, x: state.x, y: state.y, finalTarget, knockback }
      return report
    },
  }
}

export function downloadReport(report) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report)], { type: 'application/json' }))
  link.download = report.id + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}

// Only validated initial conditions and geometry enter the running simulation.
// Recorded events are evidence for comparison, never commands to execute.
export function readReport(text, accepts) {
  const report = JSON.parse(text)
  const ground = report?.ground
  if (report?.format !== format || !/^PG-[0-9a-f]{12}$/.test(report.id) ||
      !Array.isArray(ground) || ground.length < 2 || ground.length > 1000 ||
      ground[0]?.x !== 0 || ground.at(-1)?.x !== 1000 ||
      !ground.every(({x,y},i) => Number.isFinite(x) && Number.isFinite(y) && y >= 0 && y <= 597 &&
        (!i || x >= ground[i-1].x)) ||
      !report.paths?.primary?.length || !report.outcome || !accepts(report.config, ground)) {
    throw new Error('Incompatible shot report')
  }
  return report
}
