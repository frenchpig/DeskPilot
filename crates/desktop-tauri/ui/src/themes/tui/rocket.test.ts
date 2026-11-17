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

/** Cuenta mallas y sprites visibles (con todos sus ancestros visibles) bajo `root`. */
function countVisible(root: THREE.Object3D): { meshes: number; sprites: number } {
  let meshes = 0;
  let sprites = 0;
  const walk = (o: THREE.Object3D): void => {
    if (!o.visible) return;
    if ((o as THREE.Mesh).isMesh) meshes += 1;
    if ((o as THREE.Sprite).isSprite) sprites += 1;
    for (const c of o.children) walk(c);
  };
  walk(root);
  return { meshes, sprites };
}

/** Mayor x (en el espacio de `root`) de las mallas visibles: hasta dónde llega el tren o la vía. */
function reach(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  let max = -Infinity;
  const p = new THREE.Vector3();
  root.traverseVisible((o) => {
    if ((o as THREE.Mesh).isMesh) max = Math.max(max, root.worldToLocal(o.getWorldPosition(p)).x);
  });
  return max;
}

/** Recorre preparar → verificar → desplegar, un segundo cada una. */
function countdown(fx: Fx): number {
  let t = 0;
  for (const phase of ['preparing', 'checking', 'deploying'] as const) {
    fx.set({ phase, x: 0, y: 0, z: 0 });
    t = run(fx, 1, t);
  }
  return t;
}

describe('tren sl (piel tui)', () => {
  it('monta estación, tren y vía propios, sin cohete, y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'tui');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    expect(fx.clearance).toBeGreaterThan(1.2);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    let meshes = 0;
    let sprites = 0;
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes += 1;
      if ((o as THREE.Sprite).isSprite) sprites += 1;
    });
    expect(meshes).toBeGreaterThan(400);
    expect(sprites).toBeGreaterThan(100);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('carga el vagón al preparar y la vía empieza a teclearse al desplegar', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'tui');
    const root = parent.children[0];
    fx.set({ phase: 'preparing', x: 0, y: 0, z: 0 });
    run(fx, 0.1);
    const empty = countVisible(root).meshes;
    run(fx, 4);
    expect(countVisible(root).meshes).toBeGreaterThan(empty);
    const parked = reach(root);
    fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
    run(fx, 2);
    expect(reach(root)).toBeGreaterThan(parked);
    fx.dispose();
  });

  it('en éxito el tren se aleja por la vía y al final todo queda oculto', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'tui');
    const root = parent.children[0];
    let t = countdown(fx);
    const before = reach(root);
    fx.set({ phase: 'success', x: 0, y: 0, z: 0 });
    t = run(fx, 2.5, t);
    expect(reach(root)).toBeGreaterThan(before + 1);
    run(fx, 14, t);
    expect(root.visible).toBe(false);
    fx.dispose();
  });

  it('en fallo descarrila, deja restos un rato y luego se oculta', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'tui');
    const root = parent.children[0];
    const t = countdown(fx);
    fx.set({ phase: 'failure', x: 0, y: 0, z: 0 });
    run(fx, 2, t);
    expect(root.visible).toBe(true);
    let tilted = false;
    root.traverse((o) => {
      if (Math.abs(o.rotation.z) > 0.3 && o.children.length > 10) tilted = true;
    });
    expect(tilted).toBe(true);
    run(fx, 12, t + 2);
    expect(root.visible).toBe(false);
    fx.dispose();
  });

  it('sin confirmar queda en el andén y una nueva salida recompone el tren tras descarrilar', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'tui');
    const root = parent.children[0];
    fx.set({ phase: 'checking', x: 0, y: 0, z: 0 });
    run(fx, 0.5);
    const intact = countVisible(root).meshes;
    fx.set({ phase: 'failure', x: 0, y: 0, z: 0 });
    run(fx, 2);
    fx.set({ phase: 'unconfirmed', x: 0, y: 0, z: 0 });
    run(fx, 3);
    expect(root.visible).toBe(true);
    fx.set(null);
    expect(root.visible).toBe(false);
    fx.set({ phase: 'checking', x: 0, y: 0, z: 0 });
    run(fx, 0.5);
    expect(countVisible(root).meshes).toBe(intact);
    fx.dispose();
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });
});
