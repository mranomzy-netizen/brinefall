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
const DELIVER_RANGE = 2.6;

const params = new URLSearchParams(window.location.search);
const shotParam = params.get('shot');
const shotName = shotParam === 'start' || shotParam === 'play' || shotParam === 'end' ? shotParam : null;
const parsedSeed = Number.parseInt(params.get('seed') ?? '', 10);
const seedValue = Number.isFinite(parsedSeed) ? Math.abs(parsedSeed) % 1000000 : 7;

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
  target: null,
  nearAnchor: false,
  frozen: false,
  snapCam: true,
};

let quiet = false;

// ------------------------------------------------------------------- utilities

const clampSeed = (value) => (Number.isFinite(value) ? Math.abs(value) % 1000000 : 7);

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
  state.warn = 0;
  state.target = null;
  state.nearAnchor = false;
  state.frozen = false;
  state.snapCam = true;
  renderer.particles.length = 0;
  renderer.pulse = 0;
  renderer.snapTo(player.x, player.y);
  hud.clearToasts();
  if (announce) say('Dive up: the ceiling is the floor');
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

  // A block in the body would push the player through geometry or wedge them in.
  if (player.overlapsCell(x, y)) {
    say('Too close to place');
    return false;
  }

  if (state.slot === 1) {
    if (state.inv.shale <= 0) {
      say('No shale left');
      return false;
    }
    if (!world.place(x, y, T.SHALE)) {
      say('Needs a solid edge');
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
      return false;
    }
    if (!world.plantSeed(x, y)) {
      say('Seeds need salt-moss');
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
  }
  state.mineProgress += dt;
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
    if (state.inv.lumen > 0) say('Carry lumen to the anchor');
    return;
  }
  if (state.inv.lumen <= 0) {
    say('No lumen to deposit');
    return;
  }
  state.inv.lumen -= 1;
  state.charge += 1;
  renderer.pulse = Math.max(renderer.pulse, 0.6);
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
    if (state.slot !== 3 && player.overlapsCell(target.x, target.y)) kind = 'blocked';
    else if (state.slot === 2 && world.touchesMoss(target.x, target.y)) kind = 'seed';
    else if (state.slot === 1 && world.touchesSolid(target.x, target.y)) kind = 'place';
  }
  state.target = { x: target.x, y: target.y, kind };
}

function checkOutcome() {
  if (state.mode !== 'play') return;
  if (player.y > WORLD_H + 2) return finish('fall', 'Dropped past the rooted island into open sky');
  if (player.y < -3) return finish('fall', 'Fell up past the hanging island');
  if (player.x < -4 || player.x > WORLD_W + 4) return finish('fall', 'Drifted out of the slice');
  const cx = Math.floor(player.x);
  const cy = Math.floor(player.bottom);
  if (world.isBrine(cx, cy)) finish('fall', 'The brine closed over you');
}

function drainEvents() {
  for (const event of world.events) {
    if (event.kind === 'crumbling') {
      renderer.spawnBurst(event.x + 0.5, event.y + 0.5, event.block, 5);
      if (!quiet) sfx.play('crumble');
    } else if (event.kind === 'crumbled') {
      renderer.spawnBurst(event.x + 0.5, event.y + 0.5, event.block, 18);
    } else if (event.kind === 'mined') {
      renderer.spawnBurst(event.x + 0.5, event.y + 0.5, event.block, 9);
    } else if (event.kind === 'grown') {
      renderer.spawnBurst(event.x + 0.5, event.y + 0.5, T.GROWN, 10);
      if (!quiet) sfx.play('grow');
    }
  }
  world.events.length = 0;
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
    // A live, drifting world behind the title; nothing the player owns erodes.
    world.update(dt, new Set(), { x: player.x, y: player.y });
    drainEvents();
    renderer.updateParticles(dt, 1);
    return;
  }

  if (state.mode === 'win' || state.mode === 'fall') {
    // A click or Enter on an end screen is the same way forward as R.
    if (intent.start) {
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

  if (intent.mine) handleMining(dt, intent.target);
  else {
    state.mineKey = -1;
    state.mineProgress = 0;
  }
  if (intent.place) tryPlace(intent.target);
  state.nearAnchor = nearAnchor();
  if (intent.deliver) deliverLumen();

  world.update(dt, player.supportCells(), { x: player.x, y: player.y }, player.bodyCells());
  drainEvents();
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

function plantNearby(limit, blocked) {
  let planted = 0;
  const spots = world.seedSpotsNear(player.x, player.y - 1.5, 8, 10, blocked);
  const previous = state.slot;
  state.slot = 2;
  for (const spot of spots) {
    if (planted >= limit) break;
    if (!player.canReach(spot.x, spot.y)) continue;
    if (blocked && blocked.has(spot.y * WORLD_W + spot.x)) continue;
    if (tryPlace({ x: spot.x, y: spot.y })) planted += 1;
  }
  state.slot = previous;
  return planted;
}

/** The lowest lumen in the hanging shell, so it can be reached from the ceiling. */
function hangingLumen() {
  let best = null;
  for (let y = 0; y < WORLD_H / 2; y++) {
    for (let x = 0; x < WORLD_W; x++) {
      if (world.get(x, y) !== T.LUMEN) continue;
      const near = Math.abs(x + 0.5 - WORLD_W / 2);
      if (!best || y > best.y || (y === best.y && near < best.near)) {
        best = { x, y, near };
      }
    }
  }
  return best;
}

/**
 * Mine the one lumen in the rooted shell and carry it to the anchor. Every part
 * of this uses the real step function — walking, mining, inventory and E — so
 * the staged run has genuinely earned its first point of beacon progress.
 */
function stageFirstDeposit() {
  const rootLumen = world.mineableNear(player.x, player.y, T.LUMEN, 12);
  if (!rootLumen) return;

  let guard = 0;
  while (!player.canReach(rootLumen.x, rootLumen.y) && guard < 240) {
    const dir = rootLumen.x + 0.5 > player.x ? 1 : -1;
    advance(1, () => ({ move: dir }));
    guard++;
  }
  advance(30, () => ({ mine: true, target: { x: rootLumen.x, y: rootLumen.y } }));

  guard = 0;
  while (!nearAnchor() && guard < 240) {
    const dir = world.anchor.x > player.x ? 1 : -1;
    advance(1, () => ({ move: dir }));
    guard++;
  }
  advance(1, () => ({ deliver: true }));
}

function stageStart() {
  resetRun(seedValue);
  player.reset(world.spawn.x, 104);
  tryFlip();
  advance(150);
  state.mode = 'title';
  state.frozen = true;
  renderer.snapTo(player.x, player.y - 6);
}

/** A real mid-run state on the hanging island's underside, left running. */
function stagePlayRun() {
  resetRun(seedValue);
  stageFirstDeposit();
  const lumen = hangingLumen();
  player.reset(lumen ? lumen.x + 2 : world.spawn.x, 104);
  tryFlip();
  advance(190);

  plantNearby(2, player.supportCells());
  advance(84);

  const grown = world.mineableNear(player.x, player.y, T.GROWN, 4.6);
  if (grown) advance(24, () => ({ mine: true, target: { x: grown.x, y: grown.y } }));

  plantNearby(1, player.supportCells());

  if (lumen && player.canReach(lumen.x, lumen.y)) {
    advance(32, () => ({ mine: true, target: { x: lumen.x, y: lumen.y } }));
  }

  advance(16, () => ({ move: -1 }));
  advance(10, () => ({ move: 0 }));
}

function stagePlay() {
  stagePlayRun();
  state.frozen = true;
  renderer.snapTo(player.x, player.y - 1.5);
}

/** True when the player has open air under their feet, not a drip to stand on. */
function clearDropBelow() {
  const x = Math.floor(player.x);
  const y = Math.floor(player.bottom) + 1;
  return !world.solid(x, y) && !world.solid(x, y + 1) && !world.solid(x, y + 2);
}

function stageEnd() {
  stagePlayRun();

  // Step clear of any drip, flip back down, then walk off the rooted rim.
  let guard = 0;
  while (guard < 240 && !clearDropBelow()) {
    advance(8, () => ({ move: 1 }));
    guard += 8;
  }

  tryFlip();
  advance(300);

  guard = 0;
  while (state.mode === 'play' && guard < 900) {
    advance(4, () => ({ move: 1 }));
    guard += 4;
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
    while (accumulator >= STEP && steps < 5) {
      stepSim(STEP, readIntent());
      input.endStep();
      accumulator -= STEP;
      steps += 1;
    }
    if (steps === 5) accumulator = 0;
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
  window.__shotReady = true;
  document.body.dataset.shotReady = 'true';
  document.body.dataset.shot = shotName;
  hud.sync(state);
} else {
  state.mode = 'title';
  hud.sync(state);
  renderer.draw(world, player, state, null);
}

window.requestAnimationFrame(frame);
