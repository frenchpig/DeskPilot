/**
 * Partículas del correo neumático glass: nubes suaves (vapor lila de presión y fugas), cristales del tubo que vuelan
 * y se quedan sobre la cubierta, y destellos de marca que suben al entregar. Pools fijos: nada se asigna por fotograma.
 */
import type * as ThreeNs from 'three';
import { DECK_HALF_X, DECK_HALF_Z, DECK_TOP, SMOKE, glassMaterial, type Own } from './rocket-build.ts';
import { G } from './world-core.ts';

type Three = typeof ThreeNs;

const PUFF_COUNT = 72;
const SHARD_COUNT = 40;
const GLINT_COUNT = 26;
/** Gravedad de restos y cristales. */
const GRAVITY = 5.2;
/** Altura bajo la que una pieza caída fuera de la cubierta se apaga. */
const FALL_OUT = -3;

/** Opciones de una bocanada. */
export interface PuffOpts {
  color?: number;
  life: number;
  from: number;
  to: number;
  opacity?: number;
  rise?: number;
}

/** Pieza con física simple: gravedad, giro y reposo sobre la cubierta. */
export interface Body {
  part: ThreeNs.Object3D;
  vel: ThreeNs.Vector3;
  spin: ThreeNs.Vector3;
  rest: boolean;
  /** Altura de reposo sobre la cara de la cubierta. */
  lift: number;
}

/**
 * Generador pseudoaleatorio con semilla: el humo y los cristales varían entre sí pero se repiten igual en cada
 * lanzamiento.
 *
 * @param seed semilla inicial.
 * @returns función que devuelve valores en [0, 1).
 */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Avanza una pieza con gravedad; si cae dentro de la cubierta se queda tendida en ella, si cae fuera sigue hasta
 * perderse bajo el mundo.
 *
 * @param b pieza.
 * @param dt segundos.
 */
export function stepBody(b: Body, dt: number): void {
  if (b.rest || !b.part.visible) return;
  b.vel.y -= GRAVITY * dt;
  const p = b.part.position;
  p.addScaledVector(b.vel, dt);
  b.part.rotation.x += b.spin.x * dt;
  b.part.rotation.y += b.spin.y * dt;
  b.part.rotation.z += b.spin.z * dt;
  const onDeck = Math.abs(p.x) < DECK_HALF_X && Math.abs(p.z) < DECK_HALF_Z;
  if (onDeck && b.vel.y < 0 && p.y <= DECK_TOP + b.lift) {
    p.y = DECK_TOP + b.lift;
    if (b.vel.y < -1.2) {
      // Un rebote corto antes de quedarse quieta.
      b.vel.set(b.vel.x * 0.35, -b.vel.y * 0.25, b.vel.z * 0.35);
      b.spin.multiplyScalar(0.4);
      return;
    }
    b.rest = true;
    b.part.rotation.x = Math.round(b.part.rotation.x / Math.PI) * Math.PI + (b.spin.x > 0 ? 0.08 : -0.08);
  } else if (p.y < FALL_OUT) b.part.visible = false;
}

/** Pool de nubes. */
export interface Puffs {
  emit(at: ThreeNs.Vector3, vel: ThreeNs.Vector3, opts: PuffOpts): void;
  /** @returns si queda alguna nube viva. */
  step(dt: number): boolean;
  hide(): void;
}

/**
 * Nubes suaves (esferas lisas, como las del cielo glass) que crecen, suben y se desvanecen.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param root grupo donde viven.
 * @param rnd aleatorio con semilla.
 * @returns pool de nubes.
 */
export function createPuffs(THREE: Three, own: Own, root: ThreeNs.Object3D, rnd: () => number): Puffs {
  const geo = own(new THREE.SphereGeometry(1, 12, 9));
  const pool = Array.from({ length: PUFF_COUNT }, () => {
    const mat = own(new THREE.MeshLambertMaterial({ color: SMOKE, transparent: true, opacity: 0, depthWrite: false }));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    root.add(mesh);
    return { mesh, mat, vel: new THREE.Vector3(), age: 0, life: 1, from: 0, to: 0, opacity: 0, rise: 0 };
  });
  let next = 0;
  return {
    emit(at, vel, opts) {
      const p = pool[next];
      next = (next + 1) % PUFF_COUNT;
      p.mesh.position.copy(at);
      p.mesh.rotation.set(rnd() * 6, rnd() * 6, 0);
      p.vel.copy(vel);
      p.mat.color.set(opts.color ?? SMOKE);
      // Autoiluminación parcial: sin ella el vapor claro se sombrea en gris sucio sobre el beige.
      p.mat.emissive.set(opts.color ?? SMOKE).multiplyScalar(0.5);
      p.age = 0;
      p.life = opts.life;
      p.from = opts.from;
      p.to = opts.to;
      p.opacity = opts.opacity ?? 0.8;
      p.rise = opts.rise ?? 0.15;
      p.mesh.scale.setScalar(opts.from);
      p.mesh.visible = true;
    },
    step(dt) {
      let alive = false;
      for (const p of pool) {
        if (!p.mesh.visible) continue;
        p.age += dt;
        const k = p.age / p.life;
        if (k >= 1) {
          p.mesh.visible = false;
          continue;
        }
        alive = true;
        const ease = 1 - (1 - k) * (1 - k);
        p.mesh.scale.setScalar(p.from + (p.to - p.from) * ease);
        p.mat.opacity = p.opacity * (1 - k) ** 1.3;
        p.vel.multiplyScalar(Math.max(0, 1 - dt * 1.5));
        p.vel.y += p.rise * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
      }
      return alive;
    },
    hide() {
      for (const p of pool) p.mesh.visible = false;
    },
  };
}

/** Pool de cristales rotos. */
export interface Shards {
  burst(center: ThreeNs.Vector3): void;
  step(dt: number): void;
  hide(): void;
}

/**
 * Esquirlas de cristal lila, blanco y azul: salen disparadas al estallar, giran, rebotan y quedan sobre la cubierta
 * reflejando la luz; las que caen fuera se pierden.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param root grupo donde viven.
 * @param rnd aleatorio con semilla.
 * @returns pool de cristales.
 */
export function createShards(THREE: Three, own: Own, root: ThreeNs.Object3D, rnd: () => number): Shards {
  const geo = own(new THREE.TetrahedronGeometry(1));
  const mats = [glassMaterial(THREE, own, G.lilac, 0.75), glassMaterial(THREE, own, 0xffffff, 0.6), glassMaterial(THREE, own, G.blue, 0.8), glassMaterial(THREE, own, 0x9fa2ff, 0.7)];
  const bodies: Body[] = Array.from({ length: SHARD_COUNT }, (_, i) => {
    const m = new THREE.Mesh(geo, mats[i % mats.length]);
    const s = 0.025 + rnd() * 0.045;
    m.scale.set(s, s * 0.22, s * (0.6 + rnd() * 0.8));
    m.visible = false;
    root.add(m);
    return { part: m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), rest: false, lift: s * 0.2 };
  });
  return {
    burst(center) {
      for (const b of bodies) {
        const a = rnd() * Math.PI * 2;
        // El tubo revienta en lo alto: la mayoría de los cristales debe caer sobre la cubierta, no lejos de ella.
        const out = 0.15 + rnd() * 0.6;
        b.part.position.set(center.x + (rnd() - 0.5) * 0.6, center.y + (rnd() - 0.5) * 0.3, center.z + (rnd() - 0.5) * 0.25);
        b.part.rotation.set(rnd() * 6, rnd() * 6, rnd() * 6);
        b.vel.set(Math.cos(a) * out, 0.4 + rnd() * 1.4, Math.sin(a) * out * 0.6);
        b.spin.set(rnd() * 14 - 7, rnd() * 10 - 5, rnd() * 14 - 7);
        b.rest = false;
        b.part.visible = true;
      }
    },
    step(dt) {
      for (const b of bodies) stepBody(b, dt);
    },
    hide() {
      for (const b of bodies) b.part.visible = false;
    },
  };
}

/** Pool de destellos de éxito. */
export interface Glints {
  burst(at: ThreeNs.Vector3): void;
  step(dt: number): void;
  hide(): void;
}

/**
 * Destellos lima, azules y blancos que suben girando alrededor del punto de entrega cuando la cápsula llega.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param root grupo donde viven.
 * @param rnd aleatorio con semilla.
 * @returns pool de destellos.
 */
export function createGlints(THREE: Three, own: Own, root: ThreeNs.Object3D, rnd: () => number): Glints {
  const geo = own(new THREE.OctahedronGeometry(0.028));
  const mats = [G.lime, G.blue, G.blue300, 0xffffff].map((color) => own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false })));
  const pool = Array.from({ length: GLINT_COUNT }, (_, i) => {
    const mesh = new THREE.Mesh(geo, mats[i % mats.length]);
    mesh.visible = false;
    root.add(mesh);
    return { mesh, vel: new THREE.Vector3(), age: 0, size: 1 };
  });
  return {
    burst(at) {
      for (const [i, g] of pool.entries()) {
        const a = (i / GLINT_COUNT) * Math.PI * 2 + rnd() * 0.3;
        const r = 0.25 + rnd() * 0.25;
        g.mesh.position.set(at.x + Math.cos(a) * r, at.y + rnd() * 0.1, at.z + Math.sin(a) * r);
        g.vel.set(Math.cos(a) * (0.3 + rnd() * 0.5), 0.8 + rnd() * 1.4, Math.sin(a) * (0.3 + rnd() * 0.5));
        g.age = -rnd() * 0.4;
        g.size = 0.6 + rnd() * 0.9;
        g.mesh.scale.setScalar(g.size);
        g.mesh.visible = true;
      }
    },
    step(dt) {
      for (const g of pool) {
        if (!g.mesh.visible) continue;
        g.age += dt;
        if (g.age < 0) continue;
        g.vel.multiplyScalar(Math.max(0, 1 - dt * 0.9));
        g.mesh.position.addScaledVector(g.vel, dt);
        g.mesh.rotation.y += dt * 6;
        g.mesh.rotation.x += dt * 3;
        g.mesh.scale.setScalar(g.size * Math.max(0, 1 - g.age / 2.6));
        if (g.age > 2.6) g.mesh.visible = false;
      }
    },
    hide() {
      for (const g of pool) g.mesh.visible = false;
    },
  };
}
