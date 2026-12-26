// Scorched Again — Unit Tests
// Pure-function tests using Node.js built-in assert. No browser mocks needed.

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// Load source files in a minimal context (no DOM needed for pure functions)
function loadModule(filename) {
  let code = fs.readFileSync(path.join(ROOT, filename), 'utf8');
  // Strip ES module syntax for vm compatibility
  code = code.replace(/^export\s+default\s+/gm, '');
  code = code.replace(/^export\s+/gm, '');
  code = code.replace(/^import\s+.*?from\s+['"][^'"]*['"]\s*;?\s*$/gm, '');
  return code;
}

// Create a minimal sandbox that provides just enough for the modules to load
function createSandbox() {
  const sandbox = {
    Math: Math,
    console: console,
    parseInt: parseInt,
    parseFloat: parseFloat,
    Array: Array,
    Object: Object,
    Float32Array: Float32Array,
    Infinity: Infinity,
    NaN: NaN,
    // Stubs for DOM (not needed for pure functions but referenced at module level)
    document: {
      getElementById: () => ({ addEventListener: () => {}, classList: { add: () => {}, remove: () => {}, toggle: () => {} }, value: '', textContent: '', innerHTML: '' }),
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: () => ({ className: '', textContent: '', innerHTML: '', addEventListener: () => {}, appendChild: () => {}, classList: { add: () => {}, remove: () => {}, toggle: () => {} } }),
    },
    window: { addEventListener: () => {} },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    Date: Date,
    localStorage: { getItem: () => null, setItem: () => {} },
    alert: () => {},
    confirm: () => true,
  };
  return sandbox;
}

// Namespace assignments to append after stripping ES module syntax
const NAMESPACE_SHIMS = {
  'weapons.js': 'var Weapons = { get, shopList, damageAt, getPrice, setPriceOverride, clearPriceOverrides };',
  'terrain.js': 'var Terrain = { generate, drawGround, carve, fill, groundAt, profileNames, deposit };',
  'physics.js': 'var Physics = { simulate, splitAtApex, windLabel, windKmh, FIELD_WIDTH_M, FIELD_HEIGHT_M };',
  'ai.js':      'var AI = { choose, list, ARCHETYPES, isCovered, nearestObstacleX };',
  'shop.js':    'var Shop = { applyPayouts, buy, sell, consume, initialInventory, open };',
};

// Load core modules into sandbox
function loadCore() {
  const sandbox = createSandbox();
  const ctx = vm.createContext(sandbox);

  // Load in dependency order
  const files = ['weapons.js', 'terrain.js', 'physics.js', 'ai.js', 'shop.js'];
  for (const f of files) {
    let code = loadModule(f);
    // Append namespace shim so game.js-style Weapons.get() calls work in sandbox
    if (NAMESPACE_SHIMS[f]) code += '\n' + NAMESPACE_SHIMS[f];
    vm.runInContext(code, ctx, { filename: f });
  }

  return { ctx, sandbox };
}

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL: ${name}`);
    console.error(`        ${e.message}`);
  }
}

// ── Load modules ──────────────────────────────────────────────────────────────
const { ctx } = loadCore();
const Weapons = ctx.Weapons;
const Physics = ctx.Physics;
const Terrain = ctx.Terrain;
const Shop = ctx.Shop;
const AI = ctx.AI;

console.log('=== Unit Tests ===\n');

// ── Weapons.damageAt tests ──────────────────────────────────────────────────
console.log('Weapons.damageAt():');

test('baby-missile: full damage at distance 0', () => {
  const w = Weapons.get('baby-missile');
  assert.strictEqual(Weapons.damageAt(w, 0), w.damage);
});

test('baby-missile: zero damage at radius', () => {
  const w = Weapons.get('baby-missile');
  assert.strictEqual(Weapons.damageAt(w, w.radius), 0);
});

test('baby-missile: zero damage beyond radius', () => {
  const w = Weapons.get('baby-missile');
  assert.strictEqual(Weapons.damageAt(w, w.radius + 10), 0);
});

test('missile: half damage at half radius', () => {
  const w = Weapons.get('missile');
  const dmg = Weapons.damageAt(w, w.radius / 2);
  assert.strictEqual(dmg, Math.round(w.damage * 0.5));
});

test('nuke: full damage at ground zero', () => {
  const w = Weapons.get('nuke');
  assert.strictEqual(Weapons.damageAt(w, 0), w.damage);
});

test('deaths-head: linear falloff', () => {
  const w = Weapons.get('deaths-head');
  const dist = w.radius * 0.75;
  const expected = Math.round(w.damage * (1 - dist / w.radius));
  assert.strictEqual(Weapons.damageAt(w, dist), expected);
});

// Test all weapon types have expected properties
test('all weapons have required properties', () => {
  const shopItems = Weapons.shopList();
  assert.ok(shopItems.length > 0, 'shopList should not be empty');
  for (const w of shopItems) {
    assert.ok(w.name, `${w.id} should have a name`);
    assert.ok(typeof w.cost === 'number', `${w.id} should have numeric cost`);
  }
});

// ── Physics.simulate tests ──────────────────────────────────────────────────
console.log('\nPhysics.simulate():');

test('45-degree shot at power 100 lands roughly at expected range', () => {
  const canvasW = 1400;
  const canvasH = 800;
  const startX = 100;
  const startY = canvasH * 0.7; // somewhere on terrain
  let landX = null;

  Physics.simulate({
    x: startX, y: startY, angleDeg: 45, power: 100,
    wind: 0, gravity: 9.8,
    canvasWidth: canvasW, canvasHeight: canvasH,
    onStep(px, py) {
      if (py >= canvasH) { landX = px; return false; }
    }
  });

  // Expected range at 45 degrees: v^2/g = 90^2/9.8 ~ 826m
  // In pixels: 826 * (1400/1000) ~ 1156 px from start
  // But we start at 100px and shoot at 45 from an elevated position
  // Allow generous tolerance
  assert.ok(landX !== null, 'projectile should land');
  const range = landX - startX;
  assert.ok(range > 500, `range ${range} should be > 500 px`);
  assert.ok(range < 1800, `range ${range} should be < 1800 px`);
});

test('straight-up shot at power 50 lands near origin', () => {
  const canvasW = 1400;
  const canvasH = 800;
  const startX = 700;
  const startY = 700;
  let landX = null;

  Physics.simulate({
    x: startX, y: startY, angleDeg: 90, power: 50,
    wind: 0, gravity: 9.8,
    canvasWidth: canvasW, canvasHeight: canvasH,
    onStep(px, py) {
      if (py >= canvasH) { landX = px; return false; }
    }
  });

  assert.ok(landX !== null, 'projectile should land');
  const drift = Math.abs(landX - startX);
  assert.ok(drift < 10, `drift ${drift} should be < 10 (nearly straight up/down)`);
});

test('wind affects trajectory', () => {
  const canvasW = 1400;
  const canvasH = 800;
  let landNoWind = null;
  let landWind = null;

  Physics.simulate({
    x: 700, y: 700, angleDeg: 45, power: 80,
    wind: 0, gravity: 9.8,
    canvasWidth: canvasW, canvasHeight: canvasH,
    onStep(px, py) { if (py >= canvasH) { landNoWind = px; return false; } }
  });

  Physics.simulate({
    x: 700, y: 700, angleDeg: 45, power: 80,
    wind: 50, gravity: 9.8,
    canvasWidth: canvasW, canvasHeight: canvasH,
    onStep(px, py) { if (py >= canvasH) { landWind = px; return false; } }
  });

  assert.ok(landNoWind !== null && landWind !== null, 'both should land');
  assert.ok(landWind > landNoWind, `wind should push projectile right: ${landWind} > ${landNoWind}`);
});

// ── Terrain tests ───────────────────────────────────────────────────────────
console.log('\nTerrain.generate():');

const PROFILES = ['mountains', 'hilly', 'plains', 'canyon', 'chaos'];
const TW = 1400;
const TH = 800;

for (const profile of PROFILES) {
  test(`${profile}: generates correct length array`, () => {
    Terrain.generate(TW, TH, profile);
    // groundAt should return valid values for all columns
    for (let x = 0; x < TW; x += 100) {
      const y = Terrain.groundAt(x);
      assert.ok(typeof y === 'number', `groundAt(${x}) should be a number`);
      assert.ok(!isNaN(y), `groundAt(${x}) should not be NaN`);
    }
  });

  test(`${profile}: values in valid y range`, () => {
    Terrain.generate(TW, TH, profile);
    for (let x = 0; x < TW; x += 10) {
      const y = Terrain.groundAt(x);
      assert.ok(y >= 0, `groundAt(${x})=${y} should be >= 0`);
      assert.ok(y <= TH, `groundAt(${x})=${y} should be <= ${TH}`);
    }
  });
}

test('profileNames returns all 5 profiles', () => {
  const names = Terrain.profileNames();
  assert.strictEqual(names.length, 5);
  for (const p of PROFILES) {
    assert.ok(names.includes(p), `should include ${p}`);
  }
});

test('carve lowers terrain', () => {
  Terrain.generate(TW, TH, 'plains');
  const x = 700;
  const beforeY = Terrain.groundAt(x);
  Terrain.carve(x, beforeY, 50);
  const afterY = Terrain.groundAt(x);
  // groundAt returns canvas Y (increases downward); carving deepens the pit so Y increases
  assert.ok(afterY > beforeY, `carve should deepen terrain (Y increases): ${afterY} > ${beforeY}`);
});

test('fill raises terrain', () => {
  Terrain.generate(TW, TH, 'plains');
  const x = 700;
  const beforeY = Terrain.groundAt(x);
  // Fill centre above the surface so the top arc raises the ground level
  Terrain.fill(x, beforeY - 25, 50);
  const afterY = Terrain.groundAt(x);
  // Filling raises the surface so Y decreases (surface moves up on canvas)
  assert.ok(afterY < beforeY, `fill should raise terrain (Y decreases): ${afterY} < ${beforeY}`);
});

// ── Shop tests ──────────────────────────────────────────────────────────────
console.log('\nShop.buy() / Shop.sell() / Shop.consume():');

test('buy: deducts cash and adds inventory', () => {
  const player = { cash: 1000, inventory: {} };
  const result = Shop.buy(player, 'missile');
  assert.strictEqual(result, true);
  assert.strictEqual(player.inventory['missile'], 1);
  assert.strictEqual(player.cash, 1000 - Weapons.get('missile').cost);
});

test('buy: fails with insufficient cash', () => {
  const player = { cash: 5, inventory: {} };
  const result = Shop.buy(player, 'nuke');
  assert.strictEqual(result, false);
  assert.strictEqual(player.cash, 5);
});

test('buy: fails for unlimited weapon', () => {
  const player = { cash: 1000, inventory: {} };
  const result = Shop.buy(player, 'baby-missile');
  assert.strictEqual(result, false);
});

test('sell: returns half price and removes inventory', () => {
  const player = { cash: 500, inventory: { missile: 2 } };
  const result = Shop.sell(player, 'missile');
  assert.strictEqual(result, true);
  assert.strictEqual(player.inventory['missile'], 1);
  const price = Weapons.getPrice('missile');
  assert.strictEqual(player.cash, 500 + Math.floor(price / 2));
});

test('sell: last item removes key from inventory', () => {
  const player = { cash: 500, inventory: { missile: 1 } };
  Shop.sell(player, 'missile');
  assert.strictEqual(player.inventory['missile'], undefined);
});

test('sell: fails with no inventory', () => {
  const player = { cash: 500, inventory: {} };
  const result = Shop.sell(player, 'missile');
  assert.strictEqual(result, false);
});

test('consume: baby-missile always succeeds', () => {
  const player = { cash: 0, inventory: {} };
  const result = Shop.consume(player, 'baby-missile');
  assert.strictEqual(result, true);
});

test('consume: decrements inventory', () => {
  const player = { cash: 0, inventory: { nuke: 2 } };
  const result = Shop.consume(player, 'nuke');
  assert.strictEqual(result, true);
  assert.strictEqual(player.inventory['nuke'], 1);
});

test('consume: fails with no inventory', () => {
  const player = { cash: 0, inventory: {} };
  const result = Shop.consume(player, 'nuke');
  assert.strictEqual(result, false);
});

// ── AI tests ────────────────────────────────────────────────────────────────
console.log('\nAI.list():');

test('returns expected archetypes', () => {
  const list = AI.list();
  assert.ok(list.length >= 7, `should have at least 7 archetypes, got ${list.length}`);
  const ids = list.map(a => a.id);
  assert.ok(ids.includes('grunt'),      'should include grunt');
  assert.ok(ids.includes('ricochet'),   'should include ricochet');
  assert.ok(ids.includes('recruit'),    'should include recruit');
  assert.ok(ids.includes('wildcard'),   'should include wildcard');
  assert.ok(ids.includes('berserker'),  'should include berserker');
  assert.ok(ids.includes('wrecker'),    'should include wrecker');
  assert.ok(ids.includes('marksman'),   'should include marksman');
  assert.ok(ids.includes('random-cpu'), 'should include random-cpu');
  // Legacy personalities removed:
  assert.ok(!ids.includes('moron'),   'moron should be removed');
  assert.ok(!ids.includes('shooter'), 'shooter should be removed');
  assert.ok(!ids.includes('tosser'),  'tosser should be removed');
  assert.ok(!ids.includes('spoiler'), 'spoiler should be removed');
  assert.ok(!ids.includes('cyborg'),  'cyborg should be removed');
});

test('each archetype has id and label', () => {
  const list = AI.list();
  for (const a of list) {
    assert.ok(a.id, 'should have id');
    assert.ok(a.label, 'should have label');
  }
});

// ── Parachute weapon tests ─────────────────────────────────────────────────
console.log('\nParachute weapons:');

test('all parachute variants exist and have chute property', () => {
  const ids = ['chute-standard', 'chute-deluxe', 'chute-emergency', 'chute-smart', 'chute-smart-deluxe'];
  for (const id of ids) {
    const w = Weapons.get(id);
    assert.ok(w, `${id} should exist`);
    assert.ok(w.chute, `${id} should have chute property`);
    assert.ok(w.utility, `${id} should be a utility`);
    assert.strictEqual(w.category, 'defence', `${id} should be in defence category`);
  }
});

test('parachute chuteReduction ranges from 0.5 to 1.0', () => {
  const ids = ['chute-standard', 'chute-deluxe', 'chute-emergency', 'chute-smart', 'chute-smart-deluxe'];
  for (const id of ids) {
    const w = Weapons.get(id);
    assert.ok(w.chuteReduction >= 0.5, `${id} chuteReduction should be >= 0.5`);
    assert.ok(w.chuteReduction <= 1.0, `${id} chuteReduction should be <= 1.0`);
  }
});

// ── Mine weapon tests ──────────────────────────────────────────────────────
console.log('\nMine weapons:');

test('mine field variants have correct properties', () => {
  const ids = ['minefield-3-light', 'minefield-3-heavy', 'minefield-5-light', 'minefield-5-heavy'];
  for (const id of ids) {
    const w = Weapons.get(id);
    assert.ok(w, `${id} should exist`);
    assert.ok(w.mineField, `${id} should have mineField property`);
    assert.ok(w.mineCount >= 3, `${id} should have mineCount >= 3`);
    assert.ok(w.mineDamage > 0, `${id} should have positive mineDamage`);
    assert.ok(w.mineRadius > 0, `${id} should have positive mineRadius`);
    assert.ok(w.mineLifespan > 0, `${id} should have positive mineLifespan`);
  }
});

test('mine sweepers have sweep property and radius', () => {
  const ids = ['sweeper-s', 'sweeper-l'];
  for (const id of ids) {
    const w = Weapons.get(id);
    assert.ok(w, `${id} should exist`);
    assert.ok(w.sweep, `${id} should have sweep property`);
    assert.ok(w.sweepRadius > 0, `${id} should have positive sweepRadius`);
    assert.strictEqual(w.category, 'weapons', `${id} should be in weapons category`);
  }
});

// ── Weapon category tests ──────────────────────────────────────────────────
console.log('\nWeapon categories:');

test('all weapons have a category', () => {
  const all = Weapons.shopList();
  const validCats = ['weapons', 'terrain', 'defence', 'movement', 'utility', 'fire-control'];
  for (const w of all) {
    assert.ok(validCats.includes(w.category), `${w.id} should have valid category, got: ${w.category}`);
  }
});

test('baby-missile has weapons category', () => {
  const w = Weapons.get('baby-missile');
  assert.strictEqual(w.category, 'weapons');
});

// ── Bouncing Betty tests ───────────────────────────────────────────────────
console.log('\nBouncing Betty weapons:');

test('betty variants have betty and bettyP properties', () => {
  const ids = ['betty-s', 'betty-l', 'betty-chain', 'betty-super'];
  for (const id of ids) {
    const w = Weapons.get(id);
    assert.ok(w, `${id} should exist`);
    assert.ok(w.betty, `${id} should have betty property`);
    assert.ok(w.bettyP > 0 && w.bettyP < 1, `${id} bettyP should be between 0 and 1`);
  }
});

// ── Shop category grouping test ────────────────────────────────────────────
console.log('\nShop integration:');

test('shopList includes items from all major categories', () => {
  const items = Weapons.shopList();
  const cats = new Set(items.map(w => w.category));
  assert.ok(cats.has('weapons'), 'should have weapons category');
  assert.ok(cats.has('terrain'), 'should have terrain category');
  assert.ok(cats.has('defence'), 'should have defence category');
  assert.ok(cats.has('movement'), 'should have movement category');
});

// ── Results ─────────────────────────────────────────────────────────────────
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
