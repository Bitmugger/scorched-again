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
  <div style="flex:1"></div>
  <footer><button class="game-btn" id="lab-done">Done</button></footer>`
footer.after(lab)

function select(active) {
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
