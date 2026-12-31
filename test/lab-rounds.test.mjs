import test from 'node:test'
import assert from 'node:assert/strict'
import { rounds, testFlight } from '../lab/rounds.mjs'
import { terrain } from '../lab/terrain.mjs'
import { launch } from '../lab/flight.mjs'

function fire(round) {
  const preset = rounds[round]
  const radius = preset.diameter/2
  const initial = { x: 70, y: 85, ...preset, round, offset: 20, radius,
    ...launch(100, preset.angle, preset.speed/90), aerodynamic: true, area: Math.PI*radius**2 }
  const ground = terrain('Rolling',659)
  const edges = ground.slice(1).map((b,i) => ({ a: ground[i], b, id: i }))
  return testFlight(initial, { gravity: 9.81, surface: { resistance: 1000 } }, ground, edges)
}

test('MIRV splits once at the apex and all three children land independently', () => {
  const { splitPoint, branches, events, state } = fire('MIRV')(20)
  assert.equal(splitPoint.vy, 0)
  for (const branch of branches) assert.deepEqual(branch[0], splitPoint)
  assert.deepEqual(events.map(e => e.child).sort(), [0,1,2])
  assert.ok(branches[0].at(-1).x < state.x && branches[1].at(-1).x > state.x)
  const replay = fire('MIRV')
  replay(5)
  assert.deepEqual(replay(15).state, state)
})

test('contact previews continue past impact while direct rounds stop', () => {
  for (const name of ['Sabot','HEAT','Roller','Ground Hog']) {
    const { state, events } = fire(name)(30)
    assert.ok(state.stopped)
    assert.equal(events.length,1)
    if (name === 'Ground Hog') assert.ok(state.penetrationDepth > 0)
    else if (name === 'Roller') assert.ok(state.time > state.landed)
    else assert.equal(state.time,events[0].incoming.time)
  }
})
