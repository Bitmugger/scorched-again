import test from 'node:test'
import assert from 'node:assert/strict'
import { impact } from '../lab/impact.mjs'
import { strike } from '../lab/target.mjs'

test('normal absorption pays strength once and grazing energy is accounted separately', () => {
  const target = { x:100, mass:10, vx:0,vy:0, strength:100 }
  const settings = { targetRestitution:0, gravity:10, targetFriction:0.3, friction:0.5 }
  const hit = { incoming:{ mass:10,vx:10,vy:10 }, normal:{x:-1,y:0} }
  const { energy } = strike(target,hit,settings)
  assert.deepEqual(energy, { incoming:1000,movement:125,rebound:125,slide:125,
    friction:375,threshold:100,damage:150 })
  hit.incoming.vx = 1
  assert.equal(strike(target,hit,settings).energy.damage,0)
})

test('elastic exchange and external impulse at a fixed target', () => {
  const a = { mass: 2, vx: 5, vy: 0 }
  const b = { mass: 2, vx: 0, vy: 0 }
  const normal = { x: -1, y: 0 }
  const free = impact(a, b, normal, 1)
  assert.equal(free.a.state.vx, 0)
  assert.equal(free.b.state.vx, 5)
  assert.equal(free.a.before.kineticEnergy, free.b.after.kineticEnergy)
  const fixed = impact(a, { ...b, anchored: true }, normal, 0.5)
  assert.equal(fixed.b.state.vx, 0)
  assert.equal(fixed.a.after.kineticEnergy, 6.25)
  assert.equal(fixed.externalImpulse.x, -15)
  assert.equal(fixed.a.after.momentum.x, fixed.a.before.momentum.x + fixed.externalImpulse.x)
})
