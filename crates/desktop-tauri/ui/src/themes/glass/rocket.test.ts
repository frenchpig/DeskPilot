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

/** Cuenta las mallas visibles bajo `root` (respetando la visibilidad de los padres). */
function visibleMeshes(root: THREE.Object3D): number {
  let n = 0;
  root.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) n += 1; });
  return n;
}

/** Caja que envuelve lo visible de `root` (en su propio espacio). */
function visibleBox(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  root.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) box.expandByObject(o, false); });
  return box;
}

describe('correo neumático Neo Wiwo (piel glass)', () => {
  it('monta estación, arco y buzón grandes y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'glass');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    run(fx, 0.5);
    let meshes = 0;
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes += 1; });
    expect(meshes).toBeGreaterThan(200);
    // Se lee desde la cámara del Mundo: el arco sube más de tres unidades y se abre más de dos.
    const box = visibleBox(root);
    expect(box.max.y - 2).toBeGreaterThan(3.2);
    expect(box.max.x - box.min.x).toBeGreaterThan(2.4);
    expect(fx.clearance).toBeGreaterThan(box.max.y - 2);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    expect(root.visible).toBe(false);
    fx.set(null);
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('recorre todas las fases sin errores y termina oculto tras entregar o reventar', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'glass');
      let t = 0;
      for (const phase of ['preparing', 'checking', 'deploying', 'unconfirmed', 'deploying'] as const) {
        fx.set({ phase, x: 0, y: 0, z: 0 });
        t = run(fx, 1, t);
      }
      fx.set({ phase: end, x: 0, y: 0, z: 0 });
      t = run(fx, 1.5, t);
      expect(parent.children[0].visible).toBe(true);
      run(fx, 14, t);
      expect(parent.children[0].visible).toBe(false);
      fx.dispose();
    }
  });

  it('al entregar la cápsula cruza el arco y queda en el buzón con la insignia', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'glass');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
    let t = run(fx, 1.5);
    fx.set({ phase: 'success', x: 0, y: 0, z: 0 });
    t = run(fx, 1.4, t);
    const inFlight = visibleBox(root).max.y;
    t = run(fx, 2, t);
    let capsuleX = -Infinity;
    root.traverseVisible((o) => { if (o.name === 'capsule') capsuleX = o.position.x; });
    expect(capsuleX).toBeGreaterThan(1.5);
    expect(inFlight).toBeGreaterThan(3);
    run(fx, 0.5, t);
    let chip = false;
    root.traverseVisible((o) => { if (o.name === 'chip') chip = true; });
    expect(chip).toBe(true);
    fx.dispose();
  });

  it('al reventar deja restos sobre la cubierta y al reiniciar recompone el tubo', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'glass');
    const root = parent.children[0];
    fx.set({ phase: 'preparing', x: 0, y: 0, z: 0 });
    run(fx, 0.5);
    const intact = visibleMeshes(root);
    fx.set({ phase: 'failure', x: 0, y: 0, z: 0 });
    run(fx, 4);
    expect(root.visible).toBe(true);
    let low = 0;
    root.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh && o.parent === root && o.position.y < 1.5 && o.position.y > 1) low += 1; });
    expect(low).toBeGreaterThan(8);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    fx.set({ phase: 'preparing', x: 0, y: 0, z: 0 });
    run(fx, 0.5);
    expect(visibleMeshes(root)).toBe(intact);
    fx.dispose();
  });
});
