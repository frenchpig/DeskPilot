/**
 * Ciudad de fondo del Mundo del Consejo: manzanas de edificios, arbolado, dos avenidas con coches y nubes a la deriva.
 * Se reparte de forma determinista (sin `Math.random`) y en anillo, para que se vea bien girando la cámara.
 */
import type * as ThreeNs from 'three';
import type { ConsejoGeos, ConsejoMats } from './world-build.ts';

type Three = typeof ThreeNs;
type Own = <T extends { dispose(): void }>(o: T) => T;

export interface City {
  /**
   * @param busy edificios trabajando (acelera el tráfico).
   * @param error hay un fallo: el tráfico se detiene a ceder el paso.
   * @param calm movimiento reducido: sin tráfico ni nubes en marcha.
   */
  frame(dt: number, t: number, calm: boolean, busy: number, error: boolean): void;
}

const TINTS = [0xf1e6c8, 0xe9d3a6, 0xc9dbe8, 0xe4b8a0, 0xf5f1e6, 0xd2e0c4] as const;
/** Alturas de las manzanas del fondo (tres clases, cada una con su textura de fachada). */
const HEIGHTS = [1.4, 2.4, 3.6] as const;
const AVENUES = [-8.6, 8.4] as const;
const LANE = 0.18;
const WRAP = 24;
const CARS = 10;
const CLOUDS = 6;

/** Pseudoaleatorio determinista en [0,1). */
function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Crea la ciudad de fondo.
 *
 * @param parent grupo al que se añade el decorado.
 * @param own registra recursos para liberarlos con la escena.
 */
export function createCity(THREE: Three, parent: ThreeNs.Object3D, own: Own, geos: ConsejoGeos, mats: ConsejoMats): City {
  const root = new THREE.Group();
  parent.add(root);

  const facade = HEIGHTS.map((h) => {
    const tex = own(geos.windows.clone());
    tex.needsUpdate = true;
    tex.repeat.set(1.5, h * 1.4);
    return TINTS.map((color) => own(new THREE.MeshLambertMaterial({ color, map: tex })));
  });
  const placed: [number, number][] = [];
  for (let i = 0; i < 44 && placed.length < 30; i += 1) {
    const a = rand(i + 1) * Math.PI * 2;
    const rx = 13 + rand(i + 50) * 9;
    const rz = 11.5 + rand(i + 90) * 6;
    const x = Math.cos(a) * rx;
    const z = Math.sin(a) * rz;
    if (Math.abs(z - AVENUES[0]) < 1.1 || Math.abs(z - AVENUES[1]) < 1.1) continue;
    if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2.3)) continue;
    placed.push([x, z]);
    const cls = Math.floor(rand(i + 7) * HEIGHTS.length);
    const h = HEIGHTS[cls];
    const w = 1.1 + rand(i + 3) * 0.7;
    const d = 1.0 + rand(i + 11) * 0.6;
    const body = new THREE.Mesh(geos.box, facade[cls][i % TINTS.length]);
    body.scale.set(w, h, d);
    body.position.set(x, h / 2, z);
    root.add(body);
    const roof = new THREE.Mesh(geos.box, mats.paving);
    roof.scale.set(w * 0.6, 0.1, d * 0.6);
    roof.position.set(x, h + 0.05, z);
    root.add(roof);
  }

  const treeCount = 70;
  const trunks = new THREE.InstancedMesh(geos.cyl, mats.wood, treeCount);
  const crowns = new THREE.InstancedMesh(geos.cone, mats.leaf, treeCount);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();
  for (let i = 0; i < treeCount; i += 1) {
    const a = rand(i + 300) * Math.PI * 2;
    const r = 11 + rand(i + 400) * 15;
    let x = Math.cos(a) * r * 1.15;
    const z = Math.sin(a) * r * 0.9;
    if (Math.abs(z - AVENUES[0]) < 1.0 || Math.abs(z - AVENUES[1]) < 1.0) x = 40;
    const s = 0.7 + rand(i + 500) * 0.7;
    trunks.setMatrixAt(i, m4.compose(pos.set(x, 0.12 * s, z), q, sc.set(0.08 * s, 0.24 * s, 0.08 * s)));
    crowns.setMatrixAt(i, m4.compose(pos.set(x, 0.5 * s, z), q, sc.set(0.5 * s, 0.7 * s, 0.5 * s)));
  }
  root.add(trunks, crowns);

  for (const z of AVENUES) {
    const curb = new THREE.Mesh(geos.box, mats.curb);
    curb.scale.set(2 * WRAP + 4, 0.02, 0.96);
    curb.position.set(0, 0.01, z);
    const road = new THREE.Mesh(geos.box, mats.asphalt);
    road.scale.set(2 * WRAP + 4, 0.03, 0.84);
    road.position.set(0, 0.015, z);
    root.add(curb, road);
  }
  const dashCount = 60;
  const dashes = new THREE.InstancedMesh(geos.box, mats.line, dashCount * AVENUES.length);
  AVENUES.forEach((z, k) => {
    for (let i = 0; i < dashCount; i += 1) {
      dashes.setMatrixAt(k * dashCount + i, m4.compose(pos.set(-WRAP - 1 + i * 0.82, 0.034, z), q, sc.set(0.34, 0.01, 0.03)));
    }
  });
  root.add(dashes);

  const carColors = [0xc0392b, 0x2f5fd0, 0xf2b705, 0xf5f5f0, 0x3fa35a, 0x2a2d33];
  const cars = Array.from({ length: CARS }, (_, i) => {
    const car = new THREE.Group();
    const paint = own(new THREE.MeshLambertMaterial({ color: carColors[i % carColors.length] }));
    const body = new THREE.Mesh(geos.box, paint);
    body.scale.set(0.42, 0.12, 0.2);
    body.position.y = 0.1;
    const cabin = new THREE.Mesh(geos.box, mats.glass);
    cabin.scale.set(0.2, 0.1, 0.17);
    cabin.position.set(-0.02, 0.2, 0);
    car.add(body, cabin);
    const avenue = i % AVENUES.length;
    const dir = i % 4 < 2 ? 1 : -1;
    root.add(car);
    return { car, avenue, dir, phase: rand(i + 700) * 2 * WRAP, speed: 1.1 + rand(i + 800) * 0.9 };
  });

  const cloudMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 }));
  const clouds = Array.from({ length: CLOUDS }, (_, i) => {
    const c = new THREE.Group();
    for (let j = 0; j < 3; j += 1) {
      const puff = new THREE.Mesh(geos.box, cloudMat);
      puff.scale.set(1.5 - j * 0.3, 0.34 - j * 0.06, 0.8);
      puff.position.set(j * 0.7 - 0.7, j === 1 ? 0.18 : 0, (j - 1) * 0.12);
      c.add(puff);
    }
    c.position.set(-28 + rand(i + 900) * 56, 11 + rand(i + 950) * 3, -22 + rand(i + 970) * 30);
    root.add(c);
    return { c, speed: 0.25 + rand(i + 990) * 0.25 };
  });

  let travel = 0;
  return {
    frame(dt, t, calm, busy, error) {
      if (!calm) travel += dt * (error ? 0.12 : 0.5 + Math.min(1, busy / 3) * 0.8);
      for (const c of cars) {
        const x = (((travel * c.speed * 2 + c.phase) % (2 * WRAP)) + 2 * WRAP) % (2 * WRAP) - WRAP;
        c.car.position.set(c.dir * x, 0, AVENUES[c.avenue] + c.dir * LANE);
        c.car.rotation.y = c.dir > 0 ? 0 : Math.PI;
      }
      for (const cl of clouds) {
        if (!calm) cl.c.position.x = ((cl.c.position.x + 30 + dt * cl.speed) % 60) - 30;
        cl.c.position.y += calm ? 0 : Math.sin(t * 0.3 + cl.speed * 10) * 0.0015;
      }
    },
  };
}
