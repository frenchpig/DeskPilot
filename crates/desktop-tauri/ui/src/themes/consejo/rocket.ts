/**
 * Ship it de la piel Consejo: no despega un cohete, se inaugura una obra municipal a lo SimCity 2000. Sobre la torre
 * se monta un solar en obras con su grúa torre, y el release se levanta planta a planta hasta que el alcalde corta la
 * cinta. Todo avanza a pasos (10 por segundo), como el simulador redibujaba la ciudad.
 *
 * - preparing: se zonifica el solar (la raya comercial parpadea), se vierte la cimentación, la valla se planta pieza a
 *   pieza, la grúa crece tramo a tramo y gira la pluma hacia la pila de vigas.
 * - checking: la grúa sube una viga por planta y la estructura de acero en imprimación crece forjado a forjado.
 * - deploying: la fachada se cierra planta a planta tras el andamio, llegan los postes, la cinta y los vecinos, el
 *   alcalde ensaya con las tijeras y la grúa iza el rótulo LED «SHIP IT» hasta la azotea.
 * - success: el alcalde corta la cinta, salta el confeti, las ventanas se encienden de abajo arriba, el rótulo luce,
 *   se iza la bandera, los vecinos aplauden, se desmontan andamio, grúa y valla, y el dirigible cruza el cielo con la
 *   pancarta «¡INAUGURADO!».
 * - failure: incendio en el centro: las llamas bajan planta a planta, la grúa se ladea, el edificio se desploma en
 *   escombros humeantes, el rótulo y el lazo caen, la cinta se descuelga y los vecinos huyen.
 * - unconfirmed: obras paralizadas: el rótulo queda colgando del gancho, las balizas parpadean despacio y el cartel
 *   lleva la banda «PARALIZADA» (la escena pone la «?»).
 *
 * Con `prefers-reduced-motion` no hay pasos ni partículas: cada fase muestra su pose final.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import {
  APEX_H, BLD, CN, CRANE, FENCE, FH, FLOORS, JIB_Y, MAST_SEGS, PILE, PLINTH, ROOF_Y, SIGN_H, SIGN_ROOF, SIGN_START, TOP,
  buildBuilding, buildCrane, buildLot, buildSign, createKit, type Own,
} from './rocket-build.ts';
import {
  CONFETTI, HOLD, RIBBON, RIBBON_MID, RUBBLE, SCISSORS_AT, buildBlimp, buildCitizens, buildEffects, buildMayor, buildRibbon, buildScissors, onLot, rand,
} from './rocket-figures.ts';

type Three = typeof ThreeNs;
type Vec3 = ThreeNs.Vector3;
type Load = 'none' | 'girder' | 'panel';

/** Escala del conjunto respecto a sus medidas de diseño. */
const S = 1.25;
/** Giro del solar hacia la cámara del Mundo (vista en esquina, isométrica). */
const FACING = 0.12;
const STEPS_PER_SEC = 10;
const TICK = 1 / STEPS_PER_SEC;
/** Pasos finales de cada fase de obra. */
const PREP_END = 26;
const FLOOR_TICKS = 10;
const DEPLOY_END = 44;
/** Paso del despliegue en que queda congelada la obra paralizada (rótulo colgando del gancho). */
const STALL_AT = 31;
const COLLAPSE_AT = 10;
const AFTER_SUCCESS = 6.2;
const AFTER_FAILURE = 6.4;
const AFTER_CALM = 3;
const GRAVITY = 3.2;
/** Altura que libra el conjunto sobre el ancla (punta de la torre de la grúa). */
const CLEARANCE = (TOP + JIB_Y + APEX_H + 0.06) * S;
const HOOK_HIGH = 0.3;
const BEACON_OFF = 0x4a3e1c;
const LED_OFF = 0x6a6a70;

/** Pieza que cae y se tiende al tocar el solar o los escombros. */
interface Faller {
  obj: ThreeNs.Object3D;
  v: Vec3;
  w: Vec3;
  half: number;
  /** Giro en x al quedar tendida. */
  lie: number;
  live: boolean;
  rest: boolean;
}

/** Trozo de confeti: posición, velocidad y giro. */
interface Bit {
  p: Vec3;
  v: Vec3;
  spin: number;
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

/** Acota `n` a [lo, hi]. */
function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** Giro de la pluma y alcance del carro para llegar a (x, z) del solar. */
function aim(x: number, z: number): { a: number; r: number } {
  const dx = x - CRANE.x;
  const dz = z - CRANE.z;
  return { a: Math.atan2(-dz, dx), r: Math.hypot(dx, dz) };
}

const AT_PILE = aim(PILE.x + 0.04, PILE.z);
const AT_BLD = aim(BLD.x, BLD.z);
const AT_FRONT = aim(BLD.x, BLD.z + BLD.d / 2 + 0.05);
const AT_SIGN = aim(SIGN_START.x, SIGN_START.z);
const AT_ROOF = aim(SIGN_ROOF.x, SIGN_ROOF.z);
/** Caída del cable (desde la pluma) para que el gancho quede a la altura `y` del solar. */
const dropTo = (y: number): number => TOP + JIB_Y - y;

/**
 * Monta la inauguración del Ship it del Consejo.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control del Ship it con el contrato de `RocketFx`.
 */
export function createConsejoRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    bag.push(o);
    return o;
  };
  const calm = prefersCalm();
  const kit = createKit(THREE, own);
  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);
  const rig = new THREE.Group();
  rig.scale.setScalar(S);
  rig.rotation.y = FACING;
  root.add(rig);

  const lot = buildLot(kit);
  const crane = buildCrane(kit);
  const bld = buildBuilding(kit);
  const sign = buildSign(kit);
  const ribbon = buildRibbon(kit);
  const mayor = buildMayor(kit);
  const scissors = buildScissors(kit);
  const citizens = buildCitizens(kit);
  const blimp = buildBlimp(kit);
  rig.add(lot.group, crane.root, bld.group, sign.group, ribbon.group, mayor.group, scissors.group, blimp.group);
  for (const c of citizens) rig.add(c.group);
  const fx = buildEffects(kit, rig);

  const faller = (obj: ThreeNs.Object3D, half: number, lie: number): Faller => ({ obj, v: new THREE.Vector3(), w: new THREE.Vector3(), half, lie, live: false, rest: false });
  const signFall = faller(sign.group, 0.02, -Math.PI / 2);
  const bowFall = faller(ribbon.bow, 0.01, -Math.PI / 2);
  const cutFall = faller(scissors.group, 0.012, 0);
  const fallers = [signFall, bowFall, cutFall];
  const bits: Bit[] = Array.from({ length: CONFETTI }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), spin: 0, rest: false }));
  const dummy = new THREE.Object3D();
  const hookAt = new THREE.Vector3();

  let phase: RocketPhase = 'idle';
  let age = 0;
  let acc = 0;
  let tick = 0;
  /** Dónde está el rótulo: en el solar, en el gancho, en la azotea o cayendo. */
  let signAt: 'lot' | 'hook' | 'roof' | 'fall' = 'lot';

  /** Pone la grúa: giro, alcance del carro, caída del cable y carga. */
  function poseCrane(a: number, r: number, cable: number, load: Load): void {
    crane.slew.rotation.y = a;
    crane.trolley.position.x = r;
    crane.cable.scale.y = Math.max(0.01, cable);
    crane.cable.position.y = -cable / 2;
    crane.hook.position.y = -cable;
    crane.loads.girder.visible = load === 'girder';
    crane.loads.panel.visible = load === 'panel';
    hookAt.set(CRANE.x + Math.cos(a) * r, TOP + JIB_Y - cable, CRANE.z - Math.sin(a) * r);
  }

  /** Coloca el rótulo según dónde esté (salvo si cae, que lo mueve la física). */
  function poseSign(): void {
    if (signAt === 'fall') return;
    sign.group.visible = true;
    sign.group.rotation.set(0, 0, 0);
    if (signAt === 'lot') sign.group.position.set(SIGN_START.x, TOP, SIGN_START.z);
    else if (signAt === 'roof') sign.group.position.set(SIGN_ROOF.x, ROOF_Y + 0.02, SIGN_ROOF.z);
    else sign.group.position.set(hookAt.x, hookAt.y - 0.03 - SIGN_H, hookAt.z);
  }

  /** Torre de la grúa montada hasta `n` tramos (la pluma solo con la torre entera). */
  function mast(n: number): void {
    const segs = clamp(n, 0, MAST_SEGS);
    crane.mast.count = segs * 8;
    crane.slew.visible = segs >= MAST_SEGS;
  }

  /** Edificio: estructura de `frames` plantas, fachada de `clad` y andamio de `scaffold`. */
  function floors(frames: number, clad: number, scaffold: number): void {
    bld.floors.forEach((f, i) => {
      f.group.visible = i < frames;
      f.clad.visible = i < clad;
      f.clad.material = bld.dark;
      f.scaffold.visible = i < scaffold;
    });
    bld.lobby.visible = clad > 0;
    bld.roof.visible = frames >= FLOORS;
  }

  /** Balizas de obra. */
  const beacon = (color: number): void => {
    lot.beacons.color.setHex(color);
  };

  /** Valla con `n` piezas en pie. */
  const fence = (n: number): void => {
    for (const m of lot.fence) m.count = clamp(n, 0, FENCE);
  };

  /** Brazos del alcalde: giro de cada hombro y apertura lateral. */
  const mayorArms = (left: number, right = left, spread = 0): void => {
    mayor.arms[0].rotation.set(left, 0, -spread);
    mayor.arms[1].rotation.set(right, 0, spread);
  };

  /** Abre las tijeras `open` radianes. */
  const snip = (open: number): void => {
    scissors.blades[0].rotation.x = -open;
    scissors.blades[1].rotation.x = open;
  };

  /** Restablece el edificio (posiciones de planta, azotea, bandera y llamas). */
  function resetBuilding(): void {
    bld.group.visible = true;
    bld.plinth.visible = true;
    bld.plinth.scale.y = 1;
    bld.floors.forEach((f, i) => {
      f.group.position.set(0, PLINTH + i * FH, 0);
      f.group.rotation.set(0, 0, 0);
      f.group.scale.set(1, 1, 1);
      for (const fl of f.flames) fl.visible = false;
    });
    bld.roof.position.set(0, PLINTH + FLOORS * FH, 0);
    bld.roof.rotation.set(0, 0, 0);
    bld.flag.position.y = 0.06;
    bld.flag.rotation.set(0, 0, 0);
    floors(0, 0, 0);
  }

  /** Restablece cinta, alcalde, tijeras y vecinos (ocultos). */
  function resetFigures(): void {
    ribbon.group.visible = false;
    for (const p of ribbon.posts) {
      p.rotation.set(0, 0, 0);
      p.visible = true;
    }
    ribbon.left.rotation.set(0, 0, 0);
    ribbon.right.rotation.set(0, 0, 0);
    ribbon.bow.position.set(RIBBON_MID, RIBBON.y, RIBBON.z + 0.008);
    ribbon.bow.rotation.set(0, 0, 0);
    ribbon.bow.visible = true;
    mayor.group.visible = false;
    mayorArms(0);
    scissors.group.visible = false;
    scissors.group.position.set(SCISSORS_AT.x, SCISSORS_AT.y, SCISSORS_AT.z);
    scissors.group.rotation.set(SCISSORS_AT.tilt, 0, 0);
    snip(0.3);
    citizens.forEach((c) => {
      c.group.visible = false;
      c.group.position.set(c.home[0], TOP, c.home[1]);
      c.group.rotation.y = Math.atan2(RIBBON_MID - c.home[0], RIBBON.z - c.home[1]);
      c.arms[0].rotation.set(0, 0, 0);
      c.arms[1].rotation.set(0, 0, 0);
    });
  }

  /** Vuelve todo a la pose de reposo: solar en obras, nada construido, sin figuras ni efectos. */
  function resetAll(): void {
    lot.group.visible = true;
    lot.zone.visible = true;
    lot.site.visible = true;
    lot.board.visible = true;
    lot.strip.visible = false;
    fence(FENCE);
    beacon(CN.amber);
    crane.root.visible = true;
    crane.root.rotation.set(0, 0, 0);
    mast(MAST_SEGS);
    poseCrane(AT_PILE.a, AT_PILE.r, HOOK_HIGH, 'none');
    resetBuilding();
    signAt = 'lot';
    sign.group.visible = false;
    sign.led.color.setHex(LED_OFF);
    resetFigures();
    blimp.group.visible = false;
    for (const f of fallers) {
      f.live = false;
      f.rest = false;
    }
    fx.confetti.count = 0;
    fx.rubble.count = 0;
    for (const m of fx.smoke) m.visible = false;
    for (const m of fx.fires) m.visible = false;
  }

  /** Preparar: zonificar, cimentar, vallar y levantar la grúa. */
  function stepPreparing(k: number): void {
    lot.zone.visible = k >= 8 || k % 2 === 0;
    bld.plinth.scale.y = Math.max(0.05, Math.min(1, k / 4));
    bld.plinth.visible = k >= 1;
    fence(k - 2);
    lot.site.visible = k >= 6;
    lot.board.visible = k >= 10;
    mast(k >= 4 ? Math.floor((k - 4) / 2) + 1 : 0);
    const u = (k - 18) / 6;
    poseCrane(mix(0.5, AT_PILE.a, u), mix(0.35, AT_PILE.r, u), HOOK_HIGH + (k > PREP_END && (k >> 1) % 2 ? 0.01 : 0), 'none');
    signAt = 'lot';
    sign.group.visible = k >= 10;
    if (k >= 10) poseSign();
    beacon((k >> 1) % 2 ? CN.amber : BEACON_OFF);
  }

  /** Verificar: la grúa sube una viga por planta y la estructura crece. */
  function stepChecking(k: number): void {
    const i = Math.floor(k / FLOOR_TICKS);
    const c = k % FLOOR_TICKS;
    lot.drum.rotation.y = k * 0.8;
    beacon((k >> 1) % 2 ? CN.amber : BEACON_OFF);
    signAt = 'lot';
    poseSign();
    if (i >= FLOORS) {
      floors(FLOORS, 0, 0);
      const swing = Math.abs(((k / 12) % 2) - 1);
      poseCrane(mix(AT_PILE.a, AT_FRONT.a, swing), mix(AT_PILE.r, AT_FRONT.r, swing), HOOK_HIGH, 'none');
      return;
    }
    const target = dropTo(TOP + PLINTH + (i + 1) * FH + 0.08);
    const pile = dropTo(TOP + 0.16);
    // Guion de cada planta: [hacia el edificio 0..1, caída del cable, carga].
    const script: [number, number, Load][] = [
      [0, pile, 'girder'],
      [0, (pile + HOOK_HIGH) / 2, 'girder'],
      [0.33, HOOK_HIGH, 'girder'],
      [0.66, HOOK_HIGH, 'girder'],
      [1, HOOK_HIGH, 'girder'],
      [1, (HOOK_HIGH + target) / 2, 'girder'],
      [1, target, 'girder'],
      [1, target, 'none'],
      [0.5, HOOK_HIGH, 'none'],
      [0, (pile + HOOK_HIGH) / 2, 'none'],
    ];
    const [u, cable, load] = script[c];
    poseCrane(mix(AT_PILE.a, AT_BLD.a, u), mix(AT_PILE.r, AT_BLD.r, u), cable, load);
    floors(i + (c >= 7 ? 1 : 0), 0, 0);
  }

  /** Lleva el rótulo con la grúa: lo recoge del solar, lo sube y lo posa en la azotea (pasos 20..41). */
  function liftSign(k: number, sway: number): void {
    const low = dropTo(TOP + SIGN_H + 0.03);
    const roof = dropTo(ROOF_Y + 0.02 + SIGN_H + 0.03);
    signAt = k >= 39 ? 'roof' : k >= 26 ? 'hook' : 'lot';
    if (k <= 22) poseCrane(mix(AT_FRONT.a, AT_SIGN.a, (k - 19) / 3), mix(AT_FRONT.r, AT_SIGN.r, (k - 19) / 3), HOOK_HIGH, 'none');
    else if (k <= 25) poseCrane(AT_SIGN.a, AT_SIGN.r, mix(HOOK_HIGH, low, (k - 22) / 3), 'none');
    else if (k <= 29) poseCrane(AT_SIGN.a + sway, AT_SIGN.r, mix(low, 0.25, (k - 25) / 4), 'none');
    else if (k <= 34) poseCrane(mix(AT_SIGN.a, AT_ROOF.a, (k - 29) / 5) + sway, mix(AT_SIGN.r, AT_ROOF.r, (k - 29) / 5), 0.25, 'none');
    else if (k <= 38) poseCrane(AT_ROOF.a, AT_ROOF.r, mix(0.25, roof, (k - 34) / 4), 'none');
    else poseCrane(AT_ROOF.a, AT_ROOF.r, mix(roof, HOOK_HIGH, (k - 38) / 3), 'none');
    poseSign();
  }

  /** Pose del despliegue en el paso `k` (`sway` mece la pluma en la obra paralizada). */
  function poseDeploy(k: number, sway = 0): void {
    const clad = k >= 2 ? clamp(Math.floor((k - 2) / 4) + 1, 0, FLOORS) : 0;
    floors(FLOORS, clad, clad);
    if (k < 20) {
      const y = TOP + PLINTH + Math.min(FLOORS - 1, clad) * FH + FH / 2 + 0.1 - (Math.max(0, k - 2) % 4) * 0.02;
      const done = clad >= FLOORS;
      poseCrane(AT_FRONT.a, AT_FRONT.r, done ? HOOK_HIGH : dropTo(y), done ? 'none' : 'panel');
      signAt = 'lot';
      poseSign();
    } else {
      liftSign(k, sway);
    }
    ribbon.group.visible = true;
    ribbon.posts[1].visible = k >= 1;
    ribbon.left.visible = k >= 2;
    ribbon.right.visible = k >= 2;
    ribbon.bow.visible = k >= 3;
    citizens.forEach((c, i) => {
      c.group.visible = k >= 4 + i * 3;
      c.group.position.y = TOP + ((k + i * 2) % 7 === 0 ? 0.008 : 0);
    });
    mayor.group.visible = k >= 6;
    mayorArms(k >= 9 ? HOLD : 0);
    scissors.group.visible = k >= 9;
    snip(k % 6 < 3 ? 0.42 : 0.14);
  }

  /** Desplegar: fachada, andamio, cinta, vecinos y el rótulo subiendo a la azotea. */
  function stepDeploying(k: number): void {
    lot.drum.rotation.y = k * 0.5;
    beacon((k >> 1) % 2 ? CN.amber : BEACON_OFF);
    poseDeploy(Math.min(k, DEPLOY_END));
    if (k > DEPLOY_END) snip((k >> 1) % 3 ? 0.42 : 0.14);
  }

  /** Sin confirmar: obra paralizada con el rótulo colgando del gancho. */
  function stepUnconfirmed(k: number): void {
    const sway = calm ? 0 : (k >> 2) % 4 < 2 ? 0.03 : -0.03;
    poseDeploy(STALL_AT, sway);
    lot.strip.visible = true;
    beacon((k >> 2) % 2 ? CN.amber : BEACON_OFF);
    mayorArms(0);
    scissors.group.visible = false;
  }

  /** Lanza `n` trozos de confeti desde (x, y, z), empezando por el trozo `first`. */
  function burst(first: number, n: number, x: number, y: number, z: number): void {
    for (let i = first; i < first + n && i < CONFETTI; i += 1) {
      const a = i * 2.39;
      const sp = 0.35 + rand(i * 1.9) * 0.45;
      bits[i].p.set(x, y, z);
      bits[i].v.set(Math.cos(a) * sp, 1.3 + rand(i * 2.7) * 0.9, Math.sin(a) * sp);
      bits[i].spin = rand(i) * 6;
      bits[i].rest = false;
    }
    fx.confetti.count = Math.max(fx.confetti.count, Math.min(CONFETTI, first + n));
  }

  /** Avanza el confeti un paso: sube, revolotea con velocidad límite y se posa en el solar. */
  function stepConfetti(k: number): void {
    for (let i = 0; i < fx.confetti.count; i += 1) {
      const b = bits[i];
      if (!b.rest) {
        b.v.y = Math.max(-0.45, b.v.y - GRAVITY * TICK);
        b.v.x *= 0.92;
        b.v.z *= 0.92;
        b.p.addScaledVector(b.v, TICK);
        b.p.x += Math.sin(k * 0.9 + i) * 0.006;
        const floor = onLot(b.p.x, b.p.z) ? TOP + 0.004 : -3;
        if (b.p.y <= floor) {
          b.p.y = floor;
          b.rest = true;
        }
      }
      dummy.position.copy(b.p);
      dummy.rotation.set(b.rest ? 0 : k * 0.7 + b.spin, b.spin, b.rest ? 0 : k * 0.5);
      dummy.scale.set(0.03, 0.004, 0.02);
      dummy.updateMatrix();
      fx.confetti.setMatrixAt(i, dummy.matrix);
    }
    fx.confetti.instanceMatrix.needsUpdate = true;
  }

  /** Éxito: corte de cinta, confeti, luces, bandera, aplausos, desmontaje y dirigible con la pancarta. */
  function stepSuccess(k: number): void {
    lot.strip.visible = false;
    beacon(k >= 2 ? CN.green : CN.amber);
    snip(k < 2 ? 0.5 : 0);
    const cut = Math.min(1.45, Math.max(0, k - 1) * 0.4);
    ribbon.left.rotation.z = -cut;
    ribbon.right.rotation.z = cut;
    if (k === 2 && !bowFall.live) release(bowFall, 0.1, 0.6, 0.25, 6);
    bld.floors.forEach((f, i) => {
      f.clad.material = k >= 4 + i ? bld.lit : bld.dark;
    });
    if (k >= 9) sign.led.color.setHex(calm || (k >> 1) % 3 ? 0xffc21a : 0xffffff);
    bld.flag.position.y = mix(0.06, 0.3, (k - 6) / 8);
    bld.flag.rotation.y = calm ? 0 : (k % 2) * 0.18;
    const party = k >= 6;
    scissors.group.visible = !party;
    mayorArms(party ? (calm ? -2.9 : -2.7 - (k % 2) * 0.3) : HOLD, party ? -2.9 : HOLD, party ? 0.25 : 0);
    citizens.forEach((c, i) => {
      const hop = !calm && k >= 3 && (k + i) % 2 === 0;
      c.group.position.y = TOP + (hop ? 0.025 : 0);
      const clap = k >= 3 ? -2.5 - ((k + i) % 2) * 0.35 : 0;
      c.arms[0].rotation.set(clap, 0, -0.25);
      c.arms[1].rotation.set(clap, 0, 0.25);
    });
    if (calm) {
      ribbon.bow.visible = false;
      return;
    }
    if (k === 2) burst(0, CONFETTI / 2, RIBBON_MID, RIBBON.y + 0.04, RIBBON.z);
    if (k === 10) burst(CONFETTI / 2, CONFETTI / 2, SIGN_ROOF.x, ROOF_Y + SIGN_H, SIGN_ROOF.z);
    stepConfetti(k);
    teardown(k);
    flyBlimp(k);
    for (const f of fallers) fall(f);
  }

  /** Desmontaje a saltos: andamio de arriba abajo, pluma, torre de la grúa y valla. */
  function teardown(k: number): void {
    const scaffold = k >= 12 ? FLOORS - (k - 12) : FLOORS;
    bld.floors.forEach((f, i) => {
      f.scaffold.visible = i < scaffold;
    });
    if (k >= 18) mast(MAST_SEGS - (k - 17));
    crane.root.visible = k < 27;
    fence(k >= 20 ? FENCE - (k - 20) : FENCE);
    lot.site.visible = k < 34;
  }

  /** Dirigible: cruza el cielo sobre el solar remolcando la pancarta. */
  function flyBlimp(k: number): void {
    const u = (k - 4) / 48;
    blimp.group.visible = u >= 0 && u <= 1;
    if (!blimp.group.visible) return;
    const x0 = -2.5;
    const z0 = -1.1;
    const x1 = 2.5;
    const z1 = 1.3;
    blimp.group.position.set(mix(x0, x1, u), 1.5 + 0.3 * u + ((k >> 2) % 2) * 0.015, mix(z0, z1, u));
    blimp.group.rotation.set(0, Math.atan2(-(z1 - z0), x1 - x0), ((k >> 2) % 2) * 0.03);
    blimp.prop.rotation.x = k * 1.3;
    blimp.banner.rotation.x = (k >> 1) % 2 ? 0.1 : -0.1;
  }

  /**
   * Suelta una pieza con un impulso.
   *
   * @param f pieza.
   * @param vx velocidad x.
   * @param vy velocidad y.
   * @param vz velocidad z.
   * @param w velocidad de giro.
   */
  function release(f: Faller, vx: number, vy: number, vz: number, w: number): void {
    f.live = true;
    f.rest = false;
    f.obj.visible = true;
    f.v.set(vx, vy, vz);
    f.w.set(w, w * 0.4, w * 0.6);
  }

  /** Altura del suelo en (x, z): el solar, la pila de escombros que va creciendo o el vacío. */
  function floorAt(x: number, z: number): number {
    if (!onLot(x, z)) return -9;
    const r = Math.hypot(x - BLD.x, (z - BLD.z) / 0.85);
    return TOP + Math.max(0, 0.2 * (1 - r / 0.34)) * (fx.rubble.count / RUBBLE);
  }

  /** Integra una pieza un paso: cae, gira y se tiende al tocar suelo; se pierde si cae fuera del solar. */
  function fall(f: Faller): void {
    if (!f.live || f.rest) return;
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
    f.obj.rotation.set(f.lie, f.obj.rotation.y, 0);
    f.rest = true;
  }

  /** Humo: bocanadas que suben a saltos desde (x, y, z), cada una en su punto del ciclo. */
  function puffs(k: number, x: number, y: number, z: number, active: number): void {
    fx.smoke.forEach((m, i) => {
      m.visible = i < active;
      if (!m.visible) return;
      const u = calm ? (i + 1) / (fx.smoke.length + 1) : ((k + i * 3) % 18) / 18;
      m.position.set(x + (rand(i) - 0.5) * 0.2 + u * 0.25, y + u * 1.1, z + (rand(i + 4) - 0.5) * 0.16 - u * 0.1);
      m.rotation.set(i, i * 0.7 + k * 0.1, 0);
      m.scale.setScalar(0.07 + u * 0.18);
    });
  }

  /** Planta más alta en pie (estructura visible); -1 si no hay ninguna. */
  const topFloor = (): number => bld.floors.reduce((n, f, i) => (f.group.visible ? i : n), -1);

  /** Derrumbe: las plantas se aplastan unas sobre otras y crece la pila de escombros. */
  function collapse(k: number, top: number): void {
    const squash = Math.max(0.1, 1 - (k - COLLAPSE_AT) * 0.1);
    const fold = 1 - squash;
    bld.floors.forEach((f, i) => {
      f.group.position.set((rand(i + 5) - 0.5) * 0.1 * fold, PLINTH + i * FH * squash, 0);
      f.group.scale.y = Math.max(0.25, squash);
      f.group.rotation.z = (rand(i) - 0.5) * 0.5 * fold;
      if (squash <= 0.1) f.group.visible = false;
    });
    bld.roof.position.y = PLINTH + FLOORS * FH * squash;
    bld.roof.rotation.z = 0.3 * fold;
    bld.roof.visible = bld.roof.visible && squash > 0.45;
    if (top >= 0) fx.rubble.count = Math.round(RUBBLE * Math.min(1, (k - COLLAPSE_AT + 1) / 9));
  }

  /** La cinta se descuelga: los postes se tumban y el lazo cae. */
  function unhangRibbon(k: number): void {
    if (k < 12 || !ribbon.group.visible) return;
    const tip = Math.min(1.3, (k - 11) * 0.35);
    ribbon.posts[0].rotation.z = tip * 0.9;
    ribbon.posts[1].rotation.z = -tip;
    ribbon.left.rotation.z = -Math.min(1.4, tip * 1.2);
    ribbon.right.rotation.z = Math.min(1.4, tip * 1.2);
    if (k === 12 && ribbon.bow.visible) release(bowFall, -0.1, 0.3, 0.2, 5);
  }

  /** El rótulo cae: del gancho cuando la grúa se ladea, o de la azotea cuando se hunde. */
  function dropSign(k: number): void {
    if (signAt === 'hook' && k >= 8) {
      signAt = 'fall';
      release(signFall, 0.15, 0.2, 0.1, 4);
    }
    if (signAt === 'roof' && k >= COLLAPSE_AT) {
      signAt = 'fall';
      release(signFall, 0.35, 0.9, 0.25, 5);
    }
  }

  /** Fallo: incendio, vuelco de la grúa, derrumbe en escombros y desbandada. */
  function stepFailure(k: number): void {
    beacon(k % 2 ? CN.red : BEACON_OFF);
    lot.strip.visible = true;
    sign.led.color.setHex(0x8a2a20);
    const top = topFloor();
    bld.floors.forEach((f, i) => {
      const burning = k < COLLAPSE_AT + 6 && f.group.visible && i >= top - Math.floor(k / 2);
      f.flames.forEach((fl, j) => {
        fl.visible = burning;
        fl.scale.y = 0.16 * (calm ? 1 : 0.7 + 0.6 * rand(k * 3 + i * 7 + j));
      });
    });
    if (k >= COLLAPSE_AT) collapse(k, top);
    const tilt = Math.min(0.62, Math.max(0, k - 6) * 0.08);
    crane.root.rotation.set(tilt * 0.6, 0, -tilt * 0.75);
    dropSign(k);
    if (k === 2 && scissors.group.visible) release(cutFall, 0.05, 0.4, 0.15, 7);
    if (mayor.group.visible) mayorArms(k >= 2 ? -2.75 : HOLD, k >= 2 ? -2.75 : HOLD, k >= 2 ? -0.35 : 0);
    flee(k);
    unhangRibbon(k);
    const ruins = fx.rubble.count > 0;
    fx.fires.forEach((m, i) => {
      m.visible = ruins && k >= COLLAPSE_AT + 4;
      m.scale.y = 0.16 * (calm ? 1 : 0.6 + 0.7 * rand(k * 5 + i));
    });
    const smokeY = ruins ? TOP + 0.2 : TOP + PLINTH + (top + 1) * FH;
    puffs(k, BLD.x, smokeY, BLD.z, k >= 1 ? Math.min(fx.smoke.length, k + 2) : 0);
    for (const f of fallers) fall(f);
  }

  /** Los vecinos huyen hacia los bordes con los brazos en alto. */
  function flee(k: number): void {
    citizens.forEach((c, i) => {
      if (!c.group.visible || k < 3) return;
      const dx = c.home[0] - BLD.x;
      const dz = c.home[1] - BLD.z;
      const len = Math.hypot(dx, dz) || 1;
      const run = Math.min(0.2, (k - 3) * 0.03);
      c.group.position.set(clamp(c.home[0] + (dx / len) * run, -0.58, 0.58), TOP + (!calm && (k + i) % 2 ? 0.015 : 0), clamp(c.home[1] + (dz / len) * run, -0.58, 0.58));
      c.group.rotation.y = Math.atan2(dx, dz);
      c.arms[0].rotation.set(-2.9, 0, -0.3);
      c.arms[1].rotation.set(-2.9, 0, 0.3);
    });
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

  /** Movimiento reducido: salta a la pose final de la fase recién empezada. */
  function settleCalm(): void {
    if (phase === 'failure') {
      for (let i = 0; i < 40; i += 1) {
        tick += 1;
        step();
      }
      return;
    }
    const ends: Partial<Record<RocketPhase, number>> = { preparing: PREP_END, checking: FLOORS * FLOOR_TICKS, deploying: DEPLOY_END, success: 12 };
    tick = ends[phase] ?? tick;
    step();
  }

  /** Prepara un desenlace: el éxito parte siempre de la obra terminada; el fallo, de donde estuviera la obra. */
  function armOutcome(prev: RocketPhase): void {
    if (phase === 'success' || prev === 'idle' || prev === 'preparing') {
      resetAll();
      poseDeploy(DEPLOY_END);
    }
    lot.zone.visible = true;
    lot.site.visible = true;
    lot.board.visible = true;
    bld.plinth.visible = true;
    bld.plinth.scale.y = 1;
    mast(MAST_SEGS);
    fence(FENCE);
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
      if (phase === 'success' || phase === 'failure') armOutcome(prev);
      else resetAll();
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
