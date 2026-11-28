/**
 * Tyre force model: a simplified Pacejka magic formula plus a friction circle.
 * Spec 003 §3. Pure functions, no state, no allocation when `out` is supplied.
 */

/**
 * The magic formula.
 *
 *   F(s) = D · sin( C · atan( B·s − E·(B·s − atan(B·s)) ) )
 *
 * `D` is the peak force (μ·Fz). `B` sets stiffness, `C` the shape, `E` the curvature
 * past the peak.
 */
export function magicFormula(slip, B, C, D, E) {
  const Bs = B * slip;
  return D * Math.sin(C * Math.atan(Bs - E * (Bs - Math.atan(Bs))));
}

/**
 * Longitudinal slip ratio (FR-VEH-20).
 * Positive when the wheel is spinning faster than the ground is passing beneath it.
 *
 * @param {number} wheelOmega   wheel angular velocity, rad/s
 * @param {number} radius       wheel radius, m
 * @param {number} vLong        contact-patch velocity along the wheel's forward axis, m/s
 * @param {number} epsilon      low-speed regularisation, m/s
 */
export function slipRatio(wheelOmega, radius, vLong, epsilon) {
  const surfaceSpeed = wheelOmega * radius;
  return (surfaceSpeed - vLong) / Math.max(Math.abs(vLong), epsilon);
}

/**
 * Slip angle in radians. Positive when the contact patch is sliding to the wheel's right.
 */
export function slipAngle(vLat, vLong, epsilon) {
  return Math.atan2(vLat, Math.max(Math.abs(vLong), epsilon));
}

/**
 * Combined tyre force in the contact plane.
 *
 * Returns `{fx, fy}` where `fx` acts along the wheel's forward axis and `fy` along its
 * right axis. Both oppose the corresponding slip, and their resultant is clamped to the
 * friction circle μ·Fz (FR-VEH-21).
 *
 * @param {{fx:number, fy:number}} out mutated and returned
 * @param {object} p
 * @param {number} p.slipRatio
 * @param {number} p.slipAngle    radians
 * @param {number} p.load         vertical load Fz, newtons; zero load gives zero force
 * @param {number} p.mu           surface friction coefficient
 * @param {{B:number,C:number,E:number}} p.longitudinal
 * @param {{B:number,C:number,E:number}} p.lateral
 * @param {number} [p.lateralGripScale=1] rear grip reduction while the handbrake is held
 * @param {number} [p.speed=Infinity]     contact-patch speed, for the low-speed blend
 * @param {number} [p.lowSpeedBlend=0]    speed below which lateral force becomes damping
 * @param {number} [p.lateralDamping=0]   damping coefficient for that blend
 * @param {number} [p.vLat=0]             lateral velocity, needed by the damping term
 */
export function tireForces(out, p) {
  if (!(p.load > 0)) {
    out.fx = 0;
    out.fy = 0;
    return out;
  }

  const peak = p.mu * p.load;
  const latScale = p.lateralGripScale ?? 1;

  let fx = magicFormula(p.slipRatio, p.longitudinal.B, p.longitudinal.C, peak, p.longitudinal.E);
  let fy = -magicFormula(p.slipAngle, p.lateral.B, p.lateral.C, peak * latScale, p.lateral.E);

  // At walking pace the slip angle is numerically noisy and the magic formula chatters.
  // Blend toward plain viscous damping so the car settles cleanly (FR-VEH-24).
  const blendSpeed = p.lowSpeedBlend ?? 0;
  if (blendSpeed > 0) {
    const speed = p.speed ?? Infinity;
    if (speed < blendSpeed) {
      const t = speed / blendSpeed;
      const damped = -(p.vLat ?? 0) * (p.lateralDamping ?? 0) * p.load * latScale;
      fy = damped * (1 - t) + fy * t;
    }
  }

  // Friction circle: braking and cornering compete for the same grip.
  const mag = Math.hypot(fx, fy);
  if (mag > peak && mag > 0) {
    const scale = peak / mag;
    fx *= scale;
    fy *= scale;
  }

  out.fx = fx;
  out.fy = fy;
  return out;
}

/**
 * Slip angle at which the lateral magic formula peaks, in radians.
 * Found by scanning; used by tests to verify FR-VEH-25 without hard-coding a number.
 */
export function peakSlipAngle(lateral, samples = 4000, maxAngle = Math.PI / 4) {
  let best = 0;
  let bestForce = -Infinity;
  for (let i = 1; i <= samples; i++) {
    const a = (i / samples) * maxAngle;
    const f = magicFormula(a, lateral.B, lateral.C, 1, lateral.E);
    if (f > bestForce) {
      bestForce = f;
      best = a;
    }
  }
  return best;
}
