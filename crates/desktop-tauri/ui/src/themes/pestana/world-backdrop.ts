/**
 * Telón de fondo del Mundo Pestana: un anillo de ventanas de BeOS lejanas con su pestaña amarilla que flotan y se
 * inclinan despacio, un anillo de columnas de LED estilo Pulse (la carga de los hilos del sistema) y un puntero de flecha
 * gigante que «hace clic» de vez en cuando. Todo con mallas instanciadas y matrices reutilizadas.
 */
import type * as ThreeNs from 'three';
import type { WorldFxArgs, WorldFxCtx } from '../unix/world-fx.ts';
import { arrowGeometry, tabGeometry } from './world-geo.ts';
import { BE } from './world-palette.ts';
import { TAB_ASPECT, farWindowTexture, tabTexture } from './world-tex.ts';
import { approach, ledColor, rand, threadLevel } from './world-tone.ts';

/** Pieza de la atmósfera con animación por fotograma. */
export interface Part {
  frame(dt: number, t: number, ctx: WorldFxCtx): void;
}

type Args = Pick<WorldFxArgs, 'THREE' | 'own' | 'parent'>;

const WINDOWS = 18;
const COLUMNS = 44;
const CELLS = 8;
const PULSE_RADIUS = 24;
const PULSE_STEP_HZ = 8;

/**
 * Anillo de ventanas lejanas con pestaña.
 *
 * @param a three, registro de recursos y grupo del mundo.
 * @returns animador (flotación e inclinación; tinte rojo en fallo).
 */
export function createFarWindows({ THREE, own, parent }: Args): Part {
  const body = own(new THREE.InstancedMesh(own(new THREE.BoxGeometry(1, 1, 1)), own(new THREE.MeshBasicMaterial({ map: own(farWindowTexture(THREE)) })), WINDOWS));
  const tabs = own(new THREE.InstancedMesh(own(tabGeometry(THREE)), own(new THREE.MeshBasicMaterial({ map: own(tabTexture(THREE)) })), WINDOWS));
  body.frustumCulled = false;
  tabs.frustumCulled = false;
  parent.add(body, tabs);
  const specs = Array.from({ length: WINDOWS }, (_, i) => {
    const a = (i / WINDOWS) * Math.PI * 2 + rand(i + 3) * 0.2;
    const r = 25 + rand(i + 9) * 9;
    const w = 3 + rand(i + 5) * 2.6;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    return { x, z, w, h: w * 0.72, yaw: Math.atan2(-x, -z), ph: rand(i + 21) * 6.28, lit: 0.78 + rand(i + 13) * 0.22, tab: rand(i + 31) > 0.45 };
  });
  const parentM = new THREE.Matrix4();
  const localM = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const tilt = new THREE.Quaternion();
  const axisY = new THREE.Vector3(0, 1, 0);
  const axisX = new THREE.Vector3(1, 0, 0);
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const errCol = new THREE.Color(BE.redHi);
  let err = 0;

  return {
    frame(dt, t, ctx) {
      err = approach(err, ctx.error ? 1 : 0, ctx.calm ? 99 : dt, 3);
      specs.forEach((s, i) => {
        const bob = ctx.calm ? 0 : Math.sin(t * 0.35 + s.ph) * 0.18;
        quat.setFromAxisAngle(axisY, s.yaw + (ctx.calm ? 0 : Math.sin(t * 0.2 + s.ph) * 0.05));
        quat.multiply(tilt.setFromAxisAngle(axisX, ctx.calm ? 0 : Math.sin(t * 0.3 + s.ph) * 0.03));
        pos.set(s.x, s.h / 2 + 0.2 + bob, s.z);
        body.setMatrixAt(i, localM.compose(pos, quat, scl.set(s.w, s.h, 0.35)));
        parentM.compose(pos, quat, one);
        const tw = s.w * 0.4;
        tabs.setMatrixAt(i, localM.compose(pos.set(-s.w / 2, s.h / 2, 0.02), tilt.identity(), scl.set(tw, tw / TAB_ASPECT, 0.3)).premultiply(parentM));
        body.setColorAt(i, col.setScalar(s.lit).lerp(errCol, err * 0.5));
        tabs.setColorAt(i, col.setHex(s.tab ? BE.yellow : BE.tabIdle).lerp(errCol, err));
      });
      body.instanceMatrix.needsUpdate = true;
      tabs.instanceMatrix.needsUpdate = true;
      if (body.instanceColor) body.instanceColor.needsUpdate = true;
      if (tabs.instanceColor) tabs.instanceColor.needsUpdate = true;
    },
  };
}

/**
 * Anillo de columnas de LED (Pulse de BeOS): cada columna es un hilo y su altura es su carga.
 *
 * @param a three, registro de recursos y grupo del mundo.
 * @returns animador que repinta las celdas a 8 pasos por segundo.
 */
export function createPulseRing({ THREE, own, parent }: Args): Part {
  const cells = own(new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.5, 0.2, 0.5)), own(new THREE.MeshBasicMaterial({ color: 0xffffff })), COLUMNS * CELLS));
  cells.frustumCulled = false;
  parent.add(cells);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  const col = new THREE.Color();
  const off = new THREE.Color(BE.ledOff).multiplyScalar(0.55);
  const up = new THREE.Vector3(0, 1, 0);
  for (let c = 0; c < COLUMNS; c += 1) {
    const a = (c / COLUMNS) * Math.PI * 2;
    const r = PULSE_RADIUS + (c % 3) * 1.1;
    quat.setFromAxisAngle(up, -a);
    for (let k = 0; k < CELLS; k += 1) {
      cells.setMatrixAt(c * CELLS + k, m4.compose(pos.set(Math.cos(a) * r, 0.14 + k * 0.27, Math.sin(a) * r), quat, scl));
      cells.setColorAt(c * CELLS + k, off);
    }
  }
  let lastKey = -1;

  return {
    frame(_dt, t, ctx) {
      const mode = ctx.error ? 'error' : ctx.busy > 0 ? 'working' : 'idle';
      const step = ctx.calm ? 0 : Math.floor(t * PULSE_STEP_HZ);
      const key = step * 4 + (ctx.error ? 0 : ctx.busy > 0 ? 1 : 2);
      if (key === lastKey) return;
      lastKey = key;
      for (let c = 0; c < COLUMNS; c += 1) {
        const level = mode === 'error' ? (Math.floor(t * 3) % 2 === 0 ? 0.9 : 0.12) : threadLevel(c, COLUMNS, ctx.calm ? 0 : step / PULSE_STEP_HZ, mode);
        const lit = Math.round(level * CELLS);
        for (let k = 0; k < CELLS; k += 1) cells.setColorAt(c * CELLS + k, k < lit ? col.setHex(ledColor(k, CELLS, mode === 'error')) : off);
      }
      if (cells.instanceColor) cells.instanceColor.needsUpdate = true;
    },
  };
}

/**
 * Puntero de flecha gigante en el horizonte: negro con contorno blanco, se mece y se hunde al «hacer clic».
 *
 * @param a three, registro de recursos y grupo del mundo.
 * @returns animador del puntero.
 */
export function createCursor({ THREE, own, parent }: Args): Part {
  const geo = own(arrowGeometry(THREE, 0.1));
  const rim = new THREE.Mesh(geo, own(new THREE.MeshBasicMaterial({ color: BE.white })));
  const ink = new THREE.Mesh(geo, own(new THREE.MeshBasicMaterial({ color: BE.black })));
  rim.scale.set(1.14, 1.1, 0.7);
  rim.position.set(-0.03, 0.03, -0.04);
  const holder = new THREE.Group();
  holder.add(rim, ink);
  holder.scale.setScalar(2.3);
  holder.position.set(-15, 5.6, -9);
  holder.rotation.y = 0.55;
  parent.add(holder);
  const ring = new THREE.Mesh(own(new THREE.RingGeometry(0.5, 0.58, 32)), own(new THREE.MeshBasicMaterial({ color: BE.yellow, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })));
  ring.position.set(-15, 5.6, -9);
  ring.rotation.y = 0.55;
  parent.add(ring);
  const ringMat = ring.material as ThreeNs.MeshBasicMaterial;

  return {
    frame(_dt, t, ctx) {
      const cycle = (t % 6) / 6;
      const press = ctx.calm ? 0 : Math.max(0, 1 - Math.abs(cycle - 0.12) / 0.04);
      holder.position.y = 5.6 + (ctx.calm ? 0 : Math.sin(t * 0.7) * 0.25) - press * 0.18;
      holder.rotation.z = ctx.calm ? 0 : Math.sin(t * 0.5) * 0.05;
      const wave = ctx.calm ? 0 : Math.max(0, (cycle - 0.12) / 0.2);
      ring.visible = wave > 0 && wave < 1;
      ring.position.y = holder.position.y;
      ring.scale.setScalar(1 + wave * 2.4);
      ringMat.opacity = (1 - wave) * 0.7;
      ringMat.color.setHex(ctx.error ? BE.redHi : BE.yellow);
    },
  };
}
