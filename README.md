# Malibu Rally

### ▶ [Play it](https://kaltkode.github.io/malibu-rally/)

A 3D rally **time-attack** game that runs entirely in your browser, offline, with no backend.
Three procedurally generated stages, a 1976 Chevelle Malibu Classic, and your own ghost to
race against.

Built spec-first: every behaviour is written down in [`specs/`](specs/) with a requirement ID
before it is implemented, and the test suite names the IDs it verifies.

![Pine Ridge](tests/browser/screenshots/stage-pine-ridge.png)

## Running it locally

Node 20+ is required (developed on 26.13.1).

```bash
npm install
npm run dev          # http://127.0.0.1:5173
```

Or build a static bundle and serve it with anything — this is exactly what gets published
to Pages by [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) on every push to
`main`:

```bash
npm run build
npm run preview      # http://127.0.0.1:4173
# or: python3 -m http.server -d dist 8000
```

ES modules need an HTTP origin, so opening `dist/index.html` with `file://` will not work.
Once the page has loaded, the game needs no network at all.

### Difficulty

The car ships with **full driver assists**: traction control, ABS, stability control and
anti-roll, plus more grip on every surface. It is hard to spin, hard to lock up and hard to
roll. Driven by the same scripted test driver at a pace that makes the bare car spin off
every stage, the assisted car completes all three cleanly and about 35 % quicker.

The aids are a layer on top of the physics, never inside it, so the bare model is still what
the acceptance criteria in [spec 003](specs/003-vehicle-physics.md) measure. Three presets
live in [`src/data/assists.js`](src/data/assists.js) — `off`, `standard`, `full`. To change
the default, pass `assistLevel` when the `Game` is constructed in `src/main.js`.

### Controls

| | |
|---|---|
| `W` / `↑` | throttle |
| `S` / `↓` | brake, and reverse from a standstill |
| `A` `D` / `←` `→` | steer |
| `Space` | handbrake |
| `C` | chase / bonnet camera |
| `R` | restart stage (or rejoin the road when stuck) |
| `Esc` / `P` | pause |

## Testing

```bash
npm test             # 244 unit, property, integration and contract tests (~3 s)
npm run test:browser # drives the real game in headless Chromium, writes screenshots
npm run test:all     # both
```

The browser suite needs `npx playwright install chromium`. On a machine without root where
`libnspr4` / `libnss3` / `libasound2` are missing, see the header of
[`tests/browser/run.sh`](tests/browser/run.sh) for unpacking them into `~/.local`.

## How it is put together

The one rule that shapes everything:

> **`src/core/` never imports three.js and never touches the DOM, `localStorage`,
> the wall clock or `Math.random`.**

That is what lets the entire simulation — vehicle dynamics, terrain, timing, ghosts — run
headless inside Vitest, and it is enforced by a contract test that scans the source
(`tests/architecture.test.js`).

```
src/
├── core/     pure, deterministic simulation (no three.js, no DOM)
├── data/     stage definitions and the car tune — plain objects only
├── game/     state machine, fixed-step loop, storage adapter
├── render/   three.js scene, HUD, menus, input
└── main.js   bootstrap and the frame loop
```

| Piece | What it does |
|---|---|
| `core/vehicle.js` | Rigid body with four raycast wheels: suspension springs, a simplified Pacejka tyre model with a friction circle, AWD drivetrain, automatic gearbox |
| `core/heightfield.js`, `core/track.js` | Seeded fBm terrain, a Catmull-Rom centreline resampled to a polyline, projection queries, and carving the road corridor into the land |
| `core/timing.js`, `core/ghost.js` | Stage clock on simulated time, checkpoints, and a 30 Hz pose recorder that replays interpolated |
| `game/Game.js` | A fixed 1/120 s timestep with an accumulator; rendering interpolates the remainder |

Simulation is deterministic: the same inputs produce the same stage time to the millisecond,
regardless of frame rate. That is a tested property, not an aspiration.

## Specs

| | |
|---|---|
| [001 Product](specs/001-product.md) | scope, non-goals, constraints |
| [002 Gameplay](specs/002-gameplay.md) | states, controls, run lifecycle |
| [003 Vehicle physics](specs/003-vehicle-physics.md) | the driving model and its acceptance criteria |
| [004 Terrain & tracks](specs/004-terrain-and-tracks.md) | generation, carving, the three stages |
| [005 Timing, ghost, persistence](specs/005-timing-ghost-persistence.md) | clock, splits, records |
| [006 Rendering & UI](specs/006-rendering-and-ui.md) | scene, camera, HUD |
| [007 Architecture](specs/007-architecture.md) | module boundaries and the loop |
| [008 Test plan](specs/008-test-plan.md) | what is verified, and how |
| [009 Delivery stages](specs/009-delivery-stages.md) | plan → dev → review → unit tests → testing |

Each requirement carries a status: `IMPL` (built, checked by eye) or `TESTED` (built and
covered by a passing automated test).

## The car

![The Chevelle](tests/browser/screenshots/car-front34.png)

A 1976 Chevelle Malibu Classic coupe, stage prepared — modelled in code from the three-view
photo reference kept at [`specs/reference/chevelle.jpg`](specs/reference/chevelle.jpg). The
body shell is a side profile extruded across the car with both wheel arches cut into it, so
the arches are real openings; the rest is primitives. Dark maroon metallic over a white
vinyl roof, heavy chrome bumpers with period guards, stacked rectangular headlights, amber
side markers, twin chrome tailpipes, and rally wheels with chrome trim rings and whitewall
tyres. The glasshouse is a frame with real openings rather than a solid block, so the
windscreen, side glass and rear window are see-through and there is a cabin behind them —
dashboard, steering wheel, seats and parcel shelf.

The photo is **reference only** — it is never loaded, decoded or shipped. Chassis dimensions,
wheelbase and track follow the real car; the standard smog-era 350 could not get near the
acceleration figures the spec asks for, so it runs a built big block and a close-ratio
four-speed behind a 4.11 axle.

`npm run dev` then open `/inspect.html?view=front34` (also `rear34`, `side`, `top`) to look
the model over on a turntable. `npm run shots` captures the three stages.

## Assets

There are none. Every pixel is generated at runtime: terrain from seeded noise, the sky from
a gradient shader, the car and scenery from primitive geometry, dust from a point cloud, and
the reflection probe that makes the chrome look like chrome from a `DataTexture` computed at
load. No images, no models, no fonts, no CDN — which is what makes the game work offline.
