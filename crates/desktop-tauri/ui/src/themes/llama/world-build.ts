/**
 * Formas Llama: decks Winamp, pantallas LCD, barras EQ y bandejas de playlist.
 * Inspo: reproductor de 1999 — metal cepillado + fósforo verde.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

export interface LlamaGeos {
  chassis: ThreeNs.BufferGeometry;
  lcd: ThreeNs.BufferGeometry;
  bar: ThreeNs.BufferGeometry;
  knob: ThreeNs.BufferGeometry;
  disc: ThreeNs.BufferGeometry;
  cable: ThreeNs.BufferGeometry;
}

/** Geometrías compartidas del paisaje Llama. */
export function createLlamaGeos(THREE: Three, own: <T extends { dispose(): void }>(o: T) => T): LlamaGeos {
  return {
    chassis: own(new THREE.BoxGeometry(1, 1, 1)),
    lcd: own(new THREE.BoxGeometry(1, 1, 1)),
    bar: own(new THREE.BoxGeometry(1, 1, 1)),
    knob: own(new THREE.CylinderGeometry(0.5, 0.5, 1, 10)),
    disc: own(new THREE.CylinderGeometry(0.5, 0.5, 0.06, 16)),
    cable: own(new THREE.BoxGeometry(1, 1, 1)),
  };
}

/**
 * Torre = mini-amp: base metálica, chasis, LCD frontal; el `cap` es una barra EQ.
 *
 * @param segs [base, chasis, lcd].
 * @param cap barra del ecualizador (latea con busy).
 */
export function layoutLlamaDeck(
  segs: ThreeNs.Mesh[],
  cap: ThreeNs.Mesh,
  outline: ThreeNs.Object3D,
  h: number,
  off: number[][],
  eqLevel = 0.5,
): void {
  const o0 = off[0] ?? [0, 0, 0, 0];
  const o1 = off[1] ?? [0, 0, 0, 0];
  const o2 = off[2] ?? [0, 0, 0, 0];
  const bodyH = Math.max(0.45, h * 0.7);
  const baseH = 0.1;

  segs[0].scale.set(1.25, baseH, 0.85);
  segs[0].position.set(o0[0], baseH / 2 + o0[1], o0[2]);
  segs[0].rotation.z = o0[3];

  segs[1].scale.set(1.15, bodyH, 0.7);
  segs[1].position.set(o1[0], baseH + bodyH / 2 + o1[1], o1[2]);
  segs[1].rotation.z = o1[3];

  const lcdH = Math.min(0.35, bodyH * 0.45);
  segs[2].scale.set(0.85, lcdH, 0.06);
  segs[2].position.set(o2[0], baseH + bodyH * 0.62 + o2[1], 0.38 + o2[2]);
  segs[2].rotation.z = o2[3];

  const eqH = 0.12 + eqLevel * 0.55;
  cap.scale.set(0.1, eqH, 0.08);
  cap.position.set(0.35, baseH + 0.12 + eqH / 2, 0.4);
  cap.rotation.z = 0;

  outline.scale.set(1.2, bodyH + baseH + 0.06, 0.78);
  outline.position.set(0, (bodyH + baseH) / 2, 0);
}

/** Deck raíz estilo Winamp: chasis ancho + LCD + knobs + EQ fijo. */
export function buildLlamaPlayer(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: LlamaGeos,
  metalMat: ThreeNs.Material,
  lcdMat: ThreeNs.Material,
  accentMat: ThreeNs.Material,
  x: number,
  z: number,
): ThreeNs.Mesh[] {
  const deck = new THREE.Mesh(geos.chassis, metalMat);
  deck.scale.set(2.8, 1.15, 0.9);
  deck.position.set(x, 0.65, z);
  parent.add(deck);

  const lcd = new THREE.Mesh(geos.lcd, lcdMat);
  lcd.scale.set(1.6, 0.55, 0.05);
  lcd.position.set(x - 0.25, 0.75, z + 0.48);
  parent.add(lcd);

  for (const dx of [0.95, 1.25]) {
    const knob = new THREE.Mesh(geos.knob, accentMat);
    knob.scale.set(0.22, 0.1, 0.22);
    knob.position.set(x + dx, 0.9, z + 0.25);
    parent.add(knob);
  }

  const eqs: ThreeNs.Mesh[] = [];
  for (let i = 0; i < 6; i += 1) {
    const bar = new THREE.Mesh(geos.bar, accentMat);
    bar.scale.set(0.1, 0.25 + (i % 3) * 0.12, 0.08);
    bar.position.set(x - 0.9 + i * 0.18, 0.45 + bar.scale.y / 2, z + 0.5);
    bar.name = `llama-eq-${i}`;
    parent.add(bar);
    eqs.push(bar);
  }
  return eqs;
}

/** Bandeja de playlist / CDs en la losa de proyecto. */
export function buildLlamaTray(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: LlamaGeos,
  metalMat: ThreeNs.Material,
  discMat: ThreeNs.Material,
  x: number,
  z: number,
  w: number,
): void {
  const tray = new THREE.Mesh(geos.chassis, metalMat);
  tray.scale.set(Math.max(1.4, w * 0.55), 0.16, 0.85);
  tray.position.set(x, 0.1, z);
  parent.add(tray);

  for (let i = 0; i < 3; i += 1) {
    const disc = new THREE.Mesh(geos.disc, discMat);
    disc.scale.set(0.35, 1, 0.35);
    disc.position.set(x - 0.4 + i * 0.4, 0.22, z + 0.05);
    disc.rotation.x = Math.PI / 2;
    parent.add(disc);
  }
}

/** Cables de audio: pares paralelos ligeramente offset. */
export function llamaWireSegs(pts: readonly [number, number][]): number[] {
  const out: number[] = [];
  const offsets = [-0.04, 0.04];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    for (const dx of offsets) {
      out.push(x0 + dx, 0.05, z0, x1 + dx, 0.05, z1);
    }
  }
  return out;
}
