/**
 * Piezas comunes del Ship it de la piel CRT (el lote al mainframe): paleta de fósforo ámbar, azar con semilla,
 * aristas vectoriales, cajas escaladas, dígitos de siete segmentos y carretes de cinta.
 */
import type * as ThreeNs from 'three';
import { CRT_WORLD } from './world-palette.ts';

export type Three = typeof ThreeNs;
export type Own = <T extends { dispose(): void }>(o: T) => T;
export type Edges = (mesh: ThreeNs.Mesh, mat: ThreeNs.LineBasicMaterial) => ThreeNs.Mesh;
export type Vec3 = [number, number, number];
export type Piece = (mat: ThreeNs.Material, s: Vec3, p: Vec3, trace?: ThreeNs.LineBasicMaterial) => ThreeNs.Mesh;

export const AMBER = CRT_WORLD.wire;
export const AMBER_HOT = CRT_WORLD.edgeActive;
export const AMBER_DIM = CRT_WORLD.gridMajor;
export const AMBER_DEEP = CRT_WORLD.gridMinor;
export const BODY = CRT_WORLD.body;
export const DESK = CRT_WORLD.desk[2];
export const CASE = CRT_WORLD.projectSlab;
export const DARK = 0x0b0700;
export const REEL = 0xa8842c;
export const TRIM = CRT_WORLD.cap.idle;
export const OK = CRT_WORLD.cap.ended;
export const WAIT = CRT_WORLD.cap.waiting;
export const DANGER = CRT_WORLD.bodyError;
/** Papel continuo (fondo claro), sus franjas pautadas y la tinta de la cinta entintada. */
export const PAPER = 0xf4dca6;
export const BAR = 0xd9a64a;
export const INK = 0x2a1a02;
/** Ficha perforada de cartulina manila. */
export const CARD = 0xe6c27a;
export const SMOKE = 0xc4a06a;
export const SOOT = 0x241904;

/** Grosor de la losa del suelo técnico. */
export const DECK_H = 0.07;

/** Segmentos encendidos por glifo (a arriba, b/c derecha, d abajo, e/f izquierda, g centro). */
const GLYPHS: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc',
  '8': 'abcdefg', '9': 'abcfgd', '-': 'g', A: 'abcefg', b: 'cdefg', C: 'adef', d: 'bcdeg', E: 'afged', H: 'bcefg',
  J: 'bcde', L: 'def', n: 'ceg', O: 'abcdef', P: 'abefg', r: 'eg', S: 'afgcd', t: 'defg', U: 'bcdef', ' ': '',
};

/**
 * Generador pseudoaleatorio con semilla: restos y confeti varían pero se repiten igual en cada lote.
 *
 * @param seed semilla inicial.
 * @returns función que devuelve valores en [0, 1).
 */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** @returns `true` si el sistema pide movimiento reducido (sin `window`, como en las pruebas, `false`). */
export function prefersCalm(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Trazador de aristas: añade a cada malla sus bordes como líneas de fósforo (una `EdgesGeometry` por geometría).
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns función que traza las aristas de una malla y la devuelve.
 */
export function edgeTracer(THREE: Three, own: Own): Edges {
  const cache = new Map<ThreeNs.BufferGeometry, ThreeNs.EdgesGeometry>();
  return (mesh, mat) => {
    let edges = cache.get(mesh.geometry);
    if (!edges) {
      edges = own(new THREE.EdgesGeometry(mesh.geometry, 24));
      cache.set(mesh.geometry, edges);
    }
    mesh.add(new THREE.LineSegments(edges, mat));
    return mesh;
  };
}

/**
 * Material aditivo sin escritura de profundidad (lámparas de lectura, brillos, destellos).
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param color color base.
 * @param opacity opacidad inicial.
 * @returns material registrado.
 */
export function glowMaterial(THREE: Three, own: Own, color: number, opacity: number): ThreeNs.MeshBasicMaterial {
  return own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
}

/**
 * Fábrica de cajas escaladas colgadas de un grupo (con aristas opcionales).
 *
 * @param THREE módulo three.
 * @param box geometría unitaria compartida.
 * @param group grupo destino.
 * @param edges trazador de aristas.
 * @returns función `(material, escala, posición, línea?) => malla`.
 */
export function boxMaker(THREE: Three, box: ThreeNs.BoxGeometry, group: ThreeNs.Object3D, edges: Edges): Piece {
  return (mat, s, p, trace) => {
    const m = new THREE.Mesh(box, mat);
    m.scale.set(s[0], s[1], s[2]);
    m.position.set(p[0], p[1], p[2]);
    group.add(m);
    return trace ? edges(m, trace) : m;
  };
}

/**
 * Dígito de siete segmentos (cajas finas) para los visores de la sala.
 *
 * @param THREE módulo three.
 * @param box geometría unitaria.
 * @param off material de segmento apagado.
 * @param parent grupo donde se cuelga.
 * @param at centro del dígito.
 * @param size alto del dígito.
 * @returns segmentos en orden a–g.
 */
export function sevenSeg(THREE: Three, box: ThreeNs.BoxGeometry, off: ThreeNs.Material, parent: ThreeNs.Object3D, at: Vec3, size = 0.1): ThreeNs.Mesh[] {
  const h = size;
  const w = size * 0.55;
  const t = size * 0.11;
  const spec: [number, number, number, number][] = [
    [0, h / 2, w, t], [w / 2, h / 4, t, h / 2], [w / 2, -h / 4, t, h / 2], [0, -h / 2, w, t],
    [-w / 2, -h / 4, t, h / 2], [-w / 2, h / 4, t, h / 2], [0, 0, w, t],
  ];
  return spec.map(([dx, dy, sx, sy]) => {
    const m = new THREE.Mesh(box, off);
    m.scale.set(sx, sy, 0.008);
    m.position.set(at[0] + dx, at[1] + dy, at[2]);
    parent.add(m);
    return m;
  });
}

/**
 * Escribe un texto en una fila de dígitos de siete segmentos.
 *
 * @param digits dígitos (segmentos a–g de cada uno).
 * @param text texto; los caracteres sin glifo quedan apagados.
 * @param on material encendido.
 * @param off material apagado.
 */
export function showText(digits: ThreeNs.Mesh[][], text: string, on: ThreeNs.Material, off: ThreeNs.Material): void {
  for (const [i, segs] of digits.entries()) {
    const lit = GLYPHS[text[i] ?? ' '] ?? '';
    for (const [j, seg] of segs.entries()) seg.material = lit.includes('abcdefg'[j]) ? on : off;
  }
}

/**
 * Carrete de cinta frontal: dos bridas, bobina, buje y radios; gira sobre su eje Z.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param edges trazador de aristas.
 * @param mats materiales (brida, cinta, buje) y línea.
 * @returns grupo del carrete con el eje hacia la cámara.
 */
export function tapeReel(THREE: Three, own: Own, edges: Edges, mats: { flange: ThreeNs.Material; tape: ThreeNs.Material; hub: ThreeNs.Material; line: ThreeNs.LineBasicMaterial }): ThreeNs.Group {
  const g = new THREE.Group();
  const disc = (r: number, h: number, z: number, mat: ThreeNs.Material, seg = 18) => {
    const m = new THREE.Mesh(own(new THREE.CylinderGeometry(r, r, h, seg)), mat);
    m.rotation.x = Math.PI / 2;
    m.position.z = z;
    g.add(m);
    return m;
  };
  edges(disc(0.1, 0.008, -0.02, mats.flange), mats.line);
  disc(0.072, 0.03, 0, mats.tape);
  edges(disc(0.1, 0.008, 0.02, mats.flange), mats.line);
  disc(0.026, 0.05, 0.005, mats.hub, 8);
  const spoke = own(new THREE.BoxGeometry(0.17, 0.016, 0.01));
  for (let i = 0; i < 3; i += 1) {
    const s = new THREE.Mesh(spoke, mats.hub);
    s.rotation.z = (i * Math.PI) / 3;
    s.position.z = 0.027;
    g.add(s);
  }
  return g;
}

/**
 * Altura del techo del monitor CRT (espacio de la escena) para una torre cuyo ancla de Ship it está en `y`.
 * Replica `layoutCrtMonitor` (pie 0,2·h, cuerpo 0,62·h) con el grupo de la torre a 0,1 y el ancla en h + 0,12.
 *
 * @param y altura del ancla que da `syncRocket`.
 * @returns altura del techo del chasis.
 */
export function monitorTop(y: number): number {
  const h = y - 0.12;
  return 0.1 + Math.max(0.2, h * 0.2) + Math.max(0.75, h * 0.62);
}
