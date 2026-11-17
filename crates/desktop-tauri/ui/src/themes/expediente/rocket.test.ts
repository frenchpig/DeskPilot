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

/** Cuenta mallas visibles bajo `root` (respetando la visibilidad de los padres). */
function visibleMeshes(root: THREE.Object3D): number {
  let n = 0;
  root.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) n += 1; });
  return n;
}

describe('tirada del caso (piel expediente)', () => {
  it('monta la mesa de la tirada, declara su holgura y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'expediente');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    expect(fx.clearance).toBeGreaterThan(1.8);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    let meshes = 0;
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes += 1; });
    expect(meshes).toBeGreaterThan(150);
    fx.set(null);
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('las voces atan cabos al desplegar y cuelgan sin confirmar', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'expediente');
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    const before = visibleMeshes(parent);
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    run(fx, 2.5);
    expect(visibleMeshes(parent)).toBeGreaterThan(before + 16);
    fx.set({ phase: 'unconfirmed', x: 0, y: 2, z: 0 });
    run(fx, 1);
    expect(parent.children[0].visible).toBe(true);
    expect(visibleMeshes(parent)).toBeGreaterThan(before + 16);
    fx.dispose();
  });

  it('recorre todas las fases y termina oculto tras despachar o reventar el expediente', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'expediente');
      let t = 0;
      for (const phase of ['preparing', 'checking', 'deploying', 'unconfirmed', 'deploying'] as const) {
        fx.set({ phase, x: 0, y: 2, z: 0 });
        t = run(fx, 1, t);
      }
      fx.set({ phase: end, x: 0, y: 2, z: 0 });
      t = run(fx, 2, t);
      expect(parent.children[0].visible).toBe(true);
      run(fx, 12, t);
      expect(parent.children[0].visible).toBe(false);
      // La escena sigue llamando a `set` con la misma fase: no debe reaparecer.
      fx.set({ phase: end, x: 0, y: 2, z: 0 });
      fx.frame(1 / 30, 99);
      expect(parent.children[0].visible).toBe(false);
      fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
      fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
      expect(parent.children[0].visible).toBe(true);
      fx.dispose();
      fx.dispose();
      expect(parent.children).toHaveLength(0);
    }
  });
});
