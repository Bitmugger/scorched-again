import test from 'node:test'
import assert from 'node:assert/strict'
import { predict, sampleAt, launchState, edgesOf, conditions } from '../lab/trajectory.mjs'
import { rounds, testFlight } from '../lab/rounds.mjs'
import { terrain } from '../lab/terrain.mjs'
import { playback } from '../lab/playback.mjs'
import { solve } from '../lab/solutions.mjs'

test('both arcs hit with calm air and opposing wind from the other side', async () => {
  for (const x of [70,930]) {
    const settings = { ...config, x, targetMode:'Anchored', targetX:500, targetMass:100,
      targetRestitution:0.2, targetFriction:0.3, width:40, height:60, wind:x===70 ? 0 : 10 }
    const { solutions } = await solve(settings,flat)
    assert.equal(solutions.length,2)
    for (const {angle,speed,time} of solutions) {
      const shot = predict({ ...settings,angle,speed }, flat)
      assert.equal(shot.events.find(e=>e.type==='contact').id,'target')
      assert.equal(shot.outcome.time,time)
    }
  }
})

test('playback rates cross the same events once and finish on the recorded tick', () => {
  const shot = predict({ ...config, ...rounds.MIRV, round:'MIRV' }, flat)
  for (const rate of [1,2,4,8]) {
    const tick = playback(shot)
    let result
    const events = []
    do {
      result = tick(rate / 30)
      events.push(...result.events)
    } while (!result.done)
    assert.deepEqual(events,shot.events)
    assert.equal(result.frame.time,shot.outcome.time)
    assert.equal(result.frame.trail.at(-1).x,shot.outcome.x)
    assert.equal(result.frame.trail.at(-1).energy,shot.paths.child1.at(-1).energy)
  }
})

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
