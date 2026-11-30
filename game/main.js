// Brinefall — boot, fixed-step loop, run rules and the ?shot= scenes.
// main.js owns the run state and the one game object; the other modules exchange
// plain objects with it. The simulation only ever advances in whole STEPs, so
// equal seeds and equal inputs give equal frames.

import {
  World,
  T,
  WORLD_W,
  WORLD_H,
  LUMEN_GOAL,
  DELIVER_RANGE,
  HARDNESS,
  YIELD,
  isMineableType,
} from './world.js';
import { Player, PLAYER } from './player.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Renderer } from './render.js';
import { Sfx } from './audio.js';

const STEP = 1 / 60;
const SLOT_COUNT = 3;
const DEFAULT_SEED = 7;
const MAX_CATCHUP_STEPS = 5;

const params = new URLSearchParams(window.location.search);
const shotParam = params.get('shot');
const shotName = shotParam === 'start' || shotParam === 'play' || shotParam === 'end' ? shotParam : null;
const parsedSeed = Number.parseInt(params.get('seed') ?? '', 10);
const seedValue = Number.isFinite(parsedSeed) ? Math.abs(parsedSeed) % 1000000 : DEFAULT_SEED;

const sfx = new Sfx();
if (shotName) sfx.mute();

const canvas = document.getElementById('stage');
const renderer = new Renderer(canvas);
const hud = new Hud();
const input = new Input(canvas);
const player = new Player();
let world = new World(seedValue);

const state = {
  seed: seedValue,
  mode: 'title',
  gravity: 1,
  tick: 0,
  elapsed: 0,
  flip: 0,
  charge: 0,
  goal: LUMEN_GOAL,
  inv: { shale: 3, seed: 3, lumen: 0 },
  slot: 1,
  placed: 0,
  mined: 0,
  cause: '',
  warn: 0,
  mineKey: -1,
  mineProgress: 0,
  mineHardness: 0.3,
  mineSound: 0,
  stepSound: 0,
  target: null,
  nearAnchor: false,
  frozen: false,
  snapCam: true,
};

let quiet = false;

// ------------------------------------------------------------------- utilities

const clampSeed = (value) => (Number.isFinite(value) ? Math.abs(value) % 1000000 : DEFAULT_SEED);

function say(text) {
  if (!quiet) hud.toast(text);
}

function wrapSlot(slot) {
  return ((slot - 1 + SLOT_COUNT) % SLOT_COUNT) + 1;
}

function selectSlot(slot) {
  if (slot >= 1 && slot <= SLOT_COUNT) state.slot = slot;
}

function inReach(target) {
  return Boolean(target) && player.canReach(target.x, target.y);
}

// ------------------------------------------------------------------ run state

function resetRun(seed, announce = false) {
  state.seed = clampSeed(seed);
  world = new World(state.seed);
  player.reset(world.spawn.x, world.spawn.y);
  state.mode = 'play';
  state.gravity = 1;
  state.tick = 0;
  state.elapsed = 0;
  state.flip = 0;
  state.charge = 0;
  state.inv = { shale: 3, seed: 3, lumen: 0 };
  state.slot = 1;
  state.placed = 0;
  state.mined = 0;
  state.cause = '';
  state.mineKey = -1;
  state.mineProgress = 0;
  state.mineHardness = 0.3;
  state.mineSound = 0;
  state.stepSound = 0;
  state.warn = 0;
  state.target = null;
  state.nearAnchor = false;
  state.frozen = false;
  state.snapCam = true;
  renderer.particles.length = 0;
  renderer.pulse = 0;
  renderer.snapTo(player.x, player.y);
  hud.clearToasts();
  if (announce) say('Flip up: the ceiling is the floor');
}

function finish(mode, cause) {
  if (state.mode === 'win' || state.mode === 'fall') return;
  state.mode = mode;
  state.cause = cause || '';
  state.mineKey = -1;
  state.mineProgress = 0;
  state.target = null;
  if (!quiet) sfx.play(mode === 'win' ? 'win' : 'loss');
  hud.showEnd(mode, {
    cause: state.cause,
    elapsed: state.elapsed,
    charge: state.charge,
    goal: state.goal,
    placed: state.placed,
    mined: state.mined,
  });
}

function tryFlip() {
  if (state.flip > 0) return false;
  if (!player.flip(world)) {
    say('No room to flip here');
    return false;
  }
  state.gravity = player.gravity;
  state.flip = PLAYER.flipCooldown;
  renderer.pulse = 1;
  if (!quiet) sfx.play('flip');
  say(player.gravity < 0 ? 'Gravity up' : 'Gravity down');
  return true;
}

function tryPlace(target) {
  if (!target || !inReach(target)) return false;
  const x = target.x;
  const y = target.y;

  if (player.overlapsCell(x, y)) {
    say('Too close to place');
    if (!quiet) sfx.play('deny');
    return false;
  }

  if (state.slot === 1) {
    if (state.inv.shale <= 0) {
      say('No shale left');
      if (!quiet) sfx.play('deny');
      return false;
    }
    if (!world.place(x, y, T.SHALE)) {
      say('Needs a solid edge');
      if (!quiet) sfx.play('deny');
      return false;
    }
    state.inv.shale -= 1;
    state.placed += 1;
    if (!quiet) sfx.play('place');
    say('Shale placed');
    return true;
  }

  if (state.slot === 2) {
    if (state.inv.seed <= 0) {
      say('No seeds left');
      if (!quiet) sfx.play('deny');
      return false;
    }
    if (!world.plantSeed(x, y)) {
      say('Seeds need salt-moss');
      if (!quiet) sfx.play('deny');
      return false;
    }
    state.inv.seed -= 1;
    state.placed += 1;
    if (!quiet) sfx.play('plant');
    say('Seed planted');
    return true;
  }

  say(nearAnchor() ? 'Press E to deposit' : 'Carry lumen to the anchor');
  return false;
}

function handleMining(dt, target) {
  if (!target || !inReach(target)) {
    state.mineKey = -1;
    state.mineProgress = 0;
    return;
  }
  const type = world.get(target.x, target.y);
  if (!isMineableType(type)) {
    state.mineKey = -1;
    state.mineProgress = 0;
    return;
  }
  const key = target.y * WORLD_W + target.x;
  if (state.mineKey !== key) {
    state.mineKey = key;
    state.mineProgress = 0;
    state.mineHardness = HARDNESS[type] || 0.3;
    state.mineSound = 0;
  }
  state.mineProgress += dt;
  state.mineSound -= dt;
  if (state.mineSound <= 0) {
    state.mineSound = 0.18;
    if (!quiet) sfx.play('mine');
  }
  if (state.mineProgress < state.mineHardness) return;

  const mined = world.mine(target.x, target.y);
  state.mineKey = -1;
  state.mineProgress = 0;
  if (!mined) return;
  const kind = YIELD[mined];
  state.inv[kind] = Math.min(99, state.inv[kind] + 1);
  state.mined += 1;
  if (!quiet) sfx.play('mine');
  if (kind === 'lumen') say('Lumen +1');
  else if (kind === 'seed') say('Seed +1');
  else say('Shale +1');
}

function nearAnchor() {
  const anchor = world.anchor;
  const dx = player.x - anchor.x;
  const dy = player.y - anchor.y;
  return dx * dx + dy * dy <= DELIVER_RANGE * DELIVER_RANGE;
}

/** Depositing is an explicit E press at the anchor, not an automatic pickup. */
function deliverLumen() {
  if (!nearAnchor()) {
    say(state.inv.lumen > 0 ? 'Carry lumen to the anchor' : 'The anchor is home');
    return;
  }
  if (state.inv.lumen <= 0) {
    say('No lumen to deposit');
    return;
  }
  state.inv.lumen -= 1;
  state.charge += 1;
  renderer.pulse = Math.max(renderer.pulse, 0.7);
  if (!quiet) sfx.play('deliver');
  if (state.charge >= state.goal) {
    finish('win');
    return;
  }
  say('Lumen delivered ' + state.charge + '/' + state.goal);
}

function updateTarget(target) {
  state.target = null;
  if (!target || !inReach(target)) return;
  const type = world.get(target.x, target.y);
  let kind = 'blocked';
  if (isMineableType(type)) kind = 'mine';
  else if (type === T.AIR) {
    if (state.slot === 3) kind = 'blocked';
    else if (player.overlapsCell(target.x, target.y)) kind = 'blocked';
    else if (state.slot === 2 && world.touchesMoss(target.x, target.y)) kind = 'seed';
    else if (state.slot === 1 && world.touchesSolid(target.x, target.y)) kind = 'place';
  }
  state.target = { x: target.x, y: target.y, kind };
}

function checkOutcome() {
  if (state.mode !== 'play') return;
  if (player.bottom < 0) return finish('fall', 'Fell up past the hanging island into open sky');
  if (player.top > WORLD_H) return finish('fall', 'Dropped past the rooted island into open sky');
  if (player.right < 0 || player.left > WORLD_W) return finish('fall', 'Drifted out of the slice');

  const range = player.cellRange();
  for (let y = range.y0; y <= range.y1; y++) {
    for (let x = range.x0; x <= range.x1; x++) {
      if (world.isBrine(x, y)) return finish('fall', 'The brine closed over you');
    }
  }
}

function drainEvents() {
  for (const event of world.events) {
    if (event.kind === 'crumbling') {
      renderer.spawnDust(event.x + 0.5, event.y + 0.5, 3);
      if (!quiet) sfx.play('crumble');
    } else if (event.kind === 'crumbled') {
      renderer.spawnBurst(event.x + 0.5, event.y + 0.5, event.block, 16);
    } else if (event.kind === 'mined') {
      renderer.spawnBurst(event.x + 0.5, event.y + 0.5, event.block, 8);
    } else if (event.kind === 'grown') {
      renderer.spawnBurst(event.x + 0.5, event.y + 0.5, T.GROWN, 9);
      if (!quiet) sfx.play('grow');
    }
  }
  world.events.length = 0;
}

function footfall(dt) {
  state.stepSound = Math.max(0, state.stepSound - dt);
  if (!player.grounded || Math.abs(player.vx) < 1.2) {
    state.stepSound = 0;
    return;
  }
  if (state.stepSound > 0) return;
  state.stepSound = 0.28;
  if (!quiet) sfx.play('step');
}

// ---------------------------------------------------------------- the one step

function stepSim(dt, intent) {
  state.tick += 1;

  if (intent.restart) {
    if (!quiet) sfx.unlock();
    resetRun(state.seed, true);
    return;
  }

  if (state.mode === 'title') {
    if (intent.start) {
      if (!quiet) sfx.unlock();
      resetRun(state.seed, true);
      return;
    }
    // The title world keeps its shape; only the fog, motes and sea drift.
    return;
  }

  if (state.mode === 'win' || state.mode === 'fall') {
    if (intent.start) {
      if (!quiet) sfx.unlock();
      resetRun(state.seed, true);
      return;
    }
    renderer.updateParticles(dt, state.gravity);
    return;
  }

  state.elapsed += dt;
  state.flip = Math.max(0, state.flip - dt);

  if (intent.wheel) selectSlot(wrapSlot(state.slot + Math.sign(intent.wheel)));
  if (intent.slot) selectSlot(intent.slot);
  if (intent.flip) tryFlip();

  player.step(dt, world, { move: intent.move, jump: intent.jump });
  if (player.jumped && !quiet) sfx.play('jump');
  if (player.landed) {
    const feetY = player.gravity > 0 ? player.bottom : player.top;
    renderer.spawnDust(player.x, feetY, Math.round(3 + player.landImpact * 5));
  }
  footfall(dt);

  if (intent.mine) handleMining(dt, intent.target);
  else {
    state.mineKey = -1;
    state.mineProgress = 0;
  }
  if (intent.place) tryPlace(intent.target);
  state.nearAnchor = nearAnchor();
  if (intent.deliver) deliverLumen();

  if (state.mode === 'play') {
    world.update(dt, player.supportCells(), { x: player.x, y: player.y }, player.bodyCells());
    drainEvents();
  }
  renderer.updateParticles(dt, state.gravity);

  state.warn = world.countCrumbleNear(player.x, player.y, 7);
  updateTarget(intent.target);
  checkOutcome();
}

// --------------------------------------------------------------- shot staging

const NEUTRAL = {
  move: 0,
  jump: false,
  flip: false,
  restart: false,
  start: false,
  deliver: false,
  mine: false,
  place: false,
  slot: 0,
  wheel: 0,
  target: null,
};

function advance(count, script) {
  for (let i = 0; i < count; i++) {
    if (state.mode === 'win' || state.mode === 'fall') return;
    const partial = script ? script(i) : null;
    stepSim(STEP, partial ? Object.assign({}, NEUTRAL, partial) : NEUTRAL);
  }
}

function walkToX(targetX, maxSteps = 360) {
  let stall = 0;
  let last = player.x;
  for (let i = 0; i < maxSteps && Math.abs(player.x - targetX) > 0.45; i++) {
    const dir = player.x < targetX ? 1 : -1;
    advance(1, () => ({ move: dir, jump: stall > 18 }));
    if (Math.abs(player.x - last) < 0.0005) stall++;
    else stall = 0;
    last = player.x;
    if (stall > 70) break;
  }
}

function mineCell(cell, ticks = 60) {
  for (let i = 0; i < ticks; i++) {
    if (!isMineableType(world.get(cell.x, cell.y))) return;
    advance(1, () => ({ mine: true, target: { x: cell.x, y: cell.y } }));
  }
}

/** Empty cells under ceiling moss that the body is not standing in. */
function ceilingSeedSpots(limit = 8) {
  const spots = [];
  const cx = Math.floor(player.x);
  const cy = Math.floor(player.centerY ?? player.y);
  for (let x = cx - 6; x <= cx + 6; x++) {
    for (let y = cy - 2; y <= cy + 3; y++) {
      if (world.get(x, y) !== T.AIR) continue;
      if (world.get(x, y - 1) !== T.SALT) continue;
      if (player.overlapsCell(x, y)) continue;
      if (!player.canReach(x, y)) continue;
      const dx = x + 0.5 - player.x;
      const dy = y + 0.5 - player.y;
      spots.push({ x, y, d: dx * dx + dy * dy });
    }
  }
  spots.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
  return spots.slice(0, limit);
}

function plantAt(spot) {
  if (!spot) return false;
  if (state.inv.seed <= 0) return false;
  const previous = state.slot;
  state.slot = 2;
  const ok = tryPlace({ x: spot.x, y: spot.y });
  state.slot = previous;
  return ok;
}

function settleGrounded(limit = 360) {
  for (let i = 0; i < limit; i++) {
    advance(1);
    if (player.grounded && i > 4) return true;
  }
  return false;
}

/**
 * Mine the one lumen in the rooted shell, walk back to the anchor and deposit
 * it. Every part of this goes through the real step function — walking, mining,
 * inventory and E — so the staged run has earned its beacon progress.
 */
function stageFirstDeposit() {
  const rootLumen = world.mineableNear(player.x, player.y, T.LUMEN, 14);
  if (!rootLumen) return false;

  walkToX(rootLumen.x + 0.5, 420);
  mineCell(rootLumen, 80);

  walkToX(world.anchor.x - 1.4, 420);
  if (!nearAnchor()) walkToX(world.anchor.x + 1.4, 180);
  if (!nearAnchor()) {
    advance(20, () => ({ jump: true }));
    walkToX(world.anchor.x - 1.2, 120);
  }
  advance(1, () => ({ deliver: true }));
  return state.charge > 0;
}

/** A real mid-run state on the hanging island's underside, left running. */
function stagePlayRun() {
  resetRun(seedValue);
  stageFirstDeposit();

  if (state.gravity > 0) tryFlip();
  settleGrounded(420);

  // A bridge in two passes: two grown blocks, then a fresh sprout beside them.
  const first = ceilingSeedSpots(10);
  let planted = 0;
  for (const spot of first) {
    if (planted >= 2) break;
    if (plantAt(spot)) planted += 1;
  }
  advance(84);
  const second = ceilingSeedSpots(8);
  if (second.length > 0) plantAt(second[0]);
  advance(28);

  // Carry one lumen down from the ceiling.
  const lumen = world.mineableNear(player.x, player.y, T.LUMEN, PLAYER.reach - 0.2);
  if (lumen) mineCell(lumen, 70);

  advance(4);
}

function stageStart() {
  resetRun(seedValue);
  // The title sits over the live seeded world, not a fresh run: no HUD, no clock.
  state.mode = 'title';
  state.elapsed = 0;
  state.frozen = true;
  renderer.snapTo(WORLD_W / 2, 117);
}

function stagePlay() {
  stagePlayRun();
  state.frozen = true;
  renderer.snapTo(player.x, player.y);
}

function walkOff(dir, limit) {
  let guard = 0;
  while (state.mode === 'play' && guard < limit) {
    advance(6, () => ({ move: dir, jump: true }));
    guard += 6;
  }
}

function stageEnd() {
  stagePlayRun();

  // Come back down, hand the lumen over, then walk off the rooted rim into the brine.
  if (state.gravity < 0) tryFlip();
  settleGrounded(480);
  if (nearAnchor() && state.inv.lumen > 0) advance(1, () => ({ deliver: true }));

  let guard = 0;
  while (state.mode === 'play' && guard < 420) {
    advance(4, () => ({ move: 1 }));
    guard += 4;
  }
  if (state.mode === 'play') walkOff(-1, 1200);
  if (state.mode === 'play') walkOff(1, 1800);
  if (state.mode === 'play') {
    // Last resort: step off any edge into the sea.
    walkOff(state.gravity > 0 ? -1 : 1, 900);
  }

  state.frozen = true;
  renderer.snapTo(player.x, player.y);
}

function stageShot(name) {
  quiet = true;
  sfx.mute();
  if (name === 'start') stageStart();
  else if (name === 'play') stagePlay();
  else stageEnd();
  quiet = false;
  hud.clearToasts();
  hud.sync(state);
}

// ---------------------------------------------------------------------- frame

function readIntent() {
  const raw = input.read();
  let target = null;
  if (raw.pointer) target = renderer.cellAt(raw.pointer.x, raw.pointer.y);
  return {
    move: raw.move,
    jump: raw.jump,
    flip: raw.flip,
    restart: raw.restart,
    start: raw.start,
    deliver: raw.deliver,
    mine: raw.mine,
    place: raw.place,
    slot: raw.slot,
    wheel: raw.wheel,
    target,
  };
}

let lastFrame = performance.now();
let accumulator = 0;

/** Focus loss pauses the clock instead of injecting one giant step. */
function pauseClock() {
  accumulator = 0;
  lastFrame = performance.now();
}

window.addEventListener('blur', pauseClock);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseClock();
});

function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;

  if (!state.frozen) {
    accumulator += dt;
    let steps = 0;
    while (accumulator >= STEP && steps < MAX_CATCHUP_STEPS) {
      stepSim(STEP, readIntent());
      input.endStep();
      accumulator -= STEP;
      steps += 1;
    }
    if (steps === MAX_CATCHUP_STEPS) accumulator = 0;
  } else {
    input.endStep();
  }

  renderer.follow(player.x, player.y, dt, state.snapCam || state.frozen);
  state.snapCam = false;
  hud.sync(state);
  renderer.draw(world, player, state, state.target);
  window.requestAnimationFrame(frame);
}

// ----------------------------------------------------------------------- boot

world = new World(state.seed);
player.reset(world.spawn.x, world.spawn.y);
renderer.snapTo(player.x, player.y);

if (shotName) {
  stageShot(shotName);
  renderer.draw(world, player, state, state.target);
  hud.sync(state);
  window.__shotReady = true;
  document.body.dataset.shotReady = 'true';
  document.body.dataset.shot = shotName;
} else {
  state.mode = 'title';
  hud.sync(state);
  renderer.snapTo(WORLD_W / 2, 117);
  renderer.draw(world, player, state, null);
}

window.requestAnimationFrame(frame);
