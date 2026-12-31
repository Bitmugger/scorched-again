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
