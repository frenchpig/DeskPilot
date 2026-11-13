/**
 * Cables del Mundo Turbo: líneas de caracteres punteadas (─ │) con nodos ■ en los vértices. Por ellas viaja, a pasos,
 * un paquete de «bytes» (blanco, amarillo y cian claro); en fallo el cable se pone rojo y el paquete se congela.
 */
import type * as ThreeNs from 'three';
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { VGA, rand } from './world-pix.ts';

const CELL_STEP = 0.3;
const CELL_LEN = 0.2;
const CELL_Y = 0.07;
const PACKET_PERIOD = 14;
const STEPS_BASE = 6;

interface Cell {
  path: number;
  idx: number;
  node: boolean;
}

/**
 * @param args three, registro de recursos, grupo del árbol y caminos [x, z].
 * @returns animador de los cables, o `null` si no hay trazado.
 */
export function createTurboWires({ THREE, own, group, paths }: WiresArgs): WiresFx | null {
  const cells: Cell[] = [];
  const mats: ThreeNs.Matrix4[] = [];
  const seen = new Set<string>();
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const axis = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  /** Añade una celda si no hay otra en el mismo punto (los troncos comunes se dibujan una vez). */
  const push = (x: number, z: number, yaw: number, len: number, thick: number, cell: Cell): void => {
    const key = `${Math.round(x * 20)},${Math.round(z * 20)},${cell.node ? 1 : 0}`;
    if (seen.has(key)) return;
    seen.add(key);
    quat.setFromAxisAngle(axis, yaw);
    mats.push(m4.compose(pos.set(x, CELL_Y, z), quat, scl.set(len, thick, thick)).clone());
    cells.push(cell);
  };

  paths.forEach((pts, pi) => {
    let idx = 0;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.floor(len / CELL_STEP));
      const yaw = -Math.atan2(z1 - z0, x1 - x0);
      for (let s = 0; s < n; s += 1) {
        const u = (s + 0.5) / n;
        push(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, yaw, CELL_LEN, 0.05, { path: pi, idx, node: false });
        idx += 1;
      }
    }
    pts.forEach(([x, z]) => push(x, z, 0, 0.16, 0.16, { path: pi, idx: 0, node: true }));
  });
  if (cells.length === 0) return null;

  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const mat = own(new THREE.MeshBasicMaterial({ color: VGA.white, fog: false }));
  const mesh = own(new THREE.InstancedMesh(box, mat, cells.length));
  mesh.frustumCulled = false;
  mats.forEach((m, i) => mesh.setMatrixAt(i, m));
  const col = new THREE.Color();
  const offsets = paths.map((_, i) => Math.floor(rand(i + 7) * PACKET_PERIOD));
  group.add(mesh);

  let lastHead = -1;
  let lastError = false;

  /** Colorea cada celda según su distancia al paquete que viaja por su camino. */
  const paint = (head: number, error: boolean, nodeOn: boolean): void => {
    cells.forEach((c, i) => {
      let color: number;
      if (c.node) {
        color = error ? VGA.lred : nodeOn ? VGA.white : VGA.lcyan;
      } else {
        const d = (((head + offsets[c.path] - c.idx) % PACKET_PERIOD) + PACKET_PERIOD) % PACKET_PERIOD;
        if (error) color = d === 0 ? VGA.lred : VGA.red;
        else color = d === 0 ? VGA.white : d === 1 ? VGA.yellow : d === 2 ? VGA.lcyan : VGA.cyan;
      }
      mesh.setColorAt(i, col.setHex(color));
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  paint(0, false, true);

  return {
    frame(t, error, busy, calm) {
      const rate = STEPS_BASE + Math.min(busy, 3) * 2;
      const head = calm || error ? 0 : Math.floor(t * rate);
      const nodeOn = calm || Math.floor(t * 2) % 2 === 0;
      const key = head * 2 + (nodeOn ? 1 : 0);
      if (key === lastHead && error === lastError) return;
      lastHead = key;
      lastError = error;
      paint(head, error, nodeOn);
    },
  };
}
