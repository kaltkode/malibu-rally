/**
 * One attempt at one stage: the world, the car, the clock and the ghost.
 *
 * A Session is fully deterministic and headless — it knows nothing about three.js or the
 * DOM — so an entire stage run can be simulated inside a test (spec 008 §4).
 */

import { Vehicle } from '../core/vehicle.js';
import { stageGround } from '../core/ground.js';
import { StageTimer } from '../core/timing.js';
import { GhostRecorder, GhostPlayer } from '../core/ghost.js';
import { CAR_SPEC } from '../data/carSpec.js';
import { createControlState } from '../core/controls.js';
import { getAssists, DEFAULT_ASSIST_LEVEL } from '../data/assists.js';

/** Seconds stationary off-track before the reset-to-track prompt appears (FR-GPL-34). */
export const RESET_PROMPT_DELAY = 2.0;

export class Session {
  /**
   * @param {object} opts
   * @param {ReturnType<import('../core/stage.js').buildStage>} opts.stage
   * @param {object} [opts.spec] car spec
   * @param {{duration:number, samples:Array<object>}|null} [opts.ghostRecording]
   * @param {string} [opts.assistLevel] key into ASSIST_PRESETS (spec 002 §4)
   */
  constructor({ stage, spec = CAR_SPEC, ghostRecording = null, assistLevel = DEFAULT_ASSIST_LEVEL }) {
    this.stage = stage;
    this.track = stage.track;
    this.ground = stageGround(stage.heightfield, stage.track);
    this.assists = getAssists(assistLevel);
    this.vehicle = new Vehicle({ spec, ground: this.ground, assists: this.assists });
    this.timer = new StageTimer({ gates: stage.gates, trackLength: stage.track.length });
    this.recorder = new GhostRecorder();
    this.neutralControls = createControlState();

    this.ghost = null;
    this.ghostDistances = null;
    if (ghostRecording) this.loadGhost(ghostRecording);

    this._projection = {};
    this._trackPoint = {};
    /** Pose at the start of the current physics step, for render interpolation. */
    this.prevPose = {
      position: { x: 0, y: 0, z: 0 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    };
    this.reset();
  }

  /** Attach a ghost recording and build its distance→time table for the live delta. */
  loadGhost(recording) {
    this.ghost = new GhostPlayer(recording);
    const proj = {};
    const distances = new Float64Array(recording.samples.length);
    const times = new Float64Array(recording.samples.length);
    let runningMax = 0;
    for (let i = 0; i < recording.samples.length; i++) {
      const s = recording.samples[i];
      this.track.project(s.x, s.z, proj);
      // Clamp to monotonic: a spin can briefly send the projection backwards, and the
      // delta table must stay sortable.
      runningMax = Math.max(runningMax, proj.distanceAlong);
      distances[i] = runningMax;
      times[i] = s.t;
    }
    this.ghostDistances = { distances, times };
  }

  /** Put the car on the start line and clear the clock. */
  reset() {
    this.vehicle.reset(this.stage.start);
    this.timer.reset();
    this.recorder.reset();
    this.distanceAlong = 0;
    this.lateralOffset = 0;
    this.onTrack = true;
    this.surface = this.track.points[0].surface;
    this.offTrackStationaryTime = 0;
    this.needsRescue = false;
    this.spawn = { x: this.vehicle.position.x, z: this.vehicle.position.z };
    this._snapshotPose();
    this._updateProjection();
  }

  /** Start the clock. Called when the countdown ends (FR-TIM-02). */
  startTiming() {
    this.timer.start(this.distanceAlong);
    this.recorder.reset();
    this.recorder.capture(0, this.vehicle.position, this.vehicle.orientation);
  }

  /**
   * Hold the car on the start line during the countdown (FR-GPL-04).
   *
   * The suspension is still simulated so the car is properly settled when the lights go
   * out, but horizontal motion and rotation are suppressed and the car is pinned to its
   * spawn point, so the player genuinely cannot creep.
   */
  stepHeld(dt) {
    this._snapshotPose();
    this.vehicle.step(dt, this.neutralControls);
    const v = this.vehicle;
    v.velocity.x = 0;
    v.velocity.z = 0;
    v.angularVelocity.x = 0;
    v.angularVelocity.y = 0;
    v.angularVelocity.z = 0;
    v.position.x = this.spawn.x;
    v.position.z = this.spawn.z;
    this._updateProjection();
  }

  /**
   * Advance one physics step of the run.
   *
   * @param {number} dt seconds
   * @param {{throttle:number,brake:number,steer:number,handbrake:number}} controls
   * @returns {{crossed:Array<{index:number,time:number}>, finished:boolean}}
   */
  step(dt, controls) {
    this._snapshotPose();
    this.vehicle.step(dt, controls);

    if (this.vehicle.unstable) {
      // A non-finite state must never propagate into the rest of the game (FR-ARC-21).
      console.warn('[rallygame] physics went non-finite; resetting the car to the track');
      this.rescue();
      this.vehicle.unstable = false;
    }

    this._updateProjection();
    this._updateRescueState(dt);

    const result = this.timer.update(dt, this.distanceAlong);

    if (this.timer.running || result.finished) {
      this.recorder.capture(this.timer.elapsed, this.vehicle.position, this.vehicle.orientation);
    }
    return result;
  }

  _snapshotPose() {
    const p = this.prevPose;
    p.position.x = this.vehicle.position.x;
    p.position.y = this.vehicle.position.y;
    p.position.z = this.vehicle.position.z;
    p.orientation.x = this.vehicle.orientation.x;
    p.orientation.y = this.vehicle.orientation.y;
    p.orientation.z = this.vehicle.orientation.z;
    p.orientation.w = this.vehicle.orientation.w;
  }

  _updateProjection() {
    const p = this.vehicle.position;
    const proj = this.track.project(p.x, p.z, this._projection);
    this.distanceAlong = proj.distanceAlong;
    this.lateralOffset = proj.lateralOffset;
    this.onTrack = Math.abs(proj.lateralOffset) <= proj.width / 2;
    this.surface = this.onTrack ? proj.surface : this.track.offTrackSurface;
  }

  _updateRescueState(dt) {
    const p = this.vehicle.position;
    const buried = p.y < this.stage.heightfield.sampleHeight(p.x, p.z) + 0.15;
    const stuck =
      this.vehicle.isUpsideDown() ||
      buried ||
      !this.stage.heightfield.contains(p.x, p.z);
    const idleOffTrack = !this.onTrack && this.vehicle.speed < 1.0;

    if (stuck || idleOffTrack) this.offTrackStationaryTime += dt;
    else this.offTrackStationaryTime = 0;

    this.needsRescue = stuck || this.offTrackStationaryTime >= RESET_PROMPT_DELAY;
  }

  /**
   * Put the car back on the centreline, facing down the track, at rest (FR-GPL-33).
   * The clock keeps running — a rescue costs time, which is the point.
   */
  rescue() {
    const p = this.track.pointAt(this.distanceAlong, this._trackPoint);
    this.vehicle.reset({
      x: p.x,
      y: p.y,
      z: p.z,
      headingX: p.tangentX,
      headingZ: p.tangentZ,
    });
    this.offTrackStationaryTime = 0;
    this.needsRescue = false;
    this._updateProjection();
  }

  /** Evaluate the ghost at the current stage time. Returns the player or null. */
  updateGhost() {
    if (!this.ghost) return null;
    return this.ghost.sampleAt(this.timer.elapsed);
  }

  /**
   * Live time delta to the ghost (FR-GHO-09): how long ago the ghost reached the point
   * the player has just reached. Positive means the player is behind.
   * Returns null when there is no ghost or no comparable data yet.
   */
  ghostDelta() {
    if (!this.ghostDistances || !this.timer.started) return null;
    const { distances, times } = this.ghostDistances;
    const d = this.distanceAlong;
    if (distances.length === 0 || d <= distances[0]) return null;
    if (d >= distances[distances.length - 1]) {
      return this.timer.elapsed - times[times.length - 1];
    }
    let lo = 0;
    let hi = distances.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (distances[mid] <= d) lo = mid;
      else hi = mid;
    }
    const span = distances[hi] - distances[lo];
    const f = span > 0 ? (d - distances[lo]) / span : 0;
    const ghostTime = times[lo] + (times[hi] - times[lo]) * f;
    return this.timer.elapsed - ghostTime;
  }

  /** Fraction of the stage completed, 0..1. */
  get progress() {
    return Math.min(1, this.distanceAlong / this.track.length);
  }

  /** The recording of this run, or null. */
  finishRecording() {
    return this.recorder.finish(this.timer.elapsed);
  }
}
