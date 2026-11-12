/**
 * Formas Turbo Azul: ventanas Turbo Vision con marco doble, sombra dura y pantallas vivas en texturas de píxeles.
 * Inspiración: Turbo Pascal 7 / Norton Commander. Aquí viven las geometrías, el reparto de piezas de cada torre-ventana,
 * el IDE raíz (editor + Watch + Output) y los paneles de proyecto; el dibujo del contenido está en `world-ide.ts` y
 * `world-window.ts`, y la animación de las torres en `world-tower.ts`.
 */
import type * as ThreeNs from 'three';
import { IDE_PX, OUTPUT_PX, PANEL_PX_PER_UNIT, PANEL_ROWS, WATCH_PX, drawIde, drawOutput, drawPanel, drawWatch } from './world-ide.ts';
import { liveMaterial, resetLive } from './world-live.ts';
import { WIN_PX_PER_UNIT } from './world-window.ts';

type Three = typeof ThreeNs;

export interface TurboGeos {
  panel: ThreeNs.BufferGeometry;
  frame: ThreeNs.BufferGeometry;
  title: ThreeNs.BufferGeometry;
  shadow: ThreeNs.BufferGeometry;
  cursor: ThreeNs.BufferGeometry;
  button: ThreeNs.BufferGeometry;
  /** Plano unidad para las pantallas con textura. */
  plane: ThreeNs.BufferGeometry;
}

/** Ancho de la ventana de una torre. */
export const TURBO_WIN_W = 1.35;
/** Fondo del cuerpo de la ventana de una torre. */
export const TURBO_WIN_D = 0.12;
const TITLE_H = 0.14;
const CLOSE_X = -0.58;
const CLOSE_DROP = 3.5 / WIN_PX_PER_UNIT;

/** Alto del cuerpo de la ventana para una altura de torre dada. */
export function turboBodyH(h: number): number {
  return Math.max(0.55, h * 0.9);
}

/** Geometrías compartidas del paisaje Turbo; al liberarse la escena también se liberan las pantallas vivas. */
export function createTurboGeos(THREE: Three, own: <T extends { dispose(): void }>(o: T) => T): TurboGeos {
  own({ dispose: resetLive });
  return {
    panel: own(new THREE.BoxGeometry(1, 1, 1)),
    frame: own(new THREE.BoxGeometry(1, 1, 1)),
    title: own(new THREE.BoxGeometry(1, 1, 1)),
    shadow: own(new THREE.BoxGeometry(1, 1, 1)),
    cursor: own(new THREE.BoxGeometry(1, 1, 1)),
    button: own(new THREE.BoxGeometry(1, 1, 1)),
    plane: own(new THREE.PlaneGeometry(1, 1)),
  };
}

/**
 * Torre = ventana de diálogo: sombra dura, cuerpo, barra de título (oculta salvo al desprenderse en fallo) y
 * botón de cierre [■] que hace de luz de estado. La cara con textura la pone `world-tower.ts` siguiendo el cuerpo.
 *
 * @param segs [sombra, cuerpo, barra de título].
 * @param cap botón de cierre.
 * @param off desplazamientos de fallo por pieza [x, y, z, giro].
 */
export function layoutTurboWindow(
  segs: ThreeNs.Mesh[],
  cap: ThreeNs.Mesh,
  outline: ThreeNs.Object3D,
  h: number,
  off: number[][],
): void {
  const o0 = off[0] ?? [0, 0, 0, 0];
  const o1 = off[1] ?? [0, 0, 0, 0];
  const o2 = off[2] ?? [0, 0, 0, 0];
  const bodyH = turboBodyH(h);
  const w = TURBO_WIN_W;
  const d = TURBO_WIN_D;

  segs[0].scale.set(w, bodyH, d);
  segs[0].position.set(0.12 + o0[0], bodyH / 2 - 0.08 + o0[1], -0.06 + o0[2]);
  segs[0].rotation.z = o0[3];

  segs[1].scale.set(w, bodyH, d);
  segs[1].position.set(o1[0], bodyH / 2 + o1[1], o1[2]);
  segs[1].rotation.z = o1[3];

  segs[2].scale.set(w * 0.98, TITLE_H, d * 0.5);
  segs[2].position.set(o2[0], bodyH - TITLE_H / 2 + o2[1], -0.02 + o2[2]);
  segs[2].rotation.z = o2[3];

  const cy = bodyH / 2 - CLOSE_DROP;
  const sin = Math.sin(o1[3]);
  const cos = Math.cos(o1[3]);
  cap.scale.set(0.11, 0.1, 0.04);
  cap.position.set(CLOSE_X * cos - cy * sin + o1[0], bodyH / 2 + CLOSE_X * sin + cy * cos + o1[1], 0.09 + o1[2]);
  cap.rotation.z = o1[3];

  outline.scale.set(w + 0.06, bodyH + 0.06, d + 0.04);
  outline.position.set(0, bodyH / 2, 0);
}

interface Slot {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
}

/** Pantalla con textura viva sobre una caja: sombra dura, cuerpo y plano con el contenido. */
function addScreen(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: TurboGeos,
  shadowMat: ThreeNs.Material,
  bodyMat: ThreeNs.Material,
  screen: ThreeNs.Material,
  r: Slot,
): void {
  const shadow = new THREE.Mesh(geos.shadow, shadowMat);
  shadow.scale.set(r.w, r.h, r.d);
  shadow.position.set(r.x + 0.14, r.y - 0.09, r.z - 0.06);
  const body = new THREE.Mesh(geos.panel, bodyMat);
  body.scale.set(r.w, r.h, r.d);
  body.position.set(r.x, r.y, r.z);
  const face = new THREE.Mesh(geos.plane, screen);
  face.scale.set(r.w, r.h, 1);
  face.position.set(r.x, r.y, r.z + r.d / 2 + 0.002);
  parent.add(shadow, body, face);
}

/**
 * IDE raíz: editor TURBO.PAS con menú, código y barra de F-teclas; ventanas Watch y Output delante y zócalo escalonado.
 * Las pantallas se registran en `world-live.ts` y se repintan a pasos.
 */
export function buildTurboIde(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: TurboGeos,
  shadowMat: ThreeNs.Material,
  bodyMat: ThreeNs.Material,
  titleMat: ThreeNs.Material,
  accentMat: ThreeNs.Material,
  x: number,
  z: number,
): void {
  resetLive();
  const plinths: [Slot, ThreeNs.Material][] = [
    [{ x, y: 0.04, z: z + 0.3, w: 4.0, h: 0.08, d: 0.9 }, accentMat],
    [{ x, y: 0.12, z: z + 0.45, w: 3.7, h: 0.08, d: 0.6 }, titleMat],
  ];
  for (const [s, mat] of plinths) {
    const slab = new THREE.Mesh(geos.panel, mat);
    slab.scale.set(s.w, s.h, s.d);
    slab.position.set(s.x, s.y, s.z);
    parent.add(slab);
  }
  const main = liveMaterial(THREE, IDE_PX.w, IDE_PX.h, 1, drawIde);
  addScreen(THREE, parent, geos, shadowMat, bodyMat, main, { x, y: 1.25, z, w: 3.6, h: 2.0, d: 0.22 });
  const watch = liveMaterial(THREE, WATCH_PX.w, WATCH_PX.h, 2, drawWatch);
  addScreen(THREE, parent, geos, shadowMat, bodyMat, watch, { x: x + 1.55, y: 0.78, z: z + 0.62, w: 1.3, h: 0.975, d: 0.1 });
  const output = liveMaterial(THREE, OUTPUT_PX.w, OUTPUT_PX.h, 1, drawOutput);
  addScreen(THREE, parent, geos, shadowMat, bodyMat, output, { x: x - 1.55, y: 0.74, z: z + 0.62, w: 1.4, h: 0.97, d: 0.1 });
}

/** Panel de proyecto estilo Norton Commander: dos columnas de ficheros con selección animada. */
export function buildTurboPanel(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: TurboGeos,
  shadowMat: ThreeNs.Material,
  bodyMat: ThreeNs.Material,
  _titleMat: ThreeNs.Material,
  x: number,
  z: number,
  w: number,
): void {
  const width = Math.max(1.5, w * 0.6);
  const px = Math.round(width * PANEL_PX_PER_UNIT);
  const seed = x * 0.37 + 1;
  const screen = liveMaterial(THREE, px, PANEL_ROWS, 8, (g, step, ctx) => drawPanel(g, px, step, ctx, seed));
  const height = PANEL_ROWS / PANEL_PX_PER_UNIT;
  addScreen(THREE, parent, geos, shadowMat, bodyMat, screen, { x, y: 0.16 + height / 2, z, w: width, h: height, d: 0.14 });
}

/** Cables de reserva = líneas ASCII discontinuas (guiones); los cables animados salen de `world-wires.ts`. */
export function turboWireSegs(pts: readonly [number, number][], step = 0.2): number[] {
  const out: number[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const n = Math.max(2, Math.floor(len / step));
    for (let s = 0; s < n; s += 2) {
      const t0 = s / n;
      const t1 = Math.min(1, (s + 0.7) / n);
      out.push(
        x0 + (x1 - x0) * t0, 0.06, z0 + (z1 - z0) * t0,
        x0 + (x1 - x0) * t1, 0.06, z0 + (z1 - z0) * t1,
      );
    }
  }
  return out;
}
