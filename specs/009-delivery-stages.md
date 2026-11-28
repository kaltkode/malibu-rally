# 009 — Delivery Stages

Spec-driven delivery. Each milestone passes through the same five gates before the next
milestone starts.

```
  ┌────────┐   ┌────────┐   ┌────────┐   ┌────────────┐   ┌─────────┐
  │  PLAN  │──▶│  DEV   │──▶│ REVIEW │──▶│ UNIT TESTS │──▶│ TESTING │
  │  spec  │   │ build  │   │ critique│  │  automated │   │ in the  │
  │ first  │   │ to spec│   │ vs spec │  │   suite    │   │ browser │
  └────────┘   └────────┘   └───▲────┘   └─────┬──────┘   └────┬────┘
                                └──────────────┴───────────────┘
                                   defects loop back to DEV
```

## Gate definitions

| Gate | Entry condition | Exit condition |
|------|-----------------|----------------|
| **Plan** | A milestone's scope is named | Requirements written with IDs, acceptance criteria measurable |
| **Dev** | Specs approved | Code implements every requirement in scope; statuses → `IMPL` |
| **Review** | Code complete | Code read against the spec; findings fixed or recorded as deviations |
| **Unit tests** | Review clean | Tests exist for each requirement; `npm test` green |
| **Testing** | Suite green | Manual matrix rows for the milestone checked in a browser; statuses → `TESTED` |

## Milestones

### M0 — Foundation `[plan complete]`
Toolchain, project skeleton, spec set, the test harness itself, and the architectural contract
test that keeps `core/` pure.

*Covers:* CON-PRD-13, FR-ARC-01, FR-ARC-02
*Deliverable:* `npm test` runs and the contract test passes against an empty `core/`.

### M1 — The world
Seeded noise, heightfield, sampling, track spline, projection, carving, the three stage
definitions, and a terrain mesh on screen with a free-look camera.

*Covers:* FR-TRK-01…24, FR-TRK-40…42, FR-RND-20…22
*Deliverable:* all three stages render; you can fly over them.

### M2 — The car
Rigid body, suspension, tyre model, drivetrain, brakes, aerodynamics. Procedural car mesh,
wheel posing, chase camera. This is the milestone that decides whether the game is any good.

*Covers:* FR-VEH-01…43, NFR-VEH-01…10, FR-RND-30…33, FR-RND-40…45
*Deliverable:* a car that is genuinely enjoyable to slide around Pine Ridge.

### M3 — The run
State machine, countdown, gates, stage clock, splits, validity, results, reset-to-track.

*Covers:* FR-GPL-01…41, FR-TIM-01…22, FR-TRK-30…35
*Deliverable:* a complete timed run from countdown to results panel.

### M4 — Ghost and records
Recorder, playback, encoding, storage adapter, personal bests, live ghost delta.

*Covers:* FR-GHO-01…22, FR-PER-01…07
*Deliverable:* beat your own time and watch the old run beside you.

### M5 — Presentation
Sky, fog, lighting per stage, shadows, scenery instancing, dust particles, HUD polish, menus.

*Covers:* FR-RND-01…15, FR-RND-23, FR-RND-24, FR-RND-34, FR-UIX-01…15
*Deliverable:* the game looks like a game.

### M6 — Hardening
Performance pass to the 60 FPS target, error boundary, WebGL-absent fallback, private-browsing
degradation, full manual matrix, production build.

*Covers:* NFR-PRD-01…03, FR-ARC-20…22, FR-RND-05, FR-PER-03
*Deliverable:* `npm run build` produces a `dist/` that plays offline from a static server.

## Traceability

`specs/008-test-plan.md` maps every requirement to the test that verifies it. The status column
in each spec document is the single source of truth for progress: `DRAFT → IMPL → TESTED`.
