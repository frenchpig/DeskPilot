/**
 * Atmósfera del Mundo Gurú: el escritorio del Workbench 1.3 como un paisaje de demo del Amiga. Cielo negro tramado
 * hacia el azul con estrellas, suelo azul con la trama de puntos del Workbench, un anillo en el horizonte con el
 * rótulo desfilando a pasos, una gran bola Boing que rebota de lado a lado con su sombra, disquetes que flotan en
 * círculo por el aire y punteros naranjas que deambulan por el suelo. Todo a pasos de 8 por segundo (nada se
 * interpola); con `calm` queda en reposo; con el mundo en fallo la bola se queda en el suelo en rojo, los disquetes y
 * punteros se congelan y el rótulo pasa al aviso del Guru. Se crea una vez por escena a través de `unix/world-fx.ts`.
 */
import type * as ThreeNs from 'three';
import type { WorldFx, WorldFxArgs } from '../unix/world-fx.ts';
import { arrowGeometry, diskGeometry } from './world-geo.ts';
import { GURU, ballTexture, bannerTexture, floorTexture, rand, skyTexture, stepOf, tri } from './world-tex.ts';

export { createGuruDeck } from './world-deck.ts';
export { createGuruRoot } from './world-root.ts';
export { createGuruTowerSkin } from './world-tower.ts';
export { createGuruWires } from './world-wires.ts';

const BANNER_TEXT = 'AMIGA WORKBENCH 1.3  -  AGENT TEAM  -  PLEASE INSERT VOLUME DF0: IN ANY DRIVE  -  KICKSTART 1.3';
const BANNER_ERROR = 'SOFTWARE FAILURE.  GURU MEDITATION #00000004.0000AAC0  -  PRESS LEFT MOUSE BUTTON TO CONTINUE';
const RING_R = 29;
const RING_REPEAT = 5;
const BALL_R = 2;
const BALL_Z = -15;
const BALL_SPAN = 18;
const BOUNCE_STEPS = 10;
const BOUNCE_H = 5;
const FLOPPIES = 12;
const POINTERS = 5;

/**
 * Posición de la bola Boing para un paso de reloj: va y viene por el eje x y bota con una parábola.
 *
 * @param step paso de reloj.
 * @param busy ritmo de trabajo (0 a 3): cuanto más, más rápido.
 * @returns x del centro, altura sobre el suelo del borde inferior y fase del bote (0 a 1).
 */
export function boingAt(step: number, busy: number): { x: number; lift: number; phase: number } {
  const drive = Math.min(busy, 3);
  const bounce = BOUNCE_STEPS - drive;
  const phase = (step % bounce) / bounce;
  const x = (tri(step / (96 - drive * 12)) * 2 - 1) * BALL_SPAN;
  return { x: Math.round(x * 2) / 2, lift: 4 * phase * (1 - phase) * BOUNCE_H, phase };
}

/**
 * Atmósfera de la piel.
 *
 * @param args contexto de escena (three, escena, grupo, own, paleta, suelo y rejilla).
 * @returns animador por fotograma.
 */
export function createGuruFx({ THREE, scene, parent, own, floor, grid }: WorldFxArgs): WorldFx {
  scene.background = own(skyTexture(THREE));
  const floorMat = floor.material as ThreeNs.MeshBasicMaterial;
  floorMat.map = own(floorTexture(THREE, 60));
  floorMat.color.setHex(GURU.white);
  floorMat.needsUpdate = true;
  grid.visible = false;

  const root = new THREE.Group();
  parent.add(root);
  const basic = (opts: ThreeNs.MeshBasicMaterialParameters): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({ fog: false, ...opts }));
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();

  const bannerTex = [own(bannerTexture(THREE, BANNER_TEXT, GURU.orange)), own(bannerTexture(THREE, BANNER_ERROR, GURU.red))] as const;
  for (const tex of bannerTex) tex.repeat.set(-RING_REPEAT, 1);
  const bannerMat = basic({ map: bannerTex[0], side: THREE.BackSide });
  const ring = new THREE.Mesh(own(new THREE.CylinderGeometry(RING_R, RING_R, 1.7, 96, 1, true)), bannerMat);
  ring.position.y = 3.4;
  root.add(ring);

  const ballTex = [own(ballTexture(THREE, GURU.orange, GURU.white)), own(ballTexture(THREE, GURU.red, GURU.white))] as const;
  const ballMat = basic({ map: ballTex[0] });
  const ball = new THREE.Mesh(own(new THREE.SphereGeometry(BALL_R, 24, 14)), ballMat);
  ball.rotation.z = 0.4;
  const ballShadow = new THREE.Mesh(own(new THREE.CircleGeometry(1, 24)), basic({ color: GURU.black }));
  ballShadow.rotation.x = -Math.PI / 2;
  root.add(ball, ballShadow);

  const diskGeo = own(diskGeometry(THREE, 0.9, 0.08));
  const floppies = own(new THREE.InstancedMesh(diskGeo, basic({ color: GURU.white }), FLOPPIES));
  floppies.frustumCulled = false;
  for (let i = 0; i < FLOPPIES; i += 1) floppies.setColorAt(i, col.setHex(i % 3 === 0 ? GURU.orange : GURU.white));
  root.add(floppies);

  const arrowGeo = own(arrowGeometry(THREE, true));
  const arrowBack = own(new THREE.InstancedMesh(arrowGeo, basic({ color: GURU.black }), POINTERS));
  const arrowFill = own(new THREE.InstancedMesh(arrowGeo, basic({ color: GURU.orange }), POINTERS));
  arrowBack.frustumCulled = false;
  arrowFill.frustumCulled = false;
  root.add(arrowBack, arrowFill);

  /** Reparte los disquetes flotantes en su órbita para el paso dado. */
  const placeFloppies = (step: number): void => {
    for (let i = 0; i < FLOPPIES; i += 1) {
      const r = 10 + rand(i + 3) * 9;
      const a = rand(i + 1) * Math.PI * 2 + step * (0.004 + rand(i + 5) * 0.004);
      const y = 2.6 + rand(i + 9) * 4.4 + (((step >> 3) + i) % 2) * 0.25;
      eul.set(0.5 * (rand(i + 11) - 0.5), step * (0.08 + rand(i + 13) * 0.06), 0.4 * (rand(i + 15) - 0.5));
      m4.compose(pos.set(Math.cos(a) * r, y, Math.sin(a) * r), quat.setFromEuler(eul), scl.set(1, 1, 1));
      floppies.setMatrixAt(i, m4);
    }
    floppies.instanceMatrix.needsUpdate = true;
  };

  /** Reparte los punteros del suelo (silueta negra y relleno naranja) para el paso dado. */
  const placePointers = (step: number): void => {
    for (let i = 0; i < POINTERS; i += 1) {
      const r = 8 + rand(i + 21) * 6;
      const a = rand(i + 22) * Math.PI * 2 + (rand(i + 23) > 0.5 ? 1 : -1) * step * 0.006;
      const px = Math.round(Math.cos(a) * r * 4) / 4;
      const pz = Math.round(Math.sin(a) * r * 4) / 4;
      m4.compose(pos.set(px - 0.04, 0.03, pz + 0.04), quat.identity(), scl.set(0.95, 1, 0.95));
      arrowBack.setMatrixAt(i, m4);
      m4.compose(pos.set(px, 0.04, pz), quat.identity(), scl.set(0.75, 1, 0.75));
      arrowFill.setMatrixAt(i, m4);
    }
    arrowBack.instanceMatrix.needsUpdate = true;
    arrowFill.instanceMatrix.needsUpdate = true;
  };

  /** Coloca la bola, su sombra y el giro para el paso y el ritmo dados (en fallo queda en el suelo). */
  const placeBall = (step: number, busy: number, error: boolean): void => {
    const b = boingAt(error ? 0 : step, busy);
    const squash = !error && (b.phase < 0.12 || b.phase > 0.9) ? 0.88 : 1;
    ball.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    ball.position.set(b.x, BALL_R * squash + b.lift, BALL_Z);
    ball.rotation.y = error ? 0 : step * 0.39;
    const s = BALL_R * (1 - Math.min(0.45, b.lift / (BOUNCE_H * 2.4)));
    ballShadow.scale.set(s * 1.1, s * 0.7, 1);
    ballShadow.position.set(b.x + 0.5, 0.03, BALL_Z + 0.5);
  };

  placeBall(0, 0, false);
  placeFloppies(0);
  placePointers(0);
  let lastStep = -1;
  let lastError = false;

  return {
    frame(_dt, t, ctx) {
      grid.visible = false;
      const step = stepOf(t, ctx.calm);
      if (ctx.error !== lastError) {
        lastError = ctx.error;
        ballMat.map = ballTex[ctx.error ? 1 : 0];
        bannerMat.map = bannerTex[ctx.error ? 1 : 0];
        lastStep = -1;
      }
      if (step === lastStep) return;
      lastStep = step;
      placeBall(step, Math.min(3, ctx.busy), ctx.error);
      if (ctx.error) return;
      placeFloppies(step);
      placePointers(step);
      bannerTex[0].offset.x = (step * 0.0012) % 1;
    },
  };
}
