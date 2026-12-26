// Scorched Again — weapon registry
//
// Each weapon definition:
//   name      : display name
//   cost      : shop price in dollars (0 = free/unlimited)
//   unlimited : true  → no inventory limit (Baby Missile)
//   radius    : explosion/effect radius in pixels
//   damage    : HP damage at ground zero (falls off with distance)
//   warheads  : for MIRV — number of sub-projectiles
//   spread    : for Napalm — leaves burning columns
//   fill      : for Dirt Bomb — raises terrain instead of carving
//   utility   : true → goes to inventory, not fired; handled separately
//   shieldHp  : for shields
//   moves     : for fuel cans, pixels of tank movement

const REGISTRY = {
    'baby-missile': {
      name: 'Basic Tonk Round', cost: 0, unlimited: true, category: 'weapons',
      radius: 18, damage: 25,
      ejecta: { count: 28, maxHeightM: 120, dustFraction: 0.60 }
    },
    'missile': {
      name: 'High Explosive Tank Round', cost: 10, category: 'weapons',
      radius: 28, damage: 50
    },
    'baby-nuke': {
      name: 'Baby Nuke', cost: 60, category: 'weapons',
      radius: 55, damage: 90, mushroom: true
    },
    'nuke': {
      name: 'Nuke', cost: 200, category: 'weapons',
      radius: 110, damage: 180, mushroom: true
    },
    'mega-nuke': {
      name: 'Mega Nuke', cost: 600, category: 'weapons',
      radius: 200, damage: 320, mushroom: true
    },
    'mirv-3-light': {
      name: 'MIRV-3', cost: 180, category: 'weapons',
      warheads: 3, radius: 22, damage: 40
    },
    'mirv-3-heavy': {
      name: 'MIRV-3 (Heavy)', cost: 320, category: 'weapons',
      warheads: 3, radius: 32, damage: 70
    },
    'mirv-5-light': {
      name: 'MIRV-5', cost: 280, category: 'weapons',
      warheads: 5, radius: 20, damage: 35
    },
    'mirv-5-heavy': {
      name: 'MIRV-5 (Heavy)', cost: 480, category: 'weapons',
      warheads: 5, radius: 30, damage: 65
    },
    'napalm-s': {
      name: 'Napalm (Small)', cost: 80, category: 'weapons',
      napalm: true, napalmVolume: 800, napalmDmgPerPx: 0.08, napalmRadiusMPerPx: 4
    },
    'napalm': {
      name: 'Napalm', cost: 150, category: 'weapons',
      napalm: true, napalmVolume: 1800, napalmDmgPerPx: 0.10, napalmRadiusMPerPx: 5
    },
    'napalm-l': {
      name: 'Heavy Napalm', cost: 280, category: 'weapons',
      napalm: true, napalmVolume: 3500, napalmDmgPerPx: 0.12, napalmRadiusMPerPx: 6
    },
    'napalm-inferno': {
      name: 'Inferno', cost: 500, category: 'weapons',
      napalm: true, napalmVolume: 6000, napalmDmgPerPx: 0.15, napalmRadiusMPerPx: 7
    },
    'deaths-head': {
      name: 'Armageddon', cost: 750, category: 'weapons',
      radius: 220, damage: 400
    },
    'roller-s': {
      name: 'Pebble Roller', cost: 30, category: 'weapons',
      radius: 14, damage: 25, roller: true, rollerFriction: 0.025
    },
    'roller-m': {
      name: 'Roller', cost: 75, category: 'weapons',
      radius: 20, damage: 50, roller: true, rollerFriction: 0.015
    },
    'roller-l': {
      name: 'Boulder', cost: 180, category: 'weapons',
      radius: 30, damage: 90, roller: true, rollerFriction: 0.008
    },
    'roller-xl': {
      name: 'Avalanche', cost: 450, category: 'weapons',
      radius: 48, damage: 160, roller: true, rollerFriction: 0.004
    },
    'dirt-ball-s': {
      name: 'Dirt Ball', cost: 35, category: 'terrain',
      fill: true, radius: 30, damage: 0
    },
    'dirt-ball-l': {
      name: 'Heavy Dirt Ball', cost: 75, category: 'terrain',
      fill: true, radius: 55, damage: 0
    },
    'mud-bomb-s': {
      name: 'Muddy Mirtle', cost: 70, category: 'terrain',
      mudFlow: true, mudVolume: 1200, damage: 0
    },
    'mud-bomb-l': {
      name: 'Muddy Mirtle Mark 2', cost: 140, category: 'terrain',
      mudFlow: true, mudVolume: 2800, damage: 0
    },
    'digger-1': {
      name: 'Digger Mark 1', cost: 60, category: 'weapons',
      radius: 35, damage: 0, digger: true,
    },
    'digger-2': {
      name: 'Digger Mark 2', cost: 140, category: 'weapons',
      radius: 55, damage: 0, digger: true,
    },
    'digger-3': {
      name: 'Digger Mark 3', cost: 300, category: 'weapons',
      radius: 80, damage: 0, digger: true,
    },
    'bounce-round': {
      name: 'Bounce Round', cost: 25, category: 'weapons',
      radius: 20, damage: 40, bounce: true
    },
    // ── Bouncing Betty variants ──
    'betty-s': {
      name: 'Bouncing Betty', cost: 110, category: 'weapons',
      radius: 20, damage: 45, betty: true, bettyP: 0.75
    },
    'betty-l': {
      name: 'Heavy Betty', cost: 200, category: 'weapons',
      radius: 28, damage: 70, betty: true, bettyP: 0.75
    },
    'betty-chain': {
      name: 'Chain Betty', cost: 180, category: 'weapons',
      radius: 20, damage: 45, betty: true, bettyP: 0.82
    },
    'betty-super': {
      name: 'Super Betty', cost: 340, category: 'weapons',
      radius: 28, damage: 70, betty: true, bettyP: 0.82
    },
    // ── Mine Sweeper variants ──
    'sweeper-s': {
      name: 'Mine Sweeper', cost: 55, category: 'weapons', sweep: true, sweepRadius: 60
    },
    'sweeper-l': {
      name: 'Heavy Mine Sweeper', cost: 110, category: 'weapons', sweep: true, sweepRadius: 110
    },
    // ── Mine Field variants ──
    'minefield-3-light': {
      name: 'Light Mine Field', cost: 90, category: 'weapons', mineField: true, mineCount: 3, mineType: 'light', mineDamage: 55, mineRadius: 25, mineLifespan: 3
    },
    'minefield-3-heavy': {
      name: 'Heavy Mine Field', cost: 160, category: 'weapons', mineField: true, mineCount: 3, mineType: 'heavy', mineDamage: 95, mineRadius: 40, mineLifespan: 4
    },
    'minefield-5-light': {
      name: 'Light Mine Field (Wide)', cost: 130, category: 'weapons', mineField: true, mineCount: 5, mineType: 'light', mineDamage: 55, mineRadius: 25, mineLifespan: 3
    },
    'minefield-5-heavy': {
      name: 'Heavy Mine Field (Wide)', cost: 230, category: 'weapons', mineField: true, mineCount: 5, mineType: 'heavy', mineDamage: 95, mineRadius: 40, mineLifespan: 4
    },
    // ── Parachute variants ──
    'chute-standard': {
      name: 'Parachute', cost: 25, utility: true, category: 'defence', chute: true, chuteAlways: true, chuteReduction: 0.80
    },
    'chute-deluxe': {
      name: 'Deluxe Parachute', cost: 60, utility: true, category: 'defence', chute: true, chuteAlways: true, chuteReduction: 1.00
    },
    'chute-emergency': {
      name: 'Emergency Parachute', cost: 40, utility: true, category: 'defence', chute: true, chuteOnLethal: true, chuteReduction: 0.50
    },
    'chute-smart': {
      name: 'Smart Parachute', cost: 45, utility: true, category: 'defence', chute: true, chuteThreshold: 0.10, chuteReduction: 0.80
    },
    'chute-smart-deluxe': {
      name: 'Smart Parachute Mark 2', cost: 80, utility: true, category: 'defence', chute: true, chuteThreshold: 0.05, chuteReduction: 1.00
    },
    // ── Utilities (not fired, applied to self) ──
    'fuel': {
      name: 'Fuel Can', cost: 30, utility: true, category: 'movement', moves: 60
    },
    'shield': {
      name: 'Shield', cost: 100, utility: true, category: 'defence', shieldHp: 100
    },
    'deflector': {
      name: 'Deflector Shield', cost: 180, utility: true, category: 'defence', shieldHp: 80, deflects: true
    },
    'battery': {
      name: 'Recharge Battery', cost: 60, utility: true, category: 'defence', recharge: 50
    },
    'repair-kit': {
      name: 'Repair Kit', cost: 45, utility: true, category: 'defence', repairHp: 5
    },
    'repair-kit-super': {
      name: 'Super Repair Kit', cost: 540, utility: true, category: 'defence', repairHp: 100
    },
    // ── Fire Control Systems ──
    'fsc-spotter': {
      name: 'Ballistic Computer', cost: 80, utility: true, category: 'fire-control',
      fsc: true, fscNoise: { wind: 15, pos: 75 }, fscTries: 20
    },
    'fsc-ballistic': {
      name: 'Ballistic Computer Mark 2', cost: 200, utility: true, category: 'fire-control',
      fsc: true, fscNoise: { wind: 5, pos: 25 }, fscTries: 50
    },
    'fsc-firecontrol': {
      name: 'Ballistic Computer Mark 3', cost: 500, utility: true, category: 'fire-control',
      fsc: true, fscNoise: { wind: 1, pos: 5 }, fscTries: 100
    },
    'self-destruct': {
      name: 'Self-Destruct', cost: 0, unlimited: true, utility: true,
      category: 'defence', selfDestruct: true,
    },
    'gopher-1': {
      name: 'Gopher Hole Mark 1', cost: 90, category: 'weapons',
      radius: 40, damage: 0, gopher: true, gopherTravel: 60,
    },
    'gopher-2': {
      name: 'Gopher Hole Mark 2', cost: 200, category: 'weapons',
      radius: 65, damage: 0, gopher: true, gopherTravel: 100,
    },
    'gopher-3': {
      name: 'Gopher Hole Mark 3', cost: 400, category: 'weapons',
      radius: 90, damage: 0, gopher: true, gopherTravel: 150,
    },
    'dirty-dan-1': {
      name: 'Dirty Dan', cost: 80, category: 'weapons',
      radius: 18, damage: 25, dirtyDan: true, dirtBombCount: 10, dirtBombRadius: 20,
      ejecta: { count: 0, maxHeightM: 0, dustFraction: 0 },
    },
    'dirty-dan-2': {
      name: 'Dirty Dan Mark 2', cost: 160, category: 'weapons',
      radius: 20, damage: 30, dirtyDan: true, dirtBombCount: 15, dirtBombRadius: 30,
      ejecta: { count: 0, maxHeightM: 0, dustFraction: 0 },
    },
    'dirty-dan-3': {
      name: 'Dirty Dan Mark 3', cost: 300, category: 'weapons',
      radius: 24, damage: 40, dirtyDan: true, dirtBombCount: 20, dirtBombRadius: 40,
      ejecta: { count: 0, maxHeightM: 0, dustFraction: 0 },
    },
    'dirty-dan-carpet-1': {
      name: "Dirty Dan's Carpet Bomb", cost: 250, category: 'weapons',
      warheads: 3, radius: 18, damage: 25, dirtyDan: true, dirtBombCount: 10, dirtBombRadius: 20,
    },
    'dirty-dan-carpet-2': {
      name: "Dirty Dan's Carpet Bomb Mark 2", cost: 450, category: 'weapons',
      warheads: 5, radius: 18, damage: 25, dirtyDan: true, dirtBombCount: 10, dirtBombRadius: 20,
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

