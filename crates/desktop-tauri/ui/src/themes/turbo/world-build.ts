/**
 * Formas Turbo Azul: ventanas Turbo Vision, marco doble, sombra dura, cursor bloque.
 * Inspo: Borland IDE / Norton Commander — cajas ASCII en 3D.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

export interface TurboGeos {
  panel: ThreeNs.BufferGeometry;
  frame: ThreeNs.BufferGeometry;
  title: ThreeNs.BufferGeometry;
  shadow: ThreeNs.BufferGeometry;
  cursor: ThreeNs.BufferGeometry;
  button: ThreeNs.BufferGeometry;
}

/** Geometrías compartidas del paisaje Turbo. */
export function createTurboGeos(THREE: Three, own: <T extends { dispose(): void }>(o: T) => T): TurboGeos {
  return {
    panel: own(new THREE.BoxGeometry(1, 1, 1)),
    frame: own(new THREE.BoxGeometry(1, 1, 1)),
    title: own(new THREE.BoxGeometry(1, 1, 1)),
    shadow: own(new THREE.BoxGeometry(1, 1, 1)),
    cursor: own(new THREE.BoxGeometry(1, 1, 1)),
    button: own(new THREE.BoxGeometry(1, 1, 1)),
  };
}

/**
 * Torre = ventana de diálogo: sombra, marco, cuerpo, barra de título.
 *
 * @param segs [sombra, marco/cuerpo, barra título].
 * @param cap cursor bloque / botón [■].
 */
export function layoutTurboWindow(
  segs: ThreeNs.Mesh[],
  cap: ThreeNs.Mesh,
  outline: ThreeNs.Object3D,
  h: number,
  off: number[][],
): void {
  const o0 = off[0] ?? [0, 0, 0, 0];
  const o1 = off[1] ?? [0, 0, 0, 0];
  const o2 = off[2] ?? [0, 0, 0, 0];
  const bodyH = Math.max(0.55, h * 0.9);
  const w = 1.35;
  const d = 0.12;
  const titleH = 0.14;

  // Sombra dura (un “carácter” hacia abajo-derecha)
  segs[0].scale.set(w, bodyH, d);
  segs[0].position.set(0.12 + o0[0], bodyH / 2 - 0.08 + o0[1], -0.06 + o0[2]);
  segs[0].rotation.z = o0[3];

  // Cuerpo / marco
  segs[1].scale.set(w, bodyH, d);
  segs[1].position.set(o1[0], bodyH / 2 + o1[1], o1[2]);
  segs[1].rotation.z = o1[3];

  // Barra de título
  segs[2].scale.set(w * 0.98, titleH, d * 1.05);
  segs[2].position.set(o2[0], bodyH - titleH / 2 + o2[1], 0.02 + o2[2]);
  segs[2].rotation.z = o2[3];

  // [■] cierre
  cap.scale.set(0.14, 0.12, 0.08);
  cap.position.set(-w * 0.4, bodyH - titleH / 2, 0.1);
  cap.rotation.z = 0;

  outline.scale.set(w + 0.06, bodyH + 0.06, d + 0.04);
  outline.position.set(0, bodyH / 2, 0);
}

/** Ventana raíz IDE: editor grande con título y botones. */
export function buildTurboIde(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: TurboGeos,
  shadowMat: ThreeNs.Material,
  bodyMat: ThreeNs.Material,
  titleMat: ThreeNs.Material,
  accentMat: ThreeNs.Material,
  x: number,
  z: number,
): void {
  const shadow = new THREE.Mesh(geos.shadow, shadowMat);
  shadow.scale.set(3.0, 1.7, 0.2);
  shadow.position.set(x + 0.18, 0.9, z - 0.08);
  parent.add(shadow);

  const body = new THREE.Mesh(geos.panel, bodyMat);
  body.scale.set(2.9, 1.65, 0.22);
  body.position.set(x, 0.95, z);
  parent.add(body);

  const frame = new THREE.Mesh(geos.frame, accentMat);
  frame.scale.set(3.0, 1.75, 0.06);
  frame.position.set(x, 0.95, z + 0.12);
  parent.add(frame);

  const title = new THREE.Mesh(geos.title, titleMat);
  title.scale.set(2.85, 0.18, 0.08);
  title.position.set(x, 1.65, z + 0.16);
  parent.add(title);

  const close = new THREE.Mesh(geos.button, accentMat);
  close.scale.set(0.16, 0.14, 0.06);
  close.position.set(x - 1.2, 1.65, z + 0.2);
  parent.add(close);

  // Líneas de “código” en el editor
  for (let i = 0; i < 5; i += 1) {
    const line = new THREE.Mesh(geos.title, accentMat);
    line.scale.set(1.6 - (i % 3) * 0.25, 0.05, 0.04);
    line.position.set(x - 0.3, 1.3 - i * 0.18, z + 0.18);
    parent.add(line);
  }
}

/** Panel de proyecto tipo Norton: dos columnas / lista. */
export function buildTurboPanel(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: TurboGeos,
  shadowMat: ThreeNs.Material,
  bodyMat: ThreeNs.Material,
  titleMat: ThreeNs.Material,
  x: number,
  z: number,
  w: number,
): void {
  const width = Math.max(1.5, w * 0.6);
  const shadow = new THREE.Mesh(geos.shadow, shadowMat);
  shadow.scale.set(width, 0.55, 0.15);
  shadow.position.set(x + 0.1, 0.3, z - 0.05);
  parent.add(shadow);

  const body = new THREE.Mesh(geos.panel, bodyMat);
  body.scale.set(width, 0.5, 0.14);
  body.position.set(x, 0.32, z);
  parent.add(body);

  const title = new THREE.Mesh(geos.title, titleMat);
  title.scale.set(width * 0.95, 0.1, 0.06);
  title.position.set(x, 0.52, z + 0.08);
  parent.add(title);
}

/** Cables = líneas ASCII discontinuas (guiones). */
export function turboWireSegs(pts: readonly [number, number][], step = 0.2): number[] {
  const out: number[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const n = Math.max(2, Math.floor(len / step));
    for (let s = 0; s < n; s += 2) {
      const t0 = s / n;
      const t1 = Math.min(1, (s + 0.7) / n);
      out.push(
        x0 + (x1 - x0) * t0, 0.06, z0 + (z1 - z0) * t0,
        x0 + (x1 - x0) * t1, 0.06, z0 + (z1 - z0) * t1,
      );
    }
  }
  return out;
}
