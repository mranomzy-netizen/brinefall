// Brinefall — the player body: gravity-relative movement, collision, flip, reach.
// Pure simulation; the renderer reads this object but never writes it. Collision
// follows the body's velocity, never a hardcoded floor, so a ceiling and a floor
// set the same grounded state when gravity turns over.

import { WORLD_W, WORLD_H } from './world.js';

export const PLAYER = Object.freeze({
  width: 0.66,
  height: 0.9,
  speed: 7.4,
  groundAccel: 62,
  airAccel: 42,
  jump: 15.2,
  gravity: 46,
  terminal: 30,
  coyote: 0.1,
  jumpBuffer: 0.12,
  reach: 5.4,
  flipCooldown: 0.36,
  step: 0.18,
});

const EPS = 1e-6;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export class Player {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.width = PLAYER.width;
    this.height = PLAYER.height;
    this.gravity = 1;
    this.grounded = false;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.face = 1;
    this.airTime = 0;
  }

  reset(x, y) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.gravity = 1;
    this.grounded = false;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.face = 1;
    this.airTime = 0;
  }

  get left() {
    return this.x - this.width / 2;
  }

  get right() {
    return this.x + this.width / 2;
  }

  get top() {
    return this.y - this.height / 2;
  }

  get bottom() {
    return this.y + this.height / 2;
  }

  cellRange() {
    return {
      x0: Math.floor(this.left + EPS),
      x1: Math.floor(this.right - EPS),
      y0: Math.floor(this.top + EPS),
      y1: Math.floor(this.bottom - EPS),
    };
  }

  overlapsSolid(world, atX = this.x, atY = this.y) {
    const x0 = Math.floor(atX - this.width / 2 + EPS);
    const x1 = Math.floor(atX + this.width / 2 - EPS);
    const y0 = Math.floor(atY - this.height / 2 + EPS);
    const y1 = Math.floor(atY + this.height / 2 - EPS);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (world.solid(x, y)) return true;
      }
    }
    return false;
  }

  /** True when a grid cell intersects the body's AABB (touching edges do not count). */
  overlapsCell(cx, cy) {
    return (
      cx < this.right - EPS &&
      cx + 1 > this.left + EPS &&
      cy < this.bottom - EPS &&
      cy + 1 > this.top + EPS
    );
  }

  /** Exactly the cells the body stands in: growth waits rather than set inside them. */
  bodyCells() {
    const cells = new Set();
    const range = this.cellRange();
    for (let y = range.y0; y <= range.y1; y++) {
      for (let x = range.x0; x <= range.x1; x++) {
        cells.add(y * WORLD_W + x);
      }
    }
    return cells;
  }

  /** The cells the body overlaps plus one ring around them. */
  supportCells() {
    const cells = new Set();
    const x0 = Math.floor(this.left) - 1;
    const x1 = Math.floor(this.right) + 1;
    const y0 = Math.floor(this.top) - 1;
    const y1 = Math.floor(this.bottom) + 1;
    for (let y = Math.max(0, y0); y <= Math.min(WORLD_H - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(WORLD_W - 1, x1); x++) {
        cells.add(y * WORLD_W + x);
      }
    }
    return cells;
  }

  distanceToCell(cx, cy) {
    const dx = cx + 0.5 - this.x;
    const dy = cy + 0.5 - this.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  canReach(cx, cy) {
    return this.distanceToCell(cx, cy) <= PLAYER.reach;
  }

  canFlip(world) {
    return !this.overlapsSolid(world);
  }

  /** One world gravity sign, flipped in place. Refused inside a solid cell. */
  flip(world) {
    if (!this.canFlip(world)) return false;
    this.gravity = -this.gravity;
    this.vy *= 0.2;
    this.vx *= 0.65;
    this.grounded = false;
    this.coyote = 0;
    return true;
  }

  step(dt, world, command) {
    const gravity = this.gravity;
    const jumpPressed = command.jump === true;

    if (jumpPressed) this.jumpBuffer = PLAYER.jumpBuffer;
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);

    // Walk toward the requested speed; same rules on a floor or a ceiling.
    const target = (command.move || 0) * PLAYER.speed;
    const accel = this.grounded ? PLAYER.groundAccel : PLAYER.airAccel;
    if (this.vx < target) this.vx = Math.min(target, this.vx + accel * dt);
    else this.vx = Math.max(target, this.vx - accel * dt);
    if (Math.abs(this.vx) < 0.02) this.vx = 0;
    if (command.move) this.face = command.move > 0 ? 1 : -1;

    this.vy = clamp(this.vy + gravity * PLAYER.gravity * dt, -PLAYER.terminal, PLAYER.terminal);

    this.moveX(world, this.vx * dt);
    const dy = this.vy * dt;
    const hitVertical = this.moveY(world, dy);
    const landed = hitVertical && dy * gravity > 0;

    if (landed) {
      this.grounded = true;
      this.coyote = PLAYER.coyote;
      this.airTime = 0;
    } else {
      this.grounded = false;
      this.coyote = Math.max(0, this.coyote - dt);
      this.airTime += dt;
    }

    // Jump away from whatever the current floor is, with the same buffer and
    // coyote time whether that floor is under the feet or over the head.
    if (this.jumpBuffer > 0 && (this.grounded || this.coyote > 0)) {
      this.vy = -gravity * PLAYER.jump;
      this.jumpBuffer = 0;
      this.coyote = 0;
      this.grounded = false;
      return true;
    }
    return false;
  }

  moveX(world, dx) {
    if (dx === 0) return false;
    const steps = Math.max(1, Math.ceil(Math.abs(dx) / PLAYER.step));
    let hit = false;
    for (let i = 0; i < steps; i++) {
      if (this.moveXStep(world, dx / steps)) hit = true;
    }
    return hit;
  }

  moveXStep(world, dx) {
    this.x += dx;
    if (!this.overlapsSolid(world)) return false;
    const y0 = Math.floor(this.top + EPS);
    const y1 = Math.floor(this.bottom - EPS);
    if (dx > 0) {
      let edge = Infinity;
      for (let y = y0; y <= y1; y++) {
        for (let x = Math.floor(this.left + EPS); x <= Math.floor(this.right - EPS); x++) {
          if (world.solid(x, y)) edge = Math.min(edge, x);
        }
      }
      if (edge < Infinity) this.x = edge - this.width / 2 - EPS;
    } else {
      let edge = -Infinity;
      for (let y = y0; y <= y1; y++) {
        for (let x = Math.floor(this.left + EPS); x <= Math.floor(this.right - EPS); x++) {
          if (world.solid(x, y)) edge = Math.max(edge, x + 1);
        }
      }
      if (edge > -Infinity) this.x = edge + this.width / 2 + EPS;
    }
    this.vx = 0;
    return true;
  }

  moveY(world, dy) {
    if (dy === 0) return false;
    const steps = Math.max(1, Math.ceil(Math.abs(dy) / PLAYER.step));
    let hit = false;
    for (let i = 0; i < steps; i++) {
      if (this.moveYStep(world, dy / steps)) hit = true;
    }
    return hit;
  }

  moveYStep(world, dy) {
    this.y += dy;
    if (!this.overlapsSolid(world)) return false;
    const x0 = Math.floor(this.left + EPS);
    const x1 = Math.floor(this.right - EPS);
    if (dy > 0) {
      let edge = Infinity;
      for (let y = Math.floor(this.top + EPS); y <= Math.floor(this.bottom - EPS); y++) {
        for (let x = x0; x <= x1; x++) {
          if (world.solid(x, y)) edge = Math.min(edge, y);
        }
      }
      if (edge < Infinity) this.y = edge - this.height / 2 - EPS;
    } else {
      let edge = -Infinity;
      for (let y = Math.floor(this.top + EPS); y <= Math.floor(this.bottom - EPS); y++) {
        for (let x = x0; x <= x1; x++) {
          if (world.solid(x, y)) edge = Math.max(edge, y + 1);
        }
      }
      if (edge > -Infinity) this.y = edge + this.height / 2 + EPS;
    }
    this.vy = 0;
    return true;
  }
}
