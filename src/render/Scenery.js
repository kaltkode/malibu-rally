/**
 * Procedural scenery: instanced trees, rocks and road-edge marker posts. Spec 004 §6.
 *
 * Everything is scattered from the stage seed, never placed on the running surface, and
 * drawn with InstancedMesh so thousands of props cost a handful of draw calls
 * (FR-TRK-50, FR-TRK-52).
 */

import * as THREE from 'three';
import { makeRng } from '../core/rng.js';

const MAX_TREES = 2600;
const MAX_ROCKS = 900;
const POST_SPACING = 25; // metres (FR-RND-24)

/**
 * @param {import('../core/heightfield.js').Heightfield} heightfield
 * @param {import('../core/track.js').Track} track
 * @param {object} def stage definition
 * @returns {THREE.Group}
 */
export function buildScenery(heightfield, track, def) {
  const group = new THREE.Group();
  group.name = 'scenery';
  const rng = makeRng(def.seed ^ 0x5eed);
  const scenery = def.scenery ?? {};

  const trees = scatterTrees(heightfield, track, rng, scenery);
  if (trees) group.add(...trees);

  const rocks = scatterRocks(heightfield, track, rng, scenery);
  if (rocks) group.add(rocks);

  group.add(buildMarkerPosts(track));
  return group;
}

/** Pick scatter positions that are off the running surface but not far from it. */
function scatterPositions(heightfield, track, rng, { count, minLateral, maxLateral, maxSlope }) {
  const out = [];
  const proj = {};
  const normal = { x: 0, y: 1, z: 0 };
  const length = track.length;
  // Rejection sampling along the track corridor keeps props where the player can see them.
  let attempts = 0;
  while (out.length < count && attempts < count * 12) {
    attempts++;
    const d = rng() * length;
    const side = rng() < 0.5 ? -1 : 1;
    const lateral = side * (minLateral + rng() * (maxLateral - minLateral));
    const p = track.pointAt(d);
    // right = (-tz, 0, tx)
    const x = p.x + -p.tangentZ * lateral;
    const z = p.z + p.tangentX * lateral;
    if (!heightfield.contains(x, z)) continue;

    track.project(x, z, proj);
    if (Math.abs(proj.lateralOffset) <= proj.width / 2 + 1.5) continue; // never on the road

    heightfield.sampleNormal(x, z, normal);
    if (normal.y < maxSlope) continue;

    out.push({ x, y: heightfield.sampleHeight(x, z), z, r: rng() });
  }
  return out;
}

function scatterTrees(heightfield, track, rng, scenery) {
  const density = scenery.treeDensity ?? 1;
  const count = Math.floor(MAX_TREES * density);
  if (count <= 0) return null;

  const spots = scatterPositions(heightfield, track, rng, {
    count,
    minLateral: 9,
    maxLateral: 85,
    maxSlope: 0.72,
  });
  if (spots.length === 0) return null;

  const type = scenery.treeType ?? 'pine';
  const trunkHeight = type === 'scrub' ? 0.6 : 2.0;
  const canopyHeight = type === 'scrub' ? 1.3 : 7.0;
  const canopyRadius = type === 'scrub' ? 1.1 : 2.3;

  const trunkGeo = new THREE.CylinderGeometry(0.17, 0.26, trunkHeight, 6);
  trunkGeo.translate(0, trunkHeight / 2, 0);
  const canopyGeo = new THREE.ConeGeometry(canopyRadius, canopyHeight, 7);
  canopyGeo.translate(0, trunkHeight + canopyHeight / 2 - 0.4, 0);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3828, roughness: 1, flatShading: true });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: type === 'scrub' ? 0x6f7a46 : 0x2f5131,
    roughness: 1,
    flatShading: true,
  });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, spots.length);
  trunks.castShadow = true;
  canopies.castShadow = true;
  trunks.receiveShadow = false;
  canopies.receiveShadow = false;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    const scale = 0.7 + s.r * 0.75;
    pos.set(s.x, s.y - 0.2, s.z);
    q.setFromAxisAngle(UP, s.r * Math.PI * 2);
    scl.set(scale, scale * (0.85 + s.r * 0.4), scale);
    m.compose(pos, q, scl);
    trunks.setMatrixAt(i, m);
    canopies.setMatrixAt(i, m);
  }
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  return [trunks, canopies];
}

function scatterRocks(heightfield, track, rng, scenery) {
  const density = scenery.rockDensity ?? 0.5;
  const count = Math.floor(MAX_ROCKS * density);
  if (count <= 0) return null;

  const spots = scatterPositions(heightfield, track, rng, {
    count,
    minLateral: 7,
    maxLateral: 60,
    maxSlope: 0.45,
  });
  if (spots.length === 0) return null;

  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x7a736a, roughness: 0.95, flatShading: true });
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    const base = 0.35 + s.r * 1.4;
    pos.set(s.x, s.y + base * 0.25, s.z);
    q.setFromEuler(new THREE.Euler(s.r * 3, s.r * 6, s.r * 1.5));
    scl.set(base, base * (0.5 + s.r * 0.5), base * (0.8 + s.r * 0.4));
    m.compose(pos, q, scl);
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

/** Red/white marker posts along both edges of the road (FR-RND-24). */
function buildMarkerPosts(track) {
  const count = Math.max(2, Math.floor(track.length / POST_SPACING));
  const total = count * 2;

  const geo = new THREE.CylinderGeometry(0.07, 0.07, 1.0, 5);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.7 });
  const mesh = new THREE.InstancedMesh(geo, mat, total);
  mesh.castShadow = true;
  mesh.name = 'markers';

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();

  let i = 0;
  for (let k = 0; k < count; k++) {
    const d = k * POST_SPACING;
    const p = track.pointAt(d);
    const offset = p.width / 2 + 1.1;
    for (const side of [-1, 1]) {
      const x = p.x + -p.tangentZ * offset * side;
      const z = p.z + p.tangentX * offset * side;
      pos.set(x, p.y, z);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);
      // Alternate red and white, the way real stage markers do.
      color.setHex(k % 2 === 0 ? 0xcc3322 : 0xe8e4dc);
      mesh.setColorAt(i, color);
      i++;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

const UP = new THREE.Vector3(0, 1, 0);
