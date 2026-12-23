// Scorched Again — shop / economy system
//
// Economy rules (matching original Scorched Earth):
//   - Each player starts a match with $1000
//   - Kills earn $500; surviving a round earns $200
//   - Interest accrues on held cash between rounds (rate configurable)
//   - Weapons bought here are added to inventory and persist across rounds

const Shop = (() => {

  const DEFAULT_INTEREST_RATE = 0.05;   // 5% per round

  // Apply end-of-round payouts to all players.
  // survivors : array of player objects who survived the round
  // killers   : array of { killer, victim } pairs
  function applyPayouts(players, survivors, killers, interestRate) {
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
  function buy(player, weaponId) {
    const weapon = Weapons.get(weaponId);
    if (!weapon || weapon.unlimited) return false;
    if (player.cash < weapon.cost)  return false;

    player.cash -= weapon.cost;
    player.inventory[weaponId] = (player.inventory[weaponId] || 0) + 1;
    return true;
  }

  // Consume one use of a weapon from inventory.
  // Baby Missile is always available; for others we decrement the count.
  function consume(player, weaponId) {
    if (weaponId === 'baby-missile') return true;
    if (!player.inventory[weaponId]) return false;
    player.inventory[weaponId]--;
    if (player.inventory[weaponId] <= 0) delete player.inventory[weaponId];
    return true;
  }

  // Build the initial inventory for a fresh player.
  function initialInventory() {
    return {};   // only baby-missile, which is unlimited and needs no entry
  }

  // Render the shop UI for a player.
  // Calls onDone() when the player clicks Done.
  function open(player, onDone) {
    const overlay    = document.getElementById('shop-overlay');
    const nameEl     = document.getElementById('shop-player-name');
    const cashEl     = document.getElementById('shop-cash');
    const itemsEl    = document.getElementById('shop-items');
    const doneBtn    = document.getElementById('shop-done-btn');

    nameEl.textContent = player.name;
    overlay.classList.remove('hidden');

    function refresh() {
      cashEl.textContent = player.cash;
      itemsEl.innerHTML = '';

      Weapons.shopList().forEach(w => {
        const div = document.createElement('div');
        div.className = 'shop-item';

        const owned = w.utility
          ? (player.inventory[w.id] || 0)
          : (w.unlimited ? '∞' : (player.inventory[w.id] || 0));

        div.innerHTML =
          `<span class="item-name">${w.name}</span>` +
          `<span class="item-cost">$${w.cost}</span>` +
          `<span class="item-owned">${owned}</span>`;

        const btn = document.createElement('button');
        btn.textContent = 'Buy';
        btn.disabled = player.cash < w.cost;
        btn.addEventListener('click', () => {
          if (buy(player, w.id)) refresh();
        });
        div.appendChild(btn);
        itemsEl.appendChild(div);
      });
    }

    refresh();

    doneBtn.onclick = () => {
      overlay.classList.add('hidden');
      doneBtn.onclick = null;
      onDone();
    };
  }

  return { applyPayouts, buy, consume, initialInventory, open };
})();
