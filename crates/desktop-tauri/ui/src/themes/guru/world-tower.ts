/**
 * Torre de sesión de Gurú: una pila de disquetes cuya altura es la de la torre. En reposo es una pila quieta con el
 * disquete de arriba mostrando su etiqueta; al trabajar el de arriba entra y sale de la unidad a pasos, una cabeza de
 * lectura naranja recorre la pila, el LED parpadea y rebota una bola Boing; al esperar asoma medio expulsado y flota
 * un requester «inserte volumen» con el botón parpadeando; en el fallo la pila se desploma (usa los desplazamientos
 * que reparte la escena) y aparece el recuadro rojo del Guru Meditation. La torre activa lleva un puntero a su lado.
 * Todo se mueve a pasos (8 por segundo) y sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import type { TowerPulse, TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { diskTexture, guruTexture, requesterTexture } from './world-art.ts';
import { arrowGeometry, diskGeometry } from './world-geo.ts';
import { GURU, STEPS_PER_SEC, ballTexture, rand } from './world-tex.ts';

/** Lado del disquete, grosor y paso vertical de la pila (unidades de mundo). */
const DISK = 0.8;
const THICK = 0.068;
const PITCH = 0.075;
const MAX_DISKS = 30;
/** Expulsión del disquete de arriba al leer: un ciclo de ocho pasos (fracción de 0,2). */
const EJECT = [0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25] as const;
/** Altura relativa del salto de la bola en un ciclo de ocho pasos. */
const HOP = [0, 0.55, 0.95, 1, 0.95, 0.55, 0, 0] as const;
const BALL_R = 0.16;
const FLOAT_Z = 0.46;

/**
 * Color de un disquete de la pila según su posición (blanco, negro, azul o naranja, repartidos de forma determinista).
 *
 * @param seed semilla de la torre.
 * @param i índice del disquete desde la base.
 * @returns color de la paleta.
 */
export function diskColor(seed: number, i: number): number {
  const r = rand(seed * 3.7 + i * 1.91);
  if (r < 0.46) return GURU.white;
  if (r < 0.78) return GURU.black;
  if (r < 0.9) return GURU.blue;
  return GURU.orange;
}

/**
 * Cantidad de disquetes de la pila (sin el de arriba) para una altura de torre.
 *
 * @param h altura de la torre.
 * @returns entero entre 2 y el máximo de la pila.
 */
export function stackCount(h: number): number {
  return Math.min(MAX_DISKS, Math.max(2, Math.floor(h / PITCH) - 1));
}

/**
 * Viste la torre de una sesión como una pila de disquetes animada.
 *
 * @param args grupo de la torre, piezas del cuerpo y registro de recursos.
 * @returns piel actualizable por fotograma.
 */
export function createGuruTowerSkin(args: TowerSkinArgs): TowerSkin {
  const { THREE, own, group, segs, cap } = args;
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const s of segs) s.visible = false;
  cap.visible = false;

  const basic = (opts: ThreeNs.MeshBasicMaterialParameters): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({ fog: false, ...opts }));
  const plane = own(new THREE.PlaneGeometry(1, 1));
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const diskGeo = own(diskGeometry(THREE, DISK, THICK));
  const seed0 = group.position.x * 1.7 + group.position.z;

  const stackMat = basic({ color: GURU.white });
  const stack = own(new THREE.InstancedMesh(diskGeo, stackMat, MAX_DISKS));
  stack.frustumCulled = false;
  const base: number[] = [];
  const col = new THREE.Color();
  for (let i = 0; i < MAX_DISKS; i += 1) {
    base.push(diskColor(seed0, i));
    stack.setColorAt(i, col.setHex(base[i]));
  }
  stack.count = 0;
  group.add(stack);

  const topTex = [own(diskTexture(THREE, seed0, false)), own(diskTexture(THREE, seed0, true))] as const;
  const topMat = basic({ map: topTex[0] });
  const top = new THREE.Mesh(diskGeo, topMat);
  const ledMat = basic({ color: GURU.black });
  const led = new THREE.Mesh(box, ledMat);
  led.scale.set(0.12, 0.03, 0.07);
  led.position.set(-0.3, THICK + 0.012, 0.3);
  top.add(led);
  group.add(top);

  const ballMat = basic({ map: own(ballTexture(THREE, GURU.orange, GURU.white)) });
  const ball = new THREE.Mesh(own(new THREE.SphereGeometry(BALL_R, 14, 9)), ballMat);
  ball.rotation.z = 0.35;
  ball.visible = false;
  group.add(ball);

  const reqTex = [own(requesterTexture(THREE, 0)), own(requesterTexture(THREE, 1))] as const;
  const reqMat = basic({ map: reqTex[0] });
  const shadowMat = basic({ color: GURU.black });
  const req = new THREE.Group();
  const reqFace = new THREE.Mesh(plane, reqMat);
  const reqShadow = new THREE.Mesh(plane, shadowMat);
  reqFace.scale.set(1.05, 0.525, 1);
  reqShadow.scale.copy(reqFace.scale);
  reqShadow.position.set(0.06, -0.06, -0.01);
  req.add(reqShadow, reqFace);
  req.visible = false;
  group.add(req);

  const guruMat = basic({ map: own(guruTexture(THREE)) });
  const guru = new THREE.Mesh(plane, guruMat);
  guru.scale.set(1.7, 0.236, 1);
  guru.visible = false;
  group.add(guru);

  const arrowGeo = own(arrowGeometry(THREE, false));
  const pointer = new THREE.Group();
  const arrowOutline = new THREE.Mesh(arrowGeo, shadowMat);
  const arrowFill = new THREE.Mesh(arrowGeo, basic({ color: GURU.orange }));
  arrowOutline.scale.setScalar(0.5);
  arrowFill.scale.setScalar(0.4);
  arrowOutline.position.set(-0.012, 0.012, -0.01);
  arrowFill.position.set(0.0, 0.0, 0);
  pointer.add(arrowOutline, arrowFill);
  pointer.visible = false;
  group.add(pointer);

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const last = new Float32Array(10).fill(Number.NaN);
  const off = new Float32Array(9);
  let head = -1;
  let dimmed = false;

  /** Lee de la escena los desplazamientos (x, z, giro) de cada tercio de la torre. */
  const readOffsets = (): void => {
    for (let b = 0; b < 3; b += 1) {
      off[b * 3] = segs[b].position.x;
      off[b * 3 + 1] = segs[b].position.z;
      off[b * 3 + 2] = segs[b].rotation.z;
    }
  };

  /** Recoloca los disquetes de la pila si cambió su número o los desplazamientos del fallo. */
  const layoutStack = (n: number): void => {
    let dirty = last[0] !== n;
    for (let k = 0; k < 9 && !dirty; k += 1) dirty = last[k + 1] !== off[k];
    if (!dirty) return;
    last[0] = n;
    for (let k = 0; k < 9; k += 1) last[k + 1] = off[k];
    for (let i = 0; i < n; i += 1) {
      const b = Math.min(2, Math.floor((i * 3) / n));
      pos.set(off[b * 3] + (rand(seed0 + i) - 0.5) * 0.035, i * PITCH, off[b * 3 + 1] + (rand(seed0 * 2 + i) - 0.5) * 0.035);
      eul.set(0, (rand(seed0 * 3 + i) - 0.5) * 0.1, off[b * 3 + 2]);
      stack.setMatrixAt(i, m4.compose(pos, quat.setFromEuler(eul), one));
    }
    stack.count = n;
    stack.instanceMatrix.needsUpdate = true;
  };

  /** Mueve la cabeza de lectura naranja por la pila (o la retira). */
  const moveHead = (next: number): void => {
    if (next === head) return;
    if (head >= 0 && head < MAX_DISKS) stack.setColorAt(head, col.setHex(base[head]));
    head = next;
    if (head >= 0) stack.setColorAt(head, col.setHex(GURU.orange));
    if (stack.instanceColor) stack.instanceColor.needsUpdate = true;
  };

  /** Atenúa la torre cuando otra tiene el foco. */
  const setDim = (dim: boolean): void => {
    if (dim === dimmed) return;
    dimmed = dim;
    const k = dim ? 0.5 : 1;
    for (const m of [stackMat, topMat, ballMat, reqMat, guruMat]) m.color.setScalar(k);
  };

  /** Posa el disquete de arriba (y su LED) según el estado. */
  const poseTop = (p: TowerPulse, n: number, step: number): void => {
    const eject = p.working ? EJECT[step % 8] * 0.2 : p.waiting ? 0.24 : 0;
    const ty = n * PITCH;
    top.position.set(off[6], ty, off[7] + eject);
    top.rotation.set(0, (rand(seed0 + 99) - 0.5) * 0.12, off[8] + (p.waiting ? -0.07 : 0));
    topMat.map = p.broken ? topTex[1] : topTex[0];
    const blink = p.working ? rand(step * 0.7 + seed0) > 0.4 : p.waiting ? step % 8 < 4 : p.broken;
    ledMat.color.setHex(p.broken ? GURU.red : blink ? GURU.orange : GURU.black);
  };

  return {
    update(p: TowerPulse): void {
      const step = calm ? 0 : Math.floor(p.t * STEPS_PER_SEC);
      const n = stackCount(p.h);
      readOffsets();
      layoutStack(n);
      moveHead(p.working && !p.broken ? step % n : -1);
      setDim(p.dim);
      poseTop(p, n, step);
      const topY = n * PITCH + THICK;

      ball.visible = p.working && !p.broken;
      ball.position.set(-0.12, topY + BALL_R + HOP[step % 8] * 0.14, -0.08);
      ball.rotation.y = step * 0.45;

      req.visible = p.waiting && !p.broken;
      reqMat.map = reqTex[calm ? 0 : Math.floor(p.t * 2) % 2];
      req.position.set(0, topY + 0.7 + ((step >> 2) & 1) * 0.03, FLOAT_Z);

      guru.visible = p.broken && (calm || Math.floor(p.t * 1.1) % 2 === 0);
      guru.position.set(0, topY + 0.62, FLOAT_Z + 0.02);

      pointer.visible = p.active && !p.broken && !p.dim;
      pointer.position.set(0.6, topY - 0.15 + ((step >> 2) & 1) * 0.04, 0.5);
    },
  };
}
