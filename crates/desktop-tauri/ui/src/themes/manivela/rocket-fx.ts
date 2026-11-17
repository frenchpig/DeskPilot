/**
 * Efectos del lanzacartuchos de cuerda: pintor de la pantalla de 1 bit, destello de píxeles del «¡ding!», estela
 * tramada, «zZz» de la espera, polvo de bloques y restos del cartucho roto. Todo es tinta o papel y avanza a saltos.
 */
import type * as ThreeNs from 'three';
import { boxed, type Kit, SCREEN_H, SCREEN_W, type Screen } from './rocket-parts.ts';
import { cartGeometry, part, rand, TAU, type Vec3 } from './world-bits.ts';

/** Qué muestra la pantalla: cada fase tiene su dibujo. */
export type ScreenArt = 'load' | 'wind' | 'count' | 'ok' | 'fail' | 'ask';

const GLYPHS: Record<string, readonly string[]> = {
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '?': ['01110', '10001', '00001', '00110', '00100', '00000', '00100'],
  x: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  ok: ['0000000', '0000001', '0000011', '1000110', '1101100', '0111000', '0010000'],
  up: ['00100', '01110', '11111', '00100', '00100', '00100', '00100'],
};

/** Cuerpo con física a pasos: velocidad, giro y reposo al tocar suelo. */
export interface Body {
  obj: ThreeNs.Object3D;
  vel: ThreeNs.Vector3;
  spin: ThreeNs.Vector3;
  rest: boolean;
  /** Media altura con la que se apoya. */
  half: number;
}

/**
 * Pinta la pantalla de 1 bit (máscara alfa: 255 = tinta).
 *
 * @param art dibujo de la fase.
 * @param tick paso discreto (anima puntos, parpadeos y cuenta atrás).
 * @param wind nivel de cuerda 0..1 (barra del dibujo `wind`).
 */
export function paintScreen(screen: Screen, art: ScreenArt, tick: number, wind: number): void {
  const a = screen.alpha;
  a.fill(0);
  const dot = (x: number, y: number): void => {
    if (x >= 0 && y >= 0 && x < SCREEN_W && y < SCREEN_H) a[(SCREEN_H - 1 - y) * SCREEN_W + x] = 255;
  };
  const rect = (x: number, y: number, w: number, h: number): void => {
    for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) dot(x + i, y + j);
  };
  const glyph = (rows: readonly string[], x: number, y: number): void => {
    rows.forEach((row, j) => [...row].forEach((c, i) => c === '1' && dot(x + i, y + j)));
  };
  rect(0, 0, SCREEN_W, 1);
  rect(0, SCREEN_H - 1, SCREEN_W, 1);
  rect(0, 0, 1, SCREEN_H);
  rect(SCREEN_W - 1, 0, 1, SCREEN_H);
  if (art === 'load') {
    for (let i = 0; i <= tick % 4; i += 1) rect(6 + i * 4, 5, 2, 2);
  } else if (art === 'wind') {
    rect(3, 4, 18, 1);
    rect(3, 8, 18, 1);
    rect(3, 4, 1, 5);
    rect(20, 4, 1, 5);
    rect(5, 6, Math.round(14 * wind), 1);
    rect(5, 5, Math.round(14 * wind), 3);
  } else if (art === 'count') {
    const n = 3 - Math.floor(tick / 5);
    glyph(n > 0 ? GLYPHS[String(n)] : GLYPHS.up, 10, 2);
  } else if (art === 'ok') {
    glyph(GLYPHS.ok, 9, 2);
    if (tick < 8 && tick % 2 === 0) for (const [x, y] of [[3, 2], [20, 9], [4, 9], [19, 2]] as const) rect(x, y, 1, 1);
  } else if (art === 'fail') {
    glyph(GLYPHS.x, 10, 2);
  } else if (tick % 6 < 4) {
    glyph(GLYPHS['?'], 10, 2);
  }
  const data = screen.texture.image.data as Uint8Array;
  for (let i = 0; i < a.length; i += 1) data[i * 4 + 3] = a[i];
  screen.texture.needsUpdate = true;
}

/** Destello del «¡ding!»: 16 rayos de 3 píxeles (dos abanicos cruzados para leerse desde cualquier órbita). */
export interface Burst {
  group: ThreeNs.Group;
  /** Muestra hasta el anillo `ring` (0..2); negativo oculta. */
  show(ring: number): void;
}

/** Crea el destello de píxeles. */
export function createBurst(kit: Kit, rig: ThreeNs.Object3D, p: Vec3): Burst {
  const group = new kit.THREE.Group();
  group.position.set(p[0], p[1], p[2]);
  rig.add(group);
  const rings: ThreeNs.Mesh[][] = [[], [], []];
  for (let i = 0; i < 16; i += 1) {
    const a = ((i % 8) / 8) * TAU;
    const yaw = i < 8 ? 0 : Math.PI / 2;
    for (let k = 0; k < 3; k += 1) {
      const r = 0.28 + k * 0.17;
      const s = (i % 2 === 0 ? 0.08 : 0.055) * (1 - k * 0.18);
      const x = Math.cos(a) * r;
      const px = part(kit.THREE, group, kit.box, kit.ink, [s, s, s], [x * Math.cos(yaw), Math.sin(a) * r, x * Math.sin(yaw)]);
      rings[k].push(px);
    }
  }
  const show = (ring: number): void => {
    rings.forEach((row, k) => row.forEach((m) => (m.visible = k === ring || k === ring - 1)));
  };
  show(-1);
  return { group, show };
}

/** Estela tramada del vuelo: píxeles que quedan atrás y encogen a saltos. */
export interface Trail {
  drop(x: number, y: number, z: number, tick: number): void;
  step(): void;
  hide(): void;
}

/** Crea la estela de `n` píxeles reciclados. */
export function createTrail(kit: Kit, rig: ThreeNs.Object3D, n: number): Trail {
  const pool = Array.from({ length: n }, () => {
    const m = part(kit.THREE, rig, kit.box, kit.ink, [0.08, 0.08, 0.08], [0, 0, 0]);
    m.visible = false;
    return { m, life: 0 };
  });
  let next = 0;
  return {
    drop(x, y, z, tick) {
      for (const side of [-1, 1]) {
        const p = pool[next];
        next = (next + 1) % n;
        p.life = 9;
        p.m.position.set(x + side * (tick % 2 === 0 ? 0.08 : 0.14), y, z + (tick % 2 === 0 ? 0.04 : -0.04));
        p.m.scale.setScalar(0.09);
        p.m.visible = true;
      }
    },
    step() {
      for (const p of pool) {
        if (!p.m.visible) continue;
        p.life -= 1;
        p.m.scale.setScalar(0.03 * Math.ceil(p.life / 3));
        p.m.visible = p.life > 0;
      }
    },
    hide() {
      for (const p of pool) p.m.visible = false;
    },
  };
}

/** «zZz» de la espera: tres zetas de píxeles que suben a saltos desde la llave. */
export interface Snore {
  step(tick: number, still: boolean): void;
  hide(): void;
}

/** Crea las zetas (barra superior, diagonal e inferior). */
export function createSnore(kit: Kit, rig: ThreeNs.Object3D): Snore {
  const zs = [0.12, 0.17, 0.24].map((s) => {
    const g = new kit.THREE.Group();
    rig.add(g);
    part(kit.THREE, g, kit.box, kit.ink, [s, s * 0.2, s * 0.2], [0, s / 2, 0]);
    part(kit.THREE, g, kit.box, kit.ink, [s, s * 0.2, s * 0.2], [0, -s / 2, 0]);
    part(kit.THREE, g, kit.box, kit.ink, [s * 1.25, s * 0.2, s * 0.2], [0, 0, 0]).rotation.z = Math.atan2(1, 1);
    g.visible = false;
    return g;
  });
  return {
    step(tick, still) {
      zs.forEach((g, i) => {
        const k = still ? i * 4 : (tick + i * 4) % 12;
        g.position.set(0.18 + k * 0.035, 1.45 + k * 0.075, -0.1);
        g.visible = still || k < 11;
      });
    },
    hide() {
      for (const g of zs) g.visible = false;
    },
  };
}

/** Nube de polvo de bloques (papel con contorno) que se abre a saltos y se apaga. */
export interface Dust {
  burst(x: number, y: number, z: number): void;
  step(): void;
  hide(): void;
}

/** Crea `n` bloques de polvo. */
export function createDust(kit: Kit, rig: ThreeNs.Object3D, n: number): Dust {
  const pool = Array.from({ length: n }, (_, i) => {
    const m = boxed(kit, rig, [1, 1, 1], [0, 0, 0]);
    m.visible = false;
    const a = (i / n) * TAU;
    return { m, dir: [Math.cos(a), 0.35 + rand(i) * 0.5, Math.sin(a)] as const, age: 0 };
  });
  return {
    burst(x, y, z) {
      for (const p of pool) {
        p.age = 0;
        p.m.position.set(x, y, z);
        p.m.visible = true;
      }
    },
    step() {
      for (const p of pool) {
        if (!p.m.visible) continue;
        p.age += 1;
        p.m.position.x += p.dir[0] * 0.07;
        p.m.position.y += p.dir[1] * 0.05;
        p.m.position.z += p.dir[2] * 0.07;
        p.m.scale.setScalar(0.06 + Math.min(p.age, 4) * 0.035);
        p.m.visible = p.age < 9;
      }
    },
    hide() {
      for (const p of pool) p.m.visible = false;
    },
  };
}

/** Restos del cartucho roto: dos mitades, jirones de etiqueta y astillas de plástico. */
export interface Shards {
  bodies: Body[];
  hide(): void;
}

/** Crea los restos (ocultos hasta el choque). */
export function createShards(kit: Kit, rig: ThreeNs.Object3D): Shards {
  const { THREE, own } = kit;
  const half = own(cartGeometry(THREE));
  const bodies: Body[] = [];
  const add = (obj: ThreeNs.Object3D, h: number): void => {
    obj.visible = false;
    bodies.push({ obj, vel: new THREE.Vector3(), spin: new THREE.Vector3(), rest: false, half: h });
  };
  for (const sx of [-1, 1]) {
    const g = new THREE.Group();
    rig.add(g);
    part(THREE, g, half, kit.ink, [0.24, 0.6, 0.12], [0, 0, 0]);
    boxed(kit, g, [0.17, 0.28, 0.02], [-sx * 0.02, 0.05, 0.065]);
    add(g, 0.06);
  }
  for (let i = 0; i < 3; i += 1) add(boxed(kit, rig, [0.09 + i * 0.02, 0.012, 0.07], [0, 0, 0]), 0.006);
  for (let i = 0; i < 14; i += 1) {
    const s = 0.04 + rand(i + 3) * 0.05;
    add(part(THREE, rig, kit.box, kit.ink, [s, s, s], [0, 0, 0]), s / 2);
  }
  return {
    bodies,
    hide() {
      for (const b of bodies) b.obj.visible = false;
    },
  };
}
