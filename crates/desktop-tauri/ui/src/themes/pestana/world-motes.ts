/**
 * Vida ambiente del Mundo Pestana: iconos del Tracker (carpetas, documentos y disquetes) que ascienden despacio y
 * siempre miran a la cámara, y motas de polvo amarillento que suben y se mecen. Mallas instanciadas, matrices y
 * vectores reutilizados; en reposo (`calm`) todo queda quieto y en fallo las motas se vuelven rojas.
 */
import type { WorldFxArgs } from '../unix/world-fx.ts';
import type { Part } from './world-backdrop.ts';
import { BE } from './world-palette.ts';
import { iconTexture } from './world-tex.ts';
import { rand } from './world-tone.ts';

type Args = Pick<WorldFxArgs, 'THREE' | 'own' | 'parent' | 'camera'>;

const KINDS = ['folder', 'doc', 'disk'] as const;
const PER_KIND = 9;
const RISE = 7;
const MOTES = 150;
const MOTE_RADIUS = 22;
const MOTE_TOP = 9;

/**
 * Suavizado de entrada y salida de una ascensión (0 en los extremos, 1 en el centro).
 *
 * @param u progreso de 0 a 1.
 * @returns factor de escala de 0 a 1.
 */
export function riseFade(u: number): number {
  const edge = Math.min(u, 1 - u) / 0.15;
  return Math.max(0, Math.min(1, edge));
}

/**
 * Iconos flotantes que suben y encaran la cámara.
 *
 * @param a three, registro de recursos, grupo del mundo y cámara.
 * @returns animador.
 */
export function createFloatingIcons({ THREE, own, parent, camera }: Args): Part {
  const geo = own(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0));
  const meshes = KINDS.map((kind) => {
    const mat = own(new THREE.MeshBasicMaterial({ map: own(iconTexture(THREE, kind)), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }));
    const mesh = own(new THREE.InstancedMesh(geo, mat, PER_KIND));
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  });
  const specs = meshes.map((_, k) => Array.from({ length: PER_KIND }, (__, i) => {
    const a = rand(k * 31 + i * 7 + 1) * Math.PI * 2;
    const r = 12 + rand(k * 17 + i * 5 + 2) * 14;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, ph: rand(k * 11 + i * 3 + 4), speed: 0.025 + rand(k * 13 + i + 6) * 0.03, size: 0.6 + rand(k * 19 + i * 2 + 8) * 0.45, sw: rand(i + k) * 6.28 };
  }));
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const axisY = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  let clock = 0;

  return {
    frame(dt, t, ctx) {
      if (!ctx.calm) clock += dt * (ctx.error ? 0.2 : 1 + Math.min(ctx.busy, 3) * 0.3);
      meshes.forEach((mesh, k) => {
        specs[k].forEach((s, i) => {
          const u = ctx.calm ? s.ph : (s.ph + clock * s.speed) % 1;
          const sway = ctx.calm ? 0 : Math.sin(t * 0.6 + s.sw) * 0.35;
          pos.set(s.x + sway, 0.3 + u * RISE, s.z + sway * 0.6);
          quat.setFromAxisAngle(axisY, Math.atan2(camera.position.x - pos.x, camera.position.z - pos.z));
          mesh.setMatrixAt(i, m4.compose(pos, quat, scl.setScalar(s.size * riseFade(u))));
        });
        mesh.instanceMatrix.needsUpdate = true;
      });
    },
  };
}

/**
 * Motas de polvo claro que suben despacio y se mecen.
 *
 * @param a three, registro de recursos y grupo del mundo.
 * @returns animador (rojizo en fallo).
 */
export function createMotes({ THREE, own, parent }: Pick<Args, 'THREE' | 'own' | 'parent'>): Part {
  const arr = new Float32Array(MOTES * 3);
  const base = Array.from({ length: MOTES }, (_, i) => {
    const a = rand(i + 50) * Math.PI * 2;
    const r = Math.sqrt(rand(i + 51)) * MOTE_RADIUS;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, y: rand(i + 52) * MOTE_TOP, v: 0.08 + rand(i + 53) * 0.16, ph: rand(i + 54) * 6.28 };
  });
  const attr = new THREE.BufferAttribute(arr, 3);
  const geo = own(new THREE.BufferGeometry());
  geo.setAttribute('position', attr);
  const mat = own(new THREE.PointsMaterial({ color: BE.yellowHi, size: 0.1, transparent: true, opacity: 0.85, depthWrite: false }));
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  parent.add(pts);
  const tone = new THREE.Color();
  let clock = 0;

  return {
    frame(dt, t, ctx) {
      if (!ctx.calm) clock += dt * (ctx.error ? 0.15 : 1 + Math.min(ctx.busy, 3) * 0.4);
      base.forEach((m, i) => {
        const y = (m.y + clock * m.v) % MOTE_TOP;
        const sway = ctx.calm ? 0 : Math.sin(t * 0.5 + m.ph) * 0.4;
        arr[i * 3] = m.x + sway;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = m.z + Math.cos(t * 0.4 + m.ph) * (ctx.calm ? 0 : 0.3);
      });
      attr.needsUpdate = true;
      mat.color.copy(tone.setHex(ctx.error ? BE.redHi : BE.yellowHi));
    },
  };
}
