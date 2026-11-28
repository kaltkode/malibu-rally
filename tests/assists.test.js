import { describe, it, expect } from 'vitest';
import { Vehicle } from '../src/core/vehicle.js';
import { flatGround } from '../src/core/ground.js';
import { ASSIST_PRESETS, DEFAULT_ASSIST_LEVEL, getAssists } from '../src/data/assists.js';
import { controls, simulate, DT } from './helpers.js';

function carWith(assists, surface = 'gravel') {
  const v = new Vehicle({ ground: flatGround({ surface }), assists });
  v.reset({ x: 0, y: 0, z: 0, headingX: 0, headingZ: -1 });
  return v;
}

/** Signed angle between where the car points and where it is actually going, radians. */
function sideslip(v) {
  const fwd = v.forwardVector({ x: 0, y: 0, z: 0 });
  let d = Math.atan2(fwd.x, -fwd.z) - Math.atan2(v.velocity.x, -v.velocity.z);
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d);
}

/** Drive to `kmh`, then provoke a spin with full lock and a handbrake stab. */
function provokeSpin(v) {
  simulate(v, controls({ throttle: 1 }), 30, (x) => x.forwardSpeed * 3.6 >= 80);
  simulate(v, controls({ throttle: 0.5, steer: 1, handbrake: 1 }), 0.8);
  simulate(v, controls({ throttle: 0.6, steer: 1 }), 2.5);
  return v;
}

describe('assist presets — spec 002 §4', () => {
  it('FR-GPL-47 — the default preset is `full`', () => {
    expect(DEFAULT_ASSIST_LEVEL).toBe('full');
    expect(getAssists(DEFAULT_ASSIST_LEVEL)).toBe(ASSIST_PRESETS.full);
  });

  it('an unknown preset falls back to the default rather than throwing', () => {
    expect(getAssists('nope')).toBe(ASSIST_PRESETS.full);
  });

  it('FR-GPL-40 — a vehicle built without an assist argument has none', () => {
    const v = new Vehicle({ ground: flatGround() });
    expect(v.assists).toBe(ASSIST_PRESETS.off);
    for (const key of ['tractionControl', 'abs', 'stability', 'antiRoll']) {
      expect(v.assists[key]).toBe(0);
    }
    expect(v.assists.gripMultiplier).toBe(1);
  });

  it('presets get progressively stronger', () => {
    const { off, standard, full } = ASSIST_PRESETS;
    for (const key of ['tractionControl', 'abs', 'stability', 'antiRoll', 'gripMultiplier']) {
      expect(standard[key], key).toBeGreaterThan(off[key] - 1e-9);
      expect(full[key], key).toBeGreaterThan(standard[key]);
    }
  });
});

describe('traction control — FR-GPL-42', () => {
  it('cuts wheelspin at a standing start on a loose surface', () => {
    function peakSlip(assists) {
      const v = carWith(assists);
      let worst = 0;
      simulate(v, controls({ throttle: 1 }), 2.5, (x) => {
        for (const w of x.wheels) worst = Math.max(worst, Math.abs(w.slipRatio));
        return false;
      });
      return worst;
    }
    const bare = peakSlip(ASSIST_PRESETS.off);
    const assisted = peakSlip(ASSIST_PRESETS.full);
    expect(bare).toBeGreaterThan(0.3);
    expect(assisted).toBeLessThan(bare * 0.75);
  });

  it('does not stop the car accelerating', () => {
    const v = carWith(ASSIST_PRESETS.full, 'tarmac');
    const t = simulate(v, controls({ throttle: 1 }), 20, (x) => x.forwardSpeed * 3.6 >= 100);
    expect(t).not.toBeNull();
    expect(t).toBeLessThan(9);
  });
});

describe('ABS — FR-GPL-43', () => {
  function brakingDistance(assists) {
    const v = carWith(assists, 'tarmac');
    simulate(v, controls({ throttle: 1 }), 40, (x) => x.forwardSpeed * 3.6 >= 100);
    const z0 = v.position.z;
    let d = null;
    simulate(v, controls({ brake: 1 }), 20, (x) => {
      if (x.forwardSpeed <= 0.2) {
        d = Math.abs(x.position.z - z0);
        return true;
      }
      return false;
    });
    return d;
  }

  it('shortens the stop from 100 km/h', () => {
    const bare = brakingDistance(ASSIST_PRESETS.off);
    const assisted = brakingDistance(ASSIST_PRESETS.full);
    expect(assisted).toBeLessThan(bare);
  });

  it('keeps the wheels turning under full brake pressure', () => {
    function minWheelSpeed(assists) {
      const v = carWith(assists, 'tarmac');
      simulate(v, controls({ throttle: 1 }), 40, (x) => x.forwardSpeed * 3.6 >= 100);
      let lockedSteps = 0;
      simulate(v, controls({ brake: 1 }), 1.5, (x) => {
        if (x.wheels.every((w) => Math.abs(w.omega) < 0.5) && x.forwardSpeed > 5) lockedSteps++;
        return false;
      });
      return lockedSteps;
    }
    expect(minWheelSpeed(ASSIST_PRESETS.full)).toBeLessThan(minWheelSpeed(ASSIST_PRESETS.off));
  });

  it('leaves the handbrake alone, so handbrake turns still work', () => {
    const v = carWith(ASSIST_PRESETS.full);
    simulate(v, controls({ throttle: 1 }), 30, (x) => x.forwardSpeed * 3.6 >= 70);
    simulate(v, controls({ handbrake: 1, steer: 0.6 }), 0.9);
    const rearLocked = v.wheels.slice(2).every((w) => Math.abs(w.omega) < 1.0);
    expect(rearLocked).toBe(true);
  });
});

describe('stability control — FR-GPL-44', () => {
  it('turns a spin into a slide', () => {
    const bare = sideslip(provokeSpin(carWith(ASSIST_PRESETS.off)));
    const standard = sideslip(provokeSpin(carWith(ASSIST_PRESETS.standard)));
    const full = sideslip(provokeSpin(carWith(ASSIST_PRESETS.full)));

    expect(bare).toBeGreaterThan(1.0); // > 57 deg: the bare car has let go
    expect(standard).toBeLessThan(bare);
    expect(full).toBeLessThan(standard);
    expect(full).toBeLessThan(0.3); // < 17 deg: still pointed down the road
  });

  it('still allows a deliberate slide rather than freezing the car straight', () => {
    const v = carWith(ASSIST_PRESETS.full);
    simulate(v, controls({ throttle: 1 }), 30, (x) => x.forwardSpeed * 3.6 >= 70);
    simulate(v, controls({ throttle: 0.8, steer: 1, handbrake: 1 }), 0.7);
    expect(sideslip(v)).toBeGreaterThan(0.02);
    expect(Math.abs(v.angularVelocity.y)).toBeGreaterThan(0.15);
  });
});

describe('anti-roll — FR-GPL-45', () => {
  it('keeps the car on its wheels despite grip above the rollover threshold', () => {
    // 1.05 tarmac x 1.28 = 1.34 g, right at the static rollover limit.
    const v = carWith(ASSIST_PRESETS.full, 'tarmac');
    let worstUp = 1;
    simulate(v, controls({ throttle: 1 }), 40, (x) => x.forwardSpeed * 3.6 >= 110);
    simulate(v, controls({ throttle: 0.5, steer: 1 }), 3, (x) => {
      worstUp = Math.min(worstUp, x.upVector({ x: 0, y: 0, z: 0 }).y);
      return false;
    });
    expect(worstUp).toBeGreaterThan(0.9);
    expect(v.groundedWheelCount()).toBe(4);
  });

  it('rights a car that has been knocked onto its side', () => {
    const v = carWith(ASSIST_PRESETS.full, 'tarmac');
    v.angularVelocity.z = 3.2;
    simulate(v, controls(), 4);
    expect(v.upVector({ x: 0, y: 0, z: 0 }).y).toBeGreaterThan(0.85);
  });
});

describe('assists are inert in the air — FR-GPL-46', () => {
  it('applies no assist force or torque with no wheels on the ground', () => {
    function airborneDrift(assists) {
      const v = carWith(assists, 'tarmac');
      v.position.y += 40;
      v.velocity.x = 9;      // sideways: stability control would normally fight this
      v.angularVelocity.y = 1.2;
      const before = { vx: v.velocity.x, wy: v.angularVelocity.y };
      for (let i = 0; i < 30; i++) v.step(DT, controls({ steer: 1 }));
      expect(v.groundedWheelCount()).toBe(0);
      return { dvx: v.velocity.x - before.vx, dwy: v.angularVelocity.y - before.wy };
    }
    const bare = airborneDrift(ASSIST_PRESETS.off);
    const assisted = airborneDrift(ASSIST_PRESETS.full);
    // Only drag and the airborne spin damper may act, identically in both cases.
    expect(assisted.dvx).toBeCloseTo(bare.dvx, 9);
    expect(assisted.dwy).toBeCloseTo(bare.dwy, 9);
  });
});

describe('grip multiplier', () => {
  it('raises the cornering force available on every surface', () => {
    function lateralG(assists) {
      const v = carWith(assists, 'gravel');
      simulate(v, controls({ throttle: 1 }), 40, (x) => x.forwardSpeed * 3.6 >= 70);
      let peak = 0;
      simulate(v, controls({ throttle: 0.4, steer: 0.8 }), 2.5, (x) => {
        let lat = 0;
        for (const w of x.wheels) lat += Math.abs(w.fy);
        peak = Math.max(peak, lat);
        return false;
      });
      return peak;
    }
    expect(lateralG(ASSIST_PRESETS.full)).toBeGreaterThan(lateralG(ASSIST_PRESETS.off) * 1.1);
  });

  it('does not change the bare model when the preset is off', () => {
    const a = carWith(ASSIST_PRESETS.off);
    const b = new Vehicle({ ground: flatGround({ surface: 'gravel' }) });
    b.reset({ x: 0, y: 0, z: 0, headingX: 0, headingZ: -1 });
    const script = (x, t) => controls({ throttle: 1, steer: Math.sin(t * 2) * 0.7 });
    simulate(a, script, 6);
    simulate(b, script, 6);
    expect(JSON.stringify(a.getState())).toBe(JSON.stringify(b.getState()));
  });
});
