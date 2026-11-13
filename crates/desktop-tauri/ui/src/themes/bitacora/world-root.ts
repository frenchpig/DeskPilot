/**
 * Raíz del árbol en el Mundo Bitácora: el campamento base. Hoguera con anillo de piedras, troncos en tipi y llamas
 * de tres capas; trípode con una tetera que humea; tocón con la bitácora abierta (una página pasa sola); tocón con
 * un malvavisco al fuego; mástil con el gallardete de la expedición; plato de sonda que escanea; y una tienda al
 * fondo con la puerta encendida. El fuego sube con las torres que trabajan, se apaga y se enrojece al fallar y queda
 * quieto con `calm`. Sin luces dinámicas (evitan recompilar los materiales al reconstruir el árbol).
 */
import type * as ThreeNs from 'three';
import type { RootArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import { geoBuilder } from './world-geo.ts';
import { rand, smoothNoise } from './world-logic.ts';
import { bookTexture, flameTexture, glowTexture, paint, toTex } from './world-tex.ts';

type Three = typeof ThreeNs;

const STONES = [0x5a5e7a, 0x4a4e68, 0x686c8a];
const WOOD = 0x6a4830;
const EMBERS = 28;
const STEAM = 6;
const BANNER_COLS = 8;
const BANNER_W = 0.56;
const BANNER_H = 0.3;
const FIRE = [0xff7a1c, 0xffc040, 0xfff0b8];
const FIRE_ERROR = [0xc42a28, 0xe05a3a, 0xf0a090];
const MAST_AT =[-0.62, -0.5] as const;
const DISH_AT = [0.8, -0.5] as const;

/** Gallardete de la expedición: paño brasa con orla de oro y una estrella-brújula turquesa. */
function bannerTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(128, 64);
  const grad = g.createLinearGradient(0, 0, 128, 0);
  grad.addColorStop(0, '#c4521c');
  grad.addColorStop(1, '#8e2f18');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 64);
  g.strokeStyle = '#faca4b';
  g.lineWidth = 3;
  g.strokeRect(3, 3, 122, 58);
  g.translate(64, 32);
  g.fillStyle = '#65d2d2';
  g.beginPath();
  for (let k = 0; k < 16; k += 1) {
    const a = (k * Math.PI) / 8 - Math.PI / 2;
    const r = k % 2 === 0 ? 24 : 7;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
  g.fillStyle = '#f6eed8';
  g.beginPath();
  g.arc(0, 0, 4, 0, Math.PI * 2);
  g.fill();
  return toTex(THREE, cv);
}

/** Piedras, troncos, trípode, tocones, mástil, plato y tienda: todo lo estático, con color por vértice. */
function campGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 5);
  for (let k = 0; k < 12; k += 1) {
    const a = (k / 12) * Math.PI * 2;
    b.ball(0.085 + rand(k + 2) * 0.05, Math.cos(a) * 0.43, 0.05, Math.sin(a) * 0.43, STONES[k % 3], 0.7, 0);
  }
  b.cyl(0.36, 0.36, 0.03, 0, 0.015, 0, 0x1a1412, 14);
  for (let k = 0; k < 5; k += 1) {
    const a = (k / 5) * Math.PI * 2 + 0.3;
    b.beam([Math.cos(a) * 0.3, 0.07, Math.sin(a) * 0.3], [Math.cos(a) * 0.05, 0.5, Math.sin(a) * 0.05], 0.075, 0.075, WOOD);
    b.beam([Math.cos(a) * 0.2, 0.26, Math.sin(a) * 0.2], [Math.cos(a) * 0.05, 0.5, Math.sin(a) * 0.05], 0.078, 0.078, 0x2a1a12);
  }
  b.beam([-0.3, 0.06, 0.12], [0.3, 0.06, 0.18], 0.09, 0.09, 0x4a3020);
  for (const deg of [30, 150, 270]) {
    const a = (deg * Math.PI) / 180;
    b.beam([Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62], [0, 1.3, 0], 0.04, 0.04, 0x7a5636);
  }
  b.ball(0.04, 0, 1.31, 0, 0x3a3a44, 1, 0);
  b.cyl(0.17, 0.19, 0.24, -0.82, 0.12, 0.12, 0x6a4830, 10);
  b.cyl(0.17, 0.17, 0.02, -0.82, 0.245, 0.12, 0xb08858, 10);
  b.cyl(0.16, 0.18, 0.18, 0.8, 0.09, 0.28, 0x6a4830, 10);
  b.cyl(0.16, 0.16, 0.02, 0.8, 0.185, 0.28, 0xb08858, 10);
  b.beam([0.74, 0.2, 0.28], [0.34, 0.5, 0.12], 0.016, 0.016, 0x8a6038);
  b.cyl(0.032, 0.032, 0.075, 0.355, 0.495, 0.118, 0xf3ead2, 8);
  b.cyl(0.034, 0.034, 0.04, 0.33, 0.505, 0.108, 0xc89a58, 8);
  b.box(0.03, 1.85, 0.03, MAST_AT[0], 0.925, MAST_AT[1], 0x7a5636);
  b.ball(0.035, MAST_AT[0], 1.88, MAST_AT[1], 0xe0b44a, 1, 0);
  b.cyl(0.05, 0.07, 0.4, DISH_AT[0], 0.2, DISH_AT[1], 0x3a3a50, 6);
  b.cyl(0.012, 0.012, 0.48, DISH_AT[0], 0.64, DISH_AT[1], 0x5a5e7a, 6);
  const tent = new THREE.ConeGeometry(0.62, 0.78, 4, 1);
  tent.rotateY(Math.PI / 4);
  tent.scale(1.1, 1, 0.95);
  tent.translate(0.1, 0.39, -1.05);
  b.custom(tent, 0xb8905a);
  b.box(0.7, 0.05, 0.1, 0.1, 0.03, -0.62, 0x4a3020);
  return b.build({ y0: 0, y1: 1.2, lo: 0.72 });
}

/** Lengua de llama: dos planos cruzados con el vértice inferior en el origen (crece hacia +Y). */
function tongueGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const a = new THREE.PlaneGeometry(1, 1);
  a.translate(0, 0.5, 0);
  const b = a.clone();
  b.rotateY(Math.PI / 2);
  const g = new THREE.BufferGeometry();
  const pa = a.getAttribute('position');
  const pb = b.getAttribute('position');
  const ua = a.getAttribute('uv');
  const ub = b.getAttribute('uv');
  const pos = new Float32Array([...pa.array, ...pb.array]);
  const uv = new Float32Array([...ua.array, ...ub.array]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
  a.dispose();
  b.dispose();
  return g;
}

/** Tienda: puerta oscura con interior encendido (triángulo en la cara delantera). */
function doorGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.11, 0, 0, 0.11, 0, 0, 0, 0.36, 0]), 3));
  g.setIndex([0, 1, 2]);
  return g;
}

/**
 * Modelo de la raíz: el campamento base.
 *
 * @param args grupo del árbol, posición de la raíz y registro de recursos.
 * @returns animador por fotograma (fuego, brasas, vapor, libro, gallardete y sonda).
 */
export function createBitacoraRoot({ THREE, own, group, x, z }: RootArgs): SkinAnimator {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  group.add(root);

  const camp = new THREE.Mesh(own(campGeometry(THREE)), own(new THREE.MeshLambertMaterial({ vertexColors: true })));
  root.add(camp);

  const flameTex = own(flameTexture(THREE));
  const tongueGeo = own(tongueGeometry(THREE));
  const flameMat = (color: number): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({
    map: flameTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  }));
  const mats = [flameMat(0xff7a1c), flameMat(0xffc040), flameMat(0xfff0b8)];
  const tongues = [
    { mesh: new THREE.Mesh(tongueGeo, mats[0]), w: 0.62, h: 0.95 },
    { mesh: new THREE.Mesh(tongueGeo, mats[1]), w: 0.42, h: 0.7 },
    { mesh: new THREE.Mesh(tongueGeo, mats[2]), w: 0.24, h: 0.44 },
  ];
  for (const f of tongues) {
    f.mesh.position.y = 0.06;
    root.add(f.mesh);
  }
  const glowMat = own(new THREE.MeshBasicMaterial({
    map: own(glowTexture(THREE)), color: 0xff8a3c, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }));
  const glowGeo = own(new THREE.PlaneGeometry(4, 4));
  glowGeo.rotateX(-Math.PI / 2);
  const glow = new THREE.Mesh(glowGeo, glowMat);
  glow.position.y = 0.02;
  root.add(glow);

  const emberGeo = own(new THREE.BufferGeometry());
  emberGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(EMBERS * 3), 3));
  const emberMat = own(new THREE.PointsMaterial({ color: 0xffa040, size: 0.07, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const embers = new THREE.Points(emberGeo, emberMat);
  embers.frustumCulled = false;
  root.add(embers);

  const steamGeo = own(new THREE.BufferGeometry());
  steamGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STEAM * 3), 3));
  const steamMat = own(new THREE.PointsMaterial({ color: 0xcfd8ff, size: 0.12, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
  const steam = new THREE.Points(steamGeo, steamMat);
  steam.frustumCulled = false;
  root.add(steam);

  const kettle = new THREE.Group();
  kettle.position.set(0, 0.93, 0);
  const kb = geoBuilder(THREE, 9);
  kb.cyl(0.085, 0.1, 0.12, 0, -0.06, 0, 0x2c3040, 10);
  kb.cyl(0.07, 0.085, 0.03, 0, 0.015, 0, 0x3a4058, 10);
  kb.cyl(0.015, 0.035, 0.1, 0.1, -0.03, 0, 0x2c3040, 6);
  const handle = new THREE.TorusGeometry(0.075, 0.009, 5, 12, Math.PI);
  kb.custom(handle, 0x8a8aa0);
  kb.beam([0, 0.04, 0], [0, 0.37, 0], 0.012, 0.012, 0x7a7a8a);
  kettle.add(new THREE.Mesh(own(kb.build()), own(new THREE.MeshLambertMaterial({ vertexColors: true }))));
  root.add(kettle);

  const bookGroup = new THREE.Group();
  bookGroup.position.set(-0.82, 0.265, 0.12);
  bookGroup.rotation.set(-0.3, 0.35, 0);
  const bk = geoBuilder(THREE, 13);
  bk.box(0.36, 0.025, 0.25, 0, 0, 0, 0x5a2a14);
  const bookGeo = own(bk.build());
  bookGroup.add(new THREE.Mesh(bookGeo, own(new THREE.MeshLambertMaterial({ vertexColors: true }))));
  const pageGeo = own(new THREE.PlaneGeometry(0.34, 0.23));
  pageGeo.rotateX(-Math.PI / 2);
  const pagesMat = own(new THREE.MeshBasicMaterial({ map: own(bookTexture(THREE)), color: 0xd8c8a0 }));
  const pages = new THREE.Mesh(pageGeo, pagesMat);
  pages.position.y = 0.014;
  bookGroup.add(pages);
  const flipGeo = own(new THREE.PlaneGeometry(0.16, 0.22));
  flipGeo.rotateX(-Math.PI / 2);
  flipGeo.translate(-0.08, 0, 0);
  const flip = new THREE.Mesh(flipGeo, own(new THREE.MeshBasicMaterial({ color: 0xf3e6bd, side: THREE.DoubleSide })));
  flip.position.set(0, 0.02, 0);
  bookGroup.add(flip);
  root.add(bookGroup);

  const bannerGeo = own(new THREE.PlaneGeometry(BANNER_W, BANNER_H, BANNER_COLS, 2));
  const bannerPos = bannerGeo.getAttribute('position');
  const bannerBase = Float32Array.from(bannerPos.array as ArrayLike<number>);
  const banner = new THREE.Mesh(bannerGeo, own(new THREE.MeshBasicMaterial({ map: own(bannerTexture(THREE)), side: THREE.DoubleSide })));
  banner.position.set(MAST_AT[0] + BANNER_W / 2 + 0.02, 1.62, MAST_AT[1]);
  root.add(banner);

  const dish = new THREE.Group();
  const dishGeo = own(new THREE.SphereGeometry(0.24, 14, 6, 0, Math.PI * 2, 0, Math.PI / 3));
  dishGeo.rotateX(-Math.PI / 2);
  dishGeo.translate(0, 0, 0.1);
  const dishMesh = new THREE.Mesh(dishGeo, own(new THREE.MeshLambertMaterial({ color: 0xcfd6ea, side: THREE.DoubleSide })));
  const feed = new THREE.Mesh(own(new THREE.SphereGeometry(0.03, 8, 6)), own(new THREE.MeshBasicMaterial({ color: 0xff6a5f })));
  feed.position.set(0, 0, 0.26);
  dish.add(dishMesh, feed);
  dish.rotation.x = -0.45;
  const dishPivot = new THREE.Group();
  dishPivot.position.set(DISH_AT[0], 0.88, DISH_AT[1]);
  dishPivot.add(dish);
  root.add(dishPivot);

  const doorMat = own(new THREE.MeshBasicMaterial({ color: 0xffb860 }));
  const door = new THREE.Mesh(own(doorGeometry(THREE)), doorMat);
  door.position.set(0.1, 0.02, -0.61);
  door.rotation.x = -0.49;
  door.scale.set(1.3, 1.5, 1);
  root.add(door);

  const emberPos = emberGeo.getAttribute('position');
  const steamPos = steamGeo.getAttribute('position');
  let heat = 1;
  let lastT = 0;

  /** Pone las brasas en su sitio: suben desde las llamas y se dispersan; con `calm` quedan a media altura. */
  const driftEmbers = (t: number, rate: number): void => {
    for (let i = 0; i < EMBERS; i += 1) {
      const life = (t * rate * 0.35 + rand(i * 1.9)) % 1;
      const a = rand(i + 50) * 6.283 + life * 3;
      const r = 0.06 + life * 0.35 * rand(i + 70);
      emberPos.setXYZ(i, Math.cos(a) * r, 0.2 + life * (0.9 + rand(i + 90) * 0.7), Math.sin(a) * r);
    }
    emberPos.needsUpdate = true;
  };

  /** Sube el vapor de la tetera. */
  const driftSteam = (t: number): void => {
    for (let i = 0; i < STEAM; i += 1) {
      const life = (t * 0.3 + rand(i * 2.3)) % 1;
      steamPos.setXYZ(i, 0.1 + life * 0.14 + Math.sin(life * 6 + i) * 0.03, 0.9 + life * 0.42, Math.sin(i * 2) * 0.03);
    }
    steamPos.needsUpdate = true;
  };

  /** Ondula el gallardete reescribiendo la posición de su malla de 9x3 vértices. */
  const waveBanner = (t: number, wind: number): void => {
    for (let i = 0; i < bannerPos.count; i += 1) {
      const bx = bannerBase[i * 3];
      const u = bx / BANNER_W + 0.5;
      bannerPos.setXYZ(i, bx, bannerBase[i * 3 + 1], Math.sin(t * 3.2 * wind - u * 5) * 0.045 * u * wind);
    }
    bannerPos.needsUpdate = true;
  };

  return {
    frame(tNow: number, ctx: WorldFxCtx): void {
      const t = ctx.calm ? 0 : tNow;
      const dt = Math.min(0.1, Math.max(0, tNow - lastT));
      lastT = tNow;
      const target = ctx.error ? 0.5 : 1 + Math.min(ctx.busy, 3) * 0.13;
      heat += (target - heat) * Math.min(1, dt * 2.5);
      for (let i = 0; i < tongues.length; i += 1) {
        const f = tongues[i];
        const n = ctx.calm ? 0.5 : smoothNoise(t * (7 + i * 2), i * 3.1);
        const sway = ctx.calm ? 0 : Math.sin(t * (3 + i) + i) * 0.04;
        f.mesh.scale.set(f.w * heat * (0.9 + 0.2 * n), f.h * heat * (0.8 + 0.4 * n), f.w * heat);
        f.mesh.position.x = sway;
        f.mesh.rotation.y = t * (0.6 + i * 0.4);
        mats[i].color.setHex(ctx.error ? FIRE_ERROR[i] : FIRE[i]);
      }
      const flick = ctx.calm ? 0.8 : 0.72 + 0.28 * smoothNoise(t * 9, 4);
      glowMat.opacity = 0.5 * heat * flick;
      glowMat.color.setHex(ctx.error ? 0xff4a3a : 0xff8a3c);
      emberMat.color.setHex(ctx.error ? 0xff5a4a : 0xffa040);
      emberMat.opacity = ctx.error ? 0.6 : 0.95;
      driftEmbers(ctx.calm ? 1.7 : tNow, 1 + Math.min(ctx.busy, 3) * 0.35);
      driftSteam(ctx.calm ? 0.4 : tNow);
      steamMat.opacity = ctx.error ? 0.5 : 0.3;
      kettle.rotation.z = ctx.calm ? 0 : Math.sin(tNow * 1.3) * 0.03;
      doorMat.color.setHex(ctx.error ? 0xff6a50 : 0xffb860).multiplyScalar(ctx.calm ? 0.9 : 0.8 + 0.2 * smoothNoise(t * 6, 8));

      const cycle = ctx.calm ? 0 : (tNow / (ctx.busy > 0 ? 1.8 : 5)) % 1;
      const turn = cycle < 0.3 ? cycle / 0.3 : 0;
      flip.rotation.z = -Math.PI * (turn * turn * (3 - 2 * turn));
      waveBanner(tNow, ctx.calm ? 0.35 : ctx.error ? 0.4 : 1 + Math.min(ctx.busy, 3) * 0.25);
      dishPivot.rotation.y = ctx.calm ? 0.6 : ctx.error ? 0.6 + Math.sin(tNow * 9) * 0.25 : tNow * 0.35;
      feed.visible = ctx.calm || Math.sin(tNow * 4) > -0.2;
    },
  };
}
