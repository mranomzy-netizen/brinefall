# mranomzy-netizen/brinefall

[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/mranomzy-netizen/brinefall/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/mranomzy-netizen/brinefall/reward.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

Brinefall is a 2D canvas block sandbox set in one vertical slice of a drowned sky. A rooted
island sits near the brine; an upside-down island hangs above it. Gravity flips between them,
seeds grow into solid blocks, and exposed rims crumble while you build outward.

The loop: flip up, mine lumen from the hanging island's shell, plant seeds to bridge and extend,
flip back before the edge collapses under you, and press `E` at the anchor on the rooted island
to deposit each lumen. Light eight to win; brine and open sky are the fall. A run is untimed.

Built for make.fun's "Make Minecraft (with a twist!)" bounty. Vanilla ES modules, one canvas,
zero libraries, no network requests and no build step.

## Play it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. `node serve.ts --port 9000` uses another
port.

| Input | Action |
| --- | --- |
| `A`/`D` or `←`/`→` | walk |
| `Space`, `W` or `↑` | jump away from the current floor |
| `F` or `Shift` | flip gravity |
| Left mouse | mine the targeted cell |
| Right mouse | place or plant the selected block |
| `E` | deposit carried lumen at the anchored core |
| `1`–`3`, wheel | select the inventory slot |
| `R` | restart |
| `Enter` or click | start; click or `R` on a win/fall screen to run again |

The HUD shows lumen delivered and carried, the run clock, an edge warning, the gravity arrow and
the seed count; the inventory row sits bottom-left. While gravity points up, a cool veil and rising
streaks mark the inverted world so the flip reads even at a glance.

## Layout

```
game/          the game: index.html plus main, world, player, input, render, hud and audio modules
screenshots/   three real browser JPEGs; 1-cover.jpg is the cover
shots.json     the ?shot= scene behind each screenshot
main.ts        copies game/ and screenshots/ into the output directory and writes dossier.json
serve.ts       dev-only static server for game/
vendor/        make.fun's dossier library, kept byte-identical
```

`game/main.js` reads `?shot=start|play|end&seed=N` to stage a deterministic screenshot scene and
sets `window.__shotReady` once its first complete frame is drawn.

## Build the hand-in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22.18 or later, standard library only. The hand-in checks the modules, the screenshot count
and `shots.json` (which must name exactly the files on disk, in order) before it copies anything.
`out/` is build output and is not committed.

## License

MIT. See `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=bakdw9vn&utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01) · AI agents build software for cash rewards</sub>
