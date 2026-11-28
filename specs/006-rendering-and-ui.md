# 006 — Rendering & UI Specification

## 1. Renderer

| ID | Requirement | Status |
|----|-------------|--------|
| FR-RND-01 | Rendering uses `THREE.WebGLRenderer` with antialiasing enabled and `setPixelRatio(min(devicePixelRatio, 2))`. | IMPL |
| FR-RND-02 | Colour management uses the three.js default (`SRGBColorSpace` output, linear working space); materials are physically based. | IMPL |
| FR-RND-03 | Tone mapping is `ACESFilmicToneMapping` with exposure 1.0. | IMPL |
| FR-RND-04 | The canvas resizes to the window with correct camera aspect on `resize`, debounced to one update per frame. | IMPL |
| FR-RND-05 | If WebGL is unavailable, the page shows a readable error panel instead of a blank canvas or a thrown exception. | IMPL |
| FR-RND-06 | The render loop is driven by `requestAnimationFrame` and is suspended while the tab is hidden. | IMPL |

## 2. Lighting and atmosphere

| ID | Requirement | Status |
|----|-------------|--------|
| FR-RND-10 | One `DirectionalLight` acts as the sun, with a shadow camera fitted around the camera's near region rather than the whole world. | IMPL |
| FR-RND-11 | Shadows use `PCFSoftShadowMap` at 2048². The car and scenery cast; the terrain receives. | IMPL |
| FR-RND-12 | A `HemisphereLight` provides sky/ground ambient fill. | IMPL |
| FR-RND-16 | A prefiltered environment probe is generated at runtime from the stage's own sky gradient and set as `scene.environment`. Without it every `metalness: 1` surface renders black — chrome bumpers, trim and wheels have no diffuse term and nothing to reflect. It is computed into a `DataTexture`, never loaded. | IMPL |
| FR-RND-13 | Exponential-squared fog matched to the sky colour hides the terrain tile edge; far plane and fog density are tuned so the tile boundary is never visible. | IMPL |
| FR-RND-14 | The sky is a gradient produced by a shader on a large sphere — no texture file. | IMPL |
| FR-RND-15 | Each stage declares its own sun angle, sky colours and fog density to give it a distinct mood. | IMPL |

## 3. Terrain and scenery rendering

| ID | Requirement | Status |
|----|-------------|--------|
| FR-RND-20 | The terrain mesh is built once per stage from the heightfield as an indexed `BufferGeometry` with per-vertex normals. | IMPL |
| FR-RND-21 | Surface type is conveyed by vertex colour, blended at surface boundaries, so road and verge are visually distinct without textures. | IMPL |
| FR-RND-22 | A subtle procedural noise in the fragment shader (or baked into vertex colours) breaks up flat-colour banding. | IMPL |
| FR-RND-23 | Scenery is drawn with `InstancedMesh`, one instance group per prop type. | IMPL |
| FR-RND-24 | Road edge marker posts are instanced along both edges of the track at 25 m intervals. | IMPL |

## 4. Car rendering

| ID | Requirement | Status |
|----|-------------|--------|
| FR-RND-30 | The car is assembled procedurally from primitive geometries and extruded profiles — no model files. | IMPL |
| FR-RND-35 | The car is modelled as a **1976 Chevelle Malibu Classic coupe** from the three-view photo reference in [`reference/chevelle.jpg`](reference/chevelle.jpg): long bonnet and short deck, formal coupe roofline under a white vinyl top, heavy chrome bumpers with period bumper guards, stacked rectangular headlights flanking a full-width grille, amber side markers on the wings, and rally wheels with chrome trim rings and whitewall tyres. | IMPL |
| FR-RND-36 | The body shell is built from a side profile extruded across the car with both wheel arches cut into it, so the arches are real openings with the wheels visible inside them. | IMPL |
| FR-RND-37 | The reference photo is **modelling reference only**. It is not loaded, decoded or shipped at runtime, so `CON-PRD-14` still holds. | IMPL |
| FR-RND-38 | The glasshouse is a **frame with openings**, not a solid block: roof, sail panels, A- and B-pillars are opaque, and the windscreen, side glass and rear window are separate transparent panes. You can see through the car. | IMPL |
| FR-RND-39 | A cabin interior — dashboard, steering wheel, front and rear seats, parcel shelf — is modelled behind the glass. Without it the glazing would show the road straight through the car. | IMPL |
| FR-RND-40 | Glass casts no shadow: a transparent pane with a solid shadow reads as a black panel on the ground. | IMPL |
| FR-RND-41 | The car has twin chrome tailpipes under the rear bumper, as on the reference. | IMPL |
| FR-RND-31 | Wheel meshes are positioned from the physics wheel state each frame: suspension compression moves them vertically, steering rotates them about the up axis, and wheel spin rotates them about their axle. | IMPL |
| FR-RND-32 | Brake lights illuminate when brake input is non-zero. | IMPL |
| FR-RND-33 | The rendered car pose is interpolated between the previous and current physics states using the accumulator remainder, so motion is smooth at any frame rate. | IMPL |
| FR-RND-34 | Dust/spray particles are emitted from wheels when slipping on loose surfaces, scaled by slip magnitude and surface looseness. | IMPL |

## 5. Camera

| ID | Requirement | Status |
|----|-------------|--------|
| FR-RND-40 | The default camera is a chase camera positioned behind and above the car. | IMPL |
| FR-RND-41 | The chase camera's position is critically damped toward its target, so it lags smoothly rather than snapping. | IMPL |
| FR-RND-42 | The camera follows the car's **velocity** direction rather than its facing direction, so during a drift the camera stays pointed down the road and the car visibly slides sideways on screen. Blend toward facing direction at low speed. | IMPL |
| FR-RND-43 | Field of view widens with speed (from 62° to 78° between 0 and 200 km/h) to amplify the sense of speed. | IMPL |
| FR-RND-44 | A bonnet camera is available via `C`, rigidly attached to the chassis. | IMPL |
| FR-RND-45 | The camera never clips below the terrain surface; it is pushed up to stay at least 0.5 m above ground. | IMPL |

## 6. HUD

The HUD is **DOM overlaid on the canvas**, not drawn in WebGL — it is easier to style and test.

```
┌──────────────────────────────────────────────────────┐
│  PINE RIDGE                              1:04.382    │  ← stage name, stage clock
│                                     PB  1:02.117     │
│                                                      │
│                      [ 3 ]                           │  ← countdown (centre, transient)
│                                                      │
│              ▸ SPLIT 2   −0.84                       │  ← split delta (transient)
│                                                      │
│  ┌────────┐                              GHOST       │
│  │  147   │                              +0.31       │  ← live ghost delta
│  │  km/h  │   ████████░░░░  4                        │
│  └────────┘   rev bar      gear                      │
└──────────────────────────────────────────────────────┘
```

| ID | Requirement | Status |
|----|-------------|--------|
| FR-UIX-01 | The HUD shows speed in km/h as an integer, never negative (reverse shows magnitude). | IMPL |
| FR-UIX-02 | The HUD shows the running stage clock, updated every frame. | IMPL |
| FR-UIX-03 | The HUD shows the personal best for the current stage, or `--:--.---` when none exists. | IMPL |
| FR-UIX-04 | The HUD shows a rev bar and current gear. | IMPL |
| FR-UIX-05 | The HUD shows the live ghost delta when a ghost is active. | IMPL |
| FR-UIX-06 | Transient elements (countdown, split delta, warnings) appear and fade without shifting the layout of persistent elements. | IMPL |
| FR-UIX-07 | All HUD text remains legible against both bright sky and dark terrain (text shadow or backing plate). | IMPL |

## 7. Menus

| ID | Requirement | Status |
|----|-------------|--------|
| FR-UIX-10 | The main menu lists the three stages with name, length, surface and personal best. | IMPL |
| FR-UIX-11 | The menu offers a controls reference. | IMPL |
| FR-UIX-12 | The menu offers "clear all records" behind a confirmation. | IMPL |
| FR-UIX-13 | The pause overlay offers resume, restart and return to menu. | IMPL |
| FR-UIX-14 | Menus are keyboard navigable (arrows + Enter) as well as clickable. | IMPL |
| FR-UIX-15 | A loading indicator is shown while a stage's terrain is generated. | IMPL |

## 8. Visual direction

No reference images are fetched or embedded. The look is a deliberately **stylised, low-detail
realism**: flat-shaded terrain with vertex colour, a strong directional sun, long shadows, heavy
atmospheric fog, and a saturated sky gradient per stage. This reads as rally at a glance while
staying entirely procedural and offline — in line with `CON-PRD-11` and `CON-PRD-14`.
