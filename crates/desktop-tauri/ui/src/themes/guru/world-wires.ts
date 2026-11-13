/**
 * Cables de Gurú: líneas de «hormigas» como el borde de selección del Workbench. Una fila de guiones blancos y negros
 * recorre cada camino y avanza a pasos (lento en reposo, más rápido con sesiones trabajando); por encima viajan
 * paquetes naranjas (tres guiones) mientras hay trabajo. En fallo el cable se queda quieto en rojo y negro. Los
 * vértices llevan un nodo cuadrado. Una sola malla instanciada para todo el trazado.
 */
import type * as ThreeNs from 'three';
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { GURU, STEPS_PER_SEC, rand } from './world-tex.ts';

const DASH_STEP = 0.24;
const DASH_LEN = 0.15;
const DASH_Y = 0.06;
const PACKET_PERIOD = 18;
const PACKET_LEN = 3;

export interface Cell {
  path: number;
  idx: number;
  node: boolean;
}

/**
 * Color de un guion según su distancia al paquete y la fase de las hormigas.
 *
 * @param c celda del cable.
 * @param head paso de reloj de las hormigas.
 * @param packetHead cabeza del paquete (o -1 si no hay trabajo).
 * @param off desfase del paquete en este camino.
 * @param error el mundo está en fallo.
 * @returns color de la paleta.
 */
export function dashColor(c: Cell, head: number, packetHead: number, off: number, error: boolean): number {
  if (c.node) return error ? GURU.red : GURU.white;
  if (error) return (c.idx >> 1) % 2 === 0 ? GURU.red : GURU.black;
  if (packetHead >= 0) {
    const d = (((packetHead + off - c.idx) % PACKET_PERIOD) + PACKET_PERIOD) % PACKET_PERIOD;
    if (d < PACKET_LEN) return GURU.orange;
  }
  return ((c.idx + head) >> 1) % 2 === 0 ? GURU.white : GURU.black;
}

/**
 * @param args three, registro de recursos, grupo del árbol y caminos [x, z].
 * @returns animador de los cables, o `null` si no hay trazado.
 */
export function createGuruWires({ THREE, own, group, paths }: WiresArgs): WiresFx | null {
  const cells: Cell[] = [];
  const mats: ThreeNs.Matrix4[] = [];
  const seen = new Set<string>();
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const axis = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  /** Añade una celda salvo que ya haya otra en el mismo punto (los troncos comunes se dibujan una vez). */
  const push = (px: number, pz: number, yaw: number, len: number, thick: number, high: number, cell: Cell): void => {
    const key = `${Math.round(px * 20)},${Math.round(pz * 20)},${cell.node ? 1 : 0}`;
    if (seen.has(key)) return;
    seen.add(key);
    quat.setFromAxisAngle(axis, yaw);
    mats.push(m4.compose(pos.set(px, DASH_Y, pz), quat, scl.set(len, high, thick)).clone());
    cells.push(cell);
  };

  paths.forEach((pts, pi) => {
    let idx = 0;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const n = Math.max(1, Math.floor(Math.hypot(x1 - x0, z1 - z0) / DASH_STEP));
      const yaw = -Math.atan2(z1 - z0, x1 - x0);
      for (let s = 0; s < n; s += 1) {
        const u = (s + 0.5) / n;
        push(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, yaw, DASH_LEN, 0.07, 0.03, { path: pi, idx, node: false });
        idx += 1;
      }
    }
    pts.forEach(([nx, nz]) => push(nx, nz, 0, 0.17, 0.17, 0.06, { path: pi, idx: 0, node: true }));
  });
  if (cells.length === 0) return null;

  const mesh = own(new THREE.InstancedMesh(own(new THREE.BoxGeometry(1, 1, 1)), own(new THREE.MeshBasicMaterial({ color: GURU.white, fog: false })), cells.length));
  mesh.frustumCulled = false;
  mats.forEach((m, i) => mesh.setMatrixAt(i, m));
  const col = new THREE.Color();
  const offsets = paths.map((_, i) => Math.floor(rand(i + 7) * PACKET_PERIOD));
  group.add(mesh);

  let lastKey = -1;

  /** Colorea cada celda con el paso actual de hormigas y paquetes. */
  const paint = (head: number, packetHead: number, error: boolean): void => {
    cells.forEach((c, i) => mesh.setColorAt(i, col.setHex(dashColor(c, head, packetHead, offsets[c.path], error))));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  paint(0, -1, false);

  return {
    frame(t, error, busy, calm) {
      const rate = STEPS_PER_SEC * (busy > 0 ? 0.6 + Math.min(busy, 3) * 0.2 : 0.25);
      const head = calm || error ? 0 : Math.floor(t * rate);
      const packetHead = calm || error || busy <= 0 ? -1 : head;
      const key = head * 4 + (packetHead >= 0 ? 2 : 0) + (error ? 1 : 0);
      if (key === lastKey) return;
      lastKey = key;
      paint(head, packetHead, error);
    },
  };
}
