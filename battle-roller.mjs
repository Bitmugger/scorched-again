import { landRoller, roll } from './lab/rounds.mjs'
import { step } from './lab/motion.mjs'
import { createSweep } from './lab/contact.mjs'

// Advance a live Roller at the same 120 Hz as Proving Ground. Supply a local
// window of terrain vertices so each tick only examines the nearby surface.
// Keep the drawn ball size independent of the point of contact.
export function createRoller({ weapon, impact, canvasWidth, canvasHeight, gravity, wind, groundAt }) {
  const scale = canvasWidth / 1000
  const dt = 1 / 120
  const env = { gravity, wind: wind / 70 * 27.78 }
  const { mass, rolling, friction, offset } = weapon.flight
  const ground = Array.from({ length: canvasWidth + 1 }, (_, px) => ({
    x: px === canvasWidth ? 1000 : px / scale,
    y: (canvasHeight - groundAt(Math.min(canvasWidth - 1,px))) / scale,
  }))
  function nearby(x) {
    return ground.slice(Math.max(0, Math.floor((x-offset)*scale) - 2), Math.ceil((x+offset)*scale) + 3)
  }
  const x = Math.max(0, Math.min(1000, impact.x / scale))
  let body = landRoller({ x, y: (canvasHeight-impact.y)/scale, vx:impact.vx ?? 0, vy:impact.vy ?? 0,
    time:0, mass, radius:0, density:weapon.density, rolling, friction, offset }, nearby(x), impact.vy < 0 ? 1.8 : 0)

  function jump(seconds) {
    const vertices = nearby(body.x)
    const edges = vertices.slice(1).map((b,i) => ({ a: vertices[i], b }))
    body = step(body, env, seconds, createSweep(edges)).state
    if (body.stopped) body = landRoller(body, vertices)
  }

  const margin = 2 / scale
  let wallRest = 0
  return function advance() {
    if (!body.stopped) {
      const end = body.time + dt
      if (body.landed != null) body = roll(body,env,dt,nearby(body.x))
      if (body.landed == null && end > body.time) jump(end-body.time)
      // Rebound at the original two-pixel buffer, without teleporting the
      // ball uphill every tick. A wall can support a resting ball on a slope.
      if (body.x <= margin || body.x >= 1000-margin) {
        const direction = body.x <= margin ? 1 : -1
        const speed = body.rollingSpeed ?? body.vx
        body.x = direction > 0 ? margin : 1000-margin
        if (speed * direction <= 0 && body.stopReason !== 'settled') {
          body.vx = -speed * 0.4
          if (body.landed != null) {
            body.rollingSpeed = body.vx
            body.y = (canvasHeight-groundAt(body.x*scale))/scale
          }
          wallRest = body.landed != null && Math.abs(speed) < 0.3 ? wallRest+dt : 0
          body.stopped = wallRest >= 0.5
          if (body.stopped) body.vx = body.vy = body.rollingSpeed = 0
          body.stopReason = body.stopped ? 'settled' : null
        }
      } else {
        wallRest = 0
      }
    }
    return { x: body.x*scale, y: canvasHeight-body.y*scale, vx:body.vx, vy:body.vy,
      airborne:body.landed == null, stopped:body.stopped, time:body.time }
  }
}
