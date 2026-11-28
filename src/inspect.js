/**
 * Dev-only car inspector. Not part of the production build — Vite only bundles
 * `index.html`, so this page exists purely for `npm run dev` and for the screenshot
 * script that reviews the car model against the photo reference.
 *
 * Open /inspect.html?view=front34 | rear34 | side | top
 */

import * as THREE from 'three';
import { CarMesh } from './render/CarMesh.js';
import { buildEnvironment } from './render/Sky.js';
import { CAR_SPEC } from './data/carSpec.js';
import { staticRideHeight, staticSuspensionLength } from './core/vehicle.js';

const VIEWS = {
  front34: { pos: [-6.4, 2.6, -7.6], target: [0, 0.1, -0.3] },
  rear34: { pos: [-6.8, 2.6, 7.6], target: [0, 0.12, 0.5] },
  side: { pos: [13.5, 1.5, 0.3], target: [0, 0.03, 0.1] },
  top: { pos: [0.1, 11, 0.2], target: [0, 0, 0] },
};

const params = new URLSearchParams(location.search);
const viewName = params.get('view') ?? 'front34';
const view = VIEWS[viewName] ?? VIEWS.front34;

const canvas = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio ?? 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x303840);

const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 200);
if (viewName === 'side') camera.fov = 22;
camera.position.set(...view.pos);
camera.lookAt(new THREE.Vector3(...view.target));
camera.updateProjectionMatrix();

// Showroom lighting: a key, a fill, and a soft ambient, like the reference photos.
const key = new THREE.DirectionalLight(0xfff3e2, 3.0);
key.position.set(-7, 11, -6);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
scene.add(key);
const fill = new THREE.DirectionalLight(0xcfe0ff, 1.1);
fill.position.set(8, 5, 9);
scene.add(fill);
scene.add(new THREE.HemisphereLight(0xb9ccdd, 0x494f55, 1.5));

scene.environment = buildEnvironment(
  renderer,
  { skyTop: 0x4a7fb5, skyBottom: 0xd8dde4, sunColor: 0xfff1d8, hemiGround: 0x4e535a },
  new THREE.Vector3(-7, 11, -6).normalize(),
);

const floor = new THREE.Mesh(
  new THREE.CircleGeometry(16, 48),
  new THREE.MeshStandardMaterial({ color: 0x5b6169, roughness: 0.92 }),
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -staticRideHeight(CAR_SPEC);
floor.receiveShadow = true;
scene.add(floor);

const car = new CarMesh(CAR_SPEC);
const rest = staticSuspensionLength(CAR_SPEC);
car.applyState(
  {
    position: { x: 0, y: 0, z: 0 },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    wheels: Array.from({ length: 4 }, () => ({
      suspensionLength: rest,
      steerAngle: 0,
      spinAngle: 0,
    })),
  },
  { brake: 0 },
);
scene.add(car.group);

document.getElementById('label').textContent =
  `${viewName.toUpperCase()}  ·  ${CAR_SPEC.name}  ·  ` +
  `${CAR_SPEC.dimensions.length.toFixed(2)} × ${CAR_SPEC.dimensions.width.toFixed(2)} × ${CAR_SPEC.dimensions.height.toFixed(2)} m`;

renderer.render(scene, camera);
window.__ready = true;
