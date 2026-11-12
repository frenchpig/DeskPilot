/**
 * Mainframe de la raíz del Mundo CRT: plinto con tira de luz, dos unidades de cinta con carretes, consola central con
 * pantalla, panel de luces, lector de tarjetas, ventilador y baliza. Las geometrías estáticas se fusionan en pocas mallas
 * (compartidas por escena) y el movimiento corre por un registro de animadores que `createCrtFx` avanza cada fotograma.
 */
import type * as ThreeNs from 'three';
import { boxAt, mergeGeos, reelGeometry } from './world-geo.ts';
import { consoleTexture, rand, vignetteTexture } from './world-tex.ts';
import { CRT_WORLD } from './world-palette.ts';

type Three = typeof ThreeNs;
type Own = <T extends { dispose(): void }>(o: T) => T;

/** Animador por fotograma: dt, t, torres ocupadas, fallo y reposo. */
export type CrtAnimator = (dt: number, t: number, busy: number, error: boolean, calm: boolean) => void;

const animators: CrtAnimator[] = [];

/** Vacía el registro (al reconstruir el árbol). */
export function resetCrtAnimators(): void {
  animators.length = 0;
}

/** Registra un animador del árbol actual. */
export function addCrtAnimator(fn: CrtAnimator): void {
  animators.push(fn);
}

/** Avanza todos los animadores del mainframe y de las losas. */
export function tickCrtWorld(dt: number, t: number, busy: number, error: boolean, calm: boolean): void {
  for (let i = 0; i < animators.length; i += 1) animators[i](dt, t, busy, error, calm);
}

/** Recursos compartidos del mainframe (una vez por escena). */
export interface MainframeKit {
  shell: ThreeNs.BufferGeometry;
  dark: ThreeNs.BufferGeometry;
  accent: ThreeNs.BufferGeometry;
  reel: ThreeNs.BufferGeometry;
  fan: ThreeNs.BufferGeometry;
  led: ThreeNs.BufferGeometry;
  glass: ThreeNs.BufferGeometry;
  card: ThreeNs.BufferGeometry;
  ball: ThreeNs.BufferGeometry;
  darkMat: ThreeNs.MeshLambertMaterial;
  reelMat: ThreeNs.MeshLambertMaterial;
  paperMat: ThreeNs.MeshLambertMaterial;
  consoleMat: ThreeNs.MeshBasicMaterial;
  vignetteMat: ThreeNs.MeshBasicMaterial;
}

const LED_COLS = 12;
const LED_ROWS = 6;
const LED_STEP = 0.058;
const FRONT = 0.42;

/** Cable grueso que sale de un armario hasta el suelo. */
function floorCable(THREE: Three, x0: number, z0: number, x1: number, z1: number): ThreeNs.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(x0, 0.55, z0),
    new THREE.Vector3(x0 + (x1 - x0) * 0.25, 0.3, z0 + (z1 - z0) * 0.2),
    new THREE.Vector3(x1 * 0.8, 0.07, z1 * 0.8),
    new THREE.Vector3(x1, 0.05, z1),
  ]);
  return new THREE.TubeGeometry(curve, 16, 0.04, 6);
}

/** Estructura fija: armarios, plinto, bandeja, cables y carcasa del ventilador. */
function shellGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const parts = [
    boxAt(THREE, 2.7, 0.1, 1.05, 0, 0.05, 0),
    boxAt(THREE, 0.78, 1.5, 0.8, -0.84, 0.85, 0),
    boxAt(THREE, 0.78, 1.5, 0.8, 0.84, 0.85, 0),
    boxAt(THREE, 0.9, 1.55, 0.84, 0, 0.875, 0),
    boxAt(THREE, 0.94, 0.05, 0.88, 0, 1.675, 0),
    boxAt(THREE, 0.82, 0.04, 0.84, -0.84, 1.62, 0),
    boxAt(THREE, 0.82, 0.04, 0.84, 0.84, 1.62, 0),
  ];
  const fan = new THREE.CylinderGeometry(0.26, 0.28, 0.1, 18, 1, true);
  fan.translate(0, 1.74, 0);
  parts.push(fan);
  for (const s of [-1, 1]) {
    parts.push(floorCable(THREE, s * 0.7, -0.42, s * 1.7, 0.35), floorCable(THREE, s * 0.95, -0.42, s * 1.55, 0.7));
    parts.push(boxAt(THREE, 0.04, 0.5, 0.04, s * 1.28, 1.88, -0.38));
  }
  return mergeGeos(THREE, parts);
}

/** Zonas oscuras: ventanas de cinta, rejillas, marco de pantalla, interruptores, ranura de tarjetas y juntas. */
function darkGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const parts: ThreeNs.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    parts.push(boxAt(THREE, 0.64, 0.62, 0.03, s * 0.84, 1.07, 0.41));
    for (let i = 0; i < 8; i += 1) parts.push(boxAt(THREE, 0.6, 0.018, 0.02, s * 0.84, 0.18 + i * 0.045, 0.405));
    parts.push(boxAt(THREE, 0.5, 0.26, 0.03, s * 0.84, 0.62, 0.41));
  }
  parts.push(
    boxAt(THREE, 0.74, 0.5, 0.03, 0, 1.33, FRONT - 0.01),
    boxAt(THREE, 0.76, 0.16, 0.03, 0, 0.55, FRONT - 0.01),
    boxAt(THREE, 0.54, 0.07, 0.04, 0, 0.35, FRONT - 0.01),
    boxAt(THREE, 0.74, 0.4, 0.02, 0, 0.9, FRONT - 0.01),
  );
  for (let i = 0; i < 6; i += 1) parts.push(boxAt(THREE, 0.62, 0.014, 0.02, 0, 0.1 + i * 0.035, FRONT - 0.01));
  for (let i = 0; i < 10; i += 1) parts.push(boxAt(THREE, 0.025, 0.07, 0.05, -0.3 + i * 0.066, 0.55 + (i % 3 === 0 ? 0.015 : -0.015), FRONT + 0.01));
  parts.push(boxAt(THREE, 0.012, 1.5, 0.02, -0.46, 0.88, FRONT), boxAt(THREE, 0.012, 1.5, 0.02, 0.46, 0.88, FRONT));
  return mergeGeos(THREE, parts);
}

/** Zonas luminosas: tiras del plinto, columnas de vacío de la cinta, ranuras de unidad y rótulos. */
function accentGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const parts = [
    boxAt(THREE, 2.7, 0.016, 0.016, 0, 0.1, 0.52),
    boxAt(THREE, 0.016, 0.016, 1.05, -1.35, 0.1, 0),
    boxAt(THREE, 0.016, 0.016, 1.05, 1.35, 0.1, 0),
  ];
  for (const s of [-1, 1]) {
    const x = s * 0.84;
    parts.push(
      boxAt(THREE, 0.012, 0.2, 0.01, x - 0.18, 0.93, 0.43),
      boxAt(THREE, 0.012, 0.2, 0.01, x + 0.18, 0.93, 0.43),
      boxAt(THREE, 0.36, 0.012, 0.01, x, 0.83, 0.43),
    );
    for (let i = 0; i < 3; i += 1) parts.push(boxAt(THREE, 0.34, 0.02, 0.01, x, 0.7 - i * 0.07, 0.43));
    parts.push(boxAt(THREE, 0.7, 0.012, 0.012, x, 1.43, 0.41));
  }
  parts.push(boxAt(THREE, 0.5, 0.014, 0.01, 0, 0.35 + 0.045, FRONT + 0.01), boxAt(THREE, 0.7, 0.012, 0.01, 0, 1.1, FRONT + 0.01));
  return mergeGeos(THREE, parts);
}

/** Crea los recursos del mainframe (una vez por escena). */
export function createMainframeKit(THREE: Three, own: Own): MainframeKit {
  const fanBlades: ThreeNs.BufferGeometry[] = [];
  for (let i = 0; i < 4; i += 1) {
    const b = boxAt(THREE, 0.24, 0.012, 0.07, 0.12, 0, 0);
    b.rotateY((i * Math.PI) / 2);
    fanBlades.push(b);
  }
  const glass = new THREE.PlaneGeometry(1, 1);
  const consoleTex = own(consoleTexture(THREE));
  return {
    shell: own(shellGeometry(THREE)),
    dark: own(darkGeometry(THREE)),
    accent: own(accentGeometry(THREE)),
    reel: own(reelGeometry(THREE)),
    fan: own(mergeGeos(THREE, fanBlades)),
    led: own(new THREE.BoxGeometry(0.04, 0.04, 0.02)),
    glass: own(glass),
    card: own(new THREE.BoxGeometry(0.3, 0.1, 0.012)),
    ball: own(new THREE.SphereGeometry(0.1, 12, 8)),
    darkMat: own(new THREE.MeshLambertMaterial({ color: 0x0b0700 })),
    reelMat: own(new THREE.MeshLambertMaterial({ color: 0xa8842c })),
    paperMat: own(new THREE.MeshLambertMaterial({ color: CRT_WORLD.file })),
    consoleMat: own(new THREE.MeshBasicMaterial({ map: consoleTex, color: CRT_WORLD.bodyActive })),
    vignetteMat: own(new THREE.MeshBasicMaterial({ map: own(vignetteTexture(THREE)), transparent: true, depthWrite: false })),
  };
}

/** Panel de luces tipo blinkenlights: instancias cuyo color se recalcula en cada fotograma. */
function buildLights(THREE: Three, parent: ThreeNs.Object3D, kit: MainframeKit, accentMat: ThreeNs.Material, x: number, z: number): void {
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const mesh = new THREE.InstancedMesh(kit.led, mat, LED_COLS * LED_ROWS);
  const white = new THREE.Color(1, 1, 1);
  const m = new THREE.Matrix4();
  for (let i = 0; i < LED_COLS * LED_ROWS; i += 1) {
    const c = i % LED_COLS;
    const r = Math.floor(i / LED_COLS);
    m.makeTranslation(x + (c - (LED_COLS - 1) / 2) * LED_STEP, 0.72 + r * LED_STEP + 0.03, z + FRONT + 0.012);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, white);
  }
  parent.add(mesh);
  const arr = (mesh.instanceColor as ThreeNs.InstancedBufferAttribute).array as Float32Array;
  const base = new THREE.Color((accentMat as ThreeNs.MeshBasicMaterial).color);
  const red = new THREE.Color(CRT_WORLD.moodAccent.error);
  addCrtAnimator((_dt, t, busy, error, calm) => {
    const rate = calm ? 0 : error ? 3 : 2 + busy * 2.5;
    const tick = Math.floor(t * rate);
    const col = error ? red : base;
    for (let i = 0; i < LED_COLS * LED_ROWS; i += 1) {
      const seed = error ? Math.floor(i / LED_COLS) * 0.7 + tick : i * 1.37 + tick * (1 + (i % 5));
      const on = error ? (tick % 2 === 0 ? 1 : 0.15) : rand(seed) > (busy > 0 ? 0.45 : 0.8) ? 1 : 0.1;
      arr[i * 3] = col.r * on;
      arr[i * 3 + 1] = col.g * on;
      arr[i * 3 + 2] = col.b * on;
    }
    (mesh.instanceColor as ThreeNs.InstancedBufferAttribute).needsUpdate = true;
  });
}

/** Carretes de cinta, ventilador, tarjeta, haz de barrido y baliza con sus animadores. */
function buildMoving(THREE: Three, parent: ThreeNs.Object3D, kit: MainframeKit, accentMat: ThreeNs.Material, x: number, z: number): void {
  const reels: ThreeNs.Mesh[] = [];
  for (const s of [-1, 1]) {
    for (const rx of [-0.18, 0.18]) {
      const r = new THREE.Mesh(kit.reel, kit.reelMat);
      r.scale.setScalar(0.34);
      r.rotation.x = Math.PI / 2;
      r.position.set(x + s * 0.84 + rx, 1.18, z + 0.435);
      reels.push(r);
      parent.add(r);
    }
  }
  const fan = new THREE.Mesh(kit.fan, kit.darkMat);
  fan.position.set(x, 1.75, z);
  const card = new THREE.Mesh(kit.card, kit.paperMat);
  card.rotation.x = Math.PI / 2;
  card.position.set(x, 0.35, z + FRONT + 0.02);
  const scanMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false });
  const scan = new THREE.Mesh(kit.glass, scanMat);
  scan.scale.set(0.88, 0.05, 1);
  scan.position.set(x, 0.3, z + FRONT + 0.03);
  const lampMat = new THREE.MeshBasicMaterial({ color: CRT_WORLD.bodyActive });
  const lamp = new THREE.Mesh(kit.ball, lampMat);
  lamp.scale.setScalar(0.7);
  lamp.position.set(x + 1.28, 2.18, z - 0.38);
  const halo = new THREE.Mesh(kit.ball, new THREE.MeshBasicMaterial({ color: CRT_WORLD.bodyActive, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(2.1);
  lamp.add(halo);
  const pivot = new THREE.Group();
  const beam = new THREE.Mesh(kit.glass, scanMat);
  beam.rotation.x = -Math.PI / 2;
  beam.scale.set(1.3, 0.1, 1);
  pivot.add(beam);
  lamp.add(pivot);
  parent.add(fan, card, scan, lamp);
  const accent = (accentMat as ThreeNs.MeshBasicMaterial).color;
  const haloMat = halo.material as ThreeNs.MeshBasicMaterial;
  const consoleMap = kit.consoleMat.map;
  let spin = 0.3;
  let ang = 0;
  addCrtAnimator((dt, t, busy, error, calm) => {
    const target = calm ? 0 : error ? 0 : 0.4 + Math.min(busy, 4) * 0.9;
    spin += (target - spin) * Math.min(1, dt * 2.5);
    ang += dt * spin;
    for (let i = 0; i < reels.length; i += 1) reels[i].rotation.y = i % 2 === 0 ? ang * 2.4 : -ang * 2.4;
    fan.rotation.y = ang * 7;
    card.position.z = z + FRONT + 0.02 + (calm || busy === 0 ? 0 : 0.09 * Math.max(0, Math.sin(t * 2.2)));
    scan.position.y = calm ? 0.3 : 0.3 + ((t * (0.15 + busy * 0.15)) % 1) * 1.25;
    scanMat.opacity = busy > 0 && !error ? 0.3 : 0;
    const flash = error ? (Math.sin(t * 9) > 0 ? 1 : 0.2) : busy > 0 ? 0.6 + 0.4 * Math.sin(t * 4) : 0.8;
    lampMat.color.setHex(error ? CRT_WORLD.moodAccent.error : CRT_WORLD.bodyActive).multiplyScalar(calm ? 1 : flash);
    haloMat.color.copy(lampMat.color);
    pivot.visible = !calm && (busy > 0 || error);
    pivot.rotation.y = t * (error ? 5 : 2.5);
    kit.consoleMat.color.copy(accent).multiplyScalar(error ? 0.6 : 1);
    if (!calm && consoleMap) consoleMap.offset.y = -((t * (error ? 0.02 : 0.12 + busy * 0.06)) % 1);
  });
}

/**
 * Monta el mainframe en la raíz del árbol y registra su animación.
 *
 * @param parent grupo del árbol.
 * @param bodyMat material del cuerpo.
 * @param accentMat material luminoso (debe ser `MeshBasicMaterial`).
 * @param x posición X de la raíz.
 * @param z posición Z de la raíz.
 */
export function assembleMainframe(
  THREE: Three,
  parent: ThreeNs.Object3D,
  kit: MainframeKit,
  bodyMat: ThreeNs.Material,
  accentMat: ThreeNs.Material,
  x: number,
  z: number,
): void {
  resetCrtAnimators();
  for (const [geo, mat] of [[kit.shell, bodyMat], [kit.dark, kit.darkMat], [kit.accent, accentMat]] as const) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, 0, z);
    parent.add(m);
  }
  const screen = new THREE.Mesh(kit.glass, kit.consoleMat);
  screen.scale.set(0.68, 0.44, 1);
  screen.position.set(x, 1.33, z + FRONT + 0.012);
  const vign = new THREE.Mesh(kit.glass, kit.vignetteMat);
  vign.scale.copy(screen.scale);
  vign.position.set(x, 1.33, z + FRONT + 0.016);
  parent.add(screen, vign);
  buildLights(THREE, parent, kit, accentMat, x, z);
  buildMoving(THREE, parent, kit, accentMat, x, z);
}
