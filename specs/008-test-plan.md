# 008 — Test Plan

## 1. Levels

| Level | Runner | Scope | Speed |
|-------|--------|-------|-------|
| **Unit** | Vitest (Node) | Pure `core/` modules in isolation | milliseconds |
| **Property / soak** | Vitest (Node) | Invariants over randomised or long input sequences | ~seconds |
| **Integration** | Vitest (Node) | `game/` wiring: a whole simulated stage run with scripted inputs, no renderer | ~seconds |
| **Contract** | Vitest (Node) | Architectural rules (FR-ARC-01) enforced by source scanning | milliseconds |
| **Browser** | Playwright + headless Chromium | The real page: WebGL renders, HUD updates, keys drive the car, records persist | ~90 s |
| **Manual** | Human, browser | What is left: feel, and judgements about how it looks | — |

`render/` is deliberately **not** unit tested. Asserting on a three.js scene graph tests
implementation detail rather than behaviour. What matters about the render layer — that a
frame actually appears, that it is not blank, that the HUD reflects the simulation — is
checked end to end by the browser suite in §4b instead.

## 2. Principles

| ID | Principle |
|----|-----------|
| CON-TST-01 | Every test description names the requirement ID it verifies, e.g. `FR-VEH-21 — friction circle clamps combined force`. |
| CON-TST-02 | Tests assert *behaviour from the spec*, not the shape of the implementation. A refactor that preserves behaviour must not break tests. |
| CON-TST-03 | Physics tests assert ranges and invariants, never exact magic numbers, except where determinism itself is the subject. |
| CON-TST-04 | No test touches real `localStorage`, real time, or `Math.random`. Fakes are injected. |
| CON-TST-05 | The suite runs in under 30 seconds on this machine. |

## 3. Unit test matrix

### `core/rng.js` & `core/heightfield.js`
| Test | Verifies |
|------|----------|
| same seed → identical sequence | FR-TRK-03 |
| different seeds → different fields | FR-TRK-03 |
| fBm output stays within expected amplitude bounds | FR-TRK-02 |
| `sampleHeight` at grid nodes equals stored heights | FR-TRK-07 |
| `sampleHeight` midway between nodes is the bilinear mean | FR-TRK-04 |
| out-of-bounds sampling clamps, returns finite values and up normal | FR-TRK-06 |
| `sampleNormal` on a flat field is `(0,1,0)`; on a known slope has the right sign | FR-TRK-05 |

### `core/track.js`
| Test | Verifies |
|------|----------|
| resampled polyline segments are within tolerance of the 2 m target | FR-TRK-11 |
| `project` on a point exactly on the centreline gives ~zero lateral offset | FR-TRK-12 |
| lateral offset sign is negative to the left, positive to the right | FR-TRK-13 |
| `distanceAlong` increases monotonically when walking the centreline | FR-TRK-12 |
| on-track / off-track classification at the width boundary | FR-TRK-14 |
| surface resolves per position, off-track yields the off-track surface | FR-TRK-16 |
| carving flattens the corridor and leaves distant terrain untouched | FR-TRK-20 |
| carve blend is 1.0 on-road and reaches 0.0 at the shoulder edge | FR-TRK-21 |
| carving twice equals carving once | FR-TRK-23 |
| post-carve on-track height stays within the camber budget of the centreline | FR-TRK-24 |
| road gradient never exceeds 12 % on any shipped stage | FR-TRK-22, FR-TRK-41 |
| gate crossing fires once, forward only, at 250 km/h step sizes | FR-TRK-33, FR-TRK-34 |
| collected checkpoints are not un-collected by reversing | FR-TRK-35 |

### `core/tire.js`
| Test | Verifies |
|------|----------|
| zero vertical load → zero force | FR-VEH-23 |
| lateral force rises then falls with slip angle; peak between 6° and 12° | FR-VEH-25 |
| force is odd-symmetric in slip | FR-VEH-20 |
| combined force magnitude never exceeds `μ·Fz` | FR-VEH-21 |
| friction circle scales both components by the same factor | FR-VEH-21 |
| higher μ surface yields strictly more peak force | FR-VEH-22 |

### `core/drivetrain.js`
| Test | Verifies |
|------|----------|
| torque curve peaks at the specified rpm and is zero past redline | FR-VEH-30 |
| upshift at 92 % redline, downshift below 45 % | FR-VEH-31 |
| torque is cut for 0.25 s across a shift | FR-VEH-31 |
| drive torque splits 50/50 then evenly per axle | FR-VEH-32 |
| brake torque splits 60/40 front/rear | FR-VEH-33 |
| handbrake torque applies to rear wheels only | FR-VEH-34 |

### `core/vehicle.js`
| Test | Verifies |
|------|----------|
| settles to steady ride height after a 1 m drop | NFR-VEH-01 |
| static suspension loads sum to vehicle weight | NFR-VEH-02 |
| 0–100 km/h within 4.5–9.0 s on tarmac | NFR-VEH-03 |
| top speed within 180–260 km/h | NFR-VEH-04 |
| straight-line stability under 0.5 m drift over 10 s | NFR-VEH-05 |
| 100-0 km/h braking distance 35–60 m on tarmac | NFR-VEH-06 |
| gravel braking at least 25 % longer than tarmac | NFR-VEH-07 |
| outside wheels loaded more than inside under steady cornering | NFR-VEH-08 |
| airborne wheels produce no force | FR-VEH-11 |
| suspension never pulls the car down | FR-VEH-10 |
| angular velocity clamps at 8 rad/s | FR-VEH-43 |
| handbrake reduces rear lateral grip and induces rotation | FR-VEH-34 |
| identical input script → identical final state | FR-VEH-05, NFR-VEH-10 |
| 60 s randomised-input soak produces no NaN and no runaway values | NFR-VEH-09 |
| positive steer turns right, negative turns left | FR-GPL-12, FR-GPL-13 |
| steering authority falls with speed | FR-GPL-21 |
| only the front wheels steer | FR-VEH-01 |
| a car in neutral rolls downhill on a gradient | FR-VEH-03 |
| an airborne car has its spin damped | FR-VEH-42 |

> CON-ARC-03 (no allocation in the physics step) is **not** automatically tested. Every way
> of asserting it in Node — heap deltas, `--expose-gc` sampling — is flaky enough that the
> test would cost more in false failures than the invariant is worth. It is held by review
> and by the preallocated-scratch pattern in `Vehicle`, and is marked accordingly in 007.

### `core/timing.js`
| Test | Verifies |
|------|----------|
| clock starts at zero on `RUNNING` and advances by `dt` | FR-TIM-02 |
| clock frozen in `PAUSED`, `COUNTDOWN`, `FINISHED` | FR-TIM-03 |
| splits are monotonically increasing | FR-TIM-11 |
| a missed checkpoint marks the run invalid | FR-TIM-14, FR-GPL-30 |
| formatting is `M:SS.mmm` and truncates rather than rounds up | FR-TIM-04, FR-TIM-05 |
| split deltas against a PB are signed correctly | FR-TIM-12 |

### `core/ghost.js`
| Test | Verifies |
|------|----------|
| recorder samples at exactly 30 Hz of simulated time | FR-GHO-01, FR-GHO-03 |
| playback at a sample's own timestamp reproduces it exactly | FR-GHO-08 |
| playback midway interpolates position linearly | FR-GHO-04 |
| playback midway slerps orientation (unit quaternion preserved) | FR-GHO-04 |
| query before start clamps to first sample; after end reports finished | FR-GHO-05 |
| encode → decode round-trips within Float32 precision | FR-GHO-21 |
| a 4-minute recording encodes under 320 KB | FR-GHO-22 |

### `core/records.js` & `game/storage.js`
| Test | Verifies |
|------|----------|
| a faster valid run replaces the PB | FR-GHO-07 |
| a slower run does not | FR-GHO-07 |
| an invalid run never becomes a PB regardless of time | FR-TIM-14 |
| a wrong schema version is discarded, not crashed on | FR-PER-02 |
| corrupt JSON is treated as absent | FR-PER-04 |
| a throwing `localStorage` degrades to memory, game still works | FR-PER-03 |
| clearing records removes both records and ghosts | FR-PER-06 |

### `core/stateMachine.js`
| Test | Verifies |
|------|----------|
| every legal transition in the 002 diagram is accepted | FR-GPL-01, FR-GPL-02 |
| every illegal transition is rejected and leaves state unchanged | FR-GPL-02 |
| countdown lasts exactly 3.0 s of simulated time | FR-GPL-03 |
| controls are ignored and the car does not move during countdown | FR-GPL-04 |
| restart re-enters countdown from any of RUNNING/PAUSED/FINISHED | FR-GPL-07 |

### Contract tests
| Test | Verifies |
|------|----------|
| no file in `core/` imports `three` | FR-ARC-01, FR-ARC-02 |
| no file in `core/` references `window`/`document`/`localStorage`/`Math.random` | FR-ARC-01 |
| no file in `core/` reads a wall clock | FR-ARC-13 |
| every `core/` import resolves inside `core/` or `data/` | FR-ARC-01 |
| stage definition data contains no three.js types | FR-TRK-42 |
| the render layer does not restate gameplay constants | FR-ARC-03, CON-ARC-06 |
| unit conversion appears only at the display boundary | CON-ARC-04 |

## 4. Integration tests

| Test | Verifies |
|------|----------|
| a scripted full-throttle run down a straight test stage completes, collects every gate in order, and produces a valid result | FR-GPL-30, FR-GPL-32 |
| a scripted run that cuts a corner past a gate finishes invalid | FR-GPL-31 |
| the same scripted run executed twice yields identical total time to the millisecond | FR-TIM-01, FR-VEH-05 |
| a run recorded as a ghost then replayed tracks the original within 1 cm | FR-GHO-08 |
| simulating at 1/120 and at a jittering frame cadence produces the same stage time | FR-TIM-01, FR-ARC-10 |
| every shipped stage is completable by a scripted centreline-following driver | FR-TRK-41 |
| pausing mid-run and resuming does not change the final time | FR-GPL-06 |

## 4b. Browser suite

`tests/browser/smoke.mjs` drives the production build in headless Chromium. Software
rendering runs the simulation well below real time, so every wait is on **simulated state**
(via a small read-only `window.__rg` debug surface) rather than on the wall clock.

| Check | Verifies |
|-------|----------|
| the page reaches the stage menu, and how long it took | M1, NFR-PRD-02 |
| three stages are listed | FR-PRD-02 |
| the countdown is on screen | M3, FR-GPL-03 |
| a decoded screenshot is neither blank nor single-coloured | M2, FR-RND-01 |
| holding `W` accelerates the car and the HUD speed follows | FR-GPL-10, FR-UIX-01 |
| the stage clock advances | FR-UIX-02 |
| the car is on the running surface, on its wheels | M6, FR-VEH-10 |
| the gear indicator is populated | FR-UIX-04 |
| `D` turns the car right | FR-GPL-13 |
| the bonnet camera renders | FR-RND-44 |
| the clock freezes while paused | FR-GPL-06 |
| the pause overlay returns to the stage list | FR-UIX-13 |
| a stored record survives a reload | FR-PER-01 |
| clearing records is confirmed first, then clears | FR-PER-06 |
| no console errors across the whole session | M1 |

`tests/browser/stageshots.mjs` loads each shipped stage in turn and captures it, which is
how the per-stage moods of FR-RND-15 are reviewed.

## 5. Manual test matrix

Checked in a real browser before each milestone is called done.

| # | Check | Requirement | Status |
|---|-------|-------------|--------|
| M1 | Page loads to the menu in under 3 s, no console errors | NFR-PRD-02 | **automated** (browser suite) |
| M2 | All three stages load and are drivable | FR-PRD-02 | **automated** |
| M3 | Countdown reads 3·2·1·GO and the car is held still | FR-GPL-03, FR-GPL-04 | **automated** |
| M4 | Throttle, brake, steering and handbrake all respond as described | FR-GPL-10…15 | manual |
| M5 | Handbrake initiates a controllable slide on gravel | FR-VEH-34 | manual |
| M6 | Leaving the road is obviously slower and looser | FR-VEH-22 | **automated** (surface check) |
| M7 | Camera stays pointed down the road during a drift | FR-RND-42 | manual |
| M8 | FOV widens perceptibly at speed | FR-RND-43 | manual |
| M9 | Shadows present and stable, no acne or peter-panning | FR-RND-11 | manual |
| M10 | Terrain tile edge never visible through the fog | FR-RND-13 | manual |
| M11 | Dust kicks up on loose surfaces under slip | FR-RND-34 | manual |
| M12 | HUD legible against sky and against dark terrain | FR-UIX-07 | manual |
| M13 | Split deltas appear at checkpoints and fade | FR-TIM-13 | manual |
| M14 | Finishing shows results; a faster run announces a new PB | FR-TIM-20, FR-TIM-21 | manual |
| M15 | Ghost appears on the second attempt and races plausibly | FR-GHO-06 | manual |
| M16 | Records survive a full browser restart | FR-PER-01 | **automated** (reload) |
| M17 | Game remains playable with the network disconnected | CON-PRD-11 | manual |
| M18 | Game is playable in a private window (storage degraded) | FR-PER-03 | manual |
| M19 | Alt-tab away and back: no teleport, game paused | FR-GPL-24, FR-ARC-11 | manual |
| M20 | Sustained 60 FPS at 1080p | NFR-PRD-01 | manual |
| M21 | Clear-records works and is confirmed first | FR-PER-06 | **automated** |
| M22 | Car can be reset to track after a roll | FR-GPL-33 | manual |

## 6. Definition of done

A milestone is done when: every requirement it covers is `IMPL`, its automated tests pass,
its rows in the manual matrix are checked, and the status column in the relevant spec document
has been updated to `TESTED`.
