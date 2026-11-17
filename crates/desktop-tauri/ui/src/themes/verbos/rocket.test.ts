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
  root.traverseVisible((o) => {
    if ((o as THREE.Mesh).isMesh) n += 1;
  });
  return n;
}

/** Busca la primera `InstancedMesh` visible con al menos una pieza dibujada. */
function liveParticles(root: THREE.Object3D): number {
  let n = 0;
  root.traverseVisible((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) n += 1;
  });
  return n;
}

describe('cañonazo del cofre (piel verbos)', () => {
  it('monta la plataforma de artillería, declara su holgura y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'verbos');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    expect(fx.clearance).toBeGreaterThan(2);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    let meshes = 0;
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes += 1;
    });
    expect(meshes).toBeGreaterThan(40);
    fx.set(null);
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('iza el cofre al preparar, prende la mecha al desplegar y la deja humeando sin confirmar', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'verbos');
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    let t = run(fx, 1.5);
    const hoisting = visibleMeshes(parent);
    t = run(fx, 2, t);
    // El cofre ya está dentro del cañón: se ve menos que mientras colgaba.
    expect(visibleMeshes(parent)).toBeLessThan(hoisting);
    fx.set({ phase: 'checking', x: 0, y: 2, z: 0 });
    t = run(fx, 1.6, t);
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    t = run(fx, 2, t);
    expect(liveParticles(parent)).toBeGreaterThan(0);
    const burning = visibleMeshes(parent);
    fx.set({ phase: 'unconfirmed', x: 0, y: 2, z: 0 });
    run(fx, 1, t);
    expect(parent.children[0].visible).toBe(true);
    // Sin chispa (cuatro rayos), pero la mecha sigue ahí.
    expect(visibleMeshes(parent)).toBeLessThan(burning);
    fx.dispose();
  });

  it('recorre todas las fases y termina oculto tras el disparo o el reventón', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'verbos');
      let t = 0;
      for (const phase of ['preparing', 'checking', 'deploying', 'unconfirmed', 'deploying'] as const) {
        fx.set({ phase, x: 0, y: 2, z: 0 });
        t = run(fx, 1, t);
      }
      fx.set({ phase: end, x: 0, y: 2, z: 0 });
      t = run(fx, 2, t);
      expect(parent.children[0].visible).toBe(true);
      expect(liveParticles(parent)).toBeGreaterThan(0);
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

  it('si la carga se corta, al desplegar el cofre ya está dentro del cañón (no queda colgando)', () => {
    const meshesAfter = (loadSeconds: number): number => {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'verbos');
      fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
      const t = run(fx, loadSeconds);
      fx.set({ phase: 'unconfirmed', x: 0, y: 2, z: 0 });
      run(fx, 1, t);
      const n = visibleMeshes(parent);
      fx.dispose();
      return n;
    };
    expect(meshesAfter(1.2)).toBe(meshesAfter(4));
  });

  it('entra directamente en un desenlace sin pasar por la carga', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'verbos');
    fx.set({ phase: 'failure', x: 0, y: 1, z: 0 });
    run(fx, 3);
    expect(parent.children[0].visible).toBe(true);
    run(fx, 4, 3);
    expect(parent.children[0].visible).toBe(false);
    fx.dispose();
  });
});
