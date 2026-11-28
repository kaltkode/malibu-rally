/**
 * Menus and overlays: stage select, pause, results, error panel. Spec 006 §7.
 */

import { formatTime, formatDelta } from '../core/timing.js';

export class Menu {
  /**
   * @param {HTMLElement} root
   * @param {object} handlers `{onStart, onResume, onRestart, onMenu, onClearRecords}`
   */
  constructor(root, handlers) {
    this.root = root;
    this.handlers = handlers;
    this.selectedIndex = 0;
    this.stages = [];
    root.addEventListener('click', (e) => this._onClick(e));
  }

  _onClick(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, stage } = btn.dataset;
    switch (action) {
      case 'start':
        this.handlers.onStart?.(stage);
        break;
      case 'resume':
        this.handlers.onResume?.();
        break;
      case 'restart':
        this.handlers.onRestart?.();
        break;
      case 'menu':
        this.handlers.onMenu?.();
        break;
      case 'clear':
        this._confirmClear(btn);
        break;
      case 'clear-confirm':
        this.handlers.onClearRecords?.();
        break;
      case 'clear-cancel':
        this.showStageSelect(this.stages);
        break;
      default:
        break;
    }
  }

  hide() {
    this.root.hidden = true;
    this.root.innerHTML = '';
  }

  _show(html, className = '') {
    this.root.hidden = false;
    this.root.className = `overlay ${className}`;
    this.root.innerHTML = html;
  }

  /**
   * @param {Array<{id:string, name:string, blurb:string, lengthKm:number,
   *                surface:string, best:number|null}>} stages
   */
  showStageSelect(stages) {
    this.stages = stages;
    const cards = stages
      .map(
        (s) => `
        <button class="stage-card" data-action="start" data-stage="${s.id}">
          <div class="stage-card-head">
            <span class="stage-card-name">${escapeHtml(s.name)}</span>
            <span class="stage-card-len">${s.lengthKm.toFixed(1)} km · ${escapeHtml(s.surface)}</span>
          </div>
          <p class="stage-card-blurb">${escapeHtml(s.blurb)}</p>
          <div class="stage-card-best">
            ${s.best ? `BEST <strong>${formatTime(s.best)}</strong>` : '<span class="muted">no time set</span>'}
          </div>
        </button>`,
      )
      .join('');

    this._show(
      `
      <div class="panel panel-wide">
        <h1 class="title">RALLY<span>GAME</span></h1>
        <p class="subtitle">Three stages. One car. The clock does not care how it looked.</p>
        <div class="stage-grid">${cards}</div>
        <div class="controls-ref">
          <h2>Controls</h2>
          <ul>
            <li><kbd>W</kbd>/<kbd>↑</kbd> throttle</li>
            <li><kbd>S</kbd>/<kbd>↓</kbd> brake &amp; reverse</li>
            <li><kbd>A</kbd><kbd>D</kbd>/<kbd>←</kbd><kbd>→</kbd> steer</li>
            <li><kbd>Space</kbd> handbrake</li>
            <li><kbd>C</kbd> camera</li>
            <li><kbd>R</kbd> restart</li>
            <li><kbd>Esc</kbd> pause</li>
          </ul>
        </div>
        <button class="link-button" data-action="clear">Clear all records</button>
      </div>`,
      'overlay-menu',
    );
  }

  _confirmClear(btn) {
    // Confirmation is required before destroying records (FR-PER-06).
    btn.outerHTML = `
      <div class="confirm">
        <span>Delete every best time and ghost?</span>
        <button class="danger" data-action="clear-confirm">Delete</button>
        <button data-action="clear-cancel">Cancel</button>
      </div>`;
  }

  showPause() {
    this._show(
      `
      <div class="panel">
        <h2>Paused</h2>
        <div class="buttons">
          <button data-action="resume">Resume</button>
          <button data-action="restart">Restart stage</button>
          <button data-action="menu">Back to menu</button>
        </div>
      </div>`,
      'overlay-pause',
    );
  }

  /**
   * @param {{record:object, previous:object|null, isNewBest:boolean, deltas:Array<number|null>}} result
   */
  showResults(result, stageName) {
    const { record, previous, isNewBest, deltas } = result;
    const rows = record.splits
      .map((t, i) => {
        const isFinish = i === record.splits.length - 1;
        const label = isFinish ? 'FINISH' : `Split ${i + 1}`;
        const d = deltas[i];
        const deltaHtml =
          d === null || d === undefined
            ? '<span class="muted">—</span>'
            : `<span class="${d <= 0 ? 'ahead' : 'behind'}">${formatDelta(d)}</span>`;
        return `<tr class="${isFinish ? 'is-finish' : ''}"><td>${label}</td><td>${formatTime(t)}</td><td>${deltaHtml}</td></tr>`;
      })
      .join('');

    this._show(
      `
      <div class="panel">
        <div class="result-banner ${isNewBest ? 'is-best' : ''}">
          ${isNewBest ? 'NEW PERSONAL BEST' : 'STAGE COMPLETE'}
        </div>
        <h2>${escapeHtml(stageName)}</h2>
        <div class="result-time">${formatTime(record.totalTime)}</div>
        <table class="splits"><tbody>${rows}</tbody></table>
        ${previous ? `<p class="muted">Previous best ${formatTime(previous.totalTime)}</p>` : ''}
        <div class="buttons">
          <button data-action="restart">Run it again</button>
          <button data-action="menu">Back to menu</button>
        </div>
      </div>`,
      'overlay-results',
    );
  }

  showLoading(text = 'Generating stage…') {
    this._show(`<div class="panel panel-quiet"><div class="spinner"></div><p>${escapeHtml(text)}</p></div>`, 'overlay-loading');
  }

  /** Readable failure instead of a blank canvas (FR-RND-05, FR-ARC-20). */
  showError(title, detail) {
    this._show(
      `<div class="panel panel-error">
        <h2>${escapeHtml(title)}</h2>
        <pre>${escapeHtml(detail)}</pre>
      </div>`,
      'overlay-error',
    );
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
