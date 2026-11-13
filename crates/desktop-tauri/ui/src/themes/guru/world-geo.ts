/**
 * Geometrías procedurales del Mundo Gurú: el disquete de 3,5" con la esquina cortada (tumbado, con UV de vista
 * superior para poner la etiqueta) y la flecha del puntero del Workbench. Sin assets.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

/** Esquina cortada del disquete, como fracción del lado. */
const NOTCH = 0.16;

/** Puntos de la flecha del Workbench (los de `Puntero.svelte`, en coordenadas SVG de una caja de 100). */
const ARROW_PTS: readonly (readonly [number, number])[] = [[22, 6], [22, 78], [38, 63], [50, 90], [62, 85], [50, 58], [72, 58]];

/**
 * Disquete tumbado: cuadrado de lado `size` con la esquina superior derecha cortada, base en y = 0 y cara superior en
 * y = `thick`. Las UV son las de la vista superior (arriba de la imagen = -z), así que la etiqueta cae donde se pinta.
 *
 * @param size lado del disquete.
 * @param thick grosor.
 * @returns geometría lista para instanciar o texturizar.
 */
export function diskGeometry(THREE: Three, size: number, thick: number): ThreeNs.BufferGeometry {
  const h = size / 2;
  const n = size * NOTCH;
  const shape = new THREE.Shape();
  shape.moveTo(-h, -h);
  shape.lineTo(h, -h);
  shape.lineTo(h, h - n);
  shape.lineTo(h - n, h);
  shape.lineTo(-h, h);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i += 1) uv.setXY(i, pos.getX(i) / size + 0.5, 0.5 - pos.getZ(i) / size);
  uv.needsUpdate = true;
  return geo;
}

/**
 * Flecha del puntero: contenida en una caja de lado 1 con la punta en el origen y mirando a +z (de pie).
 *
 * @param flat si es verdadero queda tumbada sobre el suelo (punta hacia -z).
 * @returns geometría plana.
 */
export function arrowGeometry(THREE: Three, flat: boolean): ThreeNs.BufferGeometry {
  const shape = new THREE.Shape();
  ARROW_PTS.forEach(([x, y], i) => {
    const px = (x - 22) / 84;
    const py = -(y - 6) / 84;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  });
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  if (flat) geo.rotateX(-Math.PI / 2);
  return geo;
}
