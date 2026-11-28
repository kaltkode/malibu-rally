/**
 * Stage assembly: turn a plain stage definition into a playable world.
 * Spec 004. Pure core code — no three.js, no DOM.
 */

import { generateHeightfield } from './heightfield.js';
import { buildTrack, computeCentrelineHeights, carveTerrain } from './track.js';

/**
 * Even arc-length checkpoint gates between the start and finish lines (FR-TRK-32).
 * Gate `index` is zero-based; the finish is not included.
 *
 * @param {import('./track.js').Track} track
 * @param {number} count number of intermediate checkpoints
 */
export function makeGates(track, count) {
  const gates = [];
  for (let i = 1; i <= count; i++) {
    gates.push({ index: i - 1, distance: (track.length * i) / (count + 1) });
  }
  return gates;
}

/**
 * Build the world for a stage definition.
 *
 * Order matters: the terrain is generated first so the road can follow the land, then the
 * road profile is smoothed and gradient-limited, then the terrain is carved to the road.
 *
 * @param {object} def a stage definition from `src/data/stages`
 * @returns {{def:object, heightfield:import('./heightfield.js').Heightfield,
 *            track:import('./track.js').Track, gates:Array<{index:number,distance:number}>,
 *            start:{x:number,y:number,z:number,headingX:number,headingZ:number}}}
 */
export function buildStage(def) {
  const heightfield = generateHeightfield({ seed: def.seed, ...def.terrain });

  const track = buildTrack(def.controlPoints, {
    offTrackSurface: def.offTrackSurface,
    shoulder: def.shoulder,
    segmentLength: 2,
  });

  computeCentrelineHeights(track, heightfield, def.road);
  carveTerrain(heightfield, track, { shoulder: def.shoulder });

  const gates = makeGates(track, def.checkpoints ?? 4);

  const p0 = track.pointAt(0);
  const start = {
    x: p0.x,
    y: p0.y,
    z: p0.z,
    headingX: p0.tangentX,
    headingZ: p0.tangentZ,
  };

  return { def, heightfield, track, gates, start };
}

/** Human-readable stage length in kilometres, to one decimal. */
export function stageLengthKm(track) {
  return Math.round(track.length / 100) / 10;
}
