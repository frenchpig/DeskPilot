/**
 * Modelos del Ship it de la piel Verbos (el cañonazo del cofre): plataforma de artillería sobre el faro, cañón de hierro
 * en su cureña, pescante con polea, cofre del tesoro, barril de pólvora «XXX», pirámide de balas, farol, botafuego, loro,
 * bandera pirata, pollo de goma con polea, sombrero de tres picos y las frases de la aventura. Todo se monta una vez por
 * escena con primitivas de color por vértice (una malla por modelo); nada de esto corre por fotograma.
 */
import type * as ThreeNs from 'three';
import { createBuilder, type GeoBuilder } from './world-geo.ts';
import { buildParrot, type Parrot } from './world-parrot.ts';
import { haloCanvas } from './world-sky-tex.ts';
import { dialogueCanvas, flagCanvas, plankCanvas, toTex } from './world-tex.ts';

type Three = typeof ThreeNs;

/** Registra un recurso para liberarlo en `dispose`. */
export type Own = <T extends { dispose(): void }>(o: T) => T;

/** Altura de la cubierta de artillería sobre el ancla (libra el reloj de arena que flota sobre el faro). */
export const DECK_Y = 0.6;
export const DECK_HW = 0.68;
export const DECK_HD = 0.46;
/** Posición del cañón cargado y de sus muñones dentro de la cureña. */
export const GUN_X = -0.12;
export const TRUNNION = { x: 0.04, y: 0.25 } as const;
/** Boca del cañón en coordenadas del ánima (eje +X). */
export const MUZZLE = 0.5;
/** Elevación de puntería final. */
export const AIM = 0.42;
/** Pie del mástil del pescante, alto del pivote de la pluma, su inclinación y su largo. */
export const MAST = { x: -0.56, z: -0.32, pivot: 0.98, top: 1.14 } as const;
export const BOOM = { len: 1.16, tilt: 0.1 } as const;
/** Alto de las frases sobre la cubierta. */
export const LINE_Y = 1.42;
/** Pie del botafuego (la mecha empieza donde baja su punta). */
export const LINSTOCK = { x: -0.6, z: -0.1, len: 0.5 } as const;
/** Barril de pólvora (la mecha lo rodea por delante). */
export const KEG = { x: -0.5, z: 0.26 } as const;

export const WOOD = 0x6a4528;
export const WOOD_DARK = 0x4a2c18;
export const WOOD_LIGHT = 0x8a6038;
export const IRON = 0x3c3c56;
export const IRON_HI = 0x5e5e78;
export const GOLD = 0xf3c53a;
export const ROPE = 0xc9a464;
export const CREAM = 0xefe6cf;
export const RED = 0xd94a3c;
export const SOOT = 0x2c2a30;
/** Paleta EGA de los fuegos del éxito (cian, magenta, amarillo, verde, blanco). */
export const EGA = [0x64f8f8, 0xfe75e5, 0xffea6e, 0x6ef278, 0xf7f5ec, 0xff9a3c] as const;

/** Frases de la aventura: línea de frase en cian y diálogo del loro en su color. */
export const LINES = {
  load: ['Usar cofre con cañón', '#64f8f8'],
  aim: ['Mirar cañón', '#64f8f8'],
  fuse: ['Usar mecha con cañón', '#64f8f8'],
  ok: ['¡Eso funcionó!', '#6ef278'],
  fail: ['No puedo usar eso con eso', '#ff726b'],
  wait: ['¿Y ahora qué?', '#ffea6e'],
} as const;
export type LineKey = keyof typeof LINES;

/** Hay lienzo 2D (en Node, las pruebas montan todo sin texturas). */
export const hasCanvas = (): boolean => typeof document !== 'undefined';

const UP_Y = [0, 1, 0] as const;

/**
 * Pieza recta entre dos puntos (viga, cuerda, pata).
 *
 * @param THREE módulo three.
 * @param b constructor.
 * @param a extremo inicial (x, y, z).
 * @param c extremo final.
 * @param w grosor.
 * @param color color.
 * @param round cilindro en vez de caja.
 */
function strut(THREE: Three, b: GeoBuilder, a: readonly number[], c: readonly number[], w: number, color: number, round = false): void {
  const dir = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  const len = dir.length();
  dir.normalize();
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...UP_Y), dir));
  const mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2] as const;
  if (round) b.cyl(w, w, len, mid[0], mid[1], mid[2], color, 5, { rot: [e.x, e.y, e.z] });
  else b.box(w, len, w, mid[0], mid[1], mid[2], color, { rot: [e.x, e.y, e.z] });
}

/** Materiales compartidos del conjunto. */
export interface Mats {
  wood: ThreeNs.MeshLambertMaterial;
  paint: ThreeNs.MeshLambertMaterial;
  barrel: ThreeNs.MeshLambertMaterial;
  parrot: ThreeNs.MeshLambertMaterial;
  glow: ThreeNs.MeshBasicMaterial;
  gold: ThreeNs.MeshBasicMaterial;
  bore: ThreeNs.MeshBasicMaterial;
}

/**
 * Crea los materiales (con la madera de tablones si hay lienzo).
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @returns materiales del conjunto.
 */
export function buildMats(THREE: Three, own: Own): Mats {
  const plank = hasCanvas() ? own(toTex(THREE, plankCanvas(), { repeat: true, crisp: true })) : null;
  return {
    wood: own(new THREE.MeshLambertMaterial({ map: plank, vertexColors: true })),
    paint: own(new THREE.MeshLambertMaterial({ vertexColors: true })),
    barrel: own(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x161628 })),
    parrot: own(new THREE.MeshLambertMaterial({ vertexColors: true })),
    glow: own(new THREE.MeshBasicMaterial({ color: 0xffd978 })),
    gold: own(new THREE.MeshBasicMaterial({ color: 0xffd23e })),
    bore: own(new THREE.MeshBasicMaterial({ color: 0x050308 })),
  };
}

/** Sprite de halo aditivo (brillo del farol, fogonazo, cofre abierto). */
export function haloSprite(THREE: Three, own: Own, color: number, size: number): ThreeNs.Sprite {
  const map = hasCanvas() ? own(toTex(THREE, haloCanvas())) : null;
  const mat = own(new THREE.SpriteMaterial({ map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  const s = new THREE.Sprite(mat);
  s.scale.set(size, size, 1);
  return s;
}

/** Plataforma: caballete sobre la galería del faro, cubierta de tablones, barandilla de cabo y pertrechos. */
export interface Platform {
  group: ThreeNs.Group;
  lantern: ThreeNs.Sprite;
  ramrod: ThreeNs.Mesh;
}

/**
 * Monta la plataforma de artillería (origen = superficie de la cubierta).
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param mats materiales.
 * @returns grupo, halo del farol y escobillón apoyado.
 */
export function buildPlatform(THREE: Three, own: Own, mats: Mats): Platform {
  const group = new THREE.Group();
  const w = createBuilder(THREE);
  const p = createBuilder(THREE);
  // Cubierta y brazolas.
  w.box(DECK_HW * 2, 0.07, DECK_HD * 2, 0, -0.035, 0, 0xffffff, { uv: [3, 2] });
  for (const z of [-DECK_HD, DECK_HD]) w.box(DECK_HW * 2 + 0.04, 0.05, 0.05, 0, -0.03, z, WOOD_DARK, { uv: [4, 0.2] });
  for (const x of [-DECK_HW, DECK_HW]) w.box(0.05, 0.05, DECK_HD * 2, x, -0.03, 0, WOOD_DARK, { uv: [0.2, 3] });
  // Caballete: cuatro patas a la galería del faro, cruces de San Andrés y vigas bajo la cubierta.
  const feet = [[-0.21, -0.42, -0.2], [0.21, -0.42, -0.2], [0.21, -0.42, 0.2], [-0.21, -0.42, 0.2]] as const;
  const heads = [[-0.5, -0.07, -0.34], [0.5, -0.07, -0.34], [0.5, -0.07, 0.34], [-0.5, -0.07, 0.34]] as const;
  for (let i = 0; i < 4; i += 1) strut(THREE, w, feet[i], heads[i], 0.05, WOOD_DARK);
  for (let i = 0; i < 4; i += 1) {
    const j = (i + 1) % 4;
    strut(THREE, w, feet[i], heads[j], 0.028, WOOD);
    strut(THREE, w, feet[j], heads[i], 0.028, WOOD);
  }
  for (const z of [-0.34, 0.34]) w.box(1.1, 0.06, 0.06, 0, -0.1, z, WOOD_DARK, { uv: [3, 0.2] });
  w.box(0.06, 0.06, 0.74, 0, -0.1, 0, WOOD_DARK);
  // Barandilla de cabo por detrás y a los lados (el frente queda abierto a la cámara).
  const posts: [number, number][] = [[-0.64, 0.42], [-0.64, 0], [-0.64, -0.42], [-0.2, -0.42], [0.22, -0.42], [0.64, -0.42], [0.64, 0], [0.64, 0.42]];
  for (const [x, z] of posts) {
    w.box(0.04, 0.22, 0.04, x, 0.11, z, WOOD_DARK);
    p.sphere(0.026, x, 0.23, z, GOLD, undefined, 6);
  }
  for (let i = 0; i + 1 < posts.length; i += 1) {
    const [ax, az] = posts[i];
    const [bx, bz] = posts[i + 1];
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    for (const y of [0.19, 0.1]) {
      strut(THREE, p, [ax, y, az], [mx, y - 0.035, mz], 0.009, ROPE, true);
      strut(THREE, p, [mx, y - 0.035, mz], [bx, y, bz], 0.009, ROPE, true);
    }
  }
  // Bitas de hierro en el canto delantero y rollo de cabo.
  for (const x of [-0.05, 0.36]) {
    p.cyl(0.035, 0.04, 0.08, x, 0.04, 0.41, IRON, 8);
    p.cyl(0.05, 0.05, 0.015, x, 0.085, 0.41, IRON_HI, 8);
  }
  for (let k = 0; k < 3; k += 1) p.geo(new THREE.TorusGeometry(0.075 - k * 0.012, 0.012, 4, 14), -0.18, 0.012 + k * 0.022, -0.3, ROPE, { rot: [Math.PI / 2, 0, 0] });
  // Barril de pólvora «XXX» (duelas abombadas, aros y tres aspas pintadas).
  const kegProfile = [[0.001, 0], [0.085, 0], [0.1, 0.06], [0.106, 0.12], [0.1, 0.18], [0.085, 0.24], [0.001, 0.24]].map(([r, y]) => new THREE.Vector2(r, y));
  w.geo(new THREE.LatheGeometry(kegProfile, 12), KEG.x, 0, KEG.z, 0xb07a48, { uv: [2, 1] });
  for (const y of [0.04, 0.2]) p.geo(new THREE.TorusGeometry(0.098, 0.008, 4, 14), KEG.x, y, KEG.z, IRON, { rot: [Math.PI / 2, 0, 0] });
  for (let k = -1; k <= 1; k += 1) {
    for (const r of [0.7, -0.7]) p.box(0.012, 0.07, 0.006, KEG.x + k * 0.045, 0.12, KEG.z + 0.104, CREAM, { rot: [0, 0, r] });
  }
  // Pirámide de balas en su marco.
  w.box(0.2, 0.025, 0.2, 0.18, 0.012, 0.3, WOOD_DARK);
  for (const [x, z] of [[-0.045, -0.045], [0.045, -0.045], [-0.045, 0.045], [0.045, 0.045]]) p.sphere(0.044, 0.18 + x, 0.068, 0.3 + z, IRON, undefined, 8);
  p.sphere(0.044, 0.18, 0.13, 0.3, IRON, undefined, 8);
  // Farol de poste en la esquina delantera derecha.
  w.box(0.04, 0.46, 0.04, 0.6, 0.23, 0.28, WOOD_DARK);
  w.box(0.14, 0.03, 0.03, 0.55, 0.45, 0.28, WOOD_DARK);
  p.box(0.09, 0.012, 0.09, 0.5, 0.43, 0.28, IRON);
  p.cyl(0.0, 0.06, 0.05, 0.5, 0.33, 0.28, IRON, 4);
  for (const [x, z] of [[-0.035, -0.035], [0.035, -0.035], [-0.035, 0.035], [0.035, 0.035]]) p.box(0.01, 0.1, 0.01, 0.5 + x, 0.37, 0.28 + z, IRON);
  p.box(0.08, 0.012, 0.08, 0.5, 0.31, 0.28, IRON);
  group.add(new THREE.Mesh(own(w.build()), mats.wood), new THREE.Mesh(own(p.build()), mats.paint));
  const flame = new THREE.Mesh(own(new THREE.BoxGeometry(0.05, 0.07, 0.05)), mats.glow);
  flame.position.set(0.5, 0.37, 0.28);
  const lantern = haloSprite(THREE, own, 0xffb84a, 0.42);
  lantern.position.copy(flame.position);
  // Escobillón apoyado en la barandilla trasera.
  const ramrod = new THREE.Mesh(rammerGeometry(THREE, own), mats.wood);
  ramrod.position.set(0.36, 0.02, -0.4);
  ramrod.rotation.set(0, 0.1, 2.0);
  group.add(flame, lantern, ramrod);
  return { group, lantern, ramrod };
}

/** Escobillón: asta con lanada de borrego en la punta (eje +X, la lanada en el origen). */
function rammerGeometry(THREE: Three, own: Own): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  b.cyl(0.011, 0.011, 0.66, 0.36, 0, 0, WOOD_LIGHT, 6, { rot: [0, 0, Math.PI / 2] });
  b.cyl(0.042, 0.042, 0.08, 0.02, 0, 0, 0xd8c8a0, 8, { rot: [0, 0, Math.PI / 2] });
  b.cyl(0.02, 0.02, 0.02, 0.07, 0, 0, IRON, 6, { rot: [0, 0, Math.PI / 2] });
  return own(b.build());
}

/** Perfil del ánima (radio, avance) de la culata a la boca; `cut` lo corta en la faja del primer refuerzo. */
function barrelProfile(THREE: Three, cut: boolean): ThreeNs.Vector2[] {
  const back = [[0.001, -0.34], [0.03, -0.335], [0.036, -0.32], [0.03, -0.305], [0.018, -0.295], [0.018, -0.285], [0.1, -0.28], [0.113, -0.265], [0.113, -0.245], [0.104, -0.235], [0.1, 0.04], [0.107, 0.05], [0.107, 0.07], [0.095, 0.08]];
  const tail = cut ? [[0.093, 0.12], [0.06, 0.12]] : [[0.088, 0.38], [0.1, 0.42], [0.105, 0.47], [0.1, MUZZLE], [0.064, MUZZLE], [0.06, 0.46]];
  return [...back, ...tail].map(([r, y]) => new THREE.Vector2(r, y));
}

/** Cañón completo en su cureña. */
export interface Gun {
  group: ThreeNs.Group;
  wheels: ThreeNs.Mesh[];
  wheelR: number[];
  pivot: ThreeNs.Group;
  barrel: ThreeNs.Group;
  burst: ThreeNs.Group;
  hinges: ThreeNs.Group[];
  tips: ThreeNs.Group[];
  muzzle: ThreeNs.Object3D;
  touch: ThreeNs.Object3D;
  rammer: ThreeNs.Mesh;
}

/**
 * Monta el cañón (mira a +X; origen en la cubierta bajo el centro de la cureña).
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param mats materiales.
 * @returns piezas animables del cañón.
 */
export function buildGun(THREE: Three, own: Own, mats: Mats): Gun {
  const group = new THREE.Group();
  // Cureña: gualderas escalonadas, lecho, teleras, ejes, cuña de puntería y argollas.
  const w = createBuilder(THREE);
  const m = createBuilder(THREE);
  for (const z of [-0.1, 0.1]) {
    w.box(0.46, 0.1, 0.035, 0, 0.13, z, WOOD, { uv: [2, 0.5] });
    w.box(0.3, 0.06, 0.035, -0.08, 0.21, z, WOOD, { uv: [1.5, 0.3] });
    w.box(0.15, 0.05, 0.035, -0.155, 0.265, z, WOOD, { uv: [1, 0.3] });
    m.box(0.07, 0.014, 0.045, TRUNNION.x, 0.247, z, IRON_HI);
    m.geo(new THREE.TorusGeometry(0.018, 0.005, 4, 8), -0.12, 0.13, z * 1.2, IRON_HI);
    m.geo(new THREE.TorusGeometry(0.018, 0.005, 4, 8), 0.16, 0.13, z * 1.2, IRON_HI);
  }
  w.box(0.42, 0.03, 0.17, 0, 0.09, 0, WOOD_DARK, { uv: [2, 1] });
  w.box(0.04, 0.12, 0.2, 0.2, 0.13, 0, WOOD_DARK);
  w.box(0.12, 0.05, 0.12, -0.17, 0.16, 0, WOOD_LIGHT, { rot: [0, 0, 0.2] });
  for (const x of [-0.17, 0.17]) m.box(0.04, 0.035, 0.36, x, 0.07, 0, IRON);
  group.add(new THREE.Mesh(own(w.build()), mats.wood), new THREE.Mesh(own(m.build()), mats.paint));
  // Ruedas macizas con llanta, cubo y cruz pintada (así se ve girar).
  const wheels: ThreeNs.Mesh[] = [];
  const wheelR: number[] = [];
  for (const [x, r] of [[0.17, 0.075], [-0.17, 0.065]]) {
    const b = createBuilder(THREE);
    b.cyl(r, r, 0.035, 0, 0, 0, WOOD_LIGHT, 12, { rot: [Math.PI / 2, 0, 0] });
    b.geo(new THREE.TorusGeometry(r, 0.008, 4, 14), 0, 0, 0, IRON);
    b.cyl(0.018, 0.018, 0.05, 0, 0, 0, IRON, 6, { rot: [Math.PI / 2, 0, 0] });
    b.box(r * 1.8, 0.012, 0.038, 0, 0, 0, WOOD_DARK);
    b.box(0.012, r * 1.8, 0.038, 0, 0, 0, WOOD_DARK);
    const geo = own(b.build());
    for (const z of [-0.15, 0.15]) {
      const wheel = new THREE.Mesh(geo, mats.paint);
      wheel.position.set(x, r, z);
      wheels.push(wheel);
      wheelR.push(r);
      group.add(wheel);
    }
  }
  // Ánima de hierro sobre los muñones, con fajas de latón, fogón, calavera en relieve y boca negra.
  const pivot = new THREE.Group();
  pivot.position.set(TRUNNION.x, TRUNNION.y, 0);
  const barrel = new THREE.Group();
  const bb = createBuilder(THREE);
  bb.geo(new THREE.LatheGeometry(barrelProfile(THREE, false), 14), 0, 0, 0, IRON, { rot: [0, 0, -Math.PI / 2] });
  for (const [x, r] of [[-0.255, 0.116], [0.06, 0.109], [0.4, 0.1]]) bb.geo(new THREE.TorusGeometry(r, 0.008, 4, 16), x, 0, 0, GOLD, { rot: [0, Math.PI / 2, 0] });
  bb.cyl(0.026, 0.026, 0.3, 0, 0, 0, IRON_HI, 8, { rot: [Math.PI / 2, 0, 0] });
  bb.cyl(0.014, 0.018, 0.02, -0.2, 0.108, 0, GOLD, 6);
  bb.sphere(0.03, -0.06, 0.098, 0, CREAM, { scale: [1, 0.6, 1] }, 6);
  bb.box(0.01, 0.006, 0.012, -0.065, 0.118, 0.012, IRON);
  bb.box(0.01, 0.006, 0.012, -0.065, 0.118, -0.012, IRON);
  bb.cyl(0.007, 0.007, 0.1, -0.015, 0.098, 0, CREAM, 4, { rot: [0.9, 0, Math.PI / 2] });
  bb.cyl(0.007, 0.007, 0.1, -0.015, 0.098, 0, CREAM, 4, { rot: [-0.9, 0, Math.PI / 2] });
  barrel.add(new THREE.Mesh(own(bb.build()), mats.barrel));
  const bore = new THREE.Mesh(own(new THREE.CircleGeometry(0.06, 12)), mats.bore);
  bore.position.x = 0.462;
  bore.rotation.y = Math.PI / 2;
  barrel.add(bore);
  // Ánima reventada: la culata y ocho duelas que se abren como una piel de plátano.
  const burst = new THREE.Group();
  const cb = createBuilder(THREE);
  cb.geo(new THREE.LatheGeometry(barrelProfile(THREE, true), 14), 0, 0, 0, IRON, { rot: [0, 0, -Math.PI / 2] });
  cb.cyl(0.026, 0.026, 0.3, 0, 0, 0, IRON_HI, 8, { rot: [Math.PI / 2, 0, 0] });
  burst.add(new THREE.Mesh(own(cb.build()), mats.barrel));
  const pa = createBuilder(THREE);
  pa.box(0.2, 0.018, 0.07, 0.1, 0, 0, IRON);
  pa.box(0.2, 0.004, 0.05, 0.1, -0.011, 0, 0xff6a2a);
  const pb = createBuilder(THREE);
  pb.box(0.16, 0.016, 0.062, 0.08, 0, 0, IRON);
  pb.box(0.03, 0.026, 0.066, 0.15, 0.004, 0, GOLD);
  const petalA = own(pa.build());
  const petalB = own(pb.build());
  const hinges: ThreeNs.Group[] = [];
  const tips: ThreeNs.Group[] = [];
  for (let i = 0; i < 8; i += 1) {
    const around = new THREE.Group();
    around.position.x = 0.12;
    around.rotation.x = (i / 8) * Math.PI * 2;
    const hinge = new THREE.Group();
    hinge.position.y = 0.09;
    const tip = new THREE.Group();
    tip.position.x = 0.2;
    tip.add(new THREE.Mesh(petalB, mats.barrel));
    hinge.add(new THREE.Mesh(petalA, mats.barrel), tip);
    around.add(hinge);
    burst.add(around);
    hinges.push(hinge);
    tips.push(tip);
  }
  burst.visible = false;
  const muzzle = new THREE.Object3D();
  muzzle.position.x = MUZZLE + 0.02;
  const touch = new THREE.Object3D();
  touch.position.set(-0.2, 0.12, 0);
  const rammer = new THREE.Mesh(rammerGeometry(THREE, own), mats.wood);
  rammer.visible = false;
  pivot.add(barrel, burst, muzzle, touch, rammer);
  group.add(pivot);
  return { group, wheels, wheelR, pivot, barrel, burst, hinges, tips, muzzle, touch, rammer };
}

/** Cofre del tesoro con tapa abatible y oro dentro. */
export interface Chest {
  group: ThreeNs.Group;
  lid: ThreeNs.Group;
  shine: ThreeNs.Sprite;
}

/**
 * Monta el cofre (origen en el centro de la base).
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param mats materiales.
 * @returns grupo, bisagra de la tapa y brillo del oro.
 */
export function buildChest(THREE: Three, own: Own, mats: Mats): Chest {
  const group = new THREE.Group();
  const w = createBuilder(THREE);
  const m = createBuilder(THREE);
  w.box(0.22, 0.12, 0.15, 0, 0.06, 0, 0xa06a3a, { uv: [1, 0.6] });
  for (const x of [-0.075, 0.075]) m.box(0.022, 0.124, 0.154, x, 0.06, 0, GOLD);
  for (const [x, z] of [[-0.11, -0.075], [0.11, -0.075], [-0.11, 0.075], [0.11, 0.075]]) m.box(0.026, 0.026, 0.026, x, 0.013, z, GOLD);
  m.box(0.05, 0.05, 0.01, 0, 0.1, 0.078, GOLD);
  m.box(0.01, 0.022, 0.012, 0, 0.096, 0.08, 0x15131f);
  m.sphere(0.02, -0.035, 0.12, 0.0, GOLD, { scale: [1, 0.45, 1] }, 6);
  m.sphere(0.022, 0.03, 0.122, 0.02, 0xffe27a, { scale: [1, 0.45, 1] }, 6);
  m.sphere(0.018, 0.0, 0.124, -0.03, GOLD, { scale: [1, 0.45, 1] }, 6);
  m.sphere(0.014, 0.06, 0.118, -0.035, 0xff5a8a, undefined, 5);
  group.add(new THREE.Mesh(own(w.build()), mats.wood), new THREE.Mesh(own(m.build()), mats.paint));
  const lid = new THREE.Group();
  lid.position.set(0, 0.12, -0.075);
  const lw = createBuilder(THREE);
  lw.geo(new THREE.CylinderGeometry(0.075, 0.075, 0.22, 10, 1, false, 0, Math.PI), 0, 0, 0.075, 0xa06a3a, { rot: [0, 0, Math.PI / 2], uv: [1, 0.6] });
  for (const x of [-0.075, 0.075]) lw.geo(new THREE.CylinderGeometry(0.079, 0.079, 0.024, 10, 1, false, 0, Math.PI), x, 0, 0.075, GOLD, { rot: [0, 0, Math.PI / 2] });
  lw.sphere(0.02, 0, 0.074, 0.075, CREAM, undefined, 6);
  lw.box(0.03, 0.008, 0.008, 0, 0.06, 0.09, CREAM, { rot: [0, 0, 0.7] });
  lw.box(0.03, 0.008, 0.008, 0, 0.06, 0.09, CREAM, { rot: [0, 0, -0.7] });
  lid.add(new THREE.Mesh(own(lw.build()), mats.wood));
  const shine = haloSprite(THREE, own, 0xffd23e, 0.5);
  shine.position.y = 0.16;
  shine.visible = false;
  group.add(lid, shine);
  return { group, lid, shine };
}

/** Pescante con pluma, polea, gancho y eslingas, el loro en la cofa y la bandera en su driza. */
export interface Derrick {
  group: ThreeNs.Group;
  boom: ThreeNs.Group;
  rope: ThreeNs.Mesh;
  hook: ThreeNs.Group;
  slings: ThreeNs.Group;
  flag: ThreeNs.Group;
  flagCloth: ThreeNs.Mesh;
  parrot: Parrot;
}

/**
 * Monta el pescante en la esquina trasera izquierda (origen = pie del mástil).
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param mats materiales.
 * @returns piezas animables.
 */
export function buildDerrick(THREE: Three, own: Own, mats: Mats): Derrick {
  const group = new THREE.Group();
  group.position.set(MAST.x, 0, MAST.z);
  const w = createBuilder(THREE);
  const m = createBuilder(THREE);
  w.cyl(0.032, 0.04, MAST.top, 0, MAST.top / 2, 0, WOOD_DARK, 8, { uv: [1, 4] });
  for (const [x, z] of [[0.14, 0], [-0.1, 0.1], [0, -0.12]]) strut(THREE, w, [x, 0, z], [0, 0.32, 0], 0.024, WOOD);
  w.cyl(0.08, 0.08, 0.025, 0, MAST.top + 0.012, 0, WOOD, 10);
  m.cyl(0.05, 0.05, 0.05, 0, MAST.pivot, 0, IRON, 8);
  m.box(0.04, 0.012, 0.012, 0.04, 0.42, 0, IRON_HI);
  m.box(0.012, 0.012, 0.04, 0.04, 0.42, 0, IRON_HI);
  m.cyl(0.024, 0.024, 0.06, 0.05, 0.3, 0, IRON, 8, { rot: [Math.PI / 2, 0, 0] });
  for (let k = 0; k < 4; k += 1) m.geo(new THREE.TorusGeometry(0.03, 0.008, 4, 10), 0.05, 0.3, -0.02 + k * 0.014, ROPE);
  group.add(new THREE.Mesh(own(w.build()), mats.wood), new THREE.Mesh(own(m.build()), mats.paint));
  // Pluma: mira a +X levemente alzada; el gancho cuelga de su punta.
  const boom = new THREE.Group();
  boom.position.y = MAST.pivot;
  const bw = createBuilder(THREE);
  const tipX = Math.cos(BOOM.tilt) * BOOM.len;
  const tipY = Math.sin(BOOM.tilt) * BOOM.len;
  strut(THREE, bw, [0.02, 0, 0], [tipX, tipY, 0], 0.03, WOOD);
  strut(THREE, bw, [0, MAST.top - MAST.pivot - 0.02, 0], [tipX, tipY + 0.02, 0], 0.006, ROPE, true);
  bw.box(0.07, 0.06, 0.04, tipX, tipY - 0.03, 0, WOOD_DARK);
  bw.cyl(0.026, 0.026, 0.045, tipX, tipY - 0.03, 0, IRON_HI, 8, { rot: [Math.PI / 2, 0, 0] });
  boom.add(new THREE.Mesh(own(bw.build()), mats.wood));
  group.add(boom);
  const rope = new THREE.Mesh(own(new THREE.CylinderGeometry(0.007, 0.007, 1, 5).translate(0, -0.5, 0)), own(new THREE.MeshLambertMaterial({ color: ROPE })));
  const hb = createBuilder(THREE);
  hb.geo(new THREE.TorusGeometry(0.028, 0.008, 4, 10, Math.PI * 1.4), 0, -0.04, 0, IRON_HI, { rot: [0, 0, Math.PI * 0.8] });
  hb.cyl(0.012, 0.012, 0.03, 0, 0, 0, IRON, 6);
  const hook = new THREE.Group();
  hook.add(new THREE.Mesh(own(hb.build()), mats.paint));
  const sb = createBuilder(THREE);
  for (const [x, z] of [[-0.1, -0.065], [0.1, -0.065], [-0.1, 0.065], [0.1, 0.065]]) strut(THREE, sb, [0, 0.2, 0], [x, 0.12, z], 0.005, ROPE, true);
  const slings = new THREE.Group();
  slings.add(new THREE.Mesh(own(sb.build()), mats.paint));
  // Bandera pirata en su driza (sube en el éxito) y el loro en la cofa.
  const flag = new THREE.Group();
  flag.position.set(0, 0.36, 0.036);
  const flagMap = hasCanvas() ? own(toTex(THREE, flagCanvas(), { nearest: true })) : null;
  const flagCloth = new THREE.Mesh(own(new THREE.PlaneGeometry(0.34, 0.22).translate(0.17, -0.11, 0)), own(new THREE.MeshLambertMaterial({ map: flagMap, color: flagMap ? 0xffffff : 0x0b0b14, side: THREE.DoubleSide, emissive: 0x15131f })));
  flag.add(flagCloth);
  const parrot = buildParrot(THREE, mats.parrot);
  parrot.group.position.set(0, MAST.top + 0.1, 0);
  parrot.group.scale.setScalar(1.1);
  group.add(flag, parrot.group);
  return { group, boom, rope, hook, slings, flag, flagCloth, parrot };
}

/** Botafuego: asta con horquilla y mecha lenta encendida (origen en el pie; se tumba hacia +Z para prender). */
export function buildLinstock(THREE: Three, own: Own, mats: Mats): { group: ThreeNs.Group; ember: ThreeNs.Sprite } {
  const group = new THREE.Group();
  group.position.set(LINSTOCK.x, 0, LINSTOCK.z);
  const b = createBuilder(THREE);
  b.cyl(0.012, 0.014, LINSTOCK.len, 0, LINSTOCK.len / 2, 0, WOOD_LIGHT, 6);
  b.box(0.06, 0.012, 0.012, 0, LINSTOCK.len - 0.02, 0, IRON);
  b.box(0.01, 0.05, 0.01, -0.028, LINSTOCK.len + 0.005, 0, IRON);
  b.box(0.01, 0.05, 0.01, 0.028, LINSTOCK.len + 0.005, 0, IRON);
  b.cyl(0.04, 0.04, 0.012, 0, 0.006, 0, IRON, 8);
  group.add(new THREE.Mesh(own(b.build()), mats.paint));
  const coal = new THREE.Mesh(own(new THREE.BoxGeometry(0.03, 0.03, 0.03)), mats.glow);
  coal.position.y = LINSTOCK.len + 0.03;
  const ember = haloSprite(THREE, own, 0xff7a2a, 0.22);
  ember.position.y = LINSTOCK.len + 0.03;
  group.add(coal, ember);
  return { group, ember };
}

/** Pollo de goma con una polea en medio (el clásico de la isla). */
export function buildChicken(THREE: Three, own: Own, mats: Mats): ThreeNs.Group {
  const b = createBuilder(THREE);
  b.sphere(0.06, 0, 0, 0, 0xf7d23e, { scale: [1.7, 0.75, 0.75] }, 8);
  b.cyl(0.018, 0.022, 0.1, 0.12, 0.04, 0, 0xf7d23e, 6, { rot: [0, 0, -0.9] });
  b.sphere(0.03, 0.16, 0.08, 0, 0xf7d23e, undefined, 6);
  b.box(0.04, 0.03, 0.01, 0.16, 0.115, 0, 0xe04a3c);
  b.cyl(0, 0.014, 0.04, 0.2, 0.075, 0, 0xff9a3c, 5, { rot: [0, 0, -Math.PI / 2] });
  b.sphere(0.006, 0.17, 0.09, 0.024, 0x15131f, undefined, 4);
  for (const z of [-0.025, 0.025]) b.cyl(0.006, 0.006, 0.08, -0.04, -0.07, z, 0xff9a3c, 4, { rot: [0, 0, 0.3] });
  b.cyl(0.045, 0.045, 0.02, 0, 0, 0, 0x9aa4b8, 12, { rot: [Math.PI / 2, 0, 0] });
  b.geo(new THREE.TorusGeometry(0.045, 0.008, 4, 12), 0, 0, 0, 0x5a5a6a);
  b.cyl(0.01, 0.01, 0.16, 0, 0, 0, 0x5a5a6a, 4, { rot: [Math.PI / 2, 0, 0] });
  const g = new THREE.Group();
  g.add(new THREE.Mesh(own(b.build()), mats.paint));
  return g;
}

/** Sombrero de tres picos con ribete dorado y calavera. */
export function buildHat(THREE: Three, own: Own, mats: Mats): ThreeNs.Group {
  const b = createBuilder(THREE);
  b.cyl(0.06, 0.07, 0.07, 0, 0.035, 0, 0x15131f, 10);
  for (let k = 0; k < 3; k += 1) {
    const a = (k / 3) * Math.PI * 2;
    b.box(0.13, 0.05, 0.012, Math.cos(a) * 0.07, 0.03, Math.sin(a) * 0.07, 0x1d1a2a, { rot: [-0.5, -a + Math.PI / 2, 0] });
    b.box(0.13, 0.008, 0.014, Math.cos(a) * 0.075, 0.058, Math.sin(a) * 0.075, GOLD, { rot: [-0.5, -a + Math.PI / 2, 0] });
  }
  b.sphere(0.014, 0.0, 0.05, 0.065, CREAM, undefined, 5);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(own(b.build()), mats.paint));
  return g;
}

/**
 * Frase con contorno de la aventura como sprite siempre encima; el lienzo se dibuja al mostrarla (fuente ya cargada).
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @returns sprite (sin textura hasta `paintLine`).
 */
export function buildLine(THREE: Three, own: Own): ThreeNs.Sprite {
  const mat = own(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false }));
  const s = new THREE.Sprite(mat);
  s.renderOrder = 12;
  s.position.y = LINE_Y;
  s.scale.set(1.2, 0.2, 1);
  s.visible = false;
  return s;
}

/**
 * Pinta una frase en el sprite (cachea la textura por clave).
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param sprite sprite de `buildLine`.
 * @param key frase.
 * @param cache texturas ya hechas.
 */
export function paintLine(THREE: Three, own: Own, sprite: ThreeNs.Sprite, key: LineKey, cache: Map<LineKey, ThreeNs.Texture>): void {
  if (!hasCanvas()) return;
  let tex = cache.get(key);
  if (!tex) {
    tex = own(toTex(THREE, dialogueCanvas(LINES[key][0], LINES[key][1]), { nearest: true }));
    cache.set(key, tex);
  }
  const mat = sprite.material;
  if (mat.map !== tex) {
    mat.map = tex;
    mat.needsUpdate = true;
  }
  const img = tex.image as { width: number; height: number };
  const h = 0.24;
  sprite.scale.set((h * img.width) / img.height, h, 1);
}
