/**
 * Raíz del Mundo Golpe: «el Telón». Un podio octogonal con estrella inlayada sostiene, bajo un foco, la máscara que
 * observa el escenario, delante de un abanico de cuchillas de papel cortado, con dos aros giratorios y tarjetas de
 * aviso en órbita. Con trabajo los aros y las órbitas aceleran y los ojos arden; en fallo la máscara tiembla y todo
 * parpadea en alarma; en reposo (`calm`) queda quieta.
 */
import type * as ThreeNs from 'three';
import type { RootArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import { MASK, beamGeometry, maskGeometry, slantPrism } from './world-geo.ts';
import { rand } from './world-logic.ts';
import { beamTexture, cardTexture, eyeTexture, maskTexture, starTexture } from './world-tex.ts';

/** Cuchillas del abanico: largo, color y si son planas (sin luz). */
const BLADES: readonly { len: number; color: number; flat: boolean }[] = [
  { len: 1.1, color: 0x352e2e, flat: false },
  { len: 1.3, color: 0xdd0011, flat: true },
  { len: 1.5, color: 0xf9f8f5, flat: true },
  { len: 1.3, color: 0xdd0011, flat: true },
  { len: 1.1, color: 0x352e2e, flat: false },
];
const SHARDS = 6;
const MASK_Y = 1.22;
const MASK_SCALE = 1.4;
const ORBIT_R = 0.9;

/**
 * Modelo de la raíz del árbol.
 *
 * @param args grupo del árbol, paleta y centro (x, z).
 * @returns animador por fotograma.
 */
export function createGolpeRoot(args: RootArgs): SkinAnimator | null {
  const { THREE, own, pal, group, x, z } = args;
  const rig = new THREE.Group();
  rig.position.set(x, 0, z);
  group.add(rig);

  const lambert = (color: number, extra: ThreeNs.MeshLambertMaterialParameters = {}): ThreeNs.MeshLambertMaterial => own(new THREE.MeshLambertMaterial({ color, ...extra }));
  const flatMat = (color: number): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({ color }));
  const additive = (color: number, opacity: number, map?: ThreeNs.Texture, extra: ThreeNs.MeshBasicMaterialParameters = {}): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, ...(map ? { map } : {}), ...extra,
  }));

  const tier = (r0: number, r1: number, h: number, y: number, mat: ThreeNs.Material): void => {
    const m = new THREE.Mesh(own(new THREE.CylinderGeometry(r0, r1, h, 8)), mat);
    m.rotation.y = Math.PI / 8;
    m.position.y = y;
    rig.add(m);
  };
  tier(0.58, 0.64, 0.07, 0.035, lambert(0x141110));
  tier(0.5, 0.54, 0.05, 0.095, flatMat(pal.wire));
  tier(0.46, 0.5, 0.04, 0.14, lambert(0x090707));
  const top = new THREE.Mesh(own(new THREE.CircleGeometry(0.44, 8)), own(new THREE.MeshBasicMaterial({ map: own(starTexture(THREE)) })));
  top.rotation.set(-Math.PI / 2, 0, Math.PI / 8);
  top.position.y = 0.162;
  rig.add(top);

  const bladeGeo = own(slantPrism(THREE, 0.25));
  const bladeMats: (ThreeNs.MeshBasicMaterial | ThreeNs.MeshLambertMaterial)[] = BLADES.map((b) => (b.flat ? flatMat(b.color) : lambert(b.color)));
  const blades = BLADES.map((b, i) => {
    const m = new THREE.Mesh(bladeGeo, bladeMats[i]);
    m.scale.set(0.17, b.len, 0.035);
    m.rotation.z = (2 - i) * 0.3;
    m.position.set(0, 0.16, -0.2);
    rig.add(m);
    return m;
  });

  const maskRig = new THREE.Group();
  maskRig.position.y = MASK_Y;
  maskRig.scale.setScalar(MASK_SCALE);
  const mask = new THREE.Mesh(own(maskGeometry(THREE)), lambert(0xffffff, { map: own(maskTexture(THREE)), side: THREE.DoubleSide, emissive: 0x3a3636 }));
  maskRig.add(mask);
  const eyeGeo = own(new THREE.PlaneGeometry(0.2, 0.075));
  const eyeMat = additive(0xff2b3c, 0.8, own(eyeTexture(THREE)));
  const eyes = [-1, 1].map((side) => {
    const m = new THREE.Mesh(eyeGeo, eyeMat);
    m.position.set(0.124 * side, 0.016, MASK.depth + 0.012);
    m.rotation.z = -0.347 * side;
    m.rotation.y = 0.3 * side;
    maskRig.add(m);
    return m;
  });
  rig.add(maskRig);

  const ringBMat = flatMat(pal.wire);
  const ringA = new THREE.Mesh(own(new THREE.TorusGeometry(0.56, 0.012, 6, 48)), flatMat(0xf9f8f5));
  const ringB = new THREE.Mesh(own(new THREE.TorusGeometry(0.64, 0.024, 4, 8)), ringBMat);
  ringA.position.y = MASK_Y;
  ringB.position.y = MASK_Y;
  ringA.scale.setScalar(1.25);
  ringB.scale.setScalar(1.3);
  rig.add(ringA, ringB);

  const shards = new THREE.InstancedMesh(
    own(new THREE.BoxGeometry(0.2, 0.13, 0.012)),
    own(new THREE.MeshBasicMaterial({ map: own(cardTexture(THREE)) })),
    SHARDS,
  );
  shards.frustumCulled = false;
  rig.add(shards);

  const beamMat = additive(0xffe9e4, 0.16, own(beamTexture(THREE)), { side: THREE.DoubleSide, fog: false });
  const beam = new THREE.Mesh(own(beamGeometry(THREE, 2.7, 0.62, false)), beamMat);
  beam.position.y = 2.74;
  const pool = new THREE.Mesh(own(new THREE.CircleGeometry(0.7, 8)), additive(0xffe9e4, 0.18, undefined, { fog: false }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.166;
  rig.add(beam, pool);

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const tilt = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  const axisY = new THREE.Vector3(0, 1, 0);
  const axisX = new THREE.Vector3(1, 0, 0);
  const eyeCol = new THREE.Color(0xff2b3c);
  const alarm = new THREE.Color(pal.moodAccent.error);
  const paper = new THREE.Color(0xf9f8f5);
  let err = 0;
  let spinA = 0;
  let spinB = 0;
  let orbit = 0;
  let last = -1;

  return {
    frame(t: number, ctx: WorldFxCtx): void {
      const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, t - last));
      last = t;
      const live = ctx.calm ? 0 : 1;
      const busy = Math.min(1, ctx.busy / 3);
      err += ((ctx.error ? 1 : 0) - err) * (1 - Math.exp(-dt * 5));
      const rate = live * (ctx.error ? 0.25 : 1);
      spinA += dt * rate * (0.5 + 1.8 * busy);
      spinB -= dt * rate * (0.3 + 1.2 * busy);
      orbit += dt * rate * (0.25 + 1.0 * busy);

      const jitter = ctx.error && !ctx.calm ? (rand(Math.floor(t * 20)) - 0.5) * 0.05 : 0;
      maskRig.position.set(jitter, MASK_Y + live * 0.035 * Math.sin(t * 1.4), 0);
      maskRig.rotation.y = live * Math.sin(t * 0.5) * (0.25 + 0.3 * err);
      maskRig.rotation.z = err * 0.12;
      const flicker = ctx.error && !ctx.calm ? (rand(Math.floor(t * 14) + 3) > 0.35 ? 1 : 0.2) : 1;
      eyeCol.set(0xff2b3c).lerp(ctx.error && Math.floor(t * 9) % 2 ? paper : alarm, err);
      eyeMat.color.copy(eyeCol);
      eyeMat.opacity = (0.5 + 0.45 * busy) * flicker;
      for (const e of eyes) e.scale.setScalar(1 + 0.2 * busy * live);

      ringA.rotation.set(1.15, spinA, 0.25);
      ringB.rotation.set(1.25, spinB, -0.2);
      ringA.position.y = MASK_Y + live * 0.03 * Math.sin(t * 1.4);
      ringBMat.color.setHex(ctx.error ? pal.moodAccent.error : pal.wire);

      for (let i = 0; i < SHARDS; i += 1) {
        const a = orbit + (i / SHARDS) * Math.PI * 2;
        pos.set(Math.cos(a) * ORBIT_R, MASK_Y + Math.sin(a * 2 + i) * 0.16, Math.sin(a) * ORBIT_R);
        quat.setFromAxisAngle(axisY, Math.PI / 2 - a);
        tilt.setFromAxisAngle(axisX, 0.25 * Math.sin(a * 3 + i));
        shards.setMatrixAt(i, m4.compose(pos, quat.multiply(tilt), scl));
      }
      shards.instanceMatrix.needsUpdate = true;

      blades.forEach((b, i) => {
        const wave = 0.05 * busy * live * Math.sin(t * 6 + i);
        b.rotation.z = (2 - i) * (0.3 + wave) + err * (i % 2 ? 0.08 : -0.08);
      });
      bladeMats[1].color.setHex(ctx.error && Math.floor(t * 9) % 2 ? 0xf9f8f5 : pal.wire);
      bladeMats[3].color.copy(bladeMats[1].color);
      beamMat.opacity = 0.14 + 0.05 * busy + (ctx.error ? 0.05 : 0);
      beamMat.color.setHex(ctx.error ? pal.moodAccent.error : 0xffe9e4);
    },
  };
}
