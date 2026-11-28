/**
 * Control state and keyboard ramping. Spec 002 §2.
 *
 * Pure core code: it is handed raw key booleans by the browser input layer and turns them
 * into the normalised control state the vehicle consumes (FR-GPL-23). Keeping the ramp
 * here rather than in the DOM layer is what makes FR-GPL-20 testable.
 */

import { clamp, moveTowards } from './math.js';

/** Neutral, fully released control state. */
export function createControlState() {
  return { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
}

/** Neutral raw key state, as produced by the browser input layer. */
export function createRawInput() {
  return { left: false, right: false, accelerate: false, decelerate: false, handbrake: false };
}

/**
 * Advance the control state toward what the keys are asking for.
 *
 * Throttle, brake and handbrake are binary from the keyboard and map straight through.
 * Steering ramps: full lock takes `rampInTime` to reach and `rampOutTime` to release,
 * so a tap gives a small angle and a held key gives full lock (FR-GPL-20).
 *
 * @param {ReturnType<createControlState>} state mutated and returned
 * @param {ReturnType<createRawInput>} raw
 * @param {number} dt seconds
 * @param {{rampInTime:number, rampOutTime:number}} steering
 */
export function updateControls(state, raw, dt, steering) {
  state.throttle = raw.accelerate ? 1 : 0;
  state.brake = raw.decelerate ? 1 : 0;
  state.handbrake = raw.handbrake ? 1 : 0;

  const target = (raw.right ? 1 : 0) - (raw.left ? 1 : 0);

  if (target === 0) {
    // Releasing: return to centre at the faster rate.
    state.steer = moveTowards(state.steer, 0, dt / steering.rampOutTime);
  } else if (Math.sign(target) !== Math.sign(state.steer) && state.steer !== 0) {
    // Reversing direction: unwind at the release rate first so direction changes are crisp.
    state.steer = moveTowards(state.steer, target, dt / steering.rampOutTime);
  } else {
    state.steer = moveTowards(state.steer, target, dt / steering.rampInTime);
  }

  state.steer = clamp(state.steer, -1, 1);
  return state;
}

/** Release everything, e.g. when the window loses focus (FR-GPL-24). */
export function releaseAll(state) {
  state.throttle = 0;
  state.brake = 0;
  state.steer = 0;
  state.handbrake = 0;
  return state;
}
