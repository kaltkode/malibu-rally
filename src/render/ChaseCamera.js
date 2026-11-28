/**
 * Damped chase camera. Spec 006 §5.
 *
 * The camera follows the car's *velocity* rather than its facing direction (FR-RND-42).
 * That one choice is what makes a drift read correctly: the camera keeps looking down the
 * road while the car visibly slides sideways across the screen.
 */

import * as THREE from 'three';
import { damp, lerp, clamp, smoothstep } from '../core/math.js';

// Framed for a 5.33 m car: pulled back and raised so the whole body sits in shot.
const CHASE = { distance: 8.9, height: 3.3, lookAhead: 10.0, lookHeight: 1.0 };
// Driver's eye height, measured from the centre of mass rather than the ground.
const BONNET = { forward: 0.05, height: 0.62 };

export class ChaseCamera {
  constructor(camera, ground) {
    this.camera = camera;
    this.ground = ground;
    this.mode = 'chase';
    this.position = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this._desired = new THREE.Vector3();
    this._lookAt = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._facing = new THREE.Vector3();
    this._initialised = false;
  }

  toggleMode() {
    this.mode = this.mode === 'chase' ? 'bonnet' : 'chase';
    this._initialised = false;
    return this.mode;
  }

  /**
   * @param {number} dt seconds
   * @param {THREE.Vector3} carPos
   * @param {THREE.Quaternion} carQuat
   * @param {THREE.Vector3} velocity world-space, m/s
   */
  update(dt, carPos, carQuat, velocity) {
    this._facing.set(0, 0, -1).applyQuaternion(carQuat);

    if (this.mode === 'bonnet') {
      this.camera.position.copy(carPos);
      this.camera.position.addScaledVector(this._facing, BONNET.forward);
      this.camera.position.y += BONNET.height;
      this.camera.quaternion.copy(carQuat);
      this.camera.fov = 72;
      this.camera.updateProjectionMatrix();
      return;
    }

    const speed = velocity.length();

    // Blend from facing direction at a standstill to velocity direction at speed, so the
    // camera is stable when parked but points down the road mid-drift.
    const blend = smoothstep(2, 12, speed);
    this._dir.copy(this._facing);
    if (speed > 0.1) {
      const vdir = velocity.clone().normalize();
      vdir.y = 0;
      vdir.normalize();
      // Never swing behind the car when reversing.
      if (vdir.dot(this._facing) > 0) this._dir.lerp(vdir, blend).normalize();
    }
    this._dir.y = 0;
    this._dir.normalize();

    this._desired.copy(carPos).addScaledVector(this._dir, -CHASE.distance);
    this._desired.y += CHASE.height;

    // Never let the camera sink into the hill behind the car (FR-RND-45).
    const groundY = this.ground.heightAt(this._desired.x, this._desired.z);
    this._desired.y = Math.max(this._desired.y, groundY + 1.6);

    if (!this._initialised) {
      this.camera.position.copy(this._desired);
      this._initialised = true;
    } else {
      // Critically damped approach, frame-rate independent (FR-RND-41).
      const lambda = 7.5;
      this.camera.position.x = damp(this.camera.position.x, this._desired.x, lambda, dt);
      this.camera.position.y = damp(this.camera.position.y, this._desired.y, lambda * 0.8, dt);
      this.camera.position.z = damp(this.camera.position.z, this._desired.z, lambda, dt);
    }

    this._lookAt.copy(carPos).addScaledVector(this._dir, CHASE.lookAhead);
    this._lookAt.y += CHASE.lookHeight;
    this.camera.lookAt(this._lookAt);

    // Field of view widens with speed to amplify it (FR-RND-43).
    const targetFov = lerp(62, 78, clamp(speed / (200 / 3.6), 0, 1));
    if (Math.abs(this.camera.fov - targetFov) > 0.01) {
      this.camera.fov = damp(this.camera.fov, targetFov, 3, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  /** Snap straight to the ideal position, e.g. after a restart. */
  reset() {
    this._initialised = false;
  }
}
