import test from 'node:test'
import assert from 'node:assert/strict'
import { impact } from '../lab/impact.mjs'

test('elastic exchange and external impulse at a fixed target', () => {
  const a = { mass: 2, vx: 5, vy: 0 }
  const b = { mass: 2, vx: 0, vy: 0 }
  const normal = { x: -1, y: 0 }
  const free = impact(a, b, normal, 1)
  assert.equal(free.a.state.vx, 0)
  assert.equal(free.b.state.vx, 5)
  assert.equal(free.a.before.kineticEnergy, free.b.after.kineticEnergy)
  const fixed = impact(a, { ...b, anchored: true }, normal, 0.5)
  assert.equal(fixed.b.state.vx, 0)
  assert.equal(fixed.a.after.kineticEnergy, 6.25)
  assert.equal(fixed.externalImpulse.x, -15)
  assert.equal(fixed.a.after.momentum.x, fixed.a.before.momentum.x + fixed.externalImpulse.x)
})
