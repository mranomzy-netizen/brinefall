// Brinefall — the HUD and the two overlay screens. DOM only, no simulation:
// every value it shows is copied from the plain run state main.js passes in.

const SLOT_DEFS = [
  { key: 'shale', name: 'Shale', swatch: 'shale' },
  { key: 'seed', name: 'Seed', swatch: 'seed' },
  { key: 'lumen', name: 'Lumen', swatch: 'lumen' },
];

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ':' + String(s).padStart(2, '0');
}

function makeSlot(def, position) {
  const node = document.createElement('div');
  node.className = 'slot';
  node.setAttribute('role', 'listitem');

  const top = document.createElement('div');
  top.className = 'slot-top';

  const key = document.createElement('span');
  key.className = 'slot-key';
  key.textContent = String(position);

  const swatch = document.createElement('span');
  swatch.className = 'swatch ' + def.swatch;

  const count = document.createElement('span');
  count.className = 'slot-count';
  count.textContent = '0';

  const name = document.createElement('span');
  name.className = 'slot-name';
  name.textContent = def.name;

  top.append(key, swatch, count);
  node.append(top, name);
  return { node, count, def };
}

export class Hud {
  constructor() {
    this.lumen = document.getElementById('lumen');
    this.timer = document.getElementById('timer');
    this.seeds = document.getElementById('seeds');
    this.carry = document.getElementById('carry');
    this.warn = document.getElementById('warn');
    this.deposit = document.getElementById('deposit');
    this.arrow = document.getElementById('grav-arrow');
    this.gravLabel = document.getElementById('grav-label');
    this.slotsRoot = document.getElementById('slots');
    this.toastsRoot = document.getElementById('toasts');
    this.titleScreen = document.getElementById('screen-title');
    this.endScreen = document.getElementById('screen-end');
    this.endKicker = document.getElementById('end-kicker');
    this.endTitle = document.getElementById('end-title');
    this.endCause = document.getElementById('end-cause');
    this.endStats = document.getElementById('end-stats');

    this.slotsRoot.setAttribute('role', 'list');
    this.slots = SLOT_DEFS.map((def, i) => {
      const slot = makeSlot(def, i + 1);
      this.slotsRoot.appendChild(slot.node);
      return slot;
    });

    this.last = {};
  }

  toast(text) {
    if (!text) return;
    const node = document.createElement('div');
    node.className = 'toast';
    node.textContent = text;
    this.toastsRoot.appendChild(node);
    while (this.toastsRoot.children.length > 3) this.toastsRoot.removeChild(this.toastsRoot.firstChild);
    window.setTimeout(() => {
      node.classList.add('out');
      window.setTimeout(() => {
        if (node.parentNode) node.remove();
      }, 420);
    }, 2600);
  }

  clearToasts() {
    this.toastsRoot.textContent = '';
  }

  sync(state) {
    const last = this.last;
    const lumenText = state.charge + '/' + state.goal;
    if (last.lumen !== lumenText) {
      this.lumen.textContent = lumenText;
      last.lumen = lumenText;
    }
    const timeText = formatTime(state.elapsed);
    if (last.time !== timeText) {
      this.timer.textContent = timeText;
      last.time = timeText;
    }
    const seedText = String(state.inv.seed);
    if (last.seeds !== seedText) {
      this.seeds.textContent = seedText;
      last.seeds = seedText;
    }
    const carryText = state.inv.lumen > 0 ? String(state.inv.lumen) : '—';
    if (last.carry !== carryText) {
      this.carry.textContent = carryText;
      this.carry.classList.toggle('empty', state.inv.lumen === 0);
      last.carry = carryText;
    }
    if (last.gravity !== state.gravity) {
      this.arrow.textContent = state.gravity > 0 ? '\u2193' : '\u2191';
      this.gravLabel.textContent = state.gravity > 0 ? 'Gravity down' : 'Gravity up';
      document.body.classList.toggle('flipped', state.gravity < 0);
      last.gravity = state.gravity;
    }

    const warnOn = state.warn > 0 && state.mode === 'play';
    if (last.warn !== warnOn) {
      this.warn.classList.toggle('on', warnOn);
      last.warn = warnOn;
    }
    if (warnOn) {
      const warnText = state.warn > 1 ? 'Edge giving way \u00d7' + state.warn : 'Edge giving way';
      if (last.warnText !== warnText) {
        this.warn.textContent = warnText;
        last.warnText = warnText;
      }
    }

    const depositOn = state.mode === 'play' && state.nearAnchor === true && state.inv.lumen > 0;
    if (last.deposit !== depositOn) {
      this.deposit.classList.toggle('on', depositOn);
      last.deposit = depositOn;
    }

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const count = state.inv[slot.def.key] | 0;
      const text = String(count);
      if (slot.count.textContent !== text) slot.count.textContent = text;
      const selected = state.slot === i + 1;
      if (last['slot' + i] !== selected) {
        slot.node.classList.toggle('selected', selected);
        if (selected) slot.node.setAttribute('aria-current', 'true');
        else slot.node.removeAttribute('aria-current');
        last['slot' + i] = selected;
      }
      slot.node.classList.toggle('empty', count === 0);
    }

    const playing = state.mode !== 'title';
    if (last.playing !== playing) {
      this.slotsRoot.style.display = playing ? 'flex' : 'none';
      last.playing = playing;
    }
    if (last.mode !== state.mode) {
      this.titleScreen.hidden = state.mode !== 'title';
      this.endScreen.hidden = state.mode !== 'win' && state.mode !== 'fall';
      document.body.dataset.mode = state.mode;
      last.mode = state.mode;
    }
  }

  showEnd(mode, info) {
    const win = mode === 'win';
    this.endKicker.textContent = win ? 'Beacon lit' : 'Run over';
    this.endTitle.textContent = win ? 'The beacon answers' : 'The brine keeps you';
    this.endTitle.className = win ? 'win' : 'fall';
    const cause = win
      ? 'Eight lumen carried home. The anchored island holds, and the fog below goes quiet.'
      : info.cause.replace(/\.+$/, '') + '. The run ends here; the wreck of your bridge keeps drifting.';
    this.endCause.textContent = cause;

    const rows = [
      ['Time', formatTime(info.elapsed)],
      ['Lumen', info.charge + '/' + info.goal],
      ['Blocks placed', String(info.placed)],
      ['Blocks mined', String(info.mined)],
    ];
    this.endStats.textContent = '';
    for (const [label, value] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      const row = document.createElement('div');
      row.append(dt, dd);
      this.endStats.appendChild(row);
    }
  }
}
