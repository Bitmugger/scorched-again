import { mountExplosionLab } from './lab/explosion-lab.mjs';

// Scorched Again — main game controller
//
// State machine:
//   MENU → CONFIG (inline in MENU) → BUY → DROPPING → AIM → FIRE → RESOLVE → BUY | ENDROUND → ENDGAME
//
// ── Status bar placement principle ──────────────────────────────────────────
// TOP BAR (#top-bar): "What is the state of this battle?"
//   ✓ Battle name, round number, turn cycle   (persistent game context)
//   ✓ All-player roster: names, lives, cash, score
//   ✗ Aim controls, wind readout, action buttons  (use bottom HUD)
//
// BOTTOM HUD (#hud): "What am I about to do?"
//   ✓ Angle, power, weapon, wind, HP, cash   (current-shot parameters)
//   ✓ Fire, Shop, Surrender, Settings        (action triggers)
//   ✗ Other players' stats, battle/round     (use top bar)
//
// Rule: "How is the battle going?" → top bar.
//       "What should I fire?" → bottom HUD.

import { playSound, SFX_CATALOGUE, ensureAudio } from './audio.js';
import * as Weapons from './weapons.js';
import * as Terrain from './terrain.js';
import * as Physics from './physics.js';
import * as AI from './ai.js';
import * as Shop from './shop.js';
import { G, TANK_PROFILE } from './state.js';
import { initWeaponTuning } from './weapon-tuning.js';
import { drawScenery } from './lab/scenery.mjs';
import {
  generateBackground, generateStaticBgClouds, drawSky, updateClouds,
  drawBalloon, drawPlane, drawAlienShip, drawBalloons,
  drawMessages, drawParticles, drawWindsock,
  getLabelOpacity, drawShieldBubble, drawFuelIndicator, drawCharredTerrain,
  drawBurningFlames, drawSweeps, drawMines, drawMud, drawNapalmLayer,
  spawnMushroomCloud, drawMushrooms, redraw,
  drawActiveTankMarker, drawTankBody, drawParachute, drawTanks,
  spawnDamageNumber,
  spawnPadRings,
  MUSHROOM_SCALES,
  TANK_SPRITES, renderTankSpriteToCanvas,
  BALLOON_SPRITES, renderBalloonSpriteToCanvas,
  AIRPLANE_SPRITES, renderPlaneSpriteToCanvas,
  ALIEN_SPRITES, renderAlienSpriteToCanvas,
  showTargetingBanner, hideTargetingBanner,
  showDropMessage, hideDropMessage,
} from './renderer.js';
import {
  animateBalloonFall,
  animateShot, animateMirvSplit, onImpact,
  animateBettyChain, animateSub,
  drawExplosion, spawnEjecta,
  animateBounceShot, beginBombardment,
  runDeathSequence, animateMineFieldSplit,
  animateMudFlow, animateNapalmFlow,
} from './animations.js';
import {
  BALLOON_PALETTES, BANNER_TAUNTS,
  generateBannerText, maybeSpawnCraft, maybeSpawnBalloon,
  spawnCraftNow,
  updateBalloons, updateDropCrates,
  makeParticle, initParticles, updateParticles,
  updateDestroyedHulls, decayDestroyedHulls,
  updateSupplyCrates, decaySupplyCrates,
  updateLootBoxes, decayLootBoxes,
} from './entities.js';
import {
  openSettingsPanel, applySettings, executeSurrender, initShotSpeed, shotSpeedRate,
  saveGame, getSaves, renderSaveList, doLoadGame,
  openHelp, openEquipmentOverlay, startFuelMove, handleFuelMove, endFuelMove,
  enterFscTargetPick, runFscSolver, openPassiveEquipOverlay,
  showWeaponInfo, closeWeaponInfo,
} from './ui.js';
import {
  COLOUR_PALETTE, paletteVariants, resolvedColour, firstUnusedPrimaryIdx,
} from './colours.js';

  // ── State — all mutable state now lives in G (from state.js) ──────────────
  // Convenience aliases so existing code that reads these still works
  // (write operations must use xxx = ... directly)

  // ── Multi-tank helpers ────────────────────────────────────────────────────
  // Iterate every individual tank across all players. callback(player, tank, rosterIdx)
  function forEachTank(callback) {
    G.players.forEach(p => {
      p.tankRoster.forEach((t, ri) => {
        callback(p, t, ri);
      });
    });
  }

  // Find the tank closest to (px, py) within radius. Returns {player, tank, rosterIdx} or null.
  function findTankAt(px, py, radius) {
    let best = null, bestDist = radius;
    forEachTank((player, tank, ri) => {
      if (tank.hp <= 0 || !tank.alive) return;
      const d = Math.hypot(tank.x - px, tank.y - py);
      if (d < bestDist) { bestDist = d; best = { player, tank, rosterIdx: ri }; }
    });
    return best;
  }

  // ── Per-player battle statistics helper (#382) ──────────────────────────
  // Safely increments a numeric stat for a player.  stat objects are indexed
  // by player id.  Accepts an optional delta (default 1).
  function trackStat(playerId, key, delta = 1) {
    if (!G.battleStats[playerId]) return;
    const s = G.battleStats[playerId];
    s[key] = (s[key] || 0) + delta;
  }

  // Apply splash damage at (cx, cy) for a weapon. Handles shields, kills, scoring.
  function applySplashDamage(cx, cy, weapon, shooter) {
    const PX_PER_M = G.canvas.width / 1000;
    forEachTank((p, tank) => {
      if (tank.hp <= 0 || !tank.alive) return;
      const dist = Math.hypot(tank.x - cx, tank.y - cy);
      const dmg = Weapons.damageAt(weapon, dist / PX_PER_M);
      if (dmg <= 0) return;
      let actualDmg = dmg;

      // ── Per-tank shield system (#271) ───────────────────────────────────
      if (tank.activeShieldId && tank.shieldStrength > 0) {
        const shieldWeapon = Weapons.get(tank.activeShieldId);
        if (shieldWeapon) {
          const isDirectHit = dist < TANK_PROFILE.directHitRadius;

          if (shieldWeapon.oneHitWonder) {
            // One Hit Wonder: absorb 100%, then gone regardless of hit type
            actualDmg = 0;
            tank.shieldStrength = 0;
            tank.activeShieldId = null;
            tank.shield = 0;
            G.floatingMessages.push({ text: 'SHIELD GONE!', x: tank.x, y: tank.y - 50, age: 0, maxAge: 90, colour: '#ff4444' });
          } else if (isDirectHit) {
            // Direct hit: shield absorbs all damage, loses fixed strength
            const cost = tank.activeShieldId === 'shield-2' ? 15 : 20;
            actualDmg = 0;
            tank.shieldStrength -= cost;
            if (tank.shieldStrength <= 0) {
              tank.shieldStrength = 0;
              tank.activeShieldId = null;
              tank.shield = 0;
              G.floatingMessages.push({ text: 'SHIELD GONE!', x: tank.x, y: tank.y - 50, age: 0, maxAge: 90, colour: '#ffaa00' });
            } else {
              tank.shield = tank.shieldStrength;
            }
          } else {
            // Splash damage: proportional reduction
            const str = tank.shieldStrength;
            const shieldFactor = str / 100;
            const costFactor = tank.activeShieldId === 'shield-2' ? 0.3 : 0.5;
            actualDmg = Math.round(dmg * (1 - shieldFactor));
            const shieldLoss = Math.round(dmg * shieldFactor * costFactor);
            tank.shieldStrength = Math.max(0, tank.shieldStrength - shieldLoss);
            if (tank.shieldStrength <= 0) {
              tank.shieldStrength = 0;
              tank.activeShieldId = null;
              tank.shield = 0;
              G.floatingMessages.push({ text: 'SHIELD GONE!', x: tank.x, y: tank.y - 50, age: 0, maxAge: 90, colour: '#ffaa00' });
            } else {
              tank.shield = tank.shieldStrength;
            }
          }
        }
      }
      // Track damage score before deducting HP
      if (G.scoreMode === 'damage' && shooter && shooter.id !== p.id && tank.hp > 0) {
        shooter.score += Math.round(Math.min(actualDmg, tank.hp));
      }

      // ── Battle stats tracking (#382) ─────────────────────────────────────
      if (actualDmg > 0 && shooter) {
        const effDmg = Math.min(actualDmg, Math.max(0, tank.hp));  // capped at remaining HP
        const isSelf = shooter.id === p.id;
        if (isSelf) {
          trackStat(shooter.id, 'shotsSelfDamage');
          trackStat(shooter.id, 'totalSelfDamage', effDmg);
        } else {
          trackStat(shooter.id, 'shotsDealtDamage');
          trackStat(shooter.id, 'totalDamageDealt', effDmg);
          // Highest single-shot damage (track damage per shot via weaponDamageTotals summing is handled at fire time; here track max enemy damage)
          const bs = G.battleStats[shooter.id];
          if (bs && effDmg > (bs.highestSingleShot || 0)) bs.highestSingleShot = effDmg;
          // Weapon damage totals
          const wid = weapon?.id || 'baby-missile';
          if (bs) {
            if (!bs.weaponDamageTotals) bs.weaponDamageTotals = {};
            bs.weaponDamageTotals[wid] = (bs.weaponDamageTotals[wid] || 0) + effDmg;
          }
        }
      }

      tank.hp -= actualDmg;
      p.lastAttacker = shooter ? shooter.id : null;
      // Floating damage number
      if (actualDmg > 0) {
        const isSelf = !!(shooter && shooter.id === p.id);
        spawnDamageNumber(tank.x, tank.y - 20, actualDmg, isSelf);
        // Battle log: record damage event (#814)
        const _hitType = dist < TANK_PROFILE.directHitRadius ? 'direct' : 'splash';
        logEvent('damage', {
          hitType:      _hitType,
          hpLost:       actualDmg,
          victimPlayer: p.name,
          victimTank:   tank.name || '',
          victimColour: p.colour,
          shooterName:  shooter ? shooter.name : '',
          weaponName:   weapon?.name || '',
        });
      }
      if (tank.hp <= 0) {
        // ── Spawn Destroyed Tank Hull if overkill is small (#369) ──────────
        // hp is still negative at this point (before clamping to 0)
        if (Math.abs(tank.hp) < 20) {
          if (!G.destroyedHulls) G.destroyedHulls = [];
          G.destroyedHulls.push({
            x: tank.x,
            y: tank.y,
            hp: 10,
            maxHp: 10,
            decayPerRound: 2.0,
            detonateCondition: 'HP',
            spriteId: p.tankSpriteId,
            colour: '#444444',
          });
        }
        // ── Loot Box: 5% chance on tank death (#371) ──────────────────────
        if (Math.random() < 0.05) {
          const eligible = Object.entries(p.inventory || {}).filter(([id, count]) => {
            if (count <= 0) return false;
            const w = Weapons.get(id);
            return w && !w.infinite && !w.unlimited;
          });
          if (eligible.length > 0) {
            const [chosenId] = eligible[Math.floor(Math.random() * eligible.length)];
            p.inventory[chosenId]--;
            if (p.inventory[chosenId] <= 0) delete p.inventory[chosenId];
            const overkill = tank.hp; // negative value
            let lootVx, lootVy;
            if (overkill >= -19) {
              lootVx = 0;
              lootVy = -15;
            } else {
              lootVx = (Math.random() - 0.5) * 20;
              lootVy = -(40 + Math.random() * 20);
            }
            if (!G.lootBoxes) G.lootBoxes = [];
            G.lootBoxes.push({
              x: tank.x,
              y: tank.y - 10,
              vx: lootVx,
              vy: lootVy,
              hp: 8,
              maxHp: 8,
              decayPerRound: 2.0,
              weapon: chosenId,
              hasParachute: true,
              chuteDeploy: false,
              landed: false,
              collected: false,
            });
          }
        }
        tank.hp = 0;
        tank.alive = false;
        const isSelfKill = shooter && shooter.id === p.id;
        const isSelfDestruct = G.killedThisRound.length > 0 && G.killedThisRound[G.killedThisRound.length-1]?.selfDestruct;
        G.killedThisRound.push({ killer: shooter ? shooter.id : -1, victim: p.id, overkill: Math.abs(tank.hp) });
        // Award kill reward immediately
        const isSelfDestructKill = G.killedThisRound[G.killedThisRound.length-1]?.selfDestruct;
        if (shooter && shooter.id !== p.id && !isSelfDestructKill) {
          const reward = G.killReward || 1000;
          shooter.cash += reward;
          shooter.totalRewards = (shooter.totalRewards || 0) + reward;
          if (G.scoreMode === 'money') shooter.score += reward;
          G.floatingMessages.push({
            text: `+$${reward.toLocaleString()} kill reward!`,
            x: tank.x, y: tank.y - 60, age: 0, maxAge: 120, colour: '#ffe080',
          });
          // ── Kill stats (#382) ──────────────────────────────────────────────
          trackStat(shooter.id, 'killEarnings', reward);
          trackStat(shooter.id, 'overkillDamage', Math.abs(tank.hp));
          if (p.aiType) trackStat(shooter.id, 'aiKills');
          else          trackStat(shooter.id, 'humanKills');
          // Longest kill distance (metres)
          const PX_PER_M_K = G.canvas.width / 1000;
          const shooterTank = shooter.tankRoster[shooter.activeTankIdx];
          if (shooterTank) {
            const distM = Math.round(Math.hypot(shooterTank.x - tank.x, shooterTank.y - tank.y) / PX_PER_M_K);
            const bs = G.battleStats[shooter.id];
            if (bs && distM > (bs.longestKillDistance || 0)) bs.longestKillDistance = distM;
          }
        }
        // Progressive kills: increment counter and update reward
        G.killCount = (G.killCount || 0) + 1;
        if (G.rewardMode === 'progressive-kills') {
          G.killReward = Math.min(1000 + G.killCount * 100, 5000);
        }
        if (!isSelfDestruct) {
          if (G.scoreMode === 'kills') {
            if (shooter && !isSelfKill) shooter.score += 100;
            else if (isSelfKill) p.score -= 100;
          } else if (G.scoreMode === 'damage') {
            if (isSelfKill) p.score -= 100;
          }
        }
        p.killHistory = p.killHistory || [];
        const killerLabel = shooter
          ? (shooter.tankRoster[shooter.activeTankIdx]?.name
              ? `${shooter.name} · ${shooter.tankRoster[shooter.activeTankIdx].name}`
              : shooter.name)
          : 'environment';
        p.killHistory.push({ killedBy: killerLabel, tankName: tank.name || '', inRound: G.round, inCycle: G.turnCycle });
        // Battle log: tank destroyed
        logEvent('kill', {
          victimPlayer: p.name,
          victimTank: tank.name || '',
          victimColour: p.colour,
          killerLabel,
        });
        // Floating kill announcement
        const tankLabel = tank.name ? ` (${tank.name})` : '';
        G.floatingMessages.push({
          text: shooter
            ? `${shooter.name} destroys ${p.name}${tankLabel}!`
            : `${p.name}${tankLabel} destroyed!`,
          x: tank.x, y: tank.y - 40,
          age: 0, maxAge: 150, colour: '#ff8844',
        });
      }
    });

    // ── Mine splash damage (#369) ──────────────────────────────────────────
    // Reduce nearby mine hp by their splash damage amount; silently remove if depleted
    if (G.activeMines && G.activeMines.length > 0) {
      const PX_PER_M2 = G.canvas.width / 1000;
      G.activeMines = G.activeMines.filter(function(mine) {
        const dist = Math.hypot(mine.x - cx, mine.y - cy);
        const dmg = Weapons.damageAt(weapon, dist / PX_PER_M2);
        if (dmg > 0) {
          mine.hp = (mine.hp ?? mine.roundsLeft ?? 1) - dmg;
          if (mine.hp <= 0) return false; // silent removal
        }
        return true;
      });
    }
  }

  // Snap all living tanks to terrain after explosions
  function snapTanksToTerrain() {
    forEachTank((p, tank) => {
      if (tank.hp <= 0 || !tank.alive) return;
      const groundY = Terrain.groundAt(tank.x);
      // Only snap downward — floating tanks settle to the surface.
      // Tanks below the surface (tank.y > groundY) are buried; leave them in place.
      if (tank.y < groundY) tank.y = groundY;
    });
    // Also snap destroyed tank hulls to terrain (#369)
    if (G.destroyedHulls) {
      G.destroyedHulls.forEach(dth => {
        dth.y = Terrain.groundAt(dth.x);
      });
    }
    // Also snap supply crates to terrain (#369)
    if (G.supplyCrates) {
      G.supplyCrates.forEach(sc => {
        const gy = Terrain.groundAt(sc.x);
        if (sc.landed && sc.y < gy) sc.y = gy;
      });
    }
    // Also snap loot boxes to terrain (#371)
    if (G.lootBoxes) {
      G.lootBoxes.forEach(lb => {
        const gy = Terrain.groundAt(lb.x);
        if (lb.landed && lb.y < gy) lb.y = gy;
      });
    }
  }

  // #613: Snap tanks to terrain but skip tanks that are now floating above a gap.
  // Those tanks are launched as airborne fallers instead — they must not be snapped.
  // Non-tank objects (hulls, crates, loot boxes) are always snapped.
  function snapTanksToTerrainExcludingFallers() {
    forEachTank((p, tank) => {
      if (tank.hp <= 0 || !tank.alive) return;
      if (tank.airborne) return; // already airborne — do not snap
      const groundY = Terrain.groundAt(tank.x);
      if (tank.y < groundY - 2) {
        // Tank is above terrain — launch it via the shared airborne physics path.
        // fromExplosion marks it so checkFallDamage can count it in its scan.
        tank.airborne = {
          vy:            0,
          parachute:     false,
          damageImmune:  false,
          apexY:         tank.y,
          fromExplosion: true, // #613: identified by checkFallDamage callback scan
        };
      } else if (tank.y < groundY) {
        // Tank is at or just below surface — snap it down (settled, no gap).
        tank.y = groundY;
      }
    });
    // Always snap destroyed tank hulls to terrain (#369)
    if (G.destroyedHulls) {
      G.destroyedHulls.forEach(dth => {
        dth.y = Terrain.groundAt(dth.x);
      });
    }
    // Always snap supply crates to terrain (#369)
    if (G.supplyCrates) {
      G.supplyCrates.forEach(sc => {
        const gy = Terrain.groundAt(sc.x);
        if (sc.landed && sc.y < gy) sc.y = gy;
      });
    }
    // Always snap loot boxes to terrain (#371)
    if (G.lootBoxes) {
      G.lootBoxes.forEach(lb => {
        const gy = Terrain.groundAt(lb.x);
        if (lb.landed && lb.y < gy) lb.y = gy;
      });
    }
  }

  // (state variables removed — now live in G)

  // ── Environment presets ──────────────────────────────────────────────────
  const ENV_PRESETS = {
    'classic':        { terrain: 'hilly',     background: 'sunny',  windPreset: 'mild',   windMin: 0,  windMax: 25,  cloudDensity: 'light',  shotWrap: 'off',  postApocalypse: 'off', gravity: '9.8',  gravityMs2: 9.8,  flyingCraft: 'on',  balloonWind: 20, dropOrder: 'grouped' },
    'mountain-siege': { terrain: 'mountains', background: 'stormy', windPreset: 'strong', windMin: 25, windMax: 60,  cloudDensity: 'medium', shotWrap: 'off',  postApocalypse: 'off', gravity: '9.8',  gravityMs2: 9.8,  flyingCraft: 'on',  balloonWind: 20, dropOrder: 'grouped' },
    'canyon-duel':    { terrain: 'canyon',    background: 'sunny',  windPreset: 'mild',   windMin: 0,  windMax: 25,  cloudDensity: 'light',  shotWrap: 'off',  postApocalypse: 'off', gravity: '9.8',  gravityMs2: 9.8,  flyingCraft: 'on',  balloonWind: 20, dropOrder: 'grouped' },
    'night-raid':     { terrain: 'hilly',     background: 'stars',  windPreset: 'strong', windMin: 25, windMax: 60,  cloudDensity: 'off',    shotWrap: 'off',  postApocalypse: 'off', gravity: '9.8',  gravityMs2: 9.8,  flyingCraft: 'on',  balloonWind: 20, dropOrder: 'grouped' },
    'wasteland':      { terrain: 'plains',    background: 'stars',  windPreset: 'mild',   windMin: 0,  windMax: 25,  cloudDensity: 'off',    shotWrap: 'off',  postApocalypse: 'on',  gravity: '9.8',  gravityMs2: 9.8,  flyingCraft: 'off', balloonWind: 20, dropOrder: 'grouped' },
    'chaos':          { terrain: 'chaos',     background: 'stormy', windPreset: 'gale',   windMin: 50, windMax: 100, cloudDensity: 'heavy',  shotWrap: 'wrap', postApocalypse: 'on',  gravity: '19.6', gravityMs2: 19.6, flyingCraft: 'on',  balloonWind: 20, dropOrder: 'random' },
    'alien-front':    { terrain: 'mountains', background: 'stars',  windPreset: 'gale',   windMin: 50, windMax: 100, cloudDensity: 'off',    shotWrap: 'wrap', postApocalypse: 'on',  gravity: '1.6',  gravityMs2: 1.6,  flyingCraft: 'off', balloonWind: 20, dropOrder: 'grouped' },
    'rolling-thunder': { terrain: 'hilly',   background: 'stormy', windPreset: 'strong', windMin: 20, windMax: 55,  cloudDensity: 'heavy',  shotWrap: 'off',  postApocalypse: 'off', gravity: '9.8',  gravityMs2: 9.8,  flyingCraft: 'on',  balloonWind: 20, dropOrder: 'grouped' },
    'dead-zone':       { terrain: 'chaos',   background: 'stars',  windPreset: 'gale',   windMin: 55, windMax: 90,  cloudDensity: 'off',    shotWrap: 'wrap', postApocalypse: 'on',  gravity: '4.9',  gravityMs2: 4.9,  flyingCraft: 'off', balloonWind: 20, dropOrder: 'random' },
  };

  function applyEnvironmentPreset(presetId) {
    const p = ENV_PRESETS[presetId];
    if (!p) return;
    document.getElementById('opt-terrain').value          = p.terrain;
    document.getElementById('opt-background').value       = p.background;
    document.getElementById('opt-wind-preset').value      = p.windPreset;
    document.getElementById('opt-wind-min').value         = p.windMin;
    document.getElementById('opt-wind-max').value         = p.windMax;
    document.getElementById('opt-cloud-density').value    = p.cloudDensity;
    document.getElementById('opt-shot-wrap').value        = p.shotWrap;
    document.getElementById('opt-post-apocalypse').checked = p.postApocalypse === 'on';
    // Chaos and Dead Zone use custom gravity values absent from the planet list.
    const gravity = document.getElementById('opt-gravity');
    gravity.value = p.gravity;
    if (!gravity.value) gravity.value = 'custom';
    document.getElementById('opt-gravity-ms2').value      = p.gravityMs2;
    document.getElementById('opt-flying-craft').checked   = p.flyingCraft !== 'off';
    document.getElementById('opt-balloon-wind').value     = p.balloonWind;
    document.getElementById('opt-drop-order').value       = p.dropOrder;
    regenBattleName();
  }

  function resolveEnvironment() {
    const envSel = document.getElementById('opt-environment');
    if (!envSel) return;
    let env = envSel.value;
    if (env === 'random') {
      const keys = Object.keys(ENV_PRESETS);
      env = keys[Math.floor(Math.random() * keys.length)];
    }
    G.worldPreset = ENV_PRESETS[env] ? env : 'custom';
    if (env.startsWith('custom-preset:')) {
      const name = env.slice('custom-preset:'.length);
      const preset = loadCustomPresets().find(p => p.name === name);
      if (preset) applyCustomPreset(preset);
      return;
    }
    if (ENV_PRESETS[env]) {
      applyEnvironmentPreset(env);
    }
    // 'custom' — leave all controls as the user set them
  }

  // ── Lobby & Battle Conditions preference persistence (#411) ─────────────
  // Versioned key — bump version suffix if schema changes (old key silently discarded)
  // v2 (#517): dropped players (team names/count always start fresh); dropped legacy key fallback
  const PREFS_KEY      = 'scorched-again-prefs-v2';
  const LAST_CONFIG_KEY = 'scorched-last-config'; // legacy key (#278) — kept for removeItem only

  function saveLastConfig() {
    try {
      const get = id => document.getElementById(id)?.value;
      // Save Lobby + Battle Conditions settings only; players omitted (#517 — always start fresh)
      const prefs = {
        _v:            2,
        environment:   get('opt-environment'),
        startingCash:  get('opt-starting-cash'),
        weaponPack:    get('opt-weapon-pack'),
        scoreMode:     get('opt-score-mode'),
        rounds:        get('opt-rounds'),
        // Battle Conditions
        shotWrap:      get('opt-shot-wrap'),
        dropOrder:     get('opt-drop-order'),
        tanks:         get('opt-tanks'),

        rewardMode:       get('opt-reward-mode'),
        interestRate:     get('opt-interest-rate'),
        priceInflation:   get('opt-price-inflation'),
        tankFiringOrder: document.getElementById('opt-tank-firing-order')?.value ?? 'free',
        trajectoryTrails: document.getElementById('opt-trajectory-trails').checked,
        playingOrder:     document.getElementById('opt-playing-order')?.value ?? 'random',
      };
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  function restoreLastConfig() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const cfg = JSON.parse(raw);
      if (cfg._v !== 2) return;

      // Restore form fields — team names/count always start fresh (#517)
      const setVal = (id, val) => {
        if (val === undefined || val === null) return;
        const el = document.getElementById(id);
        if (el) el.value = val;
      };
      // Apply environment preset (sets all env controls correctly)
      if (cfg.environment) {
        const envEl = document.getElementById('opt-environment');
        if (envEl) { envEl.value = cfg.environment; applyEnvironmentPreset(cfg.environment); }
      }
      setVal('opt-starting-cash',  cfg.startingCash);
      // 'all' (Loaded for Bear) is dev-only; fall back to '500' if saved pref was 'all' in non-dev mode
      setVal('opt-weapon-pack', cfg.weaponPack === 'all' && !G.devMode ? '500' : cfg.weaponPack);
      setVal('opt-score-mode',     cfg.scoreMode);
      setVal('opt-rounds',         cfg.rounds);
      setVal('opt-shot-wrap',      cfg.shotWrap);
      setVal('opt-drop-order',     cfg.dropOrder);
      setVal('opt-tanks',          cfg.tanks);

      setVal('opt-reward-mode',    cfg.rewardMode);
      setVal('opt-interest-rate',  cfg.interestRate);
      setVal('opt-price-inflation',cfg.priceInflation);
      const etoEl = document.getElementById('opt-tank-firing-order');
      if (etoEl) etoEl.value = cfg.tankFiringOrder ?? 'free';
      document.getElementById('opt-trajectory-trails').checked = cfg.trajectoryTrails ?? true;
      setVal('opt-playing-order', cfg.playingOrder);
    } catch (_) {}
  }

  function resetPrefsToDefaults() {
    // Called only after user confirms via showResetConfirm (#503)
    try {
      localStorage.removeItem(PREFS_KEY);
      localStorage.removeItem(LAST_CONFIG_KEY);
      localStorage.removeItem(WEAPON_AVAIL_KEY); // #445 — clear weapon availability too
    } catch (_) {}
    // Reset playerDefs and rebuild lobby team rows
    playerDefs.length = 0;
    playerDefs.push(
      { name: 'Team 1', type: 'human', primaryIdx: 0, variantIdx: 0, colour: resolvedColour(0, 0) },
      { name: 'Team 2', type: 'human', primaryIdx: 1, variantIdx: 0, colour: resolvedColour(1, 0) }
    );
    buildMenu();
    // Reset environment dropdown + all advanced env fields (#482)
    const envEl = document.getElementById('opt-environment');
    if (envEl) { envEl.value = 'random'; applyEnvironmentPreset('random'); }
    // Reset lobby economy / battle-rules fields to their HTML defaults (#482)
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
    setVal('opt-starting-cash',  '1000');
    setVal('opt-score-mode',     'kills');
    setVal('opt-weapon-pack',    G.devMode ? 'all' : '500');
    document.getElementById('opt-trajectory-trails').checked = true;
    setVal('opt-reward-mode',    'fixed');
    setVal('opt-interest-rate',  '10');
    setVal('opt-price-inflation','on');
    setVal('opt-tanks',          '3');
    setVal('opt-max-tanks',      '6');
    // Re-render weapons availability list to reflect cleared defaults (#503)
    buildWeaponsAvailabilityList();
  }

  // Show confirmation dialog before wiping settings (#503)
  function showResetConfirm() {
    const dlg = document.getElementById('reset-confirm-dialog');
    if (!dlg) return;
    dlg.classList.remove('hidden');

    function closeConfirm() {
      dlg.classList.add('hidden');
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); closeConfirm(); }
    }

    document.addEventListener('keydown', onKey);

    document.getElementById('reset-confirm-cancel-btn').onclick = closeConfirm;
    document.getElementById('reset-confirm-ok-btn').onclick = () => {
      closeConfirm();
      resetPrefsToDefaults();
    };
  }

  // ── Weapon availability tab (#445) ────────────────────────────────────
  const WEAPON_AVAIL_KEY = 'scorched-weapon-availability';

  // Subcategory order mirrors shop.js grouping (weapons first, then equipment).
  const AVAIL_SUBCAT_ORDER = [
    'Direct Fire', 'Area Blast', 'MIRV', 'Incendiary', 'Rollers', 'Bouncers',
    'Mine Fields', 'Mine Sweepers', 'Terrain Shapers', 'Terrain Builders', 'Terrain Destroyers',
    'Special Shots',
    'Parachutes', 'Shields & Armour', 'Repair & Recovery', 'Mobility',
    'Fire Control Systems', 'Other'
  ];

  function buildWeaponsAvailabilityList() {
    const listEl = document.getElementById('adv-weapons-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    const saved = loadWeaponAvailability();
    const allItems = Weapons.shopList();

    // Group by subcategory
    const grouped = {};
    allItems.forEach(w => {
      const cat = w.subcategory || 'Other';
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(w);
    });

    const orderedCats = AVAIL_SUBCAT_ORDER.filter(c => grouped[c]);
    const extraCats   = Object.keys(grouped).filter(c => !AVAIL_SUBCAT_ORDER.includes(c));

    [...orderedCats, ...extraCats].forEach(cat => {
      const items = grouped[cat];
      if (!items || items.length === 0) return;

      // #891 — wrap each category in a bordered group card
      const group = document.createElement('div');
      group.className = 'adv-weapon-group';

      const header = document.createElement('div');
      header.className = 'adv-weapon-category';

      const catLabel = document.createElement('span');
      catLabel.textContent = cat;

      const catToggleLabel = document.createElement('label');
      catToggleLabel.className = 'avail-toggle';
      const catCheckbox = document.createElement('input');
      catCheckbox.type = 'checkbox';
      catCheckbox.className = 'cat-bulk-toggle';
      catCheckbox.dataset.cat = cat;
      const catTrack = document.createElement('span');
      catTrack.className = 'avail-toggle-track';
      catToggleLabel.appendChild(catCheckbox);
      catToggleLabel.appendChild(catTrack);

      header.appendChild(catLabel);
      header.appendChild(catToggleLabel);
      group.appendChild(header);

      items.forEach(w => {
        const available = saved[w.id] !== false;
        // Build pill/toggle switch row (#555)
        const row = document.createElement('div');
        row.className = 'adv-weapon-item';
        row.innerHTML =
          `<label class="avail-toggle">` +
            `<input type="checkbox" id="avail-${w.id}" data-weapon-id="${w.id}"${available ? ' checked' : ''}>` +
            `<span class="avail-toggle-track"></span>` +
          `</label>` +
          `<label for="avail-${w.id}" class="avail-weapon-name">${w.name}</label>`;
        // Attach save listener — also syncs category pill (#892)
        row.querySelector('input[type=checkbox]').addEventListener('change', () => {
          saveWeaponAvailability();
          const allOn = [...group.querySelectorAll('.adv-weapon-item input[type=checkbox]')]
            .every(cb => cb.checked);
          catCheckbox.checked = allOn;
        });
        group.appendChild(row);
      });

      // Set initial category pill state (#892)
      const allChecked = items.every(w => saved[w.id] !== false);
      catCheckbox.checked = allChecked;

      // Category pill click handler (#892)
      catCheckbox.addEventListener('change', () => {
        const on = catCheckbox.checked;
        group.querySelectorAll('.adv-weapon-item input[type=checkbox]').forEach(cb => {
          cb.checked = on;
        });
        saveWeaponAvailability();
      });

      listEl.appendChild(group);
    });
  }

  function saveWeaponAvailability() {
    const avail = {};
    document.querySelectorAll('#adv-weapons-list input[type=checkbox]').forEach(cb => {
      avail[cb.dataset.weaponId] = cb.checked;
    });
    try { localStorage.setItem(WEAPON_AVAIL_KEY, JSON.stringify(avail)); } catch (_) {}
    return avail;
  }

  function loadWeaponAvailability() {
    try {
      const raw = localStorage.getItem(WEAPON_AVAIL_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  // ── Gravity label helper (#457) ────────────────────────────────────────
  function gravityLabel(ms2) {
    const v = parseFloat(ms2);
    if (isNaN(v)) return '—';
    if (v === 0.3) return 'Ceres';
    if (v === 0.6) return 'Pluto';
    if (v === 1.6 || v === 1.62) return 'Moon';
    if (v === 3.7) return 'Mars';
    if (v === 8.9) return 'Venus';
    if (v === 9.8) return 'Earth';
    if (v === 10.4) return 'Saturn';
    if (v === 11.2) return 'Neptune';
    if (v === 24.8) return 'Jupiter';
    if (v === 274.0) return 'Sun';
    if (v === 0.0) return 'Asteroid-like';
    if (v <= 0.2) return 'Ceres-like';
    if (v <= 0.5) return 'Pluto-like';
    if (v <= 0.9) return 'Pluto-like';
    if (v <= 1.5) return 'Moon-like';
    if (v <= 2.4) return 'Moon-like';
    if (v <= 3.6) return 'Mars-like';
    if (v <= 5.9) return 'Mars-like';
    if (v <= 8.8) return 'Venus-like';
    if (v <= 9.2) return 'Venus-like';
    if (v <= 10.0) return 'Earth-like';
    if (v <= 10.3) return 'Saturn-like';
    if (v <= 10.7) return 'Saturn-like';
    if (v <= 11.1) return 'Neptune-like';
    if (v <= 17.9) return 'Neptune-like';
    if (v <= 24.7) return 'Jupiter-like';
    if (v <= 34.9) return 'Jupiter-like';
    if (v <= 74.9) return 'Super-Jovian';
    if (v <= 224.9) return 'Extreme Planetary';
    if (v <= 273.9) return 'Sun-like';
    return 'Sun';
  }

  // ── Custom Environment Presets (#126) ───────────────────────────────────
  const CUSTOM_PRESETS_KEY = 'scorched-env-presets';
  // Reserved names — cannot be used for custom presets
  const FACTORY_ENV_NAMES = new Set([
    'random','classic','mountain siege','canyon duel',
    'night raid','wasteland','chaos','alien front',
    'rolling thunder','dead zone','custom',
  ]);

  function loadCustomPresets() {
    try { return JSON.parse(localStorage.getItem(CUSTOM_PRESETS_KEY) || '[]'); }
    catch { return []; }
  }

  function saveCustomPresets(presets) {
    localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(presets));
  }

  function captureCurrentSettings(name) {
    return {
      name,
      terrain:        document.getElementById('opt-terrain').value,
      background:     document.getElementById('opt-background').value,
      windPreset:     document.getElementById('opt-wind-preset').value,
      windMin:        parseInt(document.getElementById('opt-wind-min').value, 10),
      windMax:        parseInt(document.getElementById('opt-wind-max').value, 10),
      cloudDensity:   document.getElementById('opt-cloud-density').value,
      shotWrap:       document.getElementById('opt-shot-wrap').value,
      postApocalypse: document.getElementById('opt-post-apocalypse').checked ? 'on' : 'off',
      gravity:        document.getElementById('opt-gravity').value,
      gravityMs2:     parseFloat(document.getElementById('opt-gravity-ms2').value),
      flyingCraft:    document.getElementById('opt-flying-craft').checked ? 'on' : 'off',
      balloonWind:    parseInt(document.getElementById('opt-balloon-wind').value, 10),
      dropOrder:      document.getElementById('opt-drop-order').value,
    };
  }

  function applyCustomPreset(preset) {
    document.getElementById('opt-terrain').value          = preset.terrain        ?? 'hilly';
    document.getElementById('opt-background').value       = preset.background     ?? 'random';
    document.getElementById('opt-wind-preset').value      = preset.windPreset     ?? 'mild';
    document.getElementById('opt-wind-min').value         = preset.windMin        ?? 0;
    document.getElementById('opt-wind-max').value         = preset.windMax        ?? 25;
    document.getElementById('opt-cloud-density').value    = preset.cloudDensity   ?? 'light';
    document.getElementById('opt-shot-wrap').value        = preset.shotWrap       ?? 'off';
    document.getElementById('opt-post-apocalypse').checked = (preset.postApocalypse ?? 'off') === 'on';
    document.getElementById('opt-gravity').value          = preset.gravity        ?? '9.8';
    document.getElementById('opt-gravity-ms2').value      = preset.gravityMs2     ?? 9.8;
    document.getElementById('opt-flying-craft').checked   = (preset.flyingCraft ?? 'on') !== 'off';
    document.getElementById('opt-balloon-wind').value     = preset.balloonWind    ?? 20;
    document.getElementById('opt-drop-order').value       = preset.dropOrder      ?? 'grouped';
    regenBattleName();
  }

  function refreshEnvDropdown() {
    const sel = document.getElementById('opt-environment');
    if (!sel) return;
    // Remove previous custom entries and divider
    Array.from(sel.options).forEach(opt => {
      if (opt.value.startsWith('custom-preset:') || opt.dataset.role === 'divider') {
        sel.removeChild(opt);
      }
    });
    const presets = loadCustomPresets();
    if (!presets.length) return;
    const customOpt = sel.querySelector('option[value="custom"]');
    // Divider
    const divOpt = document.createElement('option');
    divOpt.disabled = true;
    divOpt.textContent = '── My Presets ──';
    divOpt.dataset.role = 'divider';
    sel.insertBefore(divOpt, customOpt);
    // Custom preset options
    presets.forEach(p => {
      const opt = document.createElement('option');
      opt.value = `custom-preset:${p.name}`;
      opt.textContent = p.name;
      sel.insertBefore(opt, customOpt);
    });
  }

  // ── Custom dropdown widget — generalised from initEnvTooltipDropdown (#402, #574) ──
  //
  // selectEl  — the native <select> to replace
  // itemTips  — optional map of option value → tooltip text shown on list item hover
  // tipText   — optional single tooltip text shown on the button itself (button-level tip)
  //
  // The environment dropdown passes itemTips (one tip per option).
  // All other dropdowns pass tipText (one tip for the whole control).
  //
  // Close every custom dropdown list except the one passed as `except` (#579)
  function closeAllCustomDropdowns(except = null) {
    document.querySelectorAll('.custom-dropdown-list').forEach(list => {
      if (list !== except && !list.classList.contains('hidden')) {
        list.classList.add('hidden');
        const wrapper = list.closest('.custom-dropdown');
        if (wrapper) wrapper.classList.remove('open');
      }
    });
  }

  function initCustomDropdown(selectEl, { itemTips = null, tipText = null } = {}) {
    if (selectEl?.tagName !== 'SELECT') return;
    const id = selectEl.id;
    const wrapperId = id + '-dropdown';
    if (document.getElementById(wrapperId)) return; // idempotent guard

    // Wrapper replaces the native select visually
    const wrapper = document.createElement('div');
    wrapper.id = wrapperId;
    wrapper.className = 'custom-dropdown';

    const btn = document.createElement('button');
    btn.id = id + '-dropdown-btn';
    btn.className = 'custom-dropdown-btn';
    btn.type = 'button';

    const list = document.createElement('ul');
    list.id = id + '-dropdown-list';
    list.className = 'custom-dropdown-list hidden';

    // Single shared tooltip element, positioned via JS
    const tip = document.createElement('div');
    tip.id = id + '-dropdown-tip';
    tip.className = 'custom-dropdown-tip';
    document.body.appendChild(tip);

    let hoverTimer = null;

    function showItemTip(text, anchorEl) {
      tip.textContent = text;
      const iRect = anchorEl.getBoundingClientRect();
      const th = tip.offsetHeight;
      const tw = tip.offsetWidth;
      // Above the anchor, shifted slightly right — clamped to viewport
      const left = Math.min(window.innerWidth - tw - 8, Math.max(4, iRect.left + 12));
      tip.style.left   = left + 'px';
      tip.style.top    = (iRect.top - th - 6) + 'px';
      tip.style.bottom = 'auto';
      tip.classList.add('tip-visible');
    }

    function showBtnTip() {
      if (!tipText) return;
      tip.textContent = tipText;
      const bRect = btn.getBoundingClientRect();
      const th = tip.offsetHeight;
      const tw = tip.offsetWidth;
      const left = Math.min(window.innerWidth - tw - 8, Math.max(4, bRect.left + 12));
      tip.style.left   = left + 'px';
      tip.style.top    = (bRect.top - th - 6) + 'px';
      tip.style.bottom = 'auto';
      tip.classList.add('tip-visible');
    }

    function hideTip() {
      clearTimeout(hoverTimer);
      tip.classList.remove('tip-visible');
    }

    function buildList() {
      list.innerHTML = '';
      Array.from(selectEl.options).forEach(opt => {
        const li = document.createElement('li');
        if (opt.disabled) {
          li.className = 'custom-dropdown-divider';
          li.textContent = opt.textContent;
          list.appendChild(li);
          return;
        }
        li.className = 'custom-dropdown-item';
        if (opt.value === selectEl.value) li.classList.add('custom-selected');
        li.textContent = opt.textContent;
        li.dataset.value = opt.value;

        if (itemTips) {
          const iText = itemTips[opt.value];
          if (iText) {
            li.addEventListener('mouseenter', () => {
              clearTimeout(hoverTimer);
              hoverTimer = setTimeout(() => showItemTip(iText, li), 1500);
            });
            li.addEventListener('mouseleave', hideTip);
          }
        }

        li.addEventListener('click', () => {
          selectEl.value = opt.value;
          selectEl.dispatchEvent(new Event('change'));
          closeList();
        });

        list.appendChild(li);
      });
    }

    function updateBtn() {
      const opt = selectEl.options[selectEl.selectedIndex];
      btn.textContent = opt ? opt.textContent : '';
      // Sync selected highlight
      list.querySelectorAll('.custom-dropdown-item').forEach(li => {
        li.classList.toggle('custom-selected', li.dataset.value === selectEl.value);
      });
    }

    function openList() {
      buildList();
      hideTip(); // hide button tip when list opens
      list.classList.remove('hidden');
      wrapper.classList.add('open');
    }

    function closeList() {
      hideTip();
      list.classList.add('hidden');
      wrapper.classList.remove('open');
      updateBtn();
    }

    btn.addEventListener('click', e => {
      e.stopPropagation();
      const isOpen = !list.classList.contains('hidden');
      closeAllCustomDropdowns(isOpen ? null : list); // close all others before opening (#579)
      isOpen ? closeList() : openList();
    });

    // Button-level tooltip (1500 ms delay, 150 ms fade via CSS animation)
    if (tipText) {
      btn.addEventListener('mouseenter', () => {
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(showBtnTip, 1500);
      });
      btn.addEventListener('mouseleave', hideTip);
    }

    document.addEventListener('click', e => {
      if (!wrapper.contains(e.target)) closeList();
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !list.classList.contains('hidden')) closeList();
    });

    // Keep display in sync when selectEl.value is set programmatically
    const proto = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    Object.defineProperty(selectEl, 'value', {
      get() { return proto.get.call(this); },
      set(v) { proto.set.call(this, v); updateBtn(); },
      configurable: true,
    });
    selectEl.addEventListener('change', updateBtn);

    // Rebuild when options change (e.g. refreshEnvDropdown adds/removes custom presets)
    new MutationObserver(() => { if (!list.classList.contains('hidden')) buildList(); updateBtn(); })
      .observe(selectEl, { childList: true });

    wrapper.appendChild(btn);
    wrapper.appendChild(list);
    selectEl.classList.add('custom-select-hidden'); // CSS hides it
    selectEl.style.display = 'none';
    selectEl.parentNode.insertBefore(wrapper, selectEl.nextSibling);

    updateBtn();
  }

  // Scoring mode item tips — passed to initCustomDropdown (#580)
  const SCORE_ITEM_TIPS = {
    'kills':  '+100 per enemy tank destroyed, −100 for destroying your own. The player with the most kills wins.',
    'damage': '+1 point per HP of damage dealt to enemies, −100 for self-kill. Precision and persistence both count.',
    'money':  'Score equals total kill-reward cash earned. Destroying your own tank deducts what that kill would have paid.',
  };

  // Weapons Pack item tips — passed to initCustomDropdown (#575)
  const WP_ITEM_TIPS = {
    '0':    'No starter weapons. Players spend their own cash in the Armoury.',
    '500':  'A random assortment of weapons worth up to $500. Contents vary each battle.',
    '1500': 'A random assortment of weapons worth up to $1,500. Contents vary each battle.',
    '3000': 'A random assortment of weapons worth up to $3,000. Contents vary each battle.',
    'all':  'Dev mode only. Every player receives 10 of every weapon and equipment item.',
  };

  // Terrain type item tips — passed to initCustomDropdown (#635)
  const TERRAIN_ITEM_TIPS = {
    'hilly':     'Smooth, gently undulating hills and valleys.',
    'mountains': 'Towering peaks, steep slopes and deep valleys.',
    'plains':    'Broad, relatively flat terrain with minor elevation changes.',
    'canyon':    'Deep ravines surrounded by steep cliffs and elevated plateaus.',
    'chaos':     'Irregular, jagged terrain with sharp peaks and unpredictable elevation changes.',
  };

  // Environment-preset item tips — passed to initCustomDropdown (#402)
  const ENV_ITEM_TIPS = {
    'random':          'Let fate decide — a fresh environment every battle.',
    'classic':         'Rolling hills, blue skies, and a gentle breeze. The ideal proving ground.',
    'mountain-siege':  'Dramatic peaks, howling gales, and storm clouds. Tactical positioning is everything.',
    'canyon-duel':     'Deep ravines and sunny skies. Find the high ground or die trying.',
    'night-raid':      'Darkness, stars, and a stiff crosswind. Your enemies are out there somewhere.',
    'wasteland':       'A scorched, cratered plain under a cold night sky. Someone already had a bad day here.',
    'chaos':           'Total madness. Violent storms, wrapping shots, and a pre-battle bombardment.',
    'alien-front':     'Jagged alien mountains, airless sky, and shots that wrap the globe.',
    'rolling-thunder': 'Rolling hills under a relentless storm. Every shot is a gamble with the wind.',
    'dead-zone':       'Shattered alien rock, howling magnetic winds, and shots that never stop.',
    'custom':          'Mix and match terrain, weather, and conditions in Advanced Settings.',
  };

  // ── Save Preset Modal ────────────────────────────────────────────────────
  function openSavePresetModal() {
    document.getElementById('preset-save-name').value = '';
    const err = document.getElementById('preset-save-error');
    err.textContent = '';
    err.classList.add('hidden');
    document.getElementById('preset-save-modal').classList.remove('hidden');
    document.getElementById('preset-save-name').focus();
  }

  function closeSavePresetModal() {
    document.getElementById('preset-save-modal').classList.add('hidden');
  }

  function commitSavePreset() {
    const input = document.getElementById('preset-save-name');
    const err   = document.getElementById('preset-save-error');
    const name  = input.value.trim();

    function showErr(msg) { err.textContent = msg; err.classList.remove('hidden'); input.focus(); }

    if (!name) return showErr('Please enter a name for this preset.');

    if (FACTORY_ENV_NAMES.has(name.toLowerCase())) {
      return showErr('That name is reserved — please choose a different name.');
    }

    const presets = loadCustomPresets();
    const existIdx = presets.findIndex(p => p.name.toLowerCase() === name.toLowerCase());

    if (existIdx >= 0) {
      if (!confirm(`Overwrite the existing preset "${presets[existIdx].name}"?`)) return;
      presets[existIdx] = captureCurrentSettings(presets[existIdx].name); // keep original casing
    } else {
      presets.push(captureCurrentSettings(name));
    }

    saveCustomPresets(presets);
    refreshEnvDropdown();

    // Select the saved preset in the dropdown
    const savedName = existIdx >= 0 ? presets[existIdx].name : name;
    const sel = document.getElementById('opt-environment');
    const targetOpt = Array.from(sel.options).find(o => o.value === `custom-preset:${savedName}`);
    if (targetOpt) sel.value = targetOpt.value;

    closeSavePresetModal();
  }

  // ── Edit Presets Modal ───────────────────────────────────────────────────
  function openEditPresetsModal() {
    _renderEditPresets();
    document.getElementById('preset-edit-modal').classList.remove('hidden');
  }

  function closeEditPresetsModal() {
    document.getElementById('preset-edit-modal').classList.add('hidden');
  }

  function _renderEditPresets() {
    // Factory list
    const factoryList = document.getElementById('preset-factory-list');
    factoryList.innerHTML = '';
    const factoryEntries = [
      { id: 'random', label: 'Random' },
      ...Object.keys(ENV_PRESETS).map(id => ({
        id,
        label: id.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
      })),
    ];
    factoryEntries.forEach(({ id, label }) => {
      const row = document.createElement('div');
      row.className = 'preset-row preset-row-factory';
      row.innerHTML = `<span class="preset-lock">🔒</span><span class="preset-row-name">${label}</span><div class="preset-row-actions"><button class="preset-load-btn preset-factory-load-btn" data-id="${id}">Load</button></div>`;
      factoryList.appendChild(row);
    });
    // Note explaining factory presets are read-only
    const note = document.createElement('div');
    note.className = 'preset-factory-note';
    note.textContent = 'Factory presets are read-only. Load one to apply its settings, then use "Save as Preset" in Advanced Settings to save a modified copy.';
    factoryList.appendChild(note);

    factoryList.querySelectorAll('.preset-factory-load-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        if (id === 'random') {
          document.getElementById('opt-environment').value = 'random';
        } else {
          applyEnvironmentPreset(id);
          document.getElementById('opt-environment').value = id;
        }
        closeEditPresetsModal();
      });
    });

    // Custom list
    const customList = document.getElementById('preset-custom-list');
    customList.innerHTML = '';
    const presets = loadCustomPresets();
    if (!presets.length) {
      customList.innerHTML = '<div class="preset-empty">No saved presets yet — use "Save as Preset" in Advanced Settings.</div>';
      return;
    }
    presets.forEach((p, idx) => {
      const row = document.createElement('div');
      row.className = 'preset-row preset-row-custom';
      row.innerHTML = `
        <span class="preset-row-name">${p.name}</span>
        <div class="preset-row-actions">
          <button class="preset-load-btn" data-idx="${idx}">Load</button>
          <button class="preset-delete-btn" data-idx="${idx}">Delete</button>
        </div>`;
      customList.appendChild(row);
    });

    customList.querySelectorAll('.preset-load-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.idx, 10);
        const p = loadCustomPresets()[idx];
        if (!p) return;
        applyCustomPreset(p);
        const sel = document.getElementById('opt-environment');
        const targetOpt = Array.from(sel.options).find(o => o.value === `custom-preset:${p.name}`);
        if (targetOpt) sel.value = targetOpt.value;
        closeEditPresetsModal();
      });
    });

    customList.querySelectorAll('.preset-delete-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.idx, 10);
        const presets = loadCustomPresets();
        if (!presets[idx]) return;
        if (!confirm(`Delete the preset "${presets[idx].name}"?`)) return;
        presets.splice(idx, 1);
        saveCustomPresets(presets);
        refreshEnvDropdown();
        // If deleted preset was selected in dropdown, fall back to Custom
        const sel = document.getElementById('opt-environment');
        if (sel.value.startsWith('custom-preset:')) sel.value = 'custom';
        _renderEditPresets();
      });
    });
  }

  // ── Battle name generator ─────────────────────────────────────────────────
  function generateBattleName(profile) {
    const r = arr => arr[Math.floor(Math.random() * arr.length)];

    const tn = r(({
      mountains: ['Peak','Summit','Crag','Pinnacle','Spire','Crown','Ridge','Throne','Citadel','Escarpment','Heights','Rampart'],
      canyon:    ['Hollow','Gulch','Gorge','Chasm','Abyss','Ravine','Rift','Maw','Cleft','Gully','Depths','Cut'],
      hilly:     ['Hill','Rise','Knoll','Mound','Bluff','Heath','Brow','Tor','Fell','Downs','Slope','Moorland'],
      plains:    ['Plain','Flats','Basin','Steppe','Moor','Waste','Expanse','Lowlands','Range','Steppes','Drift'],
      chaos:     ['Ruin','Crucible','Inferno','Maelstrom','Void','Wreckage','Carnage','Hellscape','Fracture','Pyre'],
    })[profile] || ['Ground','Land','Territory','Wasteland','Field']);

    const adj = r(['Iron','Blood','Thunder','Dark','Broken','Crimson','Ash','Stone','Black','Steel','Ghost','Forsaken','Ancient','Shattered','Grim','Blasted','Howling','Burning','Frozen','Cursed','Lost','Scarred','Jagged','Hollow','Dread','Bitter','Fallen','Dire','Ruined','Desolate','Bleak','Withered','Sunken','Scorched','Wrathful','Nameless']);

    const nm = r(['Gorgon','Morn','Drake','Keld','Vex','Thane','Raven','Soren','Holt','Brak','Vorn','Ashen','Dusk','Kane','Thorn','Marr','Fang','Blane','Corvin','Vael','Rael','Dorn','Krath','Sable','Creel','Mael','Thresh','Mord','Frell','Skade','Blunt','Grue','Usk','Wraith']);

    const templates = [
      () => `The Battle of ${adj} ${tn}`,
      () => `The Battle of ${nm}'s ${tn}`,
      () => `The Battle for ${adj} ${tn}`,
      () => `The Battle for ${nm}'s ${tn}`,
      () => `The Engagement at ${adj} ${tn}`,
      () => `The Engagement at ${nm}'s ${tn}`,
      () => `The Defence of ${adj} ${tn}`,
      () => `The Liberation of ${adj} ${tn}`,
      () => `The War of ${adj} ${tn}`,
      () => `The War for ${adj} ${tn}`,
      () => `Operation ${adj} ${nm}`,
      () => `Operation ${nm}`,
      () => `Campaign ${adj} ${nm}`,
      () => `The ${nm} Campaign`,
      () => `The Siege of ${adj} ${tn}`,
      () => `The Assault on ${adj} ${tn}`,
      () => `The Attack on ${adj} ${tn}`,
      () => `The Counterattack at ${adj} ${tn}`,
      () => `The Offensive at ${adj} ${tn}`,
      () => `The Counteroffensive at ${adj} ${tn}`,
      () => `The Invasion of ${adj} ${tn}`,
      () => `The Occupation of ${adj} ${tn}`,
      () => `The Recapture of ${adj} ${tn}`,
      () => `The Capture of ${adj} ${tn}`,
      () => `The Fall of ${adj} ${tn}`,
      () => `The Fall of ${nm}'s ${tn}`,
      () => `The Destruction of ${adj} ${tn}`,
      () => `The Clash at ${adj} ${tn}`,
      () => `The Skirmish at ${adj} ${tn}`,
      () => `The Encounter at ${nm}'s ${tn}`,
      () => `The Ambush at ${adj} ${tn}`,
      () => `The Conflict at ${adj} ${tn}`,
      () => `The Confrontation at ${adj} ${tn}`,
      () => `The Raid on ${adj} ${tn}`,
      () => `The Incursion into ${adj} ${tn}`,
      () => `The Advance on ${adj} ${tn}`,
      () => `The Retreat from ${adj} ${tn}`,
      () => `The Withdrawal from ${adj} ${tn}`,
      () => `The Breakthrough at ${adj} ${tn}`,
      () => `The Encirclement of ${adj} ${tn}`,
      () => `The Crossing of ${adj} ${tn}`,
      () => `The Relief of ${adj} ${tn}`,
      () => `The Blockade of ${adj} ${tn}`,
      () => `The Pursuit to ${adj} ${tn}`,
      () => `The Escape from ${adj} ${tn}`,
      () => `The Stand at ${adj} ${tn}`,
      () => `The Last Stand at ${adj} ${tn}`,
      () => `The Last Stand at ${nm}'s ${tn}`,
      () => `The Showdown at ${adj} ${tn}`,
      () => `The Struggle for ${adj} ${tn}`,
      () => `The Standoff at ${adj} ${tn}`,
      () => `The Resistance at ${adj} ${tn}`,
      () => `The Massacre at ${adj} ${tn}`,
      () => `The Rout at ${adj} ${tn}`,
      () => `The Victory at ${adj} ${tn}`,
      () => `The Defeat at ${adj} ${tn}`,
      () => `The Road to ${adj} ${tn}`,
      () => `The Race for ${adj} ${tn}`,
      () => `The Incident at ${adj} ${tn}`,
      () => `The Crisis at ${adj} ${tn}`,
      () => `The Intervention at ${adj} ${tn}`,
      () => `The ${nm} Offensive`,
      () => `The ${nm} Conflict`,
      () => `The ${nm} Incursion`,
    ];

    return r(templates)();
  }

  // setVal: true  → also write to input.value (regen button, initial load)
  //         false → only update placeholder (auto-triggered by terrain change)
  function regenBattleName(setVal) {
    const input = document.getElementById('opt-battle-name');
    // Skip auto-regen if user has set a custom name (unless forced via regen button)
    if (!setVal && input?.dataset.custom === 'true') return;
    if (setVal) delete input?.dataset.custom;
    const profile = document.getElementById('opt-terrain').value || 'hilly';
    G.generatedBattleName = generateBattleName(profile);
    if (setVal) input.value = G.generatedBattleName;
    input.placeholder = G.generatedBattleName;
  }

  function randomizeTerrain() {
    const profiles = Terrain.profileNames();
    const sel = document.getElementById('opt-terrain');
    sel.value = profiles[Math.floor(Math.random() * profiles.length)];
    regenBattleName(true);  // initial page load — populate the field with a name
  }

  // ── Background generator ──────────────────────────────────────────────────


  // Drift clouds with the wind each frame; wraps at screen edges

  // ── Flying craft system ───────────────────────────────────────────────────



  // ── Letterbox (#401) ─────────────────────────────────────────────────────
  // Applies a uniform CSS scale to the canvas so it fills the viewport while
  // preserving the locked pixel dimensions from battle start.
  function _applyLetterboxScale() {
    if (!G.canvas || !G.letterboxW || !G.letterboxH) return;
    const scale = Math.min(
      window.innerWidth  / G.letterboxW,
      window.innerHeight / G.letterboxH,
    );
    G.canvas.style.transform = `scale(${scale})`;
    G.letterboxScale = scale;
  }

  function enterLetterboxMode() {
    G.letterboxW = G.canvas.width;
    G.letterboxH = G.canvas.height;
    document.getElementById('app').classList.remove('menu-active');
    document.getElementById('app').classList.add('letterbox-active');
    _applyLetterboxScale();
  }

  function exitLetterboxMode() {
    G.letterboxW = 0;
    G.letterboxH = 0;
    G.letterboxScale = 1;
    G.canvas.style.transform = '';
    const app = document.getElementById('app');
    app.classList.remove('letterbox-active');
    app.classList.add('menu-active');
    resizeCanvas();
  }

  // ── Boot ──────────────────────────────────────────────────────────────────
  // Delegate so controls rebuilt by the lobby and battle UI share one tooltip.
  function installHoverTips() {
    const tip = document.createElement('div');
    tip.id = 'app-tooltip';
    tip.setAttribute('role', 'tooltip');
    tip.hidden = true;
    let anchor, timer;

    function hide() {
      clearTimeout(timer);
      tip.hidden = true;
      if (anchor?.getAttribute('aria-describedby') === tip.id) anchor.removeAttribute('aria-describedby');
      anchor = null;
    }

    document.addEventListener('pointerover', event => {
      const next = event.target.closest('[data-tooltip]');
      if (next === anchor) return;
      hide();
      if (!next || event.buttons || event.pointerType === 'touch') return;
      anchor = next;
      timer = setTimeout(() => {
        const rect = anchor.getBoundingClientRect();
        if (!rect.width || !rect.height || !anchor.matches(':hover')) return hide();
        (anchor.closest('dialog') || document.body).appendChild(tip);
        tip.textContent = anchor.dataset.tooltip;
        tip.hidden = false;
        const left = Math.min(rect.left + 12, innerWidth - tip.offsetWidth - 8);
        const above = rect.top - tip.offsetHeight - 6;
        tip.style.left = Math.max(4, left) + 'px';
        tip.style.top = Math.max(4, above) + 'px';
        if (!anchor.hasAttribute('aria-describedby')) anchor.setAttribute('aria-describedby', tip.id);
      }, 1500);
    });
    document.addEventListener('pointerout', event => {
      if (anchor && !anchor.contains(event.relatedTarget)) hide();
    });
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
  }

  function init() {
    installHoverTips();
    G.canvas = document.getElementById('game-canvas');
    G.ctx    = G.canvas.getContext('2d');

    resizeCanvas();
    // Show menu over black (canvas hidden) on first load
    document.getElementById('app').classList.add('menu-active');

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (G.state === 'MENU') {
          resizeCanvas();
        } else {
          _applyLetterboxScale();  // rescale letterbox to fit new viewport
        }
      }, 150);
    });

    // Fullscreen toggle (#401) — lobby icon button (#408); Battlefield overlay (#782)
    const fsBtn        = document.getElementById('fullscreen-btn');
    const fsOverlayBtn = document.getElementById('fs-overlay-btn');
    const _FS_ENTER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22" aria-hidden="true"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>`;
    const _FS_EXIT_SVG  = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22" aria-hidden="true"><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg>`;
    function _updateFsBtn() {
      const inFs = !!document.fullscreenElement;
      const svg   = inFs ? _FS_EXIT_SVG : _FS_ENTER_SVG;
      const label = inFs ? 'Exit fullscreen' : 'Enter fullscreen';
      fsBtn.innerHTML = svg;
      fsBtn.setAttribute('aria-label', label);
      fsBtn.setAttribute('data-tooltip', label);
      fsOverlayBtn.innerHTML = svg;
      fsOverlayBtn.setAttribute('aria-label', label);
      fsOverlayBtn.setAttribute('data-tooltip', label);
    }
    function _toggleFullscreen() {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen().catch(() => {});
      }
    }
    _updateFsBtn(); // set initial icon on page load
    fsBtn.addEventListener('click', _toggleFullscreen);
    fsOverlayBtn.addEventListener('click', _toggleFullscreen);
    document.addEventListener('fullscreenchange', () => {
      _updateFsBtn();
      // During menu: re-sync canvas size after fullscreen transition
      if (G.state === 'MENU') {
        setTimeout(resizeCanvas, 100);
      } else {
        _applyLetterboxScale();
      }
    });

    buildMenu();
    triggerLobbyHeaderFade(); // fade in header on page load (#625)

    // ── Lobby tabs (#624) ────────────────────────────────────────────────────
    // Wire up the Players / Battle / Proving Ground tab bar.
    let showExplosions;
    if (G.devMode) {
      const button = document.createElement('button');
      button.className = 'ts-tab';
      button.dataset.lobbyTab = 'explosions';
      button.textContent = 'Explosion Lab';
      document.getElementById('lobby-tabs').appendChild(button);
    }
    // activateLobbyTab is also called by lab/lobby.mjs entry/exit hooks.
    function activateLobbyTab(name) {
      document.querySelectorAll('#lobby-tabs .ts-tab').forEach(btn => {
        btn.classList.toggle('ts-tab-active', btn.dataset.lobbyTab === name);
      });
      document.querySelectorAll('.lobby-tab-panel').forEach(panel => {
        panel.classList.toggle('hidden', panel.id !== `ltab-${name}`);
      });
      // Lazy-build weapons availability list on first entry (#707)
      if (name === 'weapons' && !G._weaponsListBuilt) {
        buildWeaponsAvailabilityList();
        G._weaponsListBuilt = true;
      }
      if (name === 'explosions' && !showExplosions) {
        showExplosions = mountExplosionLab(document.getElementById('ltab-explosions'));
      }
      if (showExplosions) showExplosions(name === 'explosions');
      const startBtn = document.getElementById('start-btn');
      if (startBtn) startBtn.style.display = ['proving-ground', 'explosions'].includes(name) ? 'none' : '';
      G._activeLobbyTab = name;
    }
    // Expose for lab/lobby.mjs to call (#624)
    G._activateLobbyTab = activateLobbyTab;

    document.querySelectorAll('#lobby-tabs .ts-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        // Do not reset if already on this tab (#624 — mid-flight shot guard)
        if (G._activeLobbyTab === btn.dataset.lobbyTab) return;
        // If leaving Proving Ground, call exit hook if registered (#624)
        if (G._activeLobbyTab === 'proving-ground' && G._provingGroundExit) {
          G._provingGroundExit();
        }
        activateLobbyTab(btn.dataset.lobbyTab);
      });
    });
    // Initialise to Players tab
    activateLobbyTab('players');

    // Dev Mode only: inject Proving Ground tab (#624)
    if (G.devMode) {
      const pgBtn = document.createElement('button');
      pgBtn.className = 'ts-tab';
      pgBtn.dataset.lobbyTab = 'proving-ground';
      pgBtn.textContent = 'Proving Ground';
      document.getElementById('lobby-tabs').appendChild(pgBtn);
      // Wire click after appending so the querySelectorAll above already ran
      pgBtn.addEventListener('click', () => {
        if (G._activeLobbyTab === 'proving-ground') return;
        if (G._provingGroundEntry) G._provingGroundEntry();
        activateLobbyTab('proving-ground');
      });
    }

    // Dev mode only: inject 'Loaded for Bear' as first Weapons Pack option (#421)
    if (G.devMode) {
      const wpSel = document.getElementById('opt-weapon-pack');
      const bearOpt = document.createElement('option');
      bearOpt.value = 'all';
      bearOpt.textContent = 'Loaded for Bear';
      wpSel.insertBefore(bearOpt, wpSel.firstChild);
      wpSel.value = 'all'; // default to Loaded for Bear in dev mode
    }

    document.getElementById('start-btn').addEventListener('click', startGame);

    // Environment preset selector — factory presets, user presets, and Custom
    refreshEnvDropdown();

    // ── Custom dropdowns — Lobby and Advanced Settings (#574) ───────────────
    // Environment: per-item hover tips (one tip per preset option)
    initCustomDropdown(document.getElementById('opt-environment'), { itemTips: ENV_ITEM_TIPS });

    // Main Lobby selects
    initCustomDropdown(document.getElementById('opt-score-mode'),    { itemTips: SCORE_ITEM_TIPS });
    initCustomDropdown(document.getElementById('opt-starting-cash'), { tipText: 'Amount of money each player starts the battle with' });
    initCustomDropdown(document.getElementById('opt-weapon-pack'),   { itemTips: WP_ITEM_TIPS });

    // Advanced Settings — Environment tab
    initCustomDropdown(document.getElementById('opt-terrain'),        { itemTips: TERRAIN_ITEM_TIPS });
    initCustomDropdown(document.getElementById('opt-background'),     { tipText: 'Sky/background colour and atmosphere' });
    initCustomDropdown(document.getElementById('opt-gravity'),        { tipText: 'Gravitational pull affects projectile arc' });
    initCustomDropdown(document.getElementById('opt-wind-preset'),    { tipText: 'Wind strength affects projectile trajectory' });
    initCustomDropdown(document.getElementById('opt-cloud-density'),  { tipText: 'Visual cloud cover — no gameplay effect' });

    // Advanced Settings — Battle Conditions tab
    initCustomDropdown(document.getElementById('opt-shot-wrap'),      { tipText: 'What happens when a projectile reaches the edge of the battlefield' });
    initCustomDropdown(document.getElementById('opt-drop-order'),     { tipText: 'Order in which tanks drop onto the battlefield at round start' });
    initCustomDropdown(document.getElementById('opt-reward-mode'),    { tipText: 'How kill rewards are calculated and distributed' });
    initCustomDropdown(document.getElementById('opt-price-inflation'),{ tipText: 'How item prices change over the course of a battle' });
    restoreLastConfig(); // pre-fill from last session (#278)
    document.getElementById('opt-environment').addEventListener('change', e => {
      const val = e.target.value;
      if (val.startsWith('custom-preset:')) {
        const name = val.slice('custom-preset:'.length);
        const preset = loadCustomPresets().find(p => p.name === name);
        if (preset) applyCustomPreset(preset);
      } else if (val !== 'custom' && val !== 'random') {
        applyEnvironmentPreset(val);
      }
    });

    // Preset save/edit buttons in Advanced Settings
    document.getElementById('preset-save-btn').addEventListener('click', openSavePresetModal);
    document.getElementById('preset-edit-btn').addEventListener('click', openEditPresetsModal);
    // Save modal controls
    document.getElementById('preset-save-cancel-btn').addEventListener('click', closeSavePresetModal);
    document.getElementById('preset-save-confirm-btn').addEventListener('click', commitSavePreset);
    document.getElementById('preset-save-name').addEventListener('keydown', e => {
      if (e.key === 'Enter') commitSavePreset();
      if (e.key === 'Escape') closeSavePresetModal();
    });
    // Edit modal controls
    document.getElementById('preset-edit-done-btn').addEventListener('click', closeEditPresetsModal);

    // AI purchase restrictions dialog (#417)
    document.getElementById('ai-restrict-done-btn').addEventListener('click', () => closeAIRestrictDialog(true));
    document.getElementById('ai-restrict-cancel-btn').addEventListener('click', () => closeAIRestrictDialog(false));

    // Wind preset → populate min/max; editing min/max → switch to Custom
    const WIND_PRESETS = { none: [0,0], mild: [0,25], strong: [25,60], gale: [50,100] };
    document.getElementById('opt-wind-preset').addEventListener('change', e => {
      const p = WIND_PRESETS[e.target.value];
      if (p) {
        document.getElementById('opt-wind-min').value = p[0];
        document.getElementById('opt-wind-max').value = p[1];
      }
      document.getElementById('opt-environment').value = 'custom';
    });
    ['opt-wind-min','opt-wind-max'].forEach(id => {
      document.getElementById(id).addEventListener('input', () => {
        document.getElementById('opt-wind-preset').value = 'custom';
        document.getElementById('opt-environment').value = 'custom';
      });
    });

    // Gravity: preset populates the custom input; editing input → Custom
    document.getElementById('opt-gravity').addEventListener('change', e => {
      if (e.target.value !== 'custom') {
        document.getElementById('opt-gravity-ms2').value = e.target.value;
      }
      document.getElementById('opt-environment').value = 'custom';
    });
    document.getElementById('opt-gravity-ms2').addEventListener('input', () => {
      document.getElementById('opt-gravity').value = 'custom';
      document.getElementById('opt-environment').value = 'custom';
    });
    document.getElementById('opt-gravity-ms2').addEventListener('blur', () => {
      const inp = document.getElementById('opt-gravity-ms2');
      let v = parseFloat(inp.value);
      if (isNaN(v) || v < 0.1) v = 0.1;
      if (v > 274.0) v = 274.0;
      inp.value = v;
      // Sync the preset dropdown
      const sel = document.getElementById('opt-gravity');
      const matchingOpt = Array.from(sel.options).find(o => o.value !== 'custom' && Math.abs(parseFloat(o.value) - v) < 0.001);
      sel.value = matchingOpt ? matchingOpt.value : 'custom';
      document.getElementById('opt-environment').value = 'custom';
    });

    // Any advanced setting change → mark environment as Custom
    ['opt-terrain','opt-background','opt-cloud-density','opt-shot-wrap',
     'opt-post-apocalypse','opt-flying-craft','opt-drop-order','opt-price-inflation'].forEach(id => {
      document.getElementById(id).addEventListener('change', () => {
        document.getElementById('opt-environment').value = 'custom';
      });
    });
    ['opt-tanks','opt-balloon-wind','opt-interest-rate'].forEach(id => {
      document.getElementById(id).addEventListener('input', () => {
        document.getElementById('opt-environment').value = 'custom';
      });
    });

    // Custom +/− spinner buttons (#582) — delegated listener covers all .num-btn clicks
    document.addEventListener('click', e => {
      const btn = e.target.closest('.num-btn');
      if (!btn) return;
      const wrap = btn.closest('.num-input-wrap');
      if (!wrap) return;
      const inp = wrap.querySelector('input[type="number"]');
      if (!inp) return;
      if (btn.classList.contains('num-inc')) inp.stepUp();
      else inp.stepDown();
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    });

    document.getElementById('fire-btn').addEventListener('click', onFire);
    document.getElementById('use-equipment-btn').addEventListener('click', () => {
      if (G.state !== 'AIM') return;
      const player = G.players[G.activeIdx];
      if (!player || player.aiType) return;
      playSound('ui-click');
      openEquipmentOverlay(player);
    });
    document.getElementById('equipment-close-btn').addEventListener('click', () => {
      playSound('ui-click');
      document.getElementById('equipment-overlay').classList.add('hidden');
      closeWeaponInfo(); // stop any help/demo animation still running (#373)
      resumeGame();
    });
    document.getElementById('equipment-help-btn').addEventListener('click', () => {
      playSound('ui-click');
      document.getElementById('equipment-overlay').classList.add('hidden');
      openHelp('controls');
    });
    document.getElementById('shop-btn').addEventListener('click', () => {
      if (G.state !== 'AIM') return;
      const player = G.players[G.activeIdx];
      if (!player || player.aiType) return;
      playSound('ui-click');
      openShopForPlayer(player);
    });

    // ── Weapon picker (#294) ───────────────────────────────────────────────────
    document.getElementById('weapon-name-btn')?.addEventListener('click', openWeaponPicker);
    document.getElementById('wp-close-btn')?.addEventListener('click', closeWeaponPicker);
    document.getElementById('weapon-select')?.addEventListener('change', updateWeaponNameBtn);

    // surrender-btn removed from HUD (#268); Options accessible via O/S key and top bar
    document.getElementById('surrender-btn')?.addEventListener('click', openOptionsModal);

    // ── Options modal ─────────────────────────────────────────────────────────
    document.getElementById('options-done-btn').addEventListener('click', closeOptionsModal);
    document.getElementById('opt-skip-turn').addEventListener('click', () => {
      closeOptionsModal();
      skipTurn();
    });
    document.getElementById('opt-self-destruct').addEventListener('click', () => {
      showOptionsConfirm(
        'Destroy your active tank and forfeit this turn?',
        'Self Destruct',
        () => { closeOptionsModal(); executeSurrender(false); }   // partial — just active tank
      );
    });
    document.getElementById('opt-surrender-team').addEventListener('click', () => {
      showOptionsConfirm(
        'Eliminate your entire team from this battle?',
        'Surrender',
        () => { closeOptionsModal(); executeSurrender(true); }    // full team surrender
      );
    });
    document.getElementById('opt-quit-game').addEventListener('click', () => {
      showOptionsConfirm(
        'Return to the Lobby? The battle ends with no winner.',
        'Quit Game',
        () => {
          closeOptionsModal();
          // Execute quit (same logic as old quit-confirm)
          document.getElementById('top-bar').classList.add('invisible');
          document.getElementById('hud').classList.add('invisible');
          ['round-end-overlay','shop-overlay','equipment-overlay',
           'settings-overlay'].forEach(id => document.getElementById(id)?.classList.add('hidden'));
          G.state = 'MENU';
          G.players = [];
          exitLetterboxMode();    // restore normal layout (#401)
          resumeGame();
          document.getElementById('menu-overlay').classList.remove('hidden');
          triggerLobbyHeaderFade(); // (#625)
        }
      );
    });
    // Options confirm overlay — Cancel and action buttons (#552)
    document.getElementById('options-confirm-cancel').addEventListener('click', hideOptionsConfirm);
    document.getElementById('options-confirm-action').addEventListener('click', () => {
      if (typeof _optionsConfirmCallback === 'function') _optionsConfirmCallback();
      _optionsConfirmCallback = null;
    });

    // ── Shop item info panel (event delegation on #shop-items) ────────────
    document.getElementById('shop-items').addEventListener('click', e => {
      const item = e.target.closest('.shop-item');
      if (!item || e.target.tagName === 'BUTTON') return; // let Buy/Sell through
      const wid = item.dataset.weaponId;
      if (wid) showWeaponInfo(wid);
    });
    document.getElementById('shop-overlay').addEventListener('shop-closed', closeWeaponInfo);

    // ── In-game settings panel ─────────────────────────────────────────────
    document.getElementById('settings-btn').addEventListener('click', openSettingsPanel);
    document.getElementById('settings-apply-btn').addEventListener('click', applySettings);

    // ── Battle Log / Scoreboard ────────────────────────────────────────────
    document.getElementById('log-btn').addEventListener('click', () => {
      if (G.state === 'MENU' || G.state === 'FIRE') return;
      openBattleLog('scoreboard');
    });
    const _logClose = () => {
      if (G.battleOver) { endGameFromScoreboard(); return; }
      document.getElementById('log-overlay').classList.add('hidden');
      resumeGame();
    };
    document.getElementById('log-footer-close-btn').addEventListener('click', _logClose);
    document.querySelectorAll('#log-tabs .ts-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#log-tabs .ts-tab').forEach(b => b.classList.remove('ts-tab-active'));
        btn.classList.add('ts-tab-active');
        const sub = document.getElementById('log-subtitle');
        if (sub) {
          if (btn.dataset.tab === 'scoreboard' && G.battleOver) {
            const winner = G.players.filter(p => p.lives > 0)[0] || null;  // #806
            sub.textContent = winner ? `Round Winner  -  ${winner.name}!` : 'Scoreboard';
          } else {
            sub.textContent = btn.dataset.tab === 'scoreboard' ? 'Scoreboard' : btn.dataset.tab === 'statistics' ? 'Statistics' : btn.dataset.tab === 'campaign' ? 'Campaign' : 'Battle Log';
          }
        }
        if (btn.dataset.tab === 'statistics') renderStatisticsTab._teamIdx = G.activeIdx ?? 0;
        renderLogTab(btn.dataset.tab);
      });
    });
    document.getElementById('log-export-md').addEventListener('click', () => {
      const md = buildLogMarkdown();
      const blob = new Blob([md], { type: 'text/markdown' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = (G.battleName || 'battle').replace(/[^a-zA-Z0-9 _-]/g, '').replace(/\s+/g, '-') + '.md';
      a.click();
    });
    document.getElementById('log-copy-md').addEventListener('click', () => {
      navigator.clipboard?.writeText(buildLogMarkdown()).catch(() => {});
    });

    // ── Campaign continue buttons (#807) ──────────────────────────────────
    document.getElementById('campaign-next-btn').addEventListener('click', openCampaignContinueDialog);
    document.getElementById('campaign-yes-btn').addEventListener('click', () => {
      const name = document.getElementById('campaign-yes-btn').dataset.battleName || generateBattleName(G.terrainProfile);
      continueCampaign(name);
    });
    document.getElementById('campaign-no-btn').addEventListener('click', () => {
      document.getElementById('campaign-cont-overlay').classList.add('hidden');
      endGameFromScoreboard();
    });

    // ── Quit Battle ────────────────────────────────────────────────────────
    document.getElementById('quit-battle-btn').addEventListener('click', () => {
      if (G.state === 'MENU' || G.state === 'FIRE') return;
      openOptionsModal();
    });
    // Legacy quit-dialog buttons (empty divs now — no-op guard)
    document.getElementById('quit-cancel')?.addEventListener('click', closeOptionsModal);
    document.getElementById('quit-confirm')?.addEventListener('click', () => {
      closeOptionsModal();
      // Hide all battle overlays and return to menu without recording a winner
      document.getElementById('top-bar').classList.add('invisible');
      document.getElementById('hud').classList.add('invisible');
      document.getElementById('round-end-overlay').classList.add('hidden');
      document.getElementById('shop-overlay').classList.add('hidden');
      document.getElementById('equipment-overlay').classList.add('hidden');
      document.getElementById('settings-overlay').classList.add('hidden');
      G.state = 'MENU';
      G.players = [];
      exitLetterboxMode();    // restore normal layout (#401)
      document.getElementById('menu-overlay').classList.remove('hidden');
      triggerLobbyHeaderFade(); // (#625)
    });

    // Wind preset → show/hide custom inputs
    document.getElementById('settings-wind-preset').addEventListener('change', e => {
      document.getElementById('settings-wind-custom')
        .classList.toggle('hidden', e.target.value !== 'custom');
    });

    // Gravity preset → show/hide custom input
    document.getElementById('settings-gravity-preset').addEventListener('change', e => {
      document.getElementById('settings-gravity-custom')
        .classList.toggle('hidden', e.target.value !== 'custom');
    });

    // Settings tabs (#585)
    document.querySelectorAll('#settings-tabs .ts-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.stab;
        document.querySelectorAll('#settings-tabs .ts-tab').forEach(b => b.classList.toggle('ts-tab-active', b === btn));
        document.querySelectorAll('.settings-tab-panel').forEach(p => {
          p.classList.toggle('hidden', p.id !== `stab-${tab}`);
        });
      });
    });

    // Settings Help button (#585) — open Help dialog
    document.getElementById('settings-help-btn')?.addEventListener('click', () => openHelp('overview'));

    document.getElementById('next-round-btn').addEventListener('click', startRound);
    document.getElementById('save-game-btn').addEventListener('click', saveGame);
    document.getElementById('load-game-btn').addEventListener('click', () => {
      const list = document.getElementById('save-list');
      if (list.classList.contains('hidden')) {
        renderSaveList();
        list.classList.remove('hidden');
      } else {
        list.classList.add('hidden');
      }
    });
    document.getElementById('regen-name-btn').addEventListener('click', () => regenBattleName(true));
    document.getElementById('opt-terrain').addEventListener('change', regenBattleName);

    // Battle Name dialog (#422)
    document.getElementById('battle-name-custom-btn').addEventListener('click', () => {
      const input = document.getElementById('battle-name-input');
      input.value = document.getElementById('opt-battle-name').value || '';
      document.getElementById('battle-name-dialog').classList.remove('hidden');
      input.focus();
      input.select();
    });

    function closeBattleNameDialog(apply) {
      if (apply) {
        const val = document.getElementById('battle-name-input').value.trim();
        if (val) {
          document.getElementById('opt-battle-name').value = val;
          // Mark as custom so it won't be auto-regenerated on terrain change
          document.getElementById('opt-battle-name').dataset.custom = 'true';
        }
      }
      document.getElementById('battle-name-dialog').classList.add('hidden');
    }

    document.getElementById('battle-name-done-btn').addEventListener('click', () => closeBattleNameDialog(true));
    document.getElementById('battle-name-cancel-btn').addEventListener('click', () => closeBattleNameDialog(false));

    document.getElementById('battle-name-generate-btn').addEventListener('click', () => {
      const profile = document.getElementById('opt-terrain').value || 'hilly';
      document.getElementById('battle-name-input').value = generateBattleName(profile);
    });

    document.getElementById('angle').addEventListener('input', onAngleSlider);
    document.getElementById('power').addEventListener('input', e => {
      // Enforce power cap
      if (G.state === 'AIM' && G.players[G.activeIdx]) {
        const maxPower = Math.max(20, G.players[G.activeIdx].hp);
        if (parseInt(e.target.value) > maxPower) e.target.value = maxPower;
      }
      document.getElementById('power-value').textContent = e.target.value;
    });
    // Tick sound on integer-value slider changes
    let _lastAngleTick = -1, _lastPowerTick = -1;
    document.getElementById('angle').addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      if (v !== _lastAngleTick) { _lastAngleTick = v; playSound('tick'); }
    });
    document.getElementById('power').addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      if (v !== _lastPowerTick) { _lastPowerTick = v; playSound('tick'); }
    });
    document.getElementById('angle-indicator').addEventListener('click', flipAimDir);
    document.addEventListener('keydown', onKeyDown);

    // Click own tank during AIM state to select it (#362)
    G.canvas.addEventListener('click', e => {
      if (G.state !== 'AIM') return;
      if (G.fscPicking || G.teleporterPicking) return;
      const p = G.players[G.activeIdx];
      if (!p || p.aiType) return;

      const rect = G.canvas.getBoundingClientRect();
      const mx = (e.clientX - rect.left) * (G.canvas.width / rect.width);
      const my = (e.clientY - rect.top) * (G.canvas.height / rect.height);

      const result = findTankAt(mx, my, 30);
      if (!result || result.player !== p) return;            // missed or enemy tank
      if (result.rosterIdx === p.activeTankIdx) return;      // already selected

      const roster = p.tankRoster;
      const aliveIndices = roster.map((t, i) => t.alive && t.hp > 0 ? i : -1).filter(i => i >= 0);
      if (aliveIndices.length <= 1) return;

      // Save current tank's aim state
      const curTank = roster[p.activeTankIdx];
      if (curTank) {
        curTank.angle    = G.aimInternal;
        curTank.power    = parseInt(document.getElementById('power').value, 10);
        curTank.weaponId = document.getElementById('weapon-select').value;
      }

      p.activeTankIdx = result.rosterIdx;

      // Restore clicked tank's aim state
      const newTank = roster[p.activeTankIdx];
      G.aimInternal = newTank.angle !== undefined ? newTank.angle : 0;
      updateAimDisplay();
      const powerEl = document.getElementById('power');
      powerEl.value = newTank.power || 50;
      document.getElementById('power-value').textContent = powerEl.value;
      updatePowerCap(p);
      const weaponSel = document.getElementById('weapon-select');
      if (newTank.weaponId && weaponSel.querySelector(`option[value="${newTank.weaponId}"]`)) {
        weaponSel.value = newTank.weaponId;
      } else {
        weaponSel.value = 'baby-missile';
      }
      updateWeaponNameBtn();
      // Update HUD name and health inline
      const nameEl = document.getElementById('player-name');
      if (nameEl) { nameEl.textContent = newTank.name || p.name; nameEl.style.color = p.colour; }
      const mottoEl1 = document.getElementById('player-motto');
      if (mottoEl1) mottoEl1.textContent = TANK_MOTTOS[newTank.name || p.name] || '';
      const hp = newTank.hp;
      const hpEl = document.getElementById('player-health');
      if (hpEl) hpEl.textContent = `Health ${hp}`;
      const hpPct = Math.max(0, Math.min(100, hp));
      const hpColour = hpPct >= 60 ? '#44cc44' : hpPct >= 30 ? '#ccaa00' : '#cc3333';
      const hpBarEl = document.getElementById('player-healthbar');
      if (hpBarEl) { hpBarEl.style.width = hpPct + '%'; hpBarEl.style.background = hpColour; }
      redraw();
    });

    document.addEventListener('keyup', e => {
      if (e.key === 'Shift') {
        G.shiftHeld        = false;
        G.shiftReleaseTime = Date.now();
        document.getElementById('hud').classList.remove('shift-active');
      }
      // Key-hold acceleration: stop interval on arrow key release (#309)
      if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) {
        _stopHold(e.key);
      }
    });

    // Reset preferences — show confirmation first (#503, moved to lobby footer #707)
    document.getElementById('reset-prefs-btn')?.addEventListener('click', showResetConfirm);

    // Weapons & Equipment availability tab (#445, now in Lobby Weapons tab #707)
    document.getElementById('adv-weapons-enable-all')?.addEventListener('click', () => {
      document.querySelectorAll('#adv-weapons-list input[type=checkbox]').forEach(cb => cb.checked = true);
      saveWeaponAvailability();
    });
    document.getElementById('adv-weapons-disable-all')?.addEventListener('click', () => {
      document.querySelectorAll('#adv-weapons-list input[type=checkbox]').forEach(cb => cb.checked = false);
      saveWeaponAvailability();
    });

    // Help system
    document.getElementById('help-btn').addEventListener('click', () => openHelp('overview'));
    document.getElementById('help-close-btn').addEventListener('click', () => {
      const ov = document.getElementById('help-overlay');
      ov.classList.remove('slide-in');
      setTimeout(() => ov.classList.add('hidden'), 450);
      closeWeaponInfo();
      resumeGame();
    });
    document.getElementById('weapon-info-close').addEventListener('click', closeWeaponInfo);

    // ── Master Volume sliders (#492) ─────────────────────────────────────────
    // Both the Lobby slider (#settings-volume) and the Advanced Settings slider
    // (#adv-master-volume) control the same G.masterVolume value and share the
    // same localStorage key so they stay in sync at all times.
    const volSlider    = document.getElementById('settings-volume');
    const volValue     = document.getElementById('settings-volume-value');
    const advVolSlider = document.getElementById('adv-master-volume');
    const advVolValue  = document.getElementById('adv-master-volume-value');

    function applyVolume(val) {
      // val is a string or number in range 0–100
      const n = parseInt(val, 10);
      G.masterVolume = n / 100;
      localStorage.setItem('scorched-volume', String(n));
      if (volSlider)    { volSlider.value    = n; }
      if (volValue)     { volValue.textContent     = n + '%'; }
      if (advVolSlider) { advVolSlider.value = n; }
      if (advVolValue)  { advVolValue.textContent  = n + '%'; }
    }

    if (volSlider) {
      volSlider.addEventListener('input', e => applyVolume(e.target.value));
    }
    if (advVolSlider) {
      advVolSlider.addEventListener('input', e => applyVolume(e.target.value));
    }

    // Restore saved volume (or default to 100 — full volume per #492)
    const savedVol = localStorage.getItem('scorched-volume');
    applyVolume(savedVol !== null ? savedVol : '100');

    initShotSpeed();

    // Randomise terrain dropdown and generate initial battle name on page load
    randomizeTerrain();

    // ── Developer mode (#295) ─────────────────────────────────────────────
    if (G.devMode) initDevMode();
  }


  // ── Developer mode (#295) ────────────────────────────────────────────────
  // Activated by loading the page with ?dev in the URL.
  // Adds a blue DEV button to the top bar and a toggleable dev menu panel.
  let weaponTuning;
  function initDevMode() {
    if (document.getElementById('dev-btn')) return; // already initialised (#378)
    // Insert DEV button into top-bar-right
    const devBtn = document.createElement('button');
    devBtn.id = 'dev-btn';
    devBtn.className = 'top-bar-btn top-bar-dev';
    devBtn.textContent = 'DEV';
    document.getElementById('top-bar-right').prepend(devBtn);

    // Create the dev menu panel
    const devMenu = document.createElement('div');
    devMenu.id = 'dev-menu';
    devMenu.className = 'hidden';
    devMenu.innerHTML = `
      <div class="dev-menu-title">
        <div class="dev-menu-title-bar">
          <span>Dev Menu</span>
          <button class="tune-back" type="button">‹ Dev Menu</button>
          <strong>Weapon Tuning</strong>
          <button class="dev-menu-close" id="dev-menu-close-btn" aria-label="Close" data-tooltip="Close">✕</button>
        </div>
        <div class="dev-menu-info" id="dev-resolution"></div>
      </div>
      <button class="dev-menu-btn" id="dev-tune-btn">Weapon Tuning</button>
      <button class="dev-menu-btn" id="dev-review-images-btn">Review Images</button>
      <button class="dev-menu-btn" id="dev-launch-craft-btn">Launch Craft</button>
      <button class="dev-menu-btn" id="dev-measure-btn">Measure</button>
      <button class="dev-menu-btn" id="dev-magnify-btn">Magnify</button>
      <button class="dev-menu-btn" id="dev-style-guide-btn">Style Guide</button>
      <button class="dev-menu-btn" id="dev-tab-styles-btn">Tab Styles</button>
      <div class="dev-window-sizes-row">
        <span class="dev-window-sizes-label">Open in window</span>
        <button class="dev-menu-btn" id="dev-win-min-btn" data-tooltip="Minimum supported size">1280 × 699 (min)</button>
        <button class="dev-menu-btn" id="dev-win-target-btn" data-tooltip="Design target size">1920 × 1080 (target)</button>
      </div>
      <div class="dev-wind-row">
        <div class="dev-wind-label">Wind <button class="dev-wind-reverse" id="dev-wind-reverse-btn">Reverse</button></div>
        <input type="range" id="dev-wind-slider" min="0" max="100" value="0" class="dev-wind-slider">
      </div>
    `;
    document.body.appendChild(devMenu);

    // ── Drag to reposition (#385) ────────────────────────────────────────────
    (function makeDraggable(el) {
      const handle = el.querySelector('.dev-menu-title');
      handle.style.cursor = 'move';
      let ox = 0, oy = 0;
      handle.addEventListener('mousedown', e => {
        if (e.target.closest('button')) return;
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        // Switch from any CSS positioning to explicit left/top so dragging works
        el.style.right     = 'auto';
        el.style.transform = 'none';
        el.style.left  = rect.left + 'px';
        el.style.top   = rect.top  + 'px';
        ox = e.clientX - rect.left;
        oy = e.clientY - rect.top;
        function onMove(e) {
          el.style.left = (e.clientX - ox) + 'px';
          el.style.top  = (e.clientY - oy) + 'px';
        }
        function onUp() {
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup',  onUp);
        }
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup',  onUp);
      });
    })(devMenu);

    // ✕ close button — restored (#478)
    document.getElementById('dev-menu-close-btn').addEventListener('click', () => {
      devMenu.classList.add('hidden');
    });

    // ── Open game in a sized window (#490) ──────────────────────────────────
    function openAtSize(w, h) {
      window.open(location.href, '_blank',
        `width=${w},height=${h},left=0,top=0,menubar=no,toolbar=no,location=no,status=no`);
    }
    document.getElementById('dev-win-min-btn').addEventListener('click', () => openAtSize(1280, 699));
    document.getElementById('dev-win-target-btn').addEventListener('click', () => openAtSize(1920, 1080));

    // ── Shared modal helpers (#391) ──────────────────────────────────────────
    // All dev dialogs use a single backdrop element; only one dialog at a time.
    const devBackdrop = document.createElement('div');
    devBackdrop.id = 'dev-modal-backdrop';
    devBackdrop.className = 'hidden';
    document.body.appendChild(devBackdrop);

    function _devModalOpen(dialogEl) {
      devBackdrop.classList.remove('hidden');
      dialogEl.classList.remove('hidden');
    }
    function _devModalClose(dialogEl) {
      dialogEl.classList.add('hidden');
      devBackdrop.classList.add('hidden');
    }

    // ESC closes whichever dev dialog is open
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      document.querySelectorAll('.dev-dialog:not(.hidden)').forEach(d => _devModalClose(d));
    });

    // ── Launch Craft dialog (#384 / #391) ────────────────────────────────────
    const launchDialog = document.createElement('div');
    launchDialog.id = 'dev-launch-dialog';
    launchDialog.className = 'dev-dialog hidden';
    launchDialog.innerHTML = `
      <div class="dev-dialog-header">
        <span class="dev-dialog-title">Launch Craft</span>
      </div>
      <div class="dev-dialog-content">
        <div class="dev-launch-row" id="dev-launch-type-row">
          <label><input type="radio" name="dev-craft-type" value="balloon" checked> Balloon</label>
          <label><input type="radio" name="dev-craft-type" value="plane"> Plane</label>
          <label><input type="radio" name="dev-craft-type" value="alien"> Space Ship</label>
        </div>
        <div class="dev-launch-row">
          <span class="dev-launch-label">Type</span>
          <select class="dev-launch-select" id="dev-launch-style"></select>
        </div>
        <div class="dev-launch-banner hidden" id="dev-launch-banner-row">
          <span class="dev-launch-label">With banner</span>
          <select id="dev-launch-banner-chk" class="dev-launch-select">
            <option value="no">No</option>
            <option value="yes">Yes</option>
          </select>
        </div>
      </div>
      <div class="dev-dialog-footer">
        <button class="dev-menu-btn" id="dev-launch-btn">Launch</button>
        <button class="dev-menu-btn" id="dev-launch-cancel-btn">Done</button>
      </div>
    `;
    document.body.appendChild(launchDialog);

    // Toggle menu on DEV button click; refresh resolution each open
    devBtn.addEventListener('click', () => {
      devMenu.classList.toggle('hidden');
      if (!devMenu.classList.contains('hidden')) {
        document.getElementById('dev-resolution').textContent =
          `${window.innerWidth} × ${window.innerHeight}`;
        // On first open (or after a new game resets the flag), centre on screen (#397, #628)
        if (!devMenu.dataset.positioned) {
          devMenu.dataset.positioned = '1';
          devMenu.style.right     = 'auto';
          devMenu.style.transform = 'none';
          const mw = devMenu.offsetWidth;
          const mh = devMenu.offsetHeight;
          devMenu.style.left = Math.round((window.innerWidth  - mw) / 2) + 'px';
          devMenu.style.top  = Math.round((window.innerHeight - mh) / 2) + 'px';
        }
        weaponTuning?.autoOpen();
      }
    });

    weaponTuning = initWeaponTuning(devMenu, updateAimDisplay);

    // Open launch dialog — menu stays open (#391)
    document.getElementById('dev-launch-craft-btn').addEventListener('click', () => {
      _devModalOpen(launchDialog);
    });
    document.getElementById('dev-launch-cancel-btn').addEventListener('click', () => {
      _devModalClose(launchDialog);
    });

    // Review Images — tabbed dialog (#388 / #391)
    document.getElementById('dev-review-images-btn').addEventListener('click', () => {
      openReviewImages('tanks');
    });

    // ── Measure tool (#393) ──────────────────────────────────────────────────
    (function initMeasure() {
      let active = false;
      let startX = 0, startY = 0;
      let overlay = null, label = null;

      const btn = document.getElementById('dev-measure-btn');

      function createOverlayElements() {
        overlay = document.createElement('div');
        overlay.id = 'dev-measure-overlay';
        overlay.className = 'hidden';
        document.body.appendChild(overlay);

        label = document.createElement('div');
        label.id = 'dev-measure-label';
        label.className = 'hidden';
        document.body.appendChild(label);
      }
      createOverlayElements();

      function enterMeasureMode() {
        active = true;
        btn.classList.add('dev-measure-active');
        document.body.style.cursor = 'crosshair';
      }

      function exitMeasureMode() {
        active = false;
        btn.classList.remove('dev-measure-active');
        document.body.style.cursor = '';
        overlay.classList.add('hidden');
        label.classList.add('hidden');
      }

      btn.addEventListener('click', () => {
        active ? exitMeasureMode() : enterMeasureMode();
      });

      document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && active) exitMeasureMode();
      });

      document.addEventListener('mousedown', e => {
        if (!active || e.button !== 0) return;
        startX = e.clientX;
        startY = e.clientY;
        overlay.style.left   = startX + 'px';
        overlay.style.top    = startY + 'px';
        overlay.style.width  = '0px';
        overlay.style.height = '0px';
        overlay.classList.remove('hidden');
        label.classList.remove('hidden');
        e.preventDefault();
      });

      document.addEventListener('mousemove', e => {
        if (!active || overlay.classList.contains('hidden')) return;
        const x = Math.min(e.clientX, startX);
        const y = Math.min(e.clientY, startY);
        const w = Math.abs(e.clientX - startX);
        const h = Math.abs(e.clientY - startY);
        overlay.style.left   = x + 'px';
        overlay.style.top    = y + 'px';
        overlay.style.width  = w + 'px';
        overlay.style.height = h + 'px';
        label.textContent = `${w} × ${h}`;
        // Centre the label above the box
        label.style.left = (x + w / 2) + 'px';
        label.style.top  = (y - 28) + 'px';
      });

      document.addEventListener('mouseup', e => {
        if (!active || overlay.classList.contains('hidden') || e.button !== 0) return;
        const w = Math.abs(e.clientX - startX);
        const h = Math.abs(e.clientY - startY);
        const text = `${w} × ${h}`;
        navigator.clipboard?.writeText(text);
        // Exit measure mode immediately on release (#398)
        exitMeasureMode();
      });
    })();

    // ── Magnify tool (#399) ──────────────────────────────────────────────────
    (function initMagnify() {
      let active = false;
      let dragging = false;
      let zoom = 2;   // 2 or 4
      let ox = 0, oy = 0;

      const btn = document.getElementById('dev-magnify-btn');

      // Build the floating loupe: a fixed 200×200 div containing a canvas
      const loupe = document.createElement('div');
      loupe.id = 'dev-magnify-loupe';
      loupe.className = 'hidden';
      const magCanvas = document.createElement('canvas');
      magCanvas.width  = 200;
      magCanvas.height = 200;
      loupe.appendChild(magCanvas);

      // Zoom badge — click to toggle 2× / 4×
      const zoomBadge = document.createElement('div');
      zoomBadge.id = 'dev-magnify-zoom';
      zoomBadge.textContent = '2×';
      zoomBadge.addEventListener('click', e => {
        e.stopPropagation();
        zoom = zoom === 2 ? 4 : 2;
        zoomBadge.textContent = zoom + '×';
        redraw();
      });
      loupe.appendChild(zoomBadge);

      document.body.appendChild(loupe);

      const magCtx = magCanvas.getContext('2d');
      magCtx.imageSmoothingEnabled = false; // crisp pixel zoom

      function enterMagnify() {
        active = true;
        btn.classList.add('dev-measure-active');
        // Place loupe centred in the viewport initially
        loupe.style.left = Math.round((window.innerWidth  - 200) / 2) + 'px';
        loupe.style.top  = Math.round((window.innerHeight - 200) / 2) + 'px';
        loupe.classList.remove('hidden');
        redraw();
      }

      function exitMagnify() {
        active = false;
        dragging = false;
        btn.classList.remove('dev-measure-active');
        loupe.classList.add('hidden');
      }

      function redraw() {
        if (!active) return;
        const lRect = loupe.getBoundingClientRect();
        // Centre of loupe in client coords
        const cx = lRect.left + 100;
        const cy = lRect.top  + 100;
        // Map to game canvas pixel coords
        const cRect = G.canvas.getBoundingClientRect();
        const scaleX = G.canvas.width  / cRect.width;
        const scaleY = G.canvas.height / cRect.height;
        const srcCX = (cx - cRect.left) * scaleX;
        const srcCY = (cy - cRect.top)  * scaleY;
        // Source region size: 200/zoom canvas pixels (100 for 2×, 50 for 4×)
        const srcSize = 200 / zoom;
        const srcX = Math.round(srcCX - srcSize / 2);
        const srcY = Math.round(srcCY - srcSize / 2);
        magCtx.clearRect(0, 0, 200, 200);
        magCtx.drawImage(G.canvas, srcX, srcY, srcSize, srcSize, 0, 0, 200, 200);
        // Crosshair at centre
        magCtx.strokeStyle = 'rgba(255,80,80,0.85)';
        magCtx.lineWidth = 1;
        magCtx.beginPath();
        magCtx.moveTo(100, 88); magCtx.lineTo(100, 112);
        magCtx.moveTo(88, 100); magCtx.lineTo(112, 100);
        magCtx.stroke();
      }

      btn.addEventListener('click', () => {
        active ? exitMagnify() : enterMagnify();
      });

      document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && active) exitMagnify();
      });

      // Drag the loupe by clicking anywhere on it
      loupe.addEventListener('mousedown', e => {
        if (!active || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        dragging = true;
        const rect = loupe.getBoundingClientRect();
        ox = e.clientX - rect.left;
        oy = e.clientY - rect.top;
      });

      document.addEventListener('mousemove', e => {
        if (!active || !dragging) return;
        loupe.style.left = (e.clientX - ox) + 'px';
        loupe.style.top  = (e.clientY - oy) + 'px';
        redraw();
      });

      document.addEventListener('mouseup', e => {
        if (dragging && e.button === 0) {
          dragging = false;
          redraw();
        }
      });

      // Refresh on every animation frame while active so it tracks live game state
      (function loop() {
        if (active) redraw();
        requestAnimationFrame(loop);
      })();
    })();

    // ── Style Guide dialog (#413) ────────────────────────────────────────────
    (function initStyleGuide() {
      const btn = document.getElementById('dev-style-guide-btn');

      const dialog = document.createElement('div');
      dialog.id = 'dev-style-guide';
      dialog.className = 'dev-dialog hidden';
      dialog.innerHTML = `
        <div class="dev-dialog-header">
          <span class="dev-dialog-title">STYLE GUIDE</span>
        </div>
        <div class="dev-dialog-content">

          <section class="sg-section">
            <h4 class="sg-heading">Battlefield Font Tiers</h4>
            <p class="sg-note">All sizes are relative to the HUD base: <code>clamp(10px, 0.85vw, 15px)</code></p>
            <div class="sg-hud-scale">
              <div class="sg-font-row">
                <span class="sg-font-label">Big Font<br><span class="sg-font-spec">2em · bold · gold</span></span>
                <span class="sg-font-demo sg-big">42 km/h</span>
                <span class="sg-font-usage">Wind speed, health, angle, power readouts; dialog battle-name and subtitle lines</span>
              </div>
              <div class="sg-font-row">
                <span class="sg-font-label">Medium Font<br><span class="sg-font-spec">1.3em · normal</span></span>
                <span class="sg-font-demo sg-medium">Baby Missile</span>
                <span class="sg-font-usage">Weapon name button, in-game secondary labels</span>
              </div>
              <div class="sg-font-row">
                <span class="sg-font-label">Normal Font<br><span class="sg-font-spec">1.0em · normal</span></span>
                <span class="sg-font-demo sg-normal">Hello World</span>
                <span class="sg-font-usage">Body text, dialog content, standard labels</span>
              </div>
              <div class="sg-font-row">
                <span class="sg-font-label">Small Font<br><span class="sg-font-spec">0.75em · normal · muted</span></span>
                <span class="sg-font-demo sg-small">POWER &nbsp; ANGLE</span>
                <span class="sg-font-usage">Control labels, secondary/tertiary HUD text</span>
              </div>
            </div>
          </section>

          <section class="sg-section">
            <h4 class="sg-heading">Vocabulary</h4>
            <dl class="sg-vocab">
              <dt>Lobby</dt>
              <dd>The start configuration screen. Never "Main Menu" or "Setup Screen".</dd>

              <dt>Battle Screen</dt>
              <dd>The full screen shown once a battle is running.</dd>

              <dt>Battlefield</dt>
              <dd>The main canvas area — terrain, tanks, projectiles, and effects.</dd>

              <dt>Top Bar</dt>
              <dd>The status strip across the top during battle — battle name, roster, round counter.</dd>

              <dt>Bottom Bar</dt>
              <dd>The aim/fire control strip at the bottom — angle, power, weapon selector, fire button.</dd>

              <dt>HUD</dt>
              <dd>Top Bar + Bottom Bar together — the persistent control and status overlays.</dd>

              <dt>Battle</dt>
              <dd>A full game from first drop to last team standing — spans multiple Rounds.</dd>

              <dt>Round</dt>
              <dd>One full cycle in which every living Team takes one Turn.</dd>

              <dt>Turn</dt>
              <dd>One Team's opportunity to aim and fire once.</dd>

              <dt>Team</dt>
              <dd>A human or AI-controlled group. Owns multiple Tanks (Lives).</dd>

              <dt>Tank</dt>
              <dd>An individual vehicle. Destroying one costs the Team a Life. Never called a "player".</dd>

              <dt>Lives</dt>
              <dd>The number of Tanks a Team has remaining across battles.</dd>

              <dt>Armoury</dt>
              <dd>The between-battle shop. Never "Shop" in user-facing text.</dd>

              <dt>Equipment Screen</dt>
              <dd>The in-battle equipment activation dialog.</dd>

              <dt>Scoreboard</dt>
              <dd>The scores and stats dialog — available mid-battle and at end of battle.</dd>

              <dt>Help</dt>
              <dd>The help reference dialog.</dd>

              <dt>Dev Menu</dt>
              <dd>The developer tools dialog (available in <code>?dev</code> mode).</dd>

              <dt>Demo</dt>
              <dd>Mini animated weapon or equipment preview shown in the Armoury or Help.</dd>

              <dt>Kill Reward</dt>
              <dd>Cash paid to the shooter for each enemy Tank destroyed.</dd>

              <dt>Interest</dt>
              <dd>Percentage added to cash on hand at the end of each Round.</dd>

              <dt>World</dt>
              <dd>The named bundle of terrain, background, wind, and battlefield conditions.</dd>

              <dt>Flying Craft</dt>
              <dd>Collective term for planes, hot-air balloons, and alien craft.</dd>

              <dt>Post-Apocalypse</dt>
              <dd>Mode where the terrain is pre-cratered before battle starts.</dd>

              <dt>Shot Wrap</dt>
              <dd>Setting where projectiles re-enter from the opposite screen edge.</dd>

              <dt>Self-Destruct</dt>
              <dd>Destroys your own Tank; awards no kill or score to any enemy.</dd>
            </dl>
          </section>

          <section class="sg-section">
            <h4 class="sg-heading">Vertical Tab Layouts</h4>
            <p class="sg-note">Click tabs to test feel. Candidate styles for the Help system redesign.</p>
            <div class="sg-vtab-row">

              <div class="sg-vtab-demo">
                <div class="sg-vtab-label">Style A — Pill / Filled</div>
                <div class="sg-vtab-shell">
                  <div class="sg-vtabs sg-vtabs-pill" data-style="pill">
                    <button class="sg-vt sg-vt-pill active" data-tab="p1">Overview</button>
                    <button class="sg-vt sg-vt-pill" data-tab="p2">Weapons</button>
                    <button class="sg-vt sg-vt-pill" data-tab="p3">Equipment</button>
                    <button class="sg-vt sg-vt-pill" data-tab="p4">Worlds</button>
                    <button class="sg-vt sg-vt-pill" data-tab="p5">Economy</button>
                    <button class="sg-vt sg-vt-pill" data-tab="p6">Tips</button>
                  </div>
                  <div class="sg-vtab-content">
                    <span class="sg-vtab-active-label" id="sg-pill-active">Overview</span>
                  </div>
                </div>
              </div>

              <div class="sg-vtab-demo">
                <div class="sg-vtab-label">Style B — Bordered / Outline</div>
                <div class="sg-vtab-shell">
                  <div class="sg-vtabs sg-vtabs-border" data-style="border">
                    <button class="sg-vt sg-vt-border active" data-tab="b1">Overview</button>
                    <button class="sg-vt sg-vt-border" data-tab="b2">Weapons</button>
                    <button class="sg-vt sg-vt-border" data-tab="b3">Equipment</button>
                    <button class="sg-vt sg-vt-border" data-tab="b4">Worlds</button>
                    <button class="sg-vt sg-vt-border" data-tab="b5">Economy</button>
                    <button class="sg-vt sg-vt-border" data-tab="b6">Tips</button>
                  </div>
                  <div class="sg-vtab-content">
                    <span class="sg-vtab-active-label" id="sg-border-active">Overview</span>
                  </div>
                </div>
              </div>

              <div class="sg-vtab-demo">
                <div class="sg-vtab-label">Style C — Minimal / Underline</div>
                <div class="sg-vtab-shell">
                  <div class="sg-vtabs sg-vtabs-line" data-style="line">
                    <button class="sg-vt sg-vt-line active" data-tab="l1">Overview</button>
                    <button class="sg-vt sg-vt-line" data-tab="l2">Weapons</button>
                    <button class="sg-vt sg-vt-line" data-tab="l3">Equipment</button>
                    <button class="sg-vt sg-vt-line" data-tab="l4">Worlds</button>
                    <button class="sg-vt sg-vt-line" data-tab="l5">Economy</button>
                    <button class="sg-vt sg-vt-line" data-tab="l6">Tips</button>
                  </div>
                  <div class="sg-vtab-content">
                    <span class="sg-vtab-active-label" id="sg-line-active">Overview</span>
                  </div>
                </div>
              </div>

            </div>
          </section>

        </div>
        <div class="dev-dialog-footer">
          <button class="dev-menu-btn" id="dev-style-guide-close-btn">Done</button>
        </div>
      `;
      document.body.appendChild(dialog);

      btn.addEventListener('click', () => _devModalOpen(dialog));
      dialog.querySelector('#dev-style-guide-close-btn').addEventListener('click', () => _devModalClose(dialog));

      // Vertical tab interactivity
      ['pill', 'border', 'line'].forEach(style => {
        const group = dialog.querySelector(`.sg-vtabs-${style}`);
        const activeLabel = dialog.querySelector(`#sg-${style}-active`);
        group.querySelectorAll('.sg-vt').forEach(tab => {
          tab.addEventListener('click', () => {
            group.querySelectorAll('.sg-vt').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            activeLabel.textContent = tab.textContent;
          });
        });
      });
    })();

    // ── Tab Style Comparison dialog (#436) ───────────────────────────────────
    (function initTabStyles() {
      const btn = document.getElementById('dev-tab-styles-btn');

      const dialog = document.createElement('div');
      dialog.id = 'dev-tab-styles';
      dialog.className = 'dev-dialog hidden';
      dialog.innerHTML = `
        <div class="dev-dialog-header">
          <span class="dev-dialog-title">TAB STYLE COMPARISON</span>
        </div>
        <div class="dev-dialog-content" id="tab-styles-body">

          <div class="ts-section">
            <div class="ts-section-title">Style A — Pill</div>
            <div class="ts-tabs ts-pill">
              <button class="ts-tab ts-tab-active" data-ts-panel="ts-a-general">General</button>
              <button class="ts-tab" data-ts-panel="ts-a-advanced">Advanced</button>
              <button class="ts-tab" data-ts-panel="ts-a-details">Details</button>
            </div>
            <div class="ts-panel" id="ts-a-general"><p>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation.</p></div>
            <div class="ts-panel hidden" id="ts-a-advanced"><p>Advanced settings allow fine-grained control over behaviour. Phasellus nec orci vel lorem cursus auctor. Donec fringilla nisi at ligula pretium, vel vehicula tortor pharetra.</p></div>
            <div class="ts-panel hidden" id="ts-a-details"><p>Detail view shows granular data and diagnostics. Curabitur efficitur risus nec ante finibus, non interdum velit convallis. Proin volutpat eros vel sapien blandit tincidunt.</p></div>
          </div>
          <hr class="ts-divider">

          <div class="ts-section">
            <div class="ts-section-title">Style B — Underline</div>
            <div class="ts-tabs ts-underline">
              <button class="ts-tab ts-tab-active" data-ts-panel="ts-b-general">General</button>
              <button class="ts-tab" data-ts-panel="ts-b-advanced">Advanced</button>
              <button class="ts-tab" data-ts-panel="ts-b-details">Details</button>
            </div>
            <div class="ts-panel" id="ts-b-general"><p>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation.</p></div>
            <div class="ts-panel hidden" id="ts-b-advanced"><p>Advanced settings allow fine-grained control over behaviour. Phasellus nec orci vel lorem cursus auctor. Donec fringilla nisi at ligula pretium, vel vehicula tortor pharetra.</p></div>
            <div class="ts-panel hidden" id="ts-b-details"><p>Detail view shows granular data and diagnostics. Curabitur efficitur risus nec ante finibus, non interdum velit convallis. Proin volutpat eros vel sapien blandit tincidunt.</p></div>
          </div>
          <hr class="ts-divider">

          <div class="ts-section">
            <div class="ts-section-title">Style C — Box</div>
            <div class="ts-tabs ts-box">
              <button class="ts-tab ts-tab-active" data-ts-panel="ts-c-general">General</button>
              <button class="ts-tab" data-ts-panel="ts-c-advanced">Advanced</button>
              <button class="ts-tab" data-ts-panel="ts-c-details">Details</button>
            </div>
            <div class="ts-panel" id="ts-c-general"><p>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation.</p></div>
            <div class="ts-panel hidden" id="ts-c-advanced"><p>Advanced settings allow fine-grained control over behaviour. Phasellus nec orci vel lorem cursus auctor. Donec fringilla nisi at ligula pretium, vel vehicula tortor pharetra.</p></div>
            <div class="ts-panel hidden" id="ts-c-details"><p>Detail view shows granular data and diagnostics. Curabitur efficitur risus nec ante finibus, non interdum velit convallis. Proin volutpat eros vel sapien blandit tincidunt.</p></div>
          </div>

        </div>
        <div class="dev-dialog-footer" style="justify-content:space-between;">
          <button class="dev-menu-btn" id="dev-tab-styles-help-btn">Help</button>
          <button class="dev-menu-btn" id="dev-tab-styles-done-btn">Done</button>
        </div>
      `;
      document.body.appendChild(dialog);

      // Synthesise Whump Whump sound in Web Audio API
      function playWhumpWhump() {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        function whump(delayS) {
          const osc  = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.frequency.value = 80;
          osc.type = 'sine';
          const t = ctx.currentTime + delayS;
          gain.gain.setValueAtTime(0.5, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
          osc.start(t);
          osc.stop(t + 0.13);
        }
        whump(0);
        whump(0.15);
      }

      // Wire tab-switching for all three style sections
      function attachTabHandlers() {
        dialog.querySelectorAll('.ts-tab').forEach(tabBtn => {
          tabBtn.addEventListener('click', () => {
            const panelId = tabBtn.dataset.tsPanel;
            const tabsEl  = tabBtn.closest('.ts-tabs');
            const section = tabBtn.closest('.ts-section');

            // Deactivate all sibling tabs
            tabsEl.querySelectorAll('.ts-tab').forEach(t => t.classList.remove('ts-tab-active'));
            tabBtn.classList.add('ts-tab-active');

            // Hide all panels in this section, show the target
            section.querySelectorAll('.ts-panel').forEach(p => p.classList.add('hidden'));
            const target = section.querySelector('#' + panelId);
            if (target) target.classList.remove('hidden');
          });
        });
      }
      attachTabHandlers();

      btn.addEventListener('click', () => {
        playWhumpWhump();
        _devModalOpen(dialog);
      });

      dialog.querySelector('#dev-tab-styles-help-btn').addEventListener('click', () => {
        playWhumpWhump();
      });

      dialog.querySelector('#dev-tab-styles-done-btn').addEventListener('click', () => {
        playWhumpWhump();
        _devModalClose(dialog);
      });
    })();

    // ── Wind speed slider (#414, simplified #429) ────────────────────────────
    (function initWindSlider() {
      const slider     = document.getElementById('dev-wind-slider');
      const reverseBtn = document.getElementById('dev-wind-reverse-btn');

      function applyWind() {
        const kmh = parseInt(slider.value, 10);
        // 70 internal units = 100 km/h (see Physics.windKmh)
        const dir = G.wind < 0 ? -1 : 1;
        G.wind = dir * kmh * 0.70;
        updateWindDisplay();
        drawWindsock();
      }

      slider.addEventListener('input', applyWind);

      reverseBtn.addEventListener('click', () => {
        G.wind = -G.wind;
        updateWindDisplay();
        drawWindsock();
      });

      // Sync slider on every toggle — harmless on close, correct on open
      devBtn.addEventListener('click', () => {
        slider.value = Math.round(Math.abs(G.wind ?? 0) / 70 * 100);
      });
    })();

    // ── Launch Craft logic (#332) ────────────────────────────────────────────
    const _styleSelect = document.getElementById('dev-launch-style');
    const _bannerRow   = document.getElementById('dev-launch-banner-row');
    const _bannerChk   = document.getElementById('dev-launch-banner-chk');

    const SPRITE_MAPS = {
      balloon: BALLOON_SPRITES,
      plane:   AIRPLANE_SPRITES,
      alien:   ALIEN_SPRITES,
    };

    function _populateStyles(type) {
      _styleSelect.innerHTML = '';
      const sprites = SPRITE_MAPS[type] || {};
      const rndOpt = document.createElement('option');
      rndOpt.value = '';
      rndOpt.textContent = '— Random —';
      _styleSelect.appendChild(rndOpt);
      Object.entries(sprites).forEach(([id, sp]) => {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = sp.name || id;
        _styleSelect.appendChild(opt);
      });
      _bannerRow.classList.toggle('hidden', type !== 'plane');
    }

    _populateStyles('balloon');   // initial state matches default radio

    document.querySelectorAll('input[name="dev-craft-type"]').forEach(radio => {
      radio.addEventListener('change', () => _populateStyles(radio.value));
    });

    document.getElementById('dev-launch-btn').addEventListener('click', () => {
      const type     = document.querySelector('input[name="dev-craft-type"]:checked').value;
      const spriteId = _styleSelect.value || null;
      const banner   = type === 'plane' && _bannerChk.value === 'yes';
      _devModalClose(launchDialog);
      spawnCraftNow(type, spriteId, banner);
    });

    // ── Tinker Tools tab in Lobby (#523, renamed #525, moved to Lobby #707) ──
    // Injected dynamically — only present in the DOM when G.devMode is true.
    (function initDevModeAdvTab() {
      // Add tab button to the lobby tab bar (before Proving Ground)
      const tabBar = document.getElementById('lobby-tabs');
      const devTabBtn = document.createElement('button');
      devTabBtn.className = 'ts-tab';
      devTabBtn.dataset.lobbyTab = 'tinker';
      devTabBtn.textContent = 'Tinker Tools';
      // Insert before Proving Ground button if present, otherwise append
      const pgBtn = Array.from(tabBar.querySelectorAll('.ts-tab')).find(b => b.dataset.lobbyTab === 'proving-ground');
      if (pgBtn) tabBar.insertBefore(devTabBtn, pgBtn);
      else tabBar.appendChild(devTabBtn);

      // Wire click via the standard activateLobbyTab mechanism
      devTabBtn.addEventListener('click', () => {
        if (G._activeLobbyTab === 'tinker') return;
        if (G._activeLobbyTab === 'proving-ground' && G._provingGroundExit) G._provingGroundExit();
        G._activateLobbyTab('tinker');
      });

      // Populate the #ltab-tinker panel
      const panel = document.getElementById('ltab-tinker');
      if (!panel) return;
      panel.innerHTML = `
        <div id="adv-dev-fields">
          <div class="adv-section-label">Terra Form Pad</div>

          <div class="adv-dev-row">
            <label class="adv-dev-label" for="adv-dev-taper-width">Taper Width</label>
            <input type="range" id="adv-dev-taper-width" class="adv-dev-slider" min="0" max="100" step="1" value="${G.dev_taperWidth}">
            <span class="adv-dev-readout" id="adv-dev-taper-width-val">${G.dev_taperWidth} px</span>
          </div>

          <div class="adv-dev-row">
            <label class="adv-dev-label" for="adv-dev-pad-half-width">Pad Half-Width</label>
            <input type="range" id="adv-dev-pad-half-width" class="adv-dev-slider" min="0" max="100" step="1" value="${G.dev_padHalfWidth}">
            <span class="adv-dev-readout" id="adv-dev-pad-half-width-val">${G.dev_padHalfWidth} px</span>
          </div>

          <hr class="adv-section-hr">
          <div class="adv-section-label">Misc</div>

          <div class="adv-dev-row">
            <label class="adv-dev-label" for="adv-dev-apoc-strikes">Apocalypse Strikes</label>
            <input type="range" id="adv-dev-apoc-strikes" class="adv-dev-slider" min="1" max="50" step="1" value="${G.dev_apocStrikes}">
            <span class="adv-dev-readout" id="adv-dev-apoc-strikes-val">${G.dev_apocStrikes} bombs</span>
          </div>

          <div class="adv-dev-row">
            <label class="adv-dev-label" for="adv-dev-random-health">Random Starting Health</label>
            <select id="adv-dev-random-health" class="adv-dev-select">
              <option value="no" ${!G.dev_randomHealth ? 'selected' : ''}>No</option>
              <option value="yes" ${G.dev_randomHealth  ? 'selected' : ''}>Yes</option>
            </select>
          </div>

          <hr class="adv-section-hr">
          <div class="adv-section-label">Drop Phase</div>

          <div class="adv-dev-row">
            <label class="adv-dev-label" for="adv-dev-chute-terminal">Opening drop speed</label>
            <input type="range" id="adv-dev-chute-terminal" class="adv-dev-slider" min="0.5" max="10" step="0.1" value="${G.dev_chuteTerminalV}">
            <span class="adv-dev-readout" id="adv-dev-chute-terminal-val">${G.dev_chuteTerminalV.toFixed(1)} px/fr</span>
          </div>

          <hr class="adv-section-hr">
          <div class="adv-section-label">Slope Slide</div>

          <div class="adv-dev-row">
            <label class="adv-dev-label" for="adv-dev-slide-horiz">Slide horizontal move</label>
            <input type="range" id="adv-dev-slide-horiz" class="adv-dev-slider" min="1" max="30" step="1" value="${G.dev_slideHorizMove}">
            <span class="adv-dev-readout" id="adv-dev-slide-horiz-val">${G.dev_slideHorizMove} px</span>
          </div>

          <div class="adv-dev-row">
            <label class="adv-dev-label" for="adv-dev-slide-nudge">Slide perpendicular nudge</label>
            <input type="range" id="adv-dev-slide-nudge" class="adv-dev-slider" min="1" max="10" step="1" value="${G.dev_slideNudge}">
            <span class="adv-dev-readout" id="adv-dev-slide-nudge-val">${G.dev_slideNudge} px</span>
          </div>

          <hr class="adv-section-hr">
          <div class="adv-section-label">Parachutes</div>

          <div class="adv-dev-row">
            <label class="adv-dev-label" for="adv-dev-chute-std-v">Parachute fall speed</label>
            <input type="range" id="adv-dev-chute-std-v" class="adv-dev-slider" min="0.5" max="10" step="0.1" value="${G.dev_chuteStdV}">
            <span class="adv-dev-readout" id="adv-dev-chute-std-v-val">${G.dev_chuteStdV.toFixed(1)} px/fr</span>
          </div>

          <div class="adv-dev-row">
            <label class="adv-dev-label" for="adv-dev-chute-deluxe-v">Mark 2 fall speed</label>
            <input type="range" id="adv-dev-chute-deluxe-v" class="adv-dev-slider" min="0.5" max="10" step="0.1" value="${G.dev_chuteDeluxeV}">
            <span class="adv-dev-readout" id="adv-dev-chute-deluxe-v-val">${G.dev_chuteDeluxeV.toFixed(1)} px/fr</span>
          </div>

          <div class="adv-dev-row">
            <label class="adv-dev-label" for="adv-dev-chute-emerg-v">Emergency fall speed</label>
            <input type="range" id="adv-dev-chute-emerg-v" class="adv-dev-slider" min="0.5" max="10" step="0.1" value="${G.dev_chuteEmergV}">
            <span class="adv-dev-readout" id="adv-dev-chute-emerg-v-val">${G.dev_chuteEmergV.toFixed(1)} px/fr</span>
          </div>
        </div>
      `;
      // panel is #ltab-tinker — already in the DOM; innerHTML was set above.

      // Live slider readout updates + write-through to G.*
      function wireSlider(sliderId, readoutId, key, unit = '') {
        const slider  = document.getElementById(sliderId);
        const readout = document.getElementById(readoutId);
        slider.addEventListener('input', () => {
          const v = parseInt(slider.value, 10);
          readout.textContent = unit ? `${v} ${unit}` : v;
          G[key] = v;
        });
      }
      wireSlider('adv-dev-taper-width',    'adv-dev-taper-width-val',    'dev_taperWidth',   'px');
      wireSlider('adv-dev-pad-half-width', 'adv-dev-pad-half-width-val', 'dev_padHalfWidth', 'px');
      wireSlider('adv-dev-apoc-strikes',   'adv-dev-apoc-strikes-val',   'dev_apocStrikes',  'bombs');
      wireSlider('adv-dev-slide-horiz',    'adv-dev-slide-horiz-val',    'dev_slideHorizMove', 'px');
      wireSlider('adv-dev-slide-nudge',    'adv-dev-slide-nudge-val',    'dev_slideNudge',     'px');
      // Opening drop speed uses float — wire manually (#525)
      const chuteSlider  = document.getElementById('adv-dev-chute-terminal');
      const chuteReadout = document.getElementById('adv-dev-chute-terminal-val');
      chuteSlider.addEventListener('input', () => {
        const v = parseFloat(chuteSlider.value);
        chuteReadout.textContent = `${v.toFixed(1)} px/fr`;
        G.dev_chuteTerminalV = v;
      });

      // #534: in-battle parachute fall speed sliders — wire manually (float values)
      function wireChuteSlider(sliderId, readoutId, key) {
        const slider  = document.getElementById(sliderId);
        const readout = document.getElementById(readoutId);
        slider.addEventListener('input', () => {
          const v = parseFloat(slider.value);
          readout.textContent = `${v.toFixed(1)} px/fr`;
          G[key] = v;
        });
      }
      wireChuteSlider('adv-dev-chute-std-v',    'adv-dev-chute-std-v-val',    'dev_chuteStdV');
      wireChuteSlider('adv-dev-chute-deluxe-v', 'adv-dev-chute-deluxe-v-val', 'dev_chuteDeluxeV');
      wireChuteSlider('adv-dev-chute-emerg-v',  'adv-dev-chute-emerg-v-val',  'dev_chuteEmergV');

      // Dropdown write-through
      document.getElementById('adv-dev-random-health').addEventListener('change', function() {
        G.dev_randomHealth = this.value === 'yes';
      });
    })();

    // ── Sound Lab — dedicated Dev Mode tab (#847, #856, #858) ────────────────
    // Two sub-tabs: Game Effects (list + code viewer) and Prototyping (runner).
    // Only present when G.devMode is true. Injected into #ltab-soundlab.

    // ── Prototyping tools (#899) ──────────────────────────────────────────────
    // noiseCache: one white-noise buffer per AudioContext instance.
    // getNoise / makeSoundTools are shared across all Prototyping runs.
    const noiseCache = new WeakMap();
    function getNoise(ctx) {
      if (!noiseCache.has(ctx)) {
        const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        noiseCache.set(ctx, buf);
      }
      return noiseCache.get(ctx);
    }

    // Returns all ten audio helpers bound to ctx and vol for the current run (#905).
    // vol rules: noiseLayer, toneLayer, sustainLayer, ringLayer, wobbleLayer, boom apply vol.
    //            mixBus, crackleBuffer, flutterBuffer, scatter do not.
    //
    // noiseLayer   — filtered noise burst with envelope
    //   { buf, type, from, to, q, peak, attack, duration, sweep, delay, out }
    // toneLayer    — oscillator with pitch sweep and envelope
    //   { type, from, to, peak, attack, duration, sweep, delay, out }
    // sustainLayer — sustained noise or buffer: swell, hold, fade (#902 #905)
    //   { buf, type, freq, q, peak, rise, hold, duration, delay, out }
    // mixBus       — compressor + gain node; returns the node to pass as out
    //   { gain, threshold, ratio, attack, release, out }
    // crackleBuffer — stereo AudioBuffer of random snaps
    //   { duration, rate, size, freq, spread }
    // flutterBuffer — stereo AudioBuffer of unevenly flapping noise
    //   { duration, speed, depth, tone }
    // scatter      — calls fn(delay, i) several times with uneven timing
    //   { count, every, jitter, delay }, fn
    // ringLayer    — struck metal or glass: clashing tones that ring out
    //   { freq, partials, bend, peak, attack, duration, delay, out }
    // wobbleLayer  — held tone with vibrato or tremolo
    //   { type, from, to, rate, depth, mode, peak, duration, sweep, rise, hold, delay, out }
    // boom         — complete explosion built from the other helpers
    //   { size, depth, debris, delay, out }
    function makeSoundTools(ctx, vol) {
      function envelope(s, peak, attack, duration, out) {
        const g = ctx.createGain();
        // exponentialRampToValueAtTime throws on 0 — clamp for vol === 0
        g.gain.setValueAtTime(0.0001, s);
        g.gain.exponentialRampToValueAtTime(Math.max(peak * vol, 0.0001), s + attack);
        g.gain.exponentialRampToValueAtTime(0.0001, s + duration);
        g.connect(out);
        return g;
      }

      function noiseLayer({ buf = null, type = 'lowpass', from = 1000, to = from,
                            q = 0.7, peak = 0.5, attack = 0.005, duration = 0.5,
                            sweep = duration, delay = 0, out = ctx.destination } = {}) {
        const s = ctx.currentTime + delay;
        const src = ctx.createBufferSource();
        const filt = ctx.createBiquadFilter();
        src.buffer = buf ?? getNoise(ctx);
        src.loop = true;
        filt.type = type;
        filt.Q.setValueAtTime(q, s);
        filt.frequency.setValueAtTime(from, s);
        filt.frequency.exponentialRampToValueAtTime(to, s + sweep);
        src.connect(filt);
        filt.connect(envelope(s, peak, attack, duration, out));
        src.start(s, Math.random() * 2); // random offset so repeated layers differ
        src.stop(s + duration);
      }

      function toneLayer({ type = 'sine', from = 440, to = from, peak = 0.5,
                           attack = 0.005, duration = 0.5, sweep = duration,
                           delay = 0, out = ctx.destination } = {}) {
        const s = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(from, s);
        osc.frequency.exponentialRampToValueAtTime(to, s + sweep);
        osc.connect(envelope(s, peak, attack, duration, out));
        osc.start(s);
        osc.stop(s + duration);
      }

      // sustainLayer — sustained noise or buffer: swell in, hold, fade out (#902 #905)
      // buf optional: when omitted, loops cached white noise with a random start offset.
      // A supplied buf plays once (no loop) — must be at least as long as duration.
      // hold is a time offset from start (not a length): rise < hold < duration.
      function sustainLayer({ buf, type = 'lowpass', freq = 1000, q = 0.7,
                              peak = 0.5, rise = 0.2, hold = 2, duration = 3,
                              delay = 0, out = ctx.destination } = {}) {
        const s = ctx.currentTime + delay;
        const src = ctx.createBufferSource();
        const filt = ctx.createBiquadFilter();
        const g = ctx.createGain();
        src.buffer = buf ?? getNoise(ctx);
        src.loop = !buf;                                                             // only loop the default noise
        filt.type = type;
        filt.Q.setValueAtTime(q, s);
        filt.frequency.setValueAtTime(freq, s);
        filt.frequency.setValueAtTime(freq, s + hold);                              // anchor before fade
        filt.frequency.exponentialRampToValueAtTime(freq * 0.5, s + duration);      // dulls as it dies
        g.gain.setValueAtTime(0, s);
        g.gain.linearRampToValueAtTime(peak * vol, s + rise);                       // swell in
        g.gain.setValueAtTime(peak * vol, s + hold);                                // hold steady
        g.gain.linearRampToValueAtTime(0, s + duration);                            // fade out
        src.connect(filt); filt.connect(g); g.connect(out);
        src.start(s, buf ? 0 : Math.random() * src.buffer.duration);               // random offset when looping
        src.stop(s + duration);
      }

      // mixBus — compressor + output gain node; returns the node to pass as out (#905)
      // Does not apply vol — layer helpers do that.
      function mixBus({ gain = 0.7, threshold = -14, ratio = 5,
                        attack = 0.004, release = 0.2, out = ctx.destination } = {}) {
        const comp = ctx.createDynamicsCompressor();
        const g = ctx.createGain();
        comp.threshold.value = threshold;
        comp.ratio.value = ratio;
        comp.attack.value = attack;
        comp.release.value = release;
        g.gain.value = gain;                                      // no vol — layers apply it
        comp.connect(g); g.connect(out);
        return comp;
      }

      // crackleBuffer — stereo AudioBuffer of random snaps (#905)
      // rate = average snaps/sec; size 0 = fine ticks, 1 = heavy pops; spread = stereo width.
      function crackleBuffer({ duration = 2, rate = 30, size = 0.5,
                               freq = 3000, spread = 1 } = {}) {
        const sr = ctx.sampleRate;
        const len = Math.floor(sr * duration);
        const cbuf = ctx.createBuffer(2, len, sr);
        const left = cbuf.getChannelData(0);
        const right = cbuf.getChannelData(1);
        const gap = () => -Math.log(1 - Math.random()) / rate; // Poisson gaps — snaps cluster naturally
        for (let at = gap(); at < duration; at += gap()) {
          const sn = Math.pow(Math.random(), 4 - size * 3);     // higher size → more big snaps
          const hz = freq * (0.5 + Math.random()) * (1 - sn * 0.5); // big snaps are deeper
          const decay = 0.0008 + sn * size * 0.012;
          const amp = 0.15 + sn * 0.85;
          const pan = 0.5 + (Math.random() - 0.5) * spread;
          const start = Math.floor(at * sr);
          const n = Math.min(Math.floor(decay * 7 * sr), len - start);
          for (let i = 0; i < n; i++) {
            const x = i / sr;
            const ring = Math.sin(2 * Math.PI * hz * x) * 0.5 + (Math.random() * 2 - 1) * 0.5;
            const v = ring * Math.exp(-x / decay) * amp;
            left[start + i]  += v * Math.sqrt(1 - pan);
            right[start + i] += v * Math.sqrt(pan);
          }
        }
        return cbuf;
      }

      // flutterBuffer — stereo AudioBuffer of noise with unevenly flapping loudness (#905)
      // depth 0 = steady, 1 = flaps to silence; tone 0 = bright hiss, 1 = deep rumble.
      function flutterBuffer({ duration = 3, speed = 13, depth = 0.75, tone = 0.8 } = {}) {
        const sr = ctx.sampleRate;
        const len = Math.floor(sr * duration);
        const fbuf = ctx.createBuffer(2, len, sr);
        const glide = Math.min(1, (speed * 7) / sr);            // smooths each flap
        for (let c = 0; c < 2; c++) {
          const d = fbuf.getChannelData(c);
          let brown = 0, flap = 1 - depth / 2, target = flap, next = 0;
          for (let i = 0; i < len; i++) {
            if (i >= next) {
              target = 1 - Math.random() * depth;               // new flap height
              next = i + (sr * (0.5 + Math.random())) / speed;  // uneven flap length
            }
            flap += (target - flap) * glide;
            const w = Math.random() * 2 - 1;
            brown = brown * 0.985 + w * 0.12;                   // warm low-end noise
            d[i] = (brown * tone + w * (1 - tone)) * flap;
          }
        }
        return fbuf;
      }

      // scatter — calls fn(delay, i) count times with uneven timing (#905)
      // Pass the delay argument on to layers inside fn.
      function scatter({ count = 5, every = 0.1, jitter = 0.5, delay = 0 }, fn) {
        for (let i = 0; i < count; i++) {
          fn(delay + (i + Math.random() * jitter) * every, i);
        }
      }

      // ringLayer — struck metal or glass: clashing partials that ring out (#905)
      // High partials die faster. bend < 1 falls (bell), > 1 rises (ricochet).
      function ringLayer({ freq = 800, partials = [1, 2.76, 5.4, 8.93], bend = 1,
                           peak = 0.4, attack = 0.002, duration = 0.8,
                           delay = 0, out = ctx.destination }) {
        const t = ctx.currentTime + delay;
        const total = partials.reduce((sum, _, i) => sum + 1 / (i + 1), 0);
        partials.forEach((p, i) => {
          const hz = freq * p;
          if (Math.max(hz, hz * bend) >= ctx.sampleRate / 2) return; // skip alias frequencies
          const end = t + Math.max(attack * 2, duration / (1 + i * 0.6)); // high tones die first
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.frequency.setValueAtTime(hz, t);
          osc.frequency.exponentialRampToValueAtTime(hz * bend, end);
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime((vol * peak) / ((i + 1) * total), t + attack);
          g.gain.setTargetAtTime(0, t + attack, (end - t - attack) / 6); // natural ring-out
          osc.connect(g); g.connect(out);
          osc.start(t); osc.stop(end);
        });
      }

      // wobbleLayer — held tone with vibrato (pitch) or tremolo (volume) (#905)
      // mode 'pitch' = vibrato; mode 'volume' = tremolo.
      function wobbleLayer({ type = 'sine', from = 440, to = from, rate = 6,
                             depth = 0.05, mode = 'pitch', peak = 0.4, duration = 1,
                             sweep = duration, rise = 0.05, hold = duration * 0.6,
                             delay = 0, out = ctx.destination }) {
        const t = ctx.currentTime + delay;
        const end = t + duration;
        const osc = ctx.createOscillator();
        const lfo = ctx.createOscillator();
        const amount = ctx.createGain();
        const trem = ctx.createGain();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(from, t);
        osc.frequency.exponentialRampToValueAtTime(to, t + sweep);
        lfo.frequency.setValueAtTime(rate, t);
        lfo.connect(amount);
        if (mode === 'volume') {
          trem.gain.setValueAtTime(1 - depth / 2, t);           // dips to 1 − depth
          amount.gain.setValueAtTime(depth / 2, t);
          amount.connect(trem.gain);
        } else {
          amount.gain.setValueAtTime(depth * 1200, t);          // depth 1 = one octave each way
          amount.connect(osc.detune);
        }
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vol * peak, t + rise);
        g.gain.setValueAtTime(vol * peak, t + hold);
        g.gain.linearRampToValueAtTime(0, end);
        osc.connect(trem); trem.connect(g); g.connect(out);
        osc.start(t); lfo.start(t);
        osc.stop(end); lfo.stop(end);
      }

      // boom — complete explosion built from the other helpers (#905)
      // size 0.3–4 (small → nuclear); depth 0 open air → 1 underground; debris crackle 0–1.
      function boom({ size = 1, depth = 0, debris = 0.5,
                      delay = 0, out = ctx.destination } = {}) {
        const sz = Math.min(4, Math.max(0.3, size));
        const open = 1 - Math.min(1, Math.max(0, depth)) * 0.85;  // buried blasts lose highs
        const len = 0.7 + sz * 0.9;                                // bigger blasts last longer
        const low = 140 / Math.sqrt(sz);                           // larger blasts sit lower
        const bus = mixBus({ gain: 0.78, ratio: 6, out });

        if (open > 0.3) noiseLayer({ type: 'highpass', from: 2500, to: 1200, sweep: 0.08, peak: open, attack: 0.001, duration: 0.09, delay, out: bus });                           // crack
        noiseLayer({ type: 'bandpass', from: 1800 * open, to: 500 * open, sweep: 0.15, q: 0.8, peak: 0.9, attack: 0.001, duration: 0.22, delay: delay + 0.012, out: bus });        // gritty body
        toneLayer({ type: 'sine', from: low, to: 30, sweep: 0.3 + sz * 0.15, peak: 1.0, attack: 0.005, duration: len * 0.8, delay, out: bus });                                   // sub boom
        toneLayer({ type: 'triangle', from: low * 1.6, to: 50, sweep: 0.2, peak: 0.6, attack: 0.005, duration: 0.4, delay, out: bus });                                           // thump
        noiseLayer({ type: 'lowpass', from: 3000 * open, to: 120, sweep: len * 0.6, peak: 0.9, attack: 0.008, duration: len, delay, out: bus });                                  // fireball roar
        sustainLayer({ type: 'lowpass', freq: 200 / Math.sqrt(sz), peak: 0.5, rise: 0.05 + sz * 0.06, hold: len * 0.5, duration: len * 1.2, delay, out: bus });                  // rumble

        if (debris > 0) {
          const crackBuf = crackleBuffer({ duration: len, rate: 30, size: 0.5, freq: 2200 * open });
          noiseLayer({ buf: crackBuf, type: 'lowpass', from: 5000 * open, to: 1200 * open, peak: debris, attack: 0.1, duration: len, delay: delay + 0.15, out: bus });            // debris
        }
        if (sz >= 2) {                                                              // nukes get a second wave
          const wave = delay + 0.3 + sz * 0.15;
          toneLayer({ type: 'sine', from: low * 0.8, to: 26, sweep: 0.8, peak: 0.9, attack: 0.08, duration: len * 0.8, delay: wave, out: bus });
          noiseLayer({ type: 'lowpass', from: 900, to: 90, sweep: len * 0.6, peak: 0.9, attack: 0.25, duration: len, delay: wave, out: bus });
          sustainLayer({ type: 'lowpass', freq: 110, peak: 0.8, rise: 0.5, hold: len * 0.5, duration: len, delay: wave, out: bus });
        }
      }

      return { noiseLayer, toneLayer, sustainLayer, mixBus, crackleBuffer, flutterBuffer, scatter, ringLayer, wobbleLayer, boom };
    }

    (function initSoundLab() {
      const panel = document.getElementById('ltab-soundlab');
      if (!panel) return;

      // ── Lobby tab button (after Tinker Tools, before Proving Ground) ──────
      const tabBar = document.getElementById('lobby-tabs');
      const slTabBtn = document.createElement('button');
      slTabBtn.className = 'ts-tab';
      slTabBtn.dataset.lobbyTab = 'soundlab';
      slTabBtn.textContent = 'Sound Lab';
      const pgBtn = Array.from(tabBar.querySelectorAll('.ts-tab')).find(b => b.dataset.lobbyTab === 'proving-ground');
      if (pgBtn) tabBar.insertBefore(slTabBtn, pgBtn);
      else tabBar.appendChild(slTabBtn);
      slTabBtn.addEventListener('click', () => {
        if (G._activeLobbyTab === 'soundlab') return;
        if (G._activeLobbyTab === 'proving-ground' && G._provingGroundExit) G._provingGroundExit();
        G._activateLobbyTab('soundlab');
      });

      // ── Parse audio.js source into a Map<id, snippet> (#856) ──────────────
      // audio.js uses `case 'id': {` — brace on the same line as the last case.
      // Old regex expected { on its own line, so no snippets matched. Fixed here.
      let sfxSnippets = null;
      fetch('./audio.js')
        .then(r => r.text())
        .then(src => {
          sfxSnippets = buildSnippetMap(src);
          const sel = document.querySelector('.sound-lab-row-selected');
          if (sel) showSnippet(sel.dataset.sfxId);
        })
        .catch(() => { sfxSnippets = new Map(); });

      function buildSnippetMap(src) {
        const map = new Map();
        // Zero or more bare `case 'id':` fallthrough lines, then one `case 'id': {` line,
        // then the body up to the first top-level `break;\n}`.
        const re = /((?:[ \t]*case '[^']+':[ \t]*\n)*[ \t]*case '[^']+':[ \t]*\{[\s\S]*?break;\s*\n[ \t]*\})/g;
        let m;
        while ((m = re.exec(src)) !== null) {
          const block = m[1];
          const idRe = /case '([^']+)':/g;
          let im;
          while ((im = idRe.exec(block)) !== null) map.set(im[1], block.trimEnd());
        }
        return map;
      }

      // ── Sub-tab bar ────────────────────────────────────────────────────────
      const subTabs = document.createElement('div');
      subTabs.className = 'ts-tabs ts-underline sl-subtabs';
      const btnEffects = document.createElement('button');
      btnEffects.className = 'ts-tab ts-tab-active';
      btnEffects.dataset.slTab = 'effects';
      btnEffects.textContent = 'Game Effects';
      const btnProto = document.createElement('button');
      btnProto.className = 'ts-tab';
      btnProto.dataset.slTab = 'proto';
      btnProto.textContent = 'Prototyping';
      subTabs.appendChild(btnEffects);
      subTabs.appendChild(btnProto);
      panel.appendChild(subTabs);

      function switchSlTab(name) {
        btnEffects.classList.toggle('ts-tab-active', name === 'effects');
        btnProto.classList.toggle('ts-tab-active', name === 'proto');
        paneEffects.style.display = name === 'effects' ? '' : 'none';
        paneProto.style.display   = name === 'proto'   ? '' : 'none';
      }
      btnEffects.addEventListener('click', () => switchSlTab('effects'));
      btnProto.addEventListener('click',   () => switchSlTab('proto'));

      // ── Pane 1: Game Effects (#866 — dropdown + viewer + action bar) ──────
      const paneEffects = document.createElement('div');
      paneEffects.id = 'sl-pane-effects';
      panel.appendChild(paneEffects);

      // Dropdown selector above the viewer
      const effectsDropdown = document.createElement('select');
      effectsDropdown.id = 'sound-lab-effects-select';
      const placeholderOpt = document.createElement('option');
      placeholderOpt.value = '';
      placeholderOpt.textContent = '— Select a sound effect —';
      placeholderOpt.disabled = true;
      placeholderOpt.selected = true;
      effectsDropdown.appendChild(placeholderOpt);
      SFX_CATALOGUE.filter(s => !s.continuous).forEach(({ id, desc }) => {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = `${id} — ${desc}`;
        effectsDropdown.appendChild(opt);
      });
      paneEffects.appendChild(effectsDropdown);

      // Code viewer
      const viewer = document.createElement('div');
      viewer.id = 'sound-lab-viewer';
      const codeEl = document.createElement('pre');
      codeEl.id = 'sound-lab-code';
      codeEl.textContent = 'Select a sound effect to view its code.';
      viewer.appendChild(codeEl);
      paneEffects.appendChild(viewer);

      // Action bar below viewer: Play · Copy · → Prototyping
      const effectsBar = document.createElement('div');
      effectsBar.className = 'sound-lab-effects-bar';

      const playEffectBtn = document.createElement('button');
      playEffectBtn.id = 'sound-lab-play-effect-btn';
      playEffectBtn.type = 'button';
      playEffectBtn.textContent = '▶ Play';
      playEffectBtn.disabled = true;
      playEffectBtn.addEventListener('click', () => {
        const id = effectsDropdown.value;
        if (!id) return;
        if (id === 'shield-up') playSound(id, 'dev-preview');
        else playSound(id);
      });

      const copyCodeBtn = document.createElement('button');
      copyCodeBtn.id = 'sound-lab-copy-btn';
      copyCodeBtn.type = 'button';
      copyCodeBtn.textContent = 'Copy';
      copyCodeBtn.disabled = true;
      copyCodeBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(codeEl.textContent).catch(() => {});
      });

      const useInProtoBtn = document.createElement('button');
      useInProtoBtn.id = 'sound-lab-use-proto-btn';
      useInProtoBtn.type = 'button';
      useInProtoBtn.textContent = '→ Prototyping';
      useInProtoBtn.dataset.tooltip = 'Copy this snippet to the Prototyping tab so you can edit and run it';
      useInProtoBtn.disabled = true;
      useInProtoBtn.addEventListener('click', () => {
        if (textarea1.value.trim() && !confirm('Replace Area 1 content?')) return;
        textarea1.value = transformSnippetForProto(codeEl.textContent, effectsDropdown.value);
        switchSlTab('proto');
      });

      effectsBar.appendChild(playEffectBtn);
      effectsBar.appendChild(copyCodeBtn);
      effectsBar.appendChild(useInProtoBtn);
      paneEffects.appendChild(effectsBar);

      effectsDropdown.addEventListener('change', () => {
        const id = effectsDropdown.value;
        if (id) showSnippet(id);
      });

      // ── Transform a game-effect snippet for the Prototyping runner (#862, #868) ─
      // Strips the case wrapper, replaces ctx2→ctx and G.masterVolume→vol,
      // and prepends the gain node setup plus a `type` const so snippets that
      // branch on type (e.g. nuke-xl vs nuke-sm) work correctly in the runner.
      function transformSnippetForProto(snippet, id) {
        let body = snippet
          .replace(/[ \t]*case '[^']+':[ \t]*\{?\n/g, '')
          .replace(/[ \t]*break;\s*\n[ \t]*\}\s*$/, '');
        const lines = body.split('\n');
        const nonEmpty = lines.filter(l => l.trim().length > 0);
        const minIndent = nonEmpty.length
          ? Math.min(...nonEmpty.map(l => l.match(/^(\s*)/)[1].length))
          : 0;
        body = lines.map(l => l.slice(minIndent)).join('\n').trim();
        body = body.replace(/\bctx2\b/g, 'ctx').replace(/\bG\.masterVolume\b/g, 'vol');
        const typeLine = id ? `const type = '${id}';\n` : '';
        return `// gain node — mirrors playSound setup\nconst gain = ctx.createGain();\ngain.connect(ctx.destination);\n${typeLine}\n` + body;
      }

      function showSnippet(id) {
        if (sfxSnippets === null) { codeEl.textContent = 'Loading…'; return; }
        codeEl.textContent = sfxSnippets.get(id) ?? `// No snippet found for '${id}'.`;
        playEffectBtn.disabled = false;
        copyCodeBtn.disabled = false;
        useInProtoBtn.disabled = false;
      }

      // ── Pane 2: Prototyping — dual areas with layout toggle (#903) ──────────
      const paneProto = document.createElement('div');
      paneProto.id = 'sl-pane-proto';
      paneProto.style.display = 'none';
      panel.appendChild(paneProto);

      // ── Example snippets ──────────────────────────────────────────────────
      const SNIPPET_BOING = [
        '// Spring boing — compressed spring released, tone drops with fast wobble',
        'wobbleLayer({ type: \'triangle\', from: 240, to: 110, rate: 16, depth: 0.25, peak: 0.5, rise: 0.005, hold: 0.1, duration: 0.6 });',
      ].join('\n');

      const SNIPPET_SHRAPNEL = [
        '// Shrapnel — metal fragments pinging off surfaces with uneven timing',
        'scatter({ count: 8, every: 0.09, jitter: 0.8 }, (delay) => {',
        '  ringLayer({',
        '    freq: 300 + Math.random() * 900,      // each fragment hits at a different pitch',
        '    bend: 0.5 + Math.random() * 0.4,      // pitch falls as the ring decays',
        '    peak: 0.25 + Math.random() * 0.3,',
        '    duration: 0.15 + Math.random() * 0.5,',
        '    delay',
        '  });',
        '});',
      ].join('\n');

      // ── Layout toggle bar ─────────────────────────────────────────────────
      const layoutBar = document.createElement('div');
      layoutBar.className = 'sl-proto-layout-bar';
      const layoutLabel = document.createElement('span');
      layoutLabel.className = 'sl-proto-layout-label';
      layoutLabel.textContent = 'Layout:';
      const layoutSelect = document.createElement('select');
      layoutSelect.id = 'sl-proto-layout-select';
      [['stacked', 'Stacked'], ['side-by-side', 'Side by side']].forEach(([val, txt]) => {
        const opt = document.createElement('option');
        opt.value = val; opt.textContent = txt;
        layoutSelect.appendChild(opt);
      });
      layoutSelect.value = 'side-by-side'; // default
      layoutBar.appendChild(layoutLabel);
      layoutBar.appendChild(layoutSelect);

      // ── Dual textarea areas ───────────────────────────────────────────────
      const areasContainer = document.createElement('div');
      areasContainer.id = 'sl-proto-areas';
      areasContainer.style.flexDirection = 'row'; // default side-by-side
      paneProto.appendChild(areasContainer);

      function makeProtoArea(num, defaultSnippet) {
        const area = document.createElement('div');
        area.className = 'sl-proto-area';
        const lbl = document.createElement('div');
        lbl.className = 'sl-proto-area-label';
        lbl.textContent = `Area ${num}`;
        const ta = document.createElement('textarea');
        ta.className = 'sl-proto-textarea';
        ta.placeholder = '// ctx, vol, noiseLayer, toneLayer, sustainLayer, mixBus, crackleBuffer, flutterBuffer, scatter, ringLayer, wobbleLayer, boom in scope';
        ta.spellcheck = false;
        ta.value = defaultSnippet;
        area.appendChild(lbl);
        area.appendChild(ta);
        areasContainer.appendChild(area);
        return ta;
      }

      const textarea1 = makeProtoArea(1, SNIPPET_BOING);
      const textarea2 = makeProtoArea(2, SNIPPET_SHRAPNEL);

      layoutSelect.addEventListener('change', () => {
        areasContainer.style.flexDirection =
          layoutSelect.value === 'side-by-side' ? 'row' : 'column';
      });

      // ── Status strip above controls ───────────────────────────────────────
      const statusEl = document.createElement('div');
      statusEl.id = 'sound-lab-status';
      paneProto.appendChild(statusEl);

      // ── Runner helper ─────────────────────────────────────────────────────
      function runProto(ta) {
        const code = ta.value.trim();
        if (!code) return;
        try {
          const ctx = ensureAudio();
          const vol = G.masterVolume;
          const { noiseLayer, toneLayer, sustainLayer, mixBus, crackleBuffer, flutterBuffer, scatter, ringLayer, wobbleLayer, boom } = makeSoundTools(ctx, vol);
          // eslint-disable-next-line no-new-func
          new Function('ctx', 'vol', 'noiseLayer', 'toneLayer', 'sustainLayer', 'mixBus', 'crackleBuffer', 'flutterBuffer', 'scatter', 'ringLayer', 'wobbleLayer', 'boom', code)(ctx, vol, noiseLayer, toneLayer, sustainLayer, mixBus, crackleBuffer, flutterBuffer, scatter, ringLayer, wobbleLayer, boom);
          statusEl.textContent = '';
          statusEl.className = '';
        } catch (err) {
          statusEl.textContent = err.message;
          statusEl.className = 'sound-lab-error';
        }
      }

      // ── Controls bar — two aligned groups, one per area (#908) ───────────
      const controls = document.createElement('div');
      controls.className = 'sound-lab-proto-controls';

      function makeCtrlBtn(text, tooltip) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = text;
        if (tooltip) btn.dataset.tooltip = tooltip;
        return btn;
      }

      // Area 1 group — aligns with Area 1 textarea in side-by-side mode
      const ctrlGroup1 = document.createElement('div');
      ctrlGroup1.className = 'sl-proto-ctrl-group';
      const play1Btn  = makeCtrlBtn('▶ Play');
      const reset1Btn = makeCtrlBtn('Reset', 'Restore the spring boing example');
      const copy1Btn  = makeCtrlBtn('Copy');
      play1Btn.classList.add('sl-proto-play-btn');
      play1Btn.addEventListener('click', () => runProto(textarea1));
      reset1Btn.addEventListener('click', () => {
        if (textarea1.value === SNIPPET_BOING || !textarea1.value.trim() || confirm('Reset Area 1 to example?')) {
          textarea1.value = SNIPPET_BOING;
        }
      });
      copy1Btn.addEventListener('click', () => navigator.clipboard.writeText(textarea1.value).catch(() => {}));
      ctrlGroup1.appendChild(play1Btn);
      ctrlGroup1.appendChild(reset1Btn);
      ctrlGroup1.appendChild(copy1Btn);

      // Area 2 group — aligns with Area 2 textarea in side-by-side mode
      const ctrlGroup2 = document.createElement('div');
      ctrlGroup2.className = 'sl-proto-ctrl-group';
      const play2Btn  = makeCtrlBtn('▶ Play');
      const reset2Btn = makeCtrlBtn('Reset', 'Restore the shrapnel example');
      const copy2Btn  = makeCtrlBtn('Copy');
      play2Btn.classList.add('sl-proto-play-btn');
      play2Btn.addEventListener('click', () => runProto(textarea2));
      reset2Btn.addEventListener('click', () => {
        if (textarea2.value === SNIPPET_SHRAPNEL || !textarea2.value.trim() || confirm('Reset Area 2 to example?')) {
          textarea2.value = SNIPPET_SHRAPNEL;
        }
      });
      copy2Btn.addEventListener('click', () => navigator.clipboard.writeText(textarea2.value).catch(() => {}));
      ctrlGroup2.appendChild(play2Btn);
      ctrlGroup2.appendChild(reset2Btn);
      ctrlGroup2.appendChild(copy2Btn);
      ctrlGroup2.appendChild(layoutBar); // layout toggle right-aligned via margin-left:auto

      controls.appendChild(ctrlGroup1);
      controls.appendChild(ctrlGroup2);
      paneProto.appendChild(controls);

    })();

    // ── Dev drag-and-drop tank repositioning (#596) ─────────────────────────
    initDevDragDrop();

    // ── Tank Context Menu (#535) — right-click any tank in AIM state ─────────
    initDevContextMenu();

    // Default to Target Practice layout in dev mode
    playerDefs = devBuildTargetPractice();
    buildMenu();
  }

  // ── Dev drag-and-drop tank repositioning (#596) ──────────────────────────
  // In Dev Mode, left-click-and-drag any tank to reposition it.
  // Dropped above terrain → launchTank with normal fall damage (and parachute if equipped).
  // Dropped at or below terrain → snap to ground, no fall damage.
  //
  // Drag state lives on G.devDrag so renderer.js can access it via G (no circular import).

  // Pure helper: given a tank and terrain function, decide what to do on drop.
  // Returns 'launch' if dropped above terrain, 'snap' if at or below terrain.
  // Exported (see bottom of file) so unit tests can reach it without a DOM.
  function resolveDevDrop(tankY, groundY) {
    return tankY < groundY ? 'launch' : 'snap';
  }

  function initDevDragDrop() {
    // Convert a client-space mouse event to canvas-space coordinates.
    function toCanvasCoords(e) {
      const rect  = G.canvas.getBoundingClientRect();
      const mx    = (e.clientX - rect.left)  * (G.canvas.width  / rect.width);
      const my    = (e.clientY - rect.top)   * (G.canvas.height / rect.height);
      return { mx, my };
    }

    // Update the grab-cursor class based on whether the pointer is over a draggable tank.
    function updateHoverCursor(mx, my) {
      if (!G.devDrag) {
        const hit = findTankAt(mx, my, 30);
        const hovering = hit && !hit.tank.airborne;
        G.canvas.classList.toggle('dev-drag-hover', !!hovering);
      }
    }

    G.canvas.addEventListener('mousedown', e => {
      if (!G.devMode || e.button !== 0) return;
      if (G.devDrag) return; // already dragging

      const { mx, my } = toCanvasCoords(e);
      const result = findTankAt(mx, my, 30);
      if (!result) return;

      const { tank } = result;
      // Skip tanks that are mid-flight or mid-animation
      if (tank.airborne) return;

      G.devDrag = { tank, offsetX: mx - tank.x, offsetY: my - tank.y };
      G.canvas.classList.remove('dev-drag-hover');
      G.canvas.classList.add('dev-dragging');
      e.stopPropagation();  // prevent context-menu or click handler triggering
    });

    document.addEventListener('mousemove', e => {
      if (!G.devMode) return;

      const { mx, my } = toCanvasCoords(e);

      if (G.devDrag) {
        // Move the tank with the cursor, clamped to canvas bounds
        const tank = G.devDrag.tank;
        tank.x = Math.max(10, Math.min(G.canvas.width  - 10, mx - G.devDrag.offsetX));
        tank.y = Math.max(10, Math.min(G.canvas.height - 10, my - G.devDrag.offsetY));
        // The game loop already calls redraw() every frame during AIM state;
        // force a redraw for any state where the loop may not be running.
        if (G.state !== 'AIM' && G.state !== 'DROPPING' && G.state !== 'BOMBING') redraw();
      } else {
        updateHoverCursor(mx, my);
      }
    });

    document.addEventListener('mouseup', e => {
      if (!G.devMode || !G.devDrag || e.button !== 0) return;

      const tank    = G.devDrag.tank;
      const groundY = Terrain.groundAt(tank.x);

      if (resolveDevDrop(tank.y, groundY) === 'launch') {
        // Dropped above terrain: apply normal fall physics (parachute + fall damage)
        launchTank(tank, 0, { damageImmune: false });
      } else {
        // Dropped at or below terrain: snap to ground, no fall damage
        tank.y = groundY;
      }

      G.devDrag = null;
      G.canvas.classList.remove('dev-dragging');
      redraw();
    });
  }

  // ── Tank Context Menu (#535) ─────────────────────────────────────────────
  // Floating context menu shown on right-click of a tank in dev mode.
  // Actions: Aim Here (aim active tank at clicked tank), Toss, and Big Toss (launch tank).
  function initDevContextMenu() {
    const menu = document.createElement('div');
    menu.className = 'dev-ctx-menu';
    menu.id = 'dev-ctx-menu';
    menu.style.display = 'none';
    menu.innerHTML = `
      <button id="dev-ctx-aim-here">Aim Here</button>
      <button id="dev-ctx-toss">Toss</button>
      <button id="dev-ctx-big-toss">Big Toss</button>
      <button id="dev-ctx-repair-tank">Repair Tank</button>
      <button id="dev-ctx-repair-team">Repair Team</button>
      <div class="dev-ctx-health">
        <label for="dev-ctx-health-slider">Health</label>
        <input type="range" id="dev-ctx-health-slider" min="1" max="100" value="100">
        <span class="dev-ctx-health-val" id="dev-ctx-health-val">100</span>
      </div>
    `;
    document.body.appendChild(menu);

    let _targetResult = null;  // { player, tank, rosterIdx } of right-clicked tank

    function hideMenu() {
      menu.style.display = 'none';
      _targetResult = null;
    }

    // Show menu at cursor position when right-clicking a tank in AIM state
    G.canvas.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (G.state !== 'AIM') { hideMenu(); return; }

      const rect = G.canvas.getBoundingClientRect();
      const mx = (e.clientX - rect.left) * (G.canvas.width / rect.width);
      const my = (e.clientY - rect.top) * (G.canvas.height / rect.height);

      const result = findTankAt(mx, my, 30);
      if (!result) { hideMenu(); return; }

      _targetResult = result;

      // Update Aim Here label to show the active tank name (#634)
      const _ap = G.players[G.activeIdx];
      const _at = _ap?.tankRoster[_ap?.activeTankIdx];
      const _aimLabel = _at?.name
        ? `Have [${_at.name}] target this tank`
        : 'Have [Tank] target this tank';
      document.getElementById('dev-ctx-aim-here').textContent = _aimLabel;

      // Initialise health slider to the right-clicked tank's current HP (#844).
      const sliderEl = document.getElementById('dev-ctx-health-slider');
      const valEl    = document.getElementById('dev-ctx-health-val');
      const currentHp = Math.max(1, Math.min(100, Math.round(result.tank.hp)));
      sliderEl.value      = currentHp;
      valEl.textContent   = currentHp;

      // Position menu at cursor — keep it inside the viewport
      const menuW = 200, menuH = 188;
      let left = e.clientX + 4;
      let top  = e.clientY + 4;
      if (left + menuW > window.innerWidth)  left = e.clientX - menuW - 4;
      if (top  + menuH > window.innerHeight) top  = e.clientY - menuH - 4;
      menu.style.left    = left + 'px';
      menu.style.top     = top  + 'px';
      menu.style.display = 'block';
    });

    // Dismiss on click outside
    document.addEventListener('mousedown', e => {
      if (!menu.contains(e.target)) hideMenu();
    });

    // Dismiss on ESC
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && menu.style.display !== 'none') {
        e.stopPropagation();
        hideMenu();
      }
    }, true);  // capture phase so it fires before the game's own ESC handler

    // ── Aim Here (#545) ───────────────────────────────────────────────────
    // Dev override: aim the active tank at the right-clicked tank.
    // Works for any player (human or AI) — aiType guard removed so the dev
    // can override AI aim during their turn.
    document.getElementById('dev-ctx-aim-here').addEventListener('click', () => {
      if (!_targetResult) { hideMenu(); return; }  // #626: guard before hideMenu clears _targetResult
      const targetResult = _targetResult;
      hideMenu();

      const targetTank = targetResult.tank;
      const activePlayer = G.players[G.activeIdx];
      if (!activePlayer) return;

      const shooter = activePlayer.tankRoster[activePlayer.activeTankIdx];
      if (!shooter || !shooter.alive) return;

      // Scan angle × power grid for best firing solution via Physics.findAimSolution.
      // bestAngle/bestPower always have sensible defaults so the closest-found
      // fallback always applies — we never exit without setting a value (#545).
      const { bestAngle, bestPower, bestDist } = Physics.findAimSolution({
        shooterX: shooter.x, shooterY: shooter.y,
        targetX: targetTank.x, targetY: targetTank.y,
        wind:        G.wind,
        gravity:     G.gravity,
        canvasWidth:  G.canvas.width,
        canvasHeight: G.canvas.height,
        groundAt:    Terrain.groundAt, shotWrap: G.shotWrap,
        options: Weapons.get(document.getElementById('weapon-select').value),
      });

      // Apply solution — write to G.aimInternal (runtime angle) and the active
      // tank's stored angle/power, then refresh all HUD readouts (#545).
      // updatePowerCap must run first so the slider max is correct before we
      // set the value; otherwise a capped max could silently override bestPower.
      // #620: bestAngle is already in G.aimInternal coords (0=right, 90=up, 180=left) —
      // same convention as Physics.simulate; no conversion needed.
      G.aimInternal = bestAngle;
      shooter.angle  = bestAngle;
      updatePowerCap(activePlayer);
      const powerEl  = document.getElementById('power');
      if (powerEl) {
        powerEl.value = bestPower;
        const effectivePower = parseInt(powerEl.value, 10);  // browser clamps to slider max
        shooter.power = effectivePower;
        document.getElementById('power-value').textContent = effectivePower;
      }
      updateAimDisplay();
      redraw();

      // Show brief toast if no close solution found
      const TOLERANCE_PX = 50;
      if (bestDist > TOLERANCE_PX) {
        const dist = Math.round(bestDist);
        G.floatingMessages.push({
          text: `Best solution: Δ${dist}px`,
          x: G.canvas.width / 2, y: 80,
          age: 0, maxAge: 150, colour: '#c9a227',
        });
      }
    });

    // ── Toss ──────────────────────────────────────────────────────────────
    document.getElementById('dev-ctx-toss').addEventListener('click', () => {
      if (!_targetResult) { hideMenu(); return; }
      const result = _targetResult;
      hideMenu();

      const tank = result.tank;
      if (!tank || !tank.alive || tank.hp <= 0) return;

      // Pixel-space toss simulation (matches animateTankToss in animations.js).
      // damageImmune: true — no fall damage for dev toss.
      const PX_PER_M = G.canvas.width / 1000;
      const heightM  = 10 + Math.random() * 65;
      const tiltDeg  = (Math.random() - 0.5) * 30;    // ±15° from vertical
      const tiltRad  = tiltDeg * Math.PI / 180;
      const GR_RATE  = G.gravity / 9.8 * 0.25;        // gravity per frame in px
      const WIND_DRIFT = G.wind * 0.07;                // wind drift per frame in px
      const initVyPx = -Math.sqrt(2 * GR_RATE * heightM * PX_PER_M);
      const initVxPx = initVyPx * Math.tan(tiltRad) + WIND_DRIFT * 2;

      let vx = initVxPx;
      let vy = initVyPx;

      // Fix #543: snap tank to ground baseline before launch so the
      // initial y is a reliable reference for the landing check.
      const baseGroundY = Terrain.groundAt(tank.x);
      tank.y = baseGroundY;

      // Guard: if upward velocity is so small that the first tick would
      // immediately satisfy the landing condition, skip the toss entirely
      // and play no sound (#543).
      if (tank.y + vy + GR_RATE >= baseGroundY) {
        redraw();
        return;
      }

      playSound('tank-toss');

      function step() {
        vx += WIND_DRIFT * 0.1;
        vy += GR_RATE;
        tank.x += vx;
        tank.y += vy;

        tank.x = Math.max(10, Math.min(G.canvas.width - 10, tank.x));

        const groundY = Terrain.groundAt(tank.x);
        if (tank.y >= groundY) {
          // Fix #543: snap to ground on landing to prevent floating.
          tank.y = groundY;
          // damageImmune: no fall damage applied for dev toss (#535)
          redraw();
        } else {
          redraw();
          requestAnimationFrame(step);
        }
      }

      requestAnimationFrame(step);
    });

    // ── Big Toss ──────────────────────────────────────────────────────────
    document.getElementById('dev-ctx-big-toss').addEventListener('click', () => {
      if (!_targetResult) { hideMenu(); return; }
      const result = _targetResult;
      hideMenu();

      const tank = result.tank;
      if (!tank || !tank.alive || tank.hp <= 0) return;

      // Pixel-space toss simulation — Big Toss launches 150–350 px upward.
      // damageImmune: true — no fall damage for dev toss.
      const PX_PER_M = G.canvas.width / 1000;
      const heightM  = 150 + Math.random() * 200;
      const tiltDeg  = (Math.random() - 0.5) * 30;    // ±15° from vertical
      const tiltRad  = tiltDeg * Math.PI / 180;
      const GR_RATE  = G.gravity / 9.8 * 0.25;        // gravity per frame in px
      const WIND_DRIFT = G.wind * 0.07;                // wind drift per frame in px
      const initVyPx = -Math.sqrt(2 * GR_RATE * heightM * PX_PER_M);
      const initVxPx = initVyPx * Math.tan(tiltRad) + WIND_DRIFT * 2;

      let vx = initVxPx;
      let vy = initVyPx;

      // Snap tank to ground baseline before launch.
      const baseGroundY = Terrain.groundAt(tank.x);
      tank.y = baseGroundY;

      if (tank.y + vy + GR_RATE >= baseGroundY) {
        redraw();
        return;
      }

      playSound('tank-toss');

      function step() {
        vx += WIND_DRIFT * 0.1;
        vy += GR_RATE;
        tank.x += vx;
        tank.y += vy;

        tank.x = Math.max(10, Math.min(G.canvas.width - 10, tank.x));

        const groundY = Terrain.groundAt(tank.x);
        if (tank.y >= groundY) {
          tank.y = groundY;
          // damageImmune: no fall damage applied for dev big toss (#535)
          redraw();
        } else {
          redraw();
          requestAnimationFrame(step);
        }
      }

      requestAnimationFrame(step);
    });

    // ── Repair Tank (#896) ────────────────────────────────────────────────
    // Restore the right-clicked tank to full health and mark it alive.
    document.getElementById('dev-ctx-repair-tank').addEventListener('click', () => {
      if (!_targetResult) { hideMenu(); return; }
      const tank = _targetResult.tank;
      tank.hp = 100;
      if (!tank.alive) tank.alive = true;
      hideMenu();
      redraw();
    });

    // ── Repair Team (#896) ────────────────────────────────────────────────
    // Restore all tanks on the right-clicked tank's team to full health.
    document.getElementById('dev-ctx-repair-team').addEventListener('click', () => {
      if (!_targetResult) { hideMenu(); return; }
      _targetResult.player.tankRoster.forEach(tank => {
        tank.hp = 100;
        if (!tank.alive) tank.alive = true;
      });
      hideMenu();
      redraw();
    });

    // ── Health slider (#844) ───────────────────────────────────────────────
    // Live-update the right-clicked tank's HP as the slider moves.
    document.getElementById('dev-ctx-health-slider').addEventListener('input', () => {
      if (!_targetResult) return;
      const newHp = parseInt(document.getElementById('dev-ctx-health-slider').value, 10);
      document.getElementById('dev-ctx-health-val').textContent = newHp;
      _targetResult.tank.hp = newHp;
      // If the tank was dead (hp <= 0) and we restore HP, mark it alive again.
      if (newHp > 0 && !_targetResult.tank.alive) {
        _targetResult.tank.alive = true;
      }
      redraw();
    });
  }

  // ── Review Images — single tabbed dialog (#388) ──────────────────────────
  // Replaces the four separate review panels (tanks/balloons/planes/aliens).
  function openReviewImages(initialTab) {
    const PREVIEW_SCALES = [
      { label: '0.75×', s: 0.75 },
      { label: '1×',    s: 1.0  },
      { label: '1.5×',  s: 1.5  },
      { label: '2×',    s: 2.0  },
    ];
    const SPRITE_LABEL_CSS = 'color:#aaa;font-size:12px;margin-bottom:10px;text-transform:uppercase;letter-spacing:.06em;';

    // Build panel once
    let panel = document.getElementById('dev-review-images');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'dev-review-images';
      panel.className = 'dev-dialog hidden';
      panel.innerHTML = `
        <div class="dev-dialog-header">
          <span class="dev-dialog-title">Review Images</span>
          <div class="dev-review-tabs">
            <button class="dev-review-tab active" data-tab="tanks">Tanks</button>
            <button class="dev-review-tab" data-tab="balloons">Balloons</button>
            <button class="dev-review-tab" data-tab="planes">Planes</button>
            <button class="dev-review-tab" data-tab="aliens">Aliens</button>
          </div>
        </div>
        <div class="dev-dialog-content" id="dev-review-images-content"></div>
        <div class="dev-dialog-footer">
          <button class="dev-menu-btn" id="dev-review-images-close" style="width:auto;margin:0;">Done</button>
        </div>
      `;
      document.body.appendChild(panel);

      document.getElementById('dev-review-images-close').addEventListener('click', () => {
        const backdrop = document.getElementById('dev-modal-backdrop');
        panel.classList.add('hidden');
        if (backdrop) backdrop.classList.add('hidden');
      });

      panel.querySelectorAll('.dev-review-tab').forEach(tab => {
        tab.addEventListener('click', () => _switchReviewTab(tab.dataset.tab));
      });
    }

    _switchReviewTab(initialTab || 'tanks');
    const backdrop = document.getElementById('dev-modal-backdrop');
    if (backdrop) backdrop.classList.remove('hidden');
    panel.classList.remove('hidden');
  }

  function _switchReviewTab(tab) {
    const panel = document.getElementById('dev-review-images');
    if (!panel) return;

    // Update active tab button
    panel.querySelectorAll('.dev-review-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });

    const content = document.getElementById('dev-review-images-content');
    content.innerHTML = '';

    const PREVIEW_SCALES = [
      { label: '0.75×', s: 0.75 },
      { label: '1×',    s: 1.0  },
      { label: '1.5×',  s: 1.5  },
      { label: '2×',    s: 2.0  },
    ];
    const LABEL_CSS = 'color:#aaa;font-size:12px;margin-bottom:10px;text-transform:uppercase;letter-spacing:.06em;';

    function _spriteRow(cvsMaker, titleText, extraEl) {
      const section = document.createElement('div');
      section.style.marginBottom = '0';
      const title = document.createElement('div');
      title.style.cssText = LABEL_CSS;
      title.textContent = titleText;
      section.appendChild(title);
      if (extraEl) section.appendChild(extraEl);
      const row = document.createElement('div');
      row.className = 'dev-review-sprite-row';
      PREVIEW_SCALES.forEach(({ label, s }) => {
        const cell = document.createElement('div');
        cell.style.textAlign = 'center';
        const cvs = document.createElement('canvas');
        cvs.style.cssText = 'display:block;border:1px solid #333;background:#1a1a2a;';
        cvsMaker(cvs, s);
        const lbl = document.createElement('div');
        lbl.className = 'dev-review-sprite-label';
        lbl.textContent = `${label} · ${cvs.width}×${cvs.height}px`;
        cell.appendChild(cvs);
        cell.appendChild(lbl);
        row.appendChild(cell);
      });
      section.appendChild(row);
      content.appendChild(section);
      // Separator between sprite entries (#519)
      const sep = document.createElement('hr');
      sep.style.cssText = 'border: none; border-top: 1px solid rgba(255,255,255,0.12); margin: 0 0 24px 0;';
      content.appendChild(sep);
    }

    if (tab === 'tanks') {
      const COLOUR = '#c84040', ANGLE = 70;
      Object.entries(TANK_SPRITES).forEach(([id, sp]) => {
        // Build a card with canvases on the left and metadata text on the right
        const section = document.createElement('div');
        section.style.cssText = 'display:flex;align-items:flex-start;gap:24px;margin-bottom:0;';

        // Canvases column
        const canvasCol = document.createElement('div');
        canvasCol.style.cssText = 'flex-shrink:0;';
        const row = document.createElement('div');
        row.className = 'dev-review-sprite-row';
        PREVIEW_SCALES.forEach(({ label, s }) => {
          const cell = document.createElement('div');
          cell.style.textAlign = 'center';
          const cvs = document.createElement('canvas');
          cvs.style.cssText = 'display:block;border:1px solid #333;background:#1a1a2a;';
          renderTankSpriteToCanvas(cvs, id, COLOUR, ANGLE, s);
          const lbl = document.createElement('div');
          lbl.className = 'dev-review-sprite-label';
          lbl.textContent = `${label} · ${cvs.width}×${cvs.height}px`;
          cell.appendChild(cvs);
          cell.appendChild(lbl);
          row.appendChild(cell);
        });
        canvasCol.appendChild(row);
        section.appendChild(canvasCol);

        // Metadata column
        const metaCol = document.createElement('div');
        metaCol.style.cssText = 'flex:1;min-width:0;padding-top:4px;';

        const nameEl = document.createElement('div');
        nameEl.className = 'dev-review-sprite-name';
        nameEl.textContent = sp.name || id;
        metaCol.appendChild(nameEl);

        const metaEl = document.createElement('div');
        metaEl.className = 'dev-review-sprite-meta';
        const metaParts = [];
        if (sp.era)      metaParts.push(sp.era);
        if (sp.category) metaParts.push(sp.category);
        metaParts.push(`key: ${id}`);
        metaEl.textContent = metaParts.join(' · ');
        metaCol.appendChild(metaEl);

        if (sp.description) {
          const descEl = document.createElement('div');
          descEl.className = 'dev-review-sprite-desc';
          descEl.textContent = sp.description;
          metaCol.appendChild(descEl);
        }

        section.appendChild(metaCol);
        content.appendChild(section);
        // Separator between sprite entries (#519)
        const sep = document.createElement('hr');
        sep.style.cssText = 'border: none; border-top: 1px solid rgba(255,255,255,0.12); margin: 0 0 24px 0;';
        content.appendChild(sep);
      });
    } else if (tab === 'balloons') {
      Object.entries(BALLOON_SPRITES).forEach(([id, sp]) => {
        _spriteRow(
          (cvs, s) => renderBalloonSpriteToCanvas(cvs, id, s),
          `${id}  —  ${sp.name}  (${sp.w}×${sp.h}px, ${sp.ropeAnchors.length} rope anchors)`
        );
      });
    } else if (tab === 'planes') {
      Object.entries(AIRPLANE_SPRITES).forEach(([id, sp]) => {
        const attrs = [];
        if (sp.isJet)        attrs.push('jet');
        if (sp.propellerAt)  attrs.push(`prop at (${sp.propellerAt.x},${sp.propellerAt.y})`);
        if (sp.bannerAt)     attrs.push(`banner at (${sp.bannerAt.x},${sp.bannerAt.y})`);
        // Speed range line (#528)
        let speedEl = null;
        if (sp.speedMin != null && sp.speedMax != null) {
          speedEl = document.createElement('div');
          speedEl.style.cssText = 'font-size:0.85em;color:rgba(255,255,255,0.55);margin-top:2px;';
          speedEl.textContent = `Speed: ${sp.speedMin} – ${sp.speedMax} px/frame`;
        }
        _spriteRow(
          (cvs, s) => renderPlaneSpriteToCanvas(cvs, id, s, 1),
          `${id}  —  ${sp.name}  (${sp.w}×${sp.h}px${attrs.length ? '  |  ' + attrs.join('  ·  ') : ''})`,
          speedEl
        );
      });
    } else if (tab === 'aliens') {
      Object.entries(ALIEN_SPRITES).forEach(([id, sp]) => {
        // Speed range line (#528)
        let speedEl = null;
        if (sp.speedMin != null && sp.speedMax != null) {
          speedEl = document.createElement('div');
          speedEl.style.cssText = 'font-size:0.85em;color:rgba(255,255,255,0.55);margin-top:2px;';
          speedEl.textContent = `Speed: ${sp.speedMin} – ${sp.speedMax} px/frame`;
        }
        _spriteRow(
          (cvs, s) => renderAlienSpriteToCanvas(cvs, id, s),
          `${id}  —  ${sp.name}  (${sp.w}×${sp.h}px, beam at (${sp.beamAt.x},${sp.beamAt.y}))`,
          speedEl
        );
      });
    }
  }

  // ── Wind simulation ───────────────────────────────────────────────────────
  const KMH_TO_PHYS = 70 / 100;  // 100 km/h → 70 physics units (max gale)

  // Power-curve exponent for wind speed bias (#208).
  // Values > 1 pull the distribution toward the low end; 1.0 = uniform.
  const WIND_BIAS_EXPONENT = 1.8;

  function randomInitialWind() {
    const minP = G.windMinKmh * KMH_TO_PHYS;
    const maxP = G.windMaxKmh * KMH_TO_PHYS;
    if (maxP === 0) return 0;
    const biased = Math.pow(Math.random(), WIND_BIAS_EXPONENT);
    const mag    = minP + biased * (maxP - minP);
    return (Math.random() < 0.5 ? 1 : -1) * mag;
  }

  // Called after each shot resolves. Applies a small bounded random walk so
  // wind drifts gradually — direction changes are possible but never abrupt.
  function evolveWind() {
    const maxP     = G.windMaxKmh * KMH_TO_PHYS;
    const minP     = G.windMinKmh * KMH_TO_PHYS;
    if (maxP === 0) return;
    const maxDelta = maxP * 0.2;  // at most 20 % of max range per shot
    G.wind += (Math.random() * 2 - 1) * maxDelta;
    // Clamp to configured magnitude ceiling
    G.wind = Math.max(-maxP, Math.min(maxP, G.wind));
    // Enforce minimum magnitude if set
    if (minP > 0 && Math.abs(G.wind) < minP) {
      G.wind = G.wind >= 0 ? minP : -minP;
    }
  }

  // ── Wind display ──────────────────────────────────────────────────────────
  function updateWindDisplay() {
    const kmh     = Math.round(Physics.windKmh(G.wind));
    const arrowEl = document.getElementById('wind-arrow');
    const kmhEl   = document.getElementById('wind-kmh');

    const desc = kmh === 0 ? 'calm'
               : kmh <= 20 ? 'breezy'
               : kmh <= 40 ? 'windy'
               : kmh <= 60 ? 'high'
               : kmh <= 80 ? 'gale'
               : 'hurricane';

    if (kmh < 2) {
      arrowEl.textContent = '';
    } else {
      arrowEl.textContent = G.wind > 0 ? '▶' : '◀';
    }
    kmhEl.innerHTML = `<span class="wind-speed-line"><span class="wind-speed">${kmh}</span><span class="wind-unit"> km/h</span></span><span class="wind-desc">${desc.charAt(0).toUpperCase() + desc.slice(1)}</span>`; // #438: descriptor below speed; #452: sentence case; #484: speed in own span
  }

  // ── Game loop (drives particle animation during AIM / DROPPING) ─────────
  // Fixed-timestep accumulator (#780): physics always steps at 1/60 s regardless
  // of display refresh rate, so a 144 Hz monitor does not run physics 2.4× faster.
  const FIXED_STEP = 1 / 60;
  let _loopAccumulator = 0;
  let _loopLastTime    = 0;
  function startGameLoop() {
    if (G.gameLoopId) return;
    _loopLastTime    = performance.now();
    _loopAccumulator = 0;
    const fps = G.devMode && document.getElementById('fps-overlay');
    let frames = 0, since = _loopLastTime;
    (function loop(now) {
      const rawDt = Math.min((now - _loopLastTime) / 1000, 0.1); // cap at 100 ms
      _loopLastTime = now;
      _loopAccumulator += rawDt;

      // Measure display frames against real elapsed time, including slow frames.
      if (fps && now > since) {
        frames++;
        if (now - since >= 1000) {
          const field = G.canvas.getBoundingClientRect();
          const bar = document.getElementById('top-bar').getBoundingClientRect();
          fps.style.top = (Math.max(field.top, bar.bottom) + 8) + 'px';
          fps.style.right = (window.innerWidth - field.right + 12) + 'px';
          fps.textContent = Math.round(frames * 1000 / (now - since)) + ' fps';
          fps.style.display = '';
          since = now;
          frames = 0;
        }
      }

      // Physics step: run at fixed 1/60 s intervals, consuming the accumulator.
      // Visual-only updates (redraw, drawWindsock) run once per frame below.
      while (_loopAccumulator >= FIXED_STEP) {
        _loopAccumulator -= FIXED_STEP;

        updateParticles();
        updateClouds();
        updateBalloons();
        updateDropCrates();
        updateDestroyedHulls();
        updateSupplyCrates();
        updateLootBoxes();
        // Process ordnance hits queued by entities.js (#343, extended #369)
        if (G.pendingOrdnanceHits && G.pendingOrdnanceHits.length) {
          const hits = G.pendingOrdnanceHits.splice(0);
          for (const hit of hits) {
            const weaponId = hit.weaponId || 'baby-missile';
            const ordnanceWeapon = Weapons.get(weaponId) || Weapons.get('baby-missile');
            if (ordnanceWeapon) {
              const PX_PER_M = G.canvas.width / 1000;
              const radiusPx = ordnanceWeapon.radius * PX_PER_M;
              applySplashDamage(hit.x, hit.y, ordnanceWeapon, null);
              Terrain.carve(hit.x, hit.y, radiusPx);
              // #613: launch floating tanks via airborne physics; snap only settled tanks.
              snapTanksToTerrainExcludingFallers();
              playSound('explosion');
            }
          }
        }
        // Check if alien laser killed the last remaining enemy — #239
        if (G.needsVictoryCheck) {
          G.needsVictoryCheck = false;
          const living = G.players.filter(p => p.alive);
          if (living.length <= 1 && G.state === 'AIM') {
            endRound(living[0] || null);
          }
        }
        updateAirborneTanks(); // #533: tick airborne tanks every frame
        resolveCollisions();   // #619: push overlapping tanks apart during AIM state
        if (G.state === 'DROPPING') {
          updateDroppers();
        }
      }

      // Shot effects own FIRE rendering until they hand off to checkFallDamage.
      // Keep drawing while the turn waits for unsupported tanks to land.
      const waitingForLanding = G.state === 'FIRE' && G.postExplosionFallCount > 0;
      if (waitingForLanding || G.state === 'DROPPING' || G.state === 'AIM' || G.state === 'BOMBING') {
        redraw();
      }
      drawWindsock();
      G.gameLoopId = requestAnimationFrame(loop);
    })(performance.now());
  }

  function stopGameLoop() {
    if (G.gameLoopId) { cancelAnimationFrame(G.gameLoopId); G.gameLoopId = null; }
    if (G.devMode) {
      document.getElementById('fps-overlay').style.display = 'none';
      document.getElementById('dev-menu').classList.add('hidden');
    }
  }

  // ── Options modal ────────────────────────────────────────────────────────
  function openOptionsModal() {
    if (G.state === 'MENU' || G.state === 'FIRE') return;
    document.getElementById('options-modal').classList.remove('hidden');
    pauseGame();
  }

  function closeOptionsModal() {
    hideOptionsConfirm();
    document.getElementById('options-modal').classList.add('hidden');
    resumeGame();
  }

  // ── Options confirm overlay (#552) ───────────────────────────────────────
  // Callback stored here while confirm is visible.
  let _optionsConfirmCallback = null;

  function showOptionsConfirm(message, confirmLabel, onConfirm) {
    _optionsConfirmCallback = onConfirm;
    document.getElementById('options-confirm-msg').textContent = message;
    document.getElementById('options-confirm-action').textContent = confirmLabel;
    document.getElementById('options-confirm').classList.remove('hidden');
  }

  function hideOptionsConfirm() {
    _optionsConfirmCallback = null;
    document.getElementById('options-confirm').classList.add('hidden');
  }

  // ── Pause / resume (called by dialog open/close hooks) ───────────────────
  // Clouds, balloons, and particles short-circuit when G.paused is true.
  // The render loop keeps running so the frozen world stays visible behind overlays.
  function pauseGame() {
    G.paused = true;
    // Stop continuous plane motor sounds while paused
    if (G.balloons) G.balloons.forEach(b => {
      if (b.type === 'plane' && b._motorNodes) {
        try { b._motorNodes.engine.stop(); b._motorNodes.noise.stop(); b._motorNodes.lfo.stop(); } catch (_) {}
        b._motorNodes = null;   // null so planeMotorStart restarts on resume
      }
    });
  }
  function resumeGame() { G.paused = false; }  // plane motor auto-restarts next update frame

  // ── Aim helpers ───────────────────────────────────────────────────────────
  // Bidirectional slider: value 1 (hard left) = firing left, value 90 = straight up,
  // value 179 (hard right) = firing right.  Formula: aimInternal = 180 − sliderValue.
  function updateAimDisplay() {
    const disp = G.aimInternal <= 90 ? G.aimInternal : 180 - G.aimInternal;
    // Derive direction from angle position — no separate state required
    G.aimDir = G.aimInternal <= 90 ? 'R' : 'L';
    document.getElementById('angle-readout').textContent = disp + '°';
    document.getElementById('angle').value = 180 - G.aimInternal;  // map to slider position
    document.getElementById('angle-dir-l').classList.toggle('active', G.aimDir === 'L');
    document.getElementById('angle-dir-r').classList.toggle('active', G.aimDir === 'R');
    drawAngleArc();
    redraw();
  }

  function drawAngleArc() {
    const arcCanvas = document.getElementById('angle-arc');
    if (!arcCanvas) return;
    const ac = arcCanvas.getContext('2d');
    const W = arcCanvas.width, H = arcCanvas.height;
    ac.clearRect(0, 0, W, H);

    const cx = W / 2;
    const cy = H - 2;        // origin at bottom centre
    const R  = H - 4;        // radius fills the height

    const player = G.players[G.activeIdx];
    const colour = player ? player.colour : '#4a9eff';

    // Dark grey background fill for the hemisphere (#485)
    ac.beginPath();
    ac.moveTo(cx, cy);
    ac.arc(cx, cy, R, Math.PI, 0, false);
    ac.closePath();
    ac.fillStyle = 'rgba(35,35,35,0.85)';
    ac.fill();

    // Background arc (full hemisphere)
    ac.beginPath();
    ac.arc(cx, cy, R, Math.PI, 0, false);  // 180°→0° (left→right)
    ac.strokeStyle = 'rgba(255,255,255,0.15)';
    ac.lineWidth = 2;
    ac.stroke();

    // Tick marks every 30°
    for (let deg = 0; deg <= 180; deg += 30) {
      const rad  = deg * Math.PI / 180;
      const tx   = cx + Math.cos(rad) * R;
      const ty   = cy - Math.sin(rad) * R;
      const tx2  = cx + Math.cos(rad) * (R - (deg % 90 === 0 ? 7 : 4));
      const ty2  = cy - Math.sin(rad) * (R - (deg % 90 === 0 ? 7 : 4));
      ac.beginPath();
      ac.moveTo(tx, ty);
      ac.lineTo(tx2, ty2);
      ac.strokeStyle = deg % 90 === 0 ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.25)';
      ac.lineWidth = deg % 90 === 0 ? 1.5 : 1;
      ac.stroke();
    }

    // Current angle pointer
    const aimRad = G.aimInternal * Math.PI / 180;
    const px = cx + Math.cos(aimRad) * R;
    const py = cy - Math.sin(aimRad) * R;
    // Line from origin
    ac.beginPath();
    ac.moveTo(cx, cy);
    ac.lineTo(px, py);
    ac.strokeStyle = colour;
    ac.lineWidth = 3;
    ac.stroke();
    // Dot at tip
    ac.beginPath();
    ac.arc(px, py, 3, 0, Math.PI * 2);
    ac.fillStyle = colour;
    ac.fill();
  }

  function flipAimDir() {
    if (G.state !== 'AIM') return;
    // Mirror across vertical axis; at exactly 90° nudge left so flip is visible
    G.aimInternal = G.aimInternal === 90 ? 91 : 180 - G.aimInternal;
    updateAimDisplay();
  }

  // ── Key-hold acceleration (#309) ─────────────────────────────────────────
  // Tracks held arrow keys and applies 1×/2×/3× speed ramp.
  const _heldKeys = {};
  function _startHold(key, applyFn) {
    if (_heldKeys[key]) return; // already tracking this key
    applyFn(); // immediate first step
    const start = Date.now();
    _heldKeys[key] = setInterval(() => {
      const heldMs = Date.now() - start;
      const steps = heldMs < 500 ? 1 : heldMs < 1000 ? 2 : 3;
      for (let i = 0; i < steps; i++) applyFn();
    }, 50);
  }
  function _stopHold(key) {
    if (_heldKeys[key]) { clearInterval(_heldKeys[key]); delete _heldKeys[key]; }
  }

  function onAngleSlider(e) {
    // Slider position → aimInternal: centre (90) = straight up
    G.aimInternal = Math.max(0, Math.min(180, 180 - parseInt(e.target.value, 10)));
    updateAimDisplay();
  }

  function onKeyDown(e) {
    if (e.key !== 'Escape' && e.target?.closest?.('#dev-weapon-panel, .tune-back')) return;
    if (e.key === 'Shift') {
      G.shiftHeld        = true;
      G.shiftReleaseTime = null;
      document.getElementById('hud').classList.add('shift-active');
      // SHIFT recall: show this team's last tracer trail during AIM (#608)
      if (G.state === 'AIM') {
        const player = G.players[G.activeIdx];
        if (player && !player.aiType && player.lastTracerTrail) {
          // Remove any existing trail for this player (by colour) — only 1 per team visible
          const trailColour = player.lastTracerTrail.colour;
          G.tracerTrails = (G.tracerTrails || []).filter(t => t.colour !== trailColour);
          G.tracerTrails.push({
            pts: player.lastTracerTrail.pts.slice(),
            colour: trailColour,
            startTime: Date.now(),
          });
        }
      }
      return;
    }

    // ── ESC: close topmost open overlay (#286, #505) ─────────────────────
    // Handled before state guard so it works in any game state.
    // Checks innermost/topmost dialogs first so nested modals close correctly.
    // vis() returns false for elements not in the DOM (fixes null?.classList bug).
    if (e.key === 'Escape') {
      const vis = id => { const el = document.getElementById(id); return el !== null && !el.classList.contains('hidden'); };
      const reviewIds = ['dev-tank-review','dev-balloon-review','dev-plane-review','dev-alien-review'];
      const openReview = reviewIds.find(id => vis(id));
      if (openReview) { e.preventDefault(); document.getElementById(openReview).classList.add('hidden'); return; }
      // Colour picker is appended/removed from DOM (no hidden class) — check presence directly
      if (document.getElementById('cp-overlay')) { e.preventDefault(); document.getElementById('cp-overlay').remove(); return; }
      // Sub-modals that open on top of lobby panels — must be checked before lobby
      if (vis('preset-save-modal')) { e.preventDefault(); closeSavePresetModal(); return; }
      if (vis('preset-edit-modal')) { e.preventDefault(); document.getElementById('preset-edit-modal').classList.add('hidden'); return; }
      if (vis('ai-restrict-dialog')) { e.preventDefault(); document.getElementById('ai-restrict-cancel-btn').click(); return; }
      // Campaign continue dialog — ESC closes it (keeps scoreboard visible) (#807)
      if (vis('campaign-cont-overlay')) {
        e.preventDefault();
        document.getElementById('campaign-cont-overlay').classList.add('hidden');
        return;
      }
      if (vis('log-overlay')) {
        e.preventDefault();
        if (G.battleOver) endGameFromScoreboard();
        else { document.getElementById('log-overlay').classList.add('hidden'); resumeGame(); }
        return;
      }
      if (vis('options-modal')) {
        e.preventDefault();
        // If the confirm overlay is open, dismiss it first (not the whole Options panel) (#552)
        if (vis('options-confirm')) { hideOptionsConfirm(); }
        else { closeOptionsModal(); }
        return;
      }
      if (vis('settings-overlay')) { e.preventDefault(); applySettings();     return; }
      if (vis('equipment-overlay')) {
        e.preventDefault();
        document.getElementById('equipment-overlay').classList.add('hidden');
        closeWeaponInfo(); // stop any help/demo animation still running (#373)
        resumeGame();
        return;
      }
      if (vis('shop-overlay')) {
        e.preventDefault();
        document.getElementById('shop-done-btn').click();
        return;
      }
      if (vis('battle-name-dialog')) { e.preventDefault(); document.getElementById('battle-name-cancel-btn').click(); return; }
      if (vis('weapon-info-panel')) { e.preventDefault(); closeWeaponInfo(); return; }
      if (vis('weapon-picker-overlay')) { e.preventDefault(); closeWeaponPicker(); return; }
      if (vis('help-overlay')) {
        e.preventDefault();
        const ov = document.getElementById('help-overlay');
        ov.classList.remove('slide-in');
        setTimeout(() => ov.classList.add('hidden'), 450);
        closeWeaponInfo();
        return;
      }
      if (vis('dev-menu') && document.getElementById('dev-menu').classList.contains('tuning')) {
        e.preventDefault();
        document.getElementById('dev-menu').classList.add('hidden');
        return;
      }
    }

    if (G.state !== 'AIM') return;
    if (G.players[G.activeIdx] && G.players[G.activeIdx].aiType) return;

    // Block input during FSC target-pick (Escape handled by its own listener)
    if (G.fscPicking) return;

    // Fuel movement mode intercepts arrow keys
    if (G.fuelMoving) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleFuelMove(G.players[G.activeIdx], -1);
        return;
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleFuelMove(G.players[G.activeIdx], 1);
        return;
      } else if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        endFuelMove(G.players[G.activeIdx]);
        return;
      }
      return; // block other keys during fuel move
    }

    // Block letter shortcuts when typing in an input or when a modal overlay is open
    const isTyping = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    const isOverlayOpen = ['settings-overlay', 'surrender-dialog', 'shop-overlay',
      'equipment-overlay', 'help-overlay', 'weapon-info-panel',
      'options-modal']
      .some(id => !document.getElementById(id)?.classList.contains('hidden'));

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      _startHold('ArrowLeft', () => {
        G.aimInternal = Math.min(180, G.aimInternal + 1);
        updateAimDisplay();
        playSound('tick');
      });
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      _startHold('ArrowRight', () => {
        G.aimInternal = Math.max(0, G.aimInternal - 1);
        updateAimDisplay();
        playSound('tick');
      });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      _startHold('ArrowUp', () => {
        const el = document.getElementById('power');
        const maxPower = Math.max(20, G.players[G.activeIdx].hp);
        el.value = Math.min(maxPower, parseInt(el.value, 10) + 1);
        document.getElementById('power-value').textContent = el.value;
        playSound('tick');
      });
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      _startHold('ArrowDown', () => {
        const el = document.getElementById('power');
        el.value = Math.max(1, parseInt(el.value, 10) - 1);
        document.getElementById('power-value').textContent = el.value;
        playSound('tick');
      });
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      onFire();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const _activePlayer = G.players[G.activeIdx];
      const _isHuman = _activePlayer && !_activePlayer.aiType;
      if (!G.tankLockedThisTurn && !(_isHuman && G.tankFiringOrder === 'round-robin')) cycleTank(e.shiftKey ? 1 : -1); // #364: locked after repair; #760: enforce turn order; #770: tank firing order
    } else if (!isTyping && !isOverlayOpen) {
      const player = G.players[G.activeIdx];
      if (!player || player.aiType) return;
      const k = e.key;

      if (k === 'a' || k === 'A') {
        e.preventDefault();
        openShopForPlayer(player);
      } else if (k === 'e' || k === 'E') {
        e.preventDefault();
        openEquipmentOverlay(player);
      } else if (k === 's' || k === 'S') {
        e.preventDefault();
        openOptionsModal();
      } else if (k === 'b' || k === 'B') {
        e.preventDefault();
        openBattleLog('scoreboard');
      } else if (k === 't' || k === 'T') {
        e.preventDefault();
        openSettingsPanel();
      } else if (k === 'o' || k === 'O') {
        e.preventDefault();
        openOptionsModal();
      } else if (k === 'h' || k === 'H' || k === '?') {
        e.preventDefault();
        openHelp();
      } else if (k === 'w' || k === 'W') {
        e.preventDefault();
        openWeaponPicker();
      } else if (k === ']') {
        e.preventDefault();
        cycleWeapon(1);
      } else if (k === '[') {
        e.preventDefault();
        cycleWeapon(-1);
      } else if (k === 'f' || k === 'F') {
        e.preventDefault();
        // Trigger fuel if player has one
        const fuelItem = Weapons.get('fuel');
        if (fuelItem && player.inventory['fuel'] > 0) {
          openEquipmentOverlay(player);
        }
      }
    }
  }

  function cycleWeapon(dir) {
    const sel = document.getElementById('weapon-select');
    if (!sel) return;
    // Collect all options across optgroups
    const opts = Array.from(sel.querySelectorAll('option'));
    if (opts.length <= 1) return;
    const curIdx = opts.findIndex(o => o.value === sel.value);
    const nextIdx = ((curIdx + dir) % opts.length + opts.length) % opts.length;
    sel.value = opts[nextIdx].value;
    sel.dispatchEvent(new Event('change'));
  }

  // Cycle active tank within the current player's roster
  function cycleTank(dir) {
    const p = G.players[G.activeIdx];
    if (!p || p.aiType) return;
    const roster = p.tankRoster;
    const aliveIndices = roster.map((t, i) => t.alive && t.hp > 0 ? i : -1).filter(i => i >= 0);
    if (aliveIndices.length <= 1) return;

    // Save current tank's aim state before switching
    const curTank = roster[p.activeTankIdx];
    if (curTank) {
      curTank.angle    = G.aimInternal;
      curTank.power    = parseInt(document.getElementById('power').value, 10);
      curTank.weaponId = document.getElementById('weapon-select').value;
    }

    // Find current position in alive list and advance
    const curPos = aliveIndices.indexOf(p.activeTankIdx);
    const nextPos = ((curPos + dir) % aliveIndices.length + aliveIndices.length) % aliveIndices.length;
    p.activeTankIdx = aliveIndices[nextPos];

    // Restore new tank's aim state
    const newTank = roster[p.activeTankIdx];
    G.aimInternal = newTank.angle !== undefined ? newTank.angle : 0;
    updateAimDisplay();
    const powerEl = document.getElementById('power');
    powerEl.value = newTank.power || 50;
    document.getElementById('power-value').textContent = powerEl.value;

    // Reset power cap to the new tank's HP (#263: cap must be per-tank, not per-player)
    updatePowerCap(p);

    // Restore weapon selection
    const weaponSel = document.getElementById('weapon-select');
    if (newTank.weaponId && weaponSel.querySelector(`option[value="${newTank.weaponId}"]`)) {
      weaponSel.value = newTank.weaponId;
    } else {
      weaponSel.value = 'baby-missile';
    }

    // Update bottom stripe: tank name and HP for the newly selected tank
    const nameEl = document.getElementById('player-name');
    if (nameEl) {
      nameEl.textContent = newTank.name || p.name;
      nameEl.style.color = p.colour;
    }
    const mottoEl = document.getElementById('player-motto');
    if (mottoEl) mottoEl.textContent = TANK_MOTTOS[newTank.name || p.name] || '';
    const hp = newTank.hp;
    const hpEl = document.getElementById('player-health');
    if (hpEl) hpEl.textContent = `Health ${hp}`;
    const hpPct = Math.max(0, Math.min(100, hp));
    const hpColour = hpPct >= 60 ? '#44cc44' : hpPct >= 30 ? '#ccaa00' : '#cc3333';
    const hpBarEl = document.getElementById('player-healthbar');
    if (hpBarEl) { hpBarEl.style.width = hpPct + '%'; hpBarEl.style.background = hpColour; }

    redraw();
  }

  function resizeCanvas() {
    G.canvas.width  = G.canvas.clientWidth;
    G.canvas.height = G.canvas.clientHeight;

    if (G.state === 'MENU') return;

    if (G.state === 'AIM' || G.state === 'ENDROUND' || G.state === 'FIRE' || G.state === 'DROPPING' || G.state === 'BOMBING') {
      // Rescale existing terrain to the new canvas dimensions — preserves craters/damage
      Terrain.rescale(G.canvas.width, G.canvas.height);
      generateBackground();
      G.staticBgClouds = generateStaticBgClouds(G.canvas);  // #407 — regenerate on resize
      initParticles();
      placeRanks();
      snapTanksToTerrain();
      if (G.state === 'AIM') {
        updateAimDisplay();
        updateWindDisplay();
        drawWindsock();
      }
    }

    redraw();
  }

  // ── Menu ──────────────────────────────────────────────────────────────────

  // ── Team Colour Picker (#415) ─────────────────────────────────────────────
  // ── Colour helpers (#633) ─────────────────────────────────────────────────
  // TEAM_COLOURS kept as thin alias so existing save/load code that may reference
  // it by index still resolves correctly.  New code uses COLOUR_PALETTE directly.
  function _firstUnusedPrimaryIdx(playerDefs) {
    const used = playerDefs.map(pd => pd.primaryIdx).filter(x => x != null);
    return firstUnusedPrimaryIdx(used);
  }


  // ── Shared preview renderer for colour pickers (#640) ────────────────────
  // Draws a 720×220 battlefield preview onto canvas.
  // bgId: 'stars'|'sunny'|'stormy'|'pre-dawn'|'current'
  // hexColour: tank fill colour
  // tankSpriteId: optional sprite key (falls back to 'm3-stuart')
  // starPositions: pre-generated array of { x, y, r, alpha } (fractions 0–1)
  function _drawCpPreview(canvas, bgId, hexColour, tankSpriteId, starPositions) {
    const W = canvas.width, H = canvas.height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);

    // Resolve 'current' to the actual battle background
    const resolvedBg = bgId === 'current' ? (G.bgType || 'stars') : bgId;

    // Sky
    if (resolvedBg === 'stars') {
      ctx.fillStyle = '#141429';
      ctx.fillRect(0, 0, W, H);
      // Stars
      (starPositions || []).forEach(({ x, y, r, alpha }) => {
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(x * W, y * H, r, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
    } else if (resolvedBg === 'stormy') {
      ctx.fillStyle = '#85939e';
      ctx.fillRect(0, 0, W, H);
    } else if (resolvedBg === 'sunny') {
      // Sunny — gradient
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0,   '#1a4a90');
      sky.addColorStop(0.5, '#4A90D9');
      sky.addColorStop(1,   '#70b0e0');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
    }

    drawScenery(ctx, resolvedBg);

    // Terrain — wavy path adjusted to canvas height 220
    // Mockup path at 220px height: M0 178 L78 170 L143 179 L238 181 H478 L574 174 L646 180 L716 165 V220 H0Z
    const terrainColour = resolvedBg === 'sunny' ? '#C8A060' :
                          resolvedBg === 'stormy' ? '#555566' : '#69441C';
    ctx.fillStyle = terrainColour;
    ctx.beginPath();
    ctx.moveTo(0,   178);
    ctx.lineTo(78,  170);
    ctx.lineTo(143, 179);
    ctx.lineTo(238, 181);
    ctx.lineTo(478, 181);
    ctx.lineTo(574, 174);
    ctx.lineTo(646, 180);
    ctx.lineTo(716, 165);
    ctx.lineTo(716, 220);
    ctx.lineTo(0,   220);
    ctx.closePath();
    ctx.fill();

    // Tank — use sprite data, centred at x=360, sitting on terrain (~y=175)
    const spriteId = tankSpriteId || 'm3-stuart';
    const sprite   = TANK_SPRITES[spriteId] ?? TANK_SPRITES['m3-stuart'];
    const s  = 2.5;
    const groundY = 175;
    const tx = Math.round(W / 2);
    const ox = tx - (sprite.w / 2) * s;
    const oy = groundY - sprite.h * s;
    for (const [col, row, rw, rh, ck] of sprite.rects) {
      ctx.fillStyle = ck === 'K' ? '#444444' : hexColour;
      ctx.fillRect(ox + col * s, oy + row * s, rw * s, rh * s);
    }
    // Barrel pointing straight up
    const pivotX = ox + (sprite.pivotCol + 0.5) * s;
    const pivotY = oy + (sprite.pivotRow + 0.5) * s;
    ctx.fillStyle = hexColour;
    ctx.save();
    ctx.translate(pivotX, pivotY);
    ctx.beginPath();
    ctx.moveTo(-1.5 * s, 0);
    ctx.lineTo( 1.5 * s, 0);
    ctx.lineTo( 1.0 * s, -20 * s);
    ctx.lineTo(-1.0 * s, -20 * s);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(-2.5 * s, -20 * s, 5 * s, 3 * s);
    ctx.restore();
  }

  // ── Background list shared by both pickers (#640) ─────────────────────────
  const CP_BACKGROUNDS = [
    { id: 'current', label: 'Current'   },
    { id: 'sunny',   label: 'Sunny'     },
    { id: 'stormy',  label: 'Stormy'    },
    { id: 'pre-dawn', label: 'Pre Dawn' },
    { id: 'stars',   label: 'Stars'     },
  ];

  // ── Lobby colour picker (#640) ────────────────────────────────────────────
  // 12 primary swatches in a 6×2 grid; fixed 720×520 dialog.
  // usedIndices: primaryIdx values assigned to OTHER players.
  // onChoose: called with { primaryIdx, variantIdx, colour } when confirmed.
  function openColourPicker({ teamName, currentPrimaryIdx, currentVariantIdx, usedIndices, onChoose }) {
    let selPrimary = currentPrimaryIdx;
    let selVariant = currentVariantIdx;
    let bgIdx = 0;

    // Generate ~100 random star positions once at open time (#640)
    const cpStarPositions = Array.from({ length: 100 }, () => ({
      x:     Math.random(),
      y:     Math.random() * 0.85,
      r:     0.65 + Math.random() * 0.55,
      alpha: 0.65,
    }));

    const overlay = document.createElement('div');
    overlay.className = 'cp-overlay';
    overlay.id = 'cp-overlay';

    const dialog = document.createElement('div');
    dialog.className = 'cp-dialog cp-dialog-lobby';

    // Swatch layout: 6 columns × 2 rows, r=20
    // Row 1 cx: 60,180,300,420,540,660  cy=335 (absolute dialog)
    // Row 2 cx: 60,180,300,420,540,660  cy=411
    // But SVG coords are relative to swatches-wrap — preview+header height = 220+~82 = 302px
    // We draw swatch SVG with absolute dialog coords mapped to preview-relative y
    // Easier: draw SVG sized 720 × 110 (rows at y=33 and y=109)
    const SVG_W = 720, SVG_H = 115;
    const ROW1_Y = 33, ROW2_Y = 95;
    const CXS    = [60, 180, 300, 420, 540, 660];
    const R      = 20, R_SEL = 25;

    function buildSwatchSvg() {
      let svgInner = '';
      COLOUR_PALETTE.forEach((entry, pi) => {
        const row  = pi < 6 ? 0 : 1;
        const col  = pi % 6;
        const cx   = CXS[col];
        const cy   = row === 0 ? ROW1_Y : ROW2_Y;
        const isSel  = pi === selPrimary;
        const isUsed = usedIndices.includes(pi) && pi !== currentPrimaryIdx;
        const labelY = cy + R + 16;
        const fillHex = entry.primary;

        svgInner += `<g class="cp-swatch-hit" data-pi="${pi}" ${isUsed ? 'style="pointer-events:none"' : ''}>`;
        // Selection ring (behind circle)
        if (isSel) {
          svgInner += `<circle cx="${cx}" cy="${cy}" r="${R_SEL}" fill="none" stroke="#BBD7EC" stroke-width="2"/>`;
        }
        // Main circle
        svgInner += `<circle class="cp-swatch-circle" cx="${cx}" cy="${cy}" r="${R}" fill="${fillHex}"/>`;
        // Slash overlay for unavailable swatches
        if (isUsed) {
          const angle = Math.PI / 4;
          const dx = Math.cos(angle) * R, dy = Math.sin(angle) * R;
          const x1 = cx - dx, y1 = cy - dy, x2 = cx + dx, y2 = cy + dy;
          svgInner += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#131313" stroke-width="6" stroke-linecap="round"/>`;
          svgInner += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="white" stroke-width="1.5" stroke-linecap="round"/>`;
          svgInner += `<title>In use by team: ${_cpUsedByName(pi)}</title>`;
        }
        // Label
        svgInner += `<text x="${cx}" y="${labelY}" text-anchor="middle" font-family="'Courier New',monospace" font-size="12" fill="#CCCCCC">${entry.name}</text>`;
        svgInner += `</g>`;
      });
      return svgInner;
    }

    dialog.innerHTML = `
      <div class="cp-header">
        <div class="cp-title">Select Colour</div>
        <div class="cp-team-name">${teamName}</div>
      </div>
      <div class="cp-preview-area">
        <canvas class="cp-preview-canvas" id="cp-preview" width="720" height="220"></canvas>
        <div class="cp-env-pill-wrap">
          <div class="cp-env-pill" id="cp-env-pill">${CP_BACKGROUNDS[0].label}</div>
        </div>
        <button class="cp-nav-btn cp-nav-btn-prev" id="cp-nav-prev" aria-label="Previous environment" data-tooltip="Previous environment">
          <svg width="44" height="44" viewBox="0 0 44 44"><polyline points="28,12 18,22 28,32" fill="none" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <button class="cp-nav-btn cp-nav-btn-next" id="cp-nav-next" aria-label="Next environment" data-tooltip="Next environment">
          <svg width="44" height="44" viewBox="0 0 44 44"><polyline points="16,12 26,22 16,32" fill="none" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
      <div class="cp-swatches-wrap">
        <svg class="cp-swatches-svg" id="cp-swatches-svg" width="${SVG_W}" height="${SVG_H}" viewBox="0 0 ${SVG_W} ${SVG_H}">
          ${buildSwatchSvg()}
        </svg>
      </div>
      <div class="cp-sep"></div>
      <div class="cp-footer">
        <span class="cp-current-name" id="cp-current-name">${COLOUR_PALETTE[selPrimary].name}</span>
        <button class="cp-done-btn" id="cp-choose-btn">Done</button>
      </div>
    `;

    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    // Helper: find which team name has a given primaryIdx
    function _cpUsedByName(pi) {
      // usedIndices came from other playerDefs — we don't have names here
      // so just return a generic label
      return 'another team';
    }

    function refreshSwatches() {
      dialog.querySelector('#cp-swatches-svg').innerHTML = buildSwatchSvg();
      // Update current colour name label (#646)
      dialog.querySelector('#cp-current-name').textContent = COLOUR_PALETTE[selPrimary].name;
      attachSwatchEvents();
    }

    function attachSwatchEvents() {
      dialog.querySelectorAll('.cp-swatch-hit').forEach(g => {
        g.addEventListener('click', () => {
          const pi = parseInt(g.dataset.pi, 10);
          const isUsed = usedIndices.includes(pi) && pi !== currentPrimaryIdx;
          if (isUsed) return;
          selPrimary = pi;
          selVariant = 0;
          refreshSwatches();
          redrawPreview();
        });
      });
    }

    function redrawPreview() {
      _drawCpPreview(
        dialog.querySelector('#cp-preview'),
        CP_BACKGROUNDS[bgIdx].id,
        resolvedColour(selPrimary, selVariant),
        null,
        cpStarPositions
      );
    }

    attachSwatchEvents();
    redrawPreview();

    // Environment navigation
    function updateBg(dir) {
      bgIdx = (bgIdx + dir + CP_BACKGROUNDS.length) % CP_BACKGROUNDS.length;
      dialog.querySelector('#cp-env-pill').textContent = CP_BACKGROUNDS[bgIdx].label;
      redrawPreview();
    }
    dialog.querySelector('#cp-nav-prev').addEventListener('click', () => updateBg(-1));
    dialog.querySelector('#cp-nav-next').addEventListener('click', () => updateBg(1));

    // Close — ESC or clicking the backdrop
    function close() { overlay.remove(); }
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', function escHandler(e) {
      if (e.key === 'Escape') { close(); document.removeEventListener('keydown', escHandler); }
    });

    // Confirm
    dialog.querySelector('#cp-choose-btn').addEventListener('click', () => {
      onChoose({ primaryIdx: selPrimary, variantIdx: selVariant, colour: resolvedColour(selPrimary, selVariant) });
      close();
    });
  }

  const DEFAULT_PLAYERS = [
    { name: 'Team 1', type: 'human', primaryIdx: 0, variantIdx: 0, colour: resolvedColour(0, 0) },
    { name: 'Team 2', type: 'human', primaryIdx: 1, variantIdx: 0, colour: resolvedColour(1, 0) },
  ];

  let playerDefs = DEFAULT_PLAYERS.map(p => ({ ...p }));

  function openAIRestrictDialog(playerIdx) {
    const p = playerDefs[playerIdx];
    document.getElementById('ai-restrict-player-name').textContent = p.name || `Team ${playerIdx + 1}`;

    const weaponToggle = document.getElementById('ai-restrict-weapons');
    const equipToggle  = document.getElementById('ai-restrict-equip');
    weaponToggle.checked = (p.canBuyWeapons !== false);
    equipToggle.checked  = (p.canBuyEquipment !== false);

    document.getElementById('ai-restrict-dialog').dataset.playerIdx = playerIdx;
    document.getElementById('ai-restrict-dialog').classList.remove('hidden');
  }

  function closeAIRestrictDialog(apply) {
    if (apply) {
      const idx = parseInt(document.getElementById('ai-restrict-dialog').dataset.playerIdx, 10);
      playerDefs[idx].canBuyWeapons   = document.getElementById('ai-restrict-weapons').checked;
      playerDefs[idx].canBuyEquipment = document.getElementById('ai-restrict-equip').checked;
    }
    document.getElementById('ai-restrict-dialog').classList.add('hidden');
  }

  function buildMenu() {
    const rows = document.getElementById('player-rows');
    rows.innerHTML = '';
    playerDefs.forEach((p, i) => {
      // #622: Team 1 must never be Practice Target — reset if loaded from saved config.
      if (i === 0 && p.type === 'practice-target') {
        p.type = 'human';
        playerDefs[0].type = 'human';
      }

      const row = document.createElement('div');
      row.className = 'player-row';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.value = p.name;
      nameInput.addEventListener('input', e => { playerDefs[i].name = e.target.value; });

      // Random team name button (#768)
      const randNameBtn = document.createElement('button');
      randNameBtn.type = 'button';
      randNameBtn.className = 'rand-name-btn';
      randNameBtn.textContent = '↺';
      randNameBtn.setAttribute('aria-label', 'Random name');
      randNameBtn.dataset.tooltip = 'Random name';
      randNameBtn.addEventListener('click', () => {
        const used = new Set(playerDefs.map(pd => pd.name));
        const pool = TEAM_NAMES.filter(n => !used.has(n));
        const source = pool.length > 0 ? pool : TEAM_NAMES;
        const chosen = source[Math.floor(Math.random() * source.length)];
        playerDefs[i].name = chosen;
        nameInput.value = chosen;
      });

      const typeSelect = document.createElement('select');
      [{ v: 'human', l: 'Human' }, ...AI.list().map(a => ({ v: a.id, l: a.label }))]
        .forEach(opt => {
          // #622: Omit Practice Target from Team 1's type dropdown.
          if (i === 0 && opt.v === 'practice-target') return;
          const o = document.createElement('option');
          o.value = opt.v;
          o.textContent = opt.l;
          if (p.type === opt.v) o.selected = true;
          typeSelect.appendChild(o);
        });
      typeSelect.addEventListener('change', e => {
        playerDefs[i].type = e.target.value;
        aiRestrictBtn.disabled = e.target.value === 'human';
        aiRestrictBtn.dataset.tooltip = e.target.value === 'human'
          ? 'Human players always have full purchase access'
          : 'AI purchase restrictions';
      });

      const tanksInput = document.createElement('input');
      tanksInput.type = 'number';
      tanksInput.min = 1;
      tanksInput.max = 10;
      tanksInput.value = p.tanks || '';
      tanksInput.placeholder = document.getElementById('opt-tanks')?.value || '3';
      tanksInput.dataset.tooltip = 'Tanks for this player (blank = use global setting)';
      tanksInput.className = 'player-tanks-input';
      tanksInput.addEventListener('input', e => {
        var v = parseInt(e.target.value, 10);
        if (v >= 1 && v <= 10) { playerDefs[i].tanks = v; }
        else { delete playerDefs[i].tanks; }
      });

      // AI purchase restrictions button (#417)
      const aiRestrictBtn = document.createElement('button');
      aiRestrictBtn.className = 'ai-restrict-btn';
      aiRestrictBtn.dataset.tooltip = p.type === 'human'
        ? 'Human players always have full purchase access'
        : 'AI purchase restrictions';
      aiRestrictBtn.textContent = '$';
      aiRestrictBtn.disabled = (p.type || 'human') === 'human';
      aiRestrictBtn.addEventListener('click', () => openAIRestrictDialog(i));

      const removeBtn = document.createElement('button');
      removeBtn.className = 'remove-btn';
      removeBtn.textContent = '✕';
      // Team 1 and Team 2 (indices 0 and 1) are mandatory — hide their delete buttons (#623, #777)
      if (i < 2) removeBtn.style.visibility = 'hidden';
      removeBtn.addEventListener('click', () => {
        if (playerDefs.length > 2) {
          playerDefs.splice(i, 1);
          buildMenu();
        }
      });

      // Ensure playerDef has primaryIdx/variantIdx — migrate old saves (#633)
      if (p.primaryIdx == null) {
        const usedIdx = playerDefs.slice(0, i).map(pd => pd.primaryIdx).filter(x => x != null);
        p.primaryIdx = firstUnusedPrimaryIdx(usedIdx);
        p.variantIdx = p.variantIdx ?? 0;
        p.colour = resolvedColour(p.primaryIdx, p.variantIdx);
      }

      const colourBtn = document.createElement('button');
      colourBtn.className = 'colour-swatch-btn';
      colourBtn.dataset.tooltip = 'Choose team colour';
      colourBtn.setAttribute('aria-label', colourBtn.dataset.tooltip);
      colourBtn.style.background = p.colour || resolvedColour(0, 0);
      colourBtn.addEventListener('click', () => {
        const usedIndices = playerDefs.filter((_, j) => j !== i).map(pd => pd.primaryIdx).filter(x => x != null);
        openColourPicker({
          teamName:           p.name || `Team ${i + 1}`,
          currentPrimaryIdx:  p.primaryIdx ?? 0,
          currentVariantIdx:  p.variantIdx ?? 0,
          usedIndices,
          onChoose: ({ primaryIdx, variantIdx, colour }) => {
            playerDefs[i].primaryIdx = primaryIdx;
            playerDefs[i].variantIdx = variantIdx;
            playerDefs[i].colour     = colour;
            colourBtn.style.background = colour;
          }
        });
      });

      row.appendChild(nameInput);
      row.appendChild(randNameBtn);
      row.appendChild(typeSelect);
      row.appendChild(tanksInput);
      row.appendChild(aiRestrictBtn);
      row.appendChild(colourBtn);
      row.appendChild(removeBtn);
      rows.appendChild(row);
    });

    document.getElementById('add-player-btn').onclick = () => {
      if (playerDefs.length < 10) {
        const pi = _firstUnusedPrimaryIdx(playerDefs);
        playerDefs.push({
          name:       `Team ${playerDefs.length + 1}`,
          type:       'human',
          primaryIdx: pi,
          variantIdx: 0,
          colour:     resolvedColour(pi, 0),
        });
        buildMenu();
      }
    };

    // ── "+ Add Computer" button (#848) ────────────────────────────────────────
    // Always present beside "+ Add Team". Appends one computer team with a
    // generated name drawn from TEAM_NAMES (same pool as the random name button).
    {
      const teamActionRow = document.getElementById('team-action-row');
      // Remove any previously injected instance before re-adding.
      const existing = teamActionRow.querySelector('.add-computer-btn');
      if (existing) existing.remove();

      const addComputerBtn = document.createElement('button');
      addComputerBtn.textContent = '+ Add Computer';
      addComputerBtn.dataset.tooltip = 'Add one computer-controlled team';
      addComputerBtn.className = 'game-btn add-computer-btn';
      addComputerBtn.onclick = () => {
        if (playerDefs.length >= 10) return;
        const aiChoices = devComputerAIChoices();
        const type   = aiChoices[Math.floor(Math.random() * aiChoices.length)];
        const pi     = _firstUnusedPrimaryIdx(playerDefs);
        const used   = new Set(playerDefs.map(pd => pd.name));
        const pool   = TEAM_NAMES.filter(n => !used.has(n));
        const source = pool.length > 0 ? pool : TEAM_NAMES;
        const name   = source[Math.floor(Math.random() * source.length)];
        playerDefs.push({ name, type, primaryIdx: pi, variantIdx: 0, colour: resolvedColour(pi, 0) });
        buildMenu();
      };
      teamActionRow.appendChild(addComputerBtn);
    }

    // ── Dev Mode quick-setup buttons (#592) ───────────────────────────────────
    // Visible only when Dev Mode is active. Injected into #team-action-row so
    // all buttons sit in a single flex row beside "+ Add Team".
    if (G.devMode) {
      // Remove any previously injected dev buttons before re-injecting
      const teamActionRow = document.getElementById('team-action-row');
      teamActionRow.querySelectorAll('.dev-quick-btn').forEach(b => b.remove());

      // ── "Basic Teams" ─────────────────────────────────────────────────────
      // Replaces team list with 2 human teams, 3 tanks each.
      const basicBtn = document.createElement('button');
      basicBtn.textContent = 'Basic Teams';
      basicBtn.dataset.tooltip = '2 Human teams, 3 tanks each (Dev Mode)';
      basicBtn.className = 'game-btn dev-quick-btn';
      basicBtn.onclick = () => {
        playerDefs = devBuildBasicTeams();
        buildMenu();
      };
      teamActionRow.appendChild(basicBtn);

      // ── "Target Practice" ─────────────────────────────────────────────────
      // Replaces team list with 1 human + 1 practice-target team.
      const targetBtn = document.createElement('button');
      targetBtn.textContent = 'Target Practice';
      targetBtn.dataset.tooltip = '1 Human + 1 Practice Target team (Dev Mode)';
      targetBtn.className = 'game-btn dev-quick-btn';
      targetBtn.onclick = () => {
        playerDefs = devBuildTargetPractice();
        buildMenu();
      };
      teamActionRow.appendChild(targetBtn);

      // ── "10 Players" ──────────────────────────────────────────────────────
      // Replaces team list with 1 human + 9 practice-target teams.
      const tenBtn = document.createElement('button');
      tenBtn.textContent = '10 Players';
      tenBtn.dataset.tooltip = '1 Human + 9 Practice Target teams (Dev Mode)';
      tenBtn.className = 'game-btn dev-quick-btn';
      tenBtn.onclick = () => {
        playerDefs = devBuildTenPlayers();
        buildMenu();
      };
      teamActionRow.appendChild(tenBtn);

      // ── "Comp vs Comp" ───────────────────────────────────────────────────
      // Replaces team list with 4 Random Computer teams, 1 tank each.
      const compBtn = document.createElement('button');
      compBtn.textContent = 'Comp vs Comp';
      compBtn.dataset.tooltip = '4 Random Computer teams (Dev Mode)';
      compBtn.className = 'game-btn dev-quick-btn';
      compBtn.onclick = () => {
        playerDefs = devBuildCompVsComp();
        buildMenu();
      };
      teamActionRow.appendChild(compBtn);
    }
  }

  // ── Dev Mode quick-setup helpers (#592) ───────────────────────────────────
  // These are plain functions so unit tests can import and test them directly.

  /** Returns the display name for the Nth computer team (1-based). */
  function devComputerName(n) {
    return `Computer ${n}`;
  }

  /** Returns the display name for the Nth Meat Shield team (1-based). */
  function devMeatShieldName(n) {
    return `Meat Shield ${n}`;
  }

  /**
   * Returns all AI type IDs that are eligible for the "+ Add Computer" button.
   * Excludes "random-cpu" (Random Computer) per ticket spec.
   */
  function devComputerAIChoices() {
    return AI.list()
      .map(a => a.id)
      .filter(id => id !== 'random-cpu');
  }

  /** Quick-setup: 2 human teams, 3 tanks each. */
  function devBuildBasicTeams() {
    return [
      { name: 'Team 1', type: 'human', primaryIdx: 0, variantIdx: 0, colour: resolvedColour(0, 0), tanks: 3 },
      { name: 'Team 2', type: 'human', primaryIdx: 1, variantIdx: 0, colour: resolvedColour(1, 0), tanks: 3 },
    ];
  }

  /** Quick-setup: 1 human team (1 tank) + 1 practice-target team (1 tank). */
  function devBuildTargetPractice() {
    return [
      { name: 'Team 1',      type: 'human',          primaryIdx: 0, variantIdx: 0, colour: resolvedColour(0, 0), tanks: 1 },
      { name: 'Meat Shield', type: 'practice-target', primaryIdx: 1, variantIdx: 0, colour: resolvedColour(1, 0), tanks: 1 },
    ];
  }

  /** Quick-setup: 1 human team (3 tanks) + 9 practice-target teams (1 tank each). */
  function devBuildTenPlayers() {
    const teams = [
      { name: 'Team 1', type: 'human', primaryIdx: 0, variantIdx: 0, colour: resolvedColour(0, 0), tanks: 3 },
    ];
    for (let i = 1; i <= 9; i++) {
      teams.push({
        name:       devMeatShieldName(i),
        type:       'practice-target',
        primaryIdx: i,
        variantIdx: 0,
        colour:     resolvedColour(i, 0),
        tanks:      1,
      });
    }
    return teams;
  }

  /** Quick-setup: 4 Random Computer teams, 1 tank each, with purchase restrictions on. */
  function devBuildCompVsComp() {
    return [0, 1, 2, 3].map(pi => ({
      name:            devComputerName(pi + 1),
      type:            'random-cpu',
      primaryIdx:      pi,
      variantIdx:      0,
      colour:          resolvedColour(pi, 0),
      tanks:           1,
      canBuyWeapons:   true,
      canBuyEquipment: true,
    }));
  }

  // ── Tank name pool ────────────────────────────────────────────────────────
  // ~70 % North American / British, ~30 % other cultures (Latin alphabet only)
  // ── RESERVED — do not add these names (they are weapon/NPC names) ──
  // 'Mirtle'  → Muddy Mirtle (weapon)
  // 'Dan'     → Dirty Dan (weapon)
  // Pool of thematic team names for the random name button (#768)
  const TEAM_NAMES = [
    'Iron Fist','Steel Rain','Red Wolves','Black Vipers','Ghost Company',"Death's Head",
    'Thunder Strike','Night Hawks','Blood Eagles','War Dogs','Grim Reapers','Skull Crushers',
    'Stone Cold','Cobra Team','Viper Squad','Dragon Corps','Phoenix Rising','Titan Force',
    'Alpha Dogs','Omega Squad','Sigma Five','Shadow Corps','Hammer Drop','Anvil Strike',
    'Lead Rain','Hot Metal','Cold Steel','Burning Sky','Scorched Earth','Ground Zero',
    'Zero Hour','Last Stand','Forlorn Hope','Thin Red Line','Dogs of War','The Roughnecks',
    'Screaming Eagles','Raging Bulls','Howling Mad','Flying Circus','Dirty Dozen',
    'Fire and Fury','Thunder and Lightning','Shock and Awe','Guns and Glory',
    'Iron Curtain','Rusty Bullet','Broken Arrow','Red Storm','Black Flag',
    'Desert Rats','Mountain Lions','River Rats','Jungle Wolves','Arctic Foxes',
    'Sand Devils','Dust Raiders','Storm Riders','Lightning Bolts','Thunder Clap',
    'Death Dealers','Void Walkers','Star Killers','Nova Corps','Crimson Guard',
    'Silver Bullets','Golden Spears','Iron Eagles','Steel Hawks','Bronze Wolves',
    'Mad Dogs','Wild Cards','Loose Cannons','Long Shots','Dead Ringers',
  ];

  const TANK_NAMES = [
    // North American / British — male
    'James','Oliver','William','Henry','George','Jack','Charlie','Thomas','Arthur','Harry',
    'Edward','Frederick','Albert','Walter','Harold','Leonard','Ernest','Alfred','Cecil','Percy',
    'Robert','Richard','Charles','David','Michael','John','Daniel','Matthew','Andrew','Patrick',
    'Samuel','Benjamin','Nathan','Ethan','Caleb','Luke','Aaron','Adam','Dylan','Evan',
    'Logan','Ryan','Blake','Brody','Cole','Drew','Grant','Hayes','Knox','Lancelot',
    'Miles','Nash','Owen','Quinn','Reid','Scott','Wade','Zane','Brett','Clint',
    // North American / British — female
    'Emma','Charlotte','Olivia','Amelia','Grace','Rose','Alice','Eleanor','Beatrice','Clara',
    'Violet','Lily','Florence','Edith','Agnes','Mabel','Ethel','Nora','Ruby','Ivy',
    'Stella','Hazel','Maud','Vera','Winifred','Dorothy','Elsie','Irene','Muriel','Phyllis',
    'Sophie','Isabelle','Harriet','Matilda','Louisa','Frances','Cecily','Millicent','Blanche','Hilda',
    'Avery','Brooke','Casey','Darcy','Eden','Finley','Harper','Kendall','Morgan','Peyton',
    'Quinn','Reese','Rory','Sage','Sloane','Sydney','Taylor','Willow','Winter','Zoë',
    // Other cultures — Arab
    'Amir','Tariq','Khalid','Hassan','Yusuf','Rami','Samir','Nasser','Farid','Jalal',
    'Layla','Nadia','Yasmin','Leila','Amira','Fatima','Zara','Dina','Rania','Hana',
    // Other cultures — South Asian (Indian / Pakistani)
    'Arjun','Vikram','Rohan','Kiran','Ravi','Dev','Aarav','Nikhil','Kabir','Ishaan',
    'Priya','Ananya','Meera','Deepa','Sana','Pari','Riya','Nisha','Pooja','Kavya',
    // Other cultures — East / South-East Asian (Latin-alphabet names or romanisations)
    'Kai','Kenji','Daichi','Ryo','Sota','Hiro','Ren','Jin','Wei','Liang',
    'Mei','Yuki','Hana','Sakura','Aiko','Mika','Yuna','Lin','Ting',
    // Pets
    'Goose','Whisker',
    // Other cultures — Nordic / Scandinavian
    'Erik','Lars','Bjorn','Leif','Gunnar','Sven','Axel','Sigurd','Rolf','Magnus',
    'Astrid','Ingrid','Sigrid','Freya','Ragnhild','Solveig','Gudrun','Thyra','Åse','Bodil',
    // Other cultures — African
    'Kwame','Kofi','Chidi','Emeka','Femi','Seun','Tunde','Ade','Bola','Yemi',
    'Amara','Adaeze','Ngozi','Chisom','Aisha','Zola','Thandi','Nandi','Sade','Yetunde',
  ];

  // ── Tank mottos (#475) — shown in italic below tank name in bottom HUD ──
  const TANK_MOTTOS = {
    // North American / British — male
    'James':     'Victory through resolve',
    'Oliver':    'Quiet strength, loud impact',
    'William':   'Conqueror of all terrain',
    'Henry':     'Iron will, iron shell',
    'George':    'The last one standing',
    'Jack':      'No quarter given',
    'Charlie':   'Light the fuse and run',
    'Thomas':    'Built for the long haul',
    'Arthur':    'Once and future champion',
    'Harry':     'Recklessly brave',
    'Edward':    'Cold precision, hot fire',
    'Frederick': 'Methodical destruction',
    'Albert':    'The unstoppable force',
    'Walter':    'Patience before the blast',
    'Harold':    'Old soldier, new tricks',
    'Leonard':   'Calm before the storm',
    'Ernest':    'Deadly serious',
    'Alfred':    'Humble until the trigger',
    'Cecil':     'Refined taste in carnage',
    'Percy':     'Deceptively dangerous',
    'Robert':    'Born to dominate',
    'Richard':   'The lion\'s roar',
    'Charles':   'Regal in the rubble',
    'David':     'Slayer of giants',
    'Michael':   'Heaven\'s hammer',
    'John':      'Simple, effective, devastating',
    'Daniel':    'Into the fire without fear',
    'Matthew':   'Blessed are the well-armed',
    'Andrew':    'The highland terror',
    'Patrick':   'Luck of the battlefield',
    'Samuel':    'Chosen for destruction',
    'Benjamin':  'The elder statesman of war',
    'Nathan':    'Swift and unforgiving',
    'Ethan':     'Firm ground, firm aim',
    'Caleb':     'Faithful to the trajectory',
    'Luke':      'May the blast be with you',
    'Aaron':     'The first to open fire',
    'Adam':      'The original destroyer',
    'Dylan':     'Wild as the wind',
    'Evan':      'Sharp as a sabre',
    'Logan':     'Leave nothing standing',
    'Ryan':      'Fast aim, faster temper',
    'Blake':     'Dark skies follow him',
    'Brody':     'Trouble with a capital T',
    'Cole':      'The destroyer of enemies',
    'Drew':      'Quick on the draw',
    'Grant':     'Takes no prisoners',
    'Hayes':     'Sharp eye, sharper shell',
    'Knox':      'A fortress in motion',
    'Lancelot':  'Champion of the battlefield',
    'Miles':     'Goes the extra mile... then fires',
    'Nash':      'Nothing but crater',
    'Owen':      'Gentle giant... until provoked',
    'Quinn':     'Questions nothing, fires everything',
    'Reid':      'Red sky at morning',
    'Scott':     'The highland cannoneer',
    'Wade':      'Deep waters run explosive',
    'Zane':      'The last name you\'ll hear',
    'Brett':     'Born for the blast radius',
    'Clint':     'Make every shot count',
    // North American / British — female
    'Emma':       'Grace under fire',
    'Charlotte':  'Queen of the crater',
    'Olivia':     'Devastatingly composed',
    'Amelia':     'Fearless and airborne',
    'Grace':      'Elegance with explosive results',
    'Rose':       'Thorns and shrapnel',
    'Alice':      'Curiouser... it exploded',
    'Eleanor':    'Rules the battlefield',
    'Beatrice':   'Blessed are those who dodge',
    'Clara':      'Clear skies, clear target',
    'Violet':     'Pretty as a blast radius',
    'Lily':       'Blooms where she lands',
    'Florence':   'Nurse of the killing fields',
    'Edith':      'Sharp words, sharper aim',
    'Agnes':      'Pure as fire',
    'Mabel':      'May be small, may be deadly',
    'Ethel':      'Proper, precise, and lethal',
    'Nora':       'No mercy from the north',
    'Ruby':       'Red with reason',
    'Ivy':        'Clings until the end',
    'Stella':     'Star of the battlefield',
    'Hazel':      'Eyes like a hawk, aim to match',
    'Maud':       'Mad as a hatter, twice as dangerous',
    'Vera':       'True aim, true grit',
    'Winifred':   'Wins before the first shot',
    'Dorothy':    'No place like a crater',
    'Elsie':      'Else you\'ll regret it',
    'Irene':      'Iron in disguise',
    'Muriel':     'The quiet menace',
    'Phyllis':    'Fill your boots with fear',
    'Sophie':     'Wise beyond her shell count',
    'Isabelle':   'Fair and fiercely armed',
    'Harriet':    'Freedom fighter, shell supplier',
    'Matilda':    'Waltzed right through the defence',
    'Louisa':     'Louder than expected',
    'Frances':    'Frank about her firepower',
    'Cecily':     'Seriously, run',
    'Millicent':  'Worth a thousand shells',
    'Blanche':    'White flag? Not today',
    'Hilda':      'The hill-taking specialist',
    'Avery':      'Every shot, every time',
    'Brooke':     'Still waters run explosive',
    'Casey':      'Case closed, case exploded',
    'Darcy':      'Daringly accurate',
    'Eden':       'Paradise? Not anymore',
    'Finley':     'Finally, a perfect shot',
    'Harper':     'The battlefield\'s bard',
    'Kendall':    'Sends regards in shellfire',
    'Morgan':     'The pirate of the plains',
    'Peyton':     'Pay attention... then pay dearly',
    'Reese':      'Sweet as candy, bitter as defeat',
    'Rory':       'Roars before she fires',
    'Sage':       'Ancient wisdom, modern explosives',
    'Sloane':     'Slow to anger, fast to fire',
    'Sydney':     'Bridges gaps with ordinance',
    'Taylor':     'Tailored for destruction',
    'Willow':     'Bends in the wind, never breaks',
    'Winter':     'Cold-blooded precision',
    'Zoë':        'Life is short — make it loud',
    // Arab
    'Amir':   'Commander of the blast',
    'Tariq':  'The road leads through destruction',
    'Khalid': 'Eternal on the battlefield',
    'Hassan': 'Excellence in every trajectory',
    'Yusuf':  'The beautiful shot',
    'Rami':   'Throws himself into it',
    'Samir':  'Pleasant company, deadly aim',
    'Nasser': 'Victory is inevitable',
    'Farid':  'Unique and uniquely dangerous',
    'Jalal':  'Majestic in battle',
    'Layla':  'Night falls when she aims',
    'Nadia':  'Hope for all, fear for enemies',
    'Yasmin': 'Sweet scent, bitter defeat',
    'Leila':  'Born in the dark of battle',
    'Amira':  'Princess of the blast radius',
    'Fatima': 'The sure and steady hand',
    'Zara':   'Bright star, burning impact',
    'Dina':   'Judgement delivered by shell',
    'Rania':  'Sovereign of the scorched earth',
    'Hana':   'Happiness through firepower',
    // South Asian
    'Arjun':  'The archer never misses',
    'Vikram': 'Brave beyond measure',
    'Rohan':  'Ascending to victory',
    'Kiran':  'A ray of destruction',
    'Ravi':   'Sun-bright and scorching',
    'Dev':    'Divine intervention by mortar',
    'Aarav':  'Peaceful... until provoked',
    'Nikhil': 'Complete and total annihilation',
    'Kabir':  'Great in name and in blast',
    'Ishaan': 'The rising sun of warfare',
    'Priya':  'Beloved by all, feared by enemies',
    'Ananya': 'One of a kind, one of the best',
    'Meera':  'Devoted to the cause',
    'Deepa':  'Lights up the battlefield',
    'Sana':   'Brilliant like the detonation',
    'Pari':   'The fairy of fallen tanks',
    'Riya':   'Swift as a missile',
    'Nisha':  'The night strikes',
    'Pooja':  'Sacred aim, devastating result',
    'Kavya':  'Poetry in motion, prose in impact',
    // East / South-East Asian
    'Kai':    'Ocean deep, thunder loud',
    'Kenji':  'The second strike is sure',
    'Daichi': 'Great earth-shaker',
    'Ryo':    'Dragon\'s precision',
    'Sota':   'Wind-swift, storm-certain',
    'Hiro':   'Broad as the blast radius',
    'Ren':    'The lotus grows from rubble',
    'Jin':    'Gold standard in destruction',
    'Wei':    'Mighty beyond measure',
    'Liang':  'The bright spark before the boom',
    'Mei':    'Beautiful and merciless',
    'Yuki':   'Cold as snow, twice as deadly',
    'Sakura': 'Cherry blossoms in the debris',
    'Aiko':   'Love of the game, hate of tanks',
    'Mika':   'Sees you before you see her',
    'Yuna':   'The gentle destroyer',
    'Lin':    'Forests fall before her',
    'Ting':   'The sound before the impact',
    // Nordic / Scandinavian
    'Erik':     'Sailed here to destroy',
    'Lars':     'The last Viking standing',
    'Bjorn':    'Bear-strong, bear-fierce',
    'Leif':     'Left nothing behind',
    'Gunnar':   'The war-master',
    'Sven':     'Young and merciless',
    'Axel':     'The axle of destruction',
    'Sigurd':   'Victory guardian',
    'Rolf':     'Famous wolf of the battlefield',
    'Magnus':   'The great and the terrible',
    'Astrid':   'Divinely armed',
    'Ingrid':   'Fury of the fjords',
    'Sigrid':   'Victory beautiful',
    'Freya':    'Love and war, all at once',
    'Ragnhild': 'Battle-counsellor',
    'Solveig':  'Strength of the sun',
    'Gudrun':   'Wise in war and in ruin',
    'Thyra':    'Thor-like in battle',
    'Åse':      'Divine as her destruction',
    'Bodil':    'Battle commander',
    // African
    'Kwame':   'Born on Saturday, fights every day',
    'Kofi':    'Born on Friday, victorious by Monday',
    'Chidi':   'God knows his aim is true',
    'Emeka':   'Great Chukwu-given firepower',
    'Femi':    'Love of the battlefield',
    'Seun':    'Victory heard across the valley',
    'Tunde':   'Returns stronger every round',
    'Ade':     'Crown of the scorched earth',
    'Bola':    'Rolls through all opposition',
    'Yemi':    'Worthy of the fight',
    'Amara':   'Grace eternal under fire',
    'Adaeze':  'Daughter of kings, queen of blasts',
    'Ngozi':   'Blessing for the righteous',
    'Chisom':  'God follows her trajectory',
    'Aisha':   'Lively, alive, and dangerous',
    'Zola':    'Calm and productive destruction',
    'Thandi':  'Love of the game',
    'Nandi':   'High and mighty',
    'Sade':    'Honour in every shot',
    'Yetunde': 'Returns victorious',
    // Pop culture
    'T-800':    "I'll be back...",
    'Vader':    'I find your lack of armor disturbing',
    'McClane':  'Yippee-ki-yay, mother tanker!',
    'Inigo':    'You killed my father. Prepare to die',
    'Egon':     "Don't cross the beams",
    'Gump':     'Life is like a box of ammo',
    'Bane':     'You merely adopted the mud; I was born in it',
    'Jaws':     "You're gonna need a bigger tank",
    'MacGyver': 'Fixed my tank with gum and a paperclip',
    'Mulder':   'The aliens are out there',
    'Cartman':  'Respect my artillery!',
    'Thunder':  "You've been... Thunderstruck!",
    'Shady':    'Will the real heavy tank please roll up',
    // Special
    'Pharty':  'Silent but deadly',
    'Haanji':  'Yes sir!',
    'Hadji':   'Sim sim salabim',
    'Leroy':   'Leroy Jenkins!!!',
    'Goose':   'Treats are incoming',
    'Whisker': 'Meow Meow Meow',
  };

  function shuffleArray(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ── Player accessor wiring ────────────────────────────────────────────────
  // Attaches the roster-backed x/y/hp/alive getters+setters to a player object.
  // Called by startGame() and by doLoadGame() (via initRestoredPlayers) so that
  // both code paths produce identically-wired player objects. (#559)
  function wirePlayerAccessors(p) {
    Object.defineProperty(p, 'x', {
      get() { const t = this.tankRoster[this.activeTankIdx]; return t ? t.x : 0; },
      set(v) { const t = this.tankRoster[this.activeTankIdx]; if (t) t.x = v; },
      enumerable: true, configurable: true,
    });
    Object.defineProperty(p, 'y', {
      get() { const t = this.tankRoster[this.activeTankIdx]; return t ? t.y : 0; },
      set(v) { const t = this.tankRoster[this.activeTankIdx]; if (t) t.y = v; },
      enumerable: true, configurable: true,
    });
    Object.defineProperty(p, 'hp', {
      get() { const t = this.tankRoster[this.activeTankIdx]; return t ? t.hp : 0; },
      set(v) { const t = this.tankRoster[this.activeTankIdx]; if (t) t.hp = v; },
      enumerable: true, configurable: true,
    });
    Object.defineProperty(p, 'alive', {
      get() { return this.tankRoster.some(t => t.alive && t.hp > 0); },
      set(v) {
        const t = this.tankRoster[this.activeTankIdx];
        if (t) t.alive = v;
      },
      enumerable: true, configurable: true,
    });
  }

  // Finish-wiring a restored player array for a loaded game. (#559)
  // Handles everything startGame() does after building playerDefs that doLoadGame() skips:
  //   - roster-backed accessors  (wirePlayerAccessors)
  //   - totalTanks
  //   - tankNames  (fresh random pool)
  //   - tankSpriteId
  //   - G.maxTanksOnScreen
  //   - G.battleStats reset
  function initRestoredPlayers() {
    weaponTuning?.newBattle();
    const nPlayers = G.players.length;
    G.maxTanksOnScreen = Math.floor(12 / nPlayers) * nPlayers;  // mirrors startGame() (#559)

    const spriteIds = Object.keys(TANK_SPRITES);
    const totalSlots = G.players.reduce((s, p) => s + (p.totalTanks || G.tanksPerPlayer), 0);
    const namePool   = shuffleArray(TANK_NAMES).slice(0, Math.min(totalSlots, TANK_NAMES.length));
    let nameIdx = 0;

    G.players.forEach((p, i) => {
      // Ensure totalTanks is set (may be missing from older saves)
      if (!p.totalTanks) p.totalTanks = p.lives !== undefined ? p.lives : G.tanksPerPlayer;

      // Migrate old saves: assign primaryIdx/variantIdx from colour if missing (#633)
      if (p.primaryIdx == null) {
        p.primaryIdx = i % COLOUR_PALETTE.length;
        p.variantIdx = p.variantIdx ?? 0;
        p.colour = resolvedColour(p.primaryIdx, p.variantIdx);
      }

      // Wire roster-backed accessors
      wirePlayerAccessors(p);

      // Assign tank names for this battle
      const slots = p.totalTanks || G.tanksPerPlayer;
      p.tankNames = Array.from({ length: slots }, () => namePool[nameIdx++ % namePool.length]);

      // Assign a random tank sprite (#310)
      if (!p.tankSpriteId) {
        p.tankSpriteId = spriteIds[Math.floor(Math.random() * spriteIds.length)];
      }
    });

    // Reset battle stats so the loaded game starts clean (#559)
    G.battleStats = G.players.map((p, i) => ({
      playerId: i,
      shotsFired: 0, shotsDealtDamage: 0, shotsSelfDamage: 0,
      totalDamageDealt: 0, totalSelfDamage: 0,
      highestSingleShot: 0, overkillDamage: 0,
      humanKills: 0, aiKills: 0, turnsPlayed: 0,
      moneySpent: 0, interestEarned: 0, killEarnings: 0,
      weaponUseCounts: {}, weaponDamageTotals: {},
      fallDamageReceived: 0, distanceDriven: 0,
      parachutesDeployed: 0, longestKillDistance: 0,
    }));
  }

  // ── Game start ────────────────────────────────────────────────────────────
  function startGame() {
    // #622: Block launch if Team 1 is Practice Target — no shooting team = locked game.
    if (playerDefs[0] && playerDefs[0].type === 'practice-target') {
      alert('Team 1 cannot be a Practice Target. Change Team 1 to Human or a Computer type before starting.');
      return;
    }

    // Reset Dev Menu position so it re-centres on first open in the new game (#628)
    const _dm = document.getElementById('dev-menu');
    if (_dm) { delete _dm.dataset.positioned; _dm.style.left = ''; _dm.style.top = ''; }
    weaponTuning?.newBattle();

    resolveEnvironment();
    G.tanksPerPlayer = parseInt(document.getElementById('opt-tanks').value, 10) || 3;
    G.terrainProfile = document.getElementById('opt-terrain').value || 'hilly';
    const nameInput  = document.getElementById('opt-battle-name').value.trim();
    G.battleName       = nameInput || G.generatedBattleName;
    const startCash  = parseInt(document.getElementById('opt-starting-cash').value, 10) || 0;
    const packValue  = document.getElementById('opt-weapon-pack').value;
    const packBudget = packValue === 'all' ? 'all' : (parseInt(packValue, 10) || 0);
    // Save for campaign continuation (#807)
    G.campaignStartCash  = startCash;
    G.campaignPackBudget = packBudget;
    // Reset campaign state — fresh game from Lobby always starts a new campaign (#807)
    G.campaign       = [];
    G.campaignActive = false;
    G.cloudDensity = document.getElementById('opt-cloud-density').value;
    generateBackground();
    G.staticBgClouds = generateStaticBgClouds(G.canvas);  // #407 — large fixed clouds for stormy sky
    G.windMinKmh  = Math.max(0, parseInt(document.getElementById('opt-wind-min').value, 10) || 0);
    G.windMaxKmh  = Math.max(G.windMinKmh, parseInt(document.getElementById('opt-wind-max').value, 10) || 30);
    const gravSel = document.getElementById('opt-gravity').value;
    G.gravity = !gravSel || gravSel === 'custom'
      ? Math.max(0.1, parseFloat(document.getElementById('opt-gravity-ms2').value) || 9.8)
      : parseFloat(gravSel);

    // Read new advanced settings
    G.flyingCraftEnabled   = document.getElementById('opt-flying-craft').checked;
    G.balloonMaxWindKmh    = parseInt(document.getElementById('opt-balloon-wind').value, 10) || 20;
    G.shotWrap             = document.getElementById('opt-shot-wrap').value;
    G.postApocalypse       = document.getElementById('opt-post-apocalypse').checked;
    G.dropOrder            = document.getElementById('opt-drop-order').value || 'grouped';
    G.interestRate         = Math.max(0, Math.min(100, parseInt(document.getElementById('opt-interest-rate').value, 10) || 10)) / 100;
    G.priceInflation       = document.getElementById('opt-price-inflation').value || 'fixed';
    G.priceInflationRound  = 0;
    G.weaponPrices         = {};
    G.scoreMode            = document.getElementById('opt-score-mode').value;
    G.tankFiringOrder      = document.getElementById('opt-tank-firing-order')?.value ?? 'free';
    G.playingOrder         = document.getElementById('opt-playing-order')?.value ?? 'random';

    G.shotPlaybackRate = shotSpeedRate(document.getElementById('opt-shot-speed'));
    G.trajectoryTrails = document.getElementById('opt-trajectory-trails').checked;
    G.shotSmoke = null;

    // Weapon availability (#445) — read from checkboxes if list exists, else fall back to localStorage
    G.weaponAvailability = {};
    const availCbs = document.querySelectorAll('#adv-weapons-list input[type=checkbox]');
    if (availCbs.length > 0) {
      availCbs.forEach(cb => { G.weaponAvailability[cb.dataset.weaponId] = cb.checked; });
    } else {
      // List not yet built (Advanced Settings never opened this session) — load from localStorage
      G.weaponAvailability = loadWeaponAvailability();
    }
    // Propagate to shop so Armoury greying is applied (#445)
    Shop.setWeaponAvailability(G.weaponAvailability);
    G.rewardMode           = document.getElementById('opt-reward-mode')?.value || 'fixed';
    G.killReward           = 1000;
    G.killCount            = 0;
    G.roundPurchases       = {};

    // Auto-calculate max tanks on screen: largest multiple of nPlayers that is <= 12 (#500)
    const nPlayers = playerDefs.length;
    G.maxTanksOnScreen = Math.floor(12 / nPlayers) * nPlayers;

    G.players = playerDefs.map((def, i) => {
      // Resolve primaryIdx/variantIdx — migrate old saves (#633)
      const pi = def.primaryIdx ?? i % COLOUR_PALETTE.length;
      const vi = def.variantIdx ?? 0;
      const p = {
        id:          i,
        name:        def.name || `Team ${i + 1}`,
        aiType:      def.type !== 'human' ? def.type : null,
        primaryIdx:  pi,
        variantIdx:  vi,
        colour:      resolvedColour(pi, vi),
        lives:       def.tanks || G.tanksPerPlayer,
        totalTanks:  def.tanks || G.tanksPerPlayer,
        cash:        startCash,
        inventory:   Shop.initialInventory(),
        score:        0,
        totalRewards: 0,  // cumulative kill reward cash earned this battle
        killHistory: [],
        aiMemory:  {},
        lastAttacker: null,
        _preferredTarget: null,
        activeChuteId: null,
        chuteUsedThisTurn: false,
        canBuyWeapons:  def.canBuyWeapons !== false,
        canBuyEquipment: def.canBuyEquipment !== false,
        shield:        0,       // legacy (keep for renderer compat — mirrors shieldStrength)
        deflector:     false,   // legacy (retired — no longer used)
        shieldStrength: 0,
        activeShieldId: null,
        burning:       false,
        // ── Multi-tank roster ──
        tankRoster:    [{ x: 0, y: 0, hp: 100, alive: true, angle: 90, power: 50, weaponId: 'baby-missile', shieldStrength: 0, activeShieldId: null, shield: 0 }],
        activeTankIdx: 0,
      };
      // Convenience getters/setters that delegate to the active tank in the roster
      wirePlayerAccessors(p);
      return p;
    });

    // Pre-assign unique names across all players/tanks for this entire battle.
    // Each player gets a fixed list of names (one per possible tank slot).
    const totalSlots = G.players.reduce((s, p) => s + (p.totalTanks || G.tanksPerPlayer), 0);
    const namePool = shuffleArray(TANK_NAMES).slice(0, Math.min(totalSlots, TANK_NAMES.length));
    let nameIdx = 0;
    G.players.forEach(p => {
      const slots = p.totalTanks || G.tanksPerPlayer;
      p.tankNames = Array.from({ length: slots }, () => namePool[nameIdx++ % namePool.length]);
    });

    // Assign a random tank sprite to each player (#290).
    // Multiple players may share a sprite — that is intentional.
    const spriteIds = Object.keys(TANK_SPRITES);
    G.players.forEach(p => {
      p.tankSpriteId = spriteIds[Math.floor(Math.random() * spriteIds.length)];
    });

    G.round = 1;
    G.battleLog = [];
    G.battleOver = false;
    G.roundSnapshots = [];
    G.noHitRoundCount = 0;    // #812
    G.fastFinish      = false; // #812
    document.getElementById('fast-finish-banner').classList.add('hidden');
    document.getElementById('settings-btn').disabled = false;
    // ── Initialize per-player battle stats (#382) ─────────────────────────
    G.battleStats = G.players.map((p, i) => ({
      playerId: i,
      shotsFired: 0,
      shotsDealtDamage: 0,
      shotsSelfDamage: 0,
      totalDamageDealt: 0,
      totalSelfDamage: 0,
      highestSingleShot: 0,
      overkillDamage: 0,
      humanKills: 0,
      aiKills: 0,
      turnsPlayed: 0,
      moneySpent: 0,
      interestEarned: 0,
      killEarnings: 0,
      weaponUseCounts: {},
      weaponDamageTotals: {},
      fallDamageReceived: 0,
      distanceDriven: 0,
      parachutesDeployed: 0,
      longestKillDistance: 0,
    }));
    saveLastConfig(); // persist settings for next session (#278)
    giveStarterPack(packBudget);

    // Fade lobby to black, then start the battle (#810, #809)
    const _fadeEl = document.getElementById('fade-overlay');
    _fadeEl.classList.add('fading-out');
    setTimeout(() => {
      document.getElementById('menu-overlay').classList.add('hidden');
      resetLobbyHeaderFade(); // allow fade to replay on next Lobby entry (#625)
      enterLetterboxMode();   // lock canvas dims and enable CSS letterboxing (#401)
      startGameLoop();
      startRound();
      // Fade battlefield in
      requestAnimationFrame(() => _fadeEl.classList.remove('fading-out'));
    }, 2000);
  }

  // Give every player the same randomly-assembled weapon pack worth up to `budget`.
  // Pass budget='all' for Loaded for Bear (1 of every weapon and equipment).
  // Pack value is not deducted from their cash.
  function giveStarterPack(budget) {
    if (budget === 'all') {
      const pack = {};
      Weapons.shopList().forEach(w => { pack[w.id] = 10; });
      G.players.forEach(p => {
        Object.entries(pack).forEach(([id, qty]) => {
          p.inventory[id] = (p.inventory[id] || 0) + qty;
        });
      });
      return;
    }

    if (!budget || budget <= 0) return;

    const pool = Weapons.shopList().filter(w => !w.utility && w.cost <= budget);
    if (!pool.length) return;

    // Fisher-Yates shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    // Fill up to budget, picking random quantities (1-3 of each)
    const pack = {};
    let remaining = budget;
    for (const w of pool) {
      if (w.cost > remaining) continue;
      const maxQty = Math.min(3, Math.floor(remaining / w.cost));
      const qty    = 1 + Math.floor(Math.random() * maxQty);
      pack[w.id]   = qty;
      remaining   -= w.cost * qty;
      if (remaining < Math.min(...pool.map(x => x.cost))) break;
    }

    // Apply identical pack to every player
    G.players.forEach(p => {
      Object.entries(pack).forEach(([id, qty]) => {
        p.inventory[id] = (p.inventory[id] || 0) + qty;
      });
    });
  }

  // ── Battle log helpers ────────────────────────────────────────────────────
  function logEvent(type, data) {
    G.battleLog.push({ type, ts: Date.now(), round: G.round, turn: G.turnNum, ...data });
  }

  function openBattleLog(tab) {
    const overlay = document.getElementById('log-overlay');
    overlay.classList.remove('hidden');
    pauseGame();
    document.getElementById('log-battle-title').textContent = G.battleName || 'Battle Log';
    const sub = document.getElementById('log-subtitle');
    if (sub) {
      if (tab === 'scoreboard' && G.battleOver) {
        const winner = G.players.filter(p => p.lives > 0)[0] || null;  // #806
        sub.textContent = winner ? `Round Winner  -  ${winner.name}!` : 'Scoreboard';
      } else {
        sub.textContent = tab === 'scoreboard' ? 'Scoreboard' : tab === 'statistics' ? 'Statistics' : 'Battle Log';
      }
    }
    // Show export buttons only when battle is over
    document.getElementById('log-export').classList.toggle('hidden', !G.battleOver);
    // Show "Next >>" only at game end; show Campaign tab only when campaign records exist (#807, #808)
    document.getElementById('campaign-next-btn').classList.toggle('hidden', !G.battleOver);
    document.getElementById('log-campaign-tab').classList.toggle('hidden', G.campaign.length === 0);
    // Activate requested tab
    document.querySelectorAll('#log-tabs .ts-tab').forEach(b => {
      b.classList.toggle('ts-tab-active', b.dataset.tab === tab);
    });
    if (tab === 'statistics') renderStatisticsTab._teamIdx = G.activeIdx ?? 0;
    renderLogTab(tab);
  }

  function renderLogTab(tab) {
    const el = document.getElementById('log-content');
    if (tab === 'scoreboard') {
      const sorted = G.players.slice().sort((a, b) => b.score - a.score);
      let html = `<table class="scoreboard-table">
        <thead><tr>
          <th>#</th><th>Team</th><th>Score</th><th>Rewards</th><th>Cash</th><th>Tanks</th><th>Alive</th>
        </tr></thead><tbody>`;
      sorted.forEach((p, rank) => {
        const alive = p.tankRoster.filter(t => t.alive && t.hp > 0).length;
        const total = p.tankRoster.length;
        const rewards = p.totalRewards || 0;
        const rankLabel = rank === 0 ? '🥇' : rank === 1 ? '🥈' : rank === 2 ? '🥉' : (rank + 1);
        html += `<tr>
          <td style="text-align:center">${rankLabel}</td>
          <td style="color:${p.colour};font-weight:bold">${p.name}</td>
          <td>${p.score}</td>
          <td>$${rewards.toLocaleString()}</td>
          <td>$${p.cash.toLocaleString()}</td>
          <td>${total}</td>
          <td>${alive}</td>
        </tr>`;
      });
      html += '</tbody></table>';
      el.innerHTML = sorted.length ? html : '<p style="opacity:0.5">No players</p>';
    } else if (tab === 'campaign') {
      // ── Campaign tab (#808) ──
      renderCampaignTab(el);
    } else if (tab === 'statistics') {
      el.innerHTML = renderStatisticsTab();
      // Wire up vertical team tab buttons (#504 — replaces ◀▶ arrows)
      document.querySelectorAll('#stats-team-tabs .stats-team-tab').forEach(btn => {
        btn.addEventListener('click', () => {
          renderStatisticsTab._teamIdx = parseInt(btn.dataset.teamIdx, 10);
          renderLogTab('statistics');
        });
      });
    } else {
      // ── Battle log tab — Round/Turn hierarchy with CSS tree lines (#815) ──
      // Group events by round, then by turn within each round.
      // Events within a turn are shown in chronological order.
      // turn-start events anchor each turn group; events with turn=0 (pre-turn) go in a
      // synthetic "setup" group under the round header.
      const rounds = new Map();  // round# → Map(turn# → event[])
      G.battleLog.forEach(e => {
        if (e.type === 'round-start') return;  // shown as round header only
        const r = e.round ?? 0;
        const t = e.turn  ?? 0;
        if (!rounds.has(r)) rounds.set(r, new Map());
        const turns = rounds.get(r);
        if (!turns.has(t)) turns.set(t, []);
        turns.get(t).push(e);
      });

      let html = '';
      const sortedRounds = [...rounds.keys()].sort((a, b) => a - b);

      for (const r of sortedRounds) {
        html += `<div class="log-round-header">Round ${r}</div>`;
        const turns = rounds.get(r);
        const sortedTurns = [...turns.keys()].sort((a, b) => a - b);
        const lastTurnIdx = sortedTurns.length - 1;

        sortedTurns.forEach((t, ti) => {
          const events  = turns.get(t);
          const isLast  = ti === lastTurnIdx;
          const branch  = isLast ? '└' : '├';
          const vertBar = isLast ? ' ' : '│';

          // Find turn-start event to get player name/colour for the turn header
          const tsEv = events.find(e => e.type === 'turn-start');
          if (tsEv) {
            const tLabel = tsEv.tankName ? `${tsEv.playerName} · ${tsEv.tankName}` : tsEv.playerName;
            html += `<div class="log-turn-header"><span class="log-tree-branch">${branch}─ </span><span class="log-turn-label" style="color:${tsEv.playerColour}">${tLabel}</span> <span class="log-turn-num">Turn ${t}</span></div>`;
          } else {
            html += `<div class="log-turn-header"><span class="log-tree-branch">${branch}─ </span>Turn ${t}</div>`;
          }

          // Events within the turn (excluding turn-start itself)
          const eventsInTurn = events.filter(e => e.type !== 'turn-start');
          eventsInTurn.forEach((e, ei) => {
            const isLastEv = ei === eventsInTurn.length - 1;
            const evBranch = `<span class="log-tree-vert">${vertBar}</span><span class="log-tree-branch">${isLastEv ? '└' : '├'}─ </span>`;

            if (e.type === 'shot') {
              const params = G.battleOver && e.weaponName !== 'Skip'
                ? ` · ${Math.round(e.angleDeg <= 90 ? e.angleDeg : 180 - e.angleDeg)}° · pwr ${Math.round(e.power)}`
                : '';
              const skipStyle = e.weaponName === 'Skip' ? ' log-entry-skip' : '';
              html += `<div class="log-entry log-entry-shot${skipStyle}">${evBranch}Fires <strong>${e.weaponName}</strong>${params}</div>`;
            } else if (e.type === 'damage') {
              const suffix = e.victimTank ? ` (${e.victimTank})` : '';
              html += `<div class="log-entry log-entry-damage">${evBranch}<span style="color:${e.victimColour}">${e.victimPlayer}${suffix}</span> −${e.hpLost} HP</div>`;
            } else if (e.type === 'kill') {
              const suffix = e.victimTank ? ` (${e.victimTank})` : '';
              html += `<div class="log-entry log-entry-kill">${evBranch}💥 <span style="color:${e.victimColour}">${e.victimPlayer}${suffix}</span> destroyed by ${e.killerLabel}</div>`;
            } else if (e.type === 'fall-damage') {
              const suffix = e.tankName ? ` (${e.tankName})` : '';
              html += `<div class="log-entry log-entry-damage">${evBranch}<span style="color:${e.playerColour}">${e.playerName}${suffix}</span> −${e.hpLost} HP (fall, ${e.fallDistM} m)</div>`;
            } else if (e.type === 'craft-damage') {
              const suffix = e.victimTank ? ` (${e.victimTank})` : '';
              html += `<div class="log-entry log-entry-damage">${evBranch}<span style="color:${e.victimColour}">${e.victimPlayer}${suffix}</span> −${e.hpLost} HP (alien laser)</div>`;
            } else if (e.type === 'repair-kit') {
              const suffix = e.tankName ? ` (${e.tankName})` : '';
              html += `<div class="log-entry log-entry-equip">${evBranch}<span style="color:${e.playerColour}">${e.playerName}${suffix}</span> used repair kit +${e.hpGained} HP</div>`;
            } else if (e.type === 'shield-raise') {
              const suffix = e.tankName ? ` (${e.tankName})` : '';
              html += `<div class="log-entry log-entry-equip">${evBranch}<span style="color:${e.playerColour}">${e.playerName}${suffix}</span> raised shield</div>`;
            } else if (e.type === 'battle-end') {
              html += `<div class="log-entry log-entry-event">${evBranch}${e.text}</div>`;
            }
          });
        });
      }

      el.innerHTML = html || '<p style="opacity:0.5">No events yet.</p>';
    }
  }

  // ── Campaign tab renderer (#808) ─────────────────────────────────────────
  function renderCampaignTab(el) {
    if (!G.campaign || G.campaign.length === 0) {
      el.innerHTML = '<p style="opacity:0.5">No campaign battles yet.</p>';
      return;
    }
    renderCampaignTab._subIdx = renderCampaignTab._subIdx ?? 0;
    const idx = Math.min(renderCampaignTab._subIdx, G.campaign.length - 1);

    // Sub-tab buttons: "Campaign 1", "Campaign 2", …
    let subTabHtml = `<div id="campaign-sub-tabs" class="ts-tabs ts-underline">`;
    G.campaign.forEach((_, i) => {
      subTabHtml += `<button class="ts-tab${i === idx ? ' ts-tab-active' : ''}" data-cidx="${i}">Campaign ${i + 1}</button>`;
    });
    subTabHtml += `</div>`;

    // Table for the selected campaign battle
    const rec = G.campaign[idx];
    let tableHtml = `<div style="font-size:0.85em;opacity:0.7;margin-bottom:6px">${rec.battleName}</div>
      <table class="scoreboard-table"><thead><tr>
        <th>#</th><th>Team</th><th>Score</th><th>Rewards</th><th>Final Cash</th>
      </tr></thead><tbody>`;
    rec.results.forEach(r => {
      const rankLabel = r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : r.rank;
      tableHtml += `<tr>
        <td style="text-align:center">${rankLabel}</td>
        <td style="color:${r.colour};font-weight:bold">${r.name}</td>
        <td>${r.score}</td>
        <td>$${(r.totalRewards || 0).toLocaleString()}</td>
        <td>$${r.finalCash.toLocaleString()}</td>
      </tr>`;
    });
    tableHtml += '</tbody></table>';

    el.innerHTML = subTabHtml + tableHtml;

    // Wire sub-tab clicks
    el.querySelectorAll('#campaign-sub-tabs .ts-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        renderCampaignTab._subIdx = parseInt(btn.dataset.cidx, 10);
        renderCampaignTab(el);
      });
    });
  }

  // ── Campaign continue dialog (#807) ──────────────────────────────────────
  function openCampaignContinueDialog() {
    const nextName = generateBattleName(G.terrainProfile);
    document.getElementById('campaign-cont-name').textContent = nextName;
    // Store generated name so "Yes" can use it
    document.getElementById('campaign-yes-btn').dataset.battleName = nextName;
    document.getElementById('campaign-cont-overlay').classList.remove('hidden');
  }

  function continueCampaign(nextBattleName) {
    // 1. Record the completed battle
    const sorted = G.players.slice().sort((a, b) => b.score - a.score);
    G.campaign.push({
      num:        G.campaign.length + 1,
      battleName: G.battleName,
      results:    sorted.map((p, rank) => ({
        rank:         rank + 1,
        name:         p.name,
        colour:       p.colour,
        score:        p.score,
        totalRewards: p.totalRewards || 0,
        finalCash:    p.cash,
      })),
    });
    G.campaignActive = true;
    renderCampaignTab._subIdx = G.campaign.length - 1;  // show newest when Campaign tab opens

    // 2. Close both overlays
    document.getElementById('campaign-cont-overlay').classList.add('hidden');
    document.getElementById('log-overlay').classList.add('hidden');

    // 3. Stop current loop, clear pause
    stopGameLoop();
    resumeGame();

    // 4. Fade to black (#807)
    const fadeEl = document.getElementById('fade-overlay');
    fadeEl.classList.add('fading-out');

    setTimeout(() => {
      // 5. Reset game state for new campaign battle
      G.battleName  = nextBattleName;
      G.round       = 1;
      G.battleLog       = [];
      G.battleOver      = false;
      G.roundSnapshots  = [];
      G.killedThisRound = [];
      G.activeMines = [];
      G.destroyedHulls = [];
      G.supplyCrates   = [];
      G.lootBoxes      = [];
      G.floatingDamageNumbers = [];
      G.killCount      = 0;
      G.killReward     = 1000;
      G.roundPurchases = {};
      G.priceInflationRound = 0;
      G.noHitRoundCount = 0;    // #812
      G.fastFinish      = false; // #812
      document.getElementById('fast-finish-banner').classList.add('hidden');
      document.getElementById('settings-btn').disabled = false;

      // Reinitialise players from same playerDefs — fresh cash and inventory
      const nPlayers = playerDefs.length;
      G.maxTanksOnScreen = Math.floor(12 / nPlayers) * nPlayers;
      const spriteIds  = Object.keys(TANK_SPRITES);
      const totalSlots = playerDefs.reduce((s, def) => s + (def.tanks || G.tanksPerPlayer), 0);
      const namePool   = shuffleArray(TANK_NAMES).slice(0, Math.min(totalSlots, TANK_NAMES.length));
      let nameIdx = 0;

      G.players = playerDefs.map((def, i) => {
        const pi    = def.primaryIdx ?? i % COLOUR_PALETTE.length;
        const vi    = def.variantIdx ?? 0;
        const slots = def.tanks || G.tanksPerPlayer;
        const p = {
          id:              i,
          name:            def.name || `Team ${i + 1}`,
          aiType:          def.type !== 'human' ? def.type : null,
          primaryIdx:      pi,
          variantIdx:      vi,
          colour:          resolvedColour(pi, vi),
          lives:           slots,
          totalTanks:      slots,
          cash:            G.campaignStartCash,
          inventory:       Shop.initialInventory(),
          score:           0,
          totalRewards:    0,
          killHistory:     [],
          aiMemory:        {},
          lastAttacker:    null,
          _preferredTarget: null,
          activeChuteId:   null,
          chuteUsedThisTurn: false,
          canBuyWeapons:   def.canBuyWeapons !== false,
          canBuyEquipment: def.canBuyEquipment !== false,
          shield:          0,
          deflector:       false,
          shieldStrength:  0,
          activeShieldId:  null,
          burning:         false,
          tankRoster:      [{ x: 0, y: 0, hp: 100, alive: true, angle: 90, power: 50,
                              weaponId: 'baby-missile', shieldStrength: 0, activeShieldId: null, shield: 0 }],
          activeTankIdx:   0,
          tankNames:       Array.from({ length: slots }, () => namePool[nameIdx++ % namePool.length]),
          tankSpriteId:    spriteIds[Math.floor(Math.random() * spriteIds.length)],
        };
        wirePlayerAccessors(p);
        return p;
      });

      G.battleStats = G.players.map((p, i) => ({
        playerId: i,
        shotsFired: 0, shotsDealtDamage: 0, shotsSelfDamage: 0,
        totalDamageDealt: 0, totalSelfDamage: 0,
        highestSingleShot: 0, overkillDamage: 0,
        humanKills: 0, aiKills: 0,
        turnsPlayed: 0, moneySpent: 0,
        interestEarned: 0, killEarnings: 0,
        weaponUseCounts: {}, weaponDamageTotals: {},
        fallDamageReceived: 0, distanceDriven: 0,
        parachutesDeployed: 0, longestKillDistance: 0,
      }));
      giveStarterPack(G.campaignPackBudget);

      // Fresh background
      generateBackground();
      G.staticBgClouds = generateStaticBgClouds(G.canvas);

      // 6. Start the new battle
      const _dm = document.getElementById('dev-menu');
      if (_dm) { delete _dm.dataset.positioned; _dm.style.left = ''; _dm.style.top = ''; }
      weaponTuning?.newBattle();
      startGameLoop();
      startRound();

      // 7. Fade battlefield in (#809)
      requestAnimationFrame(() => fadeEl.classList.remove('fading-out'));
    }, 2000);
  }

  // ── Statistics tab renderer (#432) ───────────────────────────────────────
  function renderStatisticsTab() {
    const stats = G.battleStats;
    if (!stats || stats.length === 0) {
      return '<p style="opacity:0.5">No statistics available yet.</p>';
    }

    // State stored on the function
    if (renderStatisticsTab._teamIdx === undefined) renderStatisticsTab._teamIdx = 0;
    const teamCount = G.players.length;
    const idx = ((renderStatisticsTab._teamIdx % teamCount) + teamCount) % teamCount;
    renderStatisticsTab._teamIdx = idx;

    const p = G.players[idx];
    const s = stats[idx];
    if (!s) return '<p style="opacity:0.5">No data for this team.</p>';

    // Derived stats
    const accuracy = s.shotsFired > 0 ? Math.round(s.shotsDealtDamage / s.shotsFired * 100) : 0;
    const avgTurnDmg = s.turnsPlayed > 0 ? Math.round(s.totalDamageDealt / s.turnsPlayed) : 0;
    const avgShotDmg = s.shotsDealtDamage > 0 ? Math.round(s.totalDamageDealt / s.shotsDealtDamage) : 0;
    const netProfit = (s.killEarnings || 0) + (s.interestEarned || 0) - (s.moneySpent || 0);

    let favWeapon = '—', mostDmgWeapon = '—';
    if (s.weaponUseCounts) {
      const e = Object.entries(s.weaponUseCounts).sort((a,b) => b[1]-a[1]);
      if (e.length) { const w = Weapons.get(e[0][0]); favWeapon = w ? w.name : e[0][0]; }
    }
    if (s.weaponDamageTotals) {
      const e = Object.entries(s.weaponDamageTotals).sort((a,b) => b[1]-a[1]);
      if (e.length) { const w = Weapons.get(e[0][0]); mostDmgWeapon = w ? w.name : e[0][0]; }
    }

    const dollar = v => `$${Number(v).toLocaleString()}`;
    const pct = v => `${v}%`;
    const m = v => `${v} m`;

    function row(label, value) {
      if (value === 0 || value === '—' || value === null || value === undefined) return '';
      return `<tr><td class="stat-label">${label}</td><td class="stat-val">${value}</td></tr>`;
    }
    function section(title, rows) {
      const r = rows.filter(Boolean).join('');
      if (!r) return '';
      return `<tr class="stats-section-header"><td colspan="2">${title}</td></tr>${r}`;
    }

    // Build vertical team tab list (#504 — replaces ◀▶ arrows)
    const teamTabs = G.players.map((pl, i) =>
      `<button class="sg-vt sg-vt-border stats-team-tab${i === idx ? ' active' : ''}" data-team-idx="${i}" style="${i === idx ? `color:${pl.colour}` : ''}">${pl.name}</button>`
    ).join('');

    const html = `
      <div class="stats-layout">
        <div class="sg-vtabs sg-vtabs-border stats-team-tabs" id="stats-team-tabs">
          ${teamTabs}
        </div>
        <div class="stats-panel-content" id="stats-panel-content">
          <table class="stats-single-table">
            <tbody>
              ${section('Combat Accuracy', [
                row('Shot Accuracy', pct(accuracy)),
                row('Direct Hit Count', s.shotsDealtDamage),
                row('Friendly Fire %', s.shotsFired > 0 ? pct(Math.round((s.shotsSelfDamage||0)/s.shotsFired*100)) : null),
                row('Longest Kill Distance', s.longestKillDistance ? m(s.longestKillDistance) : null),
              ])}
              ${section('Damage', [
                row('Total Damage Dealt', s.totalDamageDealt),
                row('Avg Turn Damage', avgTurnDmg),
                row('Avg Shot Damage', avgShotDmg),
                row('Highest Single Shot', s.highestSingleShot),
                row('Overkill Damage', s.overkillDamage),
              ])}
              ${section('Self & Friendly', [
                row('Total Self-Inflicted Damage', s.totalSelfDamage),
              ])}
              ${section('Kills', [
                row('Human Kills', s.humanKills),
                row('AI Kills', s.aiKills),
              ])}
              ${section('Flying Craft', [
                row('Planes Shot Down', s.planesShot),
                row('Balloons Shot Down', s.balloonsShot),
                row('Alien Craft Shot Down', s.aliensShot),
                row('Banners Shot Down', s.bannersShot),
              ])}
              ${section('Economy', [
                row('Kill Earnings', dollar(s.killEarnings||0)),
                row('Interest Earned', dollar(s.interestEarned||0)),
                row('Money Spent', dollar(s.moneySpent||0)),
                row('Net Profit', dollar(netProfit)),
              ])}
              ${section('Field', [
                row('Turns Played', s.turnsPlayed),
                row('Shots Fired', s.shotsFired),
                row('Distance Driven', s.distanceDriven ? m(s.distanceDriven) : null),
                row('Parachutes Deployed', s.parachutesDeployed),
                row('Fall Damage Taken', s.fallDamageReceived),
              ])}
              ${section('Weapons', [
                row('Favourite Weapon', favWeapon !== '—' ? favWeapon : null),
                row('Most Damaging Weapon', mostDmgWeapon !== '—' ? mostDmgWeapon : null),
              ])}
            </tbody>
          </table>
        </div>
      </div>
    `;
    return html;
  }

  function buildLogMarkdown() {
    const date = new Date().toLocaleString();

    // Campaign header — wrap the whole export when a campaign is active (#816)
    const inCampaign = G.campaignActive || G.campaign.length > 0;
    let md = '';
    if (inCampaign) {
      md += `# Campaign\n\n*${date}*\n\n`;
      md += `## Battle — ${G.battleName || 'Battle'}\n\n`;
    } else {
      md += `# ${G.battleName || 'Battle'}\n\n*${date}*\n\n`;
    }

    // Final scoreboard — sorted by score, with rank column
    md += '### Final Scoreboard\n\n';
    md += '| Rank | Player | Score | Kills | Cash |\n|---|---|---|---|---|\n';
    const sbSorted = G.players.slice().sort((a, b) => b.score - a.score);
    sbSorted.forEach((p, rank) => {
      const kills = G.battleLog.filter(e => e.type === 'kill' && e.killerLabel && e.killerLabel.startsWith(p.name)).length;
      md += `| ${rank + 1} | ${p.name} | ${p.score} | ${kills} | $${p.cash} |\n`;
    });

    // Battle log — Campaign → Battle → Round → Turn hierarchy (#816)
    md += '\n### Battle Log\n\n';

    // Group events by round, then turn (using Map to preserve insertion order)
    const rounds = new Map();
    G.battleLog.forEach(e => {
      if (e.type === 'round-start') return;
      const r = e.round ?? 0;
      const t = e.turn  ?? 0;
      if (!rounds.has(r)) rounds.set(r, new Map());
      const turns = rounds.get(r);
      if (!turns.has(t)) turns.set(t, []);
      turns.get(t).push(e);
    });

    for (const [r, turns] of rounds) {
      md += `#### Round ${r}\n\n`;
      for (const [t, events] of turns) {
        // Find the turn-start event to get the active player name
        const tsEv = events.find(e => e.type === 'turn-start');
        const turnLabel = tsEv ? `**${tsEv.playerName}**` : `Turn ${t}`;
        md += `##### Turn ${t} — ${turnLabel}\n\n`;

        // Render all events except turn-start
        events.forEach(e => {
          if (e.type === 'turn-start') return;
          if (e.type === 'shot') {
            const tankSuffix = e.tankName ? ` (${e.tankName})` : '';
            const params = ` · ${Math.round(e.angleDeg <= 90 ? e.angleDeg : 180 - e.angleDeg)}° · pwr ${Math.round(e.power)}`;
            if (e.weaponName === 'Skip') {
              md += `- *${e.playerName}${tankSuffix} skips turn*\n`;
            } else {
              md += `- Shot fired: ${e.weaponName}${params}\n`;
            }
          } else if (e.type === 'damage') {
            const tankSuffix = e.victimTank ? ` (${e.victimTank})` : '';
            md += `- Hit **${e.victimPlayer}${tankSuffix}**: −${e.hpLost} HP\n`;
          } else if (e.type === 'fall-damage') {
            const tankSuffix = e.tankName ? ` (${e.tankName})` : '';
            md += `- **${e.playerName}${tankSuffix}** fell ${e.fallDistM} m: −${e.hpLost} HP\n`;
          } else if (e.type === 'craft-damage') {
            const tankSuffix = e.victimTank ? ` (${e.victimTank})` : '';
            md += `- **${e.victimPlayer}${tankSuffix}** hit by alien laser: −${e.hpLost} HP\n`;
          } else if (e.type === 'kill') {
            const tankSuffix = e.victimTank ? ` (${e.victimTank})` : '';
            md += `- **${e.victimPlayer}${tankSuffix}** destroyed by ${e.killerLabel}\n`;
          } else if (e.type === 'repair-kit') {
            const tankSuffix = e.tankName ? ` (${e.tankName})` : '';
            md += `- Repair kit used: **${e.playerName}${tankSuffix}** +${e.hpGained} HP\n`;
          } else if (e.type === 'shield-raise') {
            const tankSuffix = e.tankName ? ` (${e.tankName})` : '';
            md += `- Shield raised: **${e.playerName}${tankSuffix}**\n`;
          } else if (e.type === 'battle-end') {
            md += `\n*${e.text}*\n`;
          }
        });
        md += '\n';
      }
    }

    // Team statistics — per round, winner order (#821)
    if (G.roundSnapshots && G.roundSnapshots.length > 0) {
      md += '\n### Team Statistics\n\n';
      // Teams listed in winner order (highest final score first)
      const winnerOrder = G.players.slice().sort((a, b) => b.score - a.score).map(p => p.name);
      const roundNums   = G.roundSnapshots.map(s => s.round);
      // Header
      md += '| Team |';
      roundNums.forEach(r => { md += ` Rd ${r} Score | Rd ${r} Kills | Rd ${r} Lost | Rd ${r} Cash |`; });
      md += '\n|---|';
      roundNums.forEach(() => { md += '---|---|---|---|'; });
      md += '\n';
      // One row per team
      winnerOrder.forEach(teamName => {
        md += `| **${teamName}** |`;
        let prevScore = 0;
        roundNums.forEach(r => {
          const snap  = G.roundSnapshots.find(s => s.round === r);
          const pSnap = snap ? snap.players.find(p => p.name === teamName) : null;
          if (pSnap) {
            const scoreDelta = pSnap.score - prevScore;
            prevScore = pSnap.score;
            md += ` ${scoreDelta >= 0 ? '+' : ''}${scoreDelta} | ${pSnap.kills} | ${pSnap.tanksLost} | $${pSnap.cash.toLocaleString()} |`;
          } else {
            md += ' — | — | — | — |';
          }
        });
        md += '\n';
      });
    }

    return md;
  }

  // ── Round lifecycle ───────────────────────────────────────────────────────
  function startRound() {
    document.getElementById('round-end-overlay').classList.add('hidden');

    // Cancel any in-flight fall animations from the previous round so they
    // don't continue updating now-stale tank objects during bombardment.
    G.fallers.forEach(f => { f.done = true; });
    G.fallers = [];
    G.shockwaves = [];
    G.craterSmoke = [];

    G.wind = randomInitialWind();
    G.killedThisRound = [];
    G.activeMines     = [];
    // Decay persistent battlefield entities at round start (#369)
    decayDestroyedHulls();
    decaySupplyCrates();
    decayLootBoxes();
    // Progressive (rounds): update kill reward each round
    if (G.rewardMode === 'progressive-rounds') {
      G.killReward = Math.min(1000 + (G.round - 1) * 100, 5000);
    }
    initParticles();
    G.balloons        = [];
    G.nextCraftSpawnAt = 0;         // first craft of each round appears promptly (#273)
    G.dropCrates      = [];
    G.floatingMessages = [];
    G.floatingDamageNumbers = [];

    // Build tank rosters for each living player
    const numLivingPlayers = G.players.filter(p => p.lives > 0).length;
    G.players.forEach(p => {
      if (p.lives > 0) {
        const slots = Math.max(1, Math.min(p.lives, Math.floor(G.maxTanksOnScreen / (numLivingPlayers || 1))));
        const prevRoster = p.tankRoster || [];
        p.tankRoster = Array.from({ length: slots }, (_, si) => ({
          physics: TANK_PROFILE,
          // Dev Mode (#523): random starting HP when G.dev_randomHealth is true
          x: 0, y: 0, hp: (G.devMode && G.dev_randomHealth) ? (10 + Math.floor(Math.random() * 91)) : 100, alive: true,
          angle:    prevRoster[si]?.angle    ?? 90,
          power:    prevRoster[si]?.power    ?? 50,
          weaponId: prevRoster[si]?.weaponId || 'baby-missile',
          name: (p.tankNames && p.tankNames[si]) || `Tank ${si + 1}`,
          // Per-tank shield — persists across rounds (#271)
          shieldStrength: prevRoster[si]?.shieldStrength ?? 0,
          activeShieldId: prevRoster[si]?.activeShieldId ?? null,
          shield:         prevRoster[si]?.shieldStrength ?? 0,
        }));
        p.activeTankIdx = 0;
        p.deflector = false; p.burning = false; p._deathProcessed = false;
      } else {
        p.tankRoster = [{ x: 0, y: 0, hp: 0, alive: false, angle: 90, power: 50, weaponId: 'baby-missile', name: '—' }];
        p.activeTankIdx = 0;
      }
    });

    // Reset turn cycle tracking
    G.turnCycle          = 1;
    G.turnsThisCycle     = 0;
    G.turnNum            = 0;   // reset per-round turn counter (#814)
    G.livingAtCycleStart = G.players.filter(p => p.lives > 0).length;

    Terrain.generate(G.canvas.width, G.canvas.height, G.terrainProfile);
    G.terrain_charred = new Uint8Array(G.canvas.width);
    G.diedThisTurn = [];
    placeRanks();

    redraw();

    // Build round play order (#769): random shuffle or creation order, skipping dead players.
    // Practice Target teams are skipped dynamically in advanceToLivingPlayer.
    const _livingIdx = G.players.map((_, idx) => idx).filter(idx => G.players[idx].lives > 0);
    G.roundPlayOrder = G.playingOrder === 'fixed'
      ? [..._livingIdx]
      : shuffleArray([..._livingIdx]);
    G.roundPlayIdx = 0;
    if (G.roundPlayOrder.length > 0) {
      G.activeIdx = G.roundPlayOrder[0];
      // Round 1: also pick a random starting tank for the opening player.
      if (G.round === 1) {
        const sp = G.players[G.activeIdx];
        const aliveRoster = sp.tankRoster ? sp.tankRoster.filter(t => t.alive && t.hp > 0) : [];
        if (aliveRoster.length > 0) {
          sp.activeTankIdx = sp.tankRoster.indexOf(
            aliveRoster[Math.floor(Math.random() * aliveRoster.length)]
          );
        }
      }
    } else {
      G.activeIdx = 0;
    }

    // ── Fast-finish activation (#812) ────────────────────────────────────────
    // Activate when no human player is alive and no damage occurred for 10+ rounds.
    if (!G.fastFinish && G.noHitRoundCount > 10) {
      const hasHuman = G.players.some(p => p.lives > 0 && p.aiType === null);
      if (!hasHuman) {
        G.fastFinish = true;
        document.getElementById('fast-finish-banner').classList.remove('hidden');
        document.getElementById('settings-btn').disabled = true;
      }
    }

    // ── Fast-finish: deduct 10 HP from every living tank at round start (#812) ──
    if (G.fastFinish) {
      G.players.forEach(p => {
        if (p.lives <= 0) return;
        p.tankRoster.forEach(tank => {
          if (!tank.alive || tank.hp <= 0) return;
          tank.hp -= 10;
          // Tanks at <= 0 HP are eliminated via the normal death path at turn start.
        });
      });
    }

    logEvent('round-start', { roundNum: G.round });

    if (G.postApocalypse) {
      // Ensure no fall animations are still running when bombardment starts —
      // bombs will reshape the terrain and any in-progress fallers would use stale positions.
      G.fallers.forEach(f => { f.done = true; });
      G.fallers = [];
      if (G.droppers) { G.droppers.forEach(d => { d.done = true; }); G.droppers = []; }
      snapTanksToTerrain();
      beginBombardment(() => {
        // After bombardment, snap tanks to new terrain then start the drop-in phase.
        snapTanksToTerrain();
        redraw();
        beginBuyPhase();
      });
      return;
    }

    beginBuyPhase();
  }

  function placeRanks() {
    // Only place players who still have tanks
    const active = G.players.filter(p => p.lives > 0);
    const margin = G.canvas.width * 0.08;
    const usableWidth = G.canvas.width - margin * 2;

    if (G.dropOrder === 'random') {
      // Flatten all alive tanks, assign evenly-spaced x positions, then shuffle
      const allTanks = [];
      active.forEach(p => p.tankRoster.forEach(t => { if (t.alive) allTanks.push(t); }));
      const total = allTanks.length;
      const positions = Array.from({ length: total }, (_, i) =>
        margin + usableWidth * (i + 1) / (total + 1)
      );
      for (let i = positions.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [positions[i], positions[j]] = [positions[j], positions[i]];
      }
      allTanks.forEach((t, i) => {
        t.x = positions[i];
        t.y = Terrain.groundAt(t.x);
        t.angle = t.x < G.canvas.width / 2 ? 15 : 165;
      });
      return;
    }

    // Grouped (default): each player gets an equal zone of the battlefield
    const n = active.length;
    active.forEach((p, i) => {
      const zoneStart = margin + (usableWidth / n) * i;
      const zoneEnd   = margin + (usableWidth / n) * (i + 1);
      const zoneW     = zoneEnd - zoneStart;
      const rosterCount = p.tankRoster.filter(t => t.alive).length;

      p.tankRoster.forEach((t, ti) => {
        if (!t.alive) return;
        // Space tanks evenly within the player's zone
        const spacing = zoneW / (rosterCount + 1);
        const aliveIdx = p.tankRoster.slice(0, ti + 1).filter(tt => tt.alive).length;
        t.x = zoneStart + spacing * aliveIdx;
        t.y = Terrain.groundAt(t.x);
        t.angle = t.x < G.canvas.width / 2 ? 15 : 165;
      });
    });
  }

  // ── Buy phase ─────────────────────────────────────────────────────────────
  function beginBuyPhase() {
    // AI auto-buys; humans can open the shop manually via the Shop button
    G.players.filter(p => p.lives > 0 && p.aiType).forEach(p => autoBuy(p));
    // Reset round purchases for inflation tracking
    G.roundPurchases = {};
    // Jump straight to drop phase — human players use the Shop button during aim
    beginDropPhase();
  }

  function autoBuy(player) {
    const aiType = player.aiType || 'recruit';

    // ── Budget ──────────────────────────────────────────────────────────────
    // Berserker spends everything; others spend up to 30%–50% of cash
    let budget;
    if (aiType === 'berserker') {
      budget = player.cash; // spends ALL available funds
    } else if (aiType === 'marksman') {
      budget = Math.floor(player.cash * 0.4); // conservative — quality over quantity
    } else if (aiType === 'grunt' || aiType === 'wrecker') {
      budget = Math.floor(player.cash * 0.35);
    } else {
      budget = Math.floor(player.cash * 0.3);
    }

    let spent = 0;

    // ── Helper: attempt to buy up to `maxQty` of a weapon id ────────────────
    // Note: Shop.buy() deducts from player.cash directly; `spent` tracks total
    // spent by autoBuy so we can enforce the budget ceiling.
    // Respects #337 canBuyWeapons / canBuyEquipment toggles.
    function tryBuy(id, maxQty) {
      maxQty = maxQty || 1;
      const w = Weapons.get(id);
      if (!w) return;
      if (w.utility && player.canBuyEquipment === false) return; // #337
      if (!w.utility && player.canBuyWeapons === false) return;  // #337
      const price = Weapons.getPrice(id);
      if (!price || price <= 0) return;
      let bought = 0;
      while (bought < maxQty && spent + price <= budget && player.cash >= price) {
        if (Shop.buy(player, id)) { spent += price; bought++; }
        else break;
      }
    }

    // ── Helper: pick one weapon from a list and buy it ──────────────────────
    function buyFromList(ids, maxQty) {
      // filter to items within remaining budget and player can actually afford
      const remaining = budget - spent;
      const affordable = ids.filter(id => {
        const w = Weapons.get(id);
        if (!w) return false;
        if (w.utility && player.canBuyEquipment === false) return false; // #337
        if (!w.utility && player.canBuyWeapons === false) return false;  // #337
        return Weapons.getPrice(id) <= remaining && Weapons.getPrice(id) <= player.cash;
      });
      if (!affordable.length) return;
      const id = affordable[Math.floor(Math.random() * affordable.length)];
      tryBuy(id, maxQty || 1);
    }

    // ── All-personality Armageddon chance ────────────────────────────────────
    const armageddonChance = aiType === 'berserker' ? 0.08 : 0.03 + Math.random() * 0.02;
    if (Math.random() < armageddonChance) {
      tryBuy('nuke-xl', 1);
    }

    // ── Per-personality buying ───────────────────────────────────────────────
    if (aiType === 'grunt') {
      // Mid-range direct damage; shield if HP < 50 (60% chance)
      const directWeapons = ['missile', 'nuke-sm', 'roller-m', 'roller-s', 'mirv-3-light'];
      for (let i = 0; i < 3; i++) buyFromList(directWeapons, 2);
      if (player.hp < 50 && Math.random() < 0.6) {
        tryBuy('shield', 1);
        if (!player.inventory['shield']) tryBuy('one-hit-wonder', 1);
      }

    } else if (aiType === 'ricochet') {
      // Weapon choice conditional on bounce walls (#357)
      if (G.shotWrap === 'bounce') {
        // With bouncy walls: stock up on bounce rounds + HEAT
        tryBuy('bounce-round', 4);
        tryBuy('bounce-round', 2); // second attempt for more
        const wallWeapons = ['missile', 'nuke-sm'];
        buyFromList(wallWeapons, 1);
      } else {
        // No bounce walls: rollers, napalm, small nukes (skip large nukes, MIRVs)
        const indirectWeapons = ['roller-s', 'roller-m', 'napalm-s', 'napalm', 'nuke-sm'];
        for (let i = 0; i < 3; i++) buyFromList(indirectWeapons, 2);
      }
      if (player.hp < 60 && Math.random() < 0.5) {
        tryBuy('shield', 1);
        if (!player.inventory['shield']) tryBuy('one-hit-wonder', 1);
      }

    } else if (aiType === 'recruit') {
      // Semi-random, weighted toward cheaper items; shield ~25% regardless of HP
      const cheapWeapons = ['missile', 'roller-s', 'bounce-round', 'tracer',
                            'napalm-s', 'dirt-ball-s', 'sweeper-s'];
      for (let i = 0; i < 4; i++) buyFromList(cheapWeapons, 2);
      if (Math.random() < 0.25) {
        tryBuy('one-hit-wonder', 1);
        if (!player.inventory['one-hit-wonder']) tryBuy('shield', 1);
      }

    } else if (aiType === 'wildcard') {
      // Always buy fuel (up to 2) and parachutes (up to 2) for movement options (#361)
      if ((player.inventory['fuel'] || 0) < 2) tryBuy('fuel', 2);
      if ((player.inventory['chute-standard'] || 0) < 2) tryBuy('chute-standard', 2);
      // Weapon choice depends on shot mode and bounce walls
      if (Math.random() < 0.5) {
        if (G.shotWrap === 'bounce') tryBuy('bounce-round', 3);
        const ricWeapons = ['missile', 'nuke-sm', 'roller-s'];
        buyFromList(ricWeapons, 1);
      } else {
        const directWeapons = ['missile', 'nuke-sm', 'roller-m', 'mirv-3-light', 'napalm-s'];
        for (let i = 0; i < 3; i++) buyFromList(directWeapons, 2);
      }
      if (player.hp < 55 && Math.random() < 0.4) {
        tryBuy('shield', 1);
        if (!player.inventory['shield']) tryBuy('one-hit-wonder', 1);
      }

    } else if (aiType === 'berserker') {
      // Chaos weapons: MIRVs, Bettys, Dirty Dans, rollers, napalm (#358)
      const chaosWeapons = [
        'mirv-3-light', 'mirv-3-heavy', 'mirv-5-light', 'dirty-dan-1', 'dirty-dan-2',
        'dirty-dan-carpet-1', 'betty-s', 'betty-l', 'betty-chain',
        'roller-s', 'roller-m', 'napalm-s', 'napalm', 'napalm-l', 'missile',
      ];
      for (let i = 0; i < 20 && spent < budget; i++) {
        buyFromList(chaosWeapons, 2);
      }
      // 40% chance to buy a random equipment item (parachutes, repair kit, fuel — no shields)
      if (Math.random() < 0.40) {
        const equipPool = ['chute-standard', 'chute-standard', 'repair-kit', 'fuel'];
        const pick = equipPool[Math.floor(Math.random() * equipPool.length)];
        tryBuy(pick, 1);
      }

    } else if (aiType === 'wrecker') {
      // ~30% of budget on terrain weapons, 70% on direct damage; shield if HP < 45 (50%)
      const terrainBudget = Math.floor(budget * 0.3);

      const terrainWeapons = ['dirt-ball-s', 'dirt-ball-l', 'mud-bomb-s', 'digger-1', 'digger-2'];
      const savedBudget = budget;
      budget = terrainBudget; // temporarily cap budget for terrain phase
      for (let i = 0; i < 3; i++) buyFromList(terrainWeapons, 2);
      budget = savedBudget; // restore

      const directWeapons = ['missile', 'nuke-sm', 'roller-m', 'roller-s', 'mirv-3-light'];
      for (let i = 0; i < 3; i++) buyFromList(directWeapons, 2);

      if (player.hp < 45 && Math.random() < 0.5) {
        tryBuy('shield', 1);
        if (!player.inventory['shield']) tryBuy('one-hit-wonder', 1);
      }

    } else if (aiType === 'marksman') {
      // Quality over quantity: HEAT + nukes only; no MIRVs/terrain/napalm/rollers (#359)
      const qualityWeapons = ['missile', 'nuke-sm', 'nuke'];
      for (let i = 0; i < 2; i++) buyFromList(qualityWeapons, 1);
      // Very occasional FSC (~15% chance)
      if (Math.random() < 0.15) tryBuy('fsc-spotter', 1);
      if (player.hp < 40 && Math.random() < 0.7) {
        tryBuy('shield-2', 1);
        if (!player.inventory['shield-2']) tryBuy('shield', 1);
      }

    } else {
      // Fallback: original simple logic (respects #337 toggles)
      const list = Weapons.shopList().filter(w => {
        if (w.utility) return player.canBuyEquipment !== false; // #337
        return player.canBuyWeapons !== false; // #337
      }).filter(w => w.cost <= budget);
      list.sort((a, b) => b.cost - a.cost);
      for (const w of list) {
        if (spent + w.cost > budget) continue;
        if (Shop.buy(player, w.id)) spent += w.cost;
      }
    }
  }

  function openShopForPlayer(player) {
    // Save current aim state to active tank before shop opens (#200)
    const activeTank = player.tankRoster[player.activeTankIdx];
    if (activeTank) {
      activeTank.angle = G.aimInternal;
      activeTank.power = parseInt(document.getElementById('power').value, 10) || activeTank.power;
      activeTank.weaponId = document.getElementById('weapon-select').value || activeTank.weaponId;
    }
    const bnEl = document.getElementById('shop-battle-name');
    if (bnEl) bnEl.textContent = G.battleName || '';
    pauseGame();
    Shop.open(player, () => {
      // After shop closes, re-show HUD
      resumeGame();
      showHUD();
    }, (weaponId, qty) => {
      // Track purchases for price inflation
      G.roundPurchases[weaponId] = (G.roundPurchases[weaponId] || 0) + qty;
      // Track money spent (#382)
      if (qty > 0) {
        const price = Weapons.getPrice(weaponId);
        trackStat(player.id, 'moneySpent', price * qty);
      }
    });
  }

  // ── Parachute priority order — best first (#618, #616) ──────────────────────
  const CHUTE_PRIORITY_ORDER = [
    'chute-smart-deluxe',
    'chute-deluxe',
    'chute-smart',
    'chute-standard',
    'chute-emergency',
  ];

  // Returns the ID of the best available parachute in the player's inventory,
  // or null if none are available (#618).
  function selectBestChute(player) {
    return CHUTE_PRIORITY_ORDER.find(id => player.inventory[id] > 0) ?? null;
  }

  // ── Parachute drop-in phase ───────────────────────────────────────────────
  const DROP_FLAVOUR = [
    'LET THE GAMES BEGIN!',
    'THE BATTLE IS ABOUT TO START!',
    'PREPARE FOR BATTLE!',
    'INCOMING!',
    'LOCK AND LOAD!',
    'CHOOSE YOUR TARGETS WISELY.',
    'MAY THE BEST TANK WIN!',
    'AIRBORNE ASSAULT!',
    'BRACE FOR IMPACT!',
  ];

  function beginDropPhase() {
    G.state = 'DROPPING';
    // Hide HUD so it doesn't show simultaneously with the drop-message stripe (#389)
    document.getElementById('hud').classList.add('invisible');
    setTopBarVisible(true);
    updateTopBar();
    // Disable top-bar buttons during opening sequence (#341)
    document.getElementById('log-btn').disabled = true;
    document.getElementById('settings-btn').disabled = true;

    const msg = DROP_FLAVOUR[Math.floor(Math.random() * DROP_FLAVOUR.length)];
    showDropMessage(msg);

    // Position all tanks just above the top of the screen; each will fall to its
    // terrain-computed y position.  placeRanks() already set tank.x and tank.y, so
    // we just need a temporary drop y-coordinate per dropper.
    const active = G.players.filter(p => p.lives > 0);
    let dropIdx = 0;
    G.droppers = [];
    active.forEach(p => {
      p.tankRoster.forEach((tank, ti) => {
        if (!tank.alive) return;
        const startY = -70 - dropIdx * 15;
        tank.y = startY;
        G.droppers.push({
          p,
          tank,
          dropY:        startY,
          vx:           0,
          vy:           0.6,
          wobblePhase:  Math.random() * Math.PI * 2,
          delay:        dropIdx * 18,
          frameCount:   0,
          done:         false,
        });
        dropIdx++;
      });
    });
  }

  function updateDroppers() {
    if (!G.droppers.length) return;

    const windPx    = G.wind * 0.012;  // subtle horizontal drift from wind
    const baseTermV = G.devMode ? (G.dev_chuteTerminalV ?? 3.5) : 3.5; // #525: tunable in Tinker Tools
    const terminalV = baseTermV * (G.shiftHeld ? 3 : 1); // SHIFT held → triple fall speed
    const gravity_d = 0.08;          // px/frame² drop acceleration

    G.droppers.forEach(d => {
      if (d.done) return;

      d.frameCount++;
      if (d.frameCount <= d.delay) return;  // still waiting

      // Accelerate downward, drift sideways with wind + wobble
      d.vy = Math.min(d.vy + gravity_d, terminalV);
      d.vx += (windPx - d.vx) * 0.04;        // lag toward wind speed
      d.wobblePhase += 0.07;

      const tank = d.tank || d.p.tankRoster[d.p.activeTankIdx];
      d.dropY += d.vy;
      tank.x  += d.vx + Math.sin(d.wobblePhase) * 0.4;

      // Clamp x to canvas so wind doesn't push off-screen
      tank.x = Math.max(20, Math.min(G.canvas.width - 20, tank.x));

      const groundY = Terrain.groundAt(tank.x);

      if (d.dropY >= groundY) {
        // Landed — carve a flat pad; position sprite bottom flush with terrain surface (#284, #602)
        const halfW = G.devMode ? (G.dev_padHalfWidth ?? 38) : 38;
        Terrain.flatPad(tank.x, groundY, halfW); // halfWidth 38 → 76px pad for 32px tank; Dev Mode (#523): tunable
        const snapY = Terrain.groundAt(tank.x);
        d.dropY = snapY;
        tank.y  = snapY;
        d.done  = true;
        // Dirt rings + digging sound — tank displaces terrain as it carves a pad (#549)
        spawnPadRings(tank.x, snapY, halfW);
        playSound('dig-pad');
      } else {
        tank.y = d.dropY;
      }
    });

    // All down? Transition to aim phase.
    if (G.droppers.every(d => d.done)) {
      G.droppers = [];
      hideDropMessage();
      beginAimPhase();
    }
  }

  // ── Fall damage system (#613) ─────────────────────────────────────────────
  // Check if any living tanks are now airborne after terrain was carved.
  // Launches each floating tank via the shared airborne physics path
  // (updateAirborneTanks) instead of the old animateFallers loop.
  // Calls done() after all launched tanks have landed.
  function checkFallDamage(done) {
    let fallingCount = 0;

    forEachTank((p, tank) => {
      if (tank.hp <= 0 || !tank.alive) return;
      if (tank.airborne && tank.airborne.fromExplosion) {
        // Tank is already falling from a prior terrain carve — count it here too.
        fallingCount++;
        return;
      }
      if (tank.airborne) return; // tank is airborne for another reason (toss, etc.) — skip
      const groundY = Terrain.groundAt(tank.x);
      if (tank.y < groundY - 2) {
        // Tank is above terrain — launch it via the airborne physics path.
        // Start with vy = 0 (at rest) and let gravity accelerate the fall.
        tank.airborne = {
          vy:            0,
          parachute:     false,
          damageImmune:  false,
          apexY:         tank.y,
          fromExplosion: true, // #613: track for post-fall callback
        };
        fallingCount++;
      }
    });

    if (fallingCount === 0) {
      if (done) done();
      return;
    }

    // Store count and callback in G so updateAirborneTanks can fire done().
    // If snapTanksToTerrainExcludingFallers already registered some of these tanks,
    // reset the count to this scan's total (which includes those tanks) and set done.
    G.postExplosionFallCount = fallingCount;
    G.postExplosionFallDone  = done || null;
  }

  function animateFallers(done) {
    function step() {
      let allDone = true;
      G.fallers.forEach(f => {
        if (f.done) return;
        const tank = f.tank || f.p.tankRoster[f.rosterIdx || f.p.activeTankIdx];
        f.vy += 0.15;
        // #534: cap descent speed to equipped chute's terminalV (Infinity = free fall)
        const chuteTermV = getEquippedChuteTerminalV(f.p);
        if (f.vy > chuteTermV) f.vy = chuteTermV;
        tank.y += f.vy;
        // Track apex: update apexY while tank is still moving upward (#224)
        if (f.vy < 0) f.apexY = Math.min(f.apexY, tank.y);
        const groundY = Terrain.groundAt(tank.x);
        if (tank.y >= groundY) {
          tank.y = groundY;
          f.done = true;
          // Apply fall damage (parachute may reduce)
          const PX_PER_M = G.canvas.width / 1000;
          const fallHeight_m = (groundY - f.apexY) / PX_PER_M;
          const damage = Math.floor(fallHeight_m * (G.gravity / 9.8) * 1.5);
          if (damage > 0 && tank.hp > 0) {
            // Temporarily point activeTankIdx at the falling tank so applyFallDamage works
            const savedIdx = f.p.activeTankIdx;
            if (f.rosterIdx !== undefined) f.p.activeTankIdx = f.rosterIdx;
            const hpBefore = tank.hp;
            f.chuteDeployed = applyFallDamage(f.p, damage);
            f.p.activeTankIdx = savedIdx;
            tank.hp = Math.max(0, tank.hp);
            // #607: floating damage number + HUD refresh
            const actualFallDmg = hpBefore - tank.hp;
            if (actualFallDmg > 0) {
              spawnDamageNumber(tank.x, tank.y - 20, actualFallDmg, false);
              if (f.p === G.players[G.activeIdx]) refreshHpHUD(tank.hp);
              logEvent('fall-damage', { playerName: f.p.name, playerColour: f.p.colour, tankName: tank.name || '', hpLost: actualFallDmg, fallDistM: Math.round((groundY - f.apexY) / (G.canvas.width / 1000)) }); // #814
            }
            if (tank.hp <= 0) {
              tank.hp = 0;
              tank.alive = false;
              // Award kill to last attacker if any
              if (f.p.lastAttacker !== null && f.p.lastAttacker !== undefined) {
                G.killedThisRound.push({ killer: f.p.lastAttacker, victim: f.p.id });
                const killer = G.players.find(k => k.id === f.p.lastAttacker);
                if (killer && killer.id !== f.p.id) {
                  const reward = G.killReward || 1000;
                  killer.cash += reward;
                  if (G.scoreMode === 'money') killer.score += reward;
                  if (G.scoreMode === 'kills') killer.score += 100;
                  G.killCount = (G.killCount || 0) + 1;
                  if (G.rewardMode === 'progressive-kills') {
                    G.killReward = Math.min(1000 + G.killCount * 100, 5000);
                  }
                }
              }
              f.p.killHistory = f.p.killHistory || [];
              f.p.killHistory.push({ killedBy: 'Fall damage', inRound: G.round, inCycle: G.turnCycle });
            }
          }
        } else {
          allDone = false;
        }
      });

      redraw();
      if (allDone) {
        G.fallers = [];
        if (done) done();
      } else {
        requestAnimationFrame(step);
      }
    }
    requestAnimationFrame(step);
  }

  // ── Tank airborne mechanic (#533) ─────────────────────────────────────────
  // Launch a tank upward with the given initial velocity (px/frame, negative = up).
  // Sets tank.airborne and plays the toss sound.
  // { damageImmune: true } skips fall damage on landing (dev Toss action).
  function launchTank(tank, vy, { damageImmune = false } = {}) {
    tank.airborne = {
      vy,            // px/frame, negative = upward
      parachute: false,
      damageImmune,
      apexY: tank.y, // track highest point for fall-damage calculation
    };
    playSound('tank-toss');
  }

  // Called each frame from the game loop while any tanks have tank.airborne set.
  // Applies gravity, moves the tank, deploys parachute on descent, and
  // handles landing with fall damage.
  function updateAirborneTanks() {
    forEachTank((p, tank, ri) => {
      const ab = tank.airborne;
      if (!ab) return;

      // 1. Apply gravity
      ab.vy += G.gravity * 0.02; // scale to per-frame; gravity is in m/s², canvas ~50 px/m

      // 2. Move tank vertically
      tank.y += ab.vy;

      // 3. Track apex (highest point, for fall-damage height)
      if (ab.vy < 0) ab.apexY = Math.min(ab.apexY, tank.y);

      // 4. On descent: attempt parachute deployment and cap terminal velocity
      if (ab.vy > 0 && !ab.parachute) {
        const chuteId = p.activeChuteId;
        const chute   = chuteId ? Weapons.get(chuteId) : null;
        if (chute && (p.inventory[chuteId] > 0)) {
          // Mirror chuteAlways / chuteOnLethal / chuteThreshold deployment rules (#544)
          const PX_PER_M   = G.canvas.width / 1000;
          const heightSoFar = (Terrain.groundAt(tank.x) - ab.apexY) / PX_PER_M;
          const projDamage  = Math.floor(heightSoFar * (G.gravity / 9.8) * 1.5);
          let deploys = false;
          if (chute.chuteAlways) deploys = true;
          if (chute.chuteOnLethal && projDamage >= tank.hp) deploys = true;
          if (chute.chuteThreshold && projDamage / 100 > chute.chuteThreshold) deploys = true;
          if (deploys) {
            ab.parachute = true;
            Shop.consume(p, chuteId);           // decrement inventory (#544)
            trackStat(p.id, 'parachutesDeployed'); // (#544)
            // If active chute is now exhausted, fall back to the best remaining (#616)
            if (!(p.inventory[chuteId] > 0)) {
              p.activeChuteId = selectBestChute(p);
              // Refresh Equipment Screen if it is open (#616)
              const overlay = document.getElementById('equipment-overlay');
              if (overlay && !overlay.classList.contains('hidden')) {
                openEquipmentOverlay(p);
              }
            }
          }
        }
      }

      // 5. If parachute deployed, cap descent to equipped chute's terminal velocity
      if (ab.parachute && ab.vy > 0) {
        const termV = getEquippedChuteTerminalV(p);
        if (ab.vy > termV) ab.vy = termV;
      }

      // 6. Landing check
      const groundY = Terrain.groundAt(tank.x);
      if (tank.y >= groundY) {
        tank.y = groundY;

        if (!ab.damageImmune && tank.hp > 0) {
          const PX_PER_M    = G.canvas.width / 1000;
          const fallHeight_m = (groundY - ab.apexY) / PX_PER_M;
          const damage       = Math.floor(fallHeight_m * (G.gravity / 9.8) * 1.5);
          if (damage > 0) {
            // Temporarily point activeTankIdx at this tank so applyFallDamage works
            const savedIdx = p.activeTankIdx;
            p.activeTankIdx = ri;
            const hpBefore = tank.hp;
            applyFallDamage(p, damage);
            p.activeTankIdx = savedIdx;
            tank.hp = Math.max(0, tank.hp);
            // #607: floating damage number + HUD refresh
            const actualFallDmg = hpBefore - tank.hp;
            if (actualFallDmg > 0) {
              spawnDamageNumber(tank.x, tank.y - 20, actualFallDmg, false);
              if (p === G.players[G.activeIdx]) refreshHpHUD(tank.hp);
              logEvent('fall-damage', { playerName: p.name, playerColour: p.colour, tankName: tank.name || '', hpLost: actualFallDmg, fallDistM: Math.round((groundY - ab.apexY) / (G.canvas.width / 1000)) }); // #814
            }
            if (tank.hp <= 0) {
              tank.hp    = 0;
              tank.alive = false;
              if (p.lastAttacker !== null && p.lastAttacker !== undefined) {
                G.killedThisRound.push({ killer: p.lastAttacker, victim: p.id });
                const killer = G.players.find(k => k.id === p.lastAttacker);
                if (killer && killer.id !== p.id) {
                  const reward = G.killReward || 1000;
                  killer.cash += reward;
                  if (G.scoreMode === 'money') killer.score += reward;
                  if (G.scoreMode === 'kills') killer.score += 100;
                  G.killCount = (G.killCount || 0) + 1;
                  if (G.rewardMode === 'progressive-kills') {
                    G.killReward = Math.min(1000 + G.killCount * 100, 5000);
                  }
                }
              }
              p.killHistory = p.killHistory || [];
              p.killHistory.push({ killedBy: 'Fall damage', inRound: G.round, inCycle: G.turnCycle });
            }
          }
        }

        // Remember whether this tank was an explosion faller before clearing state.
        const wasExplosionFall = !!ab.fromExplosion;

        // Null out airborne state on landing
        tank.airborne = null;

        // ── Slope slide (#589) ──────────────────────────────────────────────
        // If the terrain slope at the tank's midpoint exceeds ±30°, nudge the
        // tank downhill and re-enter the airborne drop so it slides visibly,
        // one frame at a time, until it reaches a shallower spot.
        if (tank.alive && tank.hp > 0) {
          const slopeAngle = Terrain.terrainSlopeAngle(tank.x);
          if (Math.abs(slopeAngle) > 30) {
            // Positive slopeAngle → ground rises to the right → downhill is left (negative dir)
            // Negative slopeAngle → ground rises to the left  → downhill is right (positive dir)
            const dir = slopeAngle > 0 ? -1 : 1;
            const horizMove = G.dev_slideHorizMove ?? 2;
            const nudge     = G.dev_slideNudge     ?? 2;
            tank.x = Math.max(0, Math.min(G.canvas.width - 1, tank.x + dir * horizMove));
            tank.y = Terrain.groundAt(tank.x) - nudge;
            // Re-launch with zero initial velocity — gravity takes over immediately.
            // Preserve fromExplosion so the callback fires only after the final landing.
            tank.airborne = {
              vy:            0,
              parachute:     false,
              damageImmune:  true,  // slide steps don't deal fall damage
              apexY:         tank.y,
              fromExplosion: wasExplosionFall, // #613: carry flag through slide chain
            };
          }
        }
        // ── End slope slide (#589) ──────────────────────────────────────────

        // #613: if this was an explosion faller and it has now fully settled
        // (not re-launched by slope slide), decrement the pending count and
        // fire the done callback when all explosion fallers have landed.
        if (wasExplosionFall && !tank.airborne) {
          G.postExplosionFallCount = (G.postExplosionFallCount || 1) - 1;
          if (G.postExplosionFallCount <= 0) {
            G.postExplosionFallCount = 0;
            const cb = G.postExplosionFallDone;
            G.postExplosionFallDone = null;
            if (cb) cb();
          }
        }
      }
    });
  }

  // ── Aim phase ─────────────────────────────────────────────────────────────
  function beginAimPhase() {
    G.state = 'AIM';
    if (!advanceToLivingPlayer()) return;
    showHUD();
    weaponTuning?.autoOpen(); // #907: auto-open Weapon Tuning panel at the start of each battle
    G.shiftReleaseTime = Date.now(); // #318: trigger 2+1s label fade after drop phase
    G.dropEndTime = Date.now();      // #642: record drop-end so getLabelOpacity can ignore SHIFT key-repeat
  }

  // #636: Advance a player's activeTankIdx to the next alive tank.
  // Starts from activeTankIdx + 1, wraps around, skips dead tanks.
  // No change if only one tank is alive or no tanks are alive.
  function advanceActiveTank(player) {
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

  function canTakeTurn(player) {
    return player.alive && player.lives > 0 && player.aiType !== 'practice-target';
  }

  function advanceToLivingPlayer(cycleTank = false) {
    // Cycle through roundPlayOrder so playing order setting is respected (#769).
    // Fall back to raw player count if roundPlayOrder is empty (guard against bad state).
    const orderLen = G.roundPlayOrder.length > 0 ? G.roundPlayOrder.length : G.players.length;
    for (let tries = 0; tries < orderLen; tries++) {
      const p = G.players[G.activeIdx];
      if (canTakeTurn(p)) {
        if (cycleTank) advanceActiveTank(p);
        if (p.tankRoster) {
          const curTank = p.tankRoster[p.activeTankIdx];
          if (!curTank || !curTank.alive || curTank.hp <= 0) {
            const firstAlive = p.tankRoster.findIndex(t => t.alive && t.hp > 0);
            if (firstAlive >= 0) p.activeTankIdx = firstAlive;
          }
        }
        return true;
      }
      if (G.roundPlayOrder.length > 0) {
        G.roundPlayIdx = (G.roundPlayIdx + 1) % G.roundPlayOrder.length;
        G.activeIdx = G.roundPlayOrder[G.roundPlayIdx];
      } else {
        G.activeIdx = (G.activeIdx + 1) % G.players.length;
      }
    }

    // Only passive teams remain, or no team survived.
    endRound(null);
    return false;
  }

  function showHUD() {
    // #611: unlock the Bottom Bar before updating the turn's controls.
    const hud = document.getElementById('hud');
    hud.inert = false;
    hud.classList.remove('invisible');
    const player = G.players[G.activeIdx];
    if (!player) return;  // #611: guard — should not happen, but don't lock the HUD if it does
    player.chuteUsedThisTurn = false;
    // Auto-select best available parachute at the start of each turn (#618)
    player.activeChuteId = selectBestChute(player);
    G.fscUsedThisTurn    = false;
    G.fscPicking         = false;
    G.fscWeaponId        = null;
    G.teleporterPicking  = false; // safety reset if turn advances while picking (#374)
    G.tankLockedThisTurn = false; // reset repair-kit / fuel turn-lock (#364, #365)
    G.fuelUsedThisTurn   = 0;     // reset fuel use count (#365)
    // ── Turn stat (#382) ─────────────────────────────────────────────────────
    trackStat(player.id, 'turnsPlayed');
    // ── Battle log: record turn start (#814) ─────────────────────────────────
    G.turnNum++;
    const _activeTankForLog = player.tankRoster[player.activeTankIdx];
    logEvent('turn-start', {
      playerName:   player.name,
      playerColour: player.colour,
      tankName:     _activeTankForLog?.name || '',
    });
    // Re-enable top-bar buttons on every AIM start (#341 regression fix)
    document.getElementById('log-btn').disabled = false;
    // Keep Settings disabled during fast-finish mode (#812); otherwise restore it.
    document.getElementById('settings-btn').disabled = !!G.fastFinish;
    const activeTankForName = player.tankRoster[player.activeTankIdx];
    // #241: show tank name in team colour + HP only
    const tankLabel = activeTankForName && activeTankForName.name
      ? activeTankForName.name
      : player.name;
    const nameEl = document.getElementById('player-name');
    nameEl.textContent = tankLabel;
    nameEl.style.color = player.colour;
    const mottoEl = document.getElementById('player-motto');
    if (mottoEl) mottoEl.textContent = TANK_MOTTOS[tankLabel] || '';
    const hp = player.hp;
    document.getElementById('player-health').textContent = `Health ${hp}`;
    // Health bar: green > 60, yellow 30-60, red < 30
    const hpPct = Math.max(0, Math.min(100, hp));
    const hpColour = hpPct >= 60 ? '#44cc44' : hpPct >= 30 ? '#ccaa00' : '#cc3333';
    const hpBarEl = document.getElementById('player-healthbar');
    if (hpBarEl) { hpBarEl.style.width = hpPct + '%'; hpBarEl.style.background = hpColour; }


    // Show/hide shop and equipment buttons based on AI status
    const shopBtn = document.getElementById('shop-btn');
    if (shopBtn) shopBtn.classList.toggle('hidden', !!player.aiType);
    const equipBtn = document.getElementById('use-equipment-btn');
    if (equipBtn) equipBtn.classList.toggle('hidden', !!player.aiType);
    // Hide the Options button for all AI types (including practice-target)
    const optBtn = document.getElementById('surrender-btn');
    if (optBtn) optBtn.classList.toggle('hidden', !!player.aiType);

    updateWindDisplay();
    drawWindsock();
    // #347: only auto-show labels at the start of each round (turnsThisCycle===0);
    // within a round, labels stay hidden — use SHIFT to reveal on demand
    G.labelShowTime    = (G.turnsThisCycle === 0) ? Date.now() : Date.now() - 7000;
    G.shiftHeld        = false;
    G.shiftReleaseTime = null;
    document.getElementById('hud').classList.remove('shift-active');
    populateWeaponSelect(player);

    // Restore aim from the active tank's per-tank memory
    const activeTank = player.tankRoster[player.activeTankIdx];
    G.aimInternal = activeTank ? (activeTank.angle !== undefined ? activeTank.angle : 0) : (player.lastAimInternal !== undefined ? player.lastAimInternal : 0);
    const lastPower = activeTank ? activeTank.power : (player.lastPower !== undefined ? player.lastPower : 50);
    document.getElementById('power').value = lastPower;
    document.getElementById('power-value').textContent = lastPower;
    updateAimDisplay();

    // Apply power cap based on HP
    updatePowerCap(player);

    // Restore last weapon selection from per-tank memory
    const lastWeaponId = activeTank ? activeTank.weaponId : player.lastWeaponId;
    if (lastWeaponId) {
      const sel = document.getElementById('weapon-select');
      const opt = sel.querySelector(`option[value="${lastWeaponId}"]`);
      if (opt) sel.value = lastWeaponId;
    }
    updateWeaponNameBtn();

    // Update top bar and angle arc
    setTopBarVisible(true);
    updateTopBar();
    drawAngleArc();

    if (player.aiType && canTakeTurn(player)) {
      setTimeout(() => aiTakeTurn(player), 800);
    }
  }

  // ── Skip Turn ──────────────────────────────────────────────────────────────
  function skipTurn() {
    if (G.state !== 'AIM') return;
    G.state = 'FIRE';
    document.getElementById('hud').inert = true;
    // Log the skip then advance to the next turn
    logEvent('shot', {
      playerName: G.players[G.activeIdx].name,
      playerColour: G.players[G.activeIdx].colour,
      weaponName: 'Skip',
      angleDeg: 0, power: 0,
    });
    setTimeout(() => nextTurn(), 400);
  }

  // ── Top status bar ─────────────────────────────────────────────────────────
  function updateTopBar() {
    var topBar = document.getElementById('top-bar');
    if (!topBar) return;

    // #240: no "Battle:" prefix; round info only on the left
    document.getElementById('top-battle-name').textContent = G.battleName || '';
    document.getElementById('top-round').textContent = 'Round ' + G.turnCycle;
    document.getElementById('top-turn-cycle').textContent = '';
    document.getElementById('top-kill-reward').textContent = '';

    // #240: centre shows only the active team — large name + tank icons + cash + score
    var centre = document.getElementById('top-bar-centre');
    centre.innerHTML = '';
    var p = G.players[G.activeIdx];
    if (!p) return;

    var alive = p.tankRoster ? p.tankRoster.filter(t => t.alive && t.hp > 0).length : p.lives;
    var total = p.tankRoster ? p.tankRoster.length : (p.totalTanks || G.tanksPerPlayer);

    // Tank icon string: filled square for alive, × for dead
    var tankIcons = '';
    if (total <= 12) {
      for (var i = 0; i < alive; i++)       tankIcons += '\u25A0';
      for (var i = alive; i < total; i++)   tankIcons += '\u00D7';
    } else {
      tankIcons = alive + '/' + total;
    }

    var tile = document.createElement('div');
    tile.className = 'top-player-tile active-player tp-active-team';

    var nameEl = document.createElement('span');
    nameEl.className = 'tp-name tp-name-lg';
    nameEl.textContent = p.name;
    nameEl.style.color = p.colour;

    var iconsEl = document.createElement('span');
    iconsEl.className = 'tp-tanks-icons';
    iconsEl.textContent = tankIcons;
    iconsEl.style.color = p.colour;
    iconsEl.dataset.tooltip = alive + ' of ' + total + ' tanks alive · ' + (total - alive) + ' killed';

    var cashEl = document.createElement('span');
    cashEl.className = 'tp-stat tp-stat-lg';
    cashEl.textContent = 'Cash On Hand $' + p.cash.toLocaleString();

    tile.appendChild(nameEl);
    tile.appendChild(iconsEl);
    tile.appendChild(cashEl);
    centre.appendChild(tile);
  }

  function setTopBarVisible(visible) {
    var topBar = document.getElementById('top-bar');
    if (topBar) {
      if (visible) {
        topBar.classList.remove('invisible');
      } else {
        topBar.classList.add('invisible');
      }
    }
  }

  // ── Power cap based on HP ──────────────────────────────────────────────────
  function updatePowerCap(player) {
    const maxPower = Math.max(20, player.hp);
    const powerSlider = document.getElementById('power');
    powerSlider.max = maxPower;
    if (parseInt(powerSlider.value) > maxPower) {
      powerSlider.value = maxPower;
      document.getElementById('power-value').textContent = maxPower;
    }
    // Visual gradient: blue up to maxPower%, grey above
    const maxPct = (maxPower / 100) * 100;
    powerSlider.style.background = `linear-gradient(to right, #4a9eff 0%, #4a9eff ${maxPct}%, #444 ${maxPct}%, #444 100%)`;
  }

  // ── Equipment overlay ────────────────────────────────────────────────────

  // ── Parachute fall damage integration ──────────────────────────────────

  // #607: Refresh the Bottom Bar HP readout and health bar for the given hp value.
  // Call after any fall-damage application so the HUD stays in sync.
  function refreshHpHUD(hp) {
    const hpEl = document.getElementById('player-health');
    if (hpEl) hpEl.textContent = `Health ${hp}`;
    const hpPct    = Math.max(0, Math.min(100, hp));
    const hpColour = hpPct >= 60 ? '#44cc44' : hpPct >= 30 ? '#ccaa00' : '#cc3333';
    const hpBarEl  = document.getElementById('player-healthbar');
    if (hpBarEl) { hpBarEl.style.width = hpPct + '%'; hpBarEl.style.background = hpColour; }
  }

  // #534: Returns the in-battle terminal velocity cap (px/frame) for the equipped chute.
  // Dev-mode overrides take precedence over the weapons.js terminalV values.
  // Returns Infinity when no chute is equipped (free fall — no cap applied).
  function getEquippedChuteTerminalV(player) {
    const chuteId = player.activeChuteId;
    if (!chuteId || !(player.inventory[chuteId] > 0)) return Infinity;
    const chute = Weapons.get(chuteId);
    if (!chute) return Infinity;
    if (G.devMode) {
      // Per-chute dev overrides (#534)
      if (chuteId === 'chute-standard' || chuteId === 'chute-smart') return G.dev_chuteStdV ?? 3.0;
      if (chuteId === 'chute-deluxe'   || chuteId === 'chute-smart-deluxe') return G.dev_chuteDeluxeV ?? 2.0;
      if (chuteId === 'chute-emergency') return G.dev_chuteEmergV ?? 3.8;
    }
    return chute.terminalV ?? Infinity;
  }

  function applyFallDamage(player, rawDamage) {
    const chuteId = player.activeChuteId;
    const chute = chuteId ? Weapons.get(chuteId) : null;
    if (!chute || !(player.inventory[chuteId] > 0)) {
      trackStat(player.id, 'fallDamageReceived', rawDamage);
      player.hp -= rawDamage;
      return false; // no chute deployed
    }

    var deploys = false;
    if (chute.chuteAlways) deploys = true;
    if (chute.chuteOnLethal && rawDamage >= player.hp) deploys = true;
    if (chute.chuteThreshold && rawDamage / 100 > chute.chuteThreshold) deploys = true;

    if (deploys) {
      if (!player.chuteUsedThisTurn) {
        player.inventory[chuteId]--;
        if (player.inventory[chuteId] <= 0) delete player.inventory[chuteId];
        player.chuteUsedThisTurn = true;
        trackStat(player.id, 'parachutesDeployed');  // (#382)
      }
      var finalDamage = Math.round(rawDamage * (1 - chute.chuteReduction));
      trackStat(player.id, 'fallDamageReceived', finalDamage);  // (#382)
      player.hp -= finalDamage;
      return true; // chute deployed
    } else {
      trackStat(player.id, 'fallDamageReceived', rawDamage);
      player.hp -= rawDamage;
      return false;
    }
  }

  // Desired subcategory order in the weapon dropdown — must match actual subcategory names in weapons.js (#345)
  const WEAPON_SUBCATEGORY_ORDER = [
    'Direct Fire', 'Area Blast', 'MIRV',
    'Rollers', 'Bouncers', 'Incendiary',
    'Mine Fields', 'Mine Sweepers',
    'Terrain Shapers', 'Terrain Builders', 'Terrain Destroyers',
    'Other',
  ];

  function populateWeaponSelect(player) {
    const sel = document.getElementById('weapon-select');
    sel.innerHTML = '';

    // Build ordered map of subcategory → [{id, label}]
    const groups = {};
    WEAPON_SUBCATEGORY_ORDER.forEach(sc => { groups[sc] = []; });

    // Baby missile always first in its group
    const bm = Weapons.get('baby-missile');
    const bmSc = bm?.subcategory || 'Direct Fire';
    if (!groups[bmSc]) groups[bmSc] = [];
    groups[bmSc].unshift({ id: 'baby-missile', label: `${bm.name} (∞)` });

    // Inventory items (non-utility only)
    Object.keys(player.inventory).forEach(id => {
      if (id === 'baby-missile') return; // already added
      const w = Weapons.get(id);
      if (!w || w.utility) return;
      const sc = w.subcategory || 'Other';
      if (!groups[sc]) groups[sc] = [];
      groups[sc].push({ id, label: `${w.name} (${player.inventory[id]})` });
    });

    // Render optgroups in order; skip empty groups
    const allKeys = [...WEAPON_SUBCATEGORY_ORDER, ...Object.keys(groups).filter(k => !WEAPON_SUBCATEGORY_ORDER.includes(k))];
    allKeys.forEach(sc => {
      const items = groups[sc];
      if (!items || items.length === 0) return;
      const grp = document.createElement('optgroup');
      grp.label = sc;
      items.forEach(({ id, label }) => {
        const o = document.createElement('option');
        o.value = id;
        o.textContent = label;
        grp.appendChild(o);
      });
      sel.appendChild(grp);
    });
    updateWeaponNameBtn();
  }

  function updateWeaponNameBtn() {
    const sel = document.getElementById('weapon-select');
    const btn = document.getElementById('weapon-name-btn');
    if (!btn || !sel) return;
    const id = sel.value || 'baby-missile';
    const w  = Weapons.get(id);
    btn.textContent = (w ? w.name : id) + ' (W)'; // #323: (W) suffix shows keyboard shortcut
    weaponTuning?.refresh();
  }

  function openWeaponPicker() {
    if (G.state !== 'AIM') return;
    const player = G.players[G.activeIdx];
    const overlay = document.getElementById('weapon-picker-overlay');
    if (!overlay) return;

    playSound('ui-click'); // #321

    // Set header labels
    const bnEl = document.getElementById('wp-battle-name');
    if (bnEl) bnEl.textContent = G.battleName || '';
    const pnEl = document.getElementById('wp-player-name');
    if (pnEl) { pnEl.textContent = player.name; pnEl.style.color = player.colour; }

    // Sort state: null col = default (Armoury order), dir 1=asc -1=desc (#321)
    let wpSortCol = null, wpSortDir = 1;

    const WP_COLS = [
      { label: 'Weapon', col: 'name' },
      { label: 'Damage', col: 'damage' },
      { label: 'Blast Radius', col: 'blast' },
      { label: 'Qty',    col: 'qty' },
      { label: '',       col: null },
    ];

    function rebuildThead() {
      const thead = document.querySelector('#weapon-picker-table thead tr');
      if (!thead) return;
      thead.innerHTML = WP_COLS.map(c => {
        if (!c.col) return '<th></th>';
        const arrow = wpSortCol === c.col ? (wpSortDir > 0 ? ' ▲' : ' ▼') : '';
        return `<th class="wp-sort-th" data-col="${c.col}" style="cursor:pointer;user-select:none">${c.label}${arrow}</th>`;
      }).join('');
      thead.querySelectorAll('.wp-sort-th').forEach(th => {
        th.addEventListener('click', () => {
          const c = th.dataset.col;
          if (wpSortCol === c) { wpSortDir *= -1; }
          else { wpSortCol = c; wpSortDir = 1; }
          rebuildThead();
          buildWeaponPickerRows(player, searchEl?.value || '', wpSortCol, wpSortDir);
        });
      });
    }

    // Clear search and open
    const searchEl = document.getElementById('wp-search');
    if (searchEl) searchEl.value = '';

    rebuildThead();
    buildWeaponPickerRows(player, '', wpSortCol, wpSortDir);
    overlay.classList.remove('hidden');

    if (searchEl) {
      searchEl.oninput = () => buildWeaponPickerRows(player, searchEl.value, wpSortCol, wpSortDir);
      setTimeout(() => searchEl.focus(), 50);
    }
  }

  function closeWeaponPicker() {
    document.getElementById('weapon-picker-overlay')?.classList.add('hidden');
    closeWeaponInfo(); // #509: stop demo animation when picker closes
  }

  // (#367) Use canonical qualitative labels from weapons.js
  const _DMG_CLS = { None: 'wp-dmg-none', Small: 'wp-dmg-low', Medium: 'wp-dmg-medium', Large: 'wp-dmg-high', Special: 'wp-dmg-special' };
  const _RAD_CLS = { None: 'wp-blast-none', Small: 'wp-blast-small', Medium: 'wp-blast-medium', Large: 'wp-blast-large', Huge: 'wp-blast-huge', Special: 'wp-blast-special' };

  function _wpDmgLabel(weapon) {
    const text = Weapons.damageLabel(weapon);
    return { text, cls: _DMG_CLS[text] || 'wp-dmg-none' };
  }

  function _wpBlastLabel(weapon) {
    const text = Weapons.radiusLabel(weapon);
    return { text, cls: _RAD_CLS[text] || 'wp-blast-none' };
  }

  function buildWeaponPickerRows(player, searchText, sortCol, sortDir) {
    const tbody = document.getElementById('weapon-picker-rows');
    if (!tbody) return;
    tbody.innerHTML = '';

    const q = (searchText || '').toLowerCase().trim();

    // Build flat list of owned non-utility weapons
    const owned = [];
    // Baby missile always available
    const bm = Weapons.get('baby-missile');
    if (bm) owned.push({ id: 'baby-missile', w: bm, qty: Infinity });
    Object.keys(player.inventory).forEach(id => {
      if (id === 'baby-missile') return;
      const w = Weapons.get(id);
      if (!w || w.utility) return;
      const qty = player.inventory[id];
      if (qty > 0) owned.push({ id, w, qty });
    });

    // Filter by search
    const filtered = q ? owned.filter(o => o.w.name.toLowerCase().includes(q)) : owned;

    // Sort by column (#321: click-to-sort column headers)
    if (sortCol) {
      const dir = sortDir || 1;
      filtered.sort((a, b) => {
        let av, bv;
        if (sortCol === 'name')   { av = a.w.name.toLowerCase(); bv = b.w.name.toLowerCase(); return av < bv ? -dir : av > bv ? dir : 0; }
        if (sortCol === 'damage') { av = a.w.damage || a.w.mineDamage || 0; bv = b.w.damage || b.w.mineDamage || 0; }
        else if (sortCol === 'blast') { av = a.w.radius || a.w.mineRadius || a.w.sweepRadius || 0; bv = b.w.radius || b.w.mineRadius || b.w.sweepRadius || 0; }
        else if (sortCol === 'qty')   { av = a.qty === Infinity ? 1e9 : a.qty; bv = b.qty === Infinity ? 1e9 : b.qty; }
        else { av = 0; bv = 0; }
        return (bv - av) * dir;
      });
    }

    if (filtered.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.textContent = 'No weapons match.';
      td.style.textAlign = 'center';
      td.style.color = '#888';
      td.style.padding = '20px';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    if (!sortCol) {
      // Default: group by subcategory in Armoury order (#345)
      const groups = {};
      WEAPON_SUBCATEGORY_ORDER.forEach(sc => { groups[sc] = []; });
      filtered.forEach(o => {
        const sc = o.w.subcategory || 'Other';
        if (!groups[sc]) groups[sc] = [];
        groups[sc].push(o);
      });
      const allScs = [...WEAPON_SUBCATEGORY_ORDER, ...Object.keys(groups).filter(k => !WEAPON_SUBCATEGORY_ORDER.includes(k))];
      allScs.forEach(sc => {
        const items = groups[sc];
        if (!items || items.length === 0) return;
        const htr = document.createElement('tr');
        htr.className = 'wp-subcat-header';
        const htd = document.createElement('td');
        htd.colSpan = 5;
        htd.textContent = sc;
        htr.appendChild(htd);
        tbody.appendChild(htr);
        items.forEach(o => tbody.appendChild(_buildPickerRow(o, player)));
      });
    } else {
      filtered.forEach(o => tbody.appendChild(_buildPickerRow(o, player)));
    }
  }

  function _buildPickerRow({ id, w, qty }, player) {
    const tr = document.createElement('tr');
    tr.className = 'wp-row';

    // Highlight currently equipped weapon (#467)
    const currentWeaponId = document.getElementById('weapon-select')?.value || 'baby-missile';
    if (id === currentWeaponId) tr.classList.add('wp-row-active');

    // Click anywhere on the row (outside buttons) to select weapon and close (#467)
    tr.addEventListener('click', e => {
      if (e.target.closest('button')) return;
      const sel = document.getElementById('weapon-select');
      if (sel) { sel.value = id; sel.dispatchEvent(new Event('change')); }
      updateWeaponNameBtn();
      closeWeaponPicker();
    });

    // Weapon name (clickable → select and close)
    const nameTd = document.createElement('td');
    const nameBtn = document.createElement('button');
    nameBtn.className = 'wp-name-btn';
    nameBtn.textContent = w.name;
    nameBtn.addEventListener('click', () => {
      document.getElementById('weapon-select').value = id;
      updateWeaponNameBtn();
      closeWeaponPicker();
    });
    nameTd.appendChild(nameBtn);
    tr.appendChild(nameTd);

    // Hover tooltip matching Armoury style (#307)
    tr.addEventListener('mouseenter', () => Shop.showItemTooltip(id, tr));
    tr.addEventListener('mouseleave', Shop.hideItemTooltip);

    // Damage label
    const dmg = _wpDmgLabel(w);
    const dmgTd = document.createElement('td');
    dmgTd.className = dmg.cls;
    dmgTd.textContent = dmg.text;
    tr.appendChild(dmgTd);

    // Blast label
    const blast = _wpBlastLabel(w);
    const blastTd = document.createElement('td');
    blastTd.className = blast.cls;
    blastTd.textContent = blast.text;
    tr.appendChild(blastTd);

    // Qty
    const qtyTd = document.createElement('td');
    qtyTd.className = 'wp-qty';
    qtyTd.textContent = qty === Infinity ? '∞' : qty;
    tr.appendChild(qtyTd);

    // Preview button — shows weapon demo without closing picker (#467)
    const selTd = document.createElement('td');
    const selBtn = document.createElement('button');
    selBtn.className = 'wp-select-btn';
    selBtn.textContent = 'Preview';
    selBtn.addEventListener('click', () => {
      showWeaponInfo(id);
    });
    selTd.appendChild(selBtn);
    tr.appendChild(selTd);

    return tr;
  }

  function aiTakeTurn(player) {
    // Guard: bail out if not in AIM state — prevents stale callbacks from a
    // previous turn from interfering after Skip Turn or any early turn advance. (#799)
    if (G.state !== 'AIM') return;

    // AI uses repair kits if HP < 60 (blocked during fast-finish mode #812)
    if (!G.fastFinish && player.hp < 60) {
      // Try super repair kit first
      const _rTank = player.tankRoster[player.activeTankIdx];
      if (player.inventory['repair-kit-super'] > 0) {
        const _hpBefore = player.hp;
        player.hp = Math.min(100, player.hp + 100);
        Shop.consume(player, 'repair-kit-super');
        document.getElementById('player-health').textContent = `Health: ${player.hp}`;
        updatePowerCap(player);
        logEvent('repair-kit', { kitId: 'repair-kit-super', playerName: player.name, playerColour: player.colour, tankName: _rTank?.name || '', hpGained: player.hp - _hpBefore }); // #814
      } else if (player.inventory['repair-kit'] > 0) {
        const _hpBefore = player.hp;
        player.hp = Math.min(100, player.hp + 5);
        Shop.consume(player, 'repair-kit');
        document.getElementById('player-health').textContent = `Health: ${player.hp}`;
        updatePowerCap(player);
        logEvent('repair-kit', { kitId: 'repair-kit', playerName: player.name, playerColour: player.colour, tankName: _rTank?.name || '', hpGained: player.hp - _hpBefore }); // #814
      }
    }

    // AI shield deployment (#340): deploy a shield if personality logic says so (blocked during fast-finish #812)
    if (!G.fastFinish && AI.shouldDeployShield(player)) {
      const shieldPriority = ['shield-2', 'shield', 'one-hit-wonder'];
      for (const shieldId of shieldPriority) {
        if (player.inventory[shieldId] > 0) {
          const tank = player.tankRoster[player.activeTankIdx];
          if (tank) {
            tank.activeShieldId = shieldId;
            tank.shieldStrength = 100;
            tank.shield = 100;
            playSound('shield-up', shieldId);
            Shop.consume(player, shieldId);
            logEvent('shield-raise', { playerName: player.name, playerColour: player.colour, tankName: tank.name || '', shieldId }); // #814
          }
          break;
        }
      }
    }

    const snapshot = buildStateSnapshot();
    const shot = AI.choose(snapshot, player);

    // Handle fuel-move action: AI drives to new position, then fires next tick (#361)
    if (shot.action === 'fuel-move') {
      Shop.consume(player, 'fuel');
      const activeTank = player.tankRoster[player.activeTankIdx];
      if (activeTank) {
        activeTank.x = Math.max(10, Math.min(G.canvas.width - 10, shot.targetX));
        activeTank.y = Terrain.groundAt(activeTank.x);
        player.x = activeTank.x;
        player.y = activeTank.y;
      }
      redraw();
      setTimeout(() => aiTakeTurn(player), 600);
      return;
    }

    G.aimInternal = Math.max(0, Math.min(180, Math.round(shot.angleDeg)));
    updateAimDisplay();
    const maxPower = Math.max(20, player.hp);
    const aiPower = Math.min(maxPower, Math.round(shot.power));
    document.getElementById('power').value = aiPower;
    document.getElementById('power-value').textContent = aiPower;

    // Set weapon if the AI chose one and it's available
    const sel = document.getElementById('weapon-select');
    if (shot.weaponId) {
      const opt = sel.querySelector(`option[value="${shot.weaponId}"]`);
      if (opt) {
        sel.value = shot.weaponId;
        updateWeaponNameBtn();
      }
    }

    setTimeout(onFire, 500);
  }

  function buildStateSnapshot() {
    return {
      players: G.players,
      env:          { wind: G.wind, gravity: G.gravity },
      terrain:      Terrain,
      canvasWidth:  G.canvas.width,
      canvasHeight: G.canvas.height,
      shotWrap:     G.shotWrap,
    };
  }

  // ── Fire ──────────────────────────────────────────────────────────────────
  function onFire() {
    if (G.state !== 'AIM') return;
    if (G.fscPicking || G.teleporterPicking) return; // block fire during target selection
    G.state = 'FIRE';
    document.getElementById('hud').inert = true;

    const player    = G.players[G.activeIdx];
    const angleDeg  = G.aimInternal;
    const power     = parseFloat(document.getElementById('power').value);
    const weaponId  = document.getElementById('weapon-select').value;
    const weapon    = Weapons.get(weaponId) || Weapons.get('baby-missile');

    function recordShot(shot) {
      if (!player.aiType) weaponTuning?.record(weaponId || 'baby-missile', shot);
    }

    // Remember settings for this player's next turn
    player.lastAimInternal = G.aimInternal;
    player.lastPower       = power;
    player.lastWeaponId    = weaponId;

    // Save aim state to the active tank in the roster
    const activeTank = player.tankRoster[player.activeTankIdx];
    if (activeTank) {
      activeTank.angle    = G.aimInternal;
      activeTank.power    = power;
      activeTank.weaponId = weaponId;
    }

    const consumed = Shop.consume(player, weaponId);
    playSound(weapon.launchSound ?? 'fire'); // #536 — per-weapon launch sound

    // ── Shot stats (#382) ─────────────────────────────────────────────────
    trackStat(player.id, 'shotsFired');
    {
      const bs = G.battleStats[player.id];
      if (bs) {
        if (!bs.weaponUseCounts) bs.weaponUseCounts = {};
        bs.weaponUseCounts[weaponId] = (bs.weaponUseCounts[weaponId] || 0) + 1;
      }
    }

    // Log the shot (angle/power hidden during battle; recorded internally for post-battle reveal)
    const tankForLog = player.tankRoster[player.activeTankIdx];
    logEvent('shot', {
      playerName: player.name,
      tankName: tankForLog?.name || '',
      playerColour: player.colour,
      weaponName: weapon.name,
      angleDeg,
      power,
    });

    const shotLog = G.battleLog.at(-1);
    function beginTestShot() {
      if (player.aiType || !weaponTuning) return;
      return weaponTuning.beginShot(() => {
        if (consumed && weaponId !== 'baby-missile') {
          player.inventory[weaponId] = (player.inventory[weaponId] || 0) + 1;
        }
        trackStat(player.id, 'shotsFired', -1);
        const counts = G.battleStats[player.id]?.weaponUseCounts;
        if (counts && --counts[weaponId] === 0) delete counts[weaponId];
        const index = G.battleLog.indexOf(shotLog);
        if (index >= 0) G.battleLog.splice(index, 1);
        G.shotSmoke = null;
        G.state = 'AIM';
        document.getElementById('hud').inert = false;
        redraw();
      });
    }

    // ── Barrel tip check for buried tanks ────────────────────────────────────
    // If the barrel tip is inside terrain, detonate at the tip immediately.
    // Turret pivot is 11px above tank.y; barrel shaft is 17px long.
    {
      const tank   = player.tankRoster[player.activeTankIdx];
      const rad    = angleDeg * Math.PI / 180;
      const pivotY = (tank ? tank.y : player.y) - 11;
      const tankX  = tank ? tank.x : player.x;
      const tipX   = tankX  + 17 * Math.cos(rad);
      const tipY   = pivotY - 17 * Math.sin(rad);
      if (tipY >= Terrain.groundAt(tipX)) {
        recordShot();
        onImpact(weapon, { x: tipX, y: tipY }, player, power);
        return;
      }
    }

    if (weapon.bounce) {
      recordShot();
      animateBounceShot(player, angleDeg, power, weapon, beginTestShot());
      return;
    }

    // Debris Sweeper activates in-place at the tank's base, no projectile (#221)
    if (weapon.sweepHemi) {
      recordShot();
      const px     = player.x;
      const baseY  = Terrain.groundAt(px);
      const hemR   = weapon.radius * (G.canvas.width / 1000);
      Terrain.carveHemisphere(px, baseY, hemR);
      G.activeMines = (G.activeMines || []).filter(mine => Math.hypot(mine.x - px, mine.y - baseY) >= hemR);
      G.activeSweeps.push({ x: px, y: baseY, radiusPx: hemR, startTime: Date.now(), duration: 1200 });
      playSound('sweep');
      // #613: launch floating tanks via airborne physics; snap only settled tanks.
      snapTanksToTerrainExcludingFallers();
      // Drive redraws for the sweep animation — game loop skips drawing during FIRE state
      const sweepEnd = Date.now() + 1300;
      (function sweepFrame() {
        redraw();
        if (Date.now() < sweepEnd) requestAnimationFrame(sweepFrame);
        else nextTurn();
      })();
      return;
    }

    // Guard: if the active tank is buried below terrain, snap it to the surface before firing (#228, #602)
    if (activeTank) {
      const surfaceY = Terrain.groundAt(activeTank.x);
      if (activeTank.y > surfaceY + 2) {
        activeTank.y = surfaceY;
        player.y = activeTank.y;
      }
    }

    const shot = animateShot(player, angleDeg, power, weapon, beginTestShot());
    recordShot(shot);
  }

  // ── Tank death explosion sequence ─────────────────────────────────────────
  function collectNewlyDead() {
    var newDead = [];
    G.players.forEach(function(p, i) {
      // Player is "newly dead" when all tanks in roster are dead and not yet processed
      const allDead = p.tankRoster.every(function(t) { return t.hp <= 0 || !t.alive; });
      if (allDead && !p._deathProcessed && !G.diedThisTurn.includes(i)) {
        newDead.push(i);
      }
    });
    return newDead;
  }

  function processDiedThisTurn(done) {
    if (G.diedThisTurn.length === 0) {
      done();
      return;
    }
    var idx = G.diedThisTurn.shift();
    var player = G.players[idx];
    if (!player || player.alive === false) {
      processDiedThisTurn(done);
      return;
    }
    runDeathSequence(player, function() {
      // Re-check for chain reactions
      var newDead = collectNewlyDead();
      newDead.forEach(function(i) { G.diedThisTurn.push(i); });
      processDiedThisTurn(done);
    });
  }


  // Draw burning flames on a tank


  // ── Mine proximity check ──────────────────────────────────────────────────
  function checkMineProximity() {
    if (!G.activeMines || G.activeMines.length === 0) return;
    var PX_PER_M = G.canvas.width / 1000;
    var triggered = [];
    G.activeMines = G.activeMines.filter(function(mine) {
      var triggerR = (mine.type === 'heavy' ? 12 : 8) * PX_PER_M;
      var hit = findTankAt(mine.x, mine.y, triggerR);
      if (hit) {
        triggered.push(mine);
        return false;
      }
      return true;
    });
    triggered.forEach(function(mine) {
      detonateMine(mine);
    });
  }

  function detonateMine(mine) {
    var PX_PER_M = G.canvas.width / 1000;
    var radiusPx = mine.mineRadius * PX_PER_M;
    Terrain.carve(mine.x, mine.y, radiusPx);
    var mineWeapon = { radius: radiusPx, damage: mine.mineDamage };
    var mineOwner = G.players[mine.owner] || null;
    applySplashDamage(mine.x, mine.y, mineWeapon, mineOwner);
    // #613: launch floating tanks via airborne physics; snap only settled tanks.
    snapTanksToTerrainExcludingFallers();
  }

  function decrementMineLifespans() {
    if (!G.activeMines || G.activeMines.length === 0) return;
    // Decrement hp by decayPerRound; remove silently when hp reaches 0 (no explosion)
    G.activeMines = G.activeMines.filter(function(mine) {
      mine.hp = (mine.hp ?? mine.roundsLeft) - (mine.decayPerRound ?? 1.0);
      mine.roundsLeft = Math.max(0, (mine.roundsLeft || 0) - 1); // keep legacy field in sync
      return mine.hp > 0;
    });
  }

  // ── Turn / round management ───────────────────────────────────────────────
  function nextTurn() {
    evolveWind();

    // Check mine proximity after resolution
    checkMineProximity();

    // Collect newly dead tanks and process death sequences
    var newDead = collectNewlyDead();
    if (newDead.length > 0) {
      newDead.forEach(function(i) { G.diedThisTurn.push(i); });
      processDiedThisTurn(function() {
        checkFallDamage(function() { continueNextTurn(); });
      });
      return;
    }

    continueNextTurn();
  }

  function continueNextTurn() {
    // AI miss tracking: if the current player is AI, check if target was hit
    var currentP = G.players[G.activeIdx];
    if (currentP && currentP.aiType && currentP.aiMemory && currentP.aiMemory.targetId != null) {
      var aiTarget = G.state.players ? null : null;
      // Check if the target took damage this turn (killed = hp <= 0 from before)
      var targetPlayer = G.players.find(function(p) { return p.id === currentP.aiMemory.targetId; });
      if (targetPlayer && targetPlayer.hp > 0) {
        // Target is still alive — count as miss (we don't track damage deltas, so this is approximate)
        currentP.aiMemory.misses = (currentP.aiMemory.misses || 0) + 1;
      } else if (targetPlayer && targetPlayer.hp <= 0) {
        // Target was destroyed — reset
        currentP.aiMemory.targetId = null;
        currentP.aiMemory.misses = 0;
        // Marksman: if target destroyed during perfect mode, keep it on
      }
      // Marksman: if in perfect mode and missed, revert
      if (currentP.aiMemory.perfectMode && targetPlayer && targetPlayer.hp > 0) {
        // Check if any kills happened this turn — if the target is still alive, it's a miss
        currentP.aiMemory.perfectMode = false;
      }
    }

    // 25% chance to drift in a new balloon each turn if conditions allow
    if (Math.random() < 0.25) maybeSpawnBalloon();

    redraw();

    const living = G.players.filter(p => p.alive);
    if (living.length <= 1) {
      endRound(living[0] || null);
      return;
    }

    // Advance to the next player using roundPlayOrder (#779: raw index arithmetic
    // breaks when roundPlayOrder is active — always advance via the order array).
    if (G.roundPlayOrder.length > 0) {
      G.roundPlayIdx = (G.roundPlayIdx + 1) % G.roundPlayOrder.length;
      G.activeIdx    = G.roundPlayOrder[G.roundPlayIdx];
    } else {
      G.activeIdx = (G.activeIdx + 1) % G.players.length;
    }
    if (!advanceToLivingPlayer(true)) return;

    // Passive teams remain on the Battlefield but have no turn in the cycle.
    const participants = living.filter(canTakeTurn).length;
    G.turnsThisCycle++;
    if (G.turnsThisCycle >= participants) {
      G.turnCycle++;
      G.turnsThisCycle = 0;
      G.livingAtCycleStart = participants;
      // Decrement mine lifespans at end of full round
      decrementMineLifespans();
    }
    G.state = 'AIM';
    showHUD();
  }

  function endRound(battleWinner) {
    G.state = 'ENDROUND';

    // ── Capture pre-payout cash to compute interest earned (#382) ──────────
    const preCash = G.players.map(p => p.cash);
    Shop.applyPayouts(G.players, G.killedThisRound, G.interestRate);
    // Track interest earned per player (post-payout minus pre-payout)
    G.players.forEach((p, idx) => {
      const interestGained = Math.floor(preCash[idx] * G.interestRate);
      if (interestGained > 0) trackStat(p.id, 'interestEarned', interestGained);
    });

    // ── Snapshot player state for per-round export (#821) ────────────────────
    const thisRound = G.round;
    G.roundSnapshots.push({
      round: thisRound,
      players: G.players.map(p => ({
        id:           p.id,
        name:         p.name,
        score:        p.score,
        totalRewards: p.totalRewards || 0,
        cash:         p.cash,
        kills:        G.battleLog.filter(e => e.type === 'kill' && e.round === thisRound && e.killerLabel && e.killerLabel.startsWith(p.name)).length,
        tanksLost:    G.battleLog.filter(e => e.type === 'kill' && e.round === thisRound && e.victimPlayer === p.name).length,
      })),
    });

    // Apply weapon price inflation
    if (G.priceInflation === 'per-purchase') {
      Object.entries(G.roundPurchases).forEach(([id, qty]) => {
        const base = Weapons.getPrice(id);
        if (qty > 0) {
          Weapons.setPriceOverride(id, Math.round(base * (1 + 0.05 * qty)));
        } else if (qty < 0) {
          Weapons.setPriceOverride(id, Math.round(base * (1 + 0.025 * qty)));
        }
      });
      G.roundPurchases = {};
    } else if (G.priceInflation === 'per-round') {
      G.priceInflationRound = (G.priceInflationRound || 0) + 1;
      if (G.priceInflationRound >= 2) {
        // Apply compounding 5% increase from round 2 onwards
        const multiplier = Math.pow(1.05, G.priceInflationRound - 1);
        // Reset to base prices then apply multiplier
        Weapons.shopList().forEach(({ id }) => {
          const w = Weapons.get(id);
          if (w && w.cost > 0) {
            Weapons.setPriceOverride(id, Math.round(w.cost * multiplier));
          }
        });
      }
    }

    // Deduct a life for each dead tank in the roster
    G.players.forEach(p => {
      const deadCount = p.tankRoster.filter(t => !t.alive || t.hp <= 0).length;
      p.lives = Math.max(0, p.lives - deadCount);
    });

    // ── Fast-finish counter (#812) ─────────────────────────────────────────
    // Check whether any tank took HP damage this round by scanning the battle log.
    const _hasDamage = G.battleLog.some(e =>
      e.round === G.round && (e.type === 'damage' || e.type === 'fall-damage' || e.type === 'craft-damage')
    );
    if (_hasDamage) {
      G.noHitRoundCount = 0;
    } else {
      G.noHitRoundCount++;
    }

    // Who still has tanks?
    const inMatch = G.players.filter(p => p.lives > 0);
    const matchOver = inMatch.length <= 1;

    const overlay = document.getElementById('round-end-overlay');
    if (matchOver) {
      const matchWinner = inMatch[0] || null;
      document.getElementById('round-end-title').textContent =
        matchWinner ? `${matchWinner.name} wins the game!` : 'Game over — no survivors';
    } else {
      document.getElementById('round-end-title').textContent =
        battleWinner
          ? `${battleWinner.name} wins battle ${round}!`
          : `Battle ${round} — draw`;
    }
    document.getElementById('round-battle-name').textContent = G.battleName;

    // Save button: available whenever match isn't over
    const saveBtn = document.getElementById('save-game-btn');
    saveBtn.classList.toggle('hidden', matchOver);
    saveBtn.textContent = 'Save Game';

    // Scores: show lives remaining (tank pips) + cash + score
    const scoresEl = document.getElementById('round-scores');
    scoresEl.innerHTML = '';
    G.players
      .slice()
      .sort((a, b) => b.lives - a.lives || b.score - a.score)
      .forEach(p => {
        const pips  = '▪'.repeat(p.lives) + (p.lives === 0 ? '— eliminated' : '');
        const row   = document.createElement('div');
        row.className = 'score-row';
        row.innerHTML = `<span style="color:${p.colour}">${p.name}</span>
                         <span>${pips} &nbsp;$${p.cash} &nbsp;Score:${p.score}</span>`;
        scoresEl.appendChild(row);
      });

    // ── Most kills on each team this round (#489) ────────────────────────────
    const killStatsEl = document.getElementById('round-kill-stats');
    if (killStatsEl) {
      killStatsEl.innerHTML = '';
      let anyRow = false;
      G.players.forEach(p => {
        // Count how many of p's tanks each attacker killed this round
        const counts = {};
        G.killedThisRound
          .filter(e => e.victim === p.id)
          .forEach(e => { counts[e.killer] = (counts[e.killer] || 0) + 1; });
        const killerIds = Object.keys(counts);
        if (killerIds.length === 0) return;
        // Pick attacker with most kills (ties: first found)
        const topId = killerIds.reduce((a, b) => counts[a] >= counts[b] ? a : b);
        const topCount = counts[topId];
        const topIdNum = parseInt(topId);
        let killerName;
        if (topIdNum === p.id) {
          killerName = 'Yourself';
        } else if (topIdNum === -1) {
          killerName = 'The battlefield';
        } else {
          const killer = G.players.find(k => k.id === topIdNum);
          killerName = killer ? killer.name : 'Unknown';
        }
        const row = document.createElement('div');
        row.className = 'score-row kill-stat-row';
        row.innerHTML = `<span style="color:${p.colour}">${p.name}</span>` +
                        `<span>Most kills on you: <strong>${killerName}</strong> (${topCount})</span>`;
        killStatsEl.appendChild(row);
        anyRow = true;
      });
      killStatsEl.classList.toggle('hidden', !anyRow);
    }

    const nextBtn = document.getElementById('next-round-btn');
    if (matchOver) {
      // ── End-of-battle: modal scoreboard flow (#216) ──────────────────────
      // Record the result in the log, then show the centred scoreboard modal.
      // The round-end-overlay is NOT shown for the final battle.
      G.battleOver = true;
      const matchWinner = inMatch[0] || null;
      logEvent('battle-end', {
        text: matchWinner
          ? `${matchWinner.name} wins ${G.battleName}!`
          : `${G.battleName} ends with no survivors.`,
      });

      // After a short pause, open the scoreboard modal in end-of-battle mode.
      setTimeout(() => {
        pauseGame();
        openBattleLog('scoreboard');
      }, 800);
    } else {
      nextBtn.textContent = 'Next Battle';
      nextBtn.onclick = () => { G.round++; startRound(); };
      overlay.classList.remove('hidden');
    }
  }

  const HISTORY_KEY = 'scorched-history';

  function saveMatchHistory() {
    try {
      const inMatch = G.players.filter(p => p.lives > 0);
      const winner = inMatch[0] || null;

      // Count kills per player: each time a player's name appears as killedBy in another's killHistory
      var killCounts = {};
      G.players.forEach(function(p) { killCounts[p.id] = 0; });
      G.players.forEach(function(victim) {
        (victim.killHistory || []).forEach(function(entry) {
          var killer = G.players.find(function(k) {
            return entry.killedBy === k.name || entry.killedBy === k.name + ' (death)';
          });
          if (killer && killer.id !== victim.id) killCounts[killer.id]++;
        });
      });

      var entry = {
        date:       new Date().toISOString(),
        battleName: G.battleName,
        players:    G.players.map(function(p) {
          return { name: p.name, score: p.score, kills: killCounts[p.id] || 0 };
        }),
        winner: winner ? winner.name : null
      };

      var history = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      history.unshift(entry);
      history.splice(20); // cap at 20
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch (e) {}
  }

  // ── Lobby header fade-in animation (#625) ────────────────────────────────
  // Triggers the 0.8s overlay + text fade on fresh Lobby entry.
  // Call after menu-overlay becomes visible. The flag is reset each time
  // we leave the Lobby (i.e. start a battle). Tab switches, Help, and
  // Proving Ground do NOT reset the flag, so they do not replay the animation.
  let _lobbyHeaderShown = false;

  function triggerLobbyHeaderFade() {
    if (_lobbyHeaderShown) return;
    _lobbyHeaderShown = true;

    const overlay  = document.getElementById('lobby-header-overlay');
    const textEl   = document.getElementById('lobby-header-text');
    if (!overlay || !textEl) return;

    // Reset to start state, then trigger on next frame so transitions fire.
    overlay.classList.remove('faded');
    textEl.classList.remove('visible');

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        overlay.classList.add('faded');
        textEl.classList.add('visible');
      });
    });
  }

  // Called when a battle starts — reset flag so the animation replays on return.
  function resetLobbyHeaderFade() {
    _lobbyHeaderShown = false;
  }

  function endGame() {
    // Persist match result to history
    saveMatchHistory();

    document.getElementById('round-end-overlay').classList.add('hidden');
    document.getElementById('hud').classList.add('invisible');
    setTopBarVisible(false);
    G.state = 'MENU';
    stopGameLoop();
    exitLetterboxMode();    // restore normal layout before showing config screen (#401)
    document.getElementById('menu-overlay').classList.remove('hidden');
    triggerLobbyHeaderFade(); // (#625)
    randomizeTerrain(); // fresh name for next game
  }

  // Called when the scoreboard modal close button is clicked at end-of-battle.
  // Fades to black (2 s), then fades the menu in (1 s).
  function endGameFromScoreboard() {
    saveMatchHistory();

    // Close scoreboard modal
    document.getElementById('log-overlay').classList.add('hidden');

    // Fade to black
    const fadeEl = document.getElementById('fade-overlay');
    fadeEl.classList.add('fading-out');

    setTimeout(() => {
      // Hide all in-game UI
      document.getElementById('hud').classList.add('invisible');
      setTopBarVisible(false);
      G.state = 'MENU';
      stopGameLoop();
      exitLetterboxMode();    // restore normal layout (#401)
      resumeGame();
      randomizeTerrain();

      // Show menu behind the black overlay, then fade the overlay away
      const menuEl = document.getElementById('menu-overlay');
      menuEl.style.opacity = '0';
      menuEl.classList.remove('hidden');
      requestAnimationFrame(() => {
        // Fade overlay out and menu in simultaneously
        fadeEl.classList.remove('fading-out');   // triggers 2s fade-out (uses same transition)
        fadeEl.style.transition = 'opacity 1s ease';
        menuEl.style.transition = 'opacity 1s ease';
        menuEl.style.opacity = '1';
        triggerLobbyHeaderFade(); // (#625)
      });

      setTimeout(() => {
        // Clean up inline styles
        fadeEl.style.transition = '';
        menuEl.style.transition = '';
        menuEl.style.opacity   = '';
      }, 1200);
    }, 2000);
  }

  // ── Mine burial check ───────────────────────────────────────────────────
  function checkMineBurial() {
    if (!G.activeMines || G.activeMines.length === 0) return;
    const toTrigger = [];
    G.activeMines = G.activeMines.filter(mine => {
      if (Terrain.groundAt(mine.x) <= mine.y) {
        toTrigger.push(mine);
        return false;
      }
      return true;
    });
    // Trigger buried mines (normal explosion)
    toTrigger.forEach(mine => {
      Terrain.carve(mine.x, mine.y, mine.radius || 20);
      var buriedWeapon = { radius: mine.radius || 20, damage: mine.damage || 30 };
      applySplashDamage(mine.x, mine.y, buriedWeapon, null);
    });
  }

  // Removes any mine that no longer has terrain beneath it (called after Terrain.carve)
  function checkMineSupport() {
    if (!G.activeMines || G.activeMines.length === 0) return;
    G.activeMines = G.activeMines.filter(mine => {
      const groundY = Terrain.groundAt(mine.x);
      if (groundY > mine.y + 8) {
        G.floatingMessages.push({
          text: '\uD83D\uDCA3', x: mine.x, y: mine.y, age: 0, maxAge: 40, colour: '#ffaa00',
        });
        return false; // destroy mine
      }
      return true;
    });
  }

  // ── Tank collision resolution (#619) ──────────────────────────────────────
  // Called each frame during AIM state.
  // Detects overlapping tank bounding boxes, designates an Anchor tank per
  // touching group, pushes non-anchor tanks 1 px away, applies minor damage,
  // then launches any tank now above terrain via the shared airborne path.
  // Repeats until no overlap remains or the pass limit is reached.

  // A shared collision box keeps cosmetic sprite proportions out of gameplay.
  function tankBBox(tank) {
    const scale = Math.min(1.25, G.canvas.width / 1000);
    const rw = TANK_PROFILE.width * scale;
    const rh = TANK_PROFILE.height * scale;
    return {
      left:   tank.x - rw / 2,
      right:  tank.x + rw / 2,
      top:    tank.y - rh,
      bottom: tank.y,
    };
  }

  // Returns true if two bounding boxes overlap (strict — touching edges do not count).
  function bboxOverlaps(a, b) {
    return a.left < b.right && a.right > b.left &&
           a.top  < b.bottom && a.bottom > b.top;
  }

  // Collects all living, non-airborne tanks into a flat list.
  function collectLivingTanks() {
    const list = [];
    G.players.forEach(p => {
      if (!p.alive) return;
      p.tankRoster.forEach((tank, ri) => {
        if (!tank.alive || tank.hp <= 0) return;
        if (tank.airborne) return; // airborne tanks are handled by updateAirborneTanks
        list.push({ p, tank, ri });
      });
    });
    return list;
  }

  // Returns the entry that should be the Anchor for a touching pair (a, b).
  // activeTank is the { p, tank } for the currently active player.
  function pickAnchor(entA, entB, activeTank) {
    const yA = entA.tank.y;
    const yB = entB.tank.y;

    // Rule 1: lower Y value = higher on canvas = Anchor.
    if (yA < yB) return entA;
    if (yB < yA) return entB;

    // Tie-break: same Y.
    // Rule 2a: active tank is NOT the Anchor.
    const aIsActive = entA.tank === activeTank;
    const bIsActive = entB.tank === activeTank;
    if (aIsActive && !bIsActive) return entB;
    if (bIsActive && !aIsActive) return entA;

    // Rule 2b: tank belonging to current player is NOT the Anchor.
    const activePlayer = G.players[G.activeIdx];
    const aIsActivePlayer = entA.p === activePlayer;
    const bIsActivePlayer = entB.p === activePlayer;
    if (aIsActivePlayer && !bIsActivePlayer) return entB;
    if (bIsActivePlayer && !aIsActivePlayer) return entA;

    // Rule 2c: rightmost (highest X) is the Anchor.
    if (entA.tank.x > entB.tank.x) return entA;
    if (entB.tank.x > entA.tank.x) return entB;

    // Rule 2d: random pick.
    return Math.random() < 0.5 ? entA : entB;
  }

  function resolveCollisions() {
    if (G.state !== 'AIM') return;
    if (G.devDrag) return;  // suppress all collision damage during dev drag (#839)

    const tanks = collectLivingTanks();
    if (tanks.length < 2) return;

    const activePlayer = G.players[G.activeIdx];
    const activeTank   = activePlayer?.tankRoster[activePlayer?.activeTankIdx] ?? null;

    const PASS_LIMIT = 50;

    for (let pass = 0; pass < PASS_LIMIT; pass++) {
      // Build list of overlapping pairs for this pass.
      const overlaps = [];
      for (let i = 0; i < tanks.length; i++) {
        for (let j = i + 1; j < tanks.length; j++) {
          const entA = tanks[i];
          const entB = tanks[j];
          if (!entA.tank.alive || entB.tank.hp <= 0) continue;
          if (!entB.tank.alive || entA.tank.hp <= 0) continue;
          const bA = tankBBox(entA.tank);
          const bB = tankBBox(entB.tank);
          if (bboxOverlaps(bA, bB)) {
            overlaps.push({ entA, entB, bA, bB });
          }
        }
      }

      if (overlaps.length === 0) break; // no more collisions — done

      // Resolve each overlapping pair.
      for (const { entA, entB, bA, bB } of overlaps) {
        const anchor    = pickAnchor(entA, entB, activeTank);
        const nonAnchor = anchor === entA ? entB : entA;
        const anchorB   = anchor === entA ? bA : bB;
        const nonAnchorB = anchor === entA ? bB : bA;

        const aCx = (anchorB.left + anchorB.right) / 2;
        const aCy = (anchorB.top  + anchorB.bottom) / 2;
        const nCx = (nonAnchorB.left + nonAnchorB.right) / 2;
        const nCy = (nonAnchorB.top  + nonAnchorB.bottom) / 2;

        const dx = nCx - aCx;
        const dy = nCy - aCy;

        const perfectlyAligned = Math.abs(dx) < 0.5; // centres share the same X

        if (perfectlyAligned) {
          // Special case: damage both tanks; move non-anchor randomly left or right.
          const anchorTank = anchor.tank;
          const nonTank    = nonAnchor.tank;
          const hpBefore_a  = anchorTank.hp;
          const hpBefore_n  = nonTank.hp;
          anchorTank.hp    = Math.max(0, anchorTank.hp - 20);
          nonTank.hp       = Math.max(0, nonTank.hp    - 10);
          nonTank.x       += Math.random() < 0.5 ? -1 : 1;

          // Damage numbers + HUD refresh for anchor.
          const aDmg = hpBefore_a - anchorTank.hp;
          if (aDmg > 0) {
            spawnDamageNumber(anchorTank.x, anchorTank.y - 20, aDmg, false);
            if (anchor.p === activePlayer) refreshHpHUD(anchorTank.hp);
            if (anchorTank.hp <= 0) { anchorTank.hp = 0; anchorTank.alive = false; }
          }
          // Damage numbers + HUD refresh for non-anchor.
          const nDmg = hpBefore_n - nonTank.hp;
          if (nDmg > 0) {
            spawnDamageNumber(nonTank.x, nonTank.y - 20, nDmg, false);
            if (nonAnchor.p === activePlayer) refreshHpHUD(nonTank.hp);
            if (nonTank.hp <= 0) { nonTank.hp = 0; nonTank.alive = false; }
          }
        } else {
          // Normal case: push non-anchor 1 px away; apply 1–2 damage to non-anchor.
          const len = Math.hypot(dx, dy);
          const nx = dx / len;
          const ny = dy / len;
          // Round to nearest whole pixel per spec.
          const moveX = Math.round(nx);
          const moveY = Math.round(ny);
          nonAnchor.tank.x += moveX;
          nonAnchor.tank.y += moveY;

          const dmg = 1 + Math.floor(Math.random() * 2); // 1 or 2
          const hpBefore = nonAnchor.tank.hp;
          nonAnchor.tank.hp = Math.max(0, nonAnchor.tank.hp - dmg);
          const actualDmg = hpBefore - nonAnchor.tank.hp;
          if (actualDmg > 0) {
            spawnDamageNumber(nonAnchor.tank.x, nonAnchor.tank.y - 20, actualDmg, false);
            if (nonAnchor.p === activePlayer) refreshHpHUD(nonAnchor.tank.hp);
            if (nonAnchor.tank.hp <= 0) {
              nonAnchor.tank.hp    = 0;
              nonAnchor.tank.alive = false;
            }
          }
        }
      }

      // Post-pass: launch any living tank that is now above terrain.
      // Reuse the same logic as snapTanksToTerrainExcludingFallers (#613).
      tanks.forEach(ent => {
        const tank = ent.tank;
        if (!tank.alive || tank.hp <= 0 || tank.airborne) return;
        const groundY = Terrain.groundAt(tank.x);
        if (tank.y < groundY - 2) {
          tank.airborne = {
            vy:           0,
            parachute:    false,
            damageImmune: false,
            apexY:        tank.y,
            fromExplosion: false,
          };
        }
      });

      // Remove tanks now marked airborne from the living set for further passes.
      for (let i = tanks.length - 1; i >= 0; i--) {
        if (!tanks[i].tank.alive || tanks[i].tank.hp <= 0 || tanks[i].tank.airborne) {
          tanks.splice(i, 1);
        }
      }
    }
  }

window.addEventListener('load', init);

// ── Exports for animations.js and ui.js (circular imports — safe at call time) ──
export {
  applySplashDamage,
  forEachTank,
  findTankAt,
  resolveDevDrop,
  snapTanksToTerrain,
  snapTanksToTerrainExcludingFallers,
  checkMineBurial,
  checkMineSupport,
  placeRanks,
  applyFallDamage,
  launchTank,
  playSound,
  checkFallDamage,
  nextTurn,
  trackStat,
  evolveWind,
  // For ui.js:
  endRound,
  advanceToLivingPlayer,
  showHUD,
  startRound,
  startGameLoop,
  randomInitialWind,
  updateWindDisplay,
  checkMineProximity,
  updateAimDisplay,
  updatePowerCap,
  pauseGame,
  resumeGame,
  skipTurn,
  openColourPicker,
  _drawCpPreview,
  enterLetterboxMode,
  wirePlayerAccessors,
  initRestoredPlayers,
  refreshHpHUD,
  resetLobbyHeaderFade,
  logEvent,   // #814: exported so ui.js can record equipment-use events
};
