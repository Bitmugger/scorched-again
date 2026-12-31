import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from './browser-module.mjs'
import { launch } from '../lab/flight.mjs'
import { step } from '../lab/motion.mjs'

const Physics = await load('physics.js')
const Weapons = await load('weapons.js')
const field = { wind: 35, gravity: 9.8, canvasWidth: 1000, canvasHeight: 600, groundAt: () => 500 }
function fire(id, overrides = {}) {
  const points = []
  Physics.simulate({ ...field, x: 100, y: 500, angleDeg: 45, power: 70, options: Weapons.get(id),
    ...overrides, onStep(x,y,vx,vy,event) {
      points.push({ x,y,vx,vy,event })
      if (y >= (overrides.groundAt ?? field.groundAt)(x)) return false
    } })
  return points
}

test('Sabot and HEAT follow the shared engine at both display scales in crosswind', () => {
  for (const id of ['baby-missile','missile']) {
    const profile = Weapons.get(id)
    const path = fire(id)
    const doubled = fire(id, { canvasWidth:2000, canvasHeight:1200, x:200, y:1000, groundAt:()=>1000 })
    let body = { ...launch(70,45), x:100, y:100, density:profile.density }
    for (let i=0; i<120; i++) body = step(body, { gravity:9.8,wind:13.89 },1/120).state
    assert.ok(Math.abs(body.x-path[9].x) < 1e-8)
    assert.ok(Math.abs(body.y-(600-path[9].y)) < 1e-8)
    assert.equal(path.at(-1).event, 'ground')
    assert.ok(Math.abs(doubled.at(-1).x - 2*path.at(-1).x) < 1e-8)
  }
  assert.ok(fire('missile').at(-1).x > fire('baby-missile').at(-1).x)
})

test('aim solver uses the selected round, including legacy Lite Napalm', () => {
  for (const id of ['baby-missile','napalm-s']) {
    const options = Weapons.get(id)
    const { bestAngle, bestPower, bestDist } = Physics.findAimSolution({
      ...field, shooterX:100, shooterY:500, targetX:475, targetY:500, options })
    const path = fire(id, { angleDeg:bestAngle, power:bestPower })
    const chosen = path.find(p=>Math.hypot(p.x-475,p.y-500)<25) ?? path.at(-1)
    assert.equal(Math.hypot(chosen.x-475,chosen.y-500), bestDist)
    const unweighted = fire(id,{ options:{...options,density:1} })
    assert.notEqual(fire(id).at(-1).x,unweighted.at(-1).x)
  }
})

test('sweeps narrow ridges, reflects velocity at a bounce and wraps without reversing', () => {
  const ridge = x=>Math.round(x)===122 ? 450 : 500
  assert.equal(fire('missile',{groundAt:ridge}).at(-1).event,'ground')
  assert.ok(fire('missile',{groundAt:ridge}).at(-1).x < 124)
  assert.ok(fire('missile',{ x:990,shotWrap:'bounce' }).at(-1).vx < 0)
  assert.ok(fire('missile',{ x:990,shotWrap:'wrap' }).at(-1).vx > 0)
  assert.equal(fire('missile',{ x:990 }).at(-1).event,'outside')
})

test('MIRV stops exactly at the apex and launches all children there in calm air and wind', () => {
  for (const wind of [0, 35, -35]) for (const id of ['mirv-3-light','mirv-3-heavy','mirv-5-light','mirv-5-heavy']) {
    const options = Weapons.get(id)
    const apex = fire(id, { wind, stopAtApex:true }).at(-1)
    assert.equal(apex.event,'apex')
    assert.ok(Math.abs(apex.vy) < 1e-12)
    const contacts = []
    const children = Physics.splitAtApex({ ...field, wind, options, terrainGroundAt:field.groundAt,
      apexX:apex.x, apexY:apex.y, parentVx:apex.vx, parentVy:0, numProjectiles:options.warheads,
      onLand:(x,y,i)=>contacts.push(i) })
    assert.equal(children.length,options.warheads)
    assert.deepEqual(contacts,children.map(c=>c.idx))
    for (const { trail } of children) assert.deepEqual(trail[0],{ x:apex.x, y:apex.y })
    const centre = children[Math.floor(children.length/2)].trail
    const expected = fire(id, { wind }).at(-1)
    assert.ok(Math.abs(centre.at(-1).x-expected.x) < 0.03)
  }
})
