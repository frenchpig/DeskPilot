/**
 * Cables del Mundo Bitácora: senderos de hilo rojo de «rumores» tendidos en el suelo, con estacas de farolillo cada
 * pocos pasos y cartas selladas que viajan de la raíz a los proyectos y de estos a las sesiones. Al trabajar las
 * cartas corren más deprisa; al fallar se detienen y se enrojecen, el hilo se apaga y los farolillos titilan; con
 * `calm` todo queda quieto.
 */
import type * as ThreeNs from 'three';
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { geoBuilder } from './world-geo.ts';
import { makeTrail, rand, sampleTrail, smoothNoise, type Trail } from './world-logic.ts';
import { glowTexture } from './world-tex.ts';

const THREAD_Y = 0.03;
const THREAD_W = 0.05;
const PIECE = 0.1;
const STAKE_GAP = 1.6;
const NOTE_GAP = 1.4;
const MAX_NOTES = 120;
const SPEED_BASE = 0.55;
const SPEED_BUSY = 0.35;
const NOTE_COLOR = 0xf3e6bd;
const NOTE_ERROR = 0xd86a58;

/** Hilo del sendero como tira de cuadriláteros que alternan dos tonos (efecto de cuerda trenzada). */
function threadGeometry(THREE: typeof ThreeNs, trails: readonly Trail[]): ThreeNs.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const hi = new THREE.Color(0xd4522a);
  const lo = new THREE.Color(0x8e2f18);
  for (const trail of trails) {
    for (let i = 0; i < trail.pts.length - 1; i += 1) {
      const [x0, z0] = trail.pts[i];
      const [x1, z1] = trail.pts[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 1e-4) continue;
      const nx = (-(z1 - z0) / len) * (THREAD_W / 2);
      const nz = ((x1 - x0) / len) * (THREAD_W / 2);
      const pieces = Math.max(1, Math.round(len / PIECE));
      for (let k = 0; k < pieces; k += 1) {
        const a = k / pieces;
        const b = (k + 1) / pieces;
        const base = pos.length / 3;
        const [ax, az, bx, bz] = [x0 + (x1 - x0) * a, z0 + (z1 - z0) * a, x0 + (x1 - x0) * b, z0 + (z1 - z0) * b];
        pos.push(ax - nx, THREAD_Y, az - nz, ax + nx, THREAD_Y, az + nz, bx + nx, THREAD_Y, bz + nz, bx - nx, THREAD_Y, bz - nz);
        const c = k % 2 === 0 ? hi : lo;
        for (let v = 0; v < 4; v += 1) col.push(c.r, c.g, c.b);
        idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  return g;
}

/** Puntos donde van las estacas: los vértices y cada `STAKE_GAP` a un lado del hilo. */
function stakePoints(trails: readonly Trail[]): [number, number][] {
  const out: [number, number][] = [];
  const out3 = [0, 0, 0];
  for (const trail of trails) {
    trail.pts.forEach(([x, z]) => out.push([x + 0.1, z + 0.1]));
    const count = Math.floor(trail.len / STAKE_GAP);
    for (let k = 1; k <= count; k += 1) {
      sampleTrail(trail, k * (trail.len / (count + 1)), out3);
      out.push([out3[0] + 0.11, out3[1] + 0.11]);
    }
  }
  return out;
}

/**
 * Cables propios del Mundo Bitácora.
 *
 * @param args three, registro de recursos, grupo del árbol y caminos [x, z].
 * @returns animador de los cables, o `null` si no hay trazado.
 */
export function createBitacoraWires({ THREE, own, group, paths }: WiresArgs): WiresFx | null {
  const trails = paths.filter((p) => p.length > 1).map((p) => makeTrail(p));
  if (trails.length === 0) return null;
  const root = new THREE.Group();
  group.add(root);

  const threadMat = own(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  root.add(new THREE.Mesh(own(threadGeometry(THREE, trails)), threadMat));

  const stakes = stakePoints(trails);
  const sb = geoBuilder(THREE, 21);
  for (const [x, z] of stakes) {
    sb.cyl(0.014, 0.02, 0.16, x, 0.08, z, 0x6a4830, 5);
    sb.cyl(0.03, 0.02, 0.025, x, 0.17, z, 0x3a3a44, 6);
  }
  root.add(new THREE.Mesh(own(sb.build()), own(new THREE.MeshLambertMaterial({ vertexColors: true }))));

  const beadPos = new Float32Array(stakes.length * 3);
  stakes.forEach(([x, z], i) => beadPos.set([x, 0.2, z], i * 3));
  const beadGeo = own(new THREE.BufferGeometry());
  beadGeo.setAttribute('position', new THREE.BufferAttribute(beadPos, 3));
  const beadMat = own(new THREE.PointsMaterial({ map: own(glowTexture(THREE)), color: 0xffc860, size: 0.3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  root.add(new THREE.Points(beadGeo, beadMat));

  const counts = trails.map((t) => Math.max(1, Math.round(t.len / NOTE_GAP)));
  let total = counts.reduce((a, b) => a + b, 0);
  const scale = total > MAX_NOTES ? MAX_NOTES / total : 1;
  const shown = counts.map((c) => Math.max(1, Math.floor(c * scale)));
  total = shown.reduce((a, b) => a + b, 0);

  const noteGeo = own(new THREE.BoxGeometry(0.15, 0.014, 0.1));
  const noteMat = own(new THREE.MeshBasicMaterial({ color: NOTE_COLOR }));
  const notes = own(new THREE.InstancedMesh(noteGeo, noteMat, total));
  const sealGeo = own(new THREE.CircleGeometry(0.026, 8));
  sealGeo.rotateX(-Math.PI / 2);
  const sealMat = own(new THREE.MeshBasicMaterial({ color: 0xc0321e }));
  const seals = own(new THREE.InstancedMesh(sealGeo, sealMat, total));
  notes.frustumCulled = false;
  seals.frustumCulled = false;
  root.add(notes, seals);

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  const at = [0, 0, 0];
  let travel = 0;
  let lastT = 0;
  let lastError: boolean | null = null;

  /** Coloca cada carta sobre su sendero, a su distancia, con un balanceo suave. */
  const place = (t: number, bob: boolean): void => {
    let i = 0;
    trails.forEach((trail, p) => {
      const spacing = trail.len / shown[p];
      for (let k = 0; k < shown[p]; k += 1, i += 1) {
        sampleTrail(trail, travel + k * spacing + rand(p * 7.3) * spacing, at);
        const lift = 0.1 + (bob ? 0.025 * Math.sin(t * 3 + i * 1.7) : 0);
        quat.setFromAxisAngle(up, at[2] + (bob ? Math.sin(t * 1.7 + i) * 0.18 : 0));
        notes.setMatrixAt(i, m4.compose(pos.set(at[0], lift, at[1]), quat, scl));
        seals.setMatrixAt(i, m4.compose(pos.set(at[0], lift + 0.009, at[1]), quat, scl));
      }
    });
    notes.instanceMatrix.needsUpdate = true;
    seals.instanceMatrix.needsUpdate = true;
  };
  place(0, false);

  return {
    frame(t: number, error: boolean, busy: number, calm: boolean): void {
      const dt = Math.min(0.1, Math.max(0, t - lastT));
      lastT = t;
      if (error !== lastError) {
        lastError = error;
        noteMat.color.setHex(error ? NOTE_ERROR : NOTE_COLOR);
        threadMat.color.setHex(error ? 0x7a4a4a : 0xffffff);
        beadMat.color.setHex(error ? 0xff5a4a : 0xffc860);
      }
      beadMat.opacity = calm ? 0.8 : error ? (rand(Math.floor(t * 9)) > 0.4 ? 0.85 : 0.25) : 0.65 + 0.3 * smoothNoise(t * 3, 2);
      if (calm) return;
      if (!error) travel += dt * (SPEED_BASE + Math.min(busy, 3) * SPEED_BUSY);
      place(t, !error);
    },
  };
}
