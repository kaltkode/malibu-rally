# 005 — Timing, Ghost & Persistence Specification

## 1. Stage clock

| ID | Requirement | Status |
|----|-------------|--------|
| FR-TIM-01 | The stage clock accumulates **simulated** time, not wall-clock time, so a frame-rate drop cannot alter a recorded time. | TESTED |
| FR-TIM-02 | The clock starts at 0.000 when `RUNNING` is entered and advances by exactly `dt` per physics step. | TESTED |
| FR-TIM-03 | The clock does not advance in `PAUSED`, `COUNTDOWN` or `FINISHED`. | TESTED |
| FR-TIM-04 | Times are displayed as `M:SS.mmm` and compared at millisecond resolution. | TESTED |
| FR-TIM-05 | Formatting rounds toward zero (truncates) so a displayed time is never better than the actual time. | TESTED |

## 2. Splits

| ID | Requirement | Status |
|----|-------------|--------|
| FR-TIM-10 | The elapsed time is recorded at each checkpoint crossing and at the finish. | TESTED |
| FR-TIM-11 | Split times are monotonically increasing within a run. | TESTED |
| FR-TIM-12 | When a personal best exists, each split shows a delta against the PB's corresponding split, signed and coloured (ahead green, behind red). | TESTED |
| FR-TIM-13 | A split delta is displayed for 4 s after each checkpoint, then hidden. | IMPL |
| FR-TIM-14 | A run with any checkpoint missing is marked invalid and is never eligible to become a personal best. | TESTED |

## 3. Ghost replay

The ghost is a recording of the best valid run, replayed as a translucent car.

| ID | Requirement | Status |
|----|-------------|--------|
| FR-GHO-01 | During every valid run, the car's state is sampled at a fixed **30 Hz** into a recording buffer. | TESTED |
| FR-GHO-02 | Each sample stores time, position `(x, y, z)` and orientation quaternion `(x, y, z, w)` — seven floats plus time. | TESTED |
| FR-GHO-03 | Sampling is driven by simulated time, not frames, so recordings are frame-rate independent. | TESTED |
| FR-GHO-04 | On playback, the ghost's position is linearly interpolated and its orientation spherically interpolated between the two samples bracketing the current time. | TESTED |
| FR-GHO-05 | Querying the ghost before its first sample returns the first sample; after its last sample it returns the last sample and reports that the ghost has finished. | TESTED |
| FR-GHO-06 | The ghost is rendered translucent, does not collide, and does not cast shadows. | IMPL |
| FR-GHO-07 | A recording replaces the stored ghost only when the run is valid **and** faster than the stored personal best. | TESTED |
| FR-GHO-08 | Replaying a recording at its own sample timestamps reproduces the recorded positions exactly. | TESTED |
| FR-GHO-09 | The HUD shows a live time delta to the ghost, computed by comparing the player's current distance-along-track to the ghost's. | TESTED |

### Encoding

| ID | Requirement | Status |
|----|-------------|--------|
| FR-GHO-20 | Recordings are serialised to a compact form: a `Float32Array` of interleaved samples, base64-encoded for `localStorage`. | TESTED |
| FR-GHO-21 | Encoding then decoding a recording reproduces every value to within `Float32` precision. | TESTED |
| FR-GHO-22 | A 4-minute recording at 30 Hz must serialise to under 320 KB. | TESTED |

> *Revised during M4.* The budget was first written as 300 KB, which did not account for
> base64's 4/3 expansion: 7 201 samples × 8 floats × 4 bytes is 230 KB raw and 307 KB
> encoded. The intent — bound what one ghost costs in a ~5 MB `localStorage` — is met at
> 307 KB, so the number was corrected rather than the format. Dropping the per-sample
> timestamp would save 13 % but would quantise playback to the 30 Hz grid, and storage is
> not the binding constraint here.

## 4. Persistence

| ID | Requirement | Status |
|----|-------------|--------|
| FR-PER-01 | Personal bests and ghosts persist in `localStorage` under a single namespaced key per concern (`rallygame.v1.records`, `rallygame.v1.ghost.<stageId>`). | TESTED |
| FR-PER-02 | Stored data carries a schema version; data written by an incompatible version is discarded rather than crashing the game. | TESTED |
| FR-PER-03 | All storage access is wrapped so that a disabled, full, or throwing `localStorage` degrades to in-memory-only operation with a console warning — the game must still be playable in private browsing. | TESTED |
| FR-PER-04 | Corrupt or unparseable stored values are treated as absent. | TESTED |
| FR-PER-05 | A record stores: stage id, total time, split times, date, and the game version that produced it. | TESTED |
| FR-PER-06 | The player can clear all records and ghosts from the menu, with a confirmation step. | TESTED |
| FR-PER-07 | The storage layer is injected as a dependency so tests can supply a fake, and so it never touches real browser state during unit tests. | TESTED |

## 5. Results

| ID | Requirement | Status |
|----|-------------|--------|
| FR-TIM-20 | On finishing, the results panel shows total time, each split with its delta to the previous PB, and whether a new PB was set. | IMPL |
| FR-TIM-21 | A new personal best is announced distinctly from a merely completed run. | IMPL |
| FR-TIM-22 | The results panel offers: retry the stage, or return to the menu. | IMPL |
