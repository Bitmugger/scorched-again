import test from 'node:test'
import assert from 'node:assert/strict'
import { launch, acceleration } from '../lab/flight.mjs'

test('launch scaling and signed wind acceleration', () => {
  assert.equal(launch(100, 0).vx, 90)
  assert.equal(launch(50, 90, 2).vy, 90)
  const drift = (wind, density) => acceleration({ density }, { wind }).ax
  assert.equal(drift(10, 2), 0.6)
  assert.equal(drift(-10, 1), -1.2)
  assert.equal(drift(0), 0)
  for (const bad of [0, -1, Infinity, NaN]) assert.throws(() => drift(10, bad))
})

import { createClock } from '../lab/motion.mjs'

test('drag uses air-relative speed and only deploys the canopy on descent', () => {
  const body = { x: 0, y: 1000, vx: 0, vy: 0, mass: 10, aerodynamic: true }
  const env = { gravity: 10, airDensity: 1, wind: 5 }
  for (const mass of [1, 100]) {
    const fall = createClock({ ...body, mass }, env)(1).state
    assert.ok(Math.abs(fall.vy + 10) < 1e-9)
    assert.equal(fall.vx, 0)
  }
  const parachute = { area: 8, dragCoefficient: 1 }
  for (const vy of [0, 1, -1])
    assert.equal(acceleration({ ...body, parachute, vy }, env).chuteOpen, vy < 0)
  const fall = createClock({ ...body, parachute }, env)(10).state
  assert.ok(Math.abs(fall.vy + 5) < 0.001)
  assert.ok(Math.abs(fall.vx - 5) < 0.001)
})
