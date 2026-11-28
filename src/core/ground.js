/**
 * The `Ground` port: everything the vehicle needs to know about the world beneath it.
 * Keeping this an interface rather than a concrete heightfield is what lets physics tests
 * run against a flat plane or a constant slope without building a stage.
 *
 * @typedef {object} Ground
 * @property {(x:number, z:number) => number} heightAt
 * @property {(x:number, z:number, out:{x:number,y:number,z:number}) => {x:number,y:number,z:number}} normalAt
 * @property {(x:number, z:number) => string} surfaceAt
 */

/**
 * An infinite flat plane. Used by the physics acceptance tests.
 * @returns {Ground}
 */
export function flatGround({ height = 0, surface = 'tarmac' } = {}) {
  return {
    heightAt: () => height,
    normalAt: (x, z, out = { x: 0, y: 1, z: 0 }) => {
      out.x = 0;
      out.y = 1;
      out.z = 0;
      return out;
    },
    surfaceAt: () => surface,
  };
}

/**
 * A constant slope rising by `grade` metres per metre along +X. Used to test weight
 * transfer and gradient handling.
 * @returns {Ground}
 */
export function slopeGround({ grade = 0.1, surface = 'tarmac' } = {}) {
  const len = Math.hypot(grade, 1);
  const nx = -grade / len;
  const ny = 1 / len;
  return {
    heightAt: (x) => x * grade,
    normalAt: (x, z, out = { x: 0, y: 1, z: 0 }) => {
      out.x = nx;
      out.y = ny;
      out.z = 0;
      return out;
    },
    surfaceAt: () => surface,
  };
}

/**
 * Adapt a generated stage (heightfield + track) to the `Ground` port.
 *
 * @param {import('./heightfield.js').Heightfield} heightfield
 * @param {import('./track.js').Track} track
 * @returns {Ground}
 */
export function stageGround(heightfield, track) {
  const scratch = {};
  return {
    heightAt: (x, z) => heightfield.sampleHeight(x, z),
    normalAt: (x, z, out) => heightfield.sampleNormal(x, z, out),
    surfaceAt: (x, z) => track.surfaceAt(x, z, scratch),
  };
}
