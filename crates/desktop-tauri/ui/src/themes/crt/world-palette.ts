/**
 * Mundo CRT naranja: misma topología FSN, fósforo ámbar monocromo (preset `ambar` de la TUI).
 */
import type { WorldPalette } from '../unix/world-palette.ts';

/** Ámbar / negro tubo; acentos warn/danger del CRT. Formas: monitores + mainframe. */
export const CRT_WORLD: WorldPalette = {
  form: 'crt',
  clear: 0x0d0900,
  hemiSky: 0xffd48a,
  hemiGround: 0x1a1000,
  sun: 0xffe0a0,
  floor: 0x0a0700,
  gridMajor: 0xa87400,
  gridMinor: 0x3a2800,
  gridErrorMajor: 0xff6a45,
  gridErrorMinor: 0x4a1808,
  edgeSoft: 0xa87400,
  edgeActive: 0xffe8b0,
  wire: 0xffb000,
  path: 0xffcc66,
  packet: 0xffe8a8,
  file: 0xd9a644,
  plaza: 0x1a1202,
  rootSlab: 0x2a1e07,
  projectSlab: 0x1d1504,
  towerBase: 0x140e02,
  body: 0x6b4c08,
  bodyActive: 0xffb000,
  bodyError: 0xff6a45,
  cap: {
    idle: 0xc99b3b,
    busy: 0xffb000,
    waiting: 0xffd24a,
    ended: 0xd6e86b,
    interrupted: 0xff6a45,
    starting: 0xc99b3b,
  },
  moodAccent: {
    idle: 0xffcc66,
    running: 0xffb000,
    waiting: 0xffd24a,
    ok: 0xd6e86b,
    error: 0xff6a45,
  },
  agentBody: {
    working: 0xa87400,
    waiting: 0x8a6010,
    failed: 0x8a2818,
    done: 0x3a2800,
    stopped: 0x2a1e07,
  },
  agentCap: {
    working: 0xffb000,
    waiting: 0xffd24a,
    failed: 0xff6a45,
    done: 0xd6e86b,
    stopped: 0xc99b3b,
  },
  moreBody: 0x6b4c08,
  moreCap: 0xffe8b0,
  desk: [0x2a1e07, 0x3a2800, 0x4a3408, 0x1a1202],
  // Siluetas ámbar (sin piel “humana” a color).
  skins: [0xffcc66, 0xe0a844, 0xc99b3b, 0xffb000],
  hairs: [0x3a2800, 0x2a1e07, 0x5a4008, 0x1a1202],
};
