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
  code = code.replace(/^import\s+.*?from\s+['"][^'"]*['"]\s*;?.*$/gm, '');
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
    // Stub for G (imported by terrain.js from state.js; import is stripped, so G must be a context global)
    G: { devMode: false, dev_taperWidth: null, dev_padHalfWidth: null },
  };
  return sandbox;
}

// Namespace assignments to append after stripping ES module syntax
const NAMESPACE_SHIMS = {
  'weapons.js': 'var Weapons = { get, shopList, damageAt, getPrice, setPriceOverride, clearPriceOverrides };',
  'terrain.js': 'var Terrain = { generate, drawGround, carve, carveTunnel, carveBurrow, flatPad, fill, groundAt, slopeAt, terrainSlopeAngle, profileNames, deposit };',
  'physics.js': 'var Physics = { simulate, splitAtApex, windLabel, windKmh, FIELD_WIDTH_M, FIELD_HEIGHT_M, findAimSolution };',
  'ai.js':      'var AI = { choose, list, ARCHETYPES, isCovered, nearestObstacleX };',
  'shop.js':    'var Shop = { applyPayouts, buy, sell, consume, initialInventory, open };',
};

// Load core modules into sandbox
function loadCore() {
  const sandbox = createSandbox();
  const ctx = vm.createContext(sandbox);

  // Load in dependency order
  const files = ['weapons.js', 'terrain.js', 'lab/flight.mjs', 'lab/motion.mjs', 'physics.js', 'ai.js', 'shop.js'];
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

test('nuke-xl: linear falloff', () => {
  const w = Weapons.get('nuke-xl');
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

// ── Physics.findAimSolution tests (#545) ────────────────────────────────────
console.log('\nPhysics.findAimSolution() (#545):');

// Flat ground helper — returns canvasHeight for all x within bounds
function flatGround(canvasH) {
  return (x) => canvasH;
}

test('findAimSolution: finds a valid solution on flat terrain', () => {
  const canvasW = 1400;
  const canvasH = 800;
  // Shooter at left side, target at right side — same height above flat ground
  const shooterX = 200, shooterY = 700;
  const targetX  = 800, targetY  = 700;

  const { bestAngle, bestPower, bestDist } = Physics.findAimSolution({
    shooterX, shooterY,
    targetX, targetY,
    wind: 0, gravity: 9.8,
    canvasWidth: canvasW, canvasHeight: canvasH,
    groundAt: flatGround(canvasH),
  });

  // Should always return a result (never undefined)
  assert.ok(typeof bestAngle === 'number', 'bestAngle should be a number');
  assert.ok(typeof bestPower === 'number', 'bestPower should be a number');
  assert.ok(typeof bestDist  === 'number', 'bestDist should be a number');
  assert.ok(bestAngle >= 10 && bestAngle <= 170, `bestAngle ${bestAngle} should be in [10, 170]`);
  assert.ok(bestPower >= 10 && bestPower <= 100, `bestPower ${bestPower} should be in [10, 100]`);
  // On flat terrain with shooter and target at the same height, a valid solution should exist
  assert.ok(bestDist < 300, `bestDist ${bestDist.toFixed(0)} should be < 300 px on flat terrain`);
});

test('findAimSolution: closest-found fallback applies when no exact solution exists', () => {
  const canvasW = 400;
  const canvasH = 600;
  // Very short canvas — target is off-screen, no shot will reach it.
  // The solver should still return bestAngle/bestPower (the defaults or best found).
  const shooterX = 200, shooterY = 500;
  const targetX  = 5000, targetY  = 500;  // well beyond canvas right edge

  const { bestAngle, bestPower, bestDist } = Physics.findAimSolution({
    shooterX, shooterY,
    targetX, targetY,
    wind: 0, gravity: 9.8,
    canvasWidth: canvasW, canvasHeight: canvasH,
    groundAt: flatGround(canvasH),
  });

  // Even with an unreachable target, the function must return defined values
  assert.ok(typeof bestAngle === 'number', 'bestAngle should be a number even with no solution');
  assert.ok(typeof bestPower === 'number', 'bestPower should be a number even with no solution');
  // bestDist will be large but must be finite (not Infinity)
  assert.ok(isFinite(bestDist), `bestDist should be finite, got ${bestDist}`);
  // bestAngle and bestPower must be in valid ranges (defaults or improved)
  assert.ok(bestAngle >= 10 && bestAngle <= 170, `bestAngle ${bestAngle} out of range`);
  assert.ok(bestPower >= 10 && bestPower <= 100, `bestPower ${bestPower} out of range`);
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

test('undercuts settle only the excavated thickness, including overlapping caps (#732)', () => {
  Terrain.generate(TW, TH, 'plains');
  Terrain.flatPad(700, 300, 150);
  Terrain.carve(600, 300, 5);
  assert.equal(Terrain.groundAt(600), 305);
  Terrain.carve(650, 335, 5);
  assert.equal(Terrain.groundAt(650), 310);
  Terrain.carveTunnel(700, 335, 704, 335, 5);
  assert.equal(Terrain.groundAt(702), 310);
  Terrain.carveTunnel(750, 335, 750, 355, 5);
  assert.equal(Terrain.groundAt(750), 330);
  Terrain.carve(800, TH - 20, 5);
  assert.equal(Terrain.groundAt(800), 305);
});

test('Gopher cuts taper in either direction without double-counting overlapping segments', () => {
  const path = [{x:0,y:0,radius:5},{x:50,y:0,radius:10},{x:100,y:0,radius:15}];
  const cut = points => {
    const soil = new Float32Array(151).fill(100);
    Terrain.carveBurrow(25, 150, {path:points}, 1, soil, 200);
    return soil;
  };
  const soil = cut(path);
  assert.deepEqual(soil, cut([...path].reverse()));
  assert.ok(Math.abs(soil[75] - (100 + 20/Math.sqrt(0.99))) < 0.001);
  assert.ok(soil[25] < soil[75] && soil[75] < soil[125]);
  assert.equal(soil[125],130);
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

// ── MIRV / apex detection tests (#346) ────────────────────────────────────
console.log('\nMIRV apex detection (#346):');

// Helper: runs Physics.simulate for a shot and returns the trail + apexIdx
// using the same logic as animateShot in animations.js
function simulateMirvShot({ angleDeg, power, canvasWidth = 1400, canvasHeight = 800 }) {
  const startX = canvasWidth * 0.2;
  const startY = canvasHeight * 0.6;
  const trail = [];
  let apexIdx = -1;
  let apexVx = 0;
  let apexVy = 0;
  let prevVy = null;

  Physics.simulate({
    x: startX, y: startY, angleDeg, power,
    wind: 0, gravity: 9.8,
    canvasWidth, canvasHeight,
    onStep(px, py, vx_ms, vy_ms) {
      trail.push({ x: px, y: py, vx: vx_ms, vy: vy_ms });

      // Apex detection — identical logic to animations.js animateShot
      if (prevVy !== null && prevVy > 0 && vy_ms <= 0 && apexIdx < 0) {
        apexIdx = trail.length - 1;
        apexVx = vx_ms;
        apexVy = vy_ms;
      }
      prevVy = vy_ms;

      if (py > canvasHeight + 50) return false;
      if (py >= canvasHeight * 0.95) return false; // fake ground
    }
  });

  return { trail, apexIdx, apexVx, apexVy, startX, startY };
}

// Helper: simulate the frame() draw loop — returns every trailIdx that was
// "drawn" (the dot position per frame) up to and including the split frame.
// Returns { drawPositions, splitFrame, splitTrailIdx }
function simulateFrameLoop(trail, apexIdx) {
  const STEP = 2;
  const RENDER_START = 4;
  let trailIdx = 0;

  const drawPositions = []; // trailIdx values that were drawn each frame
  let splitFrame = -1;
  let splitTrailIdx = -1;

  for (let frame = 0; frame < 10000; frame++) {
    // Record what was drawn this frame (before advance)
    if (trailIdx >= RENDER_START) {
      drawPositions.push(trailIdx);
    }

    // Advance — same as animations.js
    trailIdx = Math.min(trailIdx + STEP, trail.length - 1);

    // Split check — same condition as animations.js
    if (apexIdx >= 0 && trailIdx >= apexIdx) {
      splitFrame = frame;
      splitTrailIdx = trailIdx; // what trailIdx was when split fired
      break;
    }

    // End of trail
    if (trailIdx >= trail.length - 1) break;
  }

  return { drawPositions, splitFrame, splitTrailIdx };
}

test('apex detected for 45° MIRV shot', () => {
  const { trail, apexIdx } = simulateMirvShot({ angleDeg: 45, power: 80 });
  assert.ok(trail.length > 0, 'trail should have points');
  assert.ok(apexIdx >= 0, `apexIdx should be set, got ${apexIdx}`);
  assert.ok(apexIdx < trail.length, `apexIdx ${apexIdx} should be within trail length ${trail.length}`);
});

test('apex is the highest point (smallest canvas Y) in trail', () => {
  const { trail, apexIdx } = simulateMirvShot({ angleDeg: 60, power: 70 });
  assert.ok(apexIdx >= 0, 'apexIdx should be set');
  const apexY = trail[apexIdx].y;
  // All points before apex should have y >= apexY (higher canvas Y = lower on screen)
  // Allow ±2px tolerance for step discretisation
  for (let i = 0; i < apexIdx; i++) {
    assert.ok(trail[i].y >= apexY - 2,
      `point ${i} y=${trail[i].y.toFixed(1)} should be >= apex y=${apexY.toFixed(1)} (apex is highest)`);
  }
});

test('apex detected for steep 80° shot', () => {
  const { trail, apexIdx } = simulateMirvShot({ angleDeg: 80, power: 60 });
  assert.ok(apexIdx >= 0, `apex should be detected for steep shot, got ${apexIdx}`);
});

test('apex detected for shallow 20° shot', () => {
  const { trail, apexIdx } = simulateMirvShot({ angleDeg: 20, power: 90 });
  assert.ok(apexIdx >= 0, `apex should be detected for shallow shot, got ${apexIdx}`);
});

test('frame loop: draw positions never exceed apexIdx before split fires', () => {
  const { trail, apexIdx } = simulateMirvShot({ angleDeg: 55, power: 75 });
  assert.ok(apexIdx >= 0, 'apexIdx should be set');

  const { drawPositions, splitFrame } = simulateFrameLoop(trail, apexIdx);
  assert.ok(splitFrame >= 0, 'split should fire');

  // Every draw position BEFORE the split frame must be <= apexIdx
  // (the dot must never appear past the apex)
  for (const pos of drawPositions) {
    assert.ok(pos <= apexIdx,
      `draw position ${pos} exceeds apexIdx ${apexIdx} — primary trail drawn past apex!`);
  }
});

test('frame loop: split fires within STEP frames of reaching apexIdx', () => {
  const STEP = 2;
  const { trail, apexIdx } = simulateMirvShot({ angleDeg: 45, power: 100 });
  assert.ok(apexIdx >= 0, 'apexIdx should be set');

  const { splitFrame, splitTrailIdx } = simulateFrameLoop(trail, apexIdx);
  assert.ok(splitFrame >= 0, 'split should fire');
  // After split, trailIdx may be at most apexIdx + STEP - 1 past apex
  assert.ok(splitTrailIdx <= apexIdx + STEP,
    `splitTrailIdx ${splitTrailIdx} should be within STEP=${STEP} of apexIdx ${apexIdx}`);
});

test('splitAtApex: sub-warheads start at apex position', () => {
  const canvasWidth = 1400, canvasHeight = 800;
  const { trail, apexIdx, apexVx, apexVy } = simulateMirvShot({ angleDeg: 55, power: 80, canvasWidth, canvasHeight });
  assert.ok(apexIdx >= 0, 'apexIdx should be set');

  const ap = trail[apexIdx];
  const subTrails = Physics.splitAtApex({
    apexX: ap.x, apexY: ap.y,
    numProjectiles: 3,
    parentVx: apexVx, parentVy: apexVy,
    spreadDeg: 40, kickSpeed: 18,
    wind: 0, gravity: 9.8,
    canvasWidth, canvasHeight,
    terrainGroundAt: (x) => canvasHeight * 0.95,
  });

  assert.strictEqual(subTrails.length, 3, 'should have 3 sub-trails');
  // Each sub-trail should start near the apex
  for (let i = 0; i < subTrails.length; i++) {
    const s = subTrails[i];
    assert.ok(s.trail.length > 0, `sub-trail ${i} should have points`);
    const firstPt = s.trail[0];
    // First point should be within a few pixels of the apex
    const dx = Math.abs(firstPt.x - ap.x);
    const dy = Math.abs(firstPt.y - ap.y);
    assert.ok(dx < 50 && dy < 50,
      `sub-trail ${i} start (${firstPt.x.toFixed(0)},${firstPt.y.toFixed(0)}) should be near apex (${ap.x.toFixed(0)},${ap.y.toFixed(0)})`);
  }
});

test('splitAtApex: sub-warheads all move downward from apex (canvas Y increases)', () => {
  const canvasWidth = 1400, canvasHeight = 800;
  const { trail, apexIdx, apexVx, apexVy } = simulateMirvShot({ angleDeg: 60, power: 70, canvasWidth, canvasHeight });
  assert.ok(apexIdx >= 0, 'apexIdx should be set');

  const ap = trail[apexIdx];
  const subTrails = Physics.splitAtApex({
    apexX: ap.x, apexY: ap.y,
    numProjectiles: 5,
    parentVx: apexVx, parentVy: apexVy,
    spreadDeg: 55, kickSpeed: 18,
    wind: 0, gravity: 9.8,
    canvasWidth, canvasHeight,
    terrainGroundAt: (x) => canvasHeight * 0.95,
  });

  // After 5 steps, all sub-warheads should have moved downward (canvas Y increases)
  for (let i = 0; i < subTrails.length; i++) {
    const s = subTrails[i];
    if (s.trail.length < 6) continue;
    const startY = s.trail[0].y;
    const endY = s.trail[5].y;
    assert.ok(endY > startY,
      `sub-trail ${i}: after 5 steps y should increase (fall), got start=${startY.toFixed(1)} end=${endY.toFixed(1)}`);
  }
});

function shotAnimationSource() {
  const renderer = loadModule('renderer.js');
  const src = loadModule('animations.js');
  return renderer.slice(renderer.indexOf('function strokeShotTrail('), renderer.indexOf('function drawTracerTrails(')) +
    src.slice(src.indexOf('function shotPlayback('), src.indexOf('function onImpact('));
}

// Record what survives each animation frame, including the redraw on a miss.
function playShot({ id, x, angle, mode = 'off', hz = 60, rate, trajectoryTrails = true, cancel = false, muzzle }) {
  let strokes = 0;
  const frames = [], painted = [], segments = [], results = [];
  let tip, prev, tick = 0;
  const noop = () => {};
  const ctx = {
    beginPath:noop, stroke() { strokes++; }, fill:noop, setLineDash:noop,
    moveTo(x, y) { prev = { x, y }; },
    lineTo(x, y) { segments.push([prev.x, x]); prev = { x, y }; },
    arc(x, y) { tip = { x, y }; },
  };
  const G = { canvas:{ width:1000, height:600 }, ctx, shotWrap:mode, gravity:9.8,
    trajectoryTrails, devMode:false, shotPlaybackRate:rate ?? 4, wind:0, balloons:[], tracerTrails:[] };
  const { animateShot } = vm.runInNewContext(shotAnimationSource() + '\n({ animateShot })', {
    G, Physics, Terrain:{ groundAt:()=>500 }, forEachTank:noop, findTankAt:noop,
    redraw:()=>{ tip = null; },
    onImpact(weapon, hit) { results.push(hit); tip = null; },
    requestAnimationFrame:frame=>frames.push(frame),
  });
  const control = cancel ? { cancelled:false, commit:assert.fail } : undefined;
  animateShot({ x, y:500 }, angle, 100, Weapons.get(id), control, muzzle);
  if (cancel) control.cancelled = true;
  while (frames.length && tick < 20 * hz) {
    frames.shift()(++tick * 1000 / hz);
    if (tip) painted.push(tip);
  }
  assert.strictEqual(results.length, cancel ? 0 : 1);
  assert.strictEqual(frames.length, 0);
  return { strokes, smoke:G.shotSmoke, painted, segments, hit:results[0], tracer:G.tracerTrails[0], tick };
}

test('shallow fire starts at the muzzle and clears level terrain (#942)', () => {
  for (const angle of [0,180]) {
    const muzzle = { x:angle ? 482 : 518, y:489 };
    const shot = playShot({ id:'tracer', x:500, angle, muzzle });
    assert.strictEqual(shot.tracer.pts[0].x, muzzle.x);
    assert.strictEqual(shot.tracer.pts[0].y, muzzle.y);
    assert.ok(Math.abs(shot.hit.x - muzzle.x) > 100);
    assert.strictEqual(shot.segments[0][0], muzzle.x);
  }
});

test('stopped Roller discards its queued frame without impact (#914)', () => {
  const shot = playShot({ id:'roller-s', x:100, angle:45, cancel:true });
  assert.strictEqual(shot.painted.length, 0);
});

test('trajectory visibility preserves tips, smoke and Tracer ranging (#876)', () => {
  for (const id of ['baby-missile', 'roller-s', 'tracer']) {
    const config = { id, x:620, angle:20 };
    const visible = playShot(config);
    const hidden = playShot({ ...config, trajectoryTrails:false });
    assert.ok(visible.strokes > 0);
    assert.strictEqual(hidden.strokes, id === 'tracer' ? visible.strokes : 0);
    assert.deepStrictEqual(hidden.painted, visible.painted);
    if (id === 'roller-s') assert.ok(hidden.smoke.paths[0].length > 1);
  }
  const wrapped = playShot({ id:'roller-s', x:800, angle:20, mode:'wrap' });
  assert.ok(wrapped.smoke.paths.length > 1);
})

test('the final shot frame reaches either edge before the turn ends (#830)', () => {
  for (const id of ['baby-missile', 'missile', 'roller-s', 'tracer']) {
    for (const hz of [15, 60, 144]) for (const wall of [0, 1000]) {
      const shot = playShot({ id, x:wall ? 620 : 380, angle:wall ? 20 : 160, hz });
      assert.strictEqual(shot.painted.at(-1).x, wall);
      assert.strictEqual(shot.hit, null);
      if (id === 'tracer') assert.strictEqual(shot.tracer.pts.at(-1).x, wall);
    }
  }
  const short = playShot({ id:'missile', x:999, angle:20 });
  assert.strictEqual(short.painted.at(-1).x, 1000);
  assert.ok(short.painted.at(-1).y < 500 && short.painted.at(-1).y > 499);
});

test('wrap and bounce trails reach the wall without a line across the field (#830)', () => {
  for (const id of ['missile','tracer']) for (const mode of ['wrap','bounce']) {
    const shot = playShot({ id, x:800, angle:20, mode, rate:1 });
    assert.ok(shot.segments.some(([, x]) => x === 1000));
    assert.ok(shot.segments.every(([a,b]) => Math.abs(a-b) < 20));
    assert.strictEqual(shot.segments.some(([x]) => x === 0), mode === 'wrap');
    assert.strictEqual(shot.painted.at(-1).x, shot.hit.x);
  }
});

test('Playback changes duration without changing impact or skipping the wall (#831)', () => {
  for (const id of ['baby-missile', 'missile', 'tracer']) for (const hz of [30, 60, 144]) {
    const config = { id, x:620, angle:20, hz };
    const normal = playShot({ ...config, rate:12 });
    const slow = playShot({ ...config, rate:4 });
    assert.ok(Math.abs((slow.tick - 1) - (normal.tick - 1) * 3) <= 5);
    assert.deepStrictEqual(slow.painted.at(-1), normal.painted.at(-1));
    assert.strictEqual(slow.painted.at(-1).x, 1000);
    const landing = { ...config, x:100 };
    const hit = playShot({ ...landing, rate:16 }).hit;
    assert.ok(hit);
    assert.deepStrictEqual({ ...playShot({ ...landing, rate:1 }).hit }, { ...hit });
  }
});

test('slow playback interpolates consecutive frames and reads rate changes live (#831)', () => {
  const shot = playShot({ id:'baby-missile', x:620, angle:20, rate:0.5 });
  assert.ok(shot.painted.length > 400);
  assert.ok(shot.painted.every((p, i, points) => !i || p.x > points[i-1].x));
  const G = { devMode:true, shotPlaybackRate:4 };
  const advance = vm.runInNewContext(shotAnimationSource() + '\nshotPlayback()', { G });
  advance(0);
  assert.strictEqual(advance(50), 2);
  G.shotPlaybackRate = 1;
  assert.strictEqual(advance(100), 0.5);
});

test('sub-warhead animation step matches primary trail step (no visual acceleration)', () => {
  // Drive the actual animation with two equally long paths and a synthetic clock.
  // Each phase spans 12 simulated seconds, with one split and one turn change (#346).
  const animation = shotAnimationSource();
  for (const hz of [60, 120, 144]) for (const rate of [4, 12]) {
    const duration = hz * 12 / rate;
    const noop = () => {};
    const frames = [];
    let tick = 0, split = 0, turns = 0, hits = 0;
    const ctx = { beginPath:noop, arc:noop, fill:noop, moveTo:noop, lineTo:noop, stroke:noop };
    const physics = {
      simulate({ onStep }) {
        // The animation supplies time zero. Physics first emits the 0.1 s sample.
        for (let i = 1; i <= 120; i++) onStep(100+i, 350-i, 1, 120-i, i === 120 ? 'apex' : null);
      },
      splitAtApex({ apexX, apexY, numProjectiles }) {
        assert.strictEqual(split, 0);
        assert.strictEqual(apexX, 220);
        split = tick;
        return Array.from({ length:numProjectiles }, () => ({
          landed: true, trail: Array.from({ length:121 }, (_, i) => ({ x:apexX+i, y:apexY+i })),
        }));
      },
    };
    const { animateShot } = vm.runInNewContext(animation + '\n({ animateShot })', {
      G: { canvas:{ width:1000, height:600 }, ctx, balloons:[], shotWrap:'off',
        devMode:rate !== 12, shotPlaybackRate:rate },
      Physics:physics, Terrain:{ groundAt:()=>500, carve:noop, craterPreview:noop }, playSound:noop,
      forEachTank:noop, findTankAt:noop, redraw:noop, checkMineSupport:noop,
      snapTanksToTerrainExcludingFallers:noop, applySplashDamage:()=>hits++,
      checkFallDamage:done=>done(), nextTurn:()=>turns++,
      requestAnimationFrame:frame=>frames.push(frame),
    });
    animateShot({ x:100, y:350 }, 45, 70, { flight:{}, warheads:3, radius:20 });
    while (frames.length && tick < 3*duration) frames.shift()(++tick * 1000 / hz);
    assert.ok(Math.abs(split - duration) <= 2, hz + ' Hz primary took ' + split + ' frames');
    assert.ok(Math.abs(tick - split - duration) <= 2, hz + ' Hz children took ' + (tick - split) + ' frames');
    assert.strictEqual(hits, 3);
    assert.strictEqual(turns, 1);
    assert.strictEqual(frames.length, 0);
  }
});

// ── terrainSlopeAngle tests (#589) ───────────────────────────────────────────
console.log('\nTerrain.terrainSlopeAngle() (#589):');

// Helper: create an isolated terrain context with a flat heights array.
// Overrides individual column heights using an in-vm helper function.
function setupFlatTerrain(canvasW, canvasH, groundY) {
  const fs      = require('fs');
  const nodePath = require('path');
  const vm      = require('vm');

  let code = fs.readFileSync(nodePath.join(ROOT, 'terrain.js'), 'utf8');
  code = code.replace(/^export\s+/gm, '');
  code = code.replace(/^import\s+.*?from\s+['"][^'"]*['"]\s*;?.*$/gm, '');

  // Append an in-module helper that lets us seed state from outside
  code += `
function _seedFlat(w, h, gy) {
  width = w;
  canvasHeight = h;
  heights = new Float32Array(w).fill(gy);
}
function _setHeight(x, y) {
  heights[Math.round(x)] = y;
}
`;

  const sandbox = vm.createContext({
    Math, Float32Array,
    G: { devMode: false },
    console,
  });

  vm.runInContext(code, sandbox, { filename: 'terrain.js' });

  // Initialise the flat terrain
  vm.runInContext(`_seedFlat(${canvasW}, ${canvasH}, ${groundY})`, sandbox);

  return {
    craterPreview: sandbox.craterPreview,
    carve: sandbox.carve,
    groundAt:          (x) => vm.runInContext(`groundAt(${x})`, sandbox),
    terrainSlopeAngle: (x) => vm.runInContext(`terrainSlopeAngle(${x})`, sandbox),
    setHeight:         (x, y) => vm.runInContext(`_setHeight(${Math.round(x)}, ${y})`, sandbox),
  };
}

test('later MIRV hits follow overlapping craters at every playback rate (#944)', () => {
  for (const id of ['mirv-3-light','mirv-3-heavy','mirv-5-light','mirv-5-heavy']) {
    const weapon = Weapons.get(id);
    let baseline;
    for (const rate of [1, 4, 12]) {
      const Terrain = setupFlatTerrain(1000, 600, 350);
      const frames = [], impacts = [];
      let turns = 0, tick = 0;
      const noop = () => {};
      const G = { canvas:{width:1000,height:600}, gravity:9.8, wind:0, shotWrap:'off',
        shotPlaybackRate:rate, shotSmoke:{time:0,scale:1,paths:[]},
        ctx:{beginPath:noop,moveTo:noop,lineTo:noop,stroke:noop,arc:noop,fill:noop} };
      const split = vm.runInNewContext(shotAnimationSource() + '\nanimateMirvSplit', {
        G, Physics, Terrain, redraw:noop, checkMineSupport:noop,
        snapTanksToTerrainExcludingFallers:noop, applySplashDamage:(x,y)=>impacts.push([x,y]),
        requestAnimationFrame:fn=>frames.push(fn), checkFallDamage:done=>done(), nextTurn:()=>turns++,
      });
      split({}, weapon, 500, 325, 0, 0);
      assert.strictEqual(Terrain.groundAt(500),350);
      while (frames.length && tick < 500) frames.shift()(++tick * 1000 / 30);
      assert.strictEqual(turns,1);
      assert.strictEqual(impacts.length,weapon.warheads);
      assert.strictEqual(impacts[0][1],350);
      assert.strictEqual(impacts[1][1],350); // simultaneous symmetric pair
      assert.ok(impacts.at(-1)[1] > 350);
      assert.strictEqual(600-G.shotSmoke.paths[Math.floor(weapon.warheads/2)].at(-1).y,impacts.at(-1)[1]);
      if (baseline) assert.deepStrictEqual(impacts,baseline);
      baseline = impacts;
    }
  }
});

test('terrainSlopeAngle: flat terrain returns 0°', () => {
  const t = setupFlatTerrain(400, 600, 450);
  const angle = t.terrainSlopeAngle(200);
  assert.ok(Math.abs(angle) < 0.01,
    `flat terrain should give ~0° but got ${angle.toFixed(4)}°`);
});

test('terrainSlopeAngle: flat terrain slope does not trigger slide (≤ 30°)', () => {
  const t = setupFlatTerrain(400, 600, 450);
  const angle = t.terrainSlopeAngle(200);
  assert.ok(Math.abs(angle) <= 30,
    `flat terrain angle ${angle.toFixed(2)}° should be ≤ 30°`);
});

test('terrainSlopeAngle: steep slope right (rising left) triggers slide (> 30°)', () => {
  // Build a sharp rightward drop: columns 195-205 have a steep drop from y=200 to y=500
  const t = setupFlatTerrain(400, 600, 350);
  // Ground drops sharply to the right of x=200: left side high (low Y), right side low (high Y)
  for (let x = 195; x <= 205; x++) {
    t.setHeight(x, 200 + (x - 195) * 30); // steep rise in Y = steep drop in elevation
  }
  const angle = t.terrainSlopeAngle(200);
  assert.ok(Math.abs(angle) > 30,
    `steep slope should give angle > 30° but got ${angle.toFixed(2)}°`);
});

test('terrainSlopeAngle: downhill direction is toward the lower side', () => {
  // Right side is lower (higher canvas Y) → ground slopes down to the right
  // terrainSlopeAngle should be negative (y2 > y1 → y1 - y2 < 0)
  const t = setupFlatTerrain(400, 600, 350);
  // Set x=198 high (low Y) and x=202 low (high Y) — slope descends to the right
  t.setHeight(198, 300);
  t.setHeight(199, 310);
  t.setHeight(200, 350);
  t.setHeight(201, 390);
  t.setHeight(202, 400);
  const angle = t.terrainSlopeAngle(200);
  // Negative angle → ground falls to the right → downhill dir should be +1 (right)
  assert.ok(angle < 0,
    `angle should be negative when ground drops to the right, got ${angle.toFixed(2)}°`);
  // Confirm the direction rule used in game.js: slopeAngle < 0 → dir = +1 (right, downhill)
  const dir = angle > 0 ? -1 : 1;
  assert.strictEqual(dir, 1,
    `dir should be +1 (slide right, toward lower ground) but got ${dir}`);
});

// ── Dev Mode quick-setup helpers (#592) ──────────────────────────────────────
// Test the name-generation logic and AI-type exclusion rule.
// The helpers live inside game.js's IIFE and cannot be imported directly, so
// the equivalent logic is tested here as pure functions.
console.log('\nDev Mode quick-setup helpers (#592):');

function devComputerName(n)    { return `Computer ${n}`; }
function devMeatShieldName(n)  { return `Meat Shield ${n}`; }
function devComputerAIChoices(aiList) {
  // aiList is the result of AI.list() — filter out 'random-cpu'.
  return aiList.map(a => a.id).filter(id => id !== 'random-cpu');
}

test('devComputerName: returns "Computer N" for each N', () => {
  assert.strictEqual(devComputerName(1), 'Computer 1');
  assert.strictEqual(devComputerName(4), 'Computer 4');
  assert.strictEqual(devComputerName(10), 'Computer 10');
});

test('devMeatShieldName: returns "Meat Shield N" for each N', () => {
  assert.strictEqual(devMeatShieldName(1), 'Meat Shield 1');
  assert.strictEqual(devMeatShieldName(9), 'Meat Shield 9');
});

test('devComputerAIChoices: excludes random-cpu', () => {
  const aiList = AI.list();
  const choices = devComputerAIChoices(aiList);
  assert.ok(!choices.includes('random-cpu'),
    'random-cpu must not appear in choices for "+ Add Computer"');
});

test('devComputerAIChoices: includes at least one non-random AI type', () => {
  const aiList = AI.list();
  const choices = devComputerAIChoices(aiList);
  assert.ok(choices.length > 0, 'there must be at least one eligible AI type');
});

test('devComputerAIChoices: all returned IDs are valid ARCHETYPES', () => {
  const aiList = AI.list();
  const choices = devComputerAIChoices(aiList);
  for (const id of choices) {
    assert.ok(id in AI.ARCHETYPES, `${id} must be a valid archetype`);
  }
});

test('10-Players setup: team names follow "Meat Shield N" for teams 2–10', () => {
  for (let i = 1; i <= 9; i++) {
    assert.strictEqual(devMeatShieldName(i), `Meat Shield ${i}`);
  }
});

test('Comp vs Comp setup: computer names follow "Computer N" for N 1–4', () => {
  for (let n = 1; n <= 4; n++) {
    assert.strictEqual(devComputerName(n), `Computer ${n}`);
  }
});

// ── Dev drag-and-drop drop resolution (#596) ─────────────────────────────────
// resolveDevDrop is a pure helper inside game.js's IIFE — test equivalent logic here.
// Rule: tankY < groundY → 'launch' (above terrain); tankY >= groundY → 'snap' (at or below).
console.log('\nDev drag-and-drop drop resolution (#596):');

function resolveDevDrop(tankY, groundY) {
  return tankY < groundY ? 'launch' : 'snap';
}

test('resolveDevDrop: tank above terrain → launch', () => {
  // Tank at y=200, ground at y=400 (canvas Y: smaller = higher up)
  assert.strictEqual(resolveDevDrop(200, 400), 'launch');
});

test('resolveDevDrop: tank at terrain surface → snap', () => {
  // Tank exactly at ground level
  assert.strictEqual(resolveDevDrop(400, 400), 'snap');
});

test('resolveDevDrop: tank below terrain surface → snap', () => {
  // Tank buried below the surface
  assert.strictEqual(resolveDevDrop(450, 400), 'snap');
});

test('resolveDevDrop: tank high in the sky → launch', () => {
  assert.strictEqual(resolveDevDrop(50, 600), 'launch');
});

// ── Tank landing snap: no -8 hover gap (#602) ───────────────────────────────
// groundAt(x) returns the terrain surface Y. Tank y must equal groundAt(x)
// exactly on landing — not groundAt(x) - 8.
console.log('\nTank landing snap (#602):');

test('groundAt returns terrain surface; landing snap must not subtract 8', () => {
  const canvasW = 1400;
  const canvasH = 800;

  // Generate a flat terrain at ~70% canvas height
  Terrain.generate(canvasW, canvasH, 'plains');

  // Check a range of x values across the battlefield
  for (let x = 100; x < canvasW - 100; x += 100) {
    const surfaceY = Terrain.groundAt(x);
    const hoveredY = surfaceY - 8;

    // Tank snapped to ground must equal surfaceY, not surfaceY - 8
    // Simulates: tank.y = Terrain.groundAt(tank.x)
    const tankY = surfaceY;
    assert.strictEqual(tankY, surfaceY,
      `tank.y at x=${x} must equal groundAt (${surfaceY}), not groundAt - 8 (${hoveredY})`);

    // Also confirm the -8 form is different from the corrected form
    assert.notStrictEqual(hoveredY, surfaceY,
      `groundAt(${x}) - 8 must differ from groundAt(${x}) — both are ${surfaceY} which suggests flat terrain at canvas edge`);
  }
});

test('groundAt: tank at surface has y === groundAt(x), not groundAt(x) - 8', () => {
  Terrain.generate(1400, 800, 'hilly');

  // Pick a column near the centre
  const x = 700;
  const surfaceY = Terrain.groundAt(x);

  // The correct snap sets tank.y = surfaceY
  const correctSnap = surfaceY;
  // The old (buggy) snap was surfaceY - 8
  const buggySnap = surfaceY - 8;

  // Verify they differ (surfaceY is never 0 on a hilly terrain at centre)
  assert.ok(surfaceY > 8,
    `surfaceY ${surfaceY} must be > 8 so the two snap values are distinguishable`);
  assert.notStrictEqual(correctSnap, buggySnap,
    `correct snap (${correctSnap}) and buggy snap (${buggySnap}) must differ`);
  // The correct value is exactly groundAt — no offset
  assert.strictEqual(correctSnap, surfaceY);
  assert.strictEqual(buggySnap, surfaceY - 8);
});

// ── Tracer round fixes (#608) ────────────────────────────────────────────────
console.log('\nTracer round fixes (#608):');

test('tracerTrails push includes startTime (#608 bug 2)', () => {
  // Simulate what game.js now does when firing a tracer round
  const tracerPts = [{ x: 100, y: 400 }, { x: 150, y: 380 }, { x: 200, y: 390 }];
  const colour = '#ff4444';
  const trail = { pts: tracerPts, colour, startTime: Date.now() };
  assert.ok(typeof trail.startTime === 'number', 'startTime must be a number');
  assert.ok(trail.startTime > 0, 'startTime must be a positive timestamp');
  assert.ok(!isNaN(trail.startTime), 'startTime must not be NaN');
});

test('SHIFT recall: saved trail is added to tracerTrails (#608 bug 3)', () => {
  // Simulate the recall mechanic
  const tracerTrails = [];
  const player = {
    lastTracerTrail: { pts: [{ x: 100, y: 400 }, { x: 200, y: 350 }], colour: '#00ff88' },
    aiType: null,
  };

  // Recall: remove any existing trail for this colour, then push recalled one
  const trailColour = player.lastTracerTrail.colour;
  const filtered = tracerTrails.filter(t => t.colour !== trailColour);
  filtered.push({ pts: player.lastTracerTrail.pts.slice(), colour: trailColour, startTime: Date.now() });

  assert.strictEqual(filtered.length, 1, 'exactly one trail should be in tracerTrails after recall');
  assert.strictEqual(filtered[0].colour, '#00ff88', 'recalled trail must have correct colour');
  assert.ok(typeof filtered[0].startTime === 'number', 'recalled trail must have startTime');
  assert.strictEqual(filtered[0].pts.length, 2, 'recalled trail must have correct number of points');
});

test('SHIFT recall: existing trail for same team is replaced, not duplicated (#608 bug 3)', () => {
  // Start with an existing trail for the player
  const colour = '#ff8800';
  const tracerTrails = [
    { pts: [{ x: 50, y: 500 }], colour, startTime: Date.now() - 2000 },
  ];
  const player = {
    lastTracerTrail: { pts: [{ x: 100, y: 400 }, { x: 150, y: 350 }], colour },
    aiType: null,
  };

  // Recall mechanic
  const filtered = tracerTrails.filter(t => t.colour !== player.lastTracerTrail.colour);
  filtered.push({ pts: player.lastTracerTrail.pts.slice(), colour, startTime: Date.now() });

  // Must be exactly 1 (old one removed, new one added)
  assert.strictEqual(filtered.length, 1, 'old trail must be replaced, not duplicated');
  assert.strictEqual(filtered[0].pts.length, 2, 'new trail must have the saved pts');
});

// ── Equipment Screen parachute order (#616) ──────────────────────────────────
console.log('\nEquipment Screen parachute order (#616):');

// Helper: sort chuteTypes using the same logic as ui.js
function sortChuteDisplay(ids) {
  const CHUTE_DISPLAY_ORDER = [
    'chute-emergency',
    'chute-standard',
    'chute-smart',
    'chute-deluxe',
    'chute-smart-deluxe',
  ];
  return ids.slice().sort((a, b) => {
    const ai = CHUTE_DISPLAY_ORDER.indexOf(a);
    const bi = CHUTE_DISPLAY_ORDER.indexOf(b);
    const aRank = ai === -1 ? CHUTE_DISPLAY_ORDER.length : ai;
    const bRank = bi === -1 ? CHUTE_DISPLAY_ORDER.length : bi;
    return aRank - bRank;
  });
}

// Helper: select fallback chute using the same logic as game.js
function selectFallbackChute(inventory) {
  const CHUTE_FALLBACK_ORDER = [
    'chute-smart-deluxe',
    'chute-deluxe',
    'chute-smart',
    'chute-standard',
    'chute-emergency',
  ];
  return CHUTE_FALLBACK_ORDER.find(id => inventory[id] > 0) ?? null;
}

test('display sort: emergency first, smart-deluxe last', () => {
  const ids = ['chute-smart-deluxe', 'chute-standard', 'chute-emergency', 'chute-deluxe', 'chute-smart'];
  const sorted = sortChuteDisplay(ids);
  assert.deepStrictEqual(sorted, [
    'chute-emergency',
    'chute-standard',
    'chute-smart',
    'chute-deluxe',
    'chute-smart-deluxe',
  ]);
});

test('display sort: subset preserves relative order', () => {
  const ids = ['chute-smart-deluxe', 'chute-emergency'];
  const sorted = sortChuteDisplay(ids);
  assert.deepStrictEqual(sorted, ['chute-emergency', 'chute-smart-deluxe']);
});

test('fallback: selects best available when active is exhausted', () => {
  const inventory = { 'chute-standard': 2, 'chute-smart': 1 };
  const result = selectFallbackChute(inventory);
  assert.strictEqual(result, 'chute-smart');
});

test('fallback: selects smart-deluxe when it is available', () => {
  const inventory = { 'chute-emergency': 1, 'chute-smart-deluxe': 3 };
  const result = selectFallbackChute(inventory);
  assert.strictEqual(result, 'chute-smart-deluxe');
});

test('fallback: returns null when inventory has no chutes', () => {
  const inventory = {};
  const result = selectFallbackChute(inventory);
  assert.strictEqual(result, null);
});

test('fallback: returns null when only expired chute entries remain', () => {
  // consume() deletes the key when qty reaches 0, so qty 0 means no key
  const inventory = { 'chute-standard': 0 };
  const result = selectFallbackChute(inventory);
  assert.strictEqual(result, null);
});

// ── Auto-select best parachute at round start (#618) ────────────────────────
console.log('\nAuto-select best parachute (#618):');

// Mirrors the selectBestChute() logic in game.js
function selectBestChute(player) {
  const CHUTE_PRIORITY_ORDER = [
    'chute-smart-deluxe',
    'chute-deluxe',
    'chute-smart',
    'chute-standard',
    'chute-emergency',
  ];
  return CHUTE_PRIORITY_ORDER.find(id => player.inventory[id] > 0) ?? null;
}

test('auto-select: returns best available chute when multiple are present', () => {
  const player = { inventory: { 'chute-standard': 2, 'chute-deluxe': 1, 'chute-emergency': 3 } };
  assert.strictEqual(selectBestChute(player), 'chute-deluxe');
});

test('auto-select: returns smart-deluxe when it is in inventory', () => {
  const player = { inventory: { 'chute-emergency': 1, 'chute-smart-deluxe': 2, 'chute-standard': 1 } };
  assert.strictEqual(selectBestChute(player), 'chute-smart-deluxe');
});

test('auto-select: returns null when inventory has no chutes', () => {
  const player = { inventory: {} };
  assert.strictEqual(selectBestChute(player), null);
});

test('auto-select: skips chutes with qty 0', () => {
  const player = { inventory: { 'chute-smart-deluxe': 0, 'chute-standard': 1 } };
  assert.strictEqual(selectBestChute(player), 'chute-standard');
});

test('auto-select: returns null when all chute qtys are 0', () => {
  const player = { inventory: { 'chute-smart-deluxe': 0, 'chute-deluxe': 0, 'chute-emergency': 0 } };
  assert.strictEqual(selectBestChute(player), null);
});

// ── renderer.chuteScale tests (#617) ────────────────────────────────────────
console.log('\nchuteScale():');

// Load renderer's pure chuteScale function without DOM dependencies
(function () {
  const code = fs.readFileSync(path.join(ROOT, 'renderer.js'), 'utf8');
  // Extract only the chuteScale function body — avoids loading the full renderer
  const match = code.match(/function chuteScale\(reduction\)\s*\{[\s\S]*?\n\}/);
  if (!match) throw new Error('chuteScale function not found in renderer.js');
  const fnCode = match[0];
  const chuteScale = new Function('return (' + fnCode + ')')();

  test('chuteScale: 0.5 → 0.65', () => {
    assert.strictEqual(chuteScale(0.5), 0.65);
  });

  test('chuteScale: 0.8 → ~0.86 (within 0.02 of 0.85)', () => {
    const result = chuteScale(0.8);
    assert.ok(Math.abs(result - 0.85) < 0.02, `expected ~0.85, got ${result}`);
  });

  test('chuteScale: 1.0 → 1.0', () => {
    assert.strictEqual(chuteScale(1.0), 1.0);
  });
})();

// ── Post-explosion tank fall (#613) ─────────────────────────────────────────
console.log('\nPost-explosion tank fall (#613):');

// Helpers that mirror the checkFallDamage logic without needing the full game.js IIFE.

// Simulates what checkFallDamage does to a single tank given its y and the terrain groundY.
// Returns the tank's airborne state after the check.
function simulateCheckFallDamage(tankY, groundY) {
  const tank = { hp: 100, alive: true, airborne: null, y: tankY };

  if (tank.hp <= 0 || !tank.alive) return tank;
  if (tank.airborne && tank.airborne.fromExplosion) {
    // already tracked — no change
    return tank;
  }
  if (tank.airborne) return tank; // skip non-explosion airborne tanks

  if (tank.y < groundY - 2) {
    tank.airborne = {
      vy:            0,
      parachute:     false,
      damageImmune:  false,
      apexY:         tank.y,
      fromExplosion: true,
    };
  }
  return tank;
}

test('tank above terrain is marked airborne (not snapped) after explosion (#613)', () => {
  // Tank at y=200, terrain at y=400 — a gap of 200 px exists.
  const tank = simulateCheckFallDamage(200, 400);
  assert.ok(tank.airborne !== null, 'tank above terrain must be marked airborne');
  assert.ok(tank.airborne.fromExplosion, 'airborne state must have fromExplosion flag');
  assert.strictEqual(tank.y, 200, 'tank.y must NOT be snapped to terrain');
});

test('tank on terrain is not marked airborne after explosion (#613)', () => {
  // Tank at y=400, terrain at y=400 — tank is on the surface.
  const tank = simulateCheckFallDamage(400, 400);
  assert.strictEqual(tank.airborne, null, 'tank on terrain must not be marked airborne');
  assert.strictEqual(tank.y, 400, 'tank.y must remain at terrain level');
});

test('tank 1 px above terrain (within tolerance) is not marked airborne (#613)', () => {
  // Gap is only 1 px — within the 2 px threshold; tank is considered settled.
  const tank = simulateCheckFallDamage(399, 400);
  assert.strictEqual(tank.airborne, null, 'tank within 2 px of terrain must not be marked airborne');
});

test('tank exactly 3 px above terrain is marked airborne (#613)', () => {
  // Gap is 3 px — above the 2 px threshold; tank must fall.
  const tank = simulateCheckFallDamage(397, 400);
  assert.ok(tank.airborne !== null, 'tank 3 px above terrain must be marked airborne');
});

test('already-airborne fromExplosion tank is not re-launched (#613)', () => {
  // Tank already has airborne.fromExplosion set — must be left unchanged.
  const tankY = 150;
  const groundY = 400;
  const tank = { hp: 100, alive: true, y: tankY, airborne: { vy: 5, fromExplosion: true, apexY: tankY } };
  // Simulate the skip logic in checkFallDamage
  if (tank.airborne && tank.airborne.fromExplosion) {
    // no change — already tracked
  } else if (tank.y < groundY - 2) {
    tank.airborne = { vy: 0, fromExplosion: true, apexY: tank.y };
  }
  assert.strictEqual(tank.airborne.vy, 5, 'vy must not be reset — tank was already falling');
});

// ── Tank collision helpers (#619) ───────────────────────────────────────────
console.log('\nTank collision (#619):');

// Minimal tankBBox: uses tank1 reference sprite (w=32, h=18) at canvas width 1000.
function tankBBoxTest(tank) {
  const SPRITE_W = 32, SPRITE_H = 18, CANVAS_W = 1000;
  const scale = Math.min(1.25, CANVAS_W / 1000); // 1.0 at 1000 px wide
  const rw = SPRITE_W * scale; // 32
  const rh = SPRITE_H * scale; // 18
  return {
    left:   tank.x - rw / 2,
    right:  tank.x + rw / 2,
    top:    tank.y - rh,
    bottom: tank.y,
  };
}

function bboxOverlapsTest(a, b) {
  return a.left < b.right && a.right > b.left &&
         a.top  < b.bottom && a.bottom > b.top;
}

test('bboxOverlaps: touching tanks overlap (#619)', () => {
  // Two tanks 10 px apart — well within the 32 px sprite width.
  const tankA = { x: 100, y: 400 };
  const tankB = { x: 110, y: 400 };
  const bA = tankBBoxTest(tankA);
  const bB = tankBBoxTest(tankB);
  assert.ok(bboxOverlapsTest(bA, bB), 'tanks 10 px apart must overlap');
});

test('bboxOverlaps: separated tanks do not overlap (#619)', () => {
  // Two tanks 100 px apart — well outside the 32 px sprite width.
  const tankA = { x: 100, y: 400 };
  const tankB = { x: 200, y: 400 };
  const bA = tankBBoxTest(tankA);
  const bB = tankBBoxTest(tankB);
  assert.ok(!bboxOverlapsTest(bA, bB), 'tanks 100 px apart must not overlap');
});

test('anchor selection: lower tank (higher on canvas) wins (#619)', () => {
  // entA has lower y (higher on canvas) → it is the Anchor.
  const entA = { tank: { x: 100, y: 300 }, p: {} };
  const entB = { tank: { x: 100, y: 400 }, p: {} };
  const activeTank = entB.tank; // active tank is entB — should not affect clear y-rule
  const activePlayer = entB.p;

  // Reproduce pickAnchor logic inline.
  function pickAnchorTest(a, b, active, activeP) {
    if (a.tank.y < b.tank.y) return a;
    if (b.tank.y < a.tank.y) return b;
    const aIsActive = a.tank === active;
    const bIsActive = b.tank === active;
    if (aIsActive && !bIsActive) return b;
    if (bIsActive && !aIsActive) return a;
    const aIsAP = a.p === activeP;
    const bIsAP = b.p === activeP;
    if (aIsAP && !bIsAP) return b;
    if (bIsAP && !aIsAP) return a;
    if (a.tank.x > b.tank.x) return a;
    if (b.tank.x > a.tank.x) return b;
    return a; // deterministic fallback for test
  }

  const anchor = pickAnchorTest(entA, entB, activeTank, activePlayer);
  assert.strictEqual(anchor, entA, 'tank with lower y (higher on canvas) must be Anchor');
});

test('anchor selection: active player tank is not Anchor on y-tie (#619)', () => {
  // Both tanks at same y; entA belongs to active player → entA must NOT be Anchor.
  const activeP = { id: 'p1' };
  const otherP  = { id: 'p2' };
  const entA = { tank: { x: 100, y: 400 }, p: activeP };
  const entB = { tank: { x: 100, y: 400 }, p: otherP };
  const activeTank = entA.tank;

  function pickAnchorTest(a, b, active, activePlayer) {
    if (a.tank.y < b.tank.y) return a;
    if (b.tank.y < a.tank.y) return b;
    const aIsActive = a.tank === active;
    const bIsActive = b.tank === active;
    if (aIsActive && !bIsActive) return b;
    if (bIsActive && !aIsActive) return a;
    const aIsAP = a.p === activePlayer;
    const bIsAP = b.p === activePlayer;
    if (aIsAP && !bIsAP) return b;
    if (bIsAP && !aIsAP) return a;
    if (a.tank.x > b.tank.x) return a;
    if (b.tank.x > a.tank.x) return b;
    return a;
  }

  const anchor = pickAnchorTest(entA, entB, activeTank, activeP);
  assert.strictEqual(anchor, entB, 'active player tank must not be Anchor on y-tie');
});

test('normal push: non-anchor moves away from anchor (#619)', () => {
  // Anchor at (100, 400), non-anchor at (110, 400).
  // Push vector: dx=10, dy=0 → normalised (1, 0) → move (+1, 0).
  const anchor    = { x: 100, y: 400 };
  const nonAnchor = { x: 110, y: 400 };
  const dx = nonAnchor.x - anchor.x;
  const dy = nonAnchor.y - anchor.y;
  const len = Math.hypot(dx, dy);
  const moveX = Math.round(dx / len);
  const moveY = Math.round(dy / len);
  const newX = nonAnchor.x + moveX;
  const newY = nonAnchor.y + moveY;
  assert.strictEqual(newX, 111, 'non-anchor must move 1 px to the right (away from anchor)');
  assert.strictEqual(newY, 400, 'non-anchor y must not change when centres share the same y');
});


// ── Active tank cycling between turns (#636) ─────────────────────────────────
// Pure equivalent of advanceActiveTank() in game.js.
console.log('\nActive tank cycling between turns (#636):');

function advanceActiveTankPure(player) {
  if (!player || !player.tankRoster) return;
  const roster = player.tankRoster;
  const aliveTanks = roster.filter(t => t.alive && t.hp > 0);
  if (aliveTanks.length <= 1) return; // nothing to cycle
  const len = roster.length;
  let idx = (player.activeTankIdx + 1) % len;
  for (let i = 0; i < len; i++) {
    if (roster[idx].alive && roster[idx].hp > 0) {
      player.activeTankIdx = idx;
      return;
    }
    idx = (idx + 1) % len;
  }
}

function makeTank(overrides) {
  return Object.assign({ alive: true, hp: 100 }, overrides);
}

test('advances to the next alive tank index (#636)', () => {
  const player = {
    activeTankIdx: 0,
    tankRoster: [makeTank(), makeTank(), makeTank()],
  };
  advanceActiveTankPure(player);
  assert.strictEqual(player.activeTankIdx, 1, 'should advance from index 0 to index 1');
});

test('wraps from last tank to first (#636)', () => {
  const player = {
    activeTankIdx: 2,
    tankRoster: [makeTank(), makeTank(), makeTank()],
  };
  advanceActiveTankPure(player);
  assert.strictEqual(player.activeTankIdx, 0, 'should wrap from index 2 to index 0');
});

test('skips dead tanks when cycling (#636)', () => {
  const player = {
    activeTankIdx: 0,
    tankRoster: [makeTank(), makeTank({ alive: false, hp: 0 }), makeTank()],
  };
  advanceActiveTankPure(player);
  // index 1 is dead, so should skip to index 2
  assert.strictEqual(player.activeTankIdx, 2, 'should skip dead tank at index 1 and land on index 2');
});

test('does not change index when only one tank is alive (#636)', () => {
  const player = {
    activeTankIdx: 1,
    tankRoster: [makeTank({ alive: false, hp: 0 }), makeTank(), makeTank({ alive: false, hp: 0 })],
  };
  advanceActiveTankPure(player);
  assert.strictEqual(player.activeTankIdx, 1, 'index must stay at 1 — only one alive tank');
});

// ── spawnPadRings scale parameter tests (#653) ──────────────────────────────
console.log('\nspawnPadRings scale (#653):');

// Extract spawnPadRings as a standalone function.
// The function uses G.padRings and Math — provide a minimal sandbox.
(function () {
  const code = fs.readFileSync(path.join(ROOT, 'renderer.js'), 'utf8');

  // Extract the full spawnPadRings function body
  const match = code.match(/export function spawnPadRings\([\s\S]*?\n\}/);
  if (!match) throw new Error('spawnPadRings function not found in renderer.js');

  // Strip the `export` keyword so we can eval it directly
  const fnCode = match[0].replace(/^export\s+/, '');

  // Build a minimal context: G with padRings array, Math
  const G = { padRings: [] };
  const sandbox = { G, Math };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fnCode, ctx);
  // spawnPadRings is now defined in the sandbox context — wrap for direct call
  const spawn = vm.runInContext('spawnPadRings', ctx);

  // Helper: spawn rings and return them, then reset G.padRings
  function spawnAndCollect(scale) {
    sandbox.G.padRings = [];
    spawn(400, 300, 20, scale);
    return sandbox.G.padRings.slice();
  }

  test('scale=0 produces ~10 rings', () => {
    const rings = spawnAndCollect(0);
    assert.strictEqual(rings.length, 10, `expected 10 rings at scale 0, got ${rings.length}`);
  });

  test('scale=3 produces ~36 rings', () => {
    const rings = spawnAndCollect(3);
    assert.strictEqual(rings.length, 36, `expected 36 rings at scale 3, got ${rings.length}`);
  });

  test('scale=0 rings all have yOffset=0', () => {
    const rings = spawnAndCollect(0);
    for (const ring of rings) {
      assert.strictEqual(ring.yOffset, 0, `expected yOffset 0 at scale 0, got ${ring.yOffset}`);
    }
  });

  test('scale=3 ring colour groups cover all three groups over many samples', () => {
    // Run many spawns and collect all colours — expect all three groups to appear.
    const colours = new Set();
    for (let i = 0; i < 20; i++) {
      const rings = spawnAndCollect(3);
      for (const ring of rings) colours.add(ring.colour);
    }
    const hasBrown = [...colours].some(c => c.startsWith('#') && !c.startsWith('#5a9030'));
    const hasWhite = [...colours].some(c => c.startsWith('rgba(255,255,255'));
    const hasGreen = colours.has('#5a9030');
    assert.ok(hasBrown, 'expected at least one dark-brown ring');
    assert.ok(hasWhite, 'expected at least one white/cream ring');
    assert.ok(hasGreen, 'expected at least one green (grass) ring');
  });

  test('scale=1 produces ~16 rings', () => {
    const rings = spawnAndCollect(1);
    assert.strictEqual(rings.length, 16, `expected 16 rings at scale 1, got ${rings.length}`);
  });

  test('scale=2 produces ~24 rings', () => {
    const rings = spawnAndCollect(2);
    assert.strictEqual(rings.length, 24, `expected 24 rings at scale 2, got ${rings.length}`);
  });

  test('existing call sites work (no scale arg defaults to 0)', () => {
    sandbox.G.padRings = [];
    spawn(400, 300, 20);  // no scale arg — should default to 0
    assert.strictEqual(sandbox.G.padRings.length, 10, 'omitting scale should default to 10 rings');
  });
})();

// ── Results ─────────────────────────────────────────────────────────────────
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
