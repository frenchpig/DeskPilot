/**
 * Paleta del Mundo 3D de la piel Goo: taller de piedra pulida sobre carbón, mercurio y luz fría de lente.
 * Los valores salen de `tokens.css` (`--goo-*`): lente #5addeb, verde #5bdb91, ámbar #f9bb51, coral #ff8577, arcilla.
 */
import type { WorldPalette } from '../unix/world-palette.ts';

export const GOO_WORLD: WorldPalette = {
  form: 'goo',
  clear: 0x0b0b10,
  hemiSky: 0xbccbe8,
  hemiGround: 0x14141b,
  sun: 0xe8f2ff,
  floor: 0x121218,
  gridMajor: 0x2e3f48,
  gridMinor: 0x1c1c24,
  gridErrorMajor: 0x7a3a34,
  gridErrorMinor: 0x2e1a1a,
  edgeSoft: 0x2c6872,
  edgeActive: 0x5addeb,
  wire: 0x5addeb,
  path: 0xbdf3f8,
  packet: 0xf0f4fa,
  file: 0xc9ced8,
  plaza: 0x1b1b21,
  rootSlab: 0x24242b,
  projectSlab: 0x24242b,
  towerBase: 0x1b1b21,
  body: 0x8f98a8,
  bodyActive: 0xc9d2e0,
  bodyError: 0x8a6248,
  cap: {
    idle: 0xc5c7d0, busy: 0x5addeb, waiting: 0xf9bb51, ended: 0x5bdb91, interrupted: 0xff8577, starting: 0x9fd8e0,
  },
  moodAccent: {
    idle: 0xc5c7d0, running: 0x5addeb, waiting: 0xf9bb51, ok: 0x5bdb91, error: 0xff8577,
  },
  agentBody: {
    working: 0x4aa8b4, waiting: 0x9a7a30, failed: 0x7a4a3a, done: 0x3a4a52, stopped: 0x2a2a32,
  },
  agentCap: {
    working: 0x5addeb, waiting: 0xf9bb51, failed: 0xff8577, done: 0x5bdb91, stopped: 0xabadb8,
  },
  moreBody: 0x6c7480,
  moreCap: 0xebedf2,
  desk: [0x24242b, 0x313139, 0x3d3d47, 0x1b1b21],
  skins: [0xdfe4ee, 0xb8c0d0, 0x9aa5b8, 0xcfd6e2],
  hairs: [0x24242b, 0x313139, 0x1b1b21, 0x3d4a55],
  rootLabel: 'TALLER',
  rootLabelY: 2.2,
  fog: [16, 46],
  light: { hemi: 1.5, sun: 2 },
  grid: { divisions: 24, visible: true },
};
