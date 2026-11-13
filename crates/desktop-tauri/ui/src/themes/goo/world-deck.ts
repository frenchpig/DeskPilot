/**
 * Cubierta de proyecto del Mundo Goo: una bandeja de piedra pulida con bisel, marco de cromo incrustado y un canal de
 * mercurio que continúa los cables (de borde a borde, por donde entran y salen). Tres engastes de cromo reciben las
 * pastillas de archivo, y gotas de mercurio reposan en las esquinas. Con trabajo en curso el canal destella y las
 * gotas tiemblan; en fallo todo se enfría a arcilla y el destello se apaga a coral.
 */
import type * as ThreeNs from 'three';
import type { DeckArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import {
  CLAY, ensureKit, lightMaterial, MERCURY, mercuryMaterial, stoneMaterial,
} from './world-kit.ts';
import { clamp01, fract, lerp, rand } from './world-math.ts';

type Three = typeof ThreeNs;

const LENS = 0x5addeb;
const CORAL = 0xff8577;
const TOP = 0.12;
const BEADS = 4;
const SOCKETS = 3;
/** Posición de las pastillas de archivo de la escena respecto al centro de la cubierta. */
const FILE_DZ = 0.15;
const FILE_DX = 0.28;

/** Contorno rectangular con esquinas redondeadas, centrado en el origen. */
function roundedRect(path: ThreeNs.Path, w: number, d: number, r: number): void {
  const rr = Math.min(r, w / 2 - 0.01, d / 2 - 0.01);
  const x = w / 2 - rr;
  const y = d / 2 - rr;
  const half = Math.PI / 2;
  path.moveTo(-x, -y - rr);
  path.absarc(x, -y, rr, -half, 0, false);
  path.absarc(x, y, rr, 0, half, false);
  path.absarc(-x, y, rr, half, Math.PI, false);
  path.absarc(-x, -y, rr, Math.PI, Math.PI + half, false);
  path.closePath();
}

/** Losa de piedra biselada de `w` × `d` y alto `TOP`, con esquinas suaves. */
function slabGeometry(THREE: Three, w: number, d: number): ThreeNs.ExtrudeGeometry {
  const bevel = 0.03;
  const shape = new THREE.Shape();
  roundedRect(shape, w - bevel * 2, d - bevel * 2, 0.2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: TOP - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, bevel, 0);
  return geo;
}

/** Marco de cromo incrustado: anillo plano que sigue el borde, a `inset` del canto. */
function frameGeometry(THREE: Three, w: number, d: number, inset: number): ThreeNs.ExtrudeGeometry {
  const shape = new THREE.Shape();
  roundedRect(shape, w - inset * 2, d - inset * 2, 0.14);
  const hole = new THREE.Path();
  roundedRect(hole, w - inset * 2 - 0.05, d - inset * 2 - 0.05, 0.12);
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: false, curveSegments: 6 });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/** Instancia fija (engastes y tornillos): una matriz por posición, con la misma escala y giro en X. */
function placed(THREE: Three, geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, spots: readonly (readonly [number, number, number])[], scale: ThreeNs.Vector3, tiltX = 0): ThreeNs.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tiltX);
  const p = new THREE.Vector3();
  spots.forEach(([sx, sy, sz], i) => mesh.setMatrixAt(i, m.compose(p.set(sx, sy, sz), q, scale)));
  return mesh;
}

/** Posiciones de las gotas de reposo: cerca de las esquinas, lejos del canal central y de los engastes. */
function beadSpots(w: number, d: number, seed: number): { x: number; z: number; r: number }[] {
  const spots: { x: number; z: number; r: number }[] = [];
  for (let i = 0; i < BEADS; i += 1) {
    const sx = i % 2 === 0 ? -1 : 1;
    const sz = i < 2 ? -1 : 1;
    spots.push({
      x: sx * (w / 2 - 0.32 - rand(seed + i) * 0.14),
      z: sz * (d / 2 - 0.26 - rand(seed + i + 9) * 0.06),
      r: 0.05 + rand(seed + i + 17) * 0.05,
    });
  }
  return spots;
}

/**
 * Decorado de la cubierta de un proyecto.
 *
 * @param args grupo del árbol, centro (`x`, `z`), huella (`w`, `d`) y paleta.
 * @returns animador por fotograma.
 */
export function createGooDeck(args: DeckArgs): SkinAnimator | null {
  const { THREE, own, group, x, z, w, d } = args;
  const kit = ensureKit(THREE, own);
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  const merc = mercuryMaterial(THREE, kit, own);
  const stone = stoneMaterial(THREE, kit, own);
  const slab = new THREE.Mesh(own(slabGeometry(THREE, w, d)), stone);
  const frame = new THREE.Mesh(own(frameGeometry(THREE, w, d, 0.1)), merc);
  frame.position.y = TOP;
  const conduit = new THREE.Mesh(own(new THREE.CapsuleGeometry(0.06, Math.max(0.2, d - 0.5), 4, 14)), merc);
  conduit.rotation.x = Math.PI / 2;
  conduit.scale.set(1, 1, 0.22);
  conduit.position.y = TOP + 0.004;
  const socketSpots = Array.from({ length: SOCKETS }, (_, i) => [(i - 1) * FILE_DX, TOP + 0.006, FILE_DZ] as const);
  const sockets = placed(THREE, kit.ring, merc, socketSpots, new THREE.Vector3(0.16, 0.16, 0.16), Math.PI / 2);
  const studSpots = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => [sx * (w / 2 - 0.12), TOP, sz * (d / 2 - 0.12)] as const);
  const studs = placed(THREE, kit.sphere, merc, studSpots, new THREE.Vector3(0.04, 0.025, 0.04));
  const spots = beadSpots(w, d, Math.floor(Math.abs(x * 13 + z * 7)));
  const beads = new THREE.InstancedMesh(kit.sphere, merc, BEADS);
  const streakMat = lightMaterial(THREE, own, LENS, 0.7, kit.glow);
  const streaks = new THREE.InstancedMesh(kit.disc, streakMat, 2);
  streaks.frustumCulled = false;
  const edgeMat = lightMaterial(THREE, own, LENS, 0.35, null);
  const edge = new THREE.Mesh(own(new THREE.PlaneGeometry(w - 0.4, 0.02).rotateX(-Math.PI / 2)), edgeMat);
  edge.position.set(0, 0.02, d / 2 + 0.03);
  root.add(slab, frame, conduit, sockets, studs, beads, streaks, edge);
  group.add(root);

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const accent = new THREE.Color();
  const lens = new THREE.Color(LENS);
  const coral = new THREE.Color(CORAL);
  const clay = new THREE.Color(CLAY);
  const tint = new THREE.Color();
  let err = 0;
  let busy = 0;
  let last = 0;
  let travel = 0;

  return {
    frame(t: number, ctx: WorldFxCtx): void {
      const dt = clamp01(t - last);
      last = t;
      const k = 1 - Math.exp(-dt * 3);
      err += ((ctx.error ? 1 : 0) - err) * k;
      busy += (Math.min(1, ctx.busy / 3) - busy) * k;
      const m = ctx.calm ? 0 : 1;
      travel += dt * m * (0.15 + 0.7 * busy) * (1 - err);
      accent.copy(lens).lerp(coral, err);
      tint.setHex(MERCURY).lerp(accent, 0.06 + 0.08 * busy).lerp(clay, err);
      merc.color.copy(tint);
      merc.roughness = lerp(0.07, 0.55, err);
      merc.metalness = lerp(1, 0.4, err);

      spots.forEach((s, i) => {
        const wob = m * busy * 0.12 * Math.sin(t * 8 + i * 1.9);
        const flat = 0.55 - 0.15 * err;
        beads.setMatrixAt(i, m4.compose(pos.set(s.x, TOP + s.r * flat * 0.7, s.z), quat, scl.set(s.r * (1 + wob), s.r * flat * (1 - wob), s.r * (1 + wob))));
      });
      beads.instanceMatrix.needsUpdate = true;

      const span = d - 0.5;
      for (let i = 0; i < 2; i += 1) {
        const f = fract(travel + i * 0.5);
        const dir = i === 0 ? f : 1 - f;
        const fade = Math.sin(Math.PI * f);
        streaks.setMatrixAt(i, m4.compose(pos.set(0, TOP + 0.012, (dir - 0.5) * span), quat, scl.set(0.1, 1, 0.34 * fade + 0.02)));
      }
      streaks.instanceMatrix.needsUpdate = true;
      streakMat.color.copy(accent);
      streakMat.opacity = (0.25 + 0.65 * busy) * (1 - err * 0.7);
      edgeMat.color.copy(accent);
      edgeMat.opacity = 0.3 + 0.25 * busy - 0.1 * err;
    },
  };
}
