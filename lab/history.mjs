// Retain compact paths and launch settings only, without simulation callbacks.
export function createHistory(panel, replay, redraw) {
  let serial = 0
  const shots = []
  const colours = ['#7ae2e9', '#efa7db', '#bded91', '#efad7b']
  function render() {
    panel.replaceChildren()
    if (!shots.length) {
      panel.textContent = 'Fire a shot to record its path and settings. The last 12 results stay here until you leave.'
      return
    }
    for (const shot of shots) {
      const row = document.createElement('article')
      const overlay = document.createElement('input')
      overlay.type = 'checkbox'
      overlay.checked = shot.visible
      overlay.onchange = () => {
        shot.visible = overlay.checked
        redraw()
      }
      const label = document.createElement('label')
      label.style.color = shot.colour
      label.append('Overlay shot ' + shot.id, overlay)
      const stats = document.createElement('div')
      stats.textContent = shot.result + ' · ' + shot.range.toFixed(1) + ' m · ' +
        shot.speed.toFixed(1) + ' m/s · Damage ' + (shot.damage ?? '—')
      const details = document.createElement('details')
      const summary = document.createElement('summary')
      summary.textContent = shot.config.round + ' · ' + shot.config.terrain + ' · ' + shot.config.angle + '° · ' + shot.config.speed + ' m/s'
      const text = document.createElement('div')
      text.style.whiteSpace = 'pre-line'
      text.textContent = shot.description
      details.append(summary, text)
      const play = document.createElement('button')
      play.textContent = 'Replay'
      play.onclick = () => replay(shot.config)
      const remove = document.createElement('button')
      remove.textContent = 'Remove'
      remove.onclick = () => {
        shots.splice(shots.indexOf(shot), 1)
        render()
        redraw()
      }
      row.append(label, stats, details, play, remove)
      panel.append(row)
    }
  }
  render()
  return {
    clear() {
      shots.length = 0
      serial = 0
      render()
    },
    record(config, trail, result, description, branches = []) {
      const end = trail.at(-1)
      const path = new Path2D()
      path.moveTo(config.x, 600 - config.y)
      for (const point of trail) path.lineTo(point.x, 600 - point.y)
      for (const branch of branches) {
        path.moveTo(branch[0].x, 600 - branch[0].y)
        for (const point of branch) path.lineTo(point.x, 600 - point.y)
      }
      const colour = colours[serial % colours.length]
      shots.unshift({ id: ++serial, config, path, result, description, colour, visible: false,
        range: Math.abs(end.x-config.x), speed: Math.hypot(end.vx,end.vy), damage: end.damage })
      if (shots.length > 12) shots.pop()
      render()
    },
    draw(ctx) {
      ctx.save()
      ctx.lineWidth = 3
      ctx.setLineDash([9,6])
      for (const shot of shots) {
        if (!shot.visible) continue
        ctx.strokeStyle = shot.colour
        ctx.stroke(shot.path)
      }
      ctx.restore()
    },
  }
}
