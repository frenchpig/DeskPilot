/**
 * Geometrías propias del Mundo Pestana: caja con bisel (la carcasa gris de las ventanas de BeOS), pestaña de título
 * trapezoidal, esquinas de selección y el puntero de flecha. Todas devuelven geometría nueva que el llamador registra.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

/**
 * Caja centrada con las aristas achaflanadas (un solo tramo de bisel), de dimensiones exactas.
 *
 * @param THREE módulo three.
 * @param w ancho (eje x).
 * @param h alto (eje y).
 * @param d fondo (eje z).
 * @param b tamaño del chaflán; se limita a un tercio de la dimensión menor.
 * @returns geometría con normales de caras planas.
 */
export function bevelBox(THREE: Three, w: number, h: number, d: number, b: number): ThreeNs.ExtrudeGeometry {
  const c = Math.min(b, Math.min(w, h, d) / 3);
  const shape = new THREE.Shape();
  shape.moveTo(-(w / 2 - c), -(h / 2 - c));
  shape.lineTo(w / 2 - c, -(h / 2 - c));
  shape.lineTo(w / 2 - c, h / 2 - c);
  shape.lineTo(-(w / 2 - c), h / 2 - c);
  shape.closePath();
  const depth = d - 2 * c;
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: c, bevelThickness: c, bevelSegments: 1, steps: 1 });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

/**
 * Pestaña de título unitaria: base ancha, lado derecho inclinado y esquina superior izquierda cortada. Su origen está
 * en la esquina inferior izquierda; ocupa 1 × 1 × 1 y las coordenadas de textura de las caras coinciden con el contorno.
 *
 * @param THREE módulo three.
 * @returns geometría extruida a lo largo de +z.
 */
export function tabGeometry(THREE: Three): ThreeNs.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(1, 0);
  s.lineTo(0.86, 1);
  s.lineTo(0.08, 1);
  s.lineTo(0, 0.78);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, steps: 1 });
}

/**
 * Esquinas de selección en el plano z = `z`: ocho segmentos que enmarcan una caja unitaria (x e y de -0,5 a 0,5).
 *
 * @param THREE módulo three.
 * @param z plano de las esquinas (en coordenadas unitarias de la caja).
 * @param arm largo de cada brazo (fracción de la caja).
 * @returns geometría de líneas sueltas.
 */
export function bracketGeometry(THREE: Three, z: number, arm: number): ThreeNs.BufferGeometry {
  const pts: number[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cx = sx * 0.5;
      const cy = sy * 0.5;
      pts.push(cx, cy, z, cx - sx * arm, cy, z, cx, cy, z, cx, cy - sy * arm, z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return geo;
}

/**
 * Puntero de flecha extruido (de unos 0,72 × 1,18 unidades, con la punta en el origen y mirando a +z).
 *
 * @param THREE módulo three.
 * @param depth grosor.
 * @returns geometría con un pequeño bisel.
 */
export function arrowGeometry(THREE: Three, depth: number): ThreeNs.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(0, -1);
  s.lineTo(0.24, -0.78);
  s.lineTo(0.42, -1.18);
  s.lineTo(0.56, -1.12);
  s.lineTo(0.4, -0.74);
  s.lineTo(0.72, -0.74);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1, steps: 1 });
}
