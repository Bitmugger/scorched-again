import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from './browser-module.mjs'
import { launch, diggerPath } from '../lab/flight.mjs'
import { step } from '../lab/motion.mjs'
import { battlefieldRound } from '../lab/rounds.mjs'
import { predict } from '../lab/trajectory.mjs'
import { frameAt } from '../lab/playback.mjs'
import { reportForCopy } from '../lab/recorder.mjs'
import { burrowEffect, diggerEffect, endTime } from '../lab/explosions.mjs'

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

test('all three Rollers project steep hits, reverse, leave crests and cliffs, and settle in valleys', async () => {
  const { createRoller } = await import('../battle-roller.mjs')
  const { terrain, elevation } = await import('../lab/terrain.mjs')
  for (const id of ['roller-s','roller-m','roller-l']) {
    const weapon = Weapons.get(id)
    function rollOn(name, x, vx, vy) {
      const vertices = terrain(name)
      const groundAt = x => 600 - elevation(vertices,x)
      return createRoller({ ...field, wind:0, weapon, groundAt, impact:{x, y:groundAt(x), vx, vy} })
    }
    assert.ok(rollOn('Downhill',250,0,-60)().vx > 10)
    const ramp = rollOn('Valley Jump', 470, 55, 0)
    let energy = Infinity
    let point
    for (let i=0; i<360; i++) {
      point = ramp()
      const next = (point.vx**2 + point.vy**2)/2 + field.gravity*(field.canvasHeight-point.y)
      assert.ok(next <= energy + 1e-6, id+' gained energy on the ramp')
      energy = next
      if (point.airborne) break
    }
    assert.ok(point.airborne && point.vy > 0)
    for (const vx of [-0.1, 0, 0.1]) {
      const next = rollOn('Flat', 300, vx, -60)
      let p
      for (let i = 0; i < 600; i++) {
        p = next()
        if (p.stopped) break
      }
      assert.ok(p.stopped)
      const distance = (p.x - 300) * (Math.sign(vx) || 1)
      assert.ok(distance > 1 && distance < 3)
    }
    assert.ok(rollOn('Flat', 300, 20, -60)().vx > 10)
    const gentle = createRoller({ ...field, wind:0, weapon, groundAt:x => 500 - 0.01*x,
      impact:{x:300, y:497, vx:0.1, vy:-60} })
    assert.ok(gentle().vx > 1.7)
    const atRest = rollOn('Flat',300,0,0)
    for (let i=0; i<59; i++) assert.equal(atRest().stopped,false)
    assert.equal(atRest().stopped,true)
    for (const [name,x,vx,vy] of [['Uphill',300,20,-5],['Valley',300,40,-40],
        ['Cliff',490,30,0],['Crest',390,75,-2]]) {
      const next = rollOn(name,x,vx,vy)
      let airborne=false, reversed=false, point
      for (let i=0; i<36000; i++) {
        point = next()
        if (point.airborne) airborne=true
        if (point.vx<0) reversed=true
        if (point.stopped) break
      }
      assert.ok(point.stopped, id+' on '+name)
      if (name==='Uphill') assert.ok(reversed && point.x <= 2)
      if (name==='Valley') assert.ok(Math.abs(point.x-500)<3)
      if (name==='Crest'||name==='Cliff') assert.ok(airborne && !point.airborne)
    }
  }
})

test('Tracer follows HEAT tuning without inheriting its damage', () => {
  try {
    for (const speed of [1, 1.25]) {
      Weapons.tuneWeapon('missile', { speed, density:1.7, damage:88 })
      Weapons.tuneWeapon('tracer', { speed:2, damage:55 })
      for (const wind of [-35, 0, 35]) {
        assert.deepEqual(fire('tracer', { wind }), fire('missile', { wind }))
      }
      assert.equal(Weapons.get('tracer').damage, 0)
      assert.equal(Weapons.get('tracer').radius, 0)
      assert.equal(Weapons.weaponSettings('tracer').speed, speed)
    }
  } finally {
    Weapons.tuneWeapon('missile', null)
  }
})

test('nuclear rounds retain their blast settings and reach swept terrain contacts', () => {
  for (const [id, damage, radius] of [['nuke-sm',90,55], ['nuke',180,110], ['nuke-xl',400,220]]) {
    const w = Weapons.get(id)
    assert.equal(w.damage, damage)
    assert.equal(w.radius, radius)
    assert.ok(w.mushroom)
    assert.equal(fire(id).at(-1).event, 'ground')
  }
})

test('Gopher Holes follow the impact direction with fixed travel and no direct damage', () => {
  for (const [i,length] of [175,210,250].entries()) {
    const speed = [0.25,0.20,0.15][i]
    const id = 'gopher-' + (i+1)
    const weapon = Weapons.get(id)
    assert.equal(weapon.damage,0)
    for (const angleDeg of [20,70,110,160]) {
      const hit = fire(id,{x:500,wind:0,power:50,angleDeg}).at(-1)
      assert.equal(hit.event,'ground')
      const effect = burrowEffect(weapon,hit)
      assert.equal(effect.family,'burrow')
      assert.equal(weapon.flight.burrowSpeed,speed)
      assert.equal(battlefieldRound(weapon).bend,[15,15,25][i])
      assert.equal(effect.path[0].radius*2,25)
      assert.equal(effect.path.at(-1).radius*2,[3,9,17][i])
      assert.equal(effect.duration,length / (Math.hypot(hit.vx,hit.vy)*speed))
      const faster = burrowEffect({...weapon,flight:{...weapon.flight,burrowSpeed:2*speed}},hit,2)
      assert.equal(faster.duration,effect.duration/4)
      assert.equal(faster.dx,effect.dx)
      assert.equal(faster.dy,effect.dy)
      const straight = burrowEffect({...weapon,flight:{...weapon.flight,bend:100}},hit)
      assert.ok(Math.abs(Math.hypot(straight.dx,straight.dy)-length)<1e-8)
      assert.ok(Math.abs(effect.dx) > Math.abs(straight.dx))
      assert.ok(effect.dy < straight.dy)
      assert.ok(Math.abs(effect.path.at(-1).y-effect.path.at(-2).y)<0.2)
      assert.ok(effect.dy>0 && effect.dx*hit.vx>0)
      assert.ok(Math.abs(straight.dx*hit.vy+straight.dy*hit.vx)<1e-8)
    }
  }
})

test('Battlefield presets preserve MIRV branches through range edits and compact recording', () => {
  const ground = [{x:0,y:60},{x:1000,y:60}]
  for (const w of Weapons.flightWeapons().filter(w => w.warheads)) {
    const config = { ...battlefieldRound(w), round:w.name, angle:45, speed:55, x:70, y:85,
      gravity:9.81, wind:0, offset:20, targetMode:'Off' }
    const shot = predict(config,ground)
    const revised = predict(config,ground,shot,5)
    const view = frameAt(revised,60)
    assert.equal(view.branches.length,w.warheads-1)
    assert.equal(view.trail.at(-1).x,shot.paths['child'+Math.floor(w.warheads/2)].at(-1).x)
    assert.equal(reportForCopy(revised,'compact').config.weapon.id,w.id)
  }
})

test('migrated batches use new profiles and only remaining munitions have a marker', () => {
  const ids = ['baby-missile','missile','mirv-3-light','mirv-3-heavy','mirv-5-light','mirv-5-heavy','roller-s','roller-m','roller-l',
    'nuke-sm','nuke','nuke-xl','tracer','digger-1','digger-2','digger-3','gopher-1','gopher-2','gopher-3']
  const choices = [...Weapons.shopList(), { id:'baby-missile', ...Weapons.get('baby-missile') }]
  assert.deepEqual(choices.filter(w=>w.flight).map(w=>w.id).sort(),ids.sort())
  for (const w of choices) {
    assert.equal(!!Weapons.weaponSettings(w.id),!!w.flight)
    assert.equal(w.name.endsWith(' *'),!w.utility && !w.flight,w.id)
    assert.equal(Weapons.get(w.id).name,w.name)
  }
})

test('tuning affects the next launch, leaves other rounds and active shots intact and resets per weapon', () => {
  const id = 'baby-missile'
  const before = Weapons.weaponSettings(id)
  const other = Weapons.weaponSettings('missile')
  const range = fire(id).at(-1).x
  try {
    Weapons.tuneWeapon(id,{ speed:1.2, damage:43, radius:40, colour:'#ff0022', density:0, kick:30 })
    const shot = Weapons.get(id)
    assert.ok(fire(id).at(-1).x > range)
    assert.equal(shot.damage,43)
    assert.equal(shot.radius,40)
    assert.equal(shot.flight.colour,'#ff0022')
    assert.equal(shot.density,before.density)
    assert.equal(shot.flight.kick,undefined)
    Weapons.tuneWeapon(id,{ speed:0.75, damage:21 })
    assert.ok(fire(id).at(-1).x < range)
    assert.equal(shot.flight.speed,1.2)
    assert.equal(shot.damage,43)
    assert.deepEqual(Weapons.weaponSettings('missile'),other)
  } finally {
    Weapons.tuneWeapon(id,null)
  }
  assert.deepEqual(Weapons.weaponSettings(id),before)
  assert.equal(fire(id).at(-1).x,range)
})

test('Diggers stop at the selected distance, terrain exit, edge or floor', () => {
  const hit = {x:500,y:60,vx:-30,vy:-40}
  const flat = () => 60
  assert.deepEqual(diggerPath(hit,25,flat), {dx:-15,dy:-20,length:25,duration:0.5})
  assert.equal(diggerPath(hit,50,x=>x>495?60:0).length,9)
  assert.equal(diggerPath(hit,100,flat).length,75)
  assert.equal(diggerPath({...hit,x:6},50,flat).length,10)
  for (const [i,distance] of [10,20,30].entries()) {
    const id = 'digger-'+(i+1)
    assert.equal(Weapons.weaponSettings(id).digDistance,distance)
    try {
      for (const d of [distance,42,0]) {
        Weapons.tuneWeapon(id,{digDistance:d})
        const w = Weapons.flightWeapons().find(w=>w.id===id)
        const config = { ...battlefieldRound(w), round:w.name, angle:45, speed:55, x:70, y:85,
          gravity:9.81, wind:0, offset:20, targetMode:'Off' }
        const shot = predict(config,[{x:0,y:60},{x:1000,y:60}])
        assert.equal(reportForCopy(shot,'compact').config.weapon.digDistance,d)
        assert.equal(shot.paths.primary.at(-1).penetrationDepth ?? 0,d)
      }
    } finally { Weapons.tuneWeapon(id,null) }
  }
})

test('Digger blasts share the lab profile and keep their individual radii', () => {
  for (const id of ['digger-1','digger-2','digger-3']) {
    const weapon = Weapons.get(id)
    const effect = diggerEffect(weapon)
    assert.equal(effect.radius,weapon.radius)
    assert.equal(effect.colour,'#714b57')
    assert.equal(effect.smoke,50)
    assert.equal(effect.shockwave,30)
    assert.equal(effect.duration,2)
    assert.equal(endTime(effect),6)
  }
})
