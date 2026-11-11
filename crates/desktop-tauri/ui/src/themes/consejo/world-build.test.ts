import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildCityHall, buildPark, buildRoads, createBuildingFx, createConsejoGeos, createConsejoMats, layoutConsejoBuilding, updateBuildingFx, waveFlag } from './world-build.ts';
import { createCity } from './world-city.ts';

const own = <T extends { dispose(): void }>(o: T): T => o;

function kit() {
  const geos = createConsejoGeos(THREE, own);
  const mats = createConsejoMats(THREE, own);
  return { geos, mats, parent: new THREE.Group() };
}

describe('ciudad del Consejo', () => {
  it('el ayuntamiento y el parque añaden piezas y la bandera es una malla', () => {
    const { geos, mats, parent } = kit();
    const flag = buildCityHall(THREE, parent, geos, mats, 0, -3.8);
    expect(flag).toBeInstanceOf(THREE.Mesh);
    expect(parent.children.length).toBeGreaterThan(0);
    const before = parent.children.length;
    buildPark(THREE, parent, geos, mats, 2, 0, 3, 1.5);
    expect(parent.children.length).toBeGreaterThan(before);
  });

  it('cada tramo de calle lleva bordillo, asfalto y al menos una raya', () => {
    const { geos, mats, parent } = kit();
    buildRoads(THREE, parent, geos, mats, [{ pts: [[0, 0], [0, 2], [3, 2]] }]);
    expect(parent.children.length).toBeGreaterThanOrEqual(2 * 3);
  });

  it('el edificio queda finito a cualquier altura y la fachada repite por plantas', () => {
    const { geos, mats } = kit();
    const body = new THREE.MeshLambertMaterial({ map: geos.windows.clone() });
    const segs = [new THREE.Mesh(geos.box, mats.paving), new THREE.Mesh(geos.box, body), new THREE.Mesh(geos.box, mats.stone)];
    const cap = new THREE.Mesh(geos.cyl, mats.line);
    const outline = new THREE.Object3D();
    const off = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (const h of [0.1, 1, 3]) {
      layoutConsejoBuilding(segs, cap, outline, h, off);
      const all = [...segs.flatMap((s) => [...s.scale.toArray(), ...s.position.toArray()]), ...cap.position.toArray()];
      expect(all.every(Number.isFinite)).toBe(true);
      expect(cap.position.y).toBeGreaterThan(segs[1].position.y);
    }
    expect(body.map?.repeat.y).toBeGreaterThan(1);
  });

  it('la grúa solo se ve trabajando y las llamas solo en fallo', () => {
    const { geos, mats } = kit();
    const fx = createBuildingFx(THREE, geos, mats);
    updateBuildingFx(fx, 1, 2, false, false, 0, false);
    expect([fx.crane.visible, fx.fire.visible]).toEqual([false, false]);
    updateBuildingFx(fx, 1, 2, true, false, 0, false);
    expect([fx.crane.visible, fx.fire.visible]).toEqual([true, false]);
    updateBuildingFx(fx, 1, 2, false, true, 0, false);
    expect([fx.crane.visible, fx.fire.visible]).toEqual([false, true]);
    expect(fx.flames.every((f) => Number.isFinite(f.scale.y))).toBe(true);
  });

  it('en calma la bandera queda quieta y la ciudad no avanza', () => {
    const { geos, mats, parent } = kit();
    const flag = buildCityHall(THREE, parent, geos, mats, 0, 0);
    waveFlag(flag, 5, true);
    expect(flag.rotation.y).toBe(0);
    const city = createCity(THREE, parent, own, geos, mats);
    const snapshot = () => parent.children.flatMap((c) => c.children.map((k) => k.position.x)).join();
    city.frame(1 / 60, 1, true, 0, false);
    const a = snapshot();
    city.frame(1, 9, true, 3, false);
    expect(snapshot()).toBe(a);
    city.frame(1, 10, false, 3, false);
    expect(snapshot()).not.toBe(a);
  });
});
