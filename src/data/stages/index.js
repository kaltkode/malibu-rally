import pineRidge from './pineRidge.js';
import colDeRuisseau from './colDeRuisseau.js';
import dustBowl from './dustBowl.js';

/** Stage definitions in menu order (FR-TRK-40). */
export const STAGES = [pineRidge, colDeRuisseau, dustBowl];

export const STAGE_IDS = STAGES.map((s) => s.id);

/** Look up a stage definition by id. Returns undefined for an unknown id. */
export function getStage(id) {
  return STAGES.find((s) => s.id === id);
}
