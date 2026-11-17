/**
 * Ship it de la piel Turbo Azul: no despega un cohete, se sube el release a una BBS por módem, como se publicaba en
 * DOS. Sobre la torre-ventana se monta un escritorio ░ de Turbo Vision con un Smartmodem 2400 y un diálogo con botón 3D.
 * Preparar = el diálogo se abre a pasos con el menú Compile y la selección cae en MAKE mientras el módem hace su
 * autotest de LED; verificar = «Compilando» cuenta líneas, el módem descuelga y el cordón en espiral trepa hasta que
 * aparece el letrero ANSI de la BBS («RING… RING…», «CONNECT 2400»); desplegar = subida ZMODEM: los paquetes amarillos
 * suben por el cordón y parpadean SD/RD; éxito = el AGENTE.ZIP sube el último, la BBS responde «UPLOAD OK» con una
 * ráfaga de bloques ANSI, el diálogo dice «Éxito: pulse una tecla» y el botón OK se hunde en su sombra; fallo = NO
 * CARRIER: el cordón se parte con chispas y se recoge hacia el módem y la BBS, los paquetes caen corruptos (rojos) sobre
 * el escritorio y el módem, el letrero se queda colgando torcido y el módem echa humo; sin confirmar = el diálogo
 * pregunta y espera tecla con la línea abierta. Todo avanza a pasos (8 por segundo), como el redibujo de modo texto.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import type { DialogMode, SignMode } from './rocket-art.ts';
import {
  BURST,
  CORD_INDEX,
  CORD_SEGS,
  CORD_SPLIT,
  DESK_TOP,
  PACKET,
  PACKETS,
  SIGN,
  SPARKS,
  buildTurboRig,
  floorAt,
  type Own,
} from './rocket-build.ts';
import { STEPS_PER_SEC, VGA, rand } from './world-pix.ts';

type Three = typeof ThreeNs;
type Vec3 = ThreeNs.Vector3;

/** Escala del puesto respecto a sus medidas de diseño. */
const S = 1.12;
/** Pie del escritorio respecto al ancla (el techo de la torre-ventana). */
const BASE_Y = -0.02;
/** Duración de un paso. */
const TICK = 1 / STEPS_PER_SEC;
/** Escalas a pasos con las que se abre una ventana. */
const OPEN = [0.15, 0.4, 0.7, 0.9, 1] as const;
/** Pasos del guion. */
const CORD_GROW = 14;
const SIGN_AT = CORD_GROW;
const CONNECT_AT = SIGN_AT + 14;
const PACKET_RUN = 28;
const PACKET_GAP = 4;
const ZIP_RUN = 12;
const PRESS_AT = 5;
const PRESS_LEN = 3;
const SNAP = 7;
const SAG_AT = 3;
const PUFF_EVERY = 3;
const PUFF_LIFE = 16;
/** Segundos hasta ocultar el conjunto tras cada desenlace. */
const AFTER_SUCCESS = 5.6;
const AFTER_FAILURE = 6;
const AFTER_CALM = 3;
const GRAVITY = 4.2;
/** Rejilla de «celdas de carácter» a la que se ajustan los bloques de las ráfagas. */
const CELL = 0.05;
/** Altura total que libra el conjunto sobre el ancla (marca «?»): letrero, antenas y ráfaga. */
const CLEARANCE = BASE_Y + (SIGN.y + SIGN.h / 2 + 0.55) * S;

/** Máscaras de LED en el orden HS AA CD OH RD SD TR MR. */
const LED = { HS: 1, AA: 2, CD: 4, OH: 8, RD: 16, SD: 32, TR: 64, MR: 128 } as const;

/** Pieza que cae a pasos con la gravedad y se queda tendida al tocar el módem o el escritorio. */
interface Faller {
  obj: ThreeNs.Object3D;
  v: Vec3;
  spin: number;
  rest: boolean;
}

/** @returns `true` si el sistema pide movimiento reducido (sin `window`, como en las pruebas, `false`). */
function prefersCalm(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Ajusta un valor a la rejilla de celdas. */
function snap(v: number): number {
  return Math.round(v / CELL) * CELL;
}

/** Acota `u` a [0, 1]. */
function clamp01(u: number): number {
  return Math.min(1, Math.max(0, u));
}

/**
 * Monta la subida a la BBS del Ship it de Turbo.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control del Ship it con el contrato de `RocketFx`.
 */
export function createTurboRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    bag.push(o);
    return o;
  };
  const calm = prefersCalm();
  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);
  const r = buildTurboRig(THREE, own);
  r.rig.scale.setScalar(S);
  r.rig.position.y = BASE_Y;
  root.add(r.rig);

  const m4 = new THREE.Matrix4();
  const tmp = new THREE.Vector3();
  const signOrigin = new THREE.Vector3(SIGN.x, SIGN.y + SIGN.h / 2 + 0.15, SIGN.z + 0.05);
  const breakAt = r.path.getPoint(CORD_SPLIT, new THREE.Vector3());
  const packetU = r.packets.map(() => -1);
  const fallers: Faller[] = r.packets.map((obj) => ({ obj, v: new THREE.Vector3(), spin: 0, rest: false }));

  let phase: RocketPhase = 'idle';
  let age = 0;
  let acc = 0;
  let tick = 0;

  /** Enciende los LED de la máscara (rojo claro) y apaga el resto. */
  const leds = (mask: number): void => {
    r.leds.forEach((mat, i) => mat.color.setHex(mask & (1 << i) ? VGA.lred : VGA.dgray));
  };

  /** Muestra la fracción [a, b] de un tramo de cordón. */
  const cordShow = (mesh: ThreeNs.Mesh, a: number, b: number): void => {
    const s = Math.round(clamp01(a) * CORD_SEGS);
    const e = Math.round(clamp01(b) * CORD_SEGS);
    mesh.visible = e > s;
    mesh.geometry.setDrawRange((s * CORD_INDEX) / CORD_SEGS, ((e - s) * CORD_INDEX) / CORD_SEGS);
  };

  /** Cordón entero hasta el punto `u` del eje (0 = nada, 1 = hasta la BBS). */
  const cordTo = (u: number): void => {
    cordShow(r.cordLow, 0, u / CORD_SPLIT);
    cordShow(r.cordHigh, 0, (u - CORD_SPLIT) / (1 - CORD_SPLIT));
  };

  /** Abre una ventana a pasos (`n` = paso de apertura; negativo = cerrada). */
  const open = (obj: ThreeNs.Object3D, n: number): void => {
    obj.visible = n >= 0;
    const s = OPEN[Math.min(OPEN.length - 1, Math.max(0, n))];
    obj.scale.set(s, s, 1);
  };

  /** Pinta el diálogo. */
  const dialog = (mode: DialogMode, k: number): void => r.dialogScreen?.paint(mode, k);

  /** Pinta el letrero. */
  const sign = (mode: SignMode, k: number): void => r.signScreen?.paint(mode, k);

  /** Botón 3D: rótulo, foco y hundido (la cara se posa sobre su sombra, como en Turbo Vision). */
  const button = (label: 'OK' | 'ABORTA' | 'SI' | null, focus = false, pressed = false): void => {
    r.button.group.visible = label !== null;
    if (!label) return;
    r.button.screen?.paint(label, focus ? 1 : 0);
    r.button.face.position.set(pressed ? 0.035 : 0, pressed ? -0.035 : 0, 0);
    r.button.shadow.visible = !pressed;
  };

  /** Coloca el paquete `i` sobre el eje del cordón, o lo esconde si `u` cae fuera. */
  const packetAt = (i: number, u: number): void => {
    packetU[i] = u;
    const p = r.packets[i];
    p.visible = u >= 0 && u <= 1;
    if (!p.visible) return;
    r.path.getPoint(u, p.position);
    p.position.set(snap(p.position.x), snap(p.position.y), p.position.z + 0.06);
    p.rotation.set(0, 0, 0);
  };

  /** Esconde las ráfagas y el humo. */
  const hideFx = (): void => {
    r.burst.visible = false;
    r.sparks.visible = false;
    for (const p of r.puffs) p.visible = false;
  };

  /** Vuelve todo a la pose de partida (cordón recogido, BBS sin contestar, sin paquetes). */
  const resetAll = (): void => {
    open(r.dialog, OPEN.length - 1);
    open(r.sign, -1);
    r.sign.position.set(SIGN.x, SIGN.y, SIGN.z);
    r.sign.rotation.set(0, 0, 0);
    r.modem.position.x = 0.3;
    cordTo(0);
    button(null);
    r.zip.visible = false;
    hideFx();
    for (let i = 0; i < PACKETS; i += 1) {
      packetAt(i, -1);
      (r.packets[i].children[0] as ThreeNs.Mesh).material = r.liveMat;
      fallers[i].rest = false;
    }
    leds(0);
  };

  /** Línea abierta: cordón entero y letrero en su sitio. */
  const lineUp = (): void => {
    cordTo(1);
    open(r.sign, OPEN.length - 1);
  };

  /** Preparar: el diálogo se abre con el menú Compile y el módem hace el autotest de sus LED. */
  function stepPreparing(k: number): void {
    open(r.dialog, k);
    dialog('menu', k);
    leds(k < 16 ? LED.MR | (1 << (k % 8)) : LED.MR | LED.TR);
  }

  /** Verificar: compila, descuelga, el cordón trepa y la BBS contesta. */
  function stepChecking(k: number): void {
    dialog('compile', k);
    button('ABORTA');
    cordTo(k / CORD_GROW);
    open(r.sign, k - SIGN_AT);
    if (k >= SIGN_AT) sign(k >= CONNECT_AT ? 'connect' : 'ring', k);
    const dialing = k < SIGN_AT && k % 2 === 0 ? LED.AA : 0;
    leds(LED.MR | LED.TR | LED.OH | LED.HS | dialing | (k >= CONNECT_AT ? LED.CD : 0));
  }

  /** Desplegar: subida ZMODEM con los paquetes trepando por el cordón. */
  function stepDeploying(k: number): void {
    lineUp();
    dialog('upload', k);
    button('ABORTA');
    sign('recv', k);
    for (let i = 0; i < PACKETS; i += 1) packetAt(i, ((k + i * PACKET_GAP) % PACKET_RUN) / PACKET_RUN);
    leds(LED.MR | LED.TR | LED.OH | LED.CD | LED.HS | (k % 2 === 0 ? LED.SD : 0) | (k % 3 === 0 ? LED.RD : 0));
  }

  /** Coloca la ráfaga ANSI: bloques en abanico desde la BBS, con gravedad y ajustados a la rejilla. */
  function placeBurst(j: number): void {
    // Dos tandas: la segunda sale cuatro pasos después, como un segundo cohete de la intro de la BBS.
    r.burst.visible = j < 34;
    for (let i = 0; i < BURST; i += 1) {
      const jj = i % 2 === 0 ? j : j - 4;
      const t = Math.max(0, jj) * TICK;
      const fade = clamp01(1 - jj / 28);
      const a = (i / BURST) * Math.PI * 2 + rand(i) * 0.5;
      const speed = 1.5 + rand(i * 5.1) * 1.6;
      const vx = Math.cos(a) * speed;
      const vy = 1.2 + Math.sin(a) * speed * 0.7;
      const vz = 0.2 + rand(i * 2.3) * 0.6;
      tmp.set(snap(signOrigin.x + vx * t), snap(signOrigin.y + vy * t - 0.5 * GRAVITY * t * t), signOrigin.z + vz * t);
      const s = jj >= 0 && rand(i * 9.7) < fade ? 1 : 0.001;
      r.burst.setMatrixAt(i, m4.makeScale(s, s, s).setPosition(tmp));
    }
    r.burst.instanceMatrix.needsUpdate = true;
  }

  /** Éxito: el ZIP sube, la BBS celebra con bloques ANSI y el botón OK se hunde. */
  function stepSuccess(k: number): void {
    dialog('done', k);
    button('OK', true, k >= PRESS_AT && k < PRESS_AT + PRESS_LEN);
    for (let i = 0; i < PACKETS; i += 1) {
      if (packetU[i] < 0) continue;
      const next = packetU[i] + 1 / PACKET_RUN;
      packetAt(i, next > 1 ? -1 : next);
    }
    r.zip.visible = k < ZIP_RUN;
    if (r.zip.visible) {
      r.path.getPoint(k / ZIP_RUN, r.zip.position);
      r.zip.position.set(snap(r.zip.position.x), snap(r.zip.position.y), r.zip.position.z + 0.1);
    }
    sign(k >= ZIP_RUN ? 'ok' : 'recv', k);
    if (k >= ZIP_RUN) placeBurst(k - ZIP_RUN);
    const line = k < ZIP_RUN + 8 ? LED.OH | LED.CD | (k % 2 === 0 ? LED.SD : 0) : 0;
    leds(LED.MR | LED.TR | LED.HS | line);
  }

  /** Arranca la caída de un paquete desde donde esté (o desde el cordón si no viajaba). */
  function dropPacket(i: number): void {
    const f = fallers[i];
    if (packetU[i] < 0) packetAt(i, (i + 1) / (PACKETS + 1));
    f.v.set((rand(i * 4.1) - 0.5) * 1.6, 0.6 + rand(i) * 0.8, 0.5 + rand(i * 1.9) * 0.6);
    f.spin = (rand(i * 7.3) - 0.5) * 3;
    f.rest = false;
    (f.obj.children[0] as ThreeNs.Mesh).material = r.deadMat;
  }

  /** Un paso de caída: gravedad, giro y reposo tendido sobre el módem o el escritorio. */
  function fall(f: Faller, i: number): void {
    if (f.rest || !f.obj.visible) return;
    f.v.y -= GRAVITY * TICK;
    f.obj.position.addScaledVector(f.v, TICK);
    f.obj.rotation.z += f.spin * TICK * 4;
    f.obj.rotation.x += f.spin * TICK * 3;
    const floor = floorAt(f.obj.position.x, f.obj.position.z);
    if (floor < 0) {
      // Fuera del escritorio: se mete hacia dentro para que los restos queden a la vista sobre el puesto.
      f.obj.position.x *= 0.8;
      f.obj.position.z = Math.min(f.obj.position.z, 0.4);
      f.v.x *= 0.5;
      f.v.z = Math.min(f.v.z, 0);
      return;
    }
    if (f.obj.position.y > floor + PACKET / 2) return;
    f.obj.position.y = floor + PACKET / 2;
    f.obj.rotation.set(0, rand(i * 3.3) * 1.2 - 0.6, 0);
    f.rest = true;
  }

  /** Chispas del corte del cordón: estallido corto ajustado a la rejilla. */
  function placeSparks(k: number): void {
    r.sparks.visible = k < 6;
    if (!r.sparks.visible) return;
    const t = k * TICK;
    for (let i = 0; i < SPARKS; i += 1) {
      const a = (i / SPARKS) * Math.PI * 2;
      tmp.set(snap(breakAt.x + Math.cos(a) * 1.4 * t), snap(breakAt.y + Math.sin(a) * 1.4 * t - GRAVITY * t * t * 0.5), breakAt.z + 0.1);
      r.sparks.setMatrixAt(i, m4.makeTranslation(tmp.x, tmp.y, tmp.z));
    }
    r.sparks.instanceMatrix.needsUpdate = true;
  }

  /** Humo del módem: bocanadas que suben a saltos, crecen y se renuevan. */
  function placePuffs(k: number): void {
    r.puffs.forEach((p, i) => {
      const j = (k - i * PUFF_EVERY) % PUFF_LIFE;
      p.visible = k >= i * PUFF_EVERY && j < PUFF_LIFE - 2;
      if (!p.visible) return;
      p.position.set(snap(0.5 + (rand(i) - 0.5) * 0.2 + j * 0.012), snap(DESK_TOP + 0.2 + j * 0.06), 0.2);
      p.scale.setScalar(0.6 + j * 0.07);
    });
  }

  /** Fallo: NO CARRIER, el cordón se parte, los paquetes caen corruptos y el módem humea. */
  function stepFailure(k: number): void {
    dialog('fail', k);
    button(null);
    if (k === 0) for (let i = 0; i < PACKETS; i += 1) dropPacket(i);
    else for (let i = 0; i < PACKETS; i += 1) fall(fallers[i], i);
    const u = clamp01(k / SNAP);
    cordShow(r.cordLow, 0, 1 - u);
    cordShow(r.cordHigh, u, 1);
    placeSparks(k);
    sign('dead', k);
    if (k >= SAG_AT) {
      const sag = Math.min(1, (k - SAG_AT) / 4);
      r.sign.rotation.z = -0.32 * sag + (k % 4 === 0 ? 0.03 : 0);
      r.sign.position.y = SIGN.y - 0.22 * sag;
    }
    r.modem.position.x = 0.3 + (k < 8 && k % 2 === 0 ? 0.015 : 0);
    placePuffs(k);
    leds(k < 2 ? 0xff : k % 2 === 0 ? LED.HS : 0);
  }

  /** Sin confirmar: el diálogo pregunta y espera tecla con la línea abierta. */
  function stepUnconfirmed(k: number): void {
    lineUp();
    dialog('ask', k);
    button('SI', (k >> 2) % 2 === 0);
    sign('idle', k);
    leds(LED.MR | LED.TR | LED.CD | ((k >> 2) % 2 === 0 ? LED.OH : 0));
  }

  /** Pose del paso actual según la fase. */
  function step(): void {
    if (phase === 'preparing') stepPreparing(tick);
    else if (phase === 'checking') stepChecking(tick);
    else if (phase === 'deploying') stepDeploying(tick);
    else if (phase === 'success') stepSuccess(tick);
    else if (phase === 'failure') stepFailure(tick);
    else if (phase === 'unconfirmed') stepUnconfirmed(tick);
  }

  /** Avanza `n` pasos de golpe (movimiento reducido: se ve la pose final sin animación). */
  function skip(n: number): void {
    for (let i = 0; i < n; i += 1) {
      tick += 1;
      step();
    }
  }

  /** Prepara un desenlace: ventanas abiertas y línea tendida, conservando los paquetes en vuelo. */
  function armOutcome(): void {
    open(r.dialog, OPEN.length - 1);
    lineUp();
    r.zip.visible = false;
    hideFx();
  }

  /** Movimiento reducido: salta a la pose final de la fase recién empezada. */
  function settleCalm(): void {
    if (phase === 'preparing') skip(OPEN.length + 16);
    else if (phase === 'checking') skip(CONNECT_AT + 2);
    else if (phase === 'failure') skip(40);
    else if (phase === 'success') {
      for (let i = 0; i < PACKETS; i += 1) packetAt(i, -1);
      r.zip.visible = false;
      sign('ok', 0);
    }
  }

  return {
    clearance: CLEARANCE,
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        phase = 'idle';
        root.visible = false;
        resetAll();
        return;
      }
      root.position.set(opts.x, opts.y, opts.z);
      if (opts.phase === phase) return;
      const prev = phase;
      phase = opts.phase;
      root.visible = true;
      age = 0;
      acc = 0;
      tick = 0;
      if (phase === 'success' || phase === 'failure') {
        if (prev === 'idle') resetAll();
        armOutcome();
      } else {
        resetAll();
      }
      step();
      if (calm) settleCalm();
    },
    frame(dt) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      if (!calm) {
        acc += dt;
        for (let n = 0; acc >= TICK && n < 40; n += 1) {
          acc -= TICK;
          tick += 1;
          step();
        }
      }
      const after = calm ? AFTER_CALM : phase === 'success' ? AFTER_SUCCESS : AFTER_FAILURE;
      if ((phase === 'success' || phase === 'failure') && age > after) root.visible = false;
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
