/**
 * Driver assists. Spec 002 §4.
 *
 * The bare physics model in `core/vehicle.js` has no aids at all — that is the baseline
 * the acceptance criteria in spec 003 are measured against, and it is what the physics
 * tests drive. Assists sit on top of it as a separate, data-driven layer so the two can be
 * tuned and tested independently.
 *
 * Strengths are 0..1. `gripMultiplier` scales every surface's friction coefficient, and is
 * deliberately capped below the car's 1.34 g static rollover threshold on its own — the
 * anti-roll aid is what makes higher values safe.
 */

export const ASSIST_PRESETS = {
  /** The bare model: what spec 003's acceptance criteria describe. */
  off: {
    id: 'off',
    name: 'Off',
    tractionControl: 0,
    abs: 0,
    stability: 0,
    antiRoll: 0,
    gripMultiplier: 1,
  },

  /** Keeps the car pointed roughly where you aimed it, but you can still provoke a slide. */
  standard: {
    id: 'standard',
    name: 'Standard',
    tractionControl: 0.6,
    abs: 0.7,
    stability: 0.45,
    antiRoll: 0.6,
    gripMultiplier: 1.12,
  },

  /** Very forgiving. Hard to spin, hard to lock up, hard to roll. */
  full: {
    id: 'full',
    name: 'Full',
    tractionControl: 0.92,
    abs: 0.92,
    stability: 0.85,
    antiRoll: 0.9,
    gripMultiplier: 1.28,
  },
};

/** Tuning shared by every preset; the preset only sets how hard each aid pulls. */
export const ASSIST_TUNING = {
  /** Slip ratio the traction control and ABS aim to hold, just past the tyre's peak. */
  targetSlip: 0.14,
  /** How sharply torque is cut once past `targetSlip`. */
  slipGain: 3.0,
  /** Lateral velocity bled off per second at full stability, as a fraction. */
  lateralDamping: 2.6,
  /** Yaw-rate correction toward the bicycle-model target, 1/s. */
  yawGain: 5.5,
  /** Largest yaw rate the stability aid will ask for, rad/s. */
  maxTargetYaw: 1.6,
  /** Restoring torque toward upright, N·m per unit of sine-tilt per kg. */
  antiRollGain: 26,
  /** Damping on body roll and pitch rate, N·m·s per kg. */
  antiRollDamping: 1.9,
};

export const DEFAULT_ASSIST_LEVEL = 'full';

/** Look up a preset by id, falling back to the default rather than throwing. */
export function getAssists(id) {
  return ASSIST_PRESETS[id] ?? ASSIST_PRESETS[DEFAULT_ASSIST_LEVEL];
}
