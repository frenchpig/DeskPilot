/**
 * Piel animada de la torre Golpe: una sesión es un cartel de función hecho de paneles recortados (negro, rojo y papel)
 * sobre un zócalo, con titulares de nota de rescate, marquesina de bombillas y una tarjeta de aviso flotando encima.
 * Trabajando, el titular cambia de fila a golpes, las bombillas corren y cruzan tajos de luz; esperando, parpadea en
 * amarillo; en fallo, los paneles se descolocan, tiembla y alterna rojo y blanco. Sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import type { TowerPulse } from '../unix/world-fsn.ts';
import type { TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { boxAt, mergeColored, slantPlane, slantPrism } from './world-geo.ts';
import { chaseLevel, rand, towerMode, type TowerMode } from './world-logic.ts';
import { HEADLINE_VARIANTS, cardTexture, glowTexture, headlineTexture } from './world-tex.ts';

/** Bombillas por riel de la marquesina. */
const BULBS = 8;
/** Alto de las filas del cartel en unidades de mundo (ocho filas por repetición). */
const HEADLINE_SPAN = 1.6;
/** Base de los paneles sobre el origen de la torre. */
const BASE_Y = 0.1;

/**
 * Viste la torre de una sesión como cartel de función animado.
 *
 * @param args grupo de la torre, piezas base (se ocultan), materiales y paleta.
 * @returns piel actualizable por fotograma.
 */
export function createGolpeTowerSkin(args: TowerSkinArgs): TowerSkin | null {
  const { THREE, own, pal, group, segs, cap } = args;
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const s of segs) s.visible = false;
  cap.visible = false;
  const seed = group.position.x * 1.7 + group.position.z;
  const variant = Math.floor(rand(seed * 3.1) * HEADLINE_VARIANTS);

  const headline = own(headlineTexture(THREE, variant));
  const baseRow = Math.floor(rand(seed * 5.3) * 8) / 8;
  const lambert = (color: number): ThreeNs.MeshLambertMaterial => own(new THREE.MeshLambertMaterial({ color }));
  const backMat = lambert(0x231e1e);
  const whiteMat = lambert(0xf9f8f5);
  const plinthMat = own(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const redMat = own(new THREE.MeshBasicMaterial({ color: pal.wire }));
  const faceMat = own(new THREE.MeshBasicMaterial({ map: headline }));
  const cardMat = own(new THREE.MeshBasicMaterial({ map: own(cardTexture(THREE)) }));
  const bulbMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const additive = (color: number, opacity: number, map?: ThreeNs.Texture): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, ...(map ? { map } : {}),
  }));
  const glowMat = additive(pal.wire, 0.3, own(glowTexture(THREE)));
  const slashMat = additive(0xffffff, 0.5);

  const plinth = new THREE.Mesh(own(mergeColored(THREE, [
    { geo: boxAt(THREE, 1.14, 0.06, 0.9, 0, 0.03, 0), color: 0x141110 },
    { geo: boxAt(THREE, 1.0, 0.05, 0.74, 0, 0.085, 0), color: 0x231e1e },
    { geo: boxAt(THREE, 0.74, 0.022, 0.03, 0, 0.04, 0.455), color: 0xdd0011 },
    { geo: boxAt(THREE, 0.07, 0.07, 0.07, -0.5, 0.1, 0.36), color: 0xf9f8f5 },
    { geo: boxAt(THREE, 0.07, 0.07, 0.07, 0.5, 0.1, 0.36), color: 0xf9f8f5 },
  ])), plinthMat);

  const back = new THREE.Mesh(own(slantPrism(THREE, -0.16)), backMat);
  const redPanel = new THREE.Mesh(own(slantPrism(THREE, 0.14)), redMat);
  const white = new THREE.Mesh(own(slantPrism(THREE, -0.1)), whiteMat);
  const face = new THREE.Mesh(own(slantPlane(THREE, -0.1)), faceMat);
  const backRig = new THREE.Group();
  const redRig = new THREE.Group();
  const frontRig = new THREE.Group();
  backRig.add(back);
  redRig.add(redPanel);
  frontRig.add(white, face);
  backRig.position.set(-0.02, BASE_Y, -0.2);
  backRig.rotation.y = 0.12;
  redRig.position.set(0.07, BASE_Y, -0.05);
  redRig.rotation.y = -0.1;
  frontRig.position.set(0, BASE_Y, 0.13);
  frontRig.rotation.y = 0.03;
  back.scale.set(0.92, 1, 0.12);
  redPanel.scale.set(0.86, 1, 0.1);
  white.scale.set(0.8, 1, 0.07);
  face.position.set(0, 0.06, 0.0385);

  const bulbs = new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.05, 0.05, 0.04)), bulbMat, BULBS * 2);
  bulbs.frustumCulled = false;
  bulbs.position.z = 0.045;
  frontRig.add(bulbs);
  const slashGeo = own(new THREE.PlaneGeometry(1, 1));
  const slashes = [0, 1].map(() => {
    const m = new THREE.Mesh(slashGeo, slashMat);
    m.scale.set(0.95, 0.05, 1);
    m.rotation.z = -0.55;
    m.position.z = 0.048;
    m.visible = false;
    frontRig.add(m);
    return m;
  });

  const card = new THREE.Mesh(own(new THREE.BoxGeometry(0.36, 0.23, 0.012)), cardMat);
  const glow = new THREE.Mesh(own(new THREE.PlaneGeometry(1, 1)), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.012;
  glow.scale.setScalar(2);
  group.add(glow, plinth, backRig, redRig, frontRig, card);

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  const col = new THREE.Color();
  const tint = new THREE.Color();
  const red = new THREE.Color(pal.wire);
  const hot = new THREE.Color(pal.cap.busy);
  const yellow = new THREE.Color(pal.cap.waiting);
  const paper = new THREE.Color(pal.path);
  const alarm = new THREE.Color(pal.moodAccent.error);
  let broken = 0;

  /** Color de la marquesina para la bombilla `i` (índice de anillo `ring`) según el modo; escribe en `col`. */
  const bulbColor = (mode: TowerMode, i: number, ring: number, t: number): ThreeNs.Color => {
    if (mode === 'working') {
      const lv = chaseLevel(ring, BULBS * 2, t, 11, 5);
      return col.copy(red).lerp(paper, lv).multiplyScalar(0.18 + 0.82 * lv);
    }
    if (mode === 'waiting') return col.copy(yellow).multiplyScalar((i + Math.floor(t * 2.2)) % 2 ? 1 : 0.1);
    if (mode === 'error') return col.copy(rand(i * 3.1 + Math.floor(t * 14) + seed) > 0.5 ? alarm : red).multiplyScalar(rand(i * 1.3 + Math.floor(t * 14)) > 0.3 ? 1 : 0.15);
    return col.copy(paper).multiplyScalar(0.2 + 0.08 * Math.sin(t * 1.3 + i));
  };

  /** Escribe la posición de las bombillas sobre el borde recortado del panel blanco. */
  const placeBulbs = (hw: number): void => {
    for (let i = 0; i < BULBS * 2; i += 1) {
      const right = i >= BULBS;
      const x = right ? 0.385 : -0.385;
      const k = ((i % BULBS) + 0.5) / BULBS;
      bulbs.setMatrixAt(i, m4.compose(pos.set(x, k * hw * (1 - 0.1 * (x / 0.8)) + 0.012, 0), quat.identity(), scl));
    }
    bulbs.instanceMatrix.needsUpdate = true;
  };

  let lastH = -1;
  return {
    update(p: TowerPulse): void {
      const mode = towerMode(p);
      const t = calm ? 0 : p.t;
      const dimK = p.dim ? 0.4 : 1;
      broken += ((mode === 'error' ? 1 : 0) - broken) * (1 - Math.exp(-p.dt * 6));
      const h = p.h;
      const shake = mode === 'error' && !calm ? (rand(Math.floor(p.t * 22) + seed * 7) - 0.5) * 0.035 : 0;

      back.scale.y = h;
      redPanel.scale.y = h * 0.8;
      white.scale.y = h * 0.86;
      face.scale.set(0.7, h * 0.74, 1);
      backRig.position.x = -0.02 - shake * 0.5;
      redRig.position.x = 0.07 + 0.05 * broken + shake;
      redRig.rotation.z = 0.1 * broken;
      frontRig.position.x = -0.07 * broken + shake;
      frontRig.rotation.z = -0.15 * broken;
      if (h !== lastH) {
        placeBulbs(h * 0.86);
        lastH = h;
      }

      headline.repeat.set(1, (h * 0.74) / HEADLINE_SPAN);
      const step = mode === 'working' && !calm ? Math.floor(t * 7 + seed * 3) : 0;
      const glitch = mode === 'error' && !calm ? Math.floor(p.t * 12) : 0;
      headline.offset.set(glitch ? (rand(glitch + seed) - 0.5) * 0.06 : 0, (baseRow + step / 8 + glitch * 0.125) % 1);
      faceMat.color.setScalar((mode === 'idle' ? 0.82 : 1) * dimK);
      if (mode === 'error') faceMat.color.lerp(tint.setHex(0xff8a85), 0.55);

      const pulse = 0.5 + 0.5 * Math.sin(t * 8 + seed);
      if (mode === 'working') col.copy(red).lerp(hot, pulse);
      else if (mode === 'waiting') col.copy(Math.floor(t * 2.2) % 2 || calm ? yellow : red).multiplyScalar(0.9);
      else if (mode === 'error') col.copy(Math.floor(t * 9) % 2 && !calm ? paper : alarm);
      else col.copy(red).multiplyScalar(p.active ? 0.95 : 0.7);
      redMat.color.copy(col).multiplyScalar(dimK);
      backMat.color.setHex(mode === 'error' ? 0x3a0a0e : 0x231e1e).multiplyScalar(dimK);
      whiteMat.color.setHex(0xf9f8f5).multiplyScalar(dimK);
      plinthMat.color.setScalar(dimK);

      for (let i = 0; i < BULBS * 2; i += 1) {
        const ring = i < BULBS ? i : BULBS * 3 - 1 - i;
        bulbs.setColorAt(i, bulbColor(mode, i, ring, t).multiplyScalar(dimK));
      }
      if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;

      const spin = mode === 'working' ? 3 : mode === 'waiting' ? 1.4 : mode === 'error' ? 0 : 0.6;
      card.rotation.y = (calm ? 0.6 : p.t * spin) + seed;
      card.rotation.z = 0.7 * broken + (mode === 'waiting' && !calm ? Math.sin(p.t * 5) * 0.12 : 0);
      card.position.set(0.02, BASE_Y + h * 1.07 + 0.3 - 0.28 * broken + (calm ? 0 : Math.sin(p.t * 1.7 + seed) * 0.03), -0.04);
      cardMat.color.setScalar(dimK);
      if (mode === 'error') cardMat.color.lerp(tint.setHex(0xff5560), 0.6);

      const lit = mode === 'working' ? 0.5 + 0.2 * pulse : mode === 'waiting' ? (Math.floor(t * 2.2) % 2 ? 0.45 : 0.08) : mode === 'error' ? (rand(Math.floor(p.t * 10) + seed) > 0.4 ? 0.7 : 0.2) : 0.2;
      glowMat.color.copy(mode === 'waiting' ? yellow : mode === 'working' ? hot : mode === 'error' ? alarm : red);
      glowMat.opacity = lit * dimK * (p.active ? 1.25 : 1);

      const slashing = mode === 'working' && !calm;
      slashes.forEach((s, k) => {
        s.visible = slashing;
        s.position.y = ((p.t * 0.9 + k * 0.5 + seed * 0.1) % 1) * h * 0.86;
      });
    },
  };
}
