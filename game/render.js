// Brinefall — the 2D canvas renderer. Reads the world and the run state; never
// mutates them. Every visual effect is derived from the fixed step and hash2,
// so a staged frame is identical on the same seed and build.

import { T, WORLD_W, WORLD_H, BRINE_TOP, CRUMBLE_TIME, hash2 } from './world.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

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
    this.scale = 32;
    this.camX = 0;
    this.camY = 0;
    this.camW = 40;
    this.camH = 22;
    this.dpr = 1;
    this.cssW = 0;
    this.cssH = 0;
    this.pulse = 0;
    this.particles = [];
    this.motes = [];
    for (let i = 0; i < 110; i++) {
      this.motes.push({
        x: hash2(i, 1, 7) * WORLD_W,
        y: hash2(i, 2, 7) * WORLD_H,
        r: 0.35 + hash2(i, 3, 7) * 1.5,
        a: 0.08 + hash2(i, 4, 7) * 0.36,
        drift: 0.2 + hash2(i, 5, 7) * 0.9,
        phase: hash2(i, 6, 7) * Math.PI * 2,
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
    this.scale = clamp(h / 21, 20, 44);
    this.camW = w / this.scale;
    this.camH = h / this.scale;

    const ctx = this.ctx;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#061a21');
    sky.addColorStop(0.45, '#0a2730');
    sky.addColorStop(0.78, '#082029');
    sky.addColorStop(1, '#04141a');
    this.sky = sky;

    const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.max(w, h) * 0.78);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.55)');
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
    return clamp(py - this.camH * 0.55, 0, WORLD_H - this.camH);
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
      const a = hash2(x * 31 + i, y * 17, 5) * Math.PI * 2;
      const speed = 1.2 + hash2(x * 7 + i, y * 13, 9) * 3.4;
      this.particles.push({
        x: x + (hash2(i, x, 3) - 0.5) * 0.6,
        y: y + (hash2(i, y, 3) - 0.5) * 0.6,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 1,
        life: 0.45 + hash2(i, x + y, 11) * 0.7,
        max: 1,
        size: 0.1 + hash2(i, x, y) * 0.18,
        color: colors[i % colors.length],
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
      if (p.y < -4 || p.y > WORLD_H + 4) list.splice(i, 1);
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

    ctx.save();
    ctx.translate(-this.camX * s, -this.camY * s);

    this.drawMotes(state, s);
    this.drawBrine(state, s);
    this.drawBlocks(world, state, s);
    this.drawBeacon(world, state, s);
    this.drawParticles(s);

    this.drawPlayer(player, state, s);
    if (target) this.drawTarget(target, s);
    this.drawBrineVeil(state, s);

    ctx.restore();

    this.drawPulse(state);
    ctx.fillStyle = this.vignette;
    ctx.fillRect(0, 0, this.cssW, this.cssH);
  }

  drawMotes(state, s) {
    const ctx = this.ctx;
    const t = state.tick * 0.016;
    for (const m of this.motes) {
      const y = m.y + Math.sin(t * m.drift + m.phase) * 2.2;
      const x = m.x + Math.cos(t * m.drift * 0.6 + m.phase) * 1.6;
      const px = x * s;
      const py = y * s;
      if (px < this.camX * s - 40 || px > (this.camX + this.camW) * s + 40) continue;
      if (py < this.camY * s - 40 || py > (this.camY + this.camH) * s + 40) continue;
      ctx.globalAlpha = m.a;
      ctx.fillStyle = '#bfe9e2';
      ctx.beginPath();
      ctx.arc(px, py, m.r * (s / 32), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  brinePath(state, s) {
    const ctx = this.ctx;
    const top = BRINE_TOP * s;
    const bottom = (WORLD_H + 4) * s;
    const left = (this.camX - 2) * s;
    const right = (this.camX + this.camW + 2) * s;
    const t = state.tick * 0.016;
    ctx.beginPath();
    ctx.moveTo(left, top + Math.sin(left * 0.01 + t) * 2);
    for (let x = left; x <= right; x += 6) {
      const waveX = x / s;
      const y = top + Math.sin(waveX * 0.55 + t * 0.9) * 2.4 + Math.sin(waveX * 0.19 - t * 0.5) * 3.6;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(right, bottom);
    ctx.lineTo(left, bottom);
    ctx.closePath();
  }

  drawBrine(state, s) {
    const ctx = this.ctx;
    const top = BRINE_TOP * s;
    const left = (this.camX - 2) * s;
    const right = (this.camX + this.camW + 2) * s;
    const t = state.tick * 0.016;

    this.brinePath(state, s);
    const grad = ctx.createLinearGradient(0, top, 0, top + 260);
    grad.addColorStop(0, 'rgba(43,140,147,0.62)');
    grad.addColorStop(0.35, 'rgba(17,74,83,0.72)');
    grad.addColorStop(1, 'rgba(4,26,32,0.95)');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(150,240,232,0.35)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = left; x <= right; x += 6) {
      const waveX = x / s;
      const y = top + Math.sin(waveX * 0.55 + t * 0.9) * 2.4 + Math.sin(waveX * 0.19 - t * 0.5) * 3.6;
      if (x === left) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  /** A wash over everything at or below the surface, so submerged things read as under water. */
  drawBrineVeil(state, s) {
    const ctx = this.ctx;
    this.brinePath(state, s);
    ctx.fillStyle = 'rgba(9, 46, 54, 0.32)';
    ctx.fill();
  }

  /** The rooted anchor: a faint lumen shaft that grows with the charge. */
  drawBeacon(world, state, s) {
    const ctx = this.ctx;
    const anchor = world.anchor;
    const cx = anchor.x * s;
    const cy = anchor.y * s;
    if (cx < this.camX * s - s * 4 || cx > (this.camX + this.camW) * s + s * 4) return;
    if (cy < this.camY * s - s * 8 || cy > (this.camY + this.camH) * s + s * 4) return;

    const t = state.tick * 0.016;
    const charge = state.goal > 0 ? clamp(state.charge / state.goal, 0, 1) : 0;
    const pulse = 0.5 + Math.sin(t * 1.8) * 0.2;
    const height = s * (2.4 + charge * 4);
    const strength = 0.07 + charge * 0.16;

    const beam = ctx.createLinearGradient(0, cy - height, 0, cy);
    beam.addColorStop(0, 'rgba(255,201,107,0)');
    beam.addColorStop(0.7, 'rgba(255,201,107,' + (strength * 0.7).toFixed(3) + ')');
    beam.addColorStop(1, 'rgba(255,214,140,' + strength.toFixed(3) + ')');
    ctx.fillStyle = beam;
    ctx.fillRect(cx - s * 0.32, cy - height, s * 0.64, height);

    ctx.strokeStyle = 'rgba(255,225,160,' + (0.2 + pulse * 0.35 + charge * 0.15).toFixed(3) + ')';
    ctx.lineWidth = Math.max(1, s * 0.05);
    ctx.beginPath();
    ctx.ellipse(cx, cy, s * (0.62 + charge * 0.5 + Math.sin(t * 1.1) * 0.06), s * 0.2, 0, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 4; i++) {
      const rise = ((t * (0.5 + i * 0.11) + hash2(i, 2, 9)) % 1) * height;
      const spread = (hash2(i, 3, 9) - 0.5) * s * 0.5;
      ctx.globalAlpha = (0.5 - rise / height * 0.45) * (0.4 + charge);
      ctx.fillStyle = '#ffe0a0';
      const size = Math.max(1, s * 0.06);
      ctx.fillRect(cx + spread, cy - rise, size, size);
    }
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
        const shake = warning === undefined
          ? 0
          : Math.sin(state.tick * 0.85 + hash2(x, y, 2) * 9) * (1.2 + urgency * 1.8) * (s / 32);
        const px = x * s + shake;
        const py = y * s + shake * 0.35;
        const h = hash2(x, y, 3);

        if (type === T.SHALE) this.drawShale(px, py, s, h);
        else if (type === T.SALT) this.drawSalt(world, x, y, px, py, s, h);
        else if (type === T.GROWN) this.drawGrown(px, py, s, h);
        else if (type === T.CORE) this.drawCore(px, py, s, t);
        else if (type === T.LUMEN) this.drawLumen(px, py, s, h, t);
        else if (type === T.SEED) this.drawSeed(world, x, y, px, py, s, t);

        if (warning !== undefined) this.drawStress(px, py, s, warning);
      }
    }

    if (state.mineKey >= 0 && state.mineProgress > 0) {
      const mx = (state.mineKey % WORLD_W) * s;
      const my = ((state.mineKey / WORLD_W) | 0) * s;
      this.drawCracks(mx, my, s, state.mineProgress, state.mineHardness);
    }
  }

  drawShale(px, py, s, h) {
    const ctx = this.ctx;
    ctx.fillStyle = '#22343c';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    ctx.fillStyle = 'rgba(255,255,255,' + (0.015 + h * 0.045).toFixed(3) + ')';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    ctx.fillStyle = 'rgba(150,200,206,0.16)';
    ctx.fillRect(px, py, s + 0.6, 1.6);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(px, py + s - 1.8, s + 0.6, 1.8);
    ctx.fillStyle = 'rgba(160,205,205,0.1)';
    ctx.fillRect(px + s * 0.18 + h * s * 0.5, py + s * 0.42, s * 0.12, s * 0.12);
    ctx.fillRect(px + s * 0.62, py + s * 0.2 + h * s * 0.4, s * 0.09, s * 0.09);
  }

  drawSalt(world, x, y, px, py, s, h) {
    const ctx = this.ctx;
    ctx.fillStyle = '#1b3b32';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    ctx.fillStyle = 'rgba(134,240,180,' + (0.12 + h * 0.1).toFixed(3) + ')';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);

    const up = !world.solid(x, y - 1);
    const down = !world.solid(x, y + 1);
    const left = !world.solid(x - 1, y);
    const right = !world.solid(x + 1, y);
    ctx.fillStyle = 'rgba(134,240,180,0.55)';
    if (up) ctx.fillRect(px, py, s + 0.6, s * 0.18);
    if (down) ctx.fillRect(px, py + s * 0.82, s + 0.6, s * 0.18);
    if (left) ctx.fillRect(px, py, s * 0.16, s + 0.6);
    if (right) ctx.fillRect(px + s * 0.84, py, s * 0.16, s + 0.6);
    ctx.fillStyle = 'rgba(190,255,214,0.5)';
    if (up) ctx.fillRect(px, py, s + 0.6, 1.4);
    if (down) ctx.fillRect(px, py + s - 1.4, s + 0.6, 1.4);

    ctx.fillStyle = 'rgba(134,240,180,0.7)';
    const dots = 3;
    for (let i = 0; i < dots; i++) {
      const dx = px + s * (0.16 + hash2(x * 3 + i, y, 4) * 0.68);
      const dy = py + s * (0.18 + hash2(x, y * 3 + i, 4) * 0.64);
      ctx.fillRect(dx, dy, Math.max(1.4, s * 0.07), Math.max(1.4, s * 0.07));
    }
  }

  drawGrown(px, py, s, h) {
    const ctx = this.ctx;
    ctx.fillStyle = '#4b8a79';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    ctx.fillStyle = 'rgba(190,255,225,' + (0.05 + h * 0.06).toFixed(3) + ')';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    ctx.fillStyle = 'rgba(216,255,238,0.26)';
    ctx.fillRect(px, py, s + 0.6, s * 0.14);
    ctx.fillStyle = 'rgba(8,32,28,0.38)';
    ctx.fillRect(px, py + s * 0.86, s + 0.6, s * 0.14);
    ctx.fillStyle = 'rgba(14,48,42,0.4)';
    ctx.fillRect(px + s * 0.28, py + s * 0.4, s * 0.16, s * 0.16);
    ctx.fillRect(px + s * 0.58, py + s * 0.58, s * 0.12, s * 0.12);
  }

  drawCore(px, py, s, t) {
    const ctx = this.ctx;
    ctx.fillStyle = '#c8b892';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    ctx.fillStyle = 'rgba(255,248,222,0.35)';
    ctx.fillRect(px, py, s + 0.6, s * 0.3);
    const pulse = 0.5 + Math.sin(t * 1.4) * 0.2;
    ctx.strokeStyle = 'rgba(255,236,186,' + pulse.toFixed(2) + ')';
    ctx.lineWidth = Math.max(1.5, s * 0.07);
    ctx.beginPath();
    ctx.arc(px + s / 2, py + s / 2, s * 0.26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,236,186,0.9)';
    ctx.fillRect(px + s * 0.46, py + s * 0.46, s * 0.08, s * 0.08);
  }

  drawLumen(px, py, s, h, t) {
    const ctx = this.ctx;
    const pulse = 0.62 + Math.sin(t * 2.1 + h * 8) * 0.18;
    const cx = px + s / 2;
    const cy = py + s / 2;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 1.9);
    glow.addColorStop(0, 'rgba(255,201,107,' + (0.5 * pulse).toFixed(3) + ')');
    glow.addColorStop(0.45, 'rgba(255,170,60,' + (0.16 * pulse).toFixed(3) + ')');
    glow.addColorStop(1, 'rgba(255,150,40,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - s * 1.9, cy - s * 1.9, s * 3.8, s * 3.8);

    ctx.fillStyle = '#4a3620';
    ctx.fillRect(px, py, s + 0.6, s + 0.6);
    ctx.fillStyle = '#ffca6d';
    ctx.beginPath();
    ctx.moveTo(cx, py + s * 0.18);
    ctx.lineTo(px + s * 0.84, cy);
    ctx.lineTo(cx, py + s * 0.82);
    ctx.lineTo(px + s * 0.16, cy);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,248,210,0.92)';
    ctx.fillRect(cx - s * 0.08, cy - s * 0.08, s * 0.16, s * 0.16);
  }

  drawSeed(world, x, y, px, py, s, t) {
    const ctx = this.ctx;
    const p = world.growProgress(x, y);
    const stem = s * (0.16 + p * 0.42);
    const cx = px + s / 2;
    const base = py + s * 0.84;
    const sway = Math.sin(t * 2.4 + hash2(x, y, 8) * 6) * s * 0.03;
    ctx.fillStyle = 'rgba(182,232,111,0.18)';
    ctx.beginPath();
    ctx.arc(cx, py + s * 0.6, s * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#b6e86f';
    ctx.lineWidth = Math.max(1.5, s * 0.07);
    ctx.beginPath();
    ctx.moveTo(cx, base);
    ctx.quadraticCurveTo(cx + sway, base - stem * 0.6, cx + sway, base - stem);
    ctx.stroke();
    ctx.fillStyle = '#86f0b4';
    const leaf = s * 0.16 * (0.4 + p * 0.8);
    ctx.beginPath();
    ctx.ellipse(cx + sway + leaf * 0.5, base - stem * 0.82, leaf, leaf * 0.5, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + sway - leaf * 0.5, base - stem * 0.6, leaf, leaf * 0.5, 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  drawStress(px, py, s, seconds) {
    const ctx = this.ctx;
    const urgency = clamp(1 - seconds / CRUMBLE_TIME, 0, 1);
    const alpha = (0.25 + urgency * 0.6).toFixed(3);

    // A whole-cell warning outline reads at contact-sheet scale, not just a hairline crack.
    ctx.strokeStyle = 'rgba(255,138,96,' + alpha + ')';
    ctx.lineWidth = Math.max(1.2, s * (0.05 + urgency * 0.035));
    ctx.strokeRect(px + s * 0.08, py + s * 0.08, s * 0.84, s * 0.84);

    ctx.beginPath();
    ctx.moveTo(px + s * 0.24, py + s * 0.1);
    ctx.lineTo(px + s * 0.42, py + s * 0.44);
    ctx.lineTo(px + s * 0.3, py + s * 0.66);
    ctx.lineTo(px + s * 0.52, py + s * 0.92);
    ctx.stroke();

    // The pulse tightens as the timer runs out.
    ctx.fillStyle = 'rgba(255,196,120,' + (0.4 + urgency * 0.55).toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(px + s * 0.79, py + s * 0.21, s * (0.05 + urgency * 0.05), 0, Math.PI * 2);
    ctx.fill();
  }

  drawCracks(px, py, s, progress, hardness = 0.3) {
    const ctx = this.ctx;
    const level = clamp(progress / Math.max(0.05, hardness), 0, 1);
    ctx.strokeStyle = 'rgba(8,18,22,' + (0.3 + level * 0.45).toFixed(3) + ')';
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
      const size = p.size * s;
      ctx.fillRect(p.x * s - size / 2, p.y * s - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  }

  drawPlayer(player, state, s) {
    const ctx = this.ctx;
    const w = player.width * s;
    const h = player.height * s;
    const cx = player.x * s;
    const cy = player.y * s;

    ctx.save();
    ctx.translate(cx, cy);
    if (player.gravity < 0) ctx.scale(1, -1);

    // scarf trails toward the pull of gravity
    const t = state.tick * 0.16;
    const flutter = Math.sin(t * 1.9) * 0.1;
    ctx.fillStyle = '#d9603c';
    ctx.beginPath();
    ctx.moveTo(-w * 0.18, h * 0.2);
    ctx.quadraticCurveTo(-w * 0.5, h * 0.55 + flutter * s * 0.4, -w * 0.2 + flutter * w, h * 0.95);
    ctx.quadraticCurveTo(w * 0.05, h * 0.55, w * 0.14, h * 0.22);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#e9e2d4';
    roundRectPath(ctx, -w / 2, -h / 2, w, h, Math.min(w, h) * 0.34);
    ctx.fill();
    ctx.strokeStyle = 'rgba(6,22,28,0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#113038';
    roundRectPath(ctx, -w * 0.26, -h * 0.3, w * 0.52, h * 0.2, h * 0.06);
    ctx.fill();
    ctx.fillStyle = 'rgba(134,240,180,0.85)';
    ctx.fillRect(-w * 0.16, -h * 0.24, w * 0.12, h * 0.07);

    ctx.fillStyle = '#2b4148';
    ctx.fillRect(-w * 0.38, h * 0.33, w * 0.3, h * 0.11);
    ctx.fillRect(w * 0.08, h * 0.33, w * 0.3, h * 0.11);
    ctx.restore();
  }

  drawTarget(target, s) {
    if (target.kind === 'none') return;
    const ctx = this.ctx;
    const px = target.x * s;
    const py = target.y * s;
    const color = target.kind === 'mine' ? '255,201,107' : target.kind === 'seed' ? '134,240,180' : '233,226,212';

    ctx.fillStyle = 'rgba(' + color + ',0.1)';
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
  }

  drawPulse(state) {
    if (this.pulse <= 0) return;
    const ctx = this.ctx;
    const a = this.pulse;
    ctx.fillStyle = 'rgba(190,246,240,' + (a * 0.16).toFixed(3) + ')';
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    ctx.strokeStyle = 'rgba(190,246,240,' + (a * 0.35).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, this.cssW - 20, this.cssH - 20);
  }
}
