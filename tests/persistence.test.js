import { describe, it, expect, vi } from 'vitest';
import {
  GhostRecorder,
  GhostPlayer,
  encodeGhost,
  decodeGhost,
  serialiseGhost,
  deserialiseGhost,
  GHOST_SAMPLE_RATE,
  FLOATS_PER_SAMPLE,
} from '../src/core/ghost.js';
import { RecordBook, makeRecord, isNewBest, sanitiseRecord, RECORD_SCHEMA_VERSION } from '../src/core/records.js';
import { createMemoryStore, createLocalStore } from '../src/game/storage.js';
import { quat } from '../src/core/math.js';
import { DT } from './helpers.js';

/* ------------------------------------------------------------------ ghost */

function syntheticRun(seconds = 5) {
  const rec = new GhostRecorder();
  const q = quat.create();
  const steps = Math.round(seconds / DT);
  for (let i = 0; i <= steps; i++) {
    const t = i * DT;
    quat.setAxisAngle(q, { x: 0, y: 1, z: 0 }, t * 0.3);
    rec.capture(t, { x: t * 10, y: 1 + Math.sin(t), z: -t * 4 }, q);
  }
  return rec.finish(steps * DT);
}

describe('ghost recording — spec 005 §3', () => {
  it('FR-GHO-01 / FR-GHO-03 — samples at 30 Hz of simulated time', () => {
    const run = syntheticRun(5);
    // 5 seconds at 30 Hz is 150 intervals, so 151 samples including t = 0.
    expect(run.samples.length).toBe(5 * GHOST_SAMPLE_RATE + 1);
    for (let i = 1; i < run.samples.length; i++) {
      const gap = run.samples[i].t - run.samples[i - 1].t;
      expect(gap).toBeGreaterThan(1 / GHOST_SAMPLE_RATE - DT - 1e-9);
      expect(gap).toBeLessThan(1 / GHOST_SAMPLE_RATE + DT + 1e-9);
    }
  });

  it('is frame-rate independent: a coarser step gives the same sample times', () => {
    const coarse = new GhostRecorder();
    const q = quat.create();
    for (let t = 0; t <= 2 + 1e-9; t += 1 / 60) coarse.capture(t, { x: 0, y: 0, z: 0 }, q);
    const fine = new GhostRecorder();
    for (let i = 0; i <= Math.round(2 / DT); i++) fine.capture(i * DT, { x: 0, y: 0, z: 0 }, q);
    expect(coarse.samples.length).toBe(fine.samples.length);
  });

  it('records nothing into a finished recording when no samples were taken', () => {
    expect(new GhostRecorder().finish(0)).toBeNull();
  });

  it('FR-GHO-08 — replaying at a sample timestamp reproduces it exactly', () => {
    const run = syntheticRun(4);
    const player = new GhostPlayer(run);
    for (const s of run.samples) {
      player.sampleAt(s.t);
      expect(player.position.x).toBeCloseTo(s.x, 9);
      expect(player.position.y).toBeCloseTo(s.y, 9);
      expect(player.position.z).toBeCloseTo(s.z, 9);
    }
  });

  it('FR-GHO-04 — midpoints interpolate position linearly and keep the quaternion unit', () => {
    const run = syntheticRun(3);
    const player = new GhostPlayer(run);
    const a = run.samples[10];
    const b = run.samples[11];
    player.sampleAt((a.t + b.t) / 2);
    expect(player.position.x).toBeCloseTo((a.x + b.x) / 2, 6);
    expect(player.position.z).toBeCloseTo((a.z + b.z) / 2, 6);
    const { x, y, z, w } = player.orientation;
    expect(Math.hypot(x, y, z, w)).toBeCloseTo(1, 9);
  });

  it('FR-GHO-05 — clamps before the start and reports finished after the end', () => {
    const run = syntheticRun(2);
    const player = new GhostPlayer(run);

    player.sampleAt(-5);
    expect(player.finished).toBe(false);
    expect(player.position.x).toBeCloseTo(run.samples[0].x, 9);

    player.sampleAt(1e6);
    expect(player.finished).toBe(true);
    const last = run.samples[run.samples.length - 1];
    expect(player.position.x).toBeCloseTo(last.x, 9);
  });

  it('seeking backwards and forwards gives the same answer (cursor is not sticky)', () => {
    const run = syntheticRun(4);
    const player = new GhostPlayer(run);
    player.sampleAt(3.5);
    const forward = { ...player.position };
    player.sampleAt(0.5);
    player.sampleAt(3.5);
    expect(player.position).toEqual(forward);
  });

  it('refuses an empty recording rather than silently drawing nothing', () => {
    expect(() => new GhostPlayer(null)).toThrow();
    expect(() => new GhostPlayer({ samples: [] })).toThrow();
  });

  it('FR-GHO-21 — encode then decode round-trips within Float32 precision', () => {
    const run = syntheticRun(3);
    const back = decodeGhost(encodeGhost(run), run.duration);
    expect(back.samples.length).toBe(run.samples.length);
    for (let i = 0; i < run.samples.length; i++) {
      for (const key of ['t', 'x', 'y', 'z', 'qx', 'qy', 'qz', 'qw']) {
        expect(back.samples[i][key]).toBeCloseTo(run.samples[i][key], 5);
      }
    }
  });

  it('FR-GHO-20 — base64 serialisation round-trips', () => {
    const run = syntheticRun(2);
    const stored = serialiseGhost(run);
    expect(typeof stored.data).toBe('string');
    const back = deserialiseGhost(stored);
    expect(back.samples.length).toBe(run.samples.length);
    expect(back.samples[5].x).toBeCloseTo(run.samples[5].x, 5);
  });

  it('deserialising rubbish returns null rather than throwing', () => {
    expect(deserialiseGhost(null)).toBeNull();
    expect(deserialiseGhost({})).toBeNull();
    expect(deserialiseGhost({ data: 42 })).toBeNull();
  });

  it('FR-GHO-22 — a four-minute recording serialises to under 320 KB', () => {
    const run = syntheticRun(240);
    const stored = serialiseGhost(run);
    const bytes = stored.data.length; // base64 is one byte per character
    expect(run.samples.length).toBe(240 * GHOST_SAMPLE_RATE + 1);
    expect(bytes).toBeLessThan(320 * 1024);
    expect(encodeGhost(run).length).toBe(run.samples.length * FLOATS_PER_SAMPLE);
  });
});

/* ------------------------------------------------------------------ records */

describe('records — spec 005 §4', () => {
  const base = { stageId: 's1', splits: [10, 20], valid: true, gameVersion: '0.1.0', date: '2026-01-01' };

  it('FR-GHO-07 — a faster valid run replaces the best, a slower one does not', () => {
    const slow = makeRecord({ ...base, totalTime: 100 });
    const fast = makeRecord({ ...base, totalTime: 90 });
    expect(isNewBest(fast, slow)).toBe(true);
    expect(isNewBest(slow, fast)).toBe(false);
    expect(isNewBest(slow, null)).toBe(true);
  });

  it('FR-TIM-14 — an invalid run is never a best, however fast', () => {
    const invalid = makeRecord({ ...base, totalTime: 1, valid: false });
    expect(isNewBest(invalid, null)).toBe(false);
    expect(isNewBest(invalid, makeRecord({ ...base, totalTime: 999 }))).toBe(false);
  });

  it('rejects a nonsensical time', () => {
    expect(isNewBest(makeRecord({ ...base, totalTime: NaN }), null)).toBe(false);
    expect(isNewBest(makeRecord({ ...base, totalTime: 0 }), null)).toBe(false);
  });

  it('FR-PER-02 — a record from a different schema version is discarded', () => {
    const good = makeRecord({ ...base, totalTime: 50 });
    expect(sanitiseRecord(good)).not.toBeNull();
    expect(sanitiseRecord({ ...good, version: RECORD_SCHEMA_VERSION + 1 })).toBeNull();
  });

  it('FR-PER-04 — malformed records read as absent', () => {
    expect(sanitiseRecord(null)).toBeNull();
    expect(sanitiseRecord('nope')).toBeNull();
    expect(sanitiseRecord({ version: RECORD_SCHEMA_VERSION })).toBeNull();
    expect(sanitiseRecord({ version: RECORD_SCHEMA_VERSION, stageId: 's', totalTime: 5, splits: [NaN] })).toBeNull();
  });

  it('stores the best run and its ghost, and keeps the faster of two', () => {
    const book = new RecordBook(createMemoryStore());
    const ghostA = { duration: 100, data: 'AAA' };
    const ghostB = { duration: 90, data: 'BBB' };

    expect(book.submit(makeRecord({ ...base, totalTime: 100 }), ghostA).accepted).toBe(true);
    expect(book.getBest('s1').totalTime).toBe(100);
    expect(book.getGhost('s1').data).toBe('AAA');

    expect(book.submit(makeRecord({ ...base, totalTime: 110 }), { duration: 110, data: 'CCC' }).accepted).toBe(false);
    expect(book.getGhost('s1').data).toBe('AAA');

    const result = book.submit(makeRecord({ ...base, totalTime: 90 }), ghostB);
    expect(result.accepted).toBe(true);
    expect(result.previous.totalTime).toBe(100);
    expect(book.getGhost('s1').data).toBe('BBB');
  });

  it('FR-PER-06 — clearing removes both records and ghosts', () => {
    const book = new RecordBook(createMemoryStore());
    book.submit(makeRecord({ ...base, totalTime: 50 }), { duration: 50, data: 'X' });
    book.clear(['s1']);
    expect(book.getBest('s1')).toBeNull();
    expect(book.getGhost('s1')).toBeNull();
  });

  it('FR-PER-05 — a record carries stage, time, splits, date and game version', () => {
    const r = makeRecord({ ...base, totalTime: 42 });
    expect(r).toMatchObject({
      stageId: 's1',
      totalTime: 42,
      splits: [10, 20],
      valid: true,
      gameVersion: '0.1.0',
      date: '2026-01-01',
      version: RECORD_SCHEMA_VERSION,
    });
  });
});

/* ------------------------------------------------------------------ storage */

describe('storage adapter — FR-PER-03', () => {
  function fakeStorage(overrides = {}) {
    const map = new Map();
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
      ...overrides,
    };
  }

  it('round-trips values through a working localStorage', () => {
    const store = createLocalStore(fakeStorage(), () => {});
    expect(store.kind).toBe('local');
    store.set('a', { n: 1 });
    expect(store.get('a')).toEqual({ n: 1 });
    store.remove('a');
    expect(store.get('a')).toBeNull();
  });

  it('namespaces its keys so it cannot collide with other apps on the origin', () => {
    const backing = fakeStorage();
    const seen = [];
    backing.setItem = ((orig) => (k, v) => {
      seen.push(k);
      return orig(k, v);
    })(backing.setItem);
    const store = createLocalStore(backing, () => {});
    store.set('record.pine', { a: 1 });
    expect(seen.some((k) => k.startsWith('rallygame.v1.'))).toBe(true);
  });

  it('falls back to memory when localStorage is missing entirely', () => {
    const warn = vi.fn();
    const store = createLocalStore(null, warn);
    expect(store.kind).toBe('memory');
    store.set('a', 1);
    expect(store.get('a')).toBe(1);
    expect(warn).toHaveBeenCalled();
  });

  it('falls back to memory when the probe write throws (private browsing)', () => {
    const warn = vi.fn();
    const store = createLocalStore(
      fakeStorage({
        setItem: () => {
          throw new Error('QuotaExceededError');
        },
      }),
      warn,
    );
    expect(store.kind).toBe('memory');
    store.set('x', { ok: true });
    expect(store.get('x')).toEqual({ ok: true });
  });

  it('degrades to memory mid-session when a write starts failing', () => {
    const warn = vi.fn();
    let allow = true;
    const map = new Map();
    const backing = {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => {
        if (!allow) throw new Error('full');
        map.set(k, v);
      },
      removeItem: (k) => map.delete(k),
    };
    const store = createLocalStore(backing, warn);
    store.set('a', 1);
    allow = false;
    store.set('b', 2);
    expect(store.get('b')).toBe(2); // served from the in-memory fallback
    expect(warn).toHaveBeenCalled();
  });

  it('FR-PER-04 — corrupt JSON reads as absent and is cleaned up', () => {
    const warn = vi.fn();
    const backing = fakeStorage();
    backing.setItem('rallygame.v1.broken', '{not json');
    const store = createLocalStore(backing, warn);
    expect(store.get('broken')).toBeNull();
    expect(warn).toHaveBeenCalled();
  });

  it('the memory store hands out copies, not references', () => {
    const store = createMemoryStore();
    const obj = { nested: { n: 1 } };
    store.set('k', obj);
    obj.nested.n = 99;
    expect(store.get('k').nested.n).toBe(1);
  });
});
