/**
 * Horizonte de Martinaise: un anillo de edificios bajos de ladrillo y tejados a cuatro aguas con ventanas que se
 * encienden y se apagan, una iglesia con reloj, dos grúas del puerto con luz de aviso y chimeneas que humean. Alrededor
 * de la plaza, farolas de gas con charco de luz y halo que titilan (más rápido y rojizas en fallo, algo más vivas al
 * trabajar). Todo con instancias y materiales planos que la niebla funde con el cielo; sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import { glowTexture } from './world-tex.ts';
import { rand, shared, type Kit, type Mood } from './world-kit.ts';
import { createSmoke, type Smoke } from './world-smoke.ts';
import type { Layer } from './world-sky.ts';
import { EX } from './world-palette.ts';

const BUILDINGS = 54;
const WINDOW_COLORS = [0xffc766, 0xe8a63a, 0xffe2a0, 0xf0b552, 0x8ec6e0];
const LAMPS = 9;
const CHIMNEYS = 3;
const FLICKER_EVERY = 4;

interface Block {
  cx: number;
  cz: number;
  w: number;
  d: number;
  h: number;
  yaw: number;
  roof: number;
}

/**
 * Reparto determinista de los edificios del anillo.
 *
 * @param n número de edificios.
 * @returns bloques con posición, tamaño, giro hacia la plaza y altura de tejado.
 */
export function skyline(n: number): Block[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + (rand(i + 1) - 0.5) * 0.05;
    const r = 34 + rand(i + 7) * 14;
    const w = 2.6 + rand(i + 3) * 3.2;
    const h = 3 + rand(i + 11) * 6.5;
    return { cx: Math.cos(a) * r, cz: Math.sin(a) * r, w, d: 2.6 + rand(i + 5) * 2.2, h, yaw: Math.atan2(-Math.cos(a), -Math.sin(a)), roof: rand(i + 17) > 0.45 ? 1.2 + rand(i + 19) * 1.6 : 0 };
  });
}

/** Posición mundial de un punto local (lx, ly, lz) de un bloque. */
function toWorld(b: Block, lx: number, ly: number, lz: number, out: ThreeNs.Vector3): ThreeNs.Vector3 {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return out.set(b.cx + lx * c + lz * s, ly, b.cz - lx * s + lz * c);
}

/**
 * Crea el horizonte y las farolas.
 *
 * @param kit three, registro de recursos, paleta y grupo del decorado.
 * @returns capa animada.
 */
export function createCity(kit: Kit): Layer {
  const { THREE, own, root } = kit;
  const blocks = skyline(BUILDINGS);
  const unit = shared('ex:unit', () => new THREE.BoxGeometry(1, 1, 1), own);
  const plane = shared('ex:plane', () => new THREE.PlaneGeometry(1, 1), own);
  const glow = shared('ex:glow', () => glowTexture(THREE), own);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const flat = (p: ThreeNs.MeshBasicMaterialParameters): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial(p));

  const bodies = own(new THREE.InstancedMesh(unit, flat({ color: 0xffffff }), BUILDINGS));
  const roofGeo = own(new THREE.CylinderGeometry(0, 0.7071, 1, 4, 1));
  roofGeo.rotateY(Math.PI / 4);
  const roofs = own(new THREE.InstancedMesh(roofGeo, flat({ color: 0xffffff }), BUILDINGS));
  const spots: { block: Block; lx: number; ly: number }[] = [];
  blocks.forEach((b, i) => {
    quat.setFromAxisAngle(yAxis, b.yaw);
    bodies.setMatrixAt(i, m4.compose(pos.set(b.cx, b.h / 2, b.cz), quat, scl.set(b.w, b.h, b.d)));
    bodies.setColorAt(i, col.setHex(0x0a1620).lerp(col.clone().setHex(0x1a2c3a), rand(i + 23)));
    const rh = b.roof || 0.0001;
    roofs.setMatrixAt(i, m4.compose(pos.set(b.cx, b.h + rh / 2, b.cz), quat, scl.set(b.w * 1.04, rh, b.d * 1.04)));
    roofs.setColorAt(i, col.setHex(0x1b1620).lerp(col.clone().setHex(0x2e2024), rand(i + 31)));
    const cols = Math.max(1, Math.round(b.w / 1.3));
    const rows = Math.max(1, Math.round((b.h - 1) / 1.6));
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (rand(i * 31 + r * 7 + c * 3) < 0.5) spots.push({ block: b, lx: (c - (cols - 1) / 2) * (b.w / cols), ly: 1.3 + r * 1.6 });
      }
    }
  });
  bodies.frustumCulled = false;
  roofs.frustumCulled = false;
  root.add(bodies, roofs);

  const winMat = flat({ color: 0xffffff });
  const windows = own(new THREE.InstancedMesh(plane, winMat, spots.length));
  windows.frustumCulled = false;
  const lit: ThreeNs.Matrix4[] = [];
  const off = new THREE.Matrix4().makeScale(0, 0, 0);
  spots.forEach((s, i) => {
    quat.setFromAxisAngle(yAxis, s.block.yaw);
    lit.push(m4.compose(toWorld(s.block, s.lx, s.ly, s.block.d / 2 + 0.03, pos), quat, scl.set(0.55, 0.75, 1)).clone());
    windows.setMatrixAt(i, lit[i]);
    windows.setColorAt(i, col.setHex(WINDOW_COLORS[Math.floor(rand(i + 3) * (WINDOW_COLORS.length - (rand(i) > 0.15 ? 1 : 0)))]));
  });
  root.add(windows);
  const state = spots.map(() => true);

  // Iglesia con reloj y grúas del puerto.
  const church = new THREE.Group();
  const ink = flat({ color: 0x0b1822 });
  const nave = new THREE.Mesh(unit, ink);
  nave.scale.set(5, 5, 9);
  nave.position.y = 2.5;
  const tower = new THREE.Mesh(unit, ink);
  tower.scale.set(3, 13, 3);
  tower.position.set(0, 6.5, 4);
  const spire = new THREE.Mesh(own(new THREE.ConeGeometry(2.1, 6, 4)), flat({ color: 0x14202b }));
  spire.rotation.y = Math.PI / 4;
  spire.position.set(0, 16, 4);
  const clock = new THREE.Mesh(own(new THREE.CircleGeometry(0.9, 20)), flat({ color: EX.ochre }));
  clock.position.set(0, 10.6, 5.55);
  church.add(nave, tower, spire, clock);
  church.position.set(-26, 0, -30);
  church.rotation.y = Math.atan2(26, 30) + Math.PI;
  root.add(church);

  const craneMat = flat({ color: 0x0b1822 });
  const beacons = new Float32Array(2 * 3);
  [[34, -18], [40, -6]].forEach(([cx, cz], i) => {
    const mast = new THREE.Mesh(unit, craneMat);
    mast.scale.set(0.6, 17, 0.6);
    mast.position.set(cx, 8.5, cz);
    const boom = new THREE.Mesh(unit, craneMat);
    boom.scale.set(0.4, 0.4, 14);
    boom.position.set(cx, 16.5, cz - 3);
    const brace = new THREE.Mesh(unit, craneMat);
    brace.scale.set(0.2, 0.2, 9);
    brace.position.set(cx, 13.4, cz - 0.4);
    brace.rotation.x = -0.45;
    root.add(mast, boom, brace);
    beacons.set([cx, 17.2, cz], i * 3);
  });
  const beaconGeo = own(new THREE.BufferGeometry());
  beaconGeo.setAttribute('position', new THREE.BufferAttribute(beacons, 3));
  const beaconMat = own(new THREE.PointsMaterial({ color: 0xff5a4a, size: 2.4, map: glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
  root.add(new THREE.Points(beaconGeo, beaconMat));

  // Chimeneas humeantes sobre los tejados más cercanos.
  const smokes: { smoke: Smoke; x: number; y: number; z: number }[] = blocks.slice(0, CHIMNEYS * 6).filter((_, i) => i % 6 === 2).map((b) => {
    const pt = toWorld(b, b.w * 0.25, b.h + (b.roof || 0) * 0.6 + 0.4, 0, new THREE.Vector3());
    const smoke = createSmoke(THREE, own, 8, 2.2, 5, [0.3, 0.38, 0.42]);
    root.add(smoke.points);
    const stack = new THREE.Mesh(unit, ink);
    stack.scale.set(0.5, 1.4, 0.5);
    stack.position.set(pt.x, pt.y - 0.7, pt.z);
    root.add(stack);
    return { smoke, x: pt.x, y: pt.y, z: pt.z };
  });

  // Farolas: poste, linterna, halo y charco de luz.
  const lampSpots = Array.from({ length: LAMPS }, (_, i) => {
    const a = i < 3 ? (-0.6 - i * 0.9) : (i / LAMPS) * Math.PI * 2 + 0.3;
    const r = i < 3 ? 11 + rand(i) * 3 : 22 + rand(i + 4) * 5;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
  });
  const poles = own(new THREE.InstancedMesh(own(new THREE.CylinderGeometry(0.07, 0.11, 4.4, 8)), flat({ color: 0x0f1a22 }), LAMPS));
  const heads = own(new THREE.InstancedMesh(unit, flat({ color: 0xffffff }), LAMPS));
  const pools = own(new THREE.InstancedMesh(plane, flat({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffffff }), LAMPS));
  quat.identity();
  const flatQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  lampSpots.forEach((l, i) => {
    poles.setMatrixAt(i, m4.compose(pos.set(l.x, 2.2, l.z), quat, scl.set(1, 1, 1)));
    heads.setMatrixAt(i, m4.compose(pos.set(l.x, 4.55, l.z), quat, scl.set(0.34, 0.5, 0.34)));
    pools.setMatrixAt(i, m4.compose(pos.set(l.x, 0.02, l.z), flatQ, scl.set(7, 7, 1)));
  });
  for (const m of [poles, heads, pools]) {
    m.frustumCulled = false;
    root.add(m);
  }
  const haloPos = new Float32Array(LAMPS * 3);
  const haloCol = new Float32Array(LAMPS * 3);
  lampSpots.forEach((l, i) => haloPos.set([l.x, 4.55, l.z], i * 3));
  const haloGeo = own(new THREE.BufferGeometry());
  haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3));
  haloGeo.setAttribute('color', new THREE.BufferAttribute(haloCol, 3));
  const halos = new THREE.Points(haloGeo, own(new THREE.PointsMaterial({ size: 4.2, map: glow, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true })));
  halos.frustumCulled = false;
  root.add(halos);

  const warm = new THREE.Color(0xffb862);
  const hot = new THREE.Color(0xff6a52);
  const tint = new THREE.Color();
  const haloAttr = haloGeo.getAttribute('color');
  let lastWinKey = -1;
  let calmPainted = false;

  /** Recolorea farolas (halo, linterna y charco) con su parpadeo. */
  const paintLamps = (t: number, mood: Mood): void => {
    for (let i = 0; i < LAMPS; i += 1) {
      const steady = mood.calm ? 1 : 0.92 + 0.08 * Math.sin(t * 2.1 + i * 1.9);
      const flick = mood.error && !mood.calm ? (rand(Math.floor(t * 9) + i * 5) > 0.45 ? 1 : 0.25) : (i % 4 === 1 && !mood.calm && rand(Math.floor(t * 3) + i) > 0.9 ? 0.4 : 1);
      const k = steady * flick * (1 + Math.min(mood.busy, 3) * 0.05);
      tint.copy(mood.error ? hot : warm);
      heads.setColorAt(i, col.copy(tint).multiplyScalar(0.9 * k + 0.1));
      pools.setColorAt(i, col.copy(tint).multiplyScalar(0.34 * k));
      haloCol[i * 3] = tint.r * 0.55 * k;
      haloCol[i * 3 + 1] = tint.g * 0.55 * k;
      haloCol[i * 3 + 2] = tint.b * 0.55 * k;
    }
    if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
    if (pools.instanceColor) pools.instanceColor.needsUpdate = true;
    haloAttr.needsUpdate = true;
  };
  for (const m of [bodies, roofs, windows]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  paintLamps(0, { busy: 0, error: false, calm: true });

  return {
    frame(_dt, t, mood) {
      const winKey = mood.error ? 1 : 0;
      if (winKey !== lastWinKey) {
        lastWinKey = winKey;
        winMat.color.setHex(mood.error ? 0xff9a88 : 0xffffff);
      }
      if (!mood.calm || !calmPainted) {
        paintLamps(t, mood);
        calmPainted = mood.calm;
      }
      beaconMat.size = mood.calm || Math.floor(t * 1.2) % 2 === 0 ? 2.4 : 0.4;
      if (!mood.calm) {
        for (let i = 0; i < spots.length; i += FLICKER_EVERY) {
          const on = rand(Math.floor(t * 0.12 + i * 0.17) * 3.1 + i) > 0.22;
          if (on === state[i]) continue;
          state[i] = on;
          windows.setMatrixAt(i, on ? lit[i] : off);
          windows.instanceMatrix.needsUpdate = true;
        }
      }
      for (const s of smokes) s.smoke.update(s.x, s.y, s.z, mood.calm ? 0 : t, 0.7, 0.2);
    },
  };
}
