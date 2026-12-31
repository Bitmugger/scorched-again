import test from 'node:test'
import assert from 'node:assert/strict'
import { rounds } from '../lab/rounds.mjs'
import { terrain } from '../lab/terrain.mjs'
import { predict, refire } from '../lab/trajectory.mjs'
import { readReport, reportForCopy } from '../lab/recorder.mjs'

const config = { ...rounds.Roller, round:'Roller', angle:36.079, speed:125, x:70, y:85,
  terrain:'Rolling', seed:659, offset:20, gravity:9.81, wind:0, airDensity:1.225,
  targetMode:'Anchored', targetX:500, targetMass:100, width:40, height:60,
  strength:20000, targetFriction:0.3, targetRestitution:0.2 }
const ground = terrain(config.terrain, config.seed)

function verifyRefire(shot, text) {
  const report = readReport(text, () => true)
  assert.deepEqual(report.ground, shot.ground)
  const fired = refire(report.config, report.ground, report.revisions)
  assert.deepEqual(fired.events, shot.events)
  assert.deepEqual(fired.outcome, shot.outcome)
  assert.deepEqual(fired.paths, shot.paths)
}

test('Quick Record keeps impact evidence at all levels and leaves History intact', () => {
  const shot = predict(config, ground)
  shot.observation = 'Why no damage?'
  const original = JSON.stringify(shot)
  const full = JSON.stringify(reportForCopy(shot, 'full'))
  const normal = JSON.stringify(reportForCopy(shot, 'normal'))
  const compact = JSON.stringify(reportForCopy(shot, 'compact'))
  assert.equal(full, original)
  assert.equal(JSON.stringify(shot), original)
  assert.ok(compact.length < normal.length && normal.length < full.length / 10)
  assert.deepEqual(JSON.parse(normal).ground, ground)
  assert.equal(JSON.parse(normal).paths, undefined)
  assert.equal(JSON.parse(compact).ground, undefined)
  assert.equal(JSON.parse(compact).paths, undefined)
  for (const text of [full, normal, compact]) {
    const copy = JSON.parse(text)
    assert.equal(copy.observation, shot.observation)
    assert.equal(copy.id, shot.id)
    assert.deepEqual(copy.config, config)
    const hit = copy.events.find(e => e.type === 'target')
    assert.equal(hit.energy.damage, 0)
    assert.ok(Math.abs(hit.energy.threshold - 8271.756) < 0.001)
    verifyRefire(shot, text)
  }
})

test('Compact preserves custom terrain and changes before and after a MIRV split', () => {
  const settings = { ...config, ...rounds.MIRV, round:'MIRV', targetMode:'Off' }
  const custom = terrain('Flat')
  const shot = predict(settings, custom)
  const moved = { ...settings, seed:42, targetMode:'Movable', targetFriction:0.7 }
  const changed = predict(moved, terrain('Rolling',42), shot, 1)
  const time = changed.events.find(e => e.type === 'split').time + 1
  const final = predict({ ...moved, targetX:530 }, terrain('Rolling',42), changed, time)
  const compact = reportForCopy(final, 'compact')
  assert.deepEqual(compact.ground, custom)
  assert.equal(compact.revisions[0].ground, undefined)
  assert.equal(compact.revisions[1].changes.targetX, 530)
  assert.equal(compact.revisions[1].changes.targetFriction, 0.7)
  for (const detail of ['compact','normal','full'])
    verifyRefire(final, JSON.stringify(reportForCopy(final, detail)))
})

test('Existing full reports can restore a target edit from its geometry', () => {
  const initial = predict({ ...config, targetMode:'Off' }, ground)
  const shot = predict(config, ground, initial, 1)
  const legacy = JSON.stringify(shot, (key, value) => key === 'changes' ? undefined : value)
  verifyRefire(shot, legacy)
})

test('Fire from JSON rejects incomplete reports and invalid edits before firing', () => {
  const shot = predict(config, ground)
  const compact = reportForCopy(shot, 'compact')
  const read = data => readReport(JSON.stringify(data), c => c.strength > 0)
  assert.throws(() => read({ ...shot, paths:undefined }))
  assert.throws(() => read({ ...compact, detail:'unknown' }))
  assert.throws(() => read({ ...compact, detail:'normal' }))
  assert.throws(() => read({ ...compact, ground:[] }))
  assert.throws(() => read({ ...compact, config:{ ...config, terrain:'Unknown' } }))
  for (const edit of [{ time:1, changes:{ speed:125 } }, { time:1, changes:{ strength:-5 } },
      { time:-1, changes:{} }, { time:1, changes:{}, ground:[] }])
    assert.throws(() => read({ ...compact, revisions:[edit] }))
})
