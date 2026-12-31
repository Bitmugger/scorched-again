import { step, createClock } from './motion.mjs'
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

const outside = s => s.x < 0 || s.x > 1000 || s.y < 0
const finished = s => outside(s) || s.time >= 60 - 1e-9

// Only the centre child continues in the main readout. Siblings have independent
// states, swept contacts and trails, but share the parent's playback clock.
function split(parent) {
  const scale = Math.cbrt(1/3)
  return [-1, 0, 1].map(side => ({
    ...parent, mass: parent.mass / 3, area: parent.area * scale ** 2,
    diameter: parent.diameter * scale, radius: parent.radius * scale,
    vx: parent.vx + side * 14, vy: -Math.abs(side) * 8,
  }))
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

function fly(s, env, dt, sweep) {
  const result = step(s, env, dt, sweep)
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

function burrow(s, env, dt, ground) {
  const speed = Math.hypot(s.vx, s.vy)
  const deceleration = env.surface.resistance / (s.mass * s.penetration)
  const time = Math.min(dt, speed / deceleration)
  const travel = (speed - deceleration * time / 2) * time
  const depth = s.penetrationDepth + travel
  const x = s.x + s.vx / speed * travel
  const y = s.y + s.vy / speed * travel
  const factor = Math.max(0, 1 - deceleration * time / speed)
  const stopReason = speed * factor < 1e-6 ? 'energy exhausted' : depth >= 100 ? 'burrow limit'
    : y <= 0 ? 'floor' : y > elevation(ground, x) + s.radius ? 'terrain exit' : null
  return { ...s, x, y, vx: s.vx * factor, vy: s.vy * factor, time: s.time + time,
    penetrationDepth: depth, stopped: Boolean(stopReason), stopReason }
}

function roll(s, env, dt, ground) {
  const { angle } = sampleSlope(ground, s.x, s.offset)
  const downhill = -env.gravity * Math.sin(angle)
  const v = s.rollingSpeed + downhill * dt
  const drag = env.gravity * s.rolling * Math.cos(angle)
  const speed = Math.sign(v) * Math.max(0, Math.abs(v) - drag * dt)
  const vx = speed * Math.cos(angle)
  const x = Math.max(0, Math.min(1000, s.x + vx * dt))
  const y = elevation(ground, x) + s.radius
  const blocked = Math.abs(y - s.y) > Math.abs(speed * dt) + 3
  const rest = Math.abs(speed) < 0.3 ? s.rest + dt : 0
  const stopReason = blocked ? 'terrain discontinuity' : rest >= 0.5 ? 'settled'
    : x === 0 || x === 1000 ? 'edge' : null
  const stopped = Boolean(stopReason)
  return { ...s, x: blocked ? s.x : x, y: blocked ? s.y : y, time: s.time + dt,
    vx: stopped ? 0 : vx, vy: stopped ? 0 : speed * Math.sin(angle),
    rollingSpeed: speed, rest, stopped, stopReason,
    rollingDiagnostics: { angle, downhill, resistance: drag, blocked } }
}

export function testFlight(initial, environment, ground, edges, target, recorder, resumeChildren) {
  recorder?.sample(initial)
  let sweep = createSweep([...edges, ...(target?.edges ?? [])])
  const targetOnly = createSweep(target?.edges ?? [])
  const branches = []
  let children = resumeChildren
  let apex

  function integrate(s, env, dt) {
    if (children) {
      const events = []
      children = children.map((child,i) => {
        if (child.stopped || finished(child)) return child
        const next = fly(child, env, dt, sweep)
        recorder?.sample(next.state, 'child' + i)
        for (const event of next.events) events.push({ ...event, child: i })
        if (i !== 1) branches[i/2].push({ x: next.state.x, y: next.state.y })
        return next.state
      })
      events.sort((a,b) => a.incoming.time - b.incoming.time)
      const done = children.every(child => child.stopped || finished(child))
      return { state: { ...children[1], stopped: done, time: s.time + dt }, events }
    }
    if (s.landed != null) {
      const next = s.round === 'Roller' ? roll(s,env,dt,ground) : burrow(s,env,dt,ground)
      const hit = targetOnly(s,next)
      if (!hit) return { state: next, events: [] }
      const incoming = { ...s, x: s.x + (next.x-s.x)*hit.fraction,
        y: s.y + (next.y-s.y)*hit.fraction, time: s.time + dt*hit.fraction }
      return { state: { ...incoming, stopped: true }, events: [{ ...hit, incoming, type: 'contact' }] }
    }
    const result = fly(s, env, dt, sweep)
    const body = result.state
    if (s.round === 'MIRV' && s.vy > 0 && body.vy <= 0 && !body.stopped) {
      // Split at zero vertical velocity, even between clock ticks.
      const toApex = dt * s.vy / (s.vy - body.vy)
      const top = step(s, env, toApex, sweep)
      if (top.state.stopped) return top
      apex = { ...top.state, vy: 0 }
      children = split(apex)
      recorder?.split(apex, children)
      branches.push([apex], [apex])
      return toApex < dt ? integrate(apex, env, dt - toApex) : top
    }
    const hit = result.events[0]
    if (!hit || hit.bounce || hit.id === 'target') return result
    if (s.round === 'Roller') {
      // Use the same centred slope as the rolling integrator and horizon.
      const { angle } = sampleSlope(ground, body.x, s.offset)
      const tx = Math.cos(angle), ty = Math.sin(angle)
      const speed = (body.vx * tx + body.vy * ty) * (1 - s.friction)
      result.state = { ...body, stopped:false, landed:body.time, rest:0,
        vx:speed*tx, vy:speed*ty, rollingSpeed:speed }
    } else if (s.round === 'Ground Hog' && s.penetration > 0 && Math.hypot(body.vx,body.vy) > 0) {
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
