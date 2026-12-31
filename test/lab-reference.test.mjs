import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'

// Load the unchanged browser ES modules independently of the CommonJS package.
const load = file => import('data:text/javascript;base64,' +
  readFileSync(new URL('../' + file, import.meta.url)).toString('base64'))
const { simulate, splitAtApex } = await load('physics.js')
const { get } = await load('weapons.js')

// Expected continuous flight in calm air returns to launch elevation at
// 2 * launchVy / gravity. The observed game samples every 0.1 s after gravity.
// Record the first below-ground sample without correcting this discrepancy.
// The MIRV splits at the first non-positive vy. Children use default density.
// Tracer prediction can omit density. These are actual flight paths only.
function shot(id, windKmh) {
  const weapon = get(id)
  const env = { wind: windKmh * 0.7, gravity: 9.8, canvasWidth: 1000, canvasHeight: 600 }
  const record = { id, density: weapon.density, windKmh, gravity: env.gravity,
    x: 100, y: 0, ground: 0, power: 70, angleDeg: 45, impacts: [] }
  let tick = 0
  simulate({ ...env, ...record, y: 600, options: weapon,
    onStep(x, y, vx, vy) {
      const sample = { time: ++tick / 10, x, y: 600 - y, vx, vy }
      if (!record.apex || sample.y > record.apex.y) record.apex = sample
      if (weapon.warheads && vy <= 0) {
        record.split = sample
        for (const { trail, landed } of splitAtApex({
          ...env, apexX: x, apexY: y, parentVx: vx, parentVy: vy,
          numProjectiles: weapon.warheads, terrainGroundAt: () => 600,
        })) {
          assert.ok(landed)
          const last = trail.at(-1), prev = trail.at(-2)
          record.impacts.push({ time: (tick + trail.length) / 10,
            x: last.x, y: 600 - last.y,
            vx: (last.x - prev.x) * 10, vy: (prev.y - last.y) * 10 })
        }
        return false
      }
      if (y >= 600) {
        record.impacts.push(sample)
        return false
      }
    },
  })
  assert.equal(record.impacts.length, weapon.warheads ?? 1)
  return record
}

const shots = ['baby-missile', 'napalm-s', 'mirv-3-light', 'gopher-1']
  .flatMap(id => [0, 50].map(wind => shot(id, wind)))
const data = JSON.stringify(shots, (_, v) => typeof v === 'number' ? +v.toFixed(5) : v, 2)
if (process.argv.includes('--record')) console.log(data)
else test('original game reference shots in metres and seconds', () => {
  assert.deepEqual(JSON.parse(data), JSON.parse(readFileSync(new URL('./reference-shots.json', import.meta.url))))
})
