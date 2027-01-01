#!/usr/bin/env node
// Scorched Again — Browser Smoke Test
// End-to-end player journey: Lobby → 2-player match → aim → fire → Armoury → continue aiming.
// Runs the real game in a Chromium browser via Playwright.
//
// Usage:
//   npx playwright test test/smoke.js            (using Playwright test runner)
//   node test/smoke.js                           (standalone, starts its own server)
//
// Viewports tested: 1920×1080, 1366×768 and 1280×699 (Dev Mode).

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

// ── Config ──────────────────────────────────────────────────────────────────

const PORT = 9731;
const BASE_URL = `http://localhost:${PORT}`;
const ROOT = path.join(__dirname, '..');
const SCREENSHOT_DIR = path.join(__dirname, 'screenshots');

const VIEWPORTS = [
  { width: 1920, height: 1080, label: '1920x1080' },
  { width: 1366, height: 768,  label: '1366x768'  },
  { width: 1280, height: 699,  label: '1280x699-dev', dev: true },
];

// Generous timeouts — the game loop and drop animation take a few seconds.
const TIMEOUT_AIM_MS    = 20_000;   // wait for first AIM phase after drop animation
const TIMEOUT_FIRE_MS   = 30_000;   // wait for FIRE resolution → next AIM phase
const TIMEOUT_SHOP_MS   =  8_000;   // wait for Armoury overlay to appear

// ── Static file server ───────────────────────────────────────────────────────

function mimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    '.html': 'text/html',
    '.js':   'application/javascript',
    '.mjs':  'application/javascript',
    '.css':  'text/css',
    '.png':  'image/png',
    '.jpg':  'image/jpeg',
    '.svg':  'image/svg+xml',
    '.ico':  'image/x-icon',
    '.json': 'application/json',
    '.woff2': 'font/woff2',
    '.woff':  'font/woff',
  };
  return map[ext] || 'application/octet-stream';
}

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      // Strip query-string cache-busters (?v=N)
      const urlPath = req.url.split('?')[0];
      const filePath = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);

      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end(`Not found: ${urlPath}`);
          return;
        }
        res.writeHead(200, { 'Content-Type': mimeType(filePath) });
        res.end(data);
      });
    });

    server.listen(PORT, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
}

// ── Helpers ──────────────────────────────────────────────────────────────────

async function waitForState(page, expectedState, timeoutMs, context) {
  try {
    await page.waitForFunction(
      (state) => {
        // Access G through the module's exported object on the window
        // The game exposes G via window.__G (injected below) or we poll via DOM signals.
        return window.__smokeG && window.__smokeG.state === state;
      },
      expectedState,
      { timeout: timeoutMs }
    );
  } catch (e) {
    throw new Error(`Timed out waiting for G.state === '${expectedState}' (${context})`);
  }
}

async function saveScreenshot(page, label, suffix) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const filename = `${label.replace(/[^a-z0-9]/gi, '_')}_${suffix}.png`;
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false });
  return filename;
}

// ── Core smoke test for one viewport ─────────────────────────────────────────

async function runSmoke(browser, viewport) {
  const label = viewport.label;
  console.log(`\n  Running smoke test at ${label}…`);

  // Isolated storage context — no cross-contamination with saved games / prefs.
  const ctx = await browser.newContext({
    viewport,
    storageState: undefined,   // fresh context
    ignoreHTTPSErrors: true,
  });

  // Suppress all browser storage to avoid picking up saved prefs.
  await ctx.addInitScript(() => {
    // Override localStorage so the game starts with a clean slate.
    const _store = {};
    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem:    (k) => _store[k] ?? null,
        setItem:    (k, v) => { _store[k] = String(v); },
        removeItem: (k) => { delete _store[k]; },
        clear:      () => { Object.keys(_store).forEach(k => delete _store[k]); },
        get length() { return Object.keys(_store).length; },
        key:        (i) => Object.keys(_store)[i] ?? null,
      },
      writable: false,
    });
  });

  const page = await ctx.newPage();

  // Collect uncaught errors — fail the test if any occur.
  const browserErrors = [];
  page.on('pageerror', err => browserErrors.push(err));

  // Collect required-asset load failures.
  const failedAssets = [];
  page.on('requestfailed', req => {
    // Only flag JS/CSS — missing sprites are non-fatal for the smoke test.
    const url = req.url();
    if (url.endsWith('.js') || url.endsWith('.css')) {
      failedAssets.push(url);
    }
  });

  try {
    // ── 1. Load the Lobby ────────────────────────────────────────────────────
    console.log(`    [${label}] Loading Lobby…`);
    await page.goto(BASE_URL + (viewport.dev ? '/?dev' : ''), { waitUntil: 'networkidle' });

    // Inject a reference to G onto the window so our waitForState helper can poll it.
    // We do this after the game module has had a chance to run.
    await page.waitForFunction(() => document.getElementById('menu-overlay') &&
      !document.getElementById('menu-overlay').classList.contains('hidden'));

    // Startup must reach the name generator and register its click handler (#888).
    const name = page.locator('#opt-battle-name');
    if (!(await name.inputValue()).trim()) throw new Error('Missing initial battle name');
    await name.fill('Regression check');
    await page.click('#regen-name-btn');
    const generated = (await name.inputValue()).trim();
    if (!generated || generated === 'Regression check') throw new Error('Battle name did not regenerate');

    // Expose G on window.__smokeG by evaluating inside the page context.
    // The game module doesn't directly attach G to window, so we hook via the
    // importmap modules.  We poll G.state via a MutationObserver-free approach:
    // inject a small shim that re-reads the G export each animation frame.
    await page.evaluate(() => {
      // Try to get G from the already-loaded module graph via a dynamic import.
      import('./state.js').then(m => { window.__smokeG = m.G; });
    });

    // Allow the dynamic import to resolve.
    await page.waitForFunction(() => !!window.__smokeG, { timeout: 5000 });

    // ── 2. Configure a 2-player human match with predictable conditions ──────
    console.log(`    [${label}] Configuring 2-player match…`);

    // The game defaults to 2 human players — no row changes needed.
    // Exercise a non-planet gravity preset in Dev Mode. Use the controls
    // below in normal play without letting Random override them on Start.
    await page.evaluate(dev => {
      document.getElementById('opt-environment').value = dev ? 'chaos' : 'custom';
      // Terrain: plains (flattest option — reduces risk of a stray shot hitting
      // a tank hiding behind a hill).
      const terrainSel = document.getElementById('opt-terrain');
      if (terrainSel) terrainSel.value = 'plains';

      // Wind: set both min and max to 0 so there is never any wind.
      // We set the numeric inputs directly — the preset select only controls
      // which values are written to these inputs via a change handler, so we
      // bypass it and set the definitive values the game reads in startGame().
      const windMin = document.getElementById('opt-wind-min');
      if (windMin) windMin.value = '0';
      const windMax = document.getElementById('opt-wind-max');
      if (windMax) windMax.value = '0';
      const windPreset = document.getElementById('opt-wind-preset');
      if (windPreset) windPreset.value = 'none';

      // Starting cash: basic ($1,000) — enough to open the Armoury.
      const cashSel = document.getElementById('opt-starting-cash');
      if (cashSel) cashSel.value = '1000';

      // Weapon pack: none — avoids powerful weapons that could kill Team 2
      // with a 10% power straight-up shot due to terrain bounces.
      const packSel = document.getElementById('opt-weapon-pack');
      if (packSel) packSel.value = '0';

      // 1 tank per team — round cannot end from one kill.
      document.querySelectorAll('.player-tanks-input').forEach(inp => {
        inp.value = '1';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const globalTanks = document.getElementById('opt-tanks');
      if (globalTanks) {
        globalTanks.value = '1';
        globalTanks.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }, !!viewport.dev);

    // ── 3. Start the match ───────────────────────────────────────────────────
    console.log(`    [${label}] Starting match…`);
    await page.click('#start-btn');

    // Wait for the DROPPING → AIM transition (drop animation + landing).
    await waitForState(page, 'AIM', TIMEOUT_AIM_MS, 'waiting for first AIM after drop');
    console.log(`    [${label}] AIM state reached ✓`);
    await saveScreenshot(page, label, '01_aim');

    // Verify the HUD is visible and the fire button is present.
    const hudVisible = await page.evaluate(() => {
      const hud = document.getElementById('hud');
      return hud && !hud.classList.contains('invisible') && !hud.classList.contains('hidden');
    });
    if (!hudVisible) throw new Error('HUD is not visible in AIM state');

    // ── 4. Set shot angle and power via the Bottom Bar sliders ───────────────
    console.log(`    [${label}] Setting angle and power…`);
    await page.evaluate(() => {
      // Set angle to 90° (straight up) — the shot will land far away from both
      // tanks, so both players survive and play continues.
      const angleSlider = document.getElementById('angle');
      if (!angleSlider) throw new Error('angle slider not found');
      angleSlider.value = 90;
      angleSlider.dispatchEvent(new Event('input', { bubbles: true }));

      // Set power to 10% — low power keeps the projectile from travelling far
      // while still producing a valid shot.
      const powerSlider = document.getElementById('power');
      if (!powerSlider) throw new Error('power slider not found');
      powerSlider.value = 10;
      powerSlider.dispatchEvent(new Event('input', { bubbles: true }));
      if (document.getElementById('angle-readout').textContent !== '90°' ||
          document.getElementById('power-value').textContent !== '10') {
        throw new Error('Bottom Bar readouts did not follow the sliders');
      }
    });

    // ── 5. Fire ───────────────────────────────────────────────────────────────
    console.log(`    [${label}] Firing…`);
    const p1Idx = await page.evaluate(() => window.__smokeG.activeIdx);

    // Verify we are still in AIM state and the fire button is present before clicking.
    const canFire = await page.evaluate(() => {
      const G = window.__smokeG;
      const btn = document.getElementById('fire-btn');
      return G.state === 'AIM' && btn && !btn.disabled;
    });
    if (!canFire) throw new Error('Cannot fire: not in AIM state or fire button disabled');

    // Click the fire button (use dispatchEvent for reliability at all viewport sizes).
    await page.evaluate(() => {
      document.getElementById('fire-btn').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const hud = document.getElementById('hud');
      if (!hud.inert || getComputedStyle(hud).opacity !== '1') {
        throw new Error('The Bottom Bar must stay readable and locked during FIRE');
      }
    });
    const panel = page.locator('#dev-weapon-panel');
    if (await panel.isVisible() !== !!viewport.dev) throw new Error('Unexpected Weapon Tuning visibility');
    if (viewport.dev) {
      if (await page.evaluate(() => window.__smokeG.gravity) !== 19.6) throw new Error('Invalid Chaos gravity');
      if (await panel.locator('.tune-flight').innerText() !== 'Proving Ground physics · 9 m/s') {
        throw new Error('Missing Sabot launch speed in Weapon Tuning');
      }
      const playback = panel.getByRole('slider', { name: 'Playback' });
      if (await playback.inputValue() !== '4') throw new Error('Unexpected default playback rate');
      await playback.press('ArrowLeft');
      if (await page.evaluate(() => window.__smokeG.shotPlaybackRate) !== 3.5 ||
          await panel.getByRole('slider', { name: 'Launch speed' }).inputValue() !== '1') {
        throw new Error('Playback must change independently of launch speed');
      }
    }

    // ── 6. Wait for FIRE to resolve and next player to receive AIM ───────────
    console.log(`    [${label}] Waiting for shot to resolve…`);
    // State leaves AIM immediately on fire; wait for it to return to AIM for the
    // next player.  We also accept ENDROUND in case the shot (despite low power /
    // straight-up aim) somehow ends the round — that is a test failure.
    await page.waitForFunction(
      (p1) => {
        const G = window.__smokeG;
        if (!G) return false;
        if (G.state === 'ENDROUND' || G.state === 'ENDGAME') return true; // will fail below
        return G.state === 'AIM' && G.activeIdx !== p1;
      },
      p1Idx,
      { timeout: TIMEOUT_FIRE_MS }
    );

    // Fail the test if the round ended (a tank was destroyed).
    const stateAfterFire = await page.evaluate(() => window.__smokeG.state);
    if (stateAfterFire === 'ENDROUND' || stateAfterFire === 'ENDGAME') {
      throw new Error(`Round ended unexpectedly after test shot (G.state = ${stateAfterFire}). Both players should survive.`);
    }

    console.log(`    [${label}] Next player AIM received ✓`);
    await saveScreenshot(page, label, '02_next_player_aim');

    // Verify the new active player index changed.
    const p2Idx = await page.evaluate(() => window.__smokeG.activeIdx);
    if (p2Idx === p1Idx) throw new Error('Active player index did not change after shot');

    // Verify the HUD is still usable.
    const hudVisible2 = await page.evaluate(() => {
      const hud = document.getElementById('hud');
      return hud && !hud.inert && !hud.classList.contains('invisible') && !hud.classList.contains('hidden');
    });
    if (!hudVisible2) throw new Error('HUD is not visible and unlocked after shot resolution');
    if (viewport.dev) {
      if (!await panel.isVisible()) throw new Error('Weapon Tuning disappeared at the turn change');
      if (await panel.locator('.tune-playback output').innerText() !== '3.5×') {
        throw new Error('Playback changed at the turn change');
      }
      await panel.getByRole('button', { name: 'Reset' }).click();
      if (await page.evaluate(() => window.__smokeG.shotPlaybackRate) !== 4) {
        throw new Error('Reset did not restore the default playback rate');
      }
      await page.click('#dev-menu-close-btn');
    }

    // ── 7. Open the Armoury, verify contents, close it ───────────────────────
    console.log(`    [${label}] Opening Armoury…`);
    // Use dispatchEvent for reliability across all viewport sizes (the HUD
    // layout shifts at 1366x768 and Playwright's click can hit a sibling).
    await page.evaluate(() => {
      document.getElementById('shop-btn').dispatchEvent(
        new MouseEvent('click', { bubbles: true })
      );
    });

    // Wait for the shop overlay to become visible.
    await page.waitForFunction(
      () => {
        const overlay = document.getElementById('shop-overlay');
        return overlay && !overlay.classList.contains('hidden');
      },
      { timeout: TIMEOUT_SHOP_MS }
    );
    console.log(`    [${label}] Armoury opened ✓`);
    await saveScreenshot(page, label, '03_armoury_open');

    // Verify that at least one item row is rendered in the shop body.
    const shopItemCount = await page.evaluate(() =>
      document.querySelectorAll('#shop-items .shop-item, #shop-items [class*="shop-row"]').length
    );
    // The shop renders items dynamically; a non-zero count confirms it populated.
    // Allow 0 if the shop uses a different selector — check a broader heuristic.
    const shopBodyHasContent = await page.evaluate(() => {
      const body = document.getElementById('shop-items');
      return body && body.children.length > 0;
    });
    if (!shopBodyHasContent) throw new Error('Armoury item list appears empty');
    console.log(`    [${label}] Armoury items visible ✓`);

    // Close the Armoury using the Done button.
    // Use dispatchEvent so the click reaches the button regardless of any
    // HUD element that might overlap at smaller viewport sizes.
    await page.evaluate(() => {
      document.getElementById('shop-done-btn').dispatchEvent(
        new MouseEvent('click', { bubbles: true })
      );
    });

    // Wait for the overlay to hide.
    await page.waitForFunction(
      () => document.getElementById('shop-overlay').classList.contains('hidden'),
      { timeout: TIMEOUT_SHOP_MS }
    );
    console.log(`    [${label}] Armoury closed ✓`);

    // ── 8. Verify player can continue aiming ─────────────────────────────────
    console.log(`    [${label}] Verifying player can continue aiming…`);
    const aimStateAfterShop = await page.evaluate(() => window.__smokeG.state);
    if (aimStateAfterShop !== 'AIM') {
      throw new Error(`Expected AIM after closing Armoury, got ${aimStateAfterShop}`);
    }

    const hudVisible3 = await page.evaluate(() => {
      const hud = document.getElementById('hud');
      return hud && !hud.classList.contains('invisible') && !hud.classList.contains('hidden');
    });
    if (!hudVisible3) throw new Error('HUD not visible after Armoury closed');

    // Confirm angle and power sliders are interactive.
    const slidersEnabled = await page.evaluate(() => {
      const a = document.getElementById('angle');
      const p = document.getElementById('power');
      return a && !a.disabled && p && !p.disabled;
    });
    if (!slidersEnabled) throw new Error('Angle/power sliders are disabled after closing Armoury');

    console.log(`    [${label}] Player can continue aiming ✓`);
    await saveScreenshot(page, label, '04_post_armoury_aim');

    // ── Final browser error check ─────────────────────────────────────────────
    if (browserErrors.length > 0) {
      const msgs = browserErrors.map(e => e.message || String(e)).join('\n  ');
      throw new Error(`Uncaught browser errors:\n  ${msgs}`);
    }
    if (failedAssets.length > 0) {
      throw new Error(`Required asset load failures:\n  ${failedAssets.join('\n  ')}`);
    }

    console.log(`    [${label}] PASS ✓`);
    return { passed: true, label };

  } catch (err) {
    // Capture a failure screenshot before re-throwing.
    try {
      await saveScreenshot(page, label, 'FAILURE');
    } catch (_) { /* screenshot failure is non-fatal */ }
    console.error(`    [${label}] FAIL — ${err.message}`);
    return { passed: false, label, error: err };

  } finally {
    await ctx.close();
  }
}

// ── Entry point ───────────────────────────────────────────────────────────────

(async () => {
  let server;
  let exitCode = 0;

  try {
    // Start local static server.
    console.log(`Starting local server on ${BASE_URL}…`);
    server = await startServer();

    const browser = await chromium.launch({ headless: true });

    const results = [];
    for (const viewport of VIEWPORTS) {
      const result = await runSmoke(browser, viewport);
      results.push(result);
    }

    await browser.close();

    console.log('\n── Results ─────────────────────────────────────────────');
    let failures = 0;
    for (const r of results) {
      if (r.passed) {
        console.log(`  PASS  ${r.label}`);
      } else {
        console.error(`  FAIL  ${r.label} — ${r.error.message}`);
        failures++;
      }
    }

    if (failures > 0) {
      console.error(`\n${failures} of ${results.length} viewport(s) failed.`);
      console.error(`Screenshots saved to: ${SCREENSHOT_DIR}`);
      exitCode = 1;
    } else {
      console.log(`\nAll ${results.length} viewport(s) passed.`);
    }

  } catch (err) {
    console.error(`\nFatal error: ${err.message}`);
    console.error(err.stack);
    exitCode = 1;
  } finally {
    if (server) server.close();
  }

  process.exit(exitCode);
})();
