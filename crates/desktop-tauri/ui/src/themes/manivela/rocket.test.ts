import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createRocketFx } from '../unix/rocket.ts';

type Fx = ReturnType<typeof createRocketFx>;

/** Avanza `seconds` de animación en pasos de 1/30 s. */
function run(fx: Fx, seconds: number, from = 0): number {
  let t = from;
  for (let i = 0; i < Math.round(seconds * 30); i += 1) {
    t += 1 / 30;
    fx.frame(1 / 30, t);
  }
  return t;
}

/** Cuenta las mallas visibles bajo `root` (respetando la visibilidad de los padres). */
function visibleMeshes(root: THREE.Object3D): number {
  let n = 0;
  const walk = (o: THREE.Object3D): void => {
    if (!o.visible) return;
    if ((o as THREE.Mesh).isMesh) n += 1;
    o.children.forEach(walk);
  };
  walk(root);
  return n;
}

describe('lanzacartuchos de cuerda (piel manivela)', () => {
  it('monta su propio aparato, libra la marca «?» y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'manivela');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    fx.set({ phase: 'preparing', x: 1, y: 3, z: 2 });
    expect(fx.clearance).toBeGreaterThan(2);
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 3, 2]);
    let meshes = 0;
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes += 1; });
    expect(meshes).toBeGreaterThan(150);
    fx.set(null);
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('monta pieza a pieza al preparar y llena el medidor al dar cuerda', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'manivela');
    const root = parent.children[0];
    fx.set({ phase: 'preparing', x: 0, y: 3, z: 0 });
    const early = visibleMeshes(root);
    let t = run(fx, 2);
    expect(visibleMeshes(root)).toBeGreaterThan(early);
    fx.set({ phase: 'checking', x: 0, y: 3, z: 0 });
    t = run(fx, 2.5, t);
    fx.set({ phase: 'deploying', x: 0, y: 3, z: 0 });
    run(fx, 1, t);
    expect(root.visible).toBe(true);
    fx.dispose();
  });

  it('recorre todas las fases y termina oculto tras el despegue o la rotura', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'manivela');
      const root = parent.children[0];
      let t = 0;
      for (const phase of ['preparing', 'checking', 'deploying'] as const) {
        fx.set({ phase, x: 0, y: 3, z: 0 });
        t = run(fx, 1, t);
      }
      fx.set({ phase: end, x: 0, y: 3, z: 0 });
      t = run(fx, 1.5, t);
      expect(root.visible).toBe(true);
      t = run(fx, 6, t);
      expect(root.visible).toBe(false);
      // La escena sigue llamando a `set` con la misma fase: no debe reaparecer.
      fx.set({ phase: end, x: 0, y: 3, z: 0 });
      run(fx, 1, t);
      expect(root.visible).toBe(false);
      fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
      expect(root.visible).toBe(false);
      fx.dispose();
      expect(parent.children).toHaveLength(0);
    }
  });

  it('sin confirmar queda visible esperando y vuelve a montarse tras un desenlace', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'manivela');
    const root = parent.children[0];
    fx.set({ phase: 'failure', x: 0, y: 1.2, z: 0 });
    let t = run(fx, 8);
    expect(root.visible).toBe(false);
    fx.set({ phase: 'unconfirmed', x: 0, y: 1.2, z: 0 });
    t = run(fx, 3, t);
    expect(root.visible).toBe(true);
    fx.set({ phase: 'preparing', x: 0, y: 1.2, z: 0 });
    run(fx, 3, t);
    expect(root.visible).toBe(true);
    fx.dispose();
    fx.dispose();
  });
});
