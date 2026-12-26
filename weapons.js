// Scorched Again — weapon registry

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
//   radius      : explosion/effect radius in pixels
//   damage      : HP damage at ground zero (falls off with distance)
//   warheads    : for MIRV — number of sub-projectiles
//   napalm/napalmVolume/napalmDmgPerPx/napalmRadiusMPerPx : liquid fire mechanics
//   fill        : for Dirt Bomb — raises terrain instead of carving
//   mudFlow/mudVolume : for Mud Bomb — liquid terrain deposit
//   digger      : terrain carve only; dud on tank hit
//   gopher/gopherTravel : underground burrow + detonation
//   dirtyDan/dirtBombCount/dirtBombRadius : explosion + dirt bomb ejecta
//   roller/rollerFriction : rolls downhill after impact
//   bounce      : bounces off terrain rather than detonating on impact
//   betty/bettyP : bouncing betty — bettyP is per-bounce continuation probability
//   sweep/sweepRadius : mine sweeper — no terrain damage
//   mineField/mineCount/mineType/mineDamage/mineRadius/mineLifespan : mine field
//   mushroom    : displays mushroom cloud on detonation
//   chute/chuteAlways/chuteOnLethal/chuteThreshold/chuteReduction : parachute variants
//   shieldHp    : for shields — HP of protection provided
//   deflects    : deflector shield — also bounces incoming projectiles
//   recharge    : for battery — shield HP restored
//   repairHp    : for repair kits — tank HP restored directly
//   moves       : for fuel cans — movement allowance in pixels
//   fsc/fscNoise/fscTries : firing solution computer
//   selfDestruct : destroys own tank, no enemy score
//   ejecta      : visual ejecta config { count, maxHeightM, dustFraction }
// ─────────────────────────────────────────────────────────────────────────────

const REGISTRY = {
    'baby-missile': {
      name: 'Basic Tonk Round', subcategory: 'Direct Fire', desc: 'Standard explosive projectile',
      cost: 0, unlimited: true, category: 'weapons',
      radius: 18, damage: 25,
      ejecta: { count: 28, maxHeightM: 120, dustFraction: 0.60 }
    },
    'missile': {
      name: 'High Explosive Tank Round', subcategory: 'Direct Fire', desc: 'Standard explosive projectile',
      cost: 10, category: 'weapons',
      radius: 28, damage: 50
    },
    'baby-nuke': {
      name: 'Baby Nuke', subcategory: 'Area Blast', desc: 'Nuclear warhead with mushroom cloud',
      cost: 60, category: 'weapons',
      radius: 55, damage: 90, mushroom: true
    },
    'nuke': {
      name: 'Nuke', subcategory: 'Area Blast', desc: 'Large nuclear warhead with mushroom cloud',
      cost: 200, category: 'weapons',
      radius: 110, damage: 180, mushroom: true
    },
    'mega-nuke': {
      name: 'Mega Nuke', subcategory: 'Area Blast', desc: 'Devastating nuclear warhead with mushroom cloud',
      cost: 600, category: 'weapons',
      radius: 200, damage: 320, mushroom: true
    },
    'mirv-3-light': {
      name: 'MIRV-3', subcategory: 'MIRV', desc: 'Splits at apex into 3 warheads',
      cost: 180, category: 'weapons',
      warheads: 3, radius: 22, damage: 40
    },
    'mirv-3-heavy': {
      name: 'MIRV-3 (Heavy)', subcategory: 'MIRV', desc: 'Splits at apex into 3 heavy warheads',
      cost: 320, category: 'weapons',
      warheads: 3, radius: 32, damage: 70
    },
    'mirv-5-light': {
      name: 'MIRV-5', subcategory: 'MIRV', desc: 'Splits at apex into 5 warheads',
      cost: 280, category: 'weapons',
      warheads: 5, radius: 20, damage: 35
    },
    'mirv-5-heavy': {
      name: 'MIRV-5 (Heavy)', subcategory: 'MIRV', desc: 'Splits at apex into 5 heavy warheads',
      cost: 480, category: 'weapons',
      warheads: 5, radius: 30, damage: 65
    },
    'napalm-s': {
      name: 'Napalm (Small)', subcategory: 'Incendiary', desc: 'Burns and flows downhill after impact',
      cost: 80, category: 'weapons',
      napalm: true, napalmVolume: 800, napalmDmgPerPx: 0.08, napalmRadiusMPerPx: 4
    },
    'napalm': {
      name: 'Napalm', subcategory: 'Incendiary', desc: 'Burns and flows downhill after impact',
      cost: 150, category: 'weapons',
      napalm: true, napalmVolume: 1800, napalmDmgPerPx: 0.10, napalmRadiusMPerPx: 5
    },
    'napalm-l': {
      name: 'Heavy Napalm', subcategory: 'Incendiary', desc: 'Burns and flows downhill after impact',
      cost: 280, category: 'weapons',
      napalm: true, napalmVolume: 3500, napalmDmgPerPx: 0.12, napalmRadiusMPerPx: 6
    },
    'napalm-inferno': {
      name: 'Inferno', subcategory: 'Incendiary', desc: 'Burns and flows downhill after impact',
      cost: 500, category: 'weapons',
      napalm: true, napalmVolume: 6000, napalmDmgPerPx: 0.15, napalmRadiusMPerPx: 7
    },
    'deaths-head': {
      name: 'Armageddon', subcategory: 'Area Blast', desc: 'Largest single-warhead area blast in the game',
      cost: 750, category: 'weapons',
      radius: 220, damage: 400
    },
    'roller-s': {
      name: 'Pebble Roller', subcategory: 'Rollers', desc: 'Rolls downhill until it hits something or stops',
      cost: 30, category: 'weapons',
      radius: 14, damage: 25, roller: true, rollerFriction: 0.025
    },
    'roller-m': {
      name: 'Roller', subcategory: 'Rollers', desc: 'Rolls downhill until it hits something or stops',
      cost: 75, category: 'weapons',
      radius: 20, damage: 50, roller: true, rollerFriction: 0.015
    },
    'roller-l': {
      name: 'Boulder', subcategory: 'Rollers', desc: 'Rolls downhill until it hits something or stops',
      cost: 180, category: 'weapons',
      radius: 30, damage: 90, roller: true, rollerFriction: 0.008
    },
    'roller-xl': {
      name: 'Avalanche', subcategory: 'Rollers', desc: 'Rolls downhill until it hits something or stops',
      cost: 450, category: 'weapons',
      radius: 48, damage: 160, roller: true, rollerFriction: 0.004
    },
    'bounce-round': {
      name: 'Bank Shot', subcategory: 'Direct Fire', desc: 'Ricochets off walls and ceiling; detonates on terrain or tank hit',
      cost: 25, category: 'weapons',
      radius: 20, damage: 40, bounce: true
    },
    // ── Bouncing Betty variants ──
    'betty-s': {
      name: 'Bouncing Betty', subcategory: 'Bouncing Betty', desc: 'Bounces across terrain, chaining explosions',
      cost: 110, category: 'weapons',
      radius: 20, damage: 45, betty: true, bettyP: 0.75
    },
    'betty-l': {
      name: 'Heavy Betty', subcategory: 'Bouncing Betty', desc: 'Bounces with more damage per hit',
      cost: 200, category: 'weapons',
      radius: 28, damage: 70, betty: true, bettyP: 0.75
    },
    'betty-chain': {
      name: 'Chain Betty', subcategory: 'Bouncing Betty', desc: 'High bounce probability, long explosion chain',
      cost: 180, category: 'weapons',
      radius: 20, damage: 45, betty: true, bettyP: 0.82
    },
    'betty-super': {
      name: 'Super Betty', subcategory: 'Bouncing Betty', desc: 'Maximum bounces and damage per hit',
      cost: 340, category: 'weapons',
      radius: 28, damage: 70, betty: true, bettyP: 0.82
    },
    // ── Mine Sweeper variants ──
    'sweeper-s': {
      name: 'Mine Sweeper', subcategory: 'Mine Sweepers', desc: 'Detonates nearby mines without terrain damage',
      cost: 55, category: 'weapons', sweep: true, sweepRadius: 60
    },
    'sweeper-l': {
      name: 'Heavy Mine Sweeper', subcategory: 'Mine Sweepers', desc: 'Clears a larger mine area without terrain damage',
      cost: 110, category: 'weapons', sweep: true, sweepRadius: 110
    },
    // ── Mine Field variants ──
    'minefield-3-light': {
      name: 'Light Mine Field', subcategory: 'Mine Fields', desc: 'Drops 3 light proximity mines',
      cost: 90, category: 'weapons', mineField: true, mineCount: 3, mineType: 'light', mineDamage: 55, mineRadius: 25, mineLifespan: 3
    },
    'minefield-3-heavy': {
      name: 'Heavy Mine Field', subcategory: 'Mine Fields', desc: 'Drops 3 heavy proximity mines',
      cost: 160, category: 'weapons', mineField: true, mineCount: 3, mineType: 'heavy', mineDamage: 95, mineRadius: 40, mineLifespan: 4
    },
    'minefield-5-light': {
      name: 'Light Mine Field (Wide)', subcategory: 'Mine Fields', desc: 'Drops 5 light proximity mines, wide spread',
      cost: 130, category: 'weapons', mineField: true, mineCount: 5, mineType: 'light', mineDamage: 55, mineRadius: 25, mineLifespan: 3
    },
    'minefield-5-heavy': {
      name: 'Heavy Mine Field (Wide)', subcategory: 'Mine Fields', desc: 'Drops 5 heavy proximity mines, wide spread',
      cost: 230, category: 'weapons', mineField: true, mineCount: 5, mineType: 'heavy', mineDamage: 95, mineRadius: 40, mineLifespan: 4
    },
    // ── Terrain Shapers ──
    'dirt-ball-s': {
      name: 'Dirt Ball', subcategory: 'Terrain Shapers', desc: 'Fills terrain rather than carving it',
      cost: 35, category: 'terrain',
      fill: true, radius: 30, damage: 0
    },
    'dirt-ball-l': {
      name: 'Heavy Dirt Ball', subcategory: 'Terrain Shapers', desc: 'Fills terrain rather than carving it',
      cost: 75, category: 'terrain',
      fill: true, radius: 55, damage: 0
    },
    'mud-bomb-s': {
      name: 'Muddy Mirtle', subcategory: 'Terrain Shapers', desc: 'Liquid mud flows across and buries terrain',
      cost: 70, category: 'terrain',
      mudFlow: true, mudVolume: 1200, damage: 0
    },
    'mud-bomb-l': {
      name: 'Muddy Mirtle Mark 2', subcategory: 'Terrain Shapers', desc: 'Liquid mud flows across and buries terrain',
      cost: 140, category: 'terrain',
      mudFlow: true, mudVolume: 2800, damage: 0
    },
    'digger-1': {
      name: 'Digger Mark 1', subcategory: 'Terrain Shapers', desc: 'Carves terrain; dud on direct tank hit',
      cost: 60, category: 'weapons',
      radius: 35, damage: 0, digger: true,
    },
    'digger-2': {
      name: 'Digger Mark 2', subcategory: 'Terrain Shapers', desc: 'Carves terrain; dud on direct tank hit',
      cost: 140, category: 'weapons',
      radius: 55, damage: 0, digger: true,
    },
    'digger-3': {
      name: 'Digger Mark 3', subcategory: 'Terrain Shapers', desc: 'Carves terrain; dud on direct tank hit',
      cost: 300, category: 'weapons',
      radius: 80, damage: 0, digger: true,
    },
    'gopher-1': {
      name: 'Gopher Hole Mark 1', subcategory: 'Terrain Shapers', desc: 'Burrows underground and detonates from below',
      cost: 90, category: 'weapons',
      radius: 40, damage: 0, gopher: true, gopherTravel: 60,
    },
    'gopher-2': {
      name: 'Gopher Hole Mark 2', subcategory: 'Terrain Shapers', desc: 'Burrows deeper for a larger underground blast',
      cost: 200, category: 'weapons',
      radius: 65, damage: 0, gopher: true, gopherTravel: 100,
    },
    'gopher-3': {
      name: 'Gopher Hole Mark 3', subcategory: 'Terrain Shapers', desc: 'Maximum burrow depth and underground explosion',
      cost: 400, category: 'weapons',
      radius: 90, damage: 0, gopher: true, gopherTravel: 150,
    },
    'dirty-dan-1': {
      name: 'Dirty Dan', subcategory: 'Terrain Shapers', desc: 'Explosion scatters 10 terrain-raising dirt bombs',
      cost: 80, category: 'weapons',
      radius: 18, damage: 25, dirtyDan: true, dirtBombCount: 10, dirtBombRadius: 20,
      ejecta: { count: 0, maxHeightM: 0, dustFraction: 0 },
    },
    'dirty-dan-2': {
      name: 'Dirty Dan Mark 2', subcategory: 'Terrain Shapers', desc: 'Explosion scatters 15 terrain-raising dirt bombs',
      cost: 160, category: 'weapons',
      radius: 20, damage: 30, dirtyDan: true, dirtBombCount: 15, dirtBombRadius: 30,
      ejecta: { count: 0, maxHeightM: 0, dustFraction: 0 },
    },
    'dirty-dan-3': {
      name: 'Dirty Dan Mark 3', subcategory: 'Terrain Shapers', desc: 'Explosion scatters 20 terrain-raising dirt bombs',
      cost: 300, category: 'weapons',
      radius: 24, damage: 40, dirtyDan: true, dirtBombCount: 20, dirtBombRadius: 40,
      ejecta: { count: 0, maxHeightM: 0, dustFraction: 0 },
    },
    'dirty-dan-carpet-1': {
      name: "Dirty Dan's Carpet Bomb", subcategory: 'Terrain Shapers', desc: '3-warhead split, each scatters dirt bombs',
      cost: 250, category: 'weapons',
      warheads: 3, radius: 18, damage: 25, dirtyDan: true, dirtBombCount: 10, dirtBombRadius: 20,
    },
    'dirty-dan-carpet-2': {
      name: "Dirty Dan's Carpet Bomb Mark 2", subcategory: 'Terrain Shapers', desc: '5-warhead split, each scatters dirt bombs',
      cost: 450, category: 'weapons',
      warheads: 5, radius: 18, damage: 25, dirtyDan: true, dirtBombCount: 10, dirtBombRadius: 20,
    },
    // ── Parachute variants ──
    'chute-standard': {
      name: 'Parachute', subcategory: 'Parachutes', desc: 'Passive: reduces fall damage by 80% always',
      cost: 25, utility: true, category: 'defence', chute: true, chuteAlways: true, chuteReduction: 0.80
    },
    'chute-deluxe': {
      name: 'Deluxe Parachute', subcategory: 'Parachutes', desc: 'Passive: eliminates all fall damage',
      cost: 60, utility: true, category: 'defence', chute: true, chuteAlways: true, chuteReduction: 1.00
    },
    'chute-emergency': {
      name: 'Emergency Parachute', subcategory: 'Parachutes', desc: 'Passive: deploys only on lethal falls',
      cost: 40, utility: true, category: 'defence', chute: true, chuteOnLethal: true, chuteReduction: 0.50
    },
    'chute-smart': {
      name: 'Smart Parachute', subcategory: 'Parachutes', desc: 'Passive: deploys when HP drops below 10%',
      cost: 45, utility: true, category: 'defence', chute: true, chuteThreshold: 0.10, chuteReduction: 0.80
    },
    'chute-smart-deluxe': {
      name: 'Smart Parachute Mark 2', subcategory: 'Parachutes', desc: 'Passive: deploys when HP drops below 5%',
      cost: 80, utility: true, category: 'defence', chute: true, chuteThreshold: 0.05, chuteReduction: 1.00
    },
    // ── Utilities (not fired, applied to self) ──
    'fuel': {
      name: 'Fuel Can', subcategory: 'Mobility', desc: 'Allows tank repositioning before firing',
      cost: 30, utility: true, category: 'movement', moves: 60
    },
    'shield': {
      name: 'Shield', subcategory: 'Shields & Armour', desc: 'Absorbs 100 HP of incoming damage',
      cost: 100, utility: true, category: 'defence', shieldHp: 100
    },
    'deflector': {
      name: 'Deflector Shield', subcategory: 'Shields & Armour', desc: 'Absorbs 80 HP damage and deflects projectiles',
      cost: 180, utility: true, category: 'defence', shieldHp: 80, deflects: true
    },
    'battery': {
      name: 'Recharge Battery', subcategory: 'Shields & Armour', desc: 'Recharges shield by 50 HP',
      cost: 60, utility: true, category: 'defence', recharge: 50
    },
    'repair-kit': {
      name: 'Repair Kit', subcategory: 'Repair & Recovery', desc: 'Restores 5 HP directly to your tank',
      cost: 45, utility: true, category: 'defence', repairHp: 5
    },
    'repair-kit-super': {
      name: 'Super Repair Kit', subcategory: 'Repair & Recovery', desc: 'Restores full HP to your tank (100 HP)',
      cost: 540, utility: true, category: 'defence', repairHp: 100
    },
    // ── Fire Control Systems ──
    'fsc-spotter': {
      name: 'Ballistic Computer', subcategory: 'Fire Control Systems', desc: 'Calculates a rough firing solution',
      cost: 80, utility: true, category: 'fire-control',
      fsc: true, fscNoise: { wind: 15, pos: 75 }, fscTries: 20
    },
    'fsc-ballistic': {
      name: 'Ballistic Computer Mark 2', subcategory: 'Fire Control Systems', desc: 'Calculates an accurate firing solution',
      cost: 200, utility: true, category: 'fire-control',
      fsc: true, fscNoise: { wind: 5, pos: 25 }, fscTries: 50
    },
    'fsc-firecontrol': {
      name: 'Ballistic Computer Mark 3', subcategory: 'Fire Control Systems', desc: 'Calculates a near-perfect firing solution',
      cost: 500, utility: true, category: 'fire-control',
      fsc: true, fscNoise: { wind: 1, pos: 5 }, fscTries: 100
    },
    'self-destruct': {
      name: 'Self-Destruct', subcategory: 'Other', desc: 'Destroys own tank; denies enemy kill and score',
      cost: 0, unlimited: true, utility: true,
      category: 'defence', selfDestruct: true,
    },
  };

export function get(id) {
    return REGISTRY[id] || null;
  }

  // All weapons suitable for the shop (non-utility first, then utilities).
export function shopList() {
    return Object.entries(REGISTRY)
      .filter(([, w]) => !w.unlimited)
      .map(([id, w]) => ({ id, ...w }));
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

