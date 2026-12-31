// Dev Mode only. Keep the Lobby controls mounted to preserve unsaved settings.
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
}

function reset() {
  cancelAnimationFrame(frame)
  scene = { ground: terrain(659) }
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
