/**
 * Col de Ruisseau — mountain tarmac switchbacks. Narrow, steep, unforgiving.
 * The hairpin apexes are gravel-strewn, so the grip drops exactly where you need it.
 */
export default {
  id: 'col-de-ruisseau',
  name: 'Col de Ruisseau',
  blurb: 'Narrow mountain tarmac. Four hairpins, loose apexes, a long way down.',
  seed: 4242,

  terrain: {
    size: 1024,
    resolution: 257,
    amplitude: 115,
    featureSize: 255,
    octaves: 6,
    gain: 0.52,
    lacunarity: 2,
    ridged: 0.45,
  },

  road: { smoothWindow: 9, maxGradient: 0.12, maxCutFill: 12 },
  offTrackSurface: 'grass',
  // A narrow mountain road needs a *wider* graded verge than a wide one, not a narrower
  // one: with only 5 m of shoulder the carve leaves near-vertical cutting walls hard
  // against a 7.5 m carriageway, and the stage becomes a slot canyon nobody can drive.
  shoulder: 10,
  checkpoints: 4,

  mood: {
    skyTop: 0x3a74b8,
    skyBottom: 0xd9c9b0,
    sunColor: 0xffd9a8,
    sunIntensity: 2.9,
    hemiSky: 0x8fb0d8,
    hemiGround: 0x5a5244,
    hemiIntensity: 1.9,
    sunAzimuth: 2.4,
    sunElevation: 0.52,
    fogColor: 0xcdd6e0,
    fogDensity: 0.0016,
  },

  scenery: { treeDensity: 0.35, rockDensity: 1.0, treeType: 'fir' },

  controlPoints: [
    { x: -270, z: -450, width: 7.5, surface: 'tarmac' },
    { x: -170, z: -452, width: 7.5, surface: 'tarmac' },
    { x: -70, z: -448, width: 7.5, surface: 'tarmac' },
    { x: 40, z: -452, width: 7.5, surface: 'tarmac' },
    { x: 140, z: -455, width: 7, surface: 'tarmac' },
    { x: 215, z: -448, width: 7, surface: 'tarmac' },
    // hairpin 1
    { x: 272, z: -425, width: 7.5, surface: 'gravel' },
    { x: 292, z: -388, width: 8, surface: 'gravel' },
    { x: 272, z: -352, width: 7.5, surface: 'gravel' },
    { x: 215, z: -332, width: 7, surface: 'tarmac' },
    { x: 130, z: -324, width: 7, surface: 'tarmac' },
    { x: 30, z: -320, width: 7.5, surface: 'tarmac' },
    { x: -80, z: -322, width: 7.5, surface: 'tarmac' },
    { x: -180, z: -318, width: 7, surface: 'tarmac' },
    // hairpin 2
    { x: -248, z: -296, width: 7.5, surface: 'gravel' },
    { x: -270, z: -258, width: 8, surface: 'gravel' },
    { x: -248, z: -222, width: 7.5, surface: 'gravel' },
    { x: -180, z: -200, width: 7, surface: 'tarmac' },
    { x: -80, z: -192, width: 7, surface: 'tarmac' },
    { x: 30, z: -188, width: 7.5, surface: 'tarmac' },
    { x: 140, z: -192, width: 7.5, surface: 'tarmac' },
    { x: 220, z: -186, width: 7, surface: 'tarmac' },
    // hairpin 3
    { x: 278, z: -162, width: 7.5, surface: 'gravel' },
    { x: 298, z: -124, width: 8, surface: 'gravel' },
    { x: 276, z: -88, width: 7.5, surface: 'gravel' },
    { x: 215, z: -68, width: 7, surface: 'tarmac' },
    { x: 120, z: -58, width: 7, surface: 'tarmac' },
    { x: 15, z: -54, width: 7.5, surface: 'tarmac' },
    { x: -95, z: -58, width: 7.5, surface: 'tarmac' },
    { x: -195, z: -52, width: 7, surface: 'tarmac' },
    // hairpin 4
    { x: -262, z: -28, width: 7.5, surface: 'gravel' },
    { x: -283, z: 10, width: 8, surface: 'gravel' },
    { x: -260, z: 46, width: 7.5, surface: 'gravel' },
    { x: -190, z: 66, width: 7, surface: 'tarmac' },
    { x: -90, z: 74, width: 7, surface: 'tarmac' },
    { x: 20, z: 78, width: 7.5, surface: 'tarmac' },
    { x: 130, z: 74, width: 7.5, surface: 'tarmac' },
    { x: 230, z: 82, width: 8, surface: 'tarmac' },
  ],
};
