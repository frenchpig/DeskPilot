import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createRocketFx } from '../unix/rocket.ts';
import { DESK_TOP, MODEM_TOP, PACKET } from './rocket-build.ts';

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

/** Paquete ZMODEM: grupo de bloque y sombra con el lado de un paquete. */
function isPacket(o: THREE.Object3D): boolean {
  const first = o.children[0] as THREE.Mesh | undefined;
  return o.type === 'Group' && o.children.length === 2 && !!first?.isMesh && Math.abs(first.scale.x - PACKET) < 1e-9 && Math.abs(first.scale.y - PACKET) < 1e-9;
}

describe('Subida a la BBS del Ship it (piel turbo)', () => {
  it('monta el puesto del módem y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'turbo');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    expect(count(root, (o) => (o as THREE.Mesh).isMesh)).toBeGreaterThan(60);
    expect(count(root, (o) => (o as THREE.InstancedMesh).isInstancedMesh)).toBe(2);
    expect(fx.clearance).toBeGreaterThan(2.5);
    fx.set(null);
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('al desplegar los paquetes ZMODEM suben por el cordón entero', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'turbo');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
    const before = root.children[0].children.filter((o) => isPacket(o) && shown(o, root)).map((o) => o.position.y);
    run(fx, 0.5);
    const after = root.children[0].children.filter((o) => isPacket(o) && shown(o, root)).map((o) => o.position.y);
    expect(before.length).toBeGreaterThanOrEqual(6);
    expect(after.length).toBeGreaterThanOrEqual(6);
    expect(after).not.toEqual(before);
    fx.dispose();
  });

  it('recorre todas las fases y termina oculto tras el éxito o el fallo', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'turbo');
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

  it('en el fallo los paquetes caen corruptos y quedan tendidos sobre el módem o el escritorio', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'turbo');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 0, z: 0 });
    let t = run(fx, 2);
    fx.set({ phase: 'failure', x: 0, y: 0, z: 0 });
    t = run(fx, 4, t);
    const rig = root.children[0];
    const debris = rig.children.filter((o) => isPacket(o) && shown(o, root));
    expect(debris.length).toBeGreaterThanOrEqual(6);
    for (const p of debris) {
      const y = p.position.y - PACKET / 2;
      expect(Math.abs(y - DESK_TOP) < 1e-6 || Math.abs(y - MODEM_TOP) < 1e-6).toBe(true);
      expect(((p.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.getHex()).toBe(0xaa0000);
    }
    run(fx, 3, t);
    expect(root.visible).toBe(false);
    fx.dispose();
  });

  it('se rearma tras un fallo: un nuevo envío vuelve a mostrar el puesto entero', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'turbo');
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
