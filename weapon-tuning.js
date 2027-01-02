// Dev Mode only. The tuning view lives in the draggable DEV menu, so the
// normal aim controls and Fire button stay available while comparing rounds.
import * as Weapons from './weapons.js';
import { G, TANK_PROFILE } from './state.js';

const sliders = [
  ['speed', 'Launch speed', 0.5, 2, 0.01, '×', 'Multiply launch speed at the current power.'],
  ['burrowSpeed', 'Burrowing speed', 0.1, 3, 0.05, '×', 'Underground speed relative to impact speed. Tunnel length stays fixed.'],
  ['digDistance', 'Penetration distance', 0, 100, 1, ' m', 'Travel straight through soil before exploding. Zero explodes on contact.'],
  ['depth', 'Burrow distance', 10, 300, 1, ' m', 'Total tunnel length on the Proving Ground reference scale. Longer tunnels take more time at the same speed.'],
  ['startDiameter', 'Start diameter', 2, 150, 1, ' m', 'Tunnel diameter at entry on the Proving Ground reference scale.'],
  ['endDiameter', 'Final diameter', 2, 150, 1, ' m', 'The tunnel widens or narrows gradually to this diameter at the end.'],
  ['bend', 'Start turning', 0, 100, 1, '%', 'Percentage of digging time before the tunnel curves to level. 100% keeps it straight.'],
  ['density', 'Density', 0.2, 5, 0.05, '', 'Wind response. Double density halves the drift.'],
  ['damage', 'Damage', 1, 200, 1, ' HP', 'Damage at the centre of each blast.'],
  ['radius', 'Radius', 1, 150, 1, ' m', 'Blast radius of each impact.'],
  ['kick', 'Spread', 1, 45, 1, ' m/s', 'Speed added to the outer warheads at the apex.'],
  ['friction', 'Impact loss', 0.01, 0.9, 0.01, '', 'Fraction of speed lost along the slope on landing.'],
  ['rolling', 'Resistance', 0.01, 0.3, 0.005, '', 'Higher rolling resistance stops a Roller sooner.'],
];

function snapshot(id) {
  const weapon = Weapons.get(id);
  const player = G.players[G.activeIdx];
  const scale = G.canvas.width / 1000;
  const { mass, strength, density } = TANK_PROFILE;
  return {
    format: 'battle-tuning/1',
    playbackRate: G.shotPlaybackRate,
    id, name: weapon.name, warheads: weapon.warheads,
    settings: Weapons.weaponSettings(id) ?? { legacy: true, density: weapon.density, damage: weapon.damage, radius: weapon.radius },
    tank: { mass, strength, density },
    aim: { angleDeg: G.aimInternal, power: Number(document.getElementById('power').value),
      xM: +(player.x / scale).toFixed(3), yM: +((G.canvas.height - player.y) / scale).toFixed(3) },
    field: { gravity: G.gravity, windKmh: +(G.wind / 0.7).toFixed(3),
      terrain: G.terrainProfile, edges: G.shotWrap },
  };
}

export function initWeaponTuning(menu, updateAimDisplay) {
  const select = document.getElementById('weapon-select');
  const panel = document.createElement('section');
  panel.id = 'dev-weapon-panel';
  panel.setAttribute('aria-label', 'Weapon tuning');
  panel.innerHTML = `
    <div class="tune-picker">
      <button aria-label="Previous migrated weapon">‹</button>
      <strong></strong>
      <button aria-label="Next migrated weapon">›</button>
    </div>
    <label class="tune-playback" data-tooltip="Animation speed for all weapons. 3× is the Battlefield default. Adjust mid-flight without changing the trajectory.">
      <span>Playback</span>
      <input type="range" aria-label="Playback" min="0.5" max="16" step="0.5" value="${G.shotPlaybackRate}">
      <output>${G.shotPlaybackRate}×</output>
    </label>
    <button class="dev-menu-btn" data-action="stop" disabled data-tooltip="Cancel before damage or deployment. Keep this tank’s aim and refund the round.">Stop Shot</button>
    <div class="tune-fields"></div>
    <div class="tune-actions">
      <button class="dev-menu-btn" data-action="reset" data-tooltip="Restore this weapon’s defaults and 3× playback.">Reset</button>
      <button class="dev-menu-btn" data-action="copy">Copy settings</button>
    </div>
    <div class="tune-last"></div>
    <div class="tune-flight"></div>
    <div class="tune-actions">
      <button class="dev-menu-btn" data-action="aim" data-tooltip="Restore the weapon, angle and power for your next shot.">Reuse aim</button>
      <button class="dev-menu-btn" data-action="last" data-tooltip="Copy the settings and conditions when you fired, even after switching weapons.">Copy last shot</button>
    </div>
    <div class="tune-status" role="status"></div>
    <textarea hidden readonly aria-label="Tuning JSON"></textarea>`;
  menu.appendChild(panel);

  const find = selector => panel.querySelector(selector);
  const fields = find('.tune-fields');
  const status = find('.tune-status');
  const fallback = find('textarea');
  const action = name => find('[data-action="' + name + '"]');
  const playback = find('.tune-playback input');
  function syncPlayback() {
    playback.value = G.shotPlaybackRate;
    find('.tune-playback output').value = playback.value + '×';
  }
  document.addEventListener('shot-speed-change', syncPlayback);
  function updatePlayback() {
    G.shotPlaybackRate = playback.valueAsNumber;
    syncPlayback();
  }
  playback.oninput = () => {
    updatePlayback();
    status.textContent = 'Playback applies to all weapons.';
    fallback.hidden = true;
  };
  let last = null;
  let opened = false;
  let activeShot = null;
  action('stop').onclick = () => {
    if (!activeShot || G.state !== 'FIRE') return;
    activeShot.cancel();
    refresh();
    status.textContent = 'Shot stopped. Adjust settings or fire again.';
  };

  function canAim() {
    return G.state === 'AIM' && !G.players[G.activeIdx]?.aiType &&
      !G.fscPicking && !G.teleporterPicking;
  }

  function choose(id) {
    select.value = id;
    select.dispatchEvent(new Event('change'));
  }

  function keepVisible() {
    if (!menu.offsetWidth) return;
    menu.style.left = Math.max(0, Math.min(menu.offsetLeft, innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(0, Math.min(menu.offsetTop, innerHeight - menu.offsetHeight - 8)) + 'px';
  }

  function flightSummary() {
    if (!last) return '';
    if (last.settings.legacy) return 'Original flight model';
    if (last.launchSpeedMps == null) return 'No flight · Barrel blocked';
    return 'Proving Ground physics · ' + last.launchSpeedMps + ' m/s';
  }

  function refresh() {
    if (!menu.classList.contains('tuning')) return;
    syncPlayback();
    const id = select.value || 'baby-missile';
    const settings = Weapons.weaponSettings(id);
    const weapon = Weapons.get(id);
    find('.tune-picker strong').textContent = weapon.name;
    const available = Array.from(select.options, opt => opt.value).filter(key => Weapons.weaponSettings(key));
    const nav = panel.querySelectorAll('.tune-picker button');
    nav.forEach((btn, i) => {
      btn.disabled = !canAim() || !available.length;
      btn.onclick = () => {
        if (!canAim()) return;
        const index = available.indexOf(id);
        const next = index < 0 ? (i ? 0 : available.length - 1)
          : (index + (i ? 1 : -1) + available.length) % available.length;
        choose(available[next]);
      };
    });
    fields.replaceChildren();
    if (weapon.tracer) {
      fields.textContent = 'Matches HEAT Tank Round flight. Adjust launch speed and density on HEAT. Tracer deals no damage.';
    } else if (settings) {
      for (const [key, label, min, max, step, unit, tip] of sliders) {
        if (!(key in settings)) continue;
        if (key === 'damage' && (weapon.digger || weapon.gopher)) continue;
        if (weapon.gopher && key === 'radius') continue;
        const row = document.createElement('label');
        row.dataset.tooltip = tip;
        row.innerHTML = `<span>${label}</span><input type="range" aria-label="${label}" min="${min}" max="${max}" step="${step}"><output></output>`;
        const slider = row.querySelector('input');
        const output = row.querySelector('output');
        if (weapon.mushroom && key === 'damage') slider.max = 600;
        if (weapon.mushroom && key === 'radius') slider.max = 330;
        slider.value = settings[key];
        output.value = slider.value + unit;
        slider.addEventListener('input', () => {
          Weapons.tuneWeapon(id, { [key]: slider.valueAsNumber });
          output.value = slider.value + unit;
          changed();
        });
        fields.appendChild(row);
      }
      function addColour(key, label, detail, tip) {
        const row = document.createElement('label');
        row.className = 'tune-colour';
        row.dataset.tooltip = tip;
        row.innerHTML = `<span>${label}</span><input type="color" aria-label="${label}" value="${settings[key]}"><span>${detail}</span>`;
        row.querySelector('input').oninput = e => {
          Weapons.tuneWeapon(id, { [key]: e.target.value });
          changed();
        };
        fields.appendChild(row);
      }
      addColour('colour', 'Trail colour', `Mass ${settings.mass} kg`, 'Trail colour of the main projectile.');
      if (settings.warheadColour) {
        addColour('warheadColour', 'Split colour', `${weapon.warheads} warheads`, 'Trail colour of each warhead after the MIRV splits.');
      }
    } else {
      fields.textContent = '* Original flight model. Use the arrows to choose a migrated weapon.';
    }
    action('copy').disabled = !settings;
    find('.tune-last').textContent = last ? 'Last · ' + last.name + ' · ' +
      Math.min(last.aim.angleDeg,180-last.aim.angleDeg) + '° ' +
      (last.aim.angleDeg > 90 ? 'L' : 'R') + ' · ' + last.aim.power : 'No human shot yet';
    find('.tune-flight').textContent = flightSummary();
    action('last').disabled = !last;
    action('aim').disabled = !last || !canAim() || !Array.from(select.options).some(opt => opt.value === last.id);
    status.textContent = 'Changes last until you reload.';
    fallback.hidden = true;
    keepVisible();
  }

  function changed() {
    status.textContent = 'Updated for the next shot.';
    fallback.hidden = true;
  }

  async function copy(data) {
    const json = JSON.stringify(data);
    try {
      await navigator.clipboard.writeText(json);
      fallback.hidden = true;
      status.textContent = 'Copied · ' + data.name;
    } catch {
      status.textContent = 'Copy the selected JSON below.';
      fallback.value = json;
      fallback.hidden = false;
      keepVisible();
      fallback.focus();
      fallback.select();
    }
  }

  action('reset').onclick = () => {
    playback.value = playback.defaultValue;
    updatePlayback();
    if (Weapons.weaponSettings(select.value)) Weapons.tuneWeapon(select.value, null);
    refresh();
    status.textContent = 'Restored default settings.';
  };
  action('copy').onclick = () => copy(snapshot(select.value));
  action('last').onclick = () => copy(last);
  action('aim').onclick = () => {
    if (!last || !canAim()) return;
    choose(last.id);
    G.aimInternal = last.aim.angleDeg;
    const power = document.getElementById('power');
    power.value = last.aim.power;
    document.getElementById('power-value').textContent = power.value;
    updateAimDisplay();
    status.textContent = +power.value < last.aim.power ? 'Power capped by tank health.' : 'Aim restored. Fire when ready.';
  };
  function openTuning(shot) {
    menu.classList.remove('hidden');
    menu.classList.add('tuning');
    if (!opened) {
      menu.dataset.positioned = '1';
      menu.style.right = 'auto';
      let left = innerWidth - menu.offsetWidth - 12;
      if (shot) {
        // Keep the impact visible. If it is central, leave the firing tank visible too.
        const rect = G.canvas.getBoundingClientRect();
        const endX = rect.left + rect.width * shot.x / G.canvas.width;
        const shooterOnRight = G.players[G.activeIdx].x > G.canvas.width / 2;
        if (endX >= left || (endX > menu.offsetWidth + 12 && shooterOnRight)) left = 12;
      }
      menu.style.left = left + 'px';
      menu.style.top = '84px';
      opened = true;
    }
    refresh();
  }
  document.getElementById('dev-tune-btn').onclick = () => openTuning();
  menu.querySelector('.tune-back').onclick = () => {
    menu.classList.remove('tuning');
    document.getElementById('dev-resolution').textContent = innerWidth + ' × ' + innerHeight;
    keepVisible();
  };
  document.getElementById('dev-btn').addEventListener('click', refresh);
  window.addEventListener('resize', keepVisible);
  window.addEventListener('resize', () => {
    document.getElementById('dev-resolution').textContent = innerWidth + ' × ' + innerHeight;
  });

  return {
    refresh,
    // Each launch owns its cancellation flag, even if the next shot starts
    // before a queued animation frame from the previous one executes.
    beginShot(retry) {
      const shot = {
        cancelled: false,
        commit() {
          if (activeShot !== shot) return;
          activeShot = null;
          action('stop').disabled = true;
        },
        cancel() {
          shot.commit();
          shot.cancelled = true;
          shot.stopSound?.();
          retry();
        },
      };
      activeShot = shot;
      action('stop').disabled = false;
      return shot;
    },
    record(id, shot) {
      last = snapshot(id);
      if (shot?.launchVelocity) {
        const { vx, vy } = shot.launchVelocity;
        last.launchSpeedMps = +Math.hypot(vx, vy).toFixed(2);
        // Open once. Respect a dismissal or an open Dev Menu.
        if (!opened && menu.classList.contains('hidden')) {
          openTuning(shot);
          return;
        }
      }
      refresh();
    },
    newBattle() {
      if (activeShot) {
        activeShot.cancelled = true;
        activeShot.stopSound?.();
        activeShot.commit();
      }
      last = null;
      opened = false;
      menu.classList.remove('tuning');
    },
    autoOpen() { if (!opened) openTuning(); },
  };
}
