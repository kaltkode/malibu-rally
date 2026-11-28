# 007 — Architecture Specification

## 1. The central rule

> **`src/core/` must never import three.js, and must never touch `window`, `document`,
> `localStorage`, `performance` or `Math.random`.**

Everything that decides *what happens* lives in `core` as pure, deterministic, Node-testable
code. Everything that decides *what it looks like* lives in `render`. The `game` layer wires
them together. This is what makes the physics and timing requirements in 003 and 005 testable
without a browser.

```
   ┌──────────────────────────────────────────────┐
   │  main.js            bootstrap, rAF loop      │
   └───────────────┬──────────────────────────────┘
                   │
       ┌───────────▼───────────┐
       │  game/                │   state machine, fixed-step loop,
       │  (orchestration)      │   wiring, session lifecycle
       └──┬──────────────┬─────┘
          │              │
 ┌────────▼───────┐  ┌───▼──────────────────┐
 │  core/         │  │  render/             │
 │  pure logic    │  │  three.js scene,     │
 │  NO three.js   │  │  HUD, menus, input   │
 │  NO DOM        │  │  (browser-only)      │
 └────────────────┘  └──────────────────────┘
          ▲
          │ reads only
   ┌──────┴───────┐
   │  data/       │  stage definitions (plain objects)
   └──────────────┘
```

| ID | Requirement | Status |
|----|-------------|--------|
| FR-ARC-01 | `src/core/**` imports nothing from `three`, no browser globals, and no modules outside `core` and `data`. | TESTED |
| FR-ARC-02 | An automated test asserts FR-ARC-01 by scanning the source of every file in `core/`. | TESTED |
| FR-ARC-03 | `src/render/**` contains no gameplay rules; it reads simulation state and draws it. | TESTED |
| FR-ARC-04 | Side-effecting dependencies (storage, clock, input source) are injected into `game`, never imported directly by `core`. | TESTED |

## 2. Module map

```
src/
├── main.js                    bootstrap, error boundary, rAF driver
├── core/
│   ├── math.js                vec3/quat helpers, clamp, lerp, smoothstep, damping
│   ├── rng.js                 seeded 32-bit PRNG + value noise + fBm
│   ├── heightfield.js         heightfield build, sampleHeight, sampleNormal
│   ├── track.js               spline resample, project(), gates, carve()
│   ├── surfaces.js            surface table, friction coefficients
│   ├── tire.js                magic formula, friction circle
│   ├── drivetrain.js          torque curve, gearbox, brakes
│   ├── vehicle.js             rigid body + 4 raycast wheels, step()
│   ├── timing.js              stage clock, splits, validity
│   ├── ghost.js               recorder, player, encode/decode
│   ├── records.js             PB comparison and record objects
│   └── stateMachine.js        legal transitions for 002
├── data/
│   ├── carSpec.js             the baseline tune from 003
│   └── stages/                pineRidge.js, colDeRuisseau.js, dustBowl.js
├── game/
│   ├── Session.js             one stage attempt: vehicle + track + timing + ghost
│   ├── Game.js                state machine host, fixed-step accumulator
│   └── storage.js             localStorage adapter implementing the storage port
└── render/
    ├── Renderer.js            three.js renderer, scene, lights, sky, fog
    ├── TerrainMesh.js         heightfield → BufferGeometry
    ├── CarMesh.js             procedural car, wheel posing
    ├── Scenery.js             instanced props
    ├── ChaseCamera.js         damped follow camera
    ├── Hud.js                 DOM HUD
    ├── Menu.js                DOM menus
    └── input.js               keyboard → control state
```

## 3. The fixed-step loop

```
 frame(now):
   frameDt   = min(now - last, 0.25)          ← clamp to survive tab stalls
   accumulator += frameDt
   steps = 0
   while accumulator >= DT and steps < MAX_STEPS:
       prevState = currentState                ← snapshot for interpolation
       session.step(DT, controls)
       accumulator -= DT
       steps += 1
   alpha = accumulator / DT
   renderer.render(lerp(prevState, currentState, alpha))
```

| ID | Requirement | Status |
|----|-------------|--------|
| FR-ARC-10 | `DT = 1/120 s`, `MAX_STEPS = 5`. | TESTED |
| FR-ARC-11 | Frame delta is clamped to 0.25 s so returning to a backgrounded tab does not teleport the car. | TESTED |
| FR-ARC-12 | Rendering interpolates between the previous and current physics state by the accumulator remainder. | TESTED |
| FR-ARC-13 | The simulation never reads wall-clock time; `Session.step` receives `dt` as an argument. | TESTED |

## 4. Error handling

| ID | Requirement | Status |
|----|-------------|--------|
| FR-ARC-20 | A top-level error boundary catches exceptions in the frame loop, halts the loop, and displays a readable error panel with the message and stack. | IMPL |
| FR-ARC-21 | A physics step that produces a non-finite value logs the offending state once and resets the car to the track rather than propagating `NaN`. | IMPL |
| FR-ARC-22 | Storage failures never throw into gameplay code (see FR-PER-03). | TESTED |

## 5. Coding conventions

| ID | Convention |
|----|------------|
| CON-ARC-01 | ES modules throughout, `type: module`. No transpilation beyond what Vite does by default. |
| CON-ARC-02 | No classes in `core/` except where state genuinely benefits (`Vehicle`, `Heightfield`, `Track`, `GhostRecorder`); everything else is plain functions. |
| CON-ARC-03 | Hot paths (the physics step) allocate no objects per call; scratch vectors are preallocated and reused. |
| CON-ARC-04 | Units are SI everywhere internally (metres, seconds, newtons, radians). Conversion to km/h and degrees happens only at the display boundary. |
| CON-ARC-05 | Every exported function has a JSDoc line stating its units and whether it mutates its arguments. |
| CON-ARC-06 | Tuning constants live in `data/`, never inline in algorithm code. |
