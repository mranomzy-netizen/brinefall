// Brinefall — the 2D canvas renderer. Reads the world and the run state; never
// mutates them. Every visual effect is derived from the fixed step and hash2,
// so a staged frame is identical on the same seed and build.

import { T, WORLD_W, WORLD_H, BRINE_TOP, CRUMBLE_TIME, hash2 } from './world.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const TAU = Math.PI * 2;

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scale = 30;
    this.camX = 0;
    this.camY = 60;
    this.camW = 42;
    this.camH = 24;
    this.dpr = 1;
    this.cssW = 0;
    this.cssH = 0;
    this.pulse = 0;
    this.particles = [];
    this.motes = [];
    this.distant = [];
    this.mist = [];

    for (let i = 0; i < 120; i++) {
      this.motes.push({
        x: hash2(i, 1, 7) * WORLD_W,
        y: hash2(i, 2, 7) * WORLD_H,
        r: 0.35 + hash2(i, 3, 7) * 1.6,
        a: 0.06 + hash2(i, 4, 7) * 0.3,
        drift: 0.2 + hash2(i, 5, 7) * 0.9,
        phase: hash2(i, 6, 7) * TAU,
      });
    }
    for (let i = 0; i < 16; i++) {
      this.distant.push({
        x: hash2(i, 11, 21) * 120 - 12,
        top: hash2(i, 12, 21) * 70,
        w: 1.4 + hash2(i, 13, 21) * 3.4,
        h: 12 + hash2(i, 14, 21) * 54,
        layer: i % 2 === 0 ? 0.28 : 0.5,
        alpha: 0.035 + hash2(i, 15, 21) * 0.05,
      });
    }
    for (let i = 0; i < 7; i++) {
      this.mist.push({
        x: hash2(i, 31, 5) * WORLD_W,
        y: 20 + hash2(i, 32, 5) * 95,
        w: 16 + hash2(i, 33, 5) * 30,
        h: 2 + hash2(i, 34, 5) * 4,
        a: 0.025 + hash2(i, 35, 5) * 0.04,
        speed: 0.2 + hash2(i, 36, 5) * 0.4,
        phase: hash2(i, 37, 5) * TAU,
      });
    }

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(240, window.innerHeight);
    this.dpr = dpr;
    this.cssW = w;
    this.cssH = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.scale = clamp(h / 24, 20, 42);
    this.camW = w / this.scale;
    this.camH = h / this.scale;

    const ctx = this.ctx;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#04141c');
    sky.addColorStop(0.35, '#071f28');
    sky.addColorStop(0.62, '#0a2a31');
    sky.addColorStop(0.82, '#082129');
    sky.addColorStop(1, '#03121a');
    this.sky = sky;

    const vignette = ctx.createRadialGradient(w / 2, h * 0.46, Math.min(w, h) * 0.3, w / 2, h * 0.55, Math.max(w, h) * 0.8);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(0.7, 'rgba(0,0,0,0.18)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.62)');
    this.vignette = vignette;
  }

  cellAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left) / this.scale + this.camX;
    const y = (clientY - rect.top) / this.scale + this.camY;
    return { x: Math.floor(x), y: Math.floor(y) };
  }

  snapTo(px, py) {
    this.camX = this.camTargetX(px);
    this.camY = this.camTargetY(py);
  }

  camTargetX(px) {
    if (this.camW >= WORLD_W) return (WORLD_W - this.camW) / 2;
    return clamp(px - this.camW / 2, 0, WORLD_W - this.camW);
  }

  camTargetY(py) {
    if (this.camH >= WORLD_H) return (WORLD_H - this.camH) / 2;
    return clamp(py - this.camH * 0.56, 0, WORLD_H - this.camH);
  }

  follow(px, py, dt, snap = false) {
    const tx = this.camTargetX(px);
    const ty = this.camTargetY(py);
    if (snap) {
      this.camX = tx;
      this.camY = ty;
      return;
    }
    const k = Math.min(1, dt * 7);
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;
  }

  /** Convert a world point to CSS pixels (used by the screen-space effects). */
  screenX(x) {
    return (x - this.camX) * this.scale;
  }

  screenY(y) {
    return (y - this.camY) * this.scale;
  }

  spawnBurst(x, y, type, count = 8) {
    const palette = {
      [T.SHALE]: ['#3c545c', '#27404a', '#6d858a'],
      [T.SALT]: ['#2f8f6e', '#86f0b4', '#1d4a3c'],
      [T.GROWN]: ['#7fc4ae', '#4f7f74', '#b9f0d8'],
      [T.LUMEN]: ['#ffd98a', '#ffbe55', '#c9842f'],
      [T.SEED]: ['#b6e86f', '#86f0b4', '#4c7d3a'],
      [T.CORE]: ['#f4e8c6', '#d9c9a2', '#a8966f'],
    };
    const colors = palette[type] || palette[T.SHALE];
    for (let i = 0; i < count; i++) {
      const a = hash2(x * 31 + i, y * 17, 5) * TAU;
      const speed = 1.2 + hash2(x * 7 + i, y * 13, 9) * 3.6;
      this.particles.push({
        x: x + (hash2(i, x, 3) - 0.5) * 0.6,
        y: y + (hash2(i, y, 3) - 0.5) * 0.6,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 1,
        life: 0.45 + hash2(i, x + y, 11) * 0.8,
        max: 1.25,
        size: 0.08 + hash2(i, x, y) * 0.16,
        color: colors[i % colors.length],
      });
    }
  }

  spawnDust(x, y, count = 4) {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: x + (hash2(i, x, 41) - 0.5) * 0.8,
        y: y + (hash2(i, y, 42) - 0.5) * 0.5,
        vx: (hash2(i, x, 43) - 0.5) * 1.6,
        vy: -0.4 - hash2(i, y, 44) * 1.2,
        life: 0.35 + hash2(i, x, 45) * 0.35,
        max: 0.7,
        size: 0.06 + hash2(i, x, 46) * 0.08,
        color: '#8ba9a8',
      });
    }
  }

  updateParticles(dt, gravity) {
    const list = this.particles;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) {
        list.splice(i, 1);
        continue;
      }
      p.vy += gravity * 26 * dt;
      p.vx *= 1 - 1.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.y < -4 || p.y > WORLD_H + 4 || p.x < -4 || p.x > WORLD_W + 4) list.splice(i, 1);
    }
    this.pulse = Math.max(0, this.pulse - dt * 2.4);
  }

  draw(world, player, state, target) {
    const ctx = this.ctx;
    const s = this.scale;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    ctx.fillStyle = this.sky;
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    this.drawSkyDetail(state);
    this.drawDistant(state);

    ctx.save();
    ctx.translate(-this.camX * s, -this.camY * s);
    this.drawMist(state, s);
    this.drawBrine(state, s);
    this.drawMotes(state, s, false);
    this.drawBlocks(world, state, s);
    this.drawBeacon(world, state, s);
    this.drawMotes(state, s, true);
    this.drawParticles(s);
    // The title shows the world, not a run: the body waits off-screen until play.
    if (state.mode !== 'title') this.drawPlayer(player, state, s);
    if (target) this.drawTarget(target, s);
    this.drawBrineVeil(state, s);
    ctx.restore();

    this.drawGravityVeil(state);
    this.drawPulse(state, player);
    ctx.fillStyle = this.vignette;
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    this.drawEdgeFog(state);
  }

  drawSkyDetail(state) {
    const ctx = this.ctx;
    const t = state.tick * 0.004;
    const w = this.cssW;
    const h = this.cssH;
    for (let i = 0; i < 4; i++) {
      const x = ((hash2(i, 1, 61) * w + t * (18 + i * 9)) % (w + 260)) - 130;
      const width = w * (0.08 + hash2(i, 2, 61) * 0.1);
      const beam = ctx.createLinearGradient(x, 0, x + width, h);
      beam.addColorStop(0, 'rgba(122, 220, 214, 0.05)');
      beam.addColorStop(0.5, 'rgba(94, 186, 186, 0.022)');
      beam.addColorStop(1, 'rgba(60, 120, 128, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(x, -20);
      ctx.lineTo(x + width, -20);
      ctx.lineTo(x + width * 2.1, h);
      ctx.lineTo(x + width * 1.1, h);
      ctx.closePath();
      ctx.fill();
    }
    // Faint stars caught above the fog.
    for (let i = 0; i < 26; i++) {
      const sx = hash2(i, 3, 71) * w;
      const sy = hash2(i, 4, 71) * h * 0.5;
      const a = 0.12 + hash2(i, 5, 71) * 0.3;
      ctx.globalAlpha = a * (0.6 + Math.sin(state.tick * 0.03 + i) * 0.4);
      ctx.fillStyle = '#c8efec';
      const size = 0.6 + hash2(i, 6, 71) * 1.4;
      ctx.fillRect(sx, sy, size, size);
    }
    ctx.globalAlpha = 1;
  }

  drawDistant(state) {
    const ctx = this.ctx;
    const s = this.scale;
    for (const d of this.distant) {
      const px = (d.x - this.camX * d.layer + 20) * s;
      const py = (d.top - this.camY * d.layer + 22) * s;
      const w = d.w * s;
      const h = d.h * s;
      if (px + w < -40 || px - w > this.cssW + 40) continue;
      if (py > this.cssH + 60) continue;
      ctx.fillStyle = 'rgba(88, 150, 156,' + d.alpha.toFixed(3) + ')';
      roundRectPath(ctx, px, py, w, h, Math.min(w, h) * 0.3);
      ctx.fill();
    }
  }

  drawMist(state, s) {
    const ctx = this.ctx;
    const t = state.tick * 0.016;
    for (const m of this.mist) {
      const x = (m.x + Math.sin(t * m.speed + m.phase) * 6) * s;
      const y = (m.y + Math.cos(t * m.speed * 0.6 + m.phase) * 1.5) * s;
      if (x < this.camX * s - 400 || x > (this.camX + this.camW) * s + 400) continue;
      const grad = ctx.createLinearGradient(x - m.w * s, 0, x + m.w * s, 0);
      grad.addColorStop(0, 'rgba(122, 186, 184, 0)');
      grad.addColorStop(0.5, 'rgba(122, 186, 184,' + m.a.toFixed(3) + ')');
      grad.addColorStop(1, 'rgba(122, 186, 184, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x - m.w * s, y, m.w * 2 * s, m.h * s);
    }
  }

  brinePath(state, s) {
    const ctx = this.ctx;
    const top = BRINE_TOP * s;
    const bottom = (WORLD_H + 6) * s;
    const left = (this.camX - 3) * s;
    const right = (this.camX + this.camW + 3) * s;
    const t = state.tick * 0.016;
    ctx.beginPath();
    ctx.moveTo(left, top + this.waveAt(left / s, t) * s);
    for (let x = left; x <= right; x += 5) {
      ctx.lineTo(x, top + this.waveAt(x / s, t) * s);
    }
    ctx.lineTo(right, bottom);
    ctx.lineTo(left, bottom);
    ctx.closePath();
  }

  waveAt(x, t) {
    return (
      Math.sin(x * 0.52 + t * 0.85) * 0.32 +
      Math.sin(x * 0.18 - t * 0.46) * 0.55 +
      Math.sin(x * 1.3 + t * 1.2) * 0.1
    );
  }

  drawBrine(state, s) {
    const ctx = this.ctx;
    const top = BRINE_TOP * s;
    const left = (this.camX - 3) * s;
    const right = (this.camX + this.camW + 3) * s;
    const t = state.tick * 0.016;

    this.brinePath(state, s);
    const grad = ctx.createLinearGradient(0, top, 0, top + 300);
    grad.addColorStop(0, 'rgba(47, 154, 158, 0.72)');
    grad.addColorStop(0.3, 'rgba(19, 88, 98, 0.8)');
    grad.addColorStop(1, 'rgba(3, 22, 30, 0.97)');
    ctx.fillStyle = grad;
    ctx.fill();

    // Caustic streaks just under the surface.
    ctx.strokeStyle = 'rgba(146, 240, 226, 0.16)';
    ctx.lineWidth = Math.max(1, s * 0.04);
    for (let i = 0; i < 26; i++) {
      const x = left + ((hash2(i, 2, 91) * (right - left) + t * s * (3 + (i % 4))) % (right - left));
      const y = top + s * (0.6 + hash2(i, 3, 91) * 9);
      const len = s * (0.7 + hash2(i, 4, 91) * 2.2);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y + Math.sin(t + i) * 1.2);
      ctx.stroke();
    }

    // The surface line and its glow.
    ctx.strokeStyle = 'rgba(173, 255, 240, 0.5)';
    ctx.lineWidth = Math.max(1.4, s * 0.06);
    ctx.beginPath();
    for (let x = left; x <= right; x += 5) {
      const y = top + this.waveAt(x / s, t) * s;
      if (x === left) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(120, 230, 220, 0.12)';
    ctx.lineWidth = Math.max(3, s * 0.3);
    ctx.stroke();
  }

  /** A wash over everything at or below the surface, so submerged things read as under water. */
  drawBrineVeil(state, s) {
    const ctx = this.ctx;
    this.brinePath(state, s);
    ctx.fillStyle = 'rgba(8, 42, 50, 0.3)';
    ctx.fill();
  }

  drawMotes(state, s, front) {
    const ctx = this.ctx;
    const t = state.tick * 0.016;
    ctx.save();
    for (const m of this.motes) {
      if ((m.a > 0.18) !== front) continue;
      const y = m.y + Math.sin(t * m.drift + m.phase) * 2.4;
      const x = m.x + Math.cos(t * m.drift * 0.6 + m.phase) * 1.8;
      const px = x * s;
      const py = y * s;
      if (px < this.camX * s - 40 || px > (this.camX + this.camW) * s + 40) continue;
      if (py < this.camY * s - 40 || py > (this.camY + this.camH) * s + 40) continue;
      ctx.globalAlpha = m.a * (0.7 + Math.sin(t * 0.7 + m.phase) * 0.3);
      ctx.fillStyle = m.a > 0.22 ? '#d6fff4' : '#a8d6cf';
      ctx.beginPath();
      ctx.arc(px, py, Math.max(0.7, m.r * (s / 34)), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  drawBlocks(world, state, s) {
    const ctx = this.ctx;
    const x0 = Math.max(0, Math.floor(this.camX) - 1);
    const x1 = Math.min(WORLD_W - 1, Math.ceil(this.camX + this.camW) + 1);
    const y0 = Math.max(0, Math.floor(this.camY) - 1);
    const y1 = Math.min(WORLD_H - 1, Math.ceil(this.camY + this.camH) + 1);
    const t = state.tick * 0.016;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const type = world.get(x, y);
        if (type === T.AIR || type === T.BRINE) continue;
        const warning = world.crumble.get(y * WORLD_W + x);
        const urgency = warning === undefined ? 0 : clamp(1 - warning / CRUMBLE_TIME, 0, 1);
        const shake =
          warning === undefined
            ? 0
            : Math.sin(state.tick * 0.9 + hash2(x, y, 2) * 9) * (1.2 + urgency * 2.2) * (s / 34);
        const px = x * s + shake;
        const py = y * s + shake * 0.35;
        const h = hash2(x, y, 3);
        const open = {
          up: !world.solid(x, y - 1),
          down: !world.solid(x, y + 1),
          left: !world.solid(x - 1, y),
          right: !world.solid(x + 1, y),
        };

        if (type === T.SHALE) this.drawShale(px, py, s, h, open, x, y);
        else if (type === T.SALT) this.drawSalt(px, py, s, h, open, x, y, t);
        else if (type === T.GROWN) this.drawGrown(px, py, s, h, open, x, y);
        else if (type === T.CORE) this.drawCore(px, py, s, t);
        else if (type === T.LUMEN) this.drawLumen(px, py, s, h, t);
        else if (type === T.SEED) this.drawSeed(world, x, y, px, py, s, t);

        if (warning !== undefined) this.drawStress(px, py, s, warning, t);
      }
    }

    if (state.mineKey >= 0 && state.mineProgress > 0) {
      const mx = (state.mineKey % WORLD_W) * s;
      const my = ((state.mineKey / WORLD_W) | 0) * s;
      this.drawCracks(mx, my, s, state.mineProgress, state.mineHardness);
    }
  }

  drawShale(px, py, s, h, open, x, y) {
    const ctx = this.ctx;
    ctx.fillStyle = '#1e3038';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    ctx.fillStyle = 'rgba(150, 196, 200,' + (0.015 + h * 0.05).toFixed(3) + ')';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    // Strata and grit.
    ctx.fillStyle = 'rgba(158, 202, 204, 0.08)';
    ctx.fillRect(px + s * (0.1 + h * 0.2), py + s * 0.33, s * (0.5 + h * 0.3), 1.3);
    ctx.fillRect(px, py + s * 0.66, s * (0.3 + h * 0.4), 1);
    ctx.fillStyle = 'rgba(9, 22, 27, 0.25)';
    ctx.fillRect(px + s * (0.3 + h * 0.4), py + s * 0.52, s * 0.16, s * 0.13);
    ctx.fillRect(px + s * 0.12, py + s * (0.72 + h * 0.1), s * 0.1, s * 0.08);
    if (open.up) {
      ctx.fillStyle = 'rgba(186, 224, 222, 0.2)';
      ctx.fillRect(px, py, s + 0.6, Math.max(1.4, s * 0.06));
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fillRect(px, py, s * 0.5, 1);
    }
    if (open.down) {
      ctx.fillStyle = 'rgba(2, 10, 14, 0.34)';
      ctx.fillRect(px, py + s - Math.max(1.6, s * 0.08), s + 0.6, Math.max(1.6, s * 0.08));
    }
    if (open.left) {
      ctx.fillStyle = 'rgba(170, 210, 210, 0.07)';
      ctx.fillRect(px, py, Math.max(1, s * 0.05), s);
    }
    if (open.right) {
      ctx.fillStyle = 'rgba(2, 10, 14, 0.22)';
      ctx.fillRect(px + s - Math.max(1, s * 0.05), py, Math.max(1, s * 0.05), s);
    }
  }

  drawSalt(px, py, s, h, open, x, y, t) {
    const ctx = this.ctx;
    ctx.fillStyle = '#12251f';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    ctx.fillStyle = 'rgba(58, 122, 96,' + (0.22 + h * 0.12).toFixed(3) + ')';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);

    const band = Math.max(2.2, s * 0.15);
    const glow = 0.34 + h * 0.18 + Math.sin(t * 1.4 + h * 6) * 0.05;
    ctx.fillStyle = 'rgba(101, 226, 166,' + glow.toFixed(3) + ')';
    if (open.up) ctx.fillRect(px, py, s + 0.6, band);
    if (open.down) ctx.fillRect(px, py + s - band, s + 0.6, band);
    if (open.left) ctx.fillRect(px, py, band, s + 0.6);
    if (open.right) ctx.fillRect(px + s - band, py, band, s + 0.6);

    ctx.fillStyle = 'rgba(196, 255, 220, 0.55)';
    if (open.up) ctx.fillRect(px, py, s + 0.6, 1.4);
    if (open.down) ctx.fillRect(px, py + s - 1.4, s + 0.6, 1.4);
    if (open.left) ctx.fillRect(px, py, 1.4, s + 0.6);
    if (open.right) ctx.fillRect(px + s - 1.4, py, 1.4, s + 0.6);

    // Spores in the moss.
    for (let i = 0; i < 3; i++) {
      const dx = px + s * (0.16 + hash2(x * 3 + i, y, 4) * 0.68);
      const dy = py + s * (0.18 + hash2(x, y * 3 + i, 4) * 0.64);
      ctx.fillStyle = i === 0 ? 'rgba(182, 255, 210, 0.8)' : 'rgba(134, 240, 180, 0.5)';
      const dot = Math.max(1.2, s * 0.06);
      ctx.fillRect(dx, dy, dot, dot);
    }
    // A few blades off an exposed face.
    if (open.up && h > 0.45) {
      ctx.strokeStyle = 'rgba(140, 244, 184, 0.65)';
      ctx.lineWidth = Math.max(1, s * 0.035);
      ctx.beginPath();
      for (let i = 0; i < 2; i++) {
        const bx = px + s * (0.24 + hash2(x + i, y, 5) * 0.5);
        ctx.moveTo(bx, py + 1);
        ctx.lineTo(bx + (i === 0 ? -1 : 1) * s * 0.06, py - s * (0.1 + hash2(x, y + i, 6) * 0.12));
      }
      ctx.stroke();
    }
  }

  drawGrown(px, py, s, h, open, x, y) {
    const ctx = this.ctx;
    ctx.fillStyle = '#3e7c6d';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    ctx.fillStyle = 'rgba(188, 255, 226,' + (0.06 + h * 0.06).toFixed(3) + ')';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    // Faceted seams.
    ctx.strokeStyle = 'rgba(206, 255, 232, 0.22)';
    ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.beginPath();
    ctx.moveTo(px + s * 0.3, py + s * 0.1);
    ctx.lineTo(px + s * 0.46, py + s * 0.5);
    ctx.lineTo(px + s * 0.34, py + s * 0.9);
    ctx.moveTo(px + s * 0.46, py + s * 0.5);
    ctx.lineTo(px + s * 0.78, py + s * 0.36);
    ctx.stroke();
    ctx.fillStyle = 'rgba(222, 255, 238, 0.18)';
    ctx.fillRect(px + s * 0.58, py + s * 0.6, s * 0.14, s * 0.12);
    ctx.fillRect(px + s * 0.16, py + s * 0.7, s * 0.1, s * 0.09);
    if (open.up) {
      ctx.fillStyle = 'rgba(198, 255, 232, 0.34)';
      ctx.fillRect(px, py, s + 0.6, Math.max(1.4, s * 0.06));
    }
    if (open.down) {
      ctx.fillStyle = 'rgba(6, 34, 29, 0.4)';
      ctx.fillRect(px, py + s - Math.max(1.6, s * 0.08), s + 0.6, Math.max(1.6, s * 0.08));
    }
    if (open.left) {
      ctx.fillStyle = 'rgba(6, 34, 29, 0.25)';
      ctx.fillRect(px, py, Math.max(1, s * 0.05), s);
    }
    if (open.right) {
      ctx.fillStyle = 'rgba(198, 255, 232, 0.2)';
      ctx.fillRect(px + s - Math.max(1, s * 0.05), py, Math.max(1, s * 0.05), s);
    }
  }

  drawCore(px, py, s, t) {
    const ctx = this.ctx;
    ctx.fillStyle = '#bfae86';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    ctx.fillStyle = 'rgba(255, 248, 218, 0.3)';
    ctx.fillRect(px, py, s + 0.6, s * 0.26);
    ctx.fillStyle = 'rgba(56, 46, 30, 0.32)';
    ctx.fillRect(px, py + s * 0.86, s + 0.6, s * 0.14);
    const pulse = 0.55 + Math.sin(t * 1.6) * 0.2;
    ctx.strokeStyle = 'rgba(255, 238, 190,' + pulse.toFixed(2) + ')';
    ctx.lineWidth = Math.max(1.5, s * 0.06);
    ctx.beginPath();
    ctx.arc(px + s / 2, py + s / 2, s * 0.27, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 236, 182, 0.95)';
    ctx.beginPath();
    ctx.moveTo(px + s / 2, py + s * 0.32);
    ctx.lineTo(px + s * 0.68, py + s / 2);
    ctx.lineTo(px + s / 2, py + s * 0.68);
    ctx.lineTo(px + s * 0.32, py + s / 2);
    ctx.closePath();
    ctx.fill();
  }

  drawLumen(px, py, s, h, t) {
    const ctx = this.ctx;
    const pulse = 0.62 + Math.sin(t * 2.1 + h * 8) * 0.2;
    const cx = px + s / 2;
    const cy = py + s / 2;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 1.8);
    glow.addColorStop(0, 'rgba(255, 206, 120,' + (0.42 * pulse).toFixed(3) + ')');
    glow.addColorStop(0.4, 'rgba(255, 168, 62,' + (0.15 * pulse).toFixed(3) + ')');
    glow.addColorStop(1, 'rgba(255, 150, 40, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - s * 1.8, cy - s * 1.8, s * 3.6, s * 3.6);

    ctx.fillStyle = '#332a1a';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    ctx.fillStyle = 'rgba(78, 58, 30, 0.55)';
    ctx.fillRect(px + s * 0.12, py + s * 0.12, s * 0.76, s * 0.76);

    const facets = [
      [cx, py + s * 0.14],
      [px + s * 0.85, cy - s * 0.02],
      [cx, py + s * 0.86],
      [px + s * 0.15, cy + s * 0.04],
    ];
    ctx.fillStyle = 'rgba(255, 197, 94, 0.95)';
    ctx.beginPath();
    ctx.moveTo(facets[0][0], facets[0][1]);
    ctx.lineTo(facets[1][0], facets[1][1]);
    ctx.lineTo(facets[2][0], facets[2][1]);
    ctx.lineTo(facets[3][0], facets[3][1]);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 239, 184, 0.85)';
    ctx.beginPath();
    ctx.moveTo(cx, py + s * 0.3);
    ctx.lineTo(px + s * 0.66, cy);
    ctx.lineTo(cx, py + s * 0.62);
    ctx.lineTo(px + s * 0.34, cy);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 236, 0.95)';
    ctx.fillRect(cx - s * 0.06, cy - s * 0.06, s * 0.12, s * 0.12);
  }

  drawSeed(world, x, y, px, py, s, t) {
    const ctx = this.ctx;
    const p = world.growProgress(x, y);
    // Which face does this sprout hold on by?
    let dirX = 0;
    let dirY = 0;
    if (world.get(x, y + 1) === T.SALT) dirY = 1;
    else if (world.get(x, y - 1) === T.SALT) dirY = -1;
    else if (world.get(x - 1, y) === T.SALT) dirX = -1;
    else if (world.get(x + 1, y) === T.SALT) dirX = 1;
    else dirY = 1;

    const cx = px + s / 2;
    const cy = py + s / 2;
    const rootX = cx + dirX * s * 0.5;
    const rootY = cy + dirY * s * 0.5;
    const tipX = cx - dirX * s * (0.06 + p * 0.18);
    const tipY = cy - dirY * s * (0.06 + p * 0.24);
    const sway = Math.sin(t * 2.6 + hash2(x, y, 8) * 6) * s * 0.05;

    ctx.fillStyle = 'rgba(182, 232, 111, 0.12)';
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.44, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = '#b6e86f';
    ctx.lineWidth = Math.max(1.4, s * 0.065);
    ctx.beginPath();
    ctx.moveTo(rootX, rootY);
    ctx.quadraticCurveTo(tipX + sway, (rootY + tipY) / 2, tipX + sway, tipY);
    ctx.stroke();

    const leaf = s * 0.13 * (0.45 + p * 0.75);
    ctx.fillStyle = '#8df3b6';
    ctx.beginPath();
    ctx.ellipse(tipX + sway + leaf * 0.7, tipY + leaf * 0.1, leaf, leaf * 0.45, dirY < 0 ? 0.6 : -0.6, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(tipX + sway - leaf * 0.6, tipY - leaf * 0.2, leaf * 0.8, leaf * 0.4, dirY < 0 ? -0.6 : 0.6, 0, TAU);
    ctx.fill();

    // A bud that swells as maturity approaches.
    ctx.fillStyle = 'rgba(220, 255, 196,' + (0.3 + p * 0.6).toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(tipX + sway, tipY, Math.max(1.2, s * (0.035 + p * 0.06)), 0, TAU);
    ctx.fill();
  }

  drawStress(px, py, s, seconds, t) {
    const ctx = this.ctx;
    const urgency = clamp(1 - seconds / CRUMBLE_TIME, 0, 1);
    const flick = 0.72 + Math.sin(t * 9 + px * 0.2) * 0.28;
    const alpha = (0.28 + urgency * 0.55) * flick;

    ctx.strokeStyle = 'rgba(255, 138, 96,' + alpha.toFixed(3) + ')';
    ctx.lineWidth = Math.max(1.3, s * (0.05 + urgency * 0.04));
    ctx.strokeRect(px + s * 0.08, py + s * 0.08, s * 0.84, s * 0.84);

    ctx.beginPath();
    ctx.moveTo(px + s * 0.24, py + s * 0.1);
    ctx.lineTo(px + s * 0.42, py + s * 0.44);
    ctx.lineTo(px + s * 0.3, py + s * 0.66);
    ctx.lineTo(px + s * 0.52, py + s * 0.92);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 196, 120,' + (0.4 + urgency * 0.55).toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(px + s * 0.79, py + s * 0.21, s * (0.05 + urgency * 0.05), 0, TAU);
    ctx.fill();
  }

  drawCracks(px, py, s, progress, hardness = 0.3) {
    const ctx = this.ctx;
    const level = clamp(progress / Math.max(0.05, hardness), 0, 1);
    ctx.strokeStyle = 'rgba(8, 18, 22,' + (0.35 + level * 0.45).toFixed(3) + ')';
    ctx.lineWidth = Math.max(1, s * 0.06);
    ctx.beginPath();
    ctx.moveTo(px + s * 0.5, py + s * 0.06);
    ctx.lineTo(px + s * (0.42 + level * 0.1), py + s * 0.34);
    ctx.lineTo(px + s * (0.56 - level * 0.1), py + s * 0.58);
    ctx.moveTo(px + s * 0.42, py + s * 0.34);
    ctx.lineTo(px + s * 0.16, py + s * 0.46);
    ctx.moveTo(px + s * 0.56, py + s * 0.58);
    ctx.lineTo(px + s * 0.84, py + s * 0.74);
    if (level > 0.5) {
      ctx.moveTo(px + s * 0.56, py + s * 0.58);
      ctx.lineTo(px + s * 0.44, py + s * 0.96);
    }
    ctx.stroke();
  }

  drawParticles(s) {
    const ctx = this.ctx;
    for (const p of this.particles) {
      const alpha = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = alpha * 0.9;
      ctx.fillStyle = p.color;
      const size = Math.max(1, p.size * s);
      ctx.fillRect(p.x * s - size / 2, p.y * s - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  }

  /** The anchored beacon at the rooted core: a plinth, a beam and eight pips. */
  drawBeacon(world, state, s) {
    const ctx = this.ctx;
    const anchor = world.anchor;
    const cx = anchor.x * s;
    const cy = anchor.y * s;
    if (cx < this.camX * s - s * 5 || cx > (this.camX + this.camW) * s + s * 5) return;
    if (cy < this.camY * s - s * 10 || cy > (this.camY + this.camH) * s + s * 6) return;

    const t = state.tick * 0.016;
    const charge = state.goal > 0 ? clamp(state.charge / state.goal, 0, 1) : 0;
    const pulse = 0.5 + Math.sin(t * 1.7) * 0.2;
    const height = s * (2.2 + charge * 5.2);
    const strength = 0.08 + charge * 0.18;

    const beam = ctx.createLinearGradient(0, cy - height, 0, cy);
    beam.addColorStop(0, 'rgba(255,201,107,0)');
    beam.addColorStop(0.65, 'rgba(255,201,107,' + (strength * 0.7).toFixed(3) + ')');
    beam.addColorStop(1, 'rgba(255,214,140,' + strength.toFixed(3) + ')');
    ctx.fillStyle = beam;
    ctx.fillRect(cx - s * 0.34, cy - height, s * 0.68, height);

    // The eight pips climb the beam as the beacon is fed.
    for (let i = 0; i < state.goal; i++) {
      const py = cy - s * 0.9 - (i / state.goal) * height;
      const lit = i < state.charge;
      ctx.fillStyle = lit ? 'rgba(255, 232, 168, 0.95)' : 'rgba(255, 232, 168, 0.16)';
      const w = s * (lit ? 0.13 : 0.08);
      ctx.fillRect(cx - w / 2, py, w, w * 2.4);
      if (lit) {
        ctx.fillStyle = 'rgba(255, 214, 120, 0.12)';
        ctx.fillRect(cx - w, py - w, w * 2, w * 4);
      }
    }

    ctx.strokeStyle = 'rgba(255,225,160,' + (0.18 + pulse * 0.3 + charge * 0.15).toFixed(3) + ')';
    ctx.lineWidth = Math.max(1, s * 0.05);
    ctx.beginPath();
    ctx.ellipse(cx, cy, s * (0.5 + charge * 0.6 + Math.sin(t * 1.1) * 0.04), s * 0.18, 0, 0, TAU);
    ctx.stroke();

    for (let i = 0; i < 4; i++) {
      const rise = ((t * (0.5 + i * 0.11) + hash2(i, 2, 9)) % 1) * height;
      const spread = (hash2(i, 3, 9) - 0.5) * s * 0.5;
      ctx.globalAlpha = (0.5 - (rise / height) * 0.45) * (0.4 + charge);
      ctx.fillStyle = '#ffe0a0';
      const size = Math.max(1, s * 0.06);
      ctx.fillRect(cx + spread, cy - rise, size, size);
    }
    ctx.globalAlpha = 1;
  }

  drawPlayer(player, state, s) {
    const ctx = this.ctx;
    const w = player.width * s;
    const h = player.height * s;
    const cx = player.x * s;
    const cy = player.y * s;
    const t = state.tick * 0.05;

    // A warm lantern glow travels with the player.
    const lamp = ctx.createRadialGradient(cx, cy + h * 0.1, 0, cx, cy + h * 0.1, s * 1.5);
    lamp.addColorStop(0, 'rgba(255, 206, 130, 0.15)');
    lamp.addColorStop(1, 'rgba(255, 180, 90, 0)');
    ctx.fillStyle = lamp;
    ctx.fillRect(cx - s * 1.5, cy - s * 1.4, s * 3, s * 3);

    // Carried lumen glints at the satchel, so a full-handed run reads at once.
    if (state.inv.lumen > 0) {
      const glint = 0.24 + Math.sin(t * 1.9) * 0.08;
      const shine = ctx.createRadialGradient(cx + w * 0.3, cy + h * 0.08, 0, cx + w * 0.3, cy + h * 0.08, s * 0.9);
      shine.addColorStop(0, 'rgba(255, 206, 120,' + glint.toFixed(3) + ')');
      shine.addColorStop(1, 'rgba(255, 190, 90, 0)');
      ctx.fillStyle = shine;
      ctx.fillRect(cx + w * 0.3 - s * 0.9, cy + h * 0.08 - s * 0.9, s * 1.8, s * 1.8);
    }

    ctx.save();
    ctx.translate(cx, cy);
    if (player.gravity < 0) ctx.scale(1, -1);

    const walk = player.grounded ? Math.sin(player.walkPhase) : 0;
    const bob = player.grounded ? Math.abs(walk) * s * 0.03 : 0;
    const landSquash = player.landT > 0 ? 1 - player.landT * 0.55 : 1;
    const airTilt = player.grounded ? 0 : clamp(player.vx / 14, -0.2, 0.2);
    ctx.rotate(airTilt);

    // Scarf: trails toward the current floor, streaming as the body falls.
    const stream = clamp(Math.abs(player.vy) / 18, 0, 1);
    const flutter = Math.sin(t * 2.1) * 0.12 + 0.1;
    ctx.fillStyle = '#c9543a';
    ctx.beginPath();
    ctx.moveTo(-w * 0.16, -h * 0.18);
    ctx.quadraticCurveTo(-w * 0.62 - stream * w * 0.4, h * (0.18 + flutter), -w * 0.34, h * (0.74 + stream * 0.35));
    ctx.quadraticCurveTo(-w * 0.08, h * 0.48, w * 0.16, -h * 0.14);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 150, 110, 0.35)';
    ctx.beginPath();
    ctx.moveTo(-w * 0.16, -h * 0.16);
    ctx.quadraticCurveTo(-w * 0.5, h * 0.2, -w * 0.32, h * 0.57);
    ctx.quadraticCurveTo(-w * 0.12, h * 0.36, w * 0.1, -h * 0.12);
    ctx.closePath();
    ctx.fill();

    // Boots.
    ctx.fillStyle = '#22363d';
    const foot = s * 0.1;
    roundRectPath(ctx, -w * 0.4, h * 0.28 + bob, w * 0.33, foot, foot * 0.4);
    ctx.fill();
    roundRectPath(ctx, w * 0.07, h * 0.28 - bob, w * 0.33, foot, foot * 0.4);
    ctx.fill();

    // Salt-white coat, squashed on landing.
    ctx.save();
    ctx.scale(1, landSquash);
    ctx.fillStyle = '#d9d4c6';
    roundRectPath(ctx, -w * 0.5, -h * 0.44, w, h * 0.92, Math.min(w, h) * 0.3);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 246, 0.55)';
    roundRectPath(ctx, -w * 0.42, -h * 0.4, w * 0.28, h * 0.62, w * 0.12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 24, 30, 0.4)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, -w * 0.5, -h * 0.44, w, h * 0.92, Math.min(w, h) * 0.3);
    ctx.stroke();
    // Belt and satchel.
    ctx.fillStyle = '#31474e';
    ctx.fillRect(-w * 0.44, h * 0.05, w * 0.88, h * 0.09);
    ctx.fillStyle = '#b8894a';
    ctx.fillRect(w * 0.22, h * 0.02, w * 0.18, h * 0.16);
    ctx.fillStyle = '#ffd889';
    ctx.fillRect(w * 0.26, h * 0.05, w * 0.1, h * 0.08);

    // Helmet and visor.
    ctx.fillStyle = '#eae5d8';
    ctx.beginPath();
    ctx.arc(0, -h * 0.32, w * 0.44, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#0d252b';
    roundRectPath(ctx, -w * 0.34, -h * 0.4, w * 0.68, h * 0.19, h * 0.07);
    ctx.fill();
    ctx.fillStyle = 'rgba(134, 240, 180, 0.9)';
    roundRectPath(ctx, -w * 0.26, -h * 0.37, w * 0.4, h * 0.1, h * 0.04);
    ctx.fill();
    ctx.fillStyle = 'rgba(230, 255, 242, 0.9)';
    ctx.fillRect(-w * 0.2, -h * 0.36, w * 0.1, h * 0.045);

    // The helmet lamp points the way the body faces.
    ctx.fillStyle = 'rgba(255, 226, 154, 0.85)';
    ctx.fillRect(player.face * w * 0.2 - w * 0.07, -h * 0.48, w * 0.14, h * 0.05);
    ctx.restore();
    ctx.restore();

    // A flip ring, still cooling down, sells the turn of the world.
    if (state.flip > 0) {
      const k = state.flip / 0.36;
      ctx.strokeStyle = 'rgba(190, 246, 240,' + (k * 0.5).toFixed(3) + ')';
      ctx.lineWidth = Math.max(1.2, s * 0.05);
      ctx.beginPath();
      ctx.arc(cx, cy, s * (0.7 + (1 - k) * 0.9), 0, TAU);
      ctx.stroke();
    }
  }

  drawTarget(target, s) {
    if (!target) return;
    const ctx = this.ctx;
    const px = target.x * s;
    const py = target.y * s;
    const color =
      target.kind === 'mine'
        ? '255,201,107'
        : target.kind === 'seed'
          ? '134,240,180'
          : target.kind === 'blocked'
            ? '255,138,96'
            : '233,226,212';

    ctx.fillStyle = 'rgba(' + color + ',0.08)';
    ctx.fillRect(px, py, s, s);
    ctx.strokeStyle = 'rgba(' + color + ',0.9)';
    ctx.lineWidth = Math.max(1.2, s * 0.05);
    const arm = s * 0.24;
    const corners = [
      [px, py, 1, 1],
      [px + s, py, -1, 1],
      [px, py + s, 1, -1],
      [px + s, py + s, -1, -1],
    ];
    ctx.beginPath();
    for (const [x, y, dx, dy] of corners) {
      ctx.moveTo(x, y + dy * arm);
      ctx.lineTo(x, y);
      ctx.lineTo(x + dx * arm, y);
    }
    ctx.stroke();

    // A small glyph names what the click will do.
    const cx = px + s / 2;
    const cy = py + s / 2;
    const r = s * 0.11;
    ctx.lineWidth = Math.max(1.2, s * 0.045);
    ctx.beginPath();
    if (target.kind === 'mine') {
      ctx.moveTo(cx - r, cy - r);
      ctx.lineTo(cx + r, cy + r);
      ctx.moveTo(cx + r, cy - r);
      ctx.lineTo(cx - r, cy + r);
    } else if (target.kind === 'seed') {
      ctx.arc(cx, cy + r * 0.35, r * 0.7, 0, TAU);
      ctx.moveTo(cx, cy + r * 0.1);
      ctx.lineTo(cx - r * 0.5, cy - r);
    } else if (target.kind === 'blocked') {
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.moveTo(cx - r * 0.7, cy - r * 0.7);
      ctx.lineTo(cx + r * 0.7, cy + r * 0.7);
    } else {
      ctx.rect(cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6);
    }
    ctx.stroke();
  }

  /**
   * A screen-space veil that only appears while gravity points up: a faint
   * cold wash and slow streaks rising off the lower edge. It makes the inverted
   * state legible even before the HUD arrow is read, and costs one pass.
   */
  drawGravityVeil(state) {
    if (state.gravity >= 0) return;
    const ctx = this.ctx;
    const w = this.cssW;
    const h = this.cssH;
    const t = state.tick * 0.016;

    const wash = ctx.createLinearGradient(0, 0, 0, h);
    wash.addColorStop(0, 'rgba(90, 220, 178, 0.06)');
    wash.addColorStop(0.55, 'rgba(40, 130, 130, 0.02)');
    wash.addColorStop(1, 'rgba(6, 26, 32, 0.08)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(168, 246, 214, 0.5)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 22; i++) {
      const x = hash2(i, 1, 131) * w;
      const speed = 14 + hash2(i, 2, 131) * 26;
      const y = h - ((hash2(i, 3, 131) * h + t * speed) % (h + 40));
      const len = 5 + hash2(i, 4, 131) * 16;
      ctx.globalAlpha = 0.04 + hash2(i, 5, 131) * 0.07;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.sin(t + i) * 1.5, y - len);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawPulse(state, player) {
    if (this.pulse <= 0) return;
    const ctx = this.ctx;
    const a = this.pulse;
    const px = this.screenX(player.x);
    const py = this.screenY(player.y);
    ctx.fillStyle = 'rgba(190,246,240,' + (a * 0.1).toFixed(3) + ')';
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    const radius = (1 - a) * Math.max(this.cssW, this.cssH) * 0.55;
    ctx.strokeStyle = 'rgba(200, 255, 246,' + (a * 0.35).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(190,246,240,' + (a * 0.3).toFixed(3) + ')';
    ctx.strokeRect(9, 9, this.cssW - 18, this.cssH - 18);
  }

  drawEdgeFog(state) {
    const ctx = this.ctx;
    const t = state.tick * 0.005;
    const top = ctx.createLinearGradient(0, 0, 0, this.cssH * 0.16);
    top.addColorStop(0, 'rgba(4, 18, 24, 0.65)');
    top.addColorStop(1, 'rgba(4, 18, 24, 0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, this.cssW, this.cssH * 0.16);

    const bottom = ctx.createLinearGradient(0, this.cssH * 0.84, 0, this.cssH);
    bottom.addColorStop(0, 'rgba(3, 14, 20, 0)');
    bottom.addColorStop(1, 'rgba(3, 14, 20, 0.5)');
    ctx.fillStyle = bottom;
    ctx.fillRect(0, this.cssH * 0.84, this.cssW, this.cssH * 0.16);

    ctx.globalAlpha = 0.22 + Math.sin(t * 1.3) * 0.05;
    ctx.fillStyle = 'rgba(122, 210, 202, 0.25)';
    ctx.fillRect(0, this.cssH * 0.5, this.cssW, 1);
    ctx.globalAlpha = 1;
  }
}
