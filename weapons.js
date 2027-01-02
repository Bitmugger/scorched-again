// Scorched Again — weapon registry

// Battlefield presets for the shared Proving Ground smoke renderer.
const ROLLER_SMOKE = Object.freeze({
  enabled: true, colour: '#ffffff', coreLength: 0,
  density: 0.28, persistence: 0.6, dissipation: 1, drift: 1,
});
// Quick Record PG-022817159a9b — smoke only.
const GOPHER_SMOKE = Object.freeze({
  enabled: true, colour: '#db2424', coreColour: '#57332e', coreLength: 0,
  density: 0.6, persistence: 3, dissipation: 1, drift: 1,
});
// Quick Record PG-da8a155c5683
const MIRV_SMOKE = Object.freeze({
  enabled: true, colour: '#1e1a1a', coreColour: '#ff3218', coreLength: 25,
  density: 0.6, persistence: 1.5, dissipation: 1, drift: 1,
});

// ─────────────────────────────────────────────────────────────────────────────
// SINGLE SOURCE OF TRUTH — all weapon and equipment attributes live here.
//
// Fields used by game logic, UI, shop, help, and AI:
//   name        : display name shown everywhere
//   subcategory : display grouping label used by shop and help (e.g. 'Area Blast')
//   desc        : one-line effect description for shop/help Effect column
//   cost        : shop price in dollars (0 = free/unlimited)
//   unlimited   : true → no inventory limit (Baby Missile, Self-Destruct)
//   category    : broad tag for internal use ('weapons'|'terrain'|'defence'|'movement'|'fire-control')
//   utility     : true → goes to Equipment tab, not fired; handled by openEquipmentOverlay
//   radius      : blast radius in metres for migrated munitions
//   damage      : HP damage at ground zero (falls off with distance)
//   density     : wind resistance multiplier; physics divides wind force by this (default 1.0)
//   warheads    : for MIRV — number of sub-projectiles
//   napalm/napalmVolume/napalmDmgPerPx/napalmRadiusMPerPx : liquid fire mechanics
//   fill        : for Dirt Bomb — raises terrain instead of carving
//   mudFlow/mudVolume : for Mud Bomb — liquid terrain deposit
//   digger      : terrain carve only; dud on tank hit
//   gopher/flight.depth : underground travel on the reference range, no detonation
//   dirtyDan/dirtBombCount/dirtBombRadius : explosion + dirt bomb ejecta
//   roller      : follows the terrain after impact using flight.friction and flight.rolling
//   bounce      : bounces off terrain rather than detonating on impact
//   betty/bettyP : bouncing betty — bettyP is per-bounce continuation probability
//   sweep/sweepRadius : mine sweeper — no terrain damage
//   mineField/mineCount/mineType/mineDamage/mineRadius/mineLifespan : mine field
//   mushroom    : displays mushroom cloud on detonation
//   chute/chuteAlways/chuteOnLethal/chuteThreshold/chuteReduction : parachute variants
//   shieldStrength : for shields — initial strength (0–100 percentage scale)
//   oneHitWonder   : absorbs one hit completely, then gone
//   alienShield    : teleports tank away from incoming fire
//   alienTriggerRadius/alienTriggerAngle : trigger zone in metres/degrees
//   alienTeleportMin/alienTeleportMax    : teleport distance range in metres
//   alienStrengthCost : shield strength deducted per teleport
//   recharge    : for battery — shield strength restored
//   repairHp    : for repair kits — tank HP restored directly
//   moves       : for fuel cans — movement allowance in pixels
//   fsc/fscNoise/fscTries : firing solution computer
//   selfDestruct : destroys own tank, no enemy score
//   ejecta      : visual ejecta config { count, maxHeightM, dustFraction }
//   launchSound : optional sound played on fire (default: 'fire')
//   hitSound    : optional sound played on impact/detonation (default: 'explosion')
// ─────────────────────────────────────────────────────────────────────────────

function mirvFlight(mass) {
  return { mass, speed: 1, kick: 18, warheadColour: '#ff8844' };
}

const REGISTRY = {
    'baby-missile': {
      name: 'Sabot Tank Round', subcategory: 'Direct Fire', desc: 'Standard kinetic tank round (unlimited supply)',
      cost: 0, unlimited: true, category: 'weapons',
      density: 2.0, flight: { mass: 8, speed: 1 },
      radius: 18, damage: 25,
      ejecta: { count: 28, maxHeightM: 120, dustFraction: 0.6 }
    },
    'missile': {
      name: 'HEAT Tank Round', subcategory: 'Direct Fire', desc: 'High Explosive Anti Tank round',
      cost: 10, category: 'weapons',
      density: 1.0, flight: { mass: 12, speed: 1 },
      radius: 28, damage: 50
    },
    'nuke-sm': {
      name: 'Lite Nuke', subcategory: 'Area Blast', desc: 'Small Nuclear warhead',
      cost: 60, category: 'weapons',
      density: 1.0, flight: { mass: 40, speed: 1 },
      radius: 55, damage: 90, mushroom: true,
      ejecta: { count: 18, maxHeightM: 350, dustFraction: 0.30, bigRocks: true }
    },
    'nuke': {
      name: 'Nuke', subcategory: 'Area Blast', desc: 'Large nuclear warhead',
      cost: 200, category: 'weapons',
      density: 1.0, flight: { mass: 80, speed: 1 },
      radius: 110, damage: 180, mushroom: true,
      ejecta: { count: 32, maxHeightM: 500, dustFraction: 0.25, bigRocks: true }
    },
    'mirv-3-light': {
      name: 'MIRV-3', subcategory: 'MIRV', desc: 'Splits at apex into 3 warheads',
      cost: 180, category: 'weapons',
      density: 1.5, flight: mirvFlight(18),
      warheads: 3, radius: 25, damage: 40, smoke: MIRV_SMOKE, spreadDeg: 20
    },
    'mirv-3-heavy': {
      name: 'Heavy MIRV-3', subcategory: 'MIRV', desc: 'Splits at apex into 3 heavy warheads',
      cost: 320, category: 'weapons',
      density: 1.5, flight: mirvFlight(30),
      warheads: 3, radius: 50, damage: 70, smoke: MIRV_SMOKE, spreadDeg: 20
    },
    'mirv-5-light': {
      name: 'MIRV-5', subcategory: 'MIRV', desc: 'Splits at apex into 5 warheads',
      cost: 280, category: 'weapons',
      density: 1.5, flight: mirvFlight(30),
      warheads: 5, radius: 25, damage: 35, smoke: MIRV_SMOKE, spreadDeg: 30
    },
    'mirv-5-heavy': {
      name: 'Heavy MIRV-5', subcategory: 'MIRV', desc: 'Splits at apex into 5 heavy warheads',
      cost: 480, category: 'weapons',
      density: 1.5, flight: mirvFlight(50),
      warheads: 5, radius: 50, damage: 65, smoke: MIRV_SMOKE, spreadDeg: 30
    },
    'napalm-s': {
      name: 'Lite Napalm', subcategory: 'Incendiary', desc: 'It only burns a little. Flows downhill after impact',
      cost: 80, category: 'weapons',
      density: 0.7,
      napalm: true, napalmVolume: 800, napalmDmgPerPx: 4.0, napalmRadiusMPerPx: 4,
      hitSound: 'crackle'  // #536
    },
    'napalm': {
      name: 'Napalm', subcategory: 'Incendiary', desc: 'Burns and flows downhill after impact',
      cost: 150, category: 'weapons',
      density: 0.7,
      napalm: true, napalmVolume: 1800, napalmDmgPerPx: 6.0, napalmRadiusMPerPx: 5,
      hitSound: 'crackle'  // #536
    },
    'napalm-l': {
      name: 'Large Napalm', subcategory: 'Incendiary', desc: 'Regular napalm but a lot of it. Flows downhill after impact',
      cost: 280, category: 'weapons',
      density: 0.7,
      napalm: true, napalmVolume: 3500, napalmDmgPerPx: 9.0, napalmRadiusMPerPx: 6,
      hitSound: 'crackle'  // #536
    },
    'napalm-inferno': {
      name: 'Inferno', subcategory: 'Incendiary', desc: 'Feel the burn baby. Burns and flows downhill after impact',
      cost: 500, category: 'weapons',
      density: 0.7,
      napalm: true, napalmVolume: 6000, napalmDmgPerPx: 14.0, napalmRadiusMPerPx: 7,
      hitSound: 'crackle'  // #536
    },
    'nuke-xl': {
      name: 'Armageddon', subcategory: 'Area Blast', desc: 'Largest single-warhead in the battle. Bring your brown pants.',
      cost: 400, category: 'weapons',
      density: 1.0, flight: { mass: 160, speed: 1 },
      radius: 220, damage: 400, mushroom: true,
      ejecta: { count: 55, maxHeightM: 600, dustFraction: 0.20, bigRocks: true }
    },
    'roller-s': {
      name: 'Basic Roller', subcategory: 'Rollers', desc: 'A basic tank round that rolls downhill until it hits something or stops',
      cost: 30, category: 'weapons',
      density: 1.0,
      radius: 18, damage: 25, roller: true, smoke: ROLLER_SMOKE,
      flight: { mass: 5, speed: 1, friction: 0.1, rolling: 0.12, offset: 8 }
    },
    'roller-m': {
      name: 'HEAT Roller', subcategory: 'Rollers', desc: 'High Explosive Anti Tank round, but it rolls downhill',
      cost: 75, category: 'weapons',
      density: 1.0,
      radius: 28, damage: 50, roller: true, smoke: ROLLER_SMOKE,
      flight: { mass: 15, speed: 1, friction: 0.15, rolling: 0.09, offset: 8 }
    },
    'roller-l': {
      name: 'Lite Nuke Roller', subcategory: 'Rollers', desc: 'Just a rolling nuclear bomb, nothing crazy right?',
      cost: 180, category: 'weapons',
      density: 1.0,
      radius: 55, damage: 90, roller: true, smoke: ROLLER_SMOKE,
      flight: { mass: 40, speed: 1, friction: 0.2, rolling: 0.06, offset: 8 }
    },
    'bounce-round': {
      name: 'Bank Shot', subcategory: 'Direct Fire', desc: 'HEAT Round the ricochets off walls and ceiling; detonates on terrain or tank hit',
      cost: 25, category: 'weapons',
      density: 1.0,
      radius: 28, damage: 50, bounce: true
    },
    // ── Bouncing Betty variants ──
    'betty-s': {
      name: 'Bouncing Betty', subcategory: 'Bouncers', desc: 'Bounces across terrain, chaining explosions',
      cost: 110, category: 'weapons',
      density: 1.0,
      radius: 20, damage: 45, betty: true, bettyP: 0.75
    },
    'betty-l': {
      name: 'Heavy Betty', subcategory: 'Bouncers', desc: 'Bounces with more damage per hit',
      cost: 200, category: 'weapons',
      density: 1.0,
      radius: 28, damage: 70, betty: true, bettyP: 0.75
    },
    'betty-chain': {
      name: 'Chain Betty', subcategory: 'Bouncers', desc: 'More bounces, long explosion chain',
      cost: 180, category: 'weapons',
      density: 1.0,
      radius: 20, damage: 45, betty: true, bettyP: 0.82
    },
    'betty-super': {
      name: 'Nuclear Betty', subcategory: 'Bouncers', desc: 'Maximum bounces with small nuclear explosions',
      cost: 340, category: 'weapons',
      density: 1.0,
      radius: 55, damage: 90, betty: true, bettyP: 0.75
    },
    // ── Tank Tosser ──
    'tank-tosser': {
      name: 'Tank Tosser', subcategory: 'Special Shots', desc: 'Dud on terrain. Direct tank hit: one-shots the tank and launches it skyward — fall damage on landing.',
      cost: 160, category: 'weapons',
      density: 1.0,
      radius: 30, damage: 150,
      tankTosser: true,
      ejecta: { count: 10, maxHeightM: 200, dustFraction: 0.4 }
    },
    // ── Mine Sweeper variants ──
    'sweeper-s': {
      name: 'Mine Sweeper', subcategory: 'Mine Sweepers', desc: 'Detonates nearby mines without terrain damage',
      cost: 55, category: 'weapons', density: 1.0, sweep: true, sweepRadius: 60
    },
    'sweeper-l': {
      name: 'Heavy Mine Sweeper', subcategory: 'Mine Sweepers', desc: 'Clears a larger mine area without terrain damage',
      cost: 110, category: 'weapons', density: 1.0, sweep: true, sweepRadius: 110
    },
    'debris-sweeper': {
      name: 'Debris Sweeper', subcategory: 'Mine Sweepers', desc: 'Blasts debris from a wide area, clearing a flat half-circle of terrain',
      cost: 100, category: 'weapons', density: 1.0, sweepHemi: true, radius: 32
    },
    'debris-sweeper-2': {
      name: 'Heavy Debris Sweeper', subcategory: 'Mine Sweepers', desc: 'Clears a larger half-circle of terrain debris',
      cost: 200, category: 'weapons', density: 1.0, sweepHemi: true, radius: 48
    },
    // ── Mine Field variants ──
    'minefield-3-light': {
      name: 'Lite Mine Field-3', subcategory: 'Mine Fields', desc: 'Drops 3 lite proximity mines',
      cost: 90, category: 'weapons', density: 1.0, mineField: true, mineCount: 3, mineType: 'light', mineDamage: 55, mineRadius: 25, mineLifespan: 3,
      maxHp: 5, decayPerRound: 1.0
    },
    'minefield-3-heavy': {
      name: 'Heavy Mine Field-3', subcategory: 'Mine Fields', desc: 'Drops 3 heavy proximity mines',
      cost: 160, category: 'weapons', density: 1.0, mineField: true, mineCount: 3, mineType: 'heavy', mineDamage: 95, mineRadius: 40, mineLifespan: 4,
      maxHp: 10, decayPerRound: 1.0
    },
    'minefield-5-light': {
      name: 'Lite Mine Field-5', subcategory: 'Mine Fields', desc: 'Drops 5 lite proximity mines, wide spread',
      cost: 130, category: 'weapons', density: 1.0, mineField: true, mineCount: 5, mineType: 'light', mineDamage: 55, mineRadius: 25, mineLifespan: 3,
      maxHp: 5, decayPerRound: 1.0
    },
    'minefield-5-heavy': {
      name: 'Heavy Mine Field-5', subcategory: 'Mine Fields', desc: 'Drops 5 heavy proximity mines, wide spread',
      cost: 230, category: 'weapons', density: 1.0, mineField: true, mineCount: 5, mineType: 'heavy', mineDamage: 95, mineRadius: 40, mineLifespan: 4,
      maxHp: 10, decayPerRound: 1.0
    },
    // ── Terrain Shapers ──
    'spike-strip': {
      name: 'Spike Strip', subcategory: 'Terrain Shapers', desc: 'Fires a 5-warhead MIRV — each bomblet raises a narrow terrain spike. Zero damage, but spikes deter napalm flow, rollers, and tank movement.',
      cost: 120, category: 'terrain',
      density: 1.0,
      warheads: 5, radius: 0, damage: 0,
      spike: true, spikeHeight: 16, spikeWidth: 3,
    },
    'dirt-ball-s': {
      name: 'Dirt Ball', subcategory: 'Terrain Builders', desc: 'An air launched dirt ball',
      cost: 35, category: 'terrain',
      density: 1.0,
      fill: true, radius: 30, damage: 0
    },
    'dirt-ball-l': {
      name: 'Heavy Dirt Ball', subcategory: 'Terrain Builders', desc: 'An even bigger air launched dirt ball',
      cost: 75, category: 'terrain',
      density: 1.0,
      fill: true, radius: 55, damage: 0
    },
    'mud-bomb-s': {
      name: 'Muddy Mirtle', subcategory: 'Terrain Builders', desc: 'Liquid mud flows across and buries terrain',
      cost: 70, category: 'terrain',
      density: 1.0,
      mudFlow: true, mudVolume: 1200, damage: 0
    },
    'mud-bomb-l': {
      name: 'Muddy Mirtle Mark 2', subcategory: 'Terrain Builders', desc: 'Mirtle steps it up with double the mud',
      cost: 140, category: 'terrain',
      density: 1.0,
      mudFlow: true, mudVolume: 2800, damage: 0
    },
    'digger-1': {
      name: 'Digger', subcategory: 'Terrain Destroyers', desc: 'Destroys terrain leaving a crater',
      cost: 60, category: 'weapons',
      density: 1.0,
      radius: 25, damage: 0, digger: true, flight: { mass: 12, speed: 1, digDistance: 10 },
    },
    'digger-2': {
      name: 'Digger Mark 2', subcategory: 'Terrain Destroyers', desc: 'Destroys more terrain leaving a crater',
      cost: 140, category: 'weapons',
      density: 1.0,
      radius: 40, damage: 0, digger: true, flight: { mass: 18, speed: 1, digDistance: 20 },
    },
    'digger-3': {
      name: 'Digger Mark 3', subcategory: 'Terrain Destroyers', desc: 'Destroys even more terrain leaving a crater',
      cost: 300, category: 'weapons',
      density: 1.0,
      radius: 60, damage: 0, digger: true, flight: { mass: 25, speed: 1, digDistance: 30 },
    },
    'gopher-1': {
      name: 'Gopher Hole', subcategory: 'Terrain Destroyers', desc: 'Digs at the impact angle and lowers the soil above the cut. No direct damage.',
      cost: 90, category: 'weapons',
      density: 1.0,
      flight: { mass: 12, speed: 1, burrowSpeed: 0.25, bend: 15, depth: 175,
        startDiameter: 25, endDiameter: 3 },
      damage: 0, gopher: true, smoke: GOPHER_SMOKE,
      hitSound: 'gopher'  // #536
    },
    'gopher-2': {
      name: 'Gopher Hole Mark 2', subcategory: 'Terrain Destroyers', desc: 'Digs a wider, longer tunnel at the impact angle.',
      cost: 200, category: 'weapons',
      density: 1.0,
      flight: { mass: 18, speed: 1, burrowSpeed: 0.2, bend: 15, depth: 210,
        startDiameter: 25, endDiameter: 9 },
      damage: 0, gopher: true, smoke: GOPHER_SMOKE,
      hitSound: 'gopher'  // #536
    },
    'gopher-3': {
      name: 'Gopher Hole Mark 3', subcategory: 'Terrain Destroyers', desc: 'Largest tunnel — carves the deepest, widest passage at impact angle',
      cost: 400, category: 'weapons',
      density: 1.0,
      flight: { mass: 25, speed: 1, burrowSpeed: 0.15, bend: 25, depth: 250,
        startDiameter: 25, endDiameter: 17 },
      damage: 0, gopher: true, smoke: GOPHER_SMOKE,
      hitSound: 'gopher'  // #536
    },
    'dirty-dan-1': {
      name: 'Dirty Dan', subcategory: 'Terrain Builders', desc: 'Explosion scatters 10 terrain-raising dirt bombs',
      cost: 80, category: 'weapons',
      density: 1.0,
      radius: 18, damage: 25, dirtyDan: true, dirtBombCount: 10, dirtBombRadius: 40,
      ejecta: { count: 0, maxHeightM: 0, dustFraction: 0 },
    },
    'dirty-dan-2': {
      name: 'Dirty Dan Mark 2', subcategory: 'Terrain Builders', desc: 'Explosion scatters 15 terrain-raising dirt bombs',
      cost: 160, category: 'weapons',
      density: 1.0,
      radius: 20, damage: 30, dirtyDan: true, dirtBombCount: 15, dirtBombRadius: 55,
      ejecta: { count: 0, maxHeightM: 0, dustFraction: 0 },
    },
    'dirty-dan-3': {
      name: 'Dirty Dan Mark 3', subcategory: 'Terrain Builders', desc: 'Explosion scatters 20 terrain-raising dirt bombs',
      cost: 300, category: 'weapons',
      density: 1.0,
      radius: 24, damage: 40, dirtyDan: true, dirtBombCount: 20, dirtBombRadius: 75,
      ejecta: { count: 0, maxHeightM: 0, dustFraction: 0 },
    },
    'dirty-dan-carpet-1': {
      name: 'Dirty Dan\'s Carpet Bomb', subcategory: 'Terrain Builders', desc: '3-warhead split, each scatters dirt bombs',
      cost: 250, category: 'weapons',
      density: 1.0,
      warheads: 3, radius: 18, damage: 25, dirtyDan: true, dirtBombCount: 10, dirtBombRadius: 40,
    },
    'dirty-dan-carpet-2': {
      name: 'Dirty Dan\'s Carpet Bomb Mark 2', subcategory: 'Terrain Builders', desc: '5-warhead split, each scatters dirt bombs',
      cost: 450, category: 'weapons',
      density: 1.0,
      warheads: 5, radius: 18, damage: 25, dirtyDan: true, dirtBombCount: 10, dirtBombRadius: 40,
    },
    // ── Shields & Armour ──
    'shield': {
      name: 'Shield', subcategory: 'Shields & Armour', desc: 'Absorbs direct hits; reduces splash damage proportionally',
      cost: 100, utility: true, category: 'defence', density: 1.0, shieldStrength: 100,
    },
    'shield-2': {
      name: 'Shield Mark 2', subcategory: 'Shields & Armour', desc: 'Improved shield — lower strength cost per hit',
      cost: 200, utility: true, category: 'defence', density: 1.0, shieldStrength: 100,
    },
    'one-hit-wonder': {
      name: 'One Hit Wonder', subcategory: 'Shields & Armour', desc: 'Single-use shield — absorbs one hit completely, then gone',
      cost: 60, utility: true, category: 'defence', density: 1.0, shieldStrength: 100, oneHitWonder: true,
    },
    'alien-shield': {
      name: 'Alien Shield', subcategory: 'Shields & Armour', desc: 'Teleports tank away from incoming fire',
      cost: 300, utility: true, category: 'defence', density: 1.0, shieldStrength: 100,
      alienShield: true, alienTriggerRadius: 50, alienTriggerAngle: 45,
      alienTeleportMin: 50, alienTeleportMax: 100, alienStrengthCost: 34,
    },
    'alien-shield-2': {
      name: 'Alien Shield Mark 2', subcategory: 'Shields & Armour', desc: 'Improved alien shield — wider teleport range, lower cost',
      cost: 500, utility: true, category: 'defence', density: 1.0, shieldStrength: 100,
      alienShield: true, alienTriggerRadius: 50, alienTriggerAngle: 30,
      alienTeleportMin: 75, alienTeleportMax: 150, alienStrengthCost: 25,
    },
    'battery': {
      name: 'Recharge Battery', subcategory: 'Shields & Armour', desc: 'Recharges shield strength by 25 points',
      cost: 60, utility: true, category: 'defence', density: 1.0, recharge: 25,
    },
    // ── Parachute variants ──
    'chute-standard': {
      name: 'Parachute', subcategory: 'Parachutes', desc: 'Reduces fall damage by 80% always',
      cost: 25, utility: true, category: 'defence', density: 1.0, chute: true, chuteAlways: true, chuteReduction: 0.8,
      terminalV: 3.0,  // #534: in-battle fall speed cap (px/frame)
    },
    'chute-deluxe': {
      name: 'Parachute Mark 2', subcategory: 'Parachutes', desc: 'Eliminates all fall damage',
      cost: 60, utility: true, category: 'defence', density: 1.0, chute: true, chuteAlways: true, chuteReduction: 1,
      terminalV: 2.0,  // #534: Mark 2 — slower descent
    },
    'chute-emergency': {
      name: 'Emergency Parachute', subcategory: 'Parachutes', desc: 'Deploys only on falls that would be lethal, reduces damage by 50%',
      cost: 40, utility: true, category: 'defence', density: 1.0, chute: true, chuteOnLethal: true, chuteReduction: 0.5,
      terminalV: 3.8,  // #534: emergency chute — faster descent
    },
    'chute-smart': {
      name: 'Smart Parachute', subcategory: 'Parachutes', desc: 'Deploys when damage would be 10 or more. Reduces damage by 80%',
      cost: 45, utility: true, category: 'defence', density: 1.0, chute: true, chuteThreshold: 0.1, chuteReduction: 0.8,
      terminalV: 3.0,  // #534: matches standard parachute fall speed
    },
    'chute-smart-deluxe': {
      name: 'Smart Parachute Mark 2', subcategory: 'Parachutes', desc: 'Deploys when damage would be 5 or more. Eliminates fall damage',
      cost: 80, utility: true, category: 'defence', density: 1.0, chute: true, chuteThreshold: 0.05, chuteReduction: 1,
      terminalV: 2.0,  // #534: Mark 2 — slower descent
    },
    // ── Utilities (not fired, applied to self) ──
    'fuel': {
      name: 'Fuel Can', subcategory: 'Mobility', desc: 'Move up to 50 m before firing — 10 m per key press, 5 steps. Slope > 40° blocks the move.',
      cost: 30, utility: true, category: 'movement', density: 1.0, movesM: 50
    },
    'repair-kit': {
      name: 'Repair Kit', subcategory: 'Repair & Recovery', desc: 'Repairs a little damage on your tank. Use liberally',
      cost: 45, utility: true, category: 'defence', density: 1.0, repairHp: 5
    },
    'repair-kit-super': {
      name: 'Super Repair Kit', subcategory: 'Repair & Recovery', desc: 'Restores tank to brand new',
      cost: 540, utility: true, category: 'defence', density: 1.0, repairHp: 100
    },
    // ── Tracer ──
    'tracer': {
      name: 'Tracer Round', subcategory: 'Direct Fire', desc: 'Harmless ranging shot — leaves a persistent cyan trail on screen so you can dial in your aim',
      cost: 5, category: 'weapons', density: 1.0, tracer: true,
      radius: 0, damage: 0,
    },

    // ── Fire Control Systems ──
    'fsc-spotter': {
      name: 'Ballistic Computer', subcategory: 'Fire Control Systems', desc: 'Calculates anapproximate firing solution, best in Calm or Breezy winds',
      cost: 80, utility: true, category: 'fire-control',
      density: 1.0,
      fsc: true, fscNoise: { wind: 15, pos: 75 }, fscTries: 20
    },
    'fsc-ballistic': {
      name: 'Ballistic Computer Mark 2', subcategory: 'Fire Control Systems', desc: 'Calculates an fairly accurate firing solution including wind and terrain',
      cost: 200, utility: true, category: 'fire-control',
      density: 1.0,
      fsc: true, fscNoise: { wind: 5, pos: 25 }, fscTries: 50
    },
    'fsc-firecontrol': {
      name: 'Ballistic Computer Mark 3', subcategory: 'Fire Control Systems', desc: 'Calculates a near-perfect firing solution accounting for most factors',
      cost: 500, utility: true, category: 'fire-control',
      density: 1.0,
      fsc: true, fscNoise: { wind: 1, pos: 5 }, fscTries: 100
    },
    'self-destruct': {
      name: 'Self-Destruct', subcategory: 'Other', desc: 'Destroys own tank; denies enemy kill and score if in a tight spot',
      cost: 0, unlimited: true, utility: true,
      category: 'defence', density: 1.0, selfDestruct: true,
    },
    'teleporter': {
      name: 'Teleporter', subcategory: 'Mobility', desc: 'Swap positions with any other tank on the battlefield',
      cost: 180, utility: true, category: 'movement',
      density: 1.0,
      teleporter: true,
    },
  };

// Keep overrides local to this tab. A shot takes a snapshot when fired,
// so editing a slider cannot change a projectile that is already in flight.
const tuning = new Map();

export function weaponSettings(id) {
  const w = REGISTRY[id];
  if (w?.tracer) {
    const { mass, speed, density } = weaponSettings('missile');
    return { mass, speed, density, colour: '#00e8ff', damage: 0, radius: 0 };
  }
  if (!w?.flight) return null;
  return { ...w.flight, density: w.density, damage: w.damage, radius: w.radius,
    colour: '#ffcc44', ...tuning.get(id) };
}

export function tuneWeapon(id, changes) {
  if (REGISTRY[id]?.tracer) return; // Tracer always ranges the current HEAT round.
  if (!changes) return tuning.delete(id);
  const settings = weaponSettings(id);
  if (!settings) return;
  for (const [key, value] of Object.entries(changes)) {
    if (!Object.hasOwn(settings, key)) continue;
    if (key === 'colour' || key === 'warheadColour') {
      if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) continue;
    } else if (!Number.isFinite(value) || (key === 'bend' || key === 'digDistance' ? value < 0 || value > 100 : value <= 0)) continue;
    settings[key] = value;
  }
  tuning.set(id, settings);
}

function effectiveWeapon(id) {
  const w = REGISTRY[id];
  if (!w || w.utility) return w;
  if (w.tracer) {
    const { mass, speed, density, colour } = weaponSettings(id);
    return { ...w, density, flight: { mass, speed, colour } };
  }
  if (!w.flight) return { ...w, name: w.name + ' *' };
  if (!tuning.has(id)) return w;
  const { density, damage, radius, ...flight } = tuning.get(id);
  return { ...w, density, damage, radius, flight };
}

export function get(id) {
    const w = effectiveWeapon(id);
    if (!w) return null;
    // Auto-scale ejecta for explosive weapons that have no explicit ejecta config.
    // Weapons with ejecta already set (even {count:0}) keep their values unchanged.
    // Napalm, mud, mine-field, sweep, fill, and utility items are excluded.
    if (!Object.prototype.hasOwnProperty.call(w, 'ejecta') &&
        w.radius > 0 && w.damage > 0 &&
        !w.napalm && !w.mudFlow && !w.mineField && !w.sweep && !w.fill && !w.utility) {
      const r         = w.radius;
      const count      = Math.max(5, Math.round(w.damage / 10));
      const maxHeightM = Math.min(r * 6, 500);
      const dustFrac   = r < 30 ? 0.50 : r < 60 ? 0.60 : r < 120 ? 0.70 : 0.75;
      return { ...w, ejecta: { count, maxHeightM, dustFraction: dustFrac } };
    }
    return w;
  }

  // All weapons suitable for the shop (non-utility first, then utilities).
export function shopList() {
    return Object.entries(REGISTRY)
      .filter(([, w]) => !w.unlimited)
      .map(([id]) => ({ id, ...effectiveWeapon(id) }));
  }

// Include the unlimited Sabot and the Tracer that inherits HEAT flight.
export function flightWeapons() {
  return Object.keys(REGISTRY).map(id => ({ id, ...effectiveWeapon(id) })).filter(w => w.flight);
}

  // Damage at a given distance from ground zero (linear falloff to radius).
export function damageAt(weapon, dist) {
    if (dist >= weapon.radius) return 0;
    return Math.round(weapon.damage * (1 - dist / weapon.radius));
  }

  // Price overrides for weapon inflation — returns overridden price or base cost.
let _priceOverrides = {};

export function getPrice(id) {
    const w = get(id);
    if (!w) return 0;
    return _priceOverrides[id] !== undefined ? _priceOverrides[id] : w.cost;
  }

export function setPriceOverride(id, price) {
    _priceOverrides[id] = price;
  }

export function clearPriceOverrides() {
    _priceOverrides = {};
  }

  // ── Qualitative label helpers (#367) ─────────────────────────────────────
  // Canonical damage label vocabulary: None / Small / Medium / Large / Special
  // Canonical radius label vocabulary: None / Small / Medium / Large / Huge / Special
  //
  // Thresholds use the raw radius and HP damage in REGISTRY.
  const DMG_THRESHOLDS = [
    { max: 0,   label: 'None'   },
    { max: 30,  label: 'Small'  },
    { max: 70,  label: 'Medium' },
    { max: 150, label: 'Large'  },
  ];
  const RAD_THRESHOLDS = [
    { max: 0,   label: 'None'   },
    { max: 20,  label: 'Small'  },
    { max: 50,  label: 'Medium' },
    { max: 100, label: 'Large'  },
    { max: Infinity, label: 'Huge' },
  ];

  // Returns one of: None / Small / Medium / Large / Special
export function damageLabel(weapon) {
    if (!weapon) return 'None';
    // Special weapons that deal damage via non-standard mechanics
    if (weapon.napalm || weapon.roller || weapon.mineField || weapon.tracer ||
        weapon.spike  || weapon.fill   || weapon.mudFlow  || weapon.digger  ||
        weapon.sweep  || weapon.fsc    || weapon.alienShield ||
        weapon.selfDestruct || weapon.teleporter || weapon.dirty === true) {
      return 'Special';
    }
    const d = weapon.damage || 0;
    for (const t of DMG_THRESHOLDS) {
      if (d <= t.max) return t.label;
    }
    return 'Large';
  }

  // Returns one of: None / Small / Medium / Large / Huge / Special
export function radiusLabel(weapon) {
    if (!weapon) return 'None';
    // Non-standard radius weapons
    if (weapon.napalm || weapon.roller || weapon.mineField || weapon.tracer ||
        weapon.spike  || weapon.fill   || weapon.mudFlow  || weapon.sweep  ||
        weapon.fsc    || weapon.alienShield) {
      return 'Special';
    }
    const r = weapon.radius || weapon.mineRadius || 0;
    for (const t of RAD_THRESHOLDS) {
      if (r <= t.max) return t.label;
    }
    return 'Huge';
  }
