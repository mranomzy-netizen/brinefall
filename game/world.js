// Brinefall — the deterministic block world and the rules that mutate it.
// Pure simulation: no DOM, no clock, no Math.random. All randomness comes from
// the seeded PRNG, and the caller's fixed step is the only clock, so equal seeds
// and inputs give equal worlds.
//
// The slice holds two islands. A rooted lens sits low with its keel in the
// brine; an upside-down lens hangs from the top of the sky with moss on its
// underside. The gap between them is the whole game: gravity flips, seeds grow
// outward from the moss, and exposed rims let go.

export const WORLD_W = 96;
export const WORLD_H = 152;
export const BRINE_TOP = 126;
export const LUMEN_GOAL = 8;
export const DELIVER_RANGE = 2.7;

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

export const HARDNESS = { 2: 0.34, 3: 0.2, 4: 0.12, 5: 0.3, 6: 0.46 };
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

const ROOT_CX = 48;
const ROOT_TOP = 106;
const ROOT_HALF = 29;
const HANG_CX = 48;
const HANG_HALF = 37;
const HANG_TOP = 3;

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
    this.rootSurf = new Int16Array(WORLD_W);
    this.hangUnder = new Int16Array(WORLD_W);
    this.spawn = { x: ROOT_CX + 0.5, y: ROOT_TOP - 0.55 };
    this.anchor = { x: ROOT_CX + 0.5, y: ROOT_TOP + 0.5 };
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

  /** Which island a row belongs to: the hanging one above the midline, else the rooted one. */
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
    this.rootSurf.fill(0);
    this.hangUnder.fill(0);

    // The brine sea. It is a region, not a block: it can never be mined or placed.
    for (let y = BRINE_TOP; y < WORLD_H; y++) {
      const row = y * WORLD_W;
      for (let x = 0; x < WORLD_W; x++) this.cells[row + x] = T.BRINE;
    }

    // --- the upside-down island: a broad lens hanging from the top of the sky.
    // Its underside is a soft downward bulge; moss grows on the face that looks
    // down into the fog. Seeds can therefore be planted into the air beneath it.
    for (let x = HANG_CX - HANG_HALF; x <= HANG_CX + HANG_HALF; x++) {
      if (!this.inBounds(x, 0)) continue;
      const t = (x - HANG_CX) / HANG_HALF;
      if (Math.abs(t) >= 1) continue;
      const bulge = Math.sqrt(1 - t * t);
      const top = HANG_TOP + Math.round(7 * (1 - bulge) + rng() * 1.4);
      const under = Math.round(34 + 10 * bulge + rng() * 1.6);
      for (let y = top; y <= under; y++) this.set(x, y, T.SHALE);
      this.hangUnder[x] = under;
    }

    // Stalactites drip from the hanging island; the longest are seeded, so the
    // silhouette of the ceiling changes with the seed.
    const dripXs = [16, 23, 30, 38, 47, 56, 64, 72, 80];
    for (let i = 0; i < dripXs.length; i++) {
      const x = dripXs[i] + Math.round((rng() - 0.5) * 3);
      if (!this.inBounds(x, 0) || this.hangUnder[x] === 0) continue;
      const base = this.hangUnder[x] + 1;
      const length = 1 + Math.round(rng() * 4 + (i % 3 === 0 ? 2 : 0));
      const wide = rng() < 0.45;
      for (let k = 0; k < length; k++) {
        const y = base + k;
        this.set(x, y, T.SHALE);
        if (wide && k < length - 1) this.set(x + 1, y, T.SHALE);
      }
      // A lump of moss at the tip: something to plant from, when it survives.
      this.set(x, base + length - 1, T.SALT);
      if (wide) this.set(x + 1, base + length - 1, T.SHALE);
    }

    // --- the rooted island: a wide dome sitting low, its keel in the brine.
    for (let x = ROOT_CX - ROOT_HALF; x <= ROOT_CX + ROOT_HALF; x++) {
      if (!this.inBounds(x, 0)) continue;
      const t = (x - ROOT_CX) / ROOT_HALF;
      if (Math.abs(t) >= 1) continue;
      const bulge = Math.sqrt(1 - t * t);
      const surf = ROOT_TOP + Math.round(2.4 * (1 - bulge) + rng() * 0.9);
      const depth = Math.max(4, Math.round(4 + 14 * bulge + rng() * 2));
      for (let y = surf; y < surf + depth; y++) this.set(x, y, T.SHALE);
      this.rootSurf[x] = surf;
      if (x === ROOT_CX || x === ROOT_CX - 8 || x === ROOT_CX + 9) {
        // Root spires reaching down into the brine, so the island reads as held.
        const reach = 5 + Math.round(rng() * 6);
        for (let k = 0; k < reach; k++) this.set(x, surf + depth + k, k === reach - 1 ? T.SALT : T.SHALE);
      }
    }

    // --- moss: the living skin that accepts seeds. It grows on the rooted
    // island's crown and upper cliffs, and on the hanging island's underside and
    // lower flanks. Seeds can therefore extend both islands outward.
    for (let x = ROOT_CX - ROOT_HALF + 1; x <= ROOT_CX + ROOT_HALF - 1; x++) {
      const surf = this.rootSurf[x];
      if (surf === 0) continue;
      for (let y = surf; y <= surf + 3; y++) {
        if (!this.solid(x, y)) continue;
        const openAbove = !this.solid(x, y - 1);
        const openSide = !this.solid(x - 1, y) || !this.solid(x + 1, y);
        if (openAbove || (y <= surf + 3 && openSide)) this.set(x, y, T.SALT);
      }
    }
    for (let x = HANG_CX - HANG_HALF + 1; x <= HANG_CX + HANG_HALF - 1; x++) {
      const under = this.hangUnder[x];
      if (under === 0) continue;
      const top = this.columnTop(x);
      for (let y = Math.max(top, under - 7); y <= under + 8; y++) {
        if (!this.solid(x, y)) continue;
        const openBelow = !this.solid(x, y + 1);
        const openSide = !this.solid(x - 1, y) || !this.solid(x + 1, y);
        if (openBelow || (y >= under - 7 && openSide)) this.set(x, y, T.SALT);
      }
    }

    // --- cores: the rooted core is the anchor stone at the crown; the hanging
    // core is buried in its ceiling. Anchoring is a flood fill from these two.
    const rootCore = { x: ROOT_CX, y: this.rootSurf[ROOT_CX] || ROOT_TOP };
    this.set(rootCore.x, rootCore.y, T.CORE);
    this.cores.push(rootCore);
    this.anchor = { x: rootCore.x + 0.5, y: rootCore.y + 0.5 };
    this.spawn = { x: rootCore.x + 0.5, y: rootCore.y - 0.55 };

    const hangCore = { x: HANG_CX, y: Math.min(22, this.columnTop(HANG_CX) + 6) };
    this.set(hangCore.x, hangCore.y, T.CORE);
    this.cores.push(hangCore);

    // --- lumen. One is lodged in the rooted shell, so the first point is a
    // short walk; the rest are threaded through the hanging shell and can only
    // be reached from the ceiling. At least eleven exist for a goal of eight.
    const rootLumenX = 35 + Math.round(rng() * 9);
    for (let y = this.rootSurf[rootLumenX] + 2; y <= this.rootSurf[rootLumenX] + 7; y++) {
      if (this.get(rootLumenX, y) === T.SHALE) {
        this.set(rootLumenX, y, T.LUMEN);
        break;
      }
    }

    const lumenXs = [17, 23, 29, 36, 42, 49, 56, 63, 69, 75, 81];
    for (let i = 0; i < lumenXs.length; i++) {
      const x = lumenXs[i];
      const under = this.hangUnder[x];
      if (under === 0) continue;
      const want = under - 2 - Math.round(rng() * 4);
      let placed = false;
      for (let step = 0; step < 6 && !placed; step++) {
        for (const y of [want + step, want - step]) {
          if (this.get(x, y) === T.SHALE) {
            this.set(x, y, T.LUMEN);
            placed = true;
            break;
          }
        }
      }
    }
    // A few exposed shards on the ceiling's flank: easy first points.
    for (const x of [20, 70]) {
      const under = this.hangUnder[x];
      if (under > 0 && this.get(x, under - 1) === T.SALT) this.set(x, under - 1, T.LUMEN);
    }
  }

  /** Top row of the hanging island's rock at a column (used by generation). */
  columnTop(x) {
    for (let y = 0; y < BRINE_TOP; y++) if (this.solid(x, y)) return y;
    return 0;
  }

  /** Solid cells connected to a core through four-neighbour chains stay put. */
  recomputeAnchors() {
    this.anchored.fill(0);
    const queue = new Int32Array(WORLD_W * WORLD_H);
    let tail = 0;
    for (const core of this.cores) {
      if (!this.inBounds(core.x, core.y)) continue;
      const index = this.index(core.x, core.y);
      if (!isSolidType(this.cells[index]) || this.anchored[index]) continue;
      this.anchored[index] = 1;
      queue[tail++] = index;
    }
    let head = 0;
    while (head < tail) {
      const index = queue[head++];
      const x = index % WORLD_W;
      const y = (index / WORLD_W) | 0;
      const neighbours = [
        x > 0 ? index - 1 : -1,
        x + 1 < WORLD_W ? index + 1 : -1,
        y > 0 ? index - WORLD_W : -1,
        y + 1 < WORLD_H ? index + WORLD_W : -1,
      ];
      for (const next of neighbours) {
        if (next < 0 || this.anchored[next] || !isSolidType(this.cells[next])) continue;
        this.anchored[next] = 1;
        queue[tail++] = next;
      }
    }
  }

  /**
   * A rim block is exposed on a horizontal face and also on a vertical one:
   * the corners and edges of an island, never its flat face. Unanchored blocks
   * go as soon as any face is open. Grown construction tied back to a core is
   * spared while it is anchored, so a finished bridge is worth it.
   */
  isRim(x, y, index, block) {
    const openSide = !this.solid(x - 1, y) || !this.solid(x + 1, y);
    const openVertical = !this.solid(x, y - 1) || !this.solid(x, y + 1);
    if (!this.anchored[index]) return openSide || openVertical;
    if (block === T.GROWN) return false;
    return openSide && openVertical;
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
    this.events.push({ kind: 'planted', x, y, block: T.SEED });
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

  /** How many cells hold a given type — used by staging and checks. */
  countType(type) {
    let count = 0;
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] === type) count++;
    return count;
  }

  // ----------------------------------------------------------------- stepping

  /**
   * Advance growth and edge erosion by dt seconds.
   * `support` is the set of cell indices the player occupies or leans on; those
   * blocks never start crumbling on that step. `occupied` is exactly the body's
   * cells: a sprout under the player holds at its last moment instead of turning
   * solid inside them. `focus` is where the player is, so warnings start with
   * the nearest rim and only a handful of blocks shake at once.
   */
  update(dt, support, focus = null, occupied = null) {
    this.updateGrowth(dt, occupied);
    this.updateErosion(dt, support, focus);
  }

  updateGrowth(dt, occupied) {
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
      if (this.cells[index] !== T.SEED) continue;
      this.cells[index] = T.GROWN;
      this.recomputeAnchors();
      const x = index % WORLD_W;
      const y = (index / WORLD_W) | 0;
      this.events.push({ kind: 'grown', x, y, block: T.GROWN });
    }
  }

  updateErosion(dt, support, focus) {
    const focusX = focus ? focus.x : WORLD_W / 2;
    const focusY = focus ? focus.y : WORLD_H / 2;
    const focusR2 = CRUMBLE_FOCUS_RADIUS * CRUMBLE_FOCUS_RADIUS;
    const near = [];
    const far = [];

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
