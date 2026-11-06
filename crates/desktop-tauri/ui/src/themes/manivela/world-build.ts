/**
 * Formas Manivela: juguetes de cuerda, cartuchos y consola de bolsillo 1-bit.
 * Inspo: Panic Playdate — manivela, tramado, dos tintas, movimiento a saltos.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

export interface ManivelaGeos {
  body: ThreeNs.BufferGeometry;
  crank: ThreeNs.BufferGeometry;
  knob: ThreeNs.BufferGeometry;
  cart: ThreeNs.BufferGeometry;
  screen: ThreeNs.BufferGeometry;
  pixel: ThreeNs.BufferGeometry;
}

/** Geometrías compartidas del paisaje Manivela. */
export function createManivelaGeos(THREE: Three, own: <T extends { dispose(): void }>(o: T) => T): ManivelaGeos {
  return {
    body: own(new THREE.BoxGeometry(1, 1, 1)),
    crank: own(new THREE.BoxGeometry(1, 1, 1)),
    knob: own(new THREE.BoxGeometry(1, 1, 1)),
    cart: own(new THREE.BoxGeometry(1, 1, 1)),
    screen: own(new THREE.BoxGeometry(1, 1, 1)),
    pixel: own(new THREE.BoxGeometry(1, 1, 1)),
  };
}

/**
 * Torre = juguete de cuerda: base, cuerpo, brazo de manivela, pomo.
 *
 * @param segs [base, cuerpo, brazo].
 * @param cap pomo de la manivela (gira cuando busy).
 */
export function layoutManivelaToy(
  segs: ThreeNs.Mesh[],
  cap: ThreeNs.Mesh,
  outline: ThreeNs.Object3D,
  h: number,
  off: number[][],
  crankAngle = 0,
): void {
  const o0 = off[0] ?? [0, 0, 0, 0];
  const o1 = off[1] ?? [0, 0, 0, 0];
  const o2 = off[2] ?? [0, 0, 0, 0];
  const bodyH = Math.max(0.55, h * 0.85);
  const baseH = 0.12;

  segs[0].scale.set(1.05, baseH, 0.85);
  segs[0].position.set(o0[0], baseH / 2 + o0[1], o0[2]);
  segs[0].rotation.z = o0[3];

  segs[1].scale.set(0.85, bodyH, 0.55);
  segs[1].position.set(o1[0], baseH + bodyH / 2 + o1[1], o1[2]);
  segs[1].rotation.z = o1[3];

  // Brazo de manivela lateral
  const armLen = 0.55;
  segs[2].scale.set(armLen, 0.08, 0.08);
  segs[2].position.set(
    0.42 + Math.cos(crankAngle) * 0.02 + o2[0],
    baseH + bodyH * 0.55 + Math.sin(crankAngle) * 0.12 + o2[1],
    0.05 + o2[2],
  );
  segs[2].rotation.set(0, 0, crankAngle + o2[3]);

  cap.scale.set(0.16, 0.16, 0.16);
  cap.position.set(
    0.42 + Math.cos(crankAngle) * armLen * 0.55,
    baseH + bodyH * 0.55 + Math.sin(crankAngle) * armLen * 0.55,
    0.12,
  );

  outline.scale.set(0.95, bodyH + baseH + 0.08, 0.62);
  outline.position.set(0, (bodyH + baseH) / 2, 0);
}

/** Consola raíz estilo Playdate: cuerpo + pantalla + manivela grande. */
export function buildManivelaConsole(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: ManivelaGeos,
  bodyMat: ThreeNs.Material,
  screenMat: ThreeNs.Material,
  inkMat: ThreeNs.Material,
  x: number,
  z: number,
): ThreeNs.Mesh {
  const shell = new THREE.Mesh(geos.body, bodyMat);
  shell.scale.set(2.2, 1.4, 0.35);
  shell.position.set(x, 0.75, z);
  parent.add(shell);

  const bezel = new THREE.Mesh(geos.body, inkMat);
  bezel.scale.set(1.7, 1.05, 0.08);
  bezel.position.set(x, 0.82, z + 0.2);
  parent.add(bezel);

  const screen = new THREE.Mesh(geos.screen, screenMat);
  screen.scale.set(1.45, 0.85, 0.05);
  screen.position.set(x, 0.82, z + 0.25);
  parent.add(screen);

  // Botones A/B
  for (const dx of [-0.55, -0.25]) {
    const btn = new THREE.Mesh(geos.knob, inkMat);
    btn.scale.set(0.16, 0.16, 0.08);
    btn.position.set(x + 0.7, 0.55 + dx * 0.15, z + 0.22);
    parent.add(btn);
  }

  // Manivela derecha (se anima desde scene)
  const hub = new THREE.Mesh(geos.knob, inkMat);
  hub.scale.set(0.22, 0.22, 0.12);
  hub.position.set(x + 1.25, 0.75, z);
  parent.add(hub);

  const arm = new THREE.Mesh(geos.crank, inkMat);
  arm.scale.set(0.7, 0.1, 0.1);
  arm.position.set(x + 1.25, 0.75, z);
  arm.name = 'manivela-root-crank';
  parent.add(arm);

  const knob = new THREE.Mesh(geos.knob, bodyMat);
  knob.scale.set(0.18, 0.18, 0.18);
  knob.position.set(x + 1.55, 0.95, z);
  knob.name = 'manivela-root-knob';
  parent.add(knob);

  return arm;
}

/** Ranura de cartuchos en la losa de proyecto. */
export function buildManivelaCartSlot(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: ManivelaGeos,
  slotMat: ThreeNs.Material,
  cartMat: ThreeNs.Material,
  x: number,
  z: number,
  w: number,
): void {
  const slot = new THREE.Mesh(geos.body, slotMat);
  slot.scale.set(Math.max(1.2, w * 0.55), 0.14, 0.7);
  slot.position.set(x, 0.08, z);
  parent.add(slot);

  for (let i = 0; i < 3; i += 1) {
    const cart = new THREE.Mesh(geos.cart, cartMat);
    cart.scale.set(0.28, 0.08 + i * 0.02, 0.42);
    cart.position.set(x - 0.35 + i * 0.35, 0.18 + i * 0.02, z + 0.05);
    parent.add(cart);
  }
}

/**
 * Cables Manivela: segmentos cortos tipo cadena de píxeles (dashed grueso).
 */
export function manivelaWireSegs(pts: readonly [number, number][], step = 0.22): number[] {
  const out: number[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const n = Math.max(2, Math.floor(len / step));
    for (let s = 0; s < n; s += 2) {
      const t0 = s / n;
      const t1 = Math.min(1, (s + 1) / n);
      out.push(
        x0 + (x1 - x0) * t0, 0.08, z0 + (z1 - z0) * t0,
        x0 + (x1 - x0) * t1, 0.08, z0 + (z1 - z0) * t1,
      );
    }
  }
  return out;
}
