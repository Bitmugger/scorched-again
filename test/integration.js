// Scorched Again — Integration Tests
// Headless game simulation using Node.js vm with a full browser mock.

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ROOT = path.join(__dirname, '..');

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

// ── Mulberry32 PRNG ─────────────────────────────────────────────────────────
function mulberry32(seed) {
  return function() {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// ── Browser mock ────────────────────────────────────────────────────────────
function createMockBrowser(elementValues) {
  const listeners = {};  // id -> { event: [handlers] }
  const globalListeners = {};  // event -> [handlers]
  const elements = {};

  function makeElement(tag, id) {
    const el = {
      tagName: (tag || 'div').toUpperCase(),
      id: id || '',
      value: '',
      textContent: '',
      innerHTML: '',
      className: '',
      style: {},
      dataset: {},
      children: [],
      options: [],   // for <select> elements: array of <option> children
      parentNode: null,
      disabled: false,
      selected: false,
      checked: false,
      width: tag === 'canvas' ? 1400 : 0,
      height: tag === 'canvas' ? 800 : 0,
      clientWidth: 1400,
      clientHeight: 800,
      _classList: new Set(),
      classList: {
        add(...classes) { classes.forEach(c => el._classList.add(c)); },
        remove(...classes) { classes.forEach(c => el._classList.delete(c)); },
        toggle(cls, force) {
          if (force === undefined) {
            if (el._classList.has(cls)) { el._classList.delete(cls); return false; }
            else { el._classList.add(cls); return true; }
          }
          if (force) el._classList.add(cls); else el._classList.delete(cls);
          return force;
        },
        contains(cls) { return el._classList.has(cls); },
      },
      addEventListener(event, handler) {
        if (!listeners[el.id]) listeners[el.id] = {};
        if (!listeners[el.id][event]) listeners[el.id][event] = [];
        listeners[el.id][event].push(handler);
      },
      removeEventListener() {},
      appendChild(child) {
        el.children.push(child);
        if (child && child.tagName === 'OPTION') el.options.push(child);
        child.parentNode = el;
        return child;
      },
      insertBefore(child, ref) {
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, child);
        else el.children.push(child);
        if (child && child.tagName === 'OPTION') el.options.push(child);
        child.parentNode = el;
        return child;
      },
      removeChild(child) {
        const idx = el.children.indexOf(child);
        if (idx >= 0) el.children.splice(idx, 1);
        const oi = el.options.indexOf(child);
        if (oi >= 0) el.options.splice(oi, 1);
        return child;
      },
      querySelector(sel) {
        // Basic selector support for option[value="..."]
        const m = sel.match(/option\[value="(.+?)"\]/);
        if (m) {
          return el.children.find(c => c.value === m[1]) || null;
        }
        return null;
      },
      querySelectorAll(sel) {
        // For .help-tab etc, return elements with matching class
        if (sel.startsWith('.')) {
          const cls = sel.slice(1);
          return el.children.filter(c => c._classList && c._classList.has(cls));
        }
        return [];
      },
      setAttribute(name, value) { el.dataset[name] = value; },
      getAttribute(name) { return el.dataset[name] ?? null; },
      removeAttribute(name) { delete el.dataset[name]; },
      focus() {},
      blur() {},
      click() {
        if (listeners[el.id] && listeners[el.id].click) {
          listeners[el.id].click.forEach(h => h({ target: el, preventDefault: () => {} }));
        }
      },
      set onclick(fn) { el._onclick = fn; },
      get onclick() { return el._onclick; },
      getContext(type) {
        if (type === '2d') return Object.assign(createMockCtx(), { canvas: this });
        return null;
      },
    };

    // Apply initial values
    if (elementValues && elementValues[id]) {
      const v = elementValues[id];
      if (typeof v === 'string') el.value = v;
      else if (typeof v === 'object') Object.assign(el, v);
    }

    return el;
  }

  function createMockCtx() {
    const noop = () => {};
    return {
      clearRect: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      fill: noop,
      stroke: noop,
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      setTransform: noop,
      fillRect: noop,
      strokeRect: noop,
      fillText: noop,
      strokeText: noop,
      roundRect: noop,
      measureText: (text) => ({ width: text.length * 7 }),
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: () => ({ addColorStop: noop }),
      ellipse: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      clip: noop,
      drawImage: noop,
      getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: noop,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      font: '',
      textAlign: '',
      textBaseline: '',
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      lineCap: '',
      lineJoin: '',
    };
  }

  // Pre-create elements that the game expects
  const knownIds = [
    'game-canvas', 'hud', 'player-banner', 'player-name', 'player-health',
    'player-cash', 'player-lives', 'player-score', 'turn-cycle-display',
    'wind-display', 'windsock-canvas', 'wind-readout', 'wind-arrow', 'wind-kmh',
    'aim-controls', 'angle-group', 'angle-indicator', 'angle-readout',
    'angle-dir-l', 'angle-dir-r', 'angle', 'power-group', 'power-indicator',
    'power-value', 'power', 'weapon-select', 'shop-btn', 'fire-btn',
    'surrender-btn', 'settings-btn', 'shop-overlay', 'shop-panel',
    'shop-player-name', 'shop-cash', 'shop-items', 'shop-done-btn',
    'surrender-dialog', 'surrender-panel', 'surrender-remark',
    'surrender-confirm', 'surrender-cancel',
    'settings-overlay', 'settings-panel', 'settings-player-rows',
    'settings-wind-preset', 'settings-wind-custom', 'settings-wind-min',
    'settings-wind-max', 'settings-gravity-preset', 'settings-gravity-custom',
    'settings-gravity-ms2', 'settings-volume', 'settings-volume-value',
    'settings-apply-btn', 'round-end-overlay', 'round-end-panel',
    'round-end-title', 'round-battle-name', 'round-scores',
    'round-end-actions', 'next-round-btn', 'save-game-btn',
    'menu-overlay', 'menu-panel', 'player-setup', 'player-rows',
    'add-player-btn', 'game-options', 'opt-tanks', 'opt-wind-preset',
    'opt-terrain', 'opt-background', 'opt-score-mode', 'opt-starting-cash',
    'opt-weapon-pack', 'opt-battle-name', 'regen-name-btn',
    'advanced-config', 'advanced-toggle-btn', 'advanced-opts',
    'opt-wind-min', 'opt-wind-max', 'opt-gravity', 'opt-gravity-ms2',
    'opt-balloon-wind', 'opt-shot-wrap', 'opt-debris', 'opt-cloud-density',
    'opt-post-apocalypse', 'opt-interest-rate',
    'opt-price-inflation', 'start-btn', 'load-game-btn', 'help-btn',
    'save-list', 'help-overlay', 'help-panel', 'help-tabs', 'help-content',
    'help-close-btn', 'battle-name-section', 'use-equipment-btn',
    'passive-equip-btn', 'passive-equip-overlay', 'passive-equip-panel',
    'passive-equip-items', 'passive-equip-close-btn',
    'top-bar', 'top-bar-left', 'top-battle-name', 'top-round',
    'top-turn-cycle', 'top-bar-centre', 'top-player-tiles', 'top-bar-right',
    'main-opts', 'advanced-back-btn', 'advanced-opts-fields',
    'opt-environment', 'equipment-overlay', 'opt-flying-craft',
  ];

  for (const id of knownIds) {
    const tag = id.includes('canvas') ? 'canvas' : 'div';
    elements[id] = makeElement(tag, id);
  }

  // Set default values for game options
  const defaults = {
    'opt-tanks': '3',
    'opt-wind-preset': 'mild',
    'opt-terrain': 'hilly',
    'opt-background': 'random',
    'opt-score-mode': 'kills',
    'opt-starting-cash': '1000',
    'opt-weapon-pack': '0',
    'opt-battle-name': '',
    'opt-wind-min': '0',
    'opt-wind-max': '30',
    'opt-gravity': '9.8',
    'opt-gravity-ms2': '9.8',
    'opt-balloon-wind': '20',
    'opt-shot-wrap': 'off',
    'opt-environment': 'random',
    'opt-flying-craft': 'on',
    'opt-debris': 'on',
    'opt-cloud-density': 'light',
    'opt-post-apocalypse': 'off',

    'opt-interest-rate': '5',
    'opt-price-inflation': 'off',
    'angle': '90',
    'power': '50',
    'settings-volume': '50',
  };

  for (const [id, val] of Object.entries(defaults)) {
    if (elements[id]) elements[id].value = val;
  }

  // Apply user-specified element values
  if (elementValues) {
    for (const [id, val] of Object.entries(elementValues)) {
      if (!elements[id]) elements[id] = makeElement('div', id);
      if (typeof val === 'string') elements[id].value = val;
      else if (typeof val === 'object') Object.assign(elements[id], val);
    }
  }

  const mockDocument = {
    getElementById(id) {
      if (!elements[id]) {
        elements[id] = makeElement('div', id);
      }
      return elements[id];
    },
    createElement(tag) {
      return makeElement(tag);
    },
    querySelectorAll(sel) {
      if (sel.startsWith('.')) {
        const cls = sel.slice(1);
        return Object.values(elements).filter(e => e._classList && e._classList.has(cls));
      }
      return [];
    },
    addEventListener(event, handler) {
      if (!globalListeners[event]) globalListeners[event] = [];
      globalListeners[event].push(handler);
    },
    removeEventListener() {},
  };

  const mockWindow = {
    addEventListener(event, handler) {
      if (!globalListeners[event]) globalListeners[event] = [];
      globalListeners[event].push(handler);
    },
    removeEventListener() {},
    innerWidth: 1400,
    innerHeight: 900,
  };

  return {
    document: mockDocument,
    window: mockWindow,
    listeners,
    globalListeners,
    elements,
    ctx: elements['game-canvas'] ? elements['game-canvas'].getContext('2d') : createMockCtx(),
  };
}

// Strip ES module syntax for vm compatibility
function stripModuleSyntax(code) {
  code = code.replace(/^export\s+default\s+/gm, '');
  // Strip export { ... } blocks (possibly multi-line)
  code = code.replace(/^export\s*\{[^}]*\}\s*;?\s*$/gms, '');
  code = code.replace(/^export\s+/gm, '');
  // Strip single-line imports (allow trailing comments after the semicolon)
  code = code.replace(/^import\s+.*?from\s+['"][^'"]*['"]\s*;?.*$/gm, '');
  // Strip multi-line imports: import { ... } from '...';
  // Note: no 's' flag — keep '.' matching line-only so '.*$' doesn't swallow the entire file.
  code = code.replace(/^import\s*\{[^}]*\}\s*from\s+['"][^'"]*['"]\s*;?.*$/gm, '');
  return code;
}

// Namespace assignments to append after stripping ES module syntax
const NAMESPACE_SHIMS = {
  'state.js':    '',  // G is declared as var in stripped+patched state.js — accessible as global
  'weapons.js':  'var Weapons = { get, shopList, damageAt, getPrice, setPriceOverride, clearPriceOverrides };',
  'terrain.js':  'var Terrain = { generate, drawGround, carve, fill, groundAt, profileNames, deposit };',
  'physics.js':  'var Physics = { simulate, splitAtApex, windLabel, windKmh, FIELD_WIDTH_M, FIELD_HEIGHT_M };',
  'ai.js':       'var AI = { choose, list, ARCHETYPES, isCovered, nearestObstacleX };',
  'shop.js':     'var Shop = { applyPayouts, buy, sell, consume, initialInventory, open, setWeaponAvailability };',
  'renderer.js':    'var Renderer = { generateBackground, drawSky, updateClouds, drawBalloon, drawPlane, drawAlienShip, drawBalloons, drawMessages, drawParticles, drawWindsock, getLabelOpacity, drawShieldBubble, drawFuelIndicator, drawCharredTerrain, drawBurningFlames, drawSweeps, drawMines, drawMud, drawNapalmLayer, spawnMushroomCloud, drawMushrooms, redraw, drawActiveTankMarker, drawTankBody, drawParachute, drawTanks };',
  'animations.js':  '',  // animation functions are already globals in vm context
  'entities.js':    '',  // entity update functions are already globals in vm context
  'ui.js':          '',  // UI overlay functions are already globals in vm context
  'game.js':        'var Game = { init };',
};

// ── Load game into vm context ───────────────────────────────────────────────
function loadGame(mockBrowser, rngSeed) {
  let seededRandom = null;

  if (rngSeed !== undefined) {
    seededRandom = mulberry32(rngSeed);
  }

  const sandbox = {
    performance,
    Math: {
      ...Math,
      random: seededRandom || Math.random,
    },
    console: console,
    parseInt: parseInt,
    parseFloat: parseFloat,
    Array: Array,
    Object: Object,
    Float32Array: Float32Array,
    Uint8ClampedArray: Uint8ClampedArray,
    Infinity: Infinity,
    NaN: NaN,
    isNaN: isNaN,
    isFinite: isFinite,
    document: mockBrowser.document,
    window: mockBrowser.window,
    requestAnimationFrame: (fn) => { /* store but don't execute immediately */ return 1; },
    cancelAnimationFrame: () => {},
    setTimeout: (fn, ms) => { fn(); return 1; },
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    Date: Date,
    localStorage: { getItem: () => null, setItem: () => {} },
    alert: () => {},
    confirm: () => true,
    JSON: JSON,
    String: String,
    Number: Number,
    Boolean: Boolean,
    RegExp: RegExp,
    Error: Error,
    TypeError: TypeError,
    RangeError: RangeError,
    Map: Map,
    Set: Set,
    Promise: Promise,
    // Stub for browser globals used at module load time
    URLSearchParams: URLSearchParams,
    location: { search: '', href: 'http://localhost/', pathname: '/' },
  };

  // Copy Math methods explicitly
  for (const key of Object.getOwnPropertyNames(Math)) {
    if (key !== 'random' || !seededRandom) {
      sandbox.Math[key] = Math[key];
    }
  }
  if (seededRandom) {
    sandbox.Math.random = seededRandom;
  }

  const ctx = vm.createContext(sandbox);

  // Load all source files in order (state.js before renderer.js before game.js)
  const files = ['colours.js', 'weapons.js', 'terrain.js', 'lab/flight.mjs', 'lab/motion.mjs', 'physics.js', 'ai.js', 'shop.js', 'state.js', 'lab/scenery.mjs', 'renderer.js', 'animations.js', 'entities.js', 'ui.js', 'game.js'];
  for (const f of files) {
    let code = fs.readFileSync(path.join(ROOT, f), 'utf8');
    // Strip ES module syntax for vm compatibility
    code = stripModuleSyntax(code);
    // state.js: change `const G =` to `var G =` so G is accessible as a vm context global
    if (f === 'state.js') {
      code = code.replace(/^const\s+G\s*=/m, 'var G =');
    }
    // Append namespace shim so module references work in sandbox
    if (NAMESPACE_SHIMS[f]) code += '\n' + NAMESPACE_SHIMS[f];
    vm.runInContext(code, ctx, { filename: f });
  }

  // Trigger the load event (init is called on window load)
  if (mockBrowser.globalListeners['load']) {
    mockBrowser.globalListeners['load'].forEach(h => h());
  }
  // Also try calling Game.init directly if load listener didn't fire
  if (ctx.Game && typeof ctx.Game.init === 'function') {
    try { ctx.Game.init(); } catch(e) { /* init may have already been called */ }
  }

  return {
    listeners: mockBrowser.listeners,
    elements: mockBrowser.elements,
    ctx: mockBrowser.ctx,
    vmContext: ctx,
  };
}

// ── Helpers ─────────────────────────────────────────────────────────────────
function clickButton(listeners, buttonId) {
  if (listeners[buttonId] && listeners[buttonId].click) {
    listeners[buttonId].click.forEach(h => h({
      target: { id: buttonId },
      preventDefault: () => {},
    }));
  }
}

function setInputValue(elements, id, value) {
  if (elements[id]) {
    elements[id].value = String(value);
  }
}

// ── Integration Tests ───────────────────────────────────────────────────────
console.log('=== Integration Tests ===\n');

console.log('Practice Target turn selection (#621, #655):');

function checkTurn(players, start, expected) {
  const { vmContext: game } = loadGame(createMockBrowser());
  game.G.players = players;
  game.G.activeIdx = start;
  const winners = [];
  game.endRound = winner => winners.push(winner);
  const selected = game.advanceToLivingPlayer();
  assert.strictEqual(selected, expected !== null);
  assert.deepStrictEqual(winners, expected === null ? [null] : []);
  if (selected) assert.strictEqual(game.G.activeIdx, expected);
}

const target = { alive: true, lives: 1, aiType: 'practice-target' };
const human = { alive: true, lives: 1, aiType: null };
const dead = { ...human, alive: false, lives: 0 };

test('skip a target and select a computer team', () => {
  checkTurn([target, { ...human, aiType: 'grunt' }], 0, 1);
});
test('wrap past consecutive targets to the human team', () => {
  checkTurn([human, target, target], 1, 0);
});
test('skip dead teams and targets together', () => {
  checkTurn([dead, target, human], 0, 2);
});
test('end the battle without a winner when only targets survive', () => {
  checkTurn([dead, target, target], 0, null);
  checkTurn([target, target], 0, null);
});

test('a human cycles tanks and starts the next round immediately past targets', () => {
  const { vmContext: game } = loadGame(createMockBrowser());
  const tankRoster = [100, 100].map(hp => ({ alive: true, hp }));
  const player = { ...human, activeTankIdx: 0, tankRoster };
  Object.assign(game.G, {
    players: [player, target, target], activeIdx: 0, turnCycle: 1, turnsThisCycle: 0,
  });
  game.redraw = game.maybeSpawnBalloon = game.decrementMineLifespans = () => {};
  const turns = [];
  game.showHUD = () => turns.push(game.G.activeIdx);
  game.continueNextTurn();
  assert.deepStrictEqual(turns, [0]);
  assert.strictEqual(player.activeTankIdx, 1);
  assert.strictEqual(game.G.turnCycle, 2);
});

console.log('Game loading:');

test('Load the game and click Start without errors', () => {
  const mock = createMockBrowser();
  // Should not throw
  const game = loadGame(mock);
  assert.ok(game.vmContext.Game, 'Game module should be loaded');
  assert.ok(game.vmContext.Weapons, 'Weapons module should be loaded');
  assert.ok(game.vmContext.Terrain, 'Terrain module should be loaded');
  assert.ok(game.vmContext.Physics, 'Physics module should be loaded');
  assert.ok(game.vmContext.AI, 'AI module should be loaded');
  assert.ok(game.vmContext.Shop, 'Shop module should be loaded');

  // Click start - should not throw
  clickButton(game.listeners, 'start-btn');
});

test('Load with rngSeed=42, deterministic behavior', () => {
  const mock = createMockBrowser();
  const game = loadGame(mock, 42);

  assert.ok(game.vmContext.Game, 'Game module should be loaded');

  // Click start
  clickButton(game.listeners, 'start-btn');

  // Verify the game started (menu overlay should be hidden)
  assert.ok(
    game.elements['menu-overlay']._classList.has('hidden'),
    'menu overlay should be hidden after starting'
  );
});

test('Load with rngSeed=42, verify consistent terrain generation', () => {
  // Load twice with same seed - terrain should be identical
  const mock1 = createMockBrowser();
  const game1 = loadGame(mock1, 42);
  const Terrain1 = game1.vmContext.Terrain;
  Terrain1.generate(1400, 800, 'hilly');
  const heights1 = [];
  for (let x = 0; x < 1400; x += 100) heights1.push(Terrain1.groundAt(x));

  const mock2 = createMockBrowser();
  const game2 = loadGame(mock2, 42);
  const Terrain2 = game2.vmContext.Terrain;
  Terrain2.generate(1400, 800, 'hilly');
  const heights2 = [];
  for (let x = 0; x < 1400; x += 100) heights2.push(Terrain2.groundAt(x));

  for (let i = 0; i < heights1.length; i++) {
    assert.strictEqual(heights1[i], heights2[i], `terrain at x=${i*100} should match`);
  }
});

console.log('\nShop integration:');

test('Shop.buy correctly debits cash and adds inventory in game context', () => {
  const mock = createMockBrowser();
  const game = loadGame(mock);

  const Shop = game.vmContext.Shop;
  const Weapons = game.vmContext.Weapons;

  const player = { cash: 1000, inventory: {} };
  const missilePrice = Weapons.getPrice('missile');

  const result = Shop.buy(player, 'missile');
  assert.strictEqual(result, true, 'buy should succeed');
  assert.strictEqual(player.cash, 1000 - missilePrice, 'cash should be debited');
  assert.strictEqual(player.inventory['missile'], 1, 'inventory should have 1 missile');

  // Buy another
  Shop.buy(player, 'missile');
  assert.strictEqual(player.inventory['missile'], 2, 'inventory should have 2 missiles');
  assert.strictEqual(player.cash, 1000 - missilePrice * 2, 'cash should be debited twice');
});

test('Shop.buy fails when cash is insufficient', () => {
  const mock = createMockBrowser();
  const game = loadGame(mock);

  const Shop = game.vmContext.Shop;
  const player = { cash: 5, inventory: {} };

  const result = Shop.buy(player, 'nuke');
  assert.strictEqual(result, false, 'buy should fail');
  assert.strictEqual(player.cash, 5, 'cash should be unchanged');
  assert.strictEqual(player.inventory['nuke'], undefined, 'inventory should be empty');
});

test('Shop.sell returns half price in game context', () => {
  const mock = createMockBrowser();
  const game = loadGame(mock);

  const Shop = game.vmContext.Shop;
  const Weapons = game.vmContext.Weapons;
  const player = { cash: 500, inventory: { missile: 3 } };
  const halfPrice = Math.floor(Weapons.getPrice('missile') / 2);

  Shop.sell(player, 'missile');
  assert.strictEqual(player.inventory['missile'], 2, 'inventory should decrease');
  assert.strictEqual(player.cash, 500 + halfPrice, 'cash should increase by half price');
});

// ── Results ─────────────────────────────────────────────────────────────────
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
