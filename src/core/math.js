/**
 * Scalar, vector and quaternion maths. SI units throughout (metres, seconds, radians).
 *
 * Convention: a function whose first parameter is named `out` writes its result into `out`,
 * returns `out`, and allocates nothing. This is what lets the physics step honour CON-ARC-03.
 * Vectors are plain `{x, y, z}`; quaternions are plain `{x, y, z, w}`.
 */

export const EPSILON = 1e-9;
export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

/** Clamp `v` into [lo, hi]. */
export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Linear interpolation; `t` is not clamped. */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Inverse lerp: where `v` sits in [a, b] as 0..1. Returns 0 for a degenerate range. */
export function invLerp(a, b, v) {
  const d = b - a;
  return Math.abs(d) < EPSILON ? 0 : (v - a) / d;
}

/** Hermite smoothstep between two edges, clamped to [0, 1]. */
export function smoothstep(edge0, edge1, x) {
  const t = clamp(invLerp(edge0, edge1, x), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Sign of `v`, returning 0 for 0. */
export function signOf(v) {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

/**
 * Frame-rate independent exponential approach of `current` toward `target`.
 * `lambda` is the rate constant in 1/s: larger converges faster.
 */
export function damp(current, target, lambda, dt) {
  return lerp(target, current, Math.exp(-lambda * dt));
}

/** Step `current` toward `target` by at most `maxDelta`. */
export function moveTowards(current, target, maxDelta) {
  const d = target - current;
  if (Math.abs(d) <= maxDelta) return target;
  return current + Math.sign(d) * maxDelta;
}

/** True when every component of a vector-like object is finite. */
export function isFiniteVec(v) {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

/* ------------------------------------------------------------------ vec3 */

export const v3 = {
  create(x = 0, y = 0, z = 0) {
    return { x, y, z };
  },
  set(out, x, y, z) {
    out.x = x;
    out.y = y;
    out.z = z;
    return out;
  },
  copy(out, a) {
    out.x = a.x;
    out.y = a.y;
    out.z = a.z;
    return out;
  },
  zero(out) {
    out.x = 0;
    out.y = 0;
    out.z = 0;
    return out;
  },
  add(out, a, b) {
    out.x = a.x + b.x;
    out.y = a.y + b.y;
    out.z = a.z + b.z;
    return out;
  },
  sub(out, a, b) {
    out.x = a.x - b.x;
    out.y = a.y - b.y;
    out.z = a.z - b.z;
    return out;
  },
  scale(out, a, s) {
    out.x = a.x * s;
    out.y = a.y * s;
    out.z = a.z * s;
    return out;
  },
  /** out = a + b * s */
  addScaled(out, a, b, s) {
    out.x = a.x + b.x * s;
    out.y = a.y + b.y * s;
    out.z = a.z + b.z * s;
    return out;
  },
  negate(out, a) {
    out.x = -a.x;
    out.y = -a.y;
    out.z = -a.z;
    return out;
  },
  dot(a, b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
  },
  cross(out, a, b) {
    const ax = a.x,
      ay = a.y,
      az = a.z;
    const bx = b.x,
      by = b.y,
      bz = b.z;
    out.x = ay * bz - az * by;
    out.y = az * bx - ax * bz;
    out.z = ax * by - ay * bx;
    return out;
  },
  lengthSq(a) {
    return a.x * a.x + a.y * a.y + a.z * a.z;
  },
  length(a) {
    return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
  },
  distance(a, b) {
    const dx = a.x - b.x,
      dy = a.y - b.y,
      dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  },
  /** Normalise `a` into `out`. A zero-length vector yields a zero vector, not NaN. */
  normalize(out, a) {
    const len = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
    if (len < EPSILON) return v3.set(out, 0, 0, 0);
    const inv = 1 / len;
    out.x = a.x * inv;
    out.y = a.y * inv;
    out.z = a.z * inv;
    return out;
  },
  lerp(out, a, b, t) {
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.z = a.z + (b.z - a.z) * t;
    return out;
  },
  /** Remove the component of `a` along the unit vector `n`. */
  projectOnPlane(out, a, n) {
    const d = v3.dot(a, n);
    out.x = a.x - n.x * d;
    out.y = a.y - n.y * d;
    out.z = a.z - n.z * d;
    return out;
  },
};

/* ------------------------------------------------------------------ quat */

export const quat = {
  create(x = 0, y = 0, z = 0, w = 1) {
    return { x, y, z, w };
  },
  set(out, x, y, z, w) {
    out.x = x;
    out.y = y;
    out.z = z;
    out.w = w;
    return out;
  },
  copy(out, a) {
    out.x = a.x;
    out.y = a.y;
    out.z = a.z;
    out.w = a.w;
    return out;
  },
  identity(out) {
    return quat.set(out, 0, 0, 0, 1);
  },
  /** `axis` must be unit length. */
  setAxisAngle(out, axis, angle) {
    const h = angle * 0.5;
    const s = Math.sin(h);
    out.x = axis.x * s;
    out.y = axis.y * s;
    out.z = axis.z * s;
    out.w = Math.cos(h);
    return out;
  },
  /** out = a * b, i.e. apply b first then a. */
  multiply(out, a, b) {
    const ax = a.x,
      ay = a.y,
      az = a.z,
      aw = a.w;
    const bx = b.x,
      by = b.y,
      bz = b.z,
      bw = b.w;
    out.x = aw * bx + ax * bw + ay * bz - az * by;
    out.y = aw * by - ax * bz + ay * bw + az * bx;
    out.z = aw * bz + ax * by - ay * bx + az * bw;
    out.w = aw * bw - ax * bx - ay * by - az * bz;
    return out;
  },
  normalize(out, a) {
    const len = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z + a.w * a.w);
    if (len < EPSILON) return quat.identity(out);
    const inv = 1 / len;
    out.x = a.x * inv;
    out.y = a.y * inv;
    out.z = a.z * inv;
    out.w = a.w * inv;
    return out;
  },
  conjugate(out, a) {
    out.x = -a.x;
    out.y = -a.y;
    out.z = -a.z;
    out.w = a.w;
    return out;
  },
  /** Rotate vector `v` by quaternion `q` (body → world). */
  rotateVec(out, q, v) {
    const { x: qx, y: qy, z: qz, w: qw } = q;
    const { x: vx, y: vy, z: vz } = v;
    // t = 2 * cross(q.xyz, v)
    const tx = 2 * (qy * vz - qz * vy);
    const ty = 2 * (qz * vx - qx * vz);
    const tz = 2 * (qx * vy - qy * vx);
    // out = v + qw * t + cross(q.xyz, t)
    out.x = vx + qw * tx + (qy * tz - qz * ty);
    out.y = vy + qw * ty + (qz * tx - qx * tz);
    out.z = vz + qw * tz + (qx * ty - qy * tx);
    return out;
  },
  /** Rotate vector `v` by the inverse of `q` (world → body). */
  rotateVecInverse(out, q, v) {
    const { x: qx, y: qy, z: qz, w: qw } = q;
    const { x: vx, y: vy, z: vz } = v;
    const nx = -qx,
      ny = -qy,
      nz = -qz;
    const tx = 2 * (ny * vz - nz * vy);
    const ty = 2 * (nz * vx - nx * vz);
    const tz = 2 * (nx * vy - ny * vx);
    out.x = vx + qw * tx + (ny * tz - nz * ty);
    out.y = vy + qw * ty + (nz * tx - nx * tz);
    out.z = vz + qw * tz + (nx * ty - ny * tx);
    return out;
  },
  /**
   * Integrate orientation by angular velocity `omega` (rad/s, world space) over `dt`.
   * Uses the first-order update q' = normalize(q + 0.5 * dt * omega⊗q).
   */
  integrate(out, q, omega, dt) {
    const h = 0.5 * dt;
    const ox = omega.x * h,
      oy = omega.y * h,
      oz = omega.z * h;
    // (ox, oy, oz, 0) * q
    const dx = ox * q.w + oy * q.z - oz * q.y;
    const dy = oy * q.w + oz * q.x - ox * q.z;
    const dz = oz * q.w + ox * q.y - oy * q.x;
    const dw = -(ox * q.x + oy * q.y + oz * q.z);
    out.x = q.x + dx;
    out.y = q.y + dy;
    out.z = q.z + dz;
    out.w = q.w + dw;
    return quat.normalize(out, out);
  },
  /** Spherical linear interpolation. Takes the shorter arc. */
  slerp(out, a, b, t) {
    let cos = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
    let bx = b.x,
      by = b.y,
      bz = b.z,
      bw = b.w;
    if (cos < 0) {
      cos = -cos;
      bx = -bx;
      by = -by;
      bz = -bz;
      bw = -bw;
    }
    let s0, s1;
    if (cos > 0.9995) {
      // Nearly parallel: fall back to linear interpolation and renormalise.
      s0 = 1 - t;
      s1 = t;
    } else {
      const theta = Math.acos(cos);
      const sinTheta = Math.sin(theta);
      s0 = Math.sin((1 - t) * theta) / sinTheta;
      s1 = Math.sin(t * theta) / sinTheta;
    }
    out.x = a.x * s0 + bx * s1;
    out.y = a.y * s0 + by * s1;
    out.z = a.z * s0 + bz * s1;
    out.w = a.w * s0 + bw * s1;
    return quat.normalize(out, out);
  },
  /**
   * Build an orientation whose local -Z axis points along `forward` and whose local +Y
   * is as close to `up` as possible. `forward` and `up` need not be orthogonal.
   * Matches the three.js convention that a mesh's "front" is -Z.
   */
  fromBasis(out, forward, up) {
    // zAxis points backwards (three.js convention: forward is -Z).
    const zx = -forward.x,
      zy = -forward.y,
      zz = -forward.z;
    const zl = Math.hypot(zx, zy, zz) || 1;
    const nzx = zx / zl,
      nzy = zy / zl,
      nzz = zz / zl;
    // xAxis = normalize(cross(up, zAxis))
    let xx = up.y * nzz - up.z * nzy;
    let xy = up.z * nzx - up.x * nzz;
    let xz = up.x * nzy - up.y * nzx;
    let xl = Math.hypot(xx, xy, xz);
    if (xl < EPSILON) {
      // `up` is parallel to forward; pick any perpendicular axis.
      xx = 1;
      xy = 0;
      xz = 0;
      xl = 1;
    }
    xx /= xl;
    xy /= xl;
    xz /= xl;
    // yAxis = cross(zAxis, xAxis)
    const yx = nzy * xz - nzz * xy;
    const yy = nzz * xx - nzx * xz;
    const yz = nzx * xy - nzy * xx;

    // Convert the rotation matrix [x y z] to a quaternion.
    const trace = xx + yy + nzz;
    if (trace > 0) {
      const s = Math.sqrt(trace + 1) * 2;
      out.w = 0.25 * s;
      out.x = (yz - nzy) / s;
      out.y = (nzx - xz) / s;
      out.z = (xy - yx) / s;
    } else if (xx > yy && xx > nzz) {
      const s = Math.sqrt(1 + xx - yy - nzz) * 2;
      out.w = (yz - nzy) / s;
      out.x = 0.25 * s;
      out.y = (xy + yx) / s;
      out.z = (xz + nzx) / s;
    } else if (yy > nzz) {
      const s = Math.sqrt(1 + yy - xx - nzz) * 2;
      out.w = (nzx - xz) / s;
      out.x = (xy + yx) / s;
      out.y = 0.25 * s;
      out.z = (yz + nzy) / s;
    } else {
      const s = Math.sqrt(1 + nzz - xx - yy) * 2;
      out.w = (xy - yx) / s;
      out.x = (xz + nzx) / s;
      out.y = (yz + nzy) / s;
      out.z = 0.25 * s;
    }
    return quat.normalize(out, out);
  },
};

/**
 * Apply an inverse inertia tensor that is diagonal in body space to a world-space vector.
 * Avoids materialising a 3×3 matrix: rotate into body space, scale, rotate back.
 *
 * @param {{x,y,z}} out        result (world space)
 * @param {{x,y,z}} invInertia diagonal of I⁻¹ in body space
 * @param {{x,y,z,w}} q        body → world orientation
 * @param {{x,y,z}} vec        world-space vector (typically angular momentum or torque)
 * @param {{x,y,z}} scratch    caller-owned temporary, mutated
 */
export function applyInverseInertia(out, invInertia, q, vec, scratch) {
  quat.rotateVecInverse(scratch, q, vec);
  scratch.x *= invInertia.x;
  scratch.y *= invInertia.y;
  scratch.z *= invInertia.z;
  return quat.rotateVec(out, q, scratch);
}

/**
 * Diagonal of the inertia tensor of a solid box of `mass` with full extents w × h × l,
 * aligned to the body axes (x = width, y = height, z = length).
 */
export function boxInertia(mass, w, h, l) {
  const k = mass / 12;
  return {
    x: k * (h * h + l * l),
    y: k * (w * w + l * l),
    z: k * (w * w + h * h),
  };
}
