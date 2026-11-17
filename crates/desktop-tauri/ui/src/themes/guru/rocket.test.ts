import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createRocketFx } from '../unix/rocket.ts';
import { TOP } from './rocket-build.ts';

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

/** Carcasa de disquete suelta (malla extruida directa del conjunto). */
const isShell = (o: THREE.Object3D): boolean => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.type === 'ExtrudeGeometry';

describe('DiskCopy del Ship it (piel guru)', () => {
  it('monta el puesto Amiga propio y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'guru');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    expect(count(root, (o) => (o as THREE.Mesh).isMesh)).toBeGreaterThan(90);
    expect(count(root, (o) => (o as THREE.InstancedMesh).isInstancedMesh)).toBeGreaterThanOrEqual(3);
    expect(fx.clearance).toBeGreaterThan(2);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('al desplegar DiskCopy imprime las ocho copias en corro alrededor del maestro', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'guru');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
    run(fx, 4.5);
    const copies = count(root, (o) => o.type === 'Group' && o.children.length === 2 && shown(o, root) && (o.children[0] as THREE.Mesh).geometry?.type === 'ExtrudeGeometry');
    expect(copies).toBe(8);
    fx.dispose();
  });

  it('recorre todas las fases y termina oculto tras el éxito o el fallo', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'guru');
      let t = 0;
      for (const phase of ['preparing', 'checking', 'deploying', 'unconfirmed', 'deploying'] as const) {
        fx.set({ phase, x: 0, y: 2, z: 0 });
        t = run(fx, 1.6, t);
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

  it('en el fallo el maestro se parte y sus restos quedan tendidos sobre el puesto', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'guru');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
    let t = run(fx, 5);
    fx.set({ phase: 'failure', x: 0, y: 0, z: 0 });
    t = run(fx, 4, t);
    const rig = root.children[0];
    const lying = rig.children.filter((o) => shown(o, root) && o.position.y >= TOP - 1e-6 && Math.abs(o.rotation.x) < 1e-6 && Math.abs(o.rotation.z) < 1e-6);
    // Dos carcasas, la ventanilla, el disco magnético y copias caídas encima del puesto.
    expect(lying.filter(isShell)).toHaveLength(2);
    expect(lying.length).toBeGreaterThanOrEqual(6);
    // Ninguna pieza se infla al escalarla (el conjunto sigue cabiendo sobre la torre).
    const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
    expect(Math.max(size.x, size.z)).toBeLessThan(2);
    run(fx, 3, t);
    expect(root.visible).toBe(false);
    fx.dispose();
  });

  it('se rearma tras un fallo: un nuevo envío vuelve a mostrar el puesto entero', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'guru');
    const root = parent.children[0];
    const visibleMeshes = (): number => count(root, (o) => (o as THREE.Mesh).isMesh && shown(o, root));
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    run(fx, 3);
    const before = visibleMeshes();
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    run(fx, 5);
    fx.set({ phase: 'failure', x: 0, y: 2, z: 0 });
    run(fx, 8);
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    run(fx, 3);
    expect(visibleMeshes()).toBe(before);
    fx.dispose();
  });
});
