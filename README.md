# simplyben

A point-and-click puzzle story disguised as a personal site. The experience is intentionally minimal: one chapter at a time, no traditional navigation, and everything rendered client-side so it can ship to GitHub Pages without a server.

## Stack

- [React](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/)
- [Vite](https://vitejs.dev/) for the build toolchain
- Plain HTML and JavaScript modules for the live game pages

GitHub Pages serves this repository's `main` branch as it is, with no build step. The game pages must therefore run as raw files: plain JavaScript modules, no TypeScript or npm imports. `npm run build` also bundles them into `dist/` for any other static host.

All progress lives in the browser under one `localStorage` key, `simplyben_game`.

## The game

| Page | What happens |
| --- | --- |
| `index.html` | Press the portrait five times. An iris closes a little with each press. |
| `chapter1/` | **Dark Maze Escape.** Three floors by torchlight. Floor 1 is the original maze. Floor 2 is generated, and the torch burns down unless you find embers. Floor 3 has four lamps to light and something that hunts you between them. |
| `chapter2/` | **Signal Relay.** Repeat the signal on four pads for five rounds. Round 4 is backwards, and round 5 turns the dial before you answer. An endless mode opens afterwards. |
| `chapter3/` | **Bent Light.** Turn mirrors to send light into every eye. Five levels, adding half-mirrors and then coloured glass. |
| `chapter4/` | Next chapter pending. Shows your best results, with links to replay. |

The same four signals (rose circle, blue square, amber triangle, green diamond) run through every chapter. The order you light the lamps in chapter 1 becomes the first signal in chapter 2.

### Where things live

- `game/shared.js`: saved progress, sound, the iris transition and the four signals
- `game/game.css`: shared colours, buttons and focus styles
- `chapter1/maze.js` and `chapter3/beams.js`: game rules with no page code, so the tests can run them
- `chapter3/levels.js`: the mirror levels, as text grids

To add a mirror level, add its grid to `chapter3/levels.js` with the fewest turns that solve it as `par`. The tests fail if the level cannot be solved or `par` is wrong.

`src/` holds an earlier React version of chapter 1. The live pages do not use it.

## Development

```bash
npm install
npm run dev
```

The dev server runs at <http://localhost:5173> by default.

Additional static chapter entry points are available at:

- <http://localhost:5173/chapter1/>
- <http://localhost:5173/chapter2/>
- <http://localhost:5173/chapter3/>
- <http://localhost:5173/chapter4/>

To check that every maze and mirror level can be finished:

```bash
npm test
```

To create a production build:

```bash
npm run build
```

The compiled assets live in `dist/`. Deploy that folder to any static host along with the generated `CNAME` file so the custom domain keeps working.
