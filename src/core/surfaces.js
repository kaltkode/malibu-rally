/**
 * Surface table (FR-VEH-22, spec 003 §3). `mu` is the peak friction coefficient fed to the
 * tyre model as `D = mu * Fz`.
 *
 * `looseness` drives dust emission (FR-RND-34) and the rolling-resistance multiplier.
 * `color` is the base vertex colour used by the terrain mesh (FR-RND-21), linear sRGB hex.
 */
export const SURFACES = {
  tarmac: { id: 'tarmac', mu: 1.05, looseness: 0.0, rollingResistance: 0.013, color: 0x44454b },
  gravel: { id: 'gravel', mu: 0.72, looseness: 0.8, rollingResistance: 0.022, color: 0xb09a79 },
  dirt: { id: 'dirt', mu: 0.62, looseness: 1.0, rollingResistance: 0.028, color: 0xa87f4e },
  scrub: { id: 'scrub', mu: 0.50, looseness: 0.9, rollingResistance: 0.048, color: 0xcfb07a },
  grass: { id: 'grass', mu: 0.45, looseness: 0.5, rollingResistance: 0.055, color: 0x3c5527 },
  snow: { id: 'snow', mu: 0.35, looseness: 0.9, rollingResistance: 0.040, color: 0xd8dde4 },
};

export const DEFAULT_OFFTRACK_SURFACE = 'grass';

/** Look up a surface by id, falling back to grass for an unknown id rather than throwing. */
export function getSurface(id) {
  return SURFACES[id] ?? SURFACES[DEFAULT_OFFTRACK_SURFACE];
}

/** Peak friction coefficient for a surface id. */
export function frictionOf(id) {
  return getSurface(id).mu;
}
