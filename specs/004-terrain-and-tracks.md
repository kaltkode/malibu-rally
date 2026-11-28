# 004 — Terrain & Tracks Specification

## 1. Terrain

Terrain is a **heightfield**: a regular grid of heights over a square world tile. It is
generated deterministically from a seed so that a stage is identical on every load and on
every machine, and so the physics tests can sample it without a renderer.

| ID | Requirement | Status |
|----|-------------|--------|
| FR-TRK-01 | A stage's terrain is a square heightfield of `N×N` samples covering `S×S` metres, with `N = 257` and `S = 1024` m (4 m spacing). | TESTED |
| FR-TRK-02 | Heights come from fractal value noise (fBm, 5 octaves, lacunarity 2.0, gain 0.5) driven by a seeded PRNG. | TESTED |
| FR-TRK-03 | The PRNG is a deterministic 32-bit integer hash; the same seed always yields the same heightfield. No `Math.random`. | TESTED |
| FR-TRK-04 | `sampleHeight(x, z)` returns the bilinearly interpolated height at any world position inside the tile. | TESTED |
| FR-TRK-05 | `sampleNormal(x, z)` returns the surface normal derived from central differences of the heightfield, normalised. | TESTED |
| FR-TRK-06 | Sampling outside the tile returns the height of the nearest edge sample and an up normal, rather than `NaN`. | TESTED |
| FR-TRK-07 | `sampleHeight` at an exact grid node equals that node's stored height to within floating-point tolerance. | TESTED |

## 2. Track geometry

A track is a **centreline spline** with width and surface metadata.

| ID | Requirement | Status |
|----|-------------|--------|
| FR-TRK-10 | A track centreline is a Catmull-Rom spline through an ordered list of control points. | TESTED |
| FR-TRK-11 | The spline is resampled into a polyline of roughly equal arc-length segments (target 2 m) and cached; all queries use the polyline, not the spline, so results are stable and cheap. | TESTED |
| FR-TRK-12 | `project(x, z)` returns the nearest point on the centreline as `{ distanceAlong, lateralOffset, tangent, segmentIndex }`. | TESTED |
| FR-TRK-13 | `lateralOffset` is signed: negative to the left of the direction of travel, positive to the right. | TESTED |
| FR-TRK-14 | A position is *on-track* when `|lateralOffset| ≤ width/2`, and off-track otherwise. | TESTED |
| FR-TRK-15 | Track width is per-stage and may vary along the spline by linear interpolation between control points. | TESTED |
| FR-TRK-16 | Surface type is defined per control point and resolved per world position by the nearest centreline sample; off-track positions always resolve to the stage's off-track surface (default `grass`). | TESTED |

## 3. Carving the track into the terrain

The raw noise terrain is modified so that the road is drivable.

```
 height
   │        ╭──╮ natural noise
   │   ╭────╯  ╰───╮
   │ ──┴─ ▓▓▓▓▓▓ ─┴──   ▓ = flattened road corridor
   └──────────────────► lateral distance from centreline
      shoulder │ road │ shoulder
```

| ID | Requirement | Status |
|----|-------------|--------|
| FR-TRK-20 | After noise generation, every heightfield sample within `width/2 + shoulder` of the centreline is blended toward the centreline's own height at that arc position. | TESTED |
| FR-TRK-21 | The blend weight is 1.0 within `width/2` (fully flattened to the road profile) and falls smoothly (smoothstep) to 0.0 at `width/2 + shoulder`, so there is no cliff at the road edge. | TESTED |
| FR-TRK-22 | The centreline's own height profile is smoothed along its length so the road has gentle gradients rather than following the noise. Maximum road gradient is 12 %. | TESTED |
| FR-TRK-23 | Carving is idempotent: carving an already-carved heightfield with the same track changes nothing measurably. | TESTED |
| FR-TRK-24 | After carving, the terrain height at any on-track position differs from the centreline height at the same arc position by at most 0.35 m (road camber/undulation budget). | TESTED |

| Parameter | Value |
|-----------|-------|
| Shoulder width | 6 m each side |
| Road gradient limit | 12 % |
| Centreline smoothing window | 9 samples |

## 4. Checkpoints, start and finish

| ID | Requirement | Status |
|----|-------------|--------|
| FR-TRK-30 | The start line is a plane perpendicular to the centreline tangent at `distanceAlong = 0`. | TESTED |
| FR-TRK-31 | The finish line is the same construction at `distanceAlong = trackLength`. | TESTED |
| FR-TRK-32 | Checkpoints are placed at even arc-length intervals; each stage declares a checkpoint count (default 4 intermediate splits). | TESTED |
| FR-TRK-33 | Crossing is detected by the sign change of the car's `distanceAlong` past the gate's arc position between two consecutive physics steps, in the forward direction only. | TESTED |
| FR-TRK-34 | Gate crossing detection is robust at high speed: a car travelling 250 km/h covers 0.58 m per physics step, far below the 2 m polyline resolution, so no gate can be skipped. | TESTED |
| FR-TRK-35 | Reversing back across a gate un-collects nothing; checkpoints once collected stay collected. | TESTED |

## 5. The three v1 stages

| Stage | Seed | Character | Surface mix | Target length |
|-------|------|-----------|-------------|---------------|
| **Pine Ridge** | 1337 | Fast, flowing forest stage. Long sweepers, a few crests. The tutorial stage. | gravel throughout | ~2.2 km |
| **Col de Ruisseau** | 4242 | Mountain tarmac. Tight hairpins, big elevation change, narrow. | tarmac, gravel on the hairpin apexes | ~2.8 km |
| **Dust Bowl** | 909 | Open desert. Wide, loose, high speed, long braking zones. | dirt with gravel sections | ~3.1 km |

| ID | Requirement | Status |
|----|-------------|--------|
| FR-TRK-40 | Three stages ship with v1, defined as data (control points, widths, surfaces, seed) in a stage definition module. | TESTED |
| FR-TRK-41 | Every stage is verifiably completable: the centreline is continuous, gradients are within limits, and no gate is unreachable. | TESTED |
| FR-TRK-42 | Stage definitions are pure data with no three.js types, so they can be loaded in tests. | TESTED |

## 6. Scenery

| ID | Requirement | Status |
|----|-------------|--------|
| FR-TRK-50 | Scenery (trees, rocks, marker posts) is scattered procedurally from the stage seed and never placed on-track. | IMPL |
| FR-TRK-51 | Scenery is visual only in v1 — it has no collision. Leaving the road is punished by grip, not by hitting a tree. | IMPL |
| FR-TRK-52 | Scenery uses instanced meshes so that thousands of objects cost a handful of draw calls. | IMPL |
