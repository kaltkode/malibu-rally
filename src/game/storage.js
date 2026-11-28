/**
 * localStorage adapter implementing the store port used by `RecordBook`.
 *
 * Every access is wrapped: a disabled, full, or throwing `localStorage` degrades to an
 * in-memory map so the game stays playable in private browsing (FR-PER-03). Corrupt JSON
 * reads as absent (FR-PER-04).
 */

const NAMESPACE = 'rallygame.v1.';

/** An in-memory store with the same interface. Also used as the fallback and in tests. */
export function createMemoryStore() {
  const map = new Map();
  return {
    kind: 'memory',
    get: (key) => (map.has(key) ? structuredClone(map.get(key)) : null),
    set: (key, value) => {
      map.set(key, structuredClone(value));
    },
    remove: (key) => {
      map.delete(key);
    },
  };
}

/**
 * A store backed by `localStorage`, falling back to memory on any failure.
 *
 * @param {Storage} [backing] injected for tests; defaults to `globalThis.localStorage`
 * @param {(msg:string, err:unknown) => void} [warn]
 */
export function createLocalStore(backing = undefined, warn = defaultWarn) {
  const ls = backing !== undefined ? backing : safeLocalStorage();
  if (!ls) {
    warn('localStorage is unavailable; records will not persist between sessions.', null);
    return createMemoryStore();
  }

  // Prove it actually works before trusting it: Safari private mode throws on write.
  try {
    const probe = `${NAMESPACE}__probe`;
    ls.setItem(probe, '1');
    ls.removeItem(probe);
  } catch (err) {
    warn('localStorage rejected a write; falling back to memory-only records.', err);
    return createMemoryStore();
  }

  const fallback = createMemoryStore();
  let degraded = false;

  return {
    kind: 'local',
    get isDegraded() {
      return degraded;
    },
    get(key) {
      if (degraded) return fallback.get(key);
      try {
        const raw = ls.getItem(NAMESPACE + key);
        if (raw === null) return null;
        return JSON.parse(raw);
      } catch (err) {
        // Corrupt or unparseable: treat as absent rather than crashing (FR-PER-04).
        warn(`Discarding unreadable stored value for "${key}".`, err);
        try {
          ls.removeItem(NAMESPACE + key);
        } catch {
          /* nothing more we can do */
        }
        return null;
      }
    },
    set(key, value) {
      if (degraded) return fallback.set(key, value);
      try {
        ls.setItem(NAMESPACE + key, JSON.stringify(value));
      } catch (err) {
        warn(`Could not persist "${key}"; continuing in memory only.`, err);
        degraded = true;
        fallback.set(key, value);
      }
    },
    remove(key) {
      fallback.remove(key);
      if (degraded) return;
      try {
        ls.removeItem(NAMESPACE + key);
      } catch (err) {
        warn(`Could not remove "${key}".`, err);
      }
    },
  };
}

function safeLocalStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    // Accessing localStorage itself throws when site data is blocked.
    return null;
  }
}

function defaultWarn(msg, err) {
  if (err) console.warn(`[rallygame] ${msg}`, err);
  else console.warn(`[rallygame] ${msg}`);
}
