/**
 * Paleta del Mundo 3D de la piel Gurú: Amiga Workbench 1.3 (azul #0055AA, blanco, negro y naranja #FF8800). El rojo
 * solo sale en el fallo (rejilla roja del suelo y recuadro del Guru Meditation). Los valores salen de `tokens.css`.
 */
import { UNIX_WORLD, type WorldPalette } from '../unix/world-palette.ts';

const BLUE = 0x0055aa;
const WHITE = 0xffffff;
const BLACK = 0x000000;
const ORANGE = 0xff8800;
const RED = 0xff0000;

export const GURU_WORLD: WorldPalette = {
  ...UNIX_WORLD,
  form: 'guru',
  clear: BLUE,
  hemiSky: WHITE,
  hemiGround: WHITE,
  sun: BLACK,
  floor: BLUE,
  gridMajor: BLACK,
  gridMinor: BLACK,
  gridErrorMajor: RED,
  gridErrorMinor: BLACK,
  edgeSoft: WHITE,
  edgeActive: ORANGE,
  wire: WHITE,
  path: WHITE,
  packet: ORANGE,
  file: ORANGE,
  plaza: BLACK,
  rootSlab: BLACK,
  projectSlab: BLUE,
  towerBase: BLACK,
  body: WHITE,
  bodyActive: ORANGE,
  bodyError: RED,
  cap: { idle: WHITE, busy: ORANGE, waiting: ORANGE, ended: WHITE, interrupted: RED, starting: ORANGE },
  moodAccent: { idle: WHITE, running: ORANGE, waiting: ORANGE, ok: WHITE, error: RED },
  agentBody: { working: BLACK, waiting: BLACK, failed: BLACK, done: BLACK, stopped: BLACK },
  agentCap: { working: ORANGE, waiting: ORANGE, failed: RED, done: WHITE, stopped: WHITE },
  moreBody: BLACK,
  moreCap: ORANGE,
  desk: [BLACK, BLUE, WHITE, BLACK],
  skins: [WHITE, WHITE, WHITE, WHITE],
  hairs: [BLACK, BLACK, BLACK, BLACK],
  rootLabel: 'Workbench',
  rootLabelY: 1.95,
  fog: [18, 40],
  light: { hemi: Math.PI, sun: 0 },
  grid: { divisions: 24, visible: false },
};
