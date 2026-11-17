/**
 * Piezas del Ship it de la piel Bitácora: el «despacho» del campamento no es un cohete sino un farol volador de papel
 * que lleva enrollada la nueva entrada de la bitácora. Sobre la atalaya se monta una cofa de lanzamiento en zancos
 * (tablazón redonda, barandilla de cuerda con farolillos de feria y escala de cuerda); en ella, un brasero con campana
 * y chimenea que infla el farol en su horquilla, un cabrestante con la amarra, un atril con la bitácora abierta, la
 * pluma y el tintero, un caballete con el mapa de rumores (chinchetas e hilo rojo) y una brújula de latón en su
 * taburete. Todo es geometría con color por vértice, sin lienzos: funciona sin DOM.
 */
import type * as ThreeNs from 'three';
import { geoBuilder, type GeoBuilder, type V3 } from './world-geo.ts';

type Three = typeof ThreeNs;
/** Registra un recurso para liberarlo en `dispose`. */
export type Own = <T extends { dispose(): void }>(o: T) => T;

/** Cara superior del tablado de la atalaya respecto al ancla que da la escena. */
export const GALLERY_Y = -0.07;
/** Cara superior de la cofa de lanzamiento (libra el farol y el mástil de la atalaya). */
export const NEST_Y = 0.8;
export const NEST_R = 0.58;
export const NEST_Z = 0.06;
/** Altura de la boca del farol cuando descansa en la horquilla. */
export const CRADLE_Y = NEST_Y + 0.36;
export const ENVELOPE_H = 0.68;
/** Giro que orienta atril, mapa y brújula hacia la cámara del Mundo. */
export const FACE = 0.32;

export const WINDLASS: V3 = [0.33, NEST_Y, NEST_Z - 0.27];
export const LECTERN: V3 = [-0.33, NEST_Y, NEST_Z + 0.19];
export const EASEL: V3 = [-0.31, NEST_Y, NEST_Z - 0.25];
export const COMPASS: V3 = [0.31, NEST_Y, NEST_Z + 0.24];

const POST = 0x8a6038;
const PLANK_A = 0x9a6a40;
const PLANK_B = 0x8a5c36;
const JOIST = 0x5c3d26;
const ROPE = 0xc9a46a;
const IRON = 0x3a3a48;
const BRASS = 0xc8a040;
const BAMBOO = 0xc89a5a;
const PAPER = 0xf6e2b0;
const PAPER_TOP = 0xe8c890;
const BAND = 0xd8642a;
const GOLD = 0xfaca4b;
const TEAL = 0x65d2d2;
const THREAD = 0xd4352a;
const PARCH = 0xe8d0a0;
const PARCH_EDGE = 0xa8845a;
const COVER = 0x6a2a1c;
const SEAL = 0xb02a20;
const STAR = 0xf6eed8;
const INK = 0x2a1c14;

/** Perfil del farol (radio, altura) desde la boca hasta la coronilla. */
const PROFILE: readonly (readonly [number, number])[] = [
  [0.17, 0], [0.2, 0.06], [0.245, 0.16], [0.27, 0.28], [0.272, 0.38], [0.258, 0.48], [0.225, 0.56], [0.17, 0.62], [0.09, 0.665], [0, 0.68],
];
const RIBS = 8;
/** Chinchetas del mapa de rumores en el plano del tablero (x, y). */
const PINS: readonly (readonly [number, number])[] = [[-0.11, 0.05], [-0.045, -0.045], [0.02, 0.055], [0.075, -0.035], [0.12, 0.06]];
/** Hilos rojos: pares de chinchetas que unen los rumores (cadena y un ramal). */
const THREADS: readonly (readonly [number, number])[] = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 2]];
const FESTOON = 12;
export const FESTOON_COLORS = [GOLD, 0xff9d36, TEAL] as const;

/** Punto a fracción `k` entre `a` y `b`. */
function mix(a: V3, b: V3, k: number): V3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/**
 * Estrella-brújula plana (cuatro puntas largas y cuatro cortas) en el plano XY, centrada en el origen.
 *
 * @param THREE módulo three.
 * @param r radio de las puntas largas.
 * @returns geometría de la estrella (la registra quien la llama).
 */
export function starShape(THREE: Three, r: number): ThreeNs.ShapeGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2 + Math.PI / 2;
    const rr = i % 4 === 0 ? r : i % 2 === 0 ? r * 0.42 : r * 0.2;
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

/**
 * Cilindro unitario de 0 a 1 en Y: se estira entre dos puntos para cuerdas e hilos.
 *
 * @param THREE módulo three.
 * @param r radio.
 * @returns geometría (la registra quien la llama).
 */
export function strandGeometry(THREE: Three, r: number): ThreeNs.CylinderGeometry {
  const g = new THREE.CylinderGeometry(r, r, 1, 5, 1, true);
  g.translate(0, 0.5, 0);
  return g;
}

/** Cofa: zancos con tirantes en aspa, tablazón redonda, barandilla de cuerda y escala desde la atalaya. */
function nestGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 211);
  const top = NEST_Y;
  const legs: [V3, V3][] = [
    [[-0.3, GALLERY_Y, 0.3], [-0.42, top - 0.07, NEST_Z + 0.36]],
    [[0.3, GALLERY_Y, 0.3], [0.42, top - 0.07, NEST_Z + 0.36]],
    [[0.13, GALLERY_Y, -0.34], [0.24, top - 0.07, NEST_Z - 0.44]],
    [[-0.13, GALLERY_Y, -0.34], [-0.24, top - 0.07, NEST_Z - 0.44]],
  ];
  for (const [a, c] of legs) {
    b.beam(a, c, 0.05, 0.05, POST);
    for (const k of [0.32, 0.92]) {
      const at = mix(a, c, k);
      b.cyl(0.036, 0.036, 0.05, at[0], at[1], at[2], ROPE, 7);
    }
  }
  for (let i = 0; i < legs.length; i += 1) {
    const [a1, c1] = legs[i];
    const [a2, c2] = legs[(i + 1) % legs.length];
    b.beam(mix(a1, c1, 0.3), mix(a2, c2, 0.9), 0.026, 0.026, 0xa07044);
    b.beam(mix(a2, c2, 0.3), mix(a1, c1, 0.9), 0.026, 0.026, 0xa07044);
  }
  b.box(0.06, 0.06, NEST_R * 1.9, -0.2, top - 0.08, NEST_Z, JOIST);
  b.box(0.06, 0.06, NEST_R * 1.9, 0.2, top - 0.08, NEST_Z, JOIST);
  b.box(NEST_R * 1.9, 0.05, 0.06, 0, top - 0.12, NEST_Z, JOIST);
  for (let j = -4; j <= 4; j += 1) {
    const x = j * 0.13;
    const half = Math.sqrt(Math.max(0, NEST_R * NEST_R - x * x)) * 0.985;
    b.box(0.124, 0.05, half * 2, x, top - 0.025, NEST_Z, j % 2 === 0 ? PLANK_A : PLANK_B);
    for (const sz of [-1, 1]) b.ball(0.008, x, top + 0.001, NEST_Z + sz * (half - 0.04), 0x2a2228, 1, 0);
  }
  const rim = new THREE.TorusGeometry(NEST_R, 0.024, 6, 44);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, top + 0.004, NEST_Z);
  b.custom(rim, ROPE);
  for (let i = 0; i < FESTOON; i += 1) {
    const a = (i / FESTOON) * Math.PI * 2;
    b.box(0.03, 0.2, 0.03, Math.sin(a) * (NEST_R - 0.02), top + 0.1, NEST_Z + Math.cos(a) * (NEST_R - 0.02), POST, a);
    b.ball(0.02, Math.sin(a) * (NEST_R - 0.02), top + 0.21, NEST_Z + Math.cos(a) * (NEST_R - 0.02), BRASS, 1, 0);
  }
  const rail = new THREE.TorusGeometry(NEST_R - 0.02, 0.011, 5, 48);
  rail.rotateX(Math.PI / 2);
  rail.translate(0, top + 0.18, NEST_Z);
  b.custom(rail, ROPE);
  ladder(b);
  return b.build({ y0: GALLERY_Y, y1: top + 0.1, lo: 0.62 });
}

/** Escala de cuerda de la atalaya a la cofa. */
function ladder(b: GeoBuilder): void {
  const lo: V3 = [0, GALLERY_Y + 0.01, 0.33];
  const hi: V3 = [0, NEST_Y - 0.01, NEST_Z + NEST_R - 0.01];
  for (const sx of [-0.075, 0.075]) b.beam([lo[0] + sx, lo[1], lo[2]], [hi[0] + sx, hi[1], hi[2]], 0.014, 0.014, ROPE);
  for (let i = 1; i < 8; i += 1) {
    const p = mix(lo, hi, i / 8);
    b.box(0.17, 0.018, 0.026, p[0], p[1], p[2], BAMBOO);
  }
}

/**
 * Cofa de lanzamiento con su guirnalda de farolillos de feria.
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param wood material de madera con color por vértice.
 * @returns grupo y farolillos (con su índice de color).
 */
export function buildNest(THREE: Three, own: Own, wood: ThreeNs.Material, bulbMat: ThreeNs.Material): { group: ThreeNs.Group; festoon: ThreeNs.Mesh[] } {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(own(nestGeometry(THREE)), wood));
  const bulb = own(new THREE.SphereGeometry(0.034, 10, 8));
  bulb.scale(1, 1.25, 1);
  const capGeo = own(new THREE.CylinderGeometry(0.02, 0.026, 0.014, 8));
  const capMat = own(new THREE.MeshLambertMaterial({ color: 0x3a2a24 }));
  const festoon: ThreeNs.Mesh[] = [];
  for (let i = 0; i < FESTOON; i += 1) {
    const a = ((i + 0.5) / FESTOON) * Math.PI * 2;
    const r = NEST_R - 0.02;
    const m = new THREE.Mesh(bulb, bulbMat);
    m.position.set(Math.sin(a) * r, NEST_Y + 0.115, NEST_Z + Math.cos(a) * r);
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.y = 0.046;
    m.add(cap);
    group.add(m);
    festoon.push(m);
  }
  return { group, festoon };
}

/** Brasero de hierro con campana y chimenea hacia la boca del farol, y horquilla de cuatro postes. */
function brazierGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 307);
  const y = NEST_Y;
  const z = NEST_Z;
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2;
    b.beam([Math.sin(a) * 0.09, y + 0.13, z + Math.cos(a) * 0.09], [Math.sin(a) * 0.15, y, z + Math.cos(a) * 0.15], 0.022, 0.022, IRON);
  }
  b.cyl(0.125, 0.07, 0.08, 0, y + 0.16, z, IRON, 12);
  const lip = new THREE.TorusGeometry(0.125, 0.012, 5, 20);
  lip.rotateX(Math.PI / 2);
  lip.translate(0, y + 0.2, z);
  b.custom(lip, 0x55556a);
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    b.beam([Math.sin(a) * 0.11, y + 0.2, z + Math.cos(a) * 0.11], [Math.sin(a) * 0.1, y + 0.26, z + Math.cos(a) * 0.1], 0.012, 0.012, IRON);
  }
  b.cyl(0.04, 0.125, 0.07, 0, y + 0.28, z, 0x4a4a5c, 12);
  b.cyl(0.03, 0.03, CRADLE_Y - 0.1 - (y + 0.31), 0, (y + 0.31 + CRADLE_Y - 0.1) / 2, z, 0x55556a, 10);
  b.cyl(0.085, 0.032, 0.05, 0, CRADLE_Y - 0.075, z, 0x4a4a5c, 12);
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const px = Math.sin(a) * 0.175;
    const pz = z + Math.cos(a) * 0.175;
    b.box(0.026, CRADLE_Y - y - 0.01, 0.026, px, (y + CRADLE_Y - 0.01) / 2, pz, POST, a);
    b.box(0.012, 0.05, 0.034, px, CRADLE_Y + 0.01, pz, BAMBOO, a);
  }
  return b.build({ y0: y, y1: y + 0.3, lo: 0.7 });
}

/** Ascuas del brasero: bolas brillantes con color por vértice. */
function coalGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 401);
  const tones = [0xff7a1c, 0xffc040, 0xc4521c, 0xffa040];
  for (let i = 0; i < 11; i += 1) {
    const a = i * 2.39996;
    const r = 0.025 + (i % 4) * 0.022;
    b.ball(0.028, Math.cos(a) * r, NEST_Y + 0.195 + (i % 3) * 0.006, NEST_Z + Math.sin(a) * r, tones[i % tones.length], 0.8, 0);
  }
  return b.build();
}

/**
 * Brasero con sus ascuas (material propio para avivarlas).
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param wood material de madera y hierro con color por vértice.
 * @returns grupo y material de las ascuas.
 */
export function buildBrazier(THREE: Three, own: Own, wood: ThreeNs.Material): { group: ThreeNs.Group; coalMat: ThreeNs.MeshBasicMaterial } {
  const group = new THREE.Group();
  const coalMat = own(new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xffffff }));
  group.add(new THREE.Mesh(own(brazierGeometry(THREE)), wood), new THREE.Mesh(own(coalGeometry(THREE)), coalMat));
  return { group, coalMat };
}

/** Papel del farol: torno con franja de brasa en la boca, filete de oro y paneles que se aclaran entre varillas. */
function envelopeGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const pts = PROFILE.map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, 32);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    const th = Math.atan2(pos.getZ(i), pos.getX(i));
    c.setHex(y < 0.07 ? BAND : y < 0.1 ? GOLD : y > 0.6 ? PAPER_TOP : PAPER);
    const panel = 0.82 + 0.18 * Math.abs(Math.sin(th * (RIBS / 2)));
    const lamp = 1.06 - 0.26 * (y / ENVELOPE_H);
    c.multiplyScalar(panel * lamp);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Estrella-brújula turquesa con aro de oro pintada en el papel (delante y detrás). */
function emblemGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 503);
  for (const side of [0, Math.PI]) {
    const yaw = FACE + side;
    const r = 0.276;
    const star = starShape(THREE, 0.075);
    star.rotateY(yaw);
    star.translate(Math.sin(yaw) * r, 0.33, Math.cos(yaw) * r);
    b.custom(star, TEAL);
    const ring = new THREE.RingGeometry(0.088, 0.1, 28);
    ring.rotateY(yaw);
    ring.translate(Math.sin(yaw) * (r - 0.002), 0.33, Math.cos(yaw) * (r - 0.002));
    b.custom(ring, GOLD);
    const dot = new THREE.CircleGeometry(0.016, 10);
    dot.rotateY(yaw);
    dot.translate(Math.sin(yaw) * (r + 0.001), 0.33, Math.cos(yaw) * (r + 0.001));
    b.custom(dot, STAR);
  }
  return b.build();
}

/** Esqueleto de caña: varillas que siguen el perfil, aro de la boca con cruceta, pastilla de cera y lazo de cuelgue. */
function skeletonGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 601);
  for (let k = 0; k < RIBS; k += 1) {
    const a = (k / RIBS) * Math.PI * 2;
    for (let i = 0; i < PROFILE.length - 1; i += 1) {
      const [r0, y0] = PROFILE[i];
      const [r1, y1] = PROFILE[i + 1];
      b.beam([Math.cos(a) * (r0 + 0.006), y0, Math.sin(a) * (r0 + 0.006)], [Math.cos(a) * (r1 + 0.006), y1, Math.sin(a) * (r1 + 0.006)], 0.012, 0.012, BAMBOO);
    }
  }
  const hoop = new THREE.TorusGeometry(0.172, 0.013, 6, 28);
  hoop.rotateX(Math.PI / 2);
  b.custom(hoop, BAMBOO);
  b.beam([-0.17, 0, 0], [0.17, 0, 0], 0.008, 0.008, 0x8a8a96);
  b.beam([0, 0, -0.17], [0, 0, 0.17], 0.008, 0.008, 0x8a8a96);
  b.cyl(0.046, 0.05, 0.034, 0, 0.004, 0, 0xe8d8b0, 10);
  b.ball(0.022, 0, 0.69, 0, BAMBOO, 0.7, 0);
  const loop = new THREE.TorusGeometry(0.03, 0.006, 4, 12);
  loop.translate(0, 0.72, 0);
  b.custom(loop, ROPE);
  return b.build();
}

/** Rollo con la nueva entrada: cordel, pergamino, remates de madera, cinta y lacre. */
function scrollGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 701);
  b.beam([0, 0, 0], [0, -0.125, 0], 0.006, 0.006, ROPE);
  const body = new THREE.CylinderGeometry(0.028, 0.028, 0.2, 12);
  body.rotateZ(Math.PI / 2);
  body.translate(0, -0.15, 0);
  b.custom(body, PARCH);
  for (const sx of [-1, 1]) {
    const knob = new THREE.CylinderGeometry(0.011, 0.011, 0.05, 8);
    knob.rotateZ(Math.PI / 2);
    knob.translate(sx * 0.12, -0.15, 0);
    b.custom(knob, 0x5c3d26);
    b.ball(0.017, sx * 0.148, -0.15, 0, 0x7a5234, 1, 0);
  }
  const band = new THREE.CylinderGeometry(0.031, 0.031, 0.026, 12);
  band.rotateZ(Math.PI / 2);
  band.translate(0, -0.15, 0);
  b.custom(band, SEAL);
  const seal = new THREE.CylinderGeometry(0.022, 0.024, 0.012, 12);
  seal.rotateX(Math.PI / 2);
  seal.translate(0, -0.15, 0.032);
  b.custom(seal, 0x8a1c16);
  for (const sx of [-1, 1]) b.beam([0, -0.165, 0.03], [sx * 0.02, -0.215, 0.036], 0.012, 0.004, SEAL);
  return b.build();
}

/** Farol volador montado: su grupo y las piezas que anima la escena. */
export interface Lantern {
  group: ThreeNs.Group;
  envelope: ThreeNs.Mesh;
  paperMat: ThreeNs.MeshBasicMaterial;
  emblemMat: ThreeNs.MeshBasicMaterial;
  skeleton: ThreeNs.Mesh;
  ribMat: ThreeNs.MeshLambertMaterial;
  flame: ThreeNs.Group;
  flameMats: ThreeNs.MeshBasicMaterial[];
  halo: ThreeNs.Mesh;
  haloMat: ThreeNs.MeshBasicMaterial;
  /** Materiales de las capas exteriores del halo (mismo orden que `HALO_LAYERS`). */
  haloLayers: ThreeNs.MeshBasicMaterial[];
  scroll: ThreeNs.Group;
  scrollMat: ThreeNs.MeshLambertMaterial;
  /** Lenguas de fuego que lo envuelven al arder. */
  tongues: ThreeNs.Mesh[];
}

/** Capas exteriores del halo: [escala respecto al núcleo, fracción de su opacidad]. */
export const HALO_LAYERS: readonly (readonly [number, number])[] = [
  [1.3, 0.55],
  [1.65, 0.3],
  [2.05, 0.14],
];

/**
 * Farol volador de papel con su carga (origen: centro de la boca).
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @returns piezas del farol.
 */
export function buildLantern(THREE: Three, own: Own): Lantern {
  const group = new THREE.Group();
  const paperMat = own(new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xffffff, side: THREE.DoubleSide, transparent: true }));
  const envelope = new THREE.Mesh(own(envelopeGeometry(THREE)), paperMat);
  const emblemMat = own(new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xffffff, side: THREE.DoubleSide, transparent: true }));
  envelope.add(new THREE.Mesh(own(emblemGeometry(THREE)), emblemMat));
  const ribMat = own(new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xffffff }));
  const skeleton = new THREE.Mesh(own(skeletonGeometry(THREE)), ribMat);

  const flame = new THREE.Group();
  flame.position.y = 0.02;
  const flameMats = [0xff8a24, 0xffd060, 0xfff4c8].map((color) => own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })));
  for (const [i, [r, h]] of ([[0.045, 0.15], [0.03, 0.11], [0.016, 0.07]] as const).entries()) {
    const cone = own(new THREE.ConeGeometry(r, h, 8));
    cone.translate(0, h / 2, 0);
    flame.add(new THREE.Mesh(cone, flameMats[i]));
  }

  const haloMat = own(new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending }));
  const halo = new THREE.Mesh(own(new THREE.SphereGeometry(1, 18, 12)), haloMat);
  halo.position.y = 0.36;
  halo.scale.setScalar(0.44);

  const scrollMat = own(new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xffffff }));
  const scroll = new THREE.Group();
  scroll.position.y = -0.012;
  scroll.rotation.y = FACE;
  scroll.add(new THREE.Mesh(own(scrollGeometry(THREE)), scrollMat));

  // Capas exteriores cada vez más anchas y tenues: el resplandor se difumina sin borde duro.
  const haloLayers = HALO_LAYERS.map(([scale]) => {
    const mat = own(haloMat.clone());
    const layer = new THREE.Mesh(halo.geometry, mat);
    layer.scale.setScalar(scale);
    halo.add(layer);
    return mat;
  });

  // Lenguas de fuego: exteriores naranjas y núcleos amarillos, inclinadas hacia fuera del papel.
  const tongueMats = [0xff6a1c, 0xffc040].map((color) => own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })));
  const outer = own(new THREE.ConeGeometry(0.055, 0.26, 5));
  outer.translate(0, 0.13, 0);
  const inner = own(new THREE.ConeGeometry(0.03, 0.17, 5));
  inner.translate(0, 0.085, 0);
  const tongues = Array.from({ length: 16 }, (_, i) => {
    const core = i % 2 === 1;
    const m = new THREE.Mesh(core ? inner : outer, tongueMats[core ? 1 : 0]);
    const a = (i / 16) * Math.PI * 2;
    const r = core ? 0.21 : 0.25;
    m.position.set(Math.cos(a) * r, 0.04 + (i % 4) * 0.13, Math.sin(a) * r);
    m.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
    m.visible = false;
    return m;
  });

  group.add(envelope, skeleton, flame, halo, scroll, ...tongues);
  return { group, envelope, paperMat, emblemMat, skeleton, ribMat, flame, flameMats, halo, haloMat, haloLayers, scroll, scrollMat, tongues };
}

/** Bastidores, patines y pernos del cabrestante (eje del tambor en X local). */
function windlassFrameGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 809);
  for (const sx of [-0.1, 0.1]) {
    b.beam([sx, 0, 0.08], [sx, 0.2, 0], 0.03, 0.03, POST);
    b.beam([sx, 0, -0.08], [sx, 0.2, 0], 0.03, 0.03, POST);
    b.box(0.04, 0.024, 0.22, sx, 0.012, 0, JOIST);
    b.box(0.03, 0.02, 0.1, sx, 0.08, 0, 0xa07044);
  }
  b.box(0.24, 0.03, 0.03, 0, 0.03, 0.09, JOIST);
  b.box(0.05, 0.03, 0.05, 0.02, 0.03, 0.15, 0x5a4632);
  b.beam([0.0, 0.045, 0.15], [0.04, 0.045, 0.15], 0.02, 0.06, 0x7a5234);
  return b.build({ y0: 0, y1: 0.2, lo: 0.7 });
}

/** Tambor con la cuerda enrollada y sus pestañas. */
function drumGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 811);
  const core = new THREE.CylinderGeometry(0.04, 0.04, 0.17, 10);
  core.rotateZ(Math.PI / 2);
  b.custom(core, 0x7a5234);
  for (let i = 0; i < 6; i += 1) {
    const coil = new THREE.TorusGeometry(0.05, 0.012, 5, 14);
    coil.rotateY(Math.PI / 2);
    coil.translate(-0.055 + i * 0.022, 0, 0);
    b.custom(coil, i % 2 === 0 ? ROPE : 0xb08a58);
  }
  for (const sx of [-0.088, 0.088]) {
    const flange = new THREE.CylinderGeometry(0.075, 0.075, 0.012, 12);
    flange.rotateZ(Math.PI / 2);
    flange.translate(sx, 0, 0);
    b.custom(flange, POST);
  }
  return b.build();
}

/** Manivela de hierro con empuñadura de madera (gira sobre X). */
function crankGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 813);
  b.box(0.016, 0.1, 0.016, 0, 0.045, 0, IRON);
  const grip = new THREE.CylinderGeometry(0.014, 0.014, 0.06, 8);
  grip.rotateZ(Math.PI / 2);
  grip.translate(0.03, 0.09, 0);
  b.custom(grip, 0x8a5a30);
  return b.build();
}

/**
 * Cabrestante de la amarra.
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param wood material con color por vértice.
 * @returns grupo, tambor y manivela (giran) y salida de la cuerda en coordenadas de la escena.
 */
export function buildWindlass(THREE: Three, own: Own, wood: ThreeNs.Material): { group: ThreeNs.Group; drum: ThreeNs.Object3D; crank: ThreeNs.Object3D; ropeOut: ThreeNs.Vector3 } {
  const group = new THREE.Group();
  group.position.set(...WINDLASS);
  group.rotation.y = FACE + 0.6;
  group.add(new THREE.Mesh(own(windlassFrameGeometry(THREE)), wood));
  const drum = new THREE.Mesh(own(drumGeometry(THREE)), wood);
  drum.position.y = 0.2;
  const crank = new THREE.Mesh(own(crankGeometry(THREE)), wood);
  crank.position.set(0.12, 0.2, 0);
  group.add(drum, crank);
  group.updateMatrix();
  const ropeOut = new THREE.Vector3(0, 0.25, 0).applyMatrix4(group.matrix);
  return { group, drum, crank, ropeOut };
}

/** Atril: pie, peana en cruz y tablero inclinado con el tintero. */
function lecternGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 907);
  b.box(0.2, 0.022, 0.04, 0, 0.011, 0, JOIST);
  b.box(0.04, 0.022, 0.2, 0, 0.011, 0, JOIST);
  b.cyl(0.022, 0.028, 0.25, 0, 0.135, 0, POST, 8);
  const board = new THREE.BoxGeometry(0.3, 0.018, 0.2);
  board.rotateX(0.38);
  board.translate(0, 0.27, 0);
  b.custom(board, 0x7a5234);
  const ledge = new THREE.BoxGeometry(0.3, 0.03, 0.014);
  ledge.translate(0, 0.012, 0.1);
  ledge.rotateX(0.38);
  ledge.translate(0, 0.27, 0);
  b.custom(ledge, POST);
  b.cyl(0.02, 0.026, 0.035, 0.125, 0.3, -0.06, 0x1a1a2a, 10);
  b.cyl(0.012, 0.012, 0.008, 0.125, 0.321, -0.06, 0x0a0a14, 8);
  return b.build({ y0: 0, y1: 0.25, lo: 0.65 });
}

/** Media bitácora abierta (tapa y hojas) a un lado del lomo; `side` = −1 izquierda, 1 derecha. */
function halfBookGeometry(THREE: Three, side: number): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 911 + side);
  b.box(0.125, 0.008, 0.17, side * 0.064, 0, 0, COVER);
  b.box(0.115, 0.014, 0.158, side * 0.06, 0.011, 0, PARCH);
  b.box(0.11, 0.003, 0.15, side * 0.06, 0.0195, 0, 0xf6e8c8);
  if (side > 0) {
    const sketch = starShape(THREE, 0.032);
    sketch.rotateX(-Math.PI / 2);
    sketch.translate(0.06, 0.0215, 0.02);
    b.custom(sketch, 0x3a8a8a);
    for (let i = 0; i < 3; i += 1) b.box(0.07, 0.002, 0.004, 0.06, 0.0215, -0.035 - i * 0.016, 0x8a7458);
  }
  return b.build();
}

/** Pluma de ave con cañón (punta en el origen). */
function quillGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 919);
  b.beam([0, 0, 0], [0.03, 0.06, -0.02], 0.004, 0.004, 0x4a3a2a);
  const vane = new THREE.ConeGeometry(0.02, 0.15, 6);
  vane.scale(1, 1, 0.28);
  vane.translate(0, 0.075, 0);
  vane.rotateZ(-0.5);
  vane.rotateX(0.3);
  vane.translate(0.035, 0.06, -0.025);
  b.custom(vane, STAR);
  return b.build();
}

/** Atril con la bitácora: la mitad derecha se cierra sobre la izquierda; los renglones se escriben uno a uno. */
export interface Lectern {
  group: ThreeNs.Group;
  leaf: ThreeNs.Object3D;
  lines: ThreeNs.Mesh[];
  quill: ThreeNs.Object3D;
  /** Reposo de la pluma (en el tintero), en el espacio del libro. */
  quillRest: ThreeNs.Vector3;
}

/**
 * Atril con la bitácora abierta, la pluma y el tintero.
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param wood material con color por vértice.
 * @returns piezas del atril.
 */
export function buildLectern(THREE: Three, own: Own, wood: ThreeNs.Material): Lectern {
  const group = new THREE.Group();
  group.position.set(...LECTERN);
  group.rotation.y = FACE + 0.35;
  group.add(new THREE.Mesh(own(lecternGeometry(THREE)), wood));
  const book = new THREE.Group();
  book.position.set(-0.01, 0.285, 0.004);
  book.rotation.x = 0.38;
  group.add(book);
  book.add(new THREE.Mesh(own(halfBookGeometry(THREE, -1)), wood));
  const leaf = new THREE.Group();
  leaf.add(new THREE.Mesh(own(halfBookGeometry(THREE, 1)), wood));
  book.add(leaf);
  const inkMat = own(new THREE.MeshBasicMaterial({ color: INK }));
  const lineGeo = own(new THREE.BoxGeometry(0.088, 0.002, 0.005));
  lineGeo.translate(0.044, 0, 0);
  const lines = Array.from({ length: 7 }, (_, i) => {
    const m = new THREE.Mesh(lineGeo, inkMat);
    m.position.set(-0.104, 0.0225, -0.058 + i * 0.019);
    m.scale.x = i === 6 ? 0.55 : 0.75 + ((i * 37) % 25) / 100;
    book.add(m);
    return m;
  });
  const quill = new THREE.Mesh(own(quillGeometry(THREE)), wood);
  const quillRest = new THREE.Vector3(0.135, 0.03, -0.075);
  quill.position.copy(quillRest);
  book.add(quill);
  return { group, leaf, lines, quill, quillRest };
}

/** Caballete de tres patas con repisa. */
function easelGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 1009);
  b.beam([-0.11, 0, 0.06], [-0.04, 0.5, 0], 0.022, 0.022, POST);
  b.beam([0.11, 0, 0.06], [0.04, 0.5, 0], 0.022, 0.022, POST);
  b.beam([0, 0, -0.16], [0, 0.46, -0.01], 0.02, 0.02, POST);
  b.box(0.26, 0.02, 0.05, 0, 0.2, 0.04, JOIST);
  b.cyl(0.018, 0.018, 0.03, 0, 0.495, 0.005, ROPE, 6);
  return b.build({ y0: 0, y1: 0.4, lo: 0.7 });
}

/** Mapa de rumores: pergamino con orla, costa y montes, y una rosa de los vientos (plano XY, mira a +Z). */
function mapGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 1013);
  b.box(0.3, 0.22, 0.008, 0, 0, 0, PARCH_EDGE);
  b.box(0.28, 0.2, 0.01, 0, 0, 0.001, PARCH);
  for (let i = 0; i < 7; i += 1) b.box(0.03, 0.008, 0.002, -0.12 + i * 0.03, -0.07 + Math.sin(i * 1.3) * 0.02, 0.0065, 0x3a7a8a);
  for (let i = 0; i < 3; i += 1) {
    const hill = new THREE.ConeGeometry(0.014, 0.024, 3);
    hill.translate(0.04 + i * 0.022, 0.0 + (i % 2) * 0.008, 0.007);
    b.custom(hill, 0x7a6248);
  }
  const rose = starShape(THREE, 0.026);
  rose.translate(-0.105, -0.072, 0.0068);
  b.custom(rose, 0x9a4a2a);
  return b.build();
}

/** Mapa de rumores con chinchetas que se encienden y el hilo rojo que las une. */
export interface Easel {
  group: ThreeNs.Group;
  pins: ThreeNs.Mesh[];
  pinOn: ThreeNs.MeshBasicMaterial;
  pinOff: ThreeNs.MeshLambertMaterial;
  /** Hilos con su largo, su ángulo en el tablero y las chinchetas que unen. */
  threads: { mesh: ThreeNs.Mesh; len: number; angle: number; from: number; to: number }[];
  threadMat: ThreeNs.MeshBasicMaterial;
}

/**
 * Caballete con el mapa de rumores.
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param wood material con color por vértice.
 * @returns piezas del caballete.
 */
export function buildEasel(THREE: Three, own: Own, wood: ThreeNs.Material): Easel {
  const group = new THREE.Group();
  group.position.set(...EASEL);
  group.rotation.y = FACE + 0.5;
  group.add(new THREE.Mesh(own(easelGeometry(THREE)), wood));
  const board = new THREE.Group();
  board.position.set(0, 0.33, 0.035);
  board.rotation.x = -0.16;
  group.add(board);
  board.add(new THREE.Mesh(own(mapGeometry(THREE)), wood));
  const pinOn = own(new THREE.MeshBasicMaterial({ color: GOLD }));
  const pinOff = own(new THREE.MeshLambertMaterial({ color: 0x8a6a30 }));
  const pinGeo = own(new THREE.SphereGeometry(0.011, 8, 6));
  pinGeo.translate(0, 0, 0.016);
  const pins = PINS.map(([x, y]) => {
    const m = new THREE.Mesh(pinGeo, pinOff);
    m.position.set(x, y, 0);
    board.add(m);
    return m;
  });
  const threadMat = own(new THREE.MeshBasicMaterial({ color: THREAD }));
  const threadGeo = own(new THREE.BoxGeometry(1, 0.0045, 0.003));
  threadGeo.translate(0.5, 0, 0.012);
  const threads = THREADS.map(([a, c]) => {
    const [x0, y0] = PINS[a];
    const [x1, y1] = PINS[c];
    const mesh = new THREE.Mesh(threadGeo, threadMat);
    mesh.position.set(x0, y0, 0);
    const angle = Math.atan2(y1 - y0, x1 - x0);
    mesh.rotation.z = angle;
    board.add(mesh);
    return { mesh, len: Math.hypot(x1 - x0, y1 - y0), angle, from: a, to: c };
  });
  return { group, pins, pinOn, pinOff, threads, threadMat };
}

/** Taburete con la caja de la brújula, tapa abierta y esfera con rosa. */
function compassGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 1103);
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2;
    b.beam([Math.sin(a) * 0.075, 0, Math.cos(a) * 0.075], [Math.sin(a) * 0.05, 0.14, Math.cos(a) * 0.05], 0.018, 0.018, POST);
  }
  b.cyl(0.08, 0.075, 0.022, 0, 0.15, 0, 0x7a5234, 12);
  b.cyl(0.066, 0.06, 0.032, 0, 0.177, 0, BRASS, 16);
  b.cyl(0.057, 0.057, 0.004, 0, 0.194, 0, 0xf1e6c8, 20);
  const rose = starShape(THREE, 0.048);
  rose.rotateX(-Math.PI / 2);
  rose.translate(0, 0.1965, 0);
  b.custom(rose, 0x3a8a8a);
  const lid = new THREE.CylinderGeometry(0.066, 0.066, 0.01, 16);
  lid.translate(0, 0, -0.066);
  lid.rotateX(-1.25);
  lid.translate(0, 0.193, 0);
  b.custom(lid, BRASS);
  return b.build();
}

/**
 * Brújula de latón en su taburete; la aguja gira sobre Y.
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param wood material con color por vértice.
 * @returns grupo y aguja.
 */
export function buildCompass(THREE: Three, own: Own, wood: ThreeNs.Material): { group: ThreeNs.Group; needle: ThreeNs.Object3D } {
  const group = new THREE.Group();
  group.position.set(...COMPASS);
  group.rotation.y = FACE;
  group.add(new THREE.Mesh(own(compassGeometry(THREE)), wood));
  const b = geoBuilder(THREE, 1109);
  const north = new THREE.ConeGeometry(0.009, 0.046, 4);
  north.rotateZ(-Math.PI / 2);
  north.translate(0.023, 0, 0);
  b.custom(north, THREAD);
  const south = new THREE.ConeGeometry(0.009, 0.046, 4);
  south.rotateZ(Math.PI / 2);
  south.translate(-0.023, 0, 0);
  b.custom(south, STAR);
  b.cyl(0.006, 0.006, 0.008, 0, 0.002, 0, BRASS, 8);
  const needle = new THREE.Mesh(own(b.build()), own(new THREE.MeshBasicMaterial({ vertexColors: true })));
  needle.position.y = 0.203;
  const dome = new THREE.Mesh(
    own(new THREE.SphereGeometry(0.058, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2)),
    own(new THREE.MeshBasicMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.18, depthWrite: false })),
  );
  dome.scale.y = 0.45;
  dome.position.y = 0.196;
  group.add(needle, dome);
  return { group, needle };
}
