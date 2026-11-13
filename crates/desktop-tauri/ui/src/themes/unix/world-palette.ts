/**
 * Paleta del paisaje Mundo (FSN). Cada piel aporta la suya; la escena solo pinta números.
 */
import type { AgentState } from './swarm.ts';

/** Idioma de formas del paisaje (Unix FSN vs CRT fósforo). */
export type WorldForm =
  | 'fsn' | 'crt' | 'tui' | 'aero' | 'manivela' | 'llama' | 'turbo' | 'consejo'
  | 'bitacora' | 'expediente' | 'glass' | 'golpe' | 'goo' | 'guru' | 'pestana' | 'verbos';

/** Colores hex del mundo 3D y de la vida ambient (cables, losa, agentes). */
export interface WorldPalette {
  /** Lenguaje de geometría; la escena ramifica construcción/animación. */
  form: WorldForm;
  /** Fondo / niebla. */
  clear: number;
  hemiSky: number;
  hemiGround: number;
  sun: number;
  floor: number;
  gridMajor: number;
  gridMinor: number;
  gridErrorMajor: number;
  gridErrorMinor: number;
  edgeSoft: number;
  edgeActive: number;
  wire: number;
  path: number;
  packet: number;
  file: number;
  plaza: number;
  rootSlab: number;
  projectSlab: number;
  towerBase: number;
  body: number;
  bodyActive: number;
  bodyError: number;
  cap: Readonly<Record<string, number>>;
  moodAccent: Readonly<Record<string, number>>;
  agentBody: Readonly<Record<AgentState, number>>;
  agentCap: Readonly<Record<AgentState, number>>;
  moreBody: number;
  moreCap: number;
  /** Piezas de puesto (monitor/teclado/silla) en tonos de la piel. */
  desk: readonly [number, number, number, number];
  skins: readonly number[];
  hairs: readonly number[];
  /** Rótulo de la raíz del árbol (por defecto «/»). Solo pieles con mundo propio. */
  rootLabel?: string;
  /** Altura del rótulo de la raíz (por defecto 1.85). */
  rootLabelY?: number;
  /** Niebla [cerca, lejos] (por defecto [15, 38]). */
  fog?: readonly [number, number];
  /** Intensidad de la luz hemisférica y del sol (por defecto 1.8 y 2.2). */
  light?: { hemi: number; sun: number };
  /** Cuadrícula del suelo: divisiones y visibilidad (por defecto 48 y visible). */
  grid?: { divisions: number; visible: boolean };
}

/** Unix FSN: azules low-poly clásicos. */
export const UNIX_WORLD: WorldPalette = {
  form: 'fsn',
  clear: 0x060b1c,
  hemiSky: 0xb9ccff,
  hemiGround: 0x0a1230,
  sun: 0xffffff,
  floor: 0x070d24,
  gridMajor: 0x3a6ad0,
  gridMinor: 0x18337a,
  gridErrorMajor: 0xff5a6e,
  gridErrorMinor: 0x6a1a2c,
  edgeSoft: 0x3f6ad0,
  edgeActive: 0xffffff,
  wire: 0x4f86ff,
  path: 0xaee8ff,
  packet: 0xe8fbff,
  file: 0x5a8dff,
  plaza: 0x10224f,
  rootSlab: 0x1d3a86,
  projectSlab: 0x16316f,
  towerBase: 0x14295e,
  body: 0x2a5fd6,
  bodyActive: 0x3f7bff,
  bodyError: 0xd0344a,
  cap: { idle: 0x7f95d0, busy: 0x45d0ff, waiting: 0xffb020, ended: 0x55e08f, interrupted: 0xff5a5a, starting: 0x7f95d0 },
  moodAccent: { idle: 0x7fb2ff, running: 0x45d0ff, waiting: 0xffb020, ok: 0x55e08f, error: 0xff4d62 },
  agentBody: { working: 0x2a86c4, waiting: 0x9a6a14, failed: 0xa02a3c, done: 0x1a3868, stopped: 0x1c2a4a },
  agentCap: { working: 0x45d0ff, waiting: 0xffb020, failed: 0xff4d62, done: 0x55e08f, stopped: 0x7f95d0 },
  moreBody: 0x4a5fa8,
  moreCap: 0xe8f0ff,
  desk: [0x17264a, 0x263961, 0x364b72, 0x142441],
  skins: [0xf0b994, 0xc98962, 0x9b6549, 0xe0a77f],
  hairs: [0x182c50, 0x38252d, 0x76533e, 0x1f2637],
};
