/**
 * Piezas del Ship it del Consejo: no despega un cohete, se inaugura una obra municipal a lo SimCity 2000. Sobre la torre
 * se monta un solar en zancos (losa de hormigón, tierra, raya de zonificación comercial, vallas, barreras con baliza,
 * caseta, pila de vigas, hormigonera y el cartel de obra con barra de título del Consejo), una grúa torre de celosía y
 * el edificio del release, planta a planta (forjado, estructura de acero en imprimación, fachada con ventanas y
 * andamio), con su azotea (depósito de agua, mástil y bandera) y el rótulo LED «SHIP IT» que la grúa sube al final.
 * Solo construye; la animación vive en `rocket.ts` y las figuras y efectos en `rocket-figures.ts`.
 */
import type * as ThreeNs from 'three';
import { boardTexture, dashTexture, facadeTexture, ledSignTexture, stripTexture } from './rocket-tex.ts';

type Three = typeof ThreeNs;
type V3 = readonly [number, number, number];
/** Registra un recurso para liberarlo en `dispose`. */
export type Own = <T extends { dispose(): void }>(o: T) => T;

/** Cara superior del solar (tierra). */
export const TOP = 0.08;
/** Semilado del solar. */
export const LOT = 0.62;
export const CRANE = { x: -0.42, z: -0.4 } as const;
export const MAST_SEGS = 8;
export const SEG_H = 0.15;
const MAST_BASE = 0.06;
/** Altura de la pluma sobre el pie de la grúa. */
export const JIB_Y = MAST_BASE + MAST_SEGS * SEG_H + 0.04;
export const JIB_LEN = 1;
export const APEX_H = 0.26;
/** Edificio del release: centro, ancho (x) y fondo (z). */
export const BLD = { x: 0.14, z: 0.02, w: 0.6, d: 0.5 } as const;
export const FLOORS = 5;
export const FH = 0.19;
export const PLINTH = 0.05;
/** Altura de la azotea sobre el ancla. */
export const ROOF_Y = TOP + PLINTH + FLOORS * FH;
export const PILE = { x: -0.42, z: 0.08 } as const;
/** Donde espera el rótulo antes de que la grúa lo suba, y donde queda sobre la azotea. */
export const SIGN_START = { x: -0.18, z: 0.3 } as const;
export const SIGN_ROOF = { x: BLD.x, z: BLD.z + BLD.d / 2 - 0.07 } as const;
export const SIGN_H = 0.25;
/** Piezas de valla (fondo y lateral izquierdo). */
export const FENCE = 12;

/** Paleta del Consejo para la obra. */
export const CN = {
  navy: 0x152e74,
  navy2: 0x1d3f9a,
  zone: 0x2f5fd0,
  yellow: 0xf2b705,
  amber: 0xffb020,
  red: 0xc0392b,
  ribbon: 0xd8352e,
  green: 0x3fa35a,
  ink: 0x0a0d12,
  cream: 0xf5f1e6,
  paper: 0xf6edcf,
  concrete: 0xb9b7ae,
  slab: 0xd9d2bf,
  curb: 0xcfc9b8,
  dirt: 0x9a7a52,
  dirtDark: 0x7d6142,
  steel: 0x8d9097,
  primer: 0xb5452f,
  wood: 0x7a5636,
  glass: 0x4a6ea8,
  gold: 0xd9a514,
  silver: 0xdfe3e8,
  skin: 0xf2bd98,
  black: 0x1a1a1e,
} as const;

/** Geometrías unitarias compartidas y fábrica de materiales. */
export interface Kit {
  THREE: Three;
  own: Own;
  box: ThreeNs.BoxGeometry;
  cyl: ThreeNs.CylinderGeometry;
  cone: ThreeNs.ConeGeometry;
  ball: ThreeNs.SphereGeometry;
  ring: ThreeNs.TorusGeometry;
  plane: ThreeNs.PlaneGeometry;
  /** Material mate (cacheado por color). */
  lam(color: number): ThreeNs.MeshLambertMaterial;
  /** Material sin luz (cacheado por color). */
  flat(color: number): ThreeNs.MeshBasicMaterial;
}

/** Crea el juego de geometrías y la caché de materiales. */
export function createKit(THREE: Three, own: Own): Kit {
  const lams = new Map<number, ThreeNs.MeshLambertMaterial>();
  const flats = new Map<number, ThreeNs.MeshBasicMaterial>();
  return {
    THREE,
    own,
    box: own(new THREE.BoxGeometry(1, 1, 1)),
    cyl: own(new THREE.CylinderGeometry(0.5, 0.5, 1, 12)),
    cone: own(new THREE.ConeGeometry(0.5, 1, 8)),
    ball: own(new THREE.SphereGeometry(0.5, 12, 8)),
    ring: own(new THREE.TorusGeometry(0.5, 0.16, 6, 14)),
    plane: own(new THREE.PlaneGeometry(1, 1)),
    lam(color) {
      if (!lams.has(color)) lams.set(color, own(new THREE.MeshLambertMaterial({ color })));
      return lams.get(color)!;
    },
    flat(color) {
      if (!flats.has(color)) flats.set(color, own(new THREE.MeshBasicMaterial({ color })));
      return flats.get(color)!;
    },
  };
}

/**
 * Coloca una malla de un golpe.
 *
 * @param size escala sobre la geometría unitaria.
 * @param pos posición en el padre.
 * @returns la malla.
 */
export function put(
  kit: Kit,
  parent: ThreeNs.Object3D,
  geo: ThreeNs.BufferGeometry,
  mat: ThreeNs.Material | ThreeNs.Material[],
  size: V3,
  pos: V3,
): ThreeNs.Mesh {
  const m = new kit.THREE.Mesh(geo, mat);
  m.scale.set(size[0], size[1], size[2]);
  m.position.set(pos[0], pos[1], pos[2]);
  parent.add(m);
  return m;
}

/**
 * Orienta un objeto de altura unitaria (caja o cilindro) como barra entre dos puntos.
 *
 * @param o objeto a colocar.
 * @param a extremo inicial.
 * @param b extremo final.
 * @param t grosor.
 */
export function aimBar(THREE: Three, o: ThreeNs.Object3D, a: V3, b: V3, t: number): void {
  const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = dir.length();
  o.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  o.scale.set(t, len, t);
}

/** Barra de caja entre dos puntos. */
export function bar(kit: Kit, parent: ThreeNs.Object3D, mat: ThreeNs.Material, a: V3, b: V3, t: number): ThreeNs.Mesh {
  const m = new kit.THREE.Mesh(kit.box, mat);
  aimBar(kit.THREE, m, a, b, t);
  parent.add(m);
  return m;
}

/** Celosía: barras en una sola malla instanciada (una llamada de dibujo). */
function lattice(kit: Kit, mat: ThreeNs.Material, bars: readonly (readonly [V3, V3, number])[]): ThreeNs.InstancedMesh {
  const mesh = new kit.THREE.InstancedMesh(kit.box, mat, bars.length);
  const dummy = new kit.THREE.Object3D();
  bars.forEach(([a, b, t], i) => {
    aimBar(kit.THREE, dummy, a, b, t);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

/** Plano con textura (cara delantera) apoyado en `pos`. */
function decal(kit: Kit, parent: ThreeNs.Object3D, map: ThreeNs.Texture, size: readonly [number, number], pos: V3, basic = false): ThreeNs.Mesh {
  const mat = basic
    ? kit.own(new kit.THREE.MeshBasicMaterial({ map }))
    : kit.own(new kit.THREE.MeshLambertMaterial({ map }));
  return put(kit, parent, kit.plane, mat, [size[0], size[1], 1], pos);
}

/** Solar en obras: piezas que aparecen a saltos y señales que parpadean. */
export interface Lot {
  group: ThreeNs.Group;
  zone: ThreeNs.Group;
  /** Paneles de la valla (instanciados, `count` = piezas en pie). */
  fence: ThreeNs.InstancedMesh[];
  beacons: ThreeNs.MeshBasicMaterial;
  board: ThreeNs.Group;
  /** Banda «PARALIZADA» del cartel. */
  strip: ThreeNs.Mesh;
  drum: ThreeNs.Object3D;
  site: ThreeNs.Group;
}

/** Losa en zancos, tierra, zonificación, montículos y los zancos que bajan al tejado de la torre. */
function buildGround(kit: Kit, g: ThreeNs.Group): ThreeNs.Group {
  const L = LOT;
  put(kit, g, kit.box, kit.lam(CN.concrete), [L * 2 + 0.06, 0.05, L * 2 + 0.06], [0, 0.025, 0]);
  put(kit, g, kit.box, kit.lam(CN.curb), [L * 2 + 0.08, 0.012, L * 2 + 0.08], [0, 0.044, 0]);
  put(kit, g, kit.box, kit.lam(CN.dirt), [L * 2 - 0.02, 0.03, L * 2 - 0.02], [0, TOP - 0.015, 0]);
  for (const [x, z, s] of [[0.42, -0.2, 0.12], [0.5, -0.06, 0.08], [-0.08, -0.5, 0.1]] as const) {
    put(kit, g, kit.cone, kit.lam(CN.dirtDark), [s * 1.6, s * 0.5, s * 1.6], [x, TOP + s * 0.25, z]);
  }
  for (const x of [-0.18, 0.18]) {
    for (const z of [-0.18, 0.18]) put(kit, g, kit.box, kit.lam(CN.steel), [0.04, 0.2, 0.04], [x, -0.1, z]);
  }
  const zone = new kit.THREE.Group();
  const dash = kit.own(dashTexture(kit.THREE));
  dash.repeat.set(14, 1);
  const zoneMat = kit.own(new kit.THREE.MeshBasicMaterial({ map: dash }));
  for (let i = 0; i < 4; i += 1) {
    const side = new kit.THREE.Group();
    side.rotation.y = (i * Math.PI) / 2;
    const m = put(kit, side, kit.plane, zoneMat, [L * 2 - 0.04, 0.026, 1], [0, TOP + 0.002, L - 0.035]);
    m.rotation.x = -Math.PI / 2;
    zone.add(side);
  }
  g.add(zone);
  return zone;
}

/** Valla de obra en el fondo y el lateral izquierdo: tablero crema con franja azul marino y pies. */
function buildFence(kit: Kit, g: ThreeNs.Group): ThreeNs.InstancedMesh[] {
  const panels = new kit.THREE.InstancedMesh(kit.box, kit.lam(CN.cream), FENCE);
  const bands = new kit.THREE.InstancedMesh(kit.box, kit.lam(CN.navy), FENCE);
  const feet = new kit.THREE.InstancedMesh(kit.box, kit.lam(CN.steel), FENCE);
  const dummy = new kit.THREE.Object3D();
  const half = FENCE / 2;
  const step = (LOT * 2 - 0.04) / half;
  for (let i = 0; i < FENCE; i += 1) {
    const back = i < half;
    const t = -LOT + 0.02 + step * ((i % half) + 0.5);
    const x = back ? t : -LOT + 0.03;
    const z = back ? -LOT + 0.03 : t;
    const ry = back ? 0 : Math.PI / 2;
    const place = (mesh: ThreeNs.InstancedMesh, sx: number, sy: number, sz: number, y: number): void => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    };
    place(panels, step - 0.012, 0.1, 0.012, TOP + 0.07);
    place(bands, step - 0.01, 0.022, 0.016, TOP + 0.05);
    place(feet, 0.07, 0.016, 0.05, TOP + 0.008);
  }
  for (const m of [panels, bands, feet]) {
    m.instanceMatrix.needsUpdate = true;
    g.add(m);
  }
  return [panels, bands, feet];
}

/** Barrera de obra con tablero a rayas y baliza ámbar encima. */
function buildBarrier(kit: Kit, g: ThreeNs.Group, x: number, z: number, ry: number, beacon: ThreeNs.Material): void {
  const b = new kit.THREE.Group();
  b.position.set(x, TOP, z);
  b.rotation.y = ry;
  for (const lx of [-0.06, 0.06]) put(kit, b, kit.box, kit.lam(CN.steel), [0.01, 0.08, 0.01], [lx, 0.04, 0]);
  for (let i = 0; i < 5; i += 1) put(kit, b, kit.box, kit.lam(i % 2 ? CN.cream : CN.red), [0.03, 0.03, 0.012], [-0.06 + i * 0.03, 0.065, 0.006]);
  put(kit, b, kit.cyl, kit.lam(CN.black), [0.026, 0.014, 0.026], [0.06, 0.087, 0]);
  put(kit, b, kit.ball, beacon, [0.034, 0.04, 0.034], [0.06, 0.104, 0]);
  g.add(b);
}

/** Cartel de obra como una ventana del Consejo, con la banda roja de obra paralizada lista para pegarse. */
function buildBoard(kit: Kit, g: ThreeNs.Group): { board: ThreeNs.Group; strip: ThreeNs.Mesh } {
  const board = new kit.THREE.Group();
  board.position.set(-0.4, TOP, 0.5);
  board.rotation.y = 0.25;
  for (const lx of [-0.12, 0.12]) put(kit, board, kit.box, kit.lam(CN.wood), [0.016, 0.12, 0.016], [lx, 0.06, -0.006]);
  put(kit, board, kit.box, kit.lam(CN.ink), [0.33, 0.14, 0.012], [0, 0.17, -0.006]);
  decal(kit, board, kit.own(boardTexture(kit.THREE, 'CONSEJO', ['OBRA MUNICIPAL', 'RELEASE'])), [0.32, 0.13], [0, 0.17, 0.001]);
  const strip = decal(kit, board, kit.own(stripTexture(kit.THREE, 'PARALIZADA')), [0.36, 0.05], [0, 0.17, 0.006], true);
  strip.rotation.z = 0.3;
  strip.visible = false;
  g.add(board);
  return { board, strip };
}

/** Pila de vigas, hormigonera y caseta de obra. */
function buildSite(kit: Kit, g: ThreeNs.Group): { site: ThreeNs.Group; drum: ThreeNs.Object3D } {
  const site = new kit.THREE.Group();
  const pile = new kit.THREE.Group();
  pile.position.set(PILE.x, TOP, PILE.z);
  put(kit, pile, kit.box, kit.lam(CN.wood), [0.1, 0.018, 0.3], [0, 0.009, 0]);
  for (let i = 0; i < 4; i += 1) {
    const beam = girder(kit, 0.28);
    beam.rotation.y = Math.PI / 2;
    beam.position.set((i % 2) * 0.04 - 0.02, 0.03 + Math.floor(i / 2) * 0.034, 0);
    pile.add(beam);
  }
  site.add(pile);

  const mixer = new kit.THREE.Group();
  mixer.position.set(-0.5, TOP, 0.3);
  mixer.rotation.y = 0.6;
  put(kit, mixer, kit.box, kit.lam(CN.steel), [0.1, 0.02, 0.06], [0, 0.04, 0]);
  for (const lx of [-0.04, 0.04]) {
    const wheel = put(kit, mixer, kit.cyl, kit.lam(CN.black), [0.04, 0.012, 0.04], [lx, 0.02, 0.034]);
    wheel.rotation.x = Math.PI / 2;
  }
  const tilt = new kit.THREE.Group();
  tilt.position.set(0, 0.1, 0);
  tilt.rotation.z = 0.6;
  const drum = new kit.THREE.Group();
  put(kit, drum, kit.cyl, kit.lam(0xe8742a), [0.09, 0.08, 0.09], [0, 0, 0]);
  put(kit, drum, kit.cone, kit.lam(0xe8742a), [0.09, 0.05, 0.09], [0, 0.065, 0]);
  put(kit, drum, kit.box, kit.lam(CN.cream), [0.092, 0.014, 0.02], [0, 0.01, 0]);
  tilt.add(drum);
  mixer.add(tilt);
  site.add(mixer);

  const hut = new kit.THREE.Group();
  hut.position.set(0.46, TOP, -0.47);
  put(kit, hut, kit.box, kit.lam(CN.cream), [0.26, 0.13, 0.13], [0, 0.065, 0]);
  put(kit, hut, kit.box, kit.lam(CN.steel), [0.28, 0.016, 0.15], [0, 0.138, 0]);
  put(kit, hut, kit.box, kit.lam(CN.navy), [0.05, 0.1, 0.006], [-0.07, 0.05, 0.066]);
  put(kit, hut, kit.box, kit.lam(CN.glass), [0.09, 0.045, 0.006], [0.05, 0.08, 0.066]);
  put(kit, hut, kit.box, kit.lam(CN.navy), [0.27, 0.014, 0.135], [0, 0.007, 0]);
  site.add(hut);
  g.add(site);
  return { site, drum };
}

/**
 * Monta el solar entero.
 *
 * @returns grupo del solar con las piezas animables.
 */
export function buildLot(kit: Kit): Lot {
  const group = new kit.THREE.Group();
  const zone = buildGround(kit, group);
  const fence = buildFence(kit, group);
  const beacons = kit.own(new kit.THREE.MeshBasicMaterial({ color: CN.amber }));
  buildBarrier(kit, group, -0.52, 0.6, 0, beacons);
  buildBarrier(kit, group, 0.53, 0.6, 0, beacons);
  buildBarrier(kit, group, 0.6, 0.12, Math.PI / 2, beacons);
  const { board, strip } = buildBoard(kit, group);
  const { site, drum } = buildSite(kit, group);
  return { group, zone, fence, beacons, board, strip, drum, site };
}

/** Viga en I de acero en imprimación (alma y dos alas), de largo `len` a lo largo de x. */
export function girder(kit: Kit, len: number): ThreeNs.Group {
  const g = new kit.THREE.Group();
  const mat = kit.lam(CN.primer);
  put(kit, g, kit.box, mat, [len, 0.024, 0.006], [0, 0, 0]);
  put(kit, g, kit.box, mat, [len, 0.006, 0.026], [0, 0.012, 0]);
  put(kit, g, kit.box, mat, [len, 0.006, 0.026], [0, -0.012, 0]);
  return g;
}

/** Grúa torre: el pie, la torre por tramos, la parte giratoria con pluma, contrapluma, cabina y gancho. */
export interface Crane {
  /** Pivote en el pie (se vuelca en el fallo). */
  root: ThreeNs.Group;
  /** Celosía de la torre: 8 barras por tramo; `count` = tramos montados × 8. */
  mast: ThreeNs.InstancedMesh;
  /** Parte giratoria a la altura de la pluma. */
  slew: ThreeNs.Group;
  trolley: ThreeNs.Group;
  cable: ThreeNs.Mesh;
  hook: ThreeNs.Group;
  /** Cargas que puede llevar el gancho: viga y panel de fachada. */
  loads: { girder: ThreeNs.Object3D; panel: ThreeNs.Object3D };
}

/** Barras de la celosía de la torre: cuatro montantes y una diagonal por cara en cada tramo. */
function mastBars(): [V3, V3, number][] {
  const out: [V3, V3, number][] = [];
  const a = 0.045;
  for (let s = 0; s < MAST_SEGS; s += 1) {
    const y0 = MAST_BASE + s * SEG_H;
    const y1 = y0 + SEG_H;
    for (const [x, z] of [[a, a], [-a, a], [a, -a], [-a, -a]] as const) out.push([[x, y0, z], [x, y1, z], 0.014]);
    out.push([[a, y0, -a], [a, y1, a], 0.008], [[-a, y0, a], [-a, y1, -a], 0.008], [[a, y0, a], [-a, y1, a], 0.008], [[-a, y0, -a], [a, y1, -a], 0.008]);
  }
  return out;
}

/** Barras de pluma (triangular), contrapluma y la punta de la torre. */
function jibBars(): [V3, V3, number][] {
  const out: [V3, V3, number][] = [];
  const w = 0.035;
  const h = 0.07;
  for (const z of [-w, w]) out.push([[-0.06, 0, z], [JIB_LEN, 0, z], 0.012]);
  out.push([[0, h, 0], [JIB_LEN - 0.04, h, 0], 0.012]);
  const n = 10;
  for (let j = 0; j < n; j += 1) {
    const x0 = (j * JIB_LEN) / n;
    const x1 = ((j + 1) * JIB_LEN) / n;
    const xm = (x0 + x1) / 2;
    for (const z of [-w, w]) out.push([[x0, 0, z], [xm, h, 0], 0.007], [[xm, h, 0], [Math.min(x1, JIB_LEN - 0.04), 0, z], 0.007]);
    out.push([[x0, 0, -w], [x0, 0, w], 0.006]);
  }
  for (const [x, z] of [[0.04, 0.04], [-0.04, 0.04], [0.04, -0.04], [-0.04, -0.04]] as const) out.push([[x, 0, z], [0, APEX_H, 0], 0.012]);
  return out;
}

/** Monta la grúa torre amarilla. */
export function buildCrane(kit: Kit): Crane {
  const yellow = kit.lam(CN.yellow);
  const root = new kit.THREE.Group();
  root.position.set(CRANE.x, TOP, CRANE.z);
  put(kit, root, kit.box, kit.lam(CN.concrete), [0.17, MAST_BASE, 0.17], [0, MAST_BASE / 2, 0]);
  for (const [x, z] of [[0.06, 0.06], [-0.06, -0.06]] as const) put(kit, root, kit.box, kit.lam(CN.slab), [0.05, 0.04, 0.05], [x, MAST_BASE + 0.02, -z]);
  const mast = lattice(kit, yellow, mastBars());
  root.add(mast);

  const slew = new kit.THREE.Group();
  slew.position.y = JIB_Y;
  put(kit, slew, kit.cyl, kit.lam(CN.steel), [0.12, 0.03, 0.12], [0, -0.02, 0]);
  slew.add(lattice(kit, yellow, jibBars()));
  put(kit, slew, kit.box, kit.lam(CN.steel), [0.4, 0.02, 0.08], [-0.24, 0, 0]);
  for (let i = 0; i < 3; i += 1) put(kit, slew, kit.box, kit.lam(CN.concrete), [0.035, 0.09, 0.1], [-0.42 + i * 0.04, -0.03, 0]);
  const cab = new kit.THREE.Group();
  cab.position.set(0.05, -0.05, 0.075);
  put(kit, cab, kit.box, yellow, [0.07, 0.065, 0.06], [0, 0, 0]);
  put(kit, cab, kit.box, kit.lam(CN.glass), [0.072, 0.034, 0.05], [0.002, 0.01, 0.006]);
  slew.add(cab);
  const cable = kit.lam(CN.ink);
  bar(kit, slew, cable, [0, APEX_H, 0], [0.7, 0.07, 0], 0.005);
  bar(kit, slew, cable, [0, APEX_H, 0], [-0.4, 0.01, 0], 0.005);
  put(kit, slew, kit.box, kit.lam(CN.red), [0.016, 0.016, 0.016], [0, APEX_H + 0.01, 0]);

  const trolley = new kit.THREE.Group();
  put(kit, trolley, kit.box, kit.lam(CN.steel), [0.06, 0.025, 0.085], [0, -0.012, 0]);
  const hoist = put(kit, trolley, kit.box, cable, [0.006, 1, 0.006], [0, -0.5, 0]);
  const hook = new kit.THREE.Group();
  put(kit, hook, kit.box, yellow, [0.05, 0.035, 0.03], [0, 0.018, 0]);
  put(kit, hook, kit.box, kit.lam(CN.black), [0.052, 0.01, 0.032], [0, 0.018, 0]);
  const tip = put(kit, hook, kit.cone, kit.lam(CN.steel), [0.022, 0.03, 0.022], [0, -0.012, 0]);
  tip.rotation.x = Math.PI;
  const beam = girder(kit, 0.34);
  beam.position.y = -0.06;
  for (const x of [-0.12, 0.12]) bar(kit, beam, cable, [0, 0.04, 0], [x, 0.012, 0], 0.003);
  const panel = new kit.THREE.Group();
  const darkFacade = kit.own(new kit.THREE.MeshLambertMaterial({ map: kit.own(facadeTexture(kit.THREE, false)) }));
  put(kit, panel, kit.box, darkFacade, [0.3, 0.12, 0.016], [0, -0.1, 0]);
  for (const x of [-0.1, 0.1]) bar(kit, panel, cable, [0, -0.02, 0], [x, -0.04, 0], 0.003);
  hook.add(beam, panel);
  trolley.add(hook);
  slew.add(trolley);
  root.add(slew);
  return { root, mast, slew, trolley, cable: hoist, hook, loads: { girder: beam, panel } };
}

/** Una planta del edificio: forjado, estructura, fachada, andamio delantero y llamas para el incendio. */
export interface Floor {
  group: ThreeNs.Group;
  frame: ThreeNs.Group;
  clad: ThreeNs.Mesh;
  scaffold: ThreeNs.Group;
  flames: ThreeNs.Mesh[];
}

/** Edificio del release con su azotea y el rótulo. */
export interface Building {
  group: ThreeNs.Group;
  plinth: ThreeNs.Group;
  floors: Floor[];
  roof: ThreeNs.Group;
  /** Bandera municipal que se iza en el mástil. */
  flag: ThreeNs.Group;
  /** Caras de fachada apagadas y encendidas para alternar en la inauguración. */
  dark: ThreeNs.Material[];
  lit: ThreeNs.Material[];
  /** Puertas y toldo de la planta baja (van con su fachada). */
  lobby: ThreeNs.Group;
}

/** Monta una planta en `y` (relativa al edificio). */
function buildFloor(kit: Kit, y: number, dark: ThreeNs.Material[]): Floor {
  const { w, d } = BLD;
  const group = new kit.THREE.Group();
  group.position.y = y;
  put(kit, group, kit.box, kit.lam(CN.slab), [w + 0.03, 0.024, d + 0.03], [0, 0.012, 0]);
  const frame = new kit.THREE.Group();
  const primer = kit.lam(CN.primer);
  for (const x of [-w / 2, 0, w / 2]) {
    for (const z of [-d / 2, d / 2]) put(kit, frame, kit.box, primer, [0.024, FH, 0.024], [x, FH / 2, z]);
  }
  for (const z of [-d / 2, d / 2]) put(kit, frame, kit.box, primer, [w, 0.022, 0.022], [0, FH - 0.011, z]);
  for (const x of [-w / 2, w / 2]) put(kit, frame, kit.box, primer, [0.022, 0.022, d], [x, FH - 0.011, 0]);
  bar(kit, frame, primer, [-w / 2, 0.024, d / 2], [0, FH - 0.02, d / 2], 0.012);
  group.add(frame);
  const clad = put(kit, group, kit.box, dark, [w - 0.008, FH - 0.024, d - 0.008], [0, 0.024 + (FH - 0.024) / 2, 0]);
  const scaffold = new kit.THREE.Group();
  const steel = kit.lam(CN.steel);
  const sz = d / 2 + 0.05;
  for (const x of [-w / 2 - 0.02, 0, w / 2 + 0.02]) put(kit, scaffold, kit.box, steel, [0.01, FH, 0.01], [x, FH / 2, sz + 0.02]);
  put(kit, scaffold, kit.box, kit.lam(CN.wood), [w + 0.06, 0.012, 0.06], [0, 0.01, sz - 0.005]);
  put(kit, scaffold, kit.box, kit.lam(CN.yellow), [w + 0.06, 0.008, 0.008], [0, FH * 0.55, sz + 0.02]);
  bar(kit, scaffold, steel, [-w / 2 - 0.02, 0.01, sz + 0.02], [0, FH, sz + 0.02], 0.006);
  group.add(scaffold);
  const flames = [-0.18, 0.04, 0.2].map((x, i) => put(kit, group, kit.cone, kit.flat(i === 1 ? 0xffd23a : 0xff7a1a), [0.09, 0.16, 0.09], [x, FH * 0.5, d / 2 + 0.02]));
  for (const f of flames) f.visible = false;
  return { group, frame, clad, scaffold, flames };
}

/** Azotea: peto, depósito de agua sobre patas, máquina de clima, mástil y bandera azul marino con franja amarilla. */
function buildRoof(kit: Kit): { roof: ThreeNs.Group; flag: ThreeNs.Group } {
  const { w, d } = BLD;
  const roof = new kit.THREE.Group();
  const curb = kit.lam(CN.curb);
  put(kit, roof, kit.box, kit.lam(CN.slab), [w + 0.03, 0.02, d + 0.03], [0, 0.01, 0]);
  for (const z of [-d / 2, d / 2]) put(kit, roof, kit.box, curb, [w + 0.03, 0.04, 0.016], [0, 0.03, z]);
  for (const x of [-w / 2, w / 2]) put(kit, roof, kit.box, curb, [0.016, 0.04, d + 0.03], [x, 0.03, 0]);
  const tank = new kit.THREE.Group();
  tank.position.set(-w / 2 + 0.1, 0.02, -d / 2 + 0.1);
  for (const [x, z] of [[0.04, 0.04], [-0.04, 0.04], [0.04, -0.04], [-0.04, -0.04]] as const) put(kit, tank, kit.box, kit.lam(CN.steel), [0.01, 0.06, 0.01], [x, 0.03, z]);
  put(kit, tank, kit.cyl, kit.lam(CN.wood), [0.12, 0.1, 0.12], [0, 0.11, 0]);
  put(kit, tank, kit.cyl, kit.lam(CN.black), [0.124, 0.008, 0.124], [0, 0.09, 0]);
  put(kit, tank, kit.cone, kit.lam(CN.dirtDark), [0.13, 0.05, 0.13], [0, 0.185, 0]);
  roof.add(tank);
  put(kit, roof, kit.box, kit.lam(CN.silver), [0.1, 0.05, 0.07], [0.12, 0.045, -0.12]);
  put(kit, roof, kit.cyl, kit.lam(CN.steel), [0.045, 0.006, 0.045], [0.12, 0.073, -0.12]);
  put(kit, roof, kit.cyl, kit.lam(CN.cream), [0.008, 0.34, 0.008], [w / 2 - 0.05, 0.19, -d / 2 + 0.06]);
  put(kit, roof, kit.ball, kit.lam(CN.gold), [0.018, 0.018, 0.018], [w / 2 - 0.05, 0.365, -d / 2 + 0.06]);
  const flag = new kit.THREE.Group();
  flag.position.set(w / 2 - 0.05, 0.06, -d / 2 + 0.06);
  put(kit, flag, kit.box, kit.lam(CN.navy), [0.13, 0.08, 0.004], [0.069, 0, 0]);
  put(kit, flag, kit.box, kit.lam(CN.yellow), [0.13, 0.016, 0.005], [0.069, 0, 0]);
  roof.add(flag);
  return { roof, flag };
}

/** Planta baja: puertas de cristal con marco, toldo azul marino y escalones. */
function buildLobby(kit: Kit): ThreeNs.Group {
  const lobby = new kit.THREE.Group();
  const z = BLD.d / 2;
  put(kit, lobby, kit.box, kit.lam(CN.ink), [0.17, 0.13, 0.008], [0.01, 0.024 + 0.065, z + 0.002]);
  put(kit, lobby, kit.box, kit.lam(CN.glass), [0.15, 0.115, 0.01], [0.01, 0.024 + 0.06, z + 0.003]);
  put(kit, lobby, kit.box, kit.lam(CN.silver), [0.006, 0.115, 0.012], [0.01, 0.024 + 0.06, z + 0.004]);
  const awning = put(kit, lobby, kit.box, kit.lam(CN.navy), [0.24, 0.012, 0.08], [0.01, 0.17, z + 0.04]);
  awning.rotation.x = 0.28;
  put(kit, lobby, kit.box, kit.lam(CN.yellow), [0.242, 0.016, 0.006], [0.01, 0.16, z + 0.078]);
  return lobby;
}

/** Monta el edificio entero, oculto planta a planta hasta que la obra lo levante. */
export function buildBuilding(kit: Kit): Building {
  const THREE = kit.THREE;
  const group = new THREE.Group();
  group.position.set(BLD.x, TOP, BLD.z);
  const plinth = new THREE.Group();
  put(kit, plinth, kit.box, kit.lam(CN.concrete), [BLD.w + 0.06, PLINTH, BLD.d + 0.06], [0, PLINTH / 2, 0]);
  for (let i = 0; i < 3; i += 1) put(kit, plinth, kit.box, kit.lam(CN.curb), [0.22 - i * 0.03, 0.016, 0.03], [0.01, 0.008 + i * 0.016, BLD.d / 2 + 0.07 - i * 0.02]);
  group.add(plinth);
  const slab = kit.lam(CN.slab);
  const darkMap = kit.own(facadeTexture(THREE, false));
  const litMap = kit.own(facadeTexture(THREE, true));
  const side = kit.own(new THREE.MeshLambertMaterial({ map: darkMap }));
  const glow = kit.own(new THREE.MeshBasicMaterial({ map: litMap }));
  const dark = [side, side, slab, slab, side, side];
  const lit = [glow, glow, slab, slab, glow, glow];
  const floors: Floor[] = [];
  for (let i = 0; i < FLOORS; i += 1) {
    const f = buildFloor(kit, PLINTH + i * FH, dark);
    group.add(f.group);
    floors.push(f);
  }
  const lobby = buildLobby(kit);
  floors[0].group.add(lobby);
  const { roof, flag } = buildRoof(kit);
  roof.position.y = PLINTH + FLOORS * FH;
  group.add(roof);
  return { group, plinth, floors, roof, flag, dark, lit, lobby };
}

/** Rótulo LED de la azotea: patas, marco azul marino, panel de puntos y argolla de izado. */
export interface Sign {
  group: ThreeNs.Group;
  led: ThreeNs.MeshBasicMaterial;
}

/** Monta el rótulo «SHIP IT» (origen en el pie de sus patas). */
export function buildSign(kit: Kit): Sign {
  const group = new kit.THREE.Group();
  for (const x of [-0.17, 0.17]) put(kit, group, kit.box, kit.lam(CN.steel), [0.014, 0.07, 0.014], [x, 0.035, 0]);
  put(kit, group, kit.box, kit.lam(CN.navy), [0.46, 0.15, 0.03], [0, 0.145, 0]);
  put(kit, group, kit.box, kit.lam(CN.yellow), [0.46, 0.01, 0.032], [0, 0.074, 0]);
  const led = kit.own(new kit.THREE.MeshBasicMaterial({ color: 0x6a6a70, map: kit.own(ledSignTexture(kit.THREE, 'SHIP IT')) }));
  put(kit, group, kit.plane, led, [0.42, 0.11, 1], [0, 0.148, 0.016]);
  const ring = put(kit, group, kit.ring, kit.lam(CN.steel), [0.03, 0.03, 0.03], [0, SIGN_H - 0.012, 0]);
  ring.rotation.y = Math.PI / 2;
  return { group, led };
}
