import test from 'node:test'
import assert from 'node:assert/strict'
import { rebound, testFlight } from '../lab/rounds.mjs'
import { terrain } from '../lab/terrain.mjs'
import { edgesOf } from '../lab/trajectory.mjs'

const env = { gravity:9.81 }
const body = { x:100,y:62,vx:10,vy:-10,mass:10,radius:0.2,offset:20,friction:0.2,
  ricochet:true,restitution:0.5,maxAngle:45,maxBounces:2 }
const floor = { id:0,normal:{x:0,y:1},tangent:{x:1,y:0} }
function fire(state, ground, seconds = 60) {
  return testFlight(state,env,ground,edgesOf(ground),null)(seconds)
}

test('shallow ricochets retain normal speed by restitution and respect limits', () => {
  const bounce = rebound(body,floor)
  assert.deepEqual([bounce.vx,bounce.vy],[8,5])
  for (const change of [{maxAngle:44},{maxBounces:0},{ricochet:false}])
    assert.equal(rebound({...body,...change},floor),undefined)
  const shot = fire({...body,maxAngle:60},terrain('Flat'))
  assert.equal(shot.state.bounces,2)
  assert.equal(shot.events.length,3)
})
