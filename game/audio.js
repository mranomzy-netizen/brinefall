// Brinefall — zero-asset WebAudio cues. No files, no network, no sound in
// headless runs or ?shot staging: without a user gesture there is no context,
// and mute() keeps even an unlocked context silent.

const TONES = {
  mine: [{ f: 210, to: 80, d: 0.1, type: 'square', g: 0.05 }],
  place: [{ f: 320, to: 190, d: 0.08, type: 'triangle', g: 0.04 }],
  plant: [{ f: 380, to: 520, d: 0.13, type: 'triangle', g: 0.045 }],
  grow: [
    { f: 420, to: 560, d: 0.12, type: 'sine', g: 0.04 },
    { f: 620, to: 780, d: 0.14, at: 0.09, type: 'sine', g: 0.035 },
  ],
  flip: [
    { f: 260, to: 720, d: 0.2, type: 'sawtooth', g: 0.035 },
    { f: 720, to: 360, d: 0.16, at: 0.12, type: 'sine', g: 0.03 },
  ],
  crumble: [{ f: 120, to: 58, d: 0.16, type: 'sawtooth', g: 0.028 }],
  deliver: [
    { f: 520, to: 780, d: 0.11, type: 'sine', g: 0.045 },
    { f: 780, to: 1040, d: 0.13, at: 0.08, type: 'sine', g: 0.04 },
  ],
  win: [
    { f: 440, to: 440, d: 0.24, type: 'sine', g: 0.04 },
    { f: 554, to: 554, d: 0.24, at: 0.12, type: 'sine', g: 0.04 },
    { f: 659, to: 659, d: 0.34, at: 0.24, type: 'sine', g: 0.045 },
  ],
  loss: [
    { f: 300, to: 190, d: 0.26, type: 'triangle', g: 0.04 },
    { f: 190, to: 90, d: 0.34, at: 0.16, type: 'triangle', g: 0.035 },
  ],
};

/** Throttle repeated cues so a hundred crumbling rims cannot stack a chord. */
const MIN_GAP = { crumble: 0.22, mine: 0.06, grow: 0.12, plant: 0.06 };

export class Sfx {
  constructor() {
    this.muted = false;
    this.ctx = null;
    this.master = null;
    this.last = new Map();
  }

  mute() {
    this.muted = true;
    if (this.master) this.master.gain.value = 0;
  }

  /** Call from a real key/pointer gesture; browsers refuse to start audio otherwise. */
  unlock() {
    if (this.muted) return;
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio) return;
    if (!this.ctx) {
      try {
        this.ctx = new Audio();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.9;
        this.master.connect(this.ctx.destination);
      } catch {
        this.ctx = null;
        this.master = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      const resuming = this.ctx.resume();
      if (resuming && typeof resuming.catch === 'function') resuming.catch(() => {});
    }
  }

  play(kind) {
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== 'running') return;
    const notes = TONES[kind];
    if (!notes) return;
    const now = this.ctx.currentTime;
    const gap = MIN_GAP[kind] ?? 0.04;
    if (now - (this.last.get(kind) ?? -1) < gap) return;
    this.last.set(kind, now);

    for (const note of notes) {
      const at = now + (note.at ?? 0);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = note.type || 'sine';
      osc.frequency.setValueAtTime(note.f, at);
      if (note.to && note.to !== note.f) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, note.to), at + note.d);
      }
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(note.g ?? 0.04, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + note.d);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(at);
      osc.stop(at + note.d + 0.02);
    }
  }
}
