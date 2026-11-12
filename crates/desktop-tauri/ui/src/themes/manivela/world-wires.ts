/**
 * Cables del Mundo Manivela: cinta de píxeles de tinta que marcha a saltos, engranajes en cada codo que giran un
 * diente por paso y cartuchos que viajan por la cinta cuando hay trabajo. En fallo todo se agranda y se frena.
 */
import type * as ThreeNs from 'three';
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { gearGeometry, TAU, type Three } from './world-bits.ts';

const STEP = 0.3;
const PACKET_EVERY = 10;
const FPS_BUSY = 6;
const FPS_IDLE = 1.5;
const FPS_ERROR_SCALE = 0.35;

/** Puntos muestreados de todos los caminos: coordenadas, ángulo local y rangos por camino. */
interface Samples {
  x: Float32Array;
  z: Float32Array;
  a: Float32Array;
  start: number[];
  count: number[];
  total: number;
}

/** Muestrea cada camino cada `STEP` unidades; el último punto de cada camino queda en su extremo. */
function sample(paths: WiresArgs['paths']): Samples {
  let total = 0;
  for (const pts of paths) {
    for (let i = 0; i < pts.length - 1; i += 1) total += Math.max(1, Math.floor(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) / STEP));
    total += 1;
  }
  const s: Samples = { x: new Float32Array(total), z: new Float32Array(total), a: new Float32Array(total), start: [], count: [], total };
  let k = 0;
  for (const pts of paths) {
    s.start.push(k);
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const n = Math.max(1, Math.floor(Math.hypot(x1 - x0, z1 - z0) / STEP));
      for (let j = 0; j < n; j += 1) {
        s.x[k] = x0 + ((x1 - x0) * j) / n;
        s.z[k] = z0 + ((z1 - z0) * j) / n;
        s.a[k] = Math.atan2(-(z1 - z0), x1 - x0);
        k += 1;
      }
    }
    const last = pts[pts.length - 1];
    s.x[k] = last[0];
    s.z[k] = last[1];
    s.a[k] = k > s.start[s.start.length - 1] ? s.a[k - 1] : 0;
    k += 1;
    s.count.push(k - s.start[s.start.length - 1]);
  }
  return s;
}

/** Malla instanciada de cajas, registrada para liberarse con el árbol. */
function boxes(THREE: Three, own: WiresArgs['own'], group: ThreeNs.Object3D, geo: ThreeNs.BufferGeometry, color: number, n: number): ThreeNs.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, own(new THREE.MeshBasicMaterial({ color })), Math.max(1, n));
  mesh.frustumCulled = false;
  mesh.count = n;
  group.add(mesh);
  return own(mesh);
}

/**
 * Crea los cables Manivela.
 *
 * @param args three, registro de recursos, paleta, grupo del árbol y caminos [x, z].
 * @returns animador de los cables, o `null` si no hay caminos.
 */
export function createManivelaWires(args: WiresArgs): WiresFx | null {
  const { THREE, own, pal, group, paths } = args;
  const s = sample(paths.filter((p) => p.length > 1));
  if (s.total < 2) return null;
  const ink = pal.wire;
  const paper = pal.plaza;
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const evens = boxes(THREE, own, group, box, ink, Math.ceil(s.total / 2));
  const odds = boxes(THREE, own, group, box, ink, Math.floor(s.total / 2));
  const o = new THREE.Object3D();
  let bigChain: boolean | null = null;

  /** Escribe los píxeles de la cinta con el tamaño normal o el grande del fallo. */
  const writeChain = (big: boolean): void => {
    const size = big ? 0.16 : 0.1;
    for (let i = 0; i < s.total; i += 1) {
      o.position.set(s.x[i], 0.07, s.z[i]);
      o.rotation.set(0, s.a[i], 0);
      o.scale.set(size * 1.3, size, size);
      o.updateMatrix();
      (i % 2 === 0 ? evens : odds).setMatrixAt(i >> 1, o.matrix);
    }
    evens.instanceMatrix.needsUpdate = true;
    odds.instanceMatrix.needsUpdate = true;
  };

  const packets: { path: number; k: number }[] = [];
  s.start.forEach((_, p) => {
    const n = Math.floor(s.count[p] / PACKET_EVERY);
    for (let k = 0; k < Math.max(1, n); k += 1) packets.push({ path: p, k: n > 0 ? k / Math.max(1, n) : 0.5 });
  });
  const carts = boxes(THREE, own, group, box, ink, packets.length);
  const labels = boxes(THREE, own, group, box, paper, packets.length);

  const nodes: { x: number; z: number; dir: number }[] = [];
  paths.forEach((pts) => pts.forEach(([x, z], i) => nodes.push({ x, z, dir: (i % 2) * 2 - 1 })));
  const gearGeo = own(gearGeometry(THREE, 8, 0.05));
  gearGeo.rotateX(-Math.PI / 2);
  const gears = boxes(THREE, own, group, gearGeo, ink, nodes.length);

  /** Coloca cartuchos y engranajes para el paso `tick`. */
  const place = (tick: number, big: boolean): void => {
    const sc = big ? 1.5 : 1;
    packets.forEach((pk, i) => {
      const n = s.count[pk.path];
      const idx = s.start[pk.path] + ((Math.floor(pk.k * n) + tick) % n);
      o.position.set(s.x[idx], 0.14 * sc, s.z[idx]);
      o.rotation.set(0, s.a[idx], 0);
      o.scale.set(0.34 * sc, 0.16 * sc, 0.22 * sc);
      o.updateMatrix();
      carts.setMatrixAt(i, o.matrix);
      o.position.y = 0.235 * sc;
      o.scale.set(0.2 * sc, 0.03, 0.12 * sc);
      o.updateMatrix();
      labels.setMatrixAt(i, o.matrix);
    });
    nodes.forEach((nd, i) => {
      o.position.set(nd.x, 0.06, nd.z);
      o.rotation.set(0, nd.dir * tick * (TAU / 8), 0);
      o.scale.set(0.3 * sc, 0.12, 0.3 * sc);
      o.updateMatrix();
      gears.setMatrixAt(i, o.matrix);
    });
    carts.instanceMatrix.needsUpdate = true;
    labels.instanceMatrix.needsUpdate = true;
    gears.instanceMatrix.needsUpdate = true;
  };

  let clock = 0;
  let last = -1;
  let lastT = 0;
  writeChain(false);
  bigChain = false;
  place(0, false);

  return {
    frame(t: number, error: boolean, busy: number, calm: boolean): void {
      const dt = Math.min(0.1, Math.max(0, t - lastT));
      lastT = t;
      if (calm) return;
      clock += dt * (busy > 0 ? FPS_BUSY + Math.min(busy, 4) : FPS_IDLE) * (error ? FPS_ERROR_SCALE : 1);
      const tick = Math.floor(clock);
      if (error !== bigChain) {
        bigChain = error;
        writeChain(error);
        place(tick, error);
      }
      if (tick === last) return;
      last = tick;
      const on = tick % 2 === 0;
      evens.position.y = on ? 0.04 : 0;
      odds.position.y = on ? 0 : 0.04;
      place(tick, error);
    },
  };
}
