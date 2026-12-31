import { impact } from './impact.mjs'
import { elevation } from './terrain.mjs'

// A target rests on the highest point under its base.
export function makeTarget(ground, settings) {
  if (settings.targetMode === 'Off') return null
  const { width, height } = settings
  const x = Math.max(width/2, Math.min(1000-width/2, settings.targetX))
  const left = x-width/2, right = x+width/2
  const y = Math.max(elevation(ground,left), elevation(ground,right),
    ...ground.filter(p => p.x > left && p.x < right).map(p => p.y))
  const corners = [{x:left,y}, {x:right,y}, {x:right,y:y+height}, {x:left,y:y+height}]
  return {
    x, y, width, height, mass: settings.targetMass, vx: 0, vy: 0,
    anchored: settings.targetMode === 'Anchored', strength: settings.strength,
    edges: corners.map((a,i) => ({ a, b: corners[(i+1)%4], id: 'target' })),
  }
}

// Estimate free sliding on a level surface. The shot still ends at first contact.
export function strike(target, hit, settings) {
  const { a, b } = impact(hit.incoming, target, hit.normal, settings.targetRestitution)
  // Only energy dissipated by normal compression can damage the target.
  // The tangential budget is separate, even when the shot stops being drawn.
  const incoming = a.before.kineticEnergy
  const movement = b.after.kineticEnergy
  const absorbed = Math.max(0, incoming - a.after.kineticEnergy - movement)
  const threshold = Math.min(target.strength ?? 0, absorbed)
  const tangentSpeed = a.state.vx*hit.normal.y - a.state.vy*hit.normal.x
  const tangent = 0.5 * a.state.mass * tangentSpeed**2
  const slide = tangent * (1 - (settings.friction ?? 0))**2
  const energy = { incoming, movement, rebound:Math.max(0,a.after.kineticEnergy-tangent),
    friction:tangent-slide, slide, threshold, damage:absorbed-threshold }
  const vx = b.state.vx
  const brake = settings.gravity * settings.targetFriction
  const shift = vx === 0 ? 0 : brake ? vx * Math.abs(vx) / (2 * brake) : Math.sign(vx) * 1000
  return { vx, targetX: target.x + shift, energy }
}

export function drawTarget(ctx, target) {
  if (!target) return
  const { x,y,width,height,anchored } = target
  ctx.save()
  ctx.translate(x,600-y-height/2)
  ctx.fillStyle = anchored ? '#963e39' : '#007c83'
  ctx.strokeStyle = '#fff4ce'
  ctx.lineWidth = 2
  ctx.fillRect(-width/2,-height/2,width,height)
  ctx.strokeRect(-width/2,-height/2,width,height)
  for (const fraction of [0.38,0.14]) {
    ctx.beginPath()
    ctx.arc(0,0,Math.min(width,height)*fraction,0,Math.PI*2)
    ctx.stroke()
  }
  ctx.restore()
}
