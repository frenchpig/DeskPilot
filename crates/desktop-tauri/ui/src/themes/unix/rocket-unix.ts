/**
 * Cohete Ship it propio de la piel Unix (IRIX / FSN): plataforma biselada sobre la torre, torre de servicio en
 * celosía con radar y brazos umbilicales, y un lanzador de dos etapas con aceleradores laterales, ojos de buey en
 * verde terminal y el cubo de tubos en el casco. Cada fase tiene su número: vapor y luces en cadena al preparar,
 * anillo de escaneo al verificar, ignición con humo en el foso al desplegar, despegue con estela y separación de
 * aceleradores en éxito, y explosión con piezas volando en fallo.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from './rocket.ts';

type Three = typeof ThreeNs;
type Own = <T extends { dispose(): void }>(o: T) => T;

const HULL = 0xdfe6f5;
const INDIGO = 0x4b46b0;
const INDIGO_DARK = 0x2c2a6e;
const METAL = 0x2a3150;
const FRAME = 0x9aa3c4;
const FRAME_LIGHT = 0xd2d8ec;
const FRAME_DARK = 0x4a5378;
const STEEL = 0x6f7bb0;
const CYAN = 0x45d0ff;
const GREEN = 0x55e08f;
const AMBER = 0xffb020;
const RED = 0xff4d62;
const FLAME_OUT = 0xff8a20;
const FLAME_IN = 0xfff2b0;
const SMOKE = 0xd8dff0;
const SOOT = 0x3a3f55;

/** Centro del cohete sobre la plataforma (la torre de servicio ocupa el lado −x). */
const CRAFT_X = 0.12;
/** Altura del soporte de lanzamiento: el cohete queda elevado y la llama se ve entre él y el foso. */
const MOUNT_Y = 0.18;
/** Boca de la tobera principal, en el espacio del cohete. */
const NOZZLE_Y = 0.1;
/** Altura a la que se sueltan los aceleradores laterales durante el despegue. */
const BOOSTER_DROP = 3.2;
/** Altura a la que el cohete sale de cuadro. */
const LIFT_MAX = 18;
const PUFF_COUNT = 64;
const SPARK_COUNT = 18;
/** Segundos que queda la escena tras el desenlace antes de apagarse. */
const AFTER_SUCCESS = 7;
const AFTER_FAILURE = 4.5;

interface Puff {
  mesh: ThreeNs.Mesh;
  mat: ThreeNs.MeshLambertMaterial;
  vel: ThreeNs.Vector3;
  age: number;
  life: number;
  from: number;
  to: number;
  opacity: number;
  rise: number;
}

interface Debris {
  part: ThreeNs.Object3D;
  vel: ThreeNs.Vector3;
  spin: ThreeNs.Vector3;
}

interface Craft {
  group: ThreeNs.Group;
  boosters: ThreeNs.Group[];
  flames: ThreeNs.Group;
  boosterFlames: ThreeNs.Object3D[];
  portholes: ThreeNs.MeshBasicMaterial;
  tip: ThreeNs.MeshBasicMaterial;
  home: Map<ThreeNs.Object3D, { p: ThreeNs.Vector3; r: ThreeNs.Euler; parent: ThreeNs.Object3D }>;
}

interface Pad {
  group: ThreeNs.Group;
  chase: ThreeNs.Mesh[];
  beacons: ThreeNs.Mesh[];
  glow: ThreeNs.Mesh;
  glowMat: ThreeNs.MeshBasicMaterial;
  lightOn: ThreeNs.MeshBasicMaterial;
  lightOff: ThreeNs.MeshBasicMaterial;
}

interface Gantry {
  group: ThreeNs.Group;
  arms: ThreeNs.Group[];
  radar: ThreeNs.Object3D;
  beacon: ThreeNs.MeshBasicMaterial;
}

/**
 * Generador pseudoaleatorio con semilla: humo y restos varían entre sí pero se repiten igual en cada lanzamiento.
 *
 * @param seed semilla inicial.
 * @returns función que devuelve valores en [0, 1).
 */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Plataforma biselada al estilo Indigo Magic: marco claro arriba-izquierda y oscuro abajo-derecha, foso de llamas con
 * rejilla, luces en cadena por el borde y balizas en las esquinas.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns grupo y piezas animables de la plataforma.
 */
function buildPad(THREE: Three, own: Own): Pad {
  const group = new THREE.Group();
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const lambert = (color: number) => own(new THREE.MeshLambertMaterial({ color }));
  const piece = (mat: ThreeNs.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(box, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };

  piece(lambert(FRAME), 1.02, 0.07, 1.02, 0, 0.035, 0);
  const light = lambert(FRAME_LIGHT);
  const dark = lambert(FRAME_DARK);
  piece(light, 1.02, 0.03, 0.05, 0, 0.085, -0.485);
  piece(light, 0.05, 0.03, 1.02, -0.485, 0.085, 0);
  piece(dark, 1.02, 0.03, 0.05, 0, 0.085, 0.485);
  piece(dark, 0.05, 0.03, 1.02, 0.485, 0.085, 0);
  // Foso de llamas bajo la tobera, con rejilla que brilla al encender.
  piece(lambert(0x05070f), 0.36, 0.02, 0.36, CRAFT_X, 0.075, 0);
  const grate = own(new THREE.MeshBasicMaterial({ color: CYAN }));
  for (let i = -2; i <= 2; i += 1) piece(grate, 0.012, 0.012, 0.32, CRAFT_X + i * 0.065, 0.088, 0);
  // Soporte de lanzamiento: anillo sobre cuatro patas inclinadas con garras de sujeción.
  const clamp = lambert(METAL);
  const ring = new THREE.Mesh(own(new THREE.TorusGeometry(0.17, 0.022, 6, 20)), clamp);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(CRAFT_X, MOUNT_Y + 0.08, 0);
  group.add(ring);
  for (let i = 0; i < 4; i += 1) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const leg = piece(clamp, 0.04, 0.24, 0.04, CRAFT_X + Math.cos(a) * 0.24, 0.17, Math.sin(a) * 0.24);
    leg.rotation.set(-Math.sin(a) * 0.35, 0, Math.cos(a) * 0.35);
    piece(lambert(INDIGO), 0.05, 0.05, 0.05, CRAFT_X + Math.cos(a) * 0.16, MOUNT_Y + 0.12, Math.sin(a) * 0.16);
  }

  const lightOn = own(new THREE.MeshBasicMaterial({ color: CYAN }));
  const lightOff = own(new THREE.MeshBasicMaterial({ color: 0x1a2a55 }));
  const chase: ThreeNs.Mesh[] = [];
  const edge = (x: number, z: number) => chase.push(piece(lightOff, 0.045, 0.025, 0.045, x, 0.105, z));
  for (let i = 0; i < 5; i += 1) edge(-0.4 + i * 0.2, -0.47);
  for (let i = 0; i < 5; i += 1) edge(0.47, -0.4 + i * 0.2);
  for (let i = 0; i < 5; i += 1) edge(0.4 - i * 0.2, 0.47);
  for (let i = 0; i < 5; i += 1) edge(-0.47, 0.4 - i * 0.2);

  const beaconMat = own(new THREE.MeshBasicMaterial({ color: AMBER }));
  const beacons = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => piece(beaconMat, 0.06, 0.06, 0.06, sx * 0.47, 0.13, sz * 0.47)));

  const glowMat = own(new THREE.MeshBasicMaterial({ color: FLAME_OUT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  const glow = new THREE.Mesh(own(new THREE.CircleGeometry(0.42, 16)), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.set(CRAFT_X, 0.1, 0);
  group.add(glow);
  return { group, chase, beacons, glow, glowMat, lightOn, lightOff };
}

/**
 * Torre de servicio en celosía (cables FSN): cuatro postes, anillos y cruces, plataforma con radar giratorio y
 * baliza, y dos brazos umbilicales que se retiran antes de encender.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns grupo y piezas animables de la torre de servicio.
 */
function buildGantry(THREE: Three, own: Own): Gantry {
  const group = new THREE.Group();
  group.position.set(-0.36, 0.1, 0);
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const steel = own(new THREE.MeshLambertMaterial({ color: STEEL }));
  const wire = own(new THREE.MeshBasicMaterial({ color: CYAN }));
  const H = 2.05;
  const W = 0.1;
  const beam = (mat: ThreeNs.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, rz = 0, rx = 0) => {
    const m = new THREE.Mesh(box, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    m.rotation.set(rx, 0, rz);
    group.add(m);
    return m;
  };

  for (const sx of [-1, 1]) for (const sz of [-1, 1]) beam(steel, 0.028, H, 0.028, sx * W, H / 2, sz * W);
  const BAYS = 8;
  const bay = H / BAYS;
  const diag = Math.hypot(2 * W, bay);
  const tilt = Math.atan2(bay, 2 * W);
  for (let i = 0; i <= BAYS; i += 1) {
    const y = i * bay;
    const mat = i % 2 === 0 ? wire : steel;
    beam(mat, 2 * W, 0.016, 0.016, 0, y, -W);
    beam(mat, 2 * W, 0.016, 0.016, 0, y, W);
    beam(mat, 0.016, 0.016, 2 * W, -W, y, 0);
    beam(mat, 0.016, 0.016, 2 * W, W, y, 0);
    if (i === BAYS) break;
    // Cruces en las caras ±z, alternando el sentido como una celosía real.
    const s = i % 2 === 0 ? 1 : -1;
    beam(steel, diag, 0.012, 0.012, 0, y + bay / 2, -W, s * tilt);
    beam(steel, diag, 0.012, 0.012, 0, y + bay / 2, W, -s * tilt);
  }
  // Plataforma superior con barandilla, radar y baliza.
  beam(own(new THREE.MeshLambertMaterial({ color: FRAME })), 0.3, 0.03, 0.3, 0, H + 0.015, 0);
  const radar = new THREE.Group();
  radar.position.set(0.04, H + 0.1, 0);
  const dish = new THREE.Mesh(own(new THREE.ConeGeometry(0.07, 0.04, 10, 1, true)), own(new THREE.MeshLambertMaterial({ color: FRAME_LIGHT, side: THREE.DoubleSide })));
  dish.rotation.z = Math.PI / 2 + 0.5;
  dish.position.x = 0.03;
  const mast = new THREE.Mesh(box, steel);
  mast.scale.set(0.015, 0.1, 0.015);
  mast.position.y = -0.04;
  radar.add(dish, mast);
  group.add(radar);
  const beacon = own(new THREE.MeshBasicMaterial({ color: AMBER }));
  beam(beacon, 0.05, 0.05, 0.05, -0.08, H + 0.06, -0.08);
  beam(steel, 0.012, 0.18, 0.012, -0.08, H + 0.12, 0.08);

  const arms = [0.78, 1.32].map((y) => {
    const pivot = new THREE.Group();
    pivot.position.set(W, y - 0.1, 0);
    const arm = new THREE.Mesh(box, steel);
    arm.scale.set(0.27, 0.035, 0.05);
    arm.position.x = 0.135;
    const hose = new THREE.Mesh(box, wire);
    hose.scale.set(0.27, 0.01, 0.012);
    hose.position.set(0.135, -0.028, 0);
    pivot.add(arm, hose);
    group.add(pivot);
    return pivot;
  });
  return { group, arms, radar, beacon };
}

/**
 * Cubo de doce tubos (el emblema de la estación de trabajo) para el casco.
 *
 * @param THREE módulo three.
 * @param box geometría unitaria compartida.
 * @param mat material de los tubos.
 * @returns grupo con el cubo de 0,1 de lado.
 */
function tubeCube(THREE: Three, box: ThreeNs.BoxGeometry, mat: ThreeNs.Material): ThreeNs.Group {
  const g = new THREE.Group();
  const s = 0.05;
  const t = 0.014;
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      const edges: [number, number, number, number, number, number][] = [
        [2 * s, t, t, 0, a * s, b * s],
        [t, 2 * s, t, a * s, 0, b * s],
        [t, t, 2 * s, a * s, b * s, 0],
      ];
      for (const [sx, sy, sz, x, y, z] of edges) {
        const m = new THREE.Mesh(box, mat);
        m.scale.set(sx, sy, sz);
        m.position.set(x, y, z);
        g.add(m);
      }
    }
  }
  g.rotation.set(0.6, 0.75, 0);
  return g;
}

/**
 * Llama en capas: cono exterior naranja, núcleo claro y diamantes de choque, todo en mezcla aditiva.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param radius radio de la boca de la tobera.
 * @param diamonds diamantes de choque bajo el núcleo.
 * @returns grupo apuntando hacia abajo desde su origen.
 */
function buildFlame(THREE: Three, own: Own, radius: number, diamonds: number): ThreeNs.Group {
  const g = new THREE.Group();
  const add = (geo: ThreeNs.BufferGeometry, color: number, opacity: number, y: number) => {
    const mat = own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
    const m = new THREE.Mesh(own(geo), mat);
    m.position.y = y;
    g.add(m);
    return m;
  };
  add(new THREE.ConeGeometry(radius, radius * 5, 8, 1, true), FLAME_OUT, 0.85, -radius * 2.5).rotation.x = Math.PI;
  add(new THREE.ConeGeometry(radius * 0.55, radius * 3, 8), FLAME_IN, 0.95, -radius * 1.5).rotation.x = Math.PI;
  for (let i = 0; i < diamonds; i += 1) add(new THREE.OctahedronGeometry(radius * (0.42 - i * 0.08)), 0xffffff, 0.8, -radius * (1.6 + i * 1.15));
  g.visible = false;
  return g;
}

/**
 * Lanzador de dos etapas: tobera, etapa principal blanca con bandas índigo y el cubo, interetapa, etapa superior
 * índigo con ojos de buey verdes, ojiva con luz de punta y antena, cuatro aletas en flecha y dos aceleradores.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns el cohete y sus piezas animables.
 */
function buildCraft(THREE: Three, own: Own): Craft {
  const group = new THREE.Group();
  group.position.x = CRAFT_X;
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const hull = own(new THREE.MeshLambertMaterial({ color: HULL }));
  const indigo = own(new THREE.MeshLambertMaterial({ color: INDIGO }));
  const indigoDark = own(new THREE.MeshLambertMaterial({ color: INDIGO_DARK }));
  const metal = own(new THREE.MeshLambertMaterial({ color: METAL, side: THREE.DoubleSide }));
  const cyl = (rTop: number, rBot: number, h: number, mat: ThreeNs.Material, y: number, segs = 10) => {
    const m = new THREE.Mesh(own(new THREE.CylinderGeometry(rTop, rBot, h, segs)), mat);
    m.position.y = y + h / 2;
    group.add(m);
    return m;
  };

  const bell = new THREE.Mesh(own(new THREE.LatheGeometry([0.115, 0.1, 0.08, 0.065, 0.06].map((r, i) => new THREE.Vector2(r, NOZZLE_Y + i * 0.04)), 12)), metal);
  group.add(bell);
  cyl(0.13, 0.13, 0.7, hull, 0.26);
  cyl(0.134, 0.134, 0.045, indigo, 0.3);
  cyl(0.134, 0.134, 0.045, indigo, 0.88);
  cyl(0.134, 0.134, 0.02, indigoDark, 0.6);
  const logo = tubeCube(THREE, box, indigo);
  logo.position.set(0, 0.72, 0.15);
  group.add(logo);
  cyl(0.1, 0.13, 0.07, metal, 0.96);
  cyl(0.1, 0.1, 0.45, indigo, 1.03);
  cyl(0.104, 0.104, 0.025, own(new THREE.MeshLambertMaterial({ color: CYAN, emissive: CYAN, emissiveIntensity: 0.5 })), 1.42);
  const portholes = own(new THREE.MeshBasicMaterial({ color: GREEN }));
  const rimGeo = own(new THREE.TorusGeometry(0.03, 0.009, 6, 12));
  const glassGeo = own(new THREE.CircleGeometry(0.024, 12));
  for (let i = 0; i < 3; i += 1) {
    const a = Math.PI / 2 + (i - 1) * 0.75;
    const rim = new THREE.Mesh(rimGeo, hull);
    const glass = new THREE.Mesh(glassGeo, portholes);
    for (const m of [rim, glass]) {
      m.position.set(Math.cos(a) * 0.101, 1.24, Math.sin(a) * 0.101);
      m.lookAt(Math.cos(a) * 2, 1.24, Math.sin(a) * 2);
      group.add(m);
    }
  }
  const nose = new THREE.Mesh(own(new THREE.ConeGeometry(0.1, 0.34, 10)), hull);
  nose.position.y = 1.48 + 0.17;
  group.add(nose);
  const tip = own(new THREE.MeshBasicMaterial({ color: RED }));
  const tipLight = new THREE.Mesh(box, tip);
  tipLight.scale.setScalar(0.03);
  tipLight.position.y = 1.83;
  const antenna = new THREE.Mesh(box, metal);
  antenna.scale.set(0.008, 0.14, 0.008);
  antenna.position.y = 1.9;
  group.add(tipLight, antenna);

  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.17, -0.06);
  finShape.lineTo(0.17, 0.04);
  finShape.lineTo(0, 0.3);
  finShape.closePath();
  const finGeo = own(new THREE.ExtrudeGeometry(finShape, { depth: 0.018, bevelEnabled: false }));
  finGeo.translate(0, 0, -0.009);
  for (let i = 0; i < 4; i += 1) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const fin = new THREE.Mesh(finGeo, indigo);
    fin.position.set(Math.cos(a) * 0.12, 0.24, Math.sin(a) * 0.12);
    fin.rotation.y = -a;
    group.add(fin);
  }

  const boosterFlames: ThreeNs.Object3D[] = [];
  const boosters = [-1, 1].map((side) => {
    const b = new THREE.Group();
    b.position.set(0, 0, side * 0.19);
    const body = new THREE.Mesh(own(new THREE.CylinderGeometry(0.055, 0.055, 0.5, 8)), hull);
    body.position.y = 0.45;
    const cap = new THREE.Mesh(own(new THREE.ConeGeometry(0.055, 0.15, 8)), indigo);
    cap.position.y = 0.775;
    const band = new THREE.Mesh(own(new THREE.CylinderGeometry(0.058, 0.058, 0.03, 8)), indigoDark);
    band.position.y = 0.3;
    const noz = new THREE.Mesh(own(new THREE.CylinderGeometry(0.04, 0.06, 0.08, 8, 1, true)), metal);
    noz.position.y = 0.16;
    const strut = new THREE.Mesh(box, metal);
    strut.scale.set(0.03, 0.03, 0.08);
    strut.position.set(0, 0.62, -side * 0.08);
    const flame = buildFlame(THREE, own, 0.045, 1);
    flame.position.y = 0.12;
    boosterFlames.push(flame);
    b.add(body, cap, band, noz, strut, flame);
    group.add(b);
    return b;
  });

  const flames = buildFlame(THREE, own, 0.075, 3);
  flames.position.y = NOZZLE_Y;
  group.add(flames);

  const home = new Map<ThreeNs.Object3D, { p: ThreeNs.Vector3; r: ThreeNs.Euler; parent: ThreeNs.Object3D }>();
  for (const child of group.children) home.set(child, { p: child.position.clone(), r: child.rotation.clone(), parent: group });
  return { group, boosters, flames, boosterFlames, portholes, tip, home };
}

/**
 * Monta el cohete Unix en el grafo de la escena.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control del cohete con la misma interfaz que el genérico.
 */
export function createUnixRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    bag.push(o);
    return o;
  };
  const rnd = seeded(7);

  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);
  const pad = buildPad(THREE, own);
  const gantry = buildGantry(THREE, own);
  const craft = buildCraft(THREE, own);
  root.add(pad.group, gantry.group, craft.group);

  const ring = new THREE.Mesh(own(new THREE.TorusGeometry(0.19, 0.012, 6, 28)), own(new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })));
  ring.rotation.x = Math.PI / 2;
  ring.position.x = CRAFT_X;
  ring.visible = false;
  const ring2 = ring.clone();
  root.add(ring, ring2);

  const fireMat = own(new THREE.MeshBasicMaterial({ color: FLAME_IN, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  const fireball = new THREE.Mesh(own(new THREE.IcosahedronGeometry(1, 1)), fireMat);
  fireball.visible = false;
  root.add(fireball);

  // Restos del fallo: hollín sobre la plataforma y fuegos residuales que titilan.
  const scorch = new THREE.Mesh(own(new THREE.CircleGeometry(0.34, 14)), own(new THREE.MeshBasicMaterial({ color: 0x07080d, transparent: true, opacity: 0.8, depthWrite: false })));
  scorch.rotation.x = -Math.PI / 2;
  scorch.position.set(CRAFT_X, 0.092, 0);
  scorch.visible = false;
  root.add(scorch);
  const emberMat = own(new THREE.MeshBasicMaterial({ color: FLAME_OUT, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  const emberGeo = own(new THREE.ConeGeometry(0.035, 0.12, 5));
  const embers = [[-0.12, 0.08], [0.1, -0.14], [0.16, 0.12], [-0.04, -0.2]].map(([dx, dz]) => {
    const m = new THREE.Mesh(emberGeo, emberMat);
    m.position.set(CRAFT_X + dx, 0.15, dz);
    m.visible = false;
    root.add(m);
    return m;
  });

  const puffGeo = own(new THREE.IcosahedronGeometry(1, 0));
  const puffs: Puff[] = Array.from({ length: PUFF_COUNT }, () => {
    const mat = own(new THREE.MeshLambertMaterial({ color: SMOKE, transparent: true, opacity: 0, depthWrite: false, flatShading: true }));
    const mesh = new THREE.Mesh(puffGeo, mat);
    mesh.visible = false;
    root.add(mesh);
    return { mesh, mat, vel: new THREE.Vector3(), age: 0, life: 0, from: 0, to: 0, opacity: 0, rise: 0 };
  });
  let nextPuff = 0;

  const sparkGeo = own(new THREE.BoxGeometry(0.05, 0.05, 0.05));
  const sparkMats = [AMBER, RED, FLAME_IN].map((color) => own(new THREE.MeshBasicMaterial({ color })));
  const sparks = Array.from({ length: SPARK_COUNT }, (_, i) => {
    const mesh = new THREE.Mesh(sparkGeo, sparkMats[i % sparkMats.length]);
    mesh.visible = false;
    root.add(mesh);
    return { mesh, vel: new THREE.Vector3() };
  });

  let phase: RocketPhase = 'idle';
  let age = 0;
  let lift = 0;
  let speed = 0;
  let emit = 0;
  let dropped = false;
  let debris: Debris[] = [];
  const nozzle = new THREE.Vector3();

  /**
   * Lanza una bocanada de humo del grupo.
   *
   * @param at origen en el espacio de la plataforma.
   * @param vel velocidad inicial.
   * @param opts color, vida, tamaños inicial/final, opacidad y empuje vertical.
   */
  function puff(at: ThreeNs.Vector3, vel: ThreeNs.Vector3, opts: { color?: number; life: number; from: number; to: number; opacity?: number; rise?: number }): void {
    const p = puffs[nextPuff];
    nextPuff = (nextPuff + 1) % PUFF_COUNT;
    p.mesh.position.copy(at);
    p.mesh.rotation.set(rnd() * 6, rnd() * 6, 0);
    p.vel.copy(vel);
    p.mat.color.set(opts.color ?? SMOKE);
    p.age = 0;
    p.life = opts.life;
    p.from = opts.from;
    p.to = opts.to;
    p.opacity = opts.opacity ?? 0.8;
    p.rise = opts.rise ?? 0.15;
    p.mesh.visible = true;
  }

  /** @param dt segundos. Avanza el humo: crece, sube, frena y se desvanece. */
  function stepPuffs(dt: number): boolean {
    let alive = false;
    for (const p of puffs) {
      if (!p.mesh.visible) continue;
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        p.mesh.visible = false;
        continue;
      }
      alive = true;
      const ease = 1 - (1 - k) * (1 - k);
      p.mesh.scale.setScalar(p.from + (p.to - p.from) * ease);
      p.mat.opacity = p.opacity * (1 - k) ** 1.4;
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 1.6));
      p.vel.y += p.rise * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.y += dt * 0.6;
    }
    return alive;
  }

  /** Devuelve cada pieza del cohete a su sitio (tras una explosión o una separación). */
  function resetCraft(): void {
    for (const [part, home] of craft.home) {
      if (part.parent !== home.parent) home.parent.add(part);
      part.position.copy(home.p);
      part.rotation.copy(home.r);
      part.visible = true;
    }
    craft.group.position.set(CRAFT_X, MOUNT_Y, 0);
    craft.group.rotation.set(0, 0, 0);
    craft.group.visible = true;
    craft.flames.visible = false;
    for (const f of craft.boosterFlames) f.visible = false;
    debris = [];
    dropped = false;
    lift = 0;
    speed = 0;
  }

  function hideFx(): void {
    for (const p of puffs) p.mesh.visible = false;
    for (const s of sparks) s.mesh.visible = false;
    fireball.visible = false;
    ring.visible = false;
    ring2.visible = false;
    scorch.visible = false;
    for (const e of embers) e.visible = false;
  }

  /** Suelta los aceleradores laterales: pasan al espacio de la plataforma y caen girando. */
  function dropBoosters(): void {
    dropped = true;
    root.updateMatrixWorld(true);
    for (const [i, b] of craft.boosters.entries()) {
      const side = i === 0 ? -1 : 1;
      root.attach(b);
      for (const f of craft.boosterFlames) f.visible = false;
      debris.push({ part: b, vel: new THREE.Vector3(0, speed * 0.6, side * 0.5), spin: new THREE.Vector3(side * 1.4, 0, side * 0.6) });
    }
  }

  /** Explosión: bola de fuego, chispas y cada pieza del cohete volando con su giro. */
  function explode(): void {
    const center = new THREE.Vector3(CRAFT_X, MOUNT_Y + 0.8, 0);
    craft.flames.visible = false;
    for (const f of craft.boosterFlames) f.visible = false;
    root.updateMatrixWorld(true);
    fireball.position.copy(center);
    fireball.visible = true;
    for (const s of sparks) {
      const a = rnd() * Math.PI * 2;
      const up = 0.3 + rnd();
      s.vel.set(Math.cos(a) * (1 + rnd() * 1.6), 1.2 + up * 2, Math.sin(a) * (1 + rnd() * 1.6));
      s.mesh.position.copy(center);
      s.mesh.visible = true;
    }
    for (const [part] of craft.home) {
      root.attach(part);
      const out = part.position.clone().sub(center).setY(0);
      if (out.lengthSq() < 1e-4) out.set(rnd() - 0.5, 0, rnd() - 0.5);
      out.normalize().multiplyScalar(0.35 + rnd() * 0.75);
      debris.push({ part, vel: new THREE.Vector3(out.x, 1.4 + rnd() * 1.6, out.z), spin: new THREE.Vector3(rnd() * 8 - 4, rnd() * 6 - 3, rnd() * 8 - 4) });
    }
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      puff(center, new THREE.Vector3(Math.cos(a) * 1.6, 0.4 + rnd(), Math.sin(a) * 1.6), { color: i % 3 === 0 ? FLAME_OUT : SOOT, life: 1.4 + rnd(), from: 0.12, to: 0.42, opacity: 0.9, rise: 0.5 });
    }
  }

  /**
   * Restos con gravedad y giro; se apagan al tocar la plataforma.
   *
   * @param dt segundos.
   */
  function stepDebris(dt: number): void {
    for (const d of debris) {
      if (!d.part.visible) continue;
      d.vel.y -= 5.5 * dt;
      d.part.position.addScaledVector(d.vel, dt);
      d.part.rotation.x += d.spin.x * dt;
      d.part.rotation.y += d.spin.y * dt;
      d.part.rotation.z += d.spin.z * dt;
      if (d.part.position.y < -2.5) d.part.visible = false;
    }
  }

  /**
   * Luces de la plataforma: en cadena (preparar), barrido rápido (verificar), todas encendidas al encender,
   * verdes en éxito y rojas parpadeando en fallo.
   *
   * @param t tiempo de escena.
   */
  function stepLights(t: number): void {
    const n = pad.chase.length;
    const head = Math.floor(t * (phase === 'checking' ? 18 : 9)) % n;
    for (const [i, m] of pad.chase.entries()) {
      let on: boolean;
      if (phase === 'deploying') on = true;
      else if (phase === 'success' || phase === 'failure') on = Math.floor(t * 4) % 2 === 0;
      else if (phase === 'unconfirmed') on = i % 2 === Math.floor(t * 1.5) % 2;
      else on = (i - head + n) % n < 3;
      m.material = on ? pad.lightOn : pad.lightOff;
    }
    const color = phase === 'checking' ? CYAN : phase === 'deploying' || phase === 'failure' ? RED : phase === 'success' ? GREEN : AMBER;
    pad.lightOn.color.set(phase === 'failure' ? RED : phase === 'success' ? GREEN : CYAN);
    gantry.beacon.color.set(color);
    const blink = Math.floor(t * (phase === 'deploying' ? 6 : 2)) % 2 === 0;
    for (const b of pad.beacons) b.visible = blink;
    (pad.beacons[0].material as ThreeNs.MeshBasicMaterial).color.set(color);
    craft.tip.color.set(blink ? RED : 0x401018);
    craft.portholes.color.set(phase === 'failure' ? RED : GREEN);
    gantry.radar.rotation.y = t * (phase === 'checking' ? 5 : 1.6);
  }

  /**
   * Brazos umbilicales: conectados hasta la ignición, luego giran hacia atrás.
   *
   * @param dt segundos.
   */
  function stepArms(dt: number): void {
    const away = phase === 'deploying' || phase === 'success' || phase === 'failure';
    const k = 1 - Math.exp(-dt * 3);
    for (const [i, arm] of gantry.arms.entries()) {
      const target = away ? -1.35 - i * 0.15 : 0;
      arm.rotation.y += (target - arm.rotation.y) * k;
    }
  }

  /**
   * Preparar y verificar: vapor por los respiraderos; al verificar, anillos de escaneo recorren el casco y el cohete
   * tiembla un poco.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepCountdown(dt: number, t: number): void {
    const checking = phase === 'checking';
    emit += dt;
    if (emit > (checking ? 0.12 : 0.22)) {
      emit = 0;
      const side = rnd() < 0.5 ? -1 : 1;
      puff(new THREE.Vector3(CRAFT_X + 0.02, 0.5 + rnd() * 0.7, side * 0.13), new THREE.Vector3(0.1, 0.05, side * (0.35 + rnd() * 0.3)), { life: 1.6, from: 0.04, to: 0.16, opacity: 0.55, rise: 0.25 });
    }
    ring.visible = checking;
    ring2.visible = checking;
    if (checking) {
      const y = MOUNT_Y + 0.25 + (0.5 + 0.5 * Math.sin(t * 2.4)) * 1.55;
      ring.position.y = y;
      ring2.position.y = MOUNT_Y + 0.25 + (0.5 + 0.5 * Math.sin(t * 2.4 + Math.PI)) * 1.55;
      ring.scale.setScalar(y > MOUNT_Y + 1.03 ? 0.78 : 1);
      ring2.scale.setScalar(ring2.position.y > MOUNT_Y + 1.03 ? 0.78 : 1);
    }
    const amp = checking ? 0.008 : 0;
    craft.group.position.set(CRAFT_X + Math.sin(t * 41) * amp, MOUNT_Y, Math.cos(t * 37) * amp);
  }

  /**
   * Llamas con pulso y nubes de humo que salen del foso hacia los lados.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   * @param ground intensidad del humo a ras de plataforma (0–1).
   */
  function stepBurn(dt: number, t: number, ground: number): void {
    craft.flames.visible = true;
    craft.flames.scale.set(1 + 0.08 * Math.sin(t * 31), 0.9 + 0.35 * Math.sin(t * 23) + Math.min(0.6, speed * 0.08), 1 + 0.08 * Math.cos(t * 29));
    for (const f of craft.boosterFlames) {
      f.visible = !dropped;
      f.scale.set(1, 0.85 + 0.3 * Math.sin(t * 27 + 1), 1);
    }
    emit += dt;
    if (emit > 0.035) {
      emit = 0;
      craft.group.localToWorld(nozzle.set(0, NOZZLE_Y - 0.1, 0));
      root.worldToLocal(nozzle);
      if (ground > 0.05 && rnd() < ground) {
        const a = rnd() < 0.5 ? 0 : Math.PI;
        const spread = (rnd() - 0.5) * 1.2;
        puff(new THREE.Vector3(CRAFT_X, 0.14, 0), new THREE.Vector3(Math.cos(a + spread) * (1.6 + rnd()), 0.15, Math.sin(a + spread) * (1.6 + rnd()) + (rnd() - 0.5)), { life: 2.4, from: 0.1, to: 0.46, opacity: 0.95, rise: 0.35 });
      }
      if (lift > 0.2) puff(nozzle, new THREE.Vector3((rnd() - 0.5) * 0.3, -0.4, (rnd() - 0.5) * 0.3), { life: 2.6, from: 0.07, to: 0.3, opacity: 0.75, rise: 0.05 });
    }
  }

  return {
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        phase = 'idle';
        root.visible = false;
        hideFx();
        resetCraft();
        return;
      }
      root.position.set(opts.x, opts.y, opts.z);
      if (opts.phase === phase) return;
      const prev = phase;
      phase = opts.phase;
      age = 0;
      emit = 0;
      root.visible = true;
      if (phase === 'failure') {
        if (prev === 'idle') resetCraft();
        ring.visible = false;
        ring2.visible = false;
        explode();
        return;
      }
      if (phase !== 'success') {
        hideFx();
        resetCraft();
      }
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      stepLights(t);
      stepArms(dt);
      const alive = stepPuffs(dt);
      stepDebris(dt);
      pad.glowMat.opacity = 0;

      if (phase === 'preparing' || phase === 'checking') stepCountdown(dt, t);
      else if (phase === 'deploying') {
        ring.visible = false;
        ring2.visible = false;
        const amp = 0.018;
        craft.group.position.set(CRAFT_X + Math.sin(t * 47) * amp, MOUNT_Y, Math.cos(t * 39) * amp);
        stepBurn(dt, t, 0.9);
        pad.glowMat.opacity = 0.55 + 0.25 * Math.sin(t * 19);
      } else if (phase === 'success') {
        ring.visible = false;
        ring2.visible = false;
        if (craft.group.visible) {
          speed += dt * (1.1 + speed * 0.9);
          lift = Math.min(LIFT_MAX, lift + speed * dt);
          craft.group.position.set(CRAFT_X, MOUNT_Y + lift, 0);
          craft.group.rotation.z = Math.sin(age * 2.2) * 0.02;
          stepBurn(dt, t, Math.max(0, 1 - lift / 1.5));
          pad.glowMat.opacity = Math.max(0, 0.8 - lift * 0.4);
          if (!dropped && lift > BOOSTER_DROP) dropBoosters();
          if (lift >= LIFT_MAX) craft.group.visible = false;
        }
        if (age > AFTER_SUCCESS && !alive) root.visible = false;
      } else if (phase === 'failure') {
        const k = Math.min(1, age / 0.45);
        fireball.scale.setScalar(0.15 + k * 0.75);
        fireMat.color.set(age < 0.15 ? FLAME_IN : age < 0.5 ? FLAME_OUT : RED);
        fireMat.opacity = Math.max(0, 1 - age / 1.1);
        fireball.visible = fireMat.opacity > 0.02;
        for (const s of sparks) {
          if (!s.mesh.visible) continue;
          s.vel.y -= 5 * dt;
          s.mesh.position.addScaledVector(s.vel, dt);
          s.mesh.scale.setScalar(Math.max(0, 1 - age / 1.3));
          s.mesh.visible = age < 1.3;
        }
        emit += dt;
        if (age < 2.4 && emit > 0.08) {
          emit = 0;
          puff(new THREE.Vector3(CRAFT_X + (rnd() - 0.5) * 0.3, 0.2, (rnd() - 0.5) * 0.3), new THREE.Vector3(0, 0.6 + rnd() * 0.4, 0), { color: SOOT, life: 2.4, from: 0.1, to: 0.4, opacity: 0.8, rise: 0.4 });
        }
        scorch.visible = age > 0.3;
        for (const [i, e] of embers.entries()) {
          e.visible = age > 0.4 + i * 0.2 && age < AFTER_FAILURE - 0.4;
          e.scale.set(1, 0.6 + 0.5 * Math.abs(Math.sin(t * (9 + i * 2.3) + i)), 1);
        }
        if (age > AFTER_FAILURE && !alive) root.visible = false;
      } else {
        // unconfirmed: cohete en la plataforma, motores apagados, luces ámbar alternas.
        craft.group.position.set(CRAFT_X, MOUNT_Y, 0);
        craft.flames.visible = false;
      }
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
