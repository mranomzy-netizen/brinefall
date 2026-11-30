// Brinefall — the deterministic block world and the rules that mutate it.
// Pure simulation: this module never touches the DOM, a clock or Math.random.
// Everything random comes from the seeded PRNG below, and the callers' fixed
// step is the only clock, so equal seeds and inputs give equal worlds.

export const WORLD_W = 96;
export const WORLD_H = 152;
export const BRINE_TOP = 142;
export const LUMEN_GOAL = 8;

export const T = Object.freeze({
  AIR: 0,
  CORE: 1,
  SHALE: 2,
  SALT: 3,
  SEED: 4,
  GROWN: 5,
  LUMEN: 6,
  BRINE: 7,
});

// Indexed by block type. Brine is a region, never solid and never mineable.
const SOLID = [false, true, true, true, false, true, true, false];
const MINEABLE = [false, false, true, true, true, true, true, false];

export const HARDNESS = { 2: 0.34, 3: 0.22, 4: 0.12, 5: 0.3, 6: 0.46 };
export const YIELD = { 2: 'shale', 3: 'shale', 4: 'seed', 5: 'seed', 6: 'lumen' };

export const GROW_TIME = 1.2;
export const CRUMBLE_TIME = 3.4;
export const MAX_GROWING_PER_ISLAND = 12;
export const MAX_CRUMBLE_PER_STEP = 2;
export const MAX_ACTIVE_CRUMBLE = 8;
export const CRUMBLE_FOCUS_RADIUS = 18;

export const isSolidType = (type) => SOLID[type] === true;
export const isMineableType = (type) => MINEABLE[type] === true;

/** Small, fast, seedable PRNG. Same seed, same stream, every run. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stable 0..1 value for a grid cell, used for colour and shake variation. */
export function hash2(x, y, salt = 0) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(salt, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class World {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.w = WORLD_W;
    this.h = WORLD_H;
    this.cells = new Uint8Array(WORLD_W * WORLD_H);
    this.anchored = new Uint8Array(WORLD_W * WORLD_H);
    this.grow = new Map(); // cell index -> seconds of growth left
    this.crumble = new Map(); // cell index -> seconds until it lets go
    this.events = [];
    this.cores = [];
    this.spawn = { x: WORLD_W / 2, y: 80 };
    this.anchor = { x: WORLD_W / 2 + 0.5, y: 108 };
    this.generate();
    this.recomputeAnchors();
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < WORLD_W && y < WORLD_H;
  }

  index(x, y) {
    return y * WORLD_W + x;
  }

  coords(index) {
    return { x: index % WORLD_W, y: (index / WORLD_W) | 0 };
  }

  /** The one bounds helper: outside the grid is air for collision and queries alike. */
  get(x, y) {
    return this.inBounds(x, y) ? this.cells[y * WORLD_W + x] : T.AIR;
  }

  solid(x, y) {
    return isSolidType(this.get(x, y));
  }

  isBrine(x, y) {
    return this.get(x, y) === T.BRINE;
  }

  set(x, y, type) {
    if (this.inBounds(x, y)) this.cells[y * WORLD_W + x] = type;
  }

  islandOf(y) {
    return y * 2 < WORLD_H ? 0 : 1;
  }

  touchesMoss(x, y) {
    return (
      this.get(x - 1, y) === T.SALT ||
      this.get(x + 1, y) === T.SALT ||
      this.get(x, y - 1) === T.SALT ||
      this.get(x, y + 1) === T.SALT
    );
  }

  touchesSolid(x, y) {
    return this.solid(x - 1, y) || this.solid(x + 1, y) || this.solid(x, y - 1) || this.solid(x, y + 1);
  }

  growingOn(island) {
    let count = 0;
    for (const index of this.grow.keys()) {
      if (this.islandOf((index / WORLD_W) | 0) === island) count++;
    }
    return count;
  }

  growProgress(x, y) {
    const left = this.grow.get(this.index(x, y));
    return left === undefined ? 1 : clamp01(1 - left / GROW_TIME);
  }

  // ---------------------------------------------------------------- generation

  generate() {
    const rng = mulberry32((this.seed ^ 0x9e3779b9) >>> 0);
    this.cells.fill(T.AIR);
    this.grow.clear();
    this.crumble.clear();
    this.events.length = 0;
    this.cores.length = 0;

    // The brine sea. It is a region, not a block: it can never be mined or placed.
    for (let y = BRINE_TOP; y < WORLD_H; y++) {
      const row = y * WORLD_W;
      for (let x = 0; x < WORLD_W; x++) this.cells[row + x] = T.BRINE;
    }

    // The rooted island: a wide dome sitting low, with salt-moss on top.
    const rcx = 48;
    const rTop = 112;
    let rootSurface = rTop;
    for (let x = 16; x <= 80; x++) {
      const t = (x - rcx) / 32;
      if (Math.abs(t) >= 1) continue;
      const dome = Math.sqrt(1 - t * t);
      const surf = rTop - Math.round(3 * dome);
      const depth = 4 + Math.round(9 * dome + rng() * 2);
      for (let y = surf; y < surf + depth; y++) this.set(x, y, T.SHALE);
      this.set(x, surf, T.SALT);
      if (rng() < 0.4) this.set(x, surf + depth - 1, T.AIR); // ragged keel
      if (x === rcx) rootSurface = surf;
    }
    this.set(rcx, rTop + 3, T.CORE);
    this.set(rcx, rTop + 4, T.SHALE);
    this.cores.push({ x: rcx, y: rTop + 3 });
    this.spawn = { x: rcx + 0.5, y: rootSurface - 0.55 };
    this.anchor = { x: rcx + 0.5, y: rootSurface - 0.5 };

    // Only one lumen in the rooted shell: the other seven must be carried down
    // from the hanging island, so the gravity flip is the route to the beacon.
    // The stream of rng() calls stays the same as the four-lumen layout so the
    // rest of the world is unchanged for a given seed.
    const rootLumenXs = [30, 41, 56, 68];
    for (let i = 0; i < rootLumenXs.length; i++) {
      const lx = rootLumenXs[i];
      const jitter = Math.round(rng() * 2);
      for (let y = rootSurface - 1; y < rootSurface + 5; y++) {
        const x = lx + jitter;
        if (this.get(x, y) === T.SHALE) {
          if (i === 1) this.set(x, y, T.LUMEN);
          break;
        }
      }
    }

    // The upside-down island: a lens hanging in the upper sky, mossy underneath.
    const ucx = 48;
    for (let x = 10; x <= 86; x++) {
      const t = (x - ucx) / 38;
      if (Math.abs(t) >= 1) continue;
      const bulge = Math.sqrt(1 - t * t);
      const top = Math.round(3 + (1 - bulge) * 7);
      const under = Math.round(27 + 9 * bulge + rng() * 2);
      for (let y = top; y <= under; y++) this.set(x, y, T.SHALE);
      this.set(x, under, T.SALT);
    }
    this.set(ucx, 12, T.CORE);
    this.cores.push({ x: ucx, y: 12 });

    // Lumen threaded through the hanging shell.
    for (let i = 0; i < 9; i++) {
      const x = 16 + Math.round(i * 8 + rng() * 3);
      const t = (x - ucx) / 38;
      if (Math.abs(t) >= 0.92) continue;
      const under = Math.round(27 + 9 * Math.sqrt(1 - t * t));
      const y = under - 3 - Math.round(rng() * 2);
      if (this.get(x, y) === T.SHALE) this.set(x, y, T.LUMEN);
    }

    // Salt drips: thin columns under the hanging island, each tipped with lumen.
    for (const dx of [22, 30, 38, 58, 66, 74]) {
      const x = dx + Math.round(rng() * 2);
      const t = (x - ucx) / 38;
      const bulge = Math.sqrt(Math.max(0, 1 - t * t));
      const base = Math.round(27 + 9 * bulge + rng() * 2);
      const length = 2 + Math.round(rng() * 4);
      for (let k = 1; k <= length; k++) {
        const y = base + k;
        if (this.get(x, y) === T.AIR) this.set(x, y, k === length ? T.SALT : T.SHALE);
      }
      if (length >= 3) {
        const tip = base + length - 1;
        if (this.get(x, tip) === T.SHALE) this.set(x, tip, T.LUMEN);
      }
    }

    // A couple of short shelves off the hanging island's flank for building against.
    for (const [sx, sy, dir] of [[30, 31, -1], [66, 33, 1]]) {
      for (let k = 1; k <= 3; k++) {
        if (this.get(sx + dir * k, sy) === T.AIR) this.set(sx + dir * k, sy, T.SHALE);
      }
      if (this.get(sx + dir * 3, sy - 1) === T.AIR) this.set(sx + dir * 3, sy - 1, T.LUMEN);
    }
  }

  /** Solid cells connected to a core through four-neighbour chains stay put. */
  recomputeAnchors() {
    this.anchored.fill(0);
    const queue = [];
    for (const core of this.cores) {
      if (!this.inBounds(core.x, core.y)) continue;
      const index = this.index(core.x, core.y);
      if (!isSolidType(this.cells[index]) || this.anchored[index]) continue;
      this.anchored[index] = 1;
      queue.push(index);
    }
    let head = 0;
    while (head < queue.length) {
      const index = queue[head++];
      const x = index % WORLD_W;
      const y = (index / WORLD_W) | 0;
      const neighbours = [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ];
      for (let n = 0; n < 4; n++) {
        const nx = neighbours[n][0];
        const ny = neighbours[n][1];
        if (!this.inBounds(nx, ny)) continue;
        const ni = ny * WORLD_W + nx;
        if (this.anchored[ni] || !isSolidType(this.cells[ni])) continue;
        this.anchored[ni] = 1;
        queue.push(ni);
      }
    }
  }

  /**
   * A rim block is exposed on a horizontal face and also on a vertical one:
   * the corners and edges of an island, never its flat face. Unanchored blocks
   * go as soon as any face is open. Grown blocks are player construction and
   * stay put while they are anchored, so a bridge tied to a core is worth
   * building; a grown bridge that never reaches the core still erodes.
   */
  isRim(x, y, index, block) {
    const left = this.solid(x - 1, y);
    const right = this.solid(x + 1, y);
    const up = this.solid(x, y - 1);
    const down = this.solid(x, y + 1);
    const openSide = !left || !right;
    if (!this.anchored[index]) return openSide || !up || !down;
    if (block === T.GROWN || block === T.SEED) return false;
    return openSide && (!up || !down);
  }

  // ------------------------------------------------------------------ mutations

  /** Plant one carried seed on salt-moss. Growth is local: one seed, one block. */
  plantSeed(x, y) {
    if (!this.inBounds(x, y)) return false;
    const index = this.index(x, y);
    if (this.cells[index] !== T.AIR) return false;
    if (!this.touchesMoss(x, y)) return false;
    if (this.growingOn(this.islandOf(y)) >= MAX_GROWING_PER_ISLAND) return false;
    this.cells[index] = T.SEED;
    this.grow.set(index, GROW_TIME);
    this.recomputeAnchors();
    return true;
  }

  /** Place a carried block against solid support. */
  place(x, y, type) {
    if (!this.inBounds(x, y)) return false;
    const index = this.index(x, y);
    if (this.cells[index] !== T.AIR) return false;
    if (!this.touchesSolid(x, y)) return false;
    this.cells[index] = type;
    this.events.push({ kind: 'placed', x, y, block: type });
    this.recomputeAnchors();
    return true;
  }

  /** Mine one block. Mining a sprout cancels growth and yields its seed back. */
  mine(x, y) {
    if (!this.inBounds(x, y)) return null;
    const index = this.index(x, y);
    const block = this.cells[index];
    if (!isMineableType(block)) return null;
    this.cells[index] = T.AIR;
    this.grow.delete(index);
    this.crumble.delete(index);
    this.events.push({ kind: 'mined', x, y, block });
    this.recomputeAnchors();
    return block;
  }

  // -------------------------------------------------------------------- queries

  /** Empty cells next to salt-moss, nearest first, excluding the player's cells. */
  seedSpotsNear(px, py, radius, limit = 8, blocked = null) {
    const spots = [];
    const x0 = Math.max(0, Math.floor(px - radius));
    const x1 = Math.min(WORLD_W - 1, Math.ceil(px + radius));
    const y0 = Math.max(0, Math.floor(py - radius));
    const y1 = Math.min(WORLD_H - 1, Math.ceil(py + radius));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (this.get(x, y) !== T.AIR) continue;
        if (blocked && blocked.has(this.index(x, y))) continue;
        if (!this.touchesMoss(x, y)) continue;
        const dx = x + 0.5 - px;
        const dy = y + 0.5 - py;
        spots.push({ x, y, d: dx * dx + dy * dy });
      }
    }
    spots.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
    return spots.slice(0, limit);
  }

  mineableNear(px, py, type, radius) {
    let best = null;
    const x0 = Math.max(0, Math.floor(px - radius));
    const x1 = Math.min(WORLD_W - 1, Math.ceil(px + radius));
    const y0 = Math.max(0, Math.floor(py - radius));
    const y1 = Math.min(WORLD_H - 1, Math.ceil(py + radius));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (this.get(x, y) !== type) continue;
        const dx = x + 0.5 - px;
        const dy = y + 0.5 - py;
        const d = dx * dx + dy * dy;
        if (best === null || d < best.d) best = { x, y, d };
      }
    }
    return best;
  }

  countCrumbleNear(px, py, radius) {
    let count = 0;
    const r2 = radius * radius;
    for (const index of this.crumble.keys()) {
      const x = index % WORLD_W;
      const y = (index / WORLD_W) | 0;
      const dx = x + 0.5 - px;
      const dy = y + 0.5 - py;
      if (dx * dx + dy * dy <= r2) count++;
    }
    return count;
  }

  // ----------------------------------------------------------------- stepping

  /**
   * Advance growth and edge erosion by dt seconds.
   * `support` is the set of cell indices the player occupies or leans on; those
   * blocks never start crumbling on that step. `occupied` is exactly the body's
   * cells: a sprout under the player holds at its last moment instead of
   * turning solid inside them. `focus` is where the player is, so warnings
   * start with the nearest rim and only a handful of blocks shake at once.
   */
  update(dt, support, focus = null, occupied = null) {
    // Seeds sprout, then set. A mature cell that the body still overlaps waits.
    for (const [index, left] of this.grow) {
      const remaining = left - dt;
      if (remaining > 0) {
        this.grow.set(index, remaining);
        continue;
      }
      if (occupied && occupied.has(index)) {
        this.grow.set(index, 0.05);
        continue;
      }
      this.grow.delete(index);
      if (this.cells[index] === T.SEED) {
        this.cells[index] = T.GROWN;
        this.recomputeAnchors();
        const x = index % WORLD_W;
        const y = (index / WORLD_W) | 0;
        this.events.push({ kind: 'grown', x, y, block: T.GROWN });
      }
    }

    // Edge erosion: warn, shake, let go.
    const focusX = focus ? focus.x : WORLD_W / 2;
    const focusY = focus ? focus.y : WORLD_H / 2;
    const focusR2 = CRUMBLE_FOCUS_RADIUS * CRUMBLE_FOCUS_RADIUS;
    const near = [];
    const far = [];

    // Collect blocks that are exposed enough to start a warning this step.
    for (let y = 0; y < WORLD_H; y++) {
      const row = y * WORLD_W;
      for (let x = 0; x < WORLD_W; x++) {
        const index = row + x;
        const block = this.cells[index];
        if (!isSolidType(block) || block === T.CORE) {
          this.crumble.delete(index);
          continue;
        }
        if (support.has(index) || !this.isRim(x, y, index, block)) {
          this.crumble.delete(index);
          continue;
        }
        if (this.crumble.has(index)) continue;
        const dx = x + 0.5 - focusX;
        const dy = y + 0.5 - focusY;
        (dx * dx + dy * dy <= focusR2 ? near : far).push(index);
      }
    }

    // Nearest first, then by index, so the warnings shown are the ones that
    // matter and the order never depends on map iteration.
    const byDistance = (a, b) => {
      const ax = (a % WORLD_W) + 0.5 - focusX;
      const ay = ((a / WORLD_W) | 0) + 0.5 - focusY;
      const bx = (b % WORLD_W) + 0.5 - focusX;
      const by = ((b / WORLD_W) | 0) + 0.5 - focusY;
      return ax * ax + ay * ay - (bx * bx + by * by) || a - b;
    };
    near.sort(byDistance);
    far.sort(byDistance);

    const due = [];
    for (const [index, left] of this.crumble) {
      const remaining = left - dt;
      if (remaining <= 0) due.push(index);
      else this.crumble.set(index, remaining);
    }

    let removed = 0;
    for (const index of due) {
      if (removed >= MAX_CRUMBLE_PER_STEP) {
        this.crumble.set(index, 0.08);
        continue;
      }
      const x = index % WORLD_W;
      const y = (index / WORLD_W) | 0;
      const block = this.cells[index];
      this.cells[index] = T.AIR;
      this.crumble.delete(index);
      this.events.push({ kind: 'crumbled', x, y, block });
      removed++;
    }

    const warn = (index) => {
      this.crumble.set(index, CRUMBLE_TIME);
      const x = index % WORLD_W;
      const y = (index / WORLD_W) | 0;
      this.events.push({ kind: 'crumbling', x, y, block: this.cells[index] });
    };
    let budget = MAX_ACTIVE_CRUMBLE - this.crumble.size;
    for (const index of near) {
      if (budget <= 0) break;
      warn(index);
      budget--;
    }
    for (const index of far) {
      if (budget <= 0) break;
      warn(index);
      budget--;
    }

    if (removed > 0) this.recomputeAnchors();
  }
}
