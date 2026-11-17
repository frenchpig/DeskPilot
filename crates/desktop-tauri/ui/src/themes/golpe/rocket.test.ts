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

describe('golpe de la tarjeta de aviso (piel golpe)', () => {
  it('monta el decorado volado propio y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'golpe');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    expect(count(root, (o) => (o as THREE.Mesh).isMesh)).toBeGreaterThan(80);
    expect(count(root, (o) => (o as THREE.Sprite).isSprite)).toBe(2);
    expect(fx.clearance).toBeGreaterThan(2);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('cuelga el tablado por encima de la tarjeta flotante de la torre', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'golpe');
    const h = 2.4;
    const y = h + 0.12;
    fx.set({ phase: 'checking', x: 0, y, z: 0 });
    run(fx, 3);
    const deck = parent.children[0].children[0];
    // Techo de la tarjeta de world-tower: 0,1 (grupo) + 0,1 + 1,07·h + 0,3 + 0,115 (+ vaivén 0,03).
    expect(y + deck.position.y).toBeGreaterThan(0.1 + 0.1 + 1.07 * h + 0.3 + 0.115 + 0.03);
    fx.dispose();
  });

  it('recorre todas las fases y termina oculto tras el éxito o el fallo', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'golpe');
      let t = 0;
      for (const phase of ['preparing', 'checking', 'deploying', 'unconfirmed', 'deploying'] as const) {
        fx.set({ phase, x: 0, y: 2, z: 0 });
        t = run(fx, 1.2, t);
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

  it('en el fallo deja restos sobre las tablas: mitades de la tarjeta y letras caídas', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'golpe');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    let t = run(fx, 2);
    fx.set({ phase: 'failure', x: 0, y: 2, z: 0 });
    t = run(fx, 2.5, t);
    const deck = root.children[0];
    const halfCard = (o: THREE.Object3D): boolean => (o as THREE.Mesh).isMesh && ((o as THREE.Mesh).geometry as THREE.BoxGeometry).parameters?.width === 0.3;
    const lying = (o: THREE.Object3D): boolean => shown(o, root) && Math.abs(o.rotation.x + Math.PI / 2) < 1e-6 && o.position.y < 0.2;
    expect(deck.children.filter((o) => halfCard(o) && lying(o))).toHaveLength(2);
    const fallen = count(deck, (o) => (o as THREE.Mesh).isMesh && ((o as THREE.Mesh).geometry as THREE.BoxGeometry).parameters?.height === 0.21 && lying(o));
    expect(fallen).toBe(5);
    fx.dispose();
  });

  it('se rearma tras un fallo: un nuevo golpe vuelve a mostrar la tarjeta entera', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'golpe');
    const root = parent.children[0];
    const visibleMeshes = (): number => count(root, (o) => (o as THREE.Mesh).isMesh && shown(o, root));
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    run(fx, 3);
    const before = visibleMeshes();
    fx.set({ phase: 'failure', x: 0, y: 2, z: 0 });
    run(fx, 8);
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    run(fx, 3);
    expect(visibleMeshes()).toBe(before);
    fx.dispose();
  });
});
