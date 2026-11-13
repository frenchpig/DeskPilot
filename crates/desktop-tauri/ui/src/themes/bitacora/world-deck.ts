/**
 * Cubierta de un proyecto en el Mundo Bitácora: la mesa de cartógrafo. Tablazón de madera con marco, una hoja de mapa
 * de pergamino por sesión (curvas de nivel, ruta de puntos, X y brújula), chinchetas en las esquinas con hilo rojo de
 * «rumores» entre hojas, farolillos en las esquinas, una brújula cuya aguja oscila, un tintero con pluma y un rollo.
 * Con trabajo, chispas doradas recorren los hilos; los farolillos titilan y se enrojecen al fallar; la aguja se vuelve
 * loca. Con `calm` todo queda quieto.
 */
import type * as ThreeNs from 'three';
import type { DeckArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import { geoBuilder, type GeoBuilder } from './world-geo.ts';
import { rand, smoothNoise } from './world-logic.ts';
import { glowTexture, sheetTexture, woodTexture } from './world-tex.ts';

type Three = typeof ThreeNs;

const TOP = 0.1;
const SHEET_Y = 0.128;
const SHEET_H = 1.2;
const SHEET_W = SHEET_H * (256 / 224);

/** Rótulos de las esquinas de los farolillos: [signo x, signo z]. */
const CORNERS: readonly (readonly [number, number])[] = [[-1, 1], [1, 1], [-1, -1], [1, -1]];

/** Tablazón con marco de la mesa: `w × d`, superficie en `TOP`. */
function addTable(b: GeoBuilder, w: number, d: number): void {
  const boards = Math.min(150, Math.max(6, Math.round(w / 0.24)));
  const bw = (w - 0.2) / boards;
  for (let i = 0; i < boards; i += 1) b.box(bw - 0.012, TOP, d - 0.2, -w / 2 + 0.1 + (i + 0.5) * bw, TOP / 2, 0, i % 2 === 0 ? 0x8a5c36 : 0x7a4f2e);
  b.box(w, 0.12, 0.11, 0, 0.06, d / 2 - 0.055, 0x5c3d26);
  b.box(w, 0.12, 0.11, 0, 0.06, -d / 2 + 0.055, 0x5c3d26);
  b.box(0.11, 0.12, d, -w / 2 + 0.055, 0.06, 0, 0x5c3d26);
  b.box(0.11, 0.12, d, w / 2 - 0.055, 0.06, 0, 0x5c3d26);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.13, 0.14, 0.13, sx * (w / 2 - 0.065), 0.07, sz * (d / 2 - 0.065), 0x4a3020);
}

/** Postes con farolillo (jaula, tejadillo y pie) en las cuatro esquinas. */
function addLampPosts(b: GeoBuilder, w: number, d: number): void {
  for (const [sx, sz] of CORNERS) {
    const px = sx * (w / 2 - 0.065);
    const pz = sz * (d / 2 - 0.065);
    b.box(0.045, 0.4, 0.045, px, 0.32, pz, 0x6a4830);
    b.cyl(0.065, 0.045, 0.035, px, 0.52, pz, 0x3a3a44, 8);
    for (const ax of [-1, 1]) for (const az of [-1, 1]) b.box(0.012, 0.1, 0.012, px + ax * 0.045, 0.59, pz + az * 0.045, 0x3a3a44);
    b.cyl(0, 0.09, 0.08, px, 0.68, pz, 0x8a5a30, 8);
  }
}

/** Chinchetas rojas en las cuatro esquinas de la hoja centrada en `cx`. */
function addPins(b: GeoBuilder, cx: number, z0: number): void {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.ball(0.028, cx + sx * (SHEET_W / 2 - 0.1), SHEET_Y + 0.025, z0 + sz * (SHEET_H / 2 - 0.09), 0xd0402a, 1, 0);
}

/** Brújula de latón, tintero con pluma y rollo de pergamino sobre la mesa. */
function addDesk(b: GeoBuilder, THREE: Three, xl: number, xr: number, d: number): void {
  b.cyl(0.13, 0.14, 0.03, xl, SHEET_Y + 0.015, d * 0.2, 0xb88a3a, 14);
  b.cyl(0.105, 0.105, 0.006, xl, SHEET_Y + 0.034, d * 0.2, 0x1c2540, 14);
  b.cyl(0.05, 0.06, 0.09, xr, SHEET_Y + 0.045, -d * 0.18, 0x1a2040, 10);
  b.cyl(0.028, 0.04, 0.02, xr, SHEET_Y + 0.1, -d * 0.18, 0x2a2a44, 8);
  b.beam([xr + 0.02, SHEET_Y + 0.1, -d * 0.18], [xr + 0.17, SHEET_Y + 0.36, -d * 0.18 + 0.05], 0.014, 0.01, 0xf3ead2);
  const roll = new THREE.CylinderGeometry(0.055, 0.055, 0.34, 10);
  roll.rotateZ(Math.PI / 2);
  roll.rotateY(0.4);
  roll.translate(xr - 0.12, SHEET_Y + 0.055, d * 0.24);
  b.custom(roll, 0xe8d6a0);
  b.cyl(0.058, 0.058, 0.03, xr - 0.12, SHEET_Y + 0.055, d * 0.24, 0xb8321e, 10);
}

/**
 * Decorado de la cubierta de un proyecto.
 *
 * @param args grupo del árbol, centro y huella `w × d` y registro de recursos.
 * @returns animador por fotograma (farolillos, aguja e hilos).
 */
export function createBitacoraDeck({ THREE, own, group, x, z, w, d }: DeckArgs): SkinAnimator {
  const deck = new THREE.Group();
  deck.position.set(x, 0, z);
  group.add(deck);

  const n = Math.max(1, Math.round(w / 1.9));
  const slot = (w - 0.2) / n;
  const centers = Array.from({ length: n }, (_, i) => -w / 2 + 0.1 + (i + 0.5) * slot);

  const b = geoBuilder(THREE, Math.floor(Math.abs(x * 13 + z)) + 3);
  addTable(b, w, d);
  addLampPosts(b, w, d);
  centers.forEach((cx) => addPins(b, cx, 0));
  addDesk(b, THREE, centers[0] - SHEET_W / 2 + 0.1, centers[n - 1] + SHEET_W / 2 - 0.1, d);
  const woodMat = own(new THREE.MeshLambertMaterial({ vertexColors: true, map: own(woodTexture(THREE)) }));
  deck.add(new THREE.Mesh(own(b.build({ y0: 0, y1: 0.8, lo: 0.75 })), woodMat));

  const sheetGeo = own(new THREE.PlaneGeometry(SHEET_W, SHEET_H));
  sheetGeo.rotateX(-Math.PI / 2);
  const sheetMats = new Map<number, ThreeNs.MeshBasicMaterial>();
  centers.forEach((cx, i) => {
    const v = (i + Math.floor(Math.abs(x) * 2)) % 4;
    let mat = sheetMats.get(v);
    if (!mat) {
      mat = own(new THREE.MeshBasicMaterial({ map: own(sheetTexture(THREE, v)), color: 0xe6e0d0 }));
      sheetMats.set(v, mat);
    }
    const sheet = new THREE.Mesh(sheetGeo, mat);
    sheet.position.set(cx, SHEET_Y, 0);
    sheet.rotation.y = (rand(i + x * 3) - 0.5) * 0.07;
    deck.add(sheet);
  });

  const threadPts: number[] = [];
  const hx = SHEET_W / 2 - 0.1;
  const hz = SHEET_H / 2 - 0.09;
  for (let i = 0; i < n - 1; i += 1) {
    for (const sz of [-1, 1]) {
      const x0 = centers[i] + hx;
      const x1 = centers[i + 1] - hx;
      const y = SHEET_Y + 0.05;
      threadPts.push(x0, y, sz * hz, (x0 + x1) / 2, y - 0.025, sz * hz * 0.9, (x0 + x1) / 2, y - 0.025, sz * hz * 0.9, x1, y, sz * hz);
    }
  }
  let sparks: ThreeNs.Points | null = null;
  const sparkPos = new Float32Array(Math.max(1, (n - 1) * 2) * 3);
  if (n > 1) {
    const threadGeo = own(new THREE.BufferGeometry());
    threadGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(threadPts), 3));
    deck.add(new THREE.LineSegments(threadGeo, own(new THREE.LineBasicMaterial({ color: 0xd4522a }))));
    const sparkGeo = own(new THREE.BufferGeometry());
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    sparks = new THREE.Points(sparkGeo, own(new THREE.PointsMaterial({ color: 0xffd36a, size: 0.09, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    sparks.frustumCulled = false;
    deck.add(sparks);
  }

  const needle = new THREE.Mesh(own(new THREE.BoxGeometry(0.012, 0.006, 0.2)), own(new THREE.MeshBasicMaterial({ color: 0xd0402a })));
  needle.position.set(centers[0] - SHEET_W / 2 + 0.1, SHEET_Y + 0.043, d * 0.2);
  deck.add(needle);

  const glowTex = own(glowTexture(THREE));
  const glassGeo = own(new THREE.SphereGeometry(0.036, 8, 6));
  const lampMats = [0, 1].map(() => own(new THREE.MeshBasicMaterial({ color: 0xffb860 })));
  const haloMats = [0, 1].map(() => own(new THREE.SpriteMaterial({ map: glowTex, color: 0xffa040, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
  CORNERS.forEach(([sx, sz], i) => {
    const glass = new THREE.Mesh(glassGeo, lampMats[i % 2]);
    glass.position.set(sx * (w / 2 - 0.065), 0.59, sz * (d / 2 - 0.065));
    const halo = new THREE.Sprite(haloMats[i % 2]);
    halo.position.copy(glass.position);
    halo.scale.setScalar(0.7);
    deck.add(glass, halo);
  });

  const spark = sparks?.geometry.getAttribute('position');

  return {
    frame(tNow: number, ctx: WorldFxCtx): void {
      const t = ctx.calm ? 0 : tNow;
      for (let k = 0; k < 2; k += 1) {
        const f = ctx.calm ? 0.8 : ctx.error ? (rand(Math.floor(tNow * 11) + k * 5 + x) > 0.4 ? 1 : 0.25) : 0.7 + 0.3 * smoothNoise(t * 5, k * 3.3 + x);
        lampMats[k].color.setHex(ctx.error ? 0xff6a50 : 0xffb860).multiplyScalar(0.35 + 0.65 * f);
        haloMats[k].color.setHex(ctx.error ? 0xff4a3a : 0xffa040);
        haloMats[k].opacity = 0.7 * f;
      }
      needle.rotation.y = ctx.calm ? 0.5 : ctx.error ? tNow * 9 + Math.sin(tNow * 17) : Math.sin(tNow * 0.9 + x) * 0.5 + Math.sin(tNow * 2.3) * 0.08;
      if (!sparks || !spark) return;
      sparks.visible = ctx.busy > 0 && !ctx.error && !ctx.calm;
      if (!sparks.visible) return;
      const speed = 0.35 + Math.min(ctx.busy, 3) * 0.12;
      for (let i = 0; i < n - 1; i += 1) {
        for (let k = 0; k < 2; k += 1) {
          const u = (tNow * speed + rand(i * 2 + k + x)) % 1;
          const o = (i * 2 + k) * 12;
          const x0 = threadPts[o];
          const x1 = threadPts[o + 9];
          const sag = Math.sin(u * Math.PI) * -0.025;
          spark.setXYZ(i * 2 + k, x0 + (x1 - x0) * u, threadPts[o + 1] + sag, threadPts[o + 2] + (threadPts[o + 11] - threadPts[o + 2]) * u);
        }
      }
      spark.needsUpdate = true;
    },
  };
}
