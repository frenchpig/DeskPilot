import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createRocketFx } from '../unix/rocket.ts';

/** Avanza `seconds` de animación en pasos de 1/30 s. */
function run(fx: ReturnType<typeof createRocketFx>, seconds: number, from = 0): number {
  let t = from;
  for (let i = 0; i < Math.round(seconds * 30); i += 1) {
    t += 1 / 30;
    fx.frame(1 / 30, t);
  }
  return t;
}

/** Cuenta objetos bajo `root` que cumplen `is`. */
function count(root: THREE.Object3D, is: (o: THREE.Object3D) => boolean): number {
  let n = 0;
  root.traverse((o) => { if (is(o)) n += 1; });
  return n;
}

/** Objeto visible de verdad: él y todos sus ancestros hasta `root`. */
function shown(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p && p !== root.parent; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Primer descendiente con ese nombre. */
function named(root: THREE.Object3D, name: string): THREE.Object3D {
  const o = root.getObjectByName(name);
  if (!o) throw new Error(`falta ${name}`);
  return o;
}

describe('grabador de CD del Ship it (piel llama)', () => {
  it('monta su propio grabador, no el cohete genérico, y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'llama');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    expect(count(root, (o) => (o as THREE.Mesh).isMesh)).toBeGreaterThan(100);
    expect(count(root, (o) => o.name === 'llama-shard')).toBe(9);
    expect(count(root, (o) => o.name === 'llama-viz-bar')).toBe(14);
    expect(fx.clearance).toBeGreaterThan(2);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('al preparar sube el mástil, abre la tapa y deja caer el disco en el pozo', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'llama');
    const root = parent.children[0];
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    run(fx, 0.05);
    const disc = named(root, 'llama-disc');
    expect(shown(disc, root)).toBe(false);
    run(fx, 3);
    expect(shown(disc, root)).toBe(true);
    const deck = disc.parent!.parent!.parent!.parent!;
    expect(deck.position.y).toBeGreaterThan(0.7);
    expect(deck.scale.x).toBeCloseTo(1);
    fx.dispose();
  });

  it('al grabar oscurece pistas y el láser queda encendido', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'llama');
    const root = parent.children[0];
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    let t = run(fx, 2.5);
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    t = run(fx, 4, t);
    const spin = named(root, 'llama-disc').parent!;
    const rings = spin.children.filter((o) => (o as THREE.Mesh).geometry?.type === 'RingGeometry') as THREE.Mesh[];
    const burned = rings.filter((r) => (r.material as THREE.MeshBasicMaterial).opacity > 0.5).length;
    expect(burned).toBeGreaterThan(2);
    fx.dispose();
  });

  it('recorre todas las fases y termina oculto tras el éxito o el fallo', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'llama');
      let t = 0;
      for (const phase of ['preparing', 'checking', 'deploying', 'unconfirmed', 'deploying'] as const) {
        fx.set({ phase, x: 0, y: 2, z: 0 });
        t = run(fx, 1.2, t);
      }
      fx.set({ phase: end, x: 0, y: 2, z: 0 });
      t = run(fx, 1.5, t);
      expect(parent.children[0].visible).toBe(true);
      run(fx, 12, t);
      fx.set({ phase: end, x: 0, y: 2, z: 0 });
      expect(parent.children[0].visible).toBe(false);
      fx.dispose();
      expect(parent.children).toHaveLength(0);
    }
  });

  it('en el éxito el disco sube, se vuelve de oro y queda enmarcado', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'llama');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    let t = run(fx, 2);
    fx.set({ phase: 'success', x: 0, y: 2, z: 0 });
    t = run(fx, 3, t);
    const disc = named(root, 'llama-disc') as THREE.Mesh;
    const rig = disc.parent!.parent!.parent!;
    expect(rig.position.y).toBeGreaterThan(1);
    expect(rig.rotation.x).toBeCloseTo(Math.PI / 2);
    const top = (disc.material as THREE.MeshLambertMaterial[])[1];
    expect(top.color.b).toBeLessThan(top.color.r * 0.5);
    fx.dispose();
  });

  it('en el fallo el disco estalla y deja esquirlas tumbadas sobre la cubierta', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'llama');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    let t = run(fx, 2);
    fx.set({ phase: 'failure', x: 0, y: 2, z: 0 });
    t = run(fx, 3, t);
    expect(shown(named(root, 'llama-disc'), root)).toBe(false);
    const lying: THREE.Object3D[] = [];
    root.traverse((o) => {
      if (o.name === 'llama-shard' && shown(o, root) && Math.abs(o.rotation.x) < 1e-9 && Math.abs(o.rotation.z) < 1e-9) lying.push(o);
    });
    expect(lying.length).toBeGreaterThanOrEqual(3);
    fx.dispose();
  });

  it('se rearma tras un fallo: una nueva grabación vuelve a mostrar el disco entero', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'llama');
    const root = parent.children[0];
    fx.set({ phase: 'failure', x: 0, y: 2, z: 0 });
    run(fx, 8);
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    run(fx, 3);
    expect(shown(named(root, 'llama-disc'), root)).toBe(true);
    expect(count(root, (o) => o.name === 'llama-shard' && o.visible)).toBe(0);
    fx.dispose();
  });
});
