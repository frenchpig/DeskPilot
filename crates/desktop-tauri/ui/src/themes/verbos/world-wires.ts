/**
 * Cabos del Mundo Verbos: sogas de amarre tendidas sobre el agua entre la taberna, los barcos y los faros, con boyas en
 * las esquinas, noráis en los extremos y una estela de espuma que corre por debajo. Por ellos viajan doblones de oro que
 * giran en el aire (la carga hacia las sesiones) y botellas con mensaje que vuelven (la respuesta). Al fallar el cabo
 * se tiñe de rojo y casi todo se detiene; en reposo (`calm`) nada se mueve.
 */
import type * as ThreeNs from 'three';
import { ribbonGeometry } from '../unix/world-fsn.ts';
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { createBuilder, type GeoBuilder } from './world-geo.ts';
import { measurePath, samplePath, spreadOffsets, type MeasuredPath, type PathSample } from './world-path.ts';
import { foamCanvas } from './world-sky-tex.ts';
import { ropeCanvas, toTex } from './world-tex.ts';

type Three = typeof ThreeNs;
type Path = readonly [number, number][];

/** Radio de la soga y altura sobre el agua. */
const ROPE_R = 0.034;
const ROPE_Y = 0.045;
/** Separación media entre objetos que viajan. */
const COIN_GAP = 1.15;
const BOTTLE_GAP = 2.2;
/** Largo de soga que cubre una repetición de la trenza. */
const ROPE_TILE = 0.3;

/** Sogas (cilindros con textura de trenza y juntas redondas) de todos los trazados en una geometría. */
function ropeGeometry(THREE: Three, paths: readonly Path[]): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  for (const pts of paths) {
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 1e-6) continue;
      b.cyl(ROPE_R, ROPE_R, len, (x0 + x1) / 2, ROPE_Y, (z0 + z1) / 2, 0xffffff, 6, { rot: [0, Math.atan2(z1 - z0, -(x1 - x0)), Math.PI / 2], uv: [2, len / ROPE_TILE] });
    }
    for (let i = 1; i < pts.length - 1; i += 1) b.sphere(ROPE_R * 1.15, pts[i][0], ROPE_Y, pts[i][1], 0xffffff, undefined, 6);
  }
  return b.build();
}

/** Boya con franja blanca y lámpara de tope. */
function addBuoy(b: GeoBuilder, x: number, z: number): void {
  b.sphere(0.085, x, 0.075, z, 0xe04a3c, { scale: [1, 0.9, 1] }, 8);
  b.cyl(0.089, 0.089, 0.03, x, 0.08, z, 0xf4f0e6, 8);
  b.cyl(0.012, 0.012, 0.09, x, 0.19, z, 0x2a2a3a, 4);
  b.sphere(0.024, x, 0.245, z, 0xffea6e, undefined, 6);
}

/** Noray de amarre con su rollo de cabo. */
function addBollard(b: GeoBuilder, x: number, z: number): void {
  b.cyl(0.065, 0.08, 0.2, x, 0.1, z, 0x4a2c18, 8);
  b.cyl(0.09, 0.09, 0.03, x, 0.2, z, 0x5a3820, 8);
  b.cyl(0.1, 0.1, 0.05, x, 0.06, z, 0xb98a52, 10);
}

/** Boyas en las esquinas interiores y noráis en los extremos de cada cabo. */
function propsGeometry(THREE: Three, paths: readonly Path[]): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  for (const pts of paths) {
    if (pts.length < 2) continue;
    for (let i = 1; i < pts.length - 1; i += 1) addBuoy(b, pts[i][0], pts[i][1]);
    addBollard(b, pts[0][0], pts[0][1]);
    addBollard(b, pts[pts.length - 1][0], pts[pts.length - 1][1]);
  }
  return b.build();
}

/** Doblón de oro de canto (disco con borde más oscuro y cara clara). */
function coinGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  b.cyl(0.082, 0.082, 0.02, 0, 0, 0, 0xd99a1a, 14, { rot: [0, 0, Math.PI / 2] });
  b.cyl(0.062, 0.062, 0.026, 0, 0, 0, 0xffe27a, 14, { rot: [0, 0, Math.PI / 2] });
  b.box(0.028, 0.05, 0.008, 0, 0, 0, 0xd99a1a);
  return b.build();
}

/** Botella con mensaje: cristal verde, cuello, corcho y pergamino dentro (tumbada a lo largo de X, cuello hacia +X). */
export function bottleGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  b.cyl(0.05, 0.05, 0.17, 0, 0, 0, 0x3fbf74, 8, { rot: [0, 0, Math.PI / 2] });
  b.cyl(0.02, 0.04, 0.07, 0.115, 0, 0, 0x3fbf74, 8, { rot: [0, 0, -Math.PI / 2] });
  b.cyl(0.021, 0.021, 0.03, 0.17, 0, 0, 0x7a4a22, 6, { rot: [0, 0, Math.PI / 2] });
  b.cyl(0.026, 0.026, 0.13, -0.01, 0, 0, 0xf4f0e6, 6, { rot: [0, 0, Math.PI / 2] });
  return b.build();
}

/** Un objeto que viaja: cabo, desfase y fase propia. */
interface Traveller {
  path: MeasuredPath;
  s0: number;
  phase: number;
}

/**
 * Reparte los viajeros de un tipo por todos los cabos.
 *
 * @param paths cabos medidos.
 * @param gap separación media.
 * @param salt desfase de la semilla (doblones y botellas no coinciden).
 */
function spread(paths: readonly MeasuredPath[], gap: number, salt: number): Traveller[] {
  const out: Traveller[] = [];
  paths.forEach((path, pi) => {
    spreadOffsets(path.total, gap, pi * 7.31 + salt).forEach((s0, k) => out.push({ path, s0, phase: pi * 1.9 + k * 2.3 + salt }));
  });
  return out;
}

/**
 * Crea los cabos de la piel Verbos.
 *
 * @param args grupo del árbol, paleta y caminos [x, z].
 * @returns animador de los cabos, o `null` si no hay caminos.
 */
export function createVerbosWires(args: WiresArgs): WiresFx | null {
  const { THREE, own, pal, group, paths } = args;
  if (paths.length === 0) return null;

  const ropeMat = own(new THREE.MeshLambertMaterial({ map: own(toTex(THREE, ropeCanvas(), { repeat: true })) }));
  const rope = new THREE.Mesh(own(ropeGeometry(THREE, paths)), ropeMat);
  const props = new THREE.Mesh(own(propsGeometry(THREE, paths)), own(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x201004 })));
  const foamTex = own(toTex(THREE, foamCanvas(), { repeat: true }));
  const foamMat = own(new THREE.MeshBasicMaterial({
    map: foamTex, color: pal.path, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const rib = ribbonGeometry(paths, 0.5, 0.02, 1.5);
  const foamGeo = own(new THREE.BufferGeometry());
  foamGeo.setAttribute('position', new THREE.Float32BufferAttribute(rib.positions, 3));
  foamGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rib.uvs, 2));
  foamGeo.setIndex(rib.indices);
  group.add(new THREE.Mesh(foamGeo, foamMat), rope, props);

  const measured = paths.map((p) => measurePath(p));
  const coins = spread(measured, COIN_GAP, 1);
  const bottles = spread(measured, BOTTLE_GAP, 5);
  const coinMat = own(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x6a4400 }));
  const bottleMat = own(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x0a3a1a }));
  const coinMesh = new THREE.InstancedMesh(own(coinGeometry(THREE)), coinMat, Math.max(1, coins.length));
  const bottleMesh = new THREE.InstancedMesh(own(bottleGeometry(THREE)), bottleMat, Math.max(1, bottles.length));
  coinMesh.count = coins.length;
  bottleMesh.count = bottles.length;
  coinMesh.frustumCulled = false;
  bottleMesh.frustumCulled = false;
  group.add(coinMesh, bottleMesh);
  own(coinMesh);
  own(bottleMesh);

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const at: PathSample = { x: 0, z: 0, dx: 1, dz: 0 };
  const okRope = new THREE.Color(0xffffff);
  const errRope = new THREE.Color(0xff8a78);
  const okFoam = new THREE.Color(pal.path);
  const errFoam = new THREE.Color(pal.moodAccent.error);

  return {
    frame(t, error, busy, calm) {
      const drive = calm ? 0 : error ? 0.05 : 0.35 + Math.min(1, busy / 3) * 0.9;
      const moving = !calm;
      foamTex.offset.x = -((t * drive * 0.5) % 1);
      foamMat.color.copy(error ? errFoam : okFoam);
      foamMat.opacity = calm ? 0.34 : error ? (Math.sin(t * 8) > 0 ? 0.5 : 0.18) : 0.34 + 0.08 * Math.sin(t * 2.2);
      ropeMat.color.copy(error ? errRope : okRope);
      coinMat.emissive.setHex(error ? 0x6a1810 : 0x6a4400);

      coins.forEach((c, i) => {
        samplePath(c.path, c.s0 + t * drive * 1.4, at);
        const bob = moving ? 0.03 * Math.sin(t * 3 + c.phase) : 0;
        const spin = moving ? t * (error ? 0.6 : 3.2) + c.phase : c.phase;
        quat.setFromEuler(eul.set(0, spin, 0));
        coinMesh.setMatrixAt(i, m4.compose(pos.set(at.x, 0.2 + bob, at.z), quat, one));
      });
      coinMesh.instanceMatrix.needsUpdate = true;

      bottles.forEach((c, i) => {
        samplePath(c.path, c.s0 - t * drive * 0.9, at);
        const bob = moving ? 0.014 * Math.sin(t * 2.4 + c.phase) : 0;
        const roll = moving ? 0.22 * Math.sin(t * 1.9 + c.phase) : 0;
        quat.setFromEuler(eul.set(roll, Math.atan2(at.dz, -at.dx), 0));
        bottleMesh.setMatrixAt(i, m4.compose(pos.set(at.x, 0.1 + bob, at.z), quat, one));
      });
      bottleMesh.instanceMatrix.needsUpdate = true;
    },
  };
}
