import { describe, it, expect } from 'vitest';
import { StageTimer, formatTime, formatDelta, splitDeltas } from '../src/core/timing.js';
import { State, StateMachine, canTransition, TRANSITIONS } from '../src/core/stateMachine.js';
import { createControlState, createRawInput, updateControls, releaseAll } from '../src/core/controls.js';
import { CAR_SPEC } from '../src/data/carSpec.js';
import { DT } from './helpers.js';

const STEERING = CAR_SPEC.steering;

describe('time formatting — FR-TIM-04, FR-TIM-05', () => {
  it('formats as M:SS.mmm', () => {
    expect(formatTime(0)).toBe('0:00.000');
    expect(formatTime(9.5)).toBe('0:09.500');
    expect(formatTime(62.117)).toBe('1:02.117');
    expect(formatTime(600)).toBe('10:00.000');
  });

  it('truncates rather than rounding, so a shown time is never better than the real one', () => {
    expect(formatTime(1.9999)).toBe('0:01.999');
    expect(formatTime(59.9999)).toBe('0:59.999');
  });

  it('renders an absent time rather than NaN', () => {
    expect(formatTime(NaN)).toBe('--:--.---');
    expect(formatTime(-1)).toBe('--:--.---');
  });

  it('signs deltas', () => {
    expect(formatDelta(0.84)).toBe('+0.840');
    expect(formatDelta(-0.84)).toBe('-0.840');
    expect(formatDelta(0)).toBe('+0.000');
  });

  it('FR-TIM-12 — split deltas are signed against a reference', () => {
    expect(splitDeltas([10, 20], [12, 19])).toEqual([-2, 1]);
    expect(splitDeltas([10], null)).toEqual([null]);
  });
});

describe('StageTimer — spec 005 §1–§2', () => {
  const gates = [
    { index: 0, distance: 100 },
    { index: 1, distance: 200 },
    { index: 2, distance: 300 },
  ];
  const make = () => new StageTimer({ gates, trackLength: 400 });

  /**
   * Drive the timer from one arc position to another in believable increments.
   * Feeding it 100 m jumps would trip the projection-jump guard, which is exactly what
   * that guard is for.
   */
  function drive(timer, from, to, step = 2, dt = 0.02) {
    const dir = Math.sign(to - from);
    const crossed = [];
    let finished = false;
    for (let d = from; dir > 0 ? d < to : d > to; d += dir * step) {
      const r = timer.update(dt, Math.min(Math.max(d + dir * step, Math.min(from, to)), Math.max(from, to)));
      crossed.push(...r.crossed);
      finished = finished || r.finished;
    }
    return { crossed, finished };
  }

  it('FR-TIM-02 — starts at zero and advances by dt', () => {
    const t = make();
    expect(t.elapsed).toBe(0);
    t.start(0);
    expect(t.elapsed).toBe(0);
    t.update(DT, 1);
    expect(t.elapsed).toBeCloseTo(DT, 12);
  });

  it('FR-TIM-03 — does not advance before it is started or after it finishes', () => {
    const t = make();
    t.update(DT, 10);
    expect(t.elapsed).toBe(0);

    t.start(0);
    drive(t, 0, 420);
    expect(t.finished).toBe(true);
    const atFinish = t.elapsed;
    t.update(1, 500);
    expect(t.elapsed).toBe(atFinish);
  });

  it('FR-TIM-10 / FR-TIM-11 — records a split per gate, monotonically increasing', () => {
    const t = make();
    t.start(0);
    drive(t, 0, 420);
    expect(t.splits).toHaveLength(4); // three checkpoints plus the finish
    for (let i = 1; i < t.splits.length; i++) {
      expect(t.splits[i].time).toBeGreaterThan(t.splits[i - 1].time);
    }
    expect(t.finished).toBe(true);
  });

  it('FR-TRK-33 — a gate fires once, on a forward crossing only', () => {
    const t = make();
    t.start(0);
    let fired = 0;
    fired += drive(t, 0, 110).crossed.length;
    fired += drive(t, 110, 90).crossed.length;
    fired += drive(t, 90, 130).crossed.length;
    expect(fired).toBe(1);
  });

  it('FR-TRK-35 — reversing back over a gate does not un-collect it', () => {
    const t = make();
    t.start(0);
    drive(t, 0, 110);
    expect(t.checkpointCount).toBe(1);
    drive(t, 110, 50);
    expect(t.checkpointCount).toBe(1);
  });

  it('FR-TRK-34 — gates are not skipped at 250 km/h step sizes', () => {
    const t = make();
    t.start(0);
    const speed = 250 / 3.6;
    let d = 0;
    while (d < 420) {
      d += speed * DT;
      t.update(DT, d);
    }
    expect(t.checkpointCount).toBe(3);
    expect(t.finished).toBe(true);
  });

  it('FR-GPL-31 — crossing the line with a checkpoint missing does not finish the run', () => {
    const t = make();
    t.start(0);
    drive(t, 0, 310); // collects gates 0, 1 and 2
    // Simulate having missed the last gate (e.g. a long off-road excursion past it).
    t.collected.delete(2);
    t.splits = t.splits.filter((x) => x.index !== 2);

    const res = drive(t, 310, 420);
    expect(res.finished).toBe(false);
    expect(t.finished).toBe(false);
    expect(t.missedCheckpoint).toBe(true);
  });

  it('a projection jump cannot hand out free gates (review fix)', () => {
    const t = make();
    t.start(0);
    // A 350 m leap in one step is the projection snapping to another leg, not driving.
    const res = t.update(DT, 350);
    expect(res.crossed).toHaveLength(0);
    expect(t.checkpointCount).toBe(0);
    // …and the run cannot be finished off the back of it either.
    expect(t.update(DT, 401).finished).toBe(false);
  });

  it('result() is null until the run finishes, then reports the time and splits', () => {
    const t = make();
    t.start(0);
    expect(t.result()).toBeNull();
    drive(t, 0, 420);
    const r = t.result();
    expect(r.valid).toBe(true);
    expect(r.splits).toHaveLength(4);
    expect(r.totalTime).toBeCloseTo(t.elapsed, 12);
  });
});

describe('state machine — spec 002 §1', () => {
  it('FR-GPL-01 — exactly the six specified states exist', () => {
    expect(Object.keys(TRANSITIONS).sort()).toEqual(
      ['BOOT', 'COUNTDOWN', 'FINISHED', 'MENU', 'PAUSED', 'RUNNING'].sort(),
    );
  });

  it('FR-GPL-02 — every legal transition is accepted', () => {
    const legal = [
      [State.BOOT, State.MENU],
      [State.MENU, State.COUNTDOWN],
      [State.COUNTDOWN, State.RUNNING],
      [State.COUNTDOWN, State.MENU],
      [State.RUNNING, State.PAUSED],
      [State.RUNNING, State.FINISHED],
      [State.RUNNING, State.COUNTDOWN],
      [State.PAUSED, State.RUNNING],
      [State.PAUSED, State.COUNTDOWN],
      [State.FINISHED, State.COUNTDOWN],
      [State.FINISHED, State.MENU],
    ];
    for (const [from, to] of legal) {
      expect(canTransition(from, to), `${from} -> ${to}`).toBe(true);
      const m = new StateMachine(from);
      expect(m.transition(to)).toBe(true);
      expect(m.state).toBe(to);
    }
  });

  it('FR-GPL-02 — illegal transitions are rejected and leave the state unchanged', () => {
    const illegal = [
      [State.BOOT, State.RUNNING],
      [State.BOOT, State.COUNTDOWN],
      [State.MENU, State.RUNNING],
      [State.MENU, State.FINISHED],
      [State.MENU, State.PAUSED],
      [State.COUNTDOWN, State.FINISHED],
      [State.COUNTDOWN, State.PAUSED],
      [State.RUNNING, State.BOOT],
      [State.FINISHED, State.RUNNING],
      [State.FINISHED, State.PAUSED],
      [State.PAUSED, State.FINISHED],
    ];
    for (const [from, to] of illegal) {
      expect(canTransition(from, to), `${from} -> ${to}`).toBe(false);
      const m = new StateMachine(from);
      expect(m.transition(to)).toBe(false);
      expect(m.state).toBe(from);
    }
  });

  it('notifies on change, and only on a real change', () => {
    const seen = [];
    const m = new StateMachine(State.BOOT, (from, to) => seen.push(`${from}>${to}`));
    m.transition(State.MENU);
    m.transition(State.RUNNING); // illegal
    expect(seen).toEqual(['BOOT>MENU']);
  });

  it('rejects an unknown initial state', () => {
    expect(() => new StateMachine('NOPE')).toThrow();
  });
});

describe('controls — spec 002 §2', () => {
  it('FR-GPL-23 — produces a normalised control state', () => {
    const state = createControlState();
    const raw = createRawInput();
    raw.accelerate = true;
    raw.handbrake = true;
    updateControls(state, raw, DT, STEERING);
    expect(state.throttle).toBe(1);
    expect(state.handbrake).toBe(1);
    expect(state.brake).toBe(0);
    expect(state.steer).toBeGreaterThanOrEqual(-1);
    expect(state.steer).toBeLessThanOrEqual(1);
  });

  it('FR-GPL-20 — steering reaches full lock in the specified ramp-in time', () => {
    const state = createControlState();
    const raw = createRawInput();
    raw.right = true;
    let t = 0;
    while (state.steer < 1 && t < 2) {
      updateControls(state, raw, DT, STEERING);
      t += DT;
    }
    expect(state.steer).toBe(1);
    expect(t).toBeGreaterThan(STEERING.rampInTime - 2 * DT);
    expect(t).toBeLessThan(STEERING.rampInTime + 2 * DT);
  });

  it('FR-GPL-20 — releasing returns to centre in the ramp-out time', () => {
    const state = createControlState();
    const raw = createRawInput();
    raw.right = true;
    for (let t = 0; t < 1; t += DT) updateControls(state, raw, DT, STEERING);
    raw.right = false;
    let t = 0;
    while (state.steer > 0 && t < 2) {
      updateControls(state, raw, DT, STEERING);
      t += DT;
    }
    expect(state.steer).toBe(0);
    expect(t).toBeLessThan(STEERING.rampOutTime + 2 * DT);
  });

  it('FR-GPL-20 — a tap gives a small angle, not full lock', () => {
    const state = createControlState();
    const raw = createRawInput();
    raw.right = true;
    updateControls(state, raw, 0.05, STEERING);
    expect(state.steer).toBeGreaterThan(0);
    expect(state.steer).toBeLessThan(0.2);
  });

  it('pressing both directions at once cancels out', () => {
    const state = createControlState();
    const raw = createRawInput();
    raw.left = true;
    raw.right = true;
    for (let i = 0; i < 100; i++) updateControls(state, raw, DT, STEERING);
    expect(state.steer).toBe(0);
  });

  it('reversing direction unwinds at the faster release rate', () => {
    const state = createControlState();
    const raw = createRawInput();
    raw.right = true;
    for (let t = 0; t < 1; t += DT) updateControls(state, raw, DT, STEERING);
    expect(state.steer).toBe(1);
    raw.right = false;
    raw.left = true;
    updateControls(state, raw, 0.1, STEERING);
    // 0.1 s at the release rate (0.2 s full travel) is 0.5 of range.
    expect(state.steer).toBeCloseTo(0.5, 6);
  });

  it('FR-GPL-24 — releaseAll zeroes everything', () => {
    const state = { throttle: 1, brake: 1, steer: -1, handbrake: 1 };
    releaseAll(state);
    expect(state).toEqual({ throttle: 0, brake: 0, steer: 0, handbrake: 0 });
  });
});
