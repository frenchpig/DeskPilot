/**
 * Fogata: espíritu del fuego facetado, con cara, bracitos de llama, leña en tipi, piedras y brasas que chisporrotean.
 */
import * as THREE from 'three';
import { damp, rnd } from './model.ts';
import { C, TAU, dotTex, flat, glowMat, inked, lerpTo, makeFace, makeFlame, makeLoop, makeNova, makeQuestion, makeSparks, makeStars, makeZs, shadow, stage, tint } from './parts.ts';
import type { Rig } from './parts.ts';

const NORMAL = [0xff7a2e, 0xffb52e, 0xffe9a3] as const;
const DEAD = [0x6b3515, 0x8a4a22, 0xaa6a3a] as const;

/**
 * Leña en tipi, troncos cruzados, piedras y brasa del suelo.
 *
 * @param root grupo raíz de la figura.
 * @returns la brasa, para animar su brillo.
 */
function buildPit(root: THREE.Group): THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial> {
  const logMat = flat(C.log, { roughness: 0.95 });
  for (const a of [-2.4, -1.57, -0.75]) {
    const g = new THREE.Group();
    g.position.set(Math.cos(a) * 0.62, -1.4, Math.sin(a) * 0.62);
    g.rotation.set(0, -a, 0.55);
    const l = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 1.7, 7), logMat), 1.12);
    l.position.y = 0.8;
    g.add(l);
    root.add(g);
  }
  for (const s of [-1, 1]) {
    const l = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.9, 7), logMat), 1.12);
    l.rotation.set(0, s * 0.4, Math.PI / 2);
    l.position.set(0, -1.38, 0.38 + s * 0.12);
    root.add(l);
  }
  for (let i = 0; i < 8; i++) {
    if (i === 2) continue;
    const a = (i / 8) * TAU, s = 0.17 + (i % 3) * 0.04, st = inked(new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), flat(C.stone, { roughness: 1 })), 1.1);
    st.position.set(Math.cos(a) * 1.4, -1.4 + s * 0.3, Math.sin(a) * 0.8);
    st.rotation.set(a, a * 2, 0);
    root.add(st);
  }
  const coal = new THREE.Mesh(new THREE.CircleGeometry(0.75, 20), glowMat(0xff5a1c, 0.5));
  coal.rotation.x = -Math.PI / 2;
  coal.position.y = -1.34;
  root.add(coal);
  return coal;
}

/**
 * Palo con un cubito tostándose y luciérnagas (solo versión grande).
 *
 * @param root grupo raíz de la figura.
 * @returns el cubito y los puntos de las luciérnagas.
 */
function buildPicnic(root: THREE.Group): { mini: THREE.Mesh<THREE.CapsuleGeometry, THREE.MeshStandardMaterial>; flies: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> } {
  const stickG = new THREE.Group();
  stickG.position.set(1.6, -1.4, 0.2);
  stickG.rotation.z = 0.75;
  root.add(stickG);
  const s = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.7, 6), flat(C.log)), 1.5);
  s.position.y = 0.85;
  stickG.add(s);
  const mini = inked(new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.1, 3, 8), flat(C.cream)), 1.12);
  mini.position.y = 1.65;
  stickG.add(mini);
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(18), 3));
  const flies = new THREE.Points(fg, new THREE.PointsMaterial({ size: 9, sizeAttenuation: false, map: dotTex(), color: C.turq, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  flies.frustumCulled = false;
  root.add(flies);
  return { mini, flies };
}

/**
 * Construye la fogata.
 *
 * @param big versión grande (más chispas, estrellas, cubito y luciérnagas).
 * @returns escena, cámara y el paso de animación.
 */
export function fogata(big: boolean): Rig {
  const { scene, cam, fire } = stage(true), root = new THREE.Group();
  root.position.y = -0.15;
  scene.add(root);
  const sp = makeSparks(root, { count: big ? 120 : 80 }), smoke = makeSparks(root, { count: 30, size: big ? 16 : 14, gravity: 0.25, drag: 0.3 }), stars = big ? makeStars(root) : null;
  shadow(root, -1.45, 1.9);
  const coal = buildPit(root);
  const flame = makeFlame(root, { w: 0.82, h: 2.0, seg: 10, rings: 14, layers: [[1, 0xff7a2e, 0.85, 1], [0.72, 0xffb52e, 0.9, 1.4], [0.42, 0xffe9a3, 0.95, 1.9]] });
  flame.g.position.set(0, -1.35, 0);
  const head = new THREE.Group();
  root.add(head);
  const face = makeFace(head, { y: 0, z: 0, gap: 0.22, r: 0.075, mouthY: -0.2, overlay: true });
  const armMat = glowMat(0xff9d36, 0.9), arms = [-1, 1].map((s) => {
    const g = new THREE.Group(), c = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.55, 6), armMat);
    c.position.y = 0.26;
    g.add(c);
    root.add(g);
    return { s, g };
  });
  const ques = makeQuestion(root, 0, 1.25, C.turq), zs = makeZs(root, 0.55, -0.3);
  const picnic = big ? buildPicnic(root) : null;
  const nova = makeNova(root, 1.0), loop = makeLoop(root, 1.4);
  loop.g.position.y = 0.2;
  let pop = 0, wave = 0;
  return {
    scene,
    cam,
    update(S) {
      const { t, dt, w, ev } = S, run = w.running, wait = w.waiting, idle = w.idle, err = w.error;
      const sy = (1.3 * run + 0.95 * wait + 0.5 * idle + 0.42 * err) * (1 + pop * 0.2 + Math.sin(t * 1.3) * 0.05 * idle + S.hov * 0.1) * S.sy;
      const sx = (1.08 * run + wait + 0.72 * idle + 0.58 * err) * S.sx;
      const lean = Math.sin(t * 1.7) * 0.12 * (1 + run) + S.look.x * (0.18 + 0.3 * S.hov) * (1 - idle * 0.7) + wait * Math.sin(t * 3.1) * 0.1;
      const topY = -1.35 + 1.9 * sy;
      if (ev.error) { nova.fire(); nova.g.position.y = -0.3; sp.burst(0, -0.3, 0.3, 30, 3.4, 0xff7a3d, 0.8); }
      if (ev.swap) sp.burst(0, -0.2, 0.4, 10, 1.8, C.oro, 0.8);
      if (ev.boop) { sp.burst(0, -0.2, 0.4, 18, 2.6, C.oro, 2); wave = 1; pop = 0.5; }
      if (ev.crackle) { pop = 0.4; sp.burst(rnd(-0.3, 0.3) + lean * 0.3, topY - 0.3, 0.1, 5, 1.6, C.oro, 1.2); }
      pop = damp(pop, 0, 9, dt);
      wave = damp(wave, 0, 2.2, dt);
      root.position.y = -0.15 + S.hop * 0.8;
      flame.update(t, { sx, sy, lean, flick: 0.8 + run * 0.7 - err * 0.2 + pop });
      flame.meshes.forEach((m, i) => {
        tint(m.material.color, NORMAL[i], DEAD[i], err);
        if (i === 2) lerpTo(m.material.color, 0xb5f3ee, wait * 0.9);
        m.material.opacity = m.userData.op * (1 - 0.35 * err - 0.25 * idle);
      });
      head.position.set(lean * 0.33 + S.look.x * 0.1 * sx, -1.35 + 0.82 * sy, 0.72 * sx + 0.04);
      head.rotation.z = lean * 0.2;
      face.update(S, { talk: run * Math.max(0, Math.sin(t * 8)) * 0.2 + idle * (0.1 + 0.12 * Math.sin(t * 1.3)), wobble: wait * Math.sin(t * 14) });
      for (const { s, g } of arms) {
        g.position.set(s * 0.72 * sx + lean * 0.15, -1.35 + 0.55 * sy, 0.25);
        g.rotation.z = -s * (0.8 - idle * 0.3 + (S.hov * 0.7 + wave + run * 0.35) * Math.sin(t * 10 + (s > 0 ? 0 : 1.6)) * 0.5 + wait * (-0.45 + Math.sin(t * 18) * 0.1) + err * 0.6);
      }
      armMat.opacity = 0.9 * (1 - 0.35 * err);
      tint(armMat.color, 0xff9d36, 0x8a4a22, err);
      zs.update(t, idle);
      coal.material.opacity = 0.3 + Math.sin(t * 2) * 0.12 + run * 0.3 + pop * 0.5;
      if (fire) fire.intensity = 3 + run * 4 + pop * 5 + Math.sin(t * 13) * 0.4 * (run + 0.3);
      sp.drip(dt, 3 + run * 16 + wait * 5 - err * 2, [lean * 0.3, -0.3, 0], 0.35 * sx, 1.4 + run * 0.6, err > 0.5 ? 0x884422 : C.oro, 1.5);
      smoke.drip(dt, idle * 2.2 + err * 9, [lean * 0.4, topY, 0], 0.15, 0.6, 0x6b6576, 2.2);
      if (picnic) moveFlies(picnic, S, run, idle, err);
      ques.update(t, wait);
      nova.update(dt);
      loop.update(t, wait > 0.3);
      sp.update(dt);
      smoke.update(dt);
      stars?.update(t);
    },
  };
}

/**
 * Anima el cubito del palo y las luciérnagas de la versión grande.
 *
 * @param picnic cubito y luciérnagas.
 * @param S estado común.
 * @param run peso del ánimo `running`.
 * @param idle peso del ánimo `idle`.
 * @param err peso del ánimo `error`.
 */
function moveFlies(picnic: ReturnType<typeof buildPicnic>, S: Parameters<Rig['update']>[0], run: number, idle: number, err: number): void {
  const { mini, flies } = picnic, t = S.t;
  tint(mini.material.color, C.cream, C.toast, run);
  lerpTo(mini.material.color, C.char, err);
  const p = flies.geometry.attributes.position.array as Float32Array;
  for (let i = 0; i < 6; i++) {
    const a = t * (0.4 + i * 0.07) + i * 1.9, r = 1.7 + (i % 3) * 0.25;
    p[i * 3] = Math.cos(a) * r + S.look.x * 0.3 * (i % 2);
    p[i * 3 + 1] = -0.3 + Math.sin(a * 1.3 + i) * 0.9 + S.look.y * 0.3;
    p[i * 3 + 2] = Math.sin(a) * 0.6;
  }
  flies.geometry.attributes.position.needsUpdate = true;
  flies.material.opacity = 0.5 + Math.sin(t * 3) * 0.3 - idle * 0.3;
}
