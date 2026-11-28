# 002 — Gameplay Specification

## 1. Game state machine

```
            ┌──────────┐
            │ BOOT     │  build renderer, generate stages
            └────┬─────┘
                 ▼
            ┌──────────┐   select stage
            │ MENU     │ ─────────────────┐
            └────┬─────┘                  │
                 │ start                  │
                 ▼                        │
            ┌──────────┐                  │
            │ COUNTDOWN│  3 · 2 · 1 · GO   │
            └────┬─────┘                  │
                 ▼                        │
            ┌──────────┐  pause ⇄ PAUSED   │
            │ RUNNING  │                   │
            └────┬─────┘                   │
       finish    │    restart              │
                 ▼                         │
            ┌──────────┐  back to menu     │
            │ FINISHED │ ──────────────────┘
            └──────────┘
```

| ID | Requirement | Status |
|----|-------------|--------|
| FR-GPL-01 | The game implements exactly the states `BOOT`, `MENU`, `COUNTDOWN`, `RUNNING`, `PAUSED`, `FINISHED`. | TESTED |
| FR-GPL-02 | Only the transitions drawn above are legal; any other transition request is rejected and leaves the state unchanged. | TESTED |
| FR-GPL-03 | `COUNTDOWN` lasts 3.0 s and displays 3, 2, 1, then GO. | TESTED |
| FR-GPL-04 | During `COUNTDOWN` the car is held at the start position: throttle, brake and steering inputs are ignored and the car does not move. | TESTED |
| FR-GPL-05 | The stage clock starts at the exact moment `COUNTDOWN` ends and `RUNNING` begins. | TESTED |
| FR-GPL-06 | In `PAUSED`, simulation time does not advance and the stage clock does not run. | TESTED |
| FR-GPL-07 | Restart from `RUNNING`, `PAUSED` or `FINISHED` returns the car to the start position and re-enters `COUNTDOWN`. | TESTED |

## 2. Controls

| ID | Action | Primary | Alternate |
|----|--------|---------|-----------|
| FR-GPL-10 | Throttle | `W` | `↑` |
| FR-GPL-11 | Brake / reverse | `S` | `↓` |
| FR-GPL-12 | Steer left | `A` | `←` |
| FR-GPL-13 | Steer right | `D` | `→` |
| FR-GPL-14 | Handbrake | `Space` | — |
| FR-GPL-15 | Restart stage | `R` | — |
| FR-GPL-16 | Pause / resume | `Escape` | `P` |
| FR-GPL-17 | Toggle camera (chase / bonnet) | `C` | — |

Additional input requirements:

| ID | Requirement | Status |
|----|-------------|--------|
| FR-GPL-20 | Keyboard steering ramps toward the target over time rather than snapping, so that taps give fine control. Ramp-in reaches full lock in 0.35 s; release returns to centre in 0.20 s. | TESTED |
| FR-GPL-21 | Steering authority is reduced with speed: full lock at standstill falls to 35 % of lock at 160 km/h, interpolated smoothly. | TESTED |
| FR-GPL-22 | Brake input applied while the car is stationary or already moving backwards engages reverse rather than braking. | TESTED |
| FR-GPL-23 | Inputs are read as a normalised control state (`throttle`, `brake`, `steer`, `handbrake`) with `throttle`/`brake`/`handbrake` in `[0,1]` and `steer` in `[-1,1]`. | TESTED |
| FR-GPL-24 | When the browser window loses focus, all inputs are released and, if `RUNNING`, the game enters `PAUSED`. | IMPL |

## 3. Run lifecycle

| ID | Requirement | Status |
|----|-------------|--------|
| FR-GPL-30 | A run is *valid* only if the car passes every checkpoint in index order before crossing the finish line. | TESTED |
| FR-GPL-31 | Crossing the finish line with checkpoints missing does not finish the run; the HUD warns that a checkpoint was missed. | TESTED |
| FR-GPL-32 | A run ends when the car crosses the finish plane in the forward direction with all checkpoints collected. | TESTED |
| FR-GPL-33 | If the car comes to rest upside down or leaves the terrain bounds, the game offers a reset-to-track that places the car on the nearest centreline point, facing along the track, at zero speed. The clock keeps running. | TESTED |
| FR-GPL-34 | Reset-to-track is also available on demand via `R`-held or an on-screen prompt after 2 s stationary off-track. | IMPL |

## 4. Difficulty / assists

| ID | Requirement | Status |
|----|-------------|--------|
| FR-GPL-40 | Driver assists sit in a **separate layer on top of the bare physics model**, never inside it. The model in `core/vehicle.js` has no aids by default, and that bare behaviour is what spec 003's acceptance criteria measure. | IMPL |
| FR-GPL-41 | The car uses an automatic gearbox with a simple torque curve; the player does not shift. | IMPL |
| FR-GPL-42 | **Traction control** cuts drive torque on a wheel whose slip ratio exceeds the tyre's peak, in proportion to the excess. | IMPL |
| FR-GPL-43 | **ABS** cuts brake torque on a wheel approaching lock, in proportion to the excess — but leaves the handbrake alone, which is meant to lock the rear axle. | IMPL |
| FR-GPL-44 | **Stability control** bleeds off lateral velocity toward the direction the car is pointing, and steers the yaw rate toward the bicycle-model target for the current steering lock. | IMPL |
| FR-GPL-45 | **Anti-roll** applies a restoring torque toward upright and damps body roll and pitch rate, leaving yaw to the driver. This is what makes a grip multiplier above the 1.34 g static rollover threshold safe. | IMPL |
| FR-GPL-46 | Every aid scales with the number of grounded wheels, so the assists go quiet in the air rather than steering the car mid-jump. | IMPL |
| FR-GPL-47 | Assists ship at the `full` preset: the game should be easy to drive by default. `off`, `standard` and `full` are defined as data in `src/data/assists.js`. | IMPL |

### Assist presets

| Preset | Traction control | ABS | Stability | Anti-roll | Grip × | Character |
|--------|------------------|-----|-----------|-----------|--------|-----------|
| `off` | — | — | — | — | 1.00 | The bare model spec 003 describes. Spins readily. |
| `standard` | 0.60 | 0.70 | 0.45 | 0.60 | 1.12 | Points where you aimed it, but will still slide. |
| `full` | 0.92 | 0.92 | 0.85 | 0.90 | 1.28 | **Default.** Hard to spin, lock up or roll. |

Measured on gravel, provoking a spin at 80 km/h with full lock and a handbrake stab: the
bare model ends at **85° of sideslip** (spun out), `standard` at 15°, `full` at **3°**.
Braking from 100 km/h on tarmac: 43.3 m bare, 34.6 m on `full`.
