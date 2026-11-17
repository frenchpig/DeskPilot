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

/** Cuenta objetos de un tipo bajo `root`. */
function count(root: THREE.Object3D, is: (o: THREE.Object3D) => boolean): number {
  let n = 0;
  root.traverse((o) => { if (is(o)) n += 1; });
  return n;
}

/** Visible de verdad: él y todos sus ancestros. */
function shownInScene(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Ficha perforada (la única pieza extruida de la sala). */
function isCard(o: THREE.Object3D): boolean {
  return (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.type === 'ExtrudeGeometry';
}

/** Pliegue de papel continuo: grupo de hoja, franjas y tinta. */
function isFold(o: THREE.Object3D): boolean {
  return (o as THREE.Group).isGroup && o.children.length === 3 && o.children.every((c) => (c as THREE.Mesh).isMesh);
}

describe('lote al mainframe (piel crt)', () => {
  it('monta suelo técnico, unidad de cinta, lectora e impresora con aristas de fósforo y se apaga en idle', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'crt');
    const root = parent.children[0];
    expect(root.visible).toBe(false);
    fx.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    expect(root.visible).toBe(true);
    expect(root.position.toArray()).toEqual([1, 2, 3]);
    expect(count(root, (o) => (o as THREE.Mesh).isMesh)).toBeGreaterThan(250);
    expect(count(root, (o) => (o as THREE.LineSegments).isLineSegments)).toBeGreaterThan(80);
    expect(fx.clearance).toBeGreaterThan(1.5);
    fx.set({ phase: 'idle', x: 0, y: 0, z: 0 });
    expect(root.visible).toBe(false);
    fx.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('apoya la losa sobre el techo del monitor, con holgura para las antenas', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'crt');
    const base = parent.children[0].children[0];
    // Torre de h = 3: techo del chasis en 0,1 + 0,6 + 1,86 = 2,56; ancla en 3,12.
    fx.set({ phase: 'preparing', x: 0, y: 3.12, z: 0 });
    expect(3.12 + base.position.y).toBeCloseTo(2.56 + 0.52, 5);
    fx.dispose();
  });

  it('carga el mazo en la tolva, lo lee y empieza a imprimir papel continuo', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'crt');
    const root = parent.children[0];
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    let t = run(fx, 0.05);
    const early = count(root, (o) => isCard(o) && shownInScene(o));
    t = run(fx, 2.5, t);
    expect(count(root, (o) => isCard(o) && shownInScene(o))).toBeGreaterThan(early + 15);
    fx.set({ phase: 'checking', x: 0, y: 2, z: 0 });
    t = run(fx, 4, t);
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    const before = count(root, (o) => isFold(o) && shownInScene(o));
    run(fx, 3, t);
    expect(count(root, (o) => isFold(o) && shownInScene(o))).toBeGreaterThan(before + 2);
    fx.dispose();
  });

  it('en el éxito imprime la bandera y la hoja arrancada sube; en el fallo deja fichas tiradas en la losa', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'crt');
    const root = parent.children[0];
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    let t = run(fx, 2);
    fx.set({ phase: 'success', x: 0, y: 2, z: 0 });
    t = run(fx, 1.5, t);
    const banner = root.getObjectsByProperty('isInstancedMesh', true)[0] as THREE.InstancedMesh;
    expect(shownInScene(banner)).toBe(true);
    expect(banner.count).toBeGreaterThan(40);
    const y0 = banner.parent!.position.y;
    run(fx, 2.5, t);
    expect(banner.parent!.position.y).toBeGreaterThan(y0 + 0.3);
    fx.set({ phase: 'idle', x: 0, y: 2, z: 0 });

    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    t = run(fx, 2);
    fx.set({ phase: 'failure', x: 0, y: 2, z: 0 });
    run(fx, 2.5, t);
    const base = root.children[0];
    const resting = base.children.filter((o) => isCard(o) && o.visible && o.position.y < 0.12 && o.position.y > 0.06);
    expect(resting.length).toBeGreaterThan(5);
    fx.dispose();
  });

  it('recorre todas las fases sin errores y termina oculto tras despachar o abortar', () => {
    for (const end of ['success', 'failure'] as const) {
      const parent = new THREE.Group();
      const fx = createRocketFx(THREE, parent, 'crt');
      let t = 0;
      for (const phase of ['preparing', 'checking', 'deploying', 'unconfirmed', 'deploying'] as const) {
        fx.set({ phase, x: 0, y: 2, z: 0 });
        t = run(fx, 1, t);
      }
      fx.set({ phase: end, x: 0, y: 2, z: 0 });
      run(fx, 14, t);
      expect(parent.children[0].visible).toBe(false);
      fx.dispose();
    }
  });

  it('se rearma tras un fallo: un nuevo lote vuelve a mostrar la sala entera', () => {
    const parent = new THREE.Group();
    const fx = createRocketFx(THREE, parent, 'crt');
    const root = parent.children[0];
    // Mismo instante de escena en ambas medidas: lámparas y balizas parpadean con `t`.
    const shown = () => {
      fx.frame(1 / 30, 0.1);
      return count(root, (o) => (o as THREE.Mesh).isMesh && shownInScene(o));
    };
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    const before = shown();
    fx.set({ phase: 'deploying', x: 0, y: 2, z: 0 });
    run(fx, 0.5);
    fx.set({ phase: 'failure', x: 0, y: 2, z: 0 });
    run(fx, 6);
    fx.set({ phase: 'idle', x: 0, y: 2, z: 0 });
    fx.set({ phase: 'preparing', x: 0, y: 2, z: 0 });
    expect(root.visible).toBe(true);
    expect(shown()).toBe(before);
    fx.dispose();
  });
});
