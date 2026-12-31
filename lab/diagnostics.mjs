import { acceleration } from './flight.mjs'
import { sampleSlope } from './terrain.mjs'

export function setupOverlays(parent, redraw) {
  const flags = {}
  for (const name of ['Trajectory', 'Velocity', 'Acceleration', 'Surface normal',
    'Contact point', 'Collision bounds', 'Penetration path', 'Slope samples']) {
    const label = document.createElement('label')
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = name === 'Trajectory'
    box.onchange = redraw
    label.append(name, box)
    parent.append(label)
    flags[name] = box
  }
  return flags
}

export function drawOverlays(ctx, scene, flags, offset) {
  const state = scene.trail.at(-1)
  const pos = state ?? scene.origin
  const hit = scene.hit
  const point = hit ? {
    x: pos.x - hit.normal.x * pos.radius,
    y: pos.y - hit.normal.y * pos.radius,
  } : pos
  // The initial impact normal no longer describes a moving Roller.
  const samples = sampleSlope(scene.ground, pos.rollingSpeed != null ? pos.x : point.x, offset)
  ctx.save()
  ctx.translate(0,600)
  ctx.scale(1,-1)
  ctx.lineWidth = 3
  function line(a,b,colour) {
    ctx.strokeStyle = colour
    ctx.beginPath()
    ctx.moveTo(a.x,a.y)
    ctx.lineTo(b.x,b.y)
    ctx.stroke()
  }
  function dot(p,colour) {
    ctx.fillStyle = colour
    ctx.beginPath()
    ctx.arc(p.x,p.y,6,0,2*Math.PI)
    ctx.fill()
  }
  function arrow(p,x,y,colour) {
    const angle = Math.atan2(y,x)
    const length = Math.min(135, Math.hypot(x,y))
    if (length < 1) return
    const tip = { x:p.x+length*Math.cos(angle), y:p.y+length*Math.sin(angle) }
    line(p,tip,colour)
    for (const d of [-0.5,0.5]) line(tip, {
      x:tip.x-10*Math.cos(angle+d), y:tip.y-10*Math.sin(angle+d),
    },colour)
  }
  if (flags['Slope samples'].checked && samples) {
    line(samples.left,samples.right,'#60f1bf')
    dot(samples.left,'#60f1bf')
    dot(samples.right,'#60f1bf')
  }
  if (flags['Collision bounds'].checked) {
    ctx.strokeStyle = '#ffadcb'
    ctx.lineWidth = 1
    if (state) {
      ctx.beginPath()
      ctx.arc(pos.x,pos.y,pos.radius,0,2*Math.PI)
      ctx.stroke()
    }
    const t = scene.target
    if (t) ctx.strokeRect(t.x-t.width/2,t.y,t.width,t.height)
    for (const edge of scene.edges) line(edge.a,edge.b,'#ffadcb')
  }
  if (state && flags.Velocity.checked) arrow(pos,pos.vx,pos.vy,'#76eaff')
  if (state && flags.Acceleration.checked) {
    const { ax,ay } = acceleration(state,scene.environment)
    arrow(pos,4*ax,4*ay,'#ff9d86')
  }
  if (hit && flags['Surface normal'].checked) arrow(point,hit.normal.x*85,hit.normal.y*85,'#cbb0ff')
  if (hit && flags['Contact point'].checked) dot(point,'#ff7676')
  if (flags['Penetration path'].checked && state?.penetrationDepth > 0) {
    const entry = scene.trail.find(row => row.penetrationDepth != null)
    line(entry,state,'#f7b4e3')
    dot(entry,'#f7b4e3')
  }
  ctx.restore()
  return samples
}

export function createReadout(panel) {
  const labels = ['Time', 'Displacement', 'Distance', 'Height', 'Velocity X', 'Velocity Y',
    'Momentum', 'Kinetic energy', 'Terrain slope', 'Bounces', 'Penetration',
    'Burrow work', 'Target impact', 'Target motion', 'Rebound', 'Sliding', 'Friction loss',
    'Strength used', 'Kinetic damage']
  const list = document.createElement('dl')
  list.id = 'lab-readings'
  panel.append(list)
  const cells = labels.map(label => {
    const key = document.createElement('dt')
    key.textContent = label
    const value = document.createElement('dd')
    list.append(key, value)
    return value
  })
  const format = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 })
  return (scene, samples) => {
    const { origin, trail } = scene
    const state = trail.at(-1)
    const { x,y,vx=0,vy=0,time=0,mass=0,distance=0 } = state ?? origin
    const speed = Math.hypot(vx,vy)
    const fmt = (v, unit) => format.format(v) + ' ' + unit
    const readings = [
      time.toFixed(4) + ' s', fmt(Math.hypot(x-origin.x,y-origin.y),'m'),
      fmt(distance,'m'), fmt(y,'m'), fmt(vx,'m/s'), fmt(vy,'m/s'),
      fmt(mass*speed,'kg·m/s'), fmt(mass*speed*speed/2,'J'),
      samples ? (samples.angle * 180/Math.PI).toFixed(2) + '°' : '—',
      state?.bounces ?? 0, fmt(state?.penetrationDepth ?? 0,'m'),
      fmt(state?.penetrationWork ?? 0,'J'),
      ...['incoming','movement','rebound','slide','friction','threshold','damage'].map(key =>
        scene.energy ? fmt(scene.energy[key],'J') : '—'),
    ]
    cells.forEach((cell,i) => { cell.textContent = readings[i] })
  }
}
