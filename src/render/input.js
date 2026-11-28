/**
 * Keyboard input. Spec 002 §2.
 *
 * This layer only translates DOM key events into the raw boolean set; the ramping and
 * normalisation live in `core/controls.js` so they can be unit tested (FR-GPL-20).
 */

import { createRawInput, createControlState, updateControls, releaseAll } from '../core/controls.js';

const KEY_MAP = {
  KeyW: 'accelerate',
  ArrowUp: 'accelerate',
  KeyS: 'decelerate',
  ArrowDown: 'decelerate',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'handbrake',
};

/** Keys handled as one-shot actions rather than held state. */
const ACTION_MAP = {
  KeyR: 'restart',
  Escape: 'pause',
  KeyP: 'pause',
  KeyC: 'camera',
  Enter: 'confirm',
};

export class InputManager {
  /**
   * @param {EventTarget} target usually `window`
   * @param {{onAction:(action:string, event:KeyboardEvent) => void, onBlur:() => void}} handlers
   */
  constructor(target, handlers = {}) {
    this.target = target;
    this.handlers = handlers;
    this.raw = createRawInput();
    this.controls = createControlState();

    this._onKeyDown = (e) => {
      const held = KEY_MAP[e.code];
      if (held) {
        this.raw[held] = true;
        e.preventDefault();
        return;
      }
      const action = ACTION_MAP[e.code];
      if (action && !e.repeat) {
        this.handlers.onAction?.(action, e);
        if (e.code === 'Space') e.preventDefault();
      }
    };

    this._onKeyUp = (e) => {
      const held = KEY_MAP[e.code];
      if (held) {
        this.raw[held] = false;
        e.preventDefault();
      }
    };

    // Losing focus must release everything, or the car drives off on its own (FR-GPL-24).
    this._onBlur = () => {
      this.releaseAll();
      this.handlers.onBlur?.();
    };

    target.addEventListener('keydown', this._onKeyDown);
    target.addEventListener('keyup', this._onKeyUp);
    target.addEventListener('blur', this._onBlur);
    document.addEventListener('visibilitychange', this._onVisibility = () => {
      if (document.hidden) this._onBlur();
    });
  }

  /** Advance the smoothed control state. Call once per physics step. */
  update(dt, steeringSpec) {
    return updateControls(this.controls, this.raw, dt, steeringSpec);
  }

  releaseAll() {
    for (const k of Object.keys(this.raw)) this.raw[k] = false;
    releaseAll(this.controls);
  }

  dispose() {
    this.target.removeEventListener('keydown', this._onKeyDown);
    this.target.removeEventListener('keyup', this._onKeyUp);
    this.target.removeEventListener('blur', this._onBlur);
    document.removeEventListener('visibilitychange', this._onVisibility);
  }
}
