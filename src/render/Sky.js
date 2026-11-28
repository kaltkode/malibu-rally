/**
 * Procedural sky: a vertical gradient on an inverted sphere. No texture, no HDRI
 * (CON-PRD-14, FR-RND-14).
 */

import * as THREE from 'three';

const VERT = /* glsl */ `
  varying vec3 vWorldDirection;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldDirection = normalize(worldPosition.xyz - cameraPosition);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 topColor;
  uniform vec3 bottomColor;
  uniform vec3 sunDirection;
  uniform vec3 sunColor;
  varying vec3 vWorldDirection;

  void main() {
    vec3 dir = normalize(vWorldDirection);
    float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 sky = mix(bottomColor, topColor, pow(h, 0.65));

    // A broad glow around the sun, plus a subtle brightening of the whole lower sky.
    float sun = max(dot(dir, normalize(sunDirection)), 0.0);
    sky += sunColor * pow(sun, 48.0) * 0.9;
    sky += sunColor * pow(sun, 6.0) * 0.12;

    gl_FragColor = vec4(sky, 1.0);
  }
`;

/** Sky sphere radius, metres. Must be less than the camera far plane. */
export const SKY_RADIUS = 2200;

/**
 * @param {{skyTop:number, skyBottom:number, sunColor:number}} mood
 * @param {THREE.Vector3} sunDirection
 */
export function buildSky(mood, sunDirection) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      topColor: { value: new THREE.Color(mood.skyTop) },
      bottomColor: { value: new THREE.Color(mood.skyBottom) },
      sunColor: { value: new THREE.Color(mood.sunColor) },
      sunDirection: { value: sunDirection.clone() },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  // The radius must stay comfortably inside the camera's far plane AND the sphere must
  // be re-centred on the camera every frame (see Renderer.render). Leaving it at the
  // world origin clips the far side of the sphere to black once the car drives a few
  // hundred metres away from the centre of the tile.
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 32, 16), material);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

/**
 * Build a prefiltered environment map from the same gradient the sky shader draws.
 *
 * Without this, every metal in the scene renders black: a `metalness: 1` surface has no
 * diffuse term and reflects only the environment, so chrome bumpers, trim and wheels come
 * out as dark holes. Generating the probe from the stage's own sky colours keeps the car's
 * brightwork consistent with the light it is standing in — and keeps the game asset-free,
 * since the texture is computed at runtime rather than loaded.
 *
 * @param {THREE.WebGLRenderer} renderer
 * @param {{skyTop:number, skyBottom:number, sunColor:number, hemiGround:number}} mood
 * @param {THREE.Vector3} sunDirection
 * @returns {THREE.Texture} a PMREM texture for `scene.environment`
 */
export function buildEnvironment(renderer, mood, sunDirection) {
  const W = 128;
  const H = 64;
  const data = new Float32Array(W * H * 4);

  const top = new THREE.Color(mood.skyTop ?? 0x2d6fb5);
  const bottom = new THREE.Color(mood.skyBottom ?? 0xbcd7e8);
  const sun = new THREE.Color(mood.sunColor ?? 0xfff1d8);
  const ground = new THREE.Color(mood.hemiGround ?? 0x4b5540);
  const c = new THREE.Color();

  for (let y = 0; y < H; y++) {
    // Equirectangular: v maps to polar angle, u to azimuth.
    const phi = ((y + 0.5) / H) * Math.PI;
    const dy = Math.cos(phi);
    const sinPhi = Math.sin(phi);
    for (let x = 0; x < W; x++) {
      const theta = ((x + 0.5) / W) * Math.PI * 2;
      const dx = sinPhi * Math.cos(theta);
      const dz = sinPhi * Math.sin(theta);

      const h = Math.min(Math.max(dy * 0.5 + 0.5, 0), 1);
      c.copy(bottom).lerp(top, Math.pow(h, 0.65));

      // Below the horizon the probe sees the ground, not sky, or every underside
      // reflects blue.
      if (dy < 0) c.lerp(ground, Math.min(-dy * 2.2, 0.85));

      const dot = Math.max(dx * sunDirection.x + dy * sunDirection.y + dz * sunDirection.z, 0);
      const glow = Math.pow(dot, 40) * 6 + Math.pow(dot, 5) * 0.25;

      const o = (y * W + x) * 4;
      data[o] = c.r + sun.r * glow;
      data[o + 1] = c.g + sun.g * glow;
      data[o + 2] = c.b + sun.b * glow;
      data[o + 3] = 1;
    }
  }

  const equirect = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.colorSpace = THREE.LinearSRGBColorSpace;
  equirect.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const target = pmrem.fromEquirectangular(equirect);
  pmrem.dispose();
  equirect.dispose();
  return target.texture;
}
