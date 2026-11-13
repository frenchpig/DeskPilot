/**
 * Cables del Mundo Glass: fibras de cristal planas (cinta azul translúcida con alma clara) con conectores en cada
 * vértice. Por ellas viajan paquetes de luz con cola: los de ida (lima al trabajar) llevan el prompt a la torre y los de
 * vuelta (azules) traen la respuesta. En reposo gotean despacio en azul; en fallo se tiñen de rojo y se detienen
 * parpadeando; en reposo de movimiento (`calm`) quedan quietos repartidos por el trazado.
 */
import type * as ThreeNs from 'three';
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { G, MOOD_COLOR, type Mood } from './world-core.ts';
import { pointOnTrail, trailOf, wrap01, type Path, type TrailPoint } from './world-path.ts';

type Three = typeof ThreeNs;

const Y = 0.036;
const RIBBON_W = 0.1;
const CORE_W = 0.028;
const PER_PATH = 2;
const TAIL = 3;
const TAIL_GAP = 0.1;
const TAIL_SCALE = [1, 0.7, 0.45] as const;
const SPEED: Readonly<Record<Mood, number>> = { idle: 0.4, busy: 1.3, waiting: 0.25, error: 0 };

/** Segmentos únicos de todos los caminos (los troncos comunes se dibujan una sola vez). */
function uniqueSegments(paths: readonly Path[]): [number, number, number, number][] {
  const seen = new Set<string>();
  const out: [number, number, number, number][] = [];
  for (const pts of paths) {
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const a = `${Math.round(x0 * 50)},${Math.round(z0 * 50)}`;
      const b = `${Math.round(x1 * 50)},${Math.round(z1 * 50)}`;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([x0, z0, x1, z1]);
    }
  }
  return out;
}

/** Geometría de cintas planas: un cuadrilátero por segmento con ligera prolongación en los extremos. */
function ribbons(THREE: Three, segs: readonly [number, number, number, number][], width: number): ThreeNs.BufferGeometry {
  const pos = new Float32Array(segs.length * 12);
  const idx: number[] = [];
  segs.forEach(([x0, z0, x1, z1], i) => {
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const dx = (x1 - x0) / len;
    const dz = (z1 - z0) / len;
    const nx = -dz * (width / 2);
    const nz = dx * (width / 2);
    const ex = dx * (width / 2);
    const ez = dz * (width / 2);
    pos.set([x0 - ex + nx, Y, z0 - ez + nz, x0 - ex - nx, Y, z0 - ez - nz, x1 + ex - nx, Y, z1 + ez - nz, x1 + ex + nx, Y, z1 + ez + nz], i * 12);
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

/**
 * Construye los cables.
 *
 * @param args three, registro de recursos, grupo del árbol y caminos [x, z].
 * @returns animador de los cables, o `null` si no hay trazado.
 */
export function createGlassWires({ THREE, own, group, paths }: WiresArgs): WiresFx | null {
  const segs = uniqueSegments(paths);
  if (segs.length === 0) return null;

  const ribbonMat = own(new THREE.MeshBasicMaterial({ color: G.blue, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
  const coreMat = own(new THREE.MeshBasicMaterial({ color: G.white, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
  const ribbon = new THREE.Mesh(own(ribbons(THREE, segs, RIBBON_W)), ribbonMat);
  const core = new THREE.Mesh(own(ribbons(THREE, segs, CORE_W)), coreMat);
  core.position.y = 0.002;
  ribbon.renderOrder = 1;
  core.renderOrder = 2;
  group.add(ribbon, core);

  const nodeKeys = new Set<string>();
  const nodes: [number, number][] = [];
  for (const pts of paths) {
    for (const [x, z] of pts) {
      const key = `${Math.round(x * 50)},${Math.round(z * 50)}`;
      if (nodeKeys.has(key)) continue;
      nodeKeys.add(key);
      nodes.push([x, z]);
    }
  }
  const nodeMat = own(new THREE.MeshBasicMaterial({ color: G.blue }));
  const nodeMesh = new THREE.InstancedMesh(own(new THREE.CylinderGeometry(0.085, 0.085, 0.024, 18)), nodeMat, nodes.length);
  const capMesh = new THREE.InstancedMesh(own(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 14)), own(new THREE.MeshBasicMaterial({ color: G.white })), nodes.length);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  nodes.forEach(([x, z], i) => {
    nodeMesh.setMatrixAt(i, m4.compose(pos.set(x, Y + 0.002, z), quat, scl));
    capMesh.setMatrixAt(i, m4.compose(pos.set(x, Y + 0.012, z), quat, scl));
  });
  for (const m of [nodeMesh, capMesh]) {
    m.frustumCulled = false;
    own(m);
    group.add(m);
  }

  const trails = paths.map((p) => trailOf(p));
  const count = trails.length * PER_PATH * TAIL;
  const packets = new THREE.InstancedMesh(own(new THREE.SphereGeometry(1, 10, 8)), own(new THREE.MeshBasicMaterial({ color: 0xffffff })), count);
  packets.frustumCulled = false;
  packets.renderOrder = 3;
  own(packets);
  group.add(packets);
  const col = new THREE.Color();
  const pt: TrailPoint = { x: 0, z: 0, heading: 0 };

  let last = -1;
  let clock = 0;
  let shown: Mood | null = null;

  /** Tiñe fibra, conectores y paquetes según el estado (solo cuando cambia). */
  const tint = (mood: Mood): void => {
    ribbonMat.color.setHex(mood === 'error' ? G.red : G.blue);
    nodeMat.color.setHex(mood === 'error' ? G.red : G.blue);
    for (let p = 0; p < trails.length; p += 1) {
      for (let k = 0; k < PER_PATH; k += 1) {
        const go = k % 2 === 0;
        const hex = mood === 'error' ? G.red : go ? MOOD_COLOR[mood] : mood === 'busy' ? G.blue300 : G.lilac;
        for (let j = 0; j < TAIL; j += 1) packets.setColorAt((p * PER_PATH + k) * TAIL + j, col.setHex(hex));
      }
    }
    if (packets.instanceColor) packets.instanceColor.needsUpdate = true;
  };

  /** Coloca cada paquete y su cola según el reloj de viaje. */
  const place = (t: number, mood: Mood, calm: boolean): void => {
    const blink = mood === 'error' && !calm ? (Math.floor(t * 3) % 2 === 0 ? 1 : 0.45) : 1;
    const base = mood === 'busy' ? 0.085 : 0.062;
    trails.forEach((tr, p) => {
      const dus = TAIL_GAP / Math.max(0.2, tr.len);
      for (let k = 0; k < PER_PATH; k += 1) {
        const go = k % 2 === 0;
        const phase = (p * 0.37 + k * 0.5) % 1;
        const u0 = wrap01((clock / Math.max(0.2, tr.len)) + phase);
        for (let j = 0; j < TAIL; j += 1) {
          const u = wrap01(u0 - j * dus);
          pointOnTrail(tr, go ? u : 1 - u, pt);
          const s = base * TAIL_SCALE[j] * blink;
          packets.setMatrixAt((p * PER_PATH + k) * TAIL + j, m4.compose(pos.set(pt.x, Y + 0.03, pt.z), quat, scl.setScalar(s)));
        }
      }
    });
    packets.instanceMatrix.needsUpdate = true;
    scl.set(1, 1, 1);
  };

  return {
    frame(t, error, busy, calm) {
      const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, t - last));
      last = t;
      const mood: Mood = error ? 'error' : busy > 0 ? 'busy' : 'idle';
      if (mood !== shown) {
        shown = mood;
        tint(mood);
      }
      if (!calm) clock += dt * SPEED[mood] * (1 + Math.min(busy, 4) * 0.15);
      place(t, mood, calm);
    },
  };
}
