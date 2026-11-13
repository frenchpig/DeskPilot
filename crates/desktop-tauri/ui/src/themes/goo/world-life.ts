/**
 * Vida del suelo del Mundo Goo: orbes de mercurio que flotan alrededor del taller, mojones de piedra pulida en el
 * horizonte y gotas que caen del techo y abren ondas en el suelo. Todo se refleja en la piedra (copia espejada bajo
 * el suelo, que el suelo semitransparente deja entrever). Al fallar los orbes caen y se aplastan; en reposo
 * (`calm`) todo queda quieto.
 */
import type * as ThreeNs from 'three';
import { CLAY, lightMaterial, MERCURY, mercuryMaterial, stoneMaterial, type GooKit, type Mood, type Own } from './world-kit.ts';
import { lerp, rand } from './world-math.ts';

type Three = typeof ThreeNs;

const ORBS = 26;
const CAIRNS = 11;
const DRIPS = 6;
const RIPPLES = 2;
/** Franja central (|z| menor) reservada al árbol de sesiones: nada flota ahí. */
const TREE_BAND = 5.5;
const DROP_FALL = 0.8;
const DROP_HEIGHT = 7;
const RIPPLE_LIFE = 1.7;

/** Desplaza un punto fuera de la franja del árbol. */
function clearOfTree(x: number, z: number, seed: number): [number, number] {
  if (Math.abs(z) >= TREE_BAND) return [x, z];
  return [x, (z >= 0 ? 1 : -1) * (TREE_BAND + rand(seed) * 3)];
}

/** Orbe flotante: posición base, radio, ritmo y fase. */
interface Orb {
  x: number;
  z: number;
  y: number;
  r: number;
  speed: number;
  phase: number;
}

/** Planifica los orbes de forma determinista. */
function planOrbs(): Orb[] {
  return Array.from({ length: ORBS }, (_, i) => {
    const a = rand(i + 3) * Math.PI * 2;
    const dist = 7 + rand(i + 5) * 17;
    const [x, z] = clearOfTree(Math.cos(a) * dist, Math.sin(a) * dist * 0.9, i + 40);
    return { x, z, y: 0.7 + rand(i + 7) * 4, r: 0.12 + rand(i + 9) * rand(i + 11) * 0.62, speed: 0.4 + rand(i + 13) * 0.6, phase: rand(i + 15) * 6.28 };
  });
}

/** Lotes instanciados de los mojones: guijarros y gotas de remate, con sus reflejos. */
interface CairnLot {
  stones: ThreeNs.InstancedMesh;
  caps: ThreeNs.InstancedMesh;
  stonesMirror: ThreeNs.InstancedMesh;
  capsMirror: ThreeNs.InstancedMesh;
}

/** Temporales reutilizables para componer matrices sin asignar. */
interface Scratch {
  m: ThreeNs.Matrix4;
  q: ThreeNs.Quaternion;
  p: ThreeNs.Vector3;
  s: ThreeNs.Vector3;
  e: ThreeNs.Euler;
  c: ThreeNs.Color;
}

/**
 * Coloca un mojón (tres guijarros apilados y a veces una gota de mercurio) y su reflejo.
 *
 * @param lot lotes instanciados.
 * @param c índice del mojón.
 * @param capIndex casilla de su gota de remate, o −1 si no lleva.
 * @param tmp temporales reutilizables.
 */
function placeCairn(lot: CairnLot, c: number, capIndex: number, tmp: Scratch): void {
  const { stones, caps, stonesMirror, capsMirror } = lot;
  const a = (c / CAIRNS) * Math.PI * 2 + rand(c + 21) * 0.4;
  const dist = 12 + rand(c + 23) * 13;
  const [x, z] = clearOfTree(Math.cos(a) * dist, Math.sin(a) * dist * 0.85, c + 60);
  const size = 0.7 + rand(c + 25) * 0.9;
  let y = 0;
  for (let k = 0; k < 3; k += 1) {
    const rx = size * (0.55 - k * 0.15);
    const ry = rx * (0.62 - k * 0.06);
    tmp.e.set((rand(c * 5 + k) - 0.5) * 0.18, rand(c * 7 + k) * 6.28, (rand(c * 9 + k) - 0.5) * 0.18);
    tmp.q.setFromEuler(tmp.e);
    const cy = y + ry * 0.92;
    const i = c * 3 + k;
    stones.setMatrixAt(i, tmp.m.compose(tmp.p.set(x + (rand(c + k) - 0.5) * 0.08, cy, z), tmp.q, tmp.s.set(rx, ry, rx * 0.92)));
    stonesMirror.setMatrixAt(i, tmp.m.compose(tmp.p.set(x, -cy, z), tmp.q, tmp.s.set(rx, ry, rx * 0.92)));
    y = cy + ry * 0.82;
  }
  if (capIndex < 0) return;
  const r = size * 0.16;
  caps.setMatrixAt(capIndex, tmp.m.compose(tmp.p.set(x, y + r * 0.8, z), tmp.q.identity(), tmp.s.set(r, r, r)));
  capsMirror.setMatrixAt(capIndex, tmp.m.compose(tmp.p.set(x, -(y + r * 0.8), z), tmp.q.identity(), tmp.s.set(r, r, r)));
}

/** Animador de la vida del suelo. */
export interface Life {
  frame(m: Mood): void;
}

/**
 * Crea orbes, mojones y gotas con sus reflejos.
 *
 * @param THREE módulo three.
 * @param own registro de recursos de la escena.
 * @param parent grupo del mundo.
 * @param kit kit compartido.
 * @returns animador por fotograma.
 */
export function createLife(THREE: Three, own: Own, parent: ThreeNs.Object3D, kit: GooKit): Life {
  const merc = mercuryMaterial(THREE, kit, own);
  const stone = stoneMaterial(THREE, kit, own);
  const tmp: Scratch = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), e: new THREE.Euler(), c: new THREE.Color() };
  const clay = new THREE.Color(CLAY);
  const tint = new THREE.Color();

  const orbs = planOrbs();
  const orbMesh = new THREE.InstancedMesh(kit.sphere, merc, ORBS);
  const orbMirror = new THREE.InstancedMesh(kit.sphere, merc, ORBS);
  orbMesh.frustumCulled = false;
  orbMirror.frustumCulled = false;

  const capCount = Math.ceil(CAIRNS / 2);
  const stones = new THREE.InstancedMesh(kit.sphere, stone, CAIRNS * 3);
  const caps = new THREE.InstancedMesh(kit.sphere, merc, capCount);
  const stonesMirror = new THREE.InstancedMesh(kit.sphere, stone, CAIRNS * 3);
  const capsMirror = new THREE.InstancedMesh(kit.sphere, merc, capCount);
  const lot: CairnLot = { stones, caps, stonesMirror, capsMirror };
  for (let c = 0; c < CAIRNS; c += 1) placeCairn(lot, c, c % 2 === 0 ? c / 2 : -1, tmp);
  for (const mesh of [stones, caps, stonesMirror, capsMirror]) mesh.frustumCulled = false;

  const dropMesh = new THREE.InstancedMesh(kit.sphere, merc, DRIPS);
  dropMesh.frustumCulled = false;
  const rippleMat = lightMaterial(THREE, own, 0x5addeb, 0.7, null);
  const ripples = new THREE.InstancedMesh(kit.wave, rippleMat, DRIPS * RIPPLES);
  ripples.frustumCulled = false;
  const drips = Array.from({ length: DRIPS }, (_, i) => {
    const side = i % 2 === 0 ? 1 : -1;
    return { x: (rand(i + 81) - 0.5) * 18, z: side * (6.5 + rand(i + 83) * 4), period: 3.4 + rand(i + 85) * 2.4, offset: rand(i + 87) * 6 };
  });
  const ripCol = new THREE.Color();
  const lens = new THREE.Color(0x5addeb);
  const coral = new THREE.Color(0xff8577);
  parent.add(orbMesh, orbMirror, stones, caps, stonesMirror, capsMirror, dropMesh, ripples);

  /** Orbes y su reflejo. */
  const moveOrbs = (m: Mood): void => {
    const sway = m.calm ? 0 : 1;
    orbs.forEach((o, i) => {
      const bob = sway * 0.28 * (1 + m.busy * 0.6) * Math.sin(m.t * o.speed + o.phase);
      const float = o.y + bob;
      const y = lerp(float, o.r * 0.6, m.err * m.err);
      const flat = 1 - 0.3 * m.err;
      const dx = sway * 0.35 * Math.cos(m.t * o.speed * 0.6 + o.phase);
      const dz = sway * 0.35 * Math.sin(m.t * o.speed * 0.6 + o.phase);
      tmp.s.set(o.r, o.r * flat, o.r);
      orbMesh.setMatrixAt(i, tmp.m.compose(tmp.p.set(o.x + dx, y, o.z + dz), tmp.q.identity(), tmp.s));
      orbMirror.setMatrixAt(i, tmp.m.compose(tmp.p.set(o.x + dx, -y, o.z + dz), tmp.q.identity(), tmp.s));
    });
    orbMesh.instanceMatrix.needsUpdate = true;
    orbMirror.instanceMatrix.needsUpdate = true;
  };

  /** Gotas que caen y ondas que se abren al tocar el suelo. */
  const moveDrips = (m: Mood): void => {
    ripCol.copy(lens).lerp(coral, m.err);
    drips.forEach((d, i) => {
      const tau = m.calm ? DROP_FALL + 0.9 : (m.t * (1 + m.busy * 0.6) + d.offset) % d.period;
      const falling = tau < DROP_FALL && !m.calm;
      const y = falling ? lerp(DROP_HEIGHT, 0.06, (tau / DROP_FALL) ** 2) : 0;
      tmp.s.setScalar(falling ? 0.065 : 0);
      dropMesh.setMatrixAt(i, tmp.m.compose(tmp.p.set(d.x, y, d.z), tmp.q.identity(), tmp.s));
      for (let j = 0; j < RIPPLES; j += 1) {
        const age = tau - DROP_FALL - j * 0.45;
        const live = age > 0 && age < RIPPLE_LIFE;
        const life = live ? 1 - age / RIPPLE_LIFE : 0;
        const radius = m.calm ? 0.8 + j * 0.5 : 0.12 + age * 1.15;
        tmp.s.setScalar(live || m.calm ? radius : 0);
        ripples.setMatrixAt(i * RIPPLES + j, tmp.m.compose(tmp.p.set(d.x, 0.014, d.z), tmp.q.identity(), tmp.s));
        const shade = m.calm ? 0.12 : life * life;
        ripples.setColorAt(i * RIPPLES + j, tmp.c.copy(ripCol).multiplyScalar(shade));
      }
    });
    dropMesh.instanceMatrix.needsUpdate = true;
    ripples.instanceMatrix.needsUpdate = true;
    if (ripples.instanceColor) ripples.instanceColor.needsUpdate = true;
  };

  return {
    frame(m: Mood): void {
      tint.setHex(MERCURY).lerp(clay, m.err);
      merc.color.copy(tint);
      merc.roughness = lerp(0.07, 0.55, m.err);
      merc.metalness = lerp(1, 0.4, m.err);
      moveOrbs(m);
      moveDrips(m);
    },
  };
}
