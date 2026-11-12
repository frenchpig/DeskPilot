/**
 * Piel de la torre-deck Llama: sobre el chasis de `layoutLlamaDeck` añade biseles y chaflanes, marco y LCD con
 * espectro en lienzo, botones de transporte, perillas, altavoces con malla, mini ecualizador, plato giratorio con
 * brazo, LEDs, antena, anillo de escaneo y halo. Todo se coloca por fotograma a partir de la altura del chasis y
 * sigue sus desplazamientos de fallo; no asigna objetos por fotograma.
 */
import type * as ThreeNs from 'three';
import type { TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { drawLcd, type LcdMode } from './world-lcd.ts';
import { AMBER, LCD_GREEN, WARN, llamaKit, motion, rand } from './world-tex.ts';

const EQ_BARS = 8;
const LCD_W = 128;
const LCD_H = 64;
const SCAN_PERIOD = 2.4;

/**
 * Viste una torre de Llama.
 *
 * @param a grupo de la torre, piezas, materiales y paleta.
 * @returns piel con `update` por fotograma.
 */
export function createDeckSkin(a: TowerSkinArgs): TowerSkin {
  const { THREE, own, group, segs, bodyMat } = a;
  const kit = llamaKit(THREE);
  const lambert = (color: number, map?: ThreeNs.Texture) => own(new THREE.MeshLambertMaterial({ color, map }));
  const basic = (color: number, additive = false) =>
    own(new THREE.MeshBasicMaterial({ color, transparent: additive, opacity: additive ? 0.5 : 1, depthWrite: !additive, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
  (bodyMat as ThreeNs.MeshLambertMaterial).map = kit.metal;
  bodyMat.needsUpdate = true;

  const trim = lambert(0xffffff, kit.metal);
  const dark = lambert(0x0f1519);
  const button = lambert(0x2c363c);
  const grille = lambert(0xffffff, kit.grille);
  const platter = [dark, lambert(0xffffff, kit.disc), dark];
  const play = basic(LCD_GREEN);
  const led = [basic(LCD_GREEN), basic(AMBER), basic(WARN)];
  const barMat = basic(LCD_GREEN, true);
  const peakMat = basic(AMBER, true);
  const haloMat = basic(LCD_GREEN, true);
  const scanMat = basic(LCD_GREEN, true);

  const lcdCanvas = document.createElement('canvas');
  lcdCanvas.width = LCD_W;
  lcdCanvas.height = LCD_H;
  const lcdG = lcdCanvas.getContext('2d') as CanvasRenderingContext2D;
  const lcdTex = own(new THREE.CanvasTexture(lcdCanvas));
  lcdTex.colorSpace = THREE.SRGBColorSpace;
  segs[2].material = own(new THREE.MeshBasicMaterial({ map: lcdTex }));

  // `scene.ts` añade tres barras fijas de EQ con el material de la tapa; este chasis trae su propio ecualizador.
  for (const child of group.children) {
    if (child !== a.cap && (child as ThreeNs.Mesh).material === a.capMat) child.visible = false;
  }

  const detail = new THREE.Group();
  group.add(detail);
  const mk = (geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material | ThreeNs.Material[], x: number, y: number, z: number, sx: number, sy: number, sz: number): ThreeNs.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    detail.add(m);
    return m;
  };
  const chamferL = mk(kit.box, trim, -0.575, 0, 0.35, 0.07, 1, 0.07);
  const chamferR = mk(kit.box, trim, 0.575, 0, 0.35, 0.07, 1, 0.07);
  chamferL.rotation.y = chamferR.rotation.y = Math.PI / 4;
  const chamferT = mk(kit.box, trim, 0, 0, 0.35, 1.16, 0.07, 0.07);
  chamferT.rotation.x = Math.PI / 4;
  const cover = mk(kit.box, trim, 0, 0, -0.02, 1.06, 0.04, 0.6);
  const bezel = mk(kit.box, dark, 0, 0, 0.352, 0.96, 0.2, 0.03);
  const glassMat = own(new THREE.MeshBasicMaterial({ color: 0x66ffaa, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending }));
  const lcdGlass = mk(kit.box, glassMat, 0, 0, 0.385, 0.88, 0.2, 0.012);

  const buttons = Array.from({ length: 5 }, (_, i) => mk(kit.box, i === 2 ? play : button, -0.42 + i * 0.1, 0, 0.365, 0.075, 0.05, 0.04));
  const knobs = [0.3, 0.47].map((x) => {
    const holder = new THREE.Group();
    holder.position.set(x, 0, 0.36);
    const body = new THREE.Mesh(kit.cyl, dark);
    body.scale.set(0.12, 0.05, 0.12);
    body.rotation.x = Math.PI / 2;
    const tick = new THREE.Mesh(kit.box, play);
    tick.scale.set(0.014, 0.05, 0.012);
    tick.position.set(0, 0.03, 0.03);
    holder.add(body, tick);
    detail.add(holder);
    return holder;
  });
  const speakerL = mk(kit.circle, grille, -0.36, 0, 0.352, 0.3, 0.3, 1);
  const speakerR = mk(kit.circle, grille, 0.36, 0, 0.352, 0.3, 0.3, 1);
  const eqPlate = mk(kit.box, dark, 0, 0, 0.352, 0.5, 0.3, 0.02);
  const bars = new THREE.InstancedMesh(kit.box, barMat, EQ_BARS);
  const peaks = new THREE.InstancedMesh(kit.box, peakMat, EQ_BARS);
  bars.frustumCulled = peaks.frustumCulled = false;
  detail.add(bars, peaks);
  const level = new Float32Array(EQ_BARS);
  const peak = new Float32Array(EQ_BARS);

  const baseRing = mk(kit.cyl, dark, -0.27, 0, -0.08, 0.46, 0.03, 0.46);
  const disc = mk(kit.cyl, platter, -0.27, 0, -0.08, 0.4, 0.025, 0.4);
  const spindle = mk(kit.cyl, trim, -0.27, 0, -0.08, 0.025, 0.06, 0.025);
  const arm = new THREE.Group();
  arm.position.set(0.02, 0, -0.26);
  const armBar = new THREE.Mesh(kit.box, trim);
  armBar.scale.set(0.022, 0.02, 0.34);
  armBar.position.set(0, 0, 0.17);
  const head = new THREE.Mesh(kit.box, dark);
  head.scale.set(0.05, 0.03, 0.06);
  head.position.set(0, 0, 0.35);
  const pivot = new THREE.Mesh(kit.cyl, dark);
  pivot.scale.set(0.07, 0.05, 0.07);
  arm.add(armBar, head, pivot);
  detail.add(arm);
  const leds = led.map((m, i) => mk(kit.sphere, m, 0.24 + i * 0.09, 0, 0.22, 0.05, 0.05, 0.05));
  const antenna = new THREE.Group();
  antenna.position.set(0.5, 0, -0.26);
  const mast = new THREE.Mesh(kit.cyl, trim);
  mast.scale.set(0.014, 0.5, 0.014);
  mast.position.y = 0.25;
  const tip = new THREE.Mesh(kit.sphere, haloMat);
  tip.scale.set(0.07, 0.07, 0.07);
  tip.position.y = 0.52;
  antenna.add(mast, tip);
  detail.add(antenna);
  const scan = mk(kit.ring, scanMat, 0, 0, 0, 1.3, 1, 0.86);
  const halo = new THREE.Mesh(kit.ring, haloMat);
  halo.scale.set(1.75, 1, 1.3);
  halo.position.y = 0.02;
  group.add(halo);

  const dummy = new THREE.Object3D();
  let spin = 0;
  let spinV = 0;
  let armAng = 0.1;
  let nextDraw = 0;
  let drawnCalm = false;
  let lastErr = false;

  return {
    update(p) {
      const s1 = segs[1];
      const s2 = segs[2];
      const bodyH = s1.scale.y;
      const top = bodyH / 2;
      const calm = motion.calm;
      const t = calm ? 0 : p.t;
      const dt = calm ? 0 : Math.min(p.dt, 0.1);
      const playing = p.working && !p.broken;
      const seed = p.seed;
      detail.position.copy(s1.position);
      detail.rotation.z = s1.rotation.z;

      const lcdH = s2.scale.y;
      const lcdY = s2.position.y - s1.position.y;
      bezel.position.set(s2.position.x - s1.position.x, lcdY, 0.352);
      bezel.scale.y = lcdH + 0.08;
      bezel.rotation.z = lcdGlass.rotation.z = s2.rotation.z - s1.rotation.z;
      lcdGlass.position.set(bezel.position.x, lcdY, 0.385);
      lcdGlass.scale.y = lcdH;
      const rowY = lcdY - lcdH / 2 - 0.12;
      const lowerTop = rowY - 0.08;
      const lowerBot = -top + 0.08;
      const lowerH = lowerTop - lowerBot;
      const lowerMid = (lowerTop + lowerBot) / 2;
      const rowOn = rowY > -top + 0.06;
      const lowerOn = lowerH > 0.22;

      chamferL.scale.y = chamferR.scale.y = bodyH;
      chamferT.position.y = top;
      cover.position.y = top + 0.02;
      buttons.forEach((b) => { b.position.y = rowY; b.visible = rowOn; });
      knobs.forEach((k, i) => {
        k.position.y = rowY;
        k.visible = rowOn;
        k.rotation.z = (playing ? t * (1.2 + i) : 0.6 + i * 1.7) + seed;
      });

      const pulse = playing ? 1 + 0.05 * Math.abs(Math.sin(t * 9 + seed)) : 1;
      const spR = Math.min(0.17, lowerH * 0.45) * 2;
      speakerL.visible = speakerR.visible = eqPlate.visible = bars.visible = peaks.visible = lowerOn;
      speakerL.position.y = speakerR.position.y = lowerMid;
      speakerL.scale.set(spR * pulse, spR * pulse, 1);
      speakerR.scale.copy(speakerL.scale);
      const eqH = Math.min(0.42, lowerH * 0.8);
      eqPlate.position.y = lowerMid;
      eqPlate.scale.y = eqH + 0.04;
      if (lowerOn) {
        for (let i = 0; i < EQ_BARS; i += 1) {
          const goal = p.broken ? 0.02 : playing ? 0.12 + 0.88 * Math.abs(Math.sin(t * (4 + i * 0.7) + seed + i * 1.3)) * (0.75 + 0.25 * Math.sin(t * 2 + seed))
            : p.waiting ? 0.1 + 0.06 * Math.sin(t * 3 + i) : 0.07 + 0.05 * Math.abs(Math.sin(t * 1.4 + i + seed));
          level[i] += (goal - level[i]) * Math.min(1, dt * 14);
          peak[i] = Math.max(level[i], peak[i] - dt * 0.55);
          const x = (i - (EQ_BARS - 1) / 2) * 0.052;
          const h = Math.max(0.01, level[i] * eqH);
          dummy.position.set(x, lowerMid - eqH / 2 + h / 2, 0.37);
          dummy.scale.set(0.034, h, 0.02);
          dummy.updateMatrix();
          bars.setMatrixAt(i, dummy.matrix);
          dummy.position.y = lowerMid - eqH / 2 + peak[i] * eqH + 0.012;
          dummy.scale.set(0.034, 0.012, 0.022);
          dummy.updateMatrix();
          peaks.setMatrixAt(i, dummy.matrix);
        }
        bars.instanceMatrix.needsUpdate = peaks.instanceMatrix.needsUpdate = true;
      }

      spinV += ((playing ? 6 : 0) - spinV) * Math.min(1, dt * 2.5);
      spin += spinV * dt;
      const py = top + 0.06;
      baseRing.position.y = py - 0.02;
      disc.position.y = py;
      disc.rotation.y = spin;
      spindle.position.y = py + 0.04;
      armAng += ((playing ? 0.95 : 0.15) - armAng) * Math.min(1, dt * 2);
      arm.position.y = py + 0.04;
      arm.rotation.y = armAng;
      leds.forEach((l) => { l.position.y = top + 0.05; });
      antenna.position.y = top;
      antenna.rotation.z = p.broken ? -0.5 + 0.06 * Math.sin(t * 13) : 0;
      tip.scale.setScalar(0.06 + (playing ? 0.03 * Math.sin(t * 8 + seed) : 0.01));

      const lit = p.dim ? 0.35 : 1;
      const ink = p.broken ? WARN : p.waiting ? AMBER : LCD_GREEN;
      play.color.setHex(p.accent).multiplyScalar(p.waiting && Math.sin(t * 6) < 0 ? 0.25 : lit);
      led[0].color.setHex(LCD_GREEN).multiplyScalar(lit);
      led[1].color.setHex(p.accent).multiplyScalar((playing ? 0.55 + 0.45 * Math.sin(t * 10 + seed) : p.waiting ? 0.5 + 0.5 * Math.sin(t * 5) : 0.35) * lit);
      led[2].color.setHex(WARN).multiplyScalar(p.broken && Math.sin(t * 12) > 0 ? 1 : 0.12);
      if (p.broken !== lastErr) {
        lastErr = p.broken;
        barMat.color.setHex(p.broken ? WARN : LCD_GREEN);
        peakMat.color.setHex(p.broken ? WARN : AMBER);
      }
      haloMat.color.setHex(p.accent);
      haloMat.opacity = p.dim ? 0.1 : 0.2 + 0.2 * (playing ? Math.abs(Math.sin(t * 3 + seed)) : 0.3);
      scanMat.color.setHex(ink);
      const ph = ((t + rand(seed) * SCAN_PERIOD) % SCAN_PERIOD) / SCAN_PERIOD;
      scan.visible = playing && !p.dim;
      scan.position.y = -top + ph * (bodyH + 0.1);
      scanMat.opacity = 0.65 * (1 - ph);

      if (calm ? !drawnCalm : t >= nextDraw) {
        drawnCalm = calm;
        nextDraw = t + (p.dim ? 0.35 : playing ? 0.07 : 0.14);
        const mode: LcdMode = p.broken ? 'error' : p.waiting ? 'pause' : playing ? 'play' : 'stop';
        drawLcd(lcdG, LCD_W, LCD_H, mode, t, seed, playing ? 0.95 : 0.3);
        lcdTex.needsUpdate = true;
      }
      trim.color.copy((bodyMat as ThreeNs.MeshLambertMaterial).color).multiplyScalar(1.45);
    },
  };
}
