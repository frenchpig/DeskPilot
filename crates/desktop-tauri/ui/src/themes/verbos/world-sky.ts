/**
 * Cielo y mar del Mundo Verbos: cúpula nocturna con estrellas que titilan, luna de píxeles con halo y camino de plata
 * sobre el agua, nubes que derivan, estrella fugaz, silueta de la isla (mansión, faro, palmeras) en el horizonte, mar con
 * olas que avanzan a saltos y relámpagos cuando hay un fallo. Cúpula y silueta siguen a la cámara: siempre quedan
 * dentro del plano lejano. Sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import type { WorldFxArgs, WorldFxCtx } from '../unix/world-fx.ts';
import { cloudCanvas, glintCanvas, haloCanvas, horizonCanvas, moonCanvas, seaCanvas, skyCanvas, waveCanvas } from './world-sky-tex.ts';
import { rand, toTex } from './world-tex.ts';

/** Dirección horizontal hacia la luna (azimut respecto a la vista inicial de la cámara). */
export const MOON_DIR = { x: -0.72, z: -0.7, elev: 0.3 } as const;
const DOME_R = 58;
const RING_R = 48;
const STARS = 160;
const CLOUDS = 7;
const FLASH_PERIOD = 0.33;

/** Resultado del cielo: animador por fotograma. */
export interface Sky {
  frame(dt: number, t: number, ctx: WorldFxCtx): void;
}

/**
 * Monta cielo, horizonte, luna, estrellas, nubes y capas de agua.
 *
 * @param args contexto de la atmósfera.
 * @returns animador del cielo y del mar.
 */
export function createSky(args: WorldFxArgs): Sky {
  const { THREE, scene, camera, parent, own, pal, floor, grid } = args;
  const tex = (cv: HTMLCanvasElement, o: { repeat?: boolean; nearest?: boolean; crisp?: boolean } = {}): ThreeNs.CanvasTexture => own(toTex(THREE, cv, o));

  const floorMat = floor.material as ThreeNs.MeshBasicMaterial;
  floorMat.map = tex(seaCanvas(pal.floor), { crisp: true });
  floorMat.color.setHex(0xffffff);
  floorMat.needsUpdate = true;
  const fogCol = new THREE.Color(pal.clear);
  const fogErr = new THREE.Color(0x2a0a22);
  const floorOk = new THREE.Color(0xffffff);
  const floorErr = new THREE.Color(0xff9a9a);
  const haloOk = new THREE.Color(0xaab8ff);
  const red = new THREE.Color(0xff4a4a);

  const skyGroup = new THREE.Group();
  parent.add(skyGroup);
  const dome = new THREE.Mesh(
    own(new THREE.SphereGeometry(DOME_R, 32, 20)),
    own(new THREE.MeshBasicMaterial({ map: tex(skyCanvas(pal.clear)), side: THREE.BackSide, depthWrite: false, fog: false })),
  );
  dome.renderOrder = -10;
  const ring = new THREE.Mesh(
    own(new THREE.CylinderGeometry(RING_R, RING_R, 12, 48, 1, true)),
    own(new THREE.MeshBasicMaterial({ map: tex(horizonCanvas()), side: THREE.BackSide, transparent: true, depthWrite: false, fog: false })),
  );
  ring.position.y = 4.4;
  ring.renderOrder = -9;
  const flashMat = own(new THREE.MeshBasicMaterial({ color: 0xb8c8ff, side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  const flash = new THREE.Mesh(dome.geometry, flashMat);
  flash.renderOrder = -8;
  skyGroup.add(dome, ring, flash);

  const dirLen = Math.hypot(MOON_DIR.x, MOON_DIR.z);
  const mx = (MOON_DIR.x / dirLen) * Math.cos(MOON_DIR.elev);
  const mz = (MOON_DIR.z / dirLen) * Math.cos(MOON_DIR.elev);
  const my = Math.sin(MOON_DIR.elev);
  const sprite = (map: ThreeNs.Texture, color: number, opacity: number, additive: boolean): ThreeNs.SpriteMaterial => own(new THREE.SpriteMaterial({
    map, color, transparent: true, opacity, depthWrite: false, fog: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  }));
  const moonMat = sprite(tex(moonCanvas(), { nearest: true }), 0xffffff, 1, false);
  const haloMat = sprite(tex(haloCanvas()), 0xaab8ff, 0.5, true);
  const moon = new THREE.Sprite(moonMat);
  moon.position.set(mx * 52, my * 52, mz * 52);
  moon.scale.set(7, 7, 1);
  const halo = new THREE.Sprite(haloMat);
  halo.position.copy(moon.position).multiplyScalar(0.99);
  halo.scale.set(26, 26, 1);
  skyGroup.add(halo, moon);

  const starPos = new Float32Array(STARS * 3);
  const starCol = new Float32Array(STARS * 3);
  const starBase = new Float32Array(STARS * 3);
  const tints = [0xffffff, 0xb8c4ff, 0x7ff4ff, 0xffea6e, 0xfe75e5].map((c) => new THREE.Color(c));
  for (let i = 0; i < STARS; i += 1) {
    const az = rand(i + 1) * Math.PI * 2;
    const el = 0.12 + rand(i + 2) ** 0.8 * 1.35;
    starPos.set([Math.cos(az) * Math.cos(el) * 54, Math.sin(el) * 54, Math.sin(az) * Math.cos(el) * 54], i * 3);
    const c = tints[Math.floor(rand(i + 3) * 5)];
    starBase.set([c.r, c.g, c.b], i * 3);
  }
  const starGeo = own(new THREE.BufferGeometry());
  const starColAttr = new THREE.BufferAttribute(starCol, 3);
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', starColAttr);
  const stars = new THREE.Points(starGeo, own(new THREE.PointsMaterial({
    size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
  })));
  stars.frustumCulled = false;
  skyGroup.add(stars);

  const cloudRing = new THREE.Group();
  const cloudMat = sprite(tex(cloudCanvas(), { nearest: true }), 0xffffff, 0.85, false);
  for (let i = 0; i < CLOUDS; i += 1) {
    const a = (i / CLOUDS) * Math.PI * 2 + rand(i + 40) * 0.5;
    const el = 0.12 + rand(i + 41) * 0.28;
    const c = new THREE.Sprite(cloudMat);
    c.position.set(Math.cos(a) * Math.cos(el) * 46, Math.sin(el) * 46, Math.sin(a) * Math.cos(el) * 46);
    c.scale.set(14 + rand(i + 42) * 10, 3.6 + rand(i + 43) * 2, 1);
    cloudRing.add(c);
  }
  skyGroup.add(cloudRing);

  const shootMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  const shoot = new THREE.Mesh(own(new THREE.PlaneGeometry(6, 0.12)), shootMat);
  shoot.position.set(0, 30, -42);
  shoot.rotation.z = 0.5;
  skyGroup.add(shoot);

  const water = (repeat: number, color: number, opacity: number): { mat: ThreeNs.MeshBasicMaterial; map: ThreeNs.CanvasTexture } => {
    const map = tex(waveCanvas(), { repeat: true, crisp: true });
    map.repeat.set(repeat, repeat);
    const mat = own(new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
    const mesh = new THREE.Mesh(own(new THREE.PlaneGeometry(60, 60)), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = repeat > 10 ? 0.004 : 0.006;
    parent.add(mesh);
    return { mat, map };
  };
  const wavesA = water(15, 0x7fa4ff, 0.5);
  const wavesB = water(9, 0x9ad0ff, 0.34);
  const glintMat = own(new THREE.MeshBasicMaterial({ map: tex(glintCanvas()), color: 0xdce6ff, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
  const glint = new THREE.Mesh(own(new THREE.PlaneGeometry(9, 40)), glintMat);
  glint.rotation.order = 'YXZ';
  glint.rotation.set(-Math.PI / 2, Math.atan2(-MOON_DIR.x, -MOON_DIR.z), 0);
  glint.position.set((MOON_DIR.x / dirLen) * 22, 0.008, (MOON_DIR.z / dirLen) * 22);
  parent.add(glint);

  const fog = scene.fog as ThreeNs.Fog | null;
  let err = 0;
  let flashAt = -10;
  return {
    frame(dt, t, ctx) {
      grid.visible = false;
      skyGroup.position.copy(camera.position);
      err += ((ctx.error ? 1 : 0) - err) * (1 - Math.exp(-dt * 3));
      floorMat.color.copy(floorOk).lerp(floorErr, err * 0.6);
      if (fog) fog.color.copy(fogCol).lerp(fogErr, err * 0.7);
      moonMat.color.setHex(0xffffff).lerp(floorErr, err * 0.8);
      haloMat.color.copy(haloOk).lerp(red, err * 0.8);

      const calm = ctx.calm;
      const step = calm ? 0 : Math.floor(t * 3) / 3;
      wavesA.map.offset.set(step * 0.05, step * 0.03);
      wavesB.map.offset.set(-step * 0.035, step * 0.045);
      wavesA.mat.opacity = 0.5 + err * 0.1 + (ctx.busy > 0 ? 0.06 : 0);
      glintMat.opacity = calm ? 0.42 : 0.4 + 0.12 * Math.sin(t * 1.7);
      glintMat.color.setHex(err > 0.5 ? 0xff9a9a : 0xdce6ff);

      for (let i = 0; i < STARS; i += 1) {
        const k = calm ? 0.85 : 0.55 + 0.45 * Math.sin(t * (1 + rand(i + 9) * 2.4) + i * 1.7);
        starCol[i * 3] = starBase[i * 3] * k;
        starCol[i * 3 + 1] = starBase[i * 3 + 1] * k;
        starCol[i * 3 + 2] = starBase[i * 3 + 2] * k;
      }
      starColAttr.needsUpdate = true;
      cloudRing.rotation.y = calm ? 0 : t * 0.006;

      const shootT = (t % 13) / 1.1;
      shootMat.opacity = calm || shootT > 1 ? 0 : Math.sin(shootT * Math.PI) * 0.9;
      shoot.position.set(-18 + shootT * 30, 36 - shootT * 12, -40);

      if (ctx.error && !calm && t - flashAt > 2.2 && rand(Math.floor(t / FLASH_PERIOD)) > 0.82) flashAt = t;
      const since = t - flashAt;
      flashMat.opacity = since < 0.5 ? 0.22 * Math.max(0, Math.sin(since * 40)) * (1 - since * 2) : 0;
    },
  };
}
