import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createRocketFx } from './rocket.ts';

/** Avanza `seconds` de animación en pasos de 1/30 s. */
function run(fx: ReturnType<typeof createRocketFx>, seconds: number, from = 0): number {
  let t = from;
  for (let i = 0; i < Math.round(seconds * 30); i += 1) {
    t += 1 / 30;
    fx.frame(1 / 30, t);
  }
  return t;
}

describe('cohete IRIX (piel unix)', () => {
  it('monta plataforma y cohete propios y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'fsn');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    let meshes = 0;
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes += 1; });
    expect(meshes).toBeGreaterThan(150);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('recorre todas las fases sin errores y termina oculto tras despegar o estallar', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'fsn');
      let t = 0;
      for (const phase of ['preparing', 'checking', 'deploying'] as const) {
        fx.set({ phase, x: 0, y: 0, z: 0 });
        t = run(fx, 1, t);
      }
      fx.set({ phase: end, x: 0, y: 0, z: 0 });
      run(fx, 14, t);
      expect(parent.children[0].visible).toBe(false);
      fx.dispose();
    }
  });
});
