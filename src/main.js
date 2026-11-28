/**
 * Bootstrap: wires the headless game to the renderer, HUD and input, and drives the
 * frame loop. Spec 007 §3–§4.
 */

import { Game } from './game/Game.js';
import { createLocalStore } from './game/storage.js';
import { STAGES } from './data/stages/index.js';
import { State } from './core/stateMachine.js';
import { stageLengthKm } from './core/stage.js';
import { Renderer, WebGLUnavailableError } from './render/Renderer.js';
import { Hud } from './render/Hud.js';
import { Menu } from './render/Menu.js';
import { InputManager } from './render/input.js';
import { stageGround } from './core/ground.js';
import { CAR_SPEC } from './data/carSpec.js';
import { quat, v3 } from './core/math.js';

const canvas = document.getElementById('viewport');
const hudRoot = document.getElementById('hud');
const overlayRoot = document.getElementById('overlay');

const menu = new Menu(overlayRoot, {});
const hud = new Hud(hudRoot);

let renderer;
try {
  renderer = new Renderer(canvas);
} catch (err) {
  if (err instanceof WebGLUnavailableError) {
    menu.showError(
      'WebGL is not available',
      'This game needs WebGL to run.\n\nTry a different browser, or enable hardware acceleration in your browser settings.\n\n' +
        String(err.message ?? err),
    );
  } else {
    menu.showError('Could not start', String(err?.stack ?? err));
  }
  hud.setVisible(false);
  throw err;
}

const store = createLocalStore();
const game = new Game({
  store,
  stages: STAGES,
  controlsProvider: (dt) => input.update(dt, CAR_SPEC.steering),
});

/* ------------------------------------------------------------------ interpolated pose */

const renderPose = { position: v3.create(), orientation: quat.create() };
const renderState = { position: renderPose.position, orientation: renderPose.orientation, wheels: null };
const ghostPose = { position: null, orientation: null };
const debugForward = v3.create();

/* ------------------------------------------------------------------ menu wiring */

function stageCards() {
  return STAGES.map((def) => {
    const built = game.getStage(def);
    const best = game.records.getBest(def.id);
    const surfaces = [...new Set(def.controlPoints.map((p) => p.surface))].join(' / ');
    return {
      id: def.id,
      name: def.name,
      blurb: def.blurb,
      lengthKm: stageLengthKm(built.track),
      surface: surfaces,
      best: best ? best.totalTime : null,
    };
  });
}

function openMenu() {
  hud.setVisible(false);
  // Building three 257² stages takes a moment on a cold start; show something first.
  menu.showLoading('Generating stages…');
  requestAnimationFrame(() => {
    requestAnimationFrame(() => menu.showStageSelect(stageCards()));
  });
}

menu.handlers = {
  onStart: (stageId) => startStage(stageId),
  onResume: () => {
    game.resume();
    menu.hide();
  },
  onRestart: () => {
    if (game.restart()) {
      menu.hide();
      hud.setVisible(true);
      renderer.chase?.reset();
    }
  },
  onMenu: () => {
    game.toMenu();
    renderer.unloadStage();
    openMenu();
  },
  onClearRecords: () => {
    game.clearRecords();
    menu.showStageSelect(stageCards());
  },
};

function startStage(stageId) {
  const def = STAGES.find((s) => s.id === stageId);
  menu.showLoading(`Loading ${def.name}…`);
  // Yield twice so the loading panel actually paints before the generation blocks.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const stage = game.getStage(def);
      game.startStage(stageId);
      renderer.loadStage(stage, stageGround(stage.heightfield, stage.track));
      renderer.setGhostVisible(Boolean(game.session.ghost));
      hud.setStage(def.name, game.records.getBest(def.id)?.totalTime ?? null);
      hud.setGhostActive(Boolean(game.session.ghost));
      hud.setVisible(true);
      menu.hide();
    });
  });
}

/* ------------------------------------------------------------------ game events */

game.on('checkpoint', ({ index, delta }) => hud.showSplit(index, delta));
game.on('finished', (result) => {
  hud.setVisible(true);
  menu.showResults(result, game.stageDef.name);
});
game.on('go', () => hud.setCountdown(null));
game.on('missedCheckpoint', () => hud.showWarning('Checkpoint missed — press R to restart', 4));

/* ------------------------------------------------------------------ input */

const input = new InputManager(window, {
  onAction: (action) => {
    switch (action) {
      case 'pause':
        if (game.state === State.RUNNING) {
          game.pause();
          menu.showPause();
        } else if (game.state === State.PAUSED) {
          game.resume();
          menu.hide();
        }
        break;
      case 'restart':
        if ([State.RUNNING, State.PAUSED, State.FINISHED, State.COUNTDOWN].includes(game.state)) {
          if (game.session?.needsRescue && game.state === State.RUNNING) {
            game.session.rescue();
          } else if (game.restart()) {
            menu.hide();
            hud.setVisible(true);
            renderer.chase?.reset();
          }
        }
        break;
      case 'camera':
        renderer.chase?.toggleMode();
        break;
      default:
        break;
    }
  },
  onBlur: () => {
    if (game.state === State.RUNNING) {
      game.pause();
      menu.showPause();
    }
  },
});

/* ------------------------------------------------------------------ frame loop */

let lastTime = performance.now();
let halted = false;

function frame(now) {
  if (halted) return;
  requestAnimationFrame(frame);

  const dt = Math.min((now - lastTime) / 1000, 0.25);
  lastTime = now;

  try {
    game.advance(dt);

    const session = game.session;
    if (!session || !renderer.world) return;

    interpolatePose(session, game.alpha);
    renderState.wheels = session.vehicle.wheels;

    let pose = null;
    if (session.ghost && game.state !== State.MENU) {
      const g = session.updateGhost();
      ghostPose.position = g.position;
      ghostPose.orientation = g.orientation;
      pose = ghostPose;
    }

    renderer.render({
      state: renderState,
      velocity: session.vehicle.velocity,
      dt,
      brake: game.controls.brake,
      ghostPose: pose,
    });

    // Minimal read-only debug surface, used by the browser smoke test (spec 008 §5)
    // to assert things the DOM cannot show, such as which way the car is pointing.
    session.vehicle.forwardVector(debugForward);
    window.__rg = {
      state: game.state,
      heading: Math.atan2(debugForward.x, -debugForward.z),
      speed: session.vehicle.forwardSpeed,
      distance: session.distanceAlong,
      onTrack: session.onTrack,
      surface: session.surface,
      grounded: session.vehicle.groundedWheelCount(),
    };

    hud.setCountdown(game.state === State.COUNTDOWN ? game.countdown : null);
    hud.update(
      {
        elapsed: session.timer.elapsed,
        speedKmh: session.vehicle.forwardSpeed * 3.6,
        gear: session.vehicle.gear,
        rpm: session.vehicle.rpm,
        redline: CAR_SPEC.engine.redlineRpm,
        ghostDelta: session.ghostDelta(),
      },
      dt,
    );

    if (session.needsRescue && game.state === State.RUNNING) {
      hud.showWarning('Press R to rejoin the stage', 0.3);
    }
  } catch (err) {
    // Halt rather than spew one error per frame (FR-ARC-20).
    halted = true;
    console.error(err);
    hud.setVisible(false);
    menu.showError('The game hit an error and stopped', String(err?.stack ?? err));
  }
}

/** Blend the previous and current physics poses by the accumulator remainder (FR-ARC-12). */
function interpolatePose(session, alpha) {
  const a = session.prevPose;
  const b = session.vehicle;
  v3.lerp(renderPose.position, a.position, b.position, alpha);
  quat.slerp(renderPose.orientation, a.orientation, b.orientation, alpha);
}

/* ------------------------------------------------------------------ go */

game.ready();
openMenu();
requestAnimationFrame((t) => {
  lastTime = t;
  frame(t);
});

window.addEventListener('error', (e) => {
  if (halted) return;
  halted = true;
  menu.showError('Unhandled error', String(e.error?.stack ?? e.message));
});
