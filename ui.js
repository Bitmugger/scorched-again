// Scorched Again — in-game UI overlays and menus
// Extracted from game.js as part of #105 modularisation.
//
// Contains: surrender dialog, settings panel, save/load, help system,
// equipment overlays, FSC solver, passive equipment selector.

import * as Weapons from './weapons.js';
import * as AI from './ai.js';
import * as Shop from './shop.js';
import * as Terrain from './terrain.js';
import * as Physics from './physics.js';
import * as WeaponInfo from './weapon-info.js';
import * as Demo from './demo.js';
import { G } from './state.js';
import { tankMuzzle, redraw, drawWindsock, generateBackground, showTargetingBanner, hideTargetingBanner, spawnDamageNumber, TANK_SPRITES } from './renderer.js';
import { drawExplosion, animateTeleporterSwap } from './animations.js';
import {
  snapTanksToTerrain, findTankAt,
  endRound, nextTurn, evolveWind, advanceToLivingPlayer, showHUD,
  startRound, startGameLoop, randomInitialWind, updateWindDisplay,
  checkMineProximity, updateAimDisplay, updatePowerCap, playSound,
  pauseGame, resumeGame, applyFallDamage, openColourPicker,
  _drawCpPreview,
  enterLetterboxMode, initRestoredPlayers,
  refreshHpHUD,
  resetLobbyHeaderFade,
  logEvent,   // #814: record equipment-use events from equipment screen
} from './game.js';
import {
  COLOUR_PALETTE, paletteVariants, resolvedColour,
} from './colours.js';

// ── Surrender logic ───────────────────────────────────────────────────────
const SURRENDER_REMARKS = [
  "Rumour has it cowards live longer. Sometimes.",
  "Your enemies will tell this story for years.",
  "Tactical retreat. That's what we'll call it.",
  "Bold move — mostly in a 'completely wrong direction' kind of way.",
  "History is written by the survivors. You will not be writing it.",
  "Every legend needs a cautionary tale. Congratulations.",
  "On the bright side, you can't do worse next time.",
  "They say discretion is the better part of valour. They are wrong.",
  "Your tank thanks you. It was not looking forward to the explosion.",
  "Statistical inevitability finally catches up.",
  "Even the most glorious defeat beats this. Usually.",
  "Some call it strategy. Others call it Thursday.",
  "Future generations will not speak of this. By choice.",
  "Wise? Possibly. Impressive? Absolutely not.",
  "The battlefield salutes your departure with indifference.",
  "An elegant solution to the problem of trying.",
  "Your tank's feelings have been recorded. They are complicated.",
];

function onSurrender() {
  if (G.state !== 'AIM') return;

  const player  = G.players[G.activeIdx];
  const living  = G.players.filter(p => p.alive);
  const others  = living.filter(p => p.id !== player.id);
  const remark  = SURRENDER_REMARKS[Math.floor(Math.random() * SURRENDER_REMARKS.length)];
  const aliveCount = player.tankRoster.filter(t => t.alive && t.hp > 0).length;
  const isLastTank = aliveCount <= 1;
  let full;

  if (isLastTank) {
    // Full surrender — eliminates the player
    if (others.length === 1) {
      full = `${remark} This hands the win to ${others[0].name}.`;
    } else if (others.length === 0) {
      full = `${remark} Nobody wins. Everyone loses.`;
    } else {
      full = `${remark} Your last tank. This ends your battle.`;
    }
  } else {
    // Partial surrender — only forfeits this tank
    full = `Surrender this tank? You have ${aliveCount - 1} tank${aliveCount - 1 !== 1 ? 's' : ''} remaining. They fight on.`;
  }

  document.getElementById('surrender-remark').textContent = full;
  document.getElementById('surrender-dialog').classList.remove('hidden');
  pauseGame();
}

// ── In-battle variant colour picker (#640) ────────────────────────────────
// Shows 4 swatches (primary + 3 variants) for the player's assigned primary.
// Fixed 720×450 dialog; design matches the lobby picker.
// Does NOT allow changing the primary — use the lobby picker for that.
const VP_BACKGROUNDS = [
  { id: 'current', label: 'Current' },
  { id: 'sunny',   label: 'Sunny'   },
  { id: 'stormy',  label: 'Stormy'  },
  { id: 'pre-dawn', label: 'Pre Dawn' },
  { id: 'stars',   label: 'Stars'   },
];

function openVariantPicker({ player, onChoose }) {
  let selVariant = player.variantIdx ?? 0;
  let bgIdx      = 0;

  // Generate ~100 random star positions once at open time (#640)
  const vpStarPositions = Array.from({ length: 100 }, () => ({
    x:     Math.random(),
    y:     Math.random() * 0.85,
    r:     0.65 + Math.random() * 0.55,
    alpha: 0.65,
  }));

  const entry    = COLOUR_PALETTE[player.primaryIdx ?? 0];
  const variants = paletteVariants(entry);

  const overlay = document.createElement('div');
  overlay.className = 'cp-overlay';
  overlay.id = 'cp-vp-overlay';

  const dialog = document.createElement('div');
  dialog.className = 'cp-dialog cp-dialog-battle';

  // Swatch layout: 4 circles in one row
  // cx=90,270,450,630  cy=35 (within SVG), r=24, selection ring r=29
  const SVG_W = 720, SVG_H = 70;
  const CXS   = [90, 270, 450, 630];
  const R     = 24, R_SEL = 29;
  const LABELS = ['Primary', 'Variant 1', 'Variant 2', 'Variant 3'];

  function buildSwatchSvg() {
    let inner = '';
    variants.forEach((hex, vi) => {
      const cx = CXS[vi];
      const cy = R_SEL + 2;
      const labelY = cy + R + 16;
      inner += `<g class="cp-swatch-hit" data-vi="${vi}">`;
      if (vi === selVariant) {
        inner += `<circle cx="${cx}" cy="${cy}" r="${R_SEL}" fill="none" stroke="#BBD7EC" stroke-width="2"/>`;
      }
      inner += `<circle class="cp-swatch-circle" cx="${cx}" cy="${cy}" r="${R}" fill="${hex}"/>`;
      inner += `<text x="${cx}" y="${labelY}" text-anchor="middle" font-family="'Courier New',monospace" font-size="12" fill="#CCCCCC">${LABELS[vi]}</text>`;
      inner += `</g>`;
    });
    return inner;
  }

  dialog.innerHTML = `
    <div class="cp-header">
      <div class="cp-title">Select Colour</div>
      <div class="cp-team-name">${player.name}</div>
    </div>
    <div class="cp-preview-area">
      <canvas class="cp-preview-canvas" id="cp-vp-preview" width="720" height="220"></canvas>
      <div class="cp-env-pill-wrap">
        <div class="cp-env-pill" id="cp-vp-env-pill">${VP_BACKGROUNDS[0].label}</div>
      </div>
      <button class="cp-nav-btn cp-nav-btn-prev" id="cp-vp-nav-prev" aria-label="Previous environment" data-tooltip="Previous environment">
        <svg width="44" height="44" viewBox="0 0 44 44"><polyline points="28,12 18,22 28,32" fill="none" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <button class="cp-nav-btn cp-nav-btn-next" id="cp-vp-nav-next" aria-label="Next environment" data-tooltip="Next environment">
        <svg width="44" height="44" viewBox="0 0 44 44"><polyline points="16,12 26,22 16,32" fill="none" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
    </div>
    <div class="cp-swatches-wrap">
      <svg class="cp-swatches-svg" id="cp-vp-swatches-svg" width="${SVG_W}" height="${SVG_H}" viewBox="0 0 ${SVG_W} ${SVG_H}">
        ${buildSwatchSvg()}
      </svg>
    </div>
    <div class="cp-sep"></div>
    <div class="cp-footer">
      <span class="cp-current-name" id="cp-vp-current-name">${entry.name}</span>
      <button class="cp-done-btn" id="cp-vp-done-btn">Done</button>
    </div>
  `;

  overlay.appendChild(dialog);
  document.body.appendChild(overlay);

  function refreshSwatches() {
    dialog.querySelector('#cp-vp-swatches-svg').innerHTML = buildSwatchSvg();
    attachSwatchEvents();
  }

  function attachSwatchEvents() {
    dialog.querySelectorAll('.cp-swatch-hit').forEach(g => {
      g.addEventListener('click', () => {
        selVariant = parseInt(g.dataset.vi, 10);
        refreshSwatches();
        redrawPreview();
      });
    });
  }

  function redrawPreview() {
    _drawCpPreview(
      dialog.querySelector('#cp-vp-preview'),
      VP_BACKGROUNDS[bgIdx].id,
      variants[selVariant],
      player.tankSpriteId,
      vpStarPositions
    );
  }

  attachSwatchEvents();
  redrawPreview();

  function updateBg(dir) {
    bgIdx = (bgIdx + dir + VP_BACKGROUNDS.length) % VP_BACKGROUNDS.length;
    dialog.querySelector('#cp-vp-env-pill').textContent = VP_BACKGROUNDS[bgIdx].label;
    redrawPreview();
  }
  dialog.querySelector('#cp-vp-nav-prev').addEventListener('click', () => updateBg(-1));
  dialog.querySelector('#cp-vp-nav-next').addEventListener('click', () => updateBg(1));

  function close() { overlay.remove(); }
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', function escHandler(e) {
    if (e.key === 'Escape') { close(); document.removeEventListener('keydown', escHandler); }
  });

  dialog.querySelector('#cp-vp-done-btn').addEventListener('click', () => {
    onChoose({ variantIdx: selVariant, colour: variants[selVariant] });
    close();
  });
}

// ── In-game settings panel ────────────────────────────────────────────────
const WIND_PRESETS_S = { none: [0,0], mild: [0,25], strong: [25,60], gale: [50,100] };

// Shot speed slider — label map and display helper (#843)
const SHOT_SPEED_LABELS = ['Very Slow', 'Slow', 'Normal', 'Fast', 'Very Fast'];
const SHOT_SPEED_RATES = [1.5, 2, 3, 4.5, 8];

export function shotSpeedRate(slider) {
  return SHOT_SPEED_RATES[slider.valueAsNumber - 1] ?? 3;
}

export function initShotSpeed() {
  for (const id of ['opt-shot-speed', 'stab-shot-speed']) {
    const slider = document.getElementById(id);
    const output = document.getElementById(id + '-value');
    slider.addEventListener('input', () => {
      delete slider.dataset.custom;
      updateShotSpeedDisplay(slider, output);
    });
    updateShotSpeedDisplay(slider, output);
  }
}

function updateShotSpeedDisplay(sliderEl, valueEl) {
  if (!sliderEl || !valueEl) return;
  const label = sliderEl.dataset.custom ? 'Custom' : SHOT_SPEED_LABELS[sliderEl.valueAsNumber - 1];
  valueEl.textContent = label;
  sliderEl.setAttribute('aria-valuetext', label);
}

function openSettingsPanel() {
  if (G.state !== 'AIM') return;

  const bnEl = document.getElementById('settings-battle-name');
  if (bnEl) bnEl.textContent = G.battleName || '';

  // Battlefield info (read-only resolved values)
  const TERRAIN_LABEL = { hilly: 'Rolling Hills', mountains: 'Mountain Peaks', plains: 'Open Plains', canyon: 'Deep Canyons', chaos: 'Rugged Badlands' };
  const SKY_LABEL     = { stars: 'Stars', sunny: 'Sunny', stormy: 'Stormy', 'pre-dawn': 'Pre Dawn' };
  const terrEl = document.getElementById('settings-terrain-display');
  const skyEl  = document.getElementById('settings-sky-display');
  if (terrEl) terrEl.textContent = TERRAIN_LABEL[G.terrainProfile] || G.terrainProfile || '—';
  if (skyEl)  skyEl.textContent  = SKY_LABEL[G.bgType]            || G.bgType        || '—';

  // Flying craft toggle
  const craftSel = document.getElementById('settings-flying-craft');
  if (craftSel) craftSel.checked = G.flyingCraftEnabled;

  // Populate player rows
  const rows = document.getElementById('settings-player-rows');
  rows.innerHTML = '';
  G.players.forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'player-row';

    const label = document.createElement('span');
    label.textContent = p.name;
    label.style.flex  = '1';
    label.style.color = p.colour;

    const sel = document.createElement('select');
    [{ v: 'human', l: 'Human' }, ...AI.list().map(a => ({ v: a.id, l: a.label }))]
      .forEach(opt => {
        const o = document.createElement('option');
        o.value = opt.v; o.textContent = opt.l;
        if ((p.aiType || 'human') === opt.v) o.selected = true;
        sel.appendChild(o);
      });
    sel.dataset.playerIdx = i;

    const swatchBtn = document.createElement('button');
    swatchBtn.className = 'colour-swatch-btn';
    swatchBtn.dataset.tooltip = 'Choose team colour';
    swatchBtn.setAttribute('aria-label', swatchBtn.dataset.tooltip);
    swatchBtn.style.background = p.colour;
    swatchBtn.addEventListener('click', () => {
      // In-battle: open variant picker for this player's assigned primary (#633)
      openVariantPicker({
        player: p,
        onChoose: ({ variantIdx, colour }) => {
          G.players[i].variantIdx = variantIdx;
          G.players[i].colour     = colour;
          swatchBtn.style.background = colour;
          label.style.color = colour;
          redraw();
        }
      });
    });

    row.appendChild(label);
    row.appendChild(sel);
    row.appendChild(swatchBtn);
    rows.appendChild(row);
  });

  // Populate wind preset — find which preset matches current min/max (if any)
  const windSel = document.getElementById('settings-wind-preset');
  const matchW  = Object.entries(WIND_PRESETS_S).find(
    ([, v]) => v[0] === G.windMinKmh && v[1] === G.windMaxKmh
  );
  windSel.value = matchW ? matchW[0] : 'custom';
  document.getElementById('settings-wind-min').value = G.windMinKmh;
  document.getElementById('settings-wind-max').value = G.windMaxKmh;
  document.getElementById('settings-wind-custom')
    .classList.toggle('hidden', windSel.value !== 'custom');

  // Populate gravity preset
  const gravSel = document.getElementById('settings-gravity-preset');
  const match = Array.from(gravSel.options).find(opt => Number(opt.value) === G.gravity);
  gravSel.value = match?.value ?? 'custom';
  document.getElementById('settings-gravity-ms2').value = G.gravity;
  document.getElementById('settings-gravity-custom')
    .classList.toggle('hidden', gravSel.value !== 'custom');

  // Preserve a custom Dev Mode rate when applying unrelated settings.
  const slider = document.getElementById('stab-shot-speed');
  const output = document.getElementById('stab-shot-speed-value');
  const rate = G.shotPlaybackRate;
  const nearest = SHOT_SPEED_RATES.reduce((a, b) => Math.abs(a - rate) <= Math.abs(b - rate) ? a : b);
  slider.value = SHOT_SPEED_RATES.indexOf(nearest) + 1;
  if (nearest === rate) delete slider.dataset.custom;
  else slider.dataset.custom = 'true';
  updateShotSpeedDisplay(slider, output);

  // Reset to first tab (Teams) on open (#585)
  document.querySelectorAll('#settings-tabs .ts-tab').forEach((b, i) => b.classList.toggle('ts-tab-active', i === 0));
  document.querySelectorAll('.settings-tab-panel').forEach((p, i) => p.classList.toggle('hidden', i !== 0));

  document.getElementById('settings-overlay').classList.remove('hidden');
  pauseGame();

  // ESC closes Settings (same as Done — applies current values)
  function onSettingsEsc(e) {
    if (e.key === 'Escape') {
      document.removeEventListener('keydown', onSettingsEsc);
      applySettings();
    }
  }
  document.addEventListener('keydown', onSettingsEsc);
  // Also remove handler if closed via the Done button
  document.getElementById('settings-apply-btn')
    .addEventListener('click', () => document.removeEventListener('keydown', onSettingsEsc), { once: true });
}

function applySettings() {
  // Apply player type changes
  document.getElementById('settings-player-rows').querySelectorAll('select').forEach(sel => {
    const i = parseInt(sel.dataset.playerIdx, 10);
    const newType = sel.value;
    G.players[i].aiType = newType !== 'human' ? newType : null;
    // Sync buy permissions on mid-battle type switch (#417)
    if (newType === 'human') {
      G.players[i].canBuyWeapons   = true;
      G.players[i].canBuyEquipment = true;
    }
    // AI → keep existing canBuyWeapons/canBuyEquipment values (set from playerDefs at game start)
  });

  // Apply wind changes
  const windSel = document.getElementById('settings-wind-preset').value;
  if (windSel !== 'custom') {
    const p  = WIND_PRESETS_S[windSel] || [0, 30];
    G.windMinKmh = p[0]; G.windMaxKmh = p[1];
  } else {
    G.windMinKmh = Math.max(0, parseInt(document.getElementById('settings-wind-min').value,  10) || 0);
    G.windMaxKmh = Math.max(G.windMinKmh, parseInt(document.getElementById('settings-wind-max').value, 10) || 30);
  }
  // Reroll wind immediately with new settings
  G.wind = randomInitialWind();
  updateWindDisplay();
  drawWindsock();

  // Apply gravity changes
  const gravSel = document.getElementById('settings-gravity-preset').value;
  G.gravity = gravSel === 'custom'
    ? Math.max(0.1, parseFloat(document.getElementById('settings-gravity-ms2').value) || 9.8)
    : parseFloat(gravSel);

  // Apply flying craft toggle
  const craftSel = document.getElementById('settings-flying-craft');
  if (craftSel) G.flyingCraftEnabled = craftSel.checked;

  const speed = document.getElementById('stab-shot-speed');
  if (!speed.dataset.custom) {
    G.shotPlaybackRate = shotSpeedRate(speed);
    document.dispatchEvent(new Event('shot-speed-change'));
  }

  document.getElementById('settings-overlay').classList.add('hidden');
  resumeGame();
  redraw();
}

// fullTeam=true  → Surrender Team: kill all remaining tanks, eliminate player
// fullTeam=false → Self Destruct: kill only the active tank, fight on with others
function executeSurrender(fullTeam) {
  if (G.state !== 'AIM') return;
  G.state = 'FIRE';
  document.getElementById('hud').inert = true;

  const player     = G.players[G.activeIdx];
  const activeTank = player.tankRoster[player.activeTankIdx];
  const tankX      = activeTank ? activeTank.x : player.x;
  const tankY      = activeTank ? activeTank.y : player.y;

  player.killHistory = player.killHistory || [];

  if (fullTeam) {
    // Kill ALL living tanks for this player
    player.tankRoster.forEach(t => { if (t.alive && t.hp > 0) { t.hp = 0; t.alive = false; } });
    player.killHistory.push({ killedBy: 'Surrender', inRound: G.round, inCycle: G.turnCycle });
  } else {
    // Kill only the active tank
    if (activeTank) { activeTank.hp = 0; activeTank.alive = false; }
    player.killHistory.push({ killedBy: 'Self Destruct', inRound: G.round, inCycle: G.turnCycle });
  }

  const remaining = player.tankRoster.filter(t => t.alive && t.hp > 0).length;

  if (remaining === 0) {
    // Last tank surrendered — full player elimination
    G.killedThisRound.push({ killer: null, victim: player.id });
    player._deathProcessed = true;
    drawExplosion(tankX, tankY, 30, () => {
      snapTanksToTerrain();
      const living = G.players.filter(p => p.alive);
      if (living.length <= 1) {
        endRound(living[0] || null);
      } else {
        evolveWind();
        if (G.roundPlayOrder.length > 0) {
          G.roundPlayIdx = (G.roundPlayIdx + 1) % G.roundPlayOrder.length;
          G.activeIdx = G.roundPlayOrder[G.roundPlayIdx];
        } else {
          G.activeIdx = (G.activeIdx + 1) % G.players.length;
        }
        if (!advanceToLivingPlayer()) return;
        G.state = 'AIM';
        showHUD();
      }
    });
  } else {
    // Other tanks remain — forfeit this tank's turn only
    drawExplosion(tankX, tankY, 30, () => {
      snapTanksToTerrain();
      evolveWind();
      if (G.roundPlayOrder.length > 0) {
        G.roundPlayIdx = (G.roundPlayIdx + 1) % G.roundPlayOrder.length;
        G.activeIdx = G.roundPlayOrder[G.roundPlayIdx];
      } else {
        G.activeIdx = (G.activeIdx + 1) % G.players.length;
      }
      if (!advanceToLivingPlayer()) return;
      G.state = 'AIM';
      showHUD();
    });
  }
}
// ── Save / Load ───────────────────────────────────────────────────────────
const SAVE_KEY = 'scorched-again-saves';

function saveGame() {
  const save = {
    v:              2,  // bumped for #559 — includes gameplay settings
    battleName:     G.battleName,
    savedAt:        new Date().toISOString(),
    savedRound:     G.round,
    tanksPerPlayer: G.tanksPerPlayer,
    gravity:        G.gravity,
    windMinKmh:     G.windMinKmh,
    windMaxKmh:     G.windMaxKmh,
    terrainProfile: G.terrainProfile,
    background:     document.getElementById('opt-background').value,

    // ── Gameplay settings (#559) ──
    shotWrap:            G.shotWrap,
    interestRate:        G.interestRate,
    priceInflation:      G.priceInflation,
    priceInflationRound: G.priceInflationRound,
    scoreMode:           G.scoreMode,
    rewardMode:          G.rewardMode,
    killReward:          G.killReward,
    killCount:           G.killCount,
    dropOrder:           G.dropOrder,
    cloudDensity:        G.cloudDensity,
    postApocalypse:      G.postApocalypse,
    flyingCraftEnabled:  G.flyingCraftEnabled,
    balloonMaxWindKmh:   G.balloonMaxWindKmh,
    weaponAvailability:  { ...G.weaponAvailability },

    players: G.players.map(p => ({
      id:          p.id,
      name:        p.name,
      aiType:      p.aiType,
      primaryIdx:  p.primaryIdx,
      variantIdx:  p.variantIdx,
      colour:      p.colour,
      score:       p.score,
      lives:       p.lives,
      cash:        p.cash,
      inventory:   { ...p.inventory },
      totalTanks:  p.totalTanks,
      tankSpriteId: p.tankSpriteId,
      canBuyWeapons:   p.canBuyWeapons,
      canBuyEquipment: p.canBuyEquipment,
    })),
  };

  const saves = JSON.parse(localStorage.getItem(SAVE_KEY) || '[]');
  saves.unshift(save);
  saves.splice(10); // keep latest 10
  localStorage.setItem(SAVE_KEY, JSON.stringify(saves));

  const btn = document.getElementById('save-game-btn');
  btn.textContent = '✓ Saved';
  setTimeout(() => { btn.textContent = 'Save Game'; }, 2000);
}

function getSaves() {
  return JSON.parse(localStorage.getItem(SAVE_KEY) || '[]');
}

function renderSaveList() {
  const saves  = getSaves();
  const list   = document.getElementById('save-list');
  list.innerHTML = '';

  if (!saves.length) {
    list.innerHTML = '<div class="save-empty">No saved games found.</div>';
    return;
  }

  saves.forEach((save, i) => {
    const entry  = document.createElement('div');
    entry.className = 'save-entry';

    const when  = new Date(save.savedAt).toLocaleString(undefined, {
      month: 'short', day: 'numeric', year: 'numeric',
      hour: 'numeric', minute: '2-digit',
    });

    entry.innerHTML = `
      <div class="save-info">
        <strong>${save.battleName || 'Untitled Battle'}</strong>
        <span>${when} · After battle ${save.savedRound} · ${save.tanksPerPlayer || '?'} tank${save.tanksPerPlayer !== 1 ? 's' : ''} each</span>
      </div>
      <div class="save-actions">
        <button class="load-btn">Load</button>
        <button class="delete-btn">×</button>
      </div>`;

    entry.querySelector('.load-btn').addEventListener('click', () => doLoadGame(save));
    entry.querySelector('.delete-btn').addEventListener('click', () => {
      const all = getSaves();
      all.splice(i, 1);
      localStorage.setItem(SAVE_KEY, JSON.stringify(all));
      renderSaveList();
    });

    list.appendChild(entry);
  });
}

function doLoadGame(save) {
  // ── Core battle config ────────────────────────────────────────────────────
  G.battleName      = save.battleName    || '';
  G.round           = save.savedRound + 1; // start the next round
  G.tanksPerPlayer  = save.tanksPerPlayer || 3;
  G.gravity         = save.gravity;
  G.windMinKmh      = save.windMinKmh;
  G.windMaxKmh      = save.windMaxKmh;
  G.terrainProfile  = save.terrainProfile;
  const background = document.getElementById('opt-background');
  if ([...background.options].some(option => option.value === save.background)) {
    background.value = save.background;
  }

  // ── Gameplay settings (#559) — restore with safe defaults for v1 saves ───
  G.shotWrap            = save.shotWrap            ?? 'off';
  G.interestRate        = save.interestRate         ?? 0.05;
  G.priceInflation      = save.priceInflation       ?? 'fixed';
  G.priceInflationRound = save.priceInflationRound  ?? 0;
  G.weaponPrices        = {};
  G.scoreMode           = save.scoreMode            ?? 'kills';
  G.rewardMode          = save.rewardMode           ?? 'fixed';
  G.killReward          = save.killReward           ?? 1000;
  G.killCount           = save.killCount            ?? 0;
  G.roundPurchases      = {};
  G.dropOrder           = save.dropOrder            ?? 'grouped';
  G.cloudDensity        = save.cloudDensity         ?? 'light';
  G.postApocalypse      = save.postApocalypse       ?? false;
  G.flyingCraftEnabled  = save.flyingCraftEnabled   ?? true;
  G.balloonMaxWindKmh   = save.balloonMaxWindKmh    ?? 20;

  // Weapon availability: restore saved value, or fall back to current localStorage setting
  if (save.weaponAvailability) {
    G.weaponAvailability = { ...save.weaponAvailability };
  }
  Shop.setWeaponAvailability(G.weaponAvailability);

  // ── Battle-level state ────────────────────────────────────────────────────
  G.battleLog  = [];
  G.battleOver = false;

  // ── Players — restore from save, then wire up accessors and helpers (#559) ─
  G.players = save.players.map(p => ({
    ...p,
    // Reset per-round transient state
    hp:               100,
    shield:           0,
    shieldStrength:   0,
    activeShieldId:   null,
    activeChuteId:    null,
    chuteUsedThisTurn: false,
    lives:            p.lives !== undefined ? p.lives : G.tanksPerPlayer,
    // totalTanks — prefer saved value, fall back to lives count
    totalTanks:       p.totalTanks || (p.lives !== undefined ? p.lives : G.tanksPerPlayer),
    // Sprite — prefer saved sprite, assigned fresh by initRestoredPlayers if absent
    tankSpriteId:     p.tankSpriteId || null,
    canBuyWeapons:    p.canBuyWeapons   !== false,
    canBuyEquipment:  p.canBuyEquipment !== false,
    x:                0,
    y:                0,
    aiMemory:         {},
    lastAttacker:     null,
    _preferredTarget: null,
    totalRewards:     0,
    killHistory:      [],
    burning:          false,
    deflector:        false,
    score:            p.score || 0,
    // Seed a placeholder roster (startRound() rebuilds this from lives/slots)
    tankRoster:    [{ x: 0, y: 0, hp: 100, alive: true, angle: 90, power: 50,
                      weaponId: 'baby-missile', shieldStrength: 0, activeShieldId: null, shield: 0 }],
    activeTankIdx: 0,
  }));

  // Wire roster-backed accessors, maxTanksOnScreen, tankNames, sprites, colours (#559)
  generateBackground();
  initRestoredPlayers();

  document.getElementById('menu-overlay').classList.add('hidden');
  document.getElementById('save-list').classList.add('hidden');
  resetLobbyHeaderFade(); // allow fade to replay on next Lobby entry (#625)
  enterLetterboxMode();
  startGameLoop();
  startRound();
}
// ── Weapon info panel ─────────────────────────────────────────────────────
let _infoActiveId = null;

// Activate a tab in the weapon info panel (#509)
function _wiSetTab(tabName) {
  document.querySelectorAll('.wi-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.wi-tab-panel').forEach(panel => {
    panel.classList.toggle('hidden', panel.id !== 'wi-tab-' + tabName);
  });
}

// Wire tab buttons once on first use (idempotent via dataset flag)
function _wiInitTabs() {
  const container = document.getElementById('weapon-info-tabs');
  if (!container || container.dataset.tabsWired) return;
  container.dataset.tabsWired = '1';
  container.addEventListener('click', e => {
    const btn = e.target.closest('.wi-tab');
    if (btn) _wiSetTab(btn.dataset.tab);
  });
}

export function showWeaponInfo(weaponId) {
  const panel   = document.getElementById('weapon-info-panel');
  const nameEl  = document.getElementById('weapon-info-name');
  const statsEl = document.getElementById('weapon-info-stats');
  const descEl  = document.getElementById('weapon-info-desc');
  const tipsEl  = document.getElementById('weapon-info-tips');
  const canvas  = document.getElementById('weapon-demo-canvas');

  Demo.stop();

  const weapon = Weapons.get(weaponId);
  if (!weapon) return;

  const info = WeaponInfo.getInfo(weaponId);

  nameEl.textContent = weapon.name;
  descEl.textContent = info?.narrative || '';

  // Stats
  const stats = WeaponInfo.getStatSummary(weapon);
  statsEl.innerHTML = stats.map(s =>
    `<span class="weapon-stat-badge"><span class="stat-label">${s.label}</span>${s.value}</span>`
  ).join('');

  // Tips
  tipsEl.innerHTML = '';
  (info?.tips || []).forEach(tip => {
    const li = document.createElement('li');
    li.textContent = tip;
    tipsEl.appendChild(li);
  });

  // Demo canvas
  if (WeaponInfo.hasDemoAnimation(weapon)) {
    canvas.style.display = 'block';
    Demo.start(canvas, weaponId);
  } else {
    canvas.style.display = 'none';
  }

  // Wire tabs and default to Description (#509)
  _wiInitTabs();
  _wiSetTab('description');

  // Highlight selected row in help table
  document.querySelectorAll('.help-weapon-row').forEach(r =>
    r.classList.toggle('selected', r.dataset.weaponId === weaponId));
  // Highlight selected item in shop
  document.querySelectorAll('.shop-item').forEach(r =>
    r.classList.toggle('info-active', r.dataset.weaponId === weaponId));

  _infoActiveId = weaponId;
  panel.classList.remove('hidden');
}

export function closeWeaponInfo() {
  Demo.stop();
  document.getElementById('weapon-info-panel').classList.add('hidden');
  document.querySelectorAll('.help-weapon-row, .shop-item').forEach(r => {
    r.classList.remove('selected');
    r.classList.remove('info-active');
  });
  _infoActiveId = null;
}

// ── Help system ───────────────────────────────────────────────────────────
function openHelp(tab) {
  const overlay = document.getElementById('help-overlay');
  overlay.classList.remove('hidden');

  const bnEl = document.getElementById('help-battle-name');
  if (bnEl) bnEl.textContent = G.battleName || '';
  // Trigger slide-in transition after display:none is cleared
  requestAnimationFrame(() => {
    requestAnimationFrame(() => overlay.classList.add('slide-in'));
  });
  pauseGame();
  renderHelpTab(tab || 'overview');

  document.querySelectorAll('#help-tabs .sg-vt').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#help-tabs .sg-vt').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      closeWeaponInfo(); // #598: dismiss Demo when switching Help tabs
      renderHelpTab(btn.dataset.tab);
    });
  });
}

function renderHelpTab(tab) {
  const el = document.getElementById('help-content');
  // Sync the active state on the vertical tab buttons (#504)
  document.querySelectorAll('#help-tabs .sg-vt').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  // allWeapons needed by both 'weapons' and 'equipment' tabs (#330)
  var allWeapons = [{ id: 'baby-missile', ...Weapons.get('baby-missile'), unlimited: true }]
    .concat(Weapons.shopList());
  if (tab === 'controls') {
    el.innerHTML = `
      <h3>Keyboard Shortcuts</h3>
      <table style="width:100%;border-collapse:collapse;line-height:1.9;margin-top:6px">
        <colgroup><col style="width:40%"><col style="width:60%"></colgroup>
        <thead><tr><th style="text-align:left;border-bottom:1px solid var(--ui-border);padding-bottom:4px">Key</th>
          <th style="text-align:left;border-bottom:1px solid var(--ui-border);padding-bottom:4px">Action</th></tr></thead>
        <tbody>
          <tr><td><kbd>Space</kbd> / <kbd>Enter</kbd></td><td>Fire</td></tr>
          <tr><td><kbd>← →</kbd></td><td>Adjust aim angle (1° per key)</td></tr>
          <tr><td><kbd>↑ ↓</kbd></td><td>Adjust power (1 unit per key)</td></tr>
          <tr><td><kbd>Tab</kbd></td><td>Cycle tank forward</td></tr>
          <tr><td><kbd>Shift-Tab</kbd></td><td>Cycle tank backward</td></tr>
          <tr><td><kbd>A</kbd></td><td>Open Armoury (shop)</td></tr>
          <tr><td><kbd>E</kbd></td><td>Open Equipment</td></tr>
          <tr><td><kbd>S</kbd> / <kbd>O</kbd></td><td>Options (skip turn, surrender, quit)</td></tr>
          <tr><td><kbd>B</kbd></td><td>Scoreboard / Battle Log</td></tr>
          <tr><td><kbd>T</kbd></td><td>Settings</td></tr>
          <tr><td><kbd>H</kbd> / <kbd>?</kbd></td><td>Open this Help overlay</td></tr>
          <tr><td><kbd>]</kbd> / <kbd>W</kbd></td><td>Next weapon in list</td></tr>
          <tr><td><kbd>[</kbd></td><td>Previous weapon in list</td></tr>
          <tr><td><kbd>F</kbd></td><td>Open Equipment (fuel shortcut)</td></tr>
          <tr><td><kbd>Shift</kbd> (hold)</td><td>Reveal all tank names and health</td></tr>
        </tbody>
      </table>
      <p style="margin-top:12px;opacity:0.65;font-size:0.9em">Letter shortcuts are suppressed when any dialog or input is focused.</p>
      <p style="margin-top:14px;padding:8px 12px;background:rgba(255,200,50,0.08);border-left:3px solid var(--accent);border-radius:0 4px 4px 0;font-size:0.95em"><strong>Tip:</strong> Hold <kbd>Shift</kbd> during the opening drop sequence to triple tank fall speed.</p>`;
  } else if (tab === 'overview') {
    el.innerHTML = `
      <p>Scorched Again is a turn-based artillery game. Players take turns aiming and firing at each other. The last tank standing wins the battle.</p>
      <h3>How it works</h3>
      <ul style="margin:8px 0 0 16px;line-height:1.8">
        <li><strong>Turn</strong> — one team aims and fires once</li>
        <li><strong>Round</strong> — every living team takes one turn (a full cycle)</li>
        <li><strong>Battle</strong> — all rounds until one team (or none) is left standing</li>
      </ul>
      <p style="margin-top:8px">Each team has a number of tanks (lives). Lose a tank each time you are eliminated in a battle. The game continues with new battles until only one team has tanks remaining.</p>`;
  } else if (tab === 'environments') {
    el.innerHTML = `
      <p>Choose an environment preset to set terrain, weather, and battlefield conditions in one click. Select <strong>Custom</strong> to mix and match in Advanced Settings.</p>
      <h3>Classic</h3>
      <p><em>Rolling hills, blue skies, and a gentle breeze. The ideal proving ground.</em></p>
      <p>Rolling Hills terrain with moderate elevation changes. Mild wind keeps shots predictable. A clean, balanced battlefield for learning the game or settling grudges without excuses.</p>
      <h3>Mountain Siege</h3>
      <p><em>Dramatic peaks, howling gales, and storm clouds. Tactical positioning is everything.</em></p>
      <p>Towering asymmetric peaks force players into awkward angles. Strong, shifting winds punish careless aim. Storm clouds obscure the sky. Holding the high ground matters until someone caves it out from under you.</p>
      <h3>Canyon Duel</h3>
      <p><em>Deep ravines and sunny skies. Find the high ground or die trying.</em></p>
      <p>Steep-walled canyons split the battlefield. Shots from the canyon floor have to clear the walls. The high plateaus offer range and visibility at the cost of exposure. Wind is gentle but terrain is unforgiving.</p>
      <h3>Night Raid</h3>
      <p><em>Darkness, stars, and a stiff crosswind. Your enemies are out there somewhere.</em></p>
      <p>Rolling Hills terrain under a starfield with no cloud cover. Strong wind drifts shots sideways in the dark. No rain, no clouds, just the occasional twinkle and the sound of incoming ordnance.</p>
      <h3>Wasteland</h3>
      <p><em>A scorched, cratered plain under a cold night sky. Someone already had a bad day here.</em></p>
      <p>Open Plains terrain offers no cover. The battlefield is pre-cratered before the battle starts, creating improvised cover and hazard in equal measure. Stars overhead, mild wind, no clouds.</p>
      <h3>Chaos</h3>
      <p><em>Total madness. Violent storms, wrapping shots, and a pre-battle bombardment.</em></p>
      <p>Rugged Badlands terrain with no flat ground. Gale-force winds constantly evolving. Heavy storm clouds. Shots wrap around the screen edges. The terrain is pre-cratered. Bring a plan and abandon it immediately.</p>
      <h3>Alien Front</h3>
      <p><em>Jagged alien mountains, airless sky, and shots that wrap the globe.</em></p>
      <p>Mountain Peaks terrain under a star-filled alien sky. No atmosphere means no clouds, no debris. Gale-force winds from some alien magnetism. Shots wrap at both edges. The landscape is pre-cratered before battle.</p>
      <h3>Rolling Thunder</h3>
      <p><em>Rolling hills under a relentless storm. Every shot is a gamble with the wind.</em></p>
      <p>Familiar Rolling Hills terrain battered by an endless thunderstorm. Heavy clouds blanket the sky and strong gusts push every shot off-course. Perfect range-finding skills tested in the worst possible weather. Flying craft brave the skies at their own risk.</p>
      <h3>Dead Zone</h3>
      <p><em>Shattered alien rock, howling magnetic winds, and shots that never stop.</em></p>
      <p>Rugged Badlands terrain under a cold starfield with no atmosphere and no cover. Low gravity (half-Earth) sends shots arcing far across the battlefield before they land. Fierce gale-force winds wrap shots at both edges. The terrain is pre-cratered. No flying craft — nothing survives up there.</p>`;
  } else if (tab === 'scoring') {
    el.innerHTML = `
      <p>Three scoring modes are available. Points are tallied across the battle.</p>
      <h3>Scoring Modes</h3>
      <ul style="margin:8px 0 0 16px;line-height:1.8">
        <li><strong>Kills</strong> — +100 per enemy tank destroyed, +250 for aircraft/balloons, −100 for destroying your own tank (unless Self-Destruct is used).</li>
        <li><strong>Damage</strong> — +1 point per point of Health damage dealt to enemy tanks, +250 for aircraft/balloons, −100 for self-kill.</li>
        <li><strong>Money</strong> — Score equals total kill reward cash earned. Destroying your own tank deducts what that kill would have been worth.</li>
        <li><strong>Self-Destruct</strong> — Destroys your tank but awards no kill or score to any enemy.</li>
      </ul>`;
  } else if (tab === 'economy') {
    el.innerHTML = `
      <p>Earn cash by fighting well. Spend it at the Armoury between battles.</p>
      <h3>Earning Cash</h3>
      <ul style="margin:8px 0 0 16px;line-height:1.8">
        <li><strong>Kill Reward</strong> — Paid for each enemy tank you destroy. Amount depends on the Kill Rewards mode setting.</li>
      </ul>
      <h3>Kill Rewards Modes</h3>
      <ul style="margin:8px 0 0 16px;line-height:1.8">
        <li><em>Fixed</em> — $1,000 per kill, every round.</li>
        <li><em>Progressive (kills)</em> — Reward scales with the total kill count this match. Caps at $5,000 per kill.</li>
        <li><em>Progressive (rounds)</em> — Reward scales with the current round number. Caps at $5,000 per kill.</li>
      </ul>
      <h3>Interest</h3>
      <ul style="margin:8px 0 0 16px;line-height:1.8">
        <li>Applied to cash on hand at the end of each round (default 5%). Example: $1,000 at 5% → $1,050 next round.</li>
        <li>Destroying your own tank still increments the kill counter but pays out nothing.</li>
        <li>The current kill reward value is shown in the top status bar during battle.</li>
      </ul>
      <h3>Weapons Pack</h3>
      <p>A Weapons Pack is a free set of weapons given to every player at the start of a battle. The budget is not deducted from player cash — it is a gift on top of their starting funds.</p>
      <ul style="margin:8px 0 0 16px;line-height:1.8">
        <li><strong>None</strong> — No starter weapons. Players spend their own cash in the Armoury.</li>
        <li><strong>Small</strong> — A random assortment worth up to $500.</li>
        <li><strong>Medium</strong> — A random assortment worth up to $1,500.</li>
        <li><strong>Large</strong> — A random assortment worth up to $3,000.</li>
      </ul>
      <p>The pack is assembled randomly each battle from the full weapon pool. All players receive the same pack for that battle. Contents vary from battle to battle.</p>
      <p style="margin-top:8px;opacity:0.7;font-size:0.9em"><em>Dev mode only:</em> <strong>Loaded for Bear</strong> gives every player 10 of every weapon and equipment item.</p>`;
  } else if (tab === 'weapons') {
    // (#367) Use canonical qualitative labels from weapons.js
    function dmgRating(d, weapon) {
      if (!weapon) return (!d || d <= 0) ? 'None' : Weapons.damageLabel({ damage: d });
      return Weapons.damageLabel(weapon);
    }
    function radRating(r, weapon) {
      if (!weapon) return (!r || r <= 0) ? 'None' : Weapons.radiusLabel({ radius: r });
      return Weapons.radiusLabel(weapon);
    }

    // Only fired weapons on the Weapons tab
    var firedWeapons = allWeapons.filter(w => !w.utility);

    // Sort state: { col: 'name'|'cost'|'damage'|'radius', dir: 1|-1 }
    var sortState = { col: 'name', dir: 1 };

    function sortVal(w, col) {
      if (col === 'cost')   return w.unlimited ? 0 : (w.cost || 0);
      if (col === 'damage') return w.damage || w.mineDamage || 0;
      if (col === 'radius') return w.radius || w.mineRadius || w.sweepRadius || 0;
      return w.name.toLowerCase();
    }

    function buildTable(items) {
      if (!items.length) return '';

      // Build header with sort indicators
      var COLS = [
        { key: 'name',   label: 'Name' },
        { key: 'cost',   label: 'Cost' },
        { key: 'damage', label: 'Damage' },
        { key: 'radius', label: 'Radius' },
        { key: null,     label: 'Effect' },
      ];
      var headerCells = COLS.map(c => {
        if (!c.key) return '<th>Effect</th>';
        var arrow = sortState.col === c.key ? (sortState.dir > 0 ? ' ▲' : ' ▼') : '';
        return '<th class="sort-th" data-col="' + c.key + '" style="cursor:pointer;user-select:none">' + c.label + arrow + '</th>';
      }).join('');

      function buildRow(w) {
        return '<tr class="help-weapon-row" data-weapon-id="' + w.id + '"><td>' + w.name + '</td><td>' +
          (w.unlimited ? 'Free' : '$' + w.cost) + '</td><td>' +
          dmgRating(null, w) + '</td><td>' +
          (w.sweep ? '—' : radRating(null, w)) + '</td><td>' +
          (w.desc || '') + '</td></tr>';
      }

      var html = '<table><tr>' + headerCells + '</tr>';

      if (sortState.col === 'name') {
        // Sort within subcategory groups (preserve grouping)
        var subgroups = {};
        items.forEach(w => {
          var sc = w.subcategory || 'Other';
          if (!subgroups[sc]) subgroups[sc] = [];
          subgroups[sc].push(w);
        });
        Object.keys(subgroups).forEach(sc => {
          html += '<tr><td colspan="5" class="help-subcat">' + sc + '</td></tr>';
          subgroups[sc].slice().sort((a, b) => {
            var av = sortVal(a, 'name'), bv = sortVal(b, 'name');
            return av < bv ? -sortState.dir : av > bv ? sortState.dir : 0;
          }).forEach(w => { html += buildRow(w); });
        });
      } else {
        // Flatten and sort by chosen column
        items.slice().sort((a, b) => {
          var av = sortVal(a, sortState.col), bv = sortVal(b, sortState.col);
          return av < bv ? -sortState.dir : av > bv ? sortState.dir : 0;
        }).forEach(w => { html += buildRow(w); });
      }

      html += '</table>';
      return html;
    }

    function renderAll(query) {
      var q = (query || '').toLowerCase();
      var fw = q ? firedWeapons.filter(w => w.name.toLowerCase().includes(q) || (w.subcategory || '').toLowerCase().includes(q)) : firedWeapons;
      var container = el.querySelector('#weapons-list-body');
      if (container) {
        container.innerHTML = buildTable(fw);
        // Re-attach sort listeners after each render
        container.querySelectorAll('.sort-th').forEach(th => {
          th.addEventListener('click', () => {
            var col = th.dataset.col;
            if (sortState.col === col) { sortState.dir *= -1; }
            else { sortState.col = col; sortState.dir = 1; }
            renderAll(el.querySelector('#weapons-search')?.value || '');
          });
        });
        // Weapon row click → info panel
        container.querySelectorAll('.help-weapon-row').forEach(row => {
          row.addEventListener('click', () => showWeaponInfo(row.dataset.weaponId));
        });
      }
    }

    el.innerHTML =
      '<div style="margin-bottom:8px"><input type="text" id="weapons-search" placeholder="Search weapons…" style="width:100%;background:var(--btn-bg);color:var(--ui-text);border:1px solid var(--ui-border);padding:4px 8px;border-radius:3px;font-family:inherit"></div>' +
      '<div id="weapons-list-body"></div>';

    renderAll('');

    // Wire up live search
    var searchEl = el.querySelector('#weapons-search');
    if (searchEl) searchEl.addEventListener('input', e => renderAll(e.target.value));
  } else if (tab === 'equipment') {
    // Equipment tab — utility items only (#275)
    var equipment = allWeapons.filter(w => w.utility);

    var eqSortState = { col: 'name', dir: 1 };

    function eqSortVal(w, col) {
      if (col === 'cost')   return w.unlimited ? 0 : (w.cost || 0);
      if (col === 'damage') return w.damage || 0;
      if (col === 'radius') return w.radius || 0;
      return w.name.toLowerCase();
    }

    function buildEqTable(items) {
      if (!items.length) return '';
      var COLS = [
        { key: 'name', label: 'Name' },
        { key: 'cost', label: 'Cost' },
        { key: null,   label: 'Effect' },
      ];
      var headerCells = COLS.map(c => {
        if (!c.key) return '<th>Effect</th>';
        var arrow = eqSortState.col === c.key ? (eqSortState.dir > 0 ? ' ▲' : ' ▼') : '';
        return '<th class="sort-th" data-col="' + c.key + '" style="cursor:pointer;user-select:none">' + c.label + arrow + '</th>';
      }).join('');

      var sorted;
      if (eqSortState.col === 'name') {
        var eqGroups = {};
        items.forEach(w => {
          var sc = w.subcategory || 'Other';
          if (!eqGroups[sc]) eqGroups[sc] = [];
          eqGroups[sc].push(w);
        });
        var html = '<table><tr>' + headerCells + '</tr>';
        Object.keys(eqGroups).forEach(sc => {
          html += '<tr><td colspan="3" class="help-subcat">' + sc + '</td></tr>';
          eqGroups[sc].forEach(w => {
            html += '<tr class="help-weapon-row" data-weapon-id="' + w.id + '"><td>' + w.name + '</td><td>' +
              (w.unlimited ? 'Free' : '$' + w.cost) + '</td><td>' + (w.desc || '') + '</td></tr>';
          });
        });
        html += '</table>';
        return html;
      } else {
        sorted = items.slice().sort((a, b) => {
          var av = eqSortVal(a, eqSortState.col), bv = eqSortVal(b, eqSortState.col);
          return av < bv ? -eqSortState.dir : av > bv ? eqSortState.dir : 0;
        });
        var html = '<table><tr>' + headerCells + '</tr>';
        sorted.forEach(w => {
          html += '<tr class="help-weapon-row" data-weapon-id="' + w.id + '"><td>' + w.name + '</td><td>' +
            (w.unlimited ? 'Free' : '$' + w.cost) + '</td><td>' + (w.desc || '') + '</td></tr>';
        });
        html += '</table>';
        return html;
      }
    }

    function renderEqAll(query) {
      var q = (query || '').toLowerCase();
      var eq = q ? equipment.filter(w => w.name.toLowerCase().includes(q) || (w.subcategory || '').toLowerCase().includes(q)) : equipment;
      var container = el.querySelector('#equip-list-body');
      if (container) {
        container.innerHTML = buildEqTable(eq);
        container.querySelectorAll('.sort-th').forEach(th => {
          th.addEventListener('click', () => {
            var col = th.dataset.col;
            if (eqSortState.col === col) { eqSortState.dir *= -1; }
            else { eqSortState.col = col; eqSortState.dir = 1; }
            renderEqAll(el.querySelector('#equip-search')?.value || '');
          });
        });
        container.querySelectorAll('.help-weapon-row').forEach(row => {
          row.addEventListener('click', () => showWeaponInfo(row.dataset.weaponId));
        });
      }
    }

    el.innerHTML =
      '<div style="margin-bottom:8px"><input type="text" id="equip-search" placeholder="Search equipment…" style="width:100%;background:var(--btn-bg);color:var(--ui-text);border:1px solid var(--ui-border);padding:4px 8px;border-radius:3px;font-family:inherit"></div>' +
      '<div id="equip-list-body"></div>';

    renderEqAll('');

    var eqSearchEl = el.querySelector('#equip-search');
    if (eqSearchEl) eqSearchEl.addEventListener('input', e => renderEqAll(e.target.value));
  } else if (tab === 'computers') {
    el.innerHTML = `
      <p>When you add a computer team you can choose its personality. Each personality has a distinct playstyle, accuracy, and tactical preference.</p>
      <div class="ai-cards">

        <div class="ai-card">
          <div class="ai-card-header"><span class="ai-name">Recruit</span><span class="ai-difficulty easy">Easy</span></div>
          <p class="ai-tagline">Fresh out of training. Picks targets at random and spends money impulsively. Might end up with an impressive arsenal or complete junk.</p>
          <div class="ai-section"><div class="ai-section-head">Motivation</div><p>Eager to participate but has no real strategy. Fires at whoever seems interesting at the time.</p></div>
          <div class="ai-section"><div class="ai-section-head">Attack</div><p>Picks a random target — not necessarily the closest. Poor aim: up to ±100 m position error and ±20 km/h wind error. Switches to a new random target after 3 consecutive misses.</p></div>
          <div class="ai-section"><div class="ai-section-head">Defence</div><p>Deploys a shield roughly 25% of the time regardless of HP — impulsive rather than strategic. Avoids bounce rounds entirely.</p></div>
          <div class="ai-section"><div class="ai-section-head">Spending</div><p>Semi-random buying weighted toward cheaper items. No bounce rounds. Occasional shield purchase regardless of HP.</p></div>
          <div class="ai-section"><div class="ai-section-head">Tips</div><ul>
            <li>Mostly harmless — treat it as background noise in a larger battle.</li>
            <li>Occasionally lands a lucky shot. Don't be embarrassed if it hits you.</li>
            <li>Great for filling out a battle without dominating. Ideal when introducing new players to the game.</li>
          </ul></div>
        </div>

        <div class="ai-card">
          <div class="ai-card-header"><span class="ai-name">Grunt</span><span class="ai-difficulty medium">Medium</span></div>
          <p class="ai-tagline">A dependable soldier who locks onto the nearest enemy. Stocks up on reliable explosives and grabs a shield when things get rough.</p>
          <div class="ai-section"><div class="ai-section-head">Motivation</div><p>Lock on. Bracket. Grind down the nearest target. Persistence over finesse.</p></div>
          <div class="ai-section"><div class="ai-section-head">Attack</div><p>Always targets the closest enemy. Fires with moderate noise (±50 m, ±10 km/h wind). Sticks to the same target until 3 consecutive misses, then re-locks on the new closest enemy. Picks a direct-damage weapon from inventory and sticks with it.</p></div>
          <div class="ai-section"><div class="ai-section-head">Defence</div><p>Deploys a shield when HP drops below 50 (60% chance). Never buys terrain weapons or bounce rounds.</p></div>
          <div class="ai-section"><div class="ai-section-head">Spending</div><p>Spends available cash on mid-range direct damage weapons: missiles, baby nukes, rollers. No terrain, bounce, or napalm buying.</p></div>
          <div class="ai-section"><div class="ai-section-head">Tips</div><ul>
            <li>Stay mobile. Grunt brackets and corrects — it gets more accurate each shot as it narrows in.</li>
            <li>Grunt always targets the closest tank. Use that predictability: position a low-value tank between you and Grunt to draw its fire.</li>
            <li>Once it switches targets, it may not come back. Wait for 3 misses and you buy breathing room.</li>
          </ul></div>
        </div>

        <div class="ai-card">
          <div class="ai-card-header"><span class="ai-name">Ricochet</span><span class="ai-difficulty medium">Medium</span></div>
          <p class="ai-tagline">A technical specialist who prefers trick shots off walls and ceilings. Keeps bounce rounds stocked and protects itself to stay in the game longer.</p>
          <div class="ai-section"><div class="ai-section-head">Motivation</div><p>Seeks the indirect shot. If there's a wall to bounce off, it will find it. When no walls are available it falls back to standard tactics.</p></div>
          <div class="ai-section"><div class="ai-section-head">Attack</div><p>With Bounce Rounds in inventory: very high precision (±10 m, ±3 km/h wind). With Bounce Edge mode active: aims toward the nearest wall at a steep angle, using bouncy walls to attack from unexpected directions. Without either: Grunt-level aim (±50 m, ±10 km/h). Switches target after 3 misses.</p></div>
          <div class="ai-section"><div class="ai-section-head">Defence</div><p>Deploys a shield when HP drops below 60 (50% chance). Never buys terrain weapons.</p></div>
          <div class="ai-section"><div class="ai-section-head">Spending</div><p>Heavily favors Bank Shot (bounce rounds) — will buy multiple per round. Supplements with direct damage fallbacks. Shield buying when HP is low.</p></div>
          <div class="ai-section"><div class="ai-section-head">Tips</div><ul>
            <li>Most dangerous with Bounce Edge enabled — shots can arrive from any direction.</li>
            <li>Carve away terrain near the walls to limit its bounce paths.</li>
            <li>Deplete its Bounce Rounds and it reverts to standard Grunt accuracy.</li>
          </ul></div>
        </div>

        <div class="ai-card">
          <div class="ai-card-header"><span class="ai-name">Wildcard</span><span class="ai-difficulty medium">Medium</span></div>
          <p class="ai-tagline">Unpredictable in both targeting and spending. Could stock bounce rounds or big explosives — you never know what it'll bring.</p>
          <div class="ai-section"><div class="ai-section-head">Motivation</div><p>Keeps opponents guessing by alternating between two different tactical approaches every few turns.</p></div>
          <div class="ai-section"><div class="ai-section-head">Attack</div><p>On each engagement randomly picks either Grunt or Ricochet tactics. The chosen mode is used until 3 consecutive misses, then re-randomised. Targets the closest enemy in both modes.</p></div>
          <div class="ai-section"><div class="ai-section-head">Defence</div><p>Deploys a shield roughly 40% of the time when HP drops below 55.</p></div>
          <div class="ai-section"><div class="ai-section-head">Spending</div><p>50% chance to shop like Ricochet (bounce rounds), 50% like Grunt (direct damage). Shield buying when HP is moderate or low.</p></div>
          <div class="ai-section"><div class="ai-section-head">Tips</div><ul>
            <li>Watch the first shot or two. Aim scatter and angle give away which mode it's currently in.</li>
            <li>If Bounce Edge is on and it has Bounce Rounds, it may suddenly become very dangerous. Don't underestimate it.</li>
            <li>Difficulty is medium but inconsistent — treat it as a Grunt until it proves otherwise.</li>
          </ul></div>
        </div>

        <div class="ai-card">
          <div class="ai-card-header"><span class="ai-name">Berserker</span><span class="ai-difficulty unpredictable">Unpredictable</span></div>
          <p class="ai-tagline">Pure chaos. Spends every dollar, fires at random targets, and occasionally aims at itself. Never bothers with shields.</p>
          <div class="ai-section"><div class="ai-section-head">Motivation</div><p>Chaos is the strategy. Berserker doesn't have patience for three misses — one is enough to send it spinning toward a new target.</p></div>
          <div class="ai-section"><div class="ai-section-head">Attack</div><p>Switches target after every single miss (not 3). Poor aim (±100 m, ±20 km/h wind). Picks targets at random rather than by distance — it may ignore a closer enemy to fire on a distant one. Has a 25% chance each turn to aim at its own tank. Never sticks with the same target for long.</p></div>
          <div class="ai-section"><div class="ai-section-head">Defence</div><p>Never deploys shields — too busy causing chaos. Avoids bounce rounds.</p></div>
          <div class="ai-section"><div class="ai-section-head">Spending</div><p>Spends ALL available cash every round on cheap, plentiful weapons. Higher than average Armageddon chance (8%). Never buys shields or bounce rounds.</p></div>
          <div class="ai-section"><div class="ai-section-head">Tips</div><ul>
            <li>You might not even be in its sights. It rotates targets constantly and may leave you alone for several rounds.</li>
            <li>In multiplayer it's a natural disruptor — stay low and let it cause havoc for everyone else first.</li>
            <li>Don't waste a Shield charge on Berserker unless you're sure it has locked onto you.</li>
          </ul></div>
        </div>

        <div class="ai-card">
          <div class="ai-card-header"><span class="ai-name">Wrecker</span><span class="ai-difficulty medium">Medium–Hard</span></div>
          <p class="ai-tagline">Loves reshaping the battlefield as much as destroying enemies. Splits its budget between terrain tools and explosives, and shields up when things get serious.</p>
          <div class="ai-section"><div class="ai-section-head">Motivation</div><p>Believes terrain destruction is half the battle. Will bury you, drown you in mud, or carve away your cover before finishing the job with a direct hit.</p></div>
          <div class="ai-section"><div class="ai-section-head">Attack</div><p>Always targets the closest enemy with decent aim (±50 m, ±10 km/h wind). Has a 25% chance per shot to switch to a terrain weapon (Dirt Bomb, Mud Bomb, Digger, etc.) — and once it goes into a terrain phase, it fires up to 3 terrain shots in a row before returning to direct fire. Switches target after 3 direct-fire misses.</p></div>
          <div class="ai-section"><div class="ai-section-head">Defence</div><p>Deploys a shield when HP drops below 45 (50% chance). Never buys bounce rounds.</p></div>
          <div class="ai-section"><div class="ai-section-head">Spending</div><p>Allocates roughly 30% of its budget to terrain weapons (Dirt Balls, Mud Bombs, Diggers) and 70% to mid-range direct damage. Shield buying when HP is critically low.</p></div>
          <div class="ai-section"><div class="ai-section-head">Tips</div><ul>
            <li>Don't rely on terrain protection — Wrecker will bury you or dig it away.</li>
            <li>Terrain phases come in bursts. If it starts reshaping the land, expect 2–3 more terrain shots before it returns to direct fire.</li>
            <li>Keep moving: a buried or exposed tank is a sitting target once it switches back to direct fire.</li>
          </ul></div>
        </div>

        <div class="ai-card">
          <div class="ai-card-header"><span class="ai-name">Marksman</span><span class="ai-difficulty hard">Hard</span></div>
          <p class="ai-tagline">Usually methodical, occasionally brilliant. Spends carefully, buys quality weapons, and shields up early. When it finds its range, get out of the way.</p>
          <div class="ai-section"><div class="ai-section-head">Motivation</div><p>Believes in the perfect shot. Will spend most turns bracketing the target — but it always has a chance to deliver a mathematically flawless hit with no warning.</p></div>
          <div class="ai-section"><div class="ai-section-head">Attack</div><p>Targets the closest enemy. Each shot has a 25% chance of a perfect solve — zero position and wind error. Once it enters perfect mode it stays there until it scores a hit, then resets. Outside of perfect mode it fires with Grunt-level noise (±50 m, ±10 km/h). Switches target after 3 misses.</p></div>
          <div class="ai-section"><div class="ai-section-head">Defence</div><p>Deploys a shield when HP drops below 40 (70% chance, rising sharply as HP falls). The highest shield priority of any personality. Never buys terrain or bounce weapons.</p></div>
          <div class="ai-section"><div class="ai-section-head">Spending</div><p>Quality over quantity: missiles, nukes, MIRVs. Very occasional Ballistic Computer purchase (~15%). Shield buying starting when HP is below 40.</p></div>
          <div class="ai-section"><div class="ai-section-head">Tips</div><ul>
            <li>Most dangerous at close range — the closer you are, the less the perfect solve can miss even with terrain in the way.</li>
            <li>When it enters perfect mode there is no avoiding the shot. Activate a Shield before it fires, or destroy it first.</li>
            <li>Distance and terrain are your best counters. High ground or a ridge between you can still save you even from a perfect shot.</li>
          </ul></div>
        </div>

        <div class="ai-card">
          <div class="ai-card-header"><span class="ai-name">Random Computer</span><span class="ai-difficulty unpredictable">Variable</span></div>
          <p class="ai-tagline">A mystery box. Even the computer doesn't know what it is yet.</p>
          <div class="ai-section"><div class="ai-section-head">Motivation</div><p>Keeps the battlefield unpredictable by hiding its true personality until you can read it from its behaviour.</p></div>
          <div class="ai-section"><div class="ai-section-head">Attack</div><p>Secretly picks one of the seven AI personalities at the start of each battle and plays as that type for the entire game. Its chosen identity is never revealed in the UI.</p></div>
          <div class="ai-section"><div class="ai-section-head">Defence</div><p>Depends on the resolved personality.</p></div>
          <div class="ai-section"><div class="ai-section-head">Spending</div><p>Depends on the resolved personality.</p></div>
          <div class="ai-section"><div class="ai-section-head">Tips</div><ul>
            <li>Watch target selection: Grunt, Ricochet, Wrecker, and Marksman always target the closest enemy. Recruit picks randomly. Berserker switches every miss.</li>
            <li>Watch aim scatter: Recruit and Berserker are noticeably inaccurate (±100 m). Ricochet with Bounce Rounds is very tight (±10 m). Marksman is medium with occasional perfect shots.</li>
            <li>Wildcard is the hardest to identify — it deliberately switches between two styles.</li>
          </ul></div>
        </div>

      </div>`;
  } else if (tab === 'history') {
    var history = [];
    try { history = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch (e) {}
    if (!history.length) {
      el.innerHTML = '<p>No battle history yet. Complete a battle to see results here.</p>';
    } else {
      var rows2 = history.slice(0, 10).map(function(h) {
        var d = new Date(h.date);
        var dateStr = d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        var playerList = (h.players || []).map(function(p) {
          return p.name + ' (' + p.score + 'pt, ' + p.kills + 'k)';
        }).join(', ');
        return '<tr><td>' + dateStr + '</td><td>' + (h.battleName || 'Untitled') + '</td><td>' +
          (h.winner || 'Draw') + '</td><td>' + playerList + '</td></tr>';
      }).join('');
      el.innerHTML = '<table><tr><th>Date</th><th>Battle</th><th>Winner</th><th>Players</th></tr>' + rows2 + '</table>';
    }
  }
}
function openEquipmentOverlay(player) {
  const overlay = document.getElementById('equipment-overlay');
  const itemsEl = document.getElementById('equipment-items');
  Demo.stop(); // stop any weapon-info demo that may be running from shop/picker (#373)
  overlay.classList.remove('hidden');
  pauseGame();

  const bnEl = document.getElementById('equipment-battle-name');
  if (bnEl) bnEl.textContent = G.battleName || '';

  // ── Tab state (#828) ─────────────────────────────────────────────────
  let equipTab = 'shields'; // default to first tab

  // Wire tab bar click handlers
  const tabBar = document.getElementById('equip-tab-bar');
  if (tabBar) {
    tabBar.querySelectorAll('.ts-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        equipTab = btn.dataset.equipTab;
        tabBar.querySelectorAll('.ts-tab').forEach(b => b.classList.toggle('ts-tab-active', b === btn));
        refresh();
      });
    });
    // Reset to first tab on open
    tabBar.querySelectorAll('.ts-tab').forEach(b =>
      b.classList.toggle('ts-tab-active', b.dataset.equipTab === 'shields'));
  }

  // ── Category predicate (#828) ─────────────────────────────────────────
  function _itemMatchesTab(id, tab) {
    const w = Weapons.get(id);
    if (!w) return false;
    switch (tab) {
      case 'shields':      return !!(w.shieldStrength || w.recharge);
      case 'repair':       return !!w.repairHp;
      case 'parachutes':   return false; // handled separately via passive panel
      case 'fire-control': return !!w.fsc;
      case 'misc':         return !!(w.moves || w.selfDestruct || w.teleporter);
      default:             return false;
    }
  }

  // Shield display order: weakest first (#829)
  const SHIELD_ORDER = ['one-hit-wonder', 'shield', 'shield-2', 'alien-shield', 'alien-shield-2'];

  function _sortUsableItems(items) {
    return items.slice().sort((a, b) => {
      const ai = SHIELD_ORDER.indexOf(a);
      const bi = SHIELD_ORDER.indexOf(b);
      const aIsShield = ai !== -1;
      const bIsShield = bi !== -1;
      if (aIsShield && bIsShield) return ai - bi;
      if (aIsShield) return -1;
      if (bIsShield) return 1;
      return 0; // preserve existing relative order for non-shields
    });
  }

  // ── Parachute panel renderer (shared by both column and Parachutes tab) ──
  function _renderParachutes(passiveEl) {
    passiveEl.innerHTML = '';
    // Fixed display order: worst-to-best (#616)
    const CHUTE_DISPLAY_ORDER = [
      'chute-emergency',
      'chute-standard',
      'chute-smart',
      'chute-deluxe',
      'chute-smart-deluxe',
    ];
    const chuteTypes = Object.keys(player.inventory)
      .filter(id => { const w = Weapons.get(id); return w && w.chute; })
      .sort((a, b) => {
        const ai = CHUTE_DISPLAY_ORDER.indexOf(a);
        const bi = CHUTE_DISPLAY_ORDER.indexOf(b);
        const aRank = ai === -1 ? CHUTE_DISPLAY_ORDER.length : ai;
        const bRank = bi === -1 ? CHUTE_DISPLAY_ORDER.length : bi;
        return aRank - bRank;
      });
    // "None" option
    const noneRow = document.createElement('div');
    noneRow.className = 'passive-equip-row';
    const noneLabel = document.createElement('label');
    const noneRadio = document.createElement('input');
    noneRadio.type = 'radio'; noneRadio.name = 'passive-chute'; noneRadio.value = '';
    noneRadio.checked = !player.activeChuteId;
    noneRadio.addEventListener('change', () => { player.activeChuteId = null; });
    noneLabel.appendChild(noneRadio);
    noneLabel.appendChild(document.createTextNode(' None'));
    noneRow.appendChild(noneLabel);
    passiveEl.appendChild(noneRow);

    if (chuteTypes.length === 0) {
      const msg = document.createElement('p');
      msg.style.cssText = 'opacity:0.6;font-size:0.85em;margin-top:8px';
      msg.textContent = 'No parachutes in inventory.';
      passiveEl.appendChild(msg);
    } else {
      chuteTypes.forEach(id => {
        const w = Weapons.get(id);
        const qty = player.inventory[id] || 0;
        const row = document.createElement('div');
        row.className = 'passive-equip-row';
        const label = document.createElement('label');
        const radio = document.createElement('input');
        radio.type = 'radio'; radio.name = 'passive-chute'; radio.value = id;
        radio.checked = player.activeChuteId === id;
        radio.addEventListener('change', () => { player.activeChuteId = id; });
        label.appendChild(radio);
        label.appendChild(document.createTextNode(` ${w.name} (x${qty})`));
        row.appendChild(label);
        // Hover tooltip (#276)
        row.addEventListener('mouseenter', () => Shop.showItemTooltip(id, row));
        row.addEventListener('mouseleave', Shop.hideItemTooltip);
        passiveEl.appendChild(row);
      });
    }
  }

  function refresh() {
    // ── Show/hide columns based on active tab (#828) ──────────────────
    const activeCol  = document.getElementById('equip-active-col');
    const passiveCol = document.getElementById('equip-passive-col');
    const passiveEl  = document.getElementById('passive-equip-items');

    if (equipTab === 'parachutes') {
      if (activeCol)  activeCol.classList.add('hidden');
      if (passiveCol) passiveCol.classList.remove('hidden');
      if (passiveEl)  _renderParachutes(passiveEl);
      return;
    }

    if (activeCol)  activeCol.classList.remove('hidden');
    if (passiveCol) passiveCol.classList.add('hidden');

    itemsEl.innerHTML = '';
    // List utility items that have repairHp, fuel, shields, recharge, or FSC
    const usableItems = _sortUsableItems(Object.keys(player.inventory).filter(id => {
      const w = Weapons.get(id);
      return w && w.utility && (w.repairHp || w.moves || w.shieldStrength || w.recharge || w.fsc || w.selfDestruct || w.teleporter);
    // Filter to current tab (#828)
    }).filter(id => _itemMatchesTab(id, equipTab)));

    if (usableItems.length === 0) {
      itemsEl.innerHTML = '<p style="opacity:0.6;font-size:0.85em">No usable equipment available.</p>';
      return;
    }

    usableItems.forEach(id => {
      const w = Weapons.get(id);
      const qty = player.inventory[id] || 0;
      const div = document.createElement('div');
      div.className = 'equip-item';

      div.innerHTML = `<span class="item-name">${w.name}</span><span class="item-qty">x${qty}</span>`;

      // Hover tooltip (#276)
      div.addEventListener('mouseenter', () => Shop.showItemTooltip(id, div));
      div.addEventListener('mouseleave', Shop.hideItemTooltip);

      const useBtn = document.createElement('button');
      useBtn.textContent = 'Use';

      if (w.repairHp) {
        useBtn.disabled = qty <= 0;
        useBtn.addEventListener('click', () => {
          if (player.hp >= 100) {
            // Tank at full health — play Whump Whump, do NOT consume kit (#364)
            playSound('whump-whump');
            return;
          }
          const _hpBefore = player.hp;
          player.hp = Math.min(100, player.hp + w.repairHp);
          Shop.consume(player, id);
          document.getElementById('player-health').textContent = `Health: ${player.hp}`;
          updatePowerCap(player);
          G.tankLockedThisTurn = true; // lock tank switching after repair (#364)
          const _activeTank = player.tankRoster[player.activeTankIdx];
          logEvent('repair-kit', { kitId: id, playerName: player.name, playerColour: player.colour, tankName: _activeTank?.name || '', hpGained: player.hp - _hpBefore }); // #814
          refresh();
        });
      } else if (w.movesM) {
        useBtn.disabled = qty <= 0;
        useBtn.addEventListener('click', () => {
          document.getElementById('equipment-overlay').classList.add('hidden');
          resumeGame();  // equipment overlay is closing
          startFuelMove(player, w);
        });
      } else if (w.shieldStrength) {
        // Per-tank shield system (#271): apply to the active tank
        // useBtn.disabled uses render-time state for display; click handler re-evaluates (#827)
        const _activeTankNow = player.tankRoster[player.activeTankIdx];
        useBtn.disabled = qty <= 0;
        useBtn.addEventListener('click', () => {
          // Re-evaluate state at click time — activeTankIdx may have changed (#827)
          const tank = player.tankRoster[player.activeTankIdx];
          if (!tank) return;
          const hasShield      = !!(tank.activeShieldId && tank.shieldStrength > 0);
          const isFullStrength  = hasShield && tank.shieldStrength >= 100;
          const isDamagedShield = hasShield && tank.shieldStrength < 100;
          if (!hasShield || isFullStrength) {
            // No shield or shield at 100%: apply immediately (return old one if swapping at 100%)
            if (isFullStrength && tank.activeShieldId !== id) {
              // Return old shield to inventory
              player.inventory[tank.activeShieldId] = (player.inventory[tank.activeShieldId] || 0) + 1;
            }
            tank.activeShieldId = id;
            tank.shieldStrength = 100;
            tank.shield = 100;
            playSound('shield-up', id);
            Shop.consume(player, id);
            logEvent('shield-raise', { playerName: player.name, playerColour: player.colour, tankName: tank.name || '', shieldId: id }); // #814
            if (!player.aiType) {
              document.getElementById('equipment-overlay').classList.add('hidden');
              resumeGame();
              nextTurn();
            } else {
              refresh();
            }
          } else if (isDamagedShield) {
            // Damaged shield: prompt before discarding
            if (confirm('Replacing a damaged shield will discard it. Continue?')) {
              tank.activeShieldId = id;
              tank.shieldStrength = 100;
              tank.shield = 100;
              playSound('shield-up', id);
              Shop.consume(player, id);
              logEvent('shield-raise', { playerName: player.name, playerColour: player.colour, tankName: tank.name || '', shieldId: id }); // #814
              if (!player.aiType) {
                document.getElementById('equipment-overlay').classList.add('hidden');
                resumeGame();
                nextTurn();
              } else {
                refresh();
              }
            }
          }
        });
      } else if (w.recharge) {
        // useBtn.disabled uses render-time state; click handler re-evaluates activeTankIdx (#827)
        const _rechargeTankNow = player.tankRoster[player.activeTankIdx];
        useBtn.disabled = qty <= 0 || !(_rechargeTankNow?.activeShieldId && _rechargeTankNow.shieldStrength < 100);
        useBtn.addEventListener('click', () => {
          // Re-evaluate at click time — activeTankIdx may have changed (#827)
          const tank = player.tankRoster[player.activeTankIdx];
          if (!tank?.activeShieldId) return;
          tank.shieldStrength = Math.min(100, tank.shieldStrength + w.recharge);
          tank.shield = tank.shieldStrength;
          Shop.consume(player, id);
          refresh();
        });
      } else if (w.fsc) {
        useBtn.disabled = qty <= 0 || G.fscUsedThisTurn;
        if (G.fscUsedThisTurn) div.dataset.itemNotice = 'Already used this turn';
        useBtn.addEventListener('click', () => {
          G.fscWeaponId = id;
          document.getElementById('equipment-overlay').classList.add('hidden');
          enterFscTargetPick(player);
        });
      } else if (w.selfDestruct) {
        useBtn.disabled = false;
        useBtn.addEventListener('click', () => {
          document.getElementById('equipment-overlay').classList.add('hidden');
          // Mark tank as self-destructed, trigger death without penalty
          const tank = player.tankRoster[player.activeTankIdx];
          if (tank && tank.alive) {
            tank.hp = 0;
            tank.alive = false;
            G.killedThisRound.push({ killer: player.id, victim: player.id, selfDestruct: true });
            G.floatingMessages.push({
              text: `${player.name} self-destructs!`,
              x: tank.x, y: tank.y - 40, age: 0, maxAge: 150, colour: '#ff8844',
            });
            // Check if round is now over (only 1 player left), else nextTurn
            const living = G.players.filter(p => p.alive);
            if (living.length <= 1) {
              endRound(living[0] || null);
            } else {
              nextTurn();
            }
          }
        });
      } else if (w.teleporter) {
        useBtn.disabled = qty <= 0;
        useBtn.addEventListener('click', () => {
          document.getElementById('equipment-overlay').classList.add('hidden');
          enterTeleporterTargetPick(player, id);
        });
      } else {
        useBtn.disabled = true;
      }
      div.appendChild(useBtn);

      // Repair Max button for standard repair kits
      if (w.repairHp && w.repairHp < 100 && qty > 1) {
        const maxBtn = document.createElement('button');
        maxBtn.textContent = 'Repair Max';
        maxBtn.disabled = player.hp >= 100;
        maxBtn.addEventListener('click', () => {
          if (player.hp >= 100) {
            // Tank at full health — play Whump Whump, do NOT consume kit (#364)
            playSound('whump-whump');
            return;
          }
          const kitsNeeded = Math.ceil((100 - player.hp) / w.repairHp);
          const available = player.inventory[id] || 0;
          const toUse = Math.min(kitsNeeded, available);
          for (let i = 0; i < toUse; i++) {
            player.hp = Math.min(100, player.hp + w.repairHp);
            Shop.consume(player, id);
          }
          document.getElementById('player-health').textContent = `Health: ${player.hp}`;
          updatePowerCap(player);
          G.tankLockedThisTurn = true; // lock tank switching after repair (#364)
          refresh();
        });
        div.appendChild(maxBtn);
      }

      itemsEl.appendChild(div);
    });
  }

  refresh();
}

// ── Fuel can movement state (now in G) ──────────────────────────────────

const FUEL_STEP_M   = 10;    // metres per key press
const FUEL_SLOPE_MAX = 40;   // maximum slope angle (degrees) the tank can climb

function startFuelMove(player, fuelItem) {
  // Consume the fuel can first
  Shop.consume(player, 'fuel');

  // Lock tank switching after first fuel use (#365)
  G.tankLockedThisTurn = true;
  G.fuelUsedThisTurn = (G.fuelUsedThisTurn || 0) + 1;

  // Second fuel use in the same turn ends the turn immediately (#365)
  if (G.fuelUsedThisTurn >= 2) {
    nextTurn();
    return;
  }

  G.fuelMoving = true;
  G.fuelUsed = 0;
  G.fuelMax = fuelItem.movesM || 50;   // metres available from this can

  _updateFuelHUD(player);
  redraw();
}

function _updateFuelHUD(player) {
  const remaining = G.fuelMax - G.fuelUsed;
  G.floatingMessages = G.floatingMessages.filter(m => !m._fuelLabel);
  G.floatingMessages.push({
    text: `← → to drive  |  ${remaining} m remaining  |  Esc to stop`,
    x: player.x,
    y: player.y - 55,
    age: 0,
    maxAge: 999999,  // stays until replaced or fuel ends
    colour: '#44ccff',
    _fuelLabel: true,
  });
}

function handleFuelMove(player, direction) {
  if (!G.fuelMoving) return;
  const PX_PER_M   = G.canvas.width / 1000;
  const stepPx     = FUEL_STEP_M * PX_PER_M;
  const remaining  = G.fuelMax - G.fuelUsed;
  if (remaining <= 0) { endFuelMove(player); return; }

  const destX = player.x + direction * stepPx;
  const clampedX = Math.max(20, Math.min(G.canvas.width - 20, destX));

  // ── Slope check (40° limit) ───────────────────────────────────────────────
  // Sample terrain height a half-step ahead to compute the slope angle.
  const lookAheadPx = stepPx * 0.5;
  const slopeCheckX = player.x + direction * lookAheadPx;
  const groundHere  = Terrain.groundAt(player.x);
  const groundThere = Terrain.groundAt(Math.max(20, Math.min(G.canvas.width - 20, slopeCheckX)));
  const dY          = groundHere - groundThere; // positive = climbing (canvas Y is inverted)
  const angleDeg    = Math.atan2(Math.abs(dY), lookAheadPx) * (180 / Math.PI);

  if (direction * dY < 0 && angleDeg > FUEL_SLOPE_MAX) {
    // Slope is too steep in the direction of travel — block the move
    G.floatingMessages.push({
      text: `Too steep! (${Math.round(angleDeg)}°)`,
      x: player.x,
      y: player.y - 80,
      age: 0,
      maxAge: 90,
      colour: '#ff7755',
    });
    redraw();
    return;
  }

  // ── Animate the slide (8 sub-frames) ─────────────────────────────────────
  const startX    = player.x;
  const totalPx   = clampedX - startX;
  const FRAMES    = 8;
  let   frame     = 0;

  (function animate() {
    frame++;
    player.x  = startX + (frame / FRAMES) * totalPx;
    player.y  = Terrain.groundAt(player.x);
    updateAimDisplay();
    redraw();
    if (frame < FRAMES) {
      requestAnimationFrame(animate);
    } else {
      player.x = clampedX;
      player.y = Terrain.groundAt(player.x);
      G.fuelUsed += FUEL_STEP_M;
      // Track distance driven (#382)
      if (G.battleStats && G.battleStats[player.id] !== undefined) {
        const bs = G.battleStats[player.id];
        bs.distanceDriven = (bs.distanceDriven || 0) + FUEL_STEP_M;
      }
      checkMineProximity();

      // ── Cliff / fall damage ───────────────────────────────────────────────
      // groundHere is canvas-Y (larger = lower on screen), so a drop means
      // groundAtDest > groundHere (canvas Y increased).
      const groundAtDest = Terrain.groundAt(player.x);
      const dropPx = groundAtDest - groundHere;   // positive = dropped down
      if (dropPx > 20 * PX_PER_M) {
        const dropM = dropPx / PX_PER_M;
        const damage = Math.floor(dropM * (G.gravity / 9.8) * 1.5);
        if (damage > 0 && player.hp > 0) {
          const hpBefore = player.hp;
          applyFallDamage(player, damage);
          player.hp = Math.max(0, player.hp);
          // #607: floating damage number + HUD refresh
          const actualFallDmg = hpBefore - player.hp;
          if (actualFallDmg > 0) {
            spawnDamageNumber(player.x, player.y - 20, actualFallDmg, false);
            refreshHpHUD(player.hp);
          }
        }
      }

      _fuelMoveFinished(player);
    }
  })();
}

function _fuelMoveFinished(player) {
  updateAimDisplay();
  redraw();
  if (G.fuelUsed >= G.fuelMax) {
    endFuelMove(player);
  } else {
    _updateFuelHUD(player);
  }
}

function endFuelMove(player) {
  G.fuelMoving = false;
  G.fuelUsed   = 0;
  G.fuelMax    = 0;
  // Clear the persistent fuel HUD label
  if (player) {
    G.floatingMessages = G.floatingMessages.filter(m => !m._fuelLabel);
  }
  if (player) updateAimDisplay();
  redraw();
}

// ── FSC target-pick and solution-finding ─────────────────────────────────
function enterFscTargetPick(player) {
  G.fscPicking = true;
  G.canvas.style.cursor = 'crosshair';
  showTargetingBanner('FIRE SOLUTION COMPUTER — CLICK A TANK TO TARGET');

  G.floatingMessages.push({
    text: 'Click a tank to target',
    x: G.canvas.width / 2,
    y: 40,
    age: 0,
    maxAge: 300,
    colour: '#44ccff',
  });
  redraw();

  // One-shot click handler
  function onCanvasClick(e) {
    if (!G.fscPicking) { G.canvas.removeEventListener('click', onCanvasClick); return; }
    const rect = G.canvas.getBoundingClientRect();
    const mx = (e.clientX - rect.left) * (G.canvas.width / rect.width);
    const my = (e.clientY - rect.top) * (G.canvas.height / rect.height);

    // Find closest living tank within click radius
    const targetResult = findTankAt(mx, my, 30);
    const target = targetResult ? targetResult.player : null;

    if (!target) return; // clicked empty space, stay in pick mode

    G.canvas.removeEventListener('click', onCanvasClick);
    G.canvas.style.cursor = '';
    G.fscPicking = false;
    G.fscUsedThisTurn = true;
    hideTargetingBanner();
    runFscSolver(player, target);
  }

  G.canvas.addEventListener('click', onCanvasClick);

  // Escape cancels
  function onEscCancel(e) {
    if (e.key === 'Escape' && G.fscPicking) {
      G.fscPicking = false;
      G.canvas.style.cursor = '';
      hideTargetingBanner();
      G.canvas.removeEventListener('click', onCanvasClick);
      document.removeEventListener('keydown', onEscCancel);
    }
  }
  document.addEventListener('keydown', onEscCancel);
}

function enterTeleporterTargetPick(player, equipId) {
  const activeTank = player.tankRoster[player.activeTankIdx];
  if (!activeTank || !activeTank.alive) return;

  G.teleporterPicking = true;
  G.canvas.style.cursor = 'crosshair';
  showTargetingBanner('TELEPORTER — CLICK A TANK TO SWAP WITH');

  G.floatingMessages.push({
    text: 'Click a tank to swap with',
    x: G.canvas.width / 2,
    y: 40,
    age: 0,
    maxAge: 300,
    colour: '#c080ff',
  });
  redraw();

  function onCanvasClick(e) {
    if (!G.teleporterPicking) { G.canvas.removeEventListener('click', onCanvasClick); return; }
    const rect = G.canvas.getBoundingClientRect();
    const mx = (e.clientX - rect.left) * (G.canvas.width / rect.width);
    const my = (e.clientY - rect.top) * (G.canvas.height / rect.height);

    const targetResult = findTankAt(mx, my, 30);
    if (!targetResult) return; // missed — wait for another click

    const targetTank = targetResult.tank;
    if (targetTank === activeTank) return; // can't swap with self

    G.canvas.removeEventListener('click', onCanvasClick);
    document.removeEventListener('keydown', onEscCancel);
    G.canvas.style.cursor = '';
    G.teleporterPicking = false;
    hideTargetingBanner();

    Shop.consume(player, equipId);

    animateTeleporterSwap(player, activeTank, targetResult.player, targetTank, () => {
      resumeGame();           // equipment overlay was paused — unpause after animation (#374)
      snapTanksToTerrain();   // ensure both tanks are flush after any mine explosions
      redraw();
    });
  }

  G.canvas.addEventListener('click', onCanvasClick);

  function onEscCancel(e) {
    if (e.key === 'Escape' && G.teleporterPicking) {
      G.teleporterPicking = false;
      G.canvas.style.cursor = '';
      hideTargetingBanner();
      G.canvas.removeEventListener('click', onCanvasClick);
      document.removeEventListener('keydown', onEscCancel);
    }
  }
  document.addEventListener('keydown', onEscCancel);
}

function runFscSolver(player, target) {
  const fsc = Weapons.get(G.fscWeaponId);
  if (!fsc) return;

  const PX_PER_M = G.canvas.width / 1000;
  const weaponId = document.getElementById('weapon-select').value;
  const weapon   = Weapons.get(weaponId) || Weapons.get('baby-missile');
  const hitRadius = (weapon.radius || 18) * PX_PER_M;

  // Noise bounds for this tier (wind in km/h, pos in metres)
  const windNoiseKmh = fsc.fscNoise.wind;
  const posNoiseM    = fsc.fscNoise.pos;
  const tries        = fsc.fscTries;

  // Convert wind noise from km/h to internal wind units (70 = 100 km/h)
  const windNoiseInternal = windNoiseKmh * 70 / 100;

  let bestSolution = null;

  for (let attempt = 0; attempt < tries; attempt++) {
    // Sample noisy wind and target position
    const noisyWind = G.wind + (Math.random() * 2 - 1) * windNoiseInternal;
    const noisyTargetX = target.x + (Math.random() * 2 - 1) * posNoiseM * PX_PER_M;
    const noisyTargetY = target.y;

    // Try a range of angles and powers
    for (let angleDeg = 10; angleDeg <= 170; angleDeg += 2) {
      const origin = tankMuzzle(player, angleDeg);
      if (origin.y >= Terrain.groundAt(origin.x)) continue;
      for (let power = 10; power <= 100; power += 2) {
        // Cap power at player HP
        if (power > Math.max(20, player.hp)) continue;

        let impactX = null, impactY = null;
        let blocked = false;

        Physics.simulate({
          x: origin.x, y: origin.y,
          angleDeg, power,
          wind: noisyWind, gravity: G.gravity,
          options: weapon, groundAt: Terrain.groundAt, shotWrap: G.shotWrap,
          canvasWidth: G.canvas.width, canvasHeight: G.canvas.height,
          onStep(px, py) {
            // Check terrain collision
            const groundY = Terrain.groundAt(px);
            if (py >= groundY) {
              impactX = px;
              impactY = py;
              // Check if this impact is near the target
              const dx = px - noisyTargetX;
              const dy = py - noisyTargetY;
              const dist = Math.sqrt(dx * dx + dy * dy);
              if (dist > hitRadius) blocked = true;
              return false; // stop simulation
            }
            // Off-screen checks
            if (px < -50 || px > G.canvas.width + 50 || py > G.canvas.height + 100) {
              blocked = true;
              return false;
            }
          }
        });

        if (impactX !== null && !blocked) {
          const dx = impactX - noisyTargetX;
          const dy = impactY - noisyTargetY;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= hitRadius) {
            bestSolution = { angleDeg, power };
            break;
          }
        }
      }
      if (bestSolution) break;
    }
    if (bestSolution) break;
  }

  if (bestSolution) {
    // Set the angle and power sliders
    G.aimInternal = bestSolution.angleDeg;
    updateAimDisplay();
    const powerEl = document.getElementById('power');
    powerEl.value = bestSolution.power;
    document.getElementById('power-value').textContent = bestSolution.power;

    // Consume one FSC item
    Shop.consume(player, G.fscWeaponId);

    G.floatingMessages.push({
      text: 'Solution found!',
      x: player.x,
      y: player.y - 60,
      age: 0,
      maxAge: 120,
      colour: '#44ff88',
    });
  } else {
    G.floatingMessages.push({
      text: 'No solution found',
      x: player.x,
      y: player.y - 60,
      age: 0,
      maxAge: 120,
      colour: '#ff6644',
    });
  }

  G.fscWeaponId = null;
  redraw();
}

// ── Passive equipment overlay — now merged into equipment overlay ────────
function openPassiveEquipOverlay(player) {
  // Redirect to the combined equipment overlay which includes passive gear
  openEquipmentOverlay(player);
}

export {
  onSurrender, openSettingsPanel, applySettings, executeSurrender,
  saveGame, getSaves, renderSaveList, doLoadGame,
  openHelp, openEquipmentOverlay, startFuelMove, handleFuelMove, endFuelMove,
  enterFscTargetPick, runFscSolver, openPassiveEquipOverlay,
};
