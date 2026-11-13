/**
 * Constructor de geometrías del Mundo Bitácora: junta vigas, cajas, cilindros, conos y esferas en una sola malla con
 * color por vértice (variación determinista de tono y oclusión ambiental horneada). Una malla por pieza compuesta
 * mantiene bajas las llamadas de dibujo; sin assets y sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import { rand } from './world-logic.ts';

type Three = typeof ThreeNs;

/** Punto o vector [x, y, z]. */
export type V3 = readonly [number, number, number];

/** Oscurecimiento horneado hacia el suelo: de `y0` (factor `lo`) a `y1` (factor 1). */
export interface BakedAo {
  y0: number;
  y1: number;
  lo: number;
}

/** Acumulador de piezas con color; `build` las fusiona. */
export interface GeoBuilder {
  /** Viga de sección `tw × td` entre dos puntos. */
  beam(a: V3, b: V3, tw: number, td: number, color: number): void;
  /** Caja centrada en (x, y, z), con giro `yaw` sobre Y. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, yaw?: number): void;
  /** Cilindro vertical (o cono truncado) centrado en (x, y, z). */
  cyl(rTop: number, rBot: number, h: number, x: number, y: number, z: number, color: number, seg?: number): void;
  /** Esfera (o elipsoide con `sy`) centrada en (x, y, z). */
  ball(r: number, x: number, y: number, z: number, color: number, sy?: number, detail?: number): void;
  /** Geometría ya construida y colocada; se copia y se tiñe. */
  custom(geo: ThreeNs.BufferGeometry, color: number): void;
  /** Fusiona todo en una geometría con `position`, `normal`, `uv` y `color`. */
  build(ao?: BakedAo): ThreeNs.BufferGeometry;
}

/**
 * Crea un acumulador de piezas.
 *
 * @param THREE módulo three.
 * @param seed semilla de la variación de tono (±7 %) de cada pieza.
 * @returns el constructor; llama a `build` una sola vez.
 */
export function geoBuilder(THREE: Three, seed = 1): GeoBuilder {
  const parts: { geo: ThreeNs.BufferGeometry; color: ThreeNs.Color }[] = [];
  const yAxis = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);

  /** Añade una pieza ya colocada con su color, variando un poco el tono. */
  const push = (geo: ThreeNs.BufferGeometry, hex: number): void => {
    const k = 0.93 + rand(seed * 31.7 + parts.length * 2.3) * 0.14;
    parts.push({ geo: geo.index ? geo.toNonIndexed() : geo, color: new THREE.Color(hex).multiplyScalar(k) });
    if (geo.index) geo.dispose();
  };

  return {
    beam(a, b, tw, td, color) {
      const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const len = dir.length();
      const g = new THREE.BoxGeometry(tw, len, td);
      const q = new THREE.Quaternion().setFromUnitVectors(yAxis, dir.normalize());
      const mid = new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      g.applyMatrix4(new THREE.Matrix4().compose(mid, q, one));
      push(g, color);
    },
    box(w, h, d, x, y, z, color, yaw = 0) {
      const g = new THREE.BoxGeometry(w, h, d);
      if (yaw !== 0) g.rotateY(yaw);
      g.translate(x, y, z);
      push(g, color);
    },
    cyl(rTop, rBot, h, x, y, z, color, seg = 8) {
      const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
      g.translate(x, y, z);
      push(g, color);
    },
    ball(r, x, y, z, color, sy = 1, detail = 1) {
      const g = new THREE.IcosahedronGeometry(r, detail);
      g.scale(1, sy, 1);
      g.translate(x, y, z);
      push(g, color);
    },
    custom(geo, color) {
      push(geo, color);
    },
    build(ao) {
      const count = parts.reduce((n, p) => n + p.geo.getAttribute('position').count, 0);
      const pos = new Float32Array(count * 3);
      const nor = new Float32Array(count * 3);
      const uv = new Float32Array(count * 2);
      const col = new Float32Array(count * 3);
      let at = 0;
      for (const { geo, color } of parts) {
        const n = geo.getAttribute('position').count;
        pos.set(geo.getAttribute('position').array, at * 3);
        nor.set(geo.getAttribute('normal').array, at * 3);
        const u = geo.getAttribute('uv');
        if (u) uv.set(u.array, at * 2);
        for (let i = 0; i < n; i += 1) col.set([color.r, color.g, color.b], (at + i) * 3);
        at += n;
        geo.dispose();
      }
      if (ao) {
        for (let i = 0; i < count; i += 1) {
          const u = Math.min(1, Math.max(0, (pos[i * 3 + 1] - ao.y0) / (ao.y1 - ao.y0)));
          const k = ao.lo + (1 - ao.lo) * u;
          col[i * 3] *= k;
          col[i * 3 + 1] *= k;
          col[i * 3 + 2] *= k;
        }
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      out.setAttribute('color', new THREE.BufferAttribute(col, 3));
      parts.length = 0;
      return out;
    },
  };
}

/**
 * Plano horizontal (suelo) de `w × d` en la altura `y`, con UV 0..1.
 *
 * @param THREE módulo three.
 * @param w ancho en X.
 * @param d fondo en Z.
 * @param y altura.
 * @returns geometría de un plano mirando hacia arriba.
 */
export function flatPlane(THREE: Three, w: number, d: number, y: number): ThreeNs.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}
