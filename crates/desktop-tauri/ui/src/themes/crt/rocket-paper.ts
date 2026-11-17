/**
 * Papelería del Ship it CRT: el mazo de fichas perforadas del trabajo (la primera, la ficha JOB, en ámbar), los
 * pliegues del papel continuo pautado con su texto impreso y sus agujeros de arrastre, la página de bandera con
 * «SHIP» en letras de matriz de puntos y los recortes de perforar que vuelan como confeti. Solo construye.
 */
import type * as ThreeNs from 'three';
import { AMBER, AMBER_HOT, BAR, CARD, DARK, INK, PAPER, seeded, type Own, type Three } from './rocket-kit.ts';
import { FOLD_H, PAPER_W, TOWER_FOLDS } from './rocket-room.ts';
import { boxAt, mergeGeos } from './world-geo.ts';

/** Fichas del mazo. */
export const CARD_COUNT = 26;
/** Grosor de una ficha (exagerado para que el mazo se lea desde la cámara del Mundo). */
export const CARD_T = 0.0055;
/** Pliegues de papel en circulación (torre, rodillo y caída a la cesta). */
export const FOLD_POOL = 20;
/** Recortes de perforar del confeti. */
export const CHAD_COUNT = 90;

const CARD_W = 0.17;
const CARD_D = 0.076;

/** Letras 5 × 7 de la página de bandera (fila superior primero). */
const FONT: Record<string, string[]> = {
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
};
const BANNER = 'SHIP';

export interface Fold {
  group: ThreeNs.Group;
  ink: ThreeNs.Mesh;
}

export interface Chad {
  mesh: ThreeNs.Mesh;
  vel: ThreeNs.Vector3;
  spin: ThreeNs.Vector3;
}

/**
 * Geometría de una ficha: cartulina con la esquina cortada, tumbada en XZ con la cara superior en y = CARD_T.
 *
 * @param THREE módulo three.
 * @returns geometría centrada en XZ.
 */
function cardGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const s = new THREE.Shape();
  const w = CARD_W / 2;
  const d = CARD_D / 2;
  const cut = 0.014;
  s.moveTo(-w, -d);
  s.lineTo(w, -d);
  s.lineTo(w, d);
  s.lineTo(-w + cut, d);
  s.lineTo(-w, d - cut);
  s.lineTo(-w, -d);
  const g = new THREE.ExtrudeGeometry(s, { depth: CARD_T, bevelEnabled: false });
  g.rotateX(Math.PI / 2);
  g.translate(0, CARD_T, 0);
  return g;
}

/**
 * Perforaciones de una ficha: columnas de agujeros rectangulares en 12 filas (patrón con semilla).
 *
 * @param THREE módulo three.
 * @param seed semilla del patrón.
 * @returns geometría fusionada sobre la cara superior.
 */
function holesGeometry(THREE: Three, seed: number): ThreeNs.BufferGeometry {
  const rnd = seeded(seed);
  const parts: ThreeNs.BufferGeometry[] = [];
  const cols = 28;
  for (let c = 0; c < cols; c += 1) {
    if (rnd() < 0.25) continue;
    const x = -CARD_W / 2 + 0.014 + (c / (cols - 1)) * (CARD_W - 0.024);
    const n = 1 + Math.floor(rnd() * 2.4);
    for (let i = 0; i < n; i += 1) {
      const row = Math.floor(rnd() * 12);
      parts.push(boxAt(THREE, 0.0034, 0.0012, 0.0045, x, CARD_T + 0.0005, -CARD_D / 2 + 0.008 + row * 0.0054));
    }
  }
  return mergeGeos(THREE, parts);
}

/**
 * Mazo de fichas perforadas: cartulina manila con su patrón de agujeros; la primera es la ficha JOB en ámbar.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns fichas, de la primera que se lee a la última.
 */
export function buildCards(THREE: Three, own: Own): ThreeNs.Mesh[] {
  const geo = own(cardGeometry(THREE));
  const holes = [own(holesGeometry(THREE, 3)), own(holesGeometry(THREE, 17)), own(holesGeometry(THREE, 41))];
  const manila = own(new THREE.MeshLambertMaterial({ color: CARD }));
  const job = own(new THREE.MeshLambertMaterial({ color: AMBER }));
  const holeMat = own(new THREE.MeshBasicMaterial({ color: DARK }));
  const edge = own(new THREE.MeshLambertMaterial({ color: 0xb08a40 }));
  return Array.from({ length: CARD_COUNT }, (_, i) => {
    const card = new THREE.Mesh(geo, i === 0 ? job : i % 7 === 3 ? edge : manila);
    card.add(new THREE.Mesh(holes[i % holes.length], holeMat));
    card.visible = false;
    return card;
  });
}

/**
 * Tinta de un pliegue: líneas de listado de largo variable, agujeros de arrastre en los márgenes y la perforación
 * de corte en el pie.
 *
 * @param THREE módulo three.
 * @param seed semilla del listado.
 * @returns geometría fusionada de tinta (cara +z).
 */
function inkGeometry(THREE: Three, seed: number): ThreeNs.BufferGeometry {
  const rnd = seeded(seed);
  const parts: ThreeNs.BufferGeometry[] = [];
  const left = -PAPER_W / 2 + 0.04;
  for (let r = 0; r < 7; r += 1) {
    const y = FOLD_H - 0.016 - r * 0.0155;
    let x = left + (rnd() < 0.3 ? 0.03 : 0);
    const words = 1 + Math.floor(rnd() * 4);
    for (let w = 0; w < words && x < PAPER_W / 2 - 0.06; w += 1) {
      const len = 0.02 + rnd() * 0.08;
      parts.push(boxAt(THREE, len, 0.0055, 0.001, x + len / 2, y, 0.0022));
      x += len + 0.012 + rnd() * 0.02;
    }
  }
  for (const sx of [-1, 1]) for (let i = 0; i < 5; i += 1) parts.push(boxAt(THREE, 0.009, 0.009, 0.004, sx * (PAPER_W / 2 - 0.016), 0.013 + i * 0.026, 0));
  for (let i = 0; i < 18; i += 1) parts.push(boxAt(THREE, 0.012, 0.002, 0.004, -PAPER_W / 2 + 0.012 + i * 0.022, 0.001, 0));
  return mergeGeos(THREE, parts);
}

/**
 * Pliegues del papel continuo: hoja clara con dos franjas pautadas y la tinta; el origen es el canto inferior.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns reserva de pliegues (ocultos).
 */
export function buildFolds(THREE: Three, own: Own): Fold[] {
  const sheet = own(boxAt(THREE, PAPER_W, FOLD_H, 0.003, 0, FOLD_H / 2, 0));
  const bars = own(mergeGeos(THREE, [0.25, 0.75].map((k) => boxAt(THREE, PAPER_W - 0.06, FOLD_H / 4, 0.001, 0, FOLD_H * k, 0.0018))));
  const inks = [own(inkGeometry(THREE, 5)), own(inkGeometry(THREE, 23)), own(inkGeometry(THREE, 61))];
  const paperMat = own(new THREE.MeshLambertMaterial({ color: PAPER }));
  const barMat = own(new THREE.MeshLambertMaterial({ color: BAR }));
  const inkMat = own(new THREE.MeshBasicMaterial({ color: INK }));
  return Array.from({ length: FOLD_POOL }, (_, i) => {
    const group = new THREE.Group();
    const ink = new THREE.Mesh(inks[i % inks.length], inkMat);
    group.add(new THREE.Mesh(sheet, paperMat), new THREE.Mesh(bars, barMat), ink);
    group.visible = false;
    return { group, ink };
  });
}

/**
 * Página de bandera: «SHIP» en letras de 5 × 7 puntos de tinta, apiladas de arriba abajo sobre la hoja ya estirada.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns malla instanciada (las letras se revelan subiendo `count`) con origen en la boca de la impresora.
 */
export function buildBanner(THREE: Three, own: Own): ThreeNs.InstancedMesh {
  const px = 0.052;
  const py = 0.032;
  const cell = 7 * py + 0.062;
  const height = TOWER_FOLDS * FOLD_H;
  const dots: [number, number][] = [];
  for (const [l, ch] of [...BANNER].entries()) {
    const top = height - 0.03 - l * cell;
    for (const [r, row] of FONT[ch].entries()) {
      for (const [c, on] of [...row].entries()) if (on === '#') dots.push([(c - 2) * px, top - r * py - py / 2]);
    }
  }
  const mesh = new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.044, 0.027, 0.002)), own(new THREE.MeshBasicMaterial({ color: INK })), dots.length);
  const m = new THREE.Matrix4();
  for (const [i, [x, y]] of dots.entries()) mesh.setMatrixAt(i, m.makeTranslation(x, y, 0.0045));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.visible = false;
  return mesh;
}

/**
 * Recortes de perforar (confeti de fichas y papel) con velocidad y giro propios.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns reserva de recortes (ocultos).
 */
export function buildChads(THREE: Three, own: Own): Chad[] {
  const geo = own(new THREE.BoxGeometry(0.036, 0.004, 0.02));
  const mats = [
    own(new THREE.MeshLambertMaterial({ color: PAPER })), own(new THREE.MeshLambertMaterial({ color: CARD })),
    own(new THREE.MeshBasicMaterial({ color: AMBER_HOT })), own(new THREE.MeshBasicMaterial({ color: AMBER })),
  ];
  return Array.from({ length: CHAD_COUNT }, (_, i) => {
    const mesh = new THREE.Mesh(geo, mats[i % mats.length]);
    mesh.visible = false;
    return { mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3() };
  });
}
