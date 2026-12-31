import { downloadReport, readReport, reportForCopy } from './recorder.mjs'

const descriptions = {
  full: 'Exact terrain and every simulation step',
  normal: 'Settings, events, result and exact terrain',
  compact: 'Settings, events and result for tickets',
}

export function drawMarkers(ctx, report, time = Infinity) {
  const colours = { apex:'#fff5b8', contact:'#ff906a', bounce:'#7ae2e9', penetration:'#efa7db',
    takeoff:'#7ae2e9', rest:'#bded91', airburst:'#ffb453' }
  ctx.save()
  ctx.font = '20px system-ui'
  for (const event of report.events) {
    if (event.time > time) break
    const type = event.type
    if (!colours[type]) continue
    ctx.fillStyle = colours[type]
    ctx.beginPath()
    ctx.arc(event.x,600-event.y,6,0,Math.PI*2)
    ctx.fill()
    ctx.fillText(type, Math.min(event.x+8,882), 590-event.y)
  }
  ctx.restore()
}

async function copyReport(report, button, feedback) {
  button.disabled = true
  feedback.textContent = ''
  try {
    await navigator.clipboard.writeText(JSON.stringify(report))
    feedback.textContent = 'Copied ' + report.id
    return true
  } catch {
    feedback.textContent = 'Copy failed. Try Download JSON in History.'
    return false
  } finally {
    button.disabled = false
  }
}

export function createHistory(panel, refire, redraw, accepts, canReplay, inspect, leaveReplay) {
  const open = document.createElement('button')
  open.textContent = 'Fire from JSON…'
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
      refire(report.config, report.ground, report.revisions)
    } catch {
      status.textContent = 'Cannot read this report. Select a Proving Ground JSON file.'
    }
  }
  let quick, dialog
  let confirmation
  let serial = 0
  const shots = []
  const colours = ['#7ae2e9', '#efa7db', '#bded91', '#efad7b']
  function render() {
    if (quick) quick.disabled = !shots.length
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
        shot.speed.toFixed(1) + ' m/s · Damage ' + (shot.damage == null ? '—' : shot.damage.toFixed(1) + ' J')
      const details = document.createElement('details')
      const summary = document.createElement('summary')
      summary.textContent = shot.config.round + ' · ' + shot.config.terrain + ' · ' + shot.config.angle + '° · ' + shot.config.speed + ' m/s'
      const text = document.createElement('div')
      text.style.whiteSpace = 'pre-line'
      text.textContent = shot.description
      details.append(summary, text)
      const play = document.createElement('button')
      play.textContent = 'Replay'
      const again = document.createElement('button')
      again.textContent = 'Fire again'
      again.onclick = () => refire(shot.config, shot.report.ground)
      const inspector = document.createElement('div')
      inspector.hidden = true
      const seek = document.createElement('input')
      Object.assign(seek, { type:'range', min:0, max:shot.report.outcome.time, step:'any', value:0 })
      seek.setAttribute('aria-label','Recorded flight time')
      seek.dataset.labTip = 'seek'
      const reading = document.createElement('div')
      const back = document.createElement('button')
      back.textContent = 'End replay'
      back.onclick = () => leaveReplay()
      inspector.append(seek, reading, back)
      function show(time, paused) {
        if (!canReplay()) {
          status.textContent = 'Finish the current shot before replaying.'
          return
        }
        status.textContent = ''
        inspect(shot.report, time, paused, view => {
          inspector.hidden = !view
          if (!view) return
          seek.value = view.time
          const s = view.trail.at(-1)
          reading.textContent = view.time.toFixed(2) + ' s · Position (' + s.x.toFixed(1) + ', ' +
            s.y.toFixed(1) + ') m · Velocity (' + s.vx.toFixed(1) + ', ' + s.vy.toFixed(1) + ') m/s'
        })
      }
      play.onclick = () => show(0,false)
      seek.oninput = () => show(Number(seek.value),true)
      const report = document.createElement('button')
      report.textContent = 'Report Shot'
      const editor = document.createElement('div')
      editor.hidden = true
      const note = document.createElement('textarea')
      note.setAttribute('aria-label','Shot observation')
      note.placeholder = 'What happened? What did you expect?'
      note.maxLength = 4000
      note.value = shot.report.observation
      shot.note = note
      note.oninput = () => {
        shot.report.observation = note.value
        feedback.textContent = ''
      }
      const save = document.createElement('button')
      save.textContent = 'Download JSON'
      save.onclick = () => downloadReport(shot.report)
      const copy = document.createElement('button')
      copy.textContent = 'Copy JSON'
      const feedback = document.createElement('div')
      feedback.setAttribute('role', 'status')
      copy.onclick = () => copyReport(shot.report, copy, feedback)
      editor.append(shot.report.id, note, save, copy, feedback)
      report.onclick = () => {
        editor.hidden = !editor.hidden
        if (!editor.hidden) note.focus()
      }
      const remove = document.createElement('button')
      remove.textContent = 'Remove'
      remove.onclick = () => {
        leaveReplay()
        shots.splice(shots.indexOf(shot), 1)
        render()
        redraw()
      }
      row.append(label, stats, details, play, again, inspector, report, remove, editor)
      panel.append(row)
    }
  }
  render()
  return {
    connectQuickRecord(button, prompt) {
      quick = button
      dialog = prompt
      const note = dialog.querySelector('textarea')
      const detail = dialog.querySelector('[role=radiogroup]')
      const size = dialog.querySelector('#lab-report-size')
      const feedback = dialog.querySelector('[role=status]')
      const [cancel, copy] = dialog.querySelectorAll('button')
      cancel.onclick = () => dialog.close()
      dialog.onclose = () => {
        if (dialog.open) return
        copy.onclick = detail.onchange = note.oninput = null
        note.value = ''
      }
      quick.onclick = () => {
        // Pin the selected shot even if another round lands during editing.
        const shot = shots[0]
        if (!shot) return
        dialog.querySelector('p').textContent = 'Shot ' + shot.id + ' · ' + shot.config.round + ' · ' + shot.report.id
        note.value = shot.report.observation
        feedback.textContent = ''
        detail.querySelector('[value=compact]').checked = true
        let selected
        function updateDetail() {
          const level = detail.querySelector(':checked').value
          selected = reportForCopy(shot.report, level)
          // Count the large, fixed part once per selection, even when typing a long note.
          const bytes = new Blob([JSON.stringify({ ...selected, observation: '' })]).size - 2
          note.oninput = () => {
            const total = bytes + new Blob([JSON.stringify(note.value)]).size
            size.textContent = (total / 1000).toFixed(1) + ' kB · ' + descriptions[level]
          }
          note.oninput()
        }
        detail.onchange = updateDetail
        updateDetail()
        copy.onclick = async () => {
          shot.note.value = note.value
          shot.note.dispatchEvent(new Event('input'))
          const copied = await copyReport({ ...selected, observation: note.value }, copy, feedback)
          if (!copied || !dialog.open) return
          dialog.close()
          quick.textContent = 'Copied!'
          clearTimeout(confirmation)
          confirmation = setTimeout(() => { quick.textContent = 'Quick Record' }, 1600)
        }
        dialog.showModal()
      }
    },
    clear() {
      if (dialog?.open) dialog.close()
      clearTimeout(confirmation)
      if (quick) quick.textContent = 'Quick Record'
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
        drawMarkers(ctx, shot.report)
      }
      ctx.restore()
    },
  }
}
