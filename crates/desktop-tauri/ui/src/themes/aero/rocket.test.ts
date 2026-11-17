import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createRocketFx } from '../unix/rocket.ts';
import { DECK_Y, PAD_R } from './rocket-kit.ts';
import { SEED_COUNT } from './rocket-seeds.ts';

/** Avanza `seconds` de animación en pasos de 1/30 s. */
function run(fx: ReturnType<typeof createRocketFx>, seconds: number, from = 0): number {
  let t = from;
  for (let i = 0; i < Math.round(seconds * 30); i += 1) {
    t += 1 / 30;
    fx.frame(1 / 30, t);
  }
  return t;
}

/** Cuenta las mallas bajo un nodo. */
function countMeshes(root: THREE.Object3D): number {
  let meshes = 0;
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes += 1;
  });
  return meshes;
}

/** Posiciones (espacio de la raíz) y escala de las gotas de las semillas. */
function seedDrops(root: THREE.Object3D): { p: THREE.Vector3; s: number }[] {
  const mesh = root.getObjectByName('aero-seed-drop') as THREE.InstancedMesh;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  return Array.from({ length: mesh.count }, (_, i) => {
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    mesh.getMatrixAt(i, m);
    m.decompose(p, q, s);
    return { p, s: s.x };
  });
}

/** Recorre de preparar a desplegar (con una espera sin confirmar). */
function rehearse(fx: ReturnType<typeof createRocketFx>): number {
  let t = 0;
  for (const phase of ['preparing', 'checking', 'deploying', 'unconfirmed', 'deploying'] as const) {
    fx.set({ phase, x: 0, y: 0, z: 0 });
    t = run(fx, phase === 'preparing' || phase === 'checking' ? 4 : 2, t);
  }
  return t;
}

describe('Ship it Aero: diente de león de cristal', () => {
  it('monta el jardín y el vilano, mira a cámara, libra la marca «?» y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'aero');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    expect(root.rotation.y).toBeCloseTo(0.5);
    expect(fx.clearance).toBeGreaterThan(2);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    expect(countMeshes(root)).toBeGreaterThan(150);
    expect(seedDrops(root)).toHaveLength(SEED_COUNT);
    fx.set(null);
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('en el éxito el viento se lleva todo el vilano hacia el cielo y luego se oculta', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'aero');
    const root = parent.children[0];
    let t = rehearse(fx);
    expect(seedDrops(root).filter((d) => d.s > 0.5).length).toBe(SEED_COUNT);
    fx.set({ phase: 'success', x: 0, y: 0, z: 0 });
    t = run(fx, 3, t);
    const flying = seedDrops(root).filter((d) => d.s > 0.5);
    expect(root.visible).toBe(true);
    expect(flying.filter((d) => d.p.y > 2.2).length).toBeGreaterThan(SEED_COUNT / 2);
    run(fx, 6, t);
    expect(root.visible).toBe(false);
    fx.dispose();
  });

  it('en el fallo las semillas caen empapadas sobre la plataforma (restos) y luego se oculta', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'aero');
    const root = parent.children[0];
    let t = rehearse(fx);
    fx.set({ phase: 'failure', x: 0, y: 0, z: 0 });
    t = run(fx, 4.5, t);
    expect(root.visible).toBe(true);
    const drops = seedDrops(root).filter((d) => d.s > 0.5);
    expect(drops).toHaveLength(SEED_COUNT);
    for (const d of drops) {
      expect(d.p.y).toBeLessThan(DECK_Y + 0.2);
      expect(Math.hypot(d.p.x, d.p.z)).toBeLessThan(PAD_R);
    }
    run(fx, 3, t);
    expect(root.visible).toBe(false);
    fx.dispose();
  });

  it('con movimiento reducido salta a la pose final de cada desenlace y se apaga', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    try {
      for (const end of ['success', 'failure'] as const) {
        const parent = new THREE.Group();
        const fx = createRocketFx(THREE, parent, 'aero');
        const root = parent.children[0];
        fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
        fx.set({ phase: end, x: 0, y: 0, z: 0 });
        const shown = seedDrops(root).filter((d) => d.s > 0.5);
        if (end === 'success') expect(shown).toHaveLength(0);
        else for (const d of shown) expect(d.p.y).toBeLessThan(DECK_Y + 0.2);
        run(fx, 3.5);
        expect(root.visible).toBe(false);
        fx.dispose();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('vuelve a plantar el vilano entero tras un fallo', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'aero');
    const root = parent.children[0];
    fx.set({ phase: 'preparing', x: 0, y: 0, z: 0 });
    const meshes = countMeshes(root);
    fx.set({ phase: 'failure', x: 0, y: 0, z: 0 });
    run(fx, 3);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    fx.set({ phase: 'checking', x: 0, y: 0, z: 0 });
    run(fx, 5);
    expect(countMeshes(root)).toBe(meshes);
    const drops = seedDrops(root);
    expect(Math.max(...drops.map((d) => d.p.y))).toBeGreaterThan(1);
    expect(drops.every((d) => d.s > 0.5)).toBe(true);
    fx.dispose();
  });
});
