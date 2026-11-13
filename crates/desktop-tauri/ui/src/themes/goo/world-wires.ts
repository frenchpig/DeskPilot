/**
 * Cables del Mundo Goo: canales de mercurio tallados en la piedra. Cada trazado es un surco oscuro con un hilo de metal
 * líquido, rótulas esféricas en los vértices y perlas que viajan hacia las torres (peticiones, cian) y regresan
 * (resultados, plata). Con trabajo en curso corren más rápido y destella una estela; en fallo se frenan, se enfrían a
 * arcilla y viran a coral. En reposo (`calm`) las perlas quedan quietas.
 */
import type * as ThreeNs from 'three';
import { ribbonGeometry } from '../unix/world-fsn.ts';
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { CLAY, ensureKit, lightMaterial, MERCURY, mercuryMaterial } from './world-kit.ts';
import { clamp01, fract, lerp, measurePath, rand, samplePath, type PathMetric } from './world-math.ts';

type Three = typeof ThreeNs;
type Path = readonly [number, number][];

const LENS = 0x5addeb;
const CORAL = 0xff8577;
/** Separación media entre perlas a lo largo de un trazado y tope total. */
const BEAD_GAP = 0.8;
const MAX_BEADS = 220;
const BEAD_Y = 0.085;

/** Cinta plana con normales hacia arriba (los listones base no las traen). */
function flatRibbon(THREE: Three, paths: readonly Path[], width: number, y: number, tile: number): ThreeNs.BufferGeometry {
  const r = ribbonGeometry(paths, width, y, tile);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(r.positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(r.uvs, 2));
  const normals: number[] = [];
  for (let i = 0; i < r.positions.length / 3; i += 1) normals.push(0, 1, 0);
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(r.indices);
  return geo;
}

/** Perlas de un trazado: fase, sentido (+1 hacia la torre, −1 de regreso) y camino al que pertenecen. */
interface Bead {
  path: PathMetric;
  phase: number;
  dir: 1 | -1;
}

/** Reparte las perlas por los trazados, alternando sentido. */
function planBeads(paths: readonly Path[]): Bead[] {
  const beads: Bead[] = [];
  paths.forEach((pts, pi) => {
    const path = measurePath(pts);
    const n = Math.max(1, Math.round(path.total / BEAD_GAP));
    for (let i = 0; i < n && beads.length < MAX_BEADS; i += 1) {
      beads.push({ path, phase: (i + rand(pi * 31 + i)) / n, dir: i % 2 === 0 ? 1 : -1 });
    }
  });
  return beads;
}

/**
 * Crea los cables de la piel Goo.
 *
 * @param args grupo del árbol, paleta y caminos [x, z].
 * @returns animador de los cables, o `null` si no hay caminos.
 */
export function createGooWires(args: WiresArgs): WiresFx | null {
  const { THREE, own, group, paths } = args;
  if (paths.length === 0) return null;
  const kit = ensureKit(THREE, own);
  const merc = mercuryMaterial(THREE, kit, own);
  const trench = own(new THREE.MeshStandardMaterial({ color: 0x07070a, roughness: 0.5, metalness: 0.3, envMap: kit.env, envMapIntensity: 0.4 }));
  const flowTex = own(kit.flow.clone());
  flowTex.needsUpdate = true;
  const flowMat = lightMaterial(THREE, own, LENS, 0.55, flowTex);
  const add = (geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, order: number): void => {
    const mesh = new THREE.Mesh(own(geo), mat);
    mesh.renderOrder = order;
    group.add(mesh);
  };
  add(flatRibbon(THREE, paths, 0.26, 0.012, 1), trench, 0);
  add(flatRibbon(THREE, paths, 0.1, 0.022, 1), merc, 0);
  add(flatRibbon(THREE, paths, 0.1, 0.03, 2.2), flowMat, 1);

  const joints: [number, number][] = [];
  for (const pts of paths) for (const p of pts) joints.push(p);
  const jointMesh = new THREE.InstancedMesh(kit.sphere, merc, joints.length);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(0.1, 0.07, 0.1);
  joints.forEach(([jx, jz], i) => jointMesh.setMatrixAt(i, m4.compose(pos.set(jx, 0.05, jz), quat, scl)));
  group.add(jointMesh);

  const beads = planBeads(paths);
  const beadMesh = new THREE.InstancedMesh(kit.bead, merc, Math.max(1, beads.length));
  beadMesh.frustumCulled = false;
  const sample = { x: 0, z: 0 };
  const lens = new THREE.Color(LENS);
  const coral = new THREE.Color(CORAL);
  const clay = new THREE.Color(CLAY);
  const silver = new THREE.Color(MERCURY);
  const tint = new THREE.Color();
  const accent = new THREE.Color();
  const request = new THREE.Color();
  const bs = new THREE.Vector3();
  group.add(beadMesh);
  let err = 0;
  let travel = 0;
  let last = 0;

  return {
    frame(t, error, busy, calm) {
      const dt = clamp01(t - last);
      last = t;
      err += ((error ? 1 : 0) - err) * (1 - Math.exp(-dt * 3));
      const load = Math.min(1, busy / 3);
      travel += calm ? 0 : dt * (0.1 + 0.34 * load) * (1 - err);
      accent.copy(lens).lerp(coral, err);
      tint.setHex(MERCURY).lerp(clay, err);
      merc.color.copy(tint);
      merc.roughness = lerp(0.07, 0.55, err);
      merc.metalness = lerp(1, 0.4, err);
      flowTex.offset.x = calm ? 0 : -fract(t * (0.1 + 0.9 * load) * (1 - err));
      flowMat.color.copy(accent);
      flowMat.opacity = calm ? 0.2 : (0.18 + 0.5 * load) * (1 - 0.5 * err);

      request.copy(accent).lerp(silver, 0.55);
      beads.forEach((b, i) => {
        const u = fract(b.phase + b.dir * travel);
        samplePath(b.path, u * b.path.total, sample);
        const r = (b.dir === 1 ? 0.058 : 0.042) * (1 - 0.3 * err);
        beadMesh.setMatrixAt(i, m4.compose(pos.set(sample.x, BEAD_Y, sample.z), quat, bs.setScalar(r)));
        beadMesh.setColorAt(i, b.dir === 1 ? request : silver);
      });
      beadMesh.instanceMatrix.needsUpdate = true;
      if (beadMesh.instanceColor) beadMesh.instanceColor.needsUpdate = true;
    },
  };
}
