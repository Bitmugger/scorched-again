import { tunnelRadius } from './flight.mjs'

// Canvas drawing shared by the Dev Mode range and isolated performance tests.
export function drawBackground(ctx, ground) {
  const sky = ctx.createLinearGradient(0, 0, 0, 600)
  sky.addColorStop(0, '#0b203b')
  sky.addColorStop(1, '#306080')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 1000, 600)
  ctx.fillStyle = '#abc9da'
  ctx.font = '22px system-ui'
  for (let x = 0; x < 1000; x += 100) {
    ctx.fillStyle = '#ffffff1a'
    ctx.fillRect(x, 0, 1, 600)
    if (x < 600) ctx.fillRect(0, x, 1000, 1)
  }
  ctx.beginPath()
  ctx.moveTo(0, 600)
  for (const { x, y } of ground) ctx.lineTo(x, 600 - y)
  ctx.lineTo(1000, 600)
  ctx.fillStyle = '#263942'
  ctx.fill()
  ctx.strokeStyle = '#89cbab'
  ctx.lineWidth = 4
  ctx.stroke()
  ctx.fillStyle = '#d0e5ef'
  for (let x = 100; x < 1000; x += 200) ctx.fillText(x + ' m', x - 30, 581)
}

export function drawCannon(ctx, origin, angle) {
  ctx.save()
  ctx.translate(origin.x, 600 - origin.y)
  ctx.rotate(-angle * Math.PI / 180)
  ctx.fillStyle = '#13212e'
  ctx.fillRect(-5, -10, 47, 20)
  ctx.fillStyle = '#ffce61'
  ctx.fillRect(0, -6, 38, 12)
  ctx.fillRect(33, -9, 9, 18)
  ctx.beginPath()
  ctx.arc(0, 0, 15, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#172639'
  ctx.beginPath()
  ctx.arc(0, 0, 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

export function drawProjectile(ctx, scene, showTrajectory) {
  const { origin, trail } = scene
  if (!trail.length) return
  // Preview the bore without modifying the range or inflating the projectile.
  const weapon = trail.at(-1).weapon
  if (weapon?.startDiameter && trail.at(-1).penetrationDepth != null) {
    ctx.save()
    ctx.beginPath()
    let previous = -Infinity
    for (const p of trail) {
      if (p.penetrationDepth == null) continue
      const radius = tunnelRadius(weapon,p.penetrationDepth/weapon.depth)
      if (p !== trail.at(-1) && p.penetrationDepth-previous < radius/4) continue
      previous = p.penetrationDepth
      ctx.moveTo(p.x+radius,600-p.y)
      ctx.arc(p.x,600-p.y,radius,0,2*Math.PI)
    }
    ctx.fillStyle = '#190f09aa'
    ctx.fill()
    ctx.restore()
  }
  for (const path of scene.branches ?? []) {
    ctx.beginPath()
    for (const p of path) ctx.lineTo(p.x, 600 - p.y)
    ctx.strokeStyle = '#83edff'
    ctx.lineWidth = 3
    if (showTrajectory) ctx.stroke()
    const tip = path.at(-1)
    ctx.beginPath()
    ctx.arc(tip.x, 600 - tip.y, 7, 0, Math.PI * 2)
    ctx.fillStyle = '#83edff'
    ctx.fill()
  }
  ctx.beginPath()
  ctx.moveTo(origin.x, 600 - origin.y)
  ctx.strokeStyle = '#ffda80'
  ctx.lineWidth = 3
  if (showTrajectory) {
    for (const point of trail) {
      ctx.lineTo(point.x, 600 - point.y)
      if (point === scene.branches?.[0]?.[0]) {
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(point.x, 600 - point.y)
        ctx.strokeStyle = '#83edff'
      }
    }
    ctx.stroke()
  }
  const last = trail.at(-1)
  ctx.beginPath()
  ctx.arc(last.x, 600 - last.y, 8, 0, 2 * Math.PI)
  ctx.fillStyle = '#fff5c9'
  ctx.fill()
  const rotation = last.spin * (last.time ?? 0)
  ctx.beginPath()
  ctx.moveTo(last.x, 600 - last.y)
  ctx.lineTo(last.x + Math.cos(rotation) * 8, 600 - last.y - Math.sin(rotation) * 8)
  ctx.strokeStyle = '#643f14'
  ctx.stroke()
}
