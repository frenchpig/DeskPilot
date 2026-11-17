/**
 * Ship it de la piel Gurú: no despega un cohete, se hace un DiskCopy. Sobre la pila de disquetes de la torre se monta
 * un puesto Amiga (caja de disquetes, Amiga 500, monitor 1084S, indicador de llenado y ratón). Preparar = el disquete
 * maestro «RELEASE» baja y entra en la disquetera mientras el Workbench abre DiskCopy con sus rectángulos de zoom;
 * verificar = lee pistas (barra de bloques, LED, el indicador se llena y la máquina tiembla con cada clic); desplegar =
 * escribe: el maestro sale expulsado, sube agrandándose como un sprite y DiskCopy imprime ocho copias en corro;
 * éxito = el maestro sube con su estela de sprites y las copias salen disparadas en abanico (el release repartido
 * por el mundo, como el intercambio de discos de la época); fallo = Guru Meditation en pantalla: el maestro se
 * parte (dos carcasas, la ventanilla y el disco magnético) y los restos y las copias caen sobre el puesto; sin
 * confirmar = el disco queda medio expulsado, el requester pide el volumen y flota la nube «Zz». Todo avanza a pasos
 * (8 por segundo), como redibujaba el Amiga.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import { TRACK_BLOCKS, type ScreenMode } from './rocket-art.ts';
import { AMIGA_BOX, COPIES, DISK_T, LID_HD, LID_HW, MONITOR_BOX, SLOT, TOP, buildRig, createKit, type Own } from './rocket-build.ts';
import { GURU, STEPS_PER_SEC, rand } from './world-tex.ts';

type Three = typeof ThreeNs;
type Vec3 = ThreeNs.Vector3;

/** Escala del puesto respecto a sus medidas de diseño. */
const S = 1.2;
/** Pie de la caja respecto al ancla (el ancla queda un pelo por encima del disquete de arriba). */
const BASE_Y = -0.03;
/** Duración de un paso. */
const TICK = 1 / STEPS_PER_SEC;
/** Punto donde flota el maestro tras la expulsión, y su tamaño de sprite ampliado. */
const HOVER = { x: 0.06, y: TOP + 0.98, z: 0.04 } as const;
const HOVER_SCALE = 1.8;
const COPY_SCALE = 1.25;
const RING_R = 0.66;
/** Pasos del guion. */
const DESCEND = 6;
const SLIDE = 4;
const EJECT = 4;
const RISE = 6;
const COPY_EVERY = 3;
const SPLIT_AT = 4;
/** Segundos hasta ocultar el conjunto tras cada desenlace. */
const AFTER_SUCCESS = 5.2;
const AFTER_FAILURE = 5.6;
const AFTER_CALM = 3;
const GRAVITY = 3.6;
/** Altura total que libra el conjunto sobre el ancla (marca «?»). */
const CLEARANCE = BASE_Y + (HOVER.y + 0.3) * S;

/** Pieza que cae con la gravedad y se queda tendida al tocar la caja, el Amiga o el monitor. */
interface Faller {
  obj: ThreeNs.Object3D;
  v: Vec3;
  w: Vec3;
  /** Distancia del origen de la pieza al suelo cuando reposa. */
  half: number;
  rest: boolean;
}

/** @returns `true` si el sistema pide movimiento reducido (sin `window`, como en las pruebas, `false`). */
function prefersCalm(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Interpolación lineal con `u` acotado a [0, 1]. */
function mix(a: number, b: number, u: number): number {
  return a + (b - a) * Math.min(1, Math.max(0, u));
}

/**
 * Altura del suelo bajo (x, z) en coordenadas del puesto: techo del monitor, del Amiga, de la tapa o el vacío.
 *
 * @returns altura de apoyo; negativa si el punto cae fuera de la caja.
 */
function floorAt(x: number, z: number): number {
  const inside = (b: { x0: number; x1: number; z0: number; z1: number }): boolean => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
  if (inside(MONITOR_BOX)) return MONITOR_BOX.top;
  // Cuña del Amiga: de 0,13 detrás (con teclas) a 0,07 delante.
  if (inside(AMIGA_BOX)) return AMIGA_BOX.top + 0.05 - 0.06 * (z / AMIGA_BOX.z1);
  if (Math.abs(x) < LID_HW && Math.abs(z) < LID_HD) return TOP;
  return -9;
}

/**
 * Monta el DiskCopy del Ship it de Gurú.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control del Ship it con el contrato de `RocketFx`.
 */
export function createGuruRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    bag.push(o);
    return o;
  };
  const calm = prefersCalm();
  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);
  const rig = buildRig(createKit(THREE, own));
  rig.rig.scale.setScalar(S);
  rig.rig.position.y = BASE_Y;
  root.add(rig.rig);

  const { master, debris, copies, ghosts, zooms, zoomRoot, cloud } = rig;
  const pos = new THREE.Vector3();
  const startAt = new THREE.Vector3();
  const faller = (obj: ThreeNs.Object3D, half: number): Faller => ({ obj, v: new THREE.Vector3(), w: new THREE.Vector3(), half, rest: false });
  const fallers: Faller[] = [
    faller(debris.top, 0),
    faller(debris.bottom, 0),
    faller(debris.shutter, 0),
    faller(debris.cookie, 0),
    ...copies.map((c) => faller(c.group, (DISK_T / 2) * COPY_SCALE)),
  ];

  let phase: RocketPhase = 'idle';
  let age = 0;
  let acc = 0;
  let tick = 0;
  let ringRot = 0;
  let fromHover = false;
  let split = false;

  /** Pinta la pantalla del monitor (sin lienzo, como en las pruebas, no hace nada). */
  const paint = (mode: ScreenMode, k: number, blink: number): void => rig.screen?.paint(mode, k, blink);

  /** Coloca el relleno del indicador (0..1) y su color. */
  const gauge = (fill: number, color: number): void => {
    rig.gaugeFill.scale.y = Math.max(0.001, Math.min(1, fill)) * 0.55;
    rig.gaugeMat.color.setHex(color);
  };

  /** Enciende los LED: alimentación, disquetera y monitor. */
  const leds = (power: number, drive: number, monitor: number = GURU.orange): void => {
    rig.powerLed.color.setHex(power);
    rig.driveLed.color.setHex(drive);
    rig.monitorLed.color.setHex(monitor);
  };

  /** Posa el maestro entero. */
  const poseMaster = (x: number, y: number, z: number, scale: number, spin: number): void => {
    master.group.visible = true;
    master.group.position.set(x, y, z);
    master.group.scale.setScalar(scale);
    master.group.rotation.set(0, spin, 0);
  };

  /** Vuelve todo a la pose de reposo (el maestro guardado, sin restos, copias ni efectos). */
  function resetAll(): void {
    master.group.visible = false;
    master.group.rotation.set(0, 0, 0);
    master.group.scale.setScalar(1);
    master.face.map = rig.faceTex[0];
    for (const f of fallers) {
      f.obj.visible = false;
      f.rest = false;
      f.obj.rotation.set(0, 0, 0);
    }
    for (const c of copies) {
      c.flash.visible = false;
      c.body.visible = true;
      c.group.scale.setScalar(COPY_SCALE);
    }
    for (const g of ghosts) g.visible = false;
    for (const z of zooms) z.visible = false;
    cloud.visible = false;
    rig.amiga.position.set(0, 0, 0);
    ringRot = 0;
    split = false;
    fromHover = false;
    gauge(0, GURU.orange);
    leds(GURU.white, GURU.black);
    paint('wb', 0, 0);
  }

  /** Posición de la copia `i` en el corro de DiskCopy alrededor del maestro. */
  function ringPos(i: number, rot: number, out: Vec3): Vec3 {
    const a = (i / COPIES) * Math.PI * 2 + rot;
    return out.set(HOVER.x + Math.cos(a) * RING_R, HOVER.y + (i % 2 ? 0.05 : -0.05), HOVER.z + Math.sin(a) * RING_R * 0.85);
  }

  /** Orienta la copia `i` hacia fuera del corro e inclinada para que se lea su etiqueta. */
  function aimCopy(i: number, a: number, spin: number): void {
    const g = copies[i].group;
    g.rotation.set(0, -a + Math.PI / 2 + spin, 0);
    g.rotateX(0.55);
  }

  /** Coloca la copia `i` en el corro. */
  function poseCopy(i: number, rot: number): void {
    const c = copies[i];
    ringPos(i, rot, c.group.position);
    aimCopy(i, (i / COPIES) * Math.PI * 2 + rot, 0);
    c.group.visible = true;
  }

  /** Rectángulos del zoom del Workbench saliendo de la pantalla hacia quien mira (preparar). */
  function zoomFromScreen(k: number): void {
    zoomRoot.position.set(0, TOP + 0.325, 0.02);
    zoomRoot.rotation.set(0, 0, 0);
    zooms.forEach((f, i) => {
      const life = k - i * 2;
      f.visible = life >= 0 && life < 7;
      const w = 0.2 + life * 0.09;
      f.scale.set(w, w * 0.75, 1);
      f.position.set(0, 0, 0.05 + life * 0.08);
    });
  }

  /** Rectángulos del zoom tumbados que se abren desde el maestro al despegar (éxito). */
  function zoomFromHover(k: number): void {
    zoomRoot.position.set(HOVER.x, HOVER.y - 0.05, HOVER.z);
    zoomRoot.rotation.set(-Math.PI / 2, 0, 0);
    zooms.forEach((f, i) => {
      const life = k - i * 2;
      f.visible = life >= 0 && life < 8;
      const w = 0.6 + life * 0.25;
      f.scale.set(w, w, 1);
      f.position.set(0, 0, 0);
    });
  }

  /** Preparar: el maestro baja, entra en la disquetera y el Workbench abre DiskCopy. */
  function stepPreparing(k: number): void {
    const inAt = DESCEND + SLIDE;
    const y = mix(TOP + 0.9, SLOT.y, k / DESCEND);
    const x = mix(SLOT.outX, SLOT.inX, (k - DESCEND) / SLIDE);
    poseMaster(x, y, SLOT.z, 1, 0);
    const loaded = k >= inAt;
    leds(GURU.white, loaded && rand(k * 1.7) > 0.3 ? GURU.orange : GURU.black);
    const zoom = Math.max(0, k - inAt);
    paint('wb', Math.min(4, zoom), 0);
    zoomFromScreen(loaded ? zoom : -99);
  }

  /** Verificar: lee pistas a saltos; LED, indicador y el clic de la disquetera. */
  function stepChecking(k: number): void {
    poseMaster(SLOT.inX, SLOT.y, SLOT.z, 1, 0);
    const blocks = calm ? 8 : Math.floor((k % (TRACK_BLOCKS * 2 + 2)) / 2);
    paint('read', blocks, k % 2);
    gauge(blocks / TRACK_BLOCKS, GURU.orange);
    leds(GURU.white, calm || rand(k * 2.3 + 1) > 0.35 ? GURU.orange : GURU.black);
    rig.amiga.position.set(calm || k % 4 !== 1 ? 0 : 0.003, calm ? 0 : (k % 2) * 0.004, 0);
  }

  /** Desplegar: expulsa el maestro, lo sube agrandado y DiskCopy imprime las copias en corro. */
  function stepDeploying(k: number): void {
    rig.amiga.position.set(0, 0, 0);
    const up = (k - EJECT) / RISE;
    const ejecting = k < EJECT;
    const x = ejecting ? mix(SLOT.inX, SLOT.outX, k / EJECT) : mix(SLOT.outX, HOVER.x, up);
    const y = ejecting ? SLOT.y : mix(SLOT.y, HOVER.y, up);
    const z = ejecting ? SLOT.z : mix(SLOT.z, HOVER.z, up);
    const scale = ejecting ? 1 : 1 + Math.round(mix(0, HOVER_SCALE - 1, up) * 5) / 5;
    const since = k - EJECT - RISE;
    const hovering = since >= 0;
    poseMaster(x, y + (hovering && (k >> 1) % 2 ? 0.02 : 0), z, scale, hovering ? since * (Math.PI / 8) : 0);
    leds(GURU.white, ejecting ? GURU.orange : GURU.black);
    ringRot = hovering ? since * (Math.PI / 48) : 0;
    const born = hovering ? Math.min(COPIES, Math.floor(since / COPY_EVERY) + 1) : 0;
    copies.forEach((c, i) => {
      if (i >= born) {
        c.group.visible = false;
        return;
      }
      poseCopy(i, ringRot);
      const fresh = since - i * COPY_EVERY < 2;
      c.flash.visible = fresh;
      c.body.visible = !fresh;
    });
    paint('write', Math.min(TRACK_BLOCKS, Math.floor(k / 2)), k % 2);
    gauge(1, (k >> 2) % 2 ? GURU.white : GURU.orange);
  }

  /** Altura del maestro `k` pasos después de despegar. */
  const climb = (k: number): number => HOVER.y + 0.05 * k + 0.012 * k * k;

  /** Éxito: el maestro sube con su estela de sprites y las copias salen en abanico. */
  function stepSuccess(k: number): void {
    paint('done', 0, (k >> 2) % 2);
    gauge(1, (k >> 1) % 2 ? GURU.white : GURU.orange);
    leds(GURU.white, GURU.black);
    const y = climb(k);
    const flying = y < HOVER.y + 10;
    if (flying) poseMaster(HOVER.x, y, HOVER.z, HOVER_SCALE, k * (Math.PI / 4));
    else master.group.visible = false;
    ghosts.forEach((g, j) => {
      const back = k - (j + 1);
      g.visible = flying && back >= 0;
      g.position.set(HOVER.x, climb(back) - (DISK_T / 2) * HOVER_SCALE, HOVER.z);
      g.rotation.set(0, back * (Math.PI / 4), 0);
      g.scale.setScalar(HOVER_SCALE * (1 - (j + 1) * 0.08));
    });
    copies.forEach((c, i) => {
      const a = (i / COPIES) * Math.PI * 2 + ringRot;
      const r = 0.12 * k + 0.008 * k * k;
      ringPos(i, ringRot, c.group.position);
      c.group.position.x += Math.cos(a) * r;
      c.group.position.z += Math.sin(a) * r * 0.85;
      c.group.position.y += 0.07 * k - 0.0006 * k * k;
      aimCopy(i, a, k * (Math.PI / 4));
      c.group.visible = r < 7;
      c.flash.visible = k < 2;
      c.body.visible = k >= 2;
    });
    zoomFromHover(k);
  }

  /** Separa el maestro en sus piezas y suelta las copias del corro. */
  function armSplit(): void {
    split = true;
    master.group.visible = false;
    master.face.map = rig.faceTex[1];
    const scale = master.group.scale.x;
    pos.copy(master.group.position);
    // Velocidad (x, y, z), desfase vertical y giro de cada pieza: carcasa de arriba, de abajo, ventanilla y disco.
    const kick: [number, number, number, number, number, number][] = [
      [0.3, 1.3, 0.1, 0.012, 7, 0],
      [-0.35, 0.5, -0.02, -0.012, -5, 0],
      [0.32, 1.9, 0.12, 0.03, 13, 0.004],
      [-0.1, 0.9, 0.18, 0, 9, 0.005],
    ];
    kick.forEach(([vx, vy, vz, dy, w, half], i) => {
      const f = fallers[i];
      f.obj.visible = true;
      f.obj.position.set(pos.x, pos.y + dy * scale, pos.z);
      f.obj.scale.setScalar(scale);
      f.obj.rotation.set(0, master.group.rotation.y, 0);
      f.v.set(vx, vy, vz);
      f.w.set(w * 0.6, w * 0.3, w);
      f.half = half * scale;
      f.rest = false;
    });
    copies.forEach((c, i) => {
      const f = fallers[4 + i];
      f.rest = false;
      if (!c.group.visible) return;
      c.flash.visible = false;
      c.body.visible = true;
      // Hacia dentro: que la mayoría acabe sobre el puesto y no fuera de la caja.
      f.v.set(-c.group.position.x * 0.55 + (rand(i * 3.1) - 0.5) * 0.2, 0.4 + rand(i * 1.3) * 0.5, -c.group.position.z * 0.7);
      f.w.set(5 + rand(i) * 6, 3, 4 + rand(i + 2) * 5);
    });
  }

  /** Integra una pieza un paso: cae, gira y se tiende al tocar suelo; se pierde si cae fuera de la caja. */
  function fall(f: Faller): void {
    if (f.rest || !f.obj.visible) return;
    f.v.y -= GRAVITY * TICK;
    f.obj.position.addScaledVector(f.v, TICK);
    f.obj.rotation.x += f.w.x * TICK;
    f.obj.rotation.y += f.w.y * TICK;
    f.obj.rotation.z += f.w.z * TICK;
    const floor = floorAt(f.obj.position.x, f.obj.position.z);
    if (f.v.y >= 0 || f.obj.position.y - f.half > floor) return;
    if (floor < 0) {
      f.obj.visible = f.obj.position.y > -3;
      return;
    }
    f.obj.position.y = floor + f.half;
    f.obj.rotation.set(0, f.obj.rotation.y, 0);
    f.rest = true;
  }

  /** Fallo: Guru Meditation; el maestro se sacude, se parte y sus restos y las copias caen sobre el puesto. */
  function stepFailure(k: number): void {
    paint('guru', 0, calm ? 1 : Math.floor(age * 1.5) % 2);
    leds((k >> 2) % 2 ? GURU.red : GURU.black, GURU.red, GURU.red);
    gauge(Math.max(0.12, 1 - k * 0.09), GURU.red);
    rig.amiga.position.set(0, 0, 0);
    if (!split && k < SPLIT_AT) {
      const shake = k % 2 ? 1 : -1;
      master.group.visible = true;
      master.group.position.set(startAt.x + shake * 0.015, startAt.y + (fromHover ? 0 : 0.03 * k), startAt.z);
      master.group.rotation.set(shake * 0.18, master.group.rotation.y, -shake * 0.12);
      for (const c of copies) if (c.group.visible) c.group.rotateZ(shake * 0.1);
      return;
    }
    if (!split) armSplit();
    for (const f of fallers) fall(f);
  }

  /** Sin confirmar: el disco queda medio fuera, el requester pide el volumen y flota la nube de ocupado. */
  function stepUnconfirmed(k: number): void {
    poseMaster(SLOT.inX + (SLOT.outX - SLOT.inX) * 0.55, SLOT.y, SLOT.z, 1, 0);
    const slow = (k >> 2) % 2;
    paint('insert', 0, slow);
    leds(GURU.white, slow ? GURU.orange : GURU.black);
    gauge(0.5, slow ? GURU.orange : GURU.white);
    cloud.visible = true;
    cloud.position.set(0.48, TOP + 0.66 + slow * 0.03, -0.06);
    cloud.rotation.set(0, -0.35, 0);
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

  /** Prepara un desenlace partiendo de donde quedó el maestro. */
  function armOutcome(success: boolean): void {
    for (const z of zooms) z.visible = false;
    cloud.visible = false;
    fromHover = master.group.visible && master.group.position.y > SLOT.y + 0.3;
    if (success) {
      for (let i = 0; i < COPIES; i += 1) poseCopy(i, ringRot);
      return;
    }
    if (fromHover) {
      startAt.copy(master.group.position);
      return;
    }
    for (const c of copies) c.group.visible = false;
    master.group.scale.setScalar(1);
    startAt.set(SLOT.outX, SLOT.y, SLOT.z);
  }

  /** Movimiento reducido: salta a la pose final de la fase recién empezada. */
  function settleCalm(): void {
    if (phase === 'preparing') skip(DESCEND + SLIDE + 4);
    else if (phase === 'deploying') skip(EJECT + RISE + COPIES * COPY_EVERY + 2);
    else if (phase === 'failure') skip(40);
    else if (phase === 'success') {
      master.group.visible = false;
      for (const c of copies) c.group.visible = false;
      for (const z of zooms) z.visible = false;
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
        armOutcome(phase === 'success');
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
