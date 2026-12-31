# Working on Metrum Rise in the browser

For people and agents. Only what is true today.

## Commands

| Command | Does |
|---|---|
| `node tools/game.mjs check` | types and tests; judge it by its exit code |
| `node tools/game.mjs look VIEW` | saves a picture of the running game into `out/` |
| `node tools/game.mjs compare VIEW` | the same beside the picture in `reference/`, where there is one |
| `node tools/game.mjs speed VIEW` | milliseconds a frame takes |
| `node tools/game.mjs play` | opens it for a person |

## Done means shown

- `check` passes, and the change was seen in the running game, tried with a real mouse and keyboard.
- A change of look comes with an old and a new picture from the same camera.
- Every new test has been seen failing once, on code broken on purpose.
- Whoever writes a change does not approve it.

## Speed

- A frame takes at most 7 ms at 1728 × 1084 on an M2 Pro, so that 120 a second has room to spare.
- Code that runs every frame allocates nothing. Batches, never an object per tree, car or person.
- Things are made ready before they are first seen.
- Time old and new back to back, with nothing else running.

## Code

- The Godot game is the reference for look, words and numbers. It is never changed from here.
- The rules of the game live in its Rust simulation (`src/sim` talks to it). The page asks and shows; it never holds a rule a second time.
- `src/world` is the land and what grows on it, `src/render` draws, `src/ui` is menus and cards, `src/play` joins them to the simulation.
- Smallest change that solves it, at the root cause. No dead code, no compatibility layers. Old saves may break.
- Comments only for what code cannot say: geometry, units, why.

## People decide

- The look, the fun and the scope; publishing, spending, and anything that cannot be undone.
- What the player reads is one short plain line. Nothing fails silently.
- Only assets we have the right to publish.
