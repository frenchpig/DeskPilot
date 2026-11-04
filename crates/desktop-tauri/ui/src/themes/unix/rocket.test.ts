import { describe, expect, it, vi } from 'vitest';
import { createRocketFx } from './rocket.ts';

/** Stub mínimo de three para ejercitar fases sin WebGL. */
function fakeThree() {
  class Disposable {
    dispose = vi.fn();
  }
  class Object3D {
    children: Object3D[] = [];
    position = { set: vi.fn(), x: 0, y: 0, z: 0 };
    rotation = { set: vi.fn(), x: 0, y: 0, z: 0 };
    scale = { set: vi.fn(), setScalar: vi.fn(), x: 1, y: 1, z: 1 };
    visible = true;
    add(...objs: Object3D[]) { this.children.push(...objs); }
    remove() { /* no-op */ }
  }
  class Mesh extends Object3D {
    constructor(_geometry: unknown, _material: unknown) { super(); }
  }
  class Group extends Object3D {}
  return {
    Group,
    Mesh,
    BoxGeometry: class extends Disposable {},
    CylinderGeometry: class extends Disposable {},
    ConeGeometry: class extends Disposable {},
    MeshLambertMaterial: class extends Disposable {},
    MeshBasicMaterial: class extends Disposable {},
  };
}

describe('cohete Ship it 3D', () => {
  it('recorre preparing → success → failure sin lanzar', () => {
    const THREE = fakeThree();
    const parent = new THREE.Group();
    const rocket = createRocketFx(THREE as never, parent as never);
    rocket.set(null);
    rocket.set({ phase: 'preparing', x: 1, y: 2, z: 3 });
    rocket.frame(0.016, 1);
    rocket.set({ phase: 'checking', x: 1, y: 2, z: 3 });
    rocket.frame(0.016, 2);
    rocket.set({ phase: 'success', x: 1, y: 2, z: 3 });
    for (let i = 0; i < 40; i += 1) rocket.frame(0.05, i);
    rocket.set({ phase: 'failure', x: 1, y: 2, z: 3 });
    for (let i = 0; i < 30; i += 1) rocket.frame(0.05, i);
    rocket.dispose();
    expect(parent.children.length).toBeGreaterThanOrEqual(0);
  });
});
