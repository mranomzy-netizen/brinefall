// Brinefall — zero-asset WebAudio cues. No files, no network, no sound in
// headless runs or ?shot staging: without a user gesture there is no context,
// and mute() keeps even an unlocked context silent.

// Each cue is a list of short oscillator notes: start and end frequency in Hz,
// duration in seconds, an optional delay and a peak gain.
const CUES = {
  mine: [{ f: 240, to: 92, d: 0.09, type: 'square', g: 0.045 }],
  place: [{ f: 300, to: 170, d: 0.09, type: 'triangle', g: 0.045 }],
  plant: [{ f: 340, to: 500, d: 0.12, type: 'triangle', g: 0.045 }],
  grow: [
    { f: 380, to: 520, d: 0.12, type: 'sine', g: 0.04 },
    { f: 560, to: 760, d: 0.16, at: 0.09, type: 'sine', g: 0.035 },
  ],
  flip: [
    { f: 180, to: 700, d: 0.2, type: 'sawtooth', g: 0.03 },
    { f: 760, to: 300, d: 0.18, at: 0.11, type: 'sine', g: 0.03 },
  ],
  jump: [{ f: 260, to: 420, d: 0.08, type: 'triangle', g: 0.022 }],
  step: [{ f: 120, to: 90, d: 0.045, type: 'triangle', g: 0.014 }],
  crumble: [{ f: 96, to: 52, d: 0.18, type: 'sawtooth', g: 0.03 }],
  deliver: [
    { f: 520, to: 790, d: 0.11, type: 'sine', g: 0.045 },
    { f: 790, to: 1050, d: 0.13, at: 0.08, type: 'sine', g: 0.04 },
  ],
  deny: [{ f: 180, to: 120, d: 0.09, type: 'square', g: 0.025 }],
  win: [
    { f: 392, to: 392, d: 0.22, type: 'sine', g: 0.04 },
    { f: 494, to: 494, d: 0.22, at: 0.13, type: 'sine', g: 0.04 },
    { f: 587, to: 587, d: 0.26, at: 0.26, type: 'sine', g: 0.045 },
    { f: 784, to: 784, d: 0.42, at: 0.4, type: 'sine', g: 0.045 },
  ],
  loss: [
    { f: 280, to: 180, d: 0.26, type: 'triangle', g: 0.04 },
    { f: 180, to: 82, d: 0.36, at: 0.16, type: 'triangle', g: 0.035 },
  ],
};

/** Throttle repeated cues so a hundred crumbling rims cannot stack a chord. */
const MIN_GAP = {
  crumble: 0.22,
  mine: 0.065,
  grow: 0.12,
  plant: 0.06,
  place: 0.05,
  deny: 0.35,
  step: 0.22,
  jump: 0.09,
};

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
        this.master.gain.value = 0.85;
        this.master.connect(this.ctx.destination);
      } catch {
        this.ctx = null;
        this.master = null;
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      const resuming = this.ctx.resume();
      if (resuming && typeof resuming.catch === 'function') resuming.catch(() => {});
    }
  }

  play(kind) {
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== 'running') return;
    const notes = CUES[kind];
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
