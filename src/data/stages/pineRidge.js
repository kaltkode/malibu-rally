/**
 * Pine Ridge — fast, flowing forest gravel. The stage you learn the car on.
 * Pure data (FR-TRK-42): no three.js types, no imports with side effects.
 */
export default {
  id: 'pine-ridge',
  name: 'Pine Ridge',
  blurb: 'Fast forest gravel. Long sweepers, blind crests, very few excuses.',
  seed: 1337,

  terrain: {
    size: 1024,
    resolution: 257,
    amplitude: 34,
    featureSize: 360,
    octaves: 5,
    gain: 0.5,
    lacunarity: 2,
    ridged: 0,
  },

  road: { smoothWindow: 11, maxGradient: 0.11, maxCutFill: 13 },
  offTrackSurface: 'grass',
  shoulder: 6,
  checkpoints: 4,

  mood: {
    skyTop: 0x2d6fb5,
    skyBottom: 0xbcd7e8,
    sunColor: 0xfff1d8,
    sunIntensity: 2.6,
    hemiSky: 0x9fc4e6,
    hemiGround: 0x4b5540,
    sunAzimuth: 0.9,
    sunElevation: 0.55,
    fogColor: 0xb6cdd9,
    fogDensity: 0.0021,
  },

  scenery: { treeDensity: 1.0, rockDensity: 0.35, treeType: 'pine' },

  controlPoints: [
    { x: -440, z: -390, width: 10, surface: 'gravel' },
    { x: -350, z: -360, width: 10, surface: 'gravel' },
    { x: -260, z: -392, width: 10, surface: 'gravel' },
    { x: -170, z: -420, width: 10, surface: 'gravel' },
    { x: -80, z: -400, width: 10.5, surface: 'gravel' },
    { x: 10, z: -362, width: 11, surface: 'gravel' },
    { x: 100, z: -350, width: 11, surface: 'gravel' },
    { x: 190, z: -372, width: 10, surface: 'gravel' },
    { x: 280, z: -405, width: 9.5, surface: 'gravel' },
    { x: 360, z: -400, width: 9, surface: 'gravel' },
    { x: 420, z: -355, width: 8.5, surface: 'gravel' },
    { x: 455, z: -290, width: 8, surface: 'gravel' },
    { x: 450, z: -220, width: 8, surface: 'gravel' },
    { x: 410, z: -168, width: 8.5, surface: 'gravel' },
    { x: 350, z: -140, width: 9.5, surface: 'gravel' },
    { x: 270, z: -118, width: 10.5, surface: 'gravel' },
    { x: 180, z: -130, width: 11, surface: 'gravel' },
    { x: 90, z: -158, width: 11, surface: 'gravel' },
    { x: 0, z: -170, width: 10.5, surface: 'gravel' },
    { x: -90, z: -150, width: 10, surface: 'gravel' },
    { x: -180, z: -120, width: 10, surface: 'gravel' },
    { x: -270, z: -118, width: 10, surface: 'gravel' },
    { x: -355, z: -142, width: 9.5, surface: 'gravel' },
    { x: -425, z: -180, width: 9, surface: 'gravel' },
  ],
};
