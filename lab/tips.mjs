// Use stable control IDs for settings and the displayed names for tabs and metrics.
const tips = {
  airburst: 'Zero disables airbursts. Once above this height, the round stops when clearance falls back through it, including over rising ground. The orange ring marks the burst.',
  Ricochet: 'Allow shallow terrain hits to rebound before normal contact behaviour. Targets still stop the round.',
  Smoke: 'Configure a visual trail for the selected test round. These settings do not change flight.',
  'Smoke trail': 'Enable smoke for the next shot with this test round.',
  'smoke-colour': 'Colour of the smoke emitted behind the round.',
  'smoke-coreColour': 'Colour of the narrow trail inside the smoke. Increase core length to see it.',
  'smoke-coreLength': 'Percentage of the smoke lifetime. At 50% the core lasts half as long as the smoke. Zero turns it off.',
  'smoke-density': 'Opacity from transparent to opaque. Independent of physical density.',
  'smoke-persistence': 'Lifetime in simulated seconds after each puff is emitted.',
  'smoke-dissipation': 'Higher values make the trail fade sooner within its lifetime.',
  'smoke-drift': 'Multiplier for wind movement of smoke. Zero keeps it on the flight path.',
  solve: 'Check low and high arcs against terrain and target. Try the selected speed first, then alternatives up to 500 m/s. A miss of zero means target contact.',
  applyArc: 'Set the verified angle and speed. Press Fire to launch.',
  override: 'Choose a playback speed for this round or use the footer setting. The override is saved with presets.',
  Aim: 'Place the cannon and choose a test round, launch angle, speed and terrain.',
  Round: 'Tune projectile mass, size and flight through the air. Fire again to test a change.',
  Impact: 'Adjust rolling, penetration and ricochet behaviour.',
  World: 'Set gravity, wind, air density and terrain properties independently of the battle.',
  Target: 'Add a fixed or movable target. A direct hit ends that projectile’s flight.',
  View: 'Toggle visual guides without changing the shot.',
  Data: 'Inspect the latest simulation step. For a MIRV, follow the centre round after separation.',
  History: 'Compare, replay or download the last 12 completed shots before leaving the range.',
  Presets: 'Choose a built-in round or save a complete experiment on this device.',
  field: 'Click or drag to position the cannon above the ground. Grid lines are 100 m apart. Moving it cancels the current shot.',
  status: 'After a shot, read horizontal range and simulated time. Target speed is the initial horizontal knockback.',
  round: 'Load projectile and impact settings. Keep the current angle, speed, cannon position, terrain, weather and target.',
  angle: 'Barrel direction in degrees. 0 aims right, 90 straight up and 180 left. Negative angles point down.',
  speed: 'Initial speed along the barrel in m/s. Higher speed increases kinetic energy with the square of speed.',
  power: 'Equivalent game Power. At present 45 m/s is 50 and 90 m/s is 100. The range also allows speeds outside that scale.',
  terrain: 'Try Peaks with a Roller at 28° and 55 m/s from the left plateau to jump the lower crest and settle in the basin.',
  seed: 'Sets the repeatable pattern of bumps on Rolling and Rough terrain. Fixed profiles ignore it.',
  offset: 'Distance to sample on each side of contact. Larger values smooth the slope used for rolling without changing the terrain.',
  slope: 'Average incline between the two samples. Positive rises to the right. Near an edge the sample span is shorter.',
  mass: 'At the same speed a heavier round carries more momentum and energy. The same air drag slows it less. Gravity is unchanged.',
  diameter: 'A larger sphere hits surfaces sooner and presents more area to the air. Doubling diameter quadruples area.',
  area: 'The circular area facing the air, calculated from diameter. More area produces more drag at the same relative speed.',
  exposure: 'Multiplies the wind experienced by the round. Zero removes wind drift but leaves drag through still air.',
  dragCoefficient: 'How strongly air slows the round relative to the wind. Zero removes both aerodynamic drag and wind drift.',
  spin: 'Visual rotation in radians per second. Positive turns anticlockwise. Spin currently has no effect on flight.',
  restitution: 'Fraction of perpendicular speed retained after a rebound. Below 0.3 m/s outgoing speed the normal contact rules apply.',
  friction: 'Fraction of tangential speed lost on landing or rebound. At 0.3 it loses 30%.',
  rolling: 'Higher rolling resistance slows a Roller faster. It settles after half a second below 0.3 m/s.',
  penetration: 'Ground Hog travel multiplier. Higher values let it burrow farther, up to 100 m. Zero stops it at contact.',
  maxAngle: 'Maximum angle from the surface for a bounce. Zero degrees is grazing. Enable Ricochet to use this.',
  maxBounces: 'Maximum number of rebounds before stopping. Zero disables bouncing.',
  gravity: 'Downward acceleration in m/s². Earth is about 9.81. More gravity shortens most flights and pulls Rollers downhill harder.',
  wind: 'Air speed in m/s. Positive blows right and negative blows left. Wind needs air density, drag and wind exposure to affect flight.',
  airDensity: 'Air mass per cubic metre. Denser air increases drag. Zero simulates a vacuum, even with wind.',
  resistance: 'Energy spent per metre of Ground Hog travel before the penetration multiplier. Higher resistance shortens the burrow. Zero disables penetration.',
  surfaceFriction: 'Planned grip of the ground. Currently inactive. Use Friction and Rolling resistance under Impact for Rollers.',
  surfaceRestitution: 'Planned bounce response of the ground. Currently inactive.',
  target: 'Anchored stays in place. Movable shows an estimated slide on level ground after impact. Off removes the target.',
  targetX: 'Horizontal position of the target centre from the left edge. Its base rests on the highest point under it.',
  targetMass: 'A heavier movable target generally receives less speed from the same hit. An anchored target stays fixed.',
  width: 'Horizontal size of the target in metres. A wider base can raise the target on uneven terrain.',
  height: 'Height above the target base. A taller target can intercept higher shots.',
  strength: 'Absorbed energy the target withstands per hit before kinetic damage begins.',
  'Burrow work': 'Energy spent penetrating terrain, separate from any later target hit.',
  'Target impact': 'Energy arriving at the target, summed over direct hits including MIRV children.',
  'Target motion': 'Energy transferred to target movement immediately after impact.',
  Rebound: 'Energy remaining in the normal component of projectile motion after impact.',
  Sliding: 'Energy retained along the target surface after impact friction.',
  'Friction loss': 'Energy lost to tangential friction at the target.',
  'Strength used': 'Energy absorbed without damage, up to the strength threshold per hit.',
  'Kinetic damage': 'Energy absorbed above the strength threshold, summed over hits. No explosion damage.',
  targetFriction: 'Slows the estimated slide after a hit. More friction means less travel. It has no effect on anchored targets.',
  targetRestitution: 'Controls the normal impulse at impact. A higher value increases knockback for a movable target.',
  Trajectory: 'Draw the flight path, including MIRV branches. Hiding the line does not stop recording.',
  Velocity: 'Cyan arrow showing the current direction and speed of travel. Long arrows are capped. See Data for exact values.',
  Acceleration: 'Orange arrow estimating acceleration from gravity and air drag. It excludes ground forces during rolling and burrowing.',
  'Surface normal': 'Purple arrow perpendicular to the struck surface. This direction determines the normal component of impact speed.',
  'Contact point': 'Red marker where the projectile meets a surface. The projectile centre sits one radius away.',
  'Collision bounds': 'Outline the shapes used for collision tests. The visible projectile symbol can be larger than its physical radius.',
  'Penetration path': 'Highlight the Ground Hog’s path from entry to its current depth in pink.',
  'Slope samples': 'Green points mark the elevations used to estimate the slope. Adjust their spacing under Aim.',
  Time: 'Simulated seconds since launch. Playback speed changes how long you wait, not this reading.',
  Displacement: 'Straight-line distance between the launch point and the current position, including the change in height.',
  Distance: 'Total length of the path travelled, including curves and reversals.',
  Height: 'Elevation above the bottom of the range in metres. The ground elevation varies with terrain.',
  'Velocity X': 'Horizontal speed in m/s. Positive means right and negative means left.',
  'Velocity Y': 'Vertical speed in m/s. Positive means rising and negative means falling.',
  Momentum: 'Mass times speed in kg·m/s. This is the magnitude. The velocity components show direction.',
  'Kinetic energy': 'Energy of motion in joules. Doubling mass doubles energy. Doubling speed quadruples it.',
  'Terrain slope': 'Incline in degrees across the sample span. Positive means the ground rises to the right.',
  Bounces: 'Number of rebounds so far.',
  Penetration: 'Distance travelled through terrain in metres. The Ground Hog preview leaves the terrain intact.',
  rate: 'Changes animation speed only. At the default 4×, four simulated seconds pass in about one real second.',
  fire: 'Launch from the current cannon position. Firing again replaces an unfinished shot.',
  pause: 'Pause or resume the current shot. Open Data to inspect it while paused.',
  step: 'Pause and advance by one simulation tick, about 8.33 milliseconds.',
  reset: 'Stop firing and restore default launch and world settings. Keep terrain, seed, target and shot history.',

  name: 'Enter a unique name for the current setup. Saved experiments stay in this browser.',
  save: 'Save the current settings, terrain seed and cannon position locally. Shot recordings are separate.',
  saved: 'Select a named setup saved in this browser. Choose Load to apply it.',
  load: 'Restore the selected experiment without firing. This stops the current shot.',
  remove: 'Request deletion of the selected saved setup. You can confirm before it is removed.',
  confirm: 'Permanently remove this saved setup from the browser.',
  'Fire from JSON…': 'Fire again with the terrain and settings in a local report using the current engine.',
  overlay: 'Draw this shot as a dashed line alongside the current shot. Its settings stay unchanged.',
  stats: 'Outcome, horizontal range and final speed. A dash means damage was not calculated.',
  settings: 'Expand to inspect the settings captured when this shot was fired.',
  Replay: 'Watch the stored flight without firing or changing the current experiment.',
  'Fire again': 'Restore this shot’s starting conditions and fire again. Adds a new shot to History.',
  'End replay': 'Return to the experiment without changing its settings.',
  seek: 'Drag through recorded time to inspect position and velocity. For MIRVs, follow the centre round.',
  quick: 'Add a note and copy the latest completed shot as JSON. Compact is selected each time.',
  'detail-full': 'Include the exact terrain, target and every simulation step for detailed analysis.',
  'detail-normal': 'Keep the exact terrain, target, events and result. Omit individual simulation steps.',
  'detail-compact': 'For bug reports. Keep settings, events and results. Rebuild matching terrain from its preset and seed.',
  quickCopy: 'Copy your observation and the selected level of shot detail to the clipboard.',
  'Copy JSON': 'Copy the full shot recording, including your observation, to the clipboard.',
  Cancel: 'Close Quick Record without copying.',
  'Report Shot': 'Add an observation and copy or download this shot. Nothing is sent automatically.',
  Remove: 'Remove this shot and its overlay from History. Downloaded reports stay on your device.',
  observation: 'Describe what you saw and what you expected. Include the time or position if possible.',
  'Download JSON': 'Save the observation, terrain, settings, events and simulation steps. Attach the file to share it.',
}

function tipKey(el) {
  if (el.dataset.labTip) return el.dataset.labTip
  if (el.matches('dt')) return el.textContent
  if (el.matches('dd')) return el.previousElementSibling.textContent
  if (el.matches('textarea')) return 'observation'
  if (el.matches('summary')) return 'settings'
  if (el.matches('button:not([id])')) return el.textContent
  const control = el.matches('label') ? el.querySelector('input, select') : el
  if (!control) return
  if (control.type === 'checkbox') {
    if (control.closest('article')) return 'overlay'
    return control.parentElement.dataset.labTip ?? control.parentElement.textContent
  }
  if (control.id === 'lab-built-in') return 'round'
  return control.id.replace(/^lab-/, '').replace(/-slider$/, '')
}

export function installTips(lab) {
  const tip = document.createElement('div')
  tip.id = 'lab-tip'
  tip.setAttribute('role', 'tooltip')
  document.body.append(tip)
  let current, timer

  function hide() {
    clearTimeout(timer)
    tip.classList.remove('visible')
    current?.removeAttribute('aria-describedby')
    current = null
  }

  function show(event) {
    const el = event.target.closest('label,button,input,textarea,canvas,output,summary,dt,dd,[data-lab-tip],#lab-status')
    if (el === current) return
    hide()
    if (!el || event.buttons) return
    const text = tips[tipKey(el)]
    if (!text) return
    current = el
    timer = setTimeout(() => {
      const rect = el.getBoundingClientRect()
      if (!rect.width || !rect.height) return hide()
      const host = el.closest('dialog') ?? document.body
      if (tip.parentElement !== host) host.append(tip)
      tip.textContent = text
      tip.style.left = Math.min(rect.left + 12, innerWidth - tip.offsetWidth - 8) + 'px'
      tip.style.top = Math.max(4, rect.top - tip.offsetHeight - 6) + 'px'
      el.setAttribute('aria-describedby', tip.id)
      tip.classList.add('visible')
    }, 1500)
  }

  lab.addEventListener('pointerover', show)
  lab.addEventListener('focusin', show)
  lab.addEventListener('pointerleave', hide)
  for (const type of ['pointerdown','focusout','input','scroll'])
    lab.addEventListener(type, hide, true)
  window.addEventListener('resize', hide)
  window.addEventListener('blur', hide)
  return hide
}
