/**
 * Piezas del Ship it TUI (el tren `sl`): kit de celdas, trazado de la vía, estación `localhost` sobre el techo de la
 * torre (andén, tablero de salidas tmux, caseta `tty0`, semáforo, topera), el tren de celdas (locomotora D51 con
 * bielas, ténder de bits, vagón de carga con cajas del release y coche de viajeros) y la vía que se teclea por
 * delante. Solo geometría y materiales: la animación vive en `rocket.ts`.
 */
import type * as ThreeNs from 'three';
import {
  BOARD_PX, CRATE_TAGS, PHASES, STRIP_PX, STRIP_VIEW, drawBoard, drawBubble, drawCrate, drawPlate, drawStrip, drawWindow,
} from './rocket-art.ts';
import { ROWS, contentTexture, glyphTexture, paint, toTex } from './world-tex.ts';

export type Three = typeof ThreeNs;
export type Own = <T extends { dispose(): void }>(o: T) => T;
type V3 = [number, number, number];

export const GREEN = 0x00ff9c;
export const MINT = 0xd3efe2;
export const SAGE = 0x93bfa9;
export const DIM = 0x1f8f63;
export const DARK = 0x0b2a1e;
export const PANEL = 0x16241d;
export const METAL = 0x2c3d35;
export const AMBER = 0xffb000;
export const CYAN = 0x00d4ff;
export const RED = 0xff5577;
export const SOOT = 0x3d5a4c;

/** Altura de la cara superior de los raíles sobre el ancla. */
export const RAIL_Y = 0.16;
/** Semilargo de la losa de la estación en x (la vía corre por +x). */
export const DECK_HALF = 1.38;
/** Posición del frente del tren en reposo (coordenada de vía = x en el tramo llano). */
export const HOME_FRONT = 1.1;
/** Rampa de salida: empieza tras la estación y sube con pendiente `SLOPE` (homenaje a `sl -F`). */
const RAMP_AT = 1.5;
const RAMP_BLEND = 1;
const SLOPE = 0.42;
/** Tramos de la vía tecleada por delante de la estación. */
export const SEG = 0.2;
export const SEGS = 54;
export const RAIL_START = DECK_HALF;
export const RAIL_END = RAIL_START + SEGS * SEG;
/** Altura del canto superior del tablero de salidas. */
export const BOARD_TOP = 1.23;
const BOARD_X = -0.22;
const BOARD_Z = -0.42;
export const GAUGE_CELLS = 16;
/** Radio de las ruedas motrices de la D51 (marca el paso de las bocanadas). */
export const DRIVER_R = 0.062;

/** Juego de construcción compartido: caja unitaria, materiales cacheados y texturas de lienzo (nulas sin DOM). */
export interface Kit {
  THREE: Three;
  own: Own;
  lambert(color: number): ThreeNs.MeshLambertMaterial;
  basic(color: number): ThreeNs.MeshBasicMaterial;
  glow(color: number, opacity: number): ThreeNs.MeshBasicMaterial;
  line(color: number): ThreeNs.LineBasicMaterial;
  /** Caja unitaria escalada y colocada; con `edge` lleva su contorno de caja como hijo. */
  block(parent: ThreeNs.Object3D, mat: ThreeNs.Material, s: V3, p: V3, edge?: number): ThreeNs.Mesh;
  /** Plano `w`×`h` colocado; `ry` lo gira sobre y (para las caras laterales). */
  plane(parent: ThreeNs.Object3D, mat: ThreeNs.Material, w: number, h: number, p: V3, ry?: number): ThreeNs.Mesh;
  /** Prisma octogonal sobre el eje z (rueda) o x (caldera), cacheado por medidas. */
  prism(r: number, len: number): { geo: ThreeNs.BufferGeometry; edges: ThreeNs.BufferGeometry };
  canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): ThreeNs.CanvasTexture | null;
  glyph(ch: string): ThreeNs.CanvasTexture | null;
}

/**
 * Crea el kit de construcción.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos en `dispose`.
 * @returns kit.
 */
export function createKit(THREE: Three, own: Own): Kit {
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const boxEdges = own(new THREE.EdgesGeometry(box));
  const quad = own(new THREE.PlaneGeometry(1, 1));
  const mats = new Map<string, ThreeNs.Material>();
  const prisms = new Map<string, { geo: ThreeNs.BufferGeometry; edges: ThreeNs.BufferGeometry }>();
  const cached = <M extends ThreeNs.Material>(key: string, make: () => M): M => {
    const hit = mats.get(key) as M | undefined;
    if (hit) return hit;
    const m = own(make());
    mats.set(key, m);
    return m;
  };
  const kit: Kit = {
    THREE,
    own,
    // Autoiluminado a medias: el mundo TUI es casi plano y las celdas deben leerse como texto sobre negro.
    lambert: (color) => cached(`l${color}`, () => new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.45 })),
    basic: (color) => cached(`b${color}`, () => new THREE.MeshBasicMaterial({ color })),
    glow: (color, opacity) => own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false })),
    line: (color) => cached(`e${color}`, () => new THREE.LineBasicMaterial({ color })),
    block(parent, mat, s, p, edge) {
      const m = new THREE.Mesh(box, mat);
      m.scale.set(s[0], s[1], s[2]);
      m.position.set(p[0], p[1], p[2]);
      if (edge !== undefined) m.add(new THREE.LineSegments(boxEdges, kit.line(edge)));
      parent.add(m);
      return m;
    },
    plane(parent, mat, w, h, p, ry = 0) {
      const m = new THREE.Mesh(quad, mat);
      m.scale.set(w, h, 1);
      m.position.set(p[0], p[1], p[2]);
      m.rotation.y = ry;
      parent.add(m);
      return m;
    },
    prism(r, len) {
      const key = `${r}:${len}`;
      const hit = prisms.get(key);
      if (hit) return hit;
      const geo = own(new THREE.CylinderGeometry(r, r, len, 8));
      const made = { geo, edges: own(new THREE.EdgesGeometry(geo)) };
      prisms.set(key, made);
      return made;
    },
    canvas(w, h, draw) {
      if (typeof document === 'undefined') return null;
      const { cv, g } = paint(w, h);
      draw(g);
      return own(toTex(THREE, cv));
    },
    glyph: (ch) => (typeof document === 'undefined' ? null : own(glyphTexture(THREE, ch))),
  };
  return kit;
}

/**
 * Altura de la vía en la coordenada `s`: llana en la estación, curva suave y rampa recta hacia el cielo.
 *
 * @param s coordenada de vía (x en el tramo llano).
 * @returns altura sobre la estación.
 */
export function trackY(s: number): number {
  const d = s - RAMP_AT;
  if (d <= 0) return 0;
  if (d < RAMP_BLEND) return (SLOPE * d * d) / (2 * RAMP_BLEND);
  return SLOPE * (d - RAMP_BLEND / 2);
}

/**
 * Cabeceo de la vía en `s` (rad, positivo = sube hacia +x).
 *
 * @param s coordenada de vía.
 * @returns ángulo.
 */
export function trackPitch(s: number): number {
  const d = s - RAMP_AT;
  return d <= 0 ? 0 : Math.atan(SLOPE * Math.min(1, d / RAMP_BLEND));
}

// ───────────────────────────── Estación ─────────────────────────────

export interface Station {
  group: ThreeNs.Group;
  chase: ThreeNs.Mesh[];
  lightOn: ThreeNs.MeshBasicMaterial;
  lightOff: ThreeNs.MeshBasicMaterial;
  corners: ThreeNs.MeshBasicMaterial;
  boardTex: ThreeNs.CanvasTexture | null;
  boardMat: ThreeNs.MeshBasicMaterial;
  stripTex: ThreeNs.CanvasTexture | null;
  stripMat: ThreeNs.MeshBasicMaterial;
  gauge: ThreeNs.Mesh[];
  gaugeMats: Record<'off' | 'on' | 'hot' | 'err' | 'cur', ThreeNs.MeshBasicMaterial>;
  /** Focos del semáforo de salida: rojo, ámbar, verde. */
  signal: [ThreeNs.MeshBasicMaterial, ThreeNs.MeshBasicMaterial, ThreeNs.MeshBasicMaterial];
  spinMat: ThreeNs.SpriteMaterial;
  spinTex: (ThreeNs.CanvasTexture | null)[];
  /** Cursor de bloque de la ventanilla de la caseta `tty0`. */
  hutCursor: ThreeNs.MeshBasicMaterial;
}

/**
 * Segmentos de un rectángulo horizontal (plano y) centrado en (0, y, cz).
 *
 * @param out coordenadas acumuladas.
 * @param hx semiancho en x.
 * @param hz semiancho en z.
 * @param y altura.
 * @param cz centro en z.
 */
function rectXZ(out: number[], hx: number, hz: number, y: number, cz: number): void {
  const a = cz - hz;
  const b = cz + hz;
  out.push(-hx, y, a, hx, y, a, hx, y, a, hx, y, b, hx, y, b, -hx, y, b, -hx, y, b, -hx, y, a);
}

/**
 * Losa de la estación: pedestal y riostras escalonadas sobre el techo, marco de caja doble, lecho, traviesas,
 * raíles, topera con farol y luces en cadena por el borde delantero.
 *
 * @param kit kit.
 * @param group grupo de la estación.
 * @returns cadena de luces y materiales de esquina.
 */
function buildDeck(kit: Kit, group: ThreeNs.Group): Pick<Station, 'chase' | 'lightOn' | 'lightOff' | 'corners'> {
  const { THREE, own } = kit;
  const panel = kit.lambert(PANEL);
  const metal = kit.lambert(METAL);
  kit.block(group, panel, [0.5, 0.18, 0.4], [0, -0.09, -0.12], DIM);
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i += 1) kit.block(group, metal, [0.08, 0.06, 0.08], [sx * (0.36 + i * 0.22), -0.13 + i * 0.035, -0.12], DIM);
  }
  kit.block(group, panel, [DECK_HALF * 2, 0.08, 0.74], [0, 0.04, -0.16], DIM);
  const frame: number[] = [];
  rectXZ(frame, DECK_HALF - 0.02, 0.35, 0.082, -0.16);
  rectXZ(frame, DECK_HALF - 0.06, 0.31, 0.082, -0.16);
  const frameGeo = own(new THREE.BufferGeometry());
  frameGeo.setAttribute('position', new THREE.Float32BufferAttribute(frame, 3));
  group.add(new THREE.LineSegments(frameGeo, kit.line(GREEN)));
  const corners = own(new THREE.MeshBasicMaterial({ color: GREEN }));
  for (const sx of [-1, 1]) for (const z of [-0.49, 0.17]) kit.block(group, corners, [0.07, 0.03, 0.07], [sx * (DECK_HALF - 0.04), 0.095, z]);

  kit.block(group, kit.basic(0x040806), [DECK_HALF * 2, 0.02, 0.3], [0, 0.09, 0]);
  for (let i = 0; i < 14; i += 1) kit.block(group, metal, [0.06, 0.02, 0.27], [-1.3 + i * 0.2, 0.11, 0], DIM);
  for (const z of [-0.075, 0.075]) kit.block(group, kit.lambert(MINT), [DECK_HALF * 2, 0.03, 0.02], [0, RAIL_Y - 0.015, z]);

  // Topera: franjas rojas y claras con farol rojo.
  for (let i = 0; i < 3; i += 1) kit.block(group, kit.lambert(i % 2 ? MINT : RED), [0.07, 0.05, 0.3], [-DECK_HALF + 0.05, 0.125 + i * 0.05, 0], DARK);
  kit.block(group, kit.basic(RED), [0.04, 0.04, 0.04], [-DECK_HALF + 0.05, 0.3, 0]);

  const lightOff = own(new THREE.MeshBasicMaterial({ color: DARK }));
  const lightOn = own(new THREE.MeshBasicMaterial({ color: GREEN }));
  const chase: ThreeNs.Mesh[] = [];
  for (let i = 0; i < 18; i += 1) chase.push(kit.block(group, lightOff, [0.05, 0.02, 0.04], [-1.28 + i * (2.56 / 17), 0.092, 0.17]));
  return { chase, lightOn, lightOff, corners };
}

/**
 * Andén con borde de seguridad, farola de celdas, caseta `tty0` con su cursor y letrero `localhost`, y semáforo
 * de salida de tres focos al final de la estación.
 *
 * @param kit kit.
 * @param group grupo de la estación.
 * @returns focos del semáforo y cursor de la caseta.
 */
function buildPlatform(kit: Kit, group: ThreeNs.Group): Pick<Station, 'signal' | 'hutCursor'> {
  const { THREE, own } = kit;
  const panel = kit.lambert(PANEL);
  const metal = kit.lambert(METAL);
  kit.block(group, panel, [2.3, 0.12, 0.25], [-0.12, 0.14, -0.37], GREEN);
  kit.block(group, kit.basic(AMBER), [2.3, 0.006, 0.025], [-0.12, 0.203, -0.258]);
  for (let i = 0; i < 12; i += 1) kit.block(group, kit.basic(DIM), [0.05, 0.004, 0.05], [-1.16 + i * 0.19, 0.203, -0.3]);

  kit.block(group, metal, [0.025, 0.5, 0.025], [-1.12, 0.45, -0.4]);
  kit.block(group, metal, [0.1, 0.02, 0.03], [-1.09, 0.7, -0.4]);
  kit.block(group, kit.glow(MINT, 0.95), [0.07, 0.04, 0.07], [-1.05, 0.67, -0.4]);

  // Caseta tty0: puerta, ventanilla con cursor de bloque y tejado.
  kit.block(group, panel, [0.36, 0.3, 0.2], [0.83, 0.35, -0.4], GREEN);
  kit.block(group, kit.lambert(METAL), [0.42, 0.03, 0.26], [0.83, 0.515, -0.4], DIM);
  kit.block(group, kit.basic(0x020403), [0.09, 0.18, 0.01], [0.74, 0.29, -0.297]);
  kit.block(group, kit.basic(0x020403), [0.14, 0.09, 0.01], [0.9, 0.38, -0.297]);
  const hutCursor = own(new THREE.MeshBasicMaterial({ color: GREEN }));
  kit.block(group, hutCursor, [0.03, 0.05, 0.012], [0.86, 0.38, -0.294]);
  for (const x of [0.66, 1.0]) kit.block(group, metal, [0.02, 0.14, 0.02], [x, 0.6, -0.4]);
  const signTex = kit.canvas(256, 52, (g) => drawPlate(g, 'localhost', 256, 52));
  kit.plane(group, own(new THREE.MeshBasicMaterial({ color: GREEN, map: signTex })), 0.48, 0.1, [0.83, 0.69, -0.39]);

  // Semáforo de salida.
  kit.block(group, metal, [0.03, 0.82, 0.03], [1.3, 0.49, -0.33]);
  kit.block(group, kit.lambert(DARK), [0.1, 0.27, 0.06], [1.3, 0.83, -0.33], GREEN);
  const signal = [RED, AMBER, GREEN].map((color, i) => {
    const m = own(new THREE.MeshBasicMaterial({ color }));
    kit.block(group, m, [0.055, 0.055, 0.02], [1.3, 0.91 - i * 0.08, -0.296]);
    return m;
  }) as Station['signal'];
  kit.block(group, metal, [0.12, 0.012, 0.06], [1.3, 0.97, -0.31]);
  return { signal, hutCursor };
}

/**
 * Tablero de salidas: ventana tmux sobre dos postes con el panel de fase (atlas), la D51 ASCII que cruza el panel
 * inferior, la fila de bloques de progreso y el giro `| / - \` en la esquina.
 *
 * @param kit kit.
 * @param group grupo de la estación.
 * @returns texturas, materiales y celdas del tablero.
 */
function buildBoard(kit: Kit, group: ThreeNs.Group): Pick<Station, 'boardTex' | 'boardMat' | 'stripTex' | 'stripMat' | 'gauge' | 'gaugeMats' | 'spinMat' | 'spinTex'> {
  const { THREE, own } = kit;
  const metal = kit.lambert(METAL);
  for (const dx of [-0.52, 0.52]) kit.block(group, metal, [0.05, 0.26, 0.05], [BOARD_X + dx, 0.33, BOARD_Z]);
  kit.block(group, kit.lambert(PANEL), [1.38, 0.79, 0.05], [BOARD_X, 0.84, BOARD_Z], GREEN);
  const face = BOARD_Z + 0.026;
  const boardTex = kit.canvas(BOARD_PX.w, BOARD_PX.h * PHASES.length, drawBoard);
  boardTex?.repeat.set(1, 1 / PHASES.length);
  const boardMat = own(new THREE.MeshBasicMaterial({ color: GREEN, map: boardTex }));
  kit.plane(group, boardMat, 1.3, 0.45, [BOARD_X, 0.985, face]);
  kit.block(group, kit.basic(DIM), [1.3, 0.008, 0.004], [BOARD_X, 0.752, face]);
  const stripTex = kit.canvas(STRIP_PX.w, STRIP_PX.h, drawStrip);
  if (stripTex) {
    stripTex.wrapS = THREE.RepeatWrapping;
    stripTex.repeat.set(STRIP_VIEW, 1);
  }
  const stripMat = own(new THREE.MeshBasicMaterial({ color: GREEN, map: stripTex }));
  kit.plane(group, stripMat, 1.3, 0.2, [BOARD_X, 0.643, face]);

  const gaugeMats = {
    off: own(new THREE.MeshBasicMaterial({ color: DARK })),
    on: own(new THREE.MeshBasicMaterial({ color: GREEN })),
    hot: own(new THREE.MeshBasicMaterial({ color: AMBER })),
    err: own(new THREE.MeshBasicMaterial({ color: RED })),
    cur: own(new THREE.MeshBasicMaterial({ color: CYAN })),
  };
  const gauge: ThreeNs.Mesh[] = [];
  for (let i = 0; i < GAUGE_CELLS; i += 1) gauge.push(kit.block(group, gaugeMats.off, [0.068, 0.034, 0.01], [BOARD_X - 0.6 + i * 0.08, 0.5, face + 0.002]));

  const spinTex = ['|', '/', '-', '\\'].map((ch) => kit.glyph(ch));
  const spinMat = own(new THREE.SpriteMaterial({ color: GREEN, map: spinTex[0], transparent: true, alphaTest: 0.2, depthWrite: false }));
  const spinner = new THREE.Sprite(spinMat);
  spinner.scale.setScalar(0.16);
  spinner.position.set(BOARD_X + 0.6, BOARD_TOP + 0.09, BOARD_Z);
  group.add(spinner);
  kit.block(group, metal, [0.012, 0.16, 0.012], [BOARD_X - 0.6, BOARD_TOP + 0.08, BOARD_Z]);
  return { boardTex, boardMat, stripTex, stripMat, gauge, gaugeMats, spinMat, spinTex };
}

/**
 * Monta la estación completa.
 *
 * @param kit kit.
 * @returns estación con sus piezas animables.
 */
export function buildStation(kit: Kit): Station {
  const group = new kit.THREE.Group();
  return { group, ...buildDeck(kit, group), ...buildPlatform(kit, group), ...buildBoard(kit, group) };
}

// ───────────────────────────── Tren ─────────────────────────────

/** Biela de acoplamiento: une las manivelas de las ruedas motrices de un costado. */
export interface Rod {
  mesh: ThreeNs.Mesh;
  /** Centro del recorrido (x, y) y desfase de la manivela del costado. */
  cx: number;
  cy: number;
  phase: number;
}

export interface Car {
  group: ThreeNs.Group;
  /** Distancia del frente del tren al centro del vagón. */
  offset: number;
  wheels: { obj: ThreeNs.Object3D; r: number }[];
}

export interface Crate {
  mesh: ThreeNs.Mesh;
  car: ThreeNs.Group;
  home: ThreeNs.Vector3;
}

export interface Train {
  cars: Car[];
  loco: Car;
  coach: Car;
  /** Largo total del tren (frente a cola). */
  length: number;
  rods: Rod[];
  /** Boca de la chimenea y salidas de vapor de los cilindros (en el espacio de la locomotora). */
  stack: ThreeNs.Vector3;
  cylinders: ThreeNs.Vector3[];
  beamMat: ThreeNs.MeshBasicMaterial;
  fireMat: ThreeNs.MeshBasicMaterial;
  headMat: ThreeNs.MeshBasicMaterial;
  tailMat: ThreeNs.MeshBasicMaterial;
  cabTex: ThreeNs.CanvasTexture | null;
  crates: Crate[];
  /** Pasajeros de `sl -a`: suben al techo del coche y agitan los brazos pidiendo ayuda. */
  passengers: { group: ThreeNs.Group; arms: ThreeNs.Object3D[]; help: ThreeNs.Sprite }[];
  helpMat: ThreeNs.SpriteMaterial;
}

/**
 * Rueda octogonal con contorno, radios en cruz y cubo; gira sobre z.
 *
 * @param kit kit.
 * @param parent vagón.
 * @param x posición.
 * @param z costado.
 * @param r radio.
 * @returns grupo que gira.
 */
function wheel(kit: Kit, parent: ThreeNs.Object3D, x: number, z: number, r: number): ThreeNs.Group {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, r, z);
  const { geo, edges } = kit.prism(r, 0.024);
  const disc = new THREE.Mesh(geo, kit.lambert(METAL));
  disc.rotation.x = Math.PI / 2;
  disc.add(new THREE.LineSegments(edges, kit.line(GREEN)));
  g.add(disc);
  const side = Math.sign(z) * 0.014;
  kit.block(g, kit.basic(SAGE), [r * 1.7, 0.012, 0.006], [0, 0, side]);
  kit.block(g, kit.basic(SAGE), [0.012, r * 1.7, 0.006], [0, 0, side]);
  kit.block(g, kit.basic(GREEN), [0.022, 0.022, 0.01], [0, 0, side * 1.2]);
  parent.add(g);
  return g;
}

/**
 * Pareja de ruedas por costado en las posiciones `xs`.
 *
 * @param kit kit.
 * @param car vagón.
 * @param xs posiciones de los ejes.
 * @param r radio.
 */
function axles(kit: Kit, car: Car, xs: number[], r: number): void {
  for (const x of xs) for (const z of [-0.088, 0.088]) car.wheels.push({ obj: wheel(kit, car.group, x, z, r), r });
}

/**
 * Locomotora D51 de celdas: bastidor, caldera octogonal con aros, caja de humos con placa «D51», chimenea `====`,
 * domos, faro con haz, quitapiedras escalonado, cilindros, cabina con la shell del maquinista en la ventanilla,
 * hogar encendido y cuatro ruedas motrices por costado con biela.
 *
 * @param kit kit.
 * @param train tren en construcción.
 * @returns la locomotora.
 */
function buildLoco(kit: Kit, train: Pick<Train, 'rods'>): Car & Pick<Train, 'beamMat' | 'fireMat' | 'headMat' | 'cabTex'> {
  const { THREE, own } = kit;
  const group = new THREE.Group();
  const car: Car = { group, offset: 0.39, wheels: [] };
  const panel = kit.lambert(PANEL);
  const metal = kit.lambert(METAL);
  const green = kit.lambert(GREEN);
  const mint = kit.lambert(MINT);
  kit.block(group, metal, [0.74, 0.035, 0.27], [0, 0.14, 0], DIM);
  kit.block(group, kit.lambert(DARK), [0.66, 0.05, 0.12], [0, 0.1, 0]);

  const { geo, edges } = kit.prism(0.1, 0.44);
  const boiler = new THREE.Mesh(geo, panel);
  boiler.rotation.z = Math.PI / 2;
  boiler.position.set(0.06, 0.262, 0);
  boiler.add(new THREE.LineSegments(edges, kit.line(GREEN)));
  group.add(boiler);
  const band = kit.prism(0.106, 0.014);
  for (const x of [-0.1, 0.06, 0.22]) {
    const ring = new THREE.Mesh(band.geo, kit.basic(GREEN));
    ring.rotation.z = Math.PI / 2;
    ring.position.set(x, 0.262, 0);
    group.add(ring);
  }
  const box = kit.prism(0.108, 0.07);
  const smokebox = new THREE.Mesh(box.geo, kit.lambert(DARK));
  smokebox.rotation.z = Math.PI / 2;
  smokebox.position.set(0.31, 0.262, 0);
  smokebox.add(new THREE.LineSegments(box.edges, kit.line(GREEN)));
  group.add(smokebox);
  const plateTex = kit.canvas(128, 64, (g) => drawPlate(g, 'D51', 128, 64));
  kit.plane(group, own(new THREE.MeshBasicMaterial({ color: GREEN, map: plateTex })), 0.11, 0.055, [0.3465, 0.262, 0], Math.PI / 2);

  kit.block(group, metal, [0.06, 0.07, 0.06], [0.25, 0.39, 0], DIM);
  kit.block(group, green, [0.085, 0.03, 0.085], [0.25, 0.437, 0], DARK);
  kit.block(group, mint, [0.07, 0.045, 0.07], [0.07, 0.38, 0], DARK);
  kit.block(group, mint, [0.055, 0.035, 0.055], [-0.05, 0.375, 0], DARK);
  kit.block(group, green, [0.36, 0.012, 0.012], [0.07, 0.33, 0.07]);

  const headMat = own(new THREE.MeshBasicMaterial({ color: CYAN }));
  kit.block(group, headMat, [0.04, 0.05, 0.06], [0.34, 0.4, 0], DIM);
  const beamMat = kit.glow(CYAN, 0);
  kit.block(group, beamMat, [0.7, 0.05, 0.07], [0.72, 0.4, 0]);

  kit.block(group, metal, [0.03, 0.045, 0.3], [0.375, 0.14, 0], DIM);
  for (const z of [-0.1, 0.1]) kit.block(group, kit.basic(RED), [0.02, 0.025, 0.025], [0.395, 0.14, z]);
  for (const [x, y, h] of [[0.385, 0.098, 0.04], [0.405, 0.062, 0.035], [0.425, 0.03, 0.03]]) kit.block(group, green, [0.03, h, 0.24], [x, y, 0], DARK);
  for (const z of [-0.13, 0.13]) kit.block(group, kit.lambert(SAGE), [0.11, 0.07, 0.045], [0.26, 0.1, z], DARK);

  // Cabina con ventanillas: dentro, la shell del maquinista se desplaza.
  kit.block(group, panel, [0.22, 0.25, 0.28], [-0.27, 0.28, 0], GREEN);
  kit.block(group, metal, [0.29, 0.025, 0.32], [-0.28, 0.418, 0], DIM);
  kit.block(group, mint, [0.02, 0.05, 0.02], [-0.17, 0.455, 0]);
  const cabTex = typeof document === 'undefined' ? null : own(contentTexture(THREE, 51));
  cabTex?.repeat.set(1, 6 / ROWS);
  const cabMat = own(new THREE.MeshBasicMaterial({ color: GREEN, map: cabTex }));
  for (const s of [-1, 1]) kit.plane(group, cabMat, 0.1, 0.09, [-0.27, 0.33, s * 0.1405], s > 0 ? 0 : Math.PI);
  const fireMat = kit.glow(AMBER, 0.3);
  kit.block(group, fireMat, [0.16, 0.04, 0.2], [-0.27, 0.12, 0]);

  for (const x of [-0.25, -0.11, 0.03, 0.17]) for (const z of [-0.088, 0.088]) car.wheels.push({ obj: wheel(kit, group, x, z, DRIVER_R), r: DRIVER_R });
  axles(kit, car, [0.3], 0.04);
  for (const [z, phase] of [[0.118, 0], [-0.118, Math.PI / 2]] as const) {
    const mesh = kit.block(group, kit.basic(MINT), [0.46, 0.016, 0.012], [-0.04, DRIVER_R, z]);
    train.rods.push({ mesh, cx: -0.04, cy: DRIVER_R, phase });
  }
  return { ...car, beamMat, fireMat, headMat, cabTex };
}

/**
 * Ténder: caja con marco, carbón de celdas oscuras con bits `0`/`1` que brillan y dos ejes.
 *
 * @param kit kit.
 * @returns el ténder.
 */
function buildTender(kit: Kit): Car {
  const { THREE, own } = kit;
  const group = new THREE.Group();
  const car: Car = { group, offset: 1.0, wheels: [] };
  kit.block(group, kit.lambert(METAL), [0.34, 0.03, 0.26], [0, 0.135, 0], DIM);
  kit.block(group, kit.lambert(PANEL), [0.32, 0.16, 0.27], [0, 0.23, 0], GREEN);
  kit.block(group, kit.basic(GREEN), [0.322, 0.012, 0.272], [0, 0.2, 0]);
  const coal = kit.lambert(0x07100b);
  for (const [x, z, h] of [[-0.1, -0.06, 0.05], [0, 0.05, 0.07], [0.1, -0.04, 0.05], [-0.06, 0.07, 0.04], [0.06, 0.02, 0.06], [0.02, -0.08, 0.04]]) {
    kit.block(group, coal, [0.09, h, 0.09], [x, 0.31 + h / 2, z], DARK);
  }
  for (const [i, ch] of ['0', '1', '1'].entries()) {
    const mat = own(new THREE.SpriteMaterial({ color: GREEN, map: kit.glyph(ch), transparent: true, alphaTest: 0.2, depthWrite: false }));
    const s = new THREE.Sprite(mat);
    s.scale.setScalar(0.07);
    s.position.set(-0.08 + i * 0.08, 0.39, 0.02 * (i - 1));
    group.add(s);
  }
  axles(kit, car, [-0.1, 0.1], 0.05);
  kit.block(group, kit.lambert(METAL), [0.06, 0.02, 0.03], [0.2, 0.14, 0]);
  return car;
}

/**
 * Vagón de carga abierto con ocho cajas del release (rótulos de artefacto) apiladas en dos alturas.
 *
 * @param kit kit.
 * @param crates cajas acumuladas.
 * @returns el vagón.
 */
function buildWagon(kit: Kit, crates: Crate[]): Car {
  const { THREE, own } = kit;
  const group = new THREE.Group();
  const car: Car = { group, offset: 1.45, wheels: [] };
  const metal = kit.lambert(METAL);
  kit.block(group, metal, [0.44, 0.03, 0.27], [0, 0.14, 0], DIM);
  for (const z of [-0.13, 0.13]) kit.block(group, kit.lambert(PANEL), [0.44, 0.045, 0.015], [0, 0.178, z], GREEN);
  for (const x of [-0.215, 0.215]) kit.block(group, kit.lambert(PANEL), [0.015, 0.045, 0.27], [x, 0.178, 0], GREEN);
  for (const x of [-0.215, 0, 0.215]) for (const z of [-0.138, 0.138]) kit.block(group, kit.basic(GREEN), [0.014, 0.12, 0.006], [x, 0.215, z]);
  const tints = [MINT, GREEN, SAGE, CYAN];
  const crateMats = CRATE_TAGS.map((tag, i) => own(new THREE.MeshBasicMaterial({ color: tints[i], map: kit.canvas(64, 64, (g) => drawCrate(g, tag)) })));
  const spots: V3[] = [];
  for (const x of [-0.13, 0, 0.13]) for (const z of [-0.062, 0.062]) spots.push([x, 0.212, z]);
  spots.push([-0.065, 0.322, 0], [0.065, 0.322, 0.01]);
  for (const [i, p] of spots.entries()) {
    const mesh = kit.block(group, crateMats[i % crateMats.length], [0.11, 0.11, 0.11], p);
    crates.push({ mesh, car: group, home: mesh.position.clone() });
  }
  axles(kit, car, [-0.14, 0.14], 0.05);
  kit.block(group, metal, [0.06, 0.02, 0.03], [0.25, 0.14, 0]);
  return car;
}

/**
 * Figura de celdas de un pasajero (cabeza, cuerpo y dos brazos con pivote en el hombro) y su bocadillo «Help!».
 *
 * @param kit kit.
 * @param parent coche.
 * @param x posición en el techo.
 * @param helpMat material del bocadillo.
 * @returns figura, brazos y bocadillo.
 */
function passenger(kit: Kit, parent: ThreeNs.Object3D, x: number, helpMat: ThreeNs.SpriteMaterial): Train['passengers'][number] {
  const { THREE } = kit;
  const group = new THREE.Group();
  group.position.set(x, 0.435, 0.05);
  kit.block(group, kit.lambert(SAGE), [0.04, 0.065, 0.03], [0, 0.033, 0]);
  kit.block(group, kit.lambert(MINT), [0.042, 0.042, 0.042], [0, 0.09, 0]);
  const arms = [-1, 1].map((s) => {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.026, 0.06, 0);
    kit.block(pivot, kit.lambert(MINT), [0.012, 0.05, 0.012], [0, 0.025, 0]);
    group.add(pivot);
    return pivot;
  });
  const help = new THREE.Sprite(helpMat);
  help.scale.set(0.2, 0.1, 1);
  help.position.set(0, 0.2, 0);
  group.add(help);
  group.visible = false;
  parent.add(group);
  return { group, arms, help };
}

/**
 * Coche de viajeros: caja con marco, ventanillas iluminadas con pasajero, rótulo `ship.sh`, techo con lucernario,
 * dos bogies y farol de cola rojo; lleva a los pasajeros de `sl -a` (ocultos hasta el descarrilamiento).
 *
 * @param kit kit.
 * @returns el coche, los pasajeros y los materiales de cola y bocadillo.
 */
function buildCoach(kit: Kit): Car & Pick<Train, 'passengers' | 'helpMat' | 'tailMat'> {
  const { THREE, own } = kit;
  const group = new THREE.Group();
  const car: Car = { group, offset: 1.98, wheels: [] };
  kit.block(group, kit.lambert(METAL), [0.5, 0.03, 0.26], [0, 0.135, 0], DIM);
  kit.block(group, kit.lambert(PANEL), [0.5, 0.23, 0.27], [0, 0.265, 0], GREEN);
  kit.block(group, kit.basic(GREEN), [0.502, 0.014, 0.272], [0, 0.185, 0]);
  kit.block(group, kit.lambert(METAL), [0.53, 0.025, 0.3], [0, 0.393, 0], DIM);
  kit.block(group, kit.lambert(SAGE), [0.38, 0.03, 0.14], [0, 0.42, 0], DARK);
  const winMat = own(new THREE.MeshBasicMaterial({ color: MINT, map: kit.canvas(64, 64, drawWindow) }));
  for (const x of [-0.17, -0.057, 0.057, 0.17]) {
    for (const s of [-1, 1]) kit.plane(group, winMat, 0.075, 0.075, [x, 0.3, s * 0.1365], s > 0 ? 0 : Math.PI);
  }
  const plateTex = kit.canvas(256, 48, (g) => drawPlate(g, 'ship.sh', 256, 48));
  kit.plane(group, own(new THREE.MeshBasicMaterial({ color: GREEN, map: plateTex })), 0.2, 0.038, [0, 0.215, 0.1366]);
  const tailMat = own(new THREE.MeshBasicMaterial({ color: RED }));
  for (const z of [-0.08, 0.08]) kit.block(group, tailMat, [0.02, 0.035, 0.035], [-0.26, 0.2, z]);
  axles(kit, car, [-0.19, -0.11, 0.11, 0.19], 0.04);
  kit.block(group, kit.lambert(METAL), [0.06, 0.02, 0.03], [0.28, 0.14, 0]);
  const helpMat = own(new THREE.SpriteMaterial({ color: MINT, map: kit.canvas(128, 64, (g) => drawBubble(g, 'Help!')), transparent: true, depthWrite: false }));
  const passengers = [-0.15, 0, 0.15].map((x) => passenger(kit, group, x, helpMat));
  return { ...car, passengers, helpMat, tailMat };
}

/**
 * Monta el tren completo: D51, ténder, vagón de carga y coche de viajeros, de frente a cola.
 *
 * @param kit kit.
 * @returns tren con sus piezas animables.
 */
export function buildTrain(kit: Kit): Train {
  const rods: Rod[] = [];
  const crates: Crate[] = [];
  const loco = buildLoco(kit, { rods });
  const tender = buildTender(kit);
  const wagon = buildWagon(kit, crates);
  const coach = buildCoach(kit);
  const V = kit.THREE.Vector3;
  return {
    cars: [loco, tender, wagon, coach],
    loco,
    coach,
    length: coach.offset + 0.25,
    rods,
    stack: new V(0.25, 0.46, 0),
    cylinders: [new V(0.3, 0.09, -0.16), new V(0.3, 0.09, 0.16)],
    beamMat: loco.beamMat,
    fireMat: loco.fireMat,
    headMat: loco.headMat,
    tailMat: coach.tailMat,
    cabTex: loco.cabTex,
    crates,
    passengers: coach.passengers,
    helpMat: coach.helpMat,
  };
}

// ───────────────────────────── Vía tecleada ─────────────────────────────

export interface RailSeg {
  group: ThreeNs.Group;
  rails: ThreeNs.Mesh[];
  /** Coordenada de vía del inicio del tramo. */
  s0: number;
}

export interface Rail {
  segs: RailSeg[];
  railMat: ThreeNs.Material;
  hotMat: ThreeNs.Material;
  errMat: ThreeNs.Material;
  cursor: ThreeNs.Mesh;
  cursorMat: ThreeNs.MeshBasicMaterial;
}

/**
 * Vía que se teclea por delante de la estación: tramos de viga, traviesa y dos raíles colocados sobre el trazado,
 * ocultos hasta que el cursor de bloque los escribe.
 *
 * @param kit kit.
 * @param parent grupo del conjunto.
 * @returns tramos, materiales y cursor.
 */
export function buildRail(kit: Kit, parent: ThreeNs.Object3D): Rail {
  const { THREE } = kit;
  const railMat = kit.lambert(MINT);
  const hotMat = kit.basic(GREEN);
  const errMat = kit.basic(RED);
  const segs: RailSeg[] = [];
  for (let k = 0; k < SEGS; k += 1) {
    const s0 = RAIL_START + k * SEG;
    const mid = s0 + SEG / 2;
    const group = new THREE.Group();
    group.position.set(mid, trackY(mid), 0);
    group.rotation.z = trackPitch(mid);
    kit.block(group, kit.lambert(PANEL), [SEG - 0.008, 0.045, 0.2], [0, 0.07, 0], DIM);
    kit.block(group, kit.lambert(METAL), [0.06, 0.02, 0.27], [0, 0.11, 0], DIM);
    const rails = [-0.075, 0.075].map((z) => kit.block(group, railMat, [SEG, 0.03, 0.02], [0, RAIL_Y - 0.015, z]));
    group.visible = false;
    parent.add(group);
    segs.push({ group, rails, s0 });
  }
  const cursorMat = kit.glow(GREEN, 0.9);
  const cursor = kit.block(parent, cursorMat, [SEG * 0.85, 0.1, 0.3], [RAIL_START + SEG / 2, 0.14, 0]);
  cursor.visible = false;
  return { segs, railMat, hotMat, errMat, cursor, cursorMat };
}
