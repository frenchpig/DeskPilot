/**
 * Sonda: casco facetado con lente-ojo (párpado, pupila, cejas-visera), barra de LEDs que hace de boca, orejas-aleta, antena,
 * plato y propulsor.
 */
import * as THREE from 'three';
import { MOODS, clamp, damp } from './model.ts';
import { C, TAU, basic, flat, glowMat, inked, lerpTo, makeFlame, makeLoop, makeNova, makeQuestion, makeSparks, makeStars, makeZs, shadow, stage, tint } from './parts.ts';
import type { Rig } from './parts.ts';

const _v = new THREE.Vector3();
/** Alto relativo de cada LED por ánimo (en el orden de `MOODS`). */
const LED_PATTERN: readonly ((i: number, t: number) => number)[] = [
  (i, t) => 0.25 + 0.75 * Math.abs(Math.sin(t * 9 + i * 1.7)),
  (i, t) => (i === 2 ? 0.4 + 0.5 * (Math.sin(t * 5) > 0 ? 1 : 0) : 0.12),
  (i, t) => (i === 2 ? 0.2 + 0.12 * Math.sin(t * 1.3) : 0.07),
  () => 0.07,
];
const LED_SMILE = [0.2, 0.5, 0.85, 0.5, 0.2] as const;

/**
 * Casco, parches, cañón y propulsor de la sonda.
 *
 * @param body grupo del cuerpo.
 * @returns el material del casco, para teñirlo al fallar.
 */
function buildHull(body: THREE.Group): { hull: THREE.MeshStandardMaterial; orange: THREE.MeshStandardMaterial; metal: THREE.MeshStandardMaterial } {
  const hull = flat(C.hull, { roughness: 0.5, metalness: 0.12 }), orange = flat(0xc9690c), metal = flat(0x2a2438, { roughness: 0.4 });
  body.add(inked(new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 1), hull), 1.05));
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.06, 5, 16), orange);
  band.rotation.x = Math.PI / 2;
  band.position.y = -0.32;
  body.add(band);
  for (const [th, ph, sz, m] of [[0.9, 1.0, 0.22, orange], [-1.1, 1.25, 0.18, metal], [2.3, 1.5, 0.2, orange], [-2.4, 1.0, 0.16, metal], [3.6, 0.9, 0.14, orange]] as const) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(sz, sz * 0.7, 0.05), m);
    p.position.setFromSphericalCoords(0.9, ph, th);
    p.lookAt(p.position.clone().multiplyScalar(2));
    body.add(p);
  }
  const barrel = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.36, 14), metal), 1.08);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.08, 0.8);
  body.add(barrel);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 5, 16), flat(0x8c7a5a, { metalness: 0.3 }));
  rim.position.set(0, 0.08, 0.98);
  body.add(rim);
  return { hull, orange, metal };
}

/**
 * Construye la sonda.
 *
 * @param big versión grande (más chispas, estrellas y un cubito compañero).
 * @returns escena, cámara y el paso de animación.
 */
export function sonda(big: boolean): Rig {
  const { scene, cam } = stage(), root = new THREE.Group();
  scene.add(root);
  const sp = makeSparks(root, { count: big ? 100 : 64 }), stars = big ? makeStars(root) : null, sh = shadow(root, -1.72, 1.3);
  const body = new THREE.Group();
  root.add(body);
  const { hull, orange, metal } = buildHull(body);
  const irisMat = new THREE.MeshStandardMaterial({ color: C.turq, emissive: 0x1d6b6b, roughness: 0.2 }), eye = new THREE.Group();
  eye.position.set(0, 0.08, 0.99);
  body.add(eye);
  const iris = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 10), irisMat);
  iris.scale.z = 0.3;
  eye.add(iris);
  const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), basic(0x0b1020));
  pupil.position.z = 0.1;
  pupil.scale.z = 0.4;
  eye.add(pupil);
  const glint = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), basic(0xffffff));
  glint.position.set(-0.13, 0.13, 0.15);
  eye.add(glint);
  const glint2 = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 5), basic(0xffffff));
  glint2.position.set(0.12, -0.1, 0.15);
  eye.add(glint2);
  const cracks = new THREE.Group();
  cracks.position.set(0, 0.08, 1.12);
  for (const a of [0.6, -0.5, 1.7]) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.03, 0.02), basic(0x120a14)); c.rotation.z = a; cracks.add(c); }
  body.add(cracks);
  const brows = [-1, 1].map((s) => { const b = inked(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 0.1), orange), 1.2); b.position.set(s * 0.2, 0.62, 0.86); body.add(b); return { s, b }; });
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.2, 0.12), metal);
  strip.position.set(0, -0.66, 0.66);
  body.add(strip);
  const ledMat = basic(C.turq), leds = [0, 1, 2, 3, 4].map((i) => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.15, 0.04), ledMat); l.position.set((i - 2) * 0.14, -0.66, 0.74); body.add(l); return l; });
  const ears = [-1, 1].map((s) => {
    const g = new THREE.Group();
    g.position.set(s * 0.88, 0.02, 0);
    const fin = inked(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.46, 0.36), flat(0xb9a98a)), 1.12);
    fin.position.y = 0.2;
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.37), orange);
    tip.position.y = 0.42;
    g.add(fin, tip);
    body.add(g);
    return { s, g };
  });
  const dish = new THREE.Group();
  dish.position.set(0.5, 0.8, 0.05);
  body.add(dish);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 5), metal);
  mast.position.y = 0.1;
  const bowl = inked(new THREE.Mesh(new THREE.SphereGeometry(0.26, 9, 5, 0, TAU, 0, Math.PI / 2), flat(C.hull, { side: THREE.DoubleSide })), 1.1);
  bowl.position.y = 0.26;
  dish.add(mast, bowl);
  const ant = new THREE.Group();
  ant.position.set(-0.3, 0.84, 0);
  body.add(ant);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 5), flat(0x5e3b1a));
  stem.position.y = 0.25;
  const bulbMat = new THREE.MeshStandardMaterial({ color: C.brasa, emissive: C.brasa, emissiveIntensity: 0.9 }), bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), bulbMat);
  bulb.position.y = 0.58;
  ant.add(stem, bulb);
  const legs = [0, 2.1, 4.2].map((a) => {
    const g = new THREE.Group();
    g.position.set(Math.cos(a) * 0.5, -0.72, Math.sin(a) * 0.5);
    g.rotation.y = -a;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.55, 5), flat(0x8c7a5a));
    leg.position.y = -0.27;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.14), orange);
    foot.position.y = -0.55;
    g.add(leg, foot);
    body.add(g);
    return g;
  });
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.17, 0.26, 10), flat(0x8c7a5a));
  nozzle.position.y = -0.93;
  body.add(nozzle);
  const jet = makeFlame(body, { w: 0.17, h: 0.8, seg: 7, rings: 9, layers: [[1, 0xff7a2e, 0.85, 1], [0.6, 0xffe9a3, 0.95, 1.7]] });
  jet.g.position.y = -1.0;
  jet.g.rotation.x = Math.PI;
  const beamG = new THREE.Group();
  beamG.position.set(0, 0.08, 1.0);
  body.add(beamG);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.4, 20, 1, true), glowMat(C.turq, 0));
  beam.rotation.x = -Math.PI / 2;
  beam.position.z = 1.2;
  beamG.add(beam);
  const orbit = new THREE.Group();
  orbit.rotation.x = 1.15;
  root.add(orbit);
  orbit.add(new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.012, 6, 56), basic(C.turq, { transparent: true, opacity: 0.45 })));
  const tags = [0, 1, 2].map(() => { const g = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.02), basic(C.oro)); orbit.add(g); return g; });
  const buddy = big ? new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), new THREE.MeshStandardMaterial({ color: C.turq, emissive: 0x2a9a9a, flatShading: true })) : null;
  if (buddy) root.add(buddy);
  const nova = makeNova(root, 1.1), loop = makeLoop(root, 1.35), zs = makeZs(body, 0.5, 0.85), ques = makeQuestion(body, -0.55, 1.15, C.oro);
  let pop = 0, spin = 0;
  return {
    scene,
    cam,
    update(S) {
      const { t, dt, w, e, ev } = S, run = w.running, wait = w.waiting, idle = w.idle, err = w.error;
      bulb.getWorldPosition(_v);
      if (ev.error) { nova.fire(); nova.g.position.y = root.position.y; sp.burst(0, root.position.y, 0.3, 28, 3.2, C.brasa, 1); }
      if (ev.swap) sp.burst(0, root.position.y + 0.2, 0.5, 10, 1.8, C.turq, 0.6);
      if (ev.boop) { sp.burst(0, root.position.y, 0.5, 16, 2.6, C.turq, 1.4); pop = 0.6; spin = 1; }
      if (ev.crackle) { pop = 0.35; sp.burst(_v.x, _v.y, 0.2, err > 0.5 ? 9 : 4, err > 0.5 ? 2.2 : 1.2, err > 0.5 ? C.brasa : C.turq, 0.6); }
      pop = damp(pop, 0, 8, dt);
      spin = damp(spin, 0, 1.4, dt);
      root.position.y = Math.sin(t * (1.2 + run * 1.2)) * (0.07 + run * 0.04) * (1 - idle) - idle * 0.28 - err * 0.35 + S.hop;
      body.rotation.set(-S.look.y * 0.28 + err * 0.15 + idle * 0.08, S.look.x * 0.5 * (1 - idle) + run * Math.sin(t * 1.3) * 0.3 + wait * 0.25 + spin * spin * 6, Math.sin(t * 0.8) * 0.04 + err * (0.3 + Math.sin(t * 38) * 0.04));
      body.scale.set(S.sx, S.sy, S.sx);
      sh.scale.set(1.3 - (S.hop + root.position.y) * 0.3, 0.39, 1);
      sh.material.opacity = 0.28 - (S.hop + root.position.y) * 0.08;
      const open = clamp(e.open * (1 - S.blink) + S.hov * 0.12, 0.05, 1.25);
      eye.scale.set(1 + Math.max(0, open - 1) * 0.6, Math.max(0.07, open), 1);
      eye.position.x = clamp(S.look.x * 0.15 + run * Math.sin(t * 2.2) * 0.12, -0.2, 0.2);
      eye.position.y = 0.08 + clamp(S.look.y * 0.1 + wait * 0.1, -0.15, 0.15);
      const pk = 0.8 + S.hov * 0.5 + wait * 0.4;
      pupil.scale.set(pk, pk, 0.4);
      pupil.visible = glint.visible = glint2.visible = err < 0.5;
      tint(irisMat.color, C.turq, 0xffcc66, wait);
      lerpTo(irisMat.color, 0x44344a, err);
      tint(irisMat.emissive, 0x1d6b6b, 0x6b4a10, wait);
      lerpTo(irisMat.emissive, 0x1a1220, err);
      cracks.visible = err > 0.5;
      cracks.scale.setScalar(err);
      for (const { s, b } of brows) { b.rotation.z = -s * e.brow * 0.5; b.position.y = 0.62 + Math.max(0, e.brow) * 0.05; }
      for (const { s, g } of ears) g.rotation.z = -s * (0.25 + wait * 0.4 - idle * 0.35 - err * 0.6 + run * Math.sin(t * 14) * 0.33 + S.hov * 0.2 + Math.sin(t * 1.4 + s) * 0.03);
      dish.rotation.set(-S.look.y * 0.5 - 0.15 - idle * 0.8, 0, -0.45 + S.look.x * 0.5 - idle * 0.6);
      dish.scale.setScalar(1 - idle * 0.4);
      ant.rotation.z = 0.2 + Math.sin(t * 1.7) * 0.05 + err * 0.9 + S.sq * 0.3;
      bulbMat.emissiveIntensity = idle * (0.35 + 0.5 * (Math.sin(t * 2) * 0.5 + 0.5)) + run * (0.5 + 0.5 * (Math.sin(t * 9) * 0.5 + 0.5)) + wait * (0.3 + 0.7 * (Math.sin(t * 5) > 0 ? 1 : 0)) + err * 0.1 + pop;
      legs.forEach((g) => { g.rotation.z = 0.2 + idle * 0.7 + err * 0.4 + wait * 0.1; });
      jet.g.scale.setScalar(clamp(run + 0.25 * wait + pop * 0.5 + 0.001));
      jet.update(t, { sx: 1, sy: 0.8 + run * 0.4, lean: 0, flick: 1.3 });
      beam.material.opacity = run * (0.14 + 0.06 * Math.sin(t * 3));
      beamG.rotation.y = S.look.x * 0.4 + Math.sin(t * 1.5) * 0.2 * run;
      tint(hull.color, C.hull, 0x6a5a48, err);
      orbit.visible = run > 0.05;
      orbit.rotation.z = t * 0.5;
      tags.forEach((g, i) => { const a = t * 1.8 + (i / 3) * TAU; g.position.set(Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0); g.rotation.z = a; });
      for (let i = 0; i < 5; i++) {
        let h = 0;
        MOODS.forEach((m, k) => { h += w[m] * LED_PATTERN[k](i, t); });
        leds[i].scale.y = Math.max(0.08, h + (LED_SMILE[i] - h) * S.hov);
      }
      tint(ledMat.color, C.turq, C.oro, wait);
      lerpTo(ledMat.color, C.err, err);
      sp.drip(dt, run * 14, [0, root.position.y - 1.4, 0], 0.12, -1.2, C.brasa, 0.7);
      sp.drip(dt, err * 6, [0, root.position.y + 0.9, 0], 0.15, 0.8, 0x6b6576, 1.8);
      if (buddy) {
        buddy.position.set(Math.cos(t * 0.8) * 1.5 + S.look.x * 0.3, Math.sin(t * 1.1) * 0.5 + 0.5 + S.look.y * 0.3, 0.3);
        buddy.rotation.set(t, t * 1.3, 0);
        buddy.scale.setScalar(1 - idle * 0.5);
      }
      ques.update(t, wait);
      zs.update(t, idle);
      nova.update(dt);
      loop.update(t, wait > 0.3);
      sp.update(dt);
      stars?.update(t);
    },
  };
}
