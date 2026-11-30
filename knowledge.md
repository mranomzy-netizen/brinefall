# Brinefall — project knowledge

## What this is
A 2D canvas block sandbox entry for make.fun's `make-minecraft-01` bounty. Three mechanics in one
loop: **flip gravity** onto an upside-down island, **plant seeds that grow into solid blocks**, and
**islands whose exposed rims crumble**. Mine lumen from the hanging island and deposit it at the
rooted island's anchor (`E`) to win; brine or open sky is a fall.

Static browser game, no build step, no framework, no libraries, no network requests at runtime.

## Layout
```
game/index.html   canvas, HUD markup (lumen/time/warnings, gravity/carried/seeds, slots), screens, CSS
game/main.js      boot, run state, fixed-step loop (STEP = 1/60), ?shot= staging, window.__shotReady
game/world.js     block table + tuning (incl. DELIVER_RANGE), seeded PRNG, islands, growth, anchoring, crumble
game/player.js    body, gravity-relative movement, AABB collision, flip, reach, bodyCells/supportCells
game/input.js     keyboard/pointer → one intent per step; edges cleared by endStep()
game/render.js    sky, brine, blocks, sprouts, debris, beacon, player, gravity-up veil, target glyphs
game/hud.js       DOM HUD, gravity indicator, carried lumen, inventory, deposit prompt, end screen
game/audio.js     WebAudio cues (no-op headless / ?shot); mute() in staged scenes
screenshots/      three real browser JPEGs; 1-cover.jpg is the cover
shots.json        ?shot query behind each screenshot, cover order
main.ts           hand-in: preflight (modules + screenshots + shots.json), clean output, copy, dossier.json
serve.ts          dev-only static server for game/ (GET/HEAD, --port, HOST)
vendor/makefun-game.ts   kit's dossier library — byte-identical copy, never edit
```

`game/world.js` is the single source of truth for block types and constants; import them, don't
duplicate. Simulation modules (`world`, `player`) never touch the DOM. `main.js` owns the one run
state; the other modules exchange plain objects with it.

## Commands
```sh
node serve.ts                    # http://localhost:8080 (--port N optional)
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # build dossier into out/
node --check game/*.js           # syntax check every module (Node 22 detects ESM)
```
There is no `package.json`, no install, no test or lint config. Verification is browser play plus
the dossier build.

`main.ts` refuses a missing module, a screenshot count outside 3–4, or a `shots.json` that does not
name exactly the files on disk in order, before writing anything. It then deletes `out/game`,
`out/screenshots` and `out/dossier.json` before copying, so repeated local runs match the gate's
fresh `/output`.

## Staged screenshots
`?shot=start|play|end&seed=7` (default seed when omitted). Each scene replays the real step
function with synthetic intents — never fake a frame. When the first complete frame is drawn — world,
then HUD sync — `main.js` sets `window.__shotReady = true` and `data-shot-ready` on `<body>`.
Capture only after that flag is observed, at 1280×720+, then check every image by eye. Keep
`shots.json` in step with the files; `main.ts` enforces it.

## Constraints and gotchas
- **Kit is read-only:** never edit anything under `../make-minecraft-01-kit` or `vendor/`.
- **Determinism:** no `Math.random`, `Date.now`, or wall-clock in simulation. All randomness comes
  from the seeded PRNG (`mulberry32` / `hash2`); the step count is the only clock. Render effects use
  `state.tick` and `hash2` only.
- **Out-of-bounds** goes through `world.get`, which returns `AIR` outside the grid — no ad-hoc
  bounds checks in `player.js`.
- **Both edges are open sky:** crossing either one is a fall, named with its cause. Clamp the
  camera, never the player.
- **Collision is velocity-based**, with no hardcoded floor: standing on a ceiling sets the same
  grounded state as a floor. Flipping inside a solid is refused.
- **Recompute anchoring** (flood fill from core, `Int32Array` queue) after every mine, place,
  growth and crumble. `core` never crumbles, nor a block supporting the player. Caps:
  `MAX_ACTIVE_CRUMBLE` 8, `MAX_CRUMBLE_PER_STEP` 2, `MAX_GROWING_PER_ISLAND` 12. Warnings start
  nearest the player (ties by cell index).
- **Growth waits for the body:** a sprout at maturity whose cell overlaps the player keeps a 0.05 s
  timer instead of becoming solid inside them. Mining a sprout refunds exactly one seed; growth
  never overwrites a solid cell.
- **HUD elements are optional-guarded:** `hud.js` looks each id up once and skips a missing one, so
  trimming the page cannot crash the loop. `#carry` shows lumen in hand.
- **Input:** clear the mouse target on canvas leave/cancel, suppress context menu, ignore key
  repeats for flip/jump/deposit, pause the clock and clear held keys on blur or tab hide, and refit
  the canvas on resize without changing world coordinates.
- **No dead ends:** win and fall screens restart on `R`, `Enter` or a click; the title is always
  reachable by restart.
- **Dossier:** `out/` is build output and stays uncommitted; never hand-edit `dossier.json`, rebuild
  it. Caps in `main.ts`: ≤4 screenshots at ≤256 KiB each, ≤993 files / 48 MiB under `game/`, small
  `game/index.html`, screenshot names restricted to `[A-Za-z0-9._-]`.
- **Recording rules** (see `AGENTS.md` §8): keep the Freebuff recording running through build,
  screenshots and commit; never `/new` mid-session; never `--instructions none`.

## Verification recipe
Run from the repository root; put throwaway scripts outside the commit and delete them.

```sh
node --check game/*.js
mkdir -p /tmp/brinefall-check
# a temp .mjs importing ./game/world.js and ./game/player.js:
#   - two 600-tick runs at seed 7, hashing cells + sorted grow/crumble entries + player body
#   - plant on salt-moss, step past GROW_TIME, assert grown && anchored
#   - assert a sprout under an occupied set waits, then matures when clear
#   - assert the 13th plant on one island is refused
node /tmp/brinefall-check/sim.mjs
mkdir -p /tmp/bf-out1 /tmp/bf-out2
MAKEFUN_OUTPUT_DIR=/tmp/bf-out1 node main.ts
MAKEFUN_OUTPUT_DIR=/tmp/bf-out2 node main.ts
sha256sum /tmp/bf-out1/dossier.json /tmp/bf-out2/dossier.json   # identical
# screenshot check: 3 files, JPEG, ≤256 KiB, long side ≤1280, short side ≥480
rm -rf /tmp/bf-out1 /tmp/bf-out2 /tmp/brinefall-check out
git status --short   # out/ must not appear
```

Eyes (or a Playwright-driven Chromium against `node serve.ts`) capture each `?shot=` URL only after
`window.__shotReady`, at 1280×720 with a device scale of 1, then write JPEGs under `screenshots/`
and keep `shots.json` in the same order.
