/**
 * Mundo Manivela: 1-bit Playdate (papel hueso + tinta cálida). Sin grises: solo dos hex.
 */
import type { WorldPalette } from '../unix/world-palette.ts';

const INK = 0x15140e;
const PAPER = 0xf0e4ab;

export const MANIVELA_WORLD: WorldPalette = {
  form: 'manivela',
  clear: PAPER,
  hemiSky: PAPER,
  hemiGround: INK,
  sun: PAPER,
  floor: PAPER,
  gridMajor: INK,
  gridMinor: INK,
  gridErrorMajor: INK,
  gridErrorMinor: INK,
  edgeSoft: INK,
  edgeActive: INK,
  wire: INK,
  path: INK,
  packet: INK,
  file: INK,
  plaza: PAPER,
  rootSlab: INK,
  projectSlab: PAPER,
  towerBase: PAPER,
  body: PAPER,
  bodyActive: INK,
  bodyError: INK,
  cap: {
    idle: INK,
    busy: INK,
    waiting: INK,
    ended: PAPER,
    interrupted: INK,
    starting: INK,
  },
  moodAccent: {
    idle: INK,
    running: INK,
    waiting: INK,
    ok: INK,
    error: INK,
  },
  agentBody: {
    working: INK,
    waiting: PAPER,
    failed: INK,
    done: PAPER,
    stopped: PAPER,
  },
  agentCap: {
    working: PAPER,
    waiting: INK,
    failed: PAPER,
    done: INK,
    stopped: INK,
  },
  moreBody: INK,
  moreCap: PAPER,
  desk: [PAPER, INK, PAPER, INK],
  skins: [PAPER, PAPER, PAPER, PAPER],
  hairs: [INK, INK, INK, INK],
};
