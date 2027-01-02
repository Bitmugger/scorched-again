import test from 'node:test'
import assert from 'node:assert/strict'
import { rebound, testFlight, rounds, burrow } from '../lab/rounds.mjs'
import { terrain, elevation } from '../lab/terrain.mjs'
import { edgesOf, predict } from '../lab/trajectory.mjs'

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

const roller = { ...body, round:'Roller', ricochet:false, rolling:0.09, vx:0, x:500,y:211 }
test('vertical impacts mirror on hills and stop on flat ground', () => {
  const left = fire(roller,terrain('Uphill'),0.1).state
  const right = fire(roller,terrain('Downhill'),0.1).state
  assert.ok(left.vx < 0 && Math.abs(left.vx + right.vx) < 1e-8)
  assert.equal(fire({...roller,y:61},terrain('Flat')).state.rollingSpeed,0)
  const uphill = {...roller,vx:18,vy:0}
  assert.ok(fire(uphill,terrain('Uphill'),1).state.vx > 0)
  assert.ok(fire(uphill,terrain('Uphill'),6).state.vx < 0)
})

test('a Roller leaves a cliff, crosses a crest and settles only after sustained rest', () => {
  const cliff = fire({...roller, time:0, x:490, y:310.2, landed:0, rest:0, rollingSpeed:30,
    vx:30,vy:0},terrain('Cliff'),1)
  assert.equal(cliff.state.landed,undefined)
  assert.ok(cliff.state.y > 300 && cliff.state.vy < 0)
  const shot = predict({ ...rounds.Roller, round:'Roller', x:70, y:348, speed:55,
    targetMode:'Off', offset:20, wind:0, gravity:9.81, airDensity:1.225 },terrain('Peaks'))
  const types = shot.events.map(e=>e.type)
  assert.equal(types.filter(t=>t==='contact').length,2)
  assert.ok(types.includes('takeoff') && types.includes('reversal') && types.includes('rest'))
  assert.ok(shot.paths.primary.at(-1).rest >= 0.5)
})

test('paired valley profiles isolate a jump on the default Roller shot', () => {
  const smooth = terrain('Deep Valley')
  const ramp = terrain('Valley Jump')
  assert.equal(elevation(smooth,500),60)
  assert.equal(elevation(ramp,500),72)
  for (const p of smooth) {
    if (p.x <= 475 || p.x >= 520) assert.equal(elevation(ramp,p.x),p.y)
  }
  const config = { ...rounds.Roller, round:'Roller', x:70, y:elevation(smooth,70)+3,
    targetMode:'Off', offset:20, wind:0, gravity:9.81, airDensity:1.225 }
  const control = predict(config,smooth)
  const jump = predict(config,ramp)
  for (const shot of [control, jump, predict({...config,speed:36},ramp), predict({...config,speed:36},smooth)]) {
    let previous = Infinity
    for (const p of shot.paths.primary) {
      if (p.x < 475 || p.x > 501 || p.vx <= 0) continue
      const energy = config.mass * ((p.vx**2+p.vy**2)/2 + config.gravity*p.y)
      assert.ok(energy <= previous + 1e-6, `Roller gained ${energy-previous} J at ${p.x} m`)
      previous = energy
    }
    assert.ok(Number.isFinite(previous))
  }
  assert.ok(!control.events.some(e => e.type==='takeoff'))
  const launch = jump.events.find(e => e.type==='takeoff')
  assert.ok(launch.vy > 0 && Math.abs(launch.x-500)<1)
  // With the climb fully charged, the default shot lands on the far slope.
  assert.ok(jump.events.some(e => e.type==='contact' && e.time>launch.time && e.x>500 && e.x<520))
})

test('penetration spends energy per metre and clips at the exit, cap or floor', () => {
  const dig = (vx,vy=0,opts={}) => burrow({...body,x:100,y:40,radius:0,time:0,
    vx,vy,penetration:2,penetrationDepth:0,...opts},{surface:{resistance:1000}},10,terrain('Flat'))
  assert.equal(dig(30).penetrationDepth,9)
  assert.equal(dig(60).penetrationDepth,36)
  assert.equal(dig(60).vx,0)
  assert.equal(dig(150).penetrationDepth,100)
  assert.equal(dig(0,-100).y,0)
  assert.equal(dig(60,0,{penetration:0}).penetrationDepth,0)
  const exit = dig(0,60)
  assert.equal(exit.y,60)
  assert.equal(exit.penetrationWork + 5*exit.vy**2,18000)
})

test('airburst crosses relative height once, respects nearer targets and leaves low shots alone', () => {
  const settings = { ...rounds.Sabot, round:'Sabot', angle:25, speed:80, airburst:10,
    targetMode:'Off', x:70, y:85, gravity:9.81, wind:0, offset:20, airDensity:1.225 }
  for (const name of ['Flat','Uphill']) {
    const shot = predict(settings,terrain(name))
    const bursts = shot.events.filter(e=>e.type==='airburst')
    assert.equal(bursts.length,1)
    assert.ok(Math.abs(bursts[0].clearance-10)<1e-7)
    assert.equal(shot.outcome.time,bursts[0].time)
  }
  const low = predict({...settings, y:63, angle:0},terrain('Flat'))
  assert.equal(low.outcome.result,'Impact')
  const blocked = predict({...settings, targetMode:'Anchored', targetX:120,
    width:20,height:100,targetMass:50,strength:1,targetRestitution:0,targetFriction:0},terrain('Flat'))
  assert.ok(blocked.events.some(e=>e.type==='target'))
  assert.ok(!blocked.events.some(e=>e.type==='airburst'))
})
