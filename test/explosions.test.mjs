import test from 'node:test'
import assert from 'node:assert/strict'
import { endTime, impacts, preset } from '../lab/explosions.mjs'

test('nuclear air-bursts remain above ground and have no crater smoke tail', () => {
  const air = preset('airburst')
  assert.equal(impacts(air)[0].y, -air.altitude)
  assert.equal(endTime(air), air.duration)
  const ground = preset('mushroom')
  assert.equal(impacts(ground)[0].y, 0)
  ground.lifetime = 3
  assert.equal(endTime(ground), ground.duration + 3)
  ground.smoking = false
  assert.equal(endTime(ground), ground.duration)
})

test('cluster impacts are staggered and scale with the individual blast radius', () => {
  const s = preset('cluster')
  const hits = impacts(s)
  assert.equal(hits.length, 5)
  assert.ok(hits.every((hit,i) => hit.delay < s.duration && (!i || hit.delay > hits[i-1].delay)))
  s.radius *= 2
  assert.equal(impacts(s)[1].x, hits[1].x * 2)
})
