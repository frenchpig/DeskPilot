/**
 * Vida alrededor del escenario del Mundo Golpe: confeti de papel que cae sin parar (rojo en fallo) y un público de
 * máscaras suspendidas en el aire que observa el trabajo (se inclina hacia el centro al haber actividad). Todo en
 * dos `InstancedMesh`, determinista y sin asignaciones por fotograma.
 */
import type { WorldFxArgs } from '../unix/world-fx.ts';
import type { FxPart } from './world-fx.ts';
import { maskGeometry } from './world-geo.ts';
import { rand } from './world-logic.ts';
import { maskTexture } from './world-tex.ts';

const CONFETTI = 150;
const CONFETTI_H = 11;
const CROWD = 14;
const SCRAP_COLORS = [0xf9f8f5, 0xf9f8f5, 0xdfdeda, 0xdd0011, 0xdd0011, 0xff6a65, 0xa90000, 0xf9db38];

/** Escala 0–1 que encoge lo que se acerca a la cámara: 0 a `near` o menos, 1 a `far` o más (curva suave). */
function nearFade(dist: number, near: number, far: number): number {
  const u = Math.min(1, Math.max(0, (dist - near) / (far - near)));
  return u * u * (3 - 2 * u);
}

/** Confeti: tiras de papel que giran mientras caen; con `calm` quedan suspendidas. */
export function createConfetti(args: WorldFxArgs): FxPart {
  const { THREE, parent, own, pal, camera } = args;
  const mesh = new THREE.InstancedMesh(
    own(new THREE.PlaneGeometry(0.13, 0.07)),
    own(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })),
    CONFETTI,
  );
  mesh.frustumCulled = false;
  const col = new THREE.Color();
  const alarm = new THREE.Color(pal.moodAccent.error);
  const scraps = Array.from({ length: CONFETTI }, (_, i) => ({
    x: (rand(i + 101) - 0.5) * 40, z: (rand(i + 102) - 0.5) * 34 - 2, y: rand(i + 103) * CONFETTI_H, v: 0.25 + rand(i + 104) * 0.4,
    amp: 0.3 + rand(i + 105) * 0.9, ph: rand(i + 106) * 6.28, spin: 0.6 + rand(i + 107) * 1.8, size: 0.7 + rand(i + 108) * 0.9,
  }));
  parent.add(mesh);
  own(mesh);

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  let fall = 0;
  let wasError: boolean | null = null;

  return {
    frame(dt, t, ctx, err) {
      fall += ctx.calm ? 0 : dt * (1 + 0.5 * Math.min(1, ctx.busy / 3) + 1.6 * err);
      const sway = ctx.calm ? 0 : t;
      for (let i = 0; i < CONFETTI; i += 1) {
        const s = scraps[i];
        const y = (((s.y - fall * s.v) % CONFETTI_H) + CONFETTI_H) % CONFETTI_H + 0.05;
        eul.set(sway * s.spin + s.ph, sway * s.spin * 0.7, s.ph * 2);
        quat.setFromEuler(eul);
        pos.set(s.x + Math.sin(sway * 0.4 + s.ph) * s.amp, y, s.z + Math.cos(sway * 0.33 + s.ph) * s.amp);
        mesh.setMatrixAt(i, m4.compose(pos, quat, scl.setScalar(s.size * nearFade(pos.distanceTo(camera.position), 3, 8))));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (ctx.error !== wasError) {
        wasError = ctx.error;
        for (let i = 0; i < CONFETTI; i += 1) {
          col.setHex(SCRAP_COLORS[Math.floor(rand(i + 120) * SCRAP_COLORS.length)]);
          mesh.setColorAt(i, ctx.error ? col.lerp(alarm, 0.75) : col);
        }
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}

/** Público: máscaras flotantes en corro lejano que miran al centro, se mecen y se inclinan al haber trabajo. */
export function createCrowd(args: WorldFxArgs): FxPart {
  const { THREE, parent, own, pal, camera } = args;
  const mat = own(new THREE.MeshLambertMaterial({ map: own(maskTexture(THREE)), side: THREE.DoubleSide, emissive: 0x2a2626 }));
  const mesh = new THREE.InstancedMesh(own(maskGeometry(THREE)), mat, CROWD);
  mesh.frustumCulled = false;
  const tints = [0xffffff, 0xffffff, 0xff7a7a, 0xffffff, 0x6a6666, 0xff4a4a];
  const base = Array.from({ length: CROWD }, (_, i) => new THREE.Color(tints[Math.floor(rand(i + 131) * tints.length)]));
  const folk = Array.from({ length: CROWD }, (_, i) => {
    const a = (i / CROWD) * Math.PI * 2 + (rand(i + 132) - 0.5) * 0.3;
    const r = 15 + rand(i + 133) * 11;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r - 2, y: 1.8 + rand(i + 134) * 3.4, size: 1.5 + rand(i + 135) * 1.0, ph: rand(i + 136) * 6.28 };
  });
  parent.add(mesh);
  own(mesh);

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const alarm = new THREE.Color(pal.moodAccent.error);

  return {
    frame(_dt, t, ctx, err) {
      const live = ctx.calm ? 0 : 1;
      const lean = Math.min(1, ctx.busy / 3);
      for (let i = 0; i < CROWD; i += 1) {
        const f = folk[i];
        const yaw = Math.atan2(-f.x, -(f.z + 2)) + live * Math.sin(t * 0.4 + f.ph) * 0.18;
        eul.set(live * Math.sin(t * 0.6 + f.ph) * 0.06 - lean * 0.08, yaw, live * Math.sin(t * 0.5 + f.ph) * 0.1 + err * 0.15 * Math.sin(t * 30 + i) * live);
        quat.setFromEuler(eul);
        pos.set(f.x, f.y + live * Math.sin(t * 0.7 + f.ph) * 0.25, f.z);
        mesh.setMatrixAt(i, m4.compose(pos, quat, scl.setScalar(f.size * (1 + 0.08 * lean) * nearFade(pos.distanceTo(camera.position), 8, 15))));
        mesh.setColorAt(i, col.copy(base[i]).lerp(alarm, err * 0.8));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}
