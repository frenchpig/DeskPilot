/**
 * Volutas de humo (cigarrillos, café, chimeneas): un `Points` aditivo con color por vértice que se atenúa al subir.
 * Posiciones y colores se reescriben por fotograma sobre buffers propios, sin asignaciones.
 */
import type * as ThreeNs from 'three';
import { glowTexture } from './world-tex.ts';
import { shared, type Own, type Three } from './world-kit.ts';

/** Humo reutilizable: `update` recoloca las partículas alrededor de un origen. */
export interface Smoke {
  points: ThreeNs.Points;
  /**
   * Recoloca las volutas.
   *
   * @param ox origen x.
   * @param oy origen y.
   * @param oz origen z.
   * @param t reloj en segundos (0 en reposo).
   * @param density intensidad de 0 a 1.
   * @param seed desfase.
   */
  update(ox: number, oy: number, oz: number, t: number, density: number, seed: number): void;
}

/**
 * Crea un humo de `n` partículas.
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param n número de partículas.
 * @param size tamaño de cada una en unidades de mundo.
 * @param rise altura que alcanza antes de disiparse.
 * @param tint color base (r, g, b en 0-1).
 * @returns humo con su `Points` ya listo para añadir a la escena.
 */
export function createSmoke(THREE: Three, own: Own, n: number, size: number, rise: number, tint: readonly [number, number, number]): Smoke {
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const geo = own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = own(new THREE.PointsMaterial({
    size, map: shared('ex:glow', () => glowTexture(THREE), own), vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
  }));
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  const posAttr = geo.getAttribute('position');
  const colAttr = geo.getAttribute('color');
  return {
    points,
    update(ox, oy, oz, t, density, seed) {
      for (let i = 0; i < n; i += 1) {
        const u = (t * 0.2 + i / n + seed) % 1;
        const sway = Math.sin(u * 6 + i * 1.7 + seed) * 0.07 * u;
        const fade = (1 - u) * u * 4 * density * 0.55;
        pos[i * 3] = ox + sway;
        pos[i * 3 + 1] = oy + u * rise;
        pos[i * 3 + 2] = oz + Math.cos(u * 5 + i) * 0.05 * u;
        col[i * 3] = tint[0] * fade;
        col[i * 3 + 1] = tint[1] * fade;
        col[i * 3 + 2] = tint[2] * fade;
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    },
  };
}
