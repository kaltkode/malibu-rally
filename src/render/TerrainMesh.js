/**
 * Build a three.js mesh from a heightfield, coloured by surface type. Spec 006 §3.
 *
 * Surface is conveyed entirely by vertex colour (FR-RND-21) — there are no texture files
 * anywhere in the project (CON-PRD-14).
 */

import * as THREE from 'three';
import { smoothstep, clamp } from '../core/math.js';
import { getSurface } from '../core/surfaces.js';
import { valueNoise2D } from '../core/rng.js';

/**
 * @param {import('../core/heightfield.js').Heightfield} heightfield
 * @param {import('../core/track.js').Track} track
 * @param {{seed:number}} opts
 * @returns {THREE.Mesh}
 */
export function buildTerrainMesh(heightfield, track, { seed = 0 } = {}) {
  const n = heightfield.resolution;
  const count = n * n;

  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  const normal = { x: 0, y: 1, z: 0 };
  const proj = {};
  const roadColor = new THREE.Color();
  const vergeColor = new THREE.Color();
  const finalColor = new THREE.Color();
  const offSurface = getSurface(track.offTrackSurface);

  for (let iz = 0; iz < n; iz++) {
    const z = heightfield.nodeZ(iz);
    for (let ix = 0; ix < n; ix++) {
      const i = iz * n + ix;
      const x = heightfield.nodeX(ix);
      const y = heightfield.heightAtNode(ix, iz);

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      heightfield.sampleNormal(x, z, normal);
      normals[i * 3] = normal.x;
      normals[i * 3 + 1] = normal.y;
      normals[i * 3 + 2] = normal.z;

      track.project(x, z, proj);
      const halfWidth = proj.width / 2;
      const d = Math.abs(proj.lateralOffset);

      // Blend from the running surface to the verge across the shoulder, so the road
      // edge reads as a soft transition rather than a painted line.
      // A short, defined transition: the running surface has to read as a road at a
      // glance, so the verge gradient is kept to a couple of metres rather than being
      // smeared across the whole shoulder.
      const roadness = 1 - smoothstep(halfWidth - 0.4, halfWidth + 2.0, d);
      roadColor.setHex(getSurface(proj.surface).color);
      vergeColor.setHex(offSurface.color);
      finalColor.copy(vergeColor).lerp(roadColor, roadness);

      // Break up flat colour banding with a little seeded noise (FR-RND-22).
      const grain = valueNoise2D(seed + 7777, x * 0.08, z * 0.08) * 0.055;
      const patch = valueNoise2D(seed + 131, x * 0.012, z * 0.012) * 0.07;
      const tint = 1 + grain + patch * (1 - roadness);
      // Steep ground shows more rock and less growth.
      const steep = clamp((1 - normal.y) * 3.2, 0, 1) * (1 - roadness);

      finalColor.multiplyScalar(tint);
      finalColor.lerp(STONE, steep * 0.6);

      colors[i * 3] = finalColor.r;
      colors[i * 3 + 1] = finalColor.g;
      colors[i * 3 + 2] = finalColor.b;
    }
  }

  // Two triangles per cell; 257² vertices needs 32-bit indices.
  const quads = (n - 1) * (n - 1);
  const indices = new Uint32Array(quads * 6);
  let o = 0;
  for (let iz = 0; iz < n - 1; iz++) {
    for (let ix = 0; ix < n - 1; ix++) {
      const a = iz * n + ix;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      indices[o++] = a;
      indices[o++] = c;
      indices[o++] = b;
      indices[o++] = b;
      indices[o++] = c;
      indices[o++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0.0,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'terrain';
  return mesh;
}

const STONE = new THREE.Color(0x6b6762);
