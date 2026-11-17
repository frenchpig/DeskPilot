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

/** Cuenta mallas visibles (con toda su cadena de padres visible) bajo `root`. */
function shownMeshes(root: THREE.Object3D): number {
  let n = 0;
  const walk = (o: THREE.Object3D): void => {
    if (!o.visible) return;
    if ((o as THREE.Mesh).isMesh) n += 1;
    for (const c of o.children) walk(c);
  };
  walk(root);
  return n;
}

/** Altura máxima (en el espacio del conjunto) de las mallas visibles. */
function topOf(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const walk = (o: THREE.Object3D): void => {
    if (!o.visible) return;
    if ((o as THREE.Mesh).isMesh) box.expandByObject(o);
    for (const c of o.children) walk(c);
  };
  for (const c of root.children) walk(c);
  return box.max.y - root.position.y;
}

describe('farol volador (piel bitacora)', () => {
  it('monta la cofa con el farol, el brasero, el atril, el mapa y la brújula, y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'bitacora');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    run(fx, 1);
    expect(shownMeshes(root)).toBeGreaterThan(40);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('el farol flotando sin confirmar queda por debajo de la holgura de la marca «?»', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'bitacora');
    fx.set({ phase: 'unconfirmed', x: 0, y: 3, z: 0 });
    run(fx, 4);
    expect(fx.clearance).toBeGreaterThan(topOf(parent.children[0]));
    fx.dispose();
  });

  it('recorre todas las fases sin errores y termina oculto tras subir o arder', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'bitacora');
      let t = 0;
      for (const phase of ['preparing', 'checking', 'deploying', 'unconfirmed', 'deploying'] as const) {
        fx.set({ phase, x: 0, y: 2, z: 0 });
        t = run(fx, 1.2, t);
      }
      fx.set({ phase: end, x: 0, y: 2, z: 0 });
      t = run(fx, 2, t);
      expect(parent.children[0].visible).toBe(true);
      run(fx, 12, t);
      expect(parent.children[0].visible).toBe(false);
      fx.dispose();
      expect(parent.children).toHaveLength(0);
    }
  });

  it('en éxito el farol sube y se vuelve estrella; en fallo cae ceniza sobre la cofa', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'bitacora');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
    run(fx, 2);
    const before = topOf(root);
    fx.set({ phase: 'success', x: 0, y: 0, z: 0 });
    run(fx, 3.4);
    expect(topOf(root)).toBeGreaterThan(before + 3);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    fx.set({ phase: 'failure', x: 0, y: 0, z: 0 });
    run(fx, 3);
    expect(root.visible).toBe(true);
    let ashOnDeck = 0;
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.visible && m.geometry.type === 'PlaneGeometry' && Math.abs(m.position.y - 0.81) < 0.02) ashOnDeck += 1;
    });
    expect(ashOnDeck).toBeGreaterThan(8);
    fx.dispose();
  });

  it('se rearma tras un fallo: un nuevo lanzamiento vuelve a mostrar el conjunto entero', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'bitacora');
    const root = parent.children[0];
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    fx.frame(1 / 30, 0.1);
    const before = shownMeshes(root);
    fx.set({ phase: 'failure', x: 0, y: 2, z: 0 });
    run(fx, 6);
    fx.set({ phase: 'idle', x: 0, y: 2, z: 0 });
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    fx.frame(1 / 30, 0.1);
    expect(root.visible).toBe(true);
    expect(shownMeshes(root)).toBe(before);
    fx.dispose();
  });
});
