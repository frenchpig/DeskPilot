/**
 * Piel de la torre-panel del Mundo TUI: cada sesión es una ventana de terminal. Marco de caja (borde doble y
 * esquinas), barra de título en vídeo inverso, contenido que se desplaza fila a fila (órdenes, registros, código,
 * barras de progreso), fila seleccionada, línea de órdenes que «teclea», cursor de bloque, scrollbar, barra de
 * estado con giro y una baliza con bits que suben mientras trabaja. Todo cuantizado a la celda: movimiento a saltos.
 */
import type * as ThreeNs from 'three';
import type { TowerPulse, TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { blinkOn, tuiLive } from './world-live.ts';
import {
  CELL_RATIO, COLS, ROWS, STATUS_ROWS, contentTexture, glyphTexture, promptTexture, rand, statusTexture, titleTexture,
} from './world-tex.ts';

const FRAME_SEGS = 24;
const BITS = 8;
const BIT_STEP = 0.11;
const BIT_RISE = 1.1;

/** Escribe un segmento 2D (z fijo) en la posición `n` del buffer de líneas. */
function putSeg(a: Float32Array, n: number, x0: number, y0: number, x1: number, y1: number, z: number): number {
  const o = n * 6;
  a[o] = x0; a[o + 1] = y0; a[o + 2] = z; a[o + 3] = x1; a[o + 4] = y1; a[o + 5] = z;
  return n + 1;
}

/**
 * Marco de caja centrado: borde exterior, línea interior (doble trazo) y esquinas reforzadas.
 *
 * @param a buffer de posiciones.
 * @param w ancho del cuerpo.
 * @param h alto del cuerpo.
 * @param z plano del marco.
 * @returns segmentos escritos.
 */
function writeFrame(a: Float32Array, w: number, h: number, z: number): number {
  let n = 0;
  for (const inset of [0.012, 0.045]) {
    const x = w / 2 - inset;
    const y = h / 2 - inset;
    n = putSeg(a, n, -x, y, x, y, z);
    n = putSeg(a, n, -x, -y, x, -y, z);
    n = putSeg(a, n, -x, -y, -x, y, z);
    n = putSeg(a, n, x, -y, x, y, z);
  }
  const x = w / 2 - 0.012;
  const y = h / 2 - 0.012;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (let k = 1; k <= 2; k += 1) {
        const e = k * 0.012;
        n = putSeg(a, n, sx * (x - e), sy * (y - e), sx * (x - e - 0.1), sy * (y - e), z);
        n = putSeg(a, n, sx * (x - e), sy * (y - e), sx * (x - e), sy * (y - e - 0.1), z);
      }
    }
  }
  return n;
}

/**
 * Viste la torre de una sesión como una ventana de terminal viva.
 *
 * @param args grupo de la torre, piezas, materiales y paleta.
 * @returns piel que se actualiza cada fotograma.
 */
export function createTuiTowerSkin(args: TowerSkinArgs): TowerSkin {
  const { THREE, own, group, segs, cap, capMat } = args;
  const seed = group.position.x * 1.7 + group.position.z;
  const unit = segs[0].geometry;
  for (const c of group.children) {
    if ((c as ThreeNs.Mesh).isMesh && !segs.includes(c as ThreeNs.Mesh) && c !== cap) c.visible = false;
  }
  const basic = (p: ThreeNs.MeshBasicMaterialParameters): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial(p));
  const glowOf = (opacity: number): ThreeNs.MeshBasicMaterial => basic({
    color: 0xffffff, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending,
  });

  const contentMat = basic({ map: own(contentTexture(THREE, seed)) });
  const titleMat = basic({ map: own(titleTexture(THREE, seed)) });
  const statTex = own(statusTexture(THREE));
  statTex.repeat.set(1, 1 / STATUS_ROWS);
  const statMat = basic({ map: statTex });
  const promptTex = own(promptTexture(THREE, seed));
  const promptMat = basic({ map: promptTex });
  segs[2].material = contentMat;
  segs[0].material = statMat;
  cap.material = titleMat;

  const frameArr = new Float32Array(FRAME_SEGS * 6);
  const frameGeo = own(new THREE.BufferGeometry());
  frameGeo.setAttribute('position', new THREE.BufferAttribute(frameArr, 3));
  const frameMat = own(new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }));
  const frame = new THREE.LineSegments(frameGeo, frameMat);
  frame.frustumCulled = false;
  const rigB = new THREE.Group();
  rigB.add(frame);

  const hiMat = glowOf(0.2);
  const thumbMat = glowOf(0.8);
  const cursorMat = glowOf(0.85);
  const beaconMat = glowOf(0.9);
  const mesh = (mat: ThreeNs.Material, parent: ThreeNs.Object3D): ThreeNs.Mesh => {
    const m = new THREE.Mesh(unit, mat);
    parent.add(m);
    return m;
  };
  const rigC = new THREE.Group();
  const hi = mesh(hiMat, rigC);
  const prompt = mesh(promptMat, rigC);
  const thumb = mesh(thumbMat, rigC);
  const cursor = mesh(cursorMat, rigC);
  const beacon = mesh(beaconMat, group);
  group.add(rigB, rigC);

  const bitArr = new Float32Array(BITS * 3);
  const bitGeo = own(new THREE.BufferGeometry());
  const bitAttr = new THREE.BufferAttribute(bitArr, 3);
  bitGeo.setAttribute('position', bitAttr);
  const bitMat = own(new THREE.PointsMaterial({
    color: 0xffffff, size: 0.16, map: own(glyphTexture(THREE, '1')), transparent: true, alphaTest: 0.1,
    depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8,
  }));
  const bits = new THREE.Points(bitGeo, bitMat);
  bits.frustumCulled = false;
  group.add(bits);

  const tint = new THREE.Color();
  const row0 = Math.floor(rand(seed + 1) * ROWS);
  let scroll = 0;

  /** Coloca el marco y el cuerpo siguiendo las piezas (también cuando el fallo las desplaza). */
  function placeRigs(): { cw: number; ch: number; zc: number } {
    const b = segs[1];
    rigB.position.copy(b.position);
    rigB.rotation.z = b.rotation.z;
    frameGeo.setDrawRange(0, writeFrame(frameArr, b.scale.x, b.scale.y, b.scale.z / 2 + 0.004) * 2);
    frameGeo.attributes.position.needsUpdate = true;
    const c = segs[2];
    rigC.position.copy(c.position);
    rigC.rotation.z = c.rotation.z;
    return { cw: c.scale.x, ch: c.scale.y, zc: c.scale.z / 2 + 0.003 };
  }

  /** Avance del texto y fila resaltada según el estado. */
  function scrollRate(p: TowerPulse): number {
    if (tuiLive.calm || p.broken) return 0;
    if (p.working) return p.active ? 7 : 5;
    return p.waiting ? 0.7 : 0;
  }

  /** Contenido: desplazamiento a saltos de fila, con temblor lateral si hay fallo. */
  function updateContent(p: TowerPulse, ch: number, cw: number): number {
    const rowH = (cw / COLS) * CELL_RATIO;
    const vis = ch / rowH;
    scroll += p.dt * scrollRate(p);
    const map = contentMat.map as ThreeNs.Texture;
    map.repeat.set(1, vis / ROWS);
    const jitter = p.broken && !tuiLive.calm ? (rand(Math.floor(p.t * 9) + seed) - 0.5) * 0.04 : 0;
    map.offset.set(jitter, 1 - vis / ROWS - ((Math.floor(scroll) + row0) % ROWS) / ROWS);
    return rowH;
  }

  /** Fila seleccionada, línea de órdenes con cursor y scrollbar. */
  function updateOverlay(p: TowerPulse, cw: number, ch: number, zc: number, rowH: number): void {
    const calm = tuiLive.calm;
    const rows = Math.max(2, Math.floor(ch / rowH) - 1);
    const hiRow = p.broken ? Math.floor(rand(Math.floor(p.t * 10) + seed) * rows) : p.working ? Math.floor(p.t * 6 + seed * 3) % rows : rows - 1;
    hi.visible = p.working || p.waiting || p.broken;
    hi.scale.set(cw, rowH, 0.004);
    hi.position.set(0, ch / 2 - rowH * (0.5 + hiRow), zc + 0.003);

    const cell = cw / COLS;
    const typed = p.working && !calm ? 3 + (Math.floor(p.t * 7 + seed * 5) % 17) : p.broken ? COLS - 2 : p.waiting ? 12 : 2;
    const frac = (typed + 2) / COLS;
    prompt.scale.set(cw * frac, rowH, 0.004);
    prompt.position.set(-cw / 2 + (cw * frac) / 2, -ch / 2 + rowH / 2, zc + 0.006);
    promptTex.repeat.x = frac;
    cursor.scale.set(cell * 0.9, rowH * 0.95, 0.006);
    cursor.position.set(-cw / 2 + cw * frac + cell * 0.5, -ch / 2 + rowH / 2, zc + 0.008);
    cursor.visible = p.broken ? blinkOn(p.t, calm, 6) : blinkOn(p.t, calm, p.working ? 3 : 1.4);

    const len = ch * 0.22;
    const frTrack = p.working && !calm ? (scroll / ROWS * 0.9) % 1 : rand(seed + 9);
    thumb.scale.set(0.022, len, 0.006);
    thumb.position.set(cw / 2 + 0.036, ch * 0.46 - len / 2 - frTrack * (ch * 0.92 - len), zc + 0.003);
  }

  /** Baliza sobre el título y bits que suben mientras la sesión trabaja. */
  function updateBeacon(p: TowerPulse): void {
    const calm = tuiLive.calm;
    const w = segs[1].scale.x;
    beacon.scale.set(0.07, p.active ? 0.24 : 0.16, 0.07);
    beacon.position.set(segs[1].position.x + w / 2 - 0.1, p.h + 0.1, 0);
    beacon.visible = p.broken ? blinkOn(p.t, calm, 8) : blinkOn(p.t, calm, p.working ? 3 : p.waiting ? 1.2 : 0.5);
    const rain = p.working && !tuiLive.calm;
    bits.visible = rain;
    if (!rain) return;
    for (let i = 0; i < BITS; i += 1) {
      const rise = (p.t * (0.5 + rand(i + seed) * 0.5) + rand(i * 3 + 1)) % 1;
      bitArr[i * 3] = (Math.floor((i / BITS - 0.5) * w * 0.9 / BIT_STEP) + 0.5) * BIT_STEP + (rand(i + 4) - 0.5) * 0.2;
      bitArr[i * 3 + 1] = p.h + 0.2 + Math.floor((rise * BIT_RISE) / BIT_STEP) * BIT_STEP;
      bitArr[i * 3 + 2] = 0.05;
    }
    bitAttr.needsUpdate = true;
    bitMat.opacity = 0.75 + 0.25 * Math.sin(p.t * 4 + seed);
  }

  /** Tinte común: color de la tapa (ya con pulso y estado), atenuado si otra torre tiene el foco. */
  function applyTint(p: TowerPulse): void {
    tint.copy((capMat as ThreeNs.MeshBasicMaterial).color);
    if (p.dim) tint.multiplyScalar(0.4);
    const flick = p.broken && !tuiLive.calm && Math.floor(p.t * 6) % 2 === 0 ? 0.4 : 1;
    contentMat.color.copy(tint).multiplyScalar(p.active ? 1 : 0.8);
    titleMat.color.copy(tint).multiplyScalar(flick);
    statMat.color.copy(tint).multiplyScalar(0.85);
    promptMat.color.copy(tint);
    frameMat.color.copy(tint);
    for (const m of [hiMat, thumbMat, cursorMat, beaconMat, bitMat]) m.color.copy(tint);
  }

  return {
    update(p) {
      applyTint(p);
      const { cw, ch, zc } = placeRigs();
      const rowH = updateContent(p, ch, cw);
      updateOverlay(p, cw, ch, zc, rowH);
      updateBeacon(p);
      const state = p.broken ? 2 : p.working ? 0 : p.waiting ? 1 : 3;
      const spin = state === 0 && !tuiLive.calm ? Math.floor(p.t * 6) % 2 : 0;
      statTex.offset.y = 1 - (state * 2 + spin + 1) / STATUS_ROWS;
    },
  };
}
