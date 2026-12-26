// Scorched Again — shop / economy system
//
// Economy rules (matching original Scorched Earth):
//   - Each player starts a match with $1000
//   - Kills earn $500; surviving a round earns $200
//   - Interest accrues on held cash between rounds (rate configurable)
//   - Weapons bought here are added to inventory and persist across rounds

import * as Weapons from './weapons.js';

const DEFAULT_INTEREST_RATE = 0.05;   // 5% per round

  // Apply end-of-round payouts to all players.
  // survivors : array of player objects who survived the round
  // killers   : array of { killer, victim } pairs
export function applyPayouts(players, survivors, killers, interestRate) {
    const rate = interestRate ?? DEFAULT_INTEREST_RATE;

    players.forEach(player => {
      // Interest on existing cash
      player.cash = Math.floor(player.cash * (1 + rate));
    });

    survivors.forEach(player => {
      player.cash += 200;
    });

    killers.forEach(({ killer }) => {
      const p = players.find(p => p.id === killer);
      if (p) p.cash += 500;
    });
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

  // Render the shop UI for a player.
  // Calls onDone() when the player clicks Done.
  // onTransaction(weaponId, qty) is called on each buy/sell (optional).
export function open(player, onDone, onTransaction) {
    const overlay    = document.getElementById('shop-overlay');
    const nameEl     = document.getElementById('shop-player-name');
    const cashEl     = document.getElementById('shop-cash');
    const itemsEl    = document.getElementById('shop-items');
    const doneBtn    = document.getElementById('shop-done-btn');

    nameEl.textContent = player.name;
    overlay.classList.remove('hidden');

    const CATEGORY_ORDER = ['weapons', 'terrain', 'defence', 'movement', 'utility', 'fire-control'];
    const CATEGORY_LABELS = {
      weapons: 'Weapons',
      terrain: 'Terrain',
      defence: 'Defence',
      movement: 'Movement',
      utility: 'Utility',
      'fire-control': 'Fire Control Systems',
    };

    function refresh() {
      cashEl.textContent = player.cash;
      itemsEl.innerHTML = '';

      const items = Weapons.shopList();
      const grouped = {};
      items.forEach(w => {
        const cat = w.category || 'utility';
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(w);
      });

      CATEGORY_ORDER.forEach(cat => {
        const catItems = grouped[cat];
        if (!catItems || catItems.length === 0) return;

        const header = document.createElement('div');
        header.className = 'shop-category-header';
        header.textContent = CATEGORY_LABELS[cat] || cat;
        header.style.gridColumn = '1 / -1';
        itemsEl.appendChild(header);

        catItems.forEach(w => {
          const div = document.createElement('div');
          div.className = 'shop-item';

          const owned = w.utility
            ? (player.inventory[w.id] || 0)
            : (w.unlimited ? '\u221E' : (player.inventory[w.id] || 0));

          const price = Weapons.getPrice(w.id);

          div.innerHTML =
            '<span class="item-name">' + w.name + '</span>' +
            '<span class="item-cost">$' + price + '</span>' +
            '<span class="item-owned">' + owned + '</span>';

          const buyBtn = document.createElement('button');
          buyBtn.textContent = 'Buy';
          buyBtn.disabled = player.cash < price;
          buyBtn.addEventListener('click', () => {
            if (buy(player, w.id, onTransaction)) refresh();
          });
          div.appendChild(buyBtn);

          if (!w.unlimited) {
            const sellBtn = document.createElement('button');
            sellBtn.textContent = 'Sell';
            sellBtn.className = 'shop-sell-btn';
            sellBtn.disabled = !(player.inventory[w.id] > 0);
            sellBtn.addEventListener('click', () => {
              if (sell(player, w.id, onTransaction)) refresh();
            });
            div.appendChild(sellBtn);
          }

          itemsEl.appendChild(div);
        });
      });
    }

    refresh();

    doneBtn.onclick = () => {
      overlay.classList.add('hidden');
      doneBtn.onclick = null;
      onDone();
    };
  }

