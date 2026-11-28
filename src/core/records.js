/**
 * Personal-best records. Spec 005 §4–§5.
 *
 * Pure logic over plain objects; the storage mechanism is injected (FR-PER-07).
 */

export const RECORD_SCHEMA_VERSION = 1;

/**
 * Build a record from a finished run.
 *
 * @param {object} p
 * @param {string} p.stageId
 * @param {number} p.totalTime seconds
 * @param {number[]} p.splits  seconds, cumulative
 * @param {boolean} p.valid
 * @param {string} p.gameVersion
 * @param {string} p.date ISO string, injected so records are testable without a clock
 */
export function makeRecord({ stageId, totalTime, splits, valid, gameVersion, date }) {
  return {
    version: RECORD_SCHEMA_VERSION,
    stageId,
    totalTime,
    splits: [...splits],
    valid: Boolean(valid),
    gameVersion,
    date,
  };
}

/**
 * Should `candidate` replace `current` as the personal best?
 *
 * An invalid run is never a personal best regardless of its time (FR-TIM-14), and a run
 * only replaces an existing best when it is strictly faster (FR-GHO-07).
 */
export function isNewBest(candidate, current) {
  if (!candidate || !candidate.valid) return false;
  if (!Number.isFinite(candidate.totalTime) || candidate.totalTime <= 0) return false;
  if (!current || !current.valid) return true;
  return candidate.totalTime < current.totalTime;
}

/** Validate a stored record, returning null when it is unusable (FR-PER-02, FR-PER-04). */
export function sanitiseRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.version !== RECORD_SCHEMA_VERSION) return null;
  if (typeof raw.stageId !== 'string') return null;
  if (!Number.isFinite(raw.totalTime) || raw.totalTime <= 0) return null;
  if (!Array.isArray(raw.splits) || raw.splits.some((s) => !Number.isFinite(s))) return null;
  return {
    version: raw.version,
    stageId: raw.stageId,
    totalTime: raw.totalTime,
    splits: [...raw.splits],
    valid: Boolean(raw.valid),
    gameVersion: typeof raw.gameVersion === 'string' ? raw.gameVersion : 'unknown',
    date: typeof raw.date === 'string' ? raw.date : '',
  };
}

/**
 * The record book: personal bests keyed by stage id, backed by an injected store.
 *
 * The store only needs `get(key)` / `set(key, value)` / `remove(key)` over JSON-able
 * values, which is what lets tests run against a plain Map (CON-TST-04).
 */
export class RecordBook {
  constructor(store, { gameVersion = '0.1.0' } = {}) {
    this.store = store;
    this.gameVersion = gameVersion;
  }

  _key(stageId) {
    return `record.${stageId}`;
  }

  _ghostKey(stageId) {
    return `ghost.${stageId}`;
  }

  /** The personal best for a stage, or null. Corrupt data reads as absent. */
  getBest(stageId) {
    return sanitiseRecord(this.store.get(this._key(stageId)));
  }

  /**
   * Offer a finished run. Stores it (with its ghost) only if it beats the current best.
   * Returns `{ accepted, previous, record }`.
   *
   * @param {object} record         from `makeRecord`
   * @param {object|null} ghost     serialised ghost from `serialiseGhost`
   */
  submit(record, ghost = null) {
    const previous = this.getBest(record.stageId);
    if (!isNewBest(record, previous)) {
      return { accepted: false, previous, record };
    }
    this.store.set(this._key(record.stageId), record);
    if (ghost) this.store.set(this._ghostKey(record.stageId), ghost);
    return { accepted: true, previous, record };
  }

  /** The stored ghost for a stage, in serialised form, or null. */
  getGhost(stageId) {
    const raw = this.store.get(this._ghostKey(stageId));
    return raw && typeof raw.data === 'string' ? raw : null;
  }

  /** Remove every record and ghost for the given stages (FR-PER-06). */
  clear(stageIds) {
    for (const id of stageIds) {
      this.store.remove(this._key(id));
      this.store.remove(this._ghostKey(id));
    }
  }
}
