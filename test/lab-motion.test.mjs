import test from 'node:test'
import assert from 'node:assert/strict'
import { step } from '../lab/motion.mjs'

test('headless motion accepts external contact data and never mutates inputs', () => {
  const start = Object.freeze({ x: 0, y: 2, vx: 4, vy: 0 })
  const env = Object.freeze({ gravity: 10 })
  assert.equal(step(start, env, 1).state.y, -3)
  const { state, events } = step(start, env, 1, () => ({ fraction: 0.5, id: 'wall' }))
  assert.equal(state.x, 2)
  assert.equal(events[0].id, 'wall')
  assert.equal(events[0].incoming.vy, -5)
  assert.deepEqual(step(state, env, 1).events, [])
})
