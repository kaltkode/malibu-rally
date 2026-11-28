/**
 * three.js renderer, scene and per-stage world. Spec 006 §1–§3.
 */

import * as THREE from 'three';
import { buildTerrainMesh } from './TerrainMesh.js';
import { buildSky, buildEnvironment } from './Sky.js';
import { buildScenery } from './Scenery.js';
import { CarMesh } from './CarMesh.js';
import { ChaseCamera } from './ChaseCamera.js';
import { DustSystem } from './Dust.js';
import { getSurface } from '../core/surfaces.js';
import { CAR_SPEC } from '../data/carSpec.js';
import { makeRng } from '../core/rng.js';

/** Thrown when the browser cannot give us a WebGL context (FR-RND-05). */
export class WebGLUnavailableError extends Error {}

export class Renderer {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    } catch (err) {
      throw new WebGLUnavailableError(err?.message ?? 'WebGL context creation failed');
    }
    if (!renderer.getContext()) throw new WebGLUnavailableError('No WebGL context');

    renderer.setPixelRatio(Math.min(window.devicePixelRatio ?? 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.35;
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.3, 3500);

    this.sun = new THREE.DirectionalLight(0xffffff, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.035;
    // Fit the shadow camera to the car's neighbourhood, not the whole 1 km tile (FR-RND-10).
    const sc = this.sun.shadow.camera;
    sc.left = -70;
    sc.right = 70;
    sc.top = 70;
    sc.bottom = -70;
    sc.near = 1;
    sc.far = 400;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0x9fc4e6, 0x4b5540, 1.6);
    this.scene.add(this.hemi);

    this.scene.environment = null;
    this._environment?.dispose();
    this._environment = null;
    this.world = null;
    this.sky = null;
    this.car = null;
    this.ghostCar = null;
    this.chase = null;
    this.dust = null;
    this._sunDir = new THREE.Vector3();
    this._carPos = new THREE.Vector3();
    this._carQuat = new THREE.Quaternion();
    this._velocity = new THREE.Vector3();
    this._needsResize = true;

    this._onResize = () => {
      this._needsResize = true;
    };
    window.addEventListener('resize', this._onResize);
  }

  /** Tear down the previous stage's meshes and build the new one. */
  loadStage(stage, ground) {
    this.unloadStage();
    const { def, heightfield, track } = stage;
    const mood = def.mood;

    const sunAngle = mood.sunAzimuth;
    const elevation = mood.sunElevation;
    this._sunDir
      .set(Math.cos(sunAngle) * Math.cos(elevation), Math.sin(elevation), Math.sin(sunAngle) * Math.cos(elevation))
      .normalize();

    this.sun.color.setHex(mood.sunColor);
    this.sun.intensity = mood.sunIntensity;
    this.hemi.color.setHex(mood.hemiSky);
    this.hemi.groundColor.setHex(mood.hemiGround);
    this.hemi.intensity = mood.hemiIntensity ?? 1.6;

    this.scene.fog = new THREE.FogExp2(mood.fogColor, mood.fogDensity);

    // Metals need something to reflect (see buildEnvironment).
    this._environment?.dispose();
    this._environment = buildEnvironment(this.renderer, mood, this._sunDir);
    this.scene.environment = this._environment;

    const group = new THREE.Group();
    group.name = 'world';
    this.sky = buildSky(mood, this._sunDir);
    group.add(this.sky);
    group.add(buildTerrainMesh(heightfield, track, { seed: def.seed }));
    group.add(buildScenery(heightfield, track, def));
    this.scene.add(group);

    this.car = new CarMesh(CAR_SPEC);
    this.scene.add(this.car.group);

    this.dust = new DustSystem(getSurface(track.points[0].surface).color);
    this.scene.add(this.dust.points);

    this.chase = new ChaseCamera(this.camera, ground);
    this.dustRng = makeRng(def.seed ^ 0xd051);
    this.world = group;
    this.stage = stage;
  }

  /** Add or remove the translucent ghost car (FR-GHO-06). */
  setGhostVisible(visible) {
    if (visible && !this.ghostCar) {
      this.ghostCar = new CarMesh(CAR_SPEC, { ghost: true });
      this.scene.add(this.ghostCar.group);
    } else if (!visible && this.ghostCar) {
      this.scene.remove(this.ghostCar.group);
      this.ghostCar.dispose();
      this.ghostCar = null;
    }
  }

  unloadStage() {
    for (const obj of [this.world, this.car?.group, this.ghostCar?.group, this.dust?.points]) {
      if (obj) this.scene.remove(obj);
    }
    disposeTree(this.world);
    this.car?.dispose();
    this.ghostCar?.dispose();
    this.dust?.dispose();
    this.scene.environment = null;
    this._environment?.dispose();
    this._environment = null;
    this.world = null;
    this.sky = null;
    this.car = null;
    this.ghostCar = null;
    this.dust = null;
    this.chase = null;
  }

  /**
   * Draw one frame.
   *
   * @param {object} p
   * @param {object} p.state       interpolated vehicle state
   * @param {object} p.velocity    world velocity for the camera
   * @param {number} p.dt          real seconds since the last frame
   * @param {number} p.brake       0..1
   * @param {object|null} p.ghostPose `{position, orientation}` or null
   */
  render({ state, velocity, dt, brake, ghostPose }) {
    if (this._needsResize) this._resize();
    if (!this.car) return;

    this.car.applyState(state, { brake });

    this._carPos.set(state.position.x, state.position.y, state.position.z);
    this._carQuat.set(state.orientation.x, state.orientation.y, state.orientation.z, state.orientation.w);
    this._velocity.set(velocity.x, velocity.y, velocity.z);

    this.chase.update(dt, this._carPos, this._carQuat, this._velocity);

    // Keep the sky centred on the camera so no part of it falls outside the far plane.
    if (this.sky) this.sky.position.copy(this.camera.position);

    // Keep the shadow frustum travelling with the car.
    this.sun.target.position.copy(this._carPos);
    this.sun.position.copy(this._carPos).addScaledVector(this._sunDir, 180);
    this.sun.target.updateMatrixWorld();

    if (ghostPose && this.ghostCar) {
      this.ghostCar.applyPose(ghostPose.position, ghostPose.orientation);
    }

    this._emitDust(state, dt);
    this.dust.setProjection(this.renderer.domElement.height, this.camera.fov);
    this.dust.update(dt);

    this.renderer.render(this.scene, this.camera);
  }

  _emitDust(state, dt) {
    for (const w of state.wheels) {
      if (w.grounded) this.dust.setColor(getSurface(w.surface).color);
      break;
    }
    for (const w of state.wheels) {
      if (!w.grounded) continue;
      const surface = getSurface(w.surface);
      if (surface.looseness <= 0.01) continue;
      const amount = Math.min(1, (w.slipSpeed / 14) * surface.looseness);
      if (amount < 0.05) continue;
      // Emission scales with the frame so the rate is frame-rate independent.
      const emissions = Math.min(3, Math.ceil(amount * 3 * (dt / 0.016)));
      for (let k = 0; k < emissions; k++) {
        this.dust.emit(w.contact, amount, this.dustRng());
      }
    }
  }

  _resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this._needsResize = false;
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    this.unloadStage();
    this.renderer.dispose();
  }
}

function disposeTree(root) {
  if (!root) return;
  root.traverse((o) => {
    if (o.isMesh || o.isPoints) {
      o.geometry?.dispose();
      const m = o.material;
      if (Array.isArray(m)) m.forEach((x) => x.dispose());
      else m?.dispose();
    }
  });
}
