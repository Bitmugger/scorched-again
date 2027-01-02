import { through } from './trajectory.mjs'

const defaults = { enabled:false, colour:'#ffffff', coreColour:'#ff3218', coreLength:0,
  density:0.6, persistence:3, dissipation:1, drift:1 }

export function smokeControls(panel, battlefield = {}) {
  const saved = new Map()
  let round = 'Standard'
  const inputs = {}
  function control(key, label, type, min, max, step) {
    const row = document.createElement('label')
    const field = document.createElement('input')
    field.type = type
    field.id = 'lab-smoke-' + key
    if (min != null) Object.assign(field, { min,max,step,required:true })
    inputs[key] = field
    row.append(label,field)
    panel.append(row)
  }
  control('enabled','Smoke trail','checkbox')
  control('colour','Smoke colour','color')
  control('coreColour','Core colour','color')
  control('coreLength','Core length','range',0,100,5)
  const length = inputs.coreLength
  function showLength() {
    const value = length.valueAsNumber
    length.labels[0].firstChild.textContent = 'Core length · ' + (value ? value + '%' : 'Off')
  }
  length.oninput = showLength
  control('density','Visual density','number',0,1,0.1)
  control('persistence','Lifetime (s)','number',0.1,20,0.1)
  control('dissipation','Dissipation','number',0.1,5,0.1)
  control('drift','Wind drift','number',0,3,0.1)
  const note = document.createElement('p')
  note.textContent = 'Set core length above 0% for a fiery centre. Changes apply to the next shot.'
  panel.append(note)
  function read() {
    const settings = {}
    for (const [key,field] of Object.entries(inputs)) {
      if (!field.validity.valid) {
        panel.tabButton.click()
        field.reportValidity()
        return null
      }
      settings[key] = field.type === 'checkbox' ? field.checked :
        field.type === 'number' || field.type === 'range' ? field.valueAsNumber : field.value
    }
    return settings
  }
  function select(name, settings = saved.get(name) ?? battlefield[name]?.smoke ?? defaults) {
    round = name
    for (const [key,field] of Object.entries(inputs)) {
      if (field.type === 'checkbox') field.checked = settings.enabled === true
      else {
        field.value = settings[key] ?? defaults[key]
        if (!field.validity.valid) field.value = defaults[key]
      }
    }
    showLength()
    saved.set(round,read())
  }
  panel.oninput = () => {
    if (!panel.querySelector(':invalid')) saved.set(round,read())
  }
  select(round)
  return { read, select, reset() { saved.clear(); select('Standard') } }
}

// Rebuild only the visible tail from simulated time. Connecting samples avoids
// gaps at high speeds. There is no mutable particle queue to rewind or clear.
export function drawSmoke(ctx, paths, time, settings, wind) {
  if (!settings?.enabled || !paths) return
  ctx.save()
  ctx.lineCap = 'round'
  drawLayer(ctx, paths, time, settings, wind, false)
  if (settings.coreLength > 0) drawLayer(ctx, paths, time, settings, wind, true)
  ctx.restore()
}

function drawLayer(ctx, paths, time, settings, wind, core) {
  const { density, dissipation, drift } = settings
  const persistence = settings.persistence * (core ? settings.coreLength / 100 : 1)
  ctx.strokeStyle = core ? settings.coreColour : settings.colour
  for (const rows of Object.values(paths)) {
    const first = through(rows,time-persistence)
    const last = through(rows,time)-1
    if (first >= last) continue
    const stride = Math.max(1,Math.ceil((last-first)/240))
    let previous
    for (let i = last; i >= first; i = Math.max(first,i-stride)) {
      const p = rows[i]
      const age = time-p.time
      const swirl = Math.min(age,2)
      const x = p.x + wind*drift*age + swirl*Math.sin(9*p.time)
      const y = 600-p.y - 2*age + swirl*2*Math.cos(7*p.time)
      if (previous) {
        const remaining = Math.max(0, 1-age/persistence)
        const opacity = density * remaining ** dissipation * (core ? 3 : 1)
        const width = core ? (3 + Math.sin(31*p.time)) * remaining + 1.5
          : 5 + (11+3*Math.sin(13*p.time))*Math.sqrt(age)
        // Compensate for overlapping round caps on slow sections of the path.
        const spacing = Math.hypot(previous.x-x,previous.y-y)
        ctx.globalAlpha = Math.min(1, opacity * Math.min(1,spacing/width))
        ctx.lineWidth = width
        ctx.beginPath()
        ctx.moveTo(previous.x,previous.y)
        ctx.lineTo(x,y)
        ctx.stroke()
        ctx.lineWidth = width * (core ? 2.2 : 1.6)
        ctx.globalAlpha *= 0.25
        ctx.stroke()
      }
      if (i === first) break
      previous = { x,y }
    }
  }
}
