/**
 * Diente de león del Ship it Aero: roseta de hojas dentadas, tallo en cuatro tramos que crece, se mece y se marchita,
 * botón con brácteas, flor amarilla de lígulas en cuatro coronas y receptáculo donde se asientan las semillas del vilano.
 */
import type * as ThreeNs from 'three';
import {
  LEAF,
  LEAF_DARK,
  STEM_BASE_Y,
  STEM_SEGMENTS,
  STEM_SEG_LEN,
  SUN,
  SUN_DEEP,
  glossy,
  mix,
  put,
  smooth,
  type Own,
  type Three,
} from './rocket-kit.ts';

/** Puesto de una lígula o bráctea alrededor de la cabezuela. */
interface Slot {
  phi: number;
  /** Inclinación con la flor abierta (radianes desde el eje del tallo). */
  open: number;
  scale: number;
  lift: number;
}

export interface Plant {
  group: ThreeNs.Group;
  joints: ThreeNs.Group[];
  segs: ThreeNs.Mesh[];
  /** Cabezuela en la punta del tallo: su matriz manda sobre las semillas aún prendidas. */
  head: ThreeNs.Group;
  leaves: ThreeNs.Mesh[];
  petals: ThreeNs.InstancedMesh;
  bracts: ThreeNs.InstancedMesh;
  disc: ThreeNs.Mesh;
  receptacle: ThreeNs.Mesh;
  petalSlots: Slot[];
  bractSlots: Slot[];
  /** Material del tallo y sus tonos sano y marchito. */
  stem: ThreeNs.MeshPhongMaterial;
  fresh: ThreeNs.Color;
  wilted: ThreeNs.Color;
}

/** Estado continuo de la planta (todo en [0, 1] salvo `sway` y `t`). */
export interface PlantPose {
  grow: number;
  bloom: number;
  puff: number;
  /** Amplitud del vaivén por el viento. */
  sway: number;
  wilt: number;
  t: number;
}

const Y_AXIS = { x: 0, y: 1, z: 0 } as const;

/**
 * Cuaternión que inclina hacia fuera una pieza que apunta a +y, con su cara plana (normal +z) mirando al cielo.
 *
 * @param q cuaternión de salida.
 * @param tmp cuaternión auxiliar.
 * @param axis vector auxiliar.
 * @param phi rumbo alrededor del tallo.
 * @param tilt inclinación respecto al eje.
 * @returns `q`.
 */
export function tiltQuat(q: ThreeNs.Quaternion, tmp: ThreeNs.Quaternion, axis: ThreeNs.Vector3, phi: number, tilt: number): ThreeNs.Quaternion {
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  q.setFromAxisAngle(axis.set(s, 0, -c), tilt);
  tmp.setFromAxisAngle(axis.set(Y_AXIS.x, Y_AXIS.y, Y_AXIS.z), Math.atan2(c, s));
  return q.multiply(tmp);
}

/**
 * Hoja de diente de león: lanza con dientes que miran hacia la base («diente de león»).
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns geometría de 1 de largo apuntando a +y.
 */
function toothedLeaf(THREE: Three, own: Own): ThreeNs.BufferGeometry {
  const right: [number, number][] = [];
  for (let k = 0; k < 4; k += 1) {
    const y = 0.14 + k * 0.19;
    const w = 0.2 - k * 0.035;
    right.push([w * 0.3, y], [w, y - 0.03], [w * 0.45, y + 0.11]);
  }
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  for (const [x, y] of right) s.lineTo(x, y);
  s.quadraticCurveTo(0.05, 0.95, 0, 1);
  for (let i = right.length - 1; i >= 0; i -= 1) s.lineTo(-right[i][0], right[i][1] + 0.01);
  s.lineTo(0, 0);
  const geo = own(new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.004, bevelSegments: 1 }));
  geo.translate(0, 0, -0.006);
  return geo;
}

/**
 * Coronas de lígulas: cuatro anillos, las de fuera casi tumbadas y las de dentro casi rectas, para una flor abombada.
 *
 * @returns puestos de las lígulas.
 */
function petalLayout(): Slot[] {
  const rings = [
    { n: 18, open: 1.5, scale: 1 },
    { n: 15, open: 1.15, scale: 0.86 },
    { n: 12, open: 0.75, scale: 0.68 },
    { n: 8, open: 0.38, scale: 0.48 },
  ];
  const slots: Slot[] = [];
  rings.forEach((r, k) => {
    for (let i = 0; i < r.n; i += 1) slots.push({ phi: ((i + k * 0.5) / r.n) * Math.PI * 2, open: r.open, scale: r.scale, lift: 0.012 + k * 0.008 });
  });
  return slots;
}

/**
 * Tallo en cuatro tramos encadenados (cada articulación puede doblarse) con la cabezuela en la punta.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param group grupo de la planta.
 * @returns articulaciones, tramos y cabezuela.
 */
function buildStem(THREE: Three, own: Own, group: ThreeNs.Group): { joints: ThreeNs.Group[]; segs: ThreeNs.Mesh[]; head: ThreeNs.Group } {
  const mat = glossy(THREE, own);
  const stem = mat(0x86dc5e, 1, 160);
  const joints: ThreeNs.Group[] = [];
  const segs: ThreeNs.Mesh[] = [];
  let parent: ThreeNs.Object3D = group;
  for (let i = 0; i < STEM_SEGMENTS; i += 1) {
    const r0 = 0.03 - i * 0.003;
    const geo = own(new THREE.CylinderGeometry(r0 - 0.0025, r0, STEM_SEG_LEN + 0.01, 12));
    geo.translate(0, STEM_SEG_LEN / 2, 0);
    const joint = new THREE.Group();
    const seg = new THREE.Mesh(geo, stem);
    joint.add(seg);
    parent.add(joint);
    joints.push(joint);
    segs.push(seg);
    parent = joint;
  }
  const head = new THREE.Group();
  parent.add(head);
  return { joints, segs, head };
}

/**
 * Monta el diente de león completo sobre la colina.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns planta con sus piezas animables.
 */
export function buildPlant(THREE: Three, own: Own): Plant {
  const group = new THREE.Group();
  group.position.set(0, STEM_BASE_Y, 0);
  const mat = glossy(THREE, own);
  const { joints, segs, head } = buildStem(THREE, own, group);

  const leafGeo = toothedLeaf(THREE, own);
  const leafMats = [mat(LEAF, 1, 130), mat(LEAF_DARK, 1, 130)];
  const leaves = Array.from({ length: 7 }, (_, i) => put(group, new THREE.Mesh(leafGeo, leafMats[i % 2]), 0, -0.01, 0));

  const petalGeo = own(new THREE.SphereGeometry(1, 10, 6));
  petalGeo.scale(0.026, 0.11, 0.0065);
  petalGeo.translate(0, 0.11, 0);
  const petalMat = mat(SUN, 1, 90);
  petalMat.emissive.set(0x5a3a00);
  const petalSlots = petalLayout();
  const petals = new THREE.InstancedMesh(petalGeo, petalMat, petalSlots.length);
  own({ dispose: () => petals.dispose() });

  const bractGeo = own(new THREE.SphereGeometry(1, 8, 6));
  bractGeo.scale(0.02, 0.08, 0.006);
  bractGeo.translate(0, 0.07, 0);
  const bractSlots = Array.from({ length: 12 }, (_, i) => ({ phi: (i / 12) * Math.PI * 2, open: 0.3, scale: i % 2 ? 0.85 : 1, lift: -0.035 }));
  const bracts = new THREE.InstancedMesh(bractGeo, mat(LEAF_DARK, 1, 120), bractSlots.length);
  own({ dispose: () => bracts.dispose() });

  const disc = put(head, new THREE.Mesh(own(new THREE.SphereGeometry(0.05, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2)), mat(SUN_DEEP, 1, 80)), 0, 0.005, 0);
  disc.scale.y = 0.45;
  const receptacle = put(head, new THREE.Mesh(own(new THREE.SphereGeometry(0.045, 16, 10)), mat(0xe9f7d6, 1, 160)), 0, 0, 0);
  receptacle.scale.y = 0.7;
  const calyx = put(head, new THREE.Mesh(own(new THREE.SphereGeometry(0.04, 14, 10)), mat(LEAF_DARK, 1, 140)), 0, -0.035, 0);
  calyx.scale.y = 1.3;
  head.add(petals, bracts);
  const stem = segs[0].material as ThreeNs.MeshPhongMaterial;
  return {
    group, joints, segs, head, leaves, petals, bracts, disc, receptacle, petalSlots, bractSlots,
    stem, fresh: stem.color.clone(), wilted: new THREE.Color(0xa3a24a),
  };
}

/** Auxiliares reutilizados en cada fotograma (sin asignaciones). */
export interface PlantScratch {
  m: ThreeNs.Matrix4;
  q: ThreeNs.Quaternion;
  tmp: ThreeNs.Quaternion;
  axis: ThreeNs.Vector3;
  p: ThreeNs.Vector3;
  s: ThreeNs.Vector3;
}

/**
 * Posa la planta: crecimiento del tallo y las hojas, apertura de la flor, paso a vilano, vaivén y marchitez.
 *
 * @param plant planta montada.
 * @param pose estado continuo.
 * @param k auxiliares.
 */
export function posePlant(plant: Plant, pose: PlantPose, k: PlantScratch): void {
  const { grow, bloom, puff, sway, wilt, t } = pose;
  plant.joints.forEach((j, i) => {
    if (i > 0) j.position.y = STEM_SEG_LEN * grow;
    j.rotation.z = -0.06 - Math.sin(t * 1.7 + i * 0.6) * sway * (0.04 + i * 0.02) - wilt * (0.12 + i * 0.22);
    j.rotation.x = Math.sin(t * 1.1 + i) * sway * 0.03;
    plant.segs[i].scale.set(1, Math.max(0.001, grow), 1);
  });
  plant.head.position.y = STEM_SEG_LEN * grow;
  plant.stem.color.copy(plant.fresh).lerp(plant.wilted, wilt * 0.8);
  plant.head.scale.setScalar(mix(0.25, 1, smooth(0.45, 1, grow)));
  plant.leaves.forEach((leaf, i) => {
    const len = 0.32 + (i % 3) * 0.06;
    const g = smooth(i * 0.05, 0.55 + i * 0.05, grow);
    tiltQuat(leaf.quaternion, k.tmp, k.axis, i * 0.9 + 0.3, Math.PI / 2 - 0.42 + wilt * 0.3 + Math.sin(t * 1.3 + i) * sway * 0.04);
    leaf.scale.set(len * g * 0.9, len * g, 1);
  });
  const fold = smooth(0, 0.45, puff);
  const wither = 1 - smooth(0.12, 0.55, puff);
  plant.petalSlots.forEach((s, i) => {
    const tilt = mix(mix(0.1, s.open, bloom), 0.05, fold);
    const size = Math.max(0.0001, s.scale * mix(0.45, 1, bloom) * wither);
    tiltQuat(k.q, k.tmp, k.axis, s.phi, tilt);
    k.p.set(Math.cos(s.phi) * 0.012, s.lift, Math.sin(s.phi) * 0.012);
    plant.petals.setMatrixAt(i, k.m.compose(k.p, k.q, k.s.setScalar(size)));
  });
  plant.petals.instanceMatrix.needsUpdate = true;
  const reflex = smooth(0.3, 0.9, puff);
  plant.bractSlots.forEach((s, i) => {
    tiltQuat(k.q, k.tmp, k.axis, s.phi, mix(mix(0.22, 0.6, bloom), 2.55, reflex));
    k.p.set(Math.cos(s.phi) * 0.03, s.lift, Math.sin(s.phi) * 0.03);
    plant.bracts.setMatrixAt(i, k.m.compose(k.p, k.q, k.s.setScalar(s.scale)));
  });
  plant.bracts.instanceMatrix.needsUpdate = true;
  plant.disc.scale.set(1 - fold * 0.6, 0.45 * wither + 0.0001, 1 - fold * 0.6);
  plant.disc.visible = wither > 0.01;
  plant.receptacle.scale.setScalar(Math.max(0.0001, smooth(0.25, 0.75, puff)));
  plant.receptacle.scale.y *= 0.7;
}
