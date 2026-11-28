/**
 * Rigid-body vehicle with four raycast wheels. Spec 003.
 *
 * Pure core code: no three.js, no DOM, no wall-clock time, no Math.random. Given the same
 * initial state and the same sequence of control inputs it produces identical results
 * (FR-VEH-05), which is what the determinism and integration tests rely on.
 *
 * Body axes follow the three.js convention: +X right, +Y up, -Z forward.
 */

import { v3, quat, clamp, lerp, smoothstep, applyInverseInertia, boxInertia, isFiniteVec } from './math.js';
import { CAR_SPEC, GRAVITY } from '../data/carSpec.js';
import { getSurface } from './surfaces.js';
import { ASSIST_PRESETS, ASSIST_TUNING } from '../data/assists.js';
import { tireForces, slipRatio as calcSlipRatio, slipAngle as calcSlipAngle } from './tire.js';
import {
  engineTorque,
  engineBraking,
  wheelOmegaToRpm,
  gearReduction,
  createGearboxState,
  stepGearbox,
  driveTorques,
  brakeTorques,
} from './drivetrain.js';

const WHEEL_FL = 0;
const WHEEL_FR = 1;
const WHEEL_RL = 2;
const WHEEL_RR = 3;

/** Maximum wheel angular velocity, rad/s. Guards against runaway spin while airborne. */
const MAX_WHEEL_OMEGA = 320;

/** Minimum height of the centre of mass above the terrain directly beneath it, metres. */
const MIN_CHASSIS_CLEARANCE = 0.1;

/**
 * Suspension compression at rest under the car's own weight, metres.
 * Exported because the renderer needs the same answer to place the body and wheels, and
 * recomputing it there would duplicate a tuning constant (CON-ARC-06).
 */
export function staticCompression(spec) {
  return clamp((spec.mass * GRAVITY) / 4 / spec.suspension.stiffness, 0, spec.suspension.maxTravel);
}

/** Suspension length at rest, metres. */
export function staticSuspensionLength(spec) {
  return spec.suspension.restLength - staticCompression(spec);
}

/** Height of the centre of mass above flat ground at rest, metres. */
export function staticRideHeight(spec) {
  return -spec.suspensionAttachY + staticSuspensionLength(spec) + spec.wheel.radius;
}

/** Neutral control state. */
export function createControls() {
  return { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
}

export class Vehicle {
  /**
   * @param {{spec?:object, ground:import('./ground.js').Ground, assists?:object}} opts
   *        `assists` defaults to OFF so the bare model is what the physics acceptance
   *        tests measure; the game supplies a preset (spec 002 §4).
   */
  constructor({ spec = CAR_SPEC, ground, assists = ASSIST_PRESETS.off }) {
    if (!ground) throw new Error('Vehicle requires a ground provider');
    this.spec = spec;
    this.ground = ground;
    this.assists = assists;

    this.position = v3.create();
    this.velocity = v3.create();
    this.orientation = quat.create();
    this.angularVelocity = v3.create();

    this.invMass = 1 / spec.mass;
    const d = spec.dimensions;
    const inertia = boxInertia(spec.mass, d.width, d.height, d.length);
    this.invInertia = { x: 1 / inertia.x, y: 1 / inertia.y, z: 1 / inertia.z };

    this.gearboxState = createGearboxState();
    this.rpm = spec.engine.idleRpm;
    this.gear = 1;
    this.unstable = false;

    const hw = spec.trackWidth / 2;
    const hb = spec.wheelbase / 2;
    const ay = spec.suspensionAttachY;
    this.wheels = [
      this._makeWheel(WHEEL_FL, -hw, ay, -hb, true, 'front'),
      this._makeWheel(WHEEL_FR, hw, ay, -hb, true, 'front'),
      this._makeWheel(WHEEL_RL, -hw, ay, hb, false, 'rear'),
      this._makeWheel(WHEEL_RR, hw, ay, hb, false, 'rear'),
    ];

    this._driveTorque = [0, 0, 0, 0];
    this._brakeTorque = [0, 0, 0, 0];

    // Preallocated scratch: the step must not allocate (CON-ARC-03).
    this._s = {
      force: v3.create(),
      torque: v3.create(),
      up: v3.create(),
      down: v3.create(),
      forward: v3.create(),
      right: v3.create(),
      attach: v3.create(),
      contact: v3.create(),
      normal: v3.create(),
      r: v3.create(),
      vc: v3.create(),
      wheelFwd: v3.create(),
      planarFwd: v3.create(),
      planarRight: v3.create(),
      tmpA: v3.create(),
      tmpB: v3.create(),
      angAccel: v3.create(),
      rightW: v3.create(),
      bodyOmega: v3.create(),
      worldUp: v3.create(0, 1, 0),
      assistTorque: v3.create(),
      quatTmp: quat.create(),
      tire: { fx: 0, fy: 0 },
    };
  }

  _makeWheel(index, x, y, z, steered, axle) {
    const { wheel, suspension } = this.spec;
    return {
      index,
      axle,
      steered,
      attach: { x, y, z },
      steerAngle: 0,
      omega: 0,
      spinAngle: 0,
      compression: 0,
      suspensionLength: suspension.restLength,
      grounded: false,
      load: 0,
      slipRatio: 0,
      slipAngle: 0,
      slipSpeed: 0,
      fx: 0,
      fy: 0,
      surface: 'tarmac',
      radius: wheel.radius,
      contact: v3.create(),
      normal: v3.create(0, 1, 0),
      worldCentre: v3.create(),
    };
  }

  /** Rotational inertia seen at a driven wheel, including reflected engine inertia. */
  _wheelInertia(gear) {
    const { wheel, engine } = this.spec;
    const base = 0.5 * wheel.mass * wheel.radius * wheel.radius;
    const reduction = gearReduction(gear, this.spec.gearbox);
    return base + (engine.inertia * reduction * reduction) / 4;
  }

  /**
   * Place the car at a stage start (or back on the track after a roll).
   * The ride height is set to the static equilibrium so the car does not drop on spawn.
   *
   * @param {{x:number,y:number,z:number,headingX:number,headingZ:number}} pose
   *        `y` is the ground height at the spawn point
   */
  reset(pose) {
    const compression = staticCompression(this.spec);
    const rideHeight = staticRideHeight(this.spec);

    v3.set(this.position, pose.x, pose.y + rideHeight, pose.z);
    v3.zero(this.velocity);
    v3.zero(this.angularVelocity);

    const fwd = v3.set(this._s.tmpA, pose.headingX, 0, pose.headingZ);
    v3.normalize(fwd, fwd);
    quat.fromBasis(this.orientation, fwd, v3.set(this._s.tmpB, 0, 1, 0));

    for (const w of this.wheels) {
      w.steerAngle = 0;
      w.omega = 0;
      w.spinAngle = 0;
      w.compression = compression;
      w.suspensionLength = staticSuspensionLength(this.spec);
      w.grounded = true;
      w.load = 0;
      w.slipRatio = 0;
      w.slipAngle = 0;
      w.slipSpeed = 0;
      w.fx = 0;
      w.fy = 0;
    }

    this.gearboxState = createGearboxState();
    this.gear = 1;
    this.rpm = this.spec.engine.idleRpm;
    this.unstable = false;
  }

  /** Speed in m/s. */
  get speed() {
    return v3.length(this.velocity);
  }

  /** Signed speed along the car's forward axis, m/s. Negative when reversing. */
  get forwardSpeed() {
    const f = quat.rotateVec(this._s.tmpA, this.orientation, v3.set(this._s.tmpB, 0, 0, -1));
    return v3.dot(this.velocity, f);
  }

  /** World-space forward direction, written into `out`. */
  forwardVector(out) {
    return quat.rotateVec(out, this.orientation, v3.set(out, 0, 0, -1));
  }

  /** World-space up direction, written into `out`. */
  upVector(out) {
    const tmp = this._s.tmpB;
    return quat.rotateVec(out, this.orientation, v3.set(tmp, 0, 1, 0));
  }

  /** True when the car is resting more or less upside down. */
  isUpsideDown() {
    const up = this.upVector(this._s.tmpA);
    return up.y < 0.1;
  }

  /** Number of wheels currently touching the ground. */
  groundedWheelCount() {
    let n = 0;
    for (const w of this.wheels) if (w.grounded) n++;
    return n;
  }

  /**
   * Advance the simulation by exactly `dt` seconds (FR-VEH-01, FR-VEH-04).
   * `dt` is supplied by the caller; the vehicle never reads a clock (FR-ARC-13).
   *
   * @param {number} dt seconds
   * @param {{throttle:number, brake:number, steer:number, handbrake:number}} controls
   */
  step(dt, controls) {
    const s = this._s;
    const spec = this.spec;

    // ---------------------------------------------------------------- orientation axes
    quat.rotateVec(s.up, this.orientation, v3.set(s.tmpB, 0, 1, 0));
    v3.negate(s.down, s.up);
    quat.rotateVec(s.forward, this.orientation, v3.set(s.tmpB, 0, 0, -1));

    // ---------------------------------------------------------------- steering
    const speed = v3.length(this.velocity);
    const authority = lerp(
      1,
      spec.steering.highSpeedFactor,
      smoothstep(0, spec.steering.highSpeedAt, speed),
    );
    // Negated deliberately: a positive rotation about +Y is counter-clockwise seen from
    // above, which turns the car LEFT. `controls.steer` is +1 for right (the D key), so
    // the sign has to flip here where the geometric convention is applied.
    const steerAngle = -clamp(controls.steer, -1, 1) * spec.steering.maxLock * authority;
    for (const w of this.wheels) w.steerAngle = w.steered ? steerAngle : 0;

    // ---------------------------------------------------------------- engine & gearbox
    const fwdSpeed = v3.dot(this.velocity, s.forward);
    const wantsReverse = controls.brake > 0.05 && fwdSpeed < 0.5 && controls.throttle < 0.05;

    let avgOmega = 0;
    for (const w of this.wheels) avgOmega += w.omega;
    avgOmega /= 4;

    this.rpm = wheelOmegaToRpm(avgOmega, this.gearboxState.gear, spec.gearbox, spec.engine);
    const torqueFactor = stepGearbox(this.gearboxState, this.rpm, dt, spec, {
      reverseRequested: wantsReverse,
    });
    this.gear = this.gearboxState.gear;

    const throttle = clamp(controls.throttle, 0, 1);
    const reverseThrottle = this.gear < 0 ? clamp(controls.brake, 0, 1) : 0;
    const demand = this.gear < 0 ? reverseThrottle : throttle;

    let crank = engineTorque(this.rpm, spec.engine) * demand * torqueFactor;
    if (demand < 0.05) crank += engineBraking(this.rpm, spec.engine);

    driveTorques(this._driveTorque, crank, this.gear, spec);

    const brakeInput = this.gear < 0 ? 0 : clamp(controls.brake, 0, 1);
    const handbrakeInput = clamp(controls.handbrake, 0, 1);
    brakeTorques(this._brakeTorque, brakeInput, handbrakeInput, spec);
    this._applyWheelAssists(brakeInput, handbrakeInput);

    // ---------------------------------------------------------------- force accumulation
    v3.zero(s.force);
    v3.zero(s.torque);
    // gravity acts at the centre of mass, so it produces no torque
    s.force.y -= spec.mass * GRAVITY;

    const wheelInertia = this._wheelInertia(this.gear);
    const handbrake = clamp(controls.handbrake, 0, 1);

    for (const w of this.wheels) {
      this._stepWheel(w, dt, s, handbrake, wheelInertia);
    }

    // aerodynamic drag (FR-VEH-40)
    if (speed > 0.01) {
      const dragMag = 0.5 * spec.aero.airDensity * spec.aero.cdA * speed * speed;
      v3.addScaled(s.force, s.force, this.velocity, -dragMag / speed);
    }

    this._applyStabilityAssists(s, dt, steerAngle);

    // airborne angular damping (FR-VEH-42)
    if (this.groundedWheelCount() === 0) {
      v3.addScaled(
        this.angularVelocity,
        this.angularVelocity,
        this.angularVelocity,
        -spec.limits.airAngularDamping * dt,
      );
    }

    // ---------------------------------------------------------------- integrate
    v3.addScaled(this.velocity, this.velocity, s.force, this.invMass * dt);
    v3.addScaled(this.position, this.position, this.velocity, dt);

    applyInverseInertia(s.angAccel, this.invInertia, this.orientation, s.torque, s.tmpA);
    v3.addScaled(this.angularVelocity, this.angularVelocity, s.angAccel, dt);

    const angSpeed = v3.length(this.angularVelocity);
    if (angSpeed > spec.limits.maxAngularVelocity) {
      v3.scale(this.angularVelocity, this.angularVelocity, spec.limits.maxAngularVelocity / angSpeed);
    }

    quat.integrate(this.orientation, this.orientation, this.angularVelocity, dt);

    // ---------------------------------------------------------------- depenetration
    // The heightfield can rise several metres between two samples 4 m apart, so a fast car
    // driving into a carved bank can finish a step with its centre of mass inside the hill.
    // Suspension alone cannot recover that — the wheel rays are inside the rock too — and
    // the car would sink and fall through the world. Lift it back to the surface instead.
    const groundY = this.ground.heightAt(this.position.x, this.position.z);
    const minY = groundY + MIN_CHASSIS_CLEARANCE;
    if (this.position.y < minY) {
      this.position.y = minY;
      if (this.velocity.y < 0) this.velocity.y = 0;
    }

    // ---------------------------------------------------------------- stability guard
    if (!isFiniteVec(this.position) || !isFiniteVec(this.velocity) || !Number.isFinite(this.orientation.w)) {
      this.unstable = true;
    }
  }

  /** Suspension, tyre and wheel-spin update for one wheel. Accumulates into `s.force/torque`. */
  _stepWheel(w, dt, s, handbrake, wheelInertia) {
    const spec = this.spec;
    const { suspension, wheel, tire } = spec;

    // --- attachment point in world space
    quat.rotateVec(s.attach, this.orientation, w.attach);
    v3.add(s.attach, s.attach, this.position);

    // --- cast down the suspension axis to the terrain
    const hitDistance = this._castToGround(s.attach, s.down);
    const suspensionLength = hitDistance - wheel.radius;

    if (!(suspensionLength <= suspension.restLength)) {
      // Airborne: no suspension, no tyre force (FR-VEH-11). The wheel still spins.
      w.grounded = false;
      w.compression = 0;
      w.suspensionLength = suspension.restLength;
      w.load = 0;
      w.fx = 0;
      w.fy = 0;
      w.slipRatio = 0;
      w.slipAngle = 0;
      w.slipSpeed = 0;
      v3.addScaled(w.worldCentre, s.attach, s.down, suspension.restLength);
      this._spinWheel(w, dt, 0, wheelInertia);
      return;
    }

    w.grounded = true;
    const compression = clamp(suspension.restLength - suspensionLength, 0, suspension.maxTravel);
    w.compression = compression;
    w.suspensionLength = suspension.restLength - compression;

    // --- contact point and normal
    v3.addScaled(s.contact, s.attach, s.down, hitDistance);
    this.ground.normalAt(s.contact.x, s.contact.z, s.normal);
    v3.copy(w.contact, s.contact);
    v3.copy(w.normal, s.normal);
    v3.addScaled(w.worldCentre, s.attach, s.down, w.suspensionLength);

    // --- velocity of the contact point: v + omega x r
    v3.sub(s.r, s.contact, this.position);
    v3.cross(s.vc, this.angularVelocity, s.r);
    v3.add(s.vc, s.vc, this.velocity);

    // --- suspension force (FR-VEH-10, FR-VEH-12)
    const compressionRate = -v3.dot(s.vc, s.up);
    const damping = compressionRate > 0 ? suspension.dampCompression : suspension.dampRebound;
    let springForce = suspension.stiffness * compression + damping * compressionRate;
    if (springForce < 0) springForce = 0; // a suspension pushes, never pulls
    w.load = springForce;

    v3.scale(s.tmpA, s.normal, springForce);
    this._applyForceAtPoint(s, s.tmpA, s.r);

    // --- wheel axes projected into the contact plane
    rotateAboutAxis(s.wheelFwd, s.forward, s.up, w.steerAngle);
    v3.projectOnPlane(s.planarFwd, s.wheelFwd, s.normal);
    v3.normalize(s.planarFwd, s.planarFwd);
    v3.cross(s.planarRight, s.planarFwd, s.normal);
    v3.normalize(s.planarRight, s.planarRight);

    const vLong = v3.dot(s.vc, s.planarFwd);
    const vLat = v3.dot(s.vc, s.planarRight);
    const contactSpeed = Math.hypot(vLong, vLat);

    const surfaceId = this.ground.surfaceAt(s.contact.x, s.contact.z);
    const surface = getSurface(surfaceId);
    w.surface = surfaceId;
    const mu = surface.mu * (this.assists.gripMultiplier ?? 1);

    w.slipRatio = calcSlipRatio(w.omega, wheel.radius, vLong, tire.slipEpsilon);
    w.slipAngle = calcSlipAngle(vLat, vLong, tire.slipEpsilon);
    w.slipSpeed = Math.abs(w.omega * wheel.radius - vLong) + Math.abs(vLat);

    const latScale =
      w.axle === 'rear' ? lerp(1, spec.brakes.handbrakeRearGripScale, handbrake) : 1;

    tireForces(s.tire, {
      slipRatio: w.slipRatio,
      slipAngle: w.slipAngle,
      load: springForce,
      mu,
      longitudinal: tire.longitudinal,
      lateral: tire.lateral,
      lateralGripScale: latScale,
      speed: contactSpeed,
      lowSpeedBlend: tire.lowSpeedBlend,
      lateralDamping: tire.lateralDamping,
      vLat,
    });
    w.fx = s.tire.fx;
    w.fy = s.tire.fy;

    // rolling resistance (FR-VEH-41)
    const rr = -Math.sign(vLong) * surface.rollingResistance * springForce;

    v3.scale(s.tmpA, s.planarFwd, w.fx + rr);
    v3.addScaled(s.tmpA, s.tmpA, s.planarRight, w.fy);
    this._applyForceAtPoint(s, s.tmpA, s.r);

    this._spinWheel(w, dt, w.fx, wheelInertia);
  }

  /**
   * Traction control and ABS (FR-GPL-42, FR-GPL-43).
   *
   * Both work the same way: the wheel's slip from the previous step is compared against
   * the slip the tyre makes peak force at, and torque is bled off in proportion to the
   * excess. One step of lag is inconsequential at 120 Hz and avoids having to solve the
   * wheel and the tyre simultaneously.
   */
  _applyWheelAssists(brakeInput, handbrakeInput) {
    const a = this.assists;
    const { targetSlip, slipGain } = ASSIST_TUNING;

    for (const w of this.wheels) {
      if (a.tractionControl > 0 && this._driveTorque[w.index] !== 0) {
        const excess = Math.abs(w.slipRatio) - targetSlip;
        if (excess > 0 && Math.sign(w.slipRatio) === Math.sign(this._driveTorque[w.index])) {
          const cut = clamp(excess * slipGain, 0, 1) * a.tractionControl;
          this._driveTorque[w.index] *= 1 - cut;
        }
      }

      // The handbrake is meant to lock the rears, so ABS leaves it alone (FR-GPL-43).
      if (a.abs > 0 && brakeInput > 0.02 && handbrakeInput < 0.02) {
        const lock = -w.slipRatio - targetSlip;
        if (lock > 0 && w.grounded) {
          const cut = clamp(lock * slipGain, 0, 1) * a.abs;
          this._brakeTorque[w.index] *= 1 - cut;
        }
      }
    }
  }

  /**
   * Stability control and anti-roll (FR-GPL-44, FR-GPL-45).
   *
   * Three pulls, all scaled by how many wheels are actually on the ground so the aids go
   * quiet in the air: lateral velocity is bled off toward the direction the car is
   * pointing, yaw rate is steered toward what the front wheels are asking for, and the
   * body is held flat.
   */
  _applyStabilityAssists(s, dt, steerAngle) {
    const a = this.assists;
    if (a.stability <= 0 && a.antiRoll <= 0) return;

    const grounded = this.groundedWheelCount();
    if (grounded === 0) return;
    const authority = grounded / 4;
    const mass = this.spec.mass;
    const T = ASSIST_TUNING;

    // body angular velocity, so roll and pitch can be damped without touching yaw
    quat.rotateVecInverse(s.bodyOmega, this.orientation, this.angularVelocity);
    v3.cross(s.rightW, s.forward, s.up);
    v3.normalize(s.rightW, s.rightW);

    if (a.stability > 0) {
      const fwdSpeed = v3.dot(this.velocity, s.forward);
      const latSpeed = v3.dot(this.velocity, s.rightW);

      // Bleed off sideways velocity: the single most effective anti-spin aid.
      const latForce = -latSpeed * mass * T.lateralDamping * a.stability * authority;
      v3.addScaled(s.force, s.force, s.rightW, latForce);

      // Steer the yaw rate toward the bicycle-model target for the current lock.
      const target = clamp(
        (fwdSpeed / this.spec.wheelbase) * Math.tan(steerAngle),
        -T.maxTargetYaw,
        T.maxTargetYaw,
      );
      const yawError = target - s.bodyOmega.y;
      const inertiaY = 1 / this.invInertia.y;
      v3.addScaled(s.torque, s.torque, s.up, yawError * T.yawGain * inertiaY * a.stability * authority);
    }

    if (a.antiRoll > 0) {
      // cross(bodyUp, worldUp) is the axis that rotates the body back upright: for a body
      // leaning right, up = (sin t, cos t, 0), the cross product is (0, 0, sin t), and a
      // positive torque about +Z brings it level. The other order tips it further over.
      v3.cross(s.assistTorque, s.up, s.worldUp);
      const restore = T.antiRollGain * mass * a.antiRoll * authority;
      v3.addScaled(s.torque, s.torque, s.assistTorque, restore);

      // Damp roll and pitch rate, leaving yaw to the driver.
      const damp = -T.antiRollDamping * mass * a.antiRoll * authority;
      v3.set(s.assistTorque, s.bodyOmega.x * damp, 0, s.bodyOmega.z * damp);
      quat.rotateVec(s.assistTorque, this.orientation, s.assistTorque);
      v3.add(s.torque, s.torque, s.assistTorque);
    }
  }

  /** Integrate wheel angular velocity from drive torque, tyre reaction and brakes. */
  _spinWheel(w, dt, tyreFx, wheelInertia) {
    const radius = this.spec.wheel.radius;
    const drive = this._driveTorque[w.index];
    const reaction = -tyreFx * radius;

    let omega = w.omega + ((drive + reaction) / wheelInertia) * dt;

    // Brakes decelerate but must not reverse the wheel within one step (FR-VEH-35).
    const brakeDelta = (this._brakeTorque[w.index] / wheelInertia) * dt;
    if (Math.abs(omega) <= brakeDelta) omega = 0;
    else omega -= Math.sign(omega) * brakeDelta;

    w.omega = clamp(omega, -MAX_WHEEL_OMEGA, MAX_WHEEL_OMEGA);
    w.spinAngle = (w.spinAngle + w.omega * dt) % (Math.PI * 2);
  }

  /** force += f ; torque += r × f */
  _applyForceAtPoint(s, f, r) {
    v3.add(s.force, s.force, f);
    v3.cross(s.tmpB, r, f);
    v3.add(s.torque, s.torque, s.tmpB);
  }

  /**
   * Distance from `origin` along `dir` to the terrain surface.
   *
   * The terrain is a heightfield and the suspension axis is close to vertical, so a short
   * fixed-point iteration converges in a handful of steps and avoids a marching raycast.
   * Returns `Infinity` when the car is tilted so far that the axis no longer points down.
   */
  _castToGround(origin, dir) {
    if (dir.y > -0.15) return Infinity;

    // Already at or below the surface directly beneath the origin: that is a penetration,
    // not a ray hit. Report contact at zero distance and stop. Iterating from here would
    // drive `t` negative, which walks the sample point *upwards* along the ray and can
    // settle on a plausible-looking but entirely fictional contact.
    if (origin.y <= this.ground.heightAt(origin.x, origin.z)) return 0;

    let t = 0;
    for (let i = 0; i < 4; i++) {
      const px = origin.x + dir.x * t;
      const pz = origin.z + dir.z * t;
      const h = this.ground.heightAt(px, pz);
      let next = (h - origin.y) / dir.y;
      if (!Number.isFinite(next)) return Infinity;
      if (next < 0) next = 0;
      if (Math.abs(next - t) < 1e-4) {
        t = next;
        break;
      }
      t = next;
    }
    return t < 0 ? 0 : t;
  }

  /** Snapshot of the dynamic state, for interpolation and determinism tests. */
  getState() {
    return {
      position: { ...this.position },
      velocity: { ...this.velocity },
      orientation: { ...this.orientation },
      angularVelocity: { ...this.angularVelocity },
      gear: this.gear,
      rpm: this.rpm,
      wheels: this.wheels.map((w) => ({
        steerAngle: w.steerAngle,
        omega: w.omega,
        spinAngle: w.spinAngle,
        compression: w.compression,
        suspensionLength: w.suspensionLength,
        grounded: w.grounded,
        load: w.load,
        slipRatio: w.slipRatio,
        slipAngle: w.slipAngle,
        slipSpeed: w.slipSpeed,
        surface: w.surface,
      })),
    };
  }
}

/** Rotate `v` about the unit axis `axis` by `angle` radians (Rodrigues). Writes into `out`. */
function rotateAboutAxis(out, v, axis, angle) {
  if (angle === 0) return v3.copy(out, v);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const d = axis.x * v.x + axis.y * v.y + axis.z * v.z;
  const cx = axis.y * v.z - axis.z * v.y;
  const cy = axis.z * v.x - axis.x * v.z;
  const cz = axis.x * v.y - axis.y * v.x;
  out.x = v.x * c + cx * s + axis.x * d * (1 - c);
  out.y = v.y * c + cy * s + axis.y * d * (1 - c);
  out.z = v.z * c + cz * s + axis.z * d * (1 - c);
  return out;
}

export { WHEEL_FL, WHEEL_FR, WHEEL_RL, WHEEL_RR };
