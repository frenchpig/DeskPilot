/**
 * Piezas del lanzacartuchos de cuerda (Ship it de la piel Manivela): caballete sobre el juguete, caja de cuerda de
 * hojalata con pantalla de 1 bit y medidor de muescas, manivela lateral, tren de engranajes a la vista, llave de
 * mariposa trasera, rampa con resorte en espiral, cartucho con hélice de manivela, campanilla del «¡ding!» y
 * banderín a cuadros. Solo tinta y papel: los grises salen de tramado (máscara alfa), nunca de un tercer color.
 */
import type * as ThreeNs from 'three';
import { cartGeometry, crankGeometry, gearGeometry, part, TAU, type Own, type Three, type Vec3 } from './world-bits.ts';

/** Ancho y alto de la pantalla de 1 bit, en píxeles. */
export const SCREEN_W = 24;
export const SCREEN_H = 12;
/** Altura de la cara superior de la caja de cuerda (base de la rampa y del resorte). */
export const BOX_TOP = 0.65;
/** Altura de la cubierta del zócalo (suelo de los restos dentro de su huella). */
export const DECK_TOP = 0.1;
/** Longitud del resorte en reposo; se comprime al dar cuerda. */
export const SPRING_REST = 0.34;
/** Altura a la que el cartucho sale de cuadro. */
export const LIFT_MAX = 16;
export const NOTCHES = 8;

/** Materiales y geometrías compartidos por todas las piezas. */
export interface Kit {
  THREE: Three;
  own: Own;
  box: ThreeNs.BufferGeometry;
  edges: ThreeNs.BufferGeometry;
  plane: ThreeNs.BufferGeometry;
  knob: ThreeNs.BufferGeometry;
  ink: ThreeNs.MeshBasicMaterial;
  paper: ThreeNs.MeshBasicMaterial;
  line: ThreeNs.LineBasicMaterial;
  /** Carcasa de la caja: papel que pasa a tinta con la «pantalla invertida» del fallo. */
  shell: ThreeNs.MeshBasicMaterial;
  shellLine: ThreeNs.LineBasicMaterial;
}

/** Pantalla de 1 bit pintada en una máscara alfa (la tinta solo aparece donde hay píxel). */
export interface Screen {
  alpha: Uint8Array;
  texture: ThreeNs.DataTexture;
  back: ThreeNs.MeshBasicMaterial;
  front: ThreeNs.MeshBasicMaterial;
}

export interface Rig {
  stand: { legs: ThreeNs.Mesh[]; braces: ThreeNs.Mesh[] };
  base: ThreeNs.Group;
  box: ThreeNs.Group;
  crack: ThreeNs.Group;
  notches: ThreeNs.Mesh[];
  screen: Screen;
  chute: ThreeNs.Group;
  latch: ThreeNs.Group;
  /** Eje de la manivela y vástago de la llave (aparecen con ellas al montar). */
  fittings: ThreeNs.Group;
  crank: ThreeNs.Group;
  key: ThreeNs.Group;
  gears: ThreeNs.Mesh[];
  spring: ThreeNs.Mesh;
  platen: ThreeNs.Mesh;
  cart: ThreeNs.Group;
  rotor: ThreeNs.Group;
  speed: ThreeNs.Mesh[];
  bell: ThreeNs.Group;
  bellPost: ThreeNs.Group;
  dings: ThreeNs.Group;
  flagPole: ThreeNs.Group;
  flag: ThreeNs.Group;
  ticks: ThreeNs.Group[];
}

/**
 * Crea los materiales y geometrías comunes.
 *
 * @param ink color de tinta.
 * @param paper color de papel.
 * @returns kit de construcción.
 */
export function createKit(THREE: Three, own: Own, ink: number, paper: number): Kit {
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const knob = own(new THREE.CylinderGeometry(0.5, 0.5, 1, 10));
  knob.rotateX(Math.PI / 2);
  return {
    THREE,
    own,
    box,
    edges: own(new THREE.EdgesGeometry(box)),
    plane: own(new THREE.PlaneGeometry(1, 1)),
    knob,
    ink: own(new THREE.MeshBasicMaterial({ color: ink })),
    paper: own(new THREE.MeshBasicMaterial({ color: paper })),
    line: own(new THREE.LineBasicMaterial({ color: ink })),
    shell: own(new THREE.MeshBasicMaterial({ color: paper })),
    shellLine: own(new THREE.LineBasicMaterial({ color: ink })),
  };
}

/** Caja de papel con contorno de tinta (las líneas son hijas y heredan la escala). */
export function boxed(kit: Kit, parent: ThreeNs.Object3D, s: Vec3, p: Vec3, mat = kit.paper, line = kit.line): ThreeNs.Mesh {
  const m = part(kit.THREE, parent, kit.box, mat, s, p);
  m.add(new kit.THREE.LineSegments(kit.edges, line));
  return m;
}

/** Caja de tinta maciza. */
function inked(kit: Kit, parent: ThreeNs.Object3D, s: Vec3, p: Vec3): ThreeNs.Mesh {
  return part(kit.THREE, parent, kit.box, kit.ink, s, p);
}

/**
 * Textura de máscara alfa (blanca, opaca solo donde `on`) con muestreo de píxel duro.
 *
 * @param alpha bytes de opacidad por píxel (0 o 255).
 */
function maskTexture(kit: Kit, alpha: Uint8Array, w: number, h: number): ThreeNs.DataTexture {
  const { THREE } = kit;
  const data = new Uint8Array(w * h * 4).fill(255);
  for (let i = 0; i < w * h; i += 1) data[i * 4 + 3] = alpha[i];
  const tex = kit.own(new THREE.DataTexture(data, w, h, THREE.RGBAFormat));
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Panel tramado (50 % Bayer): papel debajo y tinta enmascarada encima, a un pelo de distancia.
 *
 * @param size ancho y alto del panel.
 * @param p centro del panel.
 * @param rotY giro sobre Y (la normal del plano mira a +Z antes de girar).
 */
function ditherPanel(kit: Kit, parent: ThreeNs.Object3D, size: readonly [number, number], p: Vec3, rotY: number): ThreeNs.Group {
  const { THREE } = kit;
  const tex = maskTexture(kit, new Uint8Array([255, 0, 0, 255]), 2, 2);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(Math.round(size[0] / 0.035), Math.round(size[1] / 0.035));
  const mat = kit.own(new THREE.MeshBasicMaterial({ color: kit.ink.color.getHex(), map: tex, alphaTest: 0.5 }));
  const g = new THREE.Group();
  g.position.set(p[0], p[1], p[2]);
  g.rotation.y = rotY;
  part(THREE, g, kit.plane, kit.paper, [size[0], size[1], 1], [0, 0, 0]);
  part(THREE, g, kit.plane, mat, [size[0], size[1], 1], [0, 0, 0.002]);
  parent.add(g);
  return g;
}

/** Pantalla de 1 bit del frontal: fondo y tinta en materiales propios (se intercambian al invertir). */
function buildScreen(kit: Kit, parent: ThreeNs.Object3D, p: Vec3): Screen {
  const { THREE } = kit;
  const alpha = new Uint8Array(SCREEN_W * SCREEN_H);
  const texture = maskTexture(kit, alpha, SCREEN_W, SCREEN_H);
  const back = kit.own(new THREE.MeshBasicMaterial({ color: kit.paper.color.getHex() }));
  const front = kit.own(new THREE.MeshBasicMaterial({ color: kit.ink.color.getHex(), map: texture, alphaTest: 0.5 }));
  part(THREE, parent, kit.plane, back, [0.48, 0.24, 1], p);
  part(THREE, parent, kit.plane, front, [0.48, 0.24, 1], [p[0], p[1], p[2] + 0.002]);
  return { alpha, texture, back, front };
}

/**
 * Caballete de cuatro patas con aspas: apoya el zócalo en el techo del juguete. La altura se ajusta en cada `set`.
 */
function buildStand(kit: Kit, rig: ThreeNs.Object3D): Rig['stand'] {
  const legs: ThreeNs.Mesh[] = [];
  const braces: ThreeNs.Mesh[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) legs.push(inked(kit, rig, [0.06, 1, 0.06], [sx * 0.3, -0.5, sz * 0.16]));
    braces.push(inked(kit, rig, [0.035, 1, 0.035], [sx * 0.3, -0.5, 0]));
  }
  for (const sz of [-1, 1]) braces.push(inked(kit, rig, [0.035, 1, 0.035], [0, -0.5, sz * 0.16]));
  return { legs, braces };
}

/** Zócalo: losa de tinta, cubierta de papel, remaches y rótulo de muescas en el canto. */
function buildBase(kit: Kit, rig: ThreeNs.Object3D): ThreeNs.Group {
  const g = new kit.THREE.Group();
  rig.add(g);
  inked(kit, g, [1.3, 0.08, 0.95], [0, 0.04, 0]);
  boxed(kit, g, [1.18, 0.02, 0.84], [0, 0.09, 0]);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) inked(kit, g, [0.05, 0.03, 0.05], [sx * 0.54, 0.11, sz * 0.36]);
  }
  for (let i = 0; i < 9; i += 1) part(kit.THREE, g, kit.box, kit.paper, [0.05, 0.025, 0.01], [-0.5 + i * 0.125, 0.04, 0.476]);
  return g;
}

/** Medidor de cuerda: ocho muescas bajo la pantalla (llenas = tinta grande, vacías = punto). */
function buildGauge(kit: Kit, box: ThreeNs.Object3D): ThreeNs.Mesh[] {
  inked(kit, box, [0.58, 0.014, 0.02], [-0.06, 0.255, 0.318]);
  inked(kit, box, [0.58, 0.014, 0.02], [-0.06, 0.165, 0.318]);
  const notches: ThreeNs.Mesh[] = [];
  for (let i = 0; i < NOTCHES; i += 1) notches.push(inked(kit, box, [0.048, 0.048, 0.03], [-0.06 + (i - 3.5) * 0.068, 0.21, 0.322]));
  return notches;
}

/** Grieta en zigzag del frontal (papel sobre la carcasa invertida); solo se ve tras el fallo. */
function buildCrack(kit: Kit, box: ThreeNs.Object3D): ThreeNs.Group {
  const g = new kit.THREE.Group();
  box.add(g);
  const steps: readonly Vec3[] = [[0.3, 0.6, 0.5], [0.24, 0.52, -0.6], [0.3, 0.44, 0.7], [0.22, 0.34, -0.5], [0.28, 0.26, 0.6]];
  for (const [x, y, a] of steps) {
    const bar = part(kit.THREE, g, kit.box, kit.paper, [0.1, 0.018, 0.012], [x, y, 0.317]);
    bar.rotation.z = a;
  }
  g.visible = false;
  return g;
}

/**
 * Caja de cuerda: carcasa de hojalata con contorno, pantalla en bisel, medidor, rejilla de altavoz, botón y paneles
 * laterales tramados donde asoman los engranajes.
 */
function buildBox(kit: Kit, rig: ThreeNs.Object3D): Pick<Rig, 'box' | 'notches' | 'screen' | 'crack'> {
  const g = new kit.THREE.Group();
  rig.add(g);
  boxed(kit, g, [0.9, 0.55, 0.62], [0, DECK_TOP + 0.275, 0], kit.shell, kit.shellLine);
  inked(kit, g, [0.94, 0.04, 0.66], [0, BOX_TOP, 0]);
  inked(kit, g, [0.56, 0.3, 0.02], [-0.06, 0.45, 0.315]);
  const screen = buildScreen(kit, g, [-0.06, 0.45, 0.327]);
  const notches = buildGauge(kit, g);
  for (let i = 0; i < 9; i += 1) inked(kit, g, [0.035, 0.035, 0.02], [0.3 + (i % 3) * 0.055, 0.39 + Math.floor(i / 3) * 0.055, 0.316]);
  part(kit.THREE, g, kit.knob, kit.ink, [0.08, 0.08, 0.03], [0.33, 0.21, 0.322]);
  ditherPanel(kit, g, [0.5, 0.42], [-0.452, 0.38, 0], -Math.PI / 2);
  ditherPanel(kit, g, [0.42, 0.36], [0.452, 0.38, 0], Math.PI / 2);
  ditherPanel(kit, g, [0.7, 0.4], [0, 0.38, -0.312], Math.PI);
  for (const sx of [-1, 1]) {
    for (const sy of [0.16, 0.6]) inked(kit, g, [0.03, 0.03, 0.03], [sx * 0.42, sy, 0.31]);
  }
  return { box: g, notches, screen, crack: buildCrack(kit, g) };
}

/** Manivela lateral (+X): eje, brazo con engranaje y pomo de papel con aro de tinta. Gira con `rotation.z`. */
function buildCrank(kit: Kit, rig: ThreeNs.Object3D, fittings: ThreeNs.Object3D): ThreeNs.Group {
  const { THREE, own } = kit;
  inked(kit, fittings, [0.12, 0.08, 0.08], [0.5, 0.4, 0]);
  const g = new THREE.Group();
  g.position.set(0.58, 0.4, 0);
  g.rotation.set(0, Math.PI / 2, 0);
  rig.add(g);
  part(THREE, g, own(crankGeometry(THREE)), kit.ink, [0.6, 0.6, 0.6], [0, 0, 0]);
  part(THREE, g, kit.knob, kit.paper, [0.07, 0.07, 0.08], [0, 0, 0.04]);
  const knob = part(THREE, g, kit.knob, kit.paper, [0.11, 0.11, 0.14], [0.27, 0, 0.1]);
  part(THREE, knob, kit.knob, kit.ink, [1.3, 1.3, 0.5], [0, 0, -0.45]);
  knob.add(new THREE.LineSegments(kit.edges, kit.line));
  return g;
}

/** Tren de engranajes del costado (−X): uno grande y uno pequeño que engranan, con buje de papel. */
function buildGears(kit: Kit, rig: ThreeNs.Object3D): ThreeNs.Mesh[] {
  const { THREE, own } = kit;
  const specs: readonly [number, number, Vec3][] = [[12, 0.17, [-0.47, 0.45, -0.08]], [8, 0.115, [-0.47, 0.27, 0.15]]];
  return specs.map(([teeth, r, p]) => {
    const gear = part(THREE, rig, own(gearGeometry(THREE, teeth, 0.06)), kit.ink, [r, r, 1], p);
    gear.rotation.y = -Math.PI / 2;
    part(THREE, gear, kit.knob, kit.paper, [0.32, 0.32, 0.09], [0, 0, 0]);
    part(THREE, gear, kit.box, kit.paper, [0.5, 0.12, 0.08], [0.5, 0, 0]);
    return gear;
  });
}

/** Llave de cuerda en mariposa (−Z): vástago y dos orejas con ojo de papel. Gira con `rotation.z`. */
function buildKey(kit: Kit, rig: ThreeNs.Object3D, fittings: ThreeNs.Object3D): ThreeNs.Group {
  const { THREE } = kit;
  inked(kit, fittings, [0.06, 0.06, 0.16], [0, 0.4, -0.38]);
  const g = new THREE.Group();
  g.position.set(0, 0.4, -0.48);
  g.scale.setScalar(1.15);
  rig.add(g);
  inked(kit, g, [0.14, 0.09, 0.05], [0, 0, 0]);
  for (const sx of [-1, 1]) {
    part(THREE, g, kit.knob, kit.ink, [0.26, 0.22, 0.045], [sx * 0.16, 0, 0]);
    part(THREE, g, kit.knob, kit.paper, [0.11, 0.09, 0.055], [sx * 0.18, 0, 0]);
  }
  return g;
}

/**
 * Hélice en espiral de altura 1 (de 0 a 1) para el resorte.
 *
 * @param turns vueltas.
 * @param r radio de la espira.
 */
function springGeometry(THREE: Three, turns: number, r: number): ThreeNs.TubeGeometry {
  const pts: ThreeNs.Vector3[] = [];
  const n = turns * 12;
  for (let i = 0; i <= n; i += 1) {
    const a = (i / 12) * TAU;
    pts.push(new THREE.Vector3(Math.cos(a) * r, i / n, Math.sin(a) * r));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, 0.022, 5, false);
}

/** Rampa: cuatro guías con regla, travesaños laterales, resorte, platina y gatillo. */
function buildChute(kit: Kit, rig: ThreeNs.Object3D): Pick<Rig, 'chute' | 'spring' | 'platen' | 'latch'> {
  const { THREE, own } = kit;
  const chute = new THREE.Group();
  rig.add(chute);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) inked(kit, chute, [0.045, 0.86, 0.045], [sx * 0.3, BOX_TOP + 0.43, sz * 0.1]);
    for (const y of [1.08, 1.5]) inked(kit, chute, [0.045, 0.045, 0.25], [sx * 0.3, y, 0]);
    for (let i = 0; i < 6; i += 1) inked(kit, chute, [i % 2 ? 0.05 : 0.08, 0.014, 0.014], [sx * (0.34 + (i % 2 ? 0 : 0.015)), BOX_TOP + 0.1 + i * 0.13, 0.1]);
    inked(kit, chute, [0.09, 0.09, 0.09], [sx * 0.3, 1.55, 0.1]);
    inked(kit, chute, [0.09, 0.09, 0.09], [sx * 0.3, 1.55, -0.1]);
  }
  boxed(kit, chute, [0.5, 0.05, 0.3], [0, BOX_TOP + 0.03, 0]);
  const spring = part(THREE, rig, own(springGeometry(THREE, 7, 0.13)), kit.ink, [1, SPRING_REST, 1], [0, BOX_TOP + 0.05, 0]);
  const platen = part(THREE, rig, kit.box, kit.ink, [0.5, 0.045, 0.2], [0, BOX_TOP + 0.05 + SPRING_REST, 0]);
  part(THREE, platen, kit.box, kit.paper, [0.8, 0.3, 1.05], [0, 0, 0]);
  const latch = new THREE.Group();
  latch.position.set(0.36, 1.16, 0.13);
  rig.add(latch);
  inked(kit, latch, [0.04, 0.22, 0.035], [0, -0.09, 0]);
  inked(kit, latch, [0.1, 0.04, 0.035], [-0.04, -0.2, 0]);
  part(THREE, latch, kit.knob, kit.paper, [0.05, 0.05, 0.05], [0, 0, 0.01]);
  return { chute, spring, platen, latch };
}

/**
 * Cartucho de juego: carcasa achaflanada de tinta, etiqueta de papel con flecha de píxeles, contactos y hélice de
 * manivela plegada en el lomo, más las rayas de velocidad del vuelo.
 */
function buildCart(kit: Kit, rig: ThreeNs.Object3D): Pick<Rig, 'cart' | 'rotor' | 'speed'> {
  const { THREE, own } = kit;
  const cart = new THREE.Group();
  rig.add(cart);
  const shell = part(THREE, cart, own(cartGeometry(THREE)), kit.ink, [0.48, 0.6, 0.12], [0, 0, 0]);
  shell.add(new THREE.LineSegments(own(new THREE.EdgesGeometry(shell.geometry)), kit.line));
  boxed(kit, cart, [0.36, 0.3, 0.02], [0, 0.05, 0.065]);
  for (const [w, y] of [[0.06, 0.15], [0.14, 0.11], [0.22, 0.07]] as const) inked(kit, cart, [w, 0.04, 0.012], [0, y, 0.078]);
  inked(kit, cart, [0.06, 0.1, 0.012], [0, -0.01, 0.078]);
  for (let i = 0; i < 3; i += 1) inked(kit, cart, [0.26 - i * 0.06, 0.012, 0.012], [0, -0.05 - i * 0.025, 0.078]);
  for (let i = 0; i < 6; i += 1) part(THREE, cart, kit.box, kit.paper, [0.035, 0.05, 0.01], [-0.15 + i * 0.06, -0.27, 0.062]);
  const crank = own(crankGeometry(THREE));
  inked(kit, cart, [0.04, 0.1, 0.04], [0, 0.35, 0]);
  const rotor = new THREE.Group();
  rotor.position.set(0, 0.41, 0);
  cart.add(rotor);
  const blade = part(THREE, rotor, crank, kit.ink, [0.8, 0.8, 0.5], [0, 0, 0]);
  blade.rotation.x = -Math.PI / 2;
  part(THREE, rotor, kit.knob, kit.paper, [0.06, 0.06, 0.08], [0, 0.02, 0]).rotation.x = -Math.PI / 2;
  const speed: ThreeNs.Mesh[] = [];
  for (const [x, h] of [[-0.34, 0.5], [-0.42, 0.3], [0.34, 0.45], [0.43, 0.28]] as const) {
    const bar = inked(kit, cart, [0.022, h, 0.022], [x, -0.45 - h / 2, 0]);
    bar.visible = false;
    speed.push(bar);
  }
  return { cart, rotor, speed };
}

/** Campanilla del «¡ding!» sobre su poste, con rayitas de sonido; el grupo `bell` oscila sobre su gancho. */
function buildBell(kit: Kit, rig: ThreeNs.Object3D): Pick<Rig, 'bell' | 'bellPost' | 'dings'> {
  const { THREE, own } = kit;
  const bellPost = new THREE.Group();
  rig.add(bellPost);
  inked(kit, bellPost, [0.035, 0.36, 0.035], [-0.38, BOX_TOP + 0.18, -0.2]);
  inked(kit, bellPost, [0.18, 0.03, 0.03], [-0.31, BOX_TOP + 0.36, -0.2]);
  const bell = new THREE.Group();
  bell.position.set(-0.24, BOX_TOP + 0.35, -0.2);
  rig.add(bell);
  part(THREE, bell, own(new THREE.CylinderGeometry(0.035, 0.09, 0.13, 8)), kit.ink, [1, 1, 1], [0, -0.075, 0]);
  boxed(kit, bell, [0.17, 0.02, 0.17], [0, -0.13, 0]);
  inked(kit, bell, [0.035, 0.035, 0.035], [0, -0.16, 0]);
  const dings = new THREE.Group();
  dings.position.copy(bell.position);
  rig.add(dings);
  for (const [a, x, y] of [[0.5, -0.17, -0.02], [0, -0.2, -0.09], [-0.5, -0.17, -0.16], [-0.5, 0.17, -0.02], [0, 0.2, -0.09], [0.5, 0.17, -0.16]] as const) {
    part(THREE, dings, kit.box, kit.ink, [0.09, 0.022, 0.022], [x, y, 0]).rotation.z = a;
  }
  dings.visible = false;
  return { bell, bellPost, dings };
}

/** Banderín a cuadros 4x3 en su mástil; el grupo `flag` sube por el mástil al llegar. */
function buildFlag(kit: Kit, rig: ThreeNs.Object3D): Pick<Rig, 'flagPole' | 'flag'> {
  const { THREE } = kit;
  const flagPole = new THREE.Group();
  flagPole.position.set(0.39, BOX_TOP, -0.22);
  rig.add(flagPole);
  inked(kit, flagPole, [0.028, 0.74, 0.028], [0, 0.37, 0]);
  inked(kit, flagPole, [0.055, 0.055, 0.055], [0, 0.76, 0]);
  const flag = new THREE.Group();
  flagPole.add(flag);
  for (let i = 0; i < 12; i += 1) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const mat = (col + row) % 2 === 0 ? kit.ink : kit.paper;
    part(THREE, flag, kit.box, mat, [0.06, 0.06, 0.012], [0.045 + col * 0.06, -0.06 * row, 0]);
  }
  boxed(kit, flag, [0.24, 0.18, 0.008], [0.135, -0.06, 0], kit.paper);
  return { flagPole, flag };
}

/**
 * Onomatopeya gráfica de 3 rayas («tic»/«tac»): abanico de barritas en el plano XY.
 *
 * @param side −1 a la izquierda, 1 a la derecha.
 */
function soundMark(kit: Kit, rig: ThreeNs.Object3D, p: Vec3, side: number): ThreeNs.Group {
  const g = new kit.THREE.Group();
  g.position.set(p[0], p[1], p[2]);
  rig.add(g);
  for (const a of [-0.55, 0, 0.55]) {
    const bar = part(kit.THREE, g, kit.box, kit.ink, [0.11, 0.025, 0.025], [side * Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0]);
    bar.rotation.z = a * side;
  }
  g.visible = false;
  return g;
}

/**
 * Monta el lanzacartuchos completo en `rig` (espacio local: Y=0 es la cara inferior del zócalo).
 *
 * @returns piezas animables.
 */
export function buildRig(kit: Kit, rig: ThreeNs.Object3D): Rig {
  const stand = buildStand(kit, rig);
  const base = buildBase(kit, rig);
  const box = buildBox(kit, rig);
  const fittings = new kit.THREE.Group();
  rig.add(fittings);
  const crank = buildCrank(kit, rig, fittings);
  const gears = buildGears(kit, rig);
  const key = buildKey(kit, rig, fittings);
  const chute = buildChute(kit, rig);
  const cart = buildCart(kit, rig);
  const ticks = [soundMark(kit, rig, [0.72, 0.62, 0], 1), soundMark(kit, rig, [-0.66, 0.72, 0], -1)];
  return { stand, base, ...box, fittings, crank, gears, key, ...chute, ...cart, ...buildBell(kit, rig), ...buildFlag(kit, rig), ticks };
}
