import { conditions, launchState, predict } from './trajectory.mjs'
import { makeTarget } from './target.mjs'
import { step } from './motion.mjs'

// Bracket crossings of the target's vertical centre line in free flight.
// This is only a search hint. Accept a result exclusively on a swept target hit.
function residual(config, env, target, direction) {
  const { x,y,vx,vy,area,mass,dragCoefficient } = launchState(config)
  let s = { x,y,vx,vy,area,mass,dragCoefficient,aerodynamic:true }
  for (let i = 0; i < 7200; i++) {
    const next = step(s, env, 1/120).state
    if (direction * (next.x-target.x) >= 0) {
      const fraction = (target.x-s.x)/(next.x-s.x || 1)
      return s.y + fraction*(next.y-s.y) - target.y - target.height/2
    }
    if (next.y < 0 || next.x < 0 || next.x > 1000) break
    s = next
  }
  return -Infinity
}

export async function solve(config, ground, cancelled = () => false) {
  const target = makeTarget(ground, config)
  if (!target) throw new Error('Select a target first.')
  const started = performance.now()
  let lastYield = started
  const env = conditions(config)
  const direction = target.x >= config.x ? 1 : -1
  const angleAt = a => direction > 0 ? a : a < 0 ? -180-a : 180-a
  let trials = 0, checks = 0, blocked = 0
  const results = new Map()
  // Prefer the selected speed, then try a bounded set of alternatives.
  for (const speed of new Set([config.speed, 90, 125, 180, 250, 350, 500])) {
    if (!speed) continue
    function error(a) {
      trials++
      return residual({ ...config, speed, angle: angleAt(a) }, env, target, direction)
    }
    let low = -80, left = error(low)
    for (let high = -75; high <= 90; high += 5) {
      if (performance.now() - lastYield > 16) {
        await new Promise(resolve => setTimeout(resolve, 0))
        if (cancelled()) return null
        lastYield = performance.now()
      }
      const right = error(high)
      if ((left >= 0) !== (right >= 0)) {
        const arc = left < 0 ? 'Low' : 'High'
        if (!results.has(arc)) {
          let a = low, b = high
          for (let i = 0; i < 14; i++) {
            const mid = (a+b)/2
            if ((error(mid) >= 0) === (left >= 0)) a = mid
            else b = mid
          }
          const angle = Number(angleAt((a+b)/2).toFixed(3))
          const path = predict({ ...config, speed, angle }, ground)
          checks++
          const hit = path.events.find(e => e.type === 'contact' && e.id === 'target')
          if (hit) {
            // A collision has zero separation from the target surface.
            results.set(arc, { arc, speed, angle, time: hit.time, miss: 0, path:hit.path })
          } else if (path.events.some(e => e.type === 'contact')) blocked++
        }
      }
      low = high
      left = right
    }
    if (results.size === 2) break
  }
  return { solutions: [...results.values()], trials, checks, blocked, ms: performance.now()-started }
}

export function solutionControls(parent, snapshot, ground, apply) {
  const find = document.createElement('button')
  find.textContent = 'Find arcs'
  find.id = 'lab-solve'
  const output = document.createElement('div')
  output.id = 'lab-solutions'
  output.setAttribute('role','status')
  parent.append(find, output)
  let generation = 0
  function clear() {
    generation++
    output.replaceChildren()
    find.disabled = false
  }
  find.onclick = async () => {
    clear()
    const config = snapshot()
    if (!config || config.targetMode === 'Off') {
      output.textContent = 'Select Anchored or Movable first.'
      return
    }
    const token = generation
    find.disabled = true
    output.textContent = 'Checking trajectories…'
    const result = await solve(config, ground(), () => token !== generation)
    if (!result || generation !== token) return
    find.disabled = false
    output.replaceChildren()
    for (const shot of result.solutions) {
      const button = document.createElement('button')
      button.dataset.labTip = 'applyArc'
      button.textContent = shot.arc + ' · ' + shot.angle + '° · ' + shot.speed + ' m/s'
      button.onclick = () => apply(shot)
      const info = document.createElement('p')
      info.textContent = shot.time.toFixed(2) + ' s · Miss ' + shot.miss + ' m'
      output.append(button,info)
    }
    if (!result.solutions.length) output.append('No hit within search limits. ')
    const cost = document.createElement('p')
    cost.textContent = result.trials + ' trials · ' + result.blocked + ' blocked · ' + Math.round(result.ms) + ' ms'
    output.append(cost)
  }
  return clear
}
