/**
 * Formas Manivela: consola de bolsillo 1-bit (inspirada en Panic Playdate) con pantalla tramada, manivela y cartuchos.
 * Solo tinta y papel, sin degradados; las piezas se colocan por fotograma y las animadas avanzan a saltos.
 */
import type * as ThreeNs from 'three';
import { cartGeometry, crankGeometry, gearGeometry, part, rand, TAU, type Own, type Three } from './world-bits.ts';
import { createScreen, type ScreenPainter } from './world-screen.ts';

export const TOY_W = 0.9;
export const TOY_D = 0.52;
export const BASE_H = 0.12;
/** Posición Y del eje de la manivela de la consola raíz (la escena orbita el pomo alrededor). */
const ROOT_HUB_Y = 0.75;
const CRANK_SCALE = 0.5;

/** Recursos compartidos de la consola raíz que sobreviven a las reconstrucciones del árbol. */
interface RootCache {
  painter: ScreenPainter;
  screenMat: ThreeNs.MeshBasicMaterial;
  lineMat: ThreeNs.LineBasicMaterial;
}

export interface ManivelaGeos {
  body: ThreeNs.BufferGeometry;
  crank: ThreeNs.BufferGeometry;
  knob: ThreeNs.BufferGeometry;
  knobZ: ThreeNs.BufferGeometry;
  cart: ThreeNs.BufferGeometry;
  screen: ThreeNs.BufferGeometry;
  pixel: ThreeNs.BufferGeometry;
  gear: ThreeNs.BufferGeometry;
  edges: ThreeNs.BufferGeometry;
  own: Own;
  cache: RootCache | null;
}

/** Animador de la consola raíz vigente (se sustituye al reconstruir el árbol). */
let rootTick: ((tick: number, error: boolean) => void) | null = null;

/**
 * Avanza un paso las partes vivas de la consola raíz (pantalla, LED, engranaje, cartucho, botones).
 *
 * @param tick paso discreto actual.
 * @param error la torre activa está en fallo.
 */
export function tickManivelaRoot(tick: number, error: boolean): void {
  rootTick?.(tick, error);
}

/** Altura del cuerpo de un juguete según la altura de su torre. */
export function manivelaBodyH(h: number): number {
  return Math.max(1.1, h * 0.85);
}

/** Geometrías compartidas del paisaje Manivela. */
export function createManivelaGeos(THREE: Three, own: Own): ManivelaGeos {
  const knob = own(new THREE.CylinderGeometry(0.5, 0.5, 1, 8));
  knob.rotateZ(Math.PI / 2);
  const knobZ = own(new THREE.CylinderGeometry(0.5, 0.5, 1, 10));
  knobZ.rotateX(Math.PI / 2);
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  return {
    body: box,
    crank: own(crankGeometry(THREE)),
    knob,
    knobZ,
    cart: own(cartGeometry(THREE)),
    screen: own(new THREE.PlaneGeometry(1, 1)),
    pixel: box,
    gear: own(gearGeometry(THREE, 12, 0.3)),
    edges: own(new THREE.EdgesGeometry(box)),
    own,
    cache: null,
  };
}

/**
 * Coloca las piezas de un juguete (base, cuerpo, manivela lateral con su pomo) a partir de la altura y las
 * desviaciones por segmento del estado de fallo.
 *
 * @param segs [base, cuerpo, manivela].
 * @param cap pomo de la manivela.
 * @param h altura de la torre.
 * @param off desviaciones [x, y, z, giro] por segmento.
 * @param crankAngle ángulo de la manivela (a saltos).
 */
export function layoutManivelaToy(
  segs: ThreeNs.Mesh[],
  cap: ThreeNs.Mesh,
  outline: ThreeNs.Object3D,
  h: number,
  off: number[][],
  crankAngle = 0,
): void {
  const o0 = off[0] ?? [0, 0, 0, 0];
  const o1 = off[1] ?? [0, 0, 0, 0];
  const o2 = off[2] ?? [0, 0, 0, 0];
  const bodyH = manivelaBodyH(h);

  segs[0].scale.set(1.2, BASE_H, 0.9);
  segs[0].position.set(o0[0], BASE_H / 2 + o0[1], o0[2]);
  segs[0].rotation.z = o0[3];

  segs[1].scale.set(TOY_W, bodyH, TOY_D);
  segs[1].position.set(o1[0], BASE_H + bodyH / 2 + o1[1], o1[2]);
  segs[1].rotation.z = o1[3];

  const hubX = TOY_W / 2 + 0.12;
  const hubY = BASE_H + bodyH * 0.55;
  const a = crankAngle + o2[3];
  segs[2].scale.setScalar(CRANK_SCALE);
  segs[2].position.set(hubX + o2[0], hubY + o2[1], o2[2]);
  segs[2].rotation.set(0, Math.PI / 2, a);

  const r = CRANK_SCALE / 2;
  cap.scale.set(0.12, 0.12, 0.12);
  cap.position.set(hubX + 0.09 + o2[0], hubY + Math.sin(a) * r + o2[1], -Math.cos(a) * r + o2[2]);
  cap.rotation.set(0, 0, 0);

  outline.scale.set(1.2, bodyH + BASE_H + 0.08, 0.9);
  outline.position.set(0, (bodyH + BASE_H) / 2, 0);
}

/** Crea (una sola vez) pantalla, material de pantalla y de líneas de la consola raíz. */
function rootCache(THREE: Three, geos: ManivelaGeos, ink: number, paper: number): RootCache {
  if (geos.cache) return geos.cache;
  const painter = createScreen(THREE, geos.own, ink, paper);
  geos.cache = {
    painter,
    screenMat: geos.own(new THREE.MeshBasicMaterial({ map: painter.texture, fog: false })),
    lineMat: geos.own(new THREE.LineBasicMaterial({ color: ink })),
  };
  painter.paint('root', 0, 0);
  return geos.cache;
}

/**
 * Consola raíz estilo Playdate: carcasa con marco de tinta, pantalla tramada, cruceta, botones A/B, altavoz, LED,
 * antena, cartucho que entra y sale, y la manivela grande con engranaje (la escena gira `manivela-root-crank`
 * y coloca `manivela-root-knob`).
 *
 * @param bodyMat papel de la carcasa.
 * @param screenMat papel del marco interior de la pantalla.
 * @param inkMat tinta.
 * @param x centro X en el mundo.
 * @param z centro Z en el mundo.
 * @returns el brazo de la manivela.
 */
export function buildManivelaConsole(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: ManivelaGeos,
  bodyMat: ThreeNs.Material,
  screenMat: ThreeNs.Material,
  inkMat: ThreeNs.Material,
  x: number,
  z: number,
): ThreeNs.Mesh {
  const ink = (inkMat as ThreeNs.MeshBasicMaterial).color.getHex();
  const paper = (bodyMat as ThreeNs.MeshBasicMaterial).color.getHex();
  const cache = rootCache(THREE, geos, ink, paper);
  const zf = z + 0.2;

  const shell = part(THREE, parent, geos.body, bodyMat, [2.8, 1.5, 0.4], [x, 0.8, z]);
  const lines = new THREE.LineSegments(geos.edges, cache.lineMat);
  lines.scale.copy(shell.scale);
  lines.position.copy(shell.position);
  parent.add(lines);
  for (const sx of [-1, 1]) {
    part(THREE, parent, geos.body, inkMat, [0.1, 1.5, 0.12], [x + sx * 1.4, 0.8, zf]);
    part(THREE, parent, geos.body, inkMat, [0.5, 0.1, 0.5], [x + sx * 1.0, 0.025, z]);
  }
  part(THREE, parent, geos.body, inkMat, [2.9, 0.1, 0.12], [x, 1.55, zf]);
  part(THREE, parent, geos.body, inkMat, [2.9, 0.1, 0.12], [x, 0.1, zf]);

  part(THREE, parent, geos.body, inkMat, [1.84, 1.1, 0.05], [x - 0.12, 0.86, zf + 0.02]);
  part(THREE, parent, geos.body, screenMat, [1.7, 0.98, 0.05], [x - 0.12, 0.86, zf + 0.035]);
  part(THREE, parent, geos.screen, cache.screenMat, [1.56, 0.91, 1], [x - 0.12, 0.86, zf + 0.065]);

  part(THREE, parent, geos.body, inkMat, [0.38, 0.12, 0.07], [x - 1.12, 0.8, zf + 0.02]);
  part(THREE, parent, geos.body, inkMat, [0.12, 0.38, 0.07], [x - 1.12, 0.8, zf + 0.02]);
  part(THREE, parent, geos.knobZ, bodyMat, [0.06, 0.06, 0.09], [x - 1.12, 0.8, zf + 0.02]);
  const pads = [
    part(THREE, parent, geos.knobZ, inkMat, [0.26, 0.26, 0.08], [x + 1.13, 0.68, zf + 0.02]),
    part(THREE, parent, geos.knobZ, inkMat, [0.26, 0.26, 0.08], [x + 0.9, 0.9, zf + 0.02]),
  ];
  for (const p of pads) part(THREE, parent, geos.knobZ, bodyMat, [0.12, 0.12, 0.09], [p.position.x, p.position.y, zf + 0.02]);
  for (const sx of [-0.35, 0.05]) {
    const pill = part(THREE, parent, geos.body, inkMat, [0.24, 0.06, 0.06], [x + sx, 0.24, zf + 0.02]);
    pill.rotation.z = 0.3;
  }
  for (let i = 0; i < 6; i += 1) {
    part(THREE, parent, geos.body, inkMat, [0.07, 0.07, 0.06], [x + 0.96 + (i % 3) * 0.14, 0.34 + Math.floor(i / 3) * 0.14 - 0.12, zf + 0.02]);
  }
  const led = part(THREE, parent, geos.body, inkMat, [0.1, 0.1, 0.07], [x - 1.12, 1.32, zf + 0.02]);
  part(THREE, parent, geos.body, inkMat, [0.34, 0.06, 0.2], [x + 0.85, 1.58, z]);

  part(THREE, parent, geos.body, inkMat, [0.05, 0.55, 0.05], [x + 1.15, 1.8, z - 0.1]);
  const tip = part(THREE, parent, geos.body, inkMat, [0.14, 0.14, 0.14], [x + 1.15, 2.12, z - 0.1]);
  const cart = part(THREE, parent, geos.cart, inkMat, [0.56, 0.45, 0.12], [x - 0.5, 1.7, z - 0.02]);
  part(THREE, cart, geos.body, bodyMat, [0.6, 0.4, 1.1], [0, 0.02, 0.5]);

  part(THREE, parent, geos.body, inkMat, [0.36, 0.7, 0.36], [x + 1.56, ROOT_HUB_Y, z - 0.02]);
  const wheel = part(THREE, parent, geos.gear, inkMat, [0.5, 0.5, 1], [x + 1.62, ROOT_HUB_Y, zf + 0.0]);
  const arm = part(THREE, parent, geos.crank, inkMat, [0.7, 0.7, 0.7], [x + 1.62, ROOT_HUB_Y, zf + 0.1]);
  arm.name = 'manivela-root-crank';
  part(THREE, parent, geos.knobZ, bodyMat, [0.14, 0.14, 0.05], [x + 1.62, ROOT_HUB_Y, zf + 0.18]);
  const knob = part(THREE, parent, geos.knobZ, bodyMat, [0.27, 0.27, 0.12], [x + 1.97, ROOT_HUB_Y, zf + 0.12]);
  part(THREE, knob, geos.knobZ, inkMat, [1.3, 1.3, 0.7], [0, 0, -0.2]);
  knob.name = 'manivela-root-knob';

  for (let i = 0; i < 2; i += 1) {
    const stand = part(THREE, parent, geos.cart, inkMat, [0.36, 0.5, 0.08], [x - 1.3 + i * 0.45, 0.3, z + 0.9]);
    stand.rotation.z = i === 0 ? 0.14 : -0.1;
    part(THREE, stand, geos.body, bodyMat, [0.6, 0.35, 1.1], [0, 0.0, 0.5]);
  }

  rootTick = (tick, error): void => {
    cache.painter.paint(error ? 'broken' : 'root', tick, 0);
    led.visible = error || tick % 4 < 2;
    tip.visible = tick % 2 === 0;
    wheel.rotation.z = -(tick * TAU) / 24;
    cart.position.y = 1.7 + (tick % 12 < 6 ? 0.14 : 0);
    pads[0].position.z = zf + 0.02 - (tick % 6 < 2 ? 0.04 : 0);
    pads[1].position.z = zf + 0.02 - (tick % 6 >= 3 && tick % 6 < 5 ? 0.04 : 0);
  };
  return arm;
}

/**
 * Estante de cartuchos sobre la losa de proyecto: bandeja de tinta, pared trasera con marcas y cartuchos de pie con
 * etiqueta, inclinados de forma determinista.
 *
 * @param w ancho de la losa.
 */
export function buildManivelaCartSlot(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: ManivelaGeos,
  slotMat: ThreeNs.Material,
  cartMat: ThreeNs.Material,
  x: number,
  z: number,
  w: number,
): void {
  const width = Math.max(1.2, w * 0.55);
  part(THREE, parent, geos.body, slotMat, [width, 0.14, 0.7], [x, 0.08, z]);
  part(THREE, parent, geos.body, slotMat, [width, 0.42, 0.06], [x, 0.3, z - 0.34]);
  const n = Math.max(3, Math.min(7, Math.floor(width / 0.42)));
  const gap = width / n;
  for (let i = 0; i < n; i += 1) {
    const cx = x - width / 2 + gap * (i + 0.5);
    const ch = 0.46 + rand(i + x * 3.1) * 0.14;
    part(THREE, parent, geos.pixel, cartMat, [0.08, 0.08, 0.08], [cx, 0.42, z - 0.375]);
    const cart = part(THREE, parent, geos.cart, slotMat, [0.3, ch, 0.09], [cx, 0.15 + ch / 2, z + 0.03]);
    cart.rotation.z = (rand(i * 5 + x) - 0.5) * 0.3;
    part(THREE, cart, geos.body, cartMat, [0.66, 0.36, 1.1], [0, 0.04, 0.5]);
    part(THREE, cart, geos.body, slotMat, [0.4, 0.07, 1.2], [0, 0.05, 0.5]);
  }
}

/**
 * Cables Manivela de reserva: segmentos cortos tipo cadena de píxeles (dashed grueso).
 *
 * @param pts puntos [x, z] del trazado.
 * @param step longitud de cada paso.
 */
export function manivelaWireSegs(pts: readonly [number, number][], step = 0.22): number[] {
  const out: number[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const n = Math.max(2, Math.floor(len / step));
    for (let s = 0; s < n; s += 2) {
      const t0 = s / n;
      const t1 = Math.min(1, (s + 1) / n);
      out.push(
        x0 + (x1 - x0) * t0, 0.08, z0 + (z1 - z0) * t0,
        x0 + (x1 - x0) * t1, 0.08, z0 + (z1 - z0) * t1,
      );
    }
  }
  return out;
}
