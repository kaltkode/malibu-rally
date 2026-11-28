# 003 — Vehicle Physics Specification

The vehicle model is a **rigid body with four raycast wheels**. It is implemented in pure
JavaScript with no three.js dependency so it can be unit-tested on Node.

## 1. Rigid body

State, all in world space unless noted:

| Symbol | Meaning | Units |
|--------|---------|-------|
| `p` | position of centre of mass | m |
| `v` | linear velocity | m/s |
| `q` | orientation (quaternion, body→world) | — |
| `ω` | angular velocity | rad/s |

| ID | Requirement | Status |
|----|-------------|--------|
| FR-VEH-01 | The body is integrated semi-implicitly: accumulate forces → `v += (F/m)·dt` → `p += v·dt`, and likewise for angular motion using the inertia tensor. | TESTED |
| FR-VEH-02 | The inertia tensor is the solid-box tensor for the chassis dimensions, expressed in body space and rotated into world space each step. | TESTED |
| FR-VEH-03 | Gravity is `9.81 m/s²` applied at the centre of mass. | TESTED |
| FR-VEH-04 | The simulation runs at a **fixed timestep of 1/120 s** driven by an accumulator; at most 5 physics substeps are run per rendered frame to avoid a spiral of death. | TESTED |
| FR-VEH-05 | Given identical initial state and an identical input sequence, the simulation produces bit-identical results across runs (no use of `Math.random`, no dependence on wall-clock time inside the step). | TESTED |

### Chassis parameters (baseline tune)

The car is a **1976 Chevelle Malibu Classic coupe**, stage prepared. Dimensions, wheelbase
and track follow the real vehicle; see [the visual reference](reference/chevelle.jpg) and
spec 006 §4. The standard smog-era 350 could not come close to the acceleration criteria
below, so the engine is a built big block and the gearbox is a period close-ratio four-speed
behind a 4.11 axle.

| Parameter | Value |
|-----------|-------|
| Mass | 1700 kg |
| Dimensions (w × h × l) | 1.95 × 1.37 × 5.33 m |
| Centre of mass height | 0.23 m above axle line (0.58 m above ground) |
| Wheelbase | 2.95 m |
| Track width | 1.56 m |
| Drive layout | All-wheel drive, 50/50 torque split |
| Static rollover threshold | 1.34 g |

> *Revised during M2.* The first draft put the centre of mass 0.45 m above the axle line,
> i.e. 0.78 m above the ground. With a 1.52 m track that is a static rollover threshold of
> 0.97 g — **below** the 1.05 μ of the tarmac tyres, so the car tipped over in any committed
> tarmac corner rather than sliding. A real rally car sits far lower. The height was wrong;
> the rest of the geometry was not.

## 2. Suspension

Each wheel casts a ray from its attachment point along the chassis' local down axis.

```
          attachment
              │
              │  restLength
              ▼
         ┌────────┐      compression = restLength - hitDistance
         │  wheel │
         └────────┘
      ───────────────   terrain
```

| ID | Requirement | Status |
|----|-------------|--------|
| FR-VEH-10 | Suspension force is `F = k·compression + c·(−compressionRate)`, clamped to be non-negative (a suspension can push, never pull). | TESTED |
| FR-VEH-11 | When the ray finds no ground within `restLength + maxTravel`, the wheel is airborne and contributes no suspension or tyre force. | TESTED |
| FR-VEH-12 | Suspension force is applied at the contact point along the contact normal, producing both linear acceleration and a torque about the centre of mass — this is what creates weight transfer. | TESTED |
| FR-VEH-13 | Compression is clamped to `[0, maxTravel]`; bottoming out does not produce unbounded force. | TESTED |
| FR-VEH-14 | The per-wheel vertical load `Fz` computed by the suspension is the load used by the tyre model in the same step. | TESTED |

| Parameter | Value |
|-----------|-------|
| Spring rate `k` | 38 000 N/m |
| Damping `c` (compression) | 4 400 N·s/m |
| Damping `c` (rebound) | 3 000 N·s/m |
| Rest length | 0.45 m |
| Max travel | 0.22 m |
| Wheel radius | 0.35 m |

## 3. Tyre model

For each grounded wheel, velocity at the contact point is decomposed into the wheel's
longitudinal and lateral directions in the contact plane.

**Slip ratio** `κ = (ω_w·r − v_long) / max(|v_long|, v_ε)`, with `v_ε = 1.5 m/s` to keep the
expression finite at low speed.

**Slip angle** `α = atan2(v_lat, max(|v_long|, v_ε))`.

Both are fed through a simplified Pacejka magic formula:

```
F(s) = D · sin( C · atan( B·s − E·(B·s − atan(B·s)) ) )
```

| ID | Requirement | Status |
|----|-------------|--------|
| FR-VEH-20 | Longitudinal and lateral tyre forces are produced by the magic formula above with per-axis `B, C, E` coefficients and `D = μ_surface · Fz`. | TESTED |
| FR-VEH-21 | The combined force is limited to a **friction circle**: if `√(Fx² + Fy²) > μ·Fz`, both components are scaled down by the same factor. This makes braking and cornering compete for grip. | TESTED |
| FR-VEH-22 | `μ` is taken from the surface under that individual wheel, so a car straddling tarmac and gravel has asymmetric grip. | TESTED |
| FR-VEH-23 | The tyre force magnitude returned for zero vertical load is exactly zero. | TESTED |
| FR-VEH-24 | At low speed, lateral force is blended toward a direct velocity-damping term so the car comes to a clean stop instead of jittering. | TESTED |
| FR-VEH-25 | The magic formula is monotonic up to its peak and the peak lateral force occurs at a slip angle between 6° and 12°. | TESTED |

| Coefficient | Longitudinal | Lateral |
|-------------|--------------|---------|
| `B` (stiffness) | 16.0 | 14.0 |
| `C` (shape) | 1.45 | 1.40 |
| `E` (curvature) | 0.20 | 0.12 |

Slip ratio is dimensionless and **slip angle is in radians**. These values put the lateral
peak at 9.0° (FR-VEH-25) and the longitudinal peak at a slip ratio of 0.13. A locked wheel
retains 76 % of peak longitudinal grip, which is what makes threshold braking worth learning.

> *Revised during M2.* The first draft of this table (`B` 10.0/8.5, `C` 1.65/1.35,
> `E` 0.35/0.95) was wrong: solving the magic formula for its stationary point puts the
> lateral peak of those coefficients at roughly 100° of slip angle, which violates
> FR-VEH-25 and would have made the car undriveable. The requirement was correct; the
> coefficients were not.

### Surface friction coefficients

| Surface | μ | Notes |
|---------|---|-------|
| `tarmac` | 1.05 | high grip, sharp breakaway |
| `gravel` | 0.72 | the default rally surface |
| `dirt` | 0.62 | softer, more rotation |
| `scrub` | 0.50 | the desert verge: loose sand and stones |
| `grass` | 0.45 | off-track, punishing |
| `snow` | 0.35 | reserved for a future stage |

## 4. Drivetrain and brakes

| ID | Requirement | Status |
|----|-------------|--------|
| FR-VEH-30 | Engine torque is read from a torque curve indexed by engine RPM, derived from wheel angular velocity through the current gear and final drive. | TESTED |
| FR-VEH-31 | The gearbox shifts automatically: up at 92 % of redline, down below 45 % of redline, with a 0.25 s torque cut during a shift. | TESTED |
| FR-VEH-32 | Drive torque is split 50/50 front/rear, then evenly across each axle's two wheels. | TESTED |
| FR-VEH-33 | Brake torque opposes wheel rotation and is distributed 60 % front / 40 % rear. | TESTED |
| FR-VEH-34 | The handbrake applies a large brake torque to the rear wheels only and reduces rear lateral grip to 55 % of nominal while held, enabling handbrake turns. | TESTED |
| FR-VEH-35 | Wheel angular velocity is integrated from applied drive torque, brake torque, and the reaction torque of the longitudinal tyre force. | TESTED |
| FR-VEH-36 | Reverse is a single gear with a reduced top speed. | TESTED |

| Parameter | Value |
|-----------|-------|
| Peak torque | 575 N·m @ 4 800 rpm |
| Engine + clutch inertia | 0.24 kg·m² |
| Redline | 7 200 rpm |
| Gear ratios | 2.64, 1.75, 1.34, 1.00 (close-ratio four-speed) |
| Reverse ratio | 2.90 |
| Final drive | 4.11 |
| Max brake torque | 7 400 N·m |
| Handbrake torque | 6 000 N·m (rear only) |
| Max steering lock | 34° |

## 5. Aerodynamics and stability

| ID | Requirement | Status |
|----|-------------|--------|
| FR-VEH-40 | Aerodynamic drag is `F = ½·ρ·Cd·A·v²` opposing velocity, with `Cd·A = 1.12 m²` and `ρ = 1.225 kg/m³`. | TESTED |
| FR-VEH-41 | Rolling resistance proportional to vertical load is applied to each grounded wheel. | TESTED |
| FR-VEH-42 | While fully airborne, a weak angular damping is applied so the car does not spin uncontrollably in flight. | TESTED |
| FR-VEH-43 | Angular velocity magnitude is clamped to a maximum of 8 rad/s to keep the integrator stable after heavy impacts. | TESTED |

## 6. Acceptance criteria (measurable)

These are the numeric behaviours the unit tests assert.

| ID | Criterion | Status |
|----|-----------|--------|
| NFR-VEH-01 | Dropped from 1 m onto flat ground, the car settles to a steady ride height within 2.5 s and stays within ±3 mm of it thereafter. | TESTED |
| NFR-VEH-02 | At rest on flat ground, the sum of the four suspension loads equals the car's weight within 1 %. | TESTED |
| NFR-VEH-03 | Full throttle from rest on tarmac reaches 100 km/h in 4.5–9.0 s. | TESTED |
| NFR-VEH-04 | Full throttle from rest on tarmac reaches a top speed between 180 and 260 km/h. | TESTED |
| NFR-VEH-05 | Driving at 80 km/h with zero steering input for 10 s on flat ground deviates less than 0.5 m laterally. | TESTED |
| NFR-VEH-06 | Braking at full pressure from 100 km/h on tarmac stops the car in 35–60 m. | TESTED |
| NFR-VEH-07 | The same run on gravel takes at least 25 % more distance than on tarmac. | TESTED |
| NFR-VEH-08 | Under steady cornering, the outside wheels carry more load than the inside wheels (weight transfer is present and signed correctly), and the car slides rather than rolling over. | TESTED |
| NFR-VEH-09 | No state variable becomes `NaN` or exceeds physical bounds over a 60 s randomised-input soak run. | TESTED |
| NFR-VEH-10 | A 10 s simulation with a fixed input script produces identical final state across two independent runs. | TESTED |
