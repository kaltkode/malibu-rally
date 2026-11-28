/**
 * Wheel dust and spray (FR-RND-34).
 *
 * A fixed pool of points recycled round-robin: no allocation per emission, and a hard
 * ceiling on cost regardless of how badly the player is driving.
 */

import * as THREE from 'three';

const POOL = 900;
const LIFETIME = 1.1; // seconds

export class DustSystem {
  constructor(color = 0xbfae92) {
    this.positions = new Float32Array(POOL * 3);
    this.ages = new Float32Array(POOL).fill(LIFETIME * 2);
    this.velocities = new Float32Array(POOL * 3);
    this.sizes = new Float32Array(POOL);
    this.cursor = 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));
    this.alphas = new Float32Array(POOL);
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        // Pixels per metre at one metre from the camera. Set per frame from the viewport
        // height and field of view so a particle's size means metres, not pixels, and so
        // the cloud looks the same at any resolution.
        uScale: { value: 400 },
      },
      vertexShader: /* glsl */ `
        attribute float size;
        attribute float alpha;
        uniform float uScale;
        varying float vAlpha;
        void main() {
          vAlpha = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(size * uScale / max(-mv.z, 0.1), 1.0, 90.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float r = dot(d, d);
          if (r > 0.25) discard;
          float soft = 1.0 - smoothstep(0.05, 0.25, r);
          gl_FragColor = vec4(uColor, vAlpha * soft * 0.42);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.name = 'dust';
    this.geometry = geo;
  }

  setColor(hex) {
    this.points.material.uniforms.uColor.value.setHex(hex);
  }

  /** Recompute the metres-to-pixels factor from the current camera and viewport. */
  setProjection(viewportHeight, fovDegrees) {
    const fov = (fovDegrees * Math.PI) / 180;
    this.points.material.uniforms.uScale.value = viewportHeight / (2 * Math.tan(fov / 2));
  }

  /**
   * Emit from one wheel.
   * @param {{x:number,y:number,z:number}} contact
   * @param {number} amount 0..1, driven by slip speed and surface looseness
   * @param {number} rand   deterministic jitter source in [0,1)
   */
  emit(contact, amount, rand) {
    if (amount <= 0.02) return;
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % POOL;
    const o = i * 3;
    this.positions[o] = contact.x + (rand - 0.5) * 0.4;
    this.positions[o + 1] = contact.y + 0.08;
    this.positions[o + 2] = contact.z + (rand - 0.5) * 0.4;
    this.velocities[o] = (rand - 0.5) * 2.2;
    this.velocities[o + 1] = 0.7 + rand * 1.6 * amount;
    this.velocities[o + 2] = (0.5 - rand) * 2.2;
    // Metres across, not pixels: roughly a knee-high puff that grows as it drifts.
    this.sizes[i] = 0.28 + rand * 0.85 * amount;
    this.ages[i] = 0;
  }

  update(dt) {
    const pos = this.positions;
    const vel = this.velocities;
    for (let i = 0; i < POOL; i++) {
      if (this.ages[i] >= LIFETIME) {
        this.alphas[i] = 0;
        continue;
      }
      this.ages[i] += dt;
      const o = i * 3;
      pos[o] += vel[o] * dt;
      pos[o + 1] += vel[o + 1] * dt;
      pos[o + 2] += vel[o + 2] * dt;
      vel[o] *= 1 - 1.6 * dt;
      vel[o + 1] = vel[o + 1] * (1 - 1.1 * dt) - 0.35 * dt;
      vel[o + 2] *= 1 - 1.6 * dt;
      const t = this.ages[i] / LIFETIME;
      this.alphas[i] = t >= 1 ? 0 : (1 - t) * (1 - t);
      this.sizes[i] *= 1 + 0.75 * dt;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.alpha.needsUpdate = true;
    this.geometry.attributes.size.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.points.material.dispose();
  }
}
