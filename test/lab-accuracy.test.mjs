import test from 'node:test'
import assert from 'node:assert/strict'
import { createClock } from '../lab/motion.mjs'
import { predict } from '../lab/trajectory.mjs'

const flat = [{ x:0, y:60 }, { x:1000, y:60 }]
function fire(settings) {
  return predict({ round:'HEAT', x:500, y:85, speed:0, angle:0, mass:5, diameter:0.4,
    wind:0, exposure:1, airDensity:0, dragCoefficient:0.5, gravity:9.81, offset:20,
    targetMode:'Off', ...settings }, flat)
}

function near(quantity, actual, expected, tolerance = 1e-9) {
  const error = Math.abs(actual - expected)
  assert.ok(error <= tolerance,
    `${quantity} expected ${expected} ± ${tolerance}, got ${actual} (error ${error})`)
}

// Known components of a 60 m/s shot. The centre falls 24.8 m to first contact.
// At 120 Hz the maximum height error from linear interpolation is g/(8 × 120²).
const root3 = Math.sqrt(3)
for (const [angle, vx, vy] of [[30, 30*root3, 30], [120, -30, 30*root3]]) {
  test(`vacuum range and apex at ${angle}°`, () => {
    const { events, outcome } = fire({ speed:60, angle })
    const apex = events.find(e => e.type === 'apex')
    const g = 9.81
    const duration = (vy + Math.sqrt(vy**2 + 2*g*24.8)) / g
    assert.ok(apex)
    near('apex time (s)', apex.time, vy/g)
    near('apex x (m)', apex.x, 500 + vx*vy/g)
    near('apex height (m)', apex.y, 85 + vy**2/(2*g), 0.00009)
    assert.equal(outcome.result, 'Impact')
    near('flight time (s)', outcome.time, duration, 0.000003)
    near('signed range (m)', outcome.x - 500, vx*duration, 0.00015)
    near('centre at impact (m)', outcome.y, 60.2)
  })
}

test('free fall from rest for 2 s under Earth gravity', () => {
  const sample = fire({}).paths.primary[240]
  near('elapsed time (s)', sample.time, 2)
  near('drop (m)', 85 - sample.y, 19.62)
  near('vertical speed (m/s)', sample.vy, -19.62)
})

test('compatibility wind at 50 km/h and density 2 over 5 s', () => {
  // The continuous model in #659 gives a = 5/6 m/s² and x = a t²/2.
  const start = { x:0, y:200, vx:0, vy:0, density:2 }
  const { state } = createClock(start, { wind:50/3.6 })(5)
  near('wind speed change (m/s)', state.vx, 25/6)
  near('wind drift (m)', state.x, 125/12)
})

test('aerodynamic acceleration depends on signed air-relative velocity', () => {
  // With 50% exposure, the relative speeds are +10 and -10 m/s.
  // Drag force = ½ × 1.2 kg/m³ × 0.5 × π(0.2 m)² × (10 m/s)².
  for (const [wind, sign] of [[-10, -1], [30, 1]]) {
    const { paths } = fire({ speed:5, airDensity:1.2, exposure:0.5, wind })
    near(`wind ${wind} (m/s²)`, paths.primary[1].ax, sign * 0.24*Math.PI)
    near('vertical acceleration (m/s²)', paths.primary[1].ay, -9.81)
  }
})

test('flat rebound retains 75% of horizontal speed and 25% of vertical kinetic energy', () => {
  const { events } = fire({ speed:40, y:80.2, gravity:10, ricochet:true,
    maxAngle:45, maxBounces:1, restitution:0.5, friction:0.25 })
  const bounces = events.filter(e => e.type === 'bounce')
  assert.equal(bounces.length, 1)
  const [bounce] = bounces
  // A 20 m drop takes 2 s. The 20 m/s downward speed becomes 10 m/s upward.
  near('rebound time (s)', bounce.time, 2)
  near('horizontal speed (m/s)', bounce.vx, 30)
  near('vertical speed (m/s)', bounce.vy, 10)
  near('rebound rise (m)', events.find(e => e.type === 'apex')?.y - 60.2, 5)
})

// A 5 kg shot at (20,15) m/s has 1000 J normal and 562.5 J tangential energy.
// Momentum and restitution give (-4,8) m/s along x for the shot and free target.
// A fixed target sends the shot back at 12 m/s. Sliding retains 12 of 15 m/s.
for (const [targetMode, strength, expected] of [
  ['Movable', 100, { movement:480, rebound:40, threshold:100, damage:380 }],
  ['Anchored', 1000, { movement:0, rebound:360, threshold:640, damage:0 }],
]) {
  test(`oblique impact, ${targetMode} target with strength ${strength} J`, () => {
    const { events } = fire({ x:70, speed:25, angle:Math.atan(3/4)*180/Math.PI, gravity:0,
      friction:0.2, targetMode, targetMass:15, targetX:120, width:40, height:60,
      targetFriction:0.3, targetRestitution:0.6, strength })
    const hits = events.filter(e => e.type === 'target')
    assert.equal(hits.length, 1)
    const { incoming, ...parts } = hits[0].energy
    near('incoming (J)', incoming, 1562.5)
    for (const [key, value] of Object.entries({ ...expected, friction:202.5, slide:360 }))
      near(key + ' (J)', parts[key], value)
    near('energy balance (J)', Object.values(parts).reduce((a,b) => a+b, 0), incoming)
  })
}
