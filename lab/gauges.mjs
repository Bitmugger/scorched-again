const gold = '#ffd166'
const pale = '#d7e8fa'

function label(ctx, text, x, y, size = 14, colour = pale, align = 'left') {
  ctx.fillStyle = colour
  ctx.font = size + 'px system-ui'
  ctx.textAlign = align
  ctx.fillText(text, x, y)
}

function graph(ctx, rows, title, unit, colour, measure, logarithmic = false) {
  const last = rows.at(-1)
  const duration = Math.max(25, last?.time ?? 0)
  const current = last && measure(last)
  const value = (current == null ? '—' : current.toFixed(1)) + ' ' + unit
  label(ctx, title, 10, 22, 17)
  label(ctx, value, 270, 22, 17, colour, 'right')

  let peak = 1
  for (const row of rows) peak = Math.max(peak, measure(row) ?? 0)
  peak = Math.ceil(peak)
  // Log(1 + a) keeps zero visible alongside brief impact spikes.
  const scale = logarithmic ? Math.log1p : value => value
  const top = scale(peak)
  const left = Math.max(34, String(peak).length * 10 + 10)
  const width = 268 - left
  ctx.fillStyle = '#344862'
  for (let i = 0; i <= 4; i++) {
    ctx.fillRect(left + width * i / 4, 35, 1, 60)
    ctx.fillRect(left, 35 + 15 * i, width, 1)
  }
  label(ctx, peak, left - 6, 40, 14, pale, 'right')
  if (logarithmic) {
    const middle = Math.expm1(top / 2)
    label(ctx, middle.toFixed(middle < 10 ? 1 : 0), left - 6, 70, 14, pale, 'right')
    label(ctx, 'log scale', left + width / 2, 114, 14, pale, 'center')
  }
  label(ctx, 0, left - 6, 99, 14, pale, 'right')
  label(ctx, '0 s', left, 114)
  label(ctx, duration.toFixed(2) + ' s', 268, 114, 14, pale, 'right')
  ctx.beginPath()
  let firstX, lastX
  for (const row of rows) {
    const magnitude = measure(row)
    if (magnitude == null) continue
    lastX = left + width * row.time / duration
    firstX ??= lastX
    ctx.lineTo(lastX, 95 - 60 * scale(magnitude) / top)
  }
  if (firstX != null) {
    ctx.strokeStyle = colour
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.lineTo(lastX, 95)
    ctx.lineTo(firstX, 95)
    const fill = ctx.createLinearGradient(0, 35, 0, 95)
    fill.addColorStop(0, '#b5e3ff80')
    fill.addColorStop(1, '#b5e3ff0a')
    ctx.fillStyle = fill
    ctx.fill()
  }
  return title + ' ' + value
}

function horizon(ctx, state, hit, samples) {
  const underground = state?.penetrationDepth > 0
  const touching = hit && hit.id !== 'target' && !underground
  const angle = touching ? samples?.angle ?? 0 : 0
  const degrees = (angle * 180 / Math.PI).toFixed(1) + '°'
  const status = !state ? 'Ready' : touching ? 'On terrain' : underground ? 'Burrowing'
    : hit ? 'Target hit' : 'Airborne'
  label(ctx, 'Terrain angle', 126, 33, 17)
  label(ctx, degrees, 126, 73, 32, gold)
  label(ctx, status, 126, 99, 16)

  ctx.save()
  ctx.translate(60, 60)
  ctx.beginPath()
  ctx.arc(0, 0, 50, 0, Math.PI * 2)
  ctx.clip()
  ctx.save()
  ctx.rotate(-angle)
  ctx.fillStyle = '#28618e'
  ctx.fillRect(-50, -50, 100, 50)
  ctx.fillStyle = '#79533a'
  ctx.fillRect(-50, 0, 100, 50)
  ctx.fillStyle = '#fff'
  ctx.fillRect(-50, -1, 100, 2)
  for (let i = -4; i <= 4; i++) {
    const length = i % 2 ? 5 : 9
    ctx.save()
    ctx.rotate(i * Math.PI / 12)
    ctx.fillRect(-1, -50, 2, length)
    ctx.restore()
  }
  ctx.restore()
  ctx.fillStyle = gold
  for (const x of [-36, 10]) ctx.fillRect(x, -2, 26, 4)
  ctx.fillRect(-3, -3, 6, 6)
  ctx.restore()
  return 'Terrain angle ' + degrees + ', ' + status
}

export function createGauges(parent) {
  function instrument(tip) {
    const canvas = document.createElement('canvas')
    canvas.width = 560
    canvas.height = 240
    canvas.dataset.labTip = tip
    parent.append(canvas)
    const ctx = canvas.getContext('2d')
    ctx.scale(2, 2)
    return (draw, ...args) => {
      ctx.clearRect(0, 0, 280, 120)
      canvas.setAttribute('aria-label', draw(ctx, ...args))
    }
  }
  const acceleration = instrument('Acceleration magnitude over time, including changes in direction and impact spikes. Both graphs follow the centre MIRV round after separation.')
  const speed = instrument('Speed in metres per second over simulated time. Both graphs rescale as the shot progresses.')
  const terrain = instrument('Level in flight. On contact, the horizon follows the slope between the two terrain samples. Positive angles rise to the right.')
  return (scene, samples) => {
    const paths = scene.paths
    const rows = paths?.child1 ? paths.primary.concat(paths.child1) : paths?.primary ?? []
    acceleration(graph, rows, 'Acceleration', 'm/s²', gold,
      row => row.ax == null ? null : Math.hypot(row.ax, row.ay), true)
    speed(graph, rows, 'Speed', 'm/s', '#72dfed', row => Math.hypot(row.vx, row.vy))
    terrain(horizon, scene.trail.at(-1), scene.hit, samples)
  }
}
