// Brinefall — the DOM HUD and the two overlay screens.
// This module only mirrors plain run state handed in by main.js; it never reads
// or advances the simulation. Every element is looked up once and guarded, so a
// trimmed-down page cannot crash the loop on a missing optional readout.

const SLOT_DEFS = [
  { key: 'shale', name: 'Shale', swatch: 'shale' },
  { key: 'seed', name: 'Seed', swatch: 'seed' },
  { key: 'lumen', name: 'Lumen', swatch: 'lumen' },
];

const MAX_TOASTS = 3;
const TOAST_HOLD = 2600;
const TOAST_FADE = 420;

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return minutes + ':' + String(rest).padStart(2, '0');
}

function byId(id) {
  return document.getElementById(id);
}

function buildSlot(def, position) {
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

function statRow(label, value) {
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  dd.textContent = value;
  const row = document.createElement('div');
  row.append(dt, dd);
  return row;
}

export class Hud {
  constructor() {
    this.lumen = byId('lumen');
    this.timer = byId('timer');
    this.seeds = byId('seeds');
    this.carry = byId('carry');
    this.warn = byId('warn');
    this.deposit = byId('deposit');
    this.arrow = byId('grav-arrow');
    this.gravLabel = byId('grav-label');
    this.slotsRoot = byId('slots');
    this.toastsRoot = byId('toasts');
    this.titleScreen = byId('screen-title');
    this.endScreen = byId('screen-end');
    this.endKicker = byId('end-kicker');
    this.endTitle = byId('end-title');
    this.endCause = byId('end-cause');
    this.endStats = byId('end-stats');

    this.slots = [];
    if (this.slotsRoot) {
      this.slotsRoot.setAttribute('role', 'list');
      this.slots = SLOT_DEFS.map((def, i) => {
        const slot = buildSlot(def, i + 1);
        this.slotsRoot.appendChild(slot.node);
        return slot;
      });
    }

    this.last = Object.create(null);
    this.timers = new Set();
  }

  /** A short centred message. Repeated calls stack, at most three deep. */
  toast(text) {
    if (!text || !this.toastsRoot) return;
    const node = document.createElement('div');
    node.className = 'toast';
    node.textContent = text;
    this.toastsRoot.appendChild(node);
    while (this.toastsRoot.children.length > MAX_TOASTS) {
      this.toastsRoot.removeChild(this.toastsRoot.firstChild);
    }
    const fade = window.setTimeout(() => {
      node.classList.add('out');
      const drop = window.setTimeout(() => {
        this.timers.delete(drop);
        if (node.parentNode) node.remove();
      }, TOAST_FADE);
      this.timers.add(drop);
    }, TOAST_HOLD);
    this.timers.add(fade);
  }

  clearToasts() {
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers.clear();
    if (this.toastsRoot) this.toastsRoot.textContent = '';
  }

  setText(node, value, key) {
    if (!node) return;
    if (this.last[key] === value) return;
    node.textContent = value;
    this.last[key] = value;
  }

  sync(state) {
    this.setText(this.lumen, state.charge + '/' + state.goal, 'lumen');
    this.setText(this.timer, formatTime(state.elapsed), 'time');
    this.setText(this.seeds, String(state.inv.seed), 'seeds');

    const carried = state.inv.lumen | 0;
    const carryText = carried > 0 ? String(carried) : '\u2014';
    if (this.last.carry !== carryText) {
      if (this.carry) {
        this.carry.textContent = carryText;
        this.carry.classList.toggle('empty', carried === 0);
      }
      this.last.carry = carryText;
    }

    if (this.last.gravity !== state.gravity) {
      if (this.arrow) this.arrow.textContent = state.gravity > 0 ? '\u2193' : '\u2191';
      if (this.gravLabel) this.gravLabel.textContent = state.gravity > 0 ? 'Gravity down' : 'Gravity up';
      document.body.classList.toggle('flipped', state.gravity < 0);
      this.last.gravity = state.gravity;
    }

    const warnOn = state.warn > 0 && state.mode === 'play';
    if (this.last.warn !== warnOn) {
      if (this.warn) this.warn.classList.toggle('on', warnOn);
      this.last.warn = warnOn;
    }
    if (warnOn && this.warn) {
      const warnText = state.warn > 1 ? 'Edge giving way \u00d7' + state.warn : 'Edge giving way';
      this.setText(this.warn, warnText, 'warnText');
    }

    const depositOn = state.mode === 'play' && state.nearAnchor === true && state.inv.lumen > 0;
    if (this.last.deposit !== depositOn) {
      if (this.deposit) this.deposit.classList.toggle('on', depositOn);
      this.last.deposit = depositOn;
    }

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const count = state.inv[slot.def.key] | 0;
      const text = String(count);
      if (slot.count.textContent !== text) slot.count.textContent = text;
      const selected = state.slot === i + 1;
      if (this.last['slot' + i] !== selected) {
        slot.node.classList.toggle('selected', selected);
        if (selected) slot.node.setAttribute('aria-current', 'true');
        else slot.node.removeAttribute('aria-current');
        this.last['slot' + i] = selected;
      }
      slot.node.classList.toggle('empty', count === 0);
    }

    if (this.slotsRoot) {
      const playing = state.mode !== 'title';
      if (this.last.playing !== playing) {
        this.slotsRoot.style.display = playing ? 'flex' : 'none';
        this.last.playing = playing;
      }
    }
    if (this.last.mode !== state.mode) {
      if (this.titleScreen) this.titleScreen.hidden = state.mode !== 'title';
      if (this.endScreen) this.endScreen.hidden = state.mode !== 'win' && state.mode !== 'fall';
      document.body.dataset.mode = state.mode;
      this.last.mode = state.mode;
    }
  }

  showEnd(mode, info) {
    const win = mode === 'win';
    if (this.endKicker) this.endKicker.textContent = win ? 'Beacon lit' : 'Run over';
    if (this.endTitle) {
      this.endTitle.textContent = win ? 'The beacon answers' : 'The brine keeps you';
      this.endTitle.className = win ? 'win' : 'fall';
    }
    if (this.endCause) {
      const cause = win
        ? 'Eight lumen carried home. The anchored island holds, and the fog below goes quiet.'
        : info.cause.replace(/\.+$/, '') +
          '. The run ends here; the wreck of your bridge keeps drifting.';
      this.endCause.textContent = cause;
    }
    if (this.endStats) {
      this.endStats.textContent = '';
      this.endStats.append(
        statRow('Time', formatTime(info.elapsed)),
        statRow('Lumen', info.charge + '/' + info.goal),
        statRow('Blocks placed', String(info.placed)),
        statRow('Blocks mined', String(info.mined)),
      );
    }
  }
}
