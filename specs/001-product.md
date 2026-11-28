# 001 — Product Specification

## 1. Vision

A short-session 3D rally driving game that opens in a browser tab and is immediately playable.
The player picks a stage, drives it alone against the clock, and tries to beat their own best
time with their previous best run replaying beside them as a translucent ghost car.

The pleasure of the game is **the driving model**, not content volume: a car with real weight
transfer that slides predictably on gravel, grips on tarmac, and punishes a bad entry speed.

## 2. Scope (v1)

| ID | Requirement | Status |
|----|-------------|--------|
| FR-PRD-01 | The game is a single-player time attack. No AI opponents, no multiplayer. | TESTED |
| FR-PRD-02 | Three hand-authored stages ship with v1, each with a distinct surface mix and character. | TESTED |
| FR-PRD-03 | One drivable car. Additional cars are out of scope for v1. | TESTED |
| FR-PRD-04 | Each stage records a personal best time, persisted locally between sessions. | TESTED |
| FR-PRD-05 | The personal-best run is replayed as a ghost car during subsequent attempts. | TESTED |
| FR-PRD-06 | All art is generated procedurally or authored in code. No binary asset downloads. | TESTED |

## 3. Non-goals (v1)

| ID | Non-goal | Rationale |
|----|----------|-----------|
| CON-PRD-01 | No co-driver pacenotes | Chosen gameplay loop is time attack; pacenotes are a championship feature. |
| CON-PRD-02 | No car damage or mechanical failure | Adds state that time attack does not need. |
| CON-PRD-03 | No championship, points, or service park | Deferred with pacenotes. |
| CON-PRD-04 | No online leaderboards or accounts | The game must work fully offline. |
| CON-PRD-05 | No mobile/touch controls | Keyboard first; gamepad is a stretch goal. |

## 4. Constraints

| ID | Constraint |
|----|------------|
| CON-PRD-10 | Runs entirely client-side. A static file server (`vite preview`, `python3 -m http.server` over `dist/`) is sufficient. |
| CON-PRD-11 | After first load, the game must run with the network disconnected. No CDN or runtime fetch of third-party resources. |
| CON-PRD-12 | Rendering uses three.js (WebGLRenderer). WebGPU is not required. |
| CON-PRD-13 | The build toolchain is Vite; tests run under Vitest on Node. |
| CON-PRD-14 | No external image, audio, or model files. Textures, if any, are generated at runtime into canvases or data textures. |

## 5. Target performance

| ID | Requirement |
|----|-------------|
| NFR-PRD-01 | 60 FPS at 1920×1080 on integrated graphics from the last five years. |
| NFR-PRD-02 | Time from page load to playable menu under 3 seconds on a local server. |
| NFR-PRD-03 | Production bundle under 2 MB uncompressed, excluding source maps. |

## 6. Success criteria

The v1 is complete when a player can: load the page, choose one of three stages, drive it with
a countdown and a running clock, cross the finish line, see their time compared to their
previous best, and on the next attempt race a ghost of that best run — with the whole flow
working after a browser restart and with the network off.
