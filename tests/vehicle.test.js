import { describe, it, expect } from 'vitest';
import { magicFormula, tireForces, slipRatio, slipAngle, peakSlipAngle } from '../src/core/tire.js';
import {
  engineTorque,
  engineBraking,
  createGearboxState,
  stepGearbox,
  driveTorques,
  brakeTorques,
  gearReduction,
  wheelOmegaToRpm,
} from '../src/core/drivetrain.js';
import { CAR_SPEC, GRAVITY } from '../src/data/carSpec.js';
import { Vehicle } from '../src/core/vehicle.js';
import { flatGround, slopeGround } from '../src/core/ground.js';
import { makeRng } from '../src/core/rng.js';
import { carOn, controls, simulate, accelerateTo, NO_INPUT, DT } from './helpers.js';

const DEG = Math.PI / 180;
const { tire } = CAR_SPEC;

/* ------------------------------------------------------------------ tyre model */

describe('tyre model — spec 003 §3', () => {
  const base = {
    slipRatio: 0,
    slipAngle: 0,
    load: 3000,
    mu: 1.0,
    longitudinal: tire.longitudinal,
    lateral: tire.lateral,
  };

  it('FR-VEH-23 — zero vertical load gives exactly zero force', () => {
    const out = tireForces({}, { ...base, load: 0, slipRatio: 0.5, slipAngle: 0.2 });
    expect(out.fx).toBe(0);
    expect(out.fy).toBe(0);
  });

  it('FR-VEH-25 — lateral force peaks between 6 and 12 degrees of slip angle', () => {
    const peak = peakSlipAngle(tire.lateral) / DEG;
    expect(peak).toBeGreaterThan(6);
    expect(peak).toBeLessThan(12);
  });

  it('FR-VEH-25 — lateral force rises monotonically up to the peak', () => {
    const peak = peakSlipAngle(tire.lateral);
    let prev = -Infinity;
    for (let a = 0; a <= peak; a += peak / 60) {
      const f = magicFormula(a, tire.lateral.B, tire.lateral.C, 1, tire.lateral.E);
      expect(f).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = f;
    }
    // …and falls away past the peak.
    const past = magicFormula(peak * 4, tire.lateral.B, tire.lateral.C, 1, tire.lateral.E);
    expect(past).toBeLessThan(prev);
  });

  it('FR-VEH-20 — forces are odd-symmetric in slip', () => {
    for (const s of [0.05, 0.3, 1.2]) {
      expect(magicFormula(-s, 14, 1.4, 1, 0.12)).toBeCloseTo(-magicFormula(s, 14, 1.4, 1, 0.12), 12);
    }
  });

  it('FR-VEH-21 — the combined force never exceeds the friction circle', () => {
    const out = {};
    for (const sr of [-2, -0.3, 0, 0.12, 0.8, 3]) {
      for (const sa of [-0.6, -0.15, 0, 0.09, 0.4]) {
        tireForces(out, { ...base, slipRatio: sr, slipAngle: sa });
        expect(Math.hypot(out.fx, out.fy)).toBeLessThanOrEqual(base.mu * base.load + 1e-9);
      }
    }
  });

  it('FR-VEH-21 — clamping scales both components by the same factor', () => {
    const unclamped = {};
    // Compute the raw forces by asking for each axis alone at a huge load.
    const p = { ...base, slipRatio: 0.9, slipAngle: 0.5 };
    const clamped = tireForces({}, p);
    const rawFx = magicFormula(p.slipRatio, tire.longitudinal.B, tire.longitudinal.C, p.mu * p.load, tire.longitudinal.E);
    const rawFy = -magicFormula(p.slipAngle, tire.lateral.B, tire.lateral.C, p.mu * p.load, tire.lateral.E);
    const rawMag = Math.hypot(rawFx, rawFy);
    expect(rawMag).toBeGreaterThan(p.mu * p.load); // the case is genuinely clamped
    expect(clamped.fx / rawFx).toBeCloseTo(clamped.fy / rawFy, 10);
    void unclamped;
  });

  it('FR-VEH-22 — a higher-mu surface produces strictly more peak force', () => {
    const low = tireForces({}, { ...base, mu: 0.45, slipAngle: 0.157 });
    const high = tireForces({}, { ...base, mu: 1.05, slipAngle: 0.157 });
    expect(Math.abs(high.fy)).toBeGreaterThan(Math.abs(low.fy));
  });

  it('slip ratio and slip angle stay finite at a standstill', () => {
    expect(Number.isFinite(slipRatio(0, 0.33, 0, tire.slipEpsilon))).toBe(true);
    expect(Number.isFinite(slipAngle(0, 0, tire.slipEpsilon))).toBe(true);
    expect(slipRatio(10, 0.33, 0, 1.5)).toBeCloseTo(3.3 / 1.5, 9);
  });
});

/* ------------------------------------------------------------------ drivetrain */

describe('drivetrain — spec 003 §4', () => {
  const { engine, gearbox, brakes } = CAR_SPEC;

  it('FR-VEH-30 — the torque curve peaks at the stated rpm and cuts past the redline', () => {
    const peak = engineTorque(engine.peakTorqueRpm, engine);
    for (let rpm = 800; rpm <= engine.redlineRpm; rpm += 50) {
      expect(engineTorque(rpm, engine)).toBeLessThanOrEqual(peak + 1e-9);
    }
    // Derive the expected peak from the curve rather than restating a magic number
    // (CON-TST-03): the requirement is that the peak sits at `peakTorqueRpm`, not that
    // it has one particular value.
    const curvePeak = Math.max(...engine.torqueCurve.map(([, t]) => t));
    expect(peak).toBeCloseTo(curvePeak, 6);
    const peakEntry = engine.torqueCurve.find(([, t]) => t === curvePeak);
    expect(peakEntry[0]).toBe(engine.peakTorqueRpm);
    expect(engineTorque(engine.redlineRpm + 1, engine)).toBe(0);
  });

  it('engine braking is negative and grows with rpm', () => {
    expect(engineBraking(1000, engine)).toBeLessThan(0);
    expect(engineBraking(6000, engine)).toBeLessThan(engineBraking(1000, engine));
  });

  it('FR-VEH-31 — upshifts at 92 % of redline, downshifts below 45 %', () => {
    const s = createGearboxState();
    const up = engine.redlineRpm * gearbox.upshiftFraction;

    expect(stepGearbox(s, up - 10, DT, CAR_SPEC)).toBe(1);
    expect(s.gear).toBe(1);

    expect(stepGearbox(s, up + 10, DT, CAR_SPEC)).toBe(0);
    expect(s.gear).toBe(2);

    // Torque is cut for the whole shift window (FR-VEH-31).
    let cutTime = 0;
    while (s.shiftTimer > 0) {
      expect(stepGearbox(s, 5000, DT, CAR_SPEC)).toBe(0);
      cutTime += DT;
    }
    // The cut lasts at least the specified time; floating-point accumulation can carry
    // it one step longer, which is correct behaviour (never cut for less than specified).
    expect(cutTime).toBeGreaterThanOrEqual(gearbox.shiftTime - 1e-9);
    expect(cutTime).toBeLessThan(gearbox.shiftTime + 2 * DT);

    const down = engine.redlineRpm * gearbox.downshiftFraction;
    stepGearbox(s, down - 10, DT, CAR_SPEC);
    expect(s.gear).toBe(1);
  });

  it('does not upshift past top gear or downshift below first', () => {
    const s = createGearboxState();
    s.gear = gearbox.ratios.length;
    stepGearbox(s, engine.redlineRpm, DT, CAR_SPEC);
    expect(s.gear).toBe(gearbox.ratios.length);

    s.gear = 1;
    s.shiftTimer = 0;
    stepGearbox(s, 0, DT, CAR_SPEC);
    expect(s.gear).toBe(1);
  });

  it('FR-VEH-36 — reverse engages on request and leaves on release', () => {
    const s = createGearboxState();
    stepGearbox(s, 1000, DT, CAR_SPEC, { reverseRequested: true });
    expect(s.gear).toBe(-1);
    s.shiftTimer = 0;
    stepGearbox(s, 1000, DT, CAR_SPEC, { reverseRequested: false });
    expect(s.gear).toBe(1);
    expect(gearReduction(-1, gearbox)).toBeCloseTo(gearbox.reverseRatio * gearbox.finalDrive, 9);
  });

  it('FR-VEH-32 — drive torque splits 50/50 front/rear then evenly per axle', () => {
    const out = [0, 0, 0, 0];
    driveTorques(out, 100, 1, CAR_SPEC);
    const total = out.reduce((a, b) => a + b, 0);
    const expected = 100 * gearReduction(1, gearbox) * gearbox.efficiency;
    expect(total).toBeCloseTo(expected, 6);
    expect(out[0]).toBeCloseTo(out[1], 12);
    expect(out[2]).toBeCloseTo(out[3], 12);
    expect(out[0] + out[1]).toBeCloseTo(out[2] + out[3], 9);
  });

  it('FR-VEH-33 — brake torque splits 60/40 front/rear', () => {
    const out = [0, 0, 0, 0];
    brakeTorques(out, 1, 0, CAR_SPEC);
    const front = out[0] + out[1];
    const rear = out[2] + out[3];
    expect(front + rear).toBeCloseTo(brakes.maxTorque, 6);
    expect(front / (front + rear)).toBeCloseTo(0.6, 9);
  });

  it('FR-VEH-34 — the handbrake adds torque to the rear axle only', () => {
    const out = [0, 0, 0, 0];
    brakeTorques(out, 0, 1, CAR_SPEC);
    expect(out[0]).toBe(0);
    expect(out[1]).toBe(0);
    expect(out[2] + out[3]).toBeCloseTo(brakes.handbrakeTorque, 6);
  });

  it('wheel speed maps to rpm and clamps to the engine range', () => {
    expect(wheelOmegaToRpm(0, 1, gearbox, engine)).toBe(engine.idleRpm);
    expect(wheelOmegaToRpm(1e6, 1, gearbox, engine)).toBeLessThanOrEqual(engine.redlineRpm * 1.05);
  });
});

/* ------------------------------------------------------------------ the car */

describe('vehicle — spec 003 §6 acceptance criteria', () => {
  it('NFR-VEH-02 — static suspension loads sum to the vehicle weight', () => {
    const v = carOn('tarmac');
    simulate(v, NO_INPUT, 3);
    const total = v.wheels.reduce((a, w) => a + w.load, 0);
    expect(total).toBeCloseTo(CAR_SPEC.mass * GRAVITY, -2);
    expect(Math.abs(total - CAR_SPEC.mass * GRAVITY) / (CAR_SPEC.mass * GRAVITY)).toBeLessThan(0.01);
  });

  it('NFR-VEH-01 — settles after a 1 m drop and then stays put', () => {
    const v = carOn('tarmac');
    v.position.y += 1.0;
    simulate(v, NO_INPUT, 2.5);
    const settled = v.position.y;
    let maxDeviation = 0;
    simulate(v, NO_INPUT, 2, (veh) => {
      maxDeviation = Math.max(maxDeviation, Math.abs(veh.position.y - settled));
      return false;
    });
    expect(maxDeviation).toBeLessThan(0.003);
  });

  it('FR-VEH-10 — suspension never pulls the car toward the ground', () => {
    const v = carOn('tarmac');
    v.position.y += 0.6;
    simulate(v, NO_INPUT, 3, (veh) => {
      for (const w of veh.wheels) expect(w.load).toBeGreaterThanOrEqual(0);
      return false;
    });
  });

  it('FR-VEH-11 — a car high in the air has no grounded wheels and no load', () => {
    const v = carOn('tarmac');
    v.position.y += 50;
    v.step(DT, NO_INPUT);
    expect(v.groundedWheelCount()).toBe(0);
    for (const w of v.wheels) {
      expect(w.load).toBe(0);
      expect(w.fx).toBe(0);
      expect(w.fy).toBe(0);
    }
  });

  it('NFR-VEH-03 — 0 to 100 km/h on tarmac takes between 4.5 and 9.0 s', () => {
    const t = accelerateTo(carOn('tarmac'), 100);
    expect(t).not.toBeNull();
    expect(t).toBeGreaterThan(4.5);
    expect(t).toBeLessThan(9.0);
  });

  it('NFR-VEH-04 — top speed lands between 180 and 260 km/h', () => {
    const v = carOn('tarmac');
    simulate(v, controls({ throttle: 1 }), 90);
    const kmh = v.forwardSpeed * 3.6;
    expect(kmh).toBeGreaterThan(180);
    expect(kmh).toBeLessThanOrEqual(260);
  });

  it('NFR-VEH-05 — straight-line drift stays under 0.5 m over 10 s at ~80 km/h', () => {
    const v = carOn('tarmac');
    simulate(v, controls({ throttle: 1 }), 30, (veh) => veh.forwardSpeed * 3.6 >= 80);
    const x0 = v.position.x;
    simulate(v, controls({ throttle: 0.32 }), 10);
    expect(Math.abs(v.position.x - x0)).toBeLessThan(0.5);
  });

  function brakingDistance(surface) {
    const v = carOn(surface);
    simulate(v, controls({ throttle: 1 }), 40, (veh) => veh.forwardSpeed * 3.6 >= 100);
    const z0 = v.position.z;
    let distance = null;
    simulate(v, controls({ brake: 1 }), 20, (veh) => {
      if (veh.forwardSpeed <= 0.2) {
        distance = Math.abs(veh.position.z - z0);
        return true;
      }
      return false;
    });
    return distance;
  }

  it('NFR-VEH-06 — 100-0 km/h on tarmac stops within 35 to 60 m', () => {
    const d = brakingDistance('tarmac');
    expect(d).not.toBeNull();
    expect(d).toBeGreaterThan(35);
    expect(d).toBeLessThan(60);
  });

  it('NFR-VEH-07 — braking on gravel takes at least 25 % more distance', () => {
    const tarmac = brakingDistance('tarmac');
    const gravel = brakingDistance('gravel');
    expect(gravel / tarmac).toBeGreaterThan(1.25);
  });

  it('NFR-VEH-08 — steady cornering loads the outside wheels more than the inside', () => {
    const v = carOn('tarmac');
    simulate(v, controls({ throttle: 1 }), 30, (veh) => veh.forwardSpeed * 3.6 >= 70);
    // Steer right; the left-hand wheels are then on the outside of the corner.
    // Sample mid-corner rather than at the end, and keep the car within its grip limit.
    let left = 0;
    let right = 0;
    simulate(v, controls({ throttle: 0.3, steer: 0.45 }), 1.5, (veh, t) => {
      if (t > 1.0) {
        left += veh.wheels[0].load + veh.wheels[2].load;
        right += veh.wheels[1].load + veh.wheels[3].load;
      }
      return false;
    });
    expect(right).toBeGreaterThan(0);
    expect(left).toBeGreaterThan(right * 1.05);
    // The car must slide, not tip: at least three wheels stay on the ground throughout.
    expect(v.groundedWheelCount()).toBeGreaterThanOrEqual(3);
  });

  it('FR-VEH-34 — the handbrake induces rotation that braking alone does not', () => {
    function yawAfter(input) {
      const v = carOn('gravel');
      simulate(v, controls({ throttle: 1 }), 30, (veh) => veh.forwardSpeed * 3.6 >= 70);
      simulate(v, input, 1.2);
      return Math.abs(v.angularVelocity.y);
    }
    const withHandbrake = yawAfter(controls({ steer: 0.7, handbrake: 1 }));
    const withoutHandbrake = yawAfter(controls({ steer: 0.7, handbrake: 0 }));
    expect(withHandbrake).toBeGreaterThan(withoutHandbrake);
  });

  it('FR-GPL-21 — steering authority falls with speed', () => {
    const slow = carOn('tarmac');
    slow.step(DT, controls({ steer: 1 }));
    const slowAngle = Math.abs(slow.wheels[0].steerAngle);

    const fast = carOn('tarmac');
    simulate(fast, controls({ throttle: 1 }), 40, (veh) => veh.forwardSpeed * 3.6 >= 160);
    fast.step(DT, controls({ steer: 1 }));
    const fastAngle = Math.abs(fast.wheels[0].steerAngle);

    expect(slowAngle).toBeCloseTo(CAR_SPEC.steering.maxLock, 6);
    expect(fastAngle).toBeLessThan(slowAngle * 0.5);
  });

  it('FR-GPL-12 / FR-GPL-13 — positive steer turns the car right, negative turns it left', () => {
    function yawAfter(steer) {
      const v = carOn('tarmac');
      simulate(v, controls({ throttle: 1 }), 30, (veh) => veh.forwardSpeed * 3.6 >= 60);
      const before = { ...v.position };
      simulate(v, controls({ throttle: 0.3, steer }), 1.5);
      // Starting heading is -Z, so a right turn moves the car toward +X.
      return v.position.x - before.x;
    }
    expect(yawAfter(0.5)).toBeGreaterThan(0.5);
    expect(yawAfter(-0.5)).toBeLessThan(-0.5);
  });

  it('only the front wheels steer', () => {
    const v = carOn('tarmac');
    v.step(DT, controls({ steer: 1 }));
    expect(v.wheels[0].steerAngle).not.toBe(0);
    expect(v.wheels[1].steerAngle).not.toBe(0);
    expect(v.wheels[2].steerAngle).toBe(0);
    expect(v.wheels[3].steerAngle).toBe(0);
  });

  it('FR-VEH-43 — angular velocity is clamped', () => {
    const v = carOn('tarmac');
    v.angularVelocity.y = 500;
    v.step(DT, NO_INPUT);
    const mag = Math.hypot(v.angularVelocity.x, v.angularVelocity.y, v.angularVelocity.z);
    expect(mag).toBeLessThanOrEqual(CAR_SPEC.limits.maxAngularVelocity + 1e-9);
  });

  it('FR-VEH-42 — a fully airborne car has its spin damped', () => {
    const v = new Vehicle({ ground: flatGround() });
    v.reset({ x: 0, y: 0, z: 0, headingX: 0, headingZ: -1 });
    v.position.y += 60;
    v.angularVelocity.y = 5;
    const before = v.angularVelocity.y;
    for (let i = 0; i < 60; i++) v.step(DT, NO_INPUT);
    expect(v.groundedWheelCount()).toBe(0);
    expect(Math.abs(v.angularVelocity.y)).toBeLessThan(Math.abs(before));
  });

  it('FR-VEH-03 / slope — the car rolls downhill when left in neutral on a gradient', () => {
    const v = new Vehicle({ ground: slopeGround({ grade: 0.15 }) });
    v.reset({ x: 0, y: 0, z: 0, headingX: 1, headingZ: 0 });
    simulate(v, NO_INPUT, 4);
    // Downhill is -X, since height rises with +X.
    expect(v.position.x).toBeLessThan(-0.2);
  });

  it('FR-VEH-05 / NFR-VEH-10 — the same input script gives an identical final state', () => {
    const script = (veh, t) =>
      controls({
        throttle: t < 4 ? 1 : 0.4,
        brake: t > 7 ? 1 : 0,
        steer: Math.sin(t * 1.7) * 0.8,
        handbrake: t > 5.5 && t < 6 ? 1 : 0,
      });

    const a = carOn('gravel');
    const b = carOn('gravel');
    simulate(a, script, 10);
    simulate(b, script, 10);
    expect(JSON.stringify(a.getState())).toBe(JSON.stringify(b.getState()));
  });

  it('NFR-VEH-09 — a 60 s randomised-input soak produces no NaN and no runaway values', () => {
    const rng = makeRng(20261128);
    const v = carOn('gravel');
    let input = controls();
    const steps = Math.round(60 / DT);
    for (let i = 0; i < steps; i++) {
      if (i % 24 === 0) {
        input = controls({
          throttle: rng(),
          brake: rng() < 0.25 ? rng() : 0,
          steer: rng() * 2 - 1,
          handbrake: rng() < 0.12 ? 1 : 0,
        });
      }
      v.step(DT, input);
    }
    expect(v.unstable).toBe(false);
    for (const value of [v.position.x, v.position.y, v.position.z, v.velocity.x, v.velocity.y, v.velocity.z]) {
      expect(Number.isFinite(value)).toBe(true);
    }
    expect(v.speed).toBeLessThan(120); // < 432 km/h: nothing has exploded
    expect(Math.abs(v.position.y)).toBeLessThan(50);
    expect(Math.hypot(v.angularVelocity.x, v.angularVelocity.y, v.angularVelocity.z))
      .toBeLessThanOrEqual(CAR_SPEC.limits.maxAngularVelocity + 1e-9);
    for (const w of v.wheels) {
      expect(Number.isFinite(w.omega)).toBe(true);
      expect(Number.isFinite(w.load)).toBe(true);
    }
  });

  it('rejects construction without a ground provider', () => {
    expect(() => new Vehicle({})).toThrow(/ground/i);
  });
});
