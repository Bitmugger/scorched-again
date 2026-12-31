// One versioned key per experiment. Ignore unrelated game saves and older formats.
const prefix = 'scorched-again.proving-ground.v1.'

export function presetControls(panel, snapshot, apply, accepts) {
  panel.className = 'lab-presets'
  panel.innerHTML = `
    <label>Preset name<input id="lab-name" maxlength="40" autocomplete="off"></label>
    <button id="lab-save">Save</button>
    <label>Saved presets<select id="lab-saved"></select></label>
    <button id="lab-load">Load</button>
    <button id="lab-remove">Delete</button>
    <button id="lab-confirm" hidden>Confirm deletion</button>
    <p role="status"></p>`
  const name = panel.querySelector('input')
  const list = panel.querySelector('select')
  const status = panel.querySelector('p')
  const load = panel.querySelector('#lab-load')
  const remove = panel.querySelector('#lab-remove')
  function refresh(selected) {
    panel.querySelector('#lab-confirm').hidden = true
    const names = Object.keys(localStorage).filter(k => k.startsWith(prefix))
      .map(k => k.slice(prefix.length)).sort()
    list.replaceChildren(...names.map(key => new Option(key, key)))
    if (selected) list.value = selected
    remove.disabled = load.disabled = !names.length
  }
  function safely(action) {
    return () => {
      try {
        action()
      } catch {
        status.textContent = 'Cannot access local presets. Check browser storage.'
      }
    }
  }
  panel.querySelector('#lab-save').onclick = safely(() => {
    const key = name.value.trim()
    if (!key) {
      status.textContent = 'Enter a preset name.'
      return
    }
    const config = snapshot()
    if (!config) return
    if (localStorage.getItem(prefix + key) !== null) {
      status.textContent = 'Name already used. Choose a new name.'
      return
    }
    localStorage.setItem(prefix + key, JSON.stringify(config))
    refresh(key)
    status.textContent = 'Saved on this device.'
  })
  load.onclick = safely(() => {
    let config
    try { config = JSON.parse(localStorage.getItem(prefix + list.value)) } catch { config = null }
    if (!accepts(config)) {
      status.textContent = 'Incompatible preset. Range unchanged.'
      return
    }
    apply(config)
    name.value = list.value
    status.textContent = 'Loaded. Select Fire to repeat the shot.'
  })
  const confirm = panel.querySelector('#lab-confirm')
  remove.onclick = () => {
    confirm.hidden = false
    status.textContent = 'Delete “' + list.value + '”?'
  }
  list.onchange = () => {
    confirm.hidden = true
    status.textContent = ''
  }
  confirm.onclick = safely(() => {
    confirm.hidden = true
    localStorage.removeItem(prefix + list.value)
    refresh()
    status.textContent = 'Preset deleted.'
  })
  safely(() => refresh())()
}
