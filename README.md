# Metrum Rise in the browser

A browser version of [Metrum Rise](https://github.com/jmkekala/metrum_rise), an open-source city builder on real Finnish terrain. It runs the game's own Rust simulation as WebAssembly and draws it with three.js on WebGPU.

## Run

You need Linux or macOS with [Node](https://nodejs.org) 24 or later, Python 3.12 or later, `ffmpeg`, `git-lfs`, a C compiler and [Rust](https://rustup.rs) with `rustup target add wasm32-unknown-unknown`, and about 6 GB of disk.

1. The game with its assets: `git lfs install`, then `git clone -b web/zoning https://github.com/veetir/metrum_rise`
2. Two packs from [metrumrise.com](https://metrumrise.com): the [trees](https://metrumrise.com/packs/vegetation/vegetation-high-0.1.0.metrum.zip) and the [Kuopio buildings](https://metrumrise.com/packs/kuopio/kuopio-0.3.9.metrum.zip). More packs of buildings may be added; the last one wins.
3. In this folder: `npm install`, then `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`
4. `npm run assets -- ../metrum_rise vegetation-high-0.1.0.metrum.zip kuopio-0.3.9.metrum.zip`
5. `npm run play`, then open http://localhost:5300 in an up-to-date browser with WebGPU.

Step 4 makes the models, pictures, sounds, maps and the simulation out of the game and the packs, in some minutes. It says first what is missing, and run again it makes only what has changed. With [`astcenc`](https://github.com/ARM-software/astc-encoder) installed it makes smaller pictures for phones too.

## Commands

| Command | Does |
|---|---|
| `npm run assets` | makes the assets (above) |
| `npm run play` | starts the game |
| `npm run check` | types and tests |
| `npm run look home` | saves a picture of a view into `out/` |
| `node tools/game.mjs speed home` | milliseconds a frame takes |

More views and options are at the top of `tools/game.mjs`.

## Folders

| Folder | Holds |
|---|---|
| `src/sim` | the link to the simulation |
| `src/world` | land, water and plants |
| `src/render` | drawing |
| `src/play` | building, zoning and the city |
| `src/drive` | driving, flying and walking |
| `src/ui` | menus and cards |
| `tools` | commands, and the scripts that bring models and maps over from the game |
| `tests/pages` | parts of the interface alone, with a made-up town |

Rules for changes are in `AGENTS.md`, sources of the assets in `CREDITS.md`. Licence: GPL-3.0-or-later.
