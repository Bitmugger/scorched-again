import { edgesOf, launchState, through } from './trajectory.mjs'

// A seek reconstructs display state only. No collision or damage callbacks run.
export function frameAt(report, seconds) {
  const time = Math.max(0, Math.min(seconds, report.outcome.time))
  const paths = {}
  for (const [key, rows] of Object.entries(report.paths)) {
    const count = through(rows, time)
    if (count) paths[key] = rows.slice(0, count)
  }
  const revisions = report.revisions ?? []
  const revision = revisions[through(revisions,time)-1]
  const ground = revision?.ground ?? report.ground
  let target = revision ? revision.target : report.target
  const children = Object.keys(paths).filter(key => key.startsWith('child')).sort()
  const centre = children[Math.floor(children.length / 2)]
  let hit, energy
  for (const event of report.events) {
    if (event.time > time + 1e-9) break
    const tracked = event.path === 'primary' || event.path === centre
    if (event.type === 'contact' && tracked) hit = event
    if (event.type === 'takeoff' || (event.type === 'bounce' && tracked)) hit = null
    if (event.type === 'target') {
      if (!revision || event.time > revision.time) target = event.target
      if (event.energy) {
        energy ??= {}
        for (const [key,value] of Object.entries(event.energy)) energy[key] = (energy[key] ?? 0)+value
      }
    }
  }
  const trail = centre ? paths.primary.concat(paths[centre]) : paths.primary.slice()
  const apex = paths.primary.at(-1)
  const branches = children.filter(key => key !== centre).map(key => [apex,...paths[key]])
  const state = { ...launchState(report.config), ...trail.at(-1) }
  state.area = Math.PI * state.radius ** 2
  trail[trail.length - 1] = state
  state.damage = energy?.damage
  return { time, ground, edges: edgesOf(ground), target, hit, paths, trail, branches, energy,
    environment: report.environment, origin: { x: report.config.x, y: report.config.y } }
}

export function playback(report, start = 0) {
  let time = start
  let cursor = start ? through(report.events, start) : 0
  return seconds => {
    time = Math.min(time + seconds, report.outcome.time)
    const end = through(report.events, time)
    const events = report.events.slice(cursor, end)
    cursor = end
    return { frame: frameAt(report, time), events, done: time >= report.outcome.time }
  }
}
