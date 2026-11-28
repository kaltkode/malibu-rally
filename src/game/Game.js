/**
 * The game: state machine, fixed-step accumulator and record keeping.
 *
 * `Game` is headless. It never reads a clock — `advance(frameDt)` is called by whatever
 * drives it, which is `requestAnimationFrame` in the browser and a loop in the tests
 * (FR-ARC-13). Presentation subscribes through `events`.
 */

import { State, StateMachine } from '../core/stateMachine.js';
import { Session } from './Session.js';
import { buildStage } from '../core/stage.js';
import { RecordBook, makeRecord } from '../core/records.js';
import { serialiseGhost, deserialiseGhost } from '../core/ghost.js';
import { createControlState } from '../core/controls.js';
import { DEFAULT_ASSIST_LEVEL } from '../data/assists.js';

/** Fixed physics timestep and substep cap (FR-ARC-10). */
export const DT = 1 / 120;
export const MAX_STEPS = 5;
/** Frame deltas above this are discarded rather than simulated (FR-ARC-11). */
export const MAX_FRAME_DT = 0.25;
export const COUNTDOWN_SECONDS = 3.0;

export const GAME_VERSION = '0.1.0';

export class Game {
  /**
   * @param {object} opts
   * @param {object} opts.store      record store (see game/storage.js)
   * @param {Array<object>} opts.stages stage definitions
   * @param {string} [opts.assistLevel] driver-assist preset applied to every session
   * @param {() => string} [opts.now] ISO date provider, injected so records are testable
   * @param {(dt:number) => object} [opts.controlsProvider] called once per fixed step to
   *        produce the control state; defaults to whatever is on `game.controls`
   */
  constructor({ store, stages, now = () => new Date().toISOString(), controlsProvider = null, assistLevel = DEFAULT_ASSIST_LEVEL }) {
    this.store = store;
    this.stages = stages;
    this.now = now;
    this.assistLevel = assistLevel;
    this.records = new RecordBook(store, { gameVersion: GAME_VERSION });

    this.machine = new StateMachine(State.BOOT, (from, to) => this.emit('state', { from, to }));
    this.session = null;
    this.stageDef = null;
    this.controls = createControlState();
    this.controlsProvider = controlsProvider;
    this.countdown = COUNTDOWN_SECONDS;
    this.accumulator = 0;
    this.alpha = 0;
    this.lastResult = null;
    this.builtStages = new Map();

    this._listeners = new Map();
  }

  get state() {
    return this.machine.state;
  }

  /* --------------------------------------------------------------- events */

  on(event, fn) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(fn);
    return () => this._listeners.get(event).delete(fn);
  }

  emit(event, payload) {
    const set = this._listeners.get(event);
    if (!set) return;
    for (const fn of set) fn(payload);
  }

  /* --------------------------------------------------------------- lifecycle */

  /** Leave BOOT for the menu. */
  ready() {
    return this.machine.transition(State.MENU);
  }

  /** Build (and cache) the world for a stage definition. */
  getStage(def) {
    if (!this.builtStages.has(def.id)) this.builtStages.set(def.id, buildStage(def));
    return this.builtStages.get(def.id);
  }

  /**
   * Begin an attempt at a stage. Legal from MENU, and from RUNNING/PAUSED/FINISHED as a
   * restart (FR-GPL-07).
   */
  startStage(stageId) {
    const def = this.stages.find((s) => s.id === stageId);
    if (!def) throw new Error(`Unknown stage "${stageId}"`);
    if (!this.machine.transition(State.COUNTDOWN)) return false;

    this.stageDef = def;
    const stage = this.getStage(def);
    const storedGhost = this.records.getGhost(def.id);
    const ghostRecording = storedGhost ? deserialiseGhost(storedGhost) : null;

    this.session = new Session({ stage, ghostRecording, assistLevel: this.assistLevel });
    this.countdown = COUNTDOWN_SECONDS;
    this.accumulator = 0;
    this.lastResult = null;
    this.emit('stageStarted', { stageId: def.id, hasGhost: Boolean(ghostRecording) });
    return true;
  }

  /** Restart the current stage from the countdown. */
  restart() {
    if (!this.stageDef) return false;
    const target = this.stageDef.id;
    if (![State.RUNNING, State.PAUSED, State.FINISHED, State.COUNTDOWN].includes(this.state)) {
      return false;
    }
    if (this.state === State.COUNTDOWN) {
      this.session.reset();
      this.countdown = COUNTDOWN_SECONDS;
      return true;
    }
    return this.startStage(target);
  }

  pause() {
    return this.machine.transition(State.PAUSED);
  }

  resume() {
    return this.machine.transition(State.RUNNING);
  }

  toMenu() {
    const ok = this.machine.transition(State.MENU);
    if (ok) {
      this.session = null;
      this.stageDef = null;
    }
    return ok;
  }

  /* --------------------------------------------------------------- the loop */

  /**
   * Advance by one rendered frame's worth of time.
   *
   * Runs as many fixed steps as the accumulator allows, then leaves `alpha` holding the
   * leftover fraction so the renderer can interpolate (FR-ARC-12).
   *
   * @param {number} frameDt seconds since the previous frame
   * @returns {number} the number of physics steps taken
   */
  advance(frameDt) {
    if (!Number.isFinite(frameDt) || frameDt <= 0) return 0;
    // A backgrounded tab produces an enormous delta; simulating it would teleport the car.
    const clamped = Math.min(frameDt, MAX_FRAME_DT);

    if (this.state === State.PAUSED || this.state === State.MENU || this.state === State.BOOT) {
      this.accumulator = 0;
      this.alpha = 0;
      return 0;
    }

    this.accumulator += clamped;
    let steps = 0;
    while (this.accumulator >= DT && steps < MAX_STEPS) {
      this.fixedStep(DT);
      this.accumulator -= DT;
      steps++;
    }
    if (steps === MAX_STEPS) this.accumulator = 0; // shed the backlog rather than spiral
    this.alpha = this.accumulator / DT;
    return steps;
  }

  /** One fixed physics step, dispatched by state. */
  fixedStep(dt) {
    switch (this.state) {
      case State.COUNTDOWN: {
        // Inputs are read but discarded so the ramp state stays live; the car is held
        // still regardless (FR-GPL-04).
        if (this.controlsProvider) this.controlsProvider(dt);
        this.session.stepHeld(dt);
        this.countdown -= dt;
        // Epsilon: 360 steps of 1/120 s do not sum to exactly 3.0 in binary floating
        // point, and without this the lights stay red for one extra step.
        if (this.countdown <= 1e-9) {
          this.countdown = 0;
          this.machine.transition(State.RUNNING);
          this.session.startTiming();
          this.emit('go', {});
        }
        break;
      }
      case State.RUNNING: {
        // Sampling controls per fixed step keeps the steering ramp frame-rate independent
        // (FR-GPL-20) even when a slow frame is clipped to MAX_STEPS.
        if (this.controlsProvider) Object.assign(this.controls, this.controlsProvider(dt));
        const { crossed, finished } = this.session.step(dt, this.controls);
        for (const c of crossed) {
          this.emit('checkpoint', {
            index: c.index,
            time: c.time,
            delta: this._splitDelta(c.index, c.time),
          });
        }
        if (finished) this._finish();
        else if (this.session.timer.missedCheckpoint) {
          this.emit('missedCheckpoint', { collected: this.session.timer.checkpointCount });
          this.session.timer.missedCheckpoint = false;
        }
        break;
      }
      case State.FINISHED: {
        // Let the car roll to a stop after the line, but do not time it.
        this.session.vehicle.step(dt, this.session.neutralControls);
        break;
      }
      default:
        break;
    }
  }

  _splitDelta(index, time) {
    const best = this.records.getBest(this.stageDef.id);
    if (!best || index >= best.splits.length) return null;
    return time - best.splits[index];
  }

  _finish() {
    const result = this.session.timer.result();
    const recording = this.session.finishRecording();

    const record = makeRecord({
      stageId: this.stageDef.id,
      totalTime: result.totalTime,
      splits: result.splits,
      valid: result.valid,
      gameVersion: GAME_VERSION,
      date: this.now(),
    });

    const previous = this.records.getBest(this.stageDef.id);
    const { accepted } = this.records.submit(
      record,
      recording ? serialiseGhost(recording) : null,
    );

    this.lastResult = {
      record,
      previous,
      isNewBest: accepted,
      deltas: previous
        ? result.splits.map((t, i) => (i < previous.splits.length ? t - previous.splits[i] : null))
        : result.splits.map(() => null),
    };

    this.machine.transition(State.FINISHED);
    this.emit('finished', this.lastResult);
  }

  /** Clear every stored record and ghost (FR-PER-06). */
  clearRecords() {
    this.records.clear(this.stages.map((s) => s.id));
    this.emit('recordsCleared', {});
  }
}
