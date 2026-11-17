/**
 * Ship it propio de la piel Aero (Frutiger Aero, 2007): no despega nada, se siembra al viento. Sobre el techo de la
 * torre se monta un jardín de cristal (plataforma blanca con estanque en anillo, koi, colina «Bliss», luces orbe que
 * giran como el anillo de espera de Vista y un aerogenerador que marca el viento) con un diente de león bajo una
 * campana de pétalos de cristal. Preparar = brota a cámara rápida (hojas dentadas, tallo, botón y flor amarilla);
 * verificar = la flor se cierra y se vuelve vilano mientras un halo de cristal lo escanea de arriba abajo; desplegar =
 * la campana se abre como un tulipán, sopla la brisa en cintas «swoosh» de luz y salen las primeras semillas, cada una
 * con su gota aguamarina (el paquete del release); éxito = ráfaga: el vilano entero se dispersa en espiral hacia el
 * cielo, sale el arco iris y un koi salta; fallo = se forma una nube de lluvia, el viento muere, el vilano se empapa,
 * el tallo se marchita y las semillas caen mojadas sobre la colina, la cubierta y el agua (queda un charco con ondas);
 * sin confirmar = el viento se calma y las semillas sueltas flotan en corro esperando. Con `prefers-reduced-motion`
 * no hay vaivenes ni partículas: cada fase muestra su pose final.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import { createBubbles, createGust, createHalo, createRainbow, createSparkles, createSplash, createStorm, createWind } from './rocket-air.ts';
import { STATUS, bladeGeometry, buildBud, buildKoi, buildPad, buildTurbine, openBud, type Koi } from './rocket-garden.ts';
import { CLEARANCE, FACING, SCALE, POND_R, POND_Y, approach, prefersCalm, smooth, type Own, type Three } from './rocket-kit.ts';
import { buildPlant, posePlant, type PlantScratch } from './rocket-plant.ts';
import { createSeeds } from './rocket-seeds.ts';

/** Segundos que queda la escena tras cada desenlace antes de apagarse. */
const AFTER_SUCCESS = 7.5;
const AFTER_FAILURE = 6;
const AFTER_CALM = 3;
/** Segundos que tarda la ráfaga del éxito en soltar todo el vilano. */
const RELEASE_TIME = 2.6;
/** Parte del vilano que se va con la brisa de desplegar (las primeras semillas). */
const TRICKLE_MAX = 0.12;
/** Tramo del éxito en que salta el koi. */
const LEAP_AT = 1.9;
const LEAP_TIME = 0.9;

/** Estado continuo de la escena: cada fase fija objetivos y los valores se acercan a su ritmo. */
interface State {
  grow: number;
  bloom: number;
  puff: number;
  lid: number;
  wind: number;
  wilt: number;
  cloud: number;
  soak: number;
  rainbow: number;
}

/** Objetivo y velocidad (por segundo) de cada valor en una fase. */
type Plan = { [K in keyof State]?: [target: number, rate: number] };

/**
 * Objetivos de la fase según cuánto lleva y cómo va la planta (el botón no abre hasta que el tallo ha crecido, etc.).
 *
 * @param phase fase activa.
 * @param age segundos desde que empezó.
 * @param s estado actual.
 * @returns plan de la fase.
 */
function planFor(phase: RocketPhase, age: number, s: State): Plan {
  if (phase === 'preparing') return { grow: [1, 0.55], bloom: [s.grow > 0.75 ? 1 : 0, 0.7], puff: [0, 2], lid: [0, 1], wind: [0.18, 0.5] };
  if (phase === 'checking') return { grow: [1, 1.5], bloom: [1, 1.5], puff: [s.bloom > 0.9 ? 1 : 0, 0.42], lid: [0, 1], wind: [0.3, 0.5] };
  if (phase === 'deploying') return { grow: [1, 2], bloom: [1, 2], puff: [1, 1.8], lid: [1, 0.7], wind: [0.75, 0.6] };
  if (phase === 'unconfirmed') return { grow: [1, 2], bloom: [1, 2], puff: [1, 2], lid: [1, 1], wind: [0.08, 0.8] };
  if (phase === 'success') {
    return { grow: [1, 2.5], bloom: [1, 2.5], puff: [1, 2.5], lid: [1, 2], wind: [1.7, 1.2], rainbow: [age > 1.4 ? 1 : 0, 0.8] };
  }
  if (phase === 'failure') {
    return {
      grow: [1, 2.5], bloom: [1, 2.5], puff: [1, 2.5], wind: [0, 1.5], cloud: [1, 1.6],
      soak: [age > 0.5 ? 1 : 0, 0.4], wilt: [age > 0.9 ? 1 : 0, 0.6],
    };
  }
  return {};
}

/** @returns el estado en reposo (nada brotado). */
function freshState(): State {
  return { grow: 0, bloom: 0, puff: 0, lid: 0, wind: 0, wilt: 0, cloud: 0, soak: 0, rainbow: 0 };
}

/**
 * Monta el Ship it Aero.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control del Ship it con su `clearance` para la marca «?».
 */
export function createAeroRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    bag.push(o);
    return o;
  };
  const calm = prefersCalm();
  const root = new THREE.Group();
  root.visible = false;
  root.rotation.y = FACING;
  root.scale.setScalar(SCALE);
  parent.add(root);

  const blade = bladeGeometry(THREE, own);
  const pad = buildPad(THREE, own, blade);
  const turbine = buildTurbine(THREE, own);
  const bud = buildBud(THREE, own);
  const plant = buildPlant(THREE, own);
  const kois: Koi[] = [buildKoi(THREE, own), buildKoi(THREE, own)];
  root.add(pad.group, turbine.group, plant.group, bud.group, ...kois.map((k) => k.fish));
  const seeds = createSeeds(THREE, own, root);
  const wind = createWind(THREE, own, root);
  const halo = createHalo(THREE, own, root);
  const sparkles = createSparkles(THREE, own, root);
  const bubbles = createBubbles(THREE, own, root);
  const rainbow = createRainbow(THREE, own, root);
  const storm = createStorm(THREE, own, root);
  const splash = createSplash(THREE, own, root);
  const gust = createGust(THREE, own, root);

  const k: PlantScratch = {
    m: new THREE.Matrix4(),
    q: new THREE.Quaternion(),
    tmp: new THREE.Quaternion(),
    axis: new THREE.Vector3(),
    p: new THREE.Vector3(),
    s: new THREE.Vector3(),
  };
  const headRel = new THREE.Matrix4();
  const headAt = new THREE.Vector3();
  const stream = new THREE.Vector3();
  const splashAt = new THREE.Vector3();
  const statusColor = new THREE.Color();

  let phase: RocketPhase = 'idle';
  /** Segundos de la fase (marca el guion; el movimiento reducido lo adelanta a la pose final). */
  let age = 0;
  /** Segundos reales desde que empezó la fase (para apagar tras el desenlace). */
  let shown = 0;
  let st = freshState();
  let trickle = 0;
  let dropped = false;
  /** Segundo de la fase en que arrancó la ráfaga del éxito (−1 = aún no). */
  let gustAt = -1;

  /** Vuelve todo al jardín recién plantado. */
  function reset(): void {
    st = freshState();
    trickle = 0;
    dropped = false;
    gustAt = -1;
    seeds.reset();
    bubbles.reset();
    storm.reset();
  }

  /** Acerca cada valor del estado a su objetivo de fase. */
  function advance(dt: number): void {
    const plan = planFor(phase, age, st);
    for (const key of Object.keys(plan) as (keyof State)[]) {
      const [target, rate] = plan[key] as [number, number];
      st[key] = approach(st[key], target, calm ? Infinity : rate * dt);
    }
  }

  /** Matriz de la cabezuela respecto a la raíz, recorriendo la cadena del tallo. */
  function measureHead(): void {
    plant.group.updateMatrix();
    headRel.copy(plant.group.matrix);
    for (const j of plant.joints) {
      j.updateMatrix();
      headRel.multiply(j.matrix);
    }
    plant.head.updateMatrix();
    headRel.multiply(plant.head.matrix);
    headAt.setFromMatrixPosition(headRel);
  }

  /** Suelta semillas: goteo con la brisa de desplegar y ráfaga completa en el éxito. */
  function releaseSeeds(dt: number): void {
    const ready = st.puff > 0.95 && st.lid > 0.6;
    if (!ready) return;
    if (phase === 'deploying') {
      trickle = Math.min(TRICKLE_MAX, trickle + dt * 0.03);
      seeds.release(trickle);
    } else if (phase === 'success') {
      if (gustAt < 0) gustAt = age;
      trickle = Math.min(1, Math.max(trickle, TRICKLE_MAX) + dt / RELEASE_TIME);
      seeds.release(trickle);
    }
  }

  /** Luces del borde (anillo de espera de Vista), farolillos y orbe del aerogenerador según la fase. */
  function lights(t: number): void {
    const busy = phase === 'preparing' || phase === 'checking' || phase === 'deploying';
    const tone = phase === 'success' ? STATUS.ok : phase === 'failure' ? STATUS.bad : phase === 'unconfirmed' ? STATUS.wait : STATUS.busy;
    statusColor.setHex(tone);
    pad.lightOn.color.copy(statusColor);
    pad.lightOn.emissive.copy(statusColor).multiplyScalar(0.55);
    pad.lamps.color.copy(statusColor);
    turbine.orb.color.copy(statusColor);
    const speed = phase === 'deploying' ? 22 : phase === 'checking' ? 14 : 9;
    const head = calm ? 0 : Math.floor(t * speed) % 20;
    const blink = phase === 'failure' ? Math.floor(t * 3) % 2 === 0 : phase === 'unconfirmed' ? Math.sin(t * 2.4) > -0.2 : true;
    pad.chase.forEach((m, i) => {
      const lit = busy ? (i - head + 20) % 20 < 5 : blink;
      m.material = lit ? pad.lightOn : pad.lightOff;
    });
  }

  /** Koi del estanque: nadan en el anillo y uno salta de alegría en el éxito. */
  function swim(t: number): void {
    kois.forEach((koi, i) => {
      let a = t * 0.45 + i * Math.PI;
      let y = POND_Y - 0.004;
      let pitch = 0;
      const u = (age - LEAP_AT) / LEAP_TIME;
      const leaping = i === 0 && phase === 'success' && !calm && u > 0 && u < 1;
      if (leaping) {
        a += u * 1.1;
        y += Math.sin(u * Math.PI) * 0.5;
        pitch = Math.cos(u * Math.PI) * 1.1;
      }
      koi.fish.position.set(Math.cos(a) * POND_R, y, Math.sin(a) * POND_R);
      koi.fish.rotation.set(0, -(a + Math.PI / 2), pitch);
      koi.tail.rotation.y = calm ? 0 : Math.sin(t * 9 + i) * 0.5;
      if (leaping) splashAt.copy(koi.fish.position);
    });
    const u = (age - LEAP_AT - LEAP_TIME) / 0.8;
    splash.update(phase === 'success' && !calm && u > 0 ? splashAt : null, u);
  }

  /** Halo de escaneo, destellos y burbujas según la fase. */
  function flourish(dt: number, t: number): number | null {
    const scan = phase === 'checking' && st.puff > 0.6 && !calm ? Math.cos(t * 1.6) * 0.95 : null;
    halo.update(headAt, scan);
    const level = calm ? 0 : phase === 'checking' ? 0.7 : phase === 'deploying' ? 0.45 : phase === 'success' ? 1 : 0;
    if (phase === 'success') stream.set(headAt.x + 0.9 + age * 0.35, headAt.y + 0.6 + age * 0.45, headAt.z);
    else stream.copy(headAt);
    sparkles.update(t, level, stream, phase === 'success' ? 1 : 0.5);
    const rate = { preparing: 0.3, checking: 0.4, deploying: 0.7, success: 1, failure: 0.2, unconfirmed: 0.15, idle: 0 }[phase];
    bubbles.update(dt, t, calm ? 0 : rate);
    return scan;
  }

  /** Avanza la escena `dt` segundos (con `dt = 0` solo posa). */
  function step(dt: number, t: number): void {
    const tt = calm ? 0 : t;
    advance(dt);
    if (phase === 'failure' && !dropped && age > 1) {
      dropped = true;
      seeds.drop(calm ? 0 : 1.4);
    }
    posePlant(plant, { grow: st.grow, bloom: st.bloom, puff: st.puff, sway: calm ? 0 : 0.4 + st.wind * 0.8, wilt: st.wilt, t: tt }, k);
    openBud(bud, st.lid);
    measureHead();
    releaseSeeds(dt);
    const scan = flourish(dt, tt);
    const grown = smooth(0.35, 1, st.puff);
    seeds.update(dt, tt, { headRel, grown, wind: st.wind, headAt, scan, soak: st.soak });
    turbine.rotor.rotation.z -= calm ? 0 : dt * (0.5 + st.wind * 9);
    wind.update(tt, phase === 'failure' ? st.wind * 0.6 : st.wind);
    rainbow.update(st.rainbow);
    gust.update(headAt, phase === 'success' && gustAt >= 0 && !calm ? age - gustAt : -1);
    const rain = phase === 'failure' ? smooth(0.4, 0.9, st.cloud) * (1 - smooth(4.5, 5.5, age)) : 0;
    storm.update(dt, tt, st.cloud, calm ? 0 : rain, st.soak);
    lights(tt);
    swim(tt);
  }

  /** Movimiento reducido: salta a la pose final de la fase recién empezada. */
  function settleCalm(): void {
    if (phase === 'success') {
      age = RELEASE_TIME;
      step(0, 0);
      seeds.release(1);
    } else if (phase === 'failure') {
      age = 2;
      step(0, 0);
    }
    seeds.settle();
  }

  return {
    clearance: CLEARANCE,
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        phase = 'idle';
        root.visible = false;
        reset();
        return;
      }
      root.position.set(opts.x, opts.y, opts.z);
      if (opts.phase === phase) return;
      const prev = phase;
      phase = opts.phase;
      age = 0;
      shown = 0;
      root.visible = true;
      if (prev === 'idle' || prev === 'success' || prev === 'failure') reset();
      if (prev === 'unconfirmed') seeds.resume();
      if (phase === 'unconfirmed') seeds.hold();
      if (calm) settleCalm();
      step(0, 0);
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      shown += dt;
      step(dt, t);
      const after = calm ? AFTER_CALM : phase === 'success' ? AFTER_SUCCESS : AFTER_FAILURE;
      if ((phase === 'success' || phase === 'failure') && shown > after) root.visible = false;
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
