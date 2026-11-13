/**
 * Cables del Mundo TUI: líneas de celdas («─ ─ ─» / «│») con nodos «┼» en los quiebros y un destello de chevrones
 * que recorre cada camino del shell al proyecto y a las sesiones. Con trabajo el flujo se acelera; con fallo se
 * congela en rojo y las celdas parpadean como ruido de línea; en reposo queda estático.
 */
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { rand } from './world-tex.ts';

/** Separación entre celdas y longitud de cada una (unidades de mundo). */
const STEP = 0.22;
const CELL_LEN = 0.15;
const CELL_THICK = 0.05;
const NODE = 0.11;
const Y = 0.06;
/** Distancia entre destellos y longitud de su cola. */
const PERIOD = 3.2;
const TAIL = 1.1;
const BASE = 0.2;

/**
 * Crea los cables de la piel.
 *
 * @param args grupo del árbol y caminos [x, z].
 * @returns animador de los cables, o `null` si no hay caminos que dibujar.
 */
export function createTuiWires(args: WiresArgs): WiresFx | null {
  const { THREE, own, pal, group, paths } = args;
  const cells: number[] = [];
  const nodes: number[] = [];
  paths.forEach((pts, pi) => {
    let s = 0;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 1e-4) continue;
      const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
      for (let d = STEP / 2; d < len; d += STEP) {
        cells.push(x0 + ((x1 - x0) * d) / len, z0 + ((z1 - z0) * d) / len, s + d, alongX ? 1 : 0, pi);
      }
      nodes.push(x1, z1, s + len, i === pts.length - 2 ? 1.6 : 1, pi);
      s += len;
    }
  });
  const count = (cells.length + nodes.length) / 5;
  if (count === 0) return null;

  const geo = own(new THREE.BoxGeometry(1, 1, 1));
  const mat = own(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const dist = new Float32Array(count);
  const phase = new Float32Array(count);
  let n = 0;
  for (let i = 0; i < cells.length; i += 5, n += 1) {
    const sx = cells[i + 3] ? CELL_LEN : CELL_THICK;
    const sz = cells[i + 3] ? CELL_THICK : CELL_LEN;
    mesh.setMatrixAt(n, m4.compose(pos.set(cells[i], Y, cells[i + 1]), quat, scl.set(sx, 0.035, sz)));
    dist[n] = cells[i + 2];
    phase[n] = cells[i + 4];
  }
  for (let i = 0; i < nodes.length; i += 5, n += 1) {
    const k = nodes[i + 3];
    mesh.setMatrixAt(n, m4.compose(pos.set(nodes[i], Y + 0.02, nodes[i + 1]), quat, scl.set(NODE * k, 0.07 * k, NODE * k)));
    dist[n] = nodes[i + 2];
    phase[n] = nodes[i + 4];
  }
  mesh.setColorAt(0, new THREE.Color(0xffffff));
  group.add(mesh);
  own(mesh);

  const col = new THREE.Color();
  const base = new THREE.Color(pal.wire);
  const errCol = new THREE.Color(pal.moodAccent.error);
  const nodeFrom = cells.length / 5;
  let err = 0;
  let last = 0;
  let head = 0;
  return {
    frame(t, error, busy, calm) {
      const dt = Math.min(0.1, Math.max(0, t - last));
      last = t;
      err += ((error ? 1 : 0) - err) * (1 - Math.exp(-dt * 4));
      if (!calm && !error) head += dt * (1.4 + Math.min(1, busy / 3) * 2.6);
      const tick = Math.floor(t * 6);
      for (let i = 0; i < count; i += 1) {
        let level = BASE;
        if (calm) level = 0.5;
        else if (error) level = BASE + (rand(i * 1.7 + tick) > 0.92 ? 0.55 : 0);
        else {
          const d = (head - dist[i] + phase[i] * 0.9) % PERIOD;
          const pos01 = d < 0 ? d + PERIOD : d;
          level = pos01 < TAIL ? BASE + (1 - BASE) * (1 - pos01 / TAIL) : BASE;
        }
        if (i >= nodeFrom) level = Math.max(level, 0.45);
        mesh.setColorAt(i, col.copy(base).lerp(errCol, err).multiplyScalar(level));
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}
