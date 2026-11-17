/**
 * Figuras y efectos del Ship it del Consejo: la cinta de inauguración entre dos postes dorados con su lazo, el alcalde
 * de la mascota (chistera, levita azul marino y banda roja) con las tijeras ceremoniales, los vecinos que aplauden, el
 * dirigible de SimCity 2000 con la pancarta «¡INAUGURADO!» y las partículas: confeti, escombros, humo y fuegos.
 */
import type * as ThreeNs from 'three';
import { BLD, CN, LOT, TOP, bar, put, type Kit } from './rocket-build.ts';
import { bannerTexture } from './rocket-tex.ts';

/** Cinta: postes y altura. */
export const RIBBON = { x0: -0.12, x1: 0.44, z: 0.56, y: TOP + 0.15 } as const;
export const RIBBON_MID = (RIBBON.x0 + RIBBON.x1) / 2;
export const MAYOR = { x: RIBBON_MID, z: 0.33 } as const;
/** Las figuras van a escala de maqueta, más grandes que el edificio, para leerse desde la cámara del Mundo. */
export const MAYOR_SCALE = 1.5;
const CITIZEN_SCALE = 1.4;
const SCISSORS_SCALE = 1.4;
/** Pivote de las tijeras, entre las manos del alcalde y la cinta, y su inclinación hacia la cinta. */
export const SCISSORS_AT = { x: RIBBON_MID, y: TOP + 0.17, z: 0.495, tilt: 0.3 } as const;
/** Giro de los hombros del alcalde al sostener las tijeras. */
export const HOLD = -0.9;
export const CONFETTI = 44;
export const RUBBLE = 26;
export const SMOKE = 9;

/** Pseudoaleatorio determinista en [0, 1). */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Cinta cortable: dos mitades que cuelgan de sus postes y el lazo central. */
export interface Ribbon {
  group: ThreeNs.Group;
  posts: ThreeNs.Group[];
  left: ThreeNs.Group;
  right: ThreeNs.Group;
  bow: ThreeNs.Group;
}

/** Poste dorado de catenaria con base y bola. */
function post(kit: Kit, x: number): ThreeNs.Group {
  const g = new kit.THREE.Group();
  g.position.set(x, TOP, RIBBON.z);
  put(kit, g, kit.cyl, kit.lam(CN.ink), [0.06, 0.012, 0.06], [0, 0.006, 0]);
  put(kit, g, kit.cyl, kit.lam(CN.gold), [0.02, 0.17, 0.02], [0, 0.097, 0]);
  put(kit, g, kit.ball, kit.lam(CN.gold), [0.034, 0.034, 0.034], [0, 0.188, 0]);
  return g;
}

/** Monta la cinta roja con su lazo. */
export function buildRibbon(kit: Kit): Ribbon {
  const group = new kit.THREE.Group();
  const posts = [post(kit, RIBBON.x0 - 0.012), post(kit, RIBBON.x1 + 0.012)];
  group.add(...posts);
  const red = kit.lam(CN.ribbon);
  const half = (RIBBON.x1 - RIBBON.x0) / 2;
  const left = new kit.THREE.Group();
  left.position.set(RIBBON.x0, RIBBON.y, RIBBON.z);
  put(kit, left, kit.box, red, [half, 0.032, 0.005], [half / 2, 0, 0]);
  const right = new kit.THREE.Group();
  right.position.set(RIBBON.x1, RIBBON.y, RIBBON.z);
  put(kit, right, kit.box, red, [half, 0.032, 0.005], [-half / 2, 0, 0]);
  const bow = new kit.THREE.Group();
  bow.position.set(RIBBON_MID, RIBBON.y, RIBBON.z + 0.008);
  for (const s of [-1, 1]) {
    const loop = put(kit, bow, kit.ring, red, [0.055, 0.04, 0.05], [s * 0.026, 0.004, 0]);
    loop.rotation.z = s * 0.35;
    bar(kit, bow, red, [0, 0, 0], [s * 0.03, -0.06, 0.004], 0.012);
  }
  put(kit, bow, kit.ball, red, [0.026, 0.026, 0.02], [0, 0, 0.004]);
  group.add(left, right, bow);
  return { group, posts, left, right, bow };
}

/** Alcalde con brazos articulados en los hombros. */
export interface Mayor {
  group: ThreeNs.Group;
  arms: ThreeNs.Group[];
}

/** Brazo colgando del hombro: manga y mano. */
function arm(kit: Kit, parent: ThreeNs.Object3D, x: number, y: number, len: number, sleeve: number, hand: number, w: number): ThreeNs.Group {
  const g = new kit.THREE.Group();
  g.position.set(x, y, 0);
  put(kit, g, kit.box, kit.lam(sleeve), [w, len, w * 1.1], [0, -len / 2, 0]);
  put(kit, g, kit.ball, kit.lam(hand), [w * 1.15, w * 1.15, w * 1.15], [0, -len, 0]);
  parent.add(g);
  return g;
}

/** Monta al alcalde de la mascota: chistera con cinta roja, levita, banda y medalla, bigote. */
export function buildMayor(kit: Kit): Mayor {
  const g = new kit.THREE.Group();
  g.position.set(MAYOR.x, TOP, MAYOR.z);
  g.scale.setScalar(MAYOR_SCALE);
  for (const x of [-0.017, 0.017]) {
    put(kit, g, kit.box, kit.lam(0x0f1d4a), [0.024, 0.08, 0.028], [x, 0.046, 0]);
    put(kit, g, kit.box, kit.lam(CN.black), [0.028, 0.012, 0.042], [x, 0.006, 0.006]);
  }
  put(kit, g, kit.box, kit.lam(CN.navy2), [0.078, 0.085, 0.052], [0, 0.125, 0]);
  put(kit, g, kit.box, kit.lam(CN.navy2), [0.07, 0.03, 0.04], [0, 0.08, -0.012]);
  put(kit, g, kit.box, kit.lam(CN.cream), [0.024, 0.062, 0.004], [0, 0.135, 0.027]);
  bar(kit, g, kit.lam(CN.ribbon), [-0.038, 0.162, 0.029], [0.036, 0.088, 0.029], 0.016);
  put(kit, g, kit.ball, kit.lam(CN.gold), [0.016, 0.016, 0.01], [0.016, 0.108, 0.036]);
  put(kit, g, kit.ball, kit.lam(CN.skin), [0.056, 0.056, 0.056], [0, 0.192, 0]);
  put(kit, g, kit.box, kit.lam(CN.black), [0.03, 0.007, 0.008], [0, 0.183, 0.027]);
  for (const x of [-0.011, 0.011]) put(kit, g, kit.box, kit.lam(CN.black), [0.006, 0.008, 0.004], [x, 0.198, 0.027]);
  put(kit, g, kit.cyl, kit.lam(CN.black), [0.076, 0.006, 0.076], [0, 0.216, 0]);
  put(kit, g, kit.cyl, kit.lam(CN.black), [0.048, 0.06, 0.048], [0, 0.249, 0]);
  put(kit, g, kit.cyl, kit.lam(CN.red), [0.05, 0.012, 0.05], [0, 0.226, 0]);
  const arms = [-0.048, 0.048].map((x) => arm(kit, g, x, 0.16, 0.075, CN.navy2, CN.skin, 0.022));
  return { group: g, arms };
}

/** Tijeras ceremoniales: dos hojas que giran en el eje del tornillo. */
export interface Scissors {
  group: ThreeNs.Group;
  blades: ThreeNs.Group[];
}

/** Monta las tijeras gigantes doradas (hojas plateadas, ojos dorados y lazo azul marino). */
export function buildScissors(kit: Kit): Scissors {
  const group = new kit.THREE.Group();
  group.position.set(SCISSORS_AT.x, SCISSORS_AT.y, SCISSORS_AT.z);
  group.rotation.x = SCISSORS_AT.tilt;
  group.scale.setScalar(SCISSORS_SCALE);
  const blades = [1, -1].map((s) => {
    const b = new kit.THREE.Group();
    const blade = put(kit, b, kit.box, kit.lam(CN.silver), [0.016, 0.007, 0.15], [0, s * 0.004, 0.075]);
    blade.rotation.x = s * -0.04;
    put(kit, b, kit.box, kit.lam(CN.gold), [0.016, 0.008, 0.035], [0, s * 0.006, -0.018]);
    const eye = put(kit, b, kit.ring, kit.lam(CN.gold), [0.05, 0.05, 0.05], [0, s * 0.02, -0.055]);
    eye.rotation.y = Math.PI / 2;
    group.add(b);
    return b;
  });
  put(kit, group, kit.ball, kit.lam(CN.gold), [0.018, 0.018, 0.018], [0, 0, 0]);
  put(kit, group, kit.box, kit.lam(CN.navy), [0.05, 0.02, 0.006], [0, 0, -0.005]);
  return { group, blades };
}

/** Vecino del barrio que aplaude. */
export interface Citizen {
  group: ThreeNs.Group;
  arms: ThreeNs.Group[];
  /** Posición de reposo. */
  home: readonly [number, number];
}

const CITIZENS: readonly (readonly [number, number])[] = [
  [-0.52, 0.32],
  [-0.24, 0.6],
  [0.56, 0.48],
  [0.52, 0.28],
  [0.6, 0.38],
];
const SHIRTS = [CN.green, CN.red, CN.yellow, CN.zone, 0xe9e4d2] as const;
const SKINS = [0xf0b994, 0xc98962, 0x9b6549, 0xe0a77f, 0xf2bd98] as const;
const HAIRS = [0x2a1d14, 0x5a3a22, 0x111111, 0x8a6a3a, 0x2a1d14] as const;

/** Monta los vecinos mirando hacia la cinta. */
export function buildCitizens(kit: Kit): Citizen[] {
  return CITIZENS.map(([x, z], i) => {
    const g = new kit.THREE.Group();
    g.position.set(x, TOP, z);
    g.scale.setScalar(CITIZEN_SCALE);
    g.rotation.y = Math.atan2(RIBBON_MID - x, RIBBON.z - z);
    put(kit, g, kit.box, kit.lam(0x34383e), [0.032, 0.05, 0.022], [0, 0.025, 0]);
    put(kit, g, kit.cyl, kit.lam(SHIRTS[i]), [0.046, 0.06, 0.036], [0, 0.08, 0]);
    put(kit, g, kit.ball, kit.lam(SKINS[i]), [0.04, 0.04, 0.04], [0, 0.128, 0]);
    put(kit, g, kit.box, kit.lam(HAIRS[i]), [0.04, 0.014, 0.04], [0, 0.146, -0.003]);
    const arms = [-0.028, 0.028].map((ax) => arm(kit, g, ax, 0.104, 0.048, SHIRTS[i], SKINS[i], 0.013));
    return { group: g, arms, home: [x, z] as const };
  });
}

/** Dirigible de SimCity 2000 que remolca la pancarta. */
export interface Blimp {
  group: ThreeNs.Group;
  prop: ThreeNs.Object3D;
  banner: ThreeNs.Group;
}

/** Monta el dirigible (eje largo en x, morro hacia +x) con la pancarta detrás. */
export function buildBlimp(kit: Kit): Blimp {
  const THREE = kit.THREE;
  const group = new THREE.Group();
  put(kit, group, kit.ball, kit.lam(0xe8e6de), [0.84, 0.26, 0.26], [0, 0, 0]);
  for (const [x, len, color, r] of [[0.06, 0.09, CN.navy, 0.268], [-0.18, 0.03, CN.yellow, 0.236], [0.2, 0.03, CN.yellow, 0.226]] as const) {
    const band = put(kit, group, kit.cyl, kit.lam(color), [r, len, r], [x, 0, 0]);
    band.rotation.z = Math.PI / 2;
  }
  const fin = kit.lam(CN.navy);
  for (const s of [-1, 1]) {
    put(kit, group, kit.box, fin, [0.13, 0.11, 0.012], [-0.36, s * 0.1, 0]);
    put(kit, group, kit.box, fin, [0.13, 0.012, 0.11], [-0.36, 0, s * 0.1]);
  }
  put(kit, group, kit.box, kit.lam(CN.cream), [0.16, 0.05, 0.065], [0.03, -0.15, 0]);
  put(kit, group, kit.box, kit.lam(CN.glass), [0.12, 0.018, 0.067], [0.04, -0.145, 0]);
  const prop = new THREE.Group();
  prop.position.set(-0.06, -0.15, 0);
  put(kit, prop, kit.box, kit.lam(CN.ink), [0.006, 0.08, 0.014], [0, 0, 0]);
  group.add(prop);
  const line = kit.lam(CN.ink);
  bar(kit, group, line, [-0.42, 0, 0], [-0.62, -0.06, 0], 0.004);
  const banner = new THREE.Group();
  banner.position.set(-0.62, -0.06, 0);
  const map = kit.own(bannerTexture(THREE, '¡INAUGURADO!'));
  const cloth = kit.own(new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }));
  put(kit, banner, kit.plane, cloth, [0.92, 0.17, 1], [-0.46, 0, 0]);
  put(kit, banner, kit.box, kit.lam(CN.wood), [0.008, 0.19, 0.008], [0, 0, 0]);
  group.add(banner);
  group.visible = false;
  return { group, prop, banner };
}

/** Partículas y restos: confeti, escombros, humo y fuegos. */
export interface Effects {
  confetti: ThreeNs.InstancedMesh;
  rubble: ThreeNs.InstancedMesh;
  smoke: ThreeNs.Mesh[];
  smokeMat: ThreeNs.MeshLambertMaterial;
  fires: ThreeNs.Mesh[];
}

const CONFETTI_COLORS = [CN.yellow, CN.navy, CN.ribbon, CN.green, 0xffffff, CN.zone] as const;
const RUBBLE_COLORS = [CN.concrete, 0xeee4cc, CN.primer, CN.slab, CN.steel, 0x6a6e76] as const;

/** Escombros apilados en cono sobre la huella del edificio (deterministas). */
function placeRubble(kit: Kit, mesh: ThreeNs.InstancedMesh): void {
  const dummy = new kit.THREE.Object3D();
  const color = new kit.THREE.Color();
  for (let i = 0; i < RUBBLE; i += 1) {
    const r = 0.04 + rand(i * 1.7) * 0.3;
    const a = i * 2.4;
    const s = 0.05 + rand(i * 3.3) * 0.07;
    const y = TOP + Math.max(0, 0.2 * (1 - r / 0.34)) + s * 0.4;
    dummy.position.set(BLD.x + Math.cos(a) * r, y, BLD.z + Math.sin(a) * r * 0.85);
    dummy.rotation.set(rand(i) * 1.2, rand(i + 7) * 3, rand(i + 3) * 1.2);
    dummy.scale.set(s * (1 + rand(i + 1)), s * 0.7, s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, color.setHex(RUBBLE_COLORS[i % RUBBLE_COLORS.length]));
  }
  mesh.instanceMatrix.needsUpdate = true;
}

/** Monta las partículas (ocultas o con `count` 0 hasta que haga falta). */
export function buildEffects(kit: Kit, parent: ThreeNs.Object3D): Effects {
  const THREE = kit.THREE;
  const confetti = new THREE.InstancedMesh(kit.box, kit.own(new THREE.MeshBasicMaterial({ color: 0xffffff })), CONFETTI);
  const color = new THREE.Color();
  for (let i = 0; i < CONFETTI; i += 1) confetti.setColorAt(i, color.setHex(CONFETTI_COLORS[i % CONFETTI_COLORS.length]));
  confetti.count = 0;
  confetti.frustumCulled = false;
  const rubble = new THREE.InstancedMesh(kit.box, kit.own(new THREE.MeshLambertMaterial({ color: 0xffffff })), RUBBLE);
  placeRubble(kit, rubble);
  rubble.count = 0;
  const smokeMat = kit.own(new THREE.MeshLambertMaterial({ color: 0x55585e, transparent: true, opacity: 0.78, depthWrite: false }));
  const smoke = Array.from({ length: SMOKE }, () => {
    const m = new THREE.Mesh(kit.box, smokeMat);
    m.visible = false;
    parent.add(m);
    return m;
  });
  const fires = Array.from({ length: 5 }, (_, i) => {
    const a = i * 1.3;
    const m = put(kit, parent, kit.cone, kit.flat(i % 2 ? 0xffd23a : 0xff7a1a), [0.08, 0.16, 0.08], [BLD.x + Math.cos(a) * 0.14, TOP + 0.16, BLD.z + Math.sin(a) * 0.12]);
    m.visible = false;
    return m;
  });
  parent.add(confetti, rubble);
  return { confetti, rubble, smoke, smokeMat, fires };
}

/** Límite del solar para saber si una pieza cae encima o se pierde. */
export function onLot(x: number, z: number): boolean {
  return Math.abs(x) < LOT && Math.abs(z) < LOT;
}
