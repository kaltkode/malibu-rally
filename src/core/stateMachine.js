/**
 * Game state machine. Spec 002 §1.
 *
 * Only the transitions drawn in the spec are legal; anything else is rejected and leaves
 * the state untouched (FR-GPL-02).
 */

export const State = {
  BOOT: 'BOOT',
  MENU: 'MENU',
  COUNTDOWN: 'COUNTDOWN',
  RUNNING: 'RUNNING',
  PAUSED: 'PAUSED',
  FINISHED: 'FINISHED',
};

/** Legal destinations for each state. */
export const TRANSITIONS = Object.freeze({
  [State.BOOT]: [State.MENU],
  [State.MENU]: [State.COUNTDOWN],
  [State.COUNTDOWN]: [State.RUNNING, State.MENU],
  [State.RUNNING]: [State.PAUSED, State.FINISHED, State.COUNTDOWN, State.MENU],
  [State.PAUSED]: [State.RUNNING, State.COUNTDOWN, State.MENU],
  [State.FINISHED]: [State.COUNTDOWN, State.MENU],
});

export function canTransition(from, to) {
  const allowed = TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

export class StateMachine {
  /**
   * @param {string} [initial]
   * @param {(from:string, to:string) => void} [onChange]
   */
  constructor(initial = State.BOOT, onChange = null) {
    if (!TRANSITIONS[initial]) throw new Error(`Unknown initial state ${initial}`);
    this.state = initial;
    this.onChange = onChange;
  }

  is(state) {
    return this.state === state;
  }

  /**
   * Attempt a transition. Returns true when it was legal and taken, false otherwise.
   * An illegal request is a no-op, not an exception: a stray keypress must not crash
   * the game.
   */
  transition(to) {
    if (!canTransition(this.state, to)) return false;
    const from = this.state;
    this.state = to;
    if (this.onChange) this.onChange(from, to);
    return true;
  }
}
