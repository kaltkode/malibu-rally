/**
 * Track geometry: a Catmull-Rom centreline resampled to a polyline, with projection
 * queries and terrain carving. Spec 004 §2–§3.
 *
 * Coordinate convention: Y is up. For a centreline tangent `t = (tx, 0, tz)` the right-hand
 * direction is `cross(t, up) = (-tz, 0, tx)`, so a positive lateral offset is to the driver's
 * right (FR-TRK-13).
 */

import { clamp, smoothstep, lerp } from './math.js';
import { DEFAULT_OFFTRACK_SURFACE } from './surfaces.js';

const DEFAULT_SEGMENT_LENGTH = 2.0; // metres (FR-TRK-11)
const GRID_CELL = 32; // metres
const GRID_PAD = 40; // metres: query points further than this from the road fall back to a scan

/** Catmull-Rom interpolation of four scalars at parameter t in [0, 1]. */
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

export class Track {
  /**
   * @param {Array<object>} points resampled centreline points, each
   *   `{x, y, z, width, surface, distance, tx, tz, rx, rz}`
   * @param {object} meta `{offTrackSurface, shoulder}`
   */
  constructor(points, meta = {}) {
    if (points.length < 2) throw new Error('A track needs at least two centreline points');
    this.points = points;
    this.length = points[points.length - 1].distance;
    this.offTrackSurface = meta.offTrackSurface ?? DEFAULT_OFFTRACK_SURFACE;
    this.shoulder = meta.shoulder ?? 6;
    this.maxWidth = points.reduce((m, p) => Math.max(m, p.width), 0);
    this._buildGrid();
  }

  /** Uniform-grid index from cell key to the segment indices overlapping that cell. */
  _buildGrid() {
    const grid = new Map();
    const pad = GRID_PAD;
    for (let i = 0; i < this.points.length - 1; i++) {
      const a = this.points[i];
      const b = this.points[i + 1];
      const minX = Math.min(a.x, b.x) - pad;
      const maxX = Math.max(a.x, b.x) + pad;
      const minZ = Math.min(a.z, b.z) - pad;
      const maxZ = Math.max(a.z, b.z) + pad;
      const cx0 = Math.floor(minX / GRID_CELL);
      const cx1 = Math.floor(maxX / GRID_CELL);
      const cz0 = Math.floor(minZ / GRID_CELL);
      const cz1 = Math.floor(maxZ / GRID_CELL);
      for (let cz = cz0; cz <= cz1; cz++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const key = cx * 73856093 + cz * 19349663;
          let bucket = grid.get(key);
          if (!bucket) {
            bucket = [];
            grid.set(key, bucket);
          }
          bucket.push(i);
        }
      }
    }
    this._grid = grid;
  }

  _candidates(x, z) {
    const key = Math.floor(x / GRID_CELL) * 73856093 + Math.floor(z / GRID_CELL) * 19349663;
    return this._grid.get(key);
  }

  /**
   * Project a world XZ position onto the centreline (FR-TRK-12).
   * Writes into `out` and returns it; allocates nothing when `out` is supplied.
   *
   * Result fields:
   *   `distanceAlong`  arc length from the start line, metres
   *   `lateralOffset`  signed distance from the centreline, +right (FR-TRK-13)
   *   `segmentIndex`   index of the polyline segment the projection landed on
   *   `centreX/Y/Z`    the closest point on the centreline
   *   `tangentX/Z`     unit tangent at that point
   *   `width`          track width there
   *   `surface`        the centreline surface id there (before off-track resolution)
   */
  project(x, z, out = {}) {
    const candidates = this._candidates(x, z);
    let best = -1;
    let bestDistSq = Infinity;
    let bestT = 0;

    const test = (i) => {
      const a = this.points[i];
      const b = this.points[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz;
      let t = lenSq > 0 ? ((x - a.x) * abx + (z - a.z) * abz) / lenSq : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const dx = x - px;
      const dz = z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = i;
        bestT = t;
      }
    };

    if (candidates) {
      for (let k = 0; k < candidates.length; k++) test(candidates[k]);
    } else {
      for (let i = 0; i < this.points.length - 1; i++) test(i);
    }

    const a = this.points[best];
    const b = this.points[best + 1];
    const t = bestT;

    const cx = a.x + (b.x - a.x) * t;
    const cy = a.y + (b.y - a.y) * t;
    const cz = a.z + (b.z - a.z) * t;

    // Tangent interpolated between the two endpoint tangents, renormalised in XZ.
    let tx = a.tx + (b.tx - a.tx) * t;
    let tz = a.tz + (b.tz - a.tz) * t;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;

    // right = cross(tangent, up) = (-tz, 0, tx)
    const lateral = (x - cx) * -tz + (z - cz) * tx;

    out.distanceAlong = a.distance + (b.distance - a.distance) * t;
    out.lateralOffset = lateral;
    out.segmentIndex = best;
    out.centreX = cx;
    out.centreY = cy;
    out.centreZ = cz;
    out.tangentX = tx;
    out.tangentZ = tz;
    out.width = a.width + (b.width - a.width) * t;
    out.surface = t < 0.5 ? a.surface : b.surface;
    return out;
  }

  /** True when the position lies within the running surface (FR-TRK-14). */
  isOnTrack(x, z, scratch = {}) {
    const p = this.project(x, z, scratch);
    return Math.abs(p.lateralOffset) <= p.width / 2;
  }

  /** Surface id at a world position; off-track positions resolve to the verge (FR-TRK-16). */
  surfaceAt(x, z, scratch = {}) {
    const p = this.project(x, z, scratch);
    return Math.abs(p.lateralOffset) <= p.width / 2 ? p.surface : this.offTrackSurface;
  }

  /**
   * The centreline point at a given arc distance. Distances outside [0, length] clamp.
   * Writes into `out` and returns it.
   */
  pointAt(distance, out = {}) {
    const d = clamp(distance, 0, this.length);
    const pts = this.points;

    // Binary search for the segment containing `d`.
    let lo = 0;
    let hi = pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].distance <= d) lo = mid;
      else hi = mid;
    }
    const a = pts[lo];
    const b = pts[hi];
    const span = b.distance - a.distance;
    const t = span > 0 ? (d - a.distance) / span : 0;

    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.z = a.z + (b.z - a.z) * t;
    let tx = a.tx + (b.tx - a.tx) * t;
    let tz = a.tz + (b.tz - a.tz) * t;
    const tl = Math.hypot(tx, tz) || 1;
    out.tangentX = tx / tl;
    out.tangentZ = tz / tl;
    out.width = a.width + (b.width - a.width) * t;
    out.surface = t < 0.5 ? a.surface : b.surface;
    return out;
  }

  /** Steepest gradient anywhere along the centreline, as a ratio (0.12 = 12 %). */
  maxGradient() {
    let worst = 0;
    for (let i = 1; i < this.points.length; i++) {
      const ds = this.points[i].distance - this.points[i - 1].distance;
      if (ds <= 0) continue;
      const g = Math.abs(this.points[i].y - this.points[i - 1].y) / ds;
      if (g > worst) worst = g;
    }
    return worst;
  }

  /** Axis-aligned XZ bounds of the centreline, expanded by `pad` metres. */
  bounds(pad = 0) {
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const p of this.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
  }
}

/**
 * Resample a Catmull-Rom spline through `controlPoints` into a polyline of roughly equal
 * arc-length segments (FR-TRK-10, FR-TRK-11).
 *
 * @param {Array<{x:number, z:number, width?:number, surface?:string}>} controlPoints
 * @param {{segmentLength?:number, samplesPerSpan?:number, offTrackSurface?:string, shoulder?:number}} [opts]
 * @returns {Track} a track whose points have `y = 0` until heights are computed
 */
export function buildTrack(controlPoints, opts = {}) {
  const segmentLength = opts.segmentLength ?? DEFAULT_SEGMENT_LENGTH;
  const samplesPerSpan = opts.samplesPerSpan ?? 24;
  const n = controlPoints.length;
  if (n < 2) throw new Error('A track needs at least two control points');

  const at = (i) => controlPoints[clamp(i, 0, n - 1)];

  // Dense sampling of the spline, with width and surface carried along.
  const dense = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const last = i === n - 2;
    const steps = last ? samplesPerSpan : samplesPerSpan - 1;
    for (let s = 0; s <= steps; s++) {
      const t = s / samplesPerSpan;
      dense.push({
        x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
        z: catmullRom(p0.z, p1.z, p2.z, p3.z, t),
        width: lerp(p1.width ?? 8, p2.width ?? p1.width ?? 8, t),
        surface: t < 0.5 ? (p1.surface ?? 'gravel') : (p2.surface ?? p1.surface ?? 'gravel'),
      });
    }
  }

  // Cumulative arc length over the dense samples.
  const cum = new Float64Array(dense.length);
  for (let i = 1; i < dense.length; i++) {
    cum[i] = cum[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].z - dense[i - 1].z);
  }
  const total = cum[cum.length - 1];
  if (!(total > 0)) throw new Error('Degenerate track: zero arc length');

  // Walk the dense polyline emitting a point every `segmentLength` metres.
  const count = Math.max(1, Math.round(total / segmentLength));
  const step = total / count;
  const points = [];
  let cursor = 0;
  for (let k = 0; k <= count; k++) {
    const target = k * step;
    while (cursor < dense.length - 2 && cum[cursor + 1] < target) cursor++;
    const a = dense[cursor];
    const b = dense[cursor + 1];
    const span = cum[cursor + 1] - cum[cursor];
    const t = span > 0 ? (target - cum[cursor]) / span : 0;
    points.push({
      x: a.x + (b.x - a.x) * t,
      y: 0,
      z: a.z + (b.z - a.z) * t,
      width: a.width + (b.width - a.width) * t,
      surface: t < 0.5 ? a.surface : b.surface,
      distance: target,
      tx: 0,
      tz: 1,
    });
  }

  computeTangents(points);
  return new Track(points, {
    offTrackSurface: opts.offTrackSurface,
    shoulder: opts.shoulder,
  });
}

/** Central-difference unit tangents in the XZ plane, written onto each point. */
function computeTangents(points) {
  const last = points.length - 1;
  for (let i = 0; i <= last; i++) {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(last, i + 1)];
    let tx = b.x - a.x;
    let tz = b.z - a.z;
    const len = Math.hypot(tx, tz);
    if (len > 0) {
      tx /= len;
      tz /= len;
    } else {
      tx = 0;
      tz = 1;
    }
    points[i].tx = tx;
    points[i].tz = tz;
  }
}

/**
 * Give the centreline a height profile: sample the terrain, smooth it, and limit the
 * gradient so the road is drivable (FR-TRK-22). Mutates `track.points[].y`.
 *
 * @param {Track} track
 * @param {import('./heightfield.js').Heightfield} heightfield
 * @param {{smoothWindow?:number, maxGradient?:number, maxCutFill?:number, iterations?:number}} [opts]
 */
export function computeCentrelineHeights(track, heightfield, opts = {}) {
  const smoothWindow = opts.smoothWindow ?? 9;
  const maxGradient = opts.maxGradient ?? 0.12;
  const maxCutFill = opts.maxCutFill ?? 14;
  const iterations = opts.iterations ?? 12;

  const pts = track.points;
  const terrain = new Float64Array(pts.length);
  for (let i = 0; i < pts.length; i++) {
    terrain[i] = heightfield.sampleHeight(pts[i].x, pts[i].z);
  }

  // Box-smooth the sampled profile.
  let profile = boxSmooth(terrain, smoothWindow);

  // Alternate gradient limiting with a pull back toward the terrain, so the road neither
  // climbs too steeply nor floats absurdly far above or below the ground it crosses.
  for (let iter = 0; iter < iterations; iter++) {
    limitGradient(profile, pts, maxGradient);
    let changed = false;
    for (let i = 0; i < profile.length; i++) {
      const delta = profile[i] - terrain[i];
      if (delta > maxCutFill) {
        profile[i] = terrain[i] + maxCutFill;
        changed = true;
      } else if (delta < -maxCutFill) {
        profile[i] = terrain[i] - maxCutFill;
        changed = true;
      }
    }
    if (!changed) break;
    profile = boxSmooth(profile, 3);
  }
  limitGradient(profile, pts, maxGradient);

  for (let i = 0; i < pts.length; i++) pts[i].y = profile[i];
  return track;
}

function boxSmooth(values, windowSize) {
  if (windowSize <= 1) return Float64Array.from(values);
  const half = Math.floor(windowSize / 2);
  const out = new Float64Array(values.length);
  for (let i = 0; i < values.length; i++) {
    let sum = 0;
    let count = 0;
    for (let k = -half; k <= half; k++) {
      const j = i + k;
      if (j < 0 || j >= values.length) continue;
      sum += values[j];
      count++;
    }
    out[i] = sum / count;
  }
  return out;
}

/** Forward then backward slope-limiting sweep, in place. */
function limitGradient(profile, pts, maxGradient) {
  for (let i = 1; i < profile.length; i++) {
    const ds = pts[i].distance - pts[i - 1].distance;
    const limit = maxGradient * ds;
    const d = profile[i] - profile[i - 1];
    if (d > limit) profile[i] = profile[i - 1] + limit;
    else if (d < -limit) profile[i] = profile[i - 1] - limit;
  }
  for (let i = profile.length - 2; i >= 0; i--) {
    const ds = pts[i + 1].distance - pts[i].distance;
    const limit = maxGradient * ds;
    const d = profile[i] - profile[i + 1];
    if (d > limit) profile[i] = profile[i + 1] + limit;
    else if (d < -limit) profile[i] = profile[i + 1] - limit;
  }
}

/**
 * Blend the terrain toward the road profile inside the road corridor (FR-TRK-20, FR-TRK-21).
 *
 * The first call snapshots the uncarved heights onto the heightfield as `baseHeights`, and
 * every call blends from that snapshot. That makes carving idempotent (FR-TRK-23): carving
 * twice with the same track produces exactly the same field.
 *
 * @param {import('./heightfield.js').Heightfield} heightfield mutated in place
 * @param {Track} track must already have centreline heights
 * @param {{shoulder?:number}} [opts]
 */
export function carveTerrain(heightfield, track, opts = {}) {
  const shoulder = opts.shoulder ?? track.shoulder;
  if (!heightfield.baseHeights) {
    heightfield.baseHeights = Float32Array.from(heightfield.heights);
  }
  const base = heightfield.baseHeights;
  const n = heightfield.resolution;
  const reach = track.maxWidth / 2 + shoulder;
  const b = track.bounds(reach + heightfield.spacing);

  const ix0 = Math.max(0, Math.floor((b.minX + heightfield.half) / heightfield.spacing));
  const ix1 = Math.min(n - 1, Math.ceil((b.maxX + heightfield.half) / heightfield.spacing));
  const iz0 = Math.max(0, Math.floor((b.minZ + heightfield.half) / heightfield.spacing));
  const iz1 = Math.min(n - 1, Math.ceil((b.maxZ + heightfield.half) / heightfield.spacing));

  const hit = {};
  for (let iz = iz0; iz <= iz1; iz++) {
    const wz = heightfield.nodeZ(iz);
    for (let ix = ix0; ix <= ix1; ix++) {
      const wx = heightfield.nodeX(ix);
      track.project(wx, wz, hit);
      const halfWidth = hit.width / 2;
      const d = Math.abs(hit.lateralOffset);
      if (d >= halfWidth + shoulder) continue;
      // weight 1 inside the running surface, smoothly to 0 at the shoulder edge
      const w = 1 - smoothstep(halfWidth, halfWidth + shoulder, d);
      const idx = iz * n + ix;
      heightfield.heights[idx] = lerp(base[idx], hit.centreY, w);
    }
  }
  return heightfield;
}
