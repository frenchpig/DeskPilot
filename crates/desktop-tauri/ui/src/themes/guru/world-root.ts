/**
 * Raíz de Gurú: el disco «Workbench 1.3». Una disquetera DF0: (cuerpo negro, tapa blanca, frente rotulado con LED)
 * de la que asoma un disquete gigante con la etiqueta del Workbench; un puntero orbita a su lado y una bola Boing
 * rebota sobre el borde. En reposo el disquete respira un paso cada par de segundos; con sesiones trabajando entra y
 * sale de la unidad, el LED parpadea y la bola salta; en el fallo el disquete sale expulsado y torcido con la etiqueta
 * roja, el LED se pone rojo y la bola se esconde. Movimiento a pasos y sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import type { RootArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import { driveFrontTexture, workbenchDiskTexture } from './world-art.ts';
import { arrowGeometry, diskGeometry } from './world-geo.ts';
import { GURU, ballTexture, rand, stepOf } from './world-tex.ts';

const DISK = 0.95;
const DISK_T = 0.1;
const DRIVE = { w: 1.14, h: 0.36, d: 0.9 } as const;
const PLATE_Y = DRIVE.h + 0.03;
/** Parte del disquete que queda dentro de la unidad. */
const INSERTED = 0.2;
const BALL_R = 0.2;
const HOP = [0, 0.55, 0.95, 1, 0.95, 0.55, 0, 0] as const;
/** Movimiento vertical del disquete al leer, en cuatro pasos. */
const READ = [0, 0.03, 0.06, 0.03] as const;

/**
 * Altura del disquete sobre su posición de reposo para un paso de reloj.
 *
 * @param step paso de reloj.
 * @param busy hay sesiones trabajando.
 * @param error el mundo está en fallo.
 * @returns desplazamiento vertical en unidades de mundo.
 */
export function diskLift(step: number, busy: boolean, error: boolean): number {
  if (error) return 0.24;
  if (busy) return READ[step % 4];
  return step % 16 < 2 ? 0.025 : 0;
}

/**
 * Modelo de la raíz del árbol.
 *
 * @param args grupo del árbol y centro de la raíz.
 * @returns animador por fotograma.
 */
export function createGuruRoot({ THREE, own, group, x, z }: RootArgs): SkinAnimator {
  const holder = new THREE.Group();
  holder.position.set(x, 0, z);
  group.add(holder);
  const basic = (opts: ThreeNs.MeshBasicMaterialParameters): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({ fog: false, ...opts }));
  const plane = own(new THREE.PlaneGeometry(1, 1));
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const black = basic({ color: GURU.black });
  const white = basic({ color: GURU.white });

  const shadow = new THREE.Mesh(plane, black);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(DRIVE.w + 0.2, DRIVE.d + 0.2, 1);
  shadow.position.set(0.12, 0.004, 0.12);
  const body = new THREE.Mesh(box, black);
  body.scale.set(DRIVE.w, DRIVE.h, DRIVE.d);
  body.position.y = DRIVE.h / 2;
  const plate = new THREE.Mesh(box, white);
  plate.scale.set(DRIVE.w - 0.04, 0.03, DRIVE.d - 0.04);
  plate.position.y = DRIVE.h + 0.015;
  const slot = new THREE.Mesh(plane, black);
  slot.rotation.x = -Math.PI / 2;
  slot.scale.set(DISK + 0.06, 0.15, 1);
  slot.position.set(0, PLATE_Y + 0.001, -0.02);
  const front = new THREE.Mesh(plane, basic({ map: own(driveFrontTexture(THREE)) }));
  front.scale.set(DRIVE.w, DRIVE.h, 1);
  front.position.set(0, DRIVE.h / 2, DRIVE.d / 2 + 0.002);
  const ledMat = basic({ color: GURU.black });
  const led = new THREE.Mesh(box, ledMat);
  led.scale.set(0.13, 0.04, 0.02);
  led.position.set(0.1, 0.07, DRIVE.d / 2 + 0.008);

  const diskTex = [own(workbenchDiskTexture(THREE, false)), own(workbenchDiskTexture(THREE, true))] as const;
  const diskMat = basic({ map: diskTex[0] });
  const disk = new THREE.Mesh(own(diskGeometry(THREE, DISK, DISK_T)), diskMat);
  const restY = PLATE_Y - INSERTED + DISK / 2;
  disk.rotation.x = Math.PI / 2;
  disk.position.set(0, restY, -DISK_T / 2 - 0.02);

  const ball = new THREE.Mesh(own(new THREE.SphereGeometry(BALL_R, 16, 10)), basic({ map: own(ballTexture(THREE, GURU.orange, GURU.white)) }));
  ball.rotation.z = 0.35;

  const arrowGeo = own(arrowGeometry(THREE, false));
  const pointer = new THREE.Group();
  const arrowBack = new THREE.Mesh(arrowGeo, black);
  const arrowFill = new THREE.Mesh(arrowGeo, basic({ color: GURU.orange }));
  arrowBack.scale.setScalar(0.62);
  arrowFill.scale.setScalar(0.5);
  arrowBack.position.set(-0.015, 0.015, -0.01);
  pointer.add(arrowBack, arrowFill);
  pointer.rotation.y = 0;

  holder.add(shadow, body, plate, slot, front, led, disk, ball, pointer);
  const seed = rand(x * 2.3 + z);

  return {
    frame(t: number, ctx: WorldFxCtx): void {
      const step = stepOf(t, ctx.calm);
      const busy = ctx.busy > 0;
      const lift = diskLift(step, busy, ctx.error);
      disk.position.y = restY + lift;
      disk.rotation.z = ctx.error ? -0.12 : 0;
      diskMat.map = diskTex[ctx.error ? 1 : 0];
      const blink = busy ? rand(step * 0.9 + seed) > 0.4 : step % 16 < 8;
      ledMat.color.setHex(ctx.error ? GURU.red : blink ? GURU.orange : GURU.black);

      const diskTop = restY + lift + DISK / 2;
      ball.visible = !ctx.error;
      ball.position.set(0, diskTop + BALL_R * 0.9 + (busy ? HOP[step % 8] * 0.28 : 0), -DISK_T / 2 - 0.02);
      ball.rotation.y = step * 0.45;

      const bob = ((step >> 2) & 1) * 0.04;
      pointer.position.set(0.7, 0.78 + bob, 0.18);
    },
  };
}
