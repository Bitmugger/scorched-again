import { downloadReport, readReport } from './recorder.mjs'

export function createHistory(panel, replay, redraw, accepts, canReplay) {
  const open = document.createElement('button')
  open.textContent = 'Replay report…'
  const file = document.createElement('input')
  file.type = 'file'
  file.accept = '.json'
  file.hidden = true
  const status = document.createElement('p')
  status.setAttribute('role', 'status')
  open.onclick = () => file.click()
  file.onchange = async () => {
    const selected = file.files[0]
    if (!selected) return
    file.value = ''
    try {
      if (selected.size > 32 * 1024 * 1024) throw new Error('Oversized report')
      const report = readReport(await selected.text(), accepts)
      if (!canReplay()) {
        status.textContent = 'Finish the current shot before replaying.'
        return
      }
      status.textContent = 'Replaying ' + report.id + ' with the current engine. ' + (report.observation || '')
      replay(report.config, report.ground)
    } catch {
      status.textContent = 'Cannot read this report. Select a Proving Ground JSON file.'
    }
  }
  let serial = 0
  const shots = []
  const colours = ['#7ae2e9', '#efa7db', '#bded91', '#efad7b']
  function render() {
    panel.replaceChildren(open, file, status)
    if (!shots.length) {
      panel.append('Fire a shot to record it. Download reports before leaving. History keeps the last 12 shots.')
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
      stats.dataset.labTip = 'stats'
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
      play.onclick = () => replay(shot.config, shot.report.ground)
      const report = document.createElement('button')
      report.textContent = 'Report Shot'
      const editor = document.createElement('div')
      editor.hidden = true
      const note = document.createElement('textarea')
      note.setAttribute('aria-label','Shot observation')
      note.placeholder = 'What happened? What did you expect?'
      note.maxLength = 4000
      note.value = shot.report.observation
      note.oninput = () => { shot.report.observation = note.value }
      const save = document.createElement('button')
      save.textContent = 'Download JSON'
      save.onclick = () => downloadReport(shot.report)
      editor.append(shot.report.id, note, save)
      report.onclick = () => {
        editor.hidden = !editor.hidden
        if (!editor.hidden) note.focus()
      }
      const remove = document.createElement('button')
      remove.textContent = 'Remove'
      remove.onclick = () => {
        shots.splice(shots.indexOf(shot), 1)
        render()
        redraw()
      }
      row.append(label, stats, details, play, report, remove, editor)
      panel.append(row)
    }
  }
  render()
  return {
    clear() {
      shots.length = 0
      serial = 0
      status.textContent = ''
      render()
    },
    record(report, trail, description, branches = []) {
      const { config, outcome: { result } } = report
      const end = trail.at(-1)
      const path = new Path2D()
      path.moveTo(config.x, 600 - config.y)
      for (const point of trail) path.lineTo(point.x, 600 - point.y)
      for (const branch of branches) {
        path.moveTo(branch[0].x, 600 - branch[0].y)
        for (const point of branch) path.lineTo(point.x, 600 - point.y)
      }
      const colour = colours[serial % colours.length]
      shots.unshift({ id: ++serial, config, report, path, result, description, colour, visible: false,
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
