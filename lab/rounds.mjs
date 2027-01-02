import { step, createClock } from './motion.mjs'
import { diggerPath, tunnelPoint, maxBurrowTime } from './flight.mjs'
import { elevation, sampleSlope } from './terrain.mjs'
import { createSweep } from './contact.mjs'

// Laboratory examples only. Speeds and dimensions are tuned for the 1 km range.
export const rounds = {
  Sabot: { angle: 12, speed: 125, mass: 8, diameter: 0.09, exposure: 0.5, dragCoefficient: 0.19 },
  HEAT: { angle: 22, speed: 95, mass: 12, diameter: 0.18, exposure: 1, dragCoefficient: 0.4 },
  Roller: { angle: 28, speed: 58, mass: 15, diameter: 0.4, exposure: 0.7, dragCoefficient: 0.47,
    spin: -12, friction: 0.3, rolling: 0.09 },
  MIRV: { angle: 55, speed: 85, mass: 18, diameter: 0.3, exposure: 0.8, dragCoefficient: 0.32 },
  'Ground Hog': { angle: 45, speed: 78, mass: 12, diameter: 0.16, exposure: 0.8, dragCoefficient: 0.3,
    penetration: 2 },
}

// Keep launcher angle and speed independent of the weapon. Zero drag uses
// Battlefield wind response. Positive drag opts back into lab aerodynamics.
export function battlefieldRound(w) {
  const { mass, kick, friction, rolling, offset, burrowSpeed } = w.flight
  const weapon = { id:w.id, warheads:w.warheads, spreadDeg:w.spreadDeg, kick,
    roller:w.roller, offset, burrowSpeed, depth:w.flight.depth, digDistance:w.flight.digDistance,
    startDiameter:w.flight.startDiameter, endDiameter:w.flight.endDiameter }
  let hint = 'Battlefield wind response. Set positive drag to test aerodynamics. Target readings measure kinetic impact.'
  if (w.warheads) hint = 'Splits into ' + w.warheads + ' at the apex. Data follows the centre round.'
  if (w.roller) hint = 'Rolls after impact. Adjust rolling resistance under Impact.'
  if (w.gopher) hint = 'Burrows along the impact direction. The range uses a fixed 1 km reference scale and leaves soil intact.'
  if (w.digger) hint = 'Travels straight through soil. Zero stops on contact. The range leaves soil intact.'
  if (w.tracer) hint = 'Matches HEAT flight. Target readings measure kinetic impact only.'
  return { mass, friction, rolling, bend:w.flight.bend, dragCoefficient:0, exposure:1/w.density,
    diameter:w.roller ? 0.4 : w.warheads ? 0.3 : 0.2, weapon, smoke:w.smoke, hint }
}

const outside = s => s.x < 0 || s.x > 1000 || s.y < 0
const finished = s => outside(s) || s.time >= 60 - 1e-9

// Only the centre child continues in the main readout. Siblings have independent
// states, swept contacts and trails, but share the parent's playback clock.
function split(parent) {
  const w = parent.weapon
  const count = w?.warheads ?? 3
  const scale = Math.cbrt(1/count)
  return Array.from({ length:count }, (_,i) => {
    const side = 2*i/(count-1)-1
    const angle = side * (w?.spreadDeg ?? 0) * Math.PI/180
    return { ...parent, mass: parent.mass / count, area: parent.area * scale ** 2,
      diameter: parent.diameter * scale, radius: parent.radius * scale,
      vx: parent.vx + (w ? w.kick*Math.sin(angle) : side*14),
      vy: side === 0 ? 0 : w ? -w.kick*Math.cos(angle) : -8 }
  })
}

// Normal points away from the surface. Keep the signed tangent component.
export function rebound(body, hit) {
  if (!body.ricochet || hit.id === 'target' || (body.bounces ?? 0) >= body.maxBounces) return
  const { normal:n, tangent:t } = hit
  const closing = -(body.vx*n.x + body.vy*n.y)
  const along = body.vx*t.x + body.vy*t.y
  const incidence = Math.atan2(closing, Math.abs(along)) * 180 / Math.PI
  const out = closing * body.restitution
  if (incidence > body.maxAngle || out < 0.3) return
  const slide = along * (1 - body.friction)
  return { ...body, stopped:false, bounces:(body.bounces ?? 0) + 1,
    vx:slide*t.x + out*n.x, vy:slide*t.y + out*n.y }
}

// Cross the terrain profile translated vertically by the selected clearance.
// Only downward crossings relative to the ground can trigger. Clip the segment
// to the swept hit first so a nearer solid contact always wins.
function burstPoint(s, end, ground) {
  const dx = end.x-s.x, dy = end.y-s.y
  let first = 1
  let found = false
  for (let i=1; i<ground.length; i++) {
    const a = ground[i-1], b = ground[i]
    const w = b.x-a.x, h = b.y-a.y
    const closing = h*dx - w*dy
    if (closing <= 0) continue
    const t = (w*(s.y-a.y-s.airburst)-h*(s.x-a.x))/closing
    if (t <= 0 || t > first) continue
    const x = s.x+dx*t, y = s.y+dy*t
    if (x < a.x || x > b.x) continue
    if (!w && (y-s.airburst < Math.min(a.y,b.y) || y-s.airburst > Math.max(a.y,b.y))) continue
    first = t
    found = true
  }
  if (!found || (end.stopped && first === 1)) return null
  const x = s.x + dx*first, y = s.y + dy*first
  return { ...s, x,y, time:(s.time ?? 0) + first*(end.time-(s.time ?? 0)),
    vx:s.vx + (end.vx-s.vx)*first, vy:s.vy + (end.vy-s.vy)*first,
    clearance:y-elevation(ground,x), stopped:true, stopReason:'airburst' }
}

function fly(s, env, dt, sweep, ground) {
  const result = step(s, env, dt, sweep)
  if (s.airburst > 0) {
    const burst = burstPoint(s,result.state,ground)
    if (burst) return { state:burst, events:[] }
  }
  const hit = result.events[0]
  if (hit) {
    const next = rebound(result.state, hit)
    if (next) {
      result.state = next
      hit.bounce = { vx:next.vx, vy:next.vy, count:next.bounces }
    }
  }
  return result
}

// Work against the material is cost × distance. Clip the last step to the
// actual boundary so unused energy remains measurable at an exit or cap.
export function burrow(s, env, dt, ground) {
  const speed = Math.hypot(s.vx,s.vy)
  // Gopher tunnels use fixed travel, unlike the energy-limited Ground Hog.
  // One range unit per reference column on the 1000 m lab canvas.
  if (s.weapon?.depth || s.digLength) {
    const length = s.digLength ?? s.weapon.depth
    const point = d => tunnelPoint(s.entryAngle, length, s.digLength ? 1 : (s.bend ?? 100)/100, d)
    const from = point(s.penetrationDepth)
    let depth = Math.min(length, s.penetrationDepth + speed*dt)
    let to = point(depth)
    const floor = s.y+to.y-from.y < s.radius
    if (floor) {
      depth = s.penetrationDepth + (depth-s.penetrationDepth)*(s.y-s.radius)/(from.y-to.y)
      to = point(depth)
    }
    const sign = Math.sign(s.vx) || 1
    return { ...s, x:s.x+sign*(to.x-from.x), y:floor ? s.radius : s.y+to.y-from.y,
      vx:sign*speed*Math.cos(to.heading), vy:speed*Math.sin(to.heading),
      time:s.time+(depth-s.penetrationDepth)/speed, penetrationDepth:depth,
      stopped:floor || depth === length, stopReason:floor ? 'floor' : depth === length ? 'burrow limit' : undefined }
  }
  const cost = env.surface.resistance / s.penetration
  const energy = s.mass * speed**2 / 2
  if (!(cost > 0 && Number.isFinite(cost)) || !speed)
    return { ...s, stopped:true, stopReason:'no penetration' }
  const ux = s.vx/speed, uy = s.vy/speed
  const t = Math.min(dt, speed*s.mass/cost)
  let travel = (speed - cost*t/(2*s.mass))*t
  let stopReason = null
  function limit(distance, reason) {
    if (distance >= 0 && distance <= travel + 1e-10) {
      travel = distance
      stopReason = reason
    }
  }
  limit(energy/cost,'energy exhausted')
  limit(100-s.penetrationDepth,'burrow limit')
  if (uy < 0) limit((s.y-s.radius)/-uy,'floor')
  // Intersect outward crossings only, including vertical faces.
  for (let i=1; i<ground.length; i++) {
    const a = ground[i-1], b = ground[i]
    const dx = b.x-a.x, dy = b.y-a.y
    const outward = dx*uy-dy*ux
    if (outward <= 0) continue
    const distance = (dx*(a.y-s.y)-dy*(a.x-s.x)+s.radius*Math.hypot(dx,dy))/outward
    const along = (s.x+distance*ux-a.x)*dx + (s.y+distance*uy-a.y)*dy
    if (along >= 0 && along <= dx*dx+dy*dy) limit(distance,'terrain exit')
  }
  const remaining = stopReason === 'energy exhausted' ? 0 : Math.max(0,energy-cost*travel)
  const v = Math.sqrt(2*remaining/s.mass)
  return { ...s, x:s.x+ux*travel, y:s.y+uy*travel, vx:ux*v, vy:uy*v,
    time:s.time + 2*travel/(speed+v), penetrationDepth:s.penetrationDepth+travel,
    penetrationWork:(s.penetrationWork ?? 0)+cost*travel, stopped:Boolean(stopReason), stopReason }
}

// Project both velocity components onto the local slope. This same response
// applies on first contact and whenever a Roller lands after leaving a crest.
export function landRoller(body, ground, minimumSpeed = 0) {
  const { angle } = sampleSlope(ground, body.x, body.offset)
  const tx = Math.cos(angle), ty = Math.sin(angle)
  let speed = (body.vx * tx + body.vy * ty) * (1 - body.friction)
  // Only the Battlefield supplies a minimum on the initial landing.
  if (Math.abs(angle) <= Math.PI / 60 && Math.abs(speed) < minimumSpeed) {
    speed = (Math.sign(body.vx) || 1) * minimumSpeed
  }
  return { ...body, stopped:false, landed:body.time, rest:0,
    vx:speed*tx, vy:speed*ty, rollingSpeed:speed }
}

export function roll(s, env, dt, ground) {
  // Don't average across a vertical wall. Stay on the supporting shelf up to its lip.
  const wall = ground.find((p,i) => i && p.x === ground[i-1].x && Math.abs(p.x-s.x) <= s.offset)
  // Near rest, limit smoothing to one second of travel (minimum 10 cm)
  // so a distant hillside cannot keep pushing a stationary ball uphill.
  const offset = Math.min(s.offset, Math.max(0.1, Math.abs(s.rollingSpeed)))
  const { angle } = sampleSlope(ground, s.x, wall ? Math.max(1e-6, Math.abs(wall.x-s.x)*0.99) : offset)
  const downhill = -env.gravity * Math.sin(angle)
  const v = s.rollingSpeed + downhill * dt
  const drag = env.gravity * s.rolling * Math.cos(angle)
  const estimate = Math.sign(v) * Math.max(0, Math.abs(v) - drag * dt)
  const vx = (s.rollingSpeed + estimate) * 0.5 * Math.cos(angle)
  const x = Math.max(0, Math.min(1000, s.x + vx * dt))
  const y = elevation(ground, x) + s.radius
  // The smoothed slope can straddle a lip. Use actual rise for gravitational
  // work and horizontal travel for rolling loss (cos(angle) ds = |dx|).
  function speedAt(endX, endY) {
    const work = env.gravity * (endY - s.y + s.rolling * Math.abs(endX - s.x))
    return Math.sign(estimate) * Math.sqrt(Math.max(0, s.rollingSpeed**2 - 2*work))
  }
  const speed = speedAt(x,y)
  // Normal support per unit mass is g cos(angle) + speed² × signed curvature.
  // A convex crest cannot pull the ball down. A vertical drop also loses support.
  // Resolve sharp crests even when the slope gauge spans the entire ramp.
  const segment = ground.findIndex(p => p.x > s.x)
  const width = segment > 0 ? ground[segment].x - ground[segment-1].x : offset
  const span = Math.min(s.offset, Math.max(width, 5), s.x, 1000-s.x)
  const from = elevation(ground,s.x)
  const left = elevation(ground,s.x-span), right = elevation(ground,s.x+span)
  const curvature = span > 0 ? (left + right - 2*from) * Math.cos(angle)**3 / span**2 : 0
  const gap = s.y-y > Math.abs(estimate*dt)+3
  if (gap || estimate*estimate*curvature + env.gravity*Math.cos(angle) < -1e-6) {
    // Each segment is straight. Leave at the bend, never mid-segment where
    // gravity would immediately put the sphere back on the same face.
    const dir = Math.sign(vx)
    const lip = ground.find(p => (p.x-s.x)*dir >= 0 && (x-p.x)*dir > 0)
    if (lip) {
      const height = elevation(ground, lip.x)
      const launch = Math.atan((height-elevation(ground,lip.x-dir*0.01))/(dir*0.01))
      const ahead = elevation(ground,lip.x+dir*0.01)
      if (ahead < height + dir*0.01*Math.tan(launch) - 1e-8) {
        const elapsed = (lip.x-s.x)/vx
        const launchY = height+s.radius*Math.cos(launch)+1e-5
        const launchSpeed = speedAt(lip.x,launchY)
        return { ...s, landed:undefined, rollingSpeed:undefined, rest:0, rollingDiagnostics:undefined,
          x:lip.x-s.radius*Math.sin(launch), y:launchY,
          time:s.time+elapsed,
          vx:launchSpeed*Math.cos(launch), vy:launchSpeed*Math.sin(launch) }
      }
    }
  }
  const blocked = y - s.y > Math.abs(speed * dt) + 3
  // If this step costs more than the remaining energy, stop short of
  // the rise. Re-evaluate the downhill direction on the next tick.
  const short = !speed && y > s.y && 2*env.gravity*(y-s.y) > s.rollingSpeed**2
  const canRest = short || (Math.abs(downhill) <= drag && Math.abs(speed) < 0.3)
  const rest = canRest ? s.rest + dt : 0
  const stopReason = blocked ? 'terrain discontinuity' : rest >= 0.5 ? 'settled'
    : x === 0 || x === 1000 ? 'edge' : null
  const stopped = Boolean(stopReason)
  return { ...s, x: blocked || short ? s.x : x, y: blocked || short ? s.y : y, time: s.time + dt,
    vx: stopped ? 0 : speed * Math.cos(angle), vy: stopped ? 0 : speed * Math.sin(angle),
    rollingSpeed: speed, rest, stopped, stopReason,
    rollingDiagnostics: { angle, downhill, resistance: drag, blocked } }
}

export function testFlight(initial, environment, ground, edges, target, recorder, resumeChildren) {
  recorder?.sample(initial)
  let sweep = createSweep([...edges, ...(target?.edges ?? [])])
  const targetOnly = createSweep(target?.edges ?? [])
  // A range change after a MIRV split resumes both outer trails mid-flight.
  const centre = Math.floor((initial.weapon?.warheads ?? 3)/2)
  const branches = resumeChildren ? resumeChildren.filter((_,i) => i !== centre).map(c => [c]) : []
  let children = resumeChildren
  let apex

  function integrate(s, env, dt) {
    if (children) {
      const events = []
      children = children.map((child,i) => {
        if (child.stopped || finished(child)) return child
        const next = fly(child, env, dt, sweep, ground)
        recorder?.sample(next.state, 'child' + i)
        for (const event of next.events) events.push({ ...event, child: i })
        if (i !== centre) branches[i < centre ? i : i-1].push({ x: next.state.x, y: next.state.y })
        return next.state
      })
      events.sort((a,b) => a.incoming.time - b.incoming.time)
      const done = children.every(child => child.stopped || finished(child))
      return { state: { ...children[centre], stopped: done, time: s.time + dt }, events }
    }
    if (s.landed != null) {
      const next = s.round === 'Roller' || s.weapon?.roller ? roll(s,env,dt,ground) : burrow(s,env,dt,ground)
      if (next.landed == null) {
        recorder?.departure?.(next)
        return integrate(next, env, Math.max(1e-10, dt-(next.time-s.time)))
      }
      const hit = targetOnly(s,next)
      if (!hit) return { state: next, events: [] }
      const incoming = { ...s, x: s.x + (next.x-s.x)*hit.fraction,
        y: s.y + (next.y-s.y)*hit.fraction, time: s.time + dt*hit.fraction }
      return { state: { ...incoming, stopped: true }, events: [{ ...hit, incoming, type: 'contact' }] }
    }
    const result = fly(s, env, dt, sweep, ground)
    const body = result.state
    if ((s.round === 'MIRV' || s.weapon?.warheads) && s.vy > 0 && body.vy <= 0 && !body.stopped) {
      // Split at zero vertical velocity, even between clock ticks.
      const toApex = dt * s.vy / (s.vy - body.vy)
      const top = step(s, env, toApex, sweep)
      if (top.state.stopped) return top
      apex = { ...top.state, vy: 0 }
      children = split(apex)
      recorder?.split(apex, children)
      for (let i=1; i<children.length; i++) branches.push([apex])
      return toApex < dt ? integrate(apex, env, dt - toApex) : top
    }
    const hit = result.events[0]
    if (!hit || hit.bounce || hit.id === 'target') return result
    if (s.round === 'Roller' || s.weapon?.roller) {
      const minimum = s.weapon?.roller && body.vy < 0 && s.landed == null ? 1.8 : 0
      result.state = landRoller(body, ground, minimum)
    } else if (s.weapon?.digDistance) {
      const path = diggerPath(body, s.weapon.digDistance, x => elevation(ground,x), body.radius)
      if (path.length) result.state = { ...body, stopped:false, landed:body.time, penetrationDepth:0,
        digLength:path.length, entryAngle:Math.atan2(body.vy,Math.abs(body.vx)),
        vx:path.dx/path.duration, vy:path.dy/path.duration }
    } else if (s.weapon?.depth && Math.hypot(body.vx,body.vy) > 0) {
      const ratio = Math.max(s.weapon.burrowSpeed, s.weapon.depth / (maxBurrowTime*Math.hypot(body.vx,body.vy)))
      result.state = { ...body, stopped:false, landed:body.time, penetrationDepth:0,
        entryAngle:Math.atan2(body.vy,Math.abs(body.vx)), vx:body.vx*ratio, vy:body.vy*ratio }
    } else if (s.round === 'Ground Hog' && s.penetration > 0 && env.surface.resistance > 0 &&
               Math.hypot(body.vx,body.vy) > 0) {
      result.state = { ...body, stopped: false, landed: body.time, penetrationDepth: 0 }
    }
    return result
  }

  function recordedStep(s, env, dt) {
    const result = integrate(s, env, dt)
    if (!children) recorder?.sample(result.state)
    const moved = recorder?.contacts(result.events)
    if (moved && children) sweep = createSweep([...edges, ...moved.edges])
    return result
  }
  const advance = createClock(initial, environment, sweep, 120,
    s => children ? s.time >= 60 - 1e-9 : finished(s), recordedStep)
  return seconds => {
    const result = advance(seconds)
    const splitPoint = apex
    apex = null
    return { ...result, branches, splitPoint }
  }
}
