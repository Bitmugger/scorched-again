import test from 'node:test'
import assert from 'node:assert/strict'
import { sampleSlope, terrain } from '../lab/terrain.mjs'

test('two-point slopes use actual span and ignore intermediate bumps', () => {
  const ground = [{x:0,y:0},{x:4,y:50},{x:8,y:2}]
  assert.equal(sampleSlope(ground,4,4).slope,0.25)
  ground[1].y = 0
  assert.equal(sampleSlope(ground,4,4).slope,0.25)
  for (const [name,expected] of [['Flat',0],['Uphill',0.3],['Downhill',-0.3]]) {
    for (const x of [0,500,1000]) assert.equal(sampleSlope(terrain(name),x,10).slope,expected)
  }
  assert.equal(sampleSlope([{x:0,y:0}],0,2),null)
  assert.throws(() => sampleSlope(ground,4,0))
  const rough = terrain('Rough',42)
  assert.notEqual(sampleSlope(rough,500,5).slope,sampleSlope(rough,500,30).slope)
})
