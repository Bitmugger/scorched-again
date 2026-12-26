# Scorched Again

A modern web-based remake of Scorched Earth (1991) — the classic DOS turn-based artillery game by Wendell Hicken.

Blow up your friends (or the AI) across destructible procedural terrain. Buy increasingly unhinged weapons between rounds. Adjust gravity, wind, and shot-edge physics to taste. Up to 10 tanks, up to 10 rounds, with a full economy of missiles, nukes, napalm, bouncing betties, mine fields, and tactical equipment.

## Running

The easiest way to play is with Python's built-in server:

```
python3 -m http.server 8080 --directory /path/to/scorched-again
```

Then open **http://localhost:8080** in your browser.

You can also open `index.html` directly from disk — no build step, no install, no dependencies.

## Architecture

Scorched Again is vanilla JavaScript and HTML5 Canvas. No frameworks, no bundler, no transpiler — just six JS modules loaded by `index.html`.

| File | Lines | Purpose |
|---|---|---|
| `index.html` | — | Single-page container: canvas element, all UI overlays (menus, shop, HUD, help), and script loading |
| `style.css` | — | Dark theme with CSS custom properties; HUD layout; shop and overlay styling |
| `game.js` | 5138 | Core state machine, game loop, rendering pipeline, turn management, HUD, all game logic not covered by a specialist module |
| `terrain.js` | 312 | Procedural heightmap via midpoint displacement; crater carving; terrain queries (height-at-x, occlusion checks) |
| `physics.js` | 155 | Ballistic simulation: projectile integration, wind/gravity application, apex detection, MIRV split, trajectory solving |
| `weapons.js` | 229 | Weapon registry: every weapon's cost, damage, radius, and special flags (mine fields, sweepers, parachutes, FSC, etc.) |
| `shop.js` | 168 | Economy: round payouts, interest, inventory management, shop UI rendering |
| `ai.js` | 421 | Twelve AI personalities, terrain occlusion awareness, noisy trajectory solver |

### Internal units

All physics run in SI units internally. `PX_PER_M = canvas.width / 1000` — the battlefield is 1000 m wide. All values shown to the player (distances, speeds, gravity) are converted to metric before display.

### Game state machine

```
MENU → BUY → DROPPING → AIM → FIRE → RESOLVE → BUY (next player)
                                               └→ ENDROUND (last tank standing)
                                                          └→ ENDGAME (all rounds done)

AIM → TARGET_PICK (Firing Solution Computer target selection)
FIRE → BOMBING (Post Apocalypse bombing run)
```

### Render z-order

Sky → particles → balloons/flying craft → terrain → mines → napalm/mud → tanks → mushroom clouds → markers → UI overlays

## Economy

| Event | Payout |
|---|---|
| Surviving a round | +$200 |
| Kill | +$500 |
| Interest on held cash | +5% per round |

Players start with $1,000. Cash carries over between rounds. Weapons bought in the shop persist until used.

## Weapons

| Category | Weapons |
|---|---|
| **Standard** | Basic Tonk Round (free, unlimited), Missile, Baby Nuke, Nuke, Mega Nuke |
| **MIRV** | MIRV-3, MIRV-3 (Heavy), MIRV-5, MIRV-5 (Heavy) — split at apex into sub-warheads |
| **Napalm** | Napalm (Small/Standard/Heavy), Inferno, Death's Head — liquid fire that flows across terrain |
| **Bouncing** | Bounce Round, Bouncing Betty, Heavy Betty, Chain Betty, Super Betty — ricochet with diminishing damage |
| **Mine Fields** | Light/Heavy Mine Field (3-mine and 5-mine variants) — proximity-triggered, expire after N rounds |
| **Terrain** | Dirt Ball, Heavy Dirt Ball (raise terrain), Mud Bomb, Heavy Mud Bomb (liquid deposit), Baby Digger, Digger |
| **Defence** | Shield (absorbs damage), Deflector Shield (reflects projectiles), Recharge Battery, Mine Sweeper, Heavy Mine Sweeper |
| **Parachutes** | Parachute, Deluxe Parachute, Emergency Parachute, Smart Parachute, Smart Deluxe Parachute |
| **Movement** | Fuel Can — reposition your tank up to 60 m before firing |
| **Utility** | Spotter, Ballistic Computer, Fire Control System — Firing Solution Computer tier, once per turn |
| **Repair** | Repair Kit (+5 HP), Super Repair Kit (full HP) |

## AI personalities

| Personality | Behaviour |
|---|---|
| **Moron** | Fires at a random angle and power |
| **Shooter** | Aims directly at the target, ignores wind and gravity |
| **Tosser** | Corrects aim based on where the previous shot landed |
| **Spoiler** | Grid-searches angle/power combinations accounting for wind and gravity |
| **Cyborg** | Spoiler accuracy; prioritises whoever last attacked it, then the weakest tank |
| **Grunt** | Targets the closest tank; ±50 m / ±10 km/h aim noise; switches after 3 misses |
| **Ricochet** | Prefers Bounce Rounds; falls back to Grunt-style with wrap awareness |
| **Recruit** | Random target selection; ±100 m / ±20 km/h noise — the least threatening CPU |
| **Wildcard** | Randomly alternates between Ricochet and Grunt style each engagement |
| **Berserker** | Switches target after every miss; 25% chance of erratic self-targeting |
| **Wrecker** | 25% chance to use terrain weapons to reshape the field before attacking |
| **Marksman** | Occasional perfect-solve streaks with zero aim noise |
| **Random Computer** | Resolves to a random personality at the start of each game |

All personalities check for terrain occlusion before choosing a target.

## Physics configuration

| Setting | Options |
|---|---|
| Gravity | Moon through Jupiter (configurable multiplier) |
| Wind | Calm through gale-force; fixed or variable per round |
| Shot edge | Fall off, wrap, or bounce at battlefield boundaries |
| Rounds | 1–10 |

Environment presets (Desolate, Lunar, Storm Sea, Infernal, Arctic, Canyon) set terrain style, background, wind, and gravity together.

## Multi-tank roster

Each player can field multiple tanks per round (configurable in the setup menu). Tab / Shift-Tab cycles the active tank. Active tanks are marked with chevron indicators at the top and bottom of the canvas. Each tank has its own aim memory between turns.

## Tests

```
npm test
```

Runs 48 unit and integration tests. Integration tests use a seeded PRNG (mulberry32) for deterministic physics replay.
