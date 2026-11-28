/**
 * Stage clock, checkpoint tracking and run validity. Spec 005 §1–§2.
 *
 * The clock counts simulated time only (FR-TIM-01): it is advanced by the fixed-step loop
 * and never reads a wall clock, so a frame-rate drop cannot change a recorded time.
 */

/**
 * Format seconds as `M:SS.mmm`, truncating rather than rounding so a displayed time is
 * never better than the real one (FR-TIM-04, FR-TIM-05).
 */
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--.---';
  const totalMs = Math.floor(seconds * 1000);
  const m = Math.floor(totalMs / 60000);
  const s = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/** Format a signed delta as `+1.234` / `-0.567`. */
export function formatDelta(seconds) {
  if (!Number.isFinite(seconds)) return '';
  const sign = seconds >= 0 ? '+' : '-';
  const abs = Math.abs(seconds);
  return `${sign}${abs.toFixed(3)}`;
}

/**
 * Largest believable change in arc position within one physics step, metres.
 *
 * At 250 km/h a 1/120 s step covers 0.58 m (FR-TRK-34), so anything beyond this is not
 * driving — it is the projection snapping to a different part of the track, which happens
 * on switchback stages where two legs run close together. Crossings are ignored across
 * such a jump, so the player cannot collect gates by cutting across country.
 */
const MAX_DISTANCE_STEP = 40;

export class StageTimer {
  /**
   * @param {{gates:Array<{index:number, distance:number}>, trackLength:number}} opts
   */
  constructor({ gates, trackLength }) {
    this.gates = gates;
    this.trackLength = trackLength;
    this.reset();
  }

  reset() {
    this.elapsed = 0;
    this.running = false;
    this.finished = false;
    this.valid = true;
    this.missedCheckpoint = false;
    this.splits = [];
    this.collected = new Set();
    this.lastDistance = 0;
    this.started = false;
  }

  /** Begin timing. Called when the countdown ends and RUNNING is entered (FR-TIM-02). */
  start(distanceAlong = 0) {
    this.reset();
    this.running = true;
    this.started = true;
    this.lastDistance = distanceAlong;
  }

  /** Number of checkpoints collected so far. */
  get checkpointCount() {
    return this.collected.size;
  }

  /** True when every checkpoint has been passed, in order. */
  get allCheckpointsCollected() {
    return this.collected.size === this.gates.length;
  }

  /**
   * Advance the clock and test gate crossings.
   *
   * @param {number} dt seconds of simulated time
   * @param {number} distanceAlong the car's current arc position on the centreline
   * @returns {{crossed:Array<{index:number, time:number}>, finished:boolean}}
   */
  update(dt, distanceAlong) {
    const crossed = [];
    if (!this.running || this.finished) return { crossed, finished: false };

    this.elapsed += dt;

    const prev = this.lastDistance;
    const now = distanceAlong;

    if (Math.abs(now - prev) > MAX_DISTANCE_STEP) {
      this.lastDistance = now;
      return { crossed, finished: false };
    }

    // Forward crossings only (FR-TRK-33). Once collected, a checkpoint stays collected
    // even if the driver reverses back over it (FR-TRK-35).
    //
    // Order is not separately policed: gates sit at increasing arc distances and crossings
    // are forward-only, so the only way to take them out of order was the projection jump
    // guarded above. Invalidating here instead would strand a player who was teleported by
    // the projection in a run that can never finish.
    for (const gate of this.gates) {
      if (this.collected.has(gate.index)) continue;
      if (prev < gate.distance && now >= gate.distance) {
        this.collected.add(gate.index);
        this.splits.push({ index: gate.index, time: this.elapsed });
        crossed.push({ index: gate.index, time: this.elapsed });
      }
    }

    let finished = false;
    if (prev < this.trackLength && now >= this.trackLength) {
      if (this.allCheckpointsCollected) {
        this.finished = true;
        this.running = false;
        this.splits.push({ index: this.gates.length, time: this.elapsed });
        finished = true;
      } else {
        // Crossing the line with checkpoints missing does not finish the run (FR-GPL-31).
        this.valid = false;
        this.missedCheckpoint = true;
      }
    }

    this.lastDistance = now;
    return { crossed, finished };
  }

  /** The completed run as a plain record, or null if it is not finished. */
  result() {
    if (!this.finished) return null;
    return {
      totalTime: this.elapsed,
      splits: this.splits.map((s) => s.time),
      valid: this.valid,
    };
  }
}

/**
 * Signed delta of each split against a reference run's splits (FR-TIM-12).
 * Negative means ahead. Missing reference splits yield `null`.
 */
export function splitDeltas(splits, referenceSplits) {
  if (!referenceSplits) return splits.map(() => null);
  return splits.map((t, i) => (i < referenceSplits.length ? t - referenceSplits[i] : null));
}
