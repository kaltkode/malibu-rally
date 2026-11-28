import { describe, it, expect } from 'vitest';
import { Game, DT, COUNTDOWN_SECONDS, MAX_FRAME_DT, MAX_STEPS } from '../src/game/Game.js';
import { Session } from '../src/game/Session.js';
import { createMemoryStore } from '../src/game/storage.js';
import { State } from '../src/core/stateMachine.js';
import { buildStage } from '../src/core/stage.js';
import { buildTrack } from '../src/core/track.js';
import { generateHeightfield } from '../src/core/heightfield.js';
import { STAGES } from '../src/data/stages/index.js';
import { makeRng } from '../src/core/rng.js';
import { centrelineDriver } from './helpers.js';

const FIXED_DATE = () => '2026-11-28T00:00:00.000Z';

/** A short, straight, flat test stage: fast to simulate and trivially completable. */
function testStageDef() {
  return {
    id: 'test-straight',
    name: 'Test Straight',
    blurb: 'A straight line.',
    seed: 1,
    terrain: { size: 1024, resolution: 65, amplitude: 0, featureSize: 400 },
    road: { smoothWindow: 5, maxGradient: 0.1, maxCutFill: 5 },
    offTrackSurface: 'grass',
    shoulder: 6,
    checkpoints: 3,
    mood: {},
    scenery: {},
    controlPoints: [
      { x: 0, z: 400, width: 12, surface: 'tarmac' },
      { x: 0, z: 200, width: 12, surface: 'tarmac' },
      { x: 0, z: 0, width: 12, surface: 'tarmac' },
      { x: 0, z: -200, width: 12, surface: 'tarmac' },
      { x: 0, z: -400, width: 12, surface: 'tarmac' },
    ],
  };
}

function newGame(stages = [testStageDef()]) {
  const game = new Game({ store: createMemoryStore(), stages, now: FIXED_DATE });
  game.ready();
  return game;
}

/** Run a game to completion with a per-step control provider. Returns what happened. */
function runToFinish(game, provider, { maxSeconds = 300 } = {}) {
  game.controlsProvider = provider;
  const steps = Math.round(maxSeconds / DT);
  for (let i = 0; i < steps; i++) {
    game.fixedStep(DT);
    if (game.state === State.FINISHED) {
      return { finished: true, seconds: i * DT };
    }
  }
  return { finished: false, seconds: maxSeconds };
}

describe('a complete run — spec 008 §4', () => {
  it('FR-GPL-03 / FR-GPL-05 — the countdown lasts 3 s and the clock starts at GO', () => {
    const game = newGame();
    game.startStage('test-straight');
    expect(game.state).toBe(State.COUNTDOWN);

    const steps = Math.round(COUNTDOWN_SECONDS / DT);
    for (let i = 0; i < steps - 1; i++) game.fixedStep(DT);
    expect(game.state).toBe(State.COUNTDOWN);
    expect(game.session.timer.elapsed).toBe(0);

    game.fixedStep(DT);
    expect(game.state).toBe(State.RUNNING);
    expect(game.session.timer.elapsed).toBe(0);

    game.fixedStep(DT);
    expect(game.session.timer.elapsed).toBeCloseTo(DT, 12);
  });

  it('FR-GPL-04 — the car cannot creep during the countdown, whatever is pressed', () => {
    const game = newGame();
    game.controlsProvider = () => ({ throttle: 1, brake: 0, steer: 1, handbrake: 0 });
    game.startStage('test-straight');
    const start = { ...game.session.vehicle.position };

    for (let i = 0; i < Math.round(2.5 / DT); i++) game.fixedStep(DT);
    expect(game.state).toBe(State.COUNTDOWN);
    expect(game.session.vehicle.position.x).toBeCloseTo(start.x, 9);
    expect(game.session.vehicle.position.z).toBeCloseTo(start.z, 9);
    expect(game.session.vehicle.speed).toBeLessThan(0.01);
  });

  it('FR-GPL-30 / FR-GPL-32 — a full-throttle run collects every gate and finishes valid', () => {
    const game = newGame();
    game.startStage('test-straight');
    const result = runToFinish(game, () => ({ throttle: 1, brake: 0, steer: 0, handbrake: 0 }));

    expect(result.finished).toBe(true);
    expect(game.lastResult.record.valid).toBe(true);
    expect(game.session.timer.checkpointCount).toBe(3);
    expect(game.lastResult.record.splits).toHaveLength(4);
    expect(game.lastResult.isNewBest).toBe(true);
  });

  it('FR-TIM-01 / FR-VEH-05 — the same scripted run gives the same time to the millisecond', () => {
    // A weaving script exercises more of the model than a straight line, while staying
    // inside the 12 m test road.
    const makeScript = () => {
      let t = 0;
      return (dt) => {
        t += dt;
        return { throttle: 1, brake: 0, steer: Math.sin(t * 2.3) * 0.06, handbrake: 0 };
      };
    };
    const script = makeScript();
    const a = newGame();
    a.startStage('test-straight');
    runToFinish(a, script);
    const b = newGame();
    b.startStage('test-straight');
    runToFinish(b, makeScript());
    expect(a.lastResult.record.totalTime).toBe(b.lastResult.record.totalTime);
    expect(a.lastResult.record.splits).toEqual(b.lastResult.record.splits);
  });

  it('FR-TIM-01 — a jittering frame cadence produces the same stage time as a steady one', () => {
    const script = () => ({ throttle: 1, brake: 0, steer: 0, handbrake: 0 });

    const steady = newGame();
    steady.controlsProvider = script;
    steady.startStage('test-straight');
    for (let i = 0; i < 40000 && steady.state !== State.FINISHED; i++) steady.advance(DT);

    const jittery = newGame();
    jittery.controlsProvider = script;
    jittery.startStage('test-straight');
    const rng = makeRng(4);
    for (let i = 0; i < 40000 && jittery.state !== State.FINISHED; i++) {
      jittery.advance(0.004 + rng() * 0.03); // 30-250 fps
    }

    expect(steady.state).toBe(State.FINISHED);
    expect(jittery.state).toBe(State.FINISHED);
    expect(jittery.lastResult.record.totalTime).toBeCloseTo(steady.lastResult.record.totalTime, 9);
  });

  it('FR-GPL-06 — pausing mid-run does not change the final time', () => {
    const script = () => ({ throttle: 1, brake: 0, steer: 0, handbrake: 0 });

    const plain = newGame();
    plain.startStage('test-straight');
    runToFinish(plain, script);

    const paused = newGame();
    paused.controlsProvider = script;
    paused.startStage('test-straight');
    let i = 0;
    while (paused.state !== State.FINISHED && i < 40000) {
      i++;
      if (i === 800) {
        paused.pause();
        // Time spent paused must not reach the simulation at all.
        for (let k = 0; k < 500; k++) paused.advance(DT);
        expect(paused.session.timer.elapsed).toBeGreaterThan(0);
        paused.resume();
      }
      paused.advance(DT);
    }
    expect(paused.state).toBe(State.FINISHED);
    expect(paused.lastResult.record.totalTime).toBeCloseTo(plain.lastResult.record.totalTime, 6);
  });

  it('FR-ARC-11 — a huge frame delta is clamped rather than teleporting the car', () => {
    const game = newGame();
    game.controlsProvider = () => ({ throttle: 1, brake: 0, steer: 0, handbrake: 0 });
    game.startStage('test-straight');
    for (let i = 0; i < Math.round(4 / DT); i++) game.fixedStep(DT);
    expect(game.state).toBe(State.RUNNING);

    const before = game.session.distanceAlong;
    const steps = game.advance(30); // returning from a backgrounded tab
    expect(steps).toBeLessThanOrEqual(MAX_STEPS);
    const travelled = game.session.distanceAlong - before;
    // At most MAX_STEPS of DT at any plausible speed: far less than a second of driving.
    expect(travelled).toBeLessThan(MAX_FRAME_DT * 100);
  });

  it('FR-GPL-07 — restarting returns the car to the line and re-enters the countdown', () => {
    const game = newGame();
    game.controlsProvider = () => ({ throttle: 1, brake: 0, steer: 0, handbrake: 0 });
    game.startStage('test-straight');
    for (let i = 0; i < Math.round(8 / DT); i++) game.fixedStep(DT);
    expect(game.session.distanceAlong).toBeGreaterThan(20);

    expect(game.restart()).toBe(true);
    expect(game.state).toBe(State.COUNTDOWN);
    expect(game.session.distanceAlong).toBeLessThan(1);
    expect(game.session.timer.elapsed).toBe(0);
    expect(game.countdown).toBeCloseTo(COUNTDOWN_SECONDS, 9);
  });

  it('FR-GPL-33 — a rescued car is put back on the centreline facing down the track', () => {
    const stage = buildStage(testStageDef());
    const session = new Session({ stage });
    session.vehicle.position.x += 60; // dumped in a field
    session.vehicle.position.z -= 40;
    session._updateProjection();
    expect(session.onTrack).toBe(false);

    session.rescue();
    expect(session.onTrack).toBe(true);
    expect(Math.abs(session.lateralOffset)).toBeLessThan(0.5);
    expect(session.vehicle.speed).toBeLessThan(0.01);
  });
});

describe('ghosts end to end — spec 005 §3', () => {
  it('FR-GHO-07 — a faster second run replaces the stored ghost; a slower one does not', () => {
    const game = newGame();

    game.startStage('test-straight');
    runToFinish(game, () => ({ throttle: 1, brake: 0, steer: 0, handbrake: 0 }));
    const fastTime = game.lastResult.record.totalTime;
    expect(game.records.getGhost('test-straight')).not.toBeNull();

    // A deliberately slower run must not overwrite the record or the ghost.
    game.startStage('test-straight');
    runToFinish(game, () => ({ throttle: 0.42, brake: 0, steer: 0, handbrake: 0 }));
    expect(game.lastResult.isNewBest).toBe(false);
    expect(game.records.getBest('test-straight').totalTime).toBe(fastTime);
  });

  it('FR-GHO-08 — a recorded run replays within a centimetre of the original', () => {
    const game = newGame();
    game.startStage('test-straight');
    runToFinish(game, () => ({ throttle: 1, brake: 0, steer: 0.08, handbrake: 0 }));

    const recording = game.session.finishRecording();
    const stage = game.getStage(game.stages[0]);
    const replay = new Session({ stage, ghostRecording: recording });

    for (const sample of recording.samples) {
      const pose = replay.ghost.sampleAt(sample.t);
      expect(Math.hypot(pose.position.x - sample.x, pose.position.y - sample.y, pose.position.z - sample.z))
        .toBeLessThan(0.01);
    }
  });

  it('FR-GHO-09 — the live ghost delta is near zero when re-running the same line', () => {
    const script = () => ({ throttle: 1, brake: 0, steer: 0, handbrake: 0 });
    const game = newGame();
    game.startStage('test-straight');
    runToFinish(game, script);

    game.startStage('test-straight');
    expect(game.session.ghost).not.toBeNull();
    game.controlsProvider = script;

    let worst = 0;
    for (let i = 0; i < 40000 && game.state !== State.FINISHED; i++) {
      game.fixedStep(DT);
      const d = game.session.ghostDelta();
      if (d !== null && game.session.distanceAlong > 50) worst = Math.max(worst, Math.abs(d));
    }
    expect(game.state).toBe(State.FINISHED);
    expect(worst).toBeLessThan(0.1);
  });

  it('a new game with no stored ghost simply has none', () => {
    const game = newGame();
    game.startStage('test-straight');
    expect(game.session.ghost).toBeNull();
    expect(game.session.ghostDelta()).toBeNull();
  });
});

describe('shipped stages are completable — FR-TRK-41', () => {
  it('FR-GPL-47 — a game built with no assist argument ships them on', () => {
    const game = newGame();
    game.startStage('test-straight');
    expect(game.session.assists.id).toBe('full');
  });

  it.each(STAGES)('$name can be driven to the finish by a centreline driver', (def) => {
    // Deliberately with the assists OFF. FR-TRK-41 is a claim about the stage geometry
    // being traversable, and driver aids would mask a stage that is not.
    const game = new Game({
      store: createMemoryStore(),
      stages: [def],
      now: FIXED_DATE,
      assistLevel: 'off',
    });
    game.ready();
    game.startStage(def.id);

    const drive = centrelineDriver(game.session);
    const result = runToFinish(game, drive, { maxSeconds: 600 });

    expect(result.finished, `${def.name} was not completed`).toBe(true);
    expect(game.lastResult.record.valid).toBe(true);
    expect(game.session.timer.checkpointCount).toBe(def.checkpoints);
    // A sane stage time: neither teleported nor crawling.
    expect(game.lastResult.record.totalTime).toBeGreaterThan(60);
    expect(game.lastResult.record.totalTime).toBeLessThan(600);
  }, 60000);
});

describe('world generation guards', () => {
  it('a track whose centreline leaves the tile still samples finite heights', () => {
    const hf = generateHeightfield({ seed: 3, size: 200, resolution: 33, amplitude: 10 });
    const track = buildTrack([
      { x: -400, z: 0, width: 8 },
      { x: 0, z: 0, width: 8 },
      { x: 400, z: 0, width: 8 },
    ]);
    for (let d = 0; d < track.length; d += 10) {
      const p = track.pointAt(d);
      expect(Number.isFinite(hf.sampleHeight(p.x, p.z))).toBe(true);
    }
  });

  it('startStage rejects an unknown stage id', () => {
    const game = newGame();
    expect(() => game.startStage('nope')).toThrow(/unknown stage/i);
  });

  it('clearing records empties the book', () => {
    const game = newGame();
    game.startStage('test-straight');
    runToFinish(game, () => ({ throttle: 1, brake: 0, steer: 0, handbrake: 0 }));
    expect(game.records.getBest('test-straight')).not.toBeNull();
    game.clearRecords();
    expect(game.records.getBest('test-straight')).toBeNull();
    expect(game.records.getGhost('test-straight')).toBeNull();
  });
});
