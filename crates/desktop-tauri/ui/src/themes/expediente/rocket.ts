/**
 * Ship it de la piel Expediente: no despega un cohete, se cierra el caso con una tirada. Sobre la pila de carpetas se
 * monta una mesa de juego de patas torneadas (el dado de la torre queda debajo, entre las patas) con tapete verde y
 * filo de latón: el expediente abierto, el cubilete de cuero, dos dados, el dial de la tirada sobre su caballete, la
 * lámpara de cuello de cisne y el cenicero que humea. Preparar = las hojas del caso vuelan a la carpeta; verificar =
 * el cubilete se agita y el dial se llena de muescas; desplegar = la tirada (los dados ruedan) mientras las ocho voces
 * atan cabos con hilos de su color; éxito = doble seis, la carpeta se cierra, sello «tramitado» y el expediente sale
 * despachado hacia el cielo con sus hojas detrás; fallo = doble uno, sello rojo, los hilos se rompen, las hojas
 * revientan chamuscadas, una pata cede y la lámpara se apaga; sin confirmar = un dado se queda de canto.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import { dieGeometry } from './world-geo.ts';
import { EX } from './world-palette.ts';
import { dieAtlas, glowTexture, paperTexture, typedTexture, woodTexture } from './world-tex.ts';

type Three = typeof ThreeNs;
type Own = <T extends { dispose(): void }>(o: T) => T;
type Vec3 = ThreeNs.Vector3;

/** Escala del conjunto respecto a sus medidas de diseño. */
const S = 1.38;
/** Pie de las patas respecto al ancla (el ancla queda por encima del techo real de la pila). */
const BASE_Y = -0.11;
/** Altura de las patas: el dado de la torre salta por debajo del tablero sin tocarlo. */
const LEG_H = 0.66;
/** Separación de las patas: apoyan dentro del techo de la pila (0,84 × 0,62). */
const LEG_X = 0.29;
const LEG_Z = 0.2;
/** Superficie del tapete en coordenadas del tablero. */
const F = 0.056;
const DIE = 0.15;
const FOLDER = { x: -0.08, z: 0.08 };
const COVER_OPEN = Math.PI * 0.78;
const PIN_COUNT = 8;
const PIN_RING = 0.46;
const PIN_Y = 0.62;
const SHEET_COUNT = 10;
const PUFF_COUNT = 26;
const TICKS = 12;
/** Altura (en el tablero) a la que el expediente despachado sale de cuadro. */
const FLY_MAX = 12;
const SETTLE = 0.55;
const AFTER_SUCCESS = 6.2;
const AFTER_FAILURE = 5;
const FELT = 0x2c6a4e;
const NAVY = 0x14222e;
const TICK_OFF = 0x2c3d49;
const CHAR = 0x22170f;
const SMOKE = 0x8c8f8a;
const SOOT = 0x2b2a28;

interface Puff {
  mesh: ThreeNs.Mesh;
  mat: ThreeNs.MeshLambertMaterial;
  vel: Vec3;
  age: number;
  life: number;
  from: number;
  to: number;
  opacity: number;
}

interface Sheet {
  mesh: ThreeNs.Mesh;
  vel: Vec3;
  spin: Vec3;
}

interface Pin {
  group: ThreeNs.Group;
  thread: ThreeNs.Mesh;
  threadMat: ThreeNs.MeshBasicMaterial;
  vel: Vec3;
}

interface Folder {
  group: ThreeNs.Group;
  cover: ThreeNs.Group;
  mats: ThreeNs.MeshLambertMaterial[];
  colors: number[];
  seal: ThreeNs.Group;
  sealMat: ThreeNs.MeshBasicMaterial;
  check: ThreeNs.Group;
  cross: ThreeNs.Group;
}

interface Table {
  group: ThreeNs.Group;
  deck: ThreeNs.Group;
  brokenLeg: ThreeNs.Group;
}

interface Lamp {
  group: ThreeNs.Group;
  bulb: ThreeNs.MeshBasicMaterial;
  cone: ThreeNs.MeshBasicMaterial;
  pool: ThreeNs.MeshBasicMaterial;
}

interface Dial {
  group: ThreeNs.Group;
  ticks: ThreeNs.MeshBasicMaterial[];
  needle: ThreeNs.Object3D;
}

interface Kit {
  THREE: Three;
  own: Own;
  lambert: (color: number, map?: ThreeNs.Texture | null) => ThreeNs.MeshLambertMaterial;
  basic: (color: number, extra?: ThreeNs.MeshBasicMaterialParameters) => ThreeNs.MeshBasicMaterial;
  /** Caja unitaria escalada y colocada dentro de `parent`. */
  piece: (parent: ThreeNs.Object3D, mat: ThreeNs.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) => ThreeNs.Mesh;
}

/** @returns `true` si el sistema pide movimiento reducido (sin `window`, como en las pruebas, `false`). */
function prefersCalm(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Textura procedural de la piel si hay lienzo 2D; sin DOM (pruebas) devuelve `null` y el material queda en color liso.
 *
 * @param make fábrica de `world-tex.ts`.
 * @returns la textura o `null`.
 */
function maybeTexture(make: () => ThreeNs.Texture): ThreeNs.Texture | null {
  if (typeof document === 'undefined') return null;
  try {
    return make();
  } catch {
    return null;
  }
}

/** Valor pseudoaleatorio estable en [0, 1) para `i` (mismo reparto en cada tirada). */
function hash(i: number): number {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Suavizado cúbico de `u`, limitado a [0, 1]. */
function ease(u: number): number {
  const k = u < 0 ? 0 : u > 1 ? 1 : u;
  return k * k * (3 - 2 * k);
}

/** Reloj escalonado: el movimiento de la piel avanza a saltos de `fps` (perfil `steps`). */
function stepped(t: number, fps: number): number {
  return Math.floor(t * fps) / fps;
}

/**
 * Herramientas de construcción compartidas: caja unitaria y fábricas de material registradas para liberarse.
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @returns kit de construcción.
 */
function makeKit(THREE: Three, own: Own): Kit {
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  return {
    THREE,
    own,
    lambert: (color, map) => own(new THREE.MeshLambertMaterial({ color, map: map ?? null })),
    basic: (color, extra) => own(new THREE.MeshBasicMaterial({ color, ...extra })),
    piece: (parent, mat, sx, sy, sz, x, y, z) => {
      const m = new THREE.Mesh(box, mat);
      m.scale.set(sx, sy, sz);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    },
  };
}

/**
 * Pata torneada: bola de pie, fuste cónico, bulbo, collarín de latón y dado cuadrado bajo el faldón.
 *
 * @param k kit de construcción.
 * @param wood material de la madera.
 * @param brass material del latón.
 * @returns grupo de la pata con el pie en y = 0.
 */
function buildLeg(k: Kit, wood: ThreeNs.Material, brass: ThreeNs.Material): ThreeNs.Group {
  const { THREE, own } = k;
  const leg = new THREE.Group();
  const foot = new THREE.Mesh(own(new THREE.SphereGeometry(0.032, 10, 8)), brass);
  foot.position.y = 0.03;
  const shaft = new THREE.Mesh(own(new THREE.CylinderGeometry(0.026, 0.017, 0.38, 10)), wood);
  shaft.position.y = 0.24;
  const bulb = new THREE.Mesh(own(new THREE.SphereGeometry(0.036, 10, 8)), wood);
  bulb.position.y = 0.45;
  bulb.scale.set(1, 1.3, 1);
  const collar = new THREE.Mesh(own(new THREE.CylinderGeometry(0.034, 0.034, 0.018, 12)), brass);
  collar.position.y = 0.51;
  leg.add(foot, shaft, bulb, collar);
  k.piece(leg, wood, 0.06, 0.14, 0.06, 0, LEG_H - 0.07, 0);
  return leg;
}

/**
 * Mesa de juego de la tirada: cuatro patas torneadas sobre la pila, faldón con cajón y tablero de nogal con tapete
 * verde enmarcado en latón. `deck` es el tablero (todo lo de encima cuelga de él y se ladea si cede una pata).
 *
 * @param k kit de construcción.
 * @returns mesa, tablero y la pata que cede en el fallo.
 */
function buildTable(k: Kit): Table {
  const { THREE } = k;
  const group = new THREE.Group();
  const wood = k.lambert(0x8a5e3e, maybeTexture(() => woodTexture(THREE)));
  const woodDark = k.lambert(EX.woodDark);
  const brass = k.lambert(EX.brass);
  const legs: ThreeNs.Group[] = [];
  for (const [x, z] of [[-LEG_X, -LEG_Z], [LEG_X, LEG_Z], [LEG_X, -LEG_Z], [-LEG_X, LEG_Z]] as const) {
    const leg = buildLeg(k, wood, brass);
    leg.position.set(x, 0, z);
    group.add(leg);
    legs.push(leg);
  }
  // Faldón entre las patas, con cajón y tirador al frente.
  const apron = LEG_H - 0.035;
  k.piece(group, woodDark, LEG_X * 2 + 0.02, 0.07, 0.02, 0, apron, LEG_Z + 0.01);
  k.piece(group, woodDark, LEG_X * 2 + 0.02, 0.07, 0.02, 0, apron, -LEG_Z - 0.01);
  k.piece(group, woodDark, 0.02, 0.07, LEG_Z * 2 + 0.02, LEG_X + 0.01, apron, 0);
  k.piece(group, woodDark, 0.02, 0.07, LEG_Z * 2 + 0.02, -LEG_X - 0.01, apron, 0);
  k.piece(group, wood, 0.24, 0.048, 0.008, 0, apron, LEG_Z + 0.024);
  k.piece(group, brass, 0.06, 0.012, 0.016, 0, apron, LEG_Z + 0.032);

  const deck = new THREE.Group();
  deck.position.y = LEG_H;
  group.add(deck);
  k.piece(deck, woodDark, 1.04, 0.02, 0.82, 0, 0.008, 0);
  k.piece(deck, wood, 1.0, 0.04, 0.78, 0, 0.032, 0);
  const felt = k.lambert(FELT);
  k.piece(deck, felt, 0.86, 0.006, 0.64, 0, F - 0.003, 0);
  // Filo de latón alrededor del tapete y cantoneras en las esquinas.
  k.piece(deck, brass, 0.89, 0.012, 0.016, 0, F + 0.002, 0.328);
  k.piece(deck, brass, 0.89, 0.012, 0.016, 0, F + 0.002, -0.328);
  k.piece(deck, brass, 0.016, 0.012, 0.67, 0.437, F + 0.002, 0);
  k.piece(deck, brass, 0.016, 0.012, 0.67, -0.437, F + 0.002, 0);
  for (const [x, z] of [[-0.49, -0.38], [0.49, -0.38], [0.49, 0.38], [-0.49, 0.38]] as const) k.piece(deck, brass, 0.05, 0.046, 0.05, x, 0.026, z);
  return { group, deck, brokenLeg: legs[1] };
}

/**
 * Sello estampado: doble aro de tinta con una marca de visto (éxito) o una cruz (fallo); geometría pura, sin lienzo.
 *
 * @param k kit de construcción.
 * @returns grupo del sello, su material de tinta y las dos marcas.
 */
function buildSeal(k: Kit): Pick<Folder, 'seal' | 'sealMat' | 'check' | 'cross'> {
  const { THREE, own } = k;
  const sealMat = k.basic(EX.green, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  const seal = new THREE.Group();
  for (const [r0, r1] of [[0.078, 0.092], [0.062, 0.067]] as const) {
    const ring = new THREE.Mesh(own(new THREE.RingGeometry(r0, r1, 32)), sealMat);
    ring.rotation.x = -Math.PI / 2;
    seal.add(ring);
  }
  const check = new THREE.Group();
  k.piece(check, sealMat, 0.05, 0.002, 0.014, -0.02, 0, 0.012).rotation.y = -0.85;
  k.piece(check, sealMat, 0.09, 0.002, 0.014, 0.018, 0, -0.004).rotation.y = 0.95;
  const cross = new THREE.Group();
  k.piece(cross, sealMat, 0.1, 0.002, 0.016, 0, 0, 0).rotation.y = Math.PI / 4;
  k.piece(cross, sealMat, 0.1, 0.002, 0.016, 0, 0, 0).rotation.y = -Math.PI / 4;
  seal.add(check, cross);
  seal.rotation.y = -0.22;
  seal.visible = false;
  return { seal, sealMat, check, cross };
}

/**
 * Expediente: carpeta de manila con pestaña, hojas mecanografiadas, tapa con bisagra en el lomo, etiqueta del caso y
 * cierre de cordel rojo entre dos botones de latón. Los materiales son propios para poder chamuscarlos.
 *
 * @param k kit de construcción.
 * @returns carpeta, tapa articulada, materiales y sello.
 */
function buildFolder(k: Kit): Folder {
  const { THREE } = k;
  const paperMap = maybeTexture(() => paperTexture(THREE));
  const typedMap = maybeTexture(() => typedTexture(THREE));
  const colors = [EX.manila, 0xc9a660, EX.parch, EX.paper, EX.tie, EX.brass];
  const mats = colors.map((c, i) => k.lambert(c, i < 2 ? paperMap : i === 2 ? typedMap : null));
  const [manila, manilaDark, typed, paper, tie, brass] = mats;
  const group = new THREE.Group();
  group.position.set(FOLDER.x, F, FOLDER.z);
  k.piece(group, manila, 0.44, 0.01, 0.32, 0, 0.005, 0);
  k.piece(group, manilaDark, 0.13, 0.01, 0.045, 0.1, 0.005, -0.18);
  for (let i = 0; i < 4; i += 1) k.piece(group, i === 3 ? typed : paper, 0.4, 0.004, 0.29, 0.006 * i, 0.012 + i * 0.004, 0.004 * i).rotation.y = (hash(i) - 0.5) * 0.06;
  // Tapa con bisagra en el lomo (x = -0,22): etiqueta, botones y cordel van por fuera.
  const cover = new THREE.Group();
  cover.position.set(-0.22, 0.03, 0);
  group.add(cover);
  k.piece(cover, manila, 0.44, 0.008, 0.32, 0.22, 0.004, 0);
  k.piece(cover, paper, 0.16, 0.002, 0.06, 0.26, 0.009, -0.07);
  k.piece(cover, manilaDark, 0.12, 0.002, 0.006, 0.25, 0.0105, -0.08);
  k.piece(cover, manilaDark, 0.09, 0.002, 0.006, 0.235, 0.0105, -0.06);
  const button = k.own(new THREE.CylinderGeometry(0.016, 0.016, 0.006, 12));
  for (const z of [0.05, 0.11]) {
    const b = new THREE.Mesh(button, brass);
    b.position.set(0.4, 0.011, z);
    cover.add(b);
  }
  k.piece(cover, tie, 0.006, 0.004, 0.07, 0.4, 0.015, 0.08);
  k.piece(cover, tie, 0.11, 0.004, 0.006, 0.35, 0.015, 0.11).rotation.y = 0.4;
  cover.rotation.z = COVER_OPEN;
  const seal = buildSeal(k);
  group.add(seal.seal);
  return { group, cover, mats, colors, ...seal };
}

/**
 * Lámpara de despacho: pie de latón, cuello de cisne, pantalla verde con bombilla, cono de luz y charco sobre el tapete.
 *
 * @param k kit de construcción.
 * @returns lámpara y materiales que se encienden o parpadean.
 */
function buildLamp(k: Kit): Lamp {
  const { THREE, own } = k;
  const group = new THREE.Group();
  group.position.set(-0.36, F, -0.24);
  const brass = k.lambert(EX.brass);
  const base = new THREE.Mesh(own(new THREE.CylinderGeometry(0.07, 0.08, 0.024, 18)), brass);
  base.position.y = 0.012;
  const neck = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 0.02, 0),
    new THREE.Vector3(0, 0.36, 0),
    new THREE.Vector3(0.08, 0.5, 0.04),
    new THREE.Vector3(0.2, 0.47, 0.13),
  );
  const tube = new THREE.Mesh(own(new THREE.TubeGeometry(neck, 20, 0.011, 6, false)), brass);
  const head = new THREE.Group();
  head.position.set(0.21, 0.455, 0.14);
  head.rotation.set(-0.45, 0, 0.3);
  const shadeMat = own(new THREE.MeshLambertMaterial({ color: 0x1f7a5a, emissive: 0x0b2e22, side: THREE.DoubleSide }));
  const shade = new THREE.Mesh(own(new THREE.CylinderGeometry(0.035, 0.1, 0.1, 18, 1, true)), shadeMat);
  const bulb = k.basic(EX.amber);
  const bulbMesh = new THREE.Mesh(own(new THREE.SphereGeometry(0.03, 10, 8)), bulb);
  bulbMesh.position.y = -0.035;
  const cone = k.basic(EX.amber, { transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const beam = new THREE.Mesh(own(new THREE.CylinderGeometry(0.1, 0.3, 0.46, 20, 1, true)), cone);
  beam.position.y = -0.28;
  head.add(shade, bulbMesh, beam);
  const pool = k.basic(EX.amber, { transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending });
  const spot = new THREE.Mesh(own(new THREE.CircleGeometry(0.26, 28)), pool);
  spot.rotation.x = -Math.PI / 2;
  spot.position.set(0.3, 0.004, 0.3);
  spot.scale.set(1.15, 0.85, 1);
  group.add(base, tube, head, spot);
  return { group, bulb, cone, pool };
}

/**
 * Dial de la tirada sobre caballete: placa marina con marco ocre, doce muescas en arco, marca roja de dificultad,
 * aguja con eje de latón y la cartela de la habilidad debajo.
 *
 * @param k kit de construcción.
 * @returns dial, materiales de las muescas y la aguja.
 */
function buildDial(k: Kit): Dial {
  const { THREE, own } = k;
  const group = new THREE.Group();
  group.position.set(0.28, F, -0.25);
  const wood = k.lambert(EX.wood);
  const ochre = k.lambert(EX.ochre);
  // Caballete: dos patas delanteras, un puntal trasero y la repisa.
  k.piece(group, wood, 0.014, 0.42, 0.014, -0.12, 0.2, 0.03).rotation.x = -0.12;
  k.piece(group, wood, 0.014, 0.42, 0.014, 0.12, 0.2, 0.03).rotation.x = -0.12;
  k.piece(group, wood, 0.014, 0.4, 0.014, 0, 0.18, -0.08).rotation.x = 0.35;
  k.piece(group, wood, 0.3, 0.016, 0.03, 0, 0.09, 0.04);
  const face = new THREE.Group();
  face.position.set(0, 0.27, 0.025);
  face.rotation.x = -0.14;
  group.add(face);
  k.piece(face, k.lambert(NAVY), 0.3, 0.24, 0.016, 0, 0, 0);
  k.piece(face, ochre, 0.31, 0.012, 0.02, 0, 0.122, 0);
  k.piece(face, ochre, 0.31, 0.012, 0.02, 0, -0.122, 0);
  k.piece(face, ochre, 0.012, 0.25, 0.02, 0.152, 0, 0);
  k.piece(face, ochre, 0.012, 0.25, 0.02, -0.152, 0, 0);
  const ticks: ThreeNs.MeshBasicMaterial[] = [];
  for (let i = 0; i < TICKS; i += 1) {
    const a = Math.PI * (1.1 - (1.2 * i) / (TICKS - 1));
    const mat = k.basic(TICK_OFF);
    const tick = k.piece(face, mat, 0.016, 0.034, 0.006, Math.cos(a) * 0.095, -0.02 + Math.sin(a) * 0.095, 0.011);
    tick.rotation.z = a - Math.PI / 2;
    ticks.push(mat);
  }
  const mark = k.piece(face, k.basic(EX.wine), 0.012, 0.05, 0.006, Math.cos(0.4) * 0.124, -0.02 + Math.sin(0.4) * 0.124, 0.012);
  mark.rotation.z = 0.4 - Math.PI / 2;
  const needle = new THREE.Group();
  needle.position.set(0, -0.02, 0.016);
  k.piece(needle, k.basic(EX.parch), 0.008, 0.085, 0.004, 0, 0.04, 0);
  const hub = new THREE.Mesh(own(new THREE.CylinderGeometry(0.014, 0.014, 0.01, 12)), k.lambert(EX.brass));
  hub.rotation.x = Math.PI / 2;
  needle.add(hub);
  face.add(needle);
  // Cartela con la habilidad y la dificultad (renglones de tinta).
  k.piece(face, k.lambert(EX.paper), 0.2, 0.034, 0.006, 0, -0.095, 0.011);
  k.piece(face, k.lambert(EX.ink), 0.12, 0.007, 0.004, -0.02, -0.09, 0.015);
  k.piece(face, k.lambert(EX.wine), 0.03, 0.012, 0.004, 0.07, -0.095, 0.015);
  return { group, ticks, needle };
}

/**
 * Cenicero de latón con un cigarrillo apoyado y su brasa (el humo lo emite la animación).
 *
 * @param k kit de construcción.
 * @returns grupo del cenicero y la posición de la brasa en el tablero.
 */
function buildAshtray(k: Kit): { group: ThreeNs.Group; ember: Vec3 } {
  const { THREE, own } = k;
  const group = new THREE.Group();
  group.position.set(0.04, F, -0.27);
  const tray = new THREE.Mesh(own(new THREE.CylinderGeometry(0.065, 0.055, 0.022, 18)), k.lambert(EX.brass));
  tray.position.y = 0.011;
  const ash = new THREE.Mesh(own(new THREE.CylinderGeometry(0.05, 0.05, 0.004, 18)), k.lambert(0x26201a));
  ash.position.y = 0.022;
  k.piece(group, k.lambert(EX.parch), 0.1, 0.012, 0.012, 0.045, 0.03, 0.01).rotation.z = 0.12;
  k.piece(group, k.lambert(0xc98a4a), 0.026, 0.0125, 0.0125, 0.008, 0.026, 0.01).rotation.z = 0.12;
  const ember = new THREE.Mesh(own(new THREE.SphereGeometry(0.009, 8, 6)), k.basic(0xff7a2a));
  ember.position.set(0.096, 0.036, 0.01);
  group.add(tray, ash, ember);
  return { group, ember: new THREE.Vector3(0.04 + 0.096, F + 0.04, -0.27 + 0.01) };
}

/**
 * Cubilete de cuero con aros de latón; el pivote está en su centro para poder volcarlo.
 *
 * @param k kit de construcción.
 * @returns grupo del cubilete.
 */
function buildCup(k: Kit): ThreeNs.Group {
  const { THREE, own } = k;
  const cup = new THREE.Group();
  const leather = own(new THREE.MeshLambertMaterial({ color: 0x6a3020, side: THREE.DoubleSide }));
  const body = new THREE.Mesh(own(new THREE.CylinderGeometry(0.082, 0.066, 0.17, 18, 1, true)), leather);
  const bottom = new THREE.Mesh(own(new THREE.CylinderGeometry(0.068, 0.068, 0.012, 18)), leather);
  bottom.position.y = -0.082;
  const brass = k.lambert(EX.brass);
  const rim = new THREE.Mesh(own(new THREE.TorusGeometry(0.082, 0.007, 6, 24)), brass);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.085;
  const band = new THREE.Mesh(own(new THREE.TorusGeometry(0.073, 0.005, 6, 24)), brass);
  band.rotation.x = Math.PI / 2;
  band.position.y = -0.03;
  cup.add(body, bottom, rim, band);
  return cup;
}

/**
 * Chincheta de una voz interior con su nota de papel; el hilo (cilindro unitario en +y) la une al expediente.
 *
 * @param k kit de construcción.
 * @param i índice de la voz (su tinta en `EX.voz`).
 * @param threadGeo geometría compartida del hilo.
 * @param noteGeo geometría compartida de la nota.
 * @param paper material de la nota.
 * @returns chincheta con su hilo.
 */
function buildPin(k: Kit, i: number, threadGeo: ThreeNs.BufferGeometry, noteGeo: ThreeNs.BufferGeometry, paper: ThreeNs.Material): Pin {
  const { THREE, own } = k;
  const color = EX.voz[i % EX.voz.length];
  const group = new THREE.Group();
  const note = new THREE.Mesh(noteGeo, paper);
  note.rotation.z = (hash(i + 3) - 0.5) * 0.4;
  const ink = k.basic(color);
  k.piece(group, ink, 0.1, 0.014, 0.003, 0, 0.034, 0.002);
  k.piece(group, k.lambert(EX.ink), 0.07, 0.005, 0.003, 0, -0.005, 0.002);
  k.piece(group, k.lambert(EX.ink), 0.05, 0.005, 0.003, -0.01, -0.02, 0.002);
  const head = new THREE.Mesh(own(new THREE.SphereGeometry(0.018, 10, 8)), ink);
  head.position.set(0, 0.045, 0.012);
  group.add(note, head);
  const threadMat = k.basic(color, { transparent: true, opacity: 0.95 });
  const thread = new THREE.Mesh(threadGeo, threadMat);
  group.visible = false;
  thread.visible = false;
  return { group, thread, threadMat, vel: new THREE.Vector3() };
}

/**
 * Monta el conjunto de la tirada del caso en el grafo de la escena.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control del Ship it de la piel.
 */
export function createExpedienteRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    if (!bag.includes(o)) bag.push(o);
    return o;
  };
  const k = makeKit(THREE, own);
  const calm = prefersCalm();

  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);
  const rig = new THREE.Group();
  rig.position.y = BASE_Y;
  rig.scale.setScalar(S);
  root.add(rig);

  const table = buildTable(k);
  rig.add(table.group);
  const deck = table.deck;
  const folder = buildFolder(k);
  const lamp = buildLamp(k);
  const dial = buildDial(k);
  const ashtray = buildAshtray(k);
  const cup = buildCup(k);
  deck.add(folder.group, lamp.group, dial.group, ashtray.group, cup);

  // Tampón de goma: pomo, cuello, cuerpo de madera, banda de latón y goma entintada.
  const stamp = new THREE.Group();
  const stampWood = k.lambert(0x7a4a2a);
  const knob = new THREE.Mesh(own(new THREE.SphereGeometry(0.04, 12, 10)), stampWood);
  knob.position.y = 0.16;
  const stampNeck = new THREE.Mesh(own(new THREE.CylinderGeometry(0.016, 0.022, 0.08, 10)), stampWood);
  stampNeck.position.y = 0.1;
  stamp.add(knob, stampNeck);
  k.piece(stamp, stampWood, 0.13, 0.05, 0.1, 0, 0.04, 0);
  k.piece(stamp, k.lambert(EX.brass), 0.134, 0.012, 0.104, 0, 0.018, 0);
  const rubberMat = k.basic(EX.green);
  k.piece(stamp, rubberMat, 0.12, 0.012, 0.09, 0, 0.006, 0);
  stamp.visible = false;
  deck.add(stamp);

  // Dados: marfil y rojo de check único; atlas de caras si hay lienzo.
  const dieGeo = own(dieGeometry(THREE));
  const atlas = maybeTexture(() => dieAtlas(THREE));
  const dice = [k.lambert(0xffffff, atlas), k.lambert(atlas ? 0xe0786c : EX.wine, atlas)].map((mat) => {
    const d = new THREE.Mesh(dieGeo, mat);
    d.scale.setScalar(DIE);
    deck.add(d);
    return d;
  });
  const diceHome = [new THREE.Vector3(0.2, F + DIE / 2, 0.15), new THREE.Vector3(0.33, F + DIE / 2, 0.06)];
  const diceStart = [new THREE.Quaternion(), new THREE.Quaternion()];
  const diceGoal = [new THREE.Quaternion(), new THREE.Quaternion()];
  const diceFrom = [new THREE.Vector3(), new THREE.Vector3()];
  const cupHome = new THREE.Vector3(0.4, F + 0.091, -0.1);

  // Voces: chinchetas con hilo de su color en anillo sobre la mesa.
  const threadGeo = own(new THREE.CylinderGeometry(0.009, 0.009, 1, 5).translate(0, 0.5, 0));
  const noteGeo = own(new THREE.PlaneGeometry(0.15, 0.115));
  const notePaper = own(new THREE.MeshLambertMaterial({ color: EX.paper, side: THREE.DoubleSide }));
  const pins = Array.from({ length: PIN_COUNT }, (_, i) => buildPin(k, i, threadGeo, noteGeo, notePaper));
  for (const p of pins) deck.add(p.group, p.thread);

  // Hojas sueltas del caso: vuelan a la carpeta, siguen al expediente o revientan.
  const sheetGeo = own(new THREE.PlaneGeometry(0.15, 0.2));
  const sheetMat = own(new THREE.MeshLambertMaterial({ color: EX.parch, map: maybeTexture(() => typedTexture(THREE)), side: THREE.DoubleSide }));
  const sheets: Sheet[] = Array.from({ length: SHEET_COUNT }, () => {
    const mesh = new THREE.Mesh(sheetGeo, sheetMat);
    mesh.visible = false;
    deck.add(mesh);
    return { mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3() };
  });

  // Humo: hebras del cigarrillo, polvo del sello y la humareda del expediente chamuscado.
  const puffGeo = own(new THREE.IcosahedronGeometry(1, 1));
  const puffs: Puff[] = Array.from({ length: PUFF_COUNT }, () => {
    const mat = own(new THREE.MeshLambertMaterial({ color: SMOKE, transparent: true, opacity: 0, depthWrite: false }));
    const mesh = new THREE.Mesh(puffGeo, mat);
    mesh.visible = false;
    deck.add(mesh);
    return { mesh, mat, vel: new THREE.Vector3(), age: 0, life: 1, from: 0.02, to: 0.06, opacity: 0.5 };
  });

  // Aro dorado que deja el expediente al salir despachado.
  const haloMat = k.basic(EX.ochre, { transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const halo = new THREE.Mesh(own(new THREE.RingGeometry(0.82, 1, 40)), haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.visible = false;
  deck.add(halo);
  // Resplandor del expediente despachado (sin lienzo, en pruebas, el sprite queda sin mapa).
  const auraMat = own(new THREE.SpriteMaterial({ map: maybeTexture(() => glowTexture(THREE)), color: EX.amber, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
  const aura = new THREE.Sprite(auraMat);
  aura.scale.setScalar(0.9);
  aura.position.y = 0.03;
  aura.visible = false;
  folder.group.add(aura);

  let phase: RocketPhase = 'idle';
  let age = 0;
  let emitClock = 0;
  let puffNext = 0;
  let stampAt = -1;
  let burst = false;
  let snapped = false;
  let legBroken = false;
  const up = new THREE.Vector3(0, 1, 0);
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpC = new THREE.Vector3();
  const folderPos = new THREE.Vector3();
  const legVel = new THREE.Vector3();
  const euler = new THREE.Euler();
  const faceUp = new THREE.Quaternion();
  const color = new THREE.Color();

  /**
   * Suelta una bocanada de humo del grupo de reserva (la más vieja si no quedan libres).
   *
   * @param at origen en el tablero.
   * @param vel velocidad inicial (se copia).
   * @param life segundos de vida.
   * @param size tamaños inicial y final.
   * @param tint color.
   * @param opacity opacidad inicial.
   */
  function puff(at: Vec3, vel: readonly [number, number, number], life: number, size: readonly [number, number], tint: number, opacity: number): void {
    const p = puffs[puffNext];
    puffNext = (puffNext + 1) % PUFF_COUNT;
    p.mesh.position.copy(at);
    p.vel.set(vel[0], vel[1], vel[2]);
    p.age = 0;
    p.life = life;
    p.from = size[0];
    p.to = size[1];
    p.opacity = opacity;
    p.mat.color.setHex(tint);
    p.mesh.scale.setScalar(size[0]);
    p.mesh.visible = true;
  }

  /** Avanza las bocanadas vivas: suben, se ensanchan y se desvanecen. */
  function stepPuffs(dt: number): void {
    for (const p of puffs) {
      if (!p.mesh.visible) continue;
      p.age += dt;
      const u = p.age / p.life;
      if (u >= 1) {
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(1 - dt * 0.6);
      p.mesh.scale.setScalar(p.from + (p.to - p.from) * u);
      p.mat.opacity = p.opacity * (1 - u) * Math.min(1, u * 6);
    }
  }

  /** Hebra del cigarrillo: una bocanada fina cada poco mientras el conjunto está a la vista. */
  function stepCigarette(dt: number, t: number): void {
    if (calm) return;
    emitClock += dt;
    if (emitClock < 0.32) return;
    emitClock = 0;
    puff(ashtray.ember, [0.02 * Math.sin(t * 1.7), 0.16, 0.01], 2.4, [0.012, 0.05], 0xb9b7ae, 0.32);
  }

  /** Lleva cada pieza a su pose de reposo (mesa entera, carpeta abierta, dados quietos, voces ocultas). */
  function resetAll(): void {
    age = 0;
    stampAt = -1;
    burst = false;
    snapped = false;
    legBroken = false;
    deck.rotation.set(0, 0, 0);
    deck.position.set(0, LEG_H, 0);
    table.brokenLeg.position.set(LEG_X, 0, LEG_Z);
    table.brokenLeg.rotation.set(0, 0, 0);
    table.brokenLeg.visible = true;
    folder.group.visible = true;
    folder.group.position.set(FOLDER.x, F, FOLDER.z);
    folder.group.rotation.set(0, 0, 0);
    folder.cover.rotation.z = COVER_OPEN;
    folder.seal.visible = false;
    folder.mats.forEach((m, i) => m.color.setHex(folder.colors[i]));
    sheetMat.color.setHex(EX.parch);
    stamp.visible = false;
    halo.visible = false;
    aura.visible = false;
    dice.forEach((d, i) => {
      d.visible = true;
      d.position.copy(diceHome[i]);
      d.rotation.set(0, 0.4 + i * 0.9, i * (Math.PI / 2));
    });
    cup.position.copy(cupHome);
    cup.rotation.set(0, 0, 0);
    for (const p of pins) {
      p.group.visible = false;
      p.thread.visible = false;
      p.threadMat.opacity = 0.95;
    }
    for (const s of sheets) s.mesh.visible = false;
    setDial(0, EX.ochre);
  }

  /**
   * Enciende `lit` muescas del dial con `on` (el resto apagadas) y coloca la aguja en la última.
   *
   * @param lit muescas encendidas (0 a 12).
   * @param on color de las encendidas.
   */
  function setDial(lit: number, on: number): void {
    dial.ticks.forEach((m, i) => m.color.setHex(i < lit ? on : TICK_OFF));
    const i = Math.max(0, Math.min(TICKS - 1, lit - 1));
    dial.needle.rotation.z = lit === 0 ? Math.PI * 0.6 : Math.PI * (1.1 - (1.2 * i) / (TICKS - 1)) - Math.PI / 2;
  }

  /**
   * Luz de la lámpara: intensidad del cono, el charco y la bombilla, con su tono.
   *
   * @param level 0 = apagada, 1 = normal.
   * @param tint color de la luz.
   */
  function setLamp(level: number, tint: number): void {
    lamp.cone.opacity = 0.12 * level;
    lamp.pool.opacity = 0.17 * level;
    lamp.cone.color.setHex(tint);
    lamp.pool.color.setHex(tint);
    lamp.bulb.color.setHex(level > 0.05 ? tint : 0x3a2a18);
  }

  /** Centro del expediente en el tablero (origen de hilos y hojas). */
  function folderAnchor(out: Vec3): Vec3 {
    return out.copy(folder.group.position).add(tmpC.set(0, 0.04, 0));
  }

  /**
   * Sitio de una chincheta en el anillo de las voces, que gira despacio; `sag` la deja colgar.
   *
   * @param i índice de la voz.
   * @param out destino.
   * @param sag caída en altura.
   * @returns el mismo vector.
   */
  function ringSpot(i: number, out: Vec3, sag: number): Vec3 {
    const a = (i / PIN_COUNT) * Math.PI * 2 + (calm ? 0 : age * 0.22);
    return out.set(-0.04 + Math.cos(a) * PIN_RING, F + PIN_Y + 0.07 * Math.sin(i * 2.3) - sag, Math.sin(a) * PIN_RING * 0.78);
  }

  /** Tiende el hilo de la voz `p` entre `from` y su chincheta. */
  function stretch(p: Pin, from: Vec3): void {
    tmpB.copy(p.group.position).add(tmpC.set(0, 0.045, 0)).sub(from);
    const len = tmpB.length();
    p.thread.visible = len > 1e-4;
    if (!p.thread.visible) return;
    p.thread.position.copy(from);
    p.thread.scale.set(1, len, 1);
    p.thread.quaternion.setFromUnitVectors(up, tmpB.divideScalar(len));
  }

  /**
   * Voces atando cabos: cada chincheta sale del expediente y sube a su sitio del anillo, una tras otra.
   *
   * @param from segundos desde que empieza a aparecer la primera.
   * @param sag caída de las chinchetas (sin confirmar cuelgan).
   */
  function stepPins(from: number, sag: number): void {
    folderAnchor(folderPos);
    pins.forEach((p, i) => {
      const u = calm ? 1 : ease((from - i * 0.2) / 0.35);
      p.group.visible = u > 0;
      p.thread.visible = u > 0;
      if (u <= 0) return;
      ringSpot(i, tmpA, sag);
      p.group.position.lerpVectors(folderPos, tmpA, u);
      p.group.rotation.set(0, -Math.atan2(p.group.position.z, p.group.position.x + 0.04) - Math.PI / 2, 0);
      stretch(p, folderPos);
    });
  }

  /** Hojas del caso que vuelan desde fuera y entran en la carpeta abierta (preparar). */
  function stepGather(): void {
    folderAnchor(folderPos);
    sheets.forEach((s, i) => {
      const u = (age * 0.5 + i / SHEET_COUNT) % 1;
      s.mesh.visible = !calm && u < 0.9;
      if (!s.mesh.visible) return;
      const a = i * 2.39 + 0.6;
      tmpA.set(Math.cos(a) * 0.95, F + 0.45 + hash(i) * 0.4, Math.sin(a) * 0.75);
      const w = ease(u / 0.9);
      s.mesh.position.lerpVectors(tmpA, folderPos, w);
      s.mesh.position.y += Math.sin(w * Math.PI) * 0.25;
      s.mesh.rotation.set(-Math.PI / 2 + (1 - w) * (1.4 + hash(i + 9)), a + u * 4, (1 - w) * 0.8);
    });
  }

  /** Cubilete agitado sobre el tapete con los dados dentro (verificar), a sacudidas escalonadas. */
  function stepShake(t: number): void {
    const st = calm ? 0 : stepped(t, 12);
    cup.position.set(0.22 + 0.025 * Math.sin(st * 31), F + 0.3 + 0.03 * Math.abs(Math.sin(st * 23)), 0.1 + 0.02 * Math.cos(st * 27));
    cup.rotation.set(Math.PI + 0.2 * Math.sin(st * 19), 0, 0.28 * Math.sin(st * 29));
    for (const d of dice) d.visible = false;
  }

  /** La tirada: el cubilete se vuelca y los dados ruedan dando botes por el tapete (desplegar). */
  function stepThrow(dt: number): void {
    const tip = calm ? 1 : ease(age / 0.35);
    cup.position.set(0.12, F + 0.3 - 0.06 * tip, 0.1);
    cup.rotation.set(Math.PI - tip * 1.9, 0, 0.1);
    dice.forEach((d, i) => {
      d.visible = true;
      if (calm) {
        d.position.copy(diceHome[i]);
        return;
      }
      const a = age * 1.9 + i * Math.PI;
      const bounce = Math.max(0.2, 0.5 - age * 0.08);
      d.position.set(0.2 + 0.2 * Math.cos(a), F + DIE / 2 + Math.abs(Math.sin(age * 6.5 + i * 1.3)) * bounce, 0.06 + 0.15 * Math.sin(a * 1.3));
      d.rotation.x += dt * (9 + i * 2);
      d.rotation.z += dt * (6.5 - i * 1.5);
    });
  }

  /**
   * Arma el desenlace: guarda la pose de los dados y la cara que mostrarán (doble seis o doble uno).
   *
   * @param win `true` para éxito.
   */
  function armOutcome(win: boolean): void {
    dice.forEach((d, i) => {
      d.visible = true;
      diceFrom[i].copy(d.position);
      diceStart[i].copy(d.quaternion);
      // Con el atlas volteado de la textura, el seis queda en +x y el uno en −z: se giran hacia arriba y luego se
      // da un poco de guiñada a cada dado.
      faceUp.setFromEuler(euler.set(win ? 0 : Math.PI / 2, 0, win ? Math.PI / 2 : 0));
      diceGoal[i].setFromAxisAngle(up, 0.3 + i * 1.1).multiply(faceUp);
    });
    folder.sealMat.color.setHex(win ? EX.green : EX.wine);
    rubberMat.color.setHex(win ? EX.green : EX.wine);
    folder.check.visible = win;
    folder.cross.visible = !win;
  }

  /** Los dados caen y se asientan mostrando la cara del desenlace; el cubilete vuelve a su sitio. */
  function stepSettle(): void {
    const u = calm ? 1 : Math.min(1, age / SETTLE);
    const w = ease(u);
    dice.forEach((d, i) => {
      d.position.lerpVectors(diceFrom[i], diceHome[i], w);
      d.position.y = Math.max(F + DIE / 2, d.position.y) + Math.sin(u * Math.PI) * 0.12 * (1 - u);
      d.quaternion.slerpQuaternions(diceStart[i], diceGoal[i], w);
    });
    if (u < 1) return;
    cup.position.lerp(cupHome, 0.2);
    cup.rotation.x *= 0.8;
    cup.rotation.z *= 0.8;
  }

  /** Nube de polvo de papel al estampar. */
  function stampDust(at: Vec3): void {
    for (let i = 0; i < 6; i += 1) puff(tmpA.set(at.x + Math.cos(i) * 0.1, at.y + 0.02, at.z + Math.sin(i) * 0.08), [Math.cos(i) * 0.25, 0.08, Math.sin(i) * 0.2], 0.7, [0.02, 0.07], EX.paper, 0.4);
  }

  /**
   * Tampón que baja, estampa y sube; al tocar deja el sello y una nube de polvo.
   *
   * @param y altura de la superficie a sellar (sobre la carpeta).
   */
  function stepStamp(y: number): void {
    if (stampAt < 0 || age < stampAt) return;
    const s = calm ? 0.4 : age - stampAt;
    const at = folder.group.position;
    stamp.visible = s < 1.1;
    let h = 0;
    if (s < 0.26) h = 0.9 * (1 - (s / 0.26) ** 2);
    else if (s >= 0.55) h = Math.min(0.8, (s - 0.55) * 1.6);
    stamp.position.set(at.x + 0.02, at.y + y + h, at.z);
    stamp.rotation.set(0, -0.22, 0);
    if (s < 0.26 || folder.seal.visible) return;
    folder.seal.visible = true;
    folder.seal.position.set(0.02, y + 0.002, 0);
    if (!calm) stampDust(tmpB.set(at.x, at.y + y, at.z));
  }

  /**
   * Trayectoria del expediente despachado: sube acelerando en espiral (la usan la carpeta y, con retraso, sus hojas).
   *
   * @param ft segundos de vuelo.
   * @param out destino.
   * @returns el mismo vector.
   */
  function flightAt(ft: number, out: Vec3): Vec3 {
    const f = Math.max(0, ft);
    const r = 0.14 * Math.min(1, f);
    return out.set(FOLDER.x + Math.cos(f * 3.2) * r, F + f * 0.5 + f * f * 1.6, FOLDER.z + Math.sin(f * 3.2) * r);
  }

  /** Las voces se recogen hacia el expediente y suben con él hasta desaparecer. */
  function stepPinsHome(ft: number): void {
    folderAnchor(folderPos);
    const pull = ease(ft / 0.8);
    pins.forEach((p, i) => {
      if (!p.group.visible) return;
      ringSpot(i, tmpA, 0);
      p.group.position.lerpVectors(tmpA, folderPos, pull);
      p.group.visible = pull < 0.98;
      p.thread.visible = p.group.visible;
      if (p.group.visible) stretch(p, folderPos);
    });
  }

  /** Las hojas del caso siguen al expediente por su estela, cada una con un poco más de retraso. */
  function stepTrail(ft: number, dt: number): void {
    sheets.forEach((s, i) => {
      const lag = 0.12 + i * 0.09;
      flightAt(ft - lag, s.mesh.position);
      s.mesh.visible = ft > lag && s.mesh.position.y < FLY_MAX;
      if (!s.mesh.visible) return;
      s.mesh.position.x += Math.sin(i * 2.1 + ft * 4) * 0.09;
      s.mesh.position.z += Math.cos(i * 1.7 + ft * 3) * 0.09;
      s.mesh.rotation.x += dt * (2 + hash(i) * 3);
      s.mesh.rotation.y += dt * (1.5 + hash(i + 4) * 2);
    });
  }

  /** Éxito: doble seis, la carpeta se cierra, sello «tramitado» y el expediente sale volando con sus hojas detrás. */
  function stepSuccess(dt: number, t: number): void {
    stepSettle();
    setDial(TICKS, EX.green);
    setLamp(1.3, 0xffe2a0);
    folder.cover.rotation.z = COVER_OPEN * (1 - ease((age - 0.5) / 0.4));
    if (stampAt < 0) stampAt = 0.85;
    stepStamp(0.045);
    if (calm) {
      for (const p of pins) p.group.visible = p.thread.visible = false;
      return;
    }
    const ft = age - 1.9;
    stepPinsHome(ft);
    if (ft < 0) return;
    flightAt(ft, folder.group.position);
    folder.group.rotation.set(Math.sin(t * 3) * 0.12, ft * 2.4, Math.cos(t * 2.4) * 0.1);
    folder.group.visible = folder.group.position.y < FLY_MAX;
    aura.visible = true;
    auraMat.opacity = 0.85 * Math.min(1, ft * 3) * (0.8 + 0.2 * Math.sin(t * 9));
    halo.visible = ft < 0.9;
    halo.position.set(FOLDER.x, F + 0.02, FOLDER.z);
    halo.scale.setScalar(0.15 + ft * 0.9);
    haloMat.opacity = 0.7 * (1 - ft / 0.9);
    stepTrail(ft, dt);
  }

  /** Revienta el expediente: las hojas salen despedidas, chamuscadas, y caen fuera de la mesa. */
  function armBurst(): void {
    burst = true;
    folderAnchor(folderPos);
    sheets.forEach((s, i) => {
      const a = i * 2.39;
      s.mesh.visible = true;
      s.mesh.position.copy(folderPos);
      s.vel.set(Math.cos(a) * (0.8 + hash(i) * 0.9), 1.1 + hash(i + 2) * 0.9, Math.sin(a) * (0.6 + hash(i + 5) * 0.7));
      s.spin.set(3 + hash(i) * 5, 2 + hash(i + 1) * 4, 4 * (hash(i + 7) - 0.5));
    });
    for (let i = 0; i < 8; i += 1) puff(folderPos, [Math.cos(i) * 0.3, 0.3, Math.sin(i) * 0.3], 1.2, [0.04, 0.16], SOOT, 0.7);
  }

  /** Corta los hilos: las chinchetas caen con la gravedad. */
  function armSnap(): void {
    snapped = true;
    pins.forEach((p, i) => {
      p.thread.visible = false;
      p.vel.set((hash(i) - 0.5) * 0.6, 0.3 + hash(i + 3) * 0.4, (hash(i + 6) - 0.5) * 0.6);
    });
  }

  /** Hojas sueltas del fallo: vuelan, giran y caen hasta perderse bajo la mesa. */
  function stepLooseSheets(dt: number): void {
    for (const s of sheets) {
      if (!s.mesh.visible) continue;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.vel.y -= 2.6 * dt;
      s.vel.multiplyScalar(1 - dt * 0.8);
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.y += s.spin.y * dt;
      s.mesh.rotation.z += s.spin.z * dt;
      s.mesh.visible = s.mesh.position.y > -2.5;
    }
  }

  /** Chinchetas sin hilo y pata rota: caen con la gravedad. */
  function stepFalling(dt: number): void {
    for (const p of pins) {
      if (!p.group.visible) continue;
      p.group.position.addScaledVector(p.vel, dt);
      p.vel.y -= 3.2 * dt;
      p.group.rotation.z += dt * 4;
      p.group.visible = p.group.position.y > -2.5;
    }
    if (!legBroken) return;
    const leg = table.brokenLeg;
    leg.position.addScaledVector(legVel, dt);
    legVel.y -= 4 * dt;
    leg.rotation.x += dt * 2.4;
    leg.rotation.z -= dt * 3.1;
    leg.visible = leg.position.y > -3;
  }

  /** Quema el expediente: la carpeta y las hojas se oscurecen hacia el chamuscado. */
  function scorch(u: number): void {
    folder.mats.forEach((m, i) => m.color.setHex(folder.colors[i]).lerp(color.setHex(CHAR), u * (i === 5 ? 0.3 : 0.85)));
    sheetMat.color.setHex(EX.parch).lerp(color.setHex(0x8a5a2a), u * 0.7);
  }

  /** Fallo: doble uno, sello rojo, hilos rotos, hojas chamuscadas, una pata cede y la lámpara se apaga. */
  function stepFailure(dt: number, t: number): void {
    stepSettle();
    setDial(age < 0.6 ? 9 : 0, EX.red);
    if (stampAt < 0) stampAt = 0.45;
    stepStamp(0.03);
    const flick = !calm && age < 1.8 && hash(Math.floor(t * 11)) > 0.45;
    setLamp(flick ? 0.9 : age < 0.7 ? 0.6 : 0, EX.red);
    scorch(calm ? 1 : ease((age - 0.9) / 1.4));
    if (calm) {
      for (const p of pins) p.group.visible = p.thread.visible = false;
      return;
    }
    if (!snapped && age > 0.9) armSnap();
    if (!snapped) stepPins(99, 0);
    if (!burst && age > 1.05) armBurst();
    if (!legBroken && age > 1.35) {
      legBroken = true;
      legVel.set(0.4, 0.2, 0.5);
    }
    if (age > 1.05 && age < 3.2 && Math.floor(age * 14) !== Math.floor((age - dt) * 14)) {
      folderAnchor(folderPos);
      puff(folderPos, [(hash(age) - 0.5) * 0.1, 0.35, (hash(age + 1) - 0.5) * 0.1], 2.2, [0.05, 0.22], age < 2 ? SOOT : SMOKE, 0.55);
    }
    const tilt = ease((age - 1.35) / 0.3);
    deck.rotation.set(tilt * 0.13, 0, -tilt * 0.1);
    deck.position.y = LEG_H - tilt * 0.06;
    stepLooseSheets(dt);
    stepFalling(dt);
  }

  /** Sin confirmar: un dado queda de canto, el tampón flota sin decidirse y la lámpara titubea. */
  function stepUnconfirmed(t: number): void {
    const st = calm ? 0 : stepped(t, 8);
    cup.position.copy(cupHome);
    cup.rotation.set(0, 0, 0);
    dice[0].visible = dice[1].visible = true;
    dice[0].position.set(0.2, F + DIE * 0.707, 0.13);
    dice[0].rotation.set(0, 0.6, Math.PI / 4 + 0.08 * Math.sin(st * 3.1));
    dice[1].position.copy(diceHome[1]);
    dice[1].rotation.set(Math.PI / 2, 1.2, 0);
    setDial(6 + (Math.floor(st * 2) % 2), EX.amber);
    dial.needle.rotation.z += 0.08 * Math.sin(st * 9);
    setLamp(hash(Math.floor(st * 3)) > 0.3 ? 0.7 : 0.25, EX.amber);
    stepPins(99, 0.12 + 0.02 * Math.sin(st * 2));
    for (const p of pins) p.threadMat.opacity = 0.45;
    stamp.visible = true;
    stamp.position.set(FOLDER.x + 0.02, F + 0.32 + 0.03 * Math.sin(st * 2.4), FOLDER.z);
    stamp.rotation.set(0.1 * Math.sin(st * 1.7), -0.22, 0.12);
  }

  /** Preparar: la lámpara se enciende a saltos y las hojas del caso vuelan a la carpeta. */
  function stepPreparing(t: number): void {
    const warm = calm || age > 0.9 || hash(Math.floor(t * 9)) > 0.4 ? 1 : 0.15;
    setLamp(warm, EX.amber);
    stepGather();
  }

  /** Verificar: el cubilete se agita y el dial se va llenando muesca a muesca. */
  function stepChecking(t: number): void {
    setLamp(1, EX.amber);
    stepShake(t);
    setDial(calm ? 8 : Math.floor(age * 5) % (TICKS + 1), EX.ochre);
  }

  /** Desplegar: la tirada rueda y las voces atan cabos; la aguja baila cerca de la dificultad. */
  function stepDeploying(dt: number, t: number): void {
    setLamp(1.1, EX.amber);
    stepThrow(dt);
    const st = calm ? 0 : stepped(t, 10);
    setDial(9 + Math.round(1.5 + 1.5 * Math.sin(st * 4)), EX.ochre);
    stepPins(age - 0.25, 0);
  }

  return {
    clearance: 2.3,
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        phase = 'idle';
        root.visible = false;
        resetAll();
        for (const p of puffs) p.mesh.visible = false;
        return;
      }
      root.position.set(opts.x, opts.y, opts.z);
      if (opts.phase === phase) return;
      const prev = phase;
      phase = opts.phase;
      root.visible = true;
      if (phase !== 'success' && phase !== 'failure') {
        resetAll();
        return;
      }
      if (prev === 'idle' || prev === 'preparing') resetAll();
      for (const s of sheets) s.mesh.visible = false;
      age = 0;
      stampAt = -1;
      armOutcome(phase === 'success');
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      stepPuffs(dt);
      stepCigarette(dt, t);
      if (phase === 'preparing') stepPreparing(t);
      else if (phase === 'checking') stepChecking(t);
      else if (phase === 'deploying') stepDeploying(dt, t);
      else if (phase === 'success') stepSuccess(dt, t);
      else if (phase === 'failure') stepFailure(dt, t);
      else stepUnconfirmed(t);
      if ((phase === 'success' && age > AFTER_SUCCESS) || (phase === 'failure' && age > AFTER_FAILURE)) root.visible = false;
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
