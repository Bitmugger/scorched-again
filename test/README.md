# Scorched Again — Test Suite

## Overview

Each suite covers a different part of the game.

| Suite | File | Command | What it tests |
|---|---|---|---|
| Unit | `test/unit.js` | `npm test` | Pure functions — physics, terrain, weapon calculations |
| Integration | `test/integration.js` | `npm test` | Game simulation in a Node vm with browser mocks |
| Smoke | `test/smoke.js` | `npm run test:smoke` | Full browser end-to-end player journey |
| Proving Ground | `test/lab*.test.mjs` | `node --test test/lab*.test.mjs` | Isolated motion, contact and playback |

## Proving Ground accuracy

Run `node --test test/lab-accuracy.test.mjs` to repeat the eight fixed cases in #700.
Each numerical failure gives the quantity, expected value, tolerance, measured value and absolute error.
Use the case name to repeat one failure, for example
`node --test --test-name-pattern='30°' test/lab-accuracy.test.mjs`.

The vacuum cases compare shots at 30° and 120° with the analytical parabola.
The shot centre reaches the ground at 60.2 m, one radius above the surface.
Between 120 Hz samples, linear interpolation can miss the true height by up to 9.81/(8 × 120²) m.
The following absolute tolerances include this error.

| Quantity | Tolerance |
|---|---:|
| Apex height | 0.00009 m |
| Impact time | 0.000003 s |
| Horizontal range | 0.00015 m |
| Other values, including the 2 s drop, wind, rebound and energy balance | 10⁻⁹ in the indicated SI unit |

## Simultaneous shots

Follow the [Playwright setup](#setup). Run `node test/lab-benchmark.js` from the repository root.
The benchmark loads only lab modules in headless Chromium. It runs separately from the regression tests.

Seed 659 fixes the Rolling terrain and the HEAT launch sequence.
Each larger batch includes all shots from the smaller batch. All shots stay airborne for the first 4 s.
Each row reports times for the whole batch. Compare results on the same machine with other applications idle.

| Measurement | Timed work |
|---|---|
| `simulationMsPerTick` | Mean cost per 120 Hz tick over 480 ticks. All shots advance together without recording or drawing. |
| `predictionMsPerBatch` | Total time to calculate and record every path to impact with `predict`. This includes physics. |
| `prepareMsPerFrame` | Time to retrieve all trails and display states from the recordings. |
| `drawMsPerFrame` | Canvas drawing and a readback to finish deferred work. Includes the range, cannon, trajectories and projectiles. |

Simulation and prediction use the median of five runs after one warm-up.
Frame measurements use the median of 41 samples across the first 4 s after five warm-up frames.
The native canvas is 1000×600. A second run scales it to 1500×900.
The timings exclude smoke, gauges, other controls and screen presentation. They do not predict game frame rates.

The benchmark checks the recorded state against direct simulation at 4 s and at impact.
At 60 Hz, it replays every shot at all seven playback speeds. It also tests 1× at 30 and 120 Hz.
Another run switches from 1× to 8× after 2 s. These are simulated refresh intervals.
Any difference in the playback clock, final position, velocity, energy or event sequence fails the run.
See [#701](https://github.com/Bitmugger/scorched-again/issues/701) for the initial measurements.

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
node --test test/lab*.test.mjs  # Proving Ground
npm run test:smoke      # smoke (browser) only
```

### Notes

- The smoke test uses an isolated `localStorage` context — it will not read or
  write your saved games or preferences.
- Screenshots are written to `test/screenshots/` on each run. Failure
  screenshots are named `<viewport>_FAILURE.png`.
- The test does not modify any game source files.
