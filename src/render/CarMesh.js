/**
 * The car: a 1976 Chevelle Malibu Classic coupe, built procedurally from primitives and
 * extruded profiles. No model files (FR-RND-30).
 *
 * Modelled from the three-view photo reference in `specs/reference/chevelle.jpg`:
 * long bonnet and short deck, formal coupe roofline under a white vinyl top, heavy chrome
 * bumpers front and rear, stacked rectangular headlights flanking a full-width grille,
 * amber side markers on the front wings, and rally wheels with chrome trim rings and
 * whitewall tyres.
 *
 * Local space has its origin at the centre of mass, so the ground sits at
 * `-(comHeight)` and the wheel centres at `suspensionAttachY - suspensionLength`.
 * Forward is -Z, right is +X, up is +Y.
 */

import * as THREE from 'three';
import { staticSuspensionLength } from '../core/vehicle.js';

/* ------------------------------------------------------------------ palette */

const PAINT = 0x6d211c;       // dark maroon metallic
const VINYL = 0xe6e2d8;       // white vinyl roof
const CHROME = 0xc9ced6;
const GLASS = 0x6d8496;
const INTERIOR = 0x2b2522;
const GRILLE = 0x23262b;
const TYRE = 0x15161a;
const WHITEWALL = 0xe4e1d9;
const GHOST_TINT = 0x7fd4ff;

/* ------------------------------------------------------------------ geometry constants */

/** Body silhouette, in metres relative to the centre of mass. */
const BODY = {
  nose: -2.5,
  tail: 2.5,
  halfWidth: 0.975,
  sill: -0.42,   // 0.16 m of ground clearance
  belt: 0.345,   // 0.925 m above the ground: a low beltline and a lot of glass
  hood: 0.325,
  roof: 0.8,     // 1.38 m overall height
  bumperFront: -2.665,
  bumperRear: 2.665,
};

/**
 * Side-panel profile: the full body silhouette with both wheel arches cut into the
 * bottom edge. Extruding this as a thin panel on each side is what gives the car real
 * arches with the wheels visible inside them, rather than a solid slab.
 */
function buildSideProfile(frontAxleZ, rearAxleZ, wheelCentreY) {
  // Tight arches: a real car leaves only 60–80 mm around the tyre, and a looser opening
  // immediately reads as a toy.
  const frontArch = 0.415;
  const rearArch = 0.4;
  const s = new THREE.Shape();

  // bottom edge, nose to tail, up and over each arch
  s.moveTo(-2.42, BODY.sill);
  s.lineTo(frontAxleZ - frontArch, BODY.sill);
  s.lineTo(frontAxleZ - frontArch, wheelCentreY);
  s.absarc(frontAxleZ, wheelCentreY, frontArch, Math.PI, 0, true);
  s.lineTo(frontAxleZ + frontArch, BODY.sill);
  s.lineTo(rearAxleZ - rearArch, BODY.sill);
  s.lineTo(rearAxleZ - rearArch, wheelCentreY);
  s.absarc(rearAxleZ, wheelCentreY, rearArch, Math.PI, 0, true);
  s.lineTo(rearAxleZ + rearArch, BODY.sill);
  s.lineTo(2.42, BODY.sill);

  // tail panel
  s.lineTo(BODY.tail, -0.22);
  s.lineTo(BODY.tail, 0.17);
  s.lineTo(2.46, 0.29);
  s.lineTo(2.34, 0.33);

  // deck, beltline, bonnet — the long-bonnet / short-deck proportion
  s.lineTo(1.95, 0.335);
  s.lineTo(1.56, BODY.belt);
  s.lineTo(0.6, BODY.belt);
  s.lineTo(-0.2, BODY.belt);
  s.lineTo(-0.8, BODY.belt);
  s.lineTo(-0.92, BODY.hood);
  s.lineTo(-1.7, BODY.hood);
  s.lineTo(-2.28, 0.315);
  s.lineTo(-2.44, 0.27);

  // nose
  s.lineTo(BODY.nose, 0.16);
  s.lineTo(BODY.nose, -0.2);
  s.closePath();
  return s;
}

/**
 * The vinyl roof panel, spanning the full cabin width from the screen header back to the
 * start of the sail. The glasshouse is built as a frame — roof, pillars and sails — with
 * the screens, side glass and backlight filled in as separate transparent panes, so you
 * can see into the car (FR-RND-38).
 */
function buildRoofProfile() {
  const s = new THREE.Shape();
  s.moveTo(-0.26, 0.79);
  s.lineTo(0.6, 0.825);
  s.lineTo(1.02, 0.8);
  s.lineTo(0.98, 0.745);
  s.lineTo(0.6, 0.77);
  s.lineTo(-0.22, 0.735);
  s.closePath();
  return s;
}

/** The vinyl-covered sail panel: the wide C-pillar either side of the rear window. */
function buildSailProfile() {
  const s = new THREE.Shape();
  s.moveTo(0.95, 0.79);
  s.lineTo(1.56, BODY.belt);
  s.lineTo(1.3, BODY.belt);
  s.lineTo(0.92, 0.735);
  s.closePath();
  return s;
}

/** The A-pillar, framing the windscreen. */
function buildAPillarProfile() {
  const s = new THREE.Shape();
  s.moveTo(-0.82, BODY.belt);
  s.lineTo(-0.26, 0.78);
  s.lineTo(-0.16, 0.73);
  s.lineTo(-0.72, BODY.belt);
  s.closePath();
  return s;
}

/** The side opening: door glass plus rear quarter light, as one pane. */
function buildSideGlassProfile() {
  const s = new THREE.Shape();
  s.moveTo(-0.7, 0.37);
  s.lineTo(-0.24, 0.745);
  s.lineTo(0.92, 0.765);
  s.lineTo(0.97, 0.37);
  s.closePath();
  return s;
}

/**
 * A flat glass pane spanning from (z0, y0) to (z1, y1) in the car's side profile,
 * `width` across. Returns a box rotated so its long axis follows the glass line.
 */
function glassPane(width, z0, y0, z1, y1, thickness = 0.022) {
  const dz = z1 - z0;
  const dy = y1 - y0;
  const length = Math.hypot(dz, dy);
  const geo = new THREE.BoxGeometry(width, length, thickness);
  geo.rotateX(Math.atan2(dz, dy));
  geo.translate(0, (y0 + y1) / 2, (z0 + z1) / 2);
  return geo;
}

/**
 * Extrude a profile drawn in (z, y) across the car's width.
 *
 * `ExtrudeGeometry` builds in XY and pushes along +Z, so the result is rotated to put the
 * profile in the car's ZY plane with the extrusion running along X, then shifted so the
 * slab's outer face lands at `outerX`.
 */
function extrudeAcross(shape, thickness, outerX, bevel = 0.012) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(thickness - 2 * bevel, 0.001),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 14,
  });
  geo.rotateY(-Math.PI / 2);
  geo.translate(outerX, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

/* ------------------------------------------------------------------ the mesh */

export class CarMesh {
  /**
   * @param {object} spec the car spec
   * @param {{ghost?:boolean}} [opts] a ghost is translucent and casts no shadow (FR-GHO-06)
   */
  constructor(spec, { ghost = false } = {}) {
    this.spec = spec;
    this.isGhost = ghost;
    this.group = new THREE.Group();
    this.group.name = ghost ? 'ghost-car' : 'car';
    this._disposables = [];

    const soft = ghost ? { transparent: true, opacity: 0.3, depthWrite: false } : {};
    const tint = (hex) => (ghost ? GHOST_TINT : hex);

    const mat = {
      paint: new THREE.MeshStandardMaterial({
        color: tint(PAINT), roughness: 0.34, metalness: 0.42, ...soft,
      }),
      vinyl: new THREE.MeshStandardMaterial({
        color: tint(VINYL), roughness: 0.88, metalness: 0.0, ...soft,
      }),
      chrome: new THREE.MeshStandardMaterial({
        color: tint(CHROME), roughness: 0.16, metalness: 0.95, ...soft,
      }),
      glass: new THREE.MeshStandardMaterial({
        color: tint(GLASS),
        roughness: 0.05,
        metalness: 0.0,
        transparent: true,
        opacity: ghost ? 0.2 : 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      interior: new THREE.MeshStandardMaterial({
        color: tint(INTERIOR), roughness: 0.92, metalness: 0.03, ...soft,
      }),
      grille: new THREE.MeshStandardMaterial({
        color: tint(GRILLE), roughness: 0.55, metalness: 0.7, ...soft,
      }),
      tyre: new THREE.MeshStandardMaterial({ color: TYRE, roughness: 0.95, ...soft }),
      whitewall: new THREE.MeshStandardMaterial({ color: WHITEWALL, roughness: 0.75, ...soft }),
      lamp: new THREE.MeshStandardMaterial({
        color: 0xfff4de, emissive: 0xfff0c8, emissiveIntensity: 0.5, roughness: 0.2, ...soft,
      }),
      amber: new THREE.MeshStandardMaterial({
        color: 0xd97a16, emissive: 0x8a4406, emissiveIntensity: 0.6, roughness: 0.3, ...soft,
      }),
    };
    this.mat = mat;
    this.brakeLightMaterial = new THREE.MeshStandardMaterial({
      color: 0x9c1711, emissive: 0x5a0a06, emissiveIntensity: 1, roughness: 0.28, ...soft,
    });

    const hb = spec.wheelbase / 2;
    const wheelCentreY = spec.suspensionAttachY - staticSuspensionLength(spec);

    const body = new THREE.Group();
    const add = (geo, material, name) => {
      const m = new THREE.Mesh(geo, material);
      m.name = name ?? '';
      body.add(m);
      this._disposables.push(geo);
      return m;
    };
    const box = (w, h, d, x, y, z, material, name) =>
      add(new THREE.BoxGeometry(w, h, d), material, name).position.set(x, y, z);

    /* -------- shell ---------------------------------------------------- */

    const profile = buildSideProfile(-hb, hb, wheelCentreY);
    add(extrudeAcross(profile, 0.13, BODY.halfWidth), mat.paint, 'side-right');
    add(extrudeAcross(profile, 0.13, -BODY.halfWidth + 0.13), mat.paint, 'side-left');

    // Core block between the panels so the car is not see-through, kept inboard of the
    // wheels so the arches stay open.
    box(1.28, 0.74, 4.82, 0, -0.03, 0, mat.paint, 'core');

    // Bonnet and deck close the top between the side panels.
    box(1.92, 0.07, 1.56, 0, 0.29, -1.63, mat.paint, 'bonnet');
    box(1.92, 0.07, 0.92, 0, 0.3, 1.98, mat.paint, 'deck');
    box(1.92, 0.1, 0.12, 0, 0.29, -0.86, mat.paint, 'cowl');

    // Front and rear fascias close the ends.
    box(1.9, 0.52, 0.1, 0, 0.03, -2.47, mat.paint, 'nose-panel');
    box(1.9, 0.54, 0.1, 0, 0.04, 2.47, mat.paint, 'tail-panel');

    /* -------- glasshouse ------------------------------------------------ */

    // Frame first: roof, sails and pillars are solid; everything between them is glass.
    add(extrudeAcross(buildRoofProfile(), 1.74, 0.87), mat.vinyl, 'roof');
    add(extrudeAcross(buildSailProfile(), 0.3, 0.87), mat.vinyl, 'sail-right');
    add(extrudeAcross(buildSailProfile(), 0.3, -0.57), mat.vinyl, 'sail-left');
    add(extrudeAcross(buildAPillarProfile(), 0.085, 0.862), mat.paint, 'a-pillar-right');
    add(extrudeAcross(buildAPillarProfile(), 0.085, -0.777), mat.paint, 'a-pillar-left');
    for (const sx of [-1, 1]) {
      box(0.05, 0.42, 0.07, sx * 0.835, 0.555, 0.3, mat.paint, 'b-pillar');
      box(0.035, 0.045, 2.3, sx * 0.862, 0.342, 0.35, mat.chrome, 'drip-rail');
    }

    // Interior, visible through the glass: without it you would see straight through the
    // car to the road beyond.
    box(1.45, 0.13, 0.26, 0, 0.4, -0.7, mat.interior, 'dash');
    box(1.2, 0.05, 0.44, 0, 0.36, 1.14, mat.interior, 'parcel-shelf');
    box(1.24, 0.28, 0.09, 0, 0.47, 0.78, mat.interior, 'rear-seat-back');
    box(1.24, 0.08, 0.34, 0, 0.375, 0.59, mat.interior, 'rear-seat-base');
    for (const sx of [-1, 1]) {
      box(0.42, 0.34, 0.09, sx * 0.33, 0.5, 0.14, mat.interior, 'seat-back');
      box(0.42, 0.08, 0.4, sx * 0.33, 0.375, -0.07, mat.interior, 'seat-base');
    }
    const wheelRim = new THREE.TorusGeometry(0.16, 0.015, 7, 18);
    wheelRim.rotateX(-0.42);
    wheelRim.translate(-0.33, 0.52, -0.55);
    add(wheelRim, mat.interior, 'steering-wheel');

    // Glazing. Transparent panes fill the openings the frame leaves.
    add(glassPane(1.5, -0.8, BODY.belt, -0.22, 0.77), mat.glass, 'windscreen');
    add(glassPane(1.14, 1.5, BODY.belt, 1.0, 0.775), mat.glass, 'rear-window');
    add(extrudeAcross(buildSideGlassProfile(), 0.022, 0.845, 0), mat.glass, 'side-glass-right');
    add(extrudeAcross(buildSideGlassProfile(), 0.022, -0.823, 0), mat.glass, 'side-glass-left');

    /* -------- front: grille, lights, bumper ----------------------------- */

    box(1.78, 0.27, 0.05, 0, 0.075, -2.535, mat.chrome, 'grille-surround');
    box(0.94, 0.21, 0.04, 0, 0.075, -2.55, mat.grille, 'grille-mesh');
    box(0.03, 0.23, 0.05, 0, 0.075, -2.555, mat.chrome, 'grille-divider');

    // stacked rectangular headlights, two per side, outboard of the grille
    for (const sx of [-1, 1]) {
      for (const [dy, h] of [[0.145, 0.085], [0.015, 0.085]]) {
        box(0.3, h, 0.04, sx * 0.59, dy, -2.555, mat.lamp, 'headlight');
      }
      box(0.26, 0.07, 0.04, sx * 0.59, -0.06, -2.545, mat.amber, 'indicator');
    }

    // heavy chrome bumper with the period bumper guards
    box(1.94, 0.17, 0.14, 0, -0.06, -2.6, mat.chrome, 'bumper-front');
    for (const sx of [-1, 1]) {
      box(0.1, 0.3, 0.17, sx * 0.3, 0.0, -2.615, mat.chrome, 'bumper-guard-front');
    }

    /* -------- rear: lamps and bumper ------------------------------------ */

    for (const sx of [-1, 1]) {
      box(0.62, 0.16, 0.04, sx * 0.52, 0.135, 2.535, this.brakeLightMaterial, 'taillight');
    }
    box(0.44, 0.13, 0.04, 0, 0.135, 2.535, mat.chrome, 'plate');
    box(1.94, 0.17, 0.14, 0, -0.04, 2.6, mat.chrome, 'bumper-rear');
    for (const sx of [-1, 1]) {
      box(0.1, 0.3, 0.17, sx * 0.3, 0.02, 2.615, mat.chrome, 'bumper-guard-rear');
    }
    this.brakeLights = body.children.filter((c) => c.name === 'taillight');

    // Dual pipes, as on the reference car.
    for (const sx of [-1, 1]) {
      const pipe = new THREE.CylinderGeometry(0.05, 0.056, 0.44, 14);
      pipe.rotateX(Math.PI / 2);
      pipe.translate(sx * 0.4, -0.235, 2.47);
      add(pipe, mat.chrome, 'exhaust');

      const tip = new THREE.CylinderGeometry(0.04, 0.04, 0.06, 12);
      tip.rotateX(Math.PI / 2);
      tip.translate(sx * 0.4, -0.235, 2.67);
      add(tip, mat.grille, 'exhaust-tip');
    }

    /* -------- side detail ----------------------------------------------- */

    for (const sx of [-1, 1]) {
      const x = sx * 0.984;
      // beltline and rocker brightwork
      box(0.02, 0.032, 4.6, x, 0.3, 0.0, mat.chrome, 'belt-trim');
      box(0.016, 0.028, 2.02, x, -0.402, 0.0, mat.chrome, 'rocker-trim');
      // amber side markers on the wings, as in the reference
      box(0.02, 0.12, 0.055, x, 0.0, -0.98, mat.amber, 'marker-front');
      box(0.02, 0.1, 0.05, x, 0.02, 1.98, mat.amber, 'marker-rear');
      // chrome arch lips
      for (const [axleZ, radius] of [[-hb, 0.427], [hb, 0.412]]) {
        const torus = new THREE.TorusGeometry(radius, 0.016, 6, 22, Math.PI);
        torus.rotateY(Math.PI / 2);
        torus.translate(x, wheelCentreY, axleZ);
        add(torus, mat.chrome, 'arch-lip');
      }
      // door mirror
      box(0.06, 0.09, 0.14, sx * 1.03, 0.37, -0.68, mat.chrome, 'mirror');
    }

    body.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = !ghost;
      o.receiveShadow = !ghost;
      // A transparent pane casting a solid shadow reads as a black panel on the ground.
      if (o.material === mat.glass) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    this.chassis = body;
    this.group.add(body);

    /* -------- wheels ----------------------------------------------------- */

    this.wheelGroups = [];
    const w = spec.wheel;
    const wheelParts = this._buildWheelGeometry(w);
    for (let i = 0; i < 4; i++) {
      const steerGroup = new THREE.Group();
      const spinGroup = new THREE.Group();
      for (const { geo, material } of wheelParts) {
        const m = new THREE.Mesh(geo, material);
        m.castShadow = !ghost;
        spinGroup.add(m);
      }
      steerGroup.add(spinGroup);
      this.group.add(steerGroup);
      this.wheelGroups.push({ steerGroup, spinGroup });
    }
  }

  /** Rally wheel: whitewall tyre, chrome trim ring, slotted centre. Axis along X. */
  _buildWheelGeometry(w) {
    const parts = [];
    const push = (geo, material) => {
      geo.rotateZ(Math.PI / 2);
      this._disposables.push(geo);
      parts.push({ geo, material });
    };

    push(new THREE.CylinderGeometry(w.radius, w.radius, w.width, 22), this.mat.tyre);
    // Nested discs of decreasing radius, each slightly proud of the last, leave visible
    // rings: black tread, then a narrow whitewall stripe, then the wheel face.
    push(
      new THREE.CylinderGeometry(w.radius * 0.78, w.radius * 0.78, w.width + 0.008, 22),
      this.mat.whitewall,
    );
    push(
      new THREE.CylinderGeometry(w.radius * 0.7, w.radius * 0.7, w.width + 0.016, 20),
      this.mat.chrome,
    );
    push(
      new THREE.CylinderGeometry(w.radius * 0.22, w.radius * 0.22, w.width + 0.028, 14),
      this.mat.chrome,
    );

    // Slots in the wheel face, so the rotation actually reads at speed.
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const slot = new THREE.BoxGeometry(0.065, 0.085, w.width + 0.024);
      slot.translate(Math.cos(a) * w.radius * 0.4, Math.sin(a) * w.radius * 0.4, 0);
      slot.rotateZ(a);
      this._disposables.push(slot);
      parts.push({ geo: slot, material: this.mat.grille });
    }
    return parts;
  }

  /**
   * Pose the car from a physics state snapshot.
   *
   * @param {{position:object, orientation:object, wheels:Array<object>}} state
   * @param {{brake?:number}} [extra]
   */
  applyState(state, extra = {}) {
    const { position, orientation } = state;
    this.group.position.set(position.x, position.y, position.z);
    this.group.quaternion.set(orientation.x, orientation.y, orientation.z, orientation.w);

    const spec = this.spec;
    const hw = spec.trackWidth / 2;
    const hb = spec.wheelbase / 2;
    const ay = spec.suspensionAttachY;
    const layout = [
      [-hw, -hb],
      [hw, -hb],
      [-hw, hb],
      [hw, hb],
    ];

    for (let i = 0; i < 4; i++) {
      const w = state.wheels[i];
      const g = this.wheelGroups[i];
      // Suspension travel moves the wheel down from its mount (FR-RND-31).
      g.steerGroup.position.set(layout[i][0], ay - w.suspensionLength, layout[i][1]);
      g.steerGroup.rotation.y = w.steerAngle;
      g.spinGroup.rotation.x = w.spinAngle;
    }

    if (!this.isGhost && extra.brake !== undefined) {
      const on = extra.brake > 0.02;
      this.brakeLightMaterial.emissiveIntensity = on ? 7 : 0.55;
      this.brakeLightMaterial.emissive.setHex(on ? 0xff2a10 : 0x5a0a06);
    }
  }

  /** Pose a ghost from an interpolated position + orientation only. */
  applyPose(position, orientation) {
    this.group.position.set(position.x, position.y, position.z);
    this.group.quaternion.set(orientation.x, orientation.y, orientation.z, orientation.w);
  }

  dispose() {
    for (const geo of this._disposables) geo.dispose();
    for (const m of Object.values(this.mat)) m.dispose();
    this.brakeLightMaterial.dispose();
  }
}
