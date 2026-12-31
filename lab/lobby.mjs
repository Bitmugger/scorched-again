// Dev Mode only. Keep the Lobby controls mounted to preserve unsaved settings.
import { launch } from './flight.mjs'
import { createClock } from './motion.mjs'
import { createSweep } from './contact.mjs'

const header = document.querySelector('#lobby-header')
const content = document.querySelector('#lobby-content')
const footer = document.querySelector('#lobby-footer')
const tabs = document.createElement('nav')
tabs.className = 'lab-tabs ts-tabs ts-underline'
tabs.innerHTML = '<button class="ts-tab">Lobby</button><button class="ts-tab">Physics</button>'
header.append(tabs)
const [lobby, physics] = tabs.children
const lab = document.createElement('section')
lab.id = 'physics-lab'
lab.innerHTML = `
  <h2>Physics Laboratory</h2>
  <div class="lab-workspace">
    <div>
      <canvas id="lab-field" width="1000" height="600" aria-label="Physics test range"></canvas>
      <p id="lab-status" role="status"></p>
    </div>
    <aside></aside>
  </div>
  <footer>
    <button class="game-btn" id="lab-fire">Fire</button>
    <button class="game-btn" id="lab-reset">Reset</button>
    <button class="game-btn" id="lab-done">Done</button>
  </footer>`
footer.after(lab)

const canvas = lab.querySelector('canvas')
const ctx = canvas.getContext('2d')
let scene
let frame

// Local seed keeps the profile repeatable without consuming game randomness.
function terrain(seed) {
  return Array.from({ length: 51 }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return { x: i * 20, y: i < 10 ? 60 : 60 + 75 * Math.sin((i - 9) / 9) ** 2 + seed / 2 ** 29 }
  })
}

function draw() {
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
  for (const { x, y } of scene.ground) ctx.lineTo(x, 600 - y)
  ctx.lineTo(1000, 600)
  ctx.fillStyle = '#263942'
  ctx.fill()
  ctx.strokeStyle = '#89cbab'
  ctx.lineWidth = 4
  ctx.stroke()
  ctx.fillStyle = '#d0e5ef'
  for (let x = 100; x < 1000; x += 200) ctx.fillText(x + ' m', x - 30, 581)
  drawShot()
}

const controls = lab.querySelector('aside')
const message = lab.querySelector('#lab-status')
const fire = lab.querySelector('#lab-fire')
const fields = {}
function numberField(parent, key, label, value, min, max, step = 'any') {
  const row = document.createElement('label')
  const input = document.createElement('input')
  Object.assign(input, { id: 'lab-' + key, type: 'number', min, max, step, required: true, defaultValue: String(value) })
  fields[key] = input
  row.append(label, input)
  parent.append(row)
  return input
}

const launcher = document.createElement('div')
controls.append(launcher)
numberField(launcher, 'angle', 'Angle (°)', 42, -180, 180)
numberField(launcher, 'speed', 'Speed (m/s)', 80, 0, 500)
const hint = document.createElement('p')
hint.textContent = 'Click or drag to place the cannon. Aim at 0° for right, 90° for up or 180° for left.'
launcher.append(hint)
fields.angle.oninput = () => { if (fields.angle.validity.valid) draw() }

function settings() {
  const values = {}
  for (const [key, input] of Object.entries(fields)) {
    if (!input.checkValidity()) {
      input.reportValidity()
      return
    }
    values[key] = input.valueAsNumber
  }
  return values
}

function drawShot() {
  const { origin, trail } = scene
  ctx.save()
  ctx.translate(origin.x, 600 - origin.y)
  ctx.rotate(-Number(fields.angle.value) * Math.PI / 180)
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
  if (!trail.length) return
  ctx.beginPath()
  ctx.moveTo(origin.x, 600 - origin.y)
  for (const point of trail) ctx.lineTo(point.x, 600 - point.y)
  ctx.strokeStyle = '#ffda80'
  ctx.lineWidth = 3
  ctx.stroke()
  const last = trail.at(-1)
  ctx.beginPath()
  ctx.arc(last.x, 600 - last.y, 8, 0, 2 * Math.PI)
  ctx.fillStyle = '#fff5c9'
  ctx.fill()
}

function place(event) {
  cancelAnimationFrame(frame)
  const rect = canvas.getBoundingClientRect()
  const x = Math.max(0, Math.min(1000, (event.clientX - rect.left) * 1000 / rect.width))
  const i = Math.min(49, Math.floor(x / 20))
  const a = scene.ground[i], b = scene.ground[i + 1]
  const floor = a.y + (b.y - a.y) * (x - a.x) / 20
  const y = Math.min(600, Math.max(floor + 3, (rect.bottom - event.clientY) * 600 / rect.height))
  scene.origin = { x, y }
  scene.trail = []
  message.textContent = 'Cannon at ' + x.toFixed(1) + ' m, ' + y.toFixed(1) + ' m'
  draw()
}
canvas.onpointerdown = event => {
  if (event.button !== 0) return
  canvas.setPointerCapture(event.pointerId)
  place(event)
}
canvas.onpointermove = event => {
  if (scene && canvas.hasPointerCapture(event.pointerId)) place(event)
}

fire.onclick = () => {
  const values = settings()
  if (!values) return
  cancelAnimationFrame(frame)
  const initial = { ...scene.origin, ...launch(100, values.angle, values.speed / 90) }
  const environment = {}
  const advance = createClock(initial, environment, scene.sweep)
  scene.trail = []
  message.textContent = 'In flight'
  let previous = performance.now()
  function animate(now) {
    const { state } = advance(Math.min(100, Math.max(0, now - previous)) / 1000)
    previous = now
    scene.trail.push(state)
    draw()
    const outside = state.x < 0 || state.x > 1000 || state.y < 0
    if (state.stopped || outside || state.time >= 60) {
      const result = state.stopped ? 'Impact' : outside ? 'Outside range' : 'Time limit'
      message.textContent = result + ' · ' + Math.abs(state.x - initial.x).toFixed(1) + ' m horizontal · ' + state.time.toFixed(2) + ' s'
    } else {
      frame = requestAnimationFrame(animate)
    }
  }
  frame = requestAnimationFrame(animate)
}

function reset() {
  cancelAnimationFrame(frame)
  for (const input of Object.values(fields)) input.value = input.defaultValue
  const ground = terrain(659)
  const sweep = createSweep(ground.slice(1).map((b, i) => ({ a: ground[i], b, id: i })))
  scene = { ground, sweep, origin: { x: 70, y: 85 }, trail: [] }
  message.textContent = 'Ready · 100 m grid'
  draw()
}
lab.querySelector('#lab-reset').onclick = reset

function select(active) {
  cancelAnimationFrame(frame)
  if (active) reset()
  else scene = null
  content.classList.toggle('hidden', active)
  footer.classList.toggle('hidden', active)
  lab.classList.toggle('hidden', !active)
  for (const button of tabs.children) {
    const selected = button === (active ? physics : lobby)
    button.classList.toggle('ts-tab-active', selected)
    button.setAttribute('aria-pressed', String(selected))
  }
}

function leave() {
  select(false)
  lobby.focus()
}

lobby.onclick = leave
physics.onclick = () => select(true)
lab.querySelector('#lab-done').onclick = leave
window.addEventListener('keydown', event => {
  if (lab.classList.contains('hidden')) return
  event.stopPropagation()
  if (event.key === 'Escape') leave()
}, true)
select(false)
