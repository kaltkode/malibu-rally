/**
 * Heightfield: a regular grid of terrain heights over a square world tile centred on the
 * origin. Spec 004 §1.
 *
 * The tile spans [-size/2, +size/2] on both X and Z. `resolution` is the number of samples
 * per side, so spacing = size / (resolution - 1).
 */

import { fbm2D } from './rng.js';
import { clamp } from './math.js';

export class Heightfield {
  /**
   * @param {{size:number, resolution:number, heights:Float32Array}} opts
   */
  constructor({ size, resolution, heights }) {
    if (!Number.isInteger(resolution) || resolution < 2) {
      throw new Error(`Heightfield resolution must be an integer >= 2, got ${resolution}`);
    }
    if (heights.length !== resolution * resolution) {
      throw new Error(
        `Heightfield heights length ${heights.length} !== resolution² ${resolution * resolution}`,
      );
    }
    this.size = size;
    this.resolution = resolution;
    this.heights = heights;
    this.spacing = size / (resolution - 1);
    this.half = size / 2;
  }

  /** Height stored at integer grid node (ix, iz). Indices are clamped to the grid. */
  heightAtNode(ix, iz) {
    const n = this.resolution;
    const cx = ix < 0 ? 0 : ix >= n ? n - 1 : ix;
    const cz = iz < 0 ? 0 : iz >= n ? n - 1 : iz;
    return this.heights[cz * n + cx];
  }

  setNode(ix, iz, value) {
    const n = this.resolution;
    if (ix < 0 || iz < 0 || ix >= n || iz >= n) return;
    this.heights[iz * n + ix] = value;
  }

  /** World X of grid column `ix`. */
  nodeX(ix) {
    return -this.half + ix * this.spacing;
  }

  /** World Z of grid row `iz`. */
  nodeZ(iz) {
    return -this.half + iz * this.spacing;
  }

  /**
   * Bilinearly interpolated height at a world position (FR-TRK-04).
   * Positions outside the tile clamp to the nearest edge sample (FR-TRK-06).
   */
  sampleHeight(x, z) {
    const n = this.resolution;
    const gx = clamp((x + this.half) / this.spacing, 0, n - 1);
    const gz = clamp((z + this.half) / this.spacing, 0, n - 1);

    const ix = Math.min(Math.floor(gx), n - 2);
    const iz = Math.min(Math.floor(gz), n - 2);
    const fx = gx - ix;
    const fz = gz - iz;

    const h00 = this.heights[iz * n + ix];
    const h10 = this.heights[iz * n + ix + 1];
    const h01 = this.heights[(iz + 1) * n + ix];
    const h11 = this.heights[(iz + 1) * n + ix + 1];

    const a = h00 + (h10 - h00) * fx;
    const b = h01 + (h11 - h01) * fx;
    return a + (b - a) * fz;
  }

  /**
   * Surface normal at a world position from central differences (FR-TRK-05).
   * Writes into `out` and returns it. Outside the tile this yields (0, 1, 0).
   */
  sampleNormal(x, z, out = { x: 0, y: 1, z: 0 }) {
    const d = this.spacing;
    if (Math.abs(x) > this.half || Math.abs(z) > this.half) {
      out.x = 0;
      out.y = 1;
      out.z = 0;
      return out;
    }
    const hl = this.sampleHeight(x - d, z);
    const hr = this.sampleHeight(x + d, z);
    const hd = this.sampleHeight(x, z - d);
    const hu = this.sampleHeight(x, z + d);

    // Gradient of the height field; the normal is (-dh/dx, 1, -dh/dz) normalised.
    const nx = (hl - hr) / (2 * d);
    const nz = (hd - hu) / (2 * d);
    const len = Math.hypot(nx, 1, nz);
    out.x = nx / len;
    out.y = 1 / len;
    out.z = nz / len;
    return out;
  }

  /** True when the world position lies inside the tile. */
  contains(x, z) {
    return x >= -this.half && x <= this.half && z >= -this.half && z <= this.half;
  }

  /** Min and max height over the whole field. Useful for fitting cameras and tests. */
  bounds() {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < this.heights.length; i++) {
      const h = this.heights[i];
      if (h < min) min = h;
      if (h > max) max = h;
    }
    return { min, max };
  }
}

/**
 * Generate a heightfield from seeded fBm (FR-TRK-02).
 *
 * @param {object} opts
 * @param {number} opts.seed
 * @param {number} [opts.size=1024]        tile size in metres
 * @param {number} [opts.resolution=257]   samples per side
 * @param {number} [opts.amplitude=55]     peak-to-centre height in metres
 * @param {number} [opts.featureSize=420]  metres per noise unit: larger = broader hills
 * @param {number} [opts.octaves=5]
 * @param {number} [opts.lacunarity=2]
 * @param {number} [opts.gain=0.5]
 * @param {number} [opts.ridged=0]         0..1 blend toward ridged (|noise|) terrain
 */
export function generateHeightfield(opts) {
  const {
    seed,
    size = 1024,
    resolution = 257,
    amplitude = 55,
    featureSize = 420,
    octaves = 5,
    lacunarity = 2,
    gain = 0.5,
    ridged = 0,
  } = opts;

  const heights = new Float32Array(resolution * resolution);
  const spacing = size / (resolution - 1);
  const half = size / 2;
  const noiseOpts = { octaves, lacunarity, gain };

  for (let iz = 0; iz < resolution; iz++) {
    const wz = (-half + iz * spacing) / featureSize;
    for (let ix = 0; ix < resolution; ix++) {
      const wx = (-half + ix * spacing) / featureSize;
      const n = fbm2D(seed, wx, wz, noiseOpts);
      // Ridged terrain: sharp crests, flat-ish valleys. Blended in rather than switched.
      const r = 1 - 2 * Math.abs(n);
      const value = n * (1 - ridged) + r * ridged;
      heights[iz * resolution + ix] = value * amplitude;
    }
  }

  return new Heightfield({ size, resolution, heights });
}
