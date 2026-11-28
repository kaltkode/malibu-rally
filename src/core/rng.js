/**
 * Deterministic pseudo-randomness. No `Math.random` anywhere in the project (FR-TRK-03):
 * every stage must be identical on every machine and reproducible inside tests.
 */

/** 32-bit integer avalanche hash. Maps any uint32 to a well-mixed uint32. */
export function hash32(x) {
  let h = x | 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Hash a 2D integer lattice coordinate with a seed into [0, 1). */
export function hash2(seed, ix, iy) {
  let h = (seed | 0) ^ Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1);
  return hash32(h) / 4294967296;
}

/**
 * A seeded PRNG (mulberry32). Returns a function producing floats in [0, 1).
 * Sequence depends only on the seed.
 */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Quintic fade curve, the one Perlin uses: zero first and second derivative at the ends. */
function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Value noise on a unit integer lattice, in [-1, 1].
 * Smoother than bilinear interpolation thanks to the quintic fade.
 */
export function valueNoise2D(seed, x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;

  const v00 = hash2(seed, ix, iy);
  const v10 = hash2(seed, ix + 1, iy);
  const v01 = hash2(seed, ix, iy + 1);
  const v11 = hash2(seed, ix + 1, iy + 1);

  const ux = fade(fx);
  const uy = fade(fy);

  const a = v00 + (v10 - v00) * ux;
  const b = v01 + (v11 - v01) * ux;
  return (a + (b - a) * uy) * 2 - 1;
}

/**
 * Fractal Brownian motion: octaves of value noise at doubling frequency and halving
 * amplitude. Output is normalised by the total amplitude so it stays in [-1, 1].
 *
 * @param {number} seed
 * @param {number} x world/feature-space coordinate
 * @param {number} y world/feature-space coordinate
 * @param {{octaves?:number, lacunarity?:number, gain?:number}} [opts]
 */
export function fbm2D(seed, x, y, opts = {}) {
  const octaves = opts.octaves ?? 5;
  const lacunarity = opts.lacunarity ?? 2.0;
  const gain = opts.gain ?? 0.5;

  let amplitude = 1;
  let frequency = 1;
  let sum = 0;
  let norm = 0;

  for (let o = 0; o < octaves; o++) {
    // Offsetting the seed per octave keeps octaves decorrelated.
    sum += valueNoise2D(seed + o * 0x9e3779b9, x * frequency, y * frequency) * amplitude;
    norm += amplitude;
    amplitude *= gain;
    frequency *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}
