/**
 * Piezas del Ship it de Gurú (solo construye; la animación vive en `rocket.ts`). Sobre la pila de disquetes se monta
 * el puesto de trabajo de un Amiga: la caja de disquetes como peana, el Amiga 500 con su teclado, ratón, LED y
 * disquetera lateral, el monitor 1084S con la pantalla del Workbench, el indicador de llenado de la ventana del disco
 * (el «fuel gauge» del Workbench 1.3) y la nube «Zz» de ocupado. Además: el disquete maestro «RELEASE» (entero y en
 * piezas para el fallo: dos mitades de carcasa, la ventanilla y el disco magnético), sus ocho copias, la estela de
 * sprites y los rectángulos del zoom del Workbench. Todo en los cuatro colores; el volumen se lee con tramas.
 */
import type * as ThreeNs from 'three';
import { badgeTexture, bezelTexture, boxLabelTexture, createScreen, ditherTexture, releaseDiskTexture, type ScreenPainter } from './rocket-art.ts';
import { diskTexture } from './world-art.ts';
import { diskGeometry } from './world-geo.ts';
import { GURU } from './world-tex.ts';

type Three = typeof ThreeNs;
/** Registra un recurso para liberarlo en `dispose`. */
export type Own = <T extends { dispose(): void }>(o: T) => T;

/**
 * Alto de las dos cajas de disquetes apiladas bajo la del puesto: suben el conjunto por encima del requester «inserte
 * volumen» que la torre hace flotar delante de la pila al esperar (si no, lo taparía).
 */
export const RISER = 0.5;
/** Cara superior de la tapa de la caja (donde apoyan el Amiga, el monitor y los restos). */
export const TOP = RISER + 0.36;
/** Media anchura y medio fondo de la tapa. */
export const LID_HW = 0.6;
export const LID_HD = 0.31;
/** Lado y grosor del disquete (el maestro y sus copias). */
export const DISK = 0.24;
export const DISK_T = 0.034;
/** Copias que salen de DiskCopy. */
export const COPIES = 8;
/** Imágenes fantasma de la estela de sprites. */
export const GHOSTS = 4;
/** Rectángulos del zoom. */
export const ZOOMS = 4;
/** Ranura de la disquetera (lado derecho del Amiga): centro del disquete dentro y fuera. */
export const SLOT = { inX: 0.3, outX: 0.6, y: TOP + 0.035, z: 0.15 } as const;
/** Huella del Amiga y del monitor sobre la tapa (para posar restos encima). */
export const AMIGA_BOX = { x0: -0.45, x1: 0.45, z0: 0, z1: 0.29, top: TOP + 0.08 } as const;
export const MONITOR_BOX = { x0: -0.33, x1: 0.33, z0: -0.31, z1: -0.01, top: TOP + 0.56 } as const;

/** Materiales compartidos del conjunto. */
export interface Mats {
  white: ThreeNs.Material[];
  black: ThreeNs.Material[];
  orange: ThreeNs.MeshBasicMaterial;
  blue: ThreeNs.MeshBasicMaterial;
  red: ThreeNs.MeshBasicMaterial;
  ink: ThreeNs.MeshBasicMaterial;
  paper: ThreeNs.MeshBasicMaterial;
  lineInk: ThreeNs.LineBasicMaterial;
  linePaper: ThreeNs.LineBasicMaterial;
}

/** Utilidades de construcción. */
export interface Kit {
  THREE: Three;
  own: Own;
  mats: Mats;
  /** Caja unitaria escalada y colocada en `parent`, con contorno opcional. */
  block: (parent: ThreeNs.Object3D, mat: ThreeNs.Material | ThreeNs.Material[], w: number, h: number, d: number, x: number, y: number, z: number, line?: ThreeNs.LineBasicMaterial) => ThreeNs.Mesh;
  /** Plano rotulado (mira a +z) con textura opcional; sin lienzo queda del color de reserva. */
  sign: (parent: ThreeNs.Object3D, tex: ThreeNs.Texture | null, fallback: number, w: number, h: number, x: number, y: number, z: number) => ThreeNs.Mesh;
}

/** Disquete compuesto: carcasa superior con la cara pintada, carcasa inferior y ventanilla metálica. */
export interface DiskParts {
  group: ThreeNs.Group;
  face: ThreeNs.MeshBasicMaterial;
}

/** Piezas del disquete roto, sueltas en el conjunto. */
export interface Debris {
  top: ThreeNs.Mesh;
  bottom: ThreeNs.Mesh;
  shutter: ThreeNs.Group;
  cookie: ThreeNs.Group;
}

/** Copia del disquete con su destello de «recién escrita». */
export interface Copy {
  group: ThreeNs.Group;
  body: ThreeNs.Mesh;
  flash: ThreeNs.Mesh;
}

/** Conjunto completo. */
export interface Rig {
  rig: ThreeNs.Group;
  amiga: ThreeNs.Group;
  driveLed: ThreeNs.MeshBasicMaterial;
  powerLed: ThreeNs.MeshBasicMaterial;
  monitorLed: ThreeNs.MeshBasicMaterial;
  screen: ScreenPainter | null;
  gaugeFill: ThreeNs.Group;
  gaugeMat: ThreeNs.MeshBasicMaterial;
  master: DiskParts;
  faceTex: readonly [ThreeNs.Texture | null, ThreeNs.Texture | null];
  debris: Debris;
  copies: Copy[];
  ghosts: ThreeNs.Mesh[];
  zooms: ThreeNs.Group[];
  zoomRoot: ThreeNs.Group;
  cloud: ThreeNs.Group;
}

/**
 * Textura de la piel si hay lienzo 2D; sin DOM (pruebas) devuelve `null` y el material queda en color liso.
 *
 * @param make fábrica de la textura.
 * @returns la textura registrada o `null`.
 */
function maybe(own: Own, make: () => ThreeNs.Texture): ThreeNs.Texture | null {
  if (typeof document === 'undefined') return null;
  try {
    return own(make());
  } catch {
    return null;
  }
}

/**
 * Crea los materiales y ayudas de construcción.
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @returns kit de construcción.
 */
export function createKit(THREE: Three, own: Own): Kit {
  const basic = (color: number, map: ThreeNs.Texture | null = null): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({ color: map ? GURU.white : color, map, fog: false }));
  const whiteSide = basic(GURU.blue, maybe(own, () => ditherTexture(THREE, GURU.white, GURU.blue, 0.5)));
  const whiteTop = basic(GURU.white);
  const blackSide = basic(GURU.black, maybe(own, () => ditherTexture(THREE, GURU.black, GURU.blue, 0.25)));
  const ink = basic(GURU.black);
  const mats: Mats = {
    // Orden de caras de BoxGeometry: +x, -x, +y, -y, +z, -z.
    white: [whiteSide, whiteSide, whiteTop, whiteSide, whiteTop, whiteSide],
    black: [blackSide, blackSide, ink, blackSide, ink, blackSide],
    orange: basic(GURU.orange),
    blue: basic(GURU.blue),
    red: basic(GURU.red),
    ink,
    paper: whiteTop,
    lineInk: own(new THREE.LineBasicMaterial({ color: GURU.black, fog: false })),
    linePaper: own(new THREE.LineBasicMaterial({ color: GURU.white, fog: false })),
  };
  const unit = own(new THREE.BoxGeometry(1, 1, 1));
  const edges = own(new THREE.EdgesGeometry(unit));
  const plane = own(new THREE.PlaneGeometry(1, 1));
  return {
    THREE,
    own,
    mats,
    block(parent, mat, w, h, d, x, y, z, line) {
      const m = new THREE.Mesh(unit, mat);
      m.scale.set(w, h, d);
      m.position.set(x, y, z);
      if (line) m.add(new THREE.LineSegments(edges, line));
      parent.add(m);
      return m;
    },
    sign(parent, tex, fallback, w, h, x, y, z) {
      const m = new THREE.Mesh(plane, basic(fallback, tex));
      m.scale.set(w, h, 1);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    },
  };
}

/** Cajas de disquetes de abajo de la pila (peana): cuerpo, tapa de otro color, rótulo y asa. */
function buildRiser(kit: Kit, parent: ThreeNs.Object3D): void {
  const { block, mats, THREE } = kit;
  const boxes = [
    { y: 0, yaw: 0.04, x: -0.02, body: mats.white, lid: mats.black, line: mats.lineInk, tag: mats.blue },
    { y: RISER / 2, yaw: -0.05, x: 0.02, body: mats.black, lid: mats.white, line: mats.linePaper, tag: mats.orange },
  ];
  for (const b of boxes) {
    const g = new THREE.Group();
    g.position.set(b.x, b.y, 0);
    g.rotation.y = b.yaw;
    parent.add(g);
    block(g, b.body, 1.1, 0.2, 0.56, 0, 0.1, 0, b.line);
    block(g, b.lid, 1.14, 0.05, 0.6, 0, 0.225, 0, b.line);
    block(g, b.tag, 0.34, 0.09, 0.006, -0.22, 0.1, 0.281, b.line);
    block(g, mats.paper, 0.22, 0.012, 0.006, -0.22, 0.1, 0.285);
    block(g, b.line === mats.lineInk ? mats.ink : mats.paper, 0.16, 0.03, 0.03, 0.3, 0.16, 0.29);
  }
}

/** Caja de disquetes que hace de peana: cuerpo negro, tapa blanca, etiqueta, cierre naranja y lomos por la mirilla. */
function buildBox(kit: Kit, root: ThreeNs.Object3D): void {
  const { block, sign, mats, own, THREE } = kit;
  buildRiser(kit, root);
  const parent = new THREE.Group();
  parent.position.y = RISER;
  root.add(parent);
  const lid = TOP - RISER;
  block(parent, mats.white, 1.14, 0.3, 0.56, 0, 0.15, 0, mats.lineInk);
  block(parent, mats.black, LID_HW * 2, 0.06, LID_HD * 2, 0, lid - 0.03, 0, mats.linePaper);
  sign(parent, maybe(own, () => boxLabelTexture(THREE)), GURU.white, 0.52, 0.195, -0.2, 0.15, 0.2815);
  block(parent, mats.orange, 0.13, 0.06, 0.03, 0.3, 0.28, 0.29, mats.lineInk);
  block(parent, mats.ink, 0.3, 0.2, 0.004, 0.3, 0.13, 0.281);
  const tabs = [GURU.white, GURU.orange, GURU.white, GURU.blue, GURU.white, GURU.black, GURU.orange, GURU.white, GURU.blue, GURU.white];
  tabs.forEach((c, i) => {
    const mat = c === GURU.orange ? mats.orange : c === GURU.blue ? mats.blue : c === GURU.black ? mats.ink : mats.paper;
    block(parent, mat, 0.016, 0.15 + (i % 3) * 0.015, 0.006, 0.18 + i * 0.026, 0.12, 0.284);
  });
  for (const [x, z] of [[-0.52, -0.24], [0.52, -0.24], [-0.52, 0.24], [0.52, 0.24]] as const) block(parent, mats.ink, 0.08, 0.03, 0.08, x, -0.005, z);
  for (let i = 0; i < 2; i += 1) block(parent, mats.orange, 0.12, 0.03, 0.02, -0.3 + i * 0.6, lid - 0.045, -LID_HD - 0.005);
}

/** Teclado del Amiga 500: pozo negro e instancias de teclas (función, cuerpo, cursores y numérico). */
function buildKeyboard(kit: Kit, parent: ThreeNs.Object3D): void {
  const { THREE, own, block, mats } = kit;
  block(parent, mats.ink, 0.82, 0.01, 0.2, -0.02, 0, 0.015);
  const keys: [number, number, number, number, number][] = [];
  const add = (x: number, z: number, w: number, d: number, hot = 0): void => {
    keys.push([x, z, w, d, hot]);
  };
  add(-0.39, -0.07, 0.045, 0.026, 1);
  for (let i = 0; i < 10; i += 1) add(-0.33 + i * 0.043 + (i >= 5 ? 0.012 : 0), -0.07, 0.038, 0.026);
  for (let r = 0; r < 4; r += 1) {
    for (let i = 0; i < 13; i += 1) add(-0.4 + r * 0.008 + i * 0.038, -0.036 + r * 0.032, 0.032, 0.027, r === 1 && i === 12 ? 1 : 0);
  }
  add(-0.15, 0.093, 0.26, 0.026);
  add(-0.31, 0.093, 0.04, 0.026, 1);
  add(0.01, 0.093, 0.04, 0.026, 1);
  add(0.13, 0.06, 0.03, 0.027);
  add(0.1, 0.093, 0.03, 0.026);
  add(0.13, 0.093, 0.03, 0.026);
  add(0.16, 0.093, 0.03, 0.026);
  for (let r = 0; r < 5; r += 1) for (let i = 0; i < 4; i += 1) add(0.22 + i * 0.034, -0.036 + r * 0.032 - (r === 0 ? 0.002 : 0), 0.03, 0.027);
  const mesh = own(new THREE.InstancedMesh(own(new THREE.BoxGeometry(1, 1, 1)), mats.paper, keys.length));
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();
  keys.forEach(([x, z, w, d, hot], i) => {
    m4.makeScale(w, 0.016, d).setPosition(x, 0.012, z);
    mesh.setMatrixAt(i, m4);
    mesh.setColorAt(i, col.setHex(hot ? GURU.orange : GURU.white));
  });
  mesh.frustumCulled = false;
  parent.add(mesh);
}

/** Amiga 500: cuña blanca, teclado inclinado, placa, LED, disquetera lateral y ratón con su cable. */
function buildAmiga(kit: Kit, parent: ThreeNs.Object3D): Pick<Rig, 'amiga' | 'driveLed' | 'powerLed'> {
  const { THREE, own, block, sign, mats } = kit;
  const amiga = new THREE.Group();
  amiga.position.y = TOP;
  parent.add(amiga);
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0.29, 0);
  shape.lineTo(0.29, 0.05);
  shape.lineTo(0, 0.11);
  shape.closePath();
  const wedge = own(new THREE.ExtrudeGeometry(shape, { depth: 0.9, bevelEnabled: false }));
  wedge.rotateY(-Math.PI / 2);
  wedge.translate(0.45, 0, 0);
  const body = new THREE.Mesh(wedge, [mats.white[0], mats.paper]);
  body.add(new THREE.LineSegments(own(new THREE.EdgesGeometry(wedge)), mats.lineInk));
  amiga.add(body);
  const slope = Math.atan2(0.06, 0.29);
  const deck = new THREE.Group();
  deck.position.set(0, 0.08 + 0.006, 0.145);
  deck.rotation.x = slope;
  amiga.add(deck);
  buildKeyboard(kit, deck);
  const badge = sign(deck, maybe(own, () => badgeTexture(THREE)), GURU.white, 0.3, 0.0375, -0.24, 0.007, -0.122);
  badge.rotation.x = -Math.PI / 2;
  const powerLed = own(new THREE.MeshBasicMaterial({ color: GURU.black, fog: false }));
  const driveLed = own(new THREE.MeshBasicMaterial({ color: GURU.black, fog: false }));
  block(deck, powerLed, 0.04, 0.012, 0.014, 0.27, 0.006, -0.122);
  block(deck, driveLed, 0.04, 0.012, 0.014, 0.33, 0.006, -0.122);
  block(amiga, mats.ink, 0.012, 0.016, DISK + 0.02, 0.451, 0.035, SLOT.z, mats.linePaper);
  block(amiga, mats.orange, 0.012, 0.014, 0.03, 0.451, 0.035, 0.035, mats.lineInk);
  for (let i = 0; i < 6; i += 1) block(amiga, mats.ink, 0.004, 0.006, 0.18, -0.452, 0.02 + i * 0.012, 0.13);
  const mouse = new THREE.Group();
  mouse.position.set(-0.53, 0, 0.16);
  amiga.add(mouse);
  block(mouse, mats.white, 0.075, 0.032, 0.115, 0, 0.016, 0, mats.lineInk);
  block(mouse, mats.ink, 0.032, 0.006, 0.04, -0.018, 0.034, -0.035);
  block(mouse, mats.ink, 0.032, 0.006, 0.04, 0.018, 0.034, -0.035);
  for (let i = 0; i < 4; i += 1) block(amiga, mats.ink, 0.012, 0.008, 0.035, -0.53 + i * 0.025, 0.004, 0.08 - i * 0.03);
  return { amiga, driveLed, powerLed };
}

/** Monitor 1084S: marco blanco, pantalla viva, frontal rotulado, mandos, cuerpo trasero y rejillas. */
function buildMonitor(kit: Kit, parent: ThreeNs.Object3D): Pick<Rig, 'screen' | 'monitorLed'> {
  const { THREE, own, block, sign, mats } = kit;
  const mon = new THREE.Group();
  mon.position.y = TOP;
  parent.add(mon);
  block(mon, mats.white, 0.6, 0.04, 0.27, 0, 0.02, -0.165, mats.lineInk);
  block(mon, mats.white, 0.66, 0.5, 0.06, 0, 0.29, -0.04, mats.lineInk);
  block(mon, mats.white, 0.58, 0.42, 0.18, 0, 0.29, -0.16, mats.lineInk);
  block(mon, mats.white, 0.36, 0.28, 0.06, 0, 0.29, -0.28, mats.lineInk);
  for (let i = 0; i < 7; i += 1) block(mon, mats.ink, 0.36, 0.004, 0.012, 0, 0.502, -0.1 - i * 0.022);
  block(mon, mats.ink, 0.56, 0.4, 0.01, 0, 0.32, -0.006);
  let screen: ScreenPainter | null = null;
  if (typeof document !== 'undefined') {
    try {
      screen = createScreen(THREE);
      own(screen.tex);
    } catch {
      screen = null;
    }
  }
  sign(mon, screen?.tex ?? null, GURU.blue, 0.5, 0.375, 0, 0.325, -0.0005);
  sign(mon, maybe(own, () => bezelTexture(THREE)), GURU.white, 0.4, 0.0625, -0.1, 0.085, -0.0095);
  const monitorLed = own(new THREE.MeshBasicMaterial({ color: GURU.orange, fog: false }));
  block(mon, monitorLed, 0.03, 0.014, 0.01, 0.16, 0.085, -0.008);
  for (let i = 0; i < 3; i += 1) block(mon, mats.ink, 0.024, 0.024, 0.016, 0.21 + i * 0.035, 0.085, -0.006);
  return { screen, monitorLed };
}

/** Indicador de llenado de la ventana del disco (Workbench 1.3): columna con marco blanco, muescas y relleno. */
function buildGauge(kit: Kit, parent: ThreeNs.Object3D): Pick<Rig, 'gaugeFill' | 'gaugeMat'> {
  const { THREE, own, block, mats } = kit;
  const g = new THREE.Group();
  g.position.set(-0.47, TOP, -0.17);
  parent.add(g);
  block(g, mats.white, 0.1, 0.03, 0.1, 0, 0.015, 0, mats.lineInk);
  block(g, mats.white, 0.1, 0.62, 0.05, 0, 0.34, -0.02, mats.lineInk);
  block(g, mats.ink, 0.07, 0.56, 0.02, 0, 0.34, 0.012);
  for (let i = 0; i <= 8; i += 1) block(g, mats.paper, i % 4 === 0 ? 0.03 : 0.018, 0.008, 0.01, 0.06, 0.06 + i * 0.07, 0.01);
  block(g, mats.orange, 0.06, 0.04, 0.04, 0, 0.67, -0.02, mats.lineInk);
  const gaugeMat = own(new THREE.MeshBasicMaterial({ color: GURU.orange, fog: false }));
  const gaugeFill = new THREE.Group();
  gaugeFill.position.set(0, 0.065, 0.024);
  g.add(gaugeFill);
  block(gaugeFill, gaugeMat, 0.054, 1, 0.012, 0, 0.5, 0);
  gaugeFill.scale.y = 0.001;
  return { gaugeFill, gaugeMat };
}

/** Disquete maestro entero: carcasa superior con la cara «RELEASE», carcasa inferior, ventanilla y buje. */
function buildMaster(kit: Kit, geo: ThreeNs.BufferGeometry, faceTex: ThreeNs.Texture | null): DiskParts {
  const { THREE, own, block, mats } = kit;
  const group = new THREE.Group();
  const face = own(new THREE.MeshBasicMaterial({ color: faceTex ? GURU.white : GURU.orange, map: faceTex, fog: false }));
  const top = new THREE.Mesh(geo, [face, mats.ink]);
  const bottom = new THREE.Mesh(geo, mats.ink);
  bottom.position.y = -DISK_T / 2;
  group.add(top, bottom);
  block(group, mats.white, DISK * 0.47, 0.006, DISK * 0.33, 0, DISK_T / 2 + 0.002, -DISK * 0.335, mats.lineInk);
  block(group, mats.paper, DISK * 0.06, 0.004, DISK * 0.24, DISK * 0.14, DISK_T / 2 + 0.006, -DISK * 0.335);
  group.visible = false;
  return { group, face };
}

/** Piezas sueltas del disquete roto (ocultas hasta el fallo). */
function buildDebris(kit: Kit, parent: ThreeNs.Object3D, geo: ThreeNs.BufferGeometry, face: ThreeNs.MeshBasicMaterial): Debris {
  const { THREE, own, block, mats } = kit;
  const top = new THREE.Mesh(geo, [face, mats.ink]);
  const bottom = new THREE.Mesh(geo, mats.ink);
  // En grupo: la animación escala la pieza entera sin pisar las medidas de la caja.
  const shutter = new THREE.Group();
  block(shutter, mats.white, DISK * 0.47, 0.008, DISK * 0.33, 0, 0, 0, mats.lineInk);
  block(shutter, mats.ink, DISK * 0.08, 0.009, DISK * 0.22, DISK * 0.1, 0, 0.01);
  parent.add(shutter);
  const cookie = new THREE.Group();
  const ring = new THREE.Mesh(own(new THREE.CylinderGeometry(DISK * 0.42, DISK * 0.42, 0.004, 20)), mats.blue);
  const hub = new THREE.Mesh(own(new THREE.CylinderGeometry(DISK * 0.11, DISK * 0.11, 0.01, 12)), mats.paper);
  const track = new THREE.Mesh(own(new THREE.RingGeometry(DISK * 0.2, DISK * 0.24, 20)), mats.ink);
  track.rotation.x = -Math.PI / 2;
  track.position.y = 0.0025;
  cookie.add(ring, hub, track);
  parent.add(top, bottom, cookie);
  for (const o of [top, bottom, shutter, cookie]) o.visible = false;
  return { top, bottom, shutter, cookie };
}

/** Copias del disquete, cada una con su destello blanco del instante en que DiskCopy la escribe. */
function buildCopies(kit: Kit, parent: ThreeNs.Object3D, geo: ThreeNs.BufferGeometry): Copy[] {
  const { THREE, own, mats } = kit;
  const faces = [0, 1, 2, 3].map((k) => {
    const tex = maybe(own, () => diskTexture(THREE, 11 + k * 3, false, 64));
    return own(new THREE.MeshBasicMaterial({ color: tex ? GURU.white : GURU.orange, map: tex, fog: false }));
  });
  const out: Copy[] = [];
  for (let i = 0; i < COPIES; i += 1) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(geo, [faces[i % faces.length], mats.ink]);
    body.position.y = -DISK_T / 2;
    const flash = new THREE.Mesh(geo, i % 2 ? mats.orange : mats.paper);
    flash.position.y = -DISK_T / 2;
    flash.scale.setScalar(1.18);
    group.add(body, flash);
    group.visible = false;
    parent.add(group);
    out.push({ group, body, flash });
  }
  return out;
}

/** Estela de sprites: siluetas planas del disquete en los colores de la paleta. */
function buildGhosts(kit: Kit, parent: ThreeNs.Object3D, geo: ThreeNs.BufferGeometry): ThreeNs.Mesh[] {
  const { THREE, mats } = kit;
  const ghostMats = [mats.orange, mats.paper, mats.blue, mats.orange];
  return ghostMats.slice(0, GHOSTS).map((m) => {
    const g = new THREE.Mesh(geo, m);
    g.visible = false;
    parent.add(g);
    return g;
  });
}

/** Rectángulos del zoom del Workbench: marcos huecos de cuatro barras con su sombra negra. */
function buildZooms(kit: Kit, parent: ThreeNs.Object3D): Pick<Rig, 'zooms' | 'zoomRoot'> {
  const { THREE, block, mats } = kit;
  const zoomRoot = new THREE.Group();
  parent.add(zoomRoot);
  const zooms: ThreeNs.Group[] = [];
  for (let i = 0; i < ZOOMS; i += 1) {
    const f = new THREE.Group();
    const mat = i % 2 ? mats.paper : mats.orange;
    const t = 0.035;
    block(f, mat, 1, t, t, 0, 0.5, 0);
    block(f, mat, 1, t, t, 0, -0.5, 0);
    block(f, mat, t, 1, t, -0.5, 0, 0);
    block(f, mat, t, 1, t, 0.5, 0, 0);
    f.visible = false;
    zoomRoot.add(f);
    zooms.push(f);
  }
  return { zooms, zoomRoot };
}

/** Silueta de la nube de ocupado del Workbench 1.3 (X = nube, Z = letra). */
const CLOUD_ROWS = [
  '....XXXXX.....',
  '..XXXXXXXXX...',
  '.XXZZZZXXXXXX.',
  'XXXXXZXXZZZXXX',
  'XXXXZXXXXXZXXX',
  'XXXZZZZXXZXXXX',
  '.XXXXXXXZZZXX.',
  '...XXXXXXXX...',
] as const;

/** Nube «Zz» de ocupado hecha de vóxeles: blanca con borde de sombra y las zetas en negro. */
function buildCloud(kit: Kit, parent: ThreeNs.Object3D): ThreeNs.Group {
  const { THREE, own, mats } = kit;
  const cloud = new THREE.Group();
  const v = 0.034;
  const cells: { x: number; y: number; z: boolean }[] = [];
  CLOUD_ROWS.forEach((row, r) => {
    for (let c = 0; c < row.length; c += 1) if (row[c] !== '.') cells.push({ x: (c - row.length / 2) * v, y: (CLOUD_ROWS.length - r) * v, z: row[c] === 'Z' });
  });
  const geo = own(new THREE.BoxGeometry(v, v, v * 1.4));
  const fill = own(new THREE.InstancedMesh(geo, mats.paper, cells.length));
  const back = own(new THREE.InstancedMesh(geo, mats.ink, cells.length));
  const m4 = new THREE.Matrix4();
  cells.forEach((c, i) => {
    fill.setMatrixAt(i, m4.makeTranslation(c.x, c.y, c.z ? 0.012 : 0));
    back.setMatrixAt(i, m4.makeTranslation(c.x + v * 0.25, c.y - v * 0.25, -0.02));
  });
  const col = new THREE.Color();
  cells.forEach((c, i) => fill.setColorAt(i, col.setHex(c.z ? GURU.black : GURU.white)));
  fill.frustumCulled = false;
  back.frustumCulled = false;
  cloud.add(back, fill);
  cloud.visible = false;
  parent.add(cloud);
  return cloud;
}

/**
 * Monta el puesto Amiga completo dentro de `rig` (sin colocar ni escalar el grupo).
 *
 * @param kit kit de construcción.
 * @returns piezas animables.
 */
export function buildRig(kit: Kit): Rig {
  const { THREE, own } = kit;
  const rig = new THREE.Group();
  buildBox(kit, rig);
  const amiga = buildAmiga(kit, rig);
  const monitor = buildMonitor(kit, rig);
  const gauge = buildGauge(kit, rig);
  const geo = own(diskGeometry(THREE, DISK, DISK_T / 2));
  const faceTex = [maybe(own, () => releaseDiskTexture(THREE, false)), maybe(own, () => releaseDiskTexture(THREE, true))] as const;
  const master = buildMaster(kit, geo, faceTex[0]);
  rig.add(master.group);
  const debris = buildDebris(kit, rig, geo, master.face);
  const copies = buildCopies(kit, rig, geo);
  const ghosts = buildGhosts(kit, rig, geo);
  const zooms = buildZooms(kit, rig);
  const cloud = buildCloud(kit, rig);
  return { rig, ...amiga, ...monitor, ...gauge, master, faceTex, debris, copies, ghosts, ...zooms, cloud };
}
