/**
 * Columna de mercurio de una torre: superficie de revolución de geometría dinámica (pie ancho, cuello con ondas que
 * suben, copa con menisco). La malla se recalcula in situ desde el perfil de `world-math`, sin asignar memoria.
 */
import type * as ThreeNs from 'three';
import { columnProfile, profileNormals, type ColumnSpec } from './world-math.ts';

type Three = typeof ThreeNs;

/** Anillos a lo largo del tallo, anillos del menisco y segmentos alrededor. */
const RINGS = 30;
const DISH = 4;
const SEGMENTS = 26;

/** Columna dinámica: geometría y función de actualización. */
export interface Column {
  geometry: ThreeNs.BufferGeometry;
  update(spec: ColumnSpec): void;
}

/**
 * Crea la geometría de la columna (índices fijos, posiciones y normales mutables).
 *
 * @param THREE módulo three.
 * @returns la geometría y su actualizador.
 */
export function createColumn(THREE: Three): Column {
  const total = RINGS + DISH;
  const stride = SEGMENTS + 1;
  const pos = new Float32Array(total * stride * 3);
  const nor = new Float32Array(total * stride * 3);
  const rr = new Float32Array(total);
  const yy = new Float32Array(total);
  const nr = new Float32Array(total);
  const ny = new Float32Array(total);
  const cos = new Float32Array(stride);
  const sin = new Float32Array(stride);
  for (let s = 0; s < stride; s += 1) {
    cos[s] = Math.cos((s / SEGMENTS) * Math.PI * 2);
    sin[s] = Math.sin((s / SEGMENTS) * Math.PI * 2);
  }
  const index: number[] = [];
  for (let k = 0; k < total - 1; k += 1) {
    for (let s = 0; s < SEGMENTS; s += 1) {
      const a = k * stride + s;
      const b = a + stride;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  const norAttr = new THREE.BufferAttribute(nor, 3);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('normal', norAttr);
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 3);
  return {
    geometry,
    update(spec: ColumnSpec): void {
      columnProfile(spec, RINGS, DISH, rr, yy);
      profileNormals(rr, yy, total, nr, ny);
      for (let k = 0; k < total; k += 1) {
        for (let s = 0; s < stride; s += 1) {
          const at = (k * stride + s) * 3;
          pos[at] = rr[k] * cos[s];
          pos[at + 1] = yy[k];
          pos[at + 2] = rr[k] * sin[s];
          nor[at] = nr[k] * cos[s];
          nor[at + 1] = ny[k];
          nor[at + 2] = nr[k] * sin[s];
        }
      }
      posAttr.needsUpdate = true;
      norAttr.needsUpdate = true;
    },
  };
}
