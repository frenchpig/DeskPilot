/**
 * Paleta del Mundo 3D de la piel Pestaña Amarilla: el escritorio de BeOS R5 visto desde arriba. Los colores salen de los
 * primitivos `--be-*` de `tokens.css` (su equivalente sRGB en hexadecimal): escritorio azul #336699, ventanas gris
 * #D8D8D8 con biseles y la pestaña amarilla #FFCB00 como único acento.
 */
import type { WorldPalette } from '../unix/world-palette.ts';

/** Colores BeOS compartidos por todos los módulos del mundo. */
export const BE = {
  desk: 0x336699,
  deskLo: 0x2a5584,
  deskHi: 0x4a7fb3,
  sky: 0x17375c,
  yellow: 0xffcb00,
  yellowLo: 0xb38d00,
  yellowHi: 0xfff0a8,
  tabIdle: 0xece3b8,
  mint: 0x8fe8bd,
  red: 0xb3231c,
  redHi: 0xff5a4a,
  face: 0xd8d8d8,
  hi: 0xf2f2f2,
  white: 0xffffff,
  shade: 0x808080,
  dark: 0x4a4a4a,
  black: 0x0b0b0b,
  field: 0xfafafa,
  blue: 0x184687,
  ledOn: 0x16a34a,
  ledWarn: 0xe0a000,
  ledErr: 0xe0382c,
  ledOff: 0x3a3f46,
} as const;

/** Paleta del mundo Pestana. */
export const PESTANA_WORLD: WorldPalette = {
  form: 'pestana',
  clear: BE.desk,
  hemiSky: 0xffffff,
  hemiGround: 0x2a4f7a,
  sun: 0xfff4d6,
  floor: BE.desk,
  gridMajor: 0x4f84b8,
  gridMinor: 0x3a6fa4,
  gridErrorMajor: 0xe0584a,
  gridErrorMinor: 0x8a2a26,
  edgeSoft: 0x24507d,
  edgeActive: BE.yellow,
  wire: BE.yellowHi,
  path: BE.white,
  packet: BE.yellow,
  file: BE.yellowHi,
  plaza: 0x2c5a8a,
  rootSlab: BE.face,
  projectSlab: BE.face,
  towerBase: 0x2b5a8c,
  body: BE.face,
  bodyActive: BE.hi,
  bodyError: 0xe6b4b0,
  cap: { idle: BE.tabIdle, busy: BE.yellow, waiting: 0xffa21a, ended: BE.mint, interrupted: BE.redHi, starting: BE.yellowHi },
  moodAccent: { idle: BE.tabIdle, running: BE.yellow, waiting: 0xffa21a, ok: BE.mint, error: BE.redHi },
  agentBody: { working: 0x2f6aa0, waiting: 0x8a6a10, failed: BE.red, done: 0x24507d, stopped: 0x2a4f7a },
  agentCap: { working: BE.yellow, waiting: 0xffa21a, failed: BE.redHi, done: BE.mint, stopped: BE.tabIdle },
  moreBody: BE.shade,
  moreCap: BE.yellow,
  desk: [BE.face, BE.hi, 0xbebebe, BE.shade],
  skins: [0xf0b994, 0xc98962, 0x9b6549, 0xe0a77f],
  hairs: [0x182c50, 0x38252d, 0x76533e, 0x1f2637],
  rootLabel: 'BeBox',
  rootLabelY: 1.75,
  fog: [20, 54],
  light: { hemi: 1.5, sun: 1.7 },
  grid: { divisions: 48, visible: true },
};
