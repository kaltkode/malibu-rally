/**
 * Ghost recording and playback. Spec 005 §3.
 *
 * A recording is a flat list of samples taken at a fixed rate of simulated time. Playback
 * interpolates between the two samples bracketing a query time, so the ghost moves smoothly
 * regardless of the frame rate it is drawn at.
 */

import { quat, v3 } from './math.js';

/** Samples per second of simulated time (FR-GHO-01). */
export const GHOST_SAMPLE_RATE = 30;
const SAMPLE_INTERVAL = 1 / GHOST_SAMPLE_RATE;

/** Floats per sample: time, position xyz, quaternion xyzw (FR-GHO-02). */
export const FLOATS_PER_SAMPLE = 8;

export class GhostRecorder {
  constructor(sampleRate = GHOST_SAMPLE_RATE) {
    this.interval = 1 / sampleRate;
    this.reset();
  }

  reset() {
    this.samples = [];
    this.sampleIndex = 0;
    this.nextSampleTime = 0;
  }

  /**
   * Record the pose if `time` has reached the next sample boundary (FR-GHO-03).
   * Call once per physics step with the stage clock and the car's pose.
   *
   * @param {number} time seconds of simulated time since the run started
   * @param {{x:number,y:number,z:number}} position
   * @param {{x:number,y:number,z:number,w:number}} orientation
   */
  capture(time, position, orientation) {
    if (time + 1e-9 < this.nextSampleTime) return false;
    this.samples.push({
      t: time,
      x: position.x,
      y: position.y,
      z: position.z,
      qx: orientation.x,
      qy: orientation.y,
      qz: orientation.z,
      qw: orientation.w,
    });
    // Advance past every boundary at or before `time`, skipping any the caller jumped
    // over. Counting boundaries with an integer index rather than re-deriving one from
    // `time` matters: `time` can sit a hair below the boundary it just satisfied (it is
    // accepted within a tolerance), and recomputing from it would hand back the same
    // boundary and capture a duplicate sample on the following step.
    do {
      this.sampleIndex++;
    } while (this.sampleIndex * this.interval <= time + 1e-9);
    this.nextSampleTime = this.sampleIndex * this.interval;
    return true;
  }

  /** The finished recording, or null when nothing was captured. */
  finish(totalTime) {
    if (this.samples.length === 0) return null;
    return { duration: totalTime, samples: this.samples };
  }
}

export class GhostPlayer {
  /** @param {{duration:number, samples:Array<object>}} recording */
  constructor(recording) {
    if (!recording || !recording.samples || recording.samples.length === 0) {
      throw new Error('GhostPlayer needs a recording with at least one sample');
    }
    this.recording = recording;
    this.samples = recording.samples;
    this.duration = recording.duration ?? this.samples[this.samples.length - 1].t;
    this._cursor = 0;
    this.position = v3.create();
    this.orientation = quat.create();
    this.finished = false;
  }

  /**
   * Evaluate the ghost pose at `time`, writing into `this.position` / `this.orientation`.
   * Before the first sample it clamps to the first; after the last it clamps to the last
   * and sets `finished` (FR-GHO-05).
   */
  sampleAt(time) {
    const s = this.samples;
    const last = s.length - 1;

    if (time <= s[0].t) {
      this._write(s[0]);
      this.finished = false;
      return this;
    }
    if (time >= s[last].t) {
      this._write(s[last]);
      this.finished = true;
      return this;
    }
    this.finished = false;

    // Samples are monotonic in time, so walk the cursor instead of searching.
    let i = Math.min(this._cursor, last - 1);
    while (i > 0 && s[i].t > time) i--;
    while (i < last - 1 && s[i + 1].t <= time) i++;
    this._cursor = i;

    const a = s[i];
    const b = s[i + 1];
    const span = b.t - a.t;
    const f = span > 0 ? (time - a.t) / span : 0;

    this.position.x = a.x + (b.x - a.x) * f;
    this.position.y = a.y + (b.y - a.y) * f;
    this.position.z = a.z + (b.z - a.z) * f;

    quat.slerp(
      this.orientation,
      { x: a.qx, y: a.qy, z: a.qz, w: a.qw },
      { x: b.qx, y: b.qy, z: b.qz, w: b.qw },
      f,
    );
    return this;
  }

  _write(s) {
    this.position.x = s.x;
    this.position.y = s.y;
    this.position.z = s.z;
    this.orientation.x = s.qx;
    this.orientation.y = s.qy;
    this.orientation.z = s.qz;
    this.orientation.w = s.qw;
  }
}

/* ------------------------------------------------------------------ serialisation */

/**
 * Pack a recording into a `Float32Array` of interleaved samples (FR-GHO-20).
 * Layout per sample: [t, x, y, z, qx, qy, qz, qw].
 */
export function encodeGhost(recording) {
  const n = recording.samples.length;
  const buf = new Float32Array(n * FLOATS_PER_SAMPLE);
  for (let i = 0; i < n; i++) {
    const s = recording.samples[i];
    const o = i * FLOATS_PER_SAMPLE;
    buf[o] = s.t;
    buf[o + 1] = s.x;
    buf[o + 2] = s.y;
    buf[o + 3] = s.z;
    buf[o + 4] = s.qx;
    buf[o + 5] = s.qy;
    buf[o + 6] = s.qz;
    buf[o + 7] = s.qw;
  }
  return buf;
}

export function decodeGhost(buf, duration) {
  const n = Math.floor(buf.length / FLOATS_PER_SAMPLE);
  const samples = new Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * FLOATS_PER_SAMPLE;
    samples[i] = {
      t: buf[o],
      x: buf[o + 1],
      y: buf[o + 2],
      z: buf[o + 3],
      qx: buf[o + 4],
      qy: buf[o + 5],
      qz: buf[o + 6],
      qw: buf[o + 7],
    };
  }
  return { duration: duration ?? (n > 0 ? samples[n - 1].t : 0), samples };
}

/** Base64 of a Float32Array's bytes. Works in both Node and the browser. */
export function floatsToBase64(buf) {
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return typeof btoa === 'function' ? btoa(binary) : Buffer.from(binary, 'binary').toString('base64');
}

export function base64ToFloats(b64) {
  const binary =
    typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  // Copy into an aligned buffer: the decoded bytes are not guaranteed to be 4-byte aligned.
  const aligned = new Uint8Array(bytes.length);
  aligned.set(bytes);
  return new Float32Array(aligned.buffer, 0, Math.floor(aligned.length / 4));
}

/** Serialise a recording to a storable string (FR-GHO-20). */
export function serialiseGhost(recording) {
  return { duration: recording.duration, data: floatsToBase64(encodeGhost(recording)) };
}

export function deserialiseGhost(stored) {
  if (!stored || typeof stored.data !== 'string') return null;
  try {
    return decodeGhost(base64ToFloats(stored.data), stored.duration);
  } catch {
    return null;
  }
}
