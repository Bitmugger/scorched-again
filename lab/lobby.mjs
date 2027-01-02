// Dev Mode only — Proving Ground physics range.
// Navigation is handled by the Lobby tab system (#624).
// This module only manages the physics engine, canvas, and controls.
// It registers entry/exit hooks on G so game.js can call them when
// the Proving Ground tab is activated or left.
import { equivalentPower } from './flight.mjs'
import { makeTarget, drawTarget } from './target.mjs'
import { rounds, battlefieldRound } from './rounds.mjs'
import { flightWeapons } from '../weapons.js'

const battlefield = Object.fromEntries(flightWeapons().map(w => [w.name, battlefieldRound(w)]))
import { predict, refire } from './trajectory.mjs'
import { playback } from './playback.mjs'
import { drawBackground, drawCannon, drawProjectile } from './range.mjs'
import { drawSmoke, smokeControls } from './smoke.mjs'
import { solutionControls } from './solutions.mjs'
import { G } from '../state.js'
import { installTips } from './tips.mjs'

import { createGauges } from './gauges.mjs'
import { presetControls } from './presets.mjs'
import { createHistory, drawMarkers } from './history.mjs'
import { drawOverlays, setupOverlays, createReadout } from './diagnostics.mjs'
import { elevation, terrain, presets } from './terrain.mjs'

// Mount the physics-lab section inside the Proving Ground tab panel (#624)
const tabPanel = document.querySelector('#ltab-proving-ground')
const lab = document.createElement('section')
lab.id = 'physics-lab'
lab.innerHTML = `
  <nav class="ts-tabs ts-underline" aria-label="Proving Ground"></nav>
  <div class="lab-workspace">
    <section id="lab-gauges" aria-label="Live shot gauges"></section>
    <div>
      <canvas id="lab-field" width="1000" height="600" aria-label="Physics test range"></canvas>
      <p id="lab-status" role="status"></p>
    </div>
    <aside></aside>
  </div>
  <footer>
    <label>Playback <select id="lab-rate">
      <option value="0.1">0.1×</option><option value="0.5">0.5×</option>
      <option value="1">1×</option><option value="2">2×</option>
      <option value="4" selected>4×</option><option value="5">5×</option><option value="8">8×</option>
    </select></label>
    <button class="game-btn" id="lab-pause" disabled>Pause</button>
    <button class="game-btn" id="lab-step" disabled>Step</button>
    <button class="game-btn" id="lab-reset">Reset</button>
    <button class="game-btn" id="lab-quick" disabled>Quick Record</button>
    <button class="game-btn" id="lab-fire">Fire</button>
  </footer>
  <dialog id="lab-report" aria-labelledby="lab-report-title">
    <h2 id="lab-report-title">Quick Record</h2>
    <p></p>
    <label>What happened? What did you expect?
      <textarea maxlength="4000" autofocus></textarea>
    </label>
    <div role="radiogroup" aria-label="JSON detail">
      Detail
      <label>Full <input type="radio" name="lab-detail" value="full" id="lab-detail-full"></label>
      <label>Normal <input type="radio" name="lab-detail" value="normal" id="lab-detail-normal"></label>
      <label>Compact <input type="radio" name="lab-detail" value="compact" id="lab-detail-compact" checked></label>
    </div>
    <p id="lab-report-size" aria-live="polite"></p>
    <div role="status"></div>
    <footer>
      <button class="game-btn">Cancel</button>
      <button class="game-btn" data-lab-tip="quickCopy">Copy JSON</button>
    </footer>
  </dialog>`
tabPanel.appendChild(lab)
const hideTip = installTips(lab)

const canvas = lab.querySelector('canvas')
const ctx = canvas.getContext('2d')
let scene
let replayView
function leaveReplay() {
  if (!replayView) return
  stop()
  replayView.update(null)
  message.textContent = replayView.message
  replayView = null
  draw()
}
function inspect(report, time, paused, update) {
  if (replayView?.report !== report) leaveReplay()
  stop()
  // Returning from inspection should not strand a partly faded trail.
  if (scene.smoke) scene.smokeTime = scene.time + scene.smoke.persistence
  replayView ??= { report, update, message: message.textContent }
  play(report, time, paused)
}
let frame
const pause = lab.querySelector('#lab-pause')
const single = lab.querySelector('#lab-step')
const rate = lab.querySelector('#lab-rate')
let running
function stop() {
  cancelAnimationFrame(frame)
  running = null
  pause.disabled = single.disabled = true
  pause.textContent = 'Pause'
}
function suspend() {
  cancelAnimationFrame(frame)
  running.paused = true
  pause.textContent = 'Resume'
  message.textContent = 'Paused'
}
pause.onclick = () => {
  if (!running.paused) return suspend()
  running.paused = false
  pause.textContent = 'Pause'
  message.textContent = 'In flight'
  running.resume()
}
single.onclick = () => {
  suspend()
  running.tick(1/120)
}

function setTerrain() {
  if (!seed.checkValidity()) return
  buildRange(terrain(profile.value, seed.valueAsNumber))
}

function buildRange(ground) {
  leaveReplay()
  clearSolutions()
  stop()
  const edges = ground.slice(1).map((b, i) => ({ a: ground[i], b, id: i }))
  const x = scene?.origin.x ?? 70
  const y = Math.max(scene?.origin.y ?? 85, elevation(ground, x) + 3)
  scene = { ground, edges, origin: { x, y }, trail: [], target: makeTarget(ground, targetValues()) }
  message.textContent = 'Ready · 100 m grid'
  draw()
}

function draw() {
  drawRange(replayView?.frame ?? scene)
}

function drawRange(scene) {
  drawBackground(ctx, scene.ground)
  history.draw(ctx)
  drawSmoke(ctx, scene.paths, scene.smokeTime, scene.smoke, scene.wind)
  drawTarget(ctx, scene.target)
  drawCannon(ctx, scene.origin, replayView?.report.config.angle ?? Number(fields.angle.value))
  drawProjectile(ctx, scene, overlays.Trajectory.checked)
  for (const path of Object.values(scene.paths ?? {})) {
    const end = path.at(-1)
    if (end.stopReason !== 'airburst') continue
    ctx.strokeStyle = '#ffb453'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(end.x,600-end.y,14,0,2*Math.PI)
    ctx.stroke()
  }
  if (replayView) drawMarkers(ctx, replayView.report, scene.time)
  const span = replayView?.report.config.offset ?? (offset.validity.valid ? offset.valueAsNumber : 20)
  const samples = drawOverlays(ctx, scene, overlays, span)
  slopeText.textContent = samples ? 'Slope ' + (samples.angle * 180 / Math.PI).toFixed(2) + '° · ' +
    (samples.slope > 0 ? 'rises right' : samples.slope < 0 ? 'falls right' : 'level') : 'No slope'
  readout(scene, samples)
  gauges(scene, samples)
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

const nav = lab.querySelector('nav')
function panel(name) {
  const button = document.createElement('button')
  button.className = 'ts-tab'
  button.textContent = name
  nav.append(button)
  const section = document.createElement('div')
  controls.append(section)
  section.hidden = true
  section.tabButton = button
  button.onclick = () => {
    if (!['History','View','Data'].includes(name)) leaveReplay()
    for (const tab of nav.children) {
      const selected = tab === button
      tab.classList.toggle('ts-tab-active', selected)
      tab.setAttribute('aria-pressed', String(selected))
    }
    for (const body of controls.children) {
      if (body !== nav) body.hidden = section !== body
    }
  }
  return section
}
const launcher = panel('Aim')
const projectile = panel('Round')
const contact = panel('Impact')
const override = rate.cloneNode(true)
override.id = 'lab-override'
override.prepend(new Option('Default', ''))
override.value = ''
const overrideRow = document.createElement('label')
overrideRow.append('Playback override', override)
projectile.append(overrideRow)
const world = panel('World')
const targets = panel('Target')
targets.className = 'lab-targets'
const overlays = setupOverlays(panel('View'), draw)
const smoke = smokeControls(panel('Smoke'), battlefield)
const readout = createReadout(panel('Data'))
const gauges = createGauges(lab.querySelector('#lab-gauges'))
const history = createHistory(panel('History'), (config, ground, revisions) => {
  restore(config, ground)
  fireShot(revisions)
}, draw, accepts, () => Boolean(scene) && (!running || Boolean(replayView)), inspect, leaveReplay)

const quick = lab.querySelector('#lab-quick')
const reportDialog = lab.querySelector('#lab-report')
history.connectQuickRecord(quick, reportDialog)

const modeRow = document.createElement('label')
const mode = document.createElement('select')
mode.id = 'lab-target'
for (const name of ['Off', 'Anchored', 'Movable']) mode.add(new Option(name, name))
modeRow.append('Target', mode)
targets.append(modeRow)
numberField(targets, 'targetX', 'Position (m)', 500, 0, 1000)
const positionSlider = slider(fields.targetX, 'Target position in metres')
function syncPosition() {
  if (fields.targetX.validity.valid) positionSlider.value = fields.targetX.value
}
fields.targetX.oninput = syncPosition
numberField(targets, 'targetMass', 'Mass (kg)', 100, 1, 100000)
numberField(targets, 'width', 'Width (m)', 40, 1, 200)
numberField(targets, 'height', 'Height (m)', 60, 1, 200)
numberField(targets, 'strength', 'Strength (J)', 20000, 1, 10000000)
numberField(targets, 'targetFriction', 'Friction', 0.3, 0, 1)
numberField(targets, 'targetRestitution', 'Restitution', 0.2, 0, 1)
function targetValues() {
  const values = { targetMode: mode.value }
  for (const input of targets.querySelectorAll('input[type=number]')) {
    values[input.id.slice(4)] = input.validity.valid ? input.valueAsNumber : Number(input.defaultValue)
  }
  return values
}
function reviseRange() {
  if (!running?.revise) return setTerrain()
  if (seed.validity.valid && !targets.querySelector(':invalid')) running.revise()
}
targets.oninput = reviseRange
const clearSolutions = solutionControls(targets, snapshot, () => scene.ground, shot => {
  fields.angle.value = shot.angle
  fields.speed.value = shot.speed
  syncAim()
  draw()
  message.textContent = shot.arc + ' arc selected · Press Fire'
})
controls.addEventListener('input', clearSolutions)
numberField(world, 'gravity', 'Gravity (m/s²)', 9.81, 0, 274)
numberField(world, 'wind', 'Wind (m/s)', 0, -100, 100)
numberField(world, 'airDensity', 'Air density (kg/m³)', 1.225, 0, 20)
numberField(world, 'resistance', 'Resistance (J/m)', 1000, 0, 1000000)
numberField(world, 'surfaceFriction', 'Surface friction', 0.3, 0, 1)
numberField(world, 'surfaceRestitution', 'Surface restitution', 0.2, 0, 1)
const guidance = document.createElement('p')
guidance.textContent = 'Positive wind blows right. Set drag to zero for vacuum flight. Resistance affects Ground Hog travel.'
world.append(guidance)
nav.firstChild.click()
numberField(projectile, 'mass', 'Mass (kg)', 10, 0.01, 10000)
const diameter = numberField(projectile, 'diameter', 'Diameter (m)', 0.2, 0.01, 5)
numberField(projectile, 'exposure', 'Wind exposure', 1, 0, 10)
numberField(projectile, 'dragCoefficient', 'Drag coefficient', 0.47, 0, 5)
numberField(projectile, 'spin', 'Spin (rad/s)', 0, -1000, 1000)
const area = document.createElement('p')
area.dataset.labTip = 'area'
projectile.append(area)
function updateArea() {
  const value = Math.PI * (diameter.valueAsNumber / 2) ** 2
  area.textContent = diameter.validity.valid ? 'Cross-section · ' + value.toPrecision(4) + ' m²' : ''
  return value
}
diameter.oninput = updateArea

numberField(contact, 'airburst', 'Airburst (m)', 0, 0, 1000)
const ricochet = document.createElement('input')
ricochet.type = 'checkbox'
ricochet.id = 'lab-ricochet'
const bounceRow = document.createElement('label')
bounceRow.append('Ricochet', ricochet)
contact.append(bounceRow)
numberField(contact, 'restitution', 'Restitution', 0.5, 0, 1)
numberField(contact, 'friction', 'Friction', 0.1, 0, 1)
numberField(contact, 'rolling', 'Rolling resistance', 0.025, 0, 1)
numberField(contact, 'penetration', 'Penetration', 1, 0, 100)
numberField(contact, 'maxAngle', 'Bounce angle (°)', 30, 0, 90)
numberField(contact, 'maxBounces', 'Bounce limit', 5, 0, 100, 1)
const note = document.createElement('p')
note.textContent = 'Enable Ricochet for shallow terrain hits. Roller uses rolling resistance. Ground Hog uses penetration.'
contact.append(note)
numberField(launcher, 'angle', 'Angle (°)', 42, -180, 180)
numberField(launcher, 'speed', 'Speed (m/s)', 80, 0, 500)
launcher.className = 'lab-aim'
const power = document.createElement('output')
power.id = 'lab-power'
power.htmlFor.add('lab-speed')
function slider(field, label) {
  const range = document.createElement('input')
  range.type = 'range'
  range.className = 'lab-slider'
  range.id = field.id + '-slider'
  range.setAttribute('aria-label', label)
  range.min = field.min
  range.max = field.max
  field.parentElement.after(range)
  range.oninput = event => {
    // Let only the number field trigger a range revision during flight.
    event.stopPropagation()
    field.value = range.value
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  return range
}
const bendControls = document.createElement('div')
projectile.append(bendControls)
bendControls.hidden = true
const digControls = document.createElement('div')
projectile.append(digControls)
digControls.hidden = true
const tunnelFields = new Map()
for (const [key,label,initial,min,max] of [
  ['digDistance','Penetration distance',0,0,100],
  ['depth','Burrow distance',100,10,300],
  ['startDiameter','Start diameter',32,2,150],
  ['endDiameter','Final diameter',32,2,150],
]) {
  const field = numberField(key === 'digDistance' ? digControls : bendControls, key, label+' (m)', initial, min, max, 1)
  const range = slider(field, label+' in metres')
  field.oninput = () => { if (field.validity.valid) range.value = field.value }
  tunnelFields.set(key, { field, range })
}
function setTunnelFields(name, saved) {
  for (const [key,{field,range}] of tunnelFields) {
    field.value = saved?.[key] ?? battlefield[name]?.weapon[key] ?? field.defaultValue
    range.value = field.value
  }
}
const bend = numberField(bendControls, 'bend', 'Start turning (%)', 15, 0, 100, 1)
const bendSlider = slider(bend, 'Start turning at percentage of digging time')
bend.oninput = () => { if (bend.validity.valid) bendSlider.value = bend.value }
bendControls.append('0% turns immediately. 100% digs straight. The tunnel levels out at the end of the turn.')
const angleSlider = slider(fields.angle, 'Launch angle in degrees')
const speedSlider = slider(fields.speed, 'Launch speed in metres per second')
speedSlider.after(power)
function syncAim() {
  if (fields.angle.validity.valid) angleSlider.value = fields.angle.value
  if (!fields.speed.validity.valid) {
    power.textContent = 'Power —'
    return
  }
  speedSlider.value = fields.speed.value
  const value = equivalentPower(fields.speed.valueAsNumber)
  power.textContent = 'Power ' + (value > 100 ? '>100' : value < 1 ? '<1' : Number(value.toFixed(1)))
}
fields.speed.oninput = syncAim
const hint = document.createElement('p')
hint.textContent = 'Click or drag to place the cannon. Aim at 0° for right, 90° for up or 180° for left.'
const terrainRow = document.createElement('label')
const profile = document.createElement('select')
profile.id = 'lab-terrain'
for (const name of presets) profile.add(new Option(name, name))
terrainRow.append('Terrain', profile)
launcher.append(terrainRow)
const seed = numberField(launcher, 'seed', 'Terrain seed', 659, 0, 4294967295, 1)
profile.onchange = seed.oninput = reviseRange
const offset = numberField(launcher, 'offset', 'Slope offset (m)', 20, 0.1, 500)
const slopeText = document.createElement('p')
slopeText.dataset.labTip = 'slope'
launcher.append(slopeText)
offset.oninput = () => {
  if (!offset.validity.valid) return
  overlays['Slope samples'].checked = true
  draw()
}
launcher.append(hint)
fields.angle.oninput = () => {
  syncAim()
  if (fields.angle.validity.valid) draw()
}

function settings() {
  const values = { targetMode: mode.value }
  for (const [key, input] of Object.entries(fields)) {
    if (digControls.hidden && digControls.contains(input)) continue
    if (bendControls.hidden && bendControls.contains(input)) continue
    if (!input.checkValidity()) {
      input.closest('label').parentElement.tabButton.click()
      input.reportValidity()
      return
    }
    values[key] = input.valueAsNumber
  }
  return values
}

function place(event) {
  leaveReplay()
  clearSolutions()
  stop()
  const rect = canvas.getBoundingClientRect()
  const x = Math.max(0, Math.min(1000, (event.clientX - rect.left) * 1000 / rect.width))
  const floor = elevation(scene.ground, x)
  const y = Math.min(600, Math.max(floor + 3, (rect.bottom - event.clientY) * 600 / rect.height))
  scene.hit = null
  scene.target = makeTarget(scene.ground, targetValues())
  scene.branches = []
  scene.origin = { x, y }
  scene.paths = null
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

function accepts(config, ground) {
  if (!config || (config.round !== undefined && config.round !== 'Standard' &&
      (typeof config.round !== 'string' || !(Object.hasOwn(rounds, config.round) || Object.hasOwn(battlefield, config.round)))) ||
      !presets.includes(config.terrain) ||
      !Array.from(mode.options).some(option => option.value === config.targetMode)) return false
  if (!Number.isFinite(config.x) || config.x < 0 || config.x > 1000 ||
      !Number.isFinite(config.y) || config.y < 0 || config.y > 600) return false
  for (const [key, input] of Object.entries(fields)) {
    if (tunnelFields.has(key)) {
      const value = config.weapon?.[key]
      if (key !== 'depth' && value === undefined) continue // older recordings
      if (battlefield[config.round]?.weapon[key] !== undefined && (!Number.isInteger(value) || value < +input.min || value > +input.max)) return false
      continue
    }
    if ((key === 'airburst' || key === 'bend') && config[key] === undefined) continue
    if (!Number.isFinite(config[key])) return false
    const copy = input.cloneNode()
    copy.value = config[key]
    if (!copy.validity.valid) return false
  }
  return config.y >= elevation(ground ?? terrain(config.terrain, config.seed), config.x) + 3
}

const saved = panel('Presets')
presetControls(saved, snapshot, restore, accepts)

// Switching rounds keeps the current aim. Loading a saved experiment restores everything.
const selectors = [launcher, saved].map((parent, i) => {
  const row = document.createElement('label')
  const select = document.createElement('select')
  select.id = i ? 'lab-built-in' : 'lab-round'
  for (const name of ['Standard', ...Object.keys(rounds)]) select.add(new Option(name, name))
  const group = document.createElement('optgroup')
  group.label = 'Battlefield'
  for (const name of Object.keys(battlefield)) group.append(new Option(name, name))
  select.append(group)
  row.className = 'lab-round-picker'
  row.append('Test round', select)
  parent.prepend(row)
  select.onchange = () => {
    const name = select.value
    selectRound(name)
    smoke.select(name)
    if (battlefield[name]?.weapon.roller) offset.value = battlefield[name].weapon.offset
    override.value = ''
    for (const [key, input] of Object.entries(fields)) {
      if (projectile.contains(input) || contact.contains(input))
        input.value = (battlefield[name] ?? rounds[name])?.[key] ?? input.defaultValue
    }
    setTunnelFields(name)
    bendSlider.value = bend.value
    syncAim()
    updateArea()
    setTerrain()
    message.textContent = name + ' ready · Select Fire'
  }
  return select
})

function selectRound(name) {
  ricochet.checked = false
  for (const select of selectors) select.value = name
  digControls.hidden = battlefield[name]?.weapon.digDistance === undefined
  bendControls.hidden = !battlefield[name]?.weapon.depth
  bendSlider.value = bend.value
  hint.textContent = battlefield[name]?.hint ?? ({
    MIRV: 'Splits into three at the apex. Data follows the centre round.',
    Roller: 'Rolls after impact. Adjust rolling resistance under Impact to change how far it travels.',
    'Ground Hog': 'Burrows along the impact direction without changing terrain.',
  })[name] ?? 'Click or drag to place the cannon. Aim right at 0° or left at 180°.'
}

function snapshot() {
  const values = settings()
  if (!values) return null
  const trail = smoke.read()
  if (!trail) return null
  const round = selectors[0].value
  const { digDistance, depth, startDiameter, endDiameter, ...settingsForShot } = values
  const preset = battlefield[round]?.weapon
  const weapon = preset?.digDistance !== undefined ? { ...preset, digDistance }
    : preset?.depth ? { ...preset, depth, startDiameter, endDiameter } : preset
  return { ...settingsForShot, ricochet:ricochet.checked, smoke: trail, round, weapon,
    terrain: profile.value, override: override.value, ...scene.origin }
}

function restore(config, ground) {
  leaveReplay()
  for (const [key, input] of Object.entries(fields)) input.value = config[key] ?? input.defaultValue
  selectRound(config.round ?? 'Standard')
  setTunnelFields(config.round, config.weapon)
  ricochet.checked = config.ricochet === true
  override.value = config.override ?? ''
  smoke.select(selectors[0].value, config.smoke)
  profile.value = config.terrain
  mode.value = config.targetMode
  scene.origin = { x: config.x, y: config.y }
  syncPosition()
  syncAim()
  updateArea()
  if (ground) buildRange(ground)
  else setTerrain()
}

function describe(config) {
  const lines = ['Cannon ' + config.x.toFixed(1) + ' m, ' + config.y.toFixed(1) + ' m',
    'Target · ' + config.targetMode]
  for (const [key,input] of Object.entries(fields)) {
    const value = tunnelFields.has(key) ? config.weapon?.[key] : config[key]
    if (value !== undefined) lines.push(input.parentElement.textContent + ' · ' + value)
  }
  return lines.join('\n')
}

fire.onclick = () => fireShot()

function fireShot(revisions) {
  leaveReplay()
  const values = snapshot()
  if (!values) return
  stop()
  play(refire(values, scene.ground, revisions))
}

function play(report, start = 0, paused = false) {
  let advance = playback(report, start)
  const values = report.config
  message.textContent = 'In flight'
  function revise() {
    const range = { ...targetValues(), terrain: profile.value, seed: seed.valueAsNumber }
    report = predict({ ...values, ...range }, terrain(range.terrain, range.seed), report, scene.time)
    advance = playback(report, scene.time)
    tick(0)
  }
  let previous
  const speed = () => Number((replayView ? values.override : override.value) || rate.value)
  function finish(view) {
    stop()
    if (!values.smoke?.enabled) return
    let last = performance.now()
    function fade(now) {
      view.smokeTime += (now-last)/1000 * speed()
      last = now
      draw()
      if (view.smokeTime < view.time + values.smoke.persistence) frame = requestAnimationFrame(fade)
    }
    frame = requestAnimationFrame(fade)
  }
  function animate(now) {
    const seconds = Math.min(100, Math.max(0, now - previous)) / 1000
    previous = now
    tick(seconds * speed())
    if (running) frame = requestAnimationFrame(animate)
  }
  function tick(seconds) {
    const { frame: view, done } = advance(seconds)
    Object.assign(view, { smokeTime:view.time, smoke:values.smoke, wind:values.wind })
    if (replayView) {
      replayView.frame = view
      replayView.update(view)
      message.textContent = 'Replay · ' + view.time.toFixed(2) + ' / ' + report.outcome.time.toFixed(2) + ' s'
      draw()
      if (done) finish(view)
      return
    }
    scene = view
    draw()
    if (done) {
      finish(view)
      const { result, x, time } = report.outcome
      history.record(report, scene.trail, describe(values), scene.branches)
      message.textContent = result + ' · ' + Math.abs(x - values.x).toFixed(1) + ' m horizontal · ' + time.toFixed(2) + ' s'
    }
  }
  running = {
    paused: false, tick, revise,
    resume() {
      previous = performance.now()
      frame = requestAnimationFrame(animate)
    },
  }
  tick(0)
  if (!running) return
  pause.disabled = single.disabled = false
  if (paused) suspend()
  else running.resume()
}

function reset() {
  leaveReplay()
  stop()
  selectRound('Standard')
  smoke.reset()
  override.value = ''
  for (const input of Object.values(fields)) {
    if ((!targets.contains(input) && input !== seed) || !input.validity.valid) input.value = input.defaultValue
  }
  syncPosition()
  syncAim()
  updateArea()
  scene = null
  setTerrain()
}
lab.querySelector('#lab-reset').onclick = reset

// ── Entry / exit hooks — called by game.js lobby tab system (#624) ──────────

function onEntry() {
  // Start fresh each time the tab is activated
  reset()
}

function onExit() {
  leaveReplay()
  clearSolutions()
  hideTip()
  // Stop any in-flight animation; release canvas state
  stop()
  scene = null
  history.clear()
}

// Register hooks on G so game.js can call them when switching tabs (#624)
G._provingGroundEntry = onEntry
G._provingGroundExit  = onExit
// The user can select the tab before this dynamic module finishes loading.
if (G._activeLobbyTab === 'proving-ground') onEntry()

// Done button and ESC both leave via the Lobby tab system (#624)
function leave() {
  if (G._activateLobbyTab) G._activateLobbyTab('players')
}


window.addEventListener('keydown', event => {
  if (!document.getElementById('ltab-proving-ground') ||
      document.getElementById('ltab-proving-ground').classList.contains('hidden')) return
  event.stopPropagation()
  if (event.key === 'Escape' && !reportDialog.open) leave()
}, true)
