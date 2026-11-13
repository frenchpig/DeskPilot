/**
 * Cables del Mundo CRT: cinta plana de tres carriles (como un cable IDE) con bits de fósforo que fluyen hacia las
 * torres por el carril central y regresan por los exteriores, y conectores brillantes en cada vértice del trazado.
 * Al fallar se tiñen de rojo y casi se detienen; en reposo (`calm`) no hay flujo.
 */
import type * as ThreeNs from 'three';
import { ribbonGeometry } from '../unix/world-fsn.ts';
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { flowTexture } from './world-tex.ts';

type Three = typeof ThreeNs;
type Path = readonly [number, number][];

/** Separación lateral entre carriles. */
const LANE = 0.075;

/**
 * Geometría de cintas paralelas: cada carril es el trazado desplazado `o` en X y Z (paralelo en tramos ortogonales).
 *
 * @param offsets desplazamientos de los carriles.
 * @param tile longitud del suelo que ocupa una repetición de la textura.
 */
function lanesGeometry(THREE: Three, paths: readonly Path[], offsets: number[], width: number, y: number, tile: number): ThreeNs.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const o of offsets) {
    const shifted = paths.map((pts) => pts.map(([x, z]) => [x + o, z + o] as [number, number]));
    const r = ribbonGeometry(shifted, width, y, tile);
    const base = positions.length / 3;
    positions.push(...r.positions);
    uvs.push(...r.uvs);
    for (const i of r.indices) indices.push(i + base);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  return g;
}

/**
 * Crea los cables de la piel CRT.
 *
 * @param args grupo del árbol, paleta y caminos [x, z].
 * @returns animador de los cables, o `null` si no hay caminos.
 */
export function createCrtWires(args: WiresArgs): WiresFx | null {
  const { THREE, own, pal, group, paths } = args;
  if (paths.length === 0) return null;
  const overlay = (map: ThreeNs.Texture | null, color: number, opacity: number): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({
    map, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  const texA = own(flowTexture(THREE));
  const texB = own(flowTexture(THREE));
  const baseMat = overlay(null, pal.wire, 0.3);
  const flowA = overlay(texA, pal.path, 0.95);
  const flowB = overlay(texB, pal.wire, 0.7);
  const mesh = (geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material): void => {
    group.add(new THREE.Mesh(own(geo), mat));
  };
  mesh(lanesGeometry(THREE, paths, [-LANE, 0, LANE], 0.045, 0.03, 1), baseMat);
  mesh(lanesGeometry(THREE, paths, [0], 0.045, 0.036, 1.7), flowA);
  mesh(lanesGeometry(THREE, paths, [-LANE, LANE], 0.045, 0.034, 2.6), flowB);

  const nodes: [number, number][] = [];
  for (const pts of paths) for (const p of pts) nodes.push(p);
  const nodeGeo = own(new THREE.BoxGeometry(0.16, 0.05, 0.16));
  const nodeMat = overlay(null, pal.edgeActive, 0.55);
  const inst = new THREE.InstancedMesh(nodeGeo, nodeMat, nodes.length);
  const m = new THREE.Matrix4();
  nodes.forEach(([x, z], i) => {
    m.makeTranslation(x, 0.04, z);
    inst.setMatrixAt(i, m);
  });
  group.add(inst);

  return {
    frame(t, error, busy, calm) {
      const drive = calm ? 0 : error ? 0.04 : 0.3 + Math.min(1, busy / 3) * 1.0;
      texA.offset.x = -((t * drive) % 1);
      texB.offset.x = (t * drive * 0.6) % 1;
      flowA.color.setHex(error ? pal.moodAccent.error : pal.path);
      flowB.color.setHex(error ? pal.gridErrorMajor : pal.wire);
      baseMat.color.setHex(error ? pal.gridErrorMajor : pal.wire);
      nodeMat.color.setHex(error ? pal.moodAccent.error : pal.edgeActive);
      nodeMat.opacity = calm ? 0.55 : error ? (Math.sin(t * 8) > 0 ? 0.7 : 0.2) : 0.4 + 0.2 * Math.sin(t * 2.4);
    },
  };
}
