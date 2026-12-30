# Scorched Again — Test Suite

## Overview

Three test suites cover different levels of the stack:

| Suite | File | Command | What it tests |
|---|---|---|---|
| Unit | `test/unit.js` | `npm test` | Pure functions — physics, terrain, weapon calculations |
| Integration | `test/integration.js` | `npm test` | Game simulation in a Node vm with browser mocks |
| Smoke | `test/smoke.js` | `npm run test:smoke` | Full browser end-to-end player journey |

---

## Smoke Test

The smoke test runs the real game in a Chromium browser via Playwright.
It covers the essential player journey at two viewports (1920×1080 and 1366×768):

1. Load the Lobby in a fresh, isolated browser context
2. Configure a 2-player match (2 human teams, 1 tank each, flat terrain, no wind)
3. Start the match and wait for the first AIM phase
4. Set shot angle (90°, straight up) and power (10%) via the Bottom Bar
5. Fire and verify the shot resolves without destroying either tank
6. Verify the next player receives the AIM state and usable controls
7. Open the Armoury, verify items are listed, then close it
8. Verify the player can continue aiming after closing the Armoury

Failure screenshots are saved to `test/screenshots/`.

### Setup

Install Node.js dependencies (run once):

```sh
npm install
```

Install the Chromium browser used by Playwright (run once):

```sh
npx playwright install chromium
```

### Running the smoke test

```sh
npm run test:smoke
```

The test starts its own local HTTP server on port 9731, runs both viewports,
then exits with code 0 on success or 1 on failure.

### Running all tests

```sh
npm test                # unit + integration only
npm run test:smoke      # smoke (browser) only
```

### Notes

- The smoke test uses an isolated `localStorage` context — it will not read or
  write your saved games or preferences.
- Screenshots are written to `test/screenshots/` on each run. Failure
  screenshots are named `<viewport>_FAILURE.png`.
- The test does not modify any game source files.
