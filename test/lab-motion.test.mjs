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

import { createClock } from '../lab/motion.mjs'

test('fall and arc reach identical contacts across playback rates', () => {
  for (const vy of [0, 12]) {
    const replay = (fps, speed) => {
      const advance = createClock({ x: 0, y: 10, vx: vy, vy }, {},
        (a, b) => b.y <= 0 ? { fraction: a.y / (a.y - b.y) } : null)
      for (let i = 0; i < fps * 5; i++) {
        const result = advance(1 / fps, speed)
        if (result.events.length) return result
      }
      assert.fail('no contact')
    }
    const reference = replay(60, 1)
    const time = (vy + Math.sqrt(vy ** 2 + 196.2)) / 9.81
    assert.ok(Math.abs(reference.state.time - time) < 0.00001)
    for (const fps of [30, 60, 120]) {
      for (const speed of [1, 3]) assert.deepEqual(replay(fps, speed), reference)
    }
  }
})
