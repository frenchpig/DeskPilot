/**
 * Sala de proceso por lotes del Ship it CRT: suelo técnico en pedestales sobre el monitor de la torre (baldosas con
 * rejilla y perforadas, luces de borde, balizas y cableado), unidad de cinta con su visor de cuatro dígitos, lectora de
 * fichas perforadas (tolva con pisón, estación de lectura y apiladora) e impresora de líneas con la torre de formularios
 * por la que sube el papel continuo. Solo construye; la animación vive en `rocket.ts`.
 */
import type * as ThreeNs from 'three';
import {
  AMBER, AMBER_DEEP, AMBER_DIM, AMBER_HOT, BAR, BODY, boxMaker, CASE, DARK, DECK_H, DESK, glowMaterial, OK, PAPER, REEL,
  sevenSeg, tapeReel, TRIM, WAIT, DANGER,
  type Edges, type Own, type Three,
} from './rocket-kit.ts';
import { boxAt, mergeGeos } from './world-geo.ts';

/** Medio ancho y medio fondo de la losa del suelo técnico. */
export const FLOOR_X = 0.7;
export const FLOOR_Z = 0.45;
/** Centros de los tres equipos sobre la losa. */
export const DRIVE_AT = { x: -0.5, z: -0.2 };
export const READER_AT = { x: -0.18, z: 0.2 };
export const PRINTER_AT = { x: 0.36, z: 0.02 };
/** Alto de la unidad de cinta. */
export const DRIVE_H = 1.22;
/** Cota (sobre la losa del lector) de la cara superior de la lectora, donde apoyan las fichas. */
export const READER_TOP = 0.28;
/** X locales de tolva y apiladora de la lectora. */
export const HOPPER_X = -0.12;
export const STACKER_X = 0.12;
/** Alto libre bajo la viga de la estación de lectura (las fichas pasan por debajo). */
export const BRIDGE_H = 0.2;
/** Boca de salida del papel (espacio de la impresora). */
export const SLOT_Y = 0.4;
export const SLOT_Z = -0.02;
/** Alto de un pliegue del papel continuo y pliegues que caben en la torre de formularios. */
export const FOLD_H = 0.13;
export const TOWER_FOLDS = 9;
/** Inclinación de los pliegues en el acordeón. */
export const FOLD_TILT = 0.24;
/** Paso vertical de un pliegue inclinado. */
export const FOLD_PITCH = FOLD_H * Math.cos(FOLD_TILT);
/** Ancho del papel continuo. */
export const PAPER_W = 0.4;

interface Brace {
  mesh: ThreeNs.Mesh;
  span: number;
  axis: 'x' | 'z';
  sign: number;
}

export interface Floor {
  group: ThreeNs.Group;
  chase: ThreeNs.Mesh[];
  beacons: ThreeNs.Mesh[];
  beaconMat: ThreeNs.MeshBasicMaterial;
  lightOn: ThreeNs.MeshBasicMaterial;
  lightOff: ThreeNs.MeshBasicMaterial;
  posts: { mesh: ThreeNs.Mesh; extra: number }[];
  braces: Brace[];
}

export interface Drive {
  group: ThreeNs.Group;
  reels: ThreeNs.Group[];
  lamps: ThreeNs.Mesh[];
  lampOn: ThreeNs.MeshBasicMaterial;
  lampOff: ThreeNs.MeshBasicMaterial;
  digits: ThreeNs.Mesh[][];
  segOn: ThreeNs.MeshBasicMaterial;
  segOff: ThreeNs.MeshBasicMaterial;
  beacon: ThreeNs.MeshBasicMaterial;
  /** Lazo de cinta suelta que cuelga del cristal cuando la cinta se parte. */
  loop: ThreeNs.Group;
}

export interface Reader {
  group: ThreeNs.Group;
  /** Pisón metálico que descansa sobre el mazo de la tolva. */
  weight: ThreeNs.Group;
  readMat: ThreeNs.MeshBasicMaterial;
  /** Cajón de confeti (los recortes de perforar) que se abre en el éxito. */
  chipBox: ThreeNs.Group;
  lamps: ThreeNs.Mesh[];
  lampMats: ThreeNs.MeshBasicMaterial[];
}

export interface Printer {
  group: ThreeNs.Group;
  /** Martillos de la línea de impresión (destellos). */
  hammers: ThreeNs.Mesh[];
  lamps: ThreeNs.Mesh[];
  lampMats: ThreeNs.MeshBasicMaterial[];
  /** Pila de papel ya impreso en la cesta trasera (escala Y = altura). */
  pile: ThreeNs.Mesh;
  /** Columna donde se cuelgan los pliegues del papel (origen en la boca). */
  column: ThreeNs.Group;
}

/**
 * Suelo técnico: losa con marco, retícula de baldosas, tres baldosas perforadas, recorte de cables, luces de borde
 * en cadena, balizas en las esquinas y pedestales con riostras que bajan hasta el techo del monitor (`fitStilts`).
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param edges trazador de aristas.
 * @returns grupo y piezas animables del suelo.
 */
export function buildFloor(THREE: Three, own: Own, edges: Edges): Floor {
  const group = new THREE.Group();
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const line = own(new THREE.LineBasicMaterial({ color: AMBER_DIM }));
  const lineHot = own(new THREE.LineBasicMaterial({ color: AMBER }));
  const lambert = (color: number) => own(new THREE.MeshLambertMaterial({ color }));
  const piece = boxMaker(THREE, box, group, edges);
  const top = DECK_H;

  piece(lambert(CASE), [FLOOR_X * 2, DECK_H, FLOOR_Z * 2], [0, DECK_H / 2, 0], lineHot);
  // Retícula de baldosas de 60 cm (a escala) y juntas oscuras.
  const seams: ThreeNs.BufferGeometry[] = [];
  for (let i = 1; i < 6; i += 1) seams.push(boxAt(THREE, 0.008, 0.004, FLOOR_Z * 2 - 0.02, -FLOOR_X + i * (FLOOR_X / 3), top + 0.002, 0));
  for (let i = 1; i < 4; i += 1) seams.push(boxAt(THREE, FLOOR_X * 2 - 0.02, 0.004, 0.008, 0, top + 0.002, -FLOOR_Z + i * (FLOOR_Z / 2)));
  group.add(new THREE.Mesh(own(mergeGeos(THREE, seams)), lambert(DARK)));

  // Baldosas perforadas: rejilla de agujeros sobre placa algo más clara.
  const vents = [{ x: -0.53, z: 0.32 }, { x: 0.12, z: 0.36 }, { x: 0.58, z: -0.34 }];
  const holes: ThreeNs.BufferGeometry[] = [];
  const plate = lambert(DESK);
  for (const v of vents) {
    piece(plate, [0.2, 0.006, 0.19], [v.x, top + 0.003, v.z], line);
    for (let i = 0; i < 6; i += 1) for (let j = 0; j < 6; j += 1) holes.push(boxAt(THREE, 0.014, 0.004, 0.014, v.x - 0.075 + i * 0.03, top + 0.006, v.z - 0.075 + j * 0.03));
  }
  group.add(new THREE.Mesh(own(mergeGeos(THREE, holes)), lambert(DARK)));
  // Recorte de cables con su cepillo tras la unidad de cinta.
  piece(lambert(DARK), [0.16, 0.008, 0.05], [-0.18, top + 0.004, -0.36], line);

  const lightOn = own(new THREE.MeshBasicMaterial({ color: AMBER }));
  const lightOff = own(new THREE.MeshBasicMaterial({ color: AMBER_DEEP }));
  const chase: ThreeNs.Mesh[] = [];
  const lamp = (x: number, z: number) => chase.push(piece(lightOff, [0.04, 0.02, 0.04], [x, top + 0.01, z]));
  for (let i = 0; i < 7; i += 1) lamp(-0.6 + i * 0.2, FLOOR_Z - 0.03);
  for (let i = 0; i < 3; i += 1) lamp(FLOOR_X - 0.03, 0.24 - i * 0.24);
  for (let i = 0; i < 7; i += 1) lamp(0.6 - i * 0.2, -FLOOR_Z + 0.03);
  for (let i = 0; i < 3; i += 1) lamp(-FLOOR_X + 0.03, -0.24 + i * 0.24);

  const beaconMat = own(new THREE.MeshBasicMaterial({ color: WAIT }));
  const beacons = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => piece(beaconMat, [0.055, 0.055, 0.055], [sx * (FLOOR_X - 0.04), top + 0.04, sz * (FLOOR_Z - 0.04)])));

  // Pedestales del suelo técnico, dentro de la huella del chasis (techo frontal ±0,4 local, trasera cónica ±0,26):
  // longitud 1 aquí; `fitStilts` los estira hasta el techo del monitor.
  const stilt = lambert(AMBER_DEEP);
  const posts = [
    { x: -0.36, z: 0.27, extra: 0 }, { x: 0.36, z: 0.27, extra: 0 }, { x: -0.25, z: -0.3, extra: 0.12 }, { x: 0.25, z: -0.3, extra: 0.12 },
  ].map(({ x, z, extra }) => ({ mesh: piece(stilt, [0.05, 1, 0.05], [x, -0.5, z], lineHot), extra }));
  for (const p of posts) piece(lambert(BODY), [0.1, 0.02, 0.1], [p.mesh.position.x, -0.01, p.mesh.position.z], line);
  const brace = (axis: 'x' | 'z', sign: number, span: number, x: number, z: number): Brace => ({ mesh: piece(stilt, [1, 1, 1], [x, -0.5, z], line), span, axis, sign });
  const braces = [
    brace('x', 1, 0.72, 0, 0.27), brace('x', -1, 0.72, 0, 0.27),
    brace('z', 1, 0.57, -0.3, -0.015), brace('z', -1, 0.57, -0.3, -0.015),
    brace('z', 1, 0.57, 0.3, -0.015), brace('z', -1, 0.57, 0.3, -0.015),
  ];
  return { group, chase, beacons, beaconMat, lightOn, lightOff, posts, braces };
}

/**
 * Ajusta pedestales y riostras a la distancia entre la losa y el techo del monitor.
 *
 * @param floor suelo montado.
 * @param len distancia vertical en unidades locales (≥ 0).
 */
export function fitStilts(floor: Floor, len: number): void {
  for (const { mesh, extra } of floor.posts) {
    mesh.scale.y = len + extra;
    mesh.position.y = -(len + extra) / 2;
  }
  for (const b of floor.braces) {
    const diag = Math.hypot(b.span, len);
    const tilt = Math.atan2(len, b.span) * b.sign;
    if (b.axis === 'x') b.mesh.scale.set(diag, 0.014, 0.014);
    else b.mesh.scale.set(0.014, 0.014, diag);
    b.mesh.position.y = -len / 2;
    b.mesh.rotation.set(b.axis === 'z' ? tilt : 0, 0, b.axis === 'x' ? tilt : 0);
  }
}

/**
 * Unidad de cinta del mainframe: carretes tras un cristal, panel de luces, conmutadores, rejilla, visor de cuatro
 * dígitos (estado del trabajo), baliza en el techo y el lazo de cinta suelta (oculto) para el fallo.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param edges trazador de aristas.
 * @returns grupo y piezas animables de la unidad.
 */
export function buildDrive(THREE: Three, own: Own, edges: Edges): Drive {
  const group = new THREE.Group();
  group.position.set(DRIVE_AT.x, DECK_H, DRIVE_AT.z);
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const line = own(new THREE.LineBasicMaterial({ color: AMBER_DIM }));
  const lambert = (color: number) => own(new THREE.MeshLambertMaterial({ color }));
  const piece = boxMaker(THREE, box, group, edges);
  const W = 0.32;
  const H = DRIVE_H;
  const D = 0.34;
  const front = D / 2;

  piece(lambert(CASE), [W, H, D], [0, H / 2, 0], own(new THREE.LineBasicMaterial({ color: AMBER })));
  piece(lambert(DARK), [W - 0.04, 0.52, 0.01], [0, 0.86, front + 0.004], line);
  piece(lambert(BODY), [W + 0.02, 0.04, D + 0.02], [0, H + 0.02, 0], line);
  piece(lambert(BODY), [W + 0.02, 0.05, D + 0.02], [0, 0.025, 0], line);
  const tape = lambert(0x2a1a04);
  const reelMats = { flange: lambert(REEL), tape, hub: lambert(TRIM), line };
  const reels = [0.99, 0.73].map((y, i) => {
    const r = tapeReel(THREE, own, edges, reelMats);
    r.position.set(0, y, front + 0.03);
    r.rotation.z = i * 0.7;
    group.add(r);
    return r;
  });
  // Cinta tensada entre carretes, cabezal y columnas de vacío a los lados.
  piece(tape, [0.008, 0.26, 0.01], [0.085, 0.86, front + 0.03]);
  piece(lambert(TRIM), [0.03, 0.04, 0.03], [0.1, 0.86, front + 0.03], line);
  for (const sx of [-1, 1]) piece(lambert(AMBER_DEEP), [0.022, 0.46, 0.012], [sx * 0.128, 0.86, front + 0.012], line);
  const glass = new THREE.Mesh(own(new THREE.PlaneGeometry(W - 0.05, 0.52)), glowMaterial(THREE, own, AMBER, 0.06));
  glass.position.set(0, 0.86, front + 0.062);
  group.add(glass);

  // Panel de luces (5 × 3), conmutadores y rejilla.
  piece(lambert(DARK), [W - 0.04, 0.3, 0.01], [0, 0.42, front + 0.004], line);
  const lampOn = own(new THREE.MeshBasicMaterial({ color: AMBER }));
  const lampOff = own(new THREE.MeshBasicMaterial({ color: AMBER_DEEP }));
  const lamps: ThreeNs.Mesh[] = [];
  for (let r = 0; r < 5; r += 1) {
    for (let c = 0; c < 3; c += 1) lamps.push(piece(lampOff, [0.04, 0.03, 0.012], [-0.08 + c * 0.08, 0.52 - r * 0.05, front + 0.012]));
  }
  const toggle = lambert(TRIM);
  for (let c = 0; c < 5; c += 1) piece(toggle, [0.014, 0.05, 0.03], [-0.1 + c * 0.05, 0.19, front + 0.016], line);
  const slat = lambert(BODY);
  for (let i = 0; i < 4; i += 1) piece(slat, [W - 0.08, 0.012, 0.012], [0, 0.07 + i * 0.022, front + 0.006]);

  // Visor de estado: cuatro dígitos en una ventanilla negra.
  piece(lambert(DARK), [W - 0.03, 0.15, 0.012], [0, H - 0.1, front + 0.006], line);
  const segOn = own(new THREE.MeshBasicMaterial({ color: AMBER_HOT }));
  const segOff = own(new THREE.MeshBasicMaterial({ color: 0x1f1503 }));
  const digits = [-0.105, -0.035, 0.035, 0.105].map((x) => sevenSeg(THREE, box, segOff, group, [x, H - 0.1, front + 0.016], 0.095));

  const beacon = own(new THREE.MeshBasicMaterial({ color: WAIT }));
  piece(lambert(AMBER_DEEP), [0.05, 0.03, 0.05], [0.09, H + 0.055, 0.06], line);
  piece(beacon, [0.06, 0.07, 0.06], [0.09, H + 0.105, 0.06]);
  piece(lambert(TRIM), [0.012, 0.16, 0.012], [-0.1, H + 0.12, -0.08]);

  const loop = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.085, 0.8, front + 0.07), new THREE.Vector3(-0.05, 0.58, front + 0.13), new THREE.Vector3(-0.12, 0.32, front + 0.19),
    new THREE.Vector3(-0.04, 0.14, front + 0.24), new THREE.Vector3(-0.14, 0.02, front + 0.29), new THREE.Vector3(-0.02, 0.006, front + 0.33),
  ]);
  loop.add(new THREE.Mesh(own(new THREE.TubeGeometry(curve, 40, 0.013, 4)), lambert(0x4a3008)));
  loop.visible = false;
  group.add(loop);
  return { group, reels, lamps, lampOn, lampOff, digits, segOn, segOff, beacon, loop };
}

/**
 * Lectora de fichas perforadas: armario con panel de mandos, tolva con guías y pisón, estación de lectura en puente
 * con su lámpara, apiladora con bolsillos y el cajón de recortes al frente.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param edges trazador de aristas.
 * @returns grupo y piezas animables de la lectora.
 */
export function buildReader(THREE: Three, own: Own, edges: Edges): Reader {
  const group = new THREE.Group();
  group.position.set(READER_AT.x, DECK_H, READER_AT.z);
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const line = own(new THREE.LineBasicMaterial({ color: AMBER_DIM }));
  const lineHot = own(new THREE.LineBasicMaterial({ color: AMBER }));
  const lambert = (color: number) => own(new THREE.MeshLambertMaterial({ color }));
  const piece = boxMaker(THREE, box, group, edges);
  const top = READER_TOP;

  piece(lambert(BODY), [0.46, 0.04, 0.32], [0, 0.02, 0], line);
  piece(lambert(CASE), [0.44, top - 0.06, 0.3], [0, 0.04 + (top - 0.06) / 2, 0], lineHot);
  piece(lambert(BODY), [0.47, 0.02, 0.33], [0, top - 0.01, 0], line);
  // Tolva: base, respaldo y guías laterales.
  const steel = lambert(AMBER_DEEP);
  piece(steel, [0.2, 0.01, 0.1], [HOPPER_X, top + 0.005, 0], line);
  piece(steel, [0.012, 0.22, 0.1], [HOPPER_X - 0.1, top + 0.11, 0], line);
  for (const sz of [-1, 1]) piece(steel, [0.18, 0.12, 0.008], [HOPPER_X, top + 0.06, sz * 0.054], line);
  const weight = new THREE.Group();
  weight.position.set(HOPPER_X, top + 0.1, 0);
  const lump = boxMaker(THREE, box, weight, edges);
  lump(lambert(TRIM), [0.15, 0.03, 0.06], [0, 0.015, 0], line);
  lump(lambert(REEL), [0.04, 0.025, 0.02], [0, 0.04, 0], line);
  group.add(weight);
  // Estación de lectura: puente con lámpara bajo la viga.
  for (const sz of [-1, 1]) piece(lambert(CASE), [0.05, BRIDGE_H, 0.02], [0, top + BRIDGE_H / 2, sz * 0.062], line);
  piece(lambert(CASE), [0.07, 0.03, 0.15], [0, top + BRIDGE_H + 0.015, 0], lineHot);
  const readMat = glowMaterial(THREE, own, AMBER_HOT, 0.15);
  piece(readMat, [0.05, 0.012, 0.11], [0, top + BRIDGE_H - 0.008, 0]);
  // Apiladora: bandeja, labio frontal y separadores de bolsillo.
  piece(steel, [0.2, 0.01, 0.1], [STACKER_X, top + 0.005, 0], line);
  piece(steel, [0.012, 0.08, 0.1], [STACKER_X + 0.1, top + 0.04, 0], line);
  for (const sz of [-1, 1]) piece(steel, [0.18, 0.05, 0.008], [STACKER_X, top + 0.025, sz * 0.054], line);

  // Panel de mandos: lámparas READY / END OF FILE / CHECK y pulsadores.
  piece(lambert(DARK), [0.2, 0.08, 0.008], [0.08, 0.17, 0.152], line);
  const lampMats = [OK, AMBER, DANGER].map((c) => own(new THREE.MeshBasicMaterial({ color: c })));
  const lamps = lampMats.map((m, i) => piece(m, [0.04, 0.026, 0.01], [0.02 + i * 0.06, 0.19, 0.157]));
  for (let i = 0; i < 3; i += 1) piece(lambert(TRIM), [0.03, 0.02, 0.016], [0.02 + i * 0.06, 0.148, 0.16], line);
  // Rejilla lateral.
  const vent = lambert(DARK);
  for (let i = 0; i < 5; i += 1) piece(vent, [0.006, 0.014, 0.2], [-0.222, 0.08 + i * 0.03, 0]);

  // Cajón de recortes: frente con tirador; se desliza hacia +z.
  const chipBox = new THREE.Group();
  chipBox.position.set(-0.1, 0.1, 0.15);
  const drawer = edges(new THREE.Mesh(box, lambert(DESK)), line);
  drawer.scale.set(0.16, 0.07, 0.01);
  const pull = new THREE.Mesh(box, lambert(TRIM));
  pull.scale.set(0.06, 0.012, 0.012);
  pull.position.set(0, 0, 0.012);
  const tray = new THREE.Mesh(box, lambert(DARK));
  tray.scale.set(0.15, 0.05, 0.14);
  tray.position.set(0, -0.005, -0.07);
  const chips = new THREE.Mesh(box, lambert(PAPER));
  chips.scale.set(0.13, 0.02, 0.12);
  chips.position.set(0, 0.012, -0.07);
  chipBox.add(drawer, pull, tray, chips);
  group.add(chipBox);
  return { group, weight, readMat, chipBox, lamps, lampMats };
}

/**
 * Impresora de líneas: zócalo, cuerpo, tapa inclinada con la ventanilla de la línea de impresión (martillos), capó
 * trasero, boca de salida, panel de lámparas, rejillas, torre de formularios con su rodillo, cesta trasera con la pila
 * impresa y la caja de papel virgen al frente con la tira que entra.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param edges trazador de aristas.
 * @returns grupo y piezas animables de la impresora.
 */
export function buildPrinter(THREE: Three, own: Own, edges: Edges): Printer {
  const group = new THREE.Group();
  group.position.set(PRINTER_AT.x, DECK_H, PRINTER_AT.z);
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const line = own(new THREE.LineBasicMaterial({ color: AMBER_DIM }));
  const lineHot = own(new THREE.LineBasicMaterial({ color: AMBER }));
  const lambert = (color: number) => own(new THREE.MeshLambertMaterial({ color }));
  const piece = boxMaker(THREE, box, group, edges);
  const caseMat = lambert(CASE);

  piece(lambert(BODY), [0.52, 0.04, 0.46], [0, 0.02, 0], line);
  piece(caseMat, [0.5, 0.3, 0.44], [0, 0.19, 0], lineHot);
  // Tapa delantera inclinada y capó trasero; entre ambos, la boca del papel.
  const lid = piece(caseMat, [0.5, 0.05, 0.22], [0, SLOT_Y - 0.035, 0.11], lineHot);
  lid.rotation.x = 0.16;
  piece(caseMat, [0.5, 0.08, 0.16], [0, SLOT_Y - 0.03, -0.14], lineHot);
  piece(lambert(DARK), [PAPER_W + 0.04, 0.012, 0.04], [0, SLOT_Y + 0.006, SLOT_Z], line);
  // Ventanilla de la línea de impresión con los martillos que destellan.
  piece(lambert(DARK), [0.42, 0.05, 0.01], [0, 0.3, 0.223], line);
  const hammerMat = glowMaterial(THREE, own, AMBER_HOT, 0.95);
  const hammers = Array.from({ length: 14 }, (_, i) => piece(hammerMat, [0.022, 0.03, 0.006], [-0.19 + i * 0.0292, 0.3, 0.229]));
  // Panel de lámparas (READY, PRINT, FORMS, CHECK) y pulsadores.
  piece(lambert(DARK), [0.16, 0.1, 0.008], [0.14, 0.17, 0.222], line);
  const lampMats = [OK, AMBER, WAIT, DANGER].map((c) => own(new THREE.MeshBasicMaterial({ color: c })));
  const lamps = lampMats.map((m, i) => piece(m, [0.03, 0.022, 0.01], [0.085 + i * 0.037, 0.195, 0.227]));
  for (let i = 0; i < 3; i += 1) piece(lambert(TRIM), [0.028, 0.02, 0.016], [0.1 + i * 0.04, 0.148, 0.23], line);
  // Rejillas laterales y placa de modelo.
  const slats: ThreeNs.BufferGeometry[] = [];
  for (const sx of [-1, 1]) for (let i = 0; i < 6; i += 1) slats.push(boxAt(THREE, 0.008, 0.012, 0.3, sx * 0.252, 0.1 + i * 0.03, 0));
  group.add(new THREE.Mesh(own(mergeGeos(THREE, slats)), lambert(DARK)));
  piece(lambert(AMBER_DIM), [0.12, 0.03, 0.006], [-0.14, 0.17, 0.222], line);

  // Torre de formularios: dos montantes, travesaño y rodillo por el que pasa el papel hacia la cesta.
  const towerTop = SLOT_Y + TOWER_FOLDS * FOLD_PITCH;
  const steel = lambert(AMBER_DEEP);
  for (const sx of [-1, 1]) {
    piece(steel, [0.022, towerTop - SLOT_Y + 0.04, 0.022], [sx * 0.24, (towerTop + SLOT_Y) / 2 + 0.02, -0.06], line);
    piece(lambert(TRIM), [0.04, 0.04, 0.04], [sx * 0.24, towerTop + 0.04, -0.06], line);
  }
  const roller = new THREE.Mesh(own(new THREE.CylinderGeometry(0.022, 0.022, 0.5, 10)), lambert(TRIM));
  roller.rotation.z = Math.PI / 2;
  roller.position.set(0, towerTop + 0.04, -0.03);
  group.add(edges(roller, line));
  piece(steel, [0.5, 0.016, 0.016], [0, SLOT_Y + 0.42, -0.06]);

  // Cesta trasera de alambre con la pila impresa.
  const basket = lambert(AMBER_DIM);
  for (const sx of [-1, 1]) piece(basket, [0.012, 0.18, 0.012], [sx * 0.21, 0.09, -0.42]);
  piece(basket, [0.43, 0.012, 0.012], [0, 0.18, -0.42]);
  for (const sx of [-1, 1]) piece(basket, [0.012, 0.012, 0.2], [sx * 0.21, 0.012, -0.33]);
  const pile = piece(lambert(PAPER), [PAPER_W, 1, 0.16], [0, 0.03, -0.33], line);
  pile.scale.y = 0.03;

  // Caja de papel virgen al frente, con pliegues a la vista y la tira que sube a la impresora.
  const carton = lambert(0x8a6418);
  piece(carton, [0.44, 0.1, 0.14], [0, 0.05, 0.34], line);
  for (let i = 0; i < 4; i += 1) piece(lambert(i % 2 ? BAR : PAPER), [PAPER_W, 0.014, 0.12], [0, 0.105 + i * 0.014, 0.34]);
  piece(lambert(PAPER), [PAPER_W, 0.003, 0.16], [0, 0.18, 0.28]).rotation.x = 0.9;

  const column = new THREE.Group();
  column.position.set(0, SLOT_Y, SLOT_Z);
  group.add(column);
  return { group, hammers, lamps, lampMats, pile, column };
}
