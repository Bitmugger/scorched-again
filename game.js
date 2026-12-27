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

import * as Weapons from './weapons.js';
import * as Terrain from './terrain.js';
import * as Physics from './physics.js';
import * as AI from './ai.js';
import * as Shop from './shop.js';
import { G } from './state.js';
import {
  generateBackground, drawSky, updateClouds,
  drawBalloon, drawPlane, drawAlienShip, drawBalloons,
  drawMessages, drawParticles, drawWindsock,
  getLabelOpacity, drawShieldBubble, drawFuelIndicator, drawCharredTerrain,
  drawBurningFlames, drawSweeps, drawMines, drawMud, drawNapalmLayer,
  spawnMushroomCloud, drawMushrooms, redraw,
  drawActiveTankMarker, drawTankBody, drawParachute, drawTanks,
  spawnDamageNumber,
  MUSHROOM_SCALES,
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
  updateBalloons, makeParticle, initParticles, updateParticles,
} from './entities.js';
import {
  onSurrender, openSettingsPanel, applySettings, executeSurrender,
  saveGame, getSaves, renderSaveList, doLoadGame,
  openHelp, openEquipmentOverlay, startFuelMove, handleFuelMove, endFuelMove,
  enterFscTargetPick, runFscSolver, openPassiveEquipOverlay,
  showWeaponInfo, closeWeaponInfo,
} from './ui.js';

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

  // Apply splash damage at (cx, cy) for a weapon. Handles shields, kills, scoring.
  function applySplashDamage(cx, cy, weapon, shooter) {
    const PX_PER_M = G.canvas.width / 1000;
    forEachTank((p, tank) => {
      if (tank.hp <= 0 || !tank.alive) return;
      const dist = Math.hypot(tank.x - cx, tank.y - cy);
      const dmg = Weapons.damageAt(weapon, dist / PX_PER_M);
      if (dmg <= 0) return;
      let actualDmg = dmg;

      // ── New percentage-based shield system ──────────────────────────────
      if (p.activeShieldId && p.shieldStrength > 0) {
        const shieldWeapon = Weapons.get(p.activeShieldId);
        if (shieldWeapon) {
          const isDirectHit = dist < 8;  // projectile landed on/near tank

          if (shieldWeapon.oneHitWonder) {
            // One Hit Wonder: absorb 100%, then gone regardless of hit type
            actualDmg = 0;
            p.shieldStrength = 0;
            p.activeShieldId = null;
            p.shield = 0;
            G.floatingMessages.push({ text: 'SHIELD GONE!', x: tank.x, y: tank.y - 50, age: 0, maxAge: 90, colour: '#ff4444' });
          } else if (isDirectHit) {
            // Direct hit: shield absorbs all damage, loses fixed strength
            const cost = p.activeShieldId === 'shield-2' ? 15 : 20;
            actualDmg = 0;
            p.shieldStrength -= cost;
            if (p.shieldStrength <= 0) {
              p.shieldStrength = 0;
              p.activeShieldId = null;
              p.shield = 0;
              G.floatingMessages.push({ text: 'SHIELD GONE!', x: tank.x, y: tank.y - 50, age: 0, maxAge: 90, colour: '#ffaa00' });
            } else {
              p.shield = p.shieldStrength;
            }
          } else {
            // Splash damage: proportional reduction
            const str = p.shieldStrength;
            const shieldFactor = str / 100;
            const costFactor = p.activeShieldId === 'shield-2' ? 0.3 : 0.5;
            actualDmg = Math.round(dmg * (1 - shieldFactor));
            const shieldLoss = Math.round(dmg * shieldFactor * costFactor);
            p.shieldStrength = Math.max(0, p.shieldStrength - shieldLoss);
            if (p.shieldStrength <= 0) {
              p.shieldStrength = 0;
              p.activeShieldId = null;
              p.shield = 0;
              G.floatingMessages.push({ text: 'SHIELD GONE!', x: tank.x, y: tank.y - 50, age: 0, maxAge: 90, colour: '#ffaa00' });
            } else {
              p.shield = p.shieldStrength;
            }
          }
        }
      }
      // Track damage score before deducting HP
      if (G.scoreMode === 'damage' && shooter && shooter.id !== p.id && tank.hp > 0) {
        shooter.score += Math.round(Math.min(actualDmg, tank.hp));
      }
      tank.hp -= actualDmg;
      p.lastAttacker = shooter ? shooter.id : null;
      // Floating damage number
      if (actualDmg > 0) {
        const isSelf = !!(shooter && shooter.id === p.id);
        spawnDamageNumber(tank.x, tank.y - 20, actualDmg, isSelf);
      }
      if (tank.hp <= 0) {
        tank.hp = 0;
        tank.alive = false;
        const isSelfKill = shooter && shooter.id === p.id;
        const isSelfDestruct = G.killedThisRound.length > 0 && G.killedThisRound[G.killedThisRound.length-1]?.selfDestruct;
        G.killedThisRound.push({ killer: shooter ? shooter.id : -1, victim: p.id });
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
  }

  // Snap all living tanks to terrain after explosions
  function snapTanksToTerrain() {
    forEachTank((p, tank) => {
      if (tank.hp <= 0 || !tank.alive) return;
      const groundY = Terrain.groundAt(tank.x) - 8;
      // Only snap downward — floating tanks settle to the surface.
      // Tanks below the surface (tank.y > groundY) are buried; leave them in place.
      if (tank.y < groundY) tank.y = groundY;
    });
  }

  // (state variables removed — now live in G)

  // ── Save/load ─────────────────────────────────────────────────────────────
  const SAVE_KEY = 'scorched-again-saves';

  // ── Environment presets ──────────────────────────────────────────────────
  const ENV_PRESETS = {
    'classic':        { terrain: 'hilly',     background: 'sunny',  windPreset: 'mild',   windMin: 0,  windMax: 30,  cloudDensity: 'light', shotWrap: 'off',  postApocalypse: 'off' },
    'mountain-siege': { terrain: 'mountains', background: 'stormy', windPreset: 'strong', windMin: 10, windMax: 60,  cloudDensity: 'medium', shotWrap: 'off', postApocalypse: 'off' },
    'canyon-duel':    { terrain: 'canyon',    background: 'sunny',  windPreset: 'mild',   windMin: 0,  windMax: 30,  cloudDensity: 'light', shotWrap: 'off',  postApocalypse: 'off' },
    'night-raid':     { terrain: 'hilly',     background: 'stars',  windPreset: 'strong', windMin: 10, windMax: 60,  cloudDensity: 'off',   shotWrap: 'off',  postApocalypse: 'off' },
    'wasteland':      { terrain: 'plains',    background: 'stars',  windPreset: 'mild',   windMin: 0,  windMax: 30,  cloudDensity: 'off',   shotWrap: 'off',  postApocalypse: 'on' },
    'chaos':          { terrain: 'chaos',     background: 'stormy', windPreset: 'gale',   windMin: 30, windMax: 100, cloudDensity: 'heavy', shotWrap: 'wrap', postApocalypse: 'on' },
    'alien-front':    { terrain: 'mountains', background: 'stars',  windPreset: 'gale',   windMin: 30, windMax: 100, cloudDensity: 'off',   shotWrap: 'wrap', postApocalypse: 'on' },
  };

  function applyEnvironmentPreset(presetId) {
    const p = ENV_PRESETS[presetId];
    if (!p) return;
    document.getElementById('opt-terrain').value       = p.terrain;
    document.getElementById('opt-background').value     = p.background;
    document.getElementById('opt-wind-preset').value    = p.windPreset;
    document.getElementById('opt-wind-min').value       = p.windMin;
    document.getElementById('opt-wind-max').value       = p.windMax;
    document.getElementById('opt-cloud-density').value  = p.cloudDensity;
    document.getElementById('opt-shot-wrap').value      = p.shotWrap;
    document.getElementById('opt-post-apocalypse').value = p.postApocalypse;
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
    if (ENV_PRESETS[env]) {
      applyEnvironmentPreset(env);
    }
    // 'custom' — leave all controls as the user set them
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
    const profile = document.getElementById('opt-terrain').value || 'hilly';
    G.generatedBattleName = generateBattleName(profile);
    const input = document.getElementById('opt-battle-name');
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



  // ── Audio (Web Audio API procedural sounds) ───────────────────────────────
  function ensureAudio() {
    if (!G.audioCtx) G.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return G.audioCtx;
  }

  function playSound(type) {
    if (G.masterVolume === 0) return;
    try {
      const ctx2 = ensureAudio();
      const gain = ctx2.createGain();
      gain.gain.setValueAtTime(G.masterVolume * 0.5, ctx2.currentTime);
      gain.connect(ctx2.destination);

      switch (type) {
        case 'fire': {
          const osc = ctx2.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(220, ctx2.currentTime);
          osc.frequency.exponentialRampToValueAtTime(80, ctx2.currentTime + 0.15);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.15);
          osc.connect(gain);
          osc.start();
          osc.stop(ctx2.currentTime + 0.15);
          break;
        }
        case 'explosion': {
          const bufSize = ctx2.sampleRate * 0.4;
          const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
          const data = buf.getChannelData(0);
          for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
          const src = ctx2.createBufferSource();
          src.buffer = buf;
          const filter = ctx2.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = 400;
          src.connect(filter);
          filter.connect(gain);
          gain.gain.setValueAtTime(G.masterVolume, ctx2.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.4);
          src.start();
          break;
        }
        case 'balloon': {
          const osc = ctx2.createOscillator();
          osc.frequency.setValueAtTime(800, ctx2.currentTime);
          osc.frequency.exponentialRampToValueAtTime(200, ctx2.currentTime + 0.08);
          gain.gain.setValueAtTime(G.masterVolume * 0.6, ctx2.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.08);
          osc.connect(gain);
          osc.start();
          osc.stop(ctx2.currentTime + 0.1);
          break;
        }
        case 'buy': {
          const osc = ctx2.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(1200, ctx2.currentTime);
          osc.frequency.setValueAtTime(1600, ctx2.currentTime + 0.05);
          gain.gain.setValueAtTime(G.masterVolume * 0.3, ctx2.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.15);
          osc.connect(gain);
          osc.start();
          osc.stop(ctx2.currentTime + 0.15);
          break;
        }
        case 'nuke':
        case 'nuke-sm':
        case 'nuke-xl': {
          // Deep procedural nuclear boom: filtered noise burst + sub-bass thump
          const duration = type === 'nuke-xl' ? 2.2 : type === 'nuke-sm' ? 1.4 : 1.8;
          const bufSize = Math.floor(ctx2.sampleRate * duration);
          const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
          const data = buf.getChannelData(0);
          for (let i = 0; i < bufSize; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 1.6);
          }
          const src = ctx2.createBufferSource();
          src.buffer = buf;
          const lp = ctx2.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = type === 'nuke-xl' ? 90 : type === 'nuke-sm' ? 160 : 120;
          lp.Q.value = 2;
          src.connect(lp);
          lp.connect(gain);
          gain.gain.setValueAtTime(G.masterVolume * 1.2, ctx2.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + duration);
          src.start();
          // Sub-bass sine thump underneath
          const sub = ctx2.createOscillator();
          const subGain = ctx2.createGain();
          sub.type = 'sine';
          const subFreq = type === 'nuke-xl' ? 28 : type === 'nuke-sm' ? 50 : 38;
          sub.frequency.setValueAtTime(subFreq, ctx2.currentTime);
          sub.frequency.exponentialRampToValueAtTime(12, ctx2.currentTime + duration * 0.6);
          subGain.gain.setValueAtTime(G.masterVolume * 0.9, ctx2.currentTime);
          subGain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + duration * 0.5);
          sub.connect(subGain);
          subGain.connect(ctx2.destination);
          sub.start();
          sub.stop(ctx2.currentTime + duration * 0.6);
          break;
        }
      }
    } catch (e) {}
  }


  // ── Boot ──────────────────────────────────────────────────────────────────
  function init() {
    G.canvas = document.getElementById('game-canvas');
    G.ctx    = G.canvas.getContext('2d');

    resizeCanvas();
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(resizeCanvas, 250);
    });

    buildMenu();
    document.getElementById('start-btn').addEventListener('click', startGame);

    // Environment preset selector
    document.getElementById('opt-environment').addEventListener('change', e => {
      if (e.target.value !== 'custom' && e.target.value !== 'random') {
        applyEnvironmentPreset(e.target.value);
      }
    });

    // Wind preset → populate min/max; editing min/max → switch to Custom
    const WIND_PRESETS = { none: [0,0], mild: [0,30], strong: [10,60], gale: [30,100] };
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

    // Any advanced setting change → mark environment as Custom
    ['opt-terrain','opt-background','opt-cloud-density','opt-shot-wrap',
     'opt-post-apocalypse','opt-flying-craft','opt-drop-order','opt-price-inflation'].forEach(id => {
      document.getElementById(id).addEventListener('change', () => {
        document.getElementById('opt-environment').value = 'custom';
      });
    });
    ['opt-tanks','opt-balloon-wind','opt-max-tanks','opt-interest-rate'].forEach(id => {
      document.getElementById(id).addEventListener('input', () => {
        document.getElementById('opt-environment').value = 'custom';
      });
    });
    document.getElementById('fire-btn').addEventListener('click', onFire);
    document.getElementById('use-equipment-btn').addEventListener('click', () => {
      if (G.state !== 'AIM') return;
      const player = G.players[G.activeIdx];
      if (!player || player.aiType) return;
      openEquipmentOverlay(player);
    });
    document.getElementById('equipment-close-btn').addEventListener('click', () => {
      document.getElementById('equipment-overlay').classList.add('hidden');
    });
    document.getElementById('passive-equip-close-btn')?.addEventListener('click', () => {
      document.getElementById('passive-equip-overlay').classList.add('hidden');
    });
    document.getElementById('shop-btn').addEventListener('click', () => {
      if (G.state !== 'AIM') return;
      const player = G.players[G.activeIdx];
      if (!player || player.aiType) return;
      openShopForPlayer(player);
    });
    document.getElementById('surrender-btn').addEventListener('click', onSurrender);
    document.getElementById('surrender-confirm').addEventListener('click', () => {
      document.getElementById('surrender-dialog').classList.add('hidden');
      executeSurrender();
    });
    document.getElementById('surrender-cancel').addEventListener('click', () => {
      document.getElementById('surrender-dialog').classList.add('hidden');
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
      if (G.state === 'MENU') return;
      openBattleLog('scoreboard');
    });
    document.getElementById('log-close-btn').addEventListener('click', () => {
      document.getElementById('log-overlay').classList.add('hidden');
    });
    document.querySelectorAll('.log-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.log-tab').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const sub = document.getElementById('log-subtitle');
        if (sub) sub.textContent = btn.dataset.tab === 'scoreboard' ? 'Scoreboard' : 'Battle Log';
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

    // ── Quit Battle ────────────────────────────────────────────────────────
    document.getElementById('quit-battle-btn').addEventListener('click', () => {
      if (G.state === 'MENU') return;
      document.getElementById('quit-dialog').classList.remove('hidden');
    });
    document.getElementById('quit-cancel').addEventListener('click', () => {
      document.getElementById('quit-dialog').classList.add('hidden');
    });
    document.getElementById('quit-confirm').addEventListener('click', () => {
      document.getElementById('quit-dialog').classList.add('hidden');
      // Hide all battle overlays and return to menu without recording a winner
      document.getElementById('top-bar').classList.add('invisible');
      document.getElementById('hud').classList.add('invisible');
      document.getElementById('round-end-overlay').classList.add('hidden');
      document.getElementById('shop-overlay').classList.add('hidden');
      document.getElementById('equipment-overlay').classList.add('hidden');
      document.getElementById('passive-equip-overlay').classList.add('hidden');
      document.getElementById('surrender-dialog').classList.add('hidden');
      document.getElementById('settings-overlay').classList.add('hidden');
      G.state = 'MENU';
      G.players = [];
      document.getElementById('menu-overlay').classList.remove('hidden');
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

    document.getElementById('angle').addEventListener('input', onAngleSlider);
    document.getElementById('power').addEventListener('input', e => {
      // Enforce power cap
      if (G.state === 'AIM' && G.players[G.activeIdx]) {
        const maxPower = Math.max(20, G.players[G.activeIdx].hp);
        if (parseInt(e.target.value) > maxPower) e.target.value = maxPower;
      }
      document.getElementById('power-value').textContent = e.target.value;
    });
    document.getElementById('angle-indicator').addEventListener('click', flipAimDir);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', e => {
      if (e.key === 'Shift') {
        G.shiftHeld        = false;
        G.shiftReleaseTime = Date.now();
      }
    });

    // Advanced settings panel slide
    // Wait for slide-out to complete before hiding main (avoids blank-space stacking)
    document.getElementById('advanced-toggle-btn').addEventListener('click', () => {
      const mainOpts = document.getElementById('main-opts');
      const advOpts  = document.getElementById('advanced-opts');
      mainOpts.classList.add('slide-out');
      setTimeout(() => {
        mainOpts.style.display = 'none';
        advOpts.classList.remove('hidden');
        setTimeout(() => advOpts.classList.add('slide-in'), 10);
      }, 450);
    });
    document.getElementById('advanced-back-btn').addEventListener('click', () => {
      const mainOpts = document.getElementById('main-opts');
      const advOpts  = document.getElementById('advanced-opts');
      advOpts.classList.remove('slide-in');
      setTimeout(() => {
        advOpts.classList.add('hidden');
        mainOpts.style.display = '';
        mainOpts.classList.remove('slide-out');
      }, 450);
    });

    // Help system
    document.getElementById('help-btn').addEventListener('click', () => openHelp('overview'));
    document.getElementById('help-close-btn').addEventListener('click', () => {
      const ov = document.getElementById('help-overlay');
      ov.classList.remove('slide-in');
      setTimeout(() => ov.classList.add('hidden'), 450);
      closeWeaponInfo();
    });
    document.getElementById('weapon-info-close').addEventListener('click', closeWeaponInfo);

    // Volume slider
    const volSlider = document.getElementById('settings-volume');
    const volValue  = document.getElementById('settings-volume-value');
    if (volSlider) {
      volSlider.addEventListener('input', e => {
        G.masterVolume = parseInt(e.target.value, 10) / 100;
        volValue.textContent = e.target.value + '%';
        localStorage.setItem('scorched-volume', e.target.value);
      });
      const savedVol = localStorage.getItem('scorched-volume');
      if (savedVol) {
        G.masterVolume = parseInt(savedVol, 10) / 100;
        volSlider.value = savedVol;
        volValue.textContent = savedVol + '%';
      }
    }

    // Randomise terrain dropdown and generate initial battle name on page load
    randomizeTerrain();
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
    kmhEl.innerHTML = `${kmh} km/h <span style="font-size:1em;font-weight:bold;opacity:0.80">· ${desc.toUpperCase()}</span>`;
  }

  // ── Game loop (drives particle animation during AIM / DROPPING) ─────────
  function startGameLoop() {
    if (G.gameLoopId) return;
    (function loop() {
      updateParticles();
      updateClouds();
      updateBalloons();
      if (G.state === 'DROPPING') {
        updateDroppers();
        redraw();
      } else if (G.state === 'AIM' || G.state === 'BOMBING') {
        redraw();
      }
      G.gameLoopId = requestAnimationFrame(loop);
    })();
  }

  function stopGameLoop() {
    if (G.gameLoopId) { cancelAnimationFrame(G.gameLoopId); G.gameLoopId = null; }
  }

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
    redraw();
  }

  function flipAimDir() {
    if (G.state !== 'AIM') return;
    // Mirror across vertical axis; at exactly 90° nudge left so flip is visible
    G.aimInternal = G.aimInternal === 90 ? 91 : 180 - G.aimInternal;
    updateAimDisplay();
  }

  function onAngleSlider(e) {
    // Slider position → aimInternal: centre (90) = straight up
    G.aimInternal = Math.max(1, Math.min(179, 180 - parseInt(e.target.value, 10)));
    updateAimDisplay();
  }

  function onKeyDown(e) {
    if (e.key === 'Shift') {
      G.shiftHeld        = true;
      G.shiftReleaseTime = null;
      return;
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
        endFuelMove();
        return;
      }
      return; // block other keys during fuel move
    }

    // Block letter shortcuts when typing in an input or when a modal overlay is open
    const isTyping = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    const isOverlayOpen = ['settings-overlay', 'surrender-dialog', 'shop-overlay',
      'equipment-overlay', 'help-overlay', 'passive-equip-overlay', 'weapon-info-panel']
      .some(id => !document.getElementById(id)?.classList.contains('hidden'));

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      G.aimInternal = Math.min(179, G.aimInternal + 1);
      updateAimDisplay();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      G.aimInternal = Math.max(1, G.aimInternal - 1);
      updateAimDisplay();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const el = document.getElementById('power');
      const maxPower = Math.max(20, G.players[G.activeIdx].hp);
      el.value = Math.min(maxPower, parseInt(el.value, 10) + 1);
      document.getElementById('power-value').textContent = el.value;
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const el = document.getElementById('power');
      el.value = Math.max(1, parseInt(el.value, 10) - 1);
      document.getElementById('power-value').textContent = el.value;
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      onFire();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      cycleTank(e.shiftKey ? -1 : 1);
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
        openBattleLog();
      } else if (k === 'h' || k === 'H' || k === '?') {
        e.preventDefault();
        openHelp();
      } else if (k === ']' || k === 'w' || k === 'W') {
        e.preventDefault();
        cycleWeapon(1);
      } else if (k === '[' || k === 'q' || k === 'Q') {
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
    G.aimInternal = newTank.angle || 90;
    updateAimDisplay();
    const powerEl = document.getElementById('power');
    powerEl.value = newTank.power || 50;
    document.getElementById('power-value').textContent = powerEl.value;

    // Restore weapon selection
    const weaponSel = document.getElementById('weapon-select');
    if (newTank.weaponId && weaponSel.querySelector(`option[value="${newTank.weaponId}"]`)) {
      weaponSel.value = newTank.weaponId;
    } else {
      weaponSel.value = 'baby-missile';
    }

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
  const DEFAULT_PLAYERS = [
    { name: 'Team 1', type: 'human' },
    { name: 'Team 2', type: 'human' },
  ];

  let playerDefs = DEFAULT_PLAYERS.map(p => ({ ...p }));

  function buildMenu() {
    const rows = document.getElementById('player-rows');
    rows.innerHTML = '';
    playerDefs.forEach((p, i) => {
      const row = document.createElement('div');
      row.className = 'player-row';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.value = p.name;
      nameInput.addEventListener('input', e => { playerDefs[i].name = e.target.value; });

      const typeSelect = document.createElement('select');
      [{ v: 'human', l: 'Human' }, ...AI.list().map(a => ({ v: a.id, l: a.label }))]
        .forEach(opt => {
          const o = document.createElement('option');
          o.value = opt.v;
          o.textContent = opt.l;
          if (p.type === opt.v) o.selected = true;
          typeSelect.appendChild(o);
        });
      typeSelect.addEventListener('change', e => { playerDefs[i].type = e.target.value; });

      const tanksInput = document.createElement('input');
      tanksInput.type = 'number';
      tanksInput.min = 1;
      tanksInput.max = 10;
      tanksInput.value = p.tanks || '';
      tanksInput.placeholder = document.getElementById('opt-tanks')?.value || '3';
      tanksInput.title = 'Tanks for this player (blank = use global setting)';
      tanksInput.className = 'player-tanks-input';
      tanksInput.addEventListener('input', e => {
        var v = parseInt(e.target.value, 10);
        if (v >= 1 && v <= 10) { playerDefs[i].tanks = v; }
        else { delete playerDefs[i].tanks; }
      });

      const removeBtn = document.createElement('button');
      removeBtn.className = 'remove-btn';
      removeBtn.textContent = '✕';
      removeBtn.addEventListener('click', () => {
        if (playerDefs.length > 2) {
          playerDefs.splice(i, 1);
          buildMenu();
        }
      });

      row.appendChild(nameInput);
      row.appendChild(typeSelect);
      row.appendChild(tanksInput);
      row.appendChild(removeBtn);
      rows.appendChild(row);
    });

    document.getElementById('add-player-btn').onclick = () => {
      if (playerDefs.length < 10) {
        playerDefs.push({ name: `Team ${playerDefs.length + 1}`, type: 'human' });
        buildMenu();
      }
    };
  }

  // ── Tank name pool ────────────────────────────────────────────────────────
  // ~70 % North American / British, ~30 % other cultures (Latin alphabet only)
  // ── RESERVED — do not add these names (they are weapon/NPC names) ──
  // 'Mirtle'  → Muddy Mirtle (weapon)
  // 'Dan'     → Dirty Dan (weapon)
  const TANK_NAMES = [
    // North American / British — male
    'James','Oliver','William','Henry','George','Jack','Charlie','Thomas','Arthur','Harry',
    'Edward','Frederick','Albert','Walter','Harold','Leonard','Ernest','Alfred','Cecil','Percy',
    'Robert','Richard','Charles','David','Michael','John','Daniel','Matthew','Andrew','Patrick',
    'Samuel','Benjamin','Nathan','Ethan','Caleb','Luke','Aaron','Adam','Dylan','Evan',
    'Logan','Ryan','Blake','Brody','Cole','Drew','Grant','Hayes','Knox','Lane',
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
    'Mei','Yuki','Hana','Sakura','Aiko','Mika','Yuna','Ji','Lin','Ting',
    // Other cultures — Nordic / Scandinavian
    'Erik','Lars','Bjorn','Leif','Gunnar','Sven','Axel','Sigurd','Rolf','Magnus',
    'Astrid','Ingrid','Sigrid','Freya','Ragnhild','Solveig','Gudrun','Thyra','Åse','Bodil',
    // Other cultures — African
    'Kwame','Kofi','Chidi','Emeka','Femi','Seun','Tunde','Ade','Bola','Yemi',
    'Amara','Adaeze','Ngozi','Chisom','Aisha','Zola','Thandi','Nandi','Sade','Yetunde',
  ];

  function shuffleArray(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ── Game start ────────────────────────────────────────────────────────────
  const PLAYER_COLOURS = [
    '#e06060', '#60a0e0', '#60e060', '#e0c060',
    '#c060e0', '#60e0c0', '#e08060', '#a0a0e0',
    '#e060a0', '#80e080'
  ];

  function startGame() {
    resolveEnvironment();
    G.tanksPerPlayer = parseInt(document.getElementById('opt-tanks').value, 10) || 3;
    G.terrainProfile = document.getElementById('opt-terrain').value || 'hilly';
    const nameInput  = document.getElementById('opt-battle-name').value.trim();
    G.battleName       = nameInput || G.generatedBattleName;
    const startCash  = parseInt(document.getElementById('opt-starting-cash').value, 10) || 0;
    const packValue  = document.getElementById('opt-weapon-pack').value;
    const packBudget = packValue === 'all' ? 'all' : (parseInt(packValue, 10) || 0);
    generateBackground();
    G.windMinKmh  = Math.max(0, parseInt(document.getElementById('opt-wind-min').value, 10) || 0);
    G.windMaxKmh  = Math.max(G.windMinKmh, parseInt(document.getElementById('opt-wind-max').value, 10) || 30);
    const gravSel = document.getElementById('opt-gravity').value;
    G.gravity = gravSel === 'custom'
      ? Math.max(0.1, parseFloat(document.getElementById('opt-gravity-ms2').value) || 9.8)
      : parseFloat(gravSel);

    // Read new advanced settings
    G.flyingCraftEnabled   = document.getElementById('opt-flying-craft').value !== 'off';
    G.balloonMaxWindKmh    = parseInt(document.getElementById('opt-balloon-wind').value, 10) || 20;
    G.shotWrap             = document.getElementById('opt-shot-wrap').value;
    G.cloudDensity         = document.getElementById('opt-cloud-density').value;
    G.postApocalypse       = document.getElementById('opt-post-apocalypse').value === 'on';
    G.dropOrder            = document.getElementById('opt-drop-order').value || 'grouped';
    G.maxTanksOnScreen     = parseInt(document.getElementById('opt-max-tanks').value, 10) || 6;
    G.interestRate         = Math.max(0, Math.min(20, parseInt(document.getElementById('opt-interest-rate').value, 10) || 5)) / 100;
    G.weaponPriceInflation = document.getElementById('opt-price-inflation').value === 'on';
    G.weaponPrices         = {};
    G.scoreMode            = document.getElementById('opt-score-mode').value;
    G.rewardMode           = document.getElementById('opt-reward-mode')?.value || 'fixed';
    G.killReward           = 1000;
    G.killCount            = 0;
    G.roundPurchases       = {};

    // Validate maxTanksOnScreen vs player count
    const nPlayers = playerDefs.length;
    if (G.maxTanksOnScreen % nPlayers !== 0) {
      const lower = Math.floor(G.maxTanksOnScreen / nPlayers) * nPlayers || nPlayers;
      const upper = Math.ceil(G.maxTanksOnScreen / nPlayers) * nPlayers;
      const correction = Math.abs(lower - G.maxTanksOnScreen) <= Math.abs(upper - G.maxTanksOnScreen) ? lower : upper;
      const yes = confirm(`Max tanks on screen (${G.maxTanksOnScreen}) is not a multiple of player count (${nPlayers}).\n\nCorrect to ${correction}?`);
      if (yes) {
        G.maxTanksOnScreen = correction;
        document.getElementById('opt-max-tanks').value = correction;
      }
    }

    G.players = playerDefs.map((def, i) => {
      const p = {
        id:          i,
        name:        def.name || `Team ${i + 1}`,
        aiType:      def.type !== 'human' ? def.type : null,
        colour:      PLAYER_COLOURS[i % PLAYER_COLOURS.length],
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
        shield:        0,       // legacy (keep for renderer compat — mirrors shieldStrength)
        deflector:     false,   // legacy (retired — no longer used)
        shieldStrength: 0,
        activeShieldId: null,
        burning:       false,
        // ── Multi-tank roster ──
        tankRoster:    [{ x: 0, y: 0, hp: 100, alive: true, angle: 90, power: 50, weaponId: 'baby-missile' }],
        activeTankIdx: 0,
      };
      // Convenience getters/setters that delegate to the active tank in the roster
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

    G.round = 1;
    G.battleLog = [];
    G.battleOver = false;
    giveStarterPack(packBudget);
    document.getElementById('menu-overlay').classList.add('hidden');
    startGameLoop();
    startRound();
  }

  // Give every player the same randomly-assembled weapon pack worth up to `budget`.
  // Pass budget='all' for Loaded for Bear (1 of every weapon and equipment).
  // Pack value is not deducted from their cash.
  function giveStarterPack(budget) {
    if (budget === 'all') {
      const pack = {};
      Weapons.shopList().forEach(w => { pack[w.id] = 1; });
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
    G.battleLog.push({ type, ts: Date.now(), round: G.round, ...data });
  }

  function openBattleLog(tab) {
    const overlay = document.getElementById('log-overlay');
    overlay.classList.remove('hidden');
    document.getElementById('log-battle-title').textContent = G.battleName || 'Battle Log';
    const sub = document.getElementById('log-subtitle');
    if (sub) sub.textContent = tab === 'scoreboard' ? 'Scoreboard' : 'Battle Log';
    // Show export buttons only when battle is over
    document.getElementById('log-export').classList.toggle('hidden', !G.battleOver);
    // Activate requested tab
    document.querySelectorAll('.log-tab').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    renderLogTab(tab);
  }

  function renderLogTab(tab) {
    const el = document.getElementById('log-content');
    if (tab === 'scoreboard') {
      const sorted = G.players.slice().sort((a, b) => b.score - a.score);
      let html = `<table class="scoreboard-table">
        <thead><tr>
          <th>Team</th><th>Score</th><th>Rewards</th><th>Cash</th><th>Tanks</th><th>Alive</th>
        </tr></thead><tbody>`;
      sorted.forEach(p => {
        const alive = p.tankRoster.filter(t => t.alive && t.hp > 0).length;
        const total = p.tankRoster.length;
        const rewards = p.totalRewards || 0;
        html += `<tr>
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
    } else {
      // Battle log tab
      let html = '';
      let lastRound = -1;
      G.battleLog.forEach(e => {
        if (e.round !== lastRound) {
          lastRound = e.round;
          html += `<div class="log-entry log-entry-round">── Round ${e.round} ──</div>`;
        }
        if (e.type === 'shot') {
          const tankSuffix = e.tankName ? ` (${e.tankName})` : '';
          // Hide angle/power during active battle; show after
          const params = G.battleOver ? ` · ${Math.round(e.angleDeg <= 90 ? e.angleDeg : 180 - e.angleDeg)}° · pwr ${Math.round(e.power)}` : '';
          html += `<div class="log-entry log-entry-shot" style="border-left:2px solid ${e.playerColour};padding-left:6px"><span style="color:${e.playerColour}">${e.playerName}${tankSuffix}</span> fires ${e.weaponName}${params}</div>`;
        } else if (e.type === 'kill') {
          const tankSuffix = e.victimTank ? ` (${e.victimTank})` : '';
          html += `<div class="log-entry log-entry-kill">💥 <span style="color:${e.victimColour}">${e.victimPlayer}${tankSuffix}</span> destroyed by ${e.killerLabel}</div>`;
        } else if (e.type === 'round-start') {
          // Already shown as group header above
        } else if (e.type === 'battle-end') {
          html += `<div class="log-entry log-entry-event">${e.text}</div>`;
        }
      });
      el.innerHTML = html || '<p style="opacity:0.5">No events yet.</p>';
    }
  }

  function buildLogMarkdown() {
    const date = new Date().toLocaleString();
    let md = `# ${G.battleName || 'Battle'}\n\n*${date}*\n\n`;

    // Final scoreboard
    md += '## Final Scoreboard\n\n';
    md += '| Player | Score | Kills | Cash |\n|---|---|---|---|\n';
    G.players.forEach(p => {
      const kills = G.battleLog.filter(e => e.type === 'kill' && e.killerLabel && e.killerLabel.startsWith(p.name)).length;
      md += `| ${p.name} | ${p.score} | ${kills} | $${p.cash} |\n`;
    });

    // Battle log
    md += '\n## Battle Log\n\n';
    let lastRound = -1;
    G.battleLog.forEach(e => {
      if (e.round !== lastRound) {
        lastRound = e.round;
        md += `\n### Round ${e.round}\n\n`;
      }
      if (e.type === 'shot') {
        const tankSuffix = e.tankName ? ` (${e.tankName})` : '';
        const params = ` · ${Math.round(e.angleDeg <= 90 ? e.angleDeg : 180 - e.angleDeg)}° · pwr ${Math.round(e.power)}`;
        md += `- **${e.playerName}${tankSuffix}** fires ${e.weaponName}${params}\n`;
      } else if (e.type === 'kill') {
        const tankSuffix = e.victimTank ? ` (${e.victimTank})` : '';
        md += `- 💥 **${e.victimPlayer}${tankSuffix}** destroyed by ${e.killerLabel}\n`;
      } else if (e.type === 'battle-end') {
        md += `\n*${e.text}*\n`;
      }
    });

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

    G.wind = randomInitialWind();
    G.killedThisRound = [];
    G.activeMines     = [];
    // Progressive (rounds): update kill reward each round
    if (G.rewardMode === 'progressive-rounds') {
      G.killReward = Math.min(1000 + (G.round - 1) * 100, 5000);
    }
    initParticles();
    G.balloons        = [];
    G.floatingMessages = [];

    // Build tank rosters for each living player
    const numLivingPlayers = G.players.filter(p => p.lives > 0).length;
    G.players.forEach(p => {
      if (p.lives > 0) {
        const slots = Math.max(1, Math.min(p.lives, Math.floor(G.maxTanksOnScreen / (numLivingPlayers || 1))));
        const prevRoster = p.tankRoster || [];
        p.tankRoster = Array.from({ length: slots }, (_, si) => ({
          x: 0, y: 0, hp: 100, alive: true,
          angle:    prevRoster[si]?.angle    ?? 90,
          power:    prevRoster[si]?.power    ?? 50,
          weaponId: prevRoster[si]?.weaponId || 'baby-missile',
          name: (p.tankNames && p.tankNames[si]) || `Tank ${si + 1}`,
        }));
        p.activeTankIdx = 0;
        // Do NOT reset shieldStrength/activeShieldId — shields persist across rounds.
        p.shield = p.shieldStrength || 0;   // keep renderer compat
        p.deflector = false; p.burning = false; p._deathProcessed = false;
      } else {
        p.tankRoster = [{ x: 0, y: 0, hp: 0, alive: false, angle: 90, power: 50, weaponId: 'baby-missile', name: '—' }];
        p.activeTankIdx = 0;
      }
    });

    // Reset turn cycle tracking
    G.turnCycle          = 1;
    G.turnsThisCycle     = 0;
    G.livingAtCycleStart = G.players.filter(p => p.lives > 0).length;

    Terrain.generate(G.canvas.width, G.canvas.height, G.terrainProfile);
    G.terrain_charred = new Uint8Array(G.canvas.width);
    G.diedThisTurn = [];
    placeRanks();

    // Spawn 0 or 1 balloon at round start (40% chance)
    const startBalloons = Math.random() < 0.4 ? 1 : 0;
    for (let i = 0; i < startBalloons; i++) maybeSpawnBalloon();

    redraw();

    // Round 1: randomise starting player and tank so the first shot is never predictably player 0.
    // Later rounds keep the existing order (player 0 always opens the round).
    if (G.round === 1) {
      const living = G.players.filter(p => p.lives > 0);
      if (living.length > 0) {
        const sp = living[Math.floor(Math.random() * living.length)];
        G.activeIdx = G.players.indexOf(sp);
        const aliveRoster = sp.tankRoster.filter(t => t.alive && t.hp > 0);
        if (aliveRoster.length > 0) {
          sp.activeTankIdx = sp.tankRoster.indexOf(
            aliveRoster[Math.floor(Math.random() * aliveRoster.length)]
          );
        }
      }
    } else {
      G.activeIdx = 0;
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
        t.y = Terrain.groundAt(t.x) - 8;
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
        t.y = Terrain.groundAt(t.x) - 8;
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
    // Simple AI buying: spend up to 30% of cash on weapons
    const budget = Math.floor(player.cash * 0.3);
    let spent = 0;
    const list = Weapons.shopList().filter(w => !w.utility && w.cost <= budget);
    list.sort((a, b) => b.cost - a.cost);
    for (const w of list) {
      if (spent + w.cost > budget) continue;
      if (Shop.buy(player, w.id)) spent += w.cost;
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
    Shop.open(player, () => {
      // After shop closes, re-show HUD
      showHUD();
    }, (weaponId, qty) => {
      // Track purchases for price inflation
      G.roundPurchases[weaponId] = (G.roundPurchases[weaponId] || 0) + qty;
    });
  }

  // ── Parachute drop-in phase ───────────────────────────────────────────────
  function beginDropPhase() {
    G.state = 'DROPPING';
    setTopBarVisible(true);
    updateTopBar();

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
    const terminalV = 3.5;           // px/frame top speed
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

      const groundY = Terrain.groundAt(tank.x) - 8;

      if (d.dropY >= groundY) {
        // Landed — snap to terrain
        d.dropY = groundY;
        tank.y  = groundY;
        d.done  = true;
      } else {
        tank.y = d.dropY;
      }
    });

    // All down? Transition to aim phase.
    if (G.droppers.every(d => d.done)) {
      G.droppers = [];
      beginAimPhase();
    }
  }

  // ── Fall damage system ───────────────────────────────────────────────────
  // Check if any living tanks are now airborne after terrain was carved.
  // Returns a Promise that resolves after all fall animations complete.
  function checkFallDamage(done) {
    const newFallers = [];
    forEachTank((p, tank, ri) => {
      if (tank.hp <= 0 || !tank.alive) return;
      const groundY = Terrain.groundAt(tank.x) - 8;
      if (tank.y < groundY - 2) {
        // Tank is airborne — ground was carved from beneath
        newFallers.push({ p, tank, rosterIdx: ri, apexY: tank.y, vy: 2, done: false });
      }
    });

    if (newFallers.length === 0) {
      if (done) done();
      return;
    }

    G.fallers = newFallers;
    animateFallers(done);
  }

  function animateFallers(done) {
    function step() {
      let allDone = true;
      G.fallers.forEach(f => {
        if (f.done) return;
        const tank = f.tank || f.p.tankRoster[f.rosterIdx || f.p.activeTankIdx];
        f.vy += 0.15;
        tank.y += f.vy;
        // Track apex: update apexY while tank is still moving upward (#224)
        if (f.vy < 0) f.apexY = Math.min(f.apexY, tank.y);
        const groundY = Terrain.groundAt(tank.x) - 8;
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
            f.chuteDeployed = applyFallDamage(f.p, damage);
            f.p.activeTankIdx = savedIdx;
            tank.hp = Math.max(0, tank.hp);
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

  // ── Aim phase ─────────────────────────────────────────────────────────────
  function beginAimPhase() {
    G.state = 'AIM';
    advanceToLivingPlayer();
    showHUD();
  }

  function advanceToLivingPlayer() {
    let tries = 0;
    while ((!G.players[G.activeIdx].alive || G.players[G.activeIdx].lives <= 0) && tries < G.players.length) {
      G.activeIdx = (G.activeIdx + 1) % G.players.length;
      tries++;
    }
    // Ensure activeTankIdx points to a living tank in the roster
    const p = G.players[G.activeIdx];
    if (p && p.tankRoster) {
      const curTank = p.tankRoster[p.activeTankIdx];
      if (!curTank || !curTank.alive || curTank.hp <= 0) {
        const firstAlive = p.tankRoster.findIndex(t => t.alive && t.hp > 0);
        if (firstAlive >= 0) p.activeTankIdx = firstAlive;
      }
    }
  }

  function showHUD() {
    const player = G.players[G.activeIdx];
    player.chuteUsedThisTurn = false;
    G.fscUsedThisTurn = false;
    G.fscPicking      = false;
    G.fscWeaponId     = null;
    document.getElementById('hud').classList.remove('invisible', 'inactive');
    const activeTankForName = player.tankRoster[player.activeTankIdx];
    const tankNameSuffix = activeTankForName && activeTankForName.name ? ` · ${activeTankForName.name}` : '';
    document.getElementById('player-name').textContent   = player.name + tankNameSuffix;
    document.getElementById('player-health').textContent = `HP: ${player.hp}`;
    document.getElementById('player-cash').textContent   = `$${player.cash}`;
    document.getElementById('player-score').textContent  = `Score: ${player.score}`;
    document.getElementById('turn-cycle-display').textContent = '';

    // Life icons with kill history tooltips
    const totalTanks = player.totalTanks || G.tanksPerPlayer;
    if (totalTanks > 10) {
      document.getElementById('player-lives').innerHTML =
        `<span class="lives-count">${player.lives}/${totalTanks}</span>`;
    } else {
      const history = player.killHistory || [];
      let livesHTML = '';
      for (let i = 0; i < player.lives; i++) {
        livesHTML += `<span class="life-icon alive" title="Alive">■</span>`;
      }
      const deadCount = totalTanks - player.lives;
      for (let i = 0; i < deadCount; i++) {
        const h = history[i];
        let tip = 'Destroyed';
        if (h) {
          tip = h.tankName
            ? `${h.tankName} — killed by ${h.killedBy} (Round ${h.inCycle})`
            : `Killed by ${h.killedBy} in Round ${h.inCycle}`;
        }
        livesHTML += `<span class="life-icon dead" title="${tip}">✕</span>`;
      }
      document.getElementById('player-lives').innerHTML = livesHTML;
    }

    // Show/hide shop and equipment buttons based on AI status
    const shopBtn = document.getElementById('shop-btn');
    if (shopBtn) shopBtn.classList.toggle('hidden', !!player.aiType);
    const equipBtn = document.getElementById('use-equipment-btn');
    if (equipBtn) equipBtn.classList.toggle('hidden', !!player.aiType);

    updateWindDisplay();
    drawWindsock();
    G.labelShowTime    = Date.now();
    G.shiftReleaseTime = null;
    populateWeaponSelect(player);

    // Restore aim from the active tank's per-tank memory
    const activeTank = player.tankRoster[player.activeTankIdx];
    G.aimInternal = activeTank ? activeTank.angle : (player.lastAimInternal !== undefined ? player.lastAimInternal : 90);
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

    // Update top bar
    setTopBarVisible(true);
    updateTopBar();

    // AI takes its turn automatically after a short delay
    if (player.aiType) {
      setTimeout(() => aiTakeTurn(player), 800);
    }
  }

  // ── Top status bar ─────────────────────────────────────────────────────────
  function updateTopBar() {
    var topBar = document.getElementById('top-bar');
    if (!topBar) return;

    document.getElementById('top-battle-name').textContent = G.battleName ? 'Battle: ' + G.battleName : '';
    document.getElementById('top-round').textContent = 'Round ' + G.turnCycle;
    document.getElementById('top-turn-cycle').textContent = G.turnCycle > 1 ? 'Cycle ' + G.turnCycle : '';
    document.getElementById('top-kill-reward').textContent = 'Kills are worth: $' + (G.killReward || 1000).toLocaleString();

    var centre = document.getElementById('top-bar-centre');
    centre.innerHTML = '';
    G.players.forEach(function(p, i) {
      var tile = document.createElement('div');
      tile.className = 'top-player-tile' + (i === G.activeIdx ? ' active-player' : '');

      var alive = p.tankRoster ? p.tankRoster.filter(t => t.alive && t.hp > 0).length : p.lives;

      var nameEl = document.createElement('span');
      nameEl.className = 'tp-name';
      nameEl.textContent = p.name.length > 12 ? p.name.slice(0, 12) + '\u2026' : p.name;
      nameEl.style.color = p.colour;

      var tanksEl = document.createElement('span');
      tanksEl.className = 'tp-stat';
      tanksEl.textContent = '\uD83D\uDEE1 ' + alive;

      var cashEl = document.createElement('span');
      cashEl.className = 'tp-stat';
      cashEl.textContent = '$' + p.cash.toLocaleString();

      var ptsEl = document.createElement('span');
      ptsEl.className = 'tp-stat';
      ptsEl.textContent = 'pts ' + p.score;

      tile.appendChild(nameEl);
      tile.appendChild(tanksEl);
      tile.appendChild(cashEl);
      tile.appendChild(ptsEl);
      centre.appendChild(tile);
    });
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
  function applyFallDamage(player, rawDamage) {
    const chuteId = player.activeChuteId;
    const chute = chuteId ? Weapons.get(chuteId) : null;
    if (!chute || !(player.inventory[chuteId] > 0)) {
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
      }
      var finalDamage = Math.round(rawDamage * (1 - chute.chuteReduction));
      player.hp -= finalDamage;
      return true; // chute deployed
    } else {
      player.hp -= rawDamage;
      return false;
    }
  }

  // Desired subcategory order in the weapon dropdown
  const WEAPON_SUBCATEGORY_ORDER = [
    'Direct Fire', 'Area Blast', 'MIRV',
    'Rollers', 'Bouncers', 'Incendiary',
    'Mine Fields', 'Mine Sweepers', 'Terrain Shapers',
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
  }

  function aiTakeTurn(player) {
    // AI uses repair kits if HP < 60
    if (player.hp < 60) {
      // Try super repair kit first
      if (player.inventory['repair-kit-super'] > 0) {
        player.hp = Math.min(100, player.hp + 100);
        Shop.consume(player, 'repair-kit-super');
        document.getElementById('player-health').textContent = `HP: ${player.hp}`;
        updatePowerCap(player);
      } else if (player.inventory['repair-kit'] > 0) {
        player.hp = Math.min(100, player.hp + 5);
        Shop.consume(player, 'repair-kit');
        document.getElementById('player-health').textContent = `HP: ${player.hp}`;
        updatePowerCap(player);
      }
    }

    const snapshot = buildStateSnapshot();
    const shot = AI.choose(snapshot, player);

    G.aimInternal = Math.max(1, Math.min(179, Math.round(shot.angleDeg)));
    updateAimDisplay();
    const maxPower = Math.max(20, player.hp);
    const aiPower = Math.min(maxPower, Math.round(shot.power));
    document.getElementById('power').value = aiPower;
    document.getElementById('power-value').textContent = aiPower;

    // Set weapon if the AI chose one and it's available
    const sel = document.getElementById('weapon-select');
    if (shot.weaponId) {
      const opt = sel.querySelector(`option[value="${shot.weaponId}"]`);
      if (opt) sel.value = shot.weaponId;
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
    };
  }

  // ── Fire ──────────────────────────────────────────────────────────────────
  function onFire() {
    if (G.state !== 'AIM') return;
    if (G.fscPicking) return; // block fire during FSC target selection
    G.state = 'FIRE';
    document.getElementById('hud').classList.add('inactive');

    const player    = G.players[G.activeIdx];
    const angleDeg  = G.aimInternal;
    const power     = parseFloat(document.getElementById('power').value);
    const weaponId  = document.getElementById('weapon-select').value;
    const weapon    = Weapons.get(weaponId) || Weapons.get('baby-missile');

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

    Shop.consume(player, weaponId);
    playSound('fire');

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
        onImpact(tipX, tipY, weapon, player);
        return;
      }
    }

    if (weapon.bounce) {
      animateBounceShot(player, angleDeg, power, weapon);
      return;
    }

    // Debris Sweeper activates in-place at the tank's base, no projectile (#221)
    if (weapon.sweepHemi) {
      const px     = player.x;
      const baseY  = Terrain.groundAt(px);
      const hemR   = weapon.radius * (G.canvas.width / 1000);
      Terrain.carveHemisphere(px, baseY, hemR);
      G.activeMines = (G.activeMines || []).filter(mine => Math.hypot(mine.x - px, mine.y - baseY) >= hemR);
      G.activeSweeps = G.activeSweeps || [];
      G.activeSweeps.push({ x: px, y: baseY, radiusPx: hemR, startTime: Date.now(), duration: 1200 });
      snapTanksToTerrain();
      setTimeout(nextTurn, 1300);
      return;
    }

    // Guard: if the active tank is buried, snap it to the surface before firing (#228)
    if (activeTank) {
      const surfaceY = Terrain.groundAt(activeTank.x) - 8;
      if (activeTank.y > surfaceY + 2) {
        activeTank.y = surfaceY;
        player.y = activeTank.y;
      }
    }

    animateShot(player, angleDeg, power, weapon);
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
    snapTanksToTerrain();
  }

  function decrementMineLifespans() {
    if (!G.activeMines || G.activeMines.length === 0) return;
    var expired = [];
    G.activeMines = G.activeMines.filter(function(mine) {
      mine.roundsLeft--;
      if (mine.roundsLeft <= 0) {
        expired.push(mine);
        return false;
      }
      return true;
    });
    expired.forEach(function(mine) {
      detonateMine(mine);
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

    // Track turn cycle
    G.turnsThisCycle++;
    if (G.turnsThisCycle >= living.length) {
      G.turnCycle++;
      G.turnsThisCycle = 0;
      G.livingAtCycleStart = living.length;
      // Decrement mine lifespans at end of full round
      decrementMineLifespans();
    }

    G.activeIdx = (G.activeIdx + 1) % G.players.length;
    advanceToLivingPlayer();
    G.state = 'AIM';
    showHUD();
  }

  function endRound(battleWinner) {
    G.state = 'ENDROUND';

    const survivors = G.players.filter(p => p.alive);
    Shop.applyPayouts(G.players, survivors, G.killedThisRound, G.interestRate);

    // Apply weapon price inflation
    if (G.weaponPriceInflation) {
      Object.entries(G.roundPurchases).forEach(([id, qty]) => {
        const base = Weapons.getPrice(id);
        if (qty > 0) {
          Weapons.setPriceOverride(id, Math.round(base * (1 + 0.05 * qty)));
        } else if (qty < 0) {
          Weapons.setPriceOverride(id, Math.round(base * (1 + 0.025 * qty)));
        }
      });
      G.roundPurchases = {};
    }

    // Deduct a life for each dead tank in the roster
    G.players.forEach(p => {
      const deadCount = p.tankRoster.filter(t => !t.alive || t.hp <= 0).length;
      p.lives = Math.max(0, p.lives - deadCount);
    });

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

    const nextBtn = document.getElementById('next-round-btn');
    if (matchOver) {
      nextBtn.textContent = 'Back to Menu';
      nextBtn.onclick = endGame;
      // Record battle-end in log and auto-open log panel
      G.battleOver = true;
      const matchWinner = inMatch[0] || null;
      logEvent('battle-end', {
        text: matchWinner
          ? `${matchWinner.name} wins ${G.battleName}!`
          : `${G.battleName} ends with no survivors.`,
      });
      setTimeout(() => openBattleLog('scoreboard'), 800);
    } else {
      nextBtn.textContent = 'Next Battle';
      nextBtn.onclick = () => { G.round++; startRound(); };
    }

    overlay.classList.remove('hidden');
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

  function endGame() {
    // Persist match result to history
    saveMatchHistory();

    document.getElementById('round-end-overlay').classList.add('hidden');
    document.getElementById('menu-overlay').classList.remove('hidden');
    document.getElementById('hud').classList.add('invisible');
    setTopBarVisible(false);
    G.state = 'MENU';
    stopGameLoop();
    randomizeTerrain(); // fresh name for next game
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

window.addEventListener('load', init);

// ── Exports for animations.js and ui.js (circular imports — safe at call time) ──
export {
  applySplashDamage,
  forEachTank,
  findTankAt,
  snapTanksToTerrain,
  checkMineBurial,
  checkMineSupport,
  placeRanks,
  applyFallDamage,
  playSound,
  checkFallDamage,
  nextTurn,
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
};
