/**
 * Ship it de la piel Pestaña Amarilla: en BeOS no se lanza un cohete, se arrastra la ventana a otro escritorio. Sobre la
 * torre se monta la Deskbar tumbada (menú Be, bandeja con reloj, LED de Pulse y una BeBox con sus columnas de luces) y
 * en ella abre la ventana de instalación del paquete, con pestaña amarilla, lista de archivos y barra de estado.
 *
 * - preparing: la Deskbar y la ventana se abren a saltos; el puntero entra y hace clic en la pestaña.
 * - checking: el Tracker selecciona la ventana (esquinas azules) y la fila de selección baja archivo por archivo
 *   marcándolos en verde; la barra de estado avanza a bloques y la BeBox mide la carga.
 * - deploying: aparece el applet Workspaces en lo alto; el puntero arrastra la ventana por la pestaña dejando siluetas
 *   de arrastre, y un hilo de cuentas (un hilo por tarea) la une con su escritorio de destino, que parpadea.
 * - success: la barra se llena en verde, la ventana encoge y vuela por el hilo hasta encajar en su celda; el escritorio
 *   destella, suelta confeti de pestañas, la rejilla recorre los escritorios y el applet se pliega.
 * - failure: la ventana se cuelga (pestaña roja, tiembla) y se desmonta en sus widgets, que caen y quedan tendidos sobre
 *   la Deskbar entre píxeles de humo; el hilo se rompe, el applet se apaga en rojo y salta la alerta del Debugger.
 * - unconfirmed: la ventana queda suspendida a medio arrastre, el hilo se destensa, la pestaña y la celda parpadean en
 *   ámbar y la barra de estado gira sin avanzar (la escena pone la «?»).
 *
 * Con `prefers-reduced-motion` no hay temblores, siluetas ni partículas: cada fase muestra su pose final.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import {
  BEADS, CONFETTI, DESK_TOP, GHOSTS, GRAB, LEDS, LINES, METER_ROWS, SEGS, SMOKE, TAB, THREAD_PTS, WIN, WS, WS_TARGET,
  buildAlert, buildDeskbar, buildFx, buildGhosts, buildPointer, buildThread, buildWindow, buildWorkspaces, buildZoomRects, createKit, lineY, type Own,
} from './rocket-build.ts';
import { BE } from './world-palette.ts';
import { ledColor, litCells, rand, threadLevel } from './world-tone.ts';

type Three = typeof ThreeNs;

/** Giro del conjunto hacia la cámara del Mundo. */
const FACING = 0.22;
/** Escala global del conjunto. */
const SCALE = 1.25;
/** Pose de la ventana a medio arrastre (espacio del conjunto). */
const DRAG = { x: WIN.x + 0.08, y: DESK_TOP + 0.66, z: WIN.z + 0.1 } as const;
const DRAG_TIME = 1.5;
const CRASH_AT = 0.4;
const FLY_START = 0.35;
const FLY_TIME = 0.9;
const GRAVITY = 7;
const AFTER_SUCCESS = 5.8;
const AFTER_FAILURE = 5.4;
const BAR_BLUE = 0x3d7fd8;
const AMBER = 0xffb21e;

const clamp01 = (u: number): number => Math.min(1, Math.max(0, u));
const easeOut = (u: number): number => 1 - (1 - clamp01(u)) ** 3;
const easeInOut = (u: number): number => {
  const v = clamp01(u);
  return v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2;
};
/** Avance en `n` saltos secos (el movimiento de la piel va a pasos, sin resortes). */
const cut = (u: number, n: number): number => Math.ceil(clamp01(u) * n) / n;

/** Reduce movimiento: lo decide el sistema; en Node no hay `window`. */
function prefersCalm(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Partícula de confeti, humo o cuenta suelta. */
interface Bit {
  p: ThreeNs.Vector3;
  v: ThreeNs.Vector3;
  rot: ThreeNs.Euler;
  spin: number;
  size: number;
  age: number;
}

/** Caída balística de un widget hasta quedar tendido. */
interface Fall {
  from: ThreeNs.Vector3;
  to: ThreeNs.Vector3;
  rFrom: ThreeNs.Euler;
  rTo: ThreeNs.Euler;
  spin: ThreeNs.Vector3;
  start: number;
  time: number;
}

/**
 * Monta el arrastre a otro escritorio de la piel Pestaña Amarilla.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control de la animación del Ship it.
 */
export function createPestanaRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    bag.push(o);
    return o;
  };
  const calm = prefersCalm();
  const root = new THREE.Group();
  root.visible = false;
  root.rotation.y = FACING;
  parent.add(root);
  const stage = new THREE.Group();
  stage.scale.setScalar(SCALE);
  root.add(stage);

  const kit = createKit(THREE, own);
  const desk = buildDeskbar(kit);
  const win = buildWindow(kit);
  const ws = buildWorkspaces(kit);
  const ptr = buildPointer(kit);
  const thread = buildThread(kit);
  const ghosts = buildGhosts(kit);
  const alert = buildAlert(kit);
  const fx = buildFx(kit);
  const rects = buildZoomRects(kit, ws.cell.w, ws.cell.h);
  stage.add(desk.group, win.rig, ws.group, ptr.group, ptr.ring, thread.line, thread.beads, alert, fx.confetti, fx.smoke, ...ghosts);
  for (const r of rects) {
    r.group.position.copy(ws.target);
    ws.group.add(r.group);
  }
  alert.rotation.x = -0.22;

  const homes = win.pieces.map((pc) => ({ p: pc.obj.position.clone(), r: pc.obj.rotation.clone() }));
  const falls: Fall[] = win.pieces.map(() => ({
    from: new THREE.Vector3(), to: new THREE.Vector3(), rFrom: new THREE.Euler(), rTo: new THREE.Euler(), spin: new THREE.Vector3(), start: 0, time: 1,
  }));
  const newBit = (): Bit => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), rot: new THREE.Euler(), spin: 0, size: 1, age: 0 });
  const confetti: Bit[] = Array.from({ length: CONFETTI }, newBit);
  const puffs: Bit[] = Array.from({ length: SMOKE }, newBit);
  const loose: Bit[] = Array.from({ length: BEADS }, newBit);
  const ghostAge = ghosts.map(() => 99);

  const rest = new THREE.Vector3(WIN.x, DESK_TOP, WIN.z);
  const drag = new THREE.Vector3(DRAG.x, DRAG.y, DRAG.z);
  const target = ws.target.clone().applyEuler(ws.group.rotation).add(ws.group.position);
  const flyTo = target.clone().add(new THREE.Vector3(0, -(WIN.h / 2) * ws.fit, 0.012));
  const flyFrom = new THREE.Vector3();
  const pointerFrom = new THREE.Vector3(1.3, 1.5, 0.7);
  const crashGrab = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const v3 = new THREE.Vector3();
  const col = new THREE.Color();
  const cOff = new THREE.Color(BE.ledOff);
  const cTrack = new THREE.Color(0xcfcfcf);
  const cDesk = new THREE.Color(BE.desk);
  const confettiColors = [BE.yellow, BE.mint, BE.white, BE.yellowHi, 0x5d8fd0].map((c) => new THREE.Color(c));

  let phase: RocketPhase = 'idle';
  let age = 0;
  let build = 0;
  let wsT = 0;
  let dragK = 0;
  let prog = 0;
  let sag = 0;
  let crashed = false;
  let arrived = false;
  let done = false;
  let ghostClock = 0;
  let ghostNext = 0;

  /** Vuelve todo a su sitio para un nuevo despacho. */
  function restore(): void {
    win.rig.visible = true;
    win.rig.scale.setScalar(1);
    win.rig.rotation.set(0, 0, 0);
    win.rig.position.copy(rest);
    win.pieces.forEach((pc, i) => {
      pc.obj.position.copy(homes[i].p);
      pc.obj.rotation.copy(homes[i].r);
    });
    win.brackets.visible = false;
    win.sel.visible = false;
    for (const tk of win.ticks) tk.visible = false;
    ws.group.visible = false;
    ws.arrived.visible = false;
    ptr.group.visible = true;
    ptr.group.rotation.set(0, 0, 0);
    ptr.ring.visible = false;
    thread.line.visible = false;
    thread.beads.visible = false;
    for (const g of ghosts) g.visible = false;
    ghostAge.fill(99);
    alert.visible = false;
    for (const r of rects) r.group.visible = false;
    fx.confetti.visible = false;
    fx.smoke.visible = false;
    prog = 0;
    dragK = 0;
    sag = 0;
    wsT = 0;
    crashed = false;
    arrived = false;
    done = false;
  }

  /** Arranca el vuelo de la ventana hacia su escritorio. */
  function beginSuccess(): void {
    if (!win.rig.visible) restore();
    flyFrom.copy(win.rig.position);
  }

  /** Prepara el cuelgue: la ventana vuelve a estar entera y a tamaño real donde estaba. */
  function beginFailure(): void {
    if (!win.rig.visible || win.rig.scale.x < 1) {
      win.rig.visible = true;
      win.rig.scale.setScalar(1);
      win.rig.rotation.set(0, 0, 0);
      win.rig.position.copy(dragK > 0.5 ? drag : rest);
      ws.arrived.visible = false;
    }
    crashed = false;
  }

  /** Punto del espacio del conjunto que corresponde a `local` del rig de la ventana. */
  function fromRig(local: ThreeNs.Vector3, out: ThreeNs.Vector3): ThreeNs.Vector3 {
    return out.copy(local).multiply(win.rig.scale).applyEuler(win.rig.rotation).add(win.rig.position);
  }

  /** Desmonta la ventana: cada widget sale en caída balística hacia su sitio sobre la Deskbar. */
  function crash(): void {
    crashed = true;
    win.rig.rotation.set(0, 0, 0);
    fromRig(v1.set(GRAB.x, GRAB.y, GRAB.z), crashGrab);
    const base = win.rig.position;
    win.pieces.forEach((pc, i) => {
      const f = falls[i];
      f.from.copy(pc.obj.position);
      f.rFrom.copy(pc.obj.rotation);
      f.to.set(pc.land[0] - base.x, DESK_TOP + pc.lie + i * 0.002 - base.y, pc.land[1] - base.z);
      const rz = (rand(i * 3.1 + 1) - 0.5) * 1.6;
      if (pc.flat) f.rTo.set(-Math.PI / 2, 0, rz);
      else f.rTo.set(0, 0.8 + rz, 0);
      f.spin.set((rand(i + 2) - 0.5) * 6, (rand(i + 5) - 0.5) * 5, (rand(i + 8) - 0.5) * 7);
      f.start = i * 0.035;
      f.time = 0.5 + rand(i * 1.7) * 0.3;
    });
    win.brackets.visible = false;
    win.sel.visible = false;
    alert.visible = true;
    fromRig(v1.set(0.06, WIN.h * 0.62, 0.12), alert.position);
    thread.line.visible = false;
    if (calm) return;
    fromRig(v1.set(0, WIN.h / 2, 0.05), v2);
    puffs.forEach((b, i) => {
      b.p.set(v2.x + (rand(i * 2.2) - 0.5) * 0.9, v2.y + (rand(i * 3.3) - 0.5) * 0.5, v2.z + (rand(i * 4.1) - 0.5) * 0.3);
      b.v.set((rand(i * 4.4) - 0.5) * 0.35, 0.25 + rand(i * 5.5) * 0.45, (rand(i * 6.6) - 0.5) * 0.25);
      b.size = 0.07 + rand(i * 7.7) * 0.09;
      b.age = -rand(i * 8.8) * 0.6;
      fx.smoke.setColorAt(i, col.setHex(i % 3 === 0 ? 0x4a4a4a : i % 3 === 1 ? 0x8d8d8d : 0xbebebe));
    });
    if (fx.smoke.instanceColor) fx.smoke.instanceColor.needsUpdate = true;
    fx.smoke.visible = true;
    if (thread.beads.visible) {
      loose.forEach((b, i) => {
        thread.beads.getMatrixAt(i, m4);
        b.p.setFromMatrixPosition(m4);
        b.v.set((rand(i * 1.3) - 0.5) * 0.8, rand(i * 2.9) * 0.6, (rand(i * 3.7) - 0.5) * 0.5);
        b.age = 0;
      });
    }
  }

  /** Lanza el confeti de pestañas desde la celda de destino. */
  function burst(): void {
    confetti.forEach((b, i) => {
      const a = rand(i * 3.7 + 1) * Math.PI * 2;
      const s = 0.6 + rand(i * 7.1 + 3) * 1.1;
      b.p.copy(target);
      b.v.set(Math.cos(a) * s, 0.9 + rand(i * 5.3) * 1.4, Math.sin(a) * s * 0.6 + 0.4);
      b.rot.set(rand(i) * 6, rand(i + 9) * 6, rand(i + 4) * 6);
      b.spin = 3 + rand(i * 1.9) * 8;
      b.size = 0.1 + rand(i * 2.3) * 0.07;
      b.age = 0;
      fx.confetti.setColorAt(i, confettiColors[i % confettiColors.length]);
    });
    if (fx.confetti.instanceColor) fx.confetti.instanceColor.needsUpdate = true;
    fx.confetti.visible = true;
  }

  /** Deskbar: se monta a saltos; LED de Pulse, reloj y medidor de la BeBox según la fase. */
  function stepDesk(t: number): void {
    desk.group.scale.y = calm ? 1 : Math.max(0.05, cut(build / 0.35, 4));
    const clock = calm ? 0 : t;
    const fail = phase === 'failure';
    const blinkOn = calm || Math.floor(clock * 3) % 2 === 0;
    for (let i = 0; i < LEDS; i += 1) {
      let c: number = BE.ledOff;
      if (phase === 'preparing') c = calm || i < Math.floor(build * 9) ? BE.ledOn : BE.ledOff;
      else if (phase === 'checking' || phase === 'deploying') c = threadLevel(i, LEDS, clock, 'working') > 0.5 ? ledColor(Math.round((i / (LEDS - 1)) * 4), 5, false) : BE.ledOff;
      else if (phase === 'success') c = (i + Math.floor(clock * 10)) % 3 === 0 ? BE.mint : BE.ledOn;
      else if (fail) c = blinkOn ? BE.ledErr : BE.ledOff;
      else c = (i % 2 === 0) === blinkOn ? BE.ledWarn : BE.ledOff;
      desk.leds.setColorAt(i, col.setHex(c));
    }
    const mode = fail ? 'error' : phase === 'unconfirmed' ? 'waiting' : phase === 'preparing' ? 'active' : 'working';
    for (let c = 0; c < 2; c += 1) {
      const level = phase === 'success' ? 1 : threadLevel(c, 2, clock * (phase === 'deploying' ? 1.6 : 1), mode);
      const on = fail && !blinkOn ? 0 : litCells(level, METER_ROWS);
      for (let r = 0; r < METER_ROWS; r += 1) {
        const lit = r < on;
        desk.meter.setColorAt(c * METER_ROWS + r, lit ? col.setHex(phase === 'success' ? BE.ledOn : ledColor(r, METER_ROWS, fail)) : cOff);
      }
    }
    if (desk.leds.instanceColor) desk.leds.instanceColor.needsUpdate = true;
    if (desk.meter.instanceColor) desk.meter.instanceColor.needsUpdate = true;
    desk.clock.color.setHex(fail ? BE.ledErr : phase === 'unconfirmed' ? BE.ledWarn : BE.ledOn);
  }

  /** Barra de estado de bloques, lista con marcas, fila de selección y colores de pestaña y cliente. */
  function stepWindowDress(t: number): void {
    let want = prog;
    if (phase === 'checking') want = calm ? 5 : Math.min(5, Math.floor(age * 2.2));
    else if (phase === 'deploying') want = calm ? 11 : 5 + Math.min(6, Math.floor(age * 2.6));
    else if (phase === 'success') want = SEGS;
    prog = Math.max(prog, want);
    const chase = Math.floor((calm ? 0 : t) * 8);
    for (let i = 0; i < SEGS; i += 1) {
      let c: ThreeNs.Color = cTrack;
      if (phase === 'unconfirmed') c = (i - chase + 400) % 4 === 0 ? col.setHex(AMBER) : i < prog ? col.setHex(0x9fbde8) : cTrack;
      else if (i < prog) c = col.setHex(phase === 'failure' ? BE.red : phase === 'success' ? BE.ledOn : BAR_BLUE);
      win.bar.setColorAt(i, c);
    }
    if (win.bar.instanceColor) win.bar.instanceColor.needsUpdate = true;

    const checked = phase === 'preparing' ? 0 : phase === 'checking' ? Math.min(LINES, calm ? LINES : Math.floor(age * 2.4)) : LINES;
    win.ticks.forEach((tk, i) => {
      tk.visible = i < checked;
    });
    win.sel.visible = phase === 'checking' && !crashed && checked < LINES;
    win.sel.position.y = lineY(Math.min(LINES - 1, checked));
    win.thumb.position.y = 0.16 - checked * 0.08;
    win.brackets.visible = !crashed && (phase === 'deploying' || (phase === 'checking' && (calm || Math.floor(t * 3) % 2 === 0)));

    let tab: number = BE.yellow;
    if (phase === 'success') tab = BE.mint;
    else if (phase === 'failure') tab = BE.red;
    else if (phase === 'unconfirmed') tab = calm || Math.floor(t * 3) % 2 === 0 ? AMBER : BE.yellow;
    win.tabMat.color.setHex(tab);
    win.tabSide.color.setHex(tab).multiplyScalar(0.62);
    win.client.color.setHex(phase === 'failure' ? 0xffc9c2 : phase === 'success' ? 0xe4faf0 : phase === 'unconfirmed' ? 0xfff3c4 : BE.field);
  }

  /** Pose de la ventana: abrir, arrastrar, quedar suspendida, volar a su celda o colgarse y desmontarse. */
  function stepWindowPose(dt: number, t: number): void {
    const rig = win.rig;
    if (phase === 'success') {
      const u = calm ? 1 : clamp01((age - FLY_START) / FLY_TIME);
      const e = easeInOut(u);
      rig.position.lerpVectors(flyFrom, flyTo, e);
      rig.position.y += Math.sin(Math.PI * u) * 0.3;
      rig.position.z += Math.sin(Math.PI * u) * 0.25;
      rig.scale.setScalar(Math.max(ws.fit, cut(1 - e * (1 - ws.fit), 10)));
      rig.rotation.set(WS.tilt * e, 0, Math.sin(Math.PI * u) * -0.25);
      if (u >= 1 && !arrived) {
        arrived = true;
        rig.visible = false;
        ws.arrived.visible = true;
        if (!calm) burst();
      }
      return;
    }
    if (phase === 'failure') {
      stepCrash(t);
      return;
    }
    const goal = phase === 'deploying' || phase === 'unconfirmed' ? 1 : 0;
    dragK = calm ? goal : goal > dragK ? Math.min(goal, dragK + dt / DRAG_TIME) : Math.max(goal, dragK - dt / 0.6);
    rig.position.lerpVectors(rest, drag, easeInOut(dragK));
    const pop = calm ? 1 : Math.max(0.001, cut((build - 0.3) / 0.4, 4));
    rig.scale.set(pop, pop, 1);
    const sway = calm ? 0 : phase === 'deploying' ? Math.sin(t * 5.3) * 0.03 : phase === 'unconfirmed' ? Math.sin(t * 1.7) * 0.05 : 0;
    rig.rotation.set(0, 0, sway * (dragK > 0 ? 1 : 0));
    if (phase === 'unconfirmed' && !calm) rig.position.y += Math.sin(t * 2.1) * 0.03;
  }

  /** Cuelgue y desmontaje de la ventana en el fallo. */
  function stepCrash(t: number): void {
    const rig = win.rig;
    if (!crashed) {
      const shake = calm ? 0 : 0.025;
      rig.rotation.z = (rand(Math.floor(t * 24)) - 0.5) * shake * 2;
      rig.position.x = (dragK > 0.5 ? drag.x : rest.x) + (rand(Math.floor(t * 30) + 3) - 0.5) * shake;
      if (age >= (calm ? 0 : CRASH_AT)) crash();
      return;
    }
    const since = calm ? 99 : age - CRASH_AT;
    win.pieces.forEach((pc, i) => {
      const f = falls[i];
      const u = clamp01(Math.max(0, since - f.start) / f.time);
      const T = f.time;
      const vy = (f.to.y - f.from.y + (GRAVITY * T * T) / 2) / T;
      const tc = u * T;
      pc.obj.position.set(f.from.x + (f.to.x - f.from.x) * u, f.from.y + vy * tc - (GRAVITY * tc * tc) / 2, f.from.z + (f.to.z - f.from.z) * u);
      const wob = Math.sin(Math.PI * u);
      pc.obj.rotation.set(
        f.rFrom.x + (f.rTo.x - f.rFrom.x) * u + f.spin.x * wob,
        f.rFrom.y + (f.rTo.y - f.rFrom.y) * u + f.spin.y * wob,
        f.rFrom.z + (f.rTo.z - f.rFrom.z) * u + f.spin.z * wob,
      );
    });
    const pop = calm ? 1 : Math.max(0.001, cut(since / 0.3, 3));
    alert.scale.set(pop, pop, 1);
    alert.rotation.z = calm || since > 1.2 ? 0 : Math.sin(since * 40) * 0.012 * (1 - since / 1.2);
  }

  /** Puntero: entra, hace clic, arrastra la pestaña y la suelta (o se queda caído sobre los restos). */
  function stepPointer(t: number): void {
    const g = ptr.group;
    fromRig(v1.set(GRAB.x, GRAB.y, GRAB.z), v2);
    let press = 1;
    g.rotation.z = 0;
    if (phase === 'preparing') {
      const u = calm ? 1 : easeOut((build - 0.55) / 0.7);
      g.position.lerpVectors(pointerFrom, v2, u);
      const click = build - 1.3;
      press = click > 0 && click < 0.16 ? 0.86 : 1;
      ring(calm ? -1 : click, v2);
    } else if (phase === 'success' && arrived) {
      const k = calm ? 1 : clamp01((age - FLY_START - FLY_TIME) / 0.9);
      g.position.copy(target).add(v3.set(0.06 + k * 0.5, 0.05 + k * 0.4, 0.06));
      g.visible = k < 1;
      ring(calm ? -1 : age - FLY_START - FLY_TIME, target);
    } else if (phase === 'failure' && crashed) {
      const since = calm ? 2 : age - CRASH_AT;
      g.position.copy(crashGrab);
      g.position.y -= 0.14 * easeOut(since);
      g.rotation.z = 0.5 * easeOut(since / 1.5);
      ring(-1, v2);
    } else {
      g.position.copy(v2);
      press = phase === 'checking' ? 1 : 0.9;
      if (phase === 'checking' && !calm) g.position.y += Math.abs(Math.sin(t * 2)) * 0.015;
      ring(-1, v2);
    }
    g.position.z += 0.04;
    g.scale.setScalar(0.3 * press);
  }

  /** Onda amarilla de clic: `since` segundos desde el clic (negativo = oculta). */
  function ring(since: number, at: ThreeNs.Vector3): void {
    const on = since >= 0 && since < 0.45;
    ptr.ring.visible = on;
    if (!on) return;
    ptr.ring.position.copy(at);
    ptr.ring.position.z += 0.05;
    ptr.ring.scale.setScalar(0.6 + since * 5);
    ptr.ringMat.opacity = 1 - since / 0.45;
  }

  /** Color de la celda `i` del applet según la fase. */
  function cellColor(i: number, blink: boolean): number {
    const since = age - FLY_START - FLY_TIME;
    if (i === WS_TARGET) {
      if (phase === 'deploying') return blink ? BE.yellow : BE.desk;
      if (phase === 'unconfirmed') return blink ? AMBER : BE.deskLo;
      if (phase === 'failure') return BE.red;
      if (!arrived) return BE.yellow;
      return since < 0.6 && !calm && Math.floor(since * 8) % 2 === 0 ? BE.yellow : BE.mint;
    }
    if (phase === 'success' && arrived && !calm && since > 0.7 && since < 2.2) return Math.floor((since - 0.7) * 9) % 9 === i ? BE.yellowHi : BE.desk;
    if (phase === 'failure' && crashed) return BE.deskLo;
    return BE.desk;
  }

  /** Applet Workspaces: aparece a saltos, la celda de destino parpadea, destella al llegar y se pliega. */
  function stepWorkspaces(dt: number, t: number): void {
    const shown = phase === 'deploying' || phase === 'unconfirmed' || phase === 'success' || (phase === 'failure' && wsT > 0);
    if (!shown) {
      ws.group.visible = false;
      return;
    }
    wsT += dt;
    let s = calm ? 1 : cut(wsT / 0.4, 4);
    if (phase === 'success' && !calm && age > 3.4) s = 1 - cut((age - 3.4) / 0.4, 4);
    if (phase === 'failure' && crashed) s = calm ? 0 : 1 - cut((age - CRASH_AT - 0.9) / 0.4, 4);
    ws.group.visible = s > 0.01;
    ws.group.scale.set(Math.max(s, 0.001), Math.max(s, 0.001), 1);
    const blink = calm || Math.floor(t * 3) % 2 === 0;
    ws.cells.forEach((m, i) => {
      const hex = cellColor(i, blink);
      if (hex === BE.desk) m.color.copy(cDesk);
      else m.color.setHex(hex);
    });
    ws.tabMat.color.setHex(phase === 'failure' ? BE.red : phase === 'success' && arrived ? BE.mint : BE.yellow);
    const since = age - FLY_START - FLY_TIME;
    rects.forEach((r, i) => {
      const local = since - i * 0.18;
      r.group.visible = !calm && phase === 'success' && arrived && local >= 0 && local < 0.9;
      if (!r.group.visible) return;
      const grow = 1 + cut(local / 0.9, 6) * 2.6;
      r.group.scale.set(grow, grow, 1);
      r.mat.opacity = 0.95 * (1 - local / 0.9);
    });
  }

  /** Hilo de cuentas de la pestaña al escritorio de destino; se rompe en el fallo. */
  function stepThread(dt: number, t: number): void {
    if (phase === 'failure') {
      stepLooseBeads(dt);
      return;
    }
    const on = ws.group.visible && win.rig.visible && (phase === 'deploying' || phase === 'unconfirmed' || phase === 'success');
    thread.line.visible = on;
    thread.beads.visible = on;
    if (!on) return;
    sag += ((phase === 'unconfirmed' ? 0.75 : 0) - sag) * (calm ? 1 : 1 - Math.exp(-dt * 3));
    fromRig(v1.set(GRAB.x + TAB.w * 0.15, WIN.h + TAB.h, 0), v2);
    const cx = (v2.x + target.x) / 2;
    const cy = (v2.y + target.y) / 2 + 0.35 - sag;
    const cz = (v2.z + target.z) / 2 + 0.25;
    const at = (u: number, out: ThreeNs.Vector3): ThreeNs.Vector3 => {
      const a = (1 - u) * (1 - u);
      const b = 2 * u * (1 - u);
      const c = u * u;
      return out.set(a * v2.x + b * cx + c * target.x, a * v2.y + b * cy + c * target.y, a * v2.z + b * cz + c * target.z);
    };
    for (let i = 0; i < THREAD_PTS; i += 1) {
      at(i / (THREAD_PTS - 1), v3);
      thread.pos.setXYZ(i, v3.x, v3.y, v3.z);
    }
    thread.pos.needsUpdate = true;
    const speed = phase === 'success' ? 0.9 : phase === 'deploying' ? 0.35 : 0;
    col.setHex(phase === 'success' ? BE.mint : phase === 'unconfirmed' ? (calm || Math.floor(t * 3) % 2 === 0 ? AMBER : BE.yellowLo) : BE.yellow);
    for (let i = 0; i < BEADS; i += 1) {
      at((i / BEADS + (calm ? 0 : t * speed)) % 1, v3);
      quat.setFromAxisAngle(v1.set(0, 1, 0), calm ? 0 : t * 3 + i);
      thread.beads.setMatrixAt(i, m4.compose(v3, quat, scl.setScalar(1)));
      thread.beads.setColorAt(i, col);
    }
    thread.beads.instanceMatrix.needsUpdate = true;
    if (thread.beads.instanceColor) thread.beads.instanceColor.needsUpdate = true;
  }

  /** Cuentas del hilo roto cayendo. */
  function stepLooseBeads(dt: number): void {
    thread.line.visible = false;
    if (!crashed || !thread.beads.visible) return;
    if (calm) {
      thread.beads.visible = false;
      return;
    }
    let alive = 0;
    col.setHex(BE.redHi);
    loose.forEach((b, i) => {
      b.age += dt;
      b.v.y -= GRAVITY * dt;
      b.p.addScaledVector(b.v, dt);
      const s = b.p.y < DESK_TOP - 1.2 ? 0.0001 : 1;
      if (s === 1) alive += 1;
      quat.setFromAxisAngle(v1.set(1, 0, 0), b.age * 6);
      thread.beads.setMatrixAt(i, m4.compose(b.p, quat, scl.setScalar(s)));
      thread.beads.setColorAt(i, col);
    });
    thread.beads.instanceMatrix.needsUpdate = true;
    if (thread.beads.instanceColor) thread.beads.instanceColor.needsUpdate = true;
    if (!alive) thread.beads.visible = false;
  }

  /** Siluetas de arrastre que quedan atrás mientras la ventana sube. */
  function stepGhosts(dt: number): void {
    const dragging = !calm && phase === 'deploying' && dragK > 0.04 && dragK < 0.97;
    ghostClock += dt;
    if (dragging && ghostClock >= 0.16) {
      ghostClock = 0;
      const g = ghosts[ghostNext];
      g.position.copy(win.rig.position);
      g.position.z += WIN.d / 2 + 0.01;
      g.rotation.copy(win.rig.rotation);
      ghostAge[ghostNext] = 0;
      ghostNext = (ghostNext + 1) % GHOSTS;
    }
    ghosts.forEach((g, i) => {
      ghostAge[i] += dt;
      const o = 0.7 - ghostAge[i] * 1.1;
      g.visible = o > 0.02 && phase !== 'failure';
      (g.material as ThreeNs.LineBasicMaterial).opacity = Math.max(0, o);
    });
  }

  /** Confeti de pestañas y humo de píxeles. */
  function stepParticles(dt: number): void {
    if (fx.confetti.visible) {
      confetti.forEach((b, i) => {
        b.age += dt;
        b.v.y -= 2.6 * dt;
        b.v.multiplyScalar(1 - dt * 0.9);
        b.p.addScaledVector(b.v, dt);
        b.rot.x += b.spin * dt;
        b.rot.z += b.spin * 0.7 * dt;
        const s = b.size * Math.max(0.001, 1 - b.age / 2.6);
        quat.setFromEuler(b.rot);
        fx.confetti.setMatrixAt(i, m4.compose(b.p, quat, scl.set(s, s / 3.4, s * 0.15)));
      });
      fx.confetti.instanceMatrix.needsUpdate = true;
      if (confetti[0].age > 2.6) fx.confetti.visible = false;
    }
    if (fx.smoke.visible) {
      let alive = 0;
      quat.identity();
      puffs.forEach((b, i) => {
        b.age += dt;
        const live = clamp01(b.age / 2.4);
        if (b.age > 0) b.p.addScaledVector(b.v, dt);
        const grow = live < 0.2 ? cut(live / 0.2, 3) : 1 - cut((live - 0.2) / 0.8, 4);
        const s = b.age <= 0 ? 0.0001 : b.size * grow + 0.0001;
        if (b.age < 2.4) alive += 1;
        fx.smoke.setMatrixAt(i, m4.compose(b.p, quat, scl.setScalar(s)));
      });
      fx.smoke.instanceMatrix.needsUpdate = true;
      if (!alive) fx.smoke.visible = false;
    }
  }

  return {
    clearance: (WS.y + WS.h / 2 + TAB.h + 0.12) * SCALE,
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        phase = 'idle';
        root.visible = false;
        restore();
        age = 0;
        build = 0;
        return;
      }
      root.position.set(opts.x, opts.y, opts.z);
      if (opts.phase !== phase) {
        const prev = phase;
        phase = opts.phase;
        age = 0;
        if (prev === 'idle' || prev === 'success' || prev === 'failure') {
          restore();
          build = 0;
        }
        if (phase === 'success') beginSuccess();
        if (phase === 'failure') beginFailure();
      }
      root.visible = !done;
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      build += dt;
      stepDesk(t);
      stepWindowDress(t);
      stepWindowPose(dt, t);
      stepPointer(t);
      stepWorkspaces(dt, t);
      stepThread(dt, t);
      stepGhosts(dt);
      stepParticles(dt);
      const end = phase === 'success' ? AFTER_SUCCESS : phase === 'failure' ? AFTER_FAILURE : Infinity;
      if (age > end) {
        done = true;
        root.visible = false;
      }
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
