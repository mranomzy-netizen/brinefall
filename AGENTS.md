# AGENTS.md — Brinefall (make-minecraft-01)

The build guide for this entry. Read it before writing code and keep it true as the game changes.

Repository root: this directory (the recorded checkout). The kit at `../make-minecraft-01-kit`
is read-only reference: never edit, move or delete anything in it.

Init has already run here, in this session, before any game file was written. Anchor:
`e25a95db6da7c8302522039fa146c9f4b65f0d1e` (drand round 34368388). The root commit holds only
`.makefun/freshness.json`; the next commit adds `LICENSE`; every later commit builds on them. Do
not re-run init and do not rewrite history.

**Blocks and vocabulary used throughout:** `core` (unbreakable anchor), `shale` (common solid),
`salt-moss` (living surface that accepts seeds), `seed` (growing, non-solid), `grown` (matured
seed block), `lumen` (glowing score block), `brine` (a liquid region, not a block). Anything else
is air.

## 1. Game Concept & Core Twist

**Brinefall** is a 2D canvas block sandbox set in one vertical slice of a drowned sky: a rooted
island near the bottom, an upside-down island hanging from the top, and brine-fog between them. A
run is untimed and ends in a win or a fall.

Three genre rules are bent into one mechanic, not three decorations:

1. **Gravity flips.** Gravity points down by default and can be flipped to point up. Flipping drops
   the player upward onto the hanging island's underside, where the ceiling is the floor and every
   jump pushes away from it. Friction, camera feel and the safe direction all invert, so the same
   layout is a floor one moment and a void the next.
2. **Seeds grow into blocks.** A seed planted on salt-moss sprouts into a solid grown block. It is
   the only material created from nothing, so building outward means planting and waiting while
   gravity works against the build.
3. **Islands crumble at their edge.** Exposed rim blocks weaken, shake, and fall away. Extending a
   platform is a race: new blocks must anchor back to the island core before the rim under them
   gives way.

The loop: flip up, mine lumen from the hanging island's shell, plant seeds to bridge and extend,
flip back before the edge collapses under you, and press `E` at the anchor on the rooted island to
deposit each lumen. The beacon is the win; brine and open sky are the fall.

Tone: cold salt, bioluminescence, leaking sky. Original names, blocks, palette and sound only —
nothing borrowed from Minecraft or any other game.

What a good build is: an anchored platform that survives a full flip cycle, a lumen route that
pays for itself in seeds, and a run that gets harder as the rims eat inward.

## 2. Architecture & File Layout

Everything the browser runs is static under `game/`: no build step, no bundler, no framework, no
network request. Every reference is a path inside `game/` or a `data:` URI.

```
game/
  index.html            full-viewport canvas, HUD mount, title/end screens, entry (./main.js)
  main.js               boot, run rules, fixed-step loop, ?shot= staging, window.__shotReady
  world.js              block table, seeded PRNG, both islands, growth, anchoring, crumbling
  player.js             body, gravity-relative movement, AABB collision, flip, reach
  input.js              keyboard and pointer, reported as one intent per step
  render.js             sky, brine, blocks, sprouts, debris, gravity veil and player on the canvas
  hud.js                DOM HUD, gravity indicator, inventory, deposit prompt and overlay screens
  audio.js              zero-asset WebAudio cues; no-op in headless and ?shot runs
screenshots/            3 real browser JPEGs (section 6)
shots.json              the scene behind each screenshot, in cover order
knowledge.md            concise project facts, commands and gotchas for later sessions
main.ts                 hands the entry in: checks, cleans, copies game/ and screenshots/, writes dossier.json
serve.ts                dev-only static server for game/
vendor/makefun-game.ts  the kit's dossier library, byte-identical, never edited
```

Layout rules:

- One clear responsibility per file, and names say what a thing does: the judge reads an outline of
  declarations, not the code.
- No external libraries. If one ever becomes necessary it goes in as `game/vendor/<name>.min.js`
  and nowhere else; nothing else lives under `vendor/`.
- Simulation modules (`world`, `player`) never touch the DOM. Only `render`, `hud`, `input` and
  `main` read or write browser state; `main` owns the run state and passes plain objects around.
- `world.js` also holds the constants the other modules import, so there is exactly one block table
  and one set of tuning values.
- One game object, created and owned by `main.js`; modules exchange plain data. The only global is
  `window.__shotReady`.

## 3. Simulation & Physics Rules

The simulation advances on a fixed step (`STEP = 1/60`), accumulated from real time in `main.js`,
so equal inputs at equal seeds give equal frames.

**Grid.** `WORLD_W` × `WORLD_H` square cells, `(0,0)` top-left, `y` growing downward whatever
gravity is. Outside the grid is void. The camera follows the player with a clamped dead zone.

**Gravity flip.**

- One world gravity sign, `+1` down or `-1` up, owned by the run and mirrored in the HUD.
- Flip on `F`/`Shift` when the `PLAYER.flipCooldown` (`0.36 s`) has expired and the player is not
  inside a solid cell. Confirm it with a screen pulse, a gravity arrow shift and a sound cue.
- Gravity accelerates the player along `sign` to a capped terminal velocity. Jump pushes opposite
  gravity, with the same coyote time and jump buffer in both orientations.
- Gravity is the world's: particles follow it. Blocks that give way are removed with a debris
  burst; placed and grown blocks are static and never fall.
- The flip is symmetric — same keys, same jump, same feel. There is no inverted-controls penalty,
  and no flip charge to ration: the difficulty is the world, not the button.

**Seed growth.**

- A seed may be placed only into an empty cell adjacent to salt-moss, and only from carried seeds.
- A planted seed runs `GROW_TIME` (1.2 s) as a visible, pass-through sprout. Mining it
  cancels growth and returns the seed.
- On maturity it becomes a solid `grown` block at that cell: mineable, and equal to any solid for
  support. Growth never overwrites a solid cell, and a sprout whose cell the player's body still
  overlaps holds at its last moment (rechecked every 0.05 s) until the body clears.
- Growth is strictly local — one seed, one block, no spread. `MAX_GROWING_PER_ISLAND` (12) caps
  concurrent sprouts on each island so the world cannot be flooded.
- Mining a grown block returns one seed, making a kept platform slowly renewable. That is the
  intended economy, not an exploit.

**Edge crumbling.**

- Each island has a `core` at its centre. Every other block is anchored (connected to the core
  through solid four-neighbour chains) or unanchored.
- An unanchored block with any open face is a rim block; an anchored one needs an open horizontal
  face and an open vertical face. It starts a `CRUMBLE_TIME` (3.4 s) timer, shakes with a whole-cell
  warning outline, then is removed with a debris burst.
- Re-anchoring resets the timer. Rebuilding under a rim before it expires saves it — that is what
  makes fast planting feel good. Grown and placed blocks are re-anchored when they are created, so
  a bridge tied back to a core never crumbles.
- A block the player is standing on or directly under never crumbles on the tick the player enters
  it; the timer is at least `CRUMBLE_TIME`, `MAX_ACTIVE_CRUMBLE` (8) blocks warn at once, warnings
  start with the nearest rim (ties by cell index), and at most `MAX_CRUMBLE_PER_STEP` (2) let go per
  step.
- Erosion moves from rim inward and stops at anchored mass, so islands wear away during a run but
  never dissolve.

**Mining and placing.**

- Left mouse mines the targeted cell when it is within `REACH`, not `core`, and mineable. Mining
  takes a per-block hardness time with a crack overlay.
- Right mouse places the selected carried block into an empty targeted cell within `REACH` that
  does not overlap the player and touches a solid neighbour. Seeds follow the salt-moss rule.
- Mined blocks go to a one-row inventory shown in the HUD; number keys `1`–`3` and the wheel select
  a slot. A target that overlaps the player's body is never placed into.
- `core` is never mineable. Brine is a region, not a block: it cannot be placed or mined.

**Win and fall.**

- Lumen is carried in the inventory. Only one starts in the rooted shell; the other seven must be
  mined above and carried down. Press `E` within `DELIVER_RANGE` of the anchor at the rooted island's
  core to deposit one lumen; a HUD prompt appears when the action is available.
- **Win:** charge reaches `LUMEN_GOAL` (8). The win screen shows time, lumen, blocks placed, and
  restart.
- **Fall:** touching brine or leaving the world through either open edge. Falling debris is only a
  visual burst; it does not damage the player. The fall screen names the cause, with the same stats
  and restart.
- Restart returns to a fresh run on the same seed; `R`, `Enter` or a click restarts from either
  end screen. No dead ends, no soft locks: every state has a way forward.

## 4. Controls, HUD & Screenshot Scenes

| Input | Action |
| --- | --- |
| `A`/`D` or `←`/`→` | walk left/right |
| `Space`, `W` or `↑` | jump away from the current floor |
| `F` or `Shift` | flip gravity |
| Left mouse | mine the targeted cell |
| Right mouse | place the selected block |
| `E` | deposit lumen when near the anchor |
| `1`–`3`, wheel | select inventory slot |
| `R` | restart (any time, and from win/fall) |
| `Enter` or click | start from the title; restart from win/fall |

The pointer maps through the camera to a grid cell, and the targeted cell is outlined, so mining
and placing always act where the cursor is.

**HUD.** Top-left: `Lumen n/8`, the run timer, an edge-warning line and a deposit prompt. Bottom-left:
inventory row with counts and the selected slot. Top-right: gravity arrow pointing along gravity,
lumen carried in hand, and a seed counter. Centre: short transient messages ("Lumen +1", "Edge
giving way"). While gravity points up the canvas adds a cool veil and rising streaks, so the
inversion reads before the arrow does. The HUD is a DOM overlay styled in `index.html` and updated
in `hud.js`; every element lookup is guarded, so a trimmed page cannot crash the loop. The canvas
world stays at a fixed logical scale so screenshots remain legible.

**Screens.** Title: name, one-line premise, control hint, "Press Enter", over a live drifting
version of the seeded world. The run counters and the body are hidden there, so the card owns the
frame. Play: world and HUD. Win/Fall: stats, one-line cause and "Press R or
click to run again"; the end screen takes the same restart from either input.

**Screenshot scenes.** `main.js` reads `?shot=start|play|end&seed=N`:

- `start` — title screen over the seeded world.
- `play` — staged mid-run: player at or just after a flip near the hanging island, seeds growing, a
  grown-block bridge under construction, lumen held, a visibly crumbling rim, HUD at partial
  progress.
- `end` — a resolved run: the win screen when the staged run lights the beacon, otherwise the fall
  screen with its cause. Pick the variant on purpose so the shot shows a real outcome.
- `seed=N` fixes the world; without it the seed is a fixed default, never random.

Staging reuses the real rules: `main.js` resets to the seed, sets the mode, then feeds synthetic
intents through the same step function the game uses. No scene may skip physics, growth or
crumbling to fake a frame.

When the first complete frame of a staged scene has been drawn (world, then HUD), `main.js` sets
`window.__shotReady = true` and `data-shot-ready` on `<body>`. Nothing else sets that flag; a normal
play session leaves it false. Because the step is fixed and the seed is fixed, re-shooting the same
build gives the same frame.

## 5. Build & Iterative Workflow Rules

- **Write complete files, one message each.** No diffs, patches or "rest unchanged" stubs. A file
  is written whole, and a rewrite is written whole again.
- **Revise in rounds.** Draft, play, then rewrite what is wrong. Counted files should reach final
  content across at least two passes; this document was written the same way.
- **Keep the kit untouched.** Nothing under the kit directory is edited. `vendor/makefun-game.ts`
  is a byte-identical copy of the starter's; drift there fails the dossier check. `main.ts` and
  `serve.ts` are written here in-session, not copied from the starter.
- **Stay inside the hand-out rules.** `game/` is plain files (no symlinks), comfortably inside the
  count and size caps, with a small `game/index.html`. Nothing outside `game/vendor/` is minified
  or generated elsewhere.
- **Work the loop, not the wish list.** Add one mechanic, verify it in the browser, then polish.
  One world, a handful of block kinds. Polish beats features.
- **Verify before claiming.** "Working" means served and played. "Screenshot ready" means
  `window.__shotReady` was observed. Say what was checked and what was not.

## 6. Screenshot Capture Plan

`screenshots/` holds 3 or 4 JPEGs, each a real render of this game running in desktop Chrome at
`http://localhost:8080` — never edited, composited, cropped or borrowed. The first by filename is
the cover and carries the most weight with the judge.

| File | Scene | What it must show |
| --- | --- | --- |
| `1-cover.jpg` | `?shot=play&seed=7` | The cover: the twist at work, player on the hanging island's underside mid-flip, growing seeds and a grown bridge, crumbling rim, carried lumen in the HUD |
| `2-title.jpg` | `?shot=start&seed=7` | Brinefall's title, premise line, control hint |
| `3-end.jpg` | `?shot=end&seed=7` | A real outcome — a fall with its cause — and stats |

Rules for capture:

- Capture only after `window.__shotReady` is true; that is what the flag is for.
- Desktop Chrome window at 1280×720 or larger, zoom 100%, no devtools, no other tabs on screen.
- Long side at most 1280 px, short side at least 480 px, each file at most 256 KiB, names using
  letters, digits, `.`, `_`, `-` only.
- Keep `shots.json` in step with the files: one entry per screenshot, `name` and `query`, in the
  same order. A screenshot whose scene is not in `shots.json` is a lie about the code. `main.ts`
  refuses the hand-in when the manifest and the folder disagree.
- Look at every image before committing. If the HUD is unreadable, the twist is invisible, or the
  frame looks like a plain sandbox, re-stage the scene rather than shipping it.

## 7. Dossier & Output Pipeline

`main.ts` (Node 22/26, standard library only, at the repository root) is the hand-in: it checks
that `index.html` and the seven modules are present, that `screenshots/` holds 3 or 4 images, and
that `shots.json` names exactly those images in order with a `?shot=` query; it clears `game/`,
`screenshots/` and `dossier.json` from the output directory, copies both trees in, and writes
`dossier.json` through `buildDossier` from `vendor/makefun-game.ts`. The clean copy makes
a local rerun byte-identical to the gate's fresh `/output`.

Run it exactly as the kit does:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`MAKEFUN_OUTPUT_DIR` stands in for `/output` outside the grader; inside it, `/output` is the
target. Keep the two runs byte-identical: no timestamps, no host paths, no object-key ordering that
depends on the filesystem, and file traversal sorted.

Before a commit that touches `game/`, `screenshots/`, `main.ts` or `vendor/`:

1. Run the command above.
2. Check `out/dossier.json` exists and is plausible: a Game block with Source files, Vendored files
   (none, or the vendored `*.min.js`), Assets and Totals, then the sources — `index.html` first,
   the modules in load order, then the rest.
3. Confirm the dossier lists every module under `game/` and none of the dev-only files.
4. Confirm `out/` holds `game/` and `screenshots/` with no extra files, and that the total is far
   below the 64 MiB and 1,000-entry caps.

`out/` is build output and stays uncommitted. The dossier is verified by the gate, never by hand-
editing it: build it again, do not patch it.

## 8. Recording & Compliance Guardrails

The entry is only valid if its Freebuff recording is clean. These are hard rules, not preferences.

- **Keep the recording running** until the build is committed and the screenshots are taken. It
  starts before any code is written and is stopped only when the work is ready to submit, with
  `node cli/makefun.mjs record --stop --competition make-minecraft-01` (or Ctrl-C in its terminal).
  An agent that stops it early cannot restart the same witnessed session.
- **Never open `/new` inside a running Freebuff session.** A chat begun with `/new` records no
  system prompt, so it cannot be shown to be Freebuff and is refused. Start a fresh Freebuff for
  each session instead.
- **Never pass `--instructions none`.** This repository contains `AGENTS.md`, so instruction files
  are found and the site rejects a run record that claims there were none; the command line refuses
  the flag in that case too. The submission declares the real run facts and lets the instruction
  files travel.
- **Freebuff only, this session only.** No other agent runs in this repository while recording, no
  headless or scripted driving of the agent, no session started before the recording.
- **No secrets and no personal details** in prompts, code, comments or commits: the recording is
  redacted and published in part, and the build cost of the session is public.
- **No network at runtime.** The game loads only files under `game/`; a fetch, CDN or web font is a
  gate failure, not a performance choice.

## 9. Edge Cases & Failure Modes

The simulation must stay bounded and recoverable in every one of these cases.

- **Out of bounds.** A body, particle or debris burst outside the grid is despawned, never
  integrated against a missing cell. `world.get` outside the grid returns `AIR` for both collision
  and queries, consistently, in one helper — no ad-hoc bounds checks scattered through `player.js`.
- **Top and bottom edges.** Both are open sky. A player passing beyond either edge falls: the run
  ends as a fall, one frame after crossing, with the cause named. With gravity up, the top edge is
  the fall hazard; with gravity down, the bottom is. Never trap the player between the canvas
  boundary and a solid cell: clamp the camera, not the player.
- **Upside-down ceiling/floor.** Collision depends on the body's velocity, not on a hardcoded
  "floor" assumption; there is no single ground plane. Standing on a ceiling must set grounded
  state the same way standing on the floor does, or jump, flip and coyote time break when inverted.
  Flipping while inside a solid cell is refused, so the player is never wedged into geometry.
- **Crumbling stability.** Recompute anchoring from the core after every mine, place, growth and
  crumble — a flood fill over solid cells, bounded by the grid. Never crumble `core`, a block the
  player is supported by this tick, or a block that just became anchored. Cap crumbles per tick so a
  large collapse does not stall the frame or empty an island instantly.
- **Seed growth limits.** Cap concurrent sprouts per island (`MAX_GROWING_PER_ISLAND`), never start
  growth in an occupied cell or on the player's cells, cancel on mine, and refund exactly one seed.
  A mature sprout whose cell still overlaps the body waits in 0.05 s checks rather than turning
  solid inside the player. A seed whose salt-moss support is destroyed mid-growth still matures at
  its own cell; anchoring is recomputed on planting and on maturity, so a bridge connected to a core
  stays put.
- **Determinism.** The simulation never calls `Math.random`, `Date.now` or anything else
  wall-clock. All randomness comes from the seeded PRNG in `world.js`, and the step count is the
  only clock. Shot staging must reach the same frame on the same seed and build, or the screenshots
  stop matching the code.
- **Input edge cases.** Mouse leaving the canvas clears the target; right-click does not open a
  context menu; key repeats do not re-trigger flip; focus loss pauses the accumulator rather than
  injecting a giant step. Window resize re-fits the canvas without changing world coordinates.
- **Recovery.** Every failure ends on a screen with a visible restart, and the title screen is
  always reachable. A run that is somehow unresolvable resets rather than freezes.

## 10. Verification & Submission Checklist

Run in this order, and stop at the first failure.

1. **Serve and play.** `node serve.ts`, open `http://localhost:8080` in desktop Chrome, and play:
   start from the title, walk, mine, place, plant, watch a seed grow, flip gravity, land on the
   hanging island, see a rim crumble, deposit lumen with `E`, reach the win, and restart from the fall.
   Watch the console for errors — an empty console is part of "works".
2. **Check the scenes.** Load `?shot=start&seed=7`, `?shot=play&seed=7`, `?shot=end&seed=7` and
   confirm `window.__shotReady` is true in each (capture waits on it), then take the screenshots per
   section 6. A Playwright-driven Chromium against `node serve.ts` is a real desktop-Chrome render:
   use a 1280×720 viewport at device scale 1 and save JPEGs straight from the page.
3. **Build the output.** `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`, then check
   `out/dossier.json` and `out/game/`, `out/screenshots/` as in section 7. Run it twice and confirm
   identical bytes. The preflight also refuses a `shots.json` whose order or names do not match
   `screenshots/`.

   Local simulation checks used for this build, run from the repository root with throwaway
   scripts that import only `game/world.js` and `game/player.js` (never `main.js`, which needs the
   DOM):

   - `node --check` on every `game/*.js` module.
   - Two 600-tick runs at the same seed, hashing cells, growth timers, crumble timers and the player
     body: identical hashes.
   - A grown-block anchoring script: plant on salt-moss, run past `GROW_TIME`, confirm the cell is
     `grown` and anchored, confirm a sprout under the body waits, and confirm the 12-sprout island
     cap.
   - `main.ts` twice into two output dirs: identical `dossier.json` bytes.
   - Screenshot size and dimension check before commit (JPEG/PNG, at most 256 KiB, long side at
     most 1280, short side at least 480).

4. **Commit.** Commit the game, screenshots, `shots.json`, `main.ts`, `serve.ts`, `LICENSE`,
   `knowledge.md`, `AGENT.md` and this file. `out/` stays out. Leave no unrelated changes and no kit
   files in the commit.
5. **Stop the recording cleanly.** `node cli/makefun.mjs record --stop --competition make-minecraft-01`
   and wait for `recording <id> sealed`. Note the id.
6. **Submit** with the real run facts, as the kit's `RULES.txt` lays out:
   `node cli/makefun.mjs submit --competition make-minecraft-01 --recording <id> --source <repo>
   --commit <sha> --title "Brinefall" --harness freebuff --harness-version <freebuff --version>
   --provider <provider> --model <model> --effort <effort> --mcp none`
   — `freebuff` as the harness, the version, provider, model and effort exactly as the session shows
   them, and `--mcp none` because no MCP server was used. The keypair signs the entry message.
7. **Read the receipt.** Confirm the submission was accepted, note its id, and record the seal id,
   commit sha and submission id here or in the commit message so the next session does not guess.
