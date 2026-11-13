/**
 * Paleta del Mundo 3D de la piel Glass (Neo Wiwo): beige como mundo, azul como firma y lima como acción. Los valores
 * salen de `tokens.css` (`--wiwo-*`); los estados de fallo y espera usan versiones más vivas que los tokens de texto
 * porque aquí se pintan como luz, no como letra.
 */
import type { WorldPalette } from '../unix/world-palette.ts';

export const GLASS_WORLD: WorldPalette = {
  form: 'glass',
  clear: 0xeff0de,
  hemiSky: 0xfffffc,
  hemiGround: 0xc9caf5,
  sun: 0xfffbe8,
  floor: 0xf4f3ee,
  gridMajor: 0xcfd0f5,
  gridMinor: 0xe2e3d6,
  gridErrorMajor: 0xe8847c,
  gridErrorMinor: 0xf0c4be,
  edgeSoft: 0xd4d5c4,
  edgeActive: 0x4242ff,
  wire: 0x4242ff,
  path: 0xd8d8ff,
  packet: 0x3bff00,
  file: 0x6e6eff,
  plaza: 0xedefdd,
  rootSlab: 0xf4f3ee,
  projectSlab: 0xf4f3ee,
  towerBase: 0xf4f3ee,
  body: 0xd8d8ff,
  bodyActive: 0xb9b9ff,
  bodyError: 0xf0a8a0,
  cap: { idle: 0x6e6eff, busy: 0x3bff00, waiting: 0xf0a01a, ended: 0x2bb55a, interrupted: 0xe0463c, starting: 0x6e6eff },
  moodAccent: { idle: 0x6e6eff, running: 0x3bff00, waiting: 0xf0a01a, ok: 0x2bb55a, error: 0xe0463c },
  agentBody: { working: 0x6e6eff, waiting: 0xf0c27a, failed: 0xe8847c, done: 0xb9b9ff, stopped: 0xd4d5c4 },
  agentCap: { working: 0x3bff00, waiting: 0xf0a01a, failed: 0xe0463c, done: 0x2bb55a, stopped: 0x9a9ca0 },
  moreBody: 0xd8d8ff,
  moreCap: 0x4242ff,
  desk: [0xedefdd, 0xd8d8ff, 0xfffffc, 0xcfd0f5],
  skins: [0xf0b994, 0xc98962, 0x9b6549, 0xe0a77f],
  hairs: [0x292929, 0x4f504a, 0x76533e, 0x2525c8],
  rootLabel: 'Neo Wiwo',
  rootLabelY: 2.2,
  fog: [12, 34],
  light: { hemi: 1.5, sun: 1.3 },
  grid: { divisions: 24, visible: false },
};
