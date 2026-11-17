import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createRocketFx } from '../unix/rocket.ts';
import { DIM } from './rocket-build.ts';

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

/** Objeto visible de verdad: él y todos sus ancestros hasta `root`. */
function shown(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p && p !== root.parent; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Mallas visibles bajo `root` que cumplen `is`. */
function visible(root: THREE.Object3D, is: (m: THREE.Mesh) => boolean = () => true): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && shown(o, root) && is(o as THREE.Mesh)) out.push(o as THREE.Mesh);
  });
  return out;
}

/** Gota maestra: la única esfera de alta resolución (40 segmentos) sin padre malla. */
function masterDrop(root: THREE.Object3D): THREE.Mesh {
  let found: THREE.Mesh | null = null;
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.SphereGeometry | undefined;
    if (!found && g?.type === 'SphereGeometry' && g.parameters.widthSegments === 40 && !(o.parent as THREE.Mesh).isMesh) found = o as THREE.Mesh;
  });
  if (!found) throw new Error('sin gota maestra');
  return found;
}

/** Cascos de arcilla (esferas parciales). */
const isShard = (m: THREE.Mesh): boolean => m.geometry.type === 'SphereGeometry' && (m.geometry as THREE.SphereGeometry).parameters.thetaLength < Math.PI;

describe('Desprendimiento de la gota del Ship it (piel goo)', () => {
  it('monta el crisol propio y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'goo');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    let meshes = 0;
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes += 1; });
    expect(meshes).toBeGreaterThan(60);
    expect(fx.clearance).toBeGreaterThan(2.5);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('al desplegar la gota se estira hacia los aros colgada de su cuello', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'goo');
    const root = parent.children[0];
    fx.set({ phase: 'checking', x: 0, y: 0, z: 0 });
    let t = run(fx, 1);
    const drop = masterDrop(root);
    const restY = drop.position.y;
    fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
    t = run(fx, 2.5, t);
    expect(drop.position.y).toBeGreaterThan(restY + 0.3);
    expect(drop.scale.y).toBeGreaterThan(drop.scale.x);
    expect(visible(root, (m) => m.geometry.type === 'LatheGeometry').length).toBeGreaterThanOrEqual(2);
    fx.set({ phase: 'success', x: 0, y: 0, z: 0 });
    run(fx, 0.6, t);
    expect(drop.position.y).toBeGreaterThan(DIM.ringY[1]);
    fx.dispose();
  });

  it('recorre todas las fases y termina oculto tras el éxito o el fallo', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'goo');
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

  it('en el fallo la gota se parte en cascos de arcilla que quedan tendidos en el crisol', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'goo');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
    let t = run(fx, 2.5);
    fx.set({ phase: 'failure', x: 0, y: 0, z: 0 });
    t = run(fx, 4, t);
    expect(masterDrop(root).visible).toBe(false);
    const shards = visible(root, isShard);
    expect(shards).toHaveLength(6);
    for (const s of shards) {
      expect(s.position.y).toBeLessThanOrEqual(DIM.rim + 0.01);
      expect(Math.hypot(s.position.x, s.position.z)).toBeLessThan(DIM.rimR);
    }
    const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
    // Ningún resto sale despedido fuera del crisol ni de su perilla.
    expect(Math.max(size.x, size.z)).toBeLessThan(2.8);
    run(fx, 3, t);
    expect(root.visible).toBe(false);
    fx.dispose();
  });

  it('se rearma tras un fallo: un nuevo envío vuelve a mostrar el crisol entero', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'goo');
    const root = parent.children[0];
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    run(fx, 3);
    const before = visible(root).length;
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    run(fx, 3);
    fx.set({ phase: 'failure', x: 0, y: 2, z: 0 });
    run(fx, 8);
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    run(fx, 3);
    expect(visible(root).length).toBe(before);
    expect(visible(root, isShard)).toHaveLength(0);
    fx.dispose();
  });
});
