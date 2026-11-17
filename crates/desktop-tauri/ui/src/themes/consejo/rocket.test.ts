import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createRocketFx } from '../unix/rocket.ts';
import { FLOORS, TOP } from './rocket-build.ts';

/** Avanza `seconds` de animación en pasos de 1/30 s. */
function run(fx: ReturnType<typeof createRocketFx>, seconds: number, from = 0): number {
  let t = from;
  for (let i = 0; i < Math.round(seconds * 30); i += 1) {
    t += 1 / 30;
    fx.frame(1 / 30, t);
  }
  return t;
}

/** Objeto visible de verdad: él y todos sus ancestros hasta `root`. */
function shown(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p && p !== root.parent; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Mallas instanciadas visibles bajo `root` con al menos una instancia dibujada. */
function instanced(root: THREE.Object3D): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh && shown(o, root)) out.push(o as THREE.InstancedMesh);
  });
  return out;
}

/** Fachadas del edificio (cajas con seis materiales) visibles; `lit` cuenta solo las encendidas. */
function facades(root: THREE.Object3D, lit?: boolean): number {
  let n = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !Array.isArray(m.material) || !shown(m, root)) return;
    const basic = (m.material[0] as THREE.Material).type === 'MeshBasicMaterial';
    if (lit === undefined || lit === basic) n += 1;
  });
  return n;
}

describe('inauguración del Ship it (piel consejo)', () => {
  it('monta el solar con grúa y edificio propios y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'consejo');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    let meshes = 0;
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes += 1;
    });
    expect(meshes).toBeGreaterThan(150);
    expect(fx.clearance).toBeGreaterThan(1.8);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('la grúa crece tramo a tramo al preparar y la estructura planta a planta al verificar', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'consejo');
    const root = parent.children[0];
    fx.set({ phase: 'preparing', x: 0, y: 0, z: 0 });
    run(fx, 0.75);
    const early = Math.max(...instanced(root).map((m) => m.count));
    run(fx, 2.5);
    const mast = Math.max(...instanced(root).map((m) => m.count));
    expect(mast).toBeGreaterThan(early);
    expect(facades(root)).toBe(0);
    fx.set({ phase: 'checking', x: 0, y: 0, z: 0 });
    run(fx, 6);
    fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
    run(fx, 5);
    expect(facades(root)).toBe(FLOORS);
    expect(facades(root, true)).toBe(0);
    fx.dispose();
  });

  it('en el éxito se encienden todas las ventanas y queda el confeti posado en el solar', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'consejo');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
    let t = run(fx, 5);
    fx.set({ phase: 'success', x: 0, y: 0, z: 0 });
    t = run(fx, 3.5, t);
    expect(facades(root, true)).toBe(FLOORS);
    const confetti = instanced(root).find((m) => m.count === 44);
    expect(confetti).toBeDefined();
    run(fx, 3, t);
    expect(root.visible).toBe(false);
    fx.dispose();
  });

  it('en el fallo el edificio se desploma en escombros y el rótulo queda tendido', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'consejo');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
    let t = run(fx, 5);
    fx.set({ phase: 'failure', x: 0, y: 0, z: 0 });
    t = run(fx, 4, t);
    expect(facades(root)).toBe(0);
    expect(instanced(root).some((m) => m.count >= 20 && (m.material as THREE.Material).type === 'MeshLambertMaterial' && m.instanceColor)).toBe(true);
    const lying: THREE.Object3D[] = [];
    root.children[0].children.forEach((o) => {
      if (shown(o, root) && Math.abs(o.rotation.x + Math.PI / 2) < 1e-6 && o.position.y >= TOP) lying.push(o);
    });
    expect(lying.length).toBeGreaterThanOrEqual(1);
    run(fx, 3, t);
    expect(root.visible).toBe(false);
    fx.dispose();
  });

  it('recorre todas las fases, termina oculto y se rearma tras un desenlace', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'consejo');
      const root = parent.children[0];
      let t = 0;
      for (const phase of ['preparing', 'checking', 'deploying', 'unconfirmed', 'deploying'] as const) {
        fx.set({ phase, x: 0, y: 2, z: 0 });
        t = run(fx, 1.6, t);
      }
      fx.set({ phase: end, x: 0, y: 2, z: 0 });
      t = run(fx, 1.5, t);
      expect(root.visible).toBe(true);
      t = run(fx, 12, t);
      fx.set({ phase: end, x: 0, y: 2, z: 0 });
      expect(root.visible).toBe(false);
      fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
      run(fx, 5, t);
      expect(root.visible).toBe(true);
      expect(facades(root)).toBe(FLOORS);
      fx.set(null);
      expect(root.visible).toBe(false);
      fx.dispose();
      expect(parent.children).toHaveLength(0);
    }
  });
});
