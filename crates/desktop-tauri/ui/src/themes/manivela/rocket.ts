/**
 * Ship it propio de la piel Manivela: un lanzacartuchos de cuerda. En un mundo de juguetes de cuerda y consolas de
 * bolsillo, «despachar» es dar cuerda a una caja de hojalata y soltar el resorte que dispara el cartucho del juego.
 * Al preparar, el aparato se monta pieza a pieza y el cartucho baja a la rampa; al verificar, la manivela gira a
 * saltos (tic, tac), la llave y los engranajes la siguen, el resorte se comprime y el medidor se llena muesca a
 * muesca; al desplegar, el gatillo traba, la caja tiembla, la hélice del cartucho se despliega y la pantalla cuenta
 * 3-2-1. En éxito el resorte se suelta, el cartucho sube girando su hélice de manivela con estela tramada, suena la
 * campanilla («¡ding!»), estalla un destello de píxeles y se iza el banderín a cuadros. En fallo el resorte salta
 * («¡sproing!»), la pantalla se invierte, el cartucho cae y se parte, y llave, engranajes y campanilla ruedan por el
 * zócalo entre polvo de bloques. Sin confirmar, queda a media cuerda con el cartucho atascado y un «zZz».
 * Solo tinta y papel, todo a pasos discretos (`STEP_FPS`); con `prefers-reduced-motion` no hay temblores, vuelos ni
 * oscilaciones: los desenlaces se muestran en su pose final.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import { type Body, createBurst, createDust, createShards, createSnore, createTrail, paintScreen, type ScreenArt } from './rocket-fx.ts';
import { BOX_TOP, buildRig, createKit, DECK_TOP, LIFT_MAX, NOTCHES, type Rig, SPRING_REST } from './rocket-parts.ts';
import { rand, TAU, type Own, type Three } from './world-bits.ts';
import { manivelaBodyH } from './world-build.ts';
import { MANIVELA_WORLD } from './world-palette.ts';

const INK = MANIVELA_WORLD.wire;
const PAPER = MANIVELA_WORLD.plaza;
/** Pasos por segundo: el aparato se mueve a saltos, como el resto del Mundo Manivela. */
const STEP_FPS = 10;
const STEP = 1 / STEP_FPS;
const SCALE = 1.25;
/** Compresión máxima del resorte con la cuerda llena. */
const SPRING_SQUEEZE = 0.22;
const GRAVITY = 9;
/** Salto del cartucho al soltarse el resorte, paso a paso (altura sobre la platina). */
const POP: readonly number[] = [0.25, 0.5, 0.62];
/** Paso en que la hélice ya tiene vueltas y el cartucho deja de flotar para subir. */
const HOVER_END = 9;
/** Pasos que dura cada desenlace antes de apagarse. */
const SUCCESS_STEPS = 52;
const FAILURE_STEPS = 46;
/** Base del cuerpo del juguete: `syncRocket` ancla en `h + 0.12` y el cuerpo mide `manivelaBodyH(h)`. */
const TOY_BASE = 0.12;
/** Ancla por debajo de la cual el juguete tiene su altura mínima (y el ancla puede venir del pomo, no de `h`). */
const TOY_MIN_ANCHOR = TOY_BASE + 1.29 + 0.12;
/** Altura del caballete sobre el techo del juguete: deja ver el cartucho y el mástil que el juguete lleva arriba. */
const STAND = 0.4;
/** Altura del conjunto (punta de las guías) sobre su zócalo, en unidades del aparato. */
const RIG_TOP = 1.62;
/** Hueco entre la punta de las guías y la marca «?» de la escena. */
const MARK_GAP = 0.35;
/** Altura objetivo de torre que se supone cuando el ancla no la revela (la mínima de una sesión activa). */
const TOWER_H_GUESS = 1.1;
/** Crecimiento de la torre mientras trabaja (`BUSY_GROW` de la escena). */
const BUSY_GROW = 1.14;
/** Huella del cuerpo del juguete, en unidades del aparato. */
const TOY_HALF_X = 0.45 / SCALE;
const TOY_HALF_Z = 0.26 / SCALE;

interface Home {
  p: ThreeNs.Vector3;
  r: ThreeNs.Euler;
  s: ThreeNs.Vector3;
  visible: boolean;
}

type Triple = readonly [number, number, number];

/** `prefers-reduced-motion`: sin temblores, vuelos ni oscilaciones (las fases se leen por pose y pantalla). */
function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Techo del juguete bajo el ancla. Con torres bajas el cuerpo tiene altura mínima y el ancla puede quedar por debajo
 * de su techo (viene del pomo de la manivela), así que se usa esa altura fija.
 *
 * @param anchorY altura del ancla que da la escena.
 * @returns altura del techo del juguete en el mundo.
 */
function toyTop(anchorY: number): number {
  const h = anchorY >= TOY_MIN_ANCHOR ? anchorY - TOY_BASE : 0;
  return TOY_BASE + manivelaBodyH(h);
}

/**
 * Altura objetivo de la torre a partir del ancla (la escena coloca la marca «?» respecto a ella).
 *
 * @param anchorY altura del ancla que da la escena.
 * @returns estimación conservadora (baja, para que la marca nunca quede dentro del aparato).
 */
function towerHeightGuess(anchorY: number): number {
  return anchorY >= TOY_MIN_ANCHOR ? (anchorY - TOY_BASE) / BUSY_GROW : TOWER_H_GUESS;
}

/**
 * Monta el lanzacartuchos de cuerda en el grafo de la escena.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control del Ship it.
 */
export function createManivelaRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    bag.push(o);
    return o;
  };
  const calm = reducedMotion();
  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);
  const rig = new THREE.Group();
  rig.scale.setScalar(SCALE);
  root.add(rig);

  const kit = createKit(THREE, own, INK, PAPER);
  const r: Rig = buildRig(kit, rig);
  const burst = createBurst(kit, rig, [0, 1.75, 0]);
  const trail = createTrail(kit, rig, 36);
  const snore = createSnore(kit, rig);
  const dust = createDust(kit, rig, 12);
  const shards = createShards(kit, rig);

  const homes = new Map<ThreeNs.Object3D, Home>();
  rig.traverse((o) => homes.set(o, { p: o.position.clone(), r: o.rotation.clone(), s: o.scale.clone(), visible: o.visible }));
  const cartHomeY = (len: number): number => BOX_TOP + 0.05 + len + 0.0225 + 0.3;

  let phase: RocketPhase = 'idle';
  let finished = false;
  let tick = 0;
  let acc = 0;
  const gapR = STAND / SCALE;
  /** Desplazamiento vertical del aparato respecto al ancla (para posarlo sobre el caballete). */
  let lift0 = 0;
  let anchorY = 0;
  let groundR = -2;
  let lift = 0;
  let painted = '';
  let bodies: Body[] = [];
  let cartBody: Body | null = null;

  /** Devuelve cada pieza a su sitio, sin efectos y con la carcasa sin invertir. */
  function restore(): void {
    for (const [o, h] of homes) {
      o.position.copy(h.p);
      o.rotation.copy(h.r);
      o.scale.copy(h.s);
      o.visible = h.visible;
    }
    invert(false);
    bodies = [];
    cartBody = null;
    lift = 0;
    applyGap();
  }

  /** «Pantalla invertida»: la carcasa y la pantalla intercambian tinta y papel. */
  function invert(on: boolean): void {
    kit.shell.color.setHex(on ? INK : PAPER);
    kit.shellLine.color.setHex(on ? PAPER : INK);
    r.screen.back.color.setHex(on ? INK : PAPER);
    r.screen.front.color.setHex(on ? PAPER : INK);
  }

  /** Apoya el caballete en el techo del juguete (patas y aspas) aunque el ancla quede por encima o por debajo. */
  function applyGap(): void {
    rig.position.y = lift0;
    for (const leg of r.stand.legs) {
      leg.scale.y = gapR + 0.02;
      leg.position.y = -gapR / 2;
    }
    r.stand.braces.forEach((b, i) => {
      b.position.y = -gapR * 0.45;
      if (i < 2) b.scale.set(0.035, 0.035, 0.34);
      else b.scale.set(0.62, 0.035, 0.035);
    });
  }

  /** Coloca resorte, platina, cartucho y medidor según la cuerda (0..1). */
  function setWind(w: number): void {
    const len = SPRING_REST - SPRING_SQUEEZE * w;
    r.spring.scale.y = len;
    r.platen.position.y = BOX_TOP + 0.05 + len;
    r.cart.position.y = cartHomeY(len);
    const lit = Math.round(w * NOTCHES);
    lightNotches(lit);
  }

  /** Muescas del medidor: las `lit` primeras llenas, el resto reducidas a un punto. */
  function lightNotches(lit: number): void {
    r.notches.forEach((n, i) => {
      const f = i < lit ? 1 : 0.35;
      n.scale.set(0.048 * f, 0.048 * f, 0.03);
    });
  }

  /** Repinta la pantalla solo si cambia el dibujo. */
  function screen(art: ScreenArt, step: number, wind = 0): void {
    const key = `${art}:${art === 'wind' ? Math.round(wind * 14) : step}`;
    if (key === painted) return;
    painted = key;
    paintScreen(r.screen, art, step, wind);
  }

  /** Gira manivela, llave y engranajes `n` octavos de vuelta (negativo = desenrolla). */
  function turn(n: number): void {
    r.crank.rotation.z = (n * TAU) / 8;
    r.key.rotation.z = (-n * TAU) / 8;
    r.gears[0].rotation.z = (n * TAU) / 12;
    r.gears[1].rotation.z = (-n * TAU) / 8;
  }

  /**
   * Suelo de los restos según dónde caen: tapa de la caja, cubierta del zócalo, techo del juguete o el suelo.
   *
   * @returns altura del suelo en unidades del aparato.
   */
  function floorAt(x: number, z: number): number {
    if (Math.abs(x) < 0.45 && Math.abs(z) < 0.31) return BOX_TOP + 0.02;
    if (Math.abs(x) < 0.65 && Math.abs(z) < 0.475) return DECK_TOP;
    if (Math.abs(x) < TOY_HALF_X && Math.abs(z) < TOY_HALF_Z) return -gapR;
    return groundR;
  }

  /** Suelta una pieza como resto con física a pasos. */
  function fling(obj: ThreeNs.Object3D, vel: Triple, spin: Triple, half: number): Body {
    const b: Body = { obj, vel: new THREE.Vector3(...vel), spin: new THREE.Vector3(...spin), rest: false, half };
    obj.visible = true;
    bodies.push(b);
    return b;
  }

  /** Un paso de física: gravedad, giro, rebote seco y reposo plano sobre el suelo. */
  function physics(): void {
    for (const b of bodies) {
      if (b.rest) continue;
      b.vel.y -= GRAVITY * STEP;
      b.obj.position.addScaledVector(b.vel, STEP);
      b.obj.rotation.x += b.spin.x * STEP;
      b.obj.rotation.y += b.spin.y * STEP;
      b.obj.rotation.z += b.spin.z * STEP;
      const floor = floorAt(b.obj.position.x, b.obj.position.z) + b.half;
      if (b.obj.position.y > floor) continue;
      b.obj.position.y = floor;
      b.vel.set(b.vel.x * 0.4, -b.vel.y * 0.3, b.vel.z * 0.4);
      b.spin.multiplyScalar(0.4);
      if (b.vel.y < 0.7) settle(b);
    }
  }

  /** Deja una pieza tumbada en reposo (giros redondeados a cuartos de vuelta, como en un sprite). */
  function settle(b: Body): void {
    b.rest = true;
    const q = Math.PI / 2;
    b.obj.rotation.x = Math.round(b.obj.rotation.x / q) * q;
    b.obj.rotation.z = Math.round(b.obj.rotation.z / q) * q + (b.half > 0.05 ? 0.12 : 0);
    if (b === cartBody) shatter();
  }

  /** El cartucho choca y se parte: mitades, jirones de etiqueta, astillas y polvo. */
  function shatter(): void {
    const at = r.cart.position;
    r.cart.visible = false;
    shards.bodies.forEach((b, i) => {
      const a = (i / shards.bodies.length) * TAU + rand(i) * 0.6;
      const v = i < 2 ? 1.1 : 0.9 + rand(i + 7) * 1.4;
      b.obj.position.set(at.x + (i < 2 ? (i ? 0.12 : -0.12) : 0), at.y, at.z);
      b.obj.rotation.set(0, 0, i < 2 ? (i ? -0.4 : 0.4) : rand(i) * 3);
      b.rest = false;
      b.vel.set(Math.cos(a) * v, 1.6 + rand(i + 2) * 1.8, Math.sin(a) * v * 0.8);
      b.spin.set(rand(i + 1) * 8, 0, (rand(i + 4) - 0.5) * 12);
      b.obj.visible = true;
      bodies.push(b);
    });
    dust.burst(at.x, at.y - 0.2, at.z);
  }

  /** Montaje pieza a pieza; el cartucho baja a saltos hasta la platina. */
  function stepPreparing(k: number): void {
    const stage = calm ? 9 : Math.floor(k / 2);
    const show = (list: readonly ThreeNs.Object3D[], from: number): void => {
      for (const o of list) o.visible = stage >= from;
    };
    show([r.box], 1);
    show([r.chute, r.spring, r.platen, r.latch], 2);
    show([r.fittings, r.crank, r.key, ...r.gears], 3);
    show([r.bellPost, r.bell, r.flagPole], 5);
    r.cart.visible = stage >= 4;
    const fall = calm ? 0 : Math.max(0, 1.2 - Math.max(0, k - 8) * 0.3);
    r.cart.position.y = cartHomeY(SPRING_REST) + fall;
    r.latch.rotation.z = stage >= 7 ? 0 : 1.1;
    r.flag.position.y = 0.14;
    screen('load', Math.floor(k / 3));
  }

  /** Dar cuerda: un octavo de vuelta cada dos pasos, con su «tic» o «tac». */
  function stepChecking(k: number): void {
    const n = Math.floor(k / 2);
    turn(n);
    const w = Math.min(1, n / NOTCHES);
    setWind(w);
    r.ticks[0].visible = k % 4 === 0;
    r.ticks[1].visible = k % 4 === 2;
    screen('wind', k, w);
  }

  /** Cuerda llena y gatillo trabado: la caja tiembla, la hélice se despliega y la pantalla cuenta 3-2-1. */
  function stepDeploying(k: number): void {
    setWind(1);
    const odd = k % 2 === 1;
    if (!calm) {
      r.spring.scale.y += odd ? 0.012 : -0.012;
      rig.position.x = odd ? 0.018 : -0.018;
      r.crank.rotation.z = odd ? 0.2 : -0.2;
    }
    const open = Math.min(1, 0.3 + k * 0.175);
    r.rotor.scale.set(open, 1, open);
    r.ticks[0].visible = !calm && !odd;
    r.ticks[1].visible = !calm && !odd;
    screen('count', k);
  }

  /** Éxito: el resorte se suelta y el cartucho sube girando su hélice; suena la campanilla y se iza el banderín. */
  function stepSuccess(k: number): void {
    const spring = [0.3, 0.55, 0.66, 0.58, 0.5][Math.min(k, 4)];
    r.spring.scale.y = spring;
    r.platen.position.y = BOX_TOP + 0.05 + spring;
    r.latch.rotation.z = 1.1;
    r.rotor.scale.set(1, 1, 1);
    lightNotches(NOTCHES - k);
    if (k < 16) turn(-k);
    screen('ok', k);
    if (calm) {
      r.cart.visible = k < 3;
      burst.show(k >= 1 && k < 12 ? 1 : -1);
      r.dings.visible = k < 20;
      r.flag.position.y = 0.68;
      return;
    }
    flyCart(k);
    // Dos destellos: al saltar del resorte y al arrancar la subida.
    const flash = k >= HOVER_END ? k - HOVER_END : k - 3;
    burst.show(flash >= 0 && flash <= 3 ? flash : -1);
    const ring = k >= 3 && k < 30;
    r.bell.rotation.z = ring ? (k % 4 < 2 ? 0.45 : -0.45) : 0;
    r.dings.visible = ring && k % 2 === 0;
    r.flag.position.y = 0.14 + Math.min(8, Math.max(0, k - HOVER_END)) * 0.068;
  }

  /**
   * Vuelo del cartucho: el resorte lo saca de la rampa, la hélice de manivela coge vueltas mientras flota y luego
   * sube acelerando a saltos con estela tramada hasta salir de cuadro.
   */
  function flyCart(k: number): void {
    trail.step();
    if (!r.cart.visible) return;
    r.rotor.rotation.y += k < POP.length ? 0.4 : 1.15;
    r.cart.rotation.z = k % 4 < 2 ? 0.05 : -0.05;
    if (k < POP.length) lift = POP[k];
    else if (k < HOVER_END) lift = POP[POP.length - 1] + (k % 2 ? 0.04 : 0);
    else lift += (1.5 + (k - HOVER_END) * 0.45) * STEP;
    r.cart.position.y = cartHomeY(SPRING_REST - SPRING_SQUEEZE) + lift;
    const climbing = k >= HOVER_END;
    r.speed.forEach((s, i) => (s.visible = climbing && (i + k) % 2 === 0));
    if (climbing) trail.drop(0, r.cart.position.y - 0.4, 0, k);
    if (r.cart.position.y > LIFT_MAX) r.cart.visible = false;
  }

  /** Primer paso del fallo: el resorte salta, la pantalla se invierte y el cartucho sale despedido torcido. */
  function snap(): void {
    setWind(0);
    invert(true);
    r.crack.visible = true;
    r.latch.rotation.z = 1.4;
    r.cart.position.y = cartHomeY(SPRING_REST - SPRING_SQUEEZE);
    r.platen.position.y = BOX_TOP + 0.05 + SPRING_REST - SPRING_SQUEEZE;
    r.spring.scale.y = 0.7;
    fling(r.spring, [1.3, 3.6, 0.5], [2, 0, 7], 0.12);
    fling(r.platen, [-0.7, 2.4, 0.3], [0, 0, -5], 0.025);
    cartBody = fling(r.cart, [0.45, 2.6, 0.3], [0.6, 0, 3.2], 0.12);
  }

  /** Fallo: tras el chasquido, el aparato se desarma pieza a pieza y los restos quedan en el zócalo. */
  function stepFailure(k: number): void {
    if (k === 0) snap();
    if (k === 1) {
      r.crank.rotation.z = -Math.PI / 2 + 0.3;
      r.chute.rotation.z = 0.07;
    }
    if (k === 2) {
      fling(r.key, [0.4, 1.3, -1.5], [0, 0, 9], 0.05);
      r.flagPole.rotation.z = -0.4;
      r.flag.position.y = 0.3;
    }
    if (k === 3) r.gears.forEach((g, i) => fling(g, [-1.3 - i * 0.4, 1.9 + i * 0.5, i ? 0.6 : -0.4], [6, 0, 4 - i * 8], 0.03));
    if (k === 4) {
      fling(r.bell, [-0.6, 1.1, -0.4], [0, 0, 5], 0.09);
      r.bellPost.rotation.z = 0.25;
    }
    physics();
    dust.step();
    screen('fail', k);
  }

  /** Sin confirmar: a media cuerda, cartucho atascado y torcido, la pantalla pregunta y el aparato ronca «zZz». */
  function stepUnconfirmed(k: number): void {
    setWind(0.5);
    r.cart.position.y += 0.18;
    r.cart.rotation.z = 0.12;
    r.crank.rotation.z = TAU / 8;
    snore.step(k, calm);
    screen('ask', k);
  }

  const STEPPERS: Partial<Record<RocketPhase, (k: number) => void>> = {
    preparing: stepPreparing,
    checking: stepChecking,
    deploying: stepDeploying,
    success: stepSuccess,
    failure: stepFailure,
    unconfirmed: stepUnconfirmed,
  };
  const LIFESPAN: Partial<Record<RocketPhase, number>> = { success: SUCCESS_STEPS, failure: FAILURE_STEPS };

  /** Avanza la fase un paso discreto y apaga el conjunto al terminar su desenlace. */
  function advance(): void {
    STEPPERS[phase]?.(tick);
    tick += 1;
    const life = LIFESPAN[phase];
    if (life !== undefined && tick >= life) {
      finished = true;
      root.visible = false;
    }
  }

  /** Arranca una fase desde la pose base (con movimiento reducido, el fallo salta a su pose final). */
  function enter(next: RocketPhase): void {
    phase = next;
    finished = false;
    tick = 0;
    acc = 0;
    painted = '';
    restore();
    setWind(next === 'preparing' || next === 'checking' ? 0 : 1);
    r.rotor.scale.set(0.3, 1, 0.3);
    if (calm && next === 'failure') {
      for (let k = 0; k < FAILURE_STEPS - 12; k += 1) stepFailure(k);
      dust.hide();
      tick = FAILURE_STEPS - 12;
      return;
    }
    advance();
  }

  /** Apaga y deja todo en reposo. */
  function idle(): void {
    if (phase !== 'idle') restore();
    phase = 'idle';
    finished = false;
    root.visible = false;
  }

  return {
    get clearance() {
      // La escena mide la marca desde `0.1 + t.h` (altura objetivo de la torre), no desde el ancla.
      return anchorY + lift0 + RIG_TOP * SCALE + MARK_GAP - 0.1 - towerHeightGuess(anchorY);
    },
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        idle();
        return;
      }
      root.position.set(opts.x, opts.y, opts.z);
      anchorY = opts.y;
      const off = toyTop(opts.y) + STAND - opts.y;
      if (Math.abs(off - lift0) > 0.005) {
        lift0 = off;
        groundR = -(opts.y + off) / SCALE;
        applyGap();
      }
      if (opts.phase !== phase) enter(opts.phase);
      root.visible = !finished;
    },
    frame(dt) {
      if (phase === 'idle' || !root.visible) return;
      acc += Math.min(dt, 0.25);
      while (acc >= STEP && root.visible) {
        acc -= STEP;
        advance();
      }
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
      homes.clear();
    },
  };
}
