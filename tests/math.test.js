import { describe, it, expect } from 'vitest';
import { v3, quat, clamp, lerp, smoothstep, damp, moveTowards, boxInertia, applyInverseInertia } from '../src/core/math.js';

describe('scalar helpers', () => {
  it('clamps, lerps and smoothsteps within bounds', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(lerp(10, 20, 0.25)).toBe(12.5);
    expect(smoothstep(0, 10, -1)).toBe(0);
    expect(smoothstep(0, 10, 11)).toBe(1);
    expect(smoothstep(0, 10, 5)).toBeCloseTo(0.5, 10);
  });

  it('damp is frame-rate independent: one big step matches two half steps', () => {
    const once = damp(0, 1, 5, 0.2);
    const twice = damp(damp(0, 1, 5, 0.1), 1, 5, 0.1);
    expect(once).toBeCloseTo(twice, 12);
  });

  it('moveTowards never overshoots', () => {
    expect(moveTowards(0, 1, 10)).toBe(1);
    expect(moveTowards(0, 1, 0.25)).toBe(0.25);
    expect(moveTowards(1, 0, 0.25)).toBe(0.75);
  });
});

describe('vec3', () => {
  it('normalising a zero vector yields zero rather than NaN', () => {
    const out = v3.create();
    v3.normalize(out, v3.create(0, 0, 0));
    expect(out).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('cross follows the right-hand rule', () => {
    const out = v3.create();
    v3.cross(out, v3.create(1, 0, 0), v3.create(0, 1, 0));
    expect(out.x).toBeCloseTo(0);
    expect(out.y).toBeCloseTo(0);
    expect(out.z).toBeCloseTo(1);
  });

  it('projectOnPlane removes the normal component', () => {
    const out = v3.create();
    v3.projectOnPlane(out, v3.create(1, 5, 2), v3.create(0, 1, 0));
    expect(out.y).toBeCloseTo(0);
    expect(out.x).toBeCloseTo(1);
    expect(out.z).toBeCloseTo(2);
  });
});

describe('quaternions', () => {
  it('rotateVec and rotateVecInverse are inverses', () => {
    const q = quat.create();
    quat.setAxisAngle(q, v3.create(0, 1, 0), 0.7);
    const v = v3.create(1, 2, 3);
    const a = v3.create();
    const b = v3.create();
    quat.rotateVec(a, q, v);
    quat.rotateVecInverse(b, q, a);
    expect(b.x).toBeCloseTo(v.x, 10);
    expect(b.y).toBeCloseTo(v.y, 10);
    expect(b.z).toBeCloseTo(v.z, 10);
  });

  it('integrating a yaw rate rotates the forward axis by the expected angle', () => {
    const q = quat.create();
    const omega = v3.create(0, 1, 0); // 1 rad/s about up
    for (let i = 0; i < 1000; i++) quat.integrate(q, q, omega, 0.001);
    const fwd = v3.create();
    quat.rotateVec(fwd, q, v3.create(0, 0, -1));
    // After 1 rad of yaw, forward should have rotated by 1 radian in the XZ plane.
    const angle = Math.atan2(fwd.x, -fwd.z);
    expect(angle).toBeCloseTo(-1, 2);
  });

  it('slerp stays on the unit sphere and hits both endpoints', () => {
    const a = quat.create();
    const b = quat.create();
    quat.setAxisAngle(b, v3.create(0, 1, 0), 2.0);
    const out = quat.create();
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      quat.slerp(out, a, b, t);
      expect(Math.hypot(out.x, out.y, out.z, out.w)).toBeCloseTo(1, 10);
    }
    quat.slerp(out, a, b, 0);
    expect(out.w).toBeCloseTo(a.w, 10);
    quat.slerp(out, a, b, 1);
    expect(out.w).toBeCloseTo(b.w, 10);
  });

  it('fromBasis orients -Z along the requested forward direction', () => {
    const out = quat.create();
    const forward = v3.create();
    for (const dir of [
      v3.create(1, 0, 0),
      v3.create(0, 0, -1),
      v3.create(-0.6, 0, 0.8),
      v3.create(0.3, 0, 0.954),
    ]) {
      v3.normalize(dir, dir);
      quat.fromBasis(out, dir, v3.create(0, 1, 0));
      quat.rotateVec(forward, out, v3.create(0, 0, -1));
      expect(forward.x).toBeCloseTo(dir.x, 6);
      expect(forward.y).toBeCloseTo(dir.y, 6);
      expect(forward.z).toBeCloseTo(dir.z, 6);
    }
  });

  it('fromBasis keeps up roughly upright', () => {
    const out = quat.create();
    quat.fromBasis(out, v3.create(1, 0, 0), v3.create(0, 1, 0));
    const up = v3.create();
    quat.rotateVec(up, out, v3.create(0, 1, 0));
    expect(up.y).toBeCloseTo(1, 6);
  });
});

describe('inertia', () => {
  it('boxInertia matches the closed form for a solid box', () => {
    const I = boxInertia(12, 1, 2, 3);
    expect(I.x).toBeCloseTo((12 / 12) * (4 + 9), 10);
    expect(I.y).toBeCloseTo((12 / 12) * (1 + 9), 10);
    expect(I.z).toBeCloseTo((12 / 12) * (1 + 4), 10);
  });

  it('applyInverseInertia reduces to component division when unrotated', () => {
    const out = v3.create();
    applyInverseInertia(out, { x: 0.5, y: 0.25, z: 0.1 }, quat.create(), v3.create(2, 4, 10), v3.create());
    expect(out.x).toBeCloseTo(1, 10);
    expect(out.y).toBeCloseTo(1, 10);
    expect(out.z).toBeCloseTo(1, 10);
  });
});
