/**
 * Cables del Mundo Expediente: el hilo rojo del tablón de pistas. Cada trazado es un hilo tensado a ras de suelo con
 * esquinas redondeadas y chinchetas de latón en los vértices; por él viajan tarjetas de pista (fichas de papel con una
 * grapa) de la raíz a las torres. Ocupado acelera el tráfico; en fallo el hilo brilla en rojo y las fichas se detienen;
 * en reposo (`calm`) quedan quietas, repartidas por el hilo.
 */
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { mergeParts, type Part } from './world-geo.ts';
import { shared } from './world-kit.ts';
import { measure, pointAt, roundPath, type Meter, type Spot } from './world-logic.ts';
import { EX } from './world-palette.ts';

const STRING_Y = 0.05;
const CARDS_PER_WIRE = 3;
const CORNER_R = 0.35;
const BASE_SPEED = 0.42;

/**
 * @param args three, registro de recursos, grupo del árbol y caminos [x, z].
 * @returns animador de los hilos, o `null` si no hay trazado.
 */
export function createExpedienteWires({ THREE, own, group, paths }: WiresArgs): WiresFx | null {
  if (paths.length === 0) return null;
  const rounded = paths.map((p) => roundPath(p, CORNER_R, 6));
  const meters: Meter[] = rounded.map((p) => measure(p));
  const parts: Part[] = rounded.map((pts) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, STRING_Y, z)), false, 'centripetal');
    return { geo: new THREE.TubeGeometry(curve, pts.length * 3, 0.017, 5, false), color: 0xb3392f };
  });
  const stringMat = own(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x000000 }));
  group.add(new THREE.Mesh(own(mergeParts(THREE, parts)), stringMat));

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();

  const pins = new Map<string, readonly [number, number]>();
  for (const p of paths) for (const v of p) pins.set(`${Math.round(v[0] * 20)},${Math.round(v[1] * 20)}`, v);
  const pinMesh = own(new THREE.InstancedMesh(
    shared('ex:pin', () => new THREE.SphereGeometry(0.055, 10, 7), own),
    own(new THREE.MeshLambertMaterial({ color: EX.brass, emissive: 0x2a1a05 })),
    pins.size,
  ));
  Array.from(pins.values()).forEach(([x, z], i) => pinMesh.setMatrixAt(i, m4.compose(pos.set(x, STRING_Y + 0.02, z), quat.identity(), scl.set(1, 0.8, 1))));
  group.add(pinMesh);

  const total = meters.length * CARDS_PER_WIRE;
  const cards = own(new THREE.InstancedMesh(
    shared('ex:unit', () => new THREE.BoxGeometry(1, 1, 1), own),
    own(new THREE.MeshLambertMaterial({ color: 0xffffff })),
    total,
  ));
  cards.frustumCulled = false;
  group.add(cards);

  const spot: Spot = { x: 0, z: 0, yaw: 0 };
  const offsets = meters.map((_, i) => (i * 0.37) % 1);
  let progress = 0;
  let lastError: boolean | null = null;

  /** Tiñe las fichas de papel o de rojo de aviso. */
  const paint = (error: boolean): void => {
    for (let i = 0; i < total; i += 1) cards.setColorAt(i, col.setHex(error ? EX.red : EX.parch));
    if (cards.instanceColor) cards.instanceColor.needsUpdate = true;
    stringMat.emissive.setHex(error ? 0x5a1410 : 0x000000);
  };

  return {
    frame(t: number, error: boolean, busy: number, calm: boolean): void {
      if (error !== lastError) {
        lastError = error;
        paint(error);
      }
      if (!calm && !error) progress = t * (BASE_SPEED + 0.22 * Math.min(busy, 4));
      const bob = calm || error ? 0 : 1;
      meters.forEach((m, w) => {
        for (let c = 0; c < CARDS_PER_WIRE; c += 1) {
          const u = (offsets[w] + c / CARDS_PER_WIRE + progress / m.total) % 1;
          pointAt(m, u, spot);
          const edge = Math.min(1, u * 10, (1 - u) * 10);
          quat.setFromEuler(eul.set(0, spot.yaw, 0.06 * bob * Math.sin(progress * 6 + c + w)));
          cards.setMatrixAt(w * CARDS_PER_WIRE + c, m4.compose(pos.set(spot.x, STRING_Y + 0.045, spot.z), quat, scl.set(0.17 * edge, 0.012, 0.11 * edge)));
        }
      });
      cards.instanceMatrix.needsUpdate = true;
    },
  };
}
