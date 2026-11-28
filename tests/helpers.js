/**
 * Shared test helpers. Nothing here touches a clock, a browser, or Math.random
 * (CON-TST-04).
 */

import { Vehicle } from '../src/core/vehicle.js';
import { flatGround } from '../src/core/ground.js';
import { clamp } from '../src/core/math.js';

export const DT = 1 / 120;

/** A car sitting at the origin on an infinite plane of the given surface. */
export function carOn(surface = 'tarmac', spec = undefined) {
  const vehicle = new Vehicle({ ground: flatGround({ surface }), ...(spec ? { spec } : {}) });
  vehicle.reset({ x: 0, y: 0, z: 0, headingX: 0, headingZ: -1 });
  return vehicle;
}

export const NO_INPUT = Object.freeze({ throttle: 0, brake: 0, steer: 0, handbrake: 0 });

export function controls(partial = {}) {
  return { throttle: 0, brake: 0, steer: 0, handbrake: 0, ...partial };
}

/**
 * Step a vehicle for `seconds`. `onStep(vehicle, t)` may return true to stop early,
 * in which case the elapsed time is returned; otherwise null.
 */
export function simulate(vehicle, input, seconds, onStep) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    vehicle.step(DT, typeof input === 'function' ? input(vehicle, i * DT) : input);
    if (onStep && onStep(vehicle, (i + 1) * DT)) return (i + 1) * DT;
  }
  return null;
}

/** Accelerate until the car reaches `kmh`, returning the time taken or null. */
export function accelerateTo(vehicle, kmh, limitSeconds = 40) {
  return simulate(vehicle, controls({ throttle: 1 }), limitSeconds, (v) => v.forwardSpeed * 3.6 >= kmh);
}

/**
 * A scripted driver that follows the centreline: pure pursuit for steering, plus a
 * look-ahead speed planner that brakes for curvature before it arrives.
 *
 * This is a test fixture, not gameplay code. It is deliberately slow and conservative:
 * the point of FR-TRK-41 is to prove the stage geometry is traversable, not to produce a
 * competitive lap. Raise `pace` to make it push harder.
 */
export function centrelineDriver(session, { pace = 1.0, latAccel = 2.6, decel = 4.0, maxSpeed = 17 } = {}) {
  const track = session.track;
  const fwd = { x: 0, y: 0, z: 0 };
  const a = {};
  const b = {};
  const target = {};

  /** Centreline curvature in radians per metre, from tangents either side of `d`. */
  function curvatureAt(d) {
    const span = 8;
    track.pointAt(d - span, a);
    track.pointAt(d + span, b);
    const dot = clamp(a.tangentX * b.tangentX + a.tangentZ * b.tangentZ, -1, 1);
    return Math.acos(dot) / (2 * span);
  }

  /**
   * Fastest speed that still leaves room to slow for every bend within the planning
   * horizon: v² = vCorner² + 2·a·distance, minimised over the horizon.
   */
  function planSpeed(d) {
    let best = maxSpeed;
    for (let ahead = 0; ahead <= 170; ahead += 8) {
      const k = curvatureAt(d + ahead);
      const vCorner = k > 1e-4 ? Math.sqrt(latAccel / k) : maxSpeed;
      const allowed = Math.sqrt(vCorner * vCorner + 2 * decel * ahead);
      if (allowed < best) best = allowed;
    }
    return Math.min(best, maxSpeed) * pace;
  }

  return () => {
    const v = session.vehicle;
    const speed = v.forwardSpeed;

    // Look-ahead shortens at low speed so tight hairpins are actually followed rather
    // than cut across.
    const lookDistance = clamp(5 + speed * 0.9, 6, 32);
    track.pointAt(session.distanceAlong + lookDistance, target);

    v.forwardVector(fwd);
    const rightX = -fwd.z;
    const rightZ = fwd.x;
    const dx = target.x - v.position.x;
    const dz = target.z - v.position.z;
    const lateral = dx * rightX + dz * rightZ;
    const forward = Math.max(dx * fwd.x + dz * fwd.z, 0.5);

    const correction = clamp(-session.lateralOffset * 0.14, -0.7, 0.7);
    const steer = clamp(Math.atan2(lateral, forward) * 1.7 + correction, -1, 1);

    const targetSpeed = planSpeed(session.distanceAlong);
    return {
      throttle: speed < targetSpeed ? 1 : 0,
      brake: speed > targetSpeed * 1.08 ? clamp((speed - targetSpeed) * 0.4, 0, 1) : 0,
      steer,
      handbrake: 0,
    };
  };
}

/** Deep structural equality for plain state snapshots, to the last bit. */
export function sameState(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
