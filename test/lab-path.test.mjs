import test from 'node:test'
import assert from 'node:assert/strict'
import { predict, sampleAt, launchState, edgesOf, conditions } from '../lab/trajectory.mjs'
import { rounds, testFlight } from '../lab/rounds.mjs'
import { terrain } from '../lab/terrain.mjs'

const flat = terrain('Flat')
const config = { x:70, y:85, targetMode:'Off', gravity:9.81, airDensity:1.225, wind:0,
  offset:20, resistance:1000, ...rounds.Sabot, round:'Sabot' }

test('recorded ticks agree with live flight and a range change preserves the past', () => {
  const path = predict(config, flat)
  const live = testFlight(launchState(config), conditions(config), flat, edgesOf(flat), null)
  assert.equal(sampleAt(path.paths.primary,1).x, live(1).state.x)
  assert.equal(path.outcome.time, live(60).state.time)
  assert.deepEqual(path.events.map(e=>e.type), ['apex','contact','stop','end'])
  const changed = predict(config, terrain('Wall'), path, 1)
  assert.equal(changed.paths.primary[120],path.paths.primary[120])
  assert.ok(changed.outcome.x < path.outcome.x)
  assert.ok(changed.paths.primary.length <= 7201)
})
