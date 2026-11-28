/**
 * Engine, gearbox and brakes. Spec 003 §4. Pure functions plus a small gearbox state
 * object; no three.js, no DOM, no wall-clock time.
 */

import { clamp } from './math.js';

const RPM_PER_RAD_S = 60 / (2 * Math.PI);

/**
 * Engine torque at a given rpm, interpolated from the curve (FR-VEH-30).
 * Returns 0 above the redline (fuel cut) and holds the first curve value below it.
 */
export function engineTorque(rpm, engine) {
  if (rpm > engine.redlineRpm) return 0;
  const curve = engine.torqueCurve;
  if (rpm <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [r1, t1] = curve[i];
    if (rpm <= r1) {
      const [r0, t0] = curve[i - 1];
      const f = (rpm - r0) / (r1 - r0);
      return t0 + (t1 - t0) * f;
    }
  }
  return curve[curve.length - 1][1];
}

/** Engine braking torque at the crank when off throttle; always negative or zero. */
export function engineBraking(rpm, engine) {
  const frac = clamp(rpm / engine.redlineRpm, 0, 1);
  return -engine.engineBrakeTorque * frac;
}

/** Total reduction from the crank to the wheels for a gear index. */
export function gearReduction(gear, gearbox) {
  if (gear === 0) return 0; // neutral
  if (gear < 0) return gearbox.reverseRatio * gearbox.finalDrive;
  return gearbox.ratios[gear - 1] * gearbox.finalDrive;
}

/** Engine rpm implied by a driven-wheel angular velocity in the given gear. */
export function wheelOmegaToRpm(wheelOmega, gear, gearbox, engine) {
  const reduction = gearReduction(gear, gearbox);
  if (reduction === 0) return engine.idleRpm;
  const rpm = Math.abs(wheelOmega) * reduction * RPM_PER_RAD_S;
  return clamp(rpm, engine.idleRpm, engine.redlineRpm * 1.05);
}

/** Fresh gearbox state. Gear 1 is first; -1 is reverse; 0 is neutral. */
export function createGearboxState() {
  return { gear: 1, shiftTimer: 0 };
}

/**
 * Advance the gearbox (FR-VEH-31).
 *
 * Returns the torque multiplier for this step: 0 while a shift is in progress, 1 otherwise.
 * Mutates `state`.
 *
 * @param {{gear:number, shiftTimer:number}} state
 * @param {number} rpm       current engine rpm
 * @param {number} dt        seconds
 * @param {object} spec      the full car spec
 * @param {{reverseRequested?:boolean}} [opts]
 */
export function stepGearbox(state, rpm, dt, spec, opts = {}) {
  const { gearbox, engine } = spec;

  if (state.shiftTimer > 0) {
    state.shiftTimer = Math.max(0, state.shiftTimer - dt);
    return 0;
  }

  if (opts.reverseRequested) {
    if (state.gear !== -1) {
      state.gear = -1;
      state.shiftTimer = gearbox.shiftTime;
      return 0;
    }
    return 1;
  }

  if (state.gear === -1) {
    state.gear = 1;
    state.shiftTimer = gearbox.shiftTime;
    return 0;
  }

  const up = engine.redlineRpm * gearbox.upshiftFraction;
  const down = engine.redlineRpm * gearbox.downshiftFraction;

  if (rpm >= up && state.gear < gearbox.ratios.length) {
    state.gear += 1;
    state.shiftTimer = gearbox.shiftTime;
    return 0;
  }
  if (rpm <= down && state.gear > 1) {
    state.gear -= 1;
    state.shiftTimer = gearbox.shiftTime;
    return 0;
  }
  return 1;
}

/**
 * Per-wheel drive torque in wheel order [FL, FR, RL, RR] (FR-VEH-32).
 * `crankTorque` is at the engine; the gear reduction and efficiency are applied here.
 *
 * @param {number[]} out length-4 array, mutated and returned
 */
export function driveTorques(out, crankTorque, gear, spec) {
  const { gearbox, drivetrain } = spec;
  const reduction = gearReduction(gear, gearbox);
  const sign = gear < 0 ? -1 : 1;
  const wheelTorque = crankTorque * Math.abs(reduction) * gearbox.efficiency * sign;

  const front = (wheelTorque * drivetrain.frontTorqueSplit) / 2;
  const rear = (wheelTorque * (1 - drivetrain.frontTorqueSplit)) / 2;
  out[0] = front;
  out[1] = front;
  out[2] = rear;
  out[3] = rear;
  return out;
}

/**
 * Per-wheel brake torque magnitudes in wheel order [FL, FR, RL, RR] (FR-VEH-33, FR-VEH-34).
 * Always non-negative; the caller decides the sign from the wheel's rotation direction.
 *
 * @param {number[]} out length-4 array, mutated and returned
 * @param {number} brake      0..1
 * @param {number} handbrake  0..1
 */
export function brakeTorques(out, brake, handbrake, spec) {
  const { brakes } = spec;
  const total = brakes.maxTorque * brake;
  const front = (total * brakes.frontBias) / 2;
  const rear = (total * (1 - brakes.frontBias)) / 2;
  const hand = (brakes.handbrakeTorque * handbrake) / 2;
  out[0] = front;
  out[1] = front;
  out[2] = rear + hand;
  out[3] = rear + hand;
  return out;
}
