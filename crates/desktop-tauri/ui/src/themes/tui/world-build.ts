/**
 * Formas del Mundo TUI: paneles estilo ratatui, shell dual-pane, filas de lista y cursores █.
 * Inspo: asciicity / Metropolis (skyline vivo) + cajas `Block::title` de ratatui.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

export interface TuiGeos {
  panel: ThreeNs.BufferGeometry;
  bar: ThreeNs.BufferGeometry;
  line: ThreeNs.BufferGeometry;
  cursor: ThreeNs.BufferGeometry;
  cell: ThreeNs.BufferGeometry;
}

/** Geometrías compartidas del paisaje TUI. */
export function createTuiGeos(THREE: Three, own: <T extends { dispose(): void }>(o: T) => T): TuiGeos {
  return {
    panel: own(new THREE.BoxGeometry(1, 1, 1)),
    bar: own(new THREE.BoxGeometry(1, 1, 1)),
    line: own(new THREE.BoxGeometry(1, 1, 1)),
    cursor: own(new THREE.BoxGeometry(1, 1, 1)),
    cell: own(new THREE.BoxGeometry(1, 1, 1)),
  };
}

/**
 * Layout de un panel-ventana TUI: barra de título, cuerpo, status.
 *
 * @param segs [status, cuerpo, contenido].
 * @param cap título (`┤ name ├`).
 */
export function layoutTuiPanel(
  segs: ThreeNs.Mesh[],
  cap: ThreeNs.Mesh,
  outline: ThreeNs.Object3D,
  h: number,
  off: number[][],
): void {
  const w = 1.35;
  const d = 0.14;
  const titleH = 0.14;
  const statusH = 0.1;
  const bodyH = Math.max(0.4, h - titleH - statusH);
  const o0 = off[0] ?? [0, 0, 0, 0];
  const o1 = off[1] ?? [0, 0, 0, 0];
  const o2 = off[2] ?? [0, 0, 0, 0];

  // Status inferior
  segs[0].scale.set(w * 0.98, statusH, d * 0.9);
  segs[0].position.set(o0[0], statusH / 2 + o0[1], o0[2]);
  segs[0].rotation.z = o0[3];

  // Cuerpo del panel
  segs[1].scale.set(w, bodyH, d);
  segs[1].position.set(o1[0], statusH + bodyH / 2 + o1[1], o1[2]);
  segs[1].rotation.z = o1[3];

  // Contenido / “texto” inset (frente brillante)
  segs[2].scale.set(w * 0.88, bodyH * 0.72, 0.04);
  segs[2].position.set(o2[0], statusH + bodyH * 0.52 + o2[1], d * 0.55 + o2[2]);
  segs[2].rotation.z = o2[3];

  // Título arriba
  cap.scale.set(w * 1.02, titleH, d * 1.05);
  cap.position.set(o2[0] * 0.2, statusH + bodyH + titleH / 2 + o2[1], o2[2] * 0.3);
  cap.rotation.z = o2[3] * 0.4;

  outline.scale.set(w + 0.08, h + 0.06, d + 0.06);
  outline.position.set(0, h / 2, 0);
}

/**
 * Shell raíz: menú + dos paneles (estilo Midnight Commander).
 */
export function buildTuiShell(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: TuiGeos,
  bodyMat: ThreeNs.Material,
  accentMat: ThreeNs.Material,
  lineMat: ThreeNs.Material,
  x: number,
  z: number,
): void {
  const shell = new THREE.Mesh(geos.panel, bodyMat);
  shell.scale.set(2.2, 1.7, 0.2);
  shell.position.set(x, 0.95, z);
  parent.add(shell);

  const menu = new THREE.Mesh(geos.bar, accentMat);
  menu.scale.set(2.15, 0.12, 0.06);
  menu.position.set(x, 1.72, z + 0.12);
  parent.add(menu);

  for (const side of [-1, 1]) {
    const pane = new THREE.Mesh(geos.panel, bodyMat);
    pane.scale.set(0.95, 1.25, 0.08);
    pane.position.set(x + side * 0.52, 0.85, z + 0.14);
    parent.add(pane);
    for (let i = 0; i < 6; i += 1) {
      const row = new THREE.Mesh(geos.line, lineMat);
      row.scale.set(0.8, 0.04, 0.03);
      row.position.set(x + side * 0.52, 0.35 + i * 0.18, z + 0.2);
      parent.add(row);
    }
  }

  const status = new THREE.Mesh(geos.bar, accentMat);
  status.scale.set(2.15, 0.1, 0.05);
  status.position.set(x, 0.12, z + 0.12);
  parent.add(status);
}

/**
 * Marco de proyecto: panel con “scrollbar” y filas.
 */
export function buildTuiProjectFrame(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: TuiGeos,
  bodyMat: ThreeNs.Material,
  accentMat: ThreeNs.Material,
  x: number,
  z: number,
  w: number,
): void {
  const frame = new THREE.Mesh(geos.panel, bodyMat);
  frame.scale.set(Math.max(1.2, w * 0.55), 0.55, 0.1);
  frame.position.set(x, 0.4, z);
  parent.add(frame);

  const scroll = new THREE.Mesh(geos.bar, accentMat);
  scroll.scale.set(0.06, 0.35, 0.04);
  scroll.position.set(x + Math.max(0.5, w * 0.22), 0.4, z + 0.08);
  parent.add(scroll);
}

/**
 * Rellena un path con segmentos cortos (cable “discontinuo” de celdas).
 */
export function dashedWireSegs(pts: readonly [number, number][], y: number, step = 0.28, gap = 0.1): number[] {
  const out: number[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 1e-4) continue;
    const ux = (x1 - x0) / len;
    const uz = (z1 - z0) / len;
    let d = 0;
    while (d < len) {
      const a = d;
      const b = Math.min(len, d + step);
      out.push(x0 + ux * a, y, z0 + uz * a, x0 + ux * b, y, z0 + uz * b);
      d += step + gap;
    }
  }
  return out;
}
