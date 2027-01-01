// Scorched Again — shop / economy system
//
// Economy rules (matching original Scorched Earth):
//   - Each player starts a match with $1000
//   - Kills earn $500
//   - Interest accrues on held cash between rounds (rate configurable)
//   - Weapons bought here are added to inventory and persist across rounds

import * as Weapons from './weapons.js';
import { getStatSummary } from './weapon-info.js';
import * as Demo from './demo.js';

const DEFAULT_INTEREST_RATE = 0.05;   // 5% per round

  // Apply end-of-round payouts to all players.
  // Interest is calculated on cash-on-hand before kill rewards are applied.
  // killers   : array of { killer, victim } pairs
export function applyPayouts(players, killers, interestRate) {
    const rate = interestRate ?? DEFAULT_INTEREST_RATE;

    players.forEach(player => {
      // Interest on existing cash (applied before kill rewards)
      player.cash = Math.floor(player.cash * (1 + rate));
    });

    // Kill rewards are paid immediately on kill (see applySplashDamage in game.js)
  }

  // Attempt to buy a weapon for a player.
  // Returns true on success, false if insufficient cash or weapon unknown.
export function buy(player, weaponId, onTransaction) {
    const weapon = Weapons.get(weaponId);
    if (!weapon || weapon.unlimited) return false;
    const price = Weapons.getPrice(weaponId);
    if (player.cash < price)  return false;

    player.cash -= price;
    player.inventory[weaponId] = (player.inventory[weaponId] || 0) + 1;
    if (onTransaction) onTransaction(weaponId, 1);
    return true;
  }

  // Sell a weapon back for half its cost.
export function sell(player, weaponId, onTransaction) {
    const weapon = Weapons.get(weaponId);
    if (!weapon || weapon.unlimited) return false;
    if (!player.inventory[weaponId]) return false;
    player.inventory[weaponId]--;
    if (player.inventory[weaponId] <= 0) delete player.inventory[weaponId];
    player.cash += Math.floor(Weapons.getPrice(weaponId) / 2);
    if (onTransaction) onTransaction(weaponId, -1);
    return true;
  }

  // Consume one use of a weapon from inventory.
  // Baby Missile is always available; for others we decrement the count.
export function consume(player, weaponId) {
    if (weaponId === 'baby-missile') return true;
    if (!player.inventory[weaponId]) return false;
    player.inventory[weaponId]--;
    if (player.inventory[weaponId] <= 0) delete player.inventory[weaponId];
    return true;
  }

  // Build the initial inventory for a fresh player.
export function initialInventory() {
    return {};   // only baby-missile, which is unlimited and needs no entry
  }

  // ── Shop UI state (module-level so listeners are wired once) ────────────
  // Subcategory names must match actual w.subcategory values in weapons.js (#345)
  const WEAPONS_SUBCAT_ORDER = ['Direct Fire', 'Area Blast', 'MIRV', 'Incendiary', 'Rollers', 'Bouncers', 'Mine Fields', 'Mine Sweepers', 'Terrain Shapers', 'Terrain Builders', 'Terrain Destroyers'];
  const EQUIP_SUBCAT_ORDER   = ['Parachutes', 'Shields & Armour', 'Repair & Recovery', 'Mobility', 'Fire Control Systems', 'Other'];

  // Weapon availability map set by game.js before opening the shop (#445).
  // Keys are weapon IDs; value false means disabled for this battle.
  let _weaponAvailability = {};

  // Called by game.js at battle start and before shop opens (#445).
export function setWeaponAvailability(avail) {
    _weaponAvailability = avail || {};
  }

  let _shopPlayer      = null;
  let _shopOnDone      = null;
  let _shopOnTx        = null;
  let _shopTab         = 'weapons';
  let _shopMode        = 'buy';
  let _shopInitialized = false;

  function _shopRefresh() {
    if (!_shopPlayer) return;
    const cashEl  = document.getElementById('shop-cash');
    const itemsEl = document.getElementById('shop-items');
    const searchEl = document.getElementById('shop-search');

    cashEl.textContent = _shopPlayer.cash;
    itemsEl.innerHTML = '';

    const query = searchEl.value.trim().toLowerCase();
    const allItems = Weapons.shopList();
    const isWeaponsTab = _shopTab === 'weapons';
    const subcatOrder = isWeaponsTab ? WEAPONS_SUBCAT_ORDER : EQUIP_SUBCAT_ORDER;

    const tabItems = allItems.filter(w => {
      const inTab = isWeaponsTab ? !w.utility : !!w.utility;
      if (!inTab) return false;
      if (query && !w.name.toLowerCase().includes(query)) return false;
      if (_shopMode === 'sell' && !((_shopPlayer.inventory[w.id] || 0) > 0)) return false;
      return true;
    });

    if (tabItems.length === 0) {
      const msg = document.createElement('p');
      msg.className = 'shop-empty';
      msg.textContent = _shopMode === 'sell'
        ? 'Nothing to sell here.'
        : 'No items match your search.';
      itemsEl.appendChild(msg);
      return;
    }

    const grouped = {};
    tabItems.forEach(w => {
      const cat = w.subcategory || 'Other';
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(w);
    });

    // Shield display order: weakest first (#829)
    const SHIELD_ORDER = ['one-hit-wonder', 'shield', 'shield-2', 'alien-shield', 'alien-shield-2'];
    if (grouped['Shields & Armour']) {
      grouped['Shields & Armour'].sort((a, b) => {
        const ai = SHIELD_ORDER.indexOf(a.id);
        const bi = SHIELD_ORDER.indexOf(b.id);
        const aRank = ai === -1 ? SHIELD_ORDER.length : ai;
        const bRank = bi === -1 ? SHIELD_ORDER.length : bi;
        return aRank - bRank;
      });
    }

    const orderedCats = subcatOrder.filter(c => grouped[c]);
    const extraCats   = Object.keys(grouped).filter(c => !subcatOrder.includes(c));

    [...orderedCats, ...extraCats].forEach(cat => {
      const catItems = grouped[cat];
      if (!catItems || catItems.length === 0) return;

      const header = document.createElement('div');
      header.className = 'shop-category-header';
      header.textContent = cat;
      header.style.gridColumn = '1 / -1';
      itemsEl.appendChild(header);

      catItems.forEach(w => {
        const div = document.createElement('div');
        div.className = 'shop-item';
        div.dataset.weaponId = w.id;

        // Availability check (#445): grey out items disabled in Advanced Settings
        const isUnavailable = _weaponAvailability[w.id] === false;
        if (isUnavailable) div.classList.add('shop-item-unavailable');

        const ownedQty  = _shopPlayer.inventory[w.id] || 0;
        const owned     = w.unlimited ? '∞' : ownedQty;
        const price     = Weapons.getPrice(w.id);
        const sellPrice = Math.floor(price / 2);
        const displayPrice = _shopMode === 'sell' ? sellPrice : price;
        const pricePrefix  = _shopMode === 'sell' ? 'Sell: $' : '$';

        div.innerHTML =
          '<span class="item-name">' + w.name + '</span>' +
          '<span class="item-cost">' + pricePrefix + displayPrice + '</span>' +
          '<span class="item-owned">' + owned + '</span>';

        if (_shopMode === 'buy') {
          const btn = document.createElement('button');
          btn.textContent = 'Buy';
          btn.disabled = _shopPlayer.cash < price || isUnavailable;
          if (isUnavailable) div.dataset.itemNotice = 'Not available in this battle';
          btn.addEventListener('click', () => {
            if (buy(_shopPlayer, w.id, _shopOnTx)) _shopRefresh();
          });
          div.appendChild(btn);
        } else {
          const btn = document.createElement('button');
          btn.textContent = 'Sell';
          btn.className = 'shop-sell-btn';
          btn.disabled = ownedQty <= 0;
          btn.addEventListener('click', () => {
            if (sell(_shopPlayer, w.id, _shopOnTx)) _shopRefresh();
          });
          div.appendChild(btn);
        }

        // Hover tooltip (#276)
        div.addEventListener('mouseenter', () => showItemTooltip(w.id, div));
        div.addEventListener('mouseleave', hideItemTooltip);

        itemsEl.appendChild(div);
      });
    });
  }

  function _shopInitListeners() {
    if (_shopInitialized) return;
    _shopInitialized = true;

    const overlay  = document.getElementById('shop-overlay');
    const searchEl = document.getElementById('shop-search');

    overlay.querySelectorAll('.ts-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        _shopTab = btn.dataset.tab;
        overlay.querySelectorAll('.ts-tab').forEach(b => b.classList.toggle('ts-tab-active', b === btn));
        searchEl.value = '';
        // Clear any displayed item help (#288, #598: also stop demo animation)
        document.getElementById('weapon-info-panel')?.classList.add('hidden');
        Demo.stop();
        _shopRefresh();
      });
    });

    overlay.querySelectorAll('.shop-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        _shopMode = btn.dataset.mode;
        overlay.querySelectorAll('.shop-mode-btn').forEach(b => b.classList.toggle('active', b === btn));
        _shopRefresh();
      });
    });

    searchEl.addEventListener('input', _shopRefresh);

    document.getElementById('shop-done-btn').addEventListener('click', () => {
      overlay.classList.add('hidden');
      searchEl.value = '';
      // Reset to defaults for next open
      _shopTab  = 'weapons';
      _shopMode = 'buy';
      overlay.querySelectorAll('.ts-tab').forEach(b =>
        b.classList.toggle('ts-tab-active', b.dataset.tab === 'weapons'));
      overlay.querySelectorAll('.shop-mode-btn').forEach(b =>
        b.classList.toggle('active', b.dataset.mode === 'buy'));
      // Notify that shop closed (ui.js listens to close weapon info panel)
      overlay.dispatchEvent(new CustomEvent('shop-closed'));
      const cb = _shopOnDone;
      _shopPlayer = null; _shopOnDone = null; _shopOnTx = null;
      if (cb) cb();
    });
  }

  // Render the shop UI for a player.
  // Calls onDone() when the player clicks Done.
  // onTransaction(weaponId, qty) is called on each buy/sell (optional).
export function open(player, onDone, onTransaction) {
    _shopInitListeners();

    _shopPlayer = player;
    _shopOnDone = onDone;
    _shopOnTx   = onTransaction;

    document.getElementById('shop-player-name').textContent = player.name;
    document.getElementById('shop-search').value = '';
    document.getElementById('shop-overlay').classList.remove('hidden');

    // Per-player buy restrictions (#337): hide disallowed tabs
    const canWeapons = player.canBuyWeapons !== false;
    const canEquip   = player.canBuyEquipment !== false;
    document.querySelectorAll('#shop-tabs .ts-tab').forEach(btn => {
      const tab = btn.dataset.tab;
      if (tab === 'weapons') btn.classList.toggle('hidden', !canWeapons);
      if (tab === 'equipment') btn.classList.toggle('hidden', !canEquip);
    });
    // If current active tab is hidden, switch to the other one
    const activeTab = document.querySelector('#shop-tabs .ts-tab.ts-tab-active');
    if (activeTab && activeTab.classList.contains('hidden')) {
      const visibleTab = document.querySelector('#shop-tabs .ts-tab:not(.hidden)');
      if (visibleTab) visibleTab.click();
    }

    _shopRefresh();
  }

// ── Item hover tooltip (#276) ─────────────────────────────────────────────
let _ttEl = null;
let _ttTimer = null;  // #322 — delay timer

function _getTooltipEl() {
  if (!_ttEl) _ttEl = document.getElementById('item-tooltip');
  return _ttEl;
}

export function showItemTooltip(weaponId, anchorEl) {
  // #322 — cancel any in-flight timer then wait 1.5s before showing
  clearTimeout(_ttTimer);
  _ttTimer = setTimeout(() => {
    const tt = _getTooltipEl();
    if (!tt) return;
    const w = Weapons.get(weaponId);
    if (!w) return;

    const stats = getStatSummary(w);
    const statHtml = stats.length
      ? `<div class="tt-stats">${stats.map(s =>
          `<span class="tt-stat"><span class="tt-sl">${s.label}</span>${s.value}</span>`
        ).join('')}</div>`
      : '';

    tt.innerHTML =
      `<div class="tt-name">${w.name}</div>` +
      (w.subcategory ? `<div class="tt-cat">${w.subcategory}</div>` : '') +
      (w.desc ? `<div class="tt-desc">${w.desc}</div>` : '') +
      statHtml;

    if (anchorEl.dataset.itemNotice) {
      const notice = document.createElement('div');
      notice.className = 'tt-name';
      notice.textContent = anchorEl.dataset.itemNotice;
      tt.appendChild(notice);
    }

    // Position: prefer above, flip below if too close to top
    const rect = anchorEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    tt.classList.add('tt-visible');
    const th = tt.offsetHeight;
    const tw = tt.offsetWidth;

    let top = rect.top - th - 8;
    if (top < 8) top = rect.bottom + 8;  // flip below
    top = Math.max(8, Math.min(vh - th - 8, top));

    let left = rect.left + 32;
    left = Math.max(8, Math.min(vw - tw - 8, left));

    tt.style.top  = top  + 'px';
    tt.style.left = left + 'px';
  }, 1500);
}

export function hideItemTooltip() {
  // #322 — cancel pending show before hiding
  clearTimeout(_ttTimer);
  _ttTimer = null;
  const tt = _getTooltipEl();
  if (tt) tt.classList.remove('tt-visible');
}

