/**
 * Raíz de Pestana: la BeBox, el equipo emblemático de BeOS. Carcasa gris con bisel sobre una peana, frontal con dos
 * columnas de 10 LED (la carga de cada CPU), bahías de disquete y CD, rejilla y etiqueta amarilla «Be». Sobre ella flota
 * el rótulo de pestaña con el logotipo y a su alrededor se propagan anillos de pulso (el latido de los hilos). Con
 * trabajo los LED ondulan y el disquete entra y sale; en fallo todo se pone rojo y parpadea.
 */
import type * as ThreeNs from 'three';
import type { RootArgs, SkinAnimator } from '../unix/world-fx.ts';
import { bevelBox, tabGeometry } from './world-geo.ts';
import { BE } from './world-palette.ts';
import { boxFrontTexture, signTexture } from './world-tex.ts';
import { ledColor, litCells, rand, threadLevel } from './world-tone.ts';

const CASE_W = 0.98;
const CASE_H = 0.56;
const CASE_D = 0.6;
const PLINTH_H = 0.05;
const FRONT_Z = CASE_D / 2;
const PANEL_W = 0.92;
const PANEL_H = 0.46;
const CASE_Y = PLINTH_H + CASE_H / 2;
const LED_ROWS = 10;
const LED_COLS = [23, 47] as const;
const SIGN_W = 0.62;
const SIGN_H = SIGN_W / (256 / 90);
const RINGS = 3;
const RING_SPAN = 4.2;
const LED_STEP_HZ = 10;
const YAW = 0.2;

/** Convierte una coordenada de píxel del frontal (256 × 128) a posición local sobre la cara frontal de la carcasa. */
function panelPoint(px: number, py: number): [number, number] {
  return [(px / 256 - 0.5) * PANEL_W, (0.5 - py / 128) * PANEL_H + CASE_Y];
}

/**
 * Levanta la BeBox en el centro del árbol.
 *
 * @param args three, paleta, grupo del árbol y centro [x, z].
 * @returns animador por fotograma (LED, disquete, rótulo y anillos).
 */
export function createPestanaRoot({ THREE, own, group, x, z }: RootArgs): SkinAnimator {
  const rig = new THREE.Group();
  rig.position.set(x, 0, z);
  group.add(rig);
  const inner = new THREE.Group();
  inner.rotation.y = YAW;
  rig.add(inner);
  const unit = own(new THREE.BoxGeometry(1, 1, 1));
  const plane = own(new THREE.PlaneGeometry(1, 1));
  const lambert = (color: number, map?: ThreeNs.Texture): ThreeNs.MeshLambertMaterial => own(new THREE.MeshLambertMaterial({ color, map: map ?? null }));

  const plinth = new THREE.Mesh(own(bevelBox(THREE, 1.12, PLINTH_H, 0.86, 0.015)), lambert(0xb5b5b5));
  plinth.position.y = PLINTH_H / 2;
  const caseMesh = new THREE.Mesh(own(bevelBox(THREE, CASE_W, CASE_H, CASE_D, 0.03)), lambert(BE.face));
  caseMesh.position.y = CASE_Y;
  const front = new THREE.Mesh(plane, own(new THREE.MeshBasicMaterial({ map: own(boxFrontTexture(THREE)) })));
  front.scale.set(PANEL_W, PANEL_H, 1);
  front.position.set(0, CASE_Y, FRONT_Z + 0.003);
  inner.add(plinth, caseMesh, front);

  const stripe = new THREE.Mesh(unit, own(new THREE.MeshBasicMaterial({ color: BE.yellow })));
  stripe.scale.set(CASE_W - 0.04, 0.014, 0.014);
  stripe.position.set(0, PLINTH_H + CASE_H + 0.001, FRONT_Z - 0.03);
  const slats = own(new THREE.InstancedMesh(unit, lambert(BE.shade), 7));
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  for (let i = 0; i < 7; i += 1) slats.setMatrixAt(i, m4.compose(pos.set(0.1, PLINTH_H + CASE_H + 0.003, -0.22 + i * 0.045), quat, scl.set(0.58, 0.006, 0.02)));
  inner.add(stripe, slats);

  const ledGeo = own(new THREE.PlaneGeometry(0.05, 0.0215));
  const leds = own(new THREE.InstancedMesh(ledGeo, own(new THREE.MeshBasicMaterial({ color: 0xffffff })), LED_ROWS * LED_COLS.length));
  leds.frustumCulled = false;
  const ledColorOff = new THREE.Color(BE.ledOff);
  const col = new THREE.Color();
  LED_COLS.forEach((px, c) => {
    for (let r = 0; r < LED_ROWS; r += 1) {
      const [lx, ly] = panelPoint(px, 13 + (LED_ROWS - 1 - r + 0.5) * 9.6);
      leds.setMatrixAt(c * LED_ROWS + r, m4.makeTranslation(lx, ly, FRONT_Z + 0.006));
      leds.setColorAt(c * LED_ROWS + r, ledColorOff);
    }
  });
  inner.add(leds);

  const diskMat = lambert(0x2d4a86);
  const disk = new THREE.Mesh(unit, diskMat);
  disk.scale.set(0.15, 0.012, 0.12);
  const [slotX, slotY] = panelPoint(112, 33);
  inner.add(disk);

  const signTex = own(signTexture(THREE));
  const signMat = lambert(BE.yellow, signTex);
  const sign = new THREE.Mesh(own(tabGeometry(THREE)), [signMat, lambert(BE.yellowLo)]);
  sign.scale.set(SIGN_W, SIGN_H, 0.05);
  const signHolder = new THREE.Group();
  signHolder.rotation.y = 0.18;
  sign.position.set(-SIGN_W / 2, 0, -0.025);
  signHolder.add(sign);
  inner.add(signHolder);
  const glow = new THREE.Mesh(plane, own(new THREE.MeshBasicMaterial({ color: BE.yellow, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending })));
  glow.rotation.x = -Math.PI / 2;
  glow.scale.set(0.7, 0.4, 1);
  glow.position.set(0, PLINTH_H + CASE_H + 0.006, -0.02);
  inner.add(glow);

  const ringGeo = own(new THREE.RingGeometry(0.58, 0.64, 56));
  const ringMats = Array.from({ length: RINGS }, () => own(new THREE.MeshBasicMaterial({ color: BE.yellow, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })));
  const rings = ringMats.map((mat) => {
    const ring = new THREE.Mesh(ringGeo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.012;
    rig.add(ring);
    return ring;
  });

  let lastKey = -1;
  let lastError = false;
  let clock = 0;
  let lastT = -1;

  /** Pinta las dos columnas de LED según el nivel de cada CPU. */
  const paintLeds = (t: number, mode: 'error' | 'working' | 'idle', calm: boolean): void => {
    for (let c = 0; c < LED_COLS.length; c += 1) {
      const raw = mode === 'error' ? (Math.floor(t * 3) % 2 === 0 ? 1 : 0.1) : threadLevel(c * 5 + 1, 10, calm ? 0 : t + c * 0.7, mode);
      const lit = litCells(raw, LED_ROWS);
      for (let r = 0; r < LED_ROWS; r += 1) {
        col.setHex(r < lit ? ledColor(r, LED_ROWS, mode === 'error') : BE.ledOff);
        leds.setColorAt(c * LED_ROWS + r, r < lit ? col : ledColorOff);
      }
    }
    if (leds.instanceColor) leds.instanceColor.needsUpdate = true;
  };

  return {
    frame(t, ctx) {
      const dt = lastT < 0 ? 0 : Math.min(0.25, Math.max(0, t - lastT));
      lastT = t;
      const mode = ctx.error ? 'error' : ctx.busy > 0 ? 'working' : 'idle';
      const step = ctx.calm ? 0 : Math.floor(t * LED_STEP_HZ);
      const key = step * 4 + (mode === 'error' ? 0 : mode === 'working' ? 1 : 2);
      if (key !== lastKey) {
        lastKey = key;
        paintLeds(t, mode, ctx.calm);
      }
      if (ctx.error !== lastError) {
        lastError = ctx.error;
        signMat.color.setHex(ctx.error ? BE.red : BE.yellow);
        for (const m of ringMats) m.color.setHex(ctx.error ? BE.redHi : BE.yellow);
      }
      if (!ctx.calm && !ctx.error) clock += dt * (0.22 + Math.min(ctx.busy, 4) * 0.12);
      const bob = ctx.calm ? 0 : Math.sin(t * 1.3) * 0.025;
      signHolder.position.set(0.02, PLINTH_H + CASE_H + 0.2 + bob, -0.12);
      signHolder.rotation.y = ctx.calm ? 0.18 : 0.18 + Math.sin(t * 0.6) * 0.06;
      const reach = mode === 'working' ? 1 : 0;
      const slide = ctx.calm ? 0 : reach * (0.5 + 0.5 * Math.sin(t * 2.4));
      disk.position.set(slotX, slotY + 0.004, FRONT_Z + 0.014 + slide * 0.07);
      diskMat.color.setHex(ctx.error ? BE.red : 0x2d4a86);
      rings.forEach((ring, i) => {
        if (ctx.error || ctx.calm) {
          const blink = ctx.error && Math.floor(t * 3) % 2 === 0 ? 0.28 : 0.1;
          ring.scale.setScalar(1 + i * 0.9);
          ringMats[i].opacity = ctx.calm && !ctx.error ? 0.12 : blink;
          return;
        }
        const u = (clock + i / RINGS) % 1;
        ring.scale.setScalar(1 + u * RING_SPAN);
        ringMats[i].opacity = (1 - u) * (1 - u) * (mode === 'working' ? 0.5 : 0.26) * (0.8 + 0.2 * rand(i));
      });
    },
  };
}
