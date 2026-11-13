/**
 * Paleta del Mundo 3D de la piel Bitácora: campamento de exploradores bajo una noche estelar. Los colores salen de
 * `tokens.css` (noche, brasa, oro, turquesa, estrella, papel y madera) pasados a hex porque three no lee OKLCH.
 */
import type { WorldPalette } from '../unix/world-palette.ts';

/** Horizonte y niebla: el índigo más claro de la noche, para que el suelo se funda con el cielo lejano. */
const HORIZON = 0x16123a;

export const BITACORA_WORLD: WorldPalette = {
  form: 'bitacora',
  clear: HORIZON,
  hemiSky: 0x8a9ee6,
  hemiGround: 0x6a4630,
  sun: 0xc2ccff,
  floor: 0x151a38,
  gridMajor: 0x56507c,
  gridMinor: 0x25214a,
  gridErrorMajor: 0xff6a5f,
  gridErrorMinor: 0x4f1a2c,
  edgeSoft: 0xc9a46a,
  edgeActive: 0xf6eed8,
  wire: 0xd4522a,
  path: 0xffba67,
  packet: 0xf6eed8,
  file: 0xf1d9a0,
  plaza: 0x2a1e18,
  rootSlab: 0x3a2a1c,
  projectSlab: 0x4a3524,
  towerBase: 0x3a2a1c,
  body: 0x7a5234,
  bodyActive: 0x9a6a3a,
  bodyError: 0xa0432c,
  cap: { idle: 0xa9c4e8, busy: 0xff9d36, waiting: 0xfaca4b, ended: 0x6ad895, interrupted: 0xff6a5f, starting: 0x65d2d2 },
  moodAccent: { idle: 0xa9c4e8, running: 0xff9d36, waiting: 0xfaca4b, ok: 0x6ad895, error: 0xff6a5f },
  agentBody: { working: 0xb8761f, waiting: 0x8a6a20, failed: 0x8a2f26, done: 0x2c5a48, stopped: 0x2a2a44 },
  agentCap: { working: 0xff9d36, waiting: 0xfaca4b, failed: 0xff6a5f, done: 0x6ad895, stopped: 0x8f9ac0 },
  moreBody: 0x5a4632,
  moreCap: 0xf6eed8,
  desk: [0x2a1e18, 0x3d2c20, 0x55402e, 0x1c1410],
  skins: [0xf0b994, 0xc98962, 0x9b6549, 0xe0a77f],
  hairs: [0x2a1c14, 0x4a3020, 0x76533e, 0x1f2637],
  rootLabel: 'CAMPAMENTO',
  rootLabelY: 2.35,
  fog: [15, 54],
  light: { hemi: 2.1, sun: 1.9 },
  grid: { divisions: 48, visible: true },
};
