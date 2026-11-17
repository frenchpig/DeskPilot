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

/** Mallas visibles de verdad (respetando la visibilidad de los padres). */
function visibleMeshes(root: THREE.Object3D): number {
  let n = 0;
  root.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) n += 1; });
  return n;
}

describe('arrastre a otro escritorio (piel pestana)', () => {
  it('monta la Deskbar con su ventana, declara su holgura y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'pestana');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    expect(fx.clearance).toBeGreaterThan(2.4);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    expect(count(root, (o) => (o as THREE.Mesh).isMesh)).toBeGreaterThan(150);
    fx.set(null);
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('al desplegar aparece el applet Workspaces y el hilo de cuentas', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'pestana');
    fx.set({ phase: 'checking', x: 0, y: 2, z: 0 });
    let t = run(fx, 2);
    const before = visibleMeshes(parent);
    const line = (): boolean => count(parent, (o) => (o as THREE.Line).isLine === true && !(o as THREE.LineSegments).isLineSegments && o.visible) === 1;
    expect(line()).toBe(false);
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    t = run(fx, 2, t);
    expect(visibleMeshes(parent)).toBeGreaterThan(before + 20);
    expect(line()).toBe(true);
    fx.set({ phase: 'unconfirmed', x: 0, y: 2, z: 0 });
    run(fx, 1, t);
    expect(line()).toBe(true);
    fx.dispose();
  });

  it('recorre todas las fases y termina oculto tras el éxito o el fallo', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'pestana');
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

  it('en el fallo la ventana se desmonta en widgets tendidos sobre la Deskbar', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'pestana');
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    let t = run(fx, 2.5);
    fx.set({ phase: 'failure', x: 0, y: 2, z: 0 });
    t = run(fx, 2.5, t);
    const stage = parent.children[0].children[0];
    const rig = stage.children[1];
    const lying = rig.children.filter((o) => o.visible && Math.abs(o.rotation.x + Math.PI / 2) < 1e-6);
    expect(lying.length).toBeGreaterThanOrEqual(9);
    const deckTop = new THREE.Vector3();
    for (const o of lying) {
      o.getWorldPosition(deckTop);
      expect(deckTop.y).toBeGreaterThan(2);
      expect(deckTop.y).toBeLessThan(2.5);
    }
    fx.dispose();
  });

  it('en el éxito la ventana encaja en su escritorio y se rearma para otro despacho', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'pestana');
    const root = parent.children[0];
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    run(fx, 3);
    const before = visibleMeshes(root);
    fx.set({ phase: 'success', x: 0, y: 2, z: 0 });
    run(fx, 1.6);
    const rig = root.children[0].children[1];
    expect(rig.visible).toBe(false);
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    run(fx, 3);
    expect(visibleMeshes(root)).toBe(before);
    fx.dispose();
  });
});
