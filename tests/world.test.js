import { describe, it, expect } from 'vitest';
import { makeRng, hash2, valueNoise2D, fbm2D } from '../src/core/rng.js';
import { Heightfield, generateHeightfield } from '../src/core/heightfield.js';
import { buildTrack, computeCentrelineHeights, carveTerrain } from '../src/core/track.js';
import { buildStage, makeGates } from '../src/core/stage.js';
import { STAGES } from '../src/data/stages/index.js';

describe('rng — FR-TRK-03 determinism', () => {
  it('the same seed produces the same sequence', () => {
    const a = makeRng(1234);
    const b = makeRng(1234);
    for (let i = 0; i < 50; i++) expect(a()).toBe(b());
  });

  it('different seeds diverge', () => {
    const a = makeRng(1);
    const b = makeRng(2);
    let same = 0;
    for (let i = 0; i < 50; i++) if (a() === b()) same++;
    expect(same).toBe(0);
  });

  it('values stay in [0, 1)', () => {
    const r = makeRng(99);
    for (let i = 0; i < 1000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('hash2 is stable and well spread', () => {
    expect(hash2(7, 3, 4)).toBe(hash2(7, 3, 4));
    expect(hash2(7, 3, 4)).not.toBe(hash2(7, 4, 3));
  });
});

describe('noise — FR-TRK-02', () => {
  it('value noise stays within [-1, 1]', () => {
    for (let i = 0; i < 500; i++) {
      const v = valueNoise2D(5, i * 0.37, i * 0.11);
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('fBm stays within [-1, 1] and is continuous', () => {
    let prev = fbm2D(3, 0, 0);
    for (let i = 1; i < 400; i++) {
      const v = fbm2D(3, i * 0.01, 0);
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThanOrEqual(1);
      // Small parameter steps must give small output steps.
      expect(Math.abs(v - prev)).toBeLessThan(0.35);
      prev = v;
    }
  });
});

describe('Heightfield', () => {
  const flat = new Heightfield({ size: 100, resolution: 11, heights: new Float32Array(121).fill(5) });

  it('FR-TRK-07 — sampling at a grid node returns that node height', () => {
    const hf = generateHeightfield({ seed: 42, size: 100, resolution: 11, amplitude: 20 });
    for (let iz = 0; iz < 11; iz++) {
      for (let ix = 0; ix < 11; ix++) {
        expect(hf.sampleHeight(hf.nodeX(ix), hf.nodeZ(iz))).toBeCloseTo(hf.heightAtNode(ix, iz), 4);
      }
    }
  });

  it('FR-TRK-04 — sampling midway between nodes is the bilinear mean', () => {
    const heights = new Float32Array(4);
    heights[0] = 0;
    heights[1] = 10;
    heights[2] = 20;
    heights[3] = 30;
    const hf = new Heightfield({ size: 10, resolution: 2, heights });
    expect(hf.sampleHeight(0, 0)).toBeCloseTo(15, 6);
  });

  it('FR-TRK-06 — out-of-bounds sampling clamps and stays finite', () => {
    expect(flat.sampleHeight(1e6, -1e6)).toBe(5);
    expect(Number.isFinite(flat.sampleHeight(-5000, 5000))).toBe(true);
    const n = flat.sampleNormal(5000, 5000);
    expect(n).toEqual({ x: 0, y: 1, z: 0 });
  });

  it('FR-TRK-05 — normals point up on flat ground and lean uphill on a slope', () => {
    const n = flat.sampleNormal(0, 0);
    expect(n.y).toBeCloseTo(1, 6);

    // Height rising with +X: the normal must tilt toward -X.
    const res = 11;
    const heights = new Float32Array(res * res);
    for (let iz = 0; iz < res; iz++) {
      for (let ix = 0; ix < res; ix++) heights[iz * res + ix] = ix * 2;
    }
    const slope = new Heightfield({ size: 100, resolution: res, heights });
    const sn = slope.sampleNormal(0, 0);
    expect(sn.x).toBeLessThan(0);
    expect(Math.hypot(sn.x, sn.y, sn.z)).toBeCloseTo(1, 6);
  });

  it('rejects a malformed construction rather than producing garbage', () => {
    expect(() => new Heightfield({ size: 10, resolution: 1, heights: new Float32Array(1) })).toThrow();
    expect(() => new Heightfield({ size: 10, resolution: 4, heights: new Float32Array(9) })).toThrow();
  });
});

describe('Track', () => {
  // A simple L: 200 m along +X, then turning to +Z.
  const points = [
    { x: 0, z: 0, width: 10, surface: 'tarmac' },
    { x: 100, z: 0, width: 10, surface: 'tarmac' },
    { x: 200, z: 0, width: 10, surface: 'gravel' },
    { x: 260, z: 60, width: 10, surface: 'gravel' },
    { x: 260, z: 160, width: 10, surface: 'gravel' },
  ];
  const track = buildTrack(points, { segmentLength: 2 });

  it('FR-TRK-11 — resampled segments are close to the 2 m target', () => {
    for (let i = 1; i < track.points.length; i++) {
      const d = track.points[i].distance - track.points[i - 1].distance;
      expect(d).toBeGreaterThan(1.5);
      expect(d).toBeLessThan(2.5);
    }
  });

  it('FR-TRK-12 — a point on the centreline projects to ~zero lateral offset', () => {
    for (const d of [0, 25, 90, 180, 300]) {
      const p = track.pointAt(d);
      const proj = track.project(p.x, p.z);
      expect(Math.abs(proj.lateralOffset)).toBeLessThan(0.05);
      expect(proj.distanceAlong).toBeCloseTo(d, 0);
    }
  });

  it('FR-TRK-13 — lateral offset is negative left, positive right', () => {
    // Travelling along +X, "right" is +Z.
    const right = track.project(50, 4);
    const left = track.project(50, -4);
    expect(right.lateralOffset).toBeGreaterThan(0);
    expect(left.lateralOffset).toBeLessThan(0);
    expect(right.lateralOffset).toBeCloseTo(4, 1);
  });

  it('FR-TRK-12 — distanceAlong increases monotonically along the centreline', () => {
    let prev = -1;
    for (let d = 0; d < track.length; d += 3) {
      const p = track.pointAt(d);
      const proj = track.project(p.x, p.z);
      expect(proj.distanceAlong).toBeGreaterThan(prev);
      prev = proj.distanceAlong;
    }
  });

  it('FR-TRK-14 — on/off track is decided at half the width', () => {
    expect(track.isOnTrack(50, 4.9)).toBe(true);
    expect(track.isOnTrack(50, 5.1)).toBe(false);
  });

  it('FR-TRK-16 — surface resolves per position, off-track gives the verge', () => {
    expect(track.surfaceAt(50, 0)).toBe('tarmac');

    // Take the gravel sample from the spline itself rather than guessing a coordinate:
    // Catmull-Rom cuts the corner, so the centreline is not where the control points are.
    const gravelPoint = track.points.find((pt) => pt.surface === 'gravel');
    expect(gravelPoint).toBeDefined();
    expect(track.surfaceAt(gravelPoint.x, gravelPoint.z)).toBe('gravel');

    // Well clear of every leg of the L, so the verge surface must win.
    const off = track.project(50, 40);
    expect(Math.abs(off.lateralOffset)).toBeGreaterThan(off.width / 2);
    expect(track.surfaceAt(50, 40)).toBe('grass');
  });

  it('pointAt clamps outside the track rather than extrapolating', () => {
    const a = track.pointAt(-50);
    const b = track.pointAt(0);
    expect(a.x).toBeCloseTo(b.x, 6);
    const c = track.pointAt(track.length + 500);
    const d = track.pointAt(track.length);
    expect(c.z).toBeCloseTo(d.z, 6);
  });

  it('refuses a degenerate definition', () => {
    expect(() => buildTrack([{ x: 0, z: 0 }])).toThrow();
    expect(() => buildTrack([{ x: 0, z: 0 }, { x: 0, z: 0 }])).toThrow();
  });
});

describe('terrain carving', () => {
  function setup() {
    const hf = generateHeightfield({ seed: 7, size: 400, resolution: 101, amplitude: 25, featureSize: 150 });
    const track = buildTrack(
      [
        { x: -150, z: 0, width: 10, surface: 'gravel' },
        { x: -50, z: 10, width: 10, surface: 'gravel' },
        { x: 50, z: -10, width: 10, surface: 'gravel' },
        { x: 150, z: 0, width: 10, surface: 'gravel' },
      ],
      { segmentLength: 2, shoulder: 6 },
    );
    computeCentrelineHeights(track, hf, { smoothWindow: 9, maxGradient: 0.12 });
    return { hf, track };
  }

  it('FR-TRK-20 / FR-TRK-24 — the corridor is flattened onto the road profile', () => {
    const { hf, track } = setup();
    carveTerrain(hf, track, { shoulder: 6 });
    for (let d = 5; d < track.length - 5; d += 7) {
      const p = track.pointAt(d);
      expect(Math.abs(hf.sampleHeight(p.x, p.z) - p.y)).toBeLessThan(0.35);
    }
  });

  it('FR-TRK-21 — the blend reaches zero at the shoulder edge', () => {
    const { hf, track } = setup();
    const before = Float32Array.from(hf.heights);
    carveTerrain(hf, track, { shoulder: 6 });
    // Far outside the corridor nothing may change.
    let changedFar = 0;
    for (let i = 0; i < hf.heights.length; i++) {
      const ix = i % hf.resolution;
      const iz = Math.floor(i / hf.resolution);
      const proj = track.project(hf.nodeX(ix), hf.nodeZ(iz));
      if (Math.abs(proj.lateralOffset) > proj.width / 2 + 6 + 0.01 && before[i] !== hf.heights[i]) {
        changedFar++;
      }
    }
    expect(changedFar).toBe(0);
  });

  it('FR-TRK-23 — carving is idempotent', () => {
    const { hf, track } = setup();
    carveTerrain(hf, track, { shoulder: 6 });
    const once = Float32Array.from(hf.heights);
    carveTerrain(hf, track, { shoulder: 6 });
    for (let i = 0; i < once.length; i++) expect(hf.heights[i]).toBe(once[i]);
  });

  it('FR-TRK-22 — the gradient limit is respected', () => {
    const { hf, track } = setup();
    expect(track.maxGradient()).toBeLessThanOrEqual(0.12 + 1e-9);
  });
});

describe('shipped stages', () => {
  const built = STAGES.map((def) => ({ def, stage: buildStage(def) }));

  it('FR-TRK-40 — three stages ship', () => {
    expect(STAGES).toHaveLength(3);
    expect(new Set(STAGES.map((s) => s.id)).size).toBe(3);
  });

  it('FR-TRK-42 — stage definitions are plain data', () => {
    for (const def of STAGES) {
      const json = JSON.stringify(def);
      expect(typeof json).toBe('string');
      expect(JSON.parse(json).controlPoints.length).toBe(def.controlPoints.length);
    }
  });

  it.each(built)('$def.name — FR-TRK-41: geometry is sane and drivable', ({ def, stage }) => {
    expect(stage.track.length).toBeGreaterThan(1500);
    expect(stage.track.length).toBeLessThan(5000);
    expect(stage.track.maxGradient()).toBeLessThanOrEqual((def.road?.maxGradient ?? 0.12) + 1e-9);

    // The whole track must fit inside its terrain tile.
    for (const p of stage.track.points) {
      expect(stage.heightfield.contains(p.x, p.z)).toBe(true);
    }

    // Every gate is reachable and strictly between the start and the finish.
    expect(stage.gates).toHaveLength(def.checkpoints);
    let prev = 0;
    for (const gate of stage.gates) {
      expect(gate.distance).toBeGreaterThan(prev);
      expect(gate.distance).toBeLessThan(stage.track.length);
      prev = gate.distance;
    }
  });

  it.each(built)('$def.name — the road surface matches the centreline after carving', ({ stage }) => {
    for (let d = 2; d < stage.track.length - 2; d += 23) {
      const p = stage.track.pointAt(d);
      expect(Math.abs(stage.heightfield.sampleHeight(p.x, p.z) - p.y)).toBeLessThan(0.35);
    }
  });

  it('building the same stage twice gives an identical heightfield', () => {
    const a = buildStage(STAGES[0]);
    const b = buildStage(STAGES[0]);
    expect(a.heightfield.heights).toEqual(b.heightfield.heights);
    expect(a.track.length).toBe(b.track.length);
  });
});

describe('gates — FR-TRK-32', () => {
  it('places checkpoints at even arc intervals between start and finish', () => {
    const track = buildTrack([
      { x: 0, z: 0, width: 10 },
      { x: 100, z: 0, width: 10 },
      { x: 200, z: 0, width: 10 },
    ]);
    const gates = makeGates(track, 4);
    expect(gates).toHaveLength(4);
    const step = track.length / 5;
    gates.forEach((g, i) => expect(g.distance).toBeCloseTo(step * (i + 1), 6));
  });
});
