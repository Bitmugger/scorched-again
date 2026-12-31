import test from 'node:test'
import assert from 'node:assert/strict'
import { createSweep } from '../lab/contact.mjs'
import { step } from '../lab/motion.mjs'

test('first contact wins even across a narrow ridge and a target in one tick', () => {
  const tank = { id: 'tank', x: 8, y: 0, radius: 1 }
  const ridge = { id: 'ridge', a: { x: 3, y: -1 }, b: { x: 3, y: 1 } }
  const shot = { x: 0, y: 0, vx: 100, vy: 0, radius: 0.5 }
  const fire = (y, obstacles) => step({ ...shot, y }, { gravity: 0 }, 0.1, createSweep(obstacles))
  const { events, state } = fire(0, [tank, ridge])
  assert.equal(events.length, 1)
  assert.equal(events[0].id, 'ridge')
  assert.equal(events[0].incoming.vx, 100)
  assert.equal(events[0].normal.x, -1)
  assert.equal(state.x, 2.5)
  assert.equal(fire(0, [tank]).state.x, 6.5)
  assert.equal(fire(1.5, [tank]).events[0].normal.y, 1)
  assert.equal(fire(1.51, [tank, ridge]).events.length, 0)
})
