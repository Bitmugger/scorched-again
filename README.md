# Scorched Again

A modern web-based remake of Scorched Earth (1991) — the classic DOS turn-based artillery game by Wendell Hicken.

Up to 10 tanks. Destructible terrain. A shop full of weapons ranging from Baby Missiles to Death's Head nukes. Five AI archetypes from Moron to Cyborg. The mother of all web games.

## Running

Open `index.html` in a browser. No build step, no server required.

```
open index.html
```

## Architecture

All game logic is vanilla JavaScript split across purpose-built modules:

| File | Purpose |
|---|---|
| `index.html` | Single-page container; canvas + UI overlays |
| `style.css` | Game styling; dark theme with CSS custom properties |
| `terrain.js` | Heightmap generation (midpoint displacement) and crater carving |
| `physics.js` | Ballistic simulation; wind, gravity, projectile arcs |
| `weapons.js` | Weapon registry; damage falloff, special behaviours |
| `ai.js` | Five AI archetypes: Moron, Shooter, Tosser, Spoiler, Cyborg |
| `shop.js` | Economy system; payouts, interest, inventory, shop UI |
| `game.js` | State machine; game loop, rendering, turn management |

## Game state machine

```
MENU → BUY → AIM → FIRE → RESOLVE → BUY (next player)
                                   └→ ENDROUND (last player standing)
                                              └→ ENDGAME (all rounds done)
```

## Economy

- Each player starts with $1,000
- Surviving a round: +$200 · Kill: +$500
- 5% interest on held cash per round (encourages saving)
- Weapons bought in the shop persist across rounds

## Weapons overview

| Category | Examples |
|---|---|
| Standard | Baby Missile (free/∞), Missile, Baby Nuke, Nuke |
| Multi-warhead | MIRV (5 sub-projectiles) |
| Area | Napalm, Death's Head |
| Terrain | Dirt Bomb (raises terrain), Baby Digger, Digger |
| Utilities | Parachute, Fuel Can, Shield, Deflector Shield, Recharge Battery |

## AI archetypes

Matching the original game's named AI personalities:

- **Moron** — fires randomly
- **Shooter** — aims directly at target, ignores physics
- **Tosser** — corrects angle based on where the last shot landed
- **Spoiler** — grid-searches angle/power combinations accounting for wind and gravity
- **Cyborg** — Spoiler accuracy, targets whoever attacked it last or the weakest tank

## Physics configuration

Wind strength, gravity, and number of rounds are all configurable from the start menu, matching the original's deep physics tuning (Moon gravity through Jupiter, calm through gale-force wind).
