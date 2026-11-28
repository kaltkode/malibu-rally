# RallyGame — Specification Index

A browser-based 3D rally **time-attack** game. Runs locally, no backend, no network at runtime.

## Documents

| # | Document | Covers |
|---|----------|--------|
| 001 | [Product](001-product.md) | Vision, scope, non-goals, constraints |
| 002 | [Gameplay](002-gameplay.md) | Game states, controls, run lifecycle |
| 003 | [Vehicle Physics](003-vehicle-physics.md) | Raycast vehicle model, tyre forces, tuning |
| 004 | [Terrain & Tracks](004-terrain-and-tracks.md) | Heightmap generation, track splines, surfaces |
| 005 | [Timing, Ghost & Persistence](005-timing-ghost-persistence.md) | Stage clock, splits, ghost replay, storage |
| 006 | [Rendering & UI](006-rendering-and-ui.md) | three.js scene, camera, HUD, menus |
| 007 | [Architecture](007-architecture.md) | Module boundaries, data flow, determinism |
| 008 | [Test Plan](008-test-plan.md) | Unit / integration / manual test matrix |
| 009 | [Delivery Stages](009-delivery-stages.md) | Plan → Dev → Review → Unit test → Test |

## Requirement ID scheme

Requirements are identified as `<CLASS>-<AREA>-<NN>`:

- **Class** — `FR` functional requirement, `NFR` non-functional requirement, `CON` constraint.
- **Area** — `PRD` product, `GPL` gameplay, `VEH` vehicle physics, `TRK` terrain/track,
  `TIM` timing, `GHO` ghost, `PER` persistence, `RND` rendering, `UIX` user interface,
  `ARC` architecture.

Example: `FR-VEH-04`.

Every requirement is either **verified by an automated test** (the test names the ID in its
description) or explicitly marked `[manual]` and listed in the manual test matrix of 008.

## Status legend

- `DRAFT` — written, not yet implemented
- `IMPL` — implemented
- `TESTED` — implemented and covered by a passing automated test
- `DEFERRED` — out of scope for v1, recorded for later
