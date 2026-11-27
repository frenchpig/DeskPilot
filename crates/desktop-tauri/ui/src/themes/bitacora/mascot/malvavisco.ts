/**
 * Malvavisco: cápsula facetada en su palo sobre la hoguera; se tuesta por abajo, mueve los bracitos y gira la cara hacia el cursor.
 */
import * as THREE from 'three';
import { clamp, damp, rnd } from './model.ts';
import { C, basic, flat, glowMat, inked, makeFace, makeFlame, makeLoop, makeNova, makeQuestion, makeSparks, makeStars, makeZs, shadow, stage, tint } from './parts.ts';
import type { Rig } from './parts.ts';

const MALLOW_TOAST = [C.cream, C.gold, C.toast, C.char].map((c) => new THREE.Color(c));
const FLAME_HOT = [0xff7a2e, 0xffb52e, 0xffe9a3] as const;
const FLAME_DEAD = [0x6b3515, 0x8a4a22, 0xaa6a3a] as const;
const _v = new THREE.Vector3();
const _t = new THREE.Color();

/**
 * Pinta el tueste por vértice: la parte baja (junto al fuego) se dora y quema primero.
 *
 * @param geo geometría del cuerpo con el atributo `color`.
 * @param heat calor relativo de cada vértice.
 * @param toast nivel de tueste (0..1.4).
 */
function paintToast(geo: THREE.BufferGeometry, heat: Float32Array, toast: number): void {
  const cols = geo.attributes.color.array as Float32Array;
  for (let i = 0; i < heat.length; i++) {
    const a = toast * (0.3 + heat[i]), seg = a < 0.5 ? 0 : a < 1 ? 1 : 2, f = seg === 0 ? a / 0.5 : seg === 1 ? (a - 0.5) / 0.5 : (a - 1) / 0.5;
    _t.copy(MALLOW_TOAST[seg]).lerp(MALLOW_TOAST[seg + 1], clamp(f));
    cols[i * 3] = _t.r; cols[i * 3 + 1] = _t.g; cols[i * 3 + 2] = _t.b;
  }
  geo.attributes.color.needsUpdate = true;
}

/**
 * Hoguera de base: leños, piedras, brasa y, en la versión grande, el sándwich de galleta.
 *
 * @param root grupo raíz de la figura.
 * @param big versión grande.
 * @returns la brasa, para animar su brillo.
 */
function buildCamp(root: THREE.Group, big: boolean): THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial> {
  const base = new THREE.Group();
  base.position.y = -1.62;
  root.add(base);
  const logMat = flat(C.log, { roughness: 0.95 });
  for (const s of [-1, 1]) {
    const log = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 2.1, 7), logMat), 1.12);
    log.rotation.set(0, s * 0.5, Math.PI / 2);
    log.position.set(0, 0, s * 0.15);
    base.add(log);
  }
  for (const [x, z, s] of [[-1.25, 0.35, 0.24], [1.2, 0.3, 0.26], [-0.8, -0.5, 0.2], [0.85, -0.45, 0.2], [-0.2, 0.7, 0.18]]) {
    const st = inked(new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), flat(C.stone, { roughness: 1 })), 1.1);
    st.position.set(x, s * 0.3, z);
    st.rotation.y = x;
    base.add(st);
  }
  const coal = new THREE.Mesh(new THREE.CircleGeometry(0.7, 20), glowMat(0xff5a1c, 0.5));
  coal.rotation.x = -Math.PI / 2;
  coal.position.y = 0.12;
  base.add(coal);
  if (big) {
    const smore = new THREE.Group();
    smore.position.set(-1.45, -1.55, 0.5);
    smore.rotation.y = 0.5;
    smore.scale.setScalar(0.85);
    root.add(smore);
    [[0xc99a52, 0.12, 0.8, 0], [0x4a2a1a, 0.1, 0.7, 0.12], [0xc99a52, 0.12, 0.8, 0.23]].forEach(([c, h, w, y], i) => {
      const b = inked(new THREE.Mesh(new THREE.BoxGeometry(w, h, w), flat(c)), 1.08);
      b.position.y = y + 0.06;
      b.rotation.y = i * 0.18;
      smore.add(b);
    });
  }
  return coal;
}

/**
 * Construye el malvavisco.
 *
 * @param big versión grande (más chispas, estrellas y sándwich).
 * @returns escena, cámara y el paso de animación.
 */
export function malvavisco(big: boolean): Rig {
  const { scene, cam, fire } = stage(true), root = new THREE.Group();
  scene.add(root);
  const sp = makeSparks(root, { count: big ? 110 : 70 }), stars = big ? makeStars(root) : null;
  shadow(root, -1.72, 1.6);
  const coal = buildCamp(root, big);
  const flame = makeFlame(root, { w: 0.6, h: 1.55, seg: 9, rings: 12, layers: [[1, 0xff7a2e, 0.8, 1], [0.68, 0xffb52e, 0.9, 1.4], [0.38, 0xffe9a3, 0.95, 1.9]] });
  flame.g.position.set(0, -1.5, 0);
  const rig = new THREE.Group();
  rig.position.set(1.5, -1.9, 0);
  rig.rotation.z = 0.55;
  root.add(rig);
  const stick = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 3.1, 6), flat(C.log, { roughness: 0.9 })), 1.5);
  stick.position.y = 1.55;
  rig.add(stick);
  const mallow = new THREE.Group();
  mallow.position.y = 2.9;
  rig.add(mallow);
  const body = inked(new THREE.Mesh(new THREE.CapsuleGeometry(0.46, 0.5, 4, 10), flat(0xffffff, { vertexColors: true, roughness: 0.55 })), 1.06);
  mallow.add(body);
  const pa = body.geometry.attributes.position, n = pa.count;
  body.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const heat = Float32Array.from({ length: n }, (_, i) => clamp(0.5 - pa.getY(i) * 0.75 + 0.22 * Math.sin(pa.getX(i) * 9 + pa.getZ(i) * 7)));
  let lastPaint = -1;
  const armMat = flat(C.cream, { roughness: 0.6 });
  const arms = [-1, 1].map((s) => {
    const sh = new THREE.Group();
    sh.position.set(s * 0.45, -0.02, 0.06);
    const a = inked(new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.2, 3, 8), armMat), 1.18);
    a.position.y = -0.17;
    sh.add(a);
    mallow.add(sh);
    return { s, sh };
  });
  const face = makeFace(mallow, { y: 0.1, z: 0.47, gap: 0.18, r: 0.055, mouthY: -0.1 });
  const sweat = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), basic(C.turq, { transparent: true }));
  sweat.scale.y = 1.4;
  mallow.add(sweat);
  const ques = makeQuestion(mallow, 0.05, 1.05), zs = makeZs(mallow, 0.35, 0.8);
  const crown = makeFlame(mallow, { w: 0.2, h: 0.55, seg: 7, rings: 9, layers: [[1, 0xff7a2e, 0.85, 1], [0.6, 0xffe08a, 0.9, 1.5]] });
  crown.g.position.set(0.05, 0.64, 0);
  const nova = makeNova(root, 0.9), loop = makeLoop(mallow, 0.95);
  loop.g.position.z = -0.1;
  let toast = 0, pop = 0, wave = 0;
  return {
    scene,
    cam,
    update(S) {
      const { t, dt, w, ev } = S, run = w.running, wait = w.waiting, idle = w.idle, err = w.error;
      mallow.getWorldPosition(_v);
      const mx = _v.x, my = _v.y;
      if (ev.error) { nova.fire(); nova.g.position.set(mx, my, 0); sp.burst(mx, my, 0.3, 28, 3.2, 0xff7a3d, 1); }
      if (ev.swap) sp.burst(mx, my, 0.3, 10, 1.8, C.cream, 0.6);
      if (ev.boop) { sp.burst(mx, my, 0.3, 16, 2.6, C.oro, 1.6); wave = 1; pop = 0.4; }
      if (ev.crackle) { pop = 0.4; sp.burst(rnd(-0.3, 0.3), -0.2, 0.2, 4, 1.4, C.oro, 1.4); }
      pop = damp(pop, 0, 9, dt);
      wave = damp(wave, 0, 2.2, dt);
      const breath = Math.sin(t * (1.3 + run * 1.1)) * (0.018 + idle * 0.022);
      rig.rotation.z = 0.55 + run * (-0.17 + Math.sin(t * 2.6) * 0.05) + wait * (0.2 + Math.sin(t * 21) * 0.012) + idle * 0.34 + err * (0.4 + Math.sin(t * 45) * 0.04) + S.hov * S.look.x * 0.06;
      mallow.position.y = 2.9 + S.hop * 0.9;
      mallow.rotation.set(-S.look.y * 0.18 * (1 - idle) + err * 0.1, S.look.x * 0.4 * (1 - idle * 0.7), -rig.rotation.z + idle * (0.12 + Math.sin(t * 1.1) * 0.05));
      mallow.scale.set(S.sx * (1 + breath * 0.6), S.sy * (1 + breath), S.sx * (1 + breath * 0.6));
      toast = damp(toast, err * 1.4 + (1 - err) * (run * (Math.sin(t * 0.5) * 0.5 + 0.5) * 0.85 + wait * 0.3 + idle * 0.05), 2, dt);
      if (Math.abs(toast - lastPaint) >= 0.008) { lastPaint = toast; paintToast(body.geometry, heat, toast); }
      tint(armMat.color, C.cream, C.toast, toast * 0.8);
      const up = clamp(S.hov * 0.8 + wave + err * 1.4 + wait * 0.2, 0, 1.6);
      for (const { s, sh } of arms) sh.rotation.z = s * (0.4 + up * 1.9 + (up > 0.05 ? Math.sin(t * 11 + (s > 0 ? 0 : 1.6)) * 0.25 * up : 0) + run * Math.sin(t * 2.6 + s) * 0.12);
      sweat.visible = wait > 0.05;
      sweat.material.opacity = wait;
      sweat.position.set(0.4, 0.5 - ((t * 0.8) % 1) * 0.7, 0.2);
      ques.update(t, wait);
      zs.update(t, idle);
      const sy = 0.4 * idle + 1.2 * run + 0.75 * wait + 0.3 * err;
      flame.update(t, { sx: 0.85 + 0.2 * run, sy: sy * (1 + pop * 0.5), lean: Math.sin(t * 1.7) * 0.12 + S.look.x * 0.1, flick: 0.7 + run * 0.6 + pop });
      flame.meshes.forEach((m, i) => {
        tint(m.material.color, FLAME_HOT[i], FLAME_DEAD[i], err);
        m.material.opacity = m.userData.op * (1 - 0.5 * idle - 0.4 * err);
      });
      crown.g.scale.setScalar(0.001 + err);
      crown.update(t, { sx: 1, sy: 1, lean: 0.05, flick: 1.3 });
      if (fire) fire.intensity = 2.5 + run * 4 + pop * 4 + Math.sin(t * 13) * 0.4 * (run + 0.3);
      coal.material.opacity = 0.3 + Math.sin(t * 2) * 0.12 + run * 0.3 + pop * 0.4;
      sp.drip(dt, 1.5 + run * 14 + wait * 3, [0, -0.5, 0], 0.4, 1.3, err > 0.5 ? 0x884422 : C.oro, 1.5);
      face.update(S, { talk: run * Math.max(0, Math.sin(t * 9)) * 0.2, wobble: wait * Math.sin(t * 14) });
      nova.update(dt);
      loop.update(t, wait > 0.3);
      sp.update(dt);
      stars?.update(t);
    },
  };
}
