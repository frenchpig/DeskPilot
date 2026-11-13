/**
 * Piel de la torre de Pestana: cada sesión es una ventana de BeOS de pie sobre su baldosa de escritorio. Marco gris con
 * bisel, pestaña de título amarilla con su caja de zoom (que hace de piloto de estado), área de cliente con el registro
 * del agente que se desplaza, barra de desplazamiento, asa de redimensionado y una fila de LED de «hilo» estilo Pulse.
 * Trabajando: el texto corre, la barra de estado avanza y los hilos ondulan. Esperando: aparece una alerta con «?».
 * Fallo: pestaña roja, ventana ladeada que tiembla, texto con saltos y alerta de parada. Inactiva: pestaña pálida.
 */
import type * as ThreeNs from 'three';
import type { TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { bevelBox, bracketGeometry, tabGeometry } from './world-geo.ts';
import { BE } from './world-palette.ts';
import { LOG_PX_H, LOG_PX_PER_UNIT, TAB_ASPECT, alertTexture, gripTexture, logTexture, shadowTexture, stripeTexture, tabTexture } from './world-tex.ts';
import { SCREEN_COLOR, TAB_COLOR, approach, ledColor, rand, threadLevel, towerMode, type TowerMode } from './world-tone.ts';

const W = 0.9;
const D = 0.16;
const FOOT = 0.06;
const BORDER = 0.06;
const BOTTOM = 0.15;
const SCROLL_W = 0.07;
const TAB_W = 0.52;
const TAB_H = TAB_W / TAB_ASPECT;
const TAB_D = 0.09;
const LEDS = 6;
const ZF = D / 2;
const CLIENT_L = -W / 2 + BORDER;
const CLIENT_R = W / 2 - BORDER - SCROLL_W;
const CLIENT_W = CLIENT_R - CLIENT_L;
const CLIENT_X = (CLIENT_L + CLIENT_R) / 2;
const LED_STEPS_PER_SEC = 12;
const DIM = 0.55;
/** Reducción de la altura del torre → alto del marco (deja sitio a la pestaña). */
const BODY_TRIM = 0.14;
const MODES: readonly TowerMode[] = ['error', 'waiting', 'working', 'ended', 'active', 'idle'];

/** Material cuyo color base se atenúa cuando otra torre tiene el foco. */
interface Dimmable {
  mat: ThreeNs.MeshBasicMaterial | ThreeNs.MeshLambertMaterial;
  base: ThreeNs.Color;
}

/**
 * Viste la torre de una sesión como una ventana de BeOS.
 *
 * @param args grupo de la torre, piezas base, paleta y registro de recursos.
 * @returns piel con `update` por fotograma.
 */
export function createPestanaTowerSkin({ THREE, own, pal, group, segs, cap }: TowerSkinArgs): TowerSkin {
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const s of segs) s.visible = false;
  cap.visible = false;
  const outline = group.children.find((o): o is ThreeNs.LineSegments => (o as ThreeNs.LineSegments).isLineSegments === true);
  if (outline) outline.geometry = own(bracketGeometry(THREE, (ZF + 0.03) / 0.98, 0.18));

  const rig = new THREE.Group();
  group.add(rig);
  const unit = own(new THREE.BoxGeometry(1, 1, 1));
  const plane = own(new THREE.PlaneGeometry(1, 1));
  const tinted: Dimmable[] = [];
  const lit = (color: number, map?: ThreeNs.Texture): ThreeNs.MeshLambertMaterial => {
    const mat = own(new THREE.MeshLambertMaterial({ color, map: map ?? null }));
    tinted.push({ mat, base: new THREE.Color(color) });
    return mat;
  };
  const flat = (color: number, extra: ThreeNs.MeshBasicMaterialParameters = {}): ThreeNs.MeshBasicMaterial => {
    const mat = own(new THREE.MeshBasicMaterial({ color, ...extra }));
    tinted.push({ mat, base: new THREE.Color(color) });
    return mat;
  };
  const place = <T extends ThreeNs.Object3D>(o: T): T => {
    rig.add(o);
    return o;
  };

  const logTex = own(logTexture(THREE));
  const stripeTex = own(stripeTexture(THREE));
  const alertTex = own(alertTexture(THREE));
  alertTex.repeat.set(1, 0.5);
  const shellMat = lit(BE.face);
  const tabMat = lit(BE.yellow, own(tabTexture(THREE)));
  const tabSideMat = lit(BE.yellowLo);
  const screenMat = flat(0xffffff, { map: logTex });
  const stripeMat = flat(0xffffff, { map: stripeTex });

  const shell = place(new THREE.Mesh(own(bevelBox(THREE, W, 1, D, 0.022)), shellMat));
  const footMat = lit(0xa9a9a9);
  for (const sx of [-1, 1]) {
    const foot = place(new THREE.Mesh(unit, footMat));
    foot.scale.set(0.26, FOOT, 0.34);
    foot.position.set(sx * 0.27, FOOT / 2, 0);
  }
  const inset = place(new THREE.Mesh(plane, flat(BE.black)));
  const screen = place(new THREE.Mesh(plane, screenMat));
  const track = place(new THREE.Mesh(plane, flat(0xc2c2c2)));
  const thumb = place(new THREE.Mesh(plane, flat(0x8d8d8d)));
  const thumbHi = place(new THREE.Mesh(plane, flat(0xffffff)));
  const grip = place(new THREE.Mesh(plane, flat(0xffffff, { map: own(gripTexture(THREE)) })));
  const status = place(new THREE.Mesh(plane, stripeMat));
  const tab = place(new THREE.Mesh(own(tabGeometry(THREE)), [tabMat, tabSideMat]));
  const lampMat = own(new THREE.MeshBasicMaterial({ color: pal.cap.idle }));
  const lamp = place(new THREE.Mesh(unit, lampMat));
  const alert = place(new THREE.Mesh(plane, own(new THREE.MeshBasicMaterial({ map: alertTex, transparent: true, alphaTest: 0.05 }))));
  const shadowMat = own(new THREE.MeshBasicMaterial({ map: own(shadowTexture(THREE)), transparent: true, depthWrite: false }));
  const shadow = new THREE.Mesh(plane, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.2, 0.004, -0.06);
  shadow.scale.set(1.55, 0.8, 1);
  group.add(shadow);

  const ledGeo = own(new THREE.BoxGeometry(0.05, 0.045, 0.014));
  const ledMesh = own(new THREE.InstancedMesh(ledGeo, own(new THREE.MeshBasicMaterial({ color: 0xffffff })), LEDS));
  ledMesh.frustumCulled = false;
  place(ledMesh);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < LEDS; i += 1) ledMesh.setMatrixAt(i, m4.makeTranslation(-W / 2 + 0.11 + i * 0.07, FOOT + 0.075, ZF + 0.007));
  ledMesh.setColorAt(0, new THREE.Color(BE.ledOff));

  tab.scale.set(TAB_W, TAB_H, TAB_D);
  lamp.scale.set(0.034, 0.034, 0.012);
  alert.rotation.set(-0.12, -0.16, 0);
  status.scale.setScalar(0);

  const tabNow = new THREE.Color(TAB_COLOR.idle);
  const screenNow = new THREE.Color(SCREEN_COLOR.idle);
  const goal = new THREE.Color();
  const mix = new THREE.Color();
  const ledOn = new THREE.Color();
  const ledOff = new THREE.Color(BE.ledOff);
  const lampBase = new THREE.Color();
  let work = 0;
  let alertK = 0;
  let err = 0;
  let dimK = 1;
  let scroll = rand(group.position.x * 9.1 + group.position.z) * 4;
  let lastMode = '';
  let lastLedKey = -1;

  /** Coloca el marco y todo lo que depende de su alto. */
  const layout = (h: number): void => {
    const top = FOOT + h;
    const ch = h - BOTTOM - BORDER;
    const cy = FOOT + BOTTOM + ch / 2;
    shell.scale.y = h;
    shell.position.set(0, FOOT + h / 2, 0);
    inset.scale.set(CLIENT_W + 0.014, ch + 0.014, 1);
    inset.position.set(CLIENT_X, cy, ZF + 0.002);
    screen.scale.set(CLIENT_W, ch, 1);
    screen.position.set(CLIENT_X, cy, ZF + 0.004);
    track.scale.set(SCROLL_W - 0.008, ch + 0.014, 1);
    track.position.set(CLIENT_R + SCROLL_W / 2 + 0.003, cy, ZF + 0.003);
    thumb.scale.set(SCROLL_W - 0.024, Math.max(0.1, ch * 0.3), 1);
    thumbHi.scale.set(SCROLL_W - 0.03, 0.006, 1);
    grip.scale.set(0.08, 0.08, 1);
    grip.position.set(W / 2 - 0.05, FOOT + 0.06, ZF + 0.004);
    status.position.set(CLIENT_X, FOOT + BOTTOM + 0.04, ZF + 0.008);
    tab.position.set(-W / 2, top, ZF - TAB_D);
    lamp.position.set(-W / 2 + 0.154 * TAB_W, top + 0.425 * TAB_H, ZF + 0.004);
    alert.position.set(0.1, FOOT + h * 0.42, ZF + 0.16);
    logTex.repeat.set(1, (ch * LOG_PX_PER_UNIT) / LOG_PX_H);
  };

  /** Repinta la fila de LED de hilo cuando cambia el paso de reloj o el modo. */
  const paintLeds = (t: number, mode: TowerMode): void => {
    const step = calm ? 0 : Math.floor(t * LED_STEPS_PER_SEC);
    const key = step * 8 + MODES.indexOf(mode);
    if (key === lastLedKey) return;
    lastLedKey = key;
    const hot = mode === 'error' ? BE.ledErr : mode === 'waiting' ? BE.ledWarn : BE.ledOn;
    for (let i = 0; i < LEDS; i += 1) {
      const level = mode === 'error' ? (Math.floor(t * 3) % 2 === 0 ? 1 : 0.15) : threadLevel(i, LEDS, calm ? 0 : t, mode);
      ledOn.setHex(mode === 'working' ? ledColor(Math.round(level * (LEDS - 1)), LEDS, false) : hot);
      ledMesh.setColorAt(i, mix.copy(ledOff).lerp(ledOn, level));
    }
    if (ledMesh.instanceColor) ledMesh.instanceColor.needsUpdate = true;
  };

  return {
    update(p) {
      const mode = towerMode({
        working: p.working,
        waiting: p.waiting,
        broken: p.broken,
        ended: p.accent === pal.cap.ended,
        active: p.active,
      });
      const k = calm ? 1 : p.dt;
      work = approach(work, mode === 'working' ? 1 : 0, k, calm ? 99 : 5);
      alertK = approach(alertK, mode === 'waiting' || mode === 'error' ? 1 : 0, k, calm ? 99 : 7);
      err = approach(err, mode === 'error' ? 1 : 0, k, calm ? 99 : 6);
      dimK = approach(dimK, p.dim ? DIM : 1, k, calm ? 99 : 5);
      tabNow.lerp(goal.setHex(TAB_COLOR[mode]), 1 - Math.exp(-(calm ? 99 : p.dt * 9)));
      screenNow.lerp(goal.setHex(SCREEN_COLOR[mode]), 1 - Math.exp(-(calm ? 99 : p.dt * 9)));

      const h = Math.max(0.5, p.h - BODY_TRIM);
      layout(h);
      const ch = h - BOTTOM - BORDER;

      if (!calm) scroll += p.dt * (work * 0.42 + 0.012) * (1 - err);
      const rep = logTex.repeat.y;
      logTex.offset.y = 1 - rep + scroll;
      logTex.offset.x = calm ? 0 : err * (rand(Math.floor(p.t * 14)) - 0.5) * 0.12;
      const u = (scroll * 0.22) % 1;
      const tri = u < 0.5 ? u * 2 : 2 - u * 2;
      const thumbH = thumb.scale.y;
      thumb.position.set(CLIENT_R + SCROLL_W / 2 + 0.003, FOOT + BOTTOM + thumbH / 2 + tri * (ch - thumbH), ZF + 0.007);
      thumbHi.position.set(thumb.position.x, thumb.position.y + thumbH / 2 - 0.006, ZF + 0.0085);

      status.scale.set(CLIENT_W - 0.06, 0.05 * work, 1);
      if (!calm) stripeTex.offset.x -= p.dt * 0.9;
      stripeTex.repeat.set((CLIENT_W - 0.06) / 0.2, 1);

      for (const d of tinted) d.mat.color.copy(d.base).multiplyScalar(dimK);
      tabMat.color.copy(tabNow).multiplyScalar(dimK);
      tabSideMat.color.copy(tabNow).multiplyScalar(0.62 * dimK);
      screenMat.color.copy(screenNow).multiplyScalar(dimK);

      const blink = mode === 'waiting' ? (Math.floor(p.t * 4) % 2 === 0 ? 1 : 0.25) : mode === 'working' ? 0.7 + 0.3 * Math.sin(p.t * 9 + p.seed) : 1;
      lampBase.setHex(p.accent);
      lampMat.color.copy(lampBase).multiplyScalar(calm ? 1 : blink);

      if (mode !== lastMode) {
        lastMode = mode;
        alertTex.offset.y = mode === 'error' ? 0 : 0.5;
      }
      const pop = alertK * (1 + 0.14 * Math.sin(alertK * Math.PI));
      alert.visible = alertK > 0.02;
      alert.scale.set(0.46 * pop, 0.31 * pop, 1);
      const sway = calm ? 0 : Math.sin(p.t * 2.1 + p.seed) * 0.012;
      alert.position.y = FOOT + h * 0.42 + sway;
      alert.rotation.z = calm ? 0 : Math.sin(p.t * 1.6 + p.seed) * 0.03 * (1 - err) + err * 0.05;

      rig.rotation.z = err * 0.035 + (calm ? 0 : Math.sin(p.t * 47 + p.seed) * 0.012 * err);
      rig.position.x = calm ? 0 : (rand(Math.floor(p.t * 20) + p.seed) - 0.5) * 0.02 * err;
      shadowMat.opacity = 0.9 * dimK;
      paintLeds(p.t, mode);
    },
  };
}
