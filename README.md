# Brinefall

> A zero-dependency, offline-first 2D canvas block sandbox with gravity-flipping physics, built with vanilla ES modules.

**License:** [MIT](LICENSE)

## Overview

**Brinefall** is a self-contained, single-directory 2D canvas block sandbox set in one vertical slice of a drowned sky. A rooted island sits near the brine while an upside-down island hangs above it—gravity flips between them, seeds grow into solid blocks, and exposed rims crumble while you build outward.

### Core Gameplay Loop
* **Flip & Explore:** Flip gravity between the rooted lower island and the upside-down upper sky island (`F` or `Shift`).
* **Mine & Grow Bridges:** Mine lumen from the hanging island's shell and plant seeds that grow into solid blocks to bridge across open sky before exposed rims crumble beneath you.
* **Deposit & Survive:** Return to the anchor on the rooted island and press `E` to deposit carried lumen during untimed sandbox runs (light eight cores to win; brine and open sky are the fall).

### Technical Highlights
* **100% Offline & Zero Dependencies:** Built with vanilla ES modules and a single HTML5 Canvas—zero external libraries, zero network requests, and zero build step.
* **Deterministic & Self-Contained:** Runs directly from static local files (`node serve.ts` or `game/index.html`) with reproducible packaging (`main.ts`).

## Screenshots

| Title & Start | Drowned Sky Gameplay | Core Completion |
| :---: | :---: | :---: |
| ![Title Screen](screenshots/2-title.jpg) | ![Drowned Sky Gameplay](screenshots/1-cover.jpg) | ![Core Completion](screenshots/3-end.jpg) |

## Play Locally

Run Brinefall locally in seconds with Node.js (no build step required):

git clone https://github.com/mranomzy-netizen/brinefall.git
git clone https://github.com
cd brinefall
node serve.ts
