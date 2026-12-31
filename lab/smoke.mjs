import { through } from './trajectory.mjs'

const defaults = { enabled:false, colour:'#d2e4f3', density:0.6, persistence:3, dissipation:1, drift:1 }

export function smokeControls(panel) {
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
  control('colour','Colour','color')
  control('density','Visual density','number',0,1,0.1)
  control('persistence','Lifetime (s)','number',0.1,20,0.1)
  control('dissipation','Dissipation','number',0.1,5,0.1)
  control('drift','Wind drift','number',0,3,0.1)
  const note = document.createElement('p')
  note.textContent = 'Applies to the next shot of this round. Drift 1 follows the wind. Higher dissipation fades faster.'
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
        field.type === 'number' ? field.valueAsNumber : field.value
    }
    return settings
  }
  function select(name, settings = saved.get(name) ?? defaults) {
    round = name
    for (const [key,field] of Object.entries(inputs)) {
      if (field.type === 'checkbox') field.checked = settings.enabled === true
      else {
        field.value = settings[key] ?? defaults[key]
        if (!field.validity.valid) field.value = defaults[key]
      }
    }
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
  const { colour, density, persistence, dissipation, drift } = settings
  ctx.save()
  ctx.lineCap = 'round'
  ctx.strokeStyle = colour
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
        const opacity = density * Math.max(0,1-age/persistence) ** dissipation
        const width = 5 + (11+3*Math.sin(13*p.time))*Math.sqrt(age)
        // Compensate for overlapping round caps on slow sections of the path.
        const spacing = Math.hypot(previous.x-x,previous.y-y)
        ctx.globalAlpha = opacity * Math.min(1,spacing/width)
        ctx.lineWidth = width
        ctx.beginPath()
        ctx.moveTo(previous.x,previous.y)
        ctx.lineTo(x,y)
        ctx.stroke()
        ctx.lineWidth = width * 1.6
        ctx.globalAlpha *= 0.25
        ctx.stroke()
      }
      if (i === first) break
      previous = { x,y }
    }
  }
  ctx.restore()
}
