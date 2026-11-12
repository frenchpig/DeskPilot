/**
 * Formas del Mundo CRT: monitores de fósforo con carcasa y tubo abombado, mainframe de cintas, pilas de discos,
 * disquetes y cursores bloque. Las geometrías se comparten por escena; el detalle animado por torre vive en `world-tower.ts`.
 */
import type * as ThreeNs from 'three';
import {
  bezelBottomGeometry, bezelTopGeometry, chassisGeometry, CRT_SCREEN_W, diskGeometry, floppyGeometry, glassGeometry, standGeometry,
} from './world-geo.ts';
import { addCrtAnimator, assembleMainframe, createMainframeKit, type MainframeKit } from './world-mainframe.ts';

type Three = typeof ThreeNs;

export interface CrtGeos {
  stand: ThreeNs.BufferGeometry;
  chassis: ThreeNs.BufferGeometry;
  screen: ThreeNs.BufferGeometry;
  led: ThreeNs.BufferGeometry;
  disk: ThreeNs.BufferGeometry;
  floppy: ThreeNs.BufferGeometry;
  cursor: ThreeNs.BufferGeometry;
  cabinet: ThreeNs.BufferGeometry;
  reel: ThreeNs.BufferGeometry;
  bezelBottom: ThreeNs.BufferGeometry;
  bezelTop: ThreeNs.BufferGeometry;
  mainframe: MainframeKit;
}

let shared: CrtGeos | null = null;

/** Geometrías de la escena CRT activa (las usa la piel de torre); `null` si aún no se crearon. */
export function crtSharedGeos(): CrtGeos | null {
  return shared;
}

/** Geometrías compartidas del paisaje CRT (una vez por escena). */
export function createCrtGeos(THREE: Three, own: <T extends { dispose(): void }>(o: T) => T): CrtGeos {
  const mainframe = createMainframeKit(THREE, own);
  shared = {
    stand: own(standGeometry(THREE)),
    chassis: own(chassisGeometry(THREE)),
    screen: own(glassGeometry(THREE)),
    led: own(new THREE.BoxGeometry(1, 1, 1)),
    disk: own(diskGeometry(THREE)),
    floppy: own(floppyGeometry(THREE)),
    cursor: own(new THREE.BoxGeometry(1, 1, 1)),
    cabinet: mainframe.shell,
    reel: mainframe.reel,
    bezelBottom: own(bezelBottomGeometry(THREE)),
    bezelTop: own(bezelTopGeometry(THREE)),
    mainframe,
  };
  return shared;
}

/** Alto del bisel inferior (mandos) y superior (labio) de la carcasa. */
export const CRT_BEZEL_BOTTOM = 0.26;
export const CRT_BEZEL_TOP = 0.1;

/**
 * Coloca las piezas de un monitor CRT según altura y offsets de fallo.
 *
 * @param segs [pedestal, carcasa, cristal del tubo].
 * @param cap tira de estado del bisel.
 * @param outline contorno de selección.
 * @param h altura total de la torre.
 * @param off offsets por segmento [x,y,z,rotZ].
 */
export function layoutCrtMonitor(
  segs: ThreeNs.Mesh[],
  cap: ThreeNs.Mesh,
  outline: ThreeNs.Object3D,
  h: number,
  off: number[][],
): void {
  const standH = Math.max(0.2, h * 0.2);
  const bodyH = Math.max(0.75, h * 0.62);
  const screenH = bodyH - CRT_BEZEL_BOTTOM - CRT_BEZEL_TOP;
  const screenY = standH + CRT_BEZEL_BOTTOM + screenH / 2;
  const o0 = off[0] ?? [0, 0, 0, 0];
  const o1 = off[1] ?? [0, 0, 0, 0];
  const o2 = off[2] ?? [0, 0, 0, 0];

  segs[0].scale.set(1, standH, 1);
  segs[0].position.set(o0[0], o0[1], o0[2]);
  segs[0].rotation.z = o0[3];

  segs[1].scale.set(1, bodyH, 1);
  segs[1].position.set(o1[0], standH + bodyH / 2 + o1[1], -0.06 + o1[2]);
  segs[1].rotation.z = o1[3];

  segs[2].scale.set(CRT_SCREEN_W, screenH, 1);
  segs[2].position.set(o2[0], screenY + o2[1], 0.37 + o2[2]);
  segs[2].rotation.z = o2[3];

  cap.scale.set(0.3, 0.035, 0.02);
  cap.position.set(-0.28 + o1[0], standH + 0.13 + o1[1], 0.425 + o1[2]);
  cap.rotation.z = o1[3];

  outline.scale.set(CRT_SCREEN_W + 0.12, screenH + 0.1, 0.12);
  outline.position.set(o2[0], screenY + o2[1], 0.4 + o2[2]);
}

/**
 * Apila platos de disco sobre la losa de un proyecto: giran al trabajar y se paran en fallo.
 *
 * @returns mallas añadidas (para liberar con el árbol).
 */
export function buildCrtDiskStack(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geo: ThreeNs.BufferGeometry,
  mat: ThreeNs.Material,
  x: number,
  z: number,
  count: number,
): ThreeNs.Mesh[] {
  const out: ThreeNs.Mesh[] = [];
  for (let i = 0; i < count; i += 1) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x + (i - (count - 1) / 2) * 0.05, 0.12 + i * 0.11, z);
    m.rotation.y = i * 0.7;
    parent.add(m);
    out.push(m);
  }
  let spin = 0;
  addCrtAnimator((dt, _t, busy, error, calm) => {
    const target = calm || error ? 0 : 0.5 + Math.min(busy, 4) * 0.5;
    spin += (target - spin) * Math.min(1, dt * 2);
    for (let i = 0; i < out.length; i += 1) out[i].rotation.y += dt * spin * (i % 2 === 0 ? 1 : -1);
  });
  return out;
}

/**
 * Mainframe en la raíz del árbol: armarios de cinta con carretes, consola con luces, ventilador y baliza.
 *
 * @param bodyMat material del cuerpo.
 * @param accentMat material luminoso (`MeshBasicMaterial`).
 */
export function buildCrtMainframe(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: CrtGeos,
  bodyMat: ThreeNs.Material,
  accentMat: ThreeNs.Material,
  x: number,
  z: number,
): void {
  assembleMainframe(THREE, parent, geos.mainframe, bodyMat, accentMat, x, z);
}
