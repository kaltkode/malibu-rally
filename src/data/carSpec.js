/**
 * Baseline car tune (spec 003). Pure data — tuning constants never live inside algorithm
 * code (CON-ARC-06). SI units throughout: metres, kilograms, seconds, newtons, radians.
 */

const DEG = Math.PI / 180;

export const CAR_SPEC = {
  name: 'Chevelle Malibu Classic (stage prepared)',

  // Dimensions follow the 1976 Chevelle Malibu Classic coupe used as the visual
  // reference (specs/reference/chevelle.jpg): a big, long-bonneted two-door.
  mass: 1700,
  dimensions: { width: 1.95, height: 1.37, length: 5.33 },
  wheelbase: 2.95,
  trackWidth: 1.56,

  /**
   * Height of the suspension top mount relative to the centre of mass, body space.
   * Positive means the mount (the strut tower) sits above the centre of mass, which is
   * how a real car is built. This puts the centre of mass 0.58 m above the ground at
   * rest, giving a static rollover threshold of 1.34 g — comfortably above the 1.05 g
   * the tarmac tyres can generate (spec 003 §1).
   */
  suspensionAttachY: 0.1103,

  suspension: {
    stiffness: 38000,        // N/m
    dampCompression: 4400,   // N·s/m
    dampRebound: 3000,       // N·s/m
    restLength: 0.45,        // m
    maxTravel: 0.22,         // m
  },

  wheel: {
    radius: 0.35,  // m, a 15 in rally wheel with a tall sidewall
    mass: 28,      // kg, used for rotational inertia
    width: 0.24,   // m, visual only
  },

  tire: {
    // Simplified Pacejka coefficients. Slip ratio is dimensionless; slip angle is in
    // RADIANS. These values place the lateral peak at ~8.8 deg and the longitudinal
    // peak at ~0.10 slip ratio (spec 003 §3, FR-VEH-25).
    longitudinal: { B: 16.0, C: 1.45, E: 0.2 },
    lateral: { B: 14.0, C: 1.4, E: 0.12 },
    slipEpsilon: 1.5,       // m/s, keeps slip expressions finite at low speed
    lowSpeedBlend: 2.5,     // m/s, below this lateral force blends to pure damping
    lateralDamping: 3.0,    // N per (m/s) per N of load, used in the low-speed blend
  },

  engine: {
    idleRpm: 900,
    redlineRpm: 7200,
    peakTorqueRpm: 4800,
    /** [rpm, N·m]. Interpolated linearly; zero above the redline (fuel cut). */
    torqueCurve: [
      [800, 300],
      [1500, 430],
      [2500, 520],
      [3500, 562],
      [4800, 575],
      [5800, 540],
      [6600, 468],
      [7200, 395],
    ],
    /** Engine braking torque at the crank when off throttle, scaled by rpm fraction. */
    engineBrakeTorque: 85,
    /**
     * Rotational inertia of the crank and clutch, kg·m². Reflected to the wheels through
     * the square of the gear reduction, this is what stops a launch from being pure
     * wheelspin — it dominates the wheels' own inertia in the lower gears.
     */
    inertia: 0.24,
  },

  gearbox: {
    // A period close-ratio four-speed behind a 4.11 rear axle, the way a stage car of
    // this era was actually geared. It also makes top speed redline-limited rather than
    // drag-limited, which is what keeps it honest for a car this square.
    ratios: [2.64, 1.75, 1.34, 1.0],
    reverseRatio: 2.9,
    finalDrive: 4.11,
    efficiency: 0.92,
    upshiftFraction: 0.92,   // of redline (FR-VEH-31)
    downshiftFraction: 0.45,
    shiftTime: 0.25,         // s of torque cut
  },

  brakes: {
    maxTorque: 7400,              // N·m total: enough to lock the wheels, as a car with no ABS can
    frontBias: 0.6,               // 60/40 front/rear (FR-VEH-33)
    handbrakeTorque: 6000,        // N·m, rear axle only (FR-VEH-34)
    handbrakeRearGripScale: 0.55, // rear lateral grip while held
  },

  drivetrain: {
    frontTorqueSplit: 0.5, // 50/50 AWD (FR-VEH-32)
  },

  steering: {
    maxLock: 34 * DEG,
    /** Steering authority at high speed, as a fraction of full lock (FR-GPL-21). */
    highSpeedFactor: 0.35,
    highSpeedAt: 160 / 3.6, // m/s at which `highSpeedFactor` is reached
    rampInTime: 0.35,       // s to full lock from centre (FR-GPL-20)
    rampOutTime: 0.2,       // s to return to centre
  },

  aero: {
    cdA: 1.12,        // m², drag times frontal area: this is a very square car
    airDensity: 1.225, // kg/m³
  },

  limits: {
    maxAngularVelocity: 8,    // rad/s (FR-VEH-43)
    airAngularDamping: 0.6,   // 1/s, applied only when fully airborne (FR-VEH-42)
  },
};

export const GRAVITY = 9.81;
