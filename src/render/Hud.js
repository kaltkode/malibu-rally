/**
 * DOM HUD. Spec 006 §6.
 *
 * The HUD is DOM rather than WebGL: easier to style, easier to keep legible, and it costs
 * nothing in the render loop beyond a handful of text writes.
 */

import { formatTime, formatDelta } from '../core/timing.js';

export class Hud {
  /** @param {HTMLElement} root */
  constructor(root) {
    this.root = root;
    root.innerHTML = `
      <div class="hud-top">
        <div class="hud-stage" data-el="stage"></div>
        <div class="hud-times">
          <div class="hud-clock" data-el="clock">0:00.000</div>
          <div class="hud-pb">PB <span data-el="pb">--:--.---</span></div>
        </div>
      </div>

      <div class="hud-centre">
        <div class="hud-countdown" data-el="countdown"></div>
        <div class="hud-split" data-el="split"></div>
        <div class="hud-warning" data-el="warning"></div>
      </div>

      <div class="hud-bottom">
        <div class="hud-speedo">
          <div class="hud-speed" data-el="speed">0</div>
          <div class="hud-speed-unit">km/h</div>
        </div>
        <div class="hud-engine">
          <div class="hud-revbar"><div class="hud-revbar-fill" data-el="rev"></div></div>
          <div class="hud-gear" data-el="gear">1</div>
        </div>
        <div class="hud-ghost" data-el="ghostBox" hidden>
          <div class="hud-ghost-label">GHOST</div>
          <div class="hud-ghost-delta" data-el="ghostDelta">--</div>
        </div>
      </div>
    `;
    this.el = {};
    for (const node of root.querySelectorAll('[data-el]')) {
      this.el[node.dataset.el] = node;
    }
    this._splitTimer = 0;
    this._warningTimer = 0;
    this._lastCountdown = null;
  }

  setStage(name, personalBest) {
    this.el.stage.textContent = name;
    this.el.pb.textContent = personalBest ? formatTime(personalBest) : '--:--.---';
  }

  setGhostActive(active) {
    this.el.ghostBox.hidden = !active;
  }

  /** Show the countdown number, or clear it. */
  setCountdown(secondsRemaining) {
    if (secondsRemaining === null) {
      if (this._lastCountdown !== null) {
        this.el.countdown.textContent = '';
        this.el.countdown.classList.remove('is-visible');
        this._lastCountdown = null;
      }
      return;
    }
    const n = Math.ceil(secondsRemaining);
    const label = n <= 0 ? 'GO' : String(n);
    if (label !== this._lastCountdown) {
      this.el.countdown.textContent = label;
      this.el.countdown.classList.remove('is-visible');
      // Restart the pop animation.
      void this.el.countdown.offsetWidth;
      this.el.countdown.classList.add('is-visible');
      this._lastCountdown = label;
    }
  }

  /** Flash a split delta for four seconds (FR-TIM-13). */
  showSplit(index, delta) {
    const label = `SPLIT ${index + 1}`;
    if (delta === null || delta === undefined) {
      this.el.split.textContent = label;
      this.el.split.className = 'hud-split is-visible';
    } else {
      this.el.split.textContent = `${label}   ${formatDelta(delta)}`;
      this.el.split.className = `hud-split is-visible ${delta <= 0 ? 'is-ahead' : 'is-behind'}`;
    }
    this._splitTimer = 4.0;
  }

  showWarning(text, seconds = 3) {
    this.el.warning.textContent = text;
    this.el.warning.classList.add('is-visible');
    this._warningTimer = seconds;
  }

  /**
   * Per-frame update.
   * @param {object} p
   */
  update(p, dt) {
    this.el.clock.textContent = formatTime(p.elapsed);
    this.el.speed.textContent = String(Math.round(Math.abs(p.speedKmh)));
    this.el.gear.textContent = p.gear < 0 ? 'R' : String(p.gear);
    const revFraction = Math.max(0, Math.min(1, p.rpm / p.redline));
    this.el.rev.style.width = `${(revFraction * 100).toFixed(1)}%`;
    this.el.rev.classList.toggle('is-redline', revFraction > 0.93);

    if (p.ghostDelta === null || p.ghostDelta === undefined) {
      this.el.ghostDelta.textContent = '--';
      this.el.ghostDelta.className = 'hud-ghost-delta';
    } else {
      this.el.ghostDelta.textContent = formatDelta(p.ghostDelta);
      this.el.ghostDelta.className = `hud-ghost-delta ${p.ghostDelta <= 0 ? 'is-ahead' : 'is-behind'}`;
    }

    if (this._splitTimer > 0) {
      this._splitTimer -= dt;
      if (this._splitTimer <= 0) this.el.split.className = 'hud-split';
    }
    if (this._warningTimer > 0) {
      this._warningTimer -= dt;
      if (this._warningTimer <= 0) this.el.warning.classList.remove('is-visible');
    }
  }

  setVisible(visible) {
    this.root.hidden = !visible;
  }
}
