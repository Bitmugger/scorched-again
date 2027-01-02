import { presets, sampleSlope, terrain } from './terrain.mjs'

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
      landed: body.landed, entryAngle: body.entryAngle, stopReason: body.stopReason, bounces: body.bounces,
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

// A shot fired from an older file can have terrain that the current preset
// no longer generates. In that case even Compact needs the original vertices.
function compactGround(ground, config) {
  if (presets.includes(config.terrain) && Number.isInteger(config.seed)) {
    const generated = terrain(config.terrain, config.seed)
    if (ground.length === generated.length &&
        ground.every(({x,y}, i) => x === generated[i].x && y === generated[i].y)) return undefined
  }
  return ground
}

function position(target) {
  if (target) return { x: target.x, y: target.y }
}

// Project the clipboard copy only. History and playback always own full paths.
export function reportForCopy(report, detail) {
  if (detail === 'full') return report
  const { paths, ...summary } = report
  if (detail === 'normal') return { ...summary, detail }
  if (detail !== 'compact') throw new Error('Unknown report detail')
  const { environment, target, ground, events, outcome, revisions, ...info } = summary
  return {
    ...info, detail, ground: compactGround(ground, report.config),
    events: events.map(e => e.target ? { ...e, target: position(e.target) } : e),
    outcome: { ...outcome, finalTarget: position(outcome.finalTarget) },
    revisions: revisions?.map(({ time, changes, ground }) => ({
      time, changes, ground: compactGround(ground, { ...report.config, ...changes }),
    })),
  }
}

export function downloadReport(report) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report)], { type: 'application/json' }))
  link.download = report.id + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}

function readGround(ground, config, detail) {
  if (ground === undefined && detail === 'compact' && presets.includes(config?.terrain) &&
      Number.isInteger(config.seed)) return terrain(config.terrain, config.seed)
  if (!Array.isArray(ground) || ground.length < 2 || ground.length > 1000 ||
      ground[0]?.x !== 0 || ground.at(-1)?.x !== 1000 ||
      !ground.every(({x,y},i) => Number.isFinite(x) && Number.isFinite(y) && y >= 0 && y <= 597 &&
        (!i || x >= ground[i-1].x))) throw new Error('Invalid terrain')
  return ground
}

// These are the only settings that can change during flight. Each revision
// describes its differences from launch so several edits on one tick collapse.
const rangeKeys = ['terrain', 'seed', 'targetMode', 'targetX', 'targetMass', 'width',
  'height', 'strength', 'targetFriction', 'targetRestitution']

export function rangeChanges(initial, current) {
  return Object.fromEntries(rangeKeys.filter(key => initial[key] !== current[key])
    .map(key => [key, current[key]]))
}

// Older full reports stored the revised geometry without the editable fields.
function previousTarget(target) {
  if (!target) return { targetMode: 'Off' }
  return { targetMode: target.anchored ? 'Anchored' : 'Movable', targetX: target.x,
    targetMass: target.mass, width: target.width, height: target.height, strength: target.strength }
}

// Rebuild from validated inputs only. Recorded events are evidence for comparison.
export function readReport(text, accepts) {
  const report = JSON.parse(text)
  const { detail = 'full' } = report ?? {}
  if (report?.format !== format || !/^PG-[0-9a-f]{12}$/.test(report.id) ||
      !['full', 'normal', 'compact'].includes(detail) ||
      (detail === 'full' && (!Array.isArray(report.paths?.primary) || !report.paths.primary.length)) ||
      !Array.isArray(report.events) || !report.outcome ||
      (report.revisions !== undefined && !Array.isArray(report.revisions)))
    throw new Error('Incompatible shot report')

  const { config } = report
  report.ground = readGround(report.ground, config, detail)
  if (!accepts(config, report.ground)) throw new Error('Invalid shot settings')
  let last = -1
  for (const revision of report.revisions ?? []) {
    const { time } = revision
    if (detail === 'full' && revision.changes === undefined)
      revision.changes = previousTarget(revision.target)
    const { changes } = revision
    if (!Number.isFinite(time) || time < 0 || time >= 60 || time <= last ||
        Math.abs(time * 120 - Math.round(time * 120)) > 1e-8 ||
        !changes || typeof changes !== 'object' || Array.isArray(changes) ||
        !Object.keys(changes).every(key => rangeKeys.includes(key)))
      throw new Error('Invalid range change')
    last = time
    const settings = { ...config, ...changes }
    // The cannon must clear the original ground only at launch.
    if (!accepts(settings, report.ground)) throw new Error('Invalid range settings')
    revision.ground = readGround(revision.ground, settings, detail)
  }
  return report
}
