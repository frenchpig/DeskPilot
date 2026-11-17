/**
 * Partículas del cañonazo de la piel Verbos: monedas, chispas de colores EGA, humo de píxeles, tablas y plumas. Cada
 * familia es una `InstancedMesh` con un búfer fijo de piezas que se reciclan en anillo; caen con gravedad y las que
 * aterrizan sobre la cubierta de artillería se quedan quietas. Sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import { DECK_HD, DECK_HW, type Own } from './rocket-build.ts';

type Three = typeof ThreeNs;

/** Pieza viva: posición, velocidad, giro, vida y tamaño. */
export interface Bit {
  p: ThreeNs.Vector3;
  v: ThreeNs.Vector3;
  r: ThreeNs.Euler;
  w: ThreeNs.Vector3;
  age: number;
  life: number;
  size: number;
  on: boolean;
  rest: boolean;
}

/** Familia de partículas. */
export interface Pool {
  mesh: ThreeNs.InstancedMesh;
  bits: Bit[];
  next: number;
  /** Aceleración hacia abajo. */
  gravity: number;
  /** Frenado del aire por segundo (0 = nada). */
  drag: number;
  /** Se posan en la cubierta. */
  land: boolean;
  /** Humo: crece y se deshace en vez de mantener el tamaño. */
  puff: boolean;
  m4: ThreeNs.Matrix4;
  q: ThreeNs.Quaternion;
  s: ThreeNs.Vector3;
}

/** Opciones de una familia. */
export interface PoolOpts {
  gravity: number;
  drag?: number;
  land?: boolean;
  puff?: boolean;
}

/**
 * Crea una familia de `n` piezas ocultas.
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param geo geometría de la pieza.
 * @param mat material (admite color por instancia).
 * @param n tamaño del búfer.
 * @param o física de la familia.
 * @returns familia lista para `spawn`.
 */
export function createPool(THREE: Three, own: Own, geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, n: number, o: PoolOpts): Pool {
  const mesh = new THREE.InstancedMesh(own(geo), mat, n);
  mesh.frustumCulled = false;
  mesh.visible = false;
  const white = new THREE.Color(0xffffff);
  const bits: Bit[] = [];
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < n; i += 1) {
    bits.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), age: 0, life: 1, size: 1, on: false, rest: false });
    mesh.setMatrixAt(i, zero);
    mesh.setColorAt(i, white);
  }
  return { mesh, bits, next: 0, gravity: o.gravity, drag: o.drag ?? 0, land: o.land ?? false, puff: o.puff ?? false, m4: new THREE.Matrix4(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
}

/**
 * Lanza una pieza (recicla la más antigua si el búfer está lleno).
 *
 * @param pool familia.
 * @param p posición inicial.
 * @param v velocidad inicial.
 * @param size escala.
 * @param life segundos de vida.
 * @param color color de la pieza o `null` para dejar el anterior.
 */
export function spawn(pool: Pool, p: ThreeNs.Vector3Like, v: ThreeNs.Vector3Like, size: number, life: number, color: ThreeNs.Color | null): void {
  const i = pool.next;
  pool.next = (pool.next + 1) % pool.bits.length;
  const b = pool.bits[i];
  b.p.set(p.x, p.y, p.z);
  b.v.set(v.x, v.y, v.z);
  b.r.set(i * 1.3, i * 0.7, i * 2.1);
  b.w.set(((i * 7) % 11) - 5, ((i * 3) % 7) - 3, ((i * 5) % 9) - 4);
  b.age = 0;
  b.life = life;
  b.size = size;
  b.on = true;
  b.rest = false;
  if (color && pool.mesh.instanceColor) {
    pool.mesh.setColorAt(i, color);
    pool.mesh.instanceColor.needsUpdate = true;
  }
  pool.mesh.visible = true;
}

/** Escala visible de una pieza según su edad (el humo crece y se deshace; lo sólido encoge al final). */
function scaleOf(pool: Pool, b: Bit): number {
  const k = b.age / b.life;
  if (pool.puff) return b.size * (0.45 + 1.4 * Math.min(1, k * 1.6)) * (k < 0.6 ? 1 : Math.max(0, (1 - k) / 0.4));
  return b.size * (k < 0.85 ? 1 : Math.max(0, (1 - k) / 0.15));
}

/** Integra una pieza; si cae sobre la cubierta, la deja plana en el suelo. */
function moveBit(pool: Pool, b: Bit, dt: number): void {
  if (b.rest) return;
  const prevY = b.p.y;
  b.v.y -= pool.gravity * dt;
  if (pool.drag > 0) b.v.multiplyScalar(Math.exp(-pool.drag * dt));
  b.p.addScaledVector(b.v, dt);
  b.r.x += b.w.x * dt;
  b.r.y += b.w.y * dt;
  b.r.z += b.w.z * dt;
  if (!pool.land || prevY < 0 || b.p.y > 0.004) return;
  if (Math.abs(b.p.x) > DECK_HW || Math.abs(b.p.z) > DECK_HD) return;
  b.p.y = 0.004;
  b.r.x = 0;
  b.r.z = 0;
  b.rest = true;
}

/**
 * Avanza una familia `dt` segundos y sube sus matrices.
 *
 * @param pool familia.
 * @param dt paso en segundos.
 */
export function stepPool(pool: Pool, dt: number): void {
  if (!pool.mesh.visible) return;
  let alive = 0;
  pool.bits.forEach((b, i) => {
    if (!b.on) return;
    b.age += dt;
    if (b.age >= b.life || b.p.y < -4) {
      b.on = false;
      pool.mesh.setMatrixAt(i, pool.m4.makeScale(0, 0, 0));
      return;
    }
    alive += 1;
    moveBit(pool, b, dt);
    pool.q.setFromEuler(b.r);
    pool.mesh.setMatrixAt(i, pool.m4.compose(b.p, pool.q, pool.s.setScalar(scaleOf(pool, b))));
  });
  pool.mesh.instanceMatrix.needsUpdate = true;
  if (alive === 0) pool.mesh.visible = false;
}

/**
 * Apaga todas las piezas de una familia.
 *
 * @param pool familia.
 */
export function clearPool(pool: Pool): void {
  pool.bits.forEach((b, i) => {
    b.on = false;
    pool.mesh.setMatrixAt(i, pool.m4.makeScale(0, 0, 0));
  });
  pool.mesh.instanceMatrix.needsUpdate = true;
  pool.mesh.visible = false;
  pool.next = 0;
}
