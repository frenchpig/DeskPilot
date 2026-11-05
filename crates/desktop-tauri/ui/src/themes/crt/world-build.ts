/**
 * Formas del Mundo CRT: monitores fósforo, mainframe, discos, floppies y cursores bloque.
 * Inspo: VT100/ámbar, gabinetes 80s, cintas y scanlines (no FSN de cubos azules).
 */
import type * as ThreeNs from 'three';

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
}

/** Geometrías compartidas del paisaje CRT (una vez por escena). */
export function createCrtGeos(THREE: Three, own: <T extends { dispose(): void }>(o: T) => T): CrtGeos {
  return {
    stand: own(new THREE.CylinderGeometry(0.16, 0.22, 1, 8)),
    chassis: own(new THREE.BoxGeometry(1, 1, 1)),
    screen: own(new THREE.BoxGeometry(1, 1, 1)),
    led: own(new THREE.BoxGeometry(1, 1, 1)),
    disk: own(new THREE.CylinderGeometry(0.45, 0.45, 0.08, 16)),
    floppy: own(new THREE.BoxGeometry(1, 1, 1)),
    cursor: own(new THREE.BoxGeometry(1, 1, 1)),
    cabinet: own(new THREE.BoxGeometry(1, 1, 1)),
    reel: own(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 10)),
  };
}

/**
 * Coloca las piezas de un monitor CRT según altura y offsets de fallo.
 *
 * @param segs [pedestal, chasis, pantalla].
 * @param cap barra LED superior.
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
  const standH = Math.max(0.18, h * 0.22);
  const bodyH = Math.max(0.35, h * 0.62);
  const screenH = bodyH * 0.78;
  const o0 = off[0] ?? [0, 0, 0, 0];
  const o1 = off[1] ?? [0, 0, 0, 0];
  const o2 = off[2] ?? [0, 0, 0, 0];

  segs[0].scale.set(1, standH, 1);
  segs[0].position.set(o0[0], standH / 2 + o0[1], o0[2]);
  segs[0].rotation.z = o0[3];

  segs[1].scale.set(1.2, bodyH, 0.72);
  segs[1].position.set(o1[0], standH + bodyH / 2 + o1[1], -0.06 + o1[2]);
  segs[1].rotation.z = o1[3];

  segs[2].scale.set(0.98, screenH, 0.07);
  segs[2].position.set(o2[0], standH + bodyH * 0.52 + o2[1], 0.34 + o2[2]);
  segs[2].rotation.z = o2[3];

  cap.scale.set(0.7, 0.07, 0.18);
  cap.position.set(o2[0] * 0.3, standH + bodyH + 0.06 + o2[1], -0.06);
  cap.rotation.z = o2[3] * 0.5;

  outline.scale.set(1.05, screenH + 0.08, 0.12);
  outline.position.set(o2[0], standH + bodyH * 0.52 + o2[1], 0.34 + o2[2]);
}

/**
 * Apila platos de disco sobre la losa de un proyecto.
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
    m.position.set(x + (i - (count - 1) / 2) * 0.08, 0.12 + i * 0.09, z);
    m.rotation.y = i * 0.35;
    parent.add(m);
    out.push(m);
  }
  return out;
}

/**
 * Gabinete mainframe en la raíz del árbol (pilas + bobinas laterales).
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
  const cabinet = new THREE.Mesh(geos.cabinet, bodyMat);
  cabinet.scale.set(1.1, 1.6, 0.7);
  cabinet.position.set(x, 0.8, z);
  parent.add(cabinet);

  for (let i = 0; i < 4; i += 1) {
    const bay = new THREE.Mesh(geos.screen, accentMat);
    bay.scale.set(0.85, 0.12, 0.06);
    bay.position.set(x, 0.35 + i * 0.32, z + 0.36);
    parent.add(bay);
  }

  for (const side of [-1, 1]) {
    const reel = new THREE.Mesh(geos.reel, accentMat);
    reel.scale.set(1.4, 1, 1.4);
    reel.rotation.x = Math.PI / 2;
    reel.position.set(x + side * 0.72, 1.15, z);
    parent.add(reel);
  }
}
