/**
 * Reproductor raíz de Llama: un Winamp de sobremesa con barra de título, pantalla LCD con espectro y reloj,
 * ecualizador de 10 bandas (las barras las anima `scene.ts`), botones de transporte, deslizadores, perillas,
 * altavoz y dos platos giratorios con brazo. `tickLlamaPlayer` anima lo demás desde `createLlamaFx`.
 */
import type * as ThreeNs from 'three';
import type { LlamaGeos } from './world-build.ts';
import { drawLcd, type LcdMode } from './world-lcd.ts';
import { AMBER, LCD_GREEN, WARN, canvas, llamaKit, motion, spinners, type LlamaKit } from './world-tex.ts';

type Three = typeof ThreeNs;

const EQ_BARS = 10;
const LCD_W = 352;
const LCD_H = 64;
const EQ_FLOOR = 0.45;
const BANDS = ['60', '170', '310', '600', '1K', '3K', '6K', '12K', '14K', '16K'];

/** Recursos únicos del reproductor (una sola instancia por proceso; son diminutos). */
interface PlayerRes {
  lcdG: CanvasRenderingContext2D;
  lcdTex: ThreeNs.CanvasTexture;
  mats: { lcd: ThreeNs.Material; dark: ThreeNs.Material; trim: ThreeNs.Material; grille: ThreeNs.Material; platter: ThreeNs.Material[]; title: ThreeNs.Material; grid: ThreeNs.Material; peak: ThreeNs.MeshBasicMaterial; led: ThreeNs.MeshBasicMaterial; btn: ThreeNs.Material };
}

/** Estado animable de la instancia actual del reproductor. */
interface PlayerAnim {
  bars: ThreeNs.Mesh[];
  peaks: ThreeNs.Mesh[];
  peakY: Float32Array;
  knobs: ThreeNs.Object3D[];
  sliders: ThreeNs.Object3D[];
  arm: ThreeNs.Object3D;
  play: ThreeNs.MeshBasicMaterial;
  accent: ThreeNs.MeshBasicMaterial;
  x: number;
  nextDraw: number;
  armAng: number;
}

let res: PlayerRes | null = null;
let anim: PlayerAnim | null = null;

/** Barra de título (degradado verde azulado con texto) y retícula del ecualizador como texturas. */
function decor(THREE: Three): { title: ThreeNs.CanvasTexture; grid: ThreeNs.CanvasTexture } {
  const t = canvas(256, 20);
  const grad = t.g.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, '#0d4a52');
  grad.addColorStop(1, '#1a8a7a');
  t.g.fillStyle = grad;
  t.g.fillRect(0, 0, 256, 20);
  t.g.fillStyle = '#c8f5e0';
  t.g.font = 'bold 13px monospace';
  t.g.textBaseline = 'middle';
  t.g.fillText('WINAMP  ♫  LLAMA WHIPS', 8, 11);
  for (let i = 0; i < 3; i += 1) t.g.fillRect(222 + i * 11, 6, 8, 8);
  const g = canvas(256, 128);
  g.g.strokeStyle = 'rgba(90,248,127,0.28)';
  for (let y = 8; y < 100; y += 22) {
    g.g.beginPath();
    g.g.moveTo(0, y);
    g.g.lineTo(256, y);
    g.g.stroke();
  }
  g.g.fillStyle = 'rgba(200,255,220,0.7)';
  g.g.font = '9px monospace';
  BANDS.forEach((b, i) => g.g.fillText(b, 8 + i * 24.5, 120));
  const out = { title: new THREE.CanvasTexture(t.c), grid: new THREE.CanvasTexture(g.c) };
  out.title.colorSpace = out.grid.colorSpace = THREE.SRGBColorSpace;
  return out;
}

/** Crea (una vez) los recursos del reproductor. */
function resources(THREE: Three, kit: LlamaKit): PlayerRes {
  if (res) return res;
  const l = canvas(LCD_W, LCD_H);
  const lcdTex = new THREE.CanvasTexture(l.c);
  lcdTex.colorSpace = THREE.SRGBColorSpace;
  const d = decor(THREE);
  const lambert = (color: number, map?: ThreeNs.Texture) => new THREE.MeshLambertMaterial({ color, map });
  const dark = lambert(0x0f1519);
  const glow = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
  res = {
    lcdG: l.g,
    lcdTex,
    mats: {
      lcd: new THREE.MeshBasicMaterial({ map: lcdTex }),
      dark,
      trim: lambert(0x7d8790, kit.metal),
      grille: lambert(0xffffff, kit.grille),
      platter: [dark, lambert(0xffffff, kit.disc), dark],
      title: new THREE.MeshBasicMaterial({ map: d.title }),
      grid: new THREE.MeshBasicMaterial({ map: d.grid, transparent: true, depthWrite: false }),
      peak: glow(AMBER, 0.95),
      led: new THREE.MeshBasicMaterial({ color: LCD_GREEN }),
      btn: lambert(0x39444b),
    },
  };
  return res;
}

/**
 * Monta el reproductor raíz en (x, z).
 *
 * @param geos geometrías compartidas (`chassis` caja unidad, `knob` cilindro unidad, `bar` para el EQ).
 * @param metalMat chasis; lcdMat se sustituye por la pantalla con lienzo; accentMat tiñe las barras EQ.
 * @returns barras EQ que `scene.ts` escala cada fotograma (`scale.y`, `position.y = 0.45 + nivel / 2`).
 */
export function buildLlamaPlayer(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: LlamaGeos,
  metalMat: ThreeNs.Material,
  _lcdMat: ThreeNs.Material,
  accentMat: ThreeNs.Material,
  x: number,
  z: number,
): ThreeNs.Mesh[] {
  const kit = llamaKit(THREE);
  const r = resources(THREE, kit);
  (metalMat as ThreeNs.MeshLambertMaterial).map = kit.metal;
  metalMat.needsUpdate = true;
  spinners.length = 0;
  const add = (geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material | ThreeNs.Material[], px: number, py: number, pz: number, sx: number, sy: number, sz: number): ThreeNs.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x + px, py, z + pz);
    m.scale.set(sx, sy, sz);
    parent.add(m);
    return m;
  };
  const front = 0.5;
  add(geos.chassis, metalMat, 0, 0.925, 0, 3.2, 1.65, 1);
  add(geos.chassis, r.mats.trim, 0, 1.78, -0.02, 3.1, 0.06, 0.94);
  add(geos.chassis, r.mats.dark, 0, 0.09, 0, 3.3, 0.1, 1.08);
  for (const sx of [-1, 1]) {
    add(geos.chassis, r.mats.trim, sx * 1.6, 0.925, front, 0.1, 1.65, 0.1).rotation.y = Math.PI / 4;
    add(kit.cyl, r.mats.dark, sx * 1.4, 0.03, 0.4, 0.2, 0.08, 0.2);
    add(kit.cyl, r.mats.dark, sx * 1.4, 0.03, -0.4, 0.2, 0.08, 0.2);
  }
  add(geos.chassis, r.mats.trim, 0, 1.75, front, 3.2, 0.1, 0.1).rotation.x = Math.PI / 4;
  add(geos.chassis, r.mats.title, 0, 1.69, front + 0.012, 3.0, 0.12, 0.02);

  add(geos.chassis, r.mats.dark, -0.45, 1.47, front + 0.012, 2.26, 0.46, 0.03);
  add(geos.chassis, r.mats.lcd, -0.45, 1.47, front + 0.03, 2.1, 0.36, 0.02);
  add(kit.circle, r.mats.dark, 1.12, 1.47, front + 0.02, 0.68, 0.68, 1);
  add(kit.circle, r.mats.grille, 1.12, 1.47, front + 0.025, 0.6, 0.6, 1);

  add(geos.chassis, r.mats.dark, -0.8, 0.81, front + 0.02, 1.5, 0.9, 0.04);
  add(kit.box, r.mats.grid, -0.8, 0.81, front + 0.045, 1.46, 0.86, 0.004);
  const bars: ThreeNs.Mesh[] = [];
  const peaks: ThreeNs.Mesh[] = [];
  for (let i = 0; i < EQ_BARS; i += 1) {
    const bar = add(geos.bar, accentMat, -1.43 + i * 0.14 + 0.0, EQ_FLOOR + 0.2, front + 0.07, 0.09, 0.25, 0.05);
    bar.name = `llama-eq-${i}`;
    bars.push(bar);
    peaks.push(add(kit.box, r.mats.peak, -1.43 + i * 0.14, EQ_FLOOR + 0.3, front + 0.07, 0.09, 0.03, 0.055));
  }

  const play = new THREE.MeshBasicMaterial({ color: LCD_GREEN });
  for (let i = 0; i < 6; i += 1) add(geos.chassis, i === 2 ? play : r.mats.btn, 0.18 + i * 0.25, 1.0, front + 0.03, 0.21, 0.13, 0.05);
  const sliders: ThreeNs.Object3D[] = [];
  [0.74, 0.56].forEach((y) => {
    add(geos.chassis, r.mats.dark, 0.77, y, front + 0.02, 1.25, 0.05, 0.02);
    sliders.push(add(geos.chassis, r.mats.trim, 0.4, y, front + 0.045, 0.1, 0.14, 0.05));
  });
  const knobs: ThreeNs.Object3D[] = [];
  [0.4, 1.15].forEach((kx) => {
    add(kit.cyl, r.mats.dark, kx, 0.3, front + 0.025, 0.42, 0.05, 0.42).rotation.x = Math.PI / 2;
    const holder = new THREE.Group();
    holder.position.set(x + kx, 0.3, z + front + 0.075);
    const cap = new THREE.Mesh(kit.cyl, r.mats.trim);
    cap.scale.set(0.3, 0.07, 0.3);
    cap.rotation.x = Math.PI / 2;
    const tick = new THREE.Mesh(kit.box, r.mats.led);
    tick.scale.set(0.03, 0.12, 0.02);
    tick.position.set(0, 0.07, 0.04);
    holder.add(cap, tick);
    parent.add(holder);
    knobs.push(holder);
  });
  for (let i = 0; i < 4; i += 1) add(kit.sphere, r.mats.led, 1.45 - i * 0.1, 1.2, front + 0.04, 0.05, 0.05, 0.05);

  for (const [px, speed] of [[-0.95, 1], [0.25, -0.8]] as const) {
    add(kit.cyl, r.mats.dark, px, 1.83, -0.05, 0.78, 0.04, 0.78);
    const disc = add(kit.cyl, r.mats.platter, px, 1.865, -0.05, 0.72, 0.03, 0.72);
    spinners.push({ obj: disc, speed });
    add(kit.cyl, r.mats.trim, px, 1.9, -0.05, 0.04, 0.08, 0.04);
  }
  const arm = new THREE.Group();
  arm.position.set(x + 0.7, 1.9, z - 0.3);
  const armBar = new THREE.Mesh(kit.box, r.mats.trim);
  armBar.scale.set(0.03, 0.025, 0.6);
  armBar.position.z = 0.3;
  const head = new THREE.Mesh(kit.box, r.mats.dark);
  head.scale.set(0.07, 0.04, 0.08);
  head.position.z = 0.62;
  arm.add(armBar, head);
  parent.add(arm);
  add(geos.chassis, r.mats.dark, 1.2, 1.81, 0.2, 0.06, 0.03, 0.55);
  sliders.push(add(geos.chassis, r.mats.trim, 1.2, 1.84, 0.2, 0.18, 0.05, 0.1));

  anim = {
    bars, peaks, peakY: new Float32Array(EQ_BARS), knobs, sliders, arm, x,
    play, accent: accentMat as ThreeNs.MeshBasicMaterial, nextDraw: 0, armAng: 0.1,
  };
  return bars;
}

/**
 * Anima lo que `scene.ts` no mueve: pantalla, picos, platos, brazo, perillas y deslizadores del reproductor, y los
 * vinilos de las bandejas.
 *
 * @param dt segundos desde el fotograma anterior.
 * @param t reloj de la escena.
 */
export function tickLlamaPlayer(dt: number, t: number): void {
  const a = anim;
  const calm = motion.calm;
  const live = motion.busy > 0 && !motion.error;
  const step = calm ? 0 : Math.min(dt, 0.1);
  for (const s of spinners) s.obj.rotation.y += step * s.speed * (motion.error ? 0.08 : live ? 3 : 0.7);
  if (!a || !res) return;
  const tone = motion.error ? WARN : LCD_GREEN;
  a.accent.color.setHex(tone);
  a.play.color.setHex(tone).multiplyScalar(live ? 1 : 0.45);
  res.mats.led.color.setHex(tone);
  res.mats.peak.color.setHex(motion.error ? WARN : AMBER);
  a.bars.forEach((bar, i) => {
    a.peakY[i] = Math.max(bar.scale.y, a.peakY[i] - step * 0.5);
    a.peaks[i].position.y = EQ_FLOOR + a.peakY[i] + 0.025;
  });
  a.knobs.forEach((k, i) => { k.rotation.z = calm ? 0.8 : 0.8 + Math.sin(t * (0.5 + i * 0.3)) * (live ? 2.2 : 0.4); });
  a.sliders.forEach((s, i) => { s.position.x = a.x + (calm ? 0.8 : 0.77 + Math.sin(t * (0.4 + i * 0.25) + i) * (live ? 0.5 : 0.15)); });
  a.armAng += ((live ? 0.9 : 0.1) - a.armAng) * Math.min(1, step * 2);
  a.arm.rotation.y = -a.armAng;
  if (calm ? a.nextDraw >= 0 : t >= a.nextDraw) {
    a.nextDraw = calm ? -1 : t + 0.066;
    const mode: LcdMode = motion.error ? 'error' : live ? 'play' : 'stop';
    drawLcd(res.lcdG, LCD_W, LCD_H, mode, calm ? 0 : t, 3, live ? 1 : 0.35);
    res.lcdTex.needsUpdate = true;
  }
}
