/**
 * Ship it de la piel Golpe: no despega un cohete, se da el golpe. Un decorado volado baja de la tramoya sobre la torre
 * (tablado, proscenio con el rótulo «AVISO» en letras de nota de rescate, marquesina, telón rojo y dos focos) y por la
 * trampilla sube la tarjeta de aviso de la banda.
 *
 * - preparing: el decorado baja oscilando en sus cuerdas, se abren las hojas de la trampilla y emerge la tarjeta.
 * - checking: los focos la barren y una raya de luz la recorre mientras las letras del rótulo giran una a una.
 * - deploying: se abre el telón y se revela el abanico de cuchillas; la tarjeta flota, tiembla y gira cada vez más.
 * - success: la tarjeta sale lanzada en espiral con estela de recortes y se clava en lo alto ante un estallido
 *   «¡ROBADO!» que suelta confeti; luego cae el telón y el decorado sube de vuelta al peine.
 * - failure: un tajo blanco parte la tarjeta en dos, las mitades caen sobre las tablas, las letras se desprenden,
 *   el telón se desploma, una cuerda revienta y el decorado queda torcido entre humo y focos rojos bajo «ALARMA».
 * - unconfirmed: la tarjeta queda suspendida girando y los focos la buscan en amarillo (la escena pone la «?»).
 *
 * Con `prefers-reduced-motion` no hay vaivenes, giros ni partículas: cada fase muestra su pose final.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import {
  BATTEN_Y, BEAM_WARM, BULBS, CARD_H, CARD_HOME, CONFETTI, DECK_HD, DECK_HW, FLOOR_Y, HEADER_Y, INK0, INK3, PAPER, RED, RED_DEEP, RED_HOT, SMOKE, TRAIL, YELLOW,
  buildCard, buildFx, buildStageSet, type Own, type Spot,
} from './rocket-build.ts';
import { chaseLevel, rand } from './world-logic.ts';

type Three = typeof ThreeNs;

/** Giro del conjunto hacia la cámara del Mundo (azimut ~0,32). */
const FACING = 0.3;
/** Altura desde la que baja el decorado. */
const FLY_FROM = 3.4;
const FLY_TIME = 0.9;
/** Punto alto donde se clava la tarjeta en el éxito (local del decorado). */
const APEX = { x: 0, y: BATTEN_Y + 0.45, z: 0.35 } as const;
const THROW = 0.85;
/** Punto del tajo en el fallo. */
const CUT = { x: 0, y: FLOOR_Y + 1.0, z: 0.2 } as const;
const CUT_AT = 0.32;
const GRAVITY = 6;
const AFTER_SUCCESS = 6;
const AFTER_FAILURE = 5.4;
/**
 * Tablado sobre la tarjeta que flota encima de cada cartel (world-tower: sale a 0,2 + 1,07·h + 0,3 y mide 0,23).
 * El ancla es `h + 0,12`, así que su techo local queda en 0,52 + 0,07·y; se deja un margen.
 */
const TOWER_CARD = { base: 0.52, slope: 0.07, gap: 0.08 } as const;

const clamp01 = (u: number): number => Math.min(1, Math.max(0, u));
const easeOut = (u: number): number => 1 - (1 - clamp01(u)) ** 3;
/** Avance en `n` cortes secos (el movimiento de la piel va a golpes). */
const cut = (u: number, n: number): number => Math.floor(clamp01(u) * n) / n;

/** Partícula de confeti, escombro o humo (posición, velocidad, giro y si ya reposa). */
interface Bit {
  p: ThreeNs.Vector3;
  v: ThreeNs.Vector3;
  rot: ThreeNs.Euler;
  spin: number;
  rest: boolean;
  size: number;
}

/** Pieza que cae con gravedad hasta las tablas (mitades de la tarjeta, letras del rótulo). */
interface Faller {
  obj: ThreeNs.Object3D;
  v: ThreeNs.Vector3;
  w: ThreeNs.Vector3;
  floor: number;
  rest: boolean;
  start: number;
}

/** Reduce movimiento: lo decide el sistema; en Node no hay `window`. */
function prefersCalm(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Monta el golpe de la piel Golpe.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control de la animación del Ship it.
 */
export function createGolpeRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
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

  const stage = buildStageSet(THREE, own);
  const card = buildCard(THREE, own);
  const fx = buildFx(THREE, own);
  root.add(stage.group);
  stage.group.add(card.rig, ...card.halves, fx.trail, fx.confetti, fx.smoke, fx.win, fx.fail, fx.slash);

  const letterHome = stage.letters.map((m) => ({ p: m.position.clone(), r: m.rotation.clone() }));
  const newBit = (): Bit => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), rot: new THREE.Euler(), spin: 0, rest: false, size: 1 });
  const bits: Bit[] = Array.from({ length: CONFETTI }, newBit);
  const puffs: Bit[] = Array.from({ length: SMOKE }, newBit);
  const history = Array.from({ length: TRAIL }, () => new THREE.Vector3());
  const newFaller = (obj: ThreeNs.Object3D, floor: number, start: number): Faller => ({ obj, v: new THREE.Vector3(), w: new THREE.Vector3(), floor, rest: false, start });
  const halves: Faller[] = card.halves.map((obj) => newFaller(obj, FLOOR_Y + 0.008, 0));
  const letters: Faller[] = stage.letters.map((obj, i) => newFaller(obj, FLOOR_Y - HEADER_Y + 0.012, CUT_AT + 0.2 + i * 0.09));

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const world = new THREE.Vector3();
  const col = new THREE.Color();
  const cRed = new THREE.Color(RED);
  const cHot = new THREE.Color(RED_HOT);
  const cPaper = new THREE.Color(PAPER);
  const cYellow = new THREE.Color(YELLOW);
  const cWarm = new THREE.Color(BEAM_WARM);
  const confettiColors = [RED, PAPER, INK0, RED_HOT, PAPER].map((c) => new THREE.Color(c));
  const debrisColors = [INK0, INK3, RED_DEEP, PAPER, 0x5a4a44].map((c) => new THREE.Color(c));

  let phase: RocketPhase = 'idle';
  let age = 0;
  let build = 0;
  let deckBase = 0.7;
  let open = 0;
  let spin = 0;
  let spinFrom = 0;
  let spinTo = 0;
  let heads = 0;
  let cutDone = false;
  const throwFrom = new THREE.Vector3();

  /** Vuelve todo a su sitio para un nuevo golpe. */
  function restore(): void {
    card.rig.visible = true;
    card.rig.scale.set(1, 1, 1);
    card.rig.rotation.set(0, 0, 0);
    card.rig.position.set(CARD_HOME.x, CARD_HOME.y, CARD_HOME.z);
    card.scan.visible = false;
    for (const h of halves) {
      h.obj.visible = false;
      h.rest = false;
    }
    stage.letters.forEach((m, i) => {
      m.position.copy(letterHome[i].p);
      m.rotation.copy(letterHome[i].r);
      m.scale.setScalar(1);
      letters[i].rest = false;
      letters[i].v.set(0, 0, 0);
    });
    for (const c of stage.curtains) {
      c.rig.scale.set(1, 1, 1);
      c.rig.rotation.set(0, 0, 0);
    }
    for (const r of stage.ropes) r.visible = true;
    stage.group.rotation.set(0, 0, 0);
    for (const o of [fx.trail, fx.confetti, fx.smoke, fx.win, fx.fail, fx.slash]) o.visible = false;
    spin = 0;
    open = 0;
    heads = 0;
    cutDone = false;
  }

  /** Lanza el confeti (éxito) o los escombros (fallo) desde `from`. */
  function burst(from: ThreeNs.Vector3, colors: readonly ThreeNs.Color[], speed: number, up: number): void {
    bits.forEach((b, i) => {
      const a = rand(i * 3.7 + 1) * Math.PI * 2;
      const e = (rand(i * 5.3 + 2) - 0.3) * 1.2;
      const s = speed * (0.45 + rand(i * 7.1 + 3));
      b.p.copy(from);
      b.v.set(Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + up, Math.sin(a) * Math.cos(e) * s * 0.7);
      b.rot.set(rand(i) * 6, rand(i + 9) * 6, rand(i + 4) * 6);
      b.spin = 4 + rand(i * 1.9) * 9;
      b.rest = false;
      b.size = 0.7 + rand(i * 2.3) * 0.7;
      fx.confetti.setColorAt(i, colors[i % colors.length]);
    });
    if (fx.confetti.instanceColor) fx.confetti.instanceColor.needsUpdate = true;
    fx.confetti.visible = true;
  }

  /** Suelta el humo del tajo desde `from`. */
  function puff(from: ThreeNs.Vector3): void {
    puffs.forEach((b, i) => {
      b.p.set(from.x + (rand(i * 2.2) - 0.5) * 0.3, from.y + (rand(i * 3.3) - 0.5) * 0.2, from.z);
      b.v.set((rand(i * 4.4) - 0.5) * 0.3, 0.25 + rand(i * 5.5) * 0.35, (rand(i * 6.6) - 0.5) * 0.2);
      b.size = 0.6 + rand(i * 7.7) * 0.8;
      fx.smoke.setColorAt(i, col.setHex(i % 3 ? 0x2a2424 : 0x4a1416));
    });
    if (fx.smoke.instanceColor) fx.smoke.instanceColor.needsUpdate = true;
    fx.smoke.visible = true;
  }

  /** Tajo: esconde la tarjeta, separa las mitades y dispara el corte blanco, el humo y los escombros. */
  function slashCard(): void {
    cutDone = true;
    const at = card.rig.position;
    card.rig.visible = false;
    halves.forEach((h, k) => {
      const side = k === 0 ? -1 : 1;
      h.obj.visible = true;
      h.obj.position.set(at.x + side * 0.16, at.y, at.z);
      h.obj.rotation.set(0, 0, side * 0.2);
      h.v.set(side * 0.42, 0.9 + k * 0.2, 0.05 + k * 0.06);
      h.w.set(2.6 + k, side * 3.1, side * 4.2);
      h.rest = false;
    });
    fx.slash.position.set(at.x, at.y, at.z + 0.05);
    fx.slash.visible = true;
    tmp.copy(at);
    if (!calm) {
      burst(tmp, debrisColors, 1.1, 0.8);
      puff(tmp);
    }
  }

  /**
   * Integra una pieza que cae y la deja tendida boca arriba al tocar las tablas.
   *
   * @param f pieza.
   * @param dt paso de tiempo.
   * @param onDeck si su posición queda sobre el tablado (si no, sigue cayendo hasta perderse).
   */
  function fall(f: Faller, dt: number, onDeck: boolean): void {
    if (f.rest) return;
    f.v.y -= GRAVITY * dt;
    f.obj.position.addScaledVector(f.v, dt);
    f.obj.rotation.x += f.w.x * dt;
    f.obj.rotation.y += f.w.y * dt;
    f.obj.rotation.z += f.w.z * dt;
    if (!onDeck || f.obj.position.y > f.floor) return;
    f.obj.position.y = f.floor;
    f.obj.rotation.set(-Math.PI / 2, 0, f.obj.rotation.z);
    f.rest = true;
  }

  /** El punto (x, z) del decorado queda sobre el tablado. */
  const overDeck = (x: number, z: number): boolean => Math.abs(x) < DECK_HW - 0.03 && Math.abs(z) < DECK_HD - 0.03;

  /** Descenso del decorado desde el peine con vaivén amortiguado; en los desenlaces, la subida final. */
  function stepFly(): void {
    const g = stage.group;
    const drop = calm ? 0 : (1 - easeOut(build / FLY_TIME)) * FLY_FROM;
    const settle = calm ? 0 : Math.exp(-Math.max(0, build - FLY_TIME) * 2.2);
    let rise = 0;
    if (phase === 'success' && age > 4.4) rise = (age - 4.4) ** 2 * 5;
    if (phase === 'failure' && age > 4) rise = (age - 4) ** 2 * 5;
    g.position.y = deckBase + drop + (calm ? 0 : rise);
    if (phase === 'failure' && cutDone) {
      const k = clamp01((age - CUT_AT - 0.25) * 3);
      const wob = calm ? 0 : Math.exp(-(age - CUT_AT) * 1.6) * Math.sin(age * 9) * 0.05;
      g.rotation.set(0.05 * k + wob * 0.5, 0, -0.08 * k + wob);
      return;
    }
    g.rotation.set(0, 0, settle * Math.sin(build * 4.5) * 0.06);
  }

  /** Hojas de la trampilla y elevador; devuelve cuánto ha subido la tarjeta (0–1). */
  function stepTrap(): number {
    const opening = calm ? 1 : clamp01((build - FLY_TIME + 0.15) / 0.3);
    for (const leaf of stage.leaves) leaf.rotation.z = opening * 1.95;
    const rise = calm ? 1 : easeOut((build - FLY_TIME - 0.05) / 0.65);
    stage.lift.position.y = FLOOR_Y - 0.2 + rise * (CARD_HOME.y - CARD_H / 2 - 0.05 - (FLOOR_Y - 0.2));
    return rise;
  }

  /** Telón: apertura según la fase, pliegues que respiran y desplome de una mitad en el fallo. */
  function stepCurtains(dt: number, t: number): void {
    let want = 0;
    if (phase === 'checking') want = 0.18;
    else if (phase === 'deploying') want = 1;
    else if (phase === 'unconfirmed') want = 0.55;
    else if (phase === 'success') want = age < 3.4 ? 1 : 0;
    else if (phase === 'failure') want = 0.6;
    open = calm ? want : open + (want - open) * (1 - Math.exp(-dt * 5));
    const sway = calm ? 0 : t * 1.3;
    const amp = phase === 'deploying' || phase === 'success' ? 0.04 : 0.015;
    for (const c of stage.curtains) {
      c.rig.scale.x = 1 - 0.7 * open;
      c.folds.update(sway + c.side, calm ? 0 : amp);
      const drop = phase === 'failure' && c.side > 0 ? (calm ? 1 : cut((age - CUT_AT - 0.35) / 0.4, 4)) : 0;
      c.rig.scale.y = 1 - 0.78 * drop;
      c.rig.rotation.z = drop * 0.12;
    }
    stage.valance.update(sway * 0.7, calm ? 0 : 0.01);
  }

  /** Abanico del fondo: gira con el golpe; en el fallo se para y parpadea en rojo. */
  function stepFan(dt: number, t: number): void {
    const rate = phase === 'deploying' ? 2.4 : phase === 'success' ? 4 : phase === 'checking' ? 0.5 : phase === 'failure' ? 0 : 0.25;
    if (!calm) stage.fan.rotation.z -= dt * rate;
    const alarm = phase === 'failure' && !calm && Math.floor(t * 8) % 2 === 0;
    stage.fanMats[1].color.setHex(alarm ? RED_HOT : PAPER);
    stage.fanMats[0].color.setHex(phase === 'unconfirmed' ? YELLOW : RED);
  }

  /** Color de la bombilla `i` de la marquesina según la fase; escribe en `col`. */
  function bulbColor(i: number, t: number): ThreeNs.Color {
    if (phase === 'failure') {
      const hit = calm || rand(i * 3.1 + Math.floor(t * 14)) > 0.45;
      return col.copy(hit ? cHot : cRed).multiplyScalar(hit ? 1 : 0.12);
    }
    if (phase === 'unconfirmed') return col.copy(cYellow).multiplyScalar(calm || (i + Math.floor(t * 2.2)) % 2 ? 1 : 0.12);
    const speed = phase === 'deploying' || phase === 'success' ? 26 : phase === 'checking' ? 12 : 6;
    const lv = calm ? 1 : chaseLevel(i, BULBS, t, speed, 6);
    return col.copy(cRed).lerp(cPaper, lv).multiplyScalar(0.25 + 0.75 * lv);
  }

  /** Marquesina: se enciende bombilla a bombilla al llegar; persecución, parpadeo amarillo o chisporroteo rojo. */
  function stepBulbs(t: number): void {
    const lit = calm ? 1 : clamp01((build - 0.4) * 2.5);
    for (let i = 0; i < BULBS; i += 1) {
      const on = (i + 0.5) / BULBS <= lit;
      stage.bulbs.setColorAt(i, on ? bulbColor(i, t) : col.setScalar(0.08));
    }
    if (stage.bulbs.instanceColor) stage.bulbs.instanceColor.needsUpdate = true;
  }

  /** Punto (local del decorado) al que apunta el foco `s`, con su color e intensidad (0–1). */
  function spotAim(s: Spot, t: number): { x: number; y: number; z: number; color: ThreeNs.Color; power: number } {
    const c = card.rig.position;
    const q = calm ? 0 : t;
    if (phase === 'checking') return { x: c.x + Math.sin(q * 2.4 + s.side) * 0.32, y: c.y + Math.cos(q * 1.9 + s.side * 2) * 0.2, z: c.z, color: cWarm, power: 0.85 };
    if (phase === 'deploying') return { x: c.x, y: c.y, z: c.z, color: col.copy(cWarm).lerp(cHot, calm ? 0.3 : 0.5 + 0.5 * Math.sin(q * 20)), power: 1 };
    if (phase === 'success') {
      if (age < THROW + 0.2) return { x: c.x, y: c.y, z: c.z, color: cWarm, power: 1 };
      return { x: APEX.x, y: APEX.y, z: APEX.z, color: cWarm, power: clamp01(1 - (age - 3.4) * 0.6) };
    }
    if (phase === 'failure') {
      const flick = calm || rand(Math.floor(t * 12) + s.side * 5) > 0.35 ? 1 : 0.15;
      return { x: s.side * 0.2 + Math.sin(q * 17 + s.side) * 0.05, y: FLOOR_Y, z: 0.15, color: cRed, power: flick * clamp01(1 - (age - 3.8) * 0.8) };
    }
    if (phase === 'unconfirmed') return { x: Math.sin(q * 0.9 + s.side * 1.7) * 0.75, y: FLOOR_Y, z: 0.1 + Math.cos(q * 0.7 + s.side) * 0.4, color: cYellow, power: 0.75 };
    return { x: s.side * -0.1, y: FLOOR_Y, z: 0.15, color: cWarm, power: 0.45 * (calm ? 1 : clamp01((build - FLY_TIME) * 2)) };
  }

  /** Focos: orientación al objetivo, largo del haz, charco en las tablas y lente. */
  function stepSpots(t: number): void {
    for (const s of stage.spots) {
      const aim = spotAim(s, t);
      tmp.set(aim.x, aim.y, aim.z);
      stage.group.localToWorld(world.copy(tmp));
      s.pivot.lookAt(world);
      s.pivot.getWorldPosition(scl);
      const len = Math.max(0.2, scl.distanceTo(world));
      s.beam.scale.set(len * 0.9, len * 0.9, len);
      s.beamMat.color.copy(aim.color);
      s.beamMat.opacity = 0.22 * aim.power;
      s.lensMat.color.copy(aim.color).multiplyScalar(0.25 + 0.75 * aim.power);
      s.pool.position.set(aim.x, FLOOR_Y + 0.005, aim.z);
      s.pool.visible = aim.y <= FLOOR_Y + 0.01;
      s.pool.scale.setScalar(0.25 + len * 0.18);
      s.poolMat.color.copy(aim.color);
      s.poolMat.opacity = 0.5 * aim.power;
    }
  }

  /** Candilejas: cálidas, rojas a golpes en el fallo, amarillas sin confirmar. */
  function stepFootlights(t: number): void {
    const lit = calm ? 1 : clamp01((build - FLY_TIME) * 3);
    let c = cWarm;
    let k = phase === 'deploying' || phase === 'success' ? 1 : 0.7;
    if (phase === 'failure') {
      c = cRed;
      k = calm || Math.floor(t * 9) % 2 ? 1 : 0.25;
    } else if (phase === 'unconfirmed') c = cYellow;
    stage.footMat.color.copy(c).multiplyScalar(0.2 + 0.8 * lit * k);
    stage.footGlowMat.color.copy(c);
    stage.footGlowMat.opacity = 0.35 * lit * k;
  }

  /** Letra `i` en el fallo: se desprende a su turno y cae hacia el proscenio. */
  function dropLetter(m: ThreeNs.Mesh, i: number, dt: number): void {
    const f = letters[i];
    if (age < f.start || f.rest) return;
    if (calm) {
      m.position.set(letterHome[i].p.x, f.floor, letterHome[i].p.z + 0.45);
      m.rotation.set(-Math.PI / 2, 0, (rand(i) - 0.5) * 1.2);
      f.rest = true;
      return;
    }
    if (f.v.lengthSq() === 0) {
      f.v.set((rand(i * 2.7) - 0.5) * 0.5, 0.4, 0.55 + rand(i * 1.1) * 0.25);
      f.w.set(3 + rand(i) * 3, (rand(i * 4.1) - 0.5) * 4, (rand(i * 6.1) - 0.5) * 6);
    }
    fall(f, dt, true);
  }

  /** Letras del rótulo: caen en orden al llegar, giran al verificarse, saltan en el éxito y se desprenden en el fallo. */
  function stepLetters(dt: number, t: number): void {
    stage.letters.forEach((m, i) => {
      if (phase === 'failure') {
        dropLetter(m, i, dt);
        return;
      }
      const home = letterHome[i];
      const land = calm ? 0 : 1 - cut((build - 0.35 - i * 0.1) / 0.18, 3);
      m.position.set(home.p.x, home.p.y + land * 1.4, home.p.z);
      m.rotation.copy(home.r);
      const turn = phase === 'checking' && !calm ? (age * 2.6) % (stage.letters.length + 1) - i : -1;
      const turning = turn > 0 && turn < 1;
      m.rotation.y = turning ? cut(turn, 6) * Math.PI * 2 : 0;
      m.scale.setScalar(turning ? 1.18 : 1);
      if (calm) return;
      if (phase === 'deploying') m.rotation.z += Math.sin(t * 30 + i * 2) * 0.06;
      if (phase === 'success' && age < 3.4) m.position.y += Math.abs(Math.sin(t * 8 - i * 0.7)) * 0.07;
      if (phase === 'unconfirmed') m.rotation.z += Math.sin(t * 1.8 + i) * 0.08;
    });
  }

  /** Tarjeta sobre el elevador o flotando (todas las fases menos los desenlaces). */
  function stepCardStage(dt: number, t: number, rise: number): void {
    const r = card.rig;
    r.visible = rise > 0.02;
    const q = calm ? 0 : t;
    let y = stage.lift.position.y + 0.05 + CARD_H / 2;
    let x = CARD_HOME.x;
    let z = CARD_HOME.z;
    let rate = 0;
    if (phase === 'deploying') {
      const shake = calm ? 0 : 0.02 + Math.min(0.03, age * 0.01);
      y += Math.min(0.16, age * 0.2);
      x += Math.sin(t * 47) * shake;
      z += Math.cos(t * 39) * shake * 0.6;
      rate = Math.min(26, 3 + age * 9);
    } else if (phase === 'unconfirmed') {
      y = CARD_HOME.y + 0.36 + Math.sin(q * 1.6) * 0.04;
      rate = 0.9;
    }
    if (!calm) spin += dt * rate;
    if (phase === 'preparing') r.rotation.y = Math.sin(q * 1.2) * 0.25 * rise;
    else if (phase === 'checking') r.rotation.y = Math.sin(q * 1.6) * 0.45;
    else r.rotation.y = calm ? 0.5 : spin;
    r.rotation.z = phase === 'deploying' && !calm ? Math.sin(t * 23) * 0.05 : 0;
    r.position.set(x, y, z);
    r.scale.set(1, 0.15 + 0.85 * rise, 1);
    card.scan.visible = phase === 'checking' && !calm;
    card.scan.position.y = ((age * 1.5) % 1 - 0.5) * CARD_H;
  }

  /** Éxito: lanzamiento en espiral con estela, clavado ante el estallido, confeti y salida de escena. */
  function stepSuccess(t: number): void {
    const r = card.rig;
    const p = calm ? 1 : clamp01(age / THROW);
    const e = 1 - (1 - p) ** 2;
    const loop = (1 - e) * 0.42;
    r.position.set(
      throwFrom.x + (APEX.x - throwFrom.x) * e + Math.sin(e * Math.PI * 3) * loop,
      throwFrom.y + (APEX.y - throwFrom.y) * e,
      throwFrom.z + (APEX.z + 0.12 - throwFrom.z) * e + (Math.cos(e * Math.PI * 3) - 1) * loop * 0.5,
    );
    r.rotation.set(0, spinTo - (spinTo - spinFrom) * (1 - p) ** 2, (1 - e) * 0.5 * Math.sin(e * 12));
    const hit = calm ? 1 : age - THROW;
    const pin = hit > 0 ? 1.3 + (calm ? 0 : 0.25 * Math.exp(-hit * 6) * Math.sin(hit * 30)) : 1;
    const out = calm ? (age > 4.4 ? 0 : 1) : 1 - cut((age - 4.2) / 0.4, 4);
    r.scale.set(pin, pin * out, pin);
    r.visible = out > 0;
    if (!calm && age < THROW) pushTrail(r.position);
    stepTrail();

    fx.win.visible = hit > 0 && out > 0;
    fx.win.position.set(APEX.x, APEX.y, APEX.z - 0.05);
    const pop = calm ? 1 : Math.min(1, hit / 0.12) * (1 + 0.3 * Math.exp(-Math.max(0, hit - 0.12) * 5));
    fx.win.scale.set(2.1 * pop, 2.1 * pop * out, 1);
    fx.winMat.rotation = calm ? 0 : Math.floor(t * 5) % 2 ? -0.06 : 0.04;
    if (hit > 0 && !fx.confetti.visible && !calm) burst(tmp.set(APEX.x, APEX.y, APEX.z), confettiColors, 2.4, 0.6);
  }

  /** Viñeta «ALARMA» del fallo: aparece de golpe tras el tajo, parpadea y se apaga antes de recoger. */
  function stepAlarm(t: number): void {
    const s = age - CUT_AT;
    const fade = 1 - clamp01((age - 3.6) / 0.5);
    fx.fail.visible = (calm || s > 0.05) && fade > 0;
    fx.fail.position.set(0, HEADER_Y + 0.72, 0.3);
    const pop = calm ? 1 : clamp01((s - 0.05) / 0.1) * (1 + 0.25 * Math.exp(-Math.max(0, s - 0.15) * 5));
    fx.fail.scale.set(1.9 * pop * fade, 1.9 * pop * fade, 1);
    fx.failMat.opacity = calm || Math.floor(t * 5) % 2 ? 1 : 0.6;
    fx.failMat.rotation = calm ? 0 : Math.sin(t * 31) * 0.03;
  }

  /** Fallo: subida corta, tajo, mitades y letras que caen, cuerda rota, humo y alarma. */
  function stepFailure(dt: number, t: number): void {
    const r = card.rig;
    if (!cutDone) {
      const u = calm ? 1 : easeOut(age / CUT_AT);
      r.position.set(throwFrom.x + (CUT.x - throwFrom.x) * u, throwFrom.y + (CUT.y - throwFrom.y) * u, throwFrom.z + (CUT.z - throwFrom.z) * u);
      if (!calm) spin += dt * 14;
      r.rotation.y = spin;
      if (age >= CUT_AT || calm) slashCard();
    }
    for (const h of halves) {
      if (calm && !h.rest) {
        h.obj.position.set(h.obj.position.x * 2.4, h.floor, h.obj.position.z);
        h.obj.rotation.set(-Math.PI / 2, 0, h.obj.rotation.z);
        h.rest = true;
      }
      fall(h, dt, overDeck(h.obj.position.x, h.obj.position.z));
    }
    const s = age - CUT_AT;
    fx.slash.visible = !calm && s > 0 && s < 0.22;
    fx.slash.scale.set(0.4 + 3 * s, 1, 1);
    fx.slashMat.opacity = Math.max(0, 1 - s / 0.22);
    for (const rope of stage.ropes) rope.visible = rope !== stage.snapRope || (!calm && s < 0.25);
    stepAlarm(t);
    stepPuffs(dt);
  }

  /** Mete la posición actual de la tarjeta en la estela. */
  function pushTrail(p: ThreeNs.Vector3): void {
    for (let i = TRAIL - 1; i > 0; i -= 1) history[i].copy(history[i - 1]);
    history[0].copy(p);
    heads = Math.min(TRAIL, heads + 1);
  }

  /** Estela de recortes rojos, de papel y negros que se encoge tras la tarjeta. */
  function stepTrail(): void {
    const fadeOut = age > THROW ? clamp01(1 - (age - THROW) / 0.5) : 1;
    fx.trail.visible = heads > 1 && fadeOut > 0;
    if (!fx.trail.visible) return;
    for (let i = 0; i < TRAIL; i += 1) {
      const k = i < heads ? (1 - i / TRAIL) * fadeOut : 0;
      quat.setFromAxisAngle(tmp.set(rand(i) - 0.5, 1, rand(i + 3) - 0.5).normalize(), i * 0.9 + age * 6);
      fx.trail.setMatrixAt(i, m4.compose(history[i], quat, scl.setScalar(Math.max(0.001, k * 1.3))));
      fx.trail.setColorAt(i, confettiColors[i % 3]);
    }
    fx.trail.instanceMatrix.needsUpdate = true;
    if (fx.trail.instanceColor) fx.trail.instanceColor.needsUpdate = true;
  }

  /** Mueve un trozo de confeti o escombro y lo posa sobre las tablas si cae encima. */
  function moveBit(b: Bit, i: number, dt: number, drag: number): void {
    if (b.rest) return;
    b.v.multiplyScalar(drag);
    b.v.y -= (phase === 'success' ? 2.2 : 4.5) * dt;
    b.p.addScaledVector(b.v, dt);
    b.rot.x += b.spin * dt;
    b.rot.z += b.spin * 0.6 * dt;
    if (b.p.y > FLOOR_Y + 0.004 || !overDeck(b.p.x, b.p.z)) return;
    b.p.y = FLOOR_Y + 0.004 + (i % 5) * 0.001;
    b.rot.set(-Math.PI / 2, 0, b.rot.z);
    b.rest = true;
  }

  /** Confeti y escombros: caen aleteando; los que no caen en el tablado se pierden por debajo. */
  function stepBits(dt: number): void {
    if (!fx.confetti.visible) return;
    const drag = Math.exp(-dt * 1.6);
    bits.forEach((b, i) => {
      moveBit(b, i, dt, drag);
      quat.setFromEuler(b.rot);
      fx.confetti.setMatrixAt(i, m4.compose(b.p, quat, scl.setScalar(b.p.y < FLOOR_Y - 4 ? 0.001 : b.size)));
    });
    fx.confetti.instanceMatrix.needsUpdate = true;
  }

  /** Humo del tajo: sube, crece y se disipa. */
  function stepPuffs(dt: number): void {
    if (!fx.smoke.visible) return;
    const s = Math.max(0, age - CUT_AT);
    fx.smokeMat.opacity = 0.55 * clamp01(1 - s / 3.2);
    quat.identity();
    puffs.forEach((b, i) => {
      b.p.addScaledVector(b.v, dt);
      fx.smoke.setMatrixAt(i, m4.compose(b.p, quat, scl.setScalar(b.size * (0.6 + s * 0.9))));
    });
    fx.smoke.instanceMatrix.needsUpdate = true;
    if (fx.smokeMat.opacity <= 0) fx.smoke.visible = false;
  }

  /** Oculta todo al terminar un desenlace (o cuando el decorado ya subió fuera de cuadro). */
  function stepEnd(): void {
    const limit = phase === 'success' ? AFTER_SUCCESS : phase === 'failure' ? AFTER_FAILURE : Infinity;
    if (age > limit || stage.group.position.y - deckBase > 9) root.visible = false;
  }

  return {
    get clearance(): number {
      return deckBase + BATTEN_Y + 0.42;
    },
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        phase = 'idle';
        root.visible = false;
        restore();
        build = 0;
        return;
      }
      root.position.set(opts.x, opts.y, opts.z);
      deckBase = Math.max(0.3, TOWER_CARD.base + TOWER_CARD.slope * opts.y + TOWER_CARD.gap);
      if (opts.phase === phase) return;
      const prev = phase;
      phase = opts.phase;
      age = 0;
      root.visible = true;
      if (prev === 'idle' || prev === 'success' || prev === 'failure') {
        restore();
        build = phase === 'success' || phase === 'failure' ? FLY_TIME + 1 : 0;
      }
      throwFrom.copy(card.rig.position);
      spinFrom = card.rig.rotation.y;
      spinTo = (Math.ceil(spinFrom / (Math.PI * 2)) + 2) * Math.PI * 2;
      heads = 0;
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      build += dt;
      stepFly();
      root.updateMatrixWorld(true);
      const rise = stepTrap();
      stepCurtains(dt, t);
      stepFan(dt, t);
      stepBulbs(t);
      stepFootlights(t);
      stepLetters(dt, t);
      if (phase === 'success') stepSuccess(t);
      else if (phase === 'failure') stepFailure(dt, t);
      else stepCardStage(dt, t, rise);
      stepBits(dt);
      stepSpots(t);
      stepEnd();
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
