/**
 * Ship it de la piel Llama: no despega un cohete, se graba un disco. Del techo del deck sale un mástil cromado que
 * sube a golpes un grabador de CD de 1999; se abre la tapa (por dentro, un visualizador de espectro), cae un CD-R
 * virgen en el pozo y el brazo láser lo graba pista a pista.
 *
 * - preparing: el mástil se estira, el grabador se despliega, se encienden los LEDs, se abre la tapa y cae el disco.
 * - checking: «SIMULACIÓN»: el disco gira y el brazo barre de dentro afuera con el láser ámbar (calibración OPC).
 * - deploying: «GRABANDO»: el láser rojo avanza pista a pista y las quema (se oscurecen); suben píxeles de datos,
 *   el disco suelta ondas y el visualizador enloquece.
 * - success: cierra la sesión, aparca el brazo, expulsa el disco, que sube, se pone de cara, se vuelve de oro y queda
 *   enmarcado en su placa de «DISCO DE ORO» entre rayos y chispas; luego la placa sale volando y el grabador se recoge.
 * - failure: «BUFFER UNDERRUN»: el láser se queda clavado y chamusca una pista, el disco se bambolea y estalla en
 *   esquirlas que quedan sobre la cubierta y el techo (una media luna se queda en el pozo, el posavasos) entre humo;
 *   el visualizador cae a una raya roja y la tapa se queda torcida. Luego se recoge todo.
 * - unconfirmed: el disco gira despacio, el brazo queda levantado y el visualizador marca «||» (la escena pone la «?»).
 *
 * La piel se mueve a golpes (`motionProfile: 'steps'`): mástil, tapa, oro y marco avanzan por pasos. Con
 * `prefers-reduced-motion` no hay giros ni partículas: cada fase muestra su pose final.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import {
  APEX, ARM, ARM_PARK, BARS, BURN, DECK_D, DECK_TOP, DECK_W, GOLD, LID_L, MAST_H, PIXELS, R_IN, R_OUT, SMOKE, TRACKS, WELL,
  armAngleFor, armHeading, armPoint, buildBurner,
} from './rocket-build.ts';
import { paintFrontLcd, paintScreen, type Ink } from './rocket-tex.ts';
import { bandLevel } from './world-lcd.ts';
import { AMBER, LCD_GREEN, WARN, rand } from './world-tex.ts';

type Three = typeof ThreeNs;

/** Giro del conjunto hacia la cámara del Mundo. */
const FACING = 0.3;
/** Escala global del conjunto respecto a la torre. */
const SCALE = 1.05;
/** Montaje: mástil, despliegue, tapa y caída del disco (segundos desde el inicio). */
const MAST_T = 0.48;
const POP_T = 0.32;
const LID_AT = 0.9;
const LID_T = 0.6;
const DROP_AT = 1.4;
const DROP_T = 0.45;
const LID_OPEN = Math.PI / 2 + 0.3;
/** Éxito. */
const S_FILL = 0.5;
const S_EJECT = 0.8;
const S_RISE = 0.7;
const S_FLIP = 0.45;
const S_GOLD = 1.55;
const S_FRAME = 1.9;
const S_FLY = 4.1;
const S_PACK = 4.7;
const AFTER_SUCCESS = 6.0;
/** Fallo. */
const F_CRACK = 1.0;
const F_LID = 1.4;
const F_PACK = 4.0;
const AFTER_FAILURE = 5.4;
const GRAVITY = 5.5;
const DISC_Y = DECK_TOP + 0.03;
const TRACK_W = (R_OUT - R_IN) / TRACKS;
/** Rejilla de los píxeles de datos (se mueven a saltos, como en una LCD). */
const PX = 0.035;

const clamp01 = (u: number): number => Math.min(1, Math.max(0, u));
const easeOut = (u: number): number => 1 - (1 - clamp01(u)) ** 3;
/** Avance en `n` pasos secos. */
const steps = (u: number, n: number): number => Math.floor(clamp01(u) * n) / n;
const snap = (v: number): number => Math.round(v / PX) * PX;

/** Esquirla del CD que cae y se posa. */
interface Shard {
  obj: ThreeNs.Mesh;
  v: ThreeNs.Vector3;
  w: ThreeNs.Vector3;
  rest: boolean;
  mid: number;
}

/** Reduce movimiento: lo decide el sistema; en Node no hay `window`. */
function prefersCalm(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Monta el grabador de CD de la piel Llama.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control de la animación del Ship it.
 */
export function createLlamaRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(o: T): T => {
    bag.push(o);
    return o;
  };
  const calm = prefersCalm();
  const root = new THREE.Group();
  root.visible = false;
  root.rotation.y = FACING;
  root.scale.setScalar(SCALE);
  parent.add(root);
  const b = buildBurner(THREE, own, root);
  const { disc, arm, lid, award, fx, deck } = b;

  const shards: Shard[] = b.shards.map((obj) => {
    const p = (obj.geometry as ThreeNs.CylinderGeometry).parameters;
    return { obj, v: new THREE.Vector3(), w: new THREE.Vector3(), rest: false, mid: p.thetaStart + p.thetaLength / 2 };
  });
  const peakLv = new Float32Array(BARS);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const col = new THREE.Color();
  const cWhite = new THREE.Color(0xffffff);
  const cEdge = new THREE.Color(0xc8d4da);
  const cGold = new THREE.Color(GOLD);
  const cGreen = new THREE.Color(LCD_GREEN);
  const cAmber = new THREE.Color(AMBER);
  const cWarn = new THREE.Color(WARN);
  const cSmoke = [0x2c3236, 0x3a3f44, 0x4a1a14].map((c) => new THREE.Color(c));

  let phase: RocketPhase = 'idle';
  let age = 0;
  let build = 0;
  let spinRate = 0;
  let progress = 0;
  let armA = ARM_PARK;
  let lift = 0;
  let cracked = false;
  let stuck = 0;
  let pixelTone = -1;
  let lcdKey = '';
  let screenKey = '';

  /** Deja todo listo para una nueva grabación. */
  function restore(): void {
    disc.rig.position.set(WELL.x, DISC_Y, WELL.z);
    disc.rig.rotation.set(0, 0, 0);
    disc.rig.visible = false;
    disc.tilt.rotation.set(0, 0, 0);
    disc.tilt.visible = true;
    disc.spin.rotation.set(0, 0, 0);
    disc.topMat.color.copy(cWhite);
    disc.topMat.emissive.setHex(0);
    disc.edgeMat.color.copy(cEdge);
    disc.edgeMat.emissive.setHex(0);
    disc.sheenMat.color.setHex(0xbfe8ff);
    for (const m of disc.trackMats) m.opacity = 0;
    for (const r of disc.rings) r.visible = false;
    for (const s of shards) {
      s.obj.visible = false;
      s.rest = false;
    }
    award.group.visible = false;
    award.group.position.set(APEX.x, APEX.y, APEX.z - 0.06);
    fx.pixels.visible = false;
    fx.smoke.visible = false;
    fx.flash.visible = false;
    lid.hinge.rotation.set(0, 0, 0);
    peakLv.fill(0);
    spinRate = 0;
    progress = 0;
    armA = ARM_PARK;
    lift = 0;
    cracked = false;
    lcdKey = '';
    screenKey = '';
  }

  /** Cuánto se ha recogido el conjunto al final de un desenlace (0–1). */
  function packAmount(): number {
    if (calm) return 0;
    if (phase === 'success') return clamp01((age - S_PACK) / 1.1);
    if (phase === 'failure') return clamp01((age - F_PACK) / 1.2);
    return 0;
  }

  /** Mástil telescópico y despliegue del grabador (a golpes), y su recogida final. */
  function stepMast(): void {
    const pack = packAmount();
    const up = calm ? 1 : steps(build / MAST_T, 4) * (1 - steps((pack - 0.45) / 0.55, 4));
    const pop = calm ? 1 : steps((build - MAST_T) / POP_T, 4) * (1 - steps(pack / 0.45, 4));
    const top = 0.06 + (MAST_H - 0.06) * up;
    deck.position.y = top;
    deck.scale.setScalar(Math.max(0.001, 0.2 + 0.8 * pop));
    deck.visible = pop > 0;
    b.mast.sections.forEach((s, i) => {
      const from = 0.04 + i * (top - 0.04) * 0.3;
      const h = Math.max(0.001, top - from);
      s.scale.y = h;
      s.position.y = from + h / 2;
    });
    b.mast.cable.scale.y = Math.max(0.001, top);
  }

  /** Apertura de la tapa (0–1) según la fase. */
  function lidAmount(): number {
    if (calm) return phase === 'failure' ? 0.5 : 1;
    const opening = steps((build - LID_AT) / LID_T, 6);
    if (phase === 'success') return opening * (1 - steps((age - S_PACK) / 0.45, 6));
    if (phase === 'failure') return opening * (1 - 0.5 * steps((age - F_LID) / 0.3, 3));
    return opening;
  }

  /** Tapa: abre por pasos; en el fallo cae a medias y se tuerce como si se soltara una bisagra. */
  function stepLid(): void {
    lid.hinge.rotation.x = -LID_OPEN * lidAmount();
    const crooked = phase === 'failure' ? (calm ? 1 : steps((age - F_LID) / 0.3, 3)) : 0;
    lid.hinge.rotation.z = 0.09 * crooked;
  }

  /** Velocidad de giro deseada del disco. */
  function spinTarget(): number {
    if (calm) return 0;
    switch (phase) {
      case 'preparing': return build > DROP_AT + DROP_T ? 2 : 0;
      case 'checking': return 7;
      case 'deploying': return 24;
      case 'unconfirmed': return 1.4;
      case 'success': return age < S_EJECT ? 20 : 4;
      case 'failure': return cracked ? 0 : 24 * (1 - clamp01(age / F_CRACK) * 0.7);
      default: return 0;
    }
  }

  /** Caída del disco al pozo durante la preparación (con un pequeño rebote). */
  function stepDrop(): void {
    if (phase === 'failure' && cracked) return;
    const u = calm ? 1 : (build - DROP_AT) / DROP_T;
    disc.rig.visible = u >= 0;
    const fall = u < 1 ? (1 - clamp01(u)) ** 2 * 0.9 : Math.abs(Math.sin((u - 1) * 9)) * 0.04 * Math.exp(-(u - 1) * 6);
    disc.rig.position.set(WELL.x, DISC_Y + fall, WELL.z);
  }

  /** Avance de la grabación (0–1) y pistas quemadas. */
  function stepBurn(dt: number, t: number): void {
    if (phase === 'deploying') progress = Math.max(progress, calm ? 0.66 : 0.92 * (1 - Math.exp(-age / 6)));
    if (phase === 'success') progress = calm ? 1 : Math.min(1, progress + dt * (1.2 / S_FILL));
    const burned = Math.floor(progress * TRACKS + 1e-6);
    const gold = phase === 'success' ? (calm ? 1 : steps((age - S_GOLD) / 0.4, 4)) : 0;
    const scanning = phase === 'checking' ? Math.floor((radiusNow() - R_IN) / TRACK_W) : -1;
    disc.trackMats.forEach((m, i) => {
      if (phase === 'failure' && i === stuck) {
        m.color.setHex(0x120606);
        m.opacity = calm ? 0.9 : 0.4 + 0.5 * clamp01(age / F_CRACK);
      } else if (gold > 0) {
        m.color.copy(cGold);
        m.opacity = 0.35 * gold;
      } else if (i < burned) {
        m.color.setHex(BURN);
        m.opacity = 0.55;
      } else if (i === burned && phase === 'deploying') {
        m.color.copy(cWarn);
        m.opacity = calm ? 0.4 : 0.3 + 0.2 * Math.abs(Math.sin(t * 20));
      } else if (i === scanning) {
        m.color.copy(cAmber);
        m.opacity = 0.22;
      } else m.opacity = 0;
    });
  }

  /** Radio del disco bajo la lente con la apertura actual del brazo. */
  function radiusNow(): number {
    const p = armPoint(armA);
    return Math.hypot(p.x - WELL.x, p.z - WELL.z);
  }

  /** Apertura y cabeceo deseados del brazo láser. */
  function armTarget(): { a: number; lift: number } {
    switch (phase) {
      case 'checking': {
        const r = (R_IN + R_OUT) / 2 + (calm ? 0 : Math.sin(age * 1.5)) * (R_OUT - R_IN) / 2;
        return { a: armAngleFor(r), lift: 0 };
      }
      case 'deploying': {
        const burned = Math.min(TRACKS - 1, Math.floor(progress * TRACKS));
        return { a: armAngleFor(R_IN + (burned + 0.5) * TRACK_W), lift: 0 };
      }
      case 'unconfirmed': return { a: armA, lift: 0.24 };
      case 'success': return age < S_FILL && !calm ? { a: armAngleFor(R_OUT - 0.01), lift: 0 } : { a: ARM_PARK, lift: 0 };
      case 'failure': {
        if (!cracked) return { a: armA, lift: 0 };
        const k = calm ? 1 : age - F_CRACK;
        return { a: armA, lift: calm ? -0.06 : 0.4 * Math.exp(-k * 3) - 0.06 * clamp01(k * 2) };
      }
      default: return { a: ARM_PARK, lift: 0 };
    }
  }

  /** El láser está encendido. */
  function laserOn(): boolean {
    if (phase === 'checking' || phase === 'deploying') return true;
    if (phase === 'success') return !calm && age < S_FILL;
    return phase === 'failure' && !cracked;
  }

  /** Mueve el brazo y coloca el haz y el punto de luz. */
  function stepArm(dt: number, t: number): void {
    const target = armTarget();
    armA += (target.a - armA) * (calm ? 1 : 1 - Math.exp(-dt * 6));
    lift += (target.lift - lift) * (calm ? 1 : 1 - Math.exp(-dt * 10));
    const jitter = phase === 'failure' && !cracked && !calm ? Math.sin(t * 61) * 0.01 : 0;
    arm.yaw.rotation.y = -armHeading(armA + jitter);
    arm.pitch.rotation.z = lift;
    const on = laserOn();
    arm.beam.visible = arm.glow.visible = arm.dot.visible = on;
    const tone = phase === 'checking' ? cAmber : cWarn;
    arm.lensMat.color.copy(on ? tone : col.setHex(0x3a1410));
    if (on) aimBeam(t, tone, jitter);
  }

  /** Haz, halo y punto de luz del láser encendido. */
  function aimBeam(t: number, tone: ThreeNs.Color, jitter: number): void {
    const len = ARM.y - 0.034 - (DISC_Y + 0.008);
    const heat = phase === 'failure' ? clamp01(age / F_CRACK) : 0;
    const flare = 1 + heat * 1.6;
    const flick = calm ? 1 : 0.75 + 0.25 * Math.abs(Math.sin(t * 37));
    arm.beam.scale.set(0.012 * flare, len, 0.012 * flare);
    arm.beam.position.y = -0.034 - len / 2;
    arm.glow.scale.set(0.05 * flare, len, 0.05 * flare);
    arm.glow.position.y = arm.beam.position.y;
    arm.beamMat.color.copy(tone).lerp(cWhite, heat * 0.5);
    arm.beamMat.opacity = 0.85 * flick;
    arm.glowMat.color.copy(tone);
    arm.glowMat.opacity = 0.22 * flick * flare;
    const p = armPoint(armA + jitter);
    arm.dot.position.set(p.x, DISC_Y + 0.012, p.z);
    arm.dot.scale.setScalar(0.07 * flare * flick);
    arm.dotMat.color.copy(arm.beamMat.color);
  }

  /** Giro del disco y bamboleo previo al estallido. */
  function stepSpin(dt: number): void {
    spinRate += (spinTarget() - spinRate) * (calm ? 1 : 1 - Math.exp(-dt * 3));
    disc.spin.rotation.y += spinRate * dt;
    const wob = phase === 'failure' && !cracked && !calm ? clamp01(age / F_CRACK) * 0.13 : 0;
    disc.tilt.rotation.set(Math.sin(age * 15) * wob, 0, Math.cos(age * 15) * wob);
  }

  /** Éxito: expulsión, subida, volteo, oro, placa y vuelo final. */
  function stepSuccess(dt: number): void {
    const u = calm ? 1 : easeOut((age - S_EJECT) / S_RISE);
    const fly = calm || age < S_FLY ? 0 : (age - S_FLY) ** 2 * 5;
    disc.rig.visible = fly < 7;
    disc.rig.position.set(WELL.x + (APEX.x - WELL.x) * u, DISC_Y + (APEX.y - DISC_Y) * u + fly, WELL.z + (APEX.z - WELL.z) * u);
    const flip = calm ? 1 : steps((age - S_EJECT - S_RISE * 0.45) / S_FLIP, 4);
    disc.rig.rotation.x = (flip * Math.PI) / 2;
    const gold = calm ? 1 : steps((age - S_GOLD) / 0.4, 4);
    disc.topMat.color.copy(cWhite).lerp(cGold, gold);
    disc.topMat.emissive.setHex(0x3a2600).multiplyScalar(gold);
    disc.edgeMat.color.copy(cEdge).lerp(cGold, gold);
    disc.edgeMat.emissive.setHex(0x3a2600).multiplyScalar(gold);
    disc.sheenMat.color.setHex(0xbfe8ff).lerp(cGold, gold);
    const frame = calm ? 1 : steps((age - S_FRAME) / 0.4, 5);
    award.group.visible = frame > 0 && fly < 7;
    award.group.scale.set(Math.max(0.001, frame), Math.max(0.001, frame), 1);
    award.group.position.set(APEX.x, APEX.y + fly, APEX.z - 0.06);
    if (!calm) award.rays.rotation.z -= dt * 0.5;
    award.rayMat.opacity = calm ? 0.35 : 0.3 + 0.15 * Math.abs(Math.sin(age * 4));
  }

  /** Suelo bajo el punto (x, z) del grabador: la cubierta (el posavasos, en el pozo) o vacío (`null`). */
  function floorAt(x: number, z: number, i: number): number | null {
    if (Math.abs(x) < DECK_W / 2 - 0.03 && Math.abs(z) < DECK_D / 2 - 0.03) return (i === 0 ? DISC_Y - 0.012 : DECK_TOP + 0.01) + i * 0.0015;
    return null;
  }

  /** Posa una esquirla tumbada en (x, z). */
  function restShard(sh: Shard, i: number, x: number, z: number): void {
    const floor = floorAt(x, z, i) ?? DECK_TOP + 0.01;
    sh.obj.position.set(x, floor, z);
    sh.obj.rotation.set(0, sh.obj.rotation.y, 0);
    sh.rest = true;
  }

  /** Lanza las esquirlas desde el disco con su giro actual. */
  function crack(): void {
    cracked = true;
    disc.tilt.visible = false;
    const s = disc.spin.rotation.y;
    shards.forEach((sh, i) => {
      sh.obj.visible = true;
      sh.obj.position.set(WELL.x, DISC_Y, WELL.z);
      sh.obj.rotation.set(0, s, 0);
      const dx = Math.sin(sh.mid);
      const dz = Math.cos(sh.mid);
      const x = dx * Math.cos(s) + dz * Math.sin(s);
      const z = -dx * Math.sin(s) + dz * Math.cos(s);
      const speed = i === 0 ? 0.25 : 0.9 + rand(i * 2.9) * 0.9;
      sh.v.set(x * speed, i === 0 ? 0.9 : 1.1 + rand(i * 3.7) * 0.9, z * speed);
      sh.w.set((rand(i * 1.3) - 0.5) * 12, (rand(i * 5.1) - 0.5) * 9, (rand(i * 7.9) - 0.5) * 12);
      sh.rest = false;
      if (calm) restShard(sh, i, WELL.x + x * (i === 0 ? 0.04 : 0.55 + rand(i) * 0.3), WELL.z + z * (i === 0 ? 0.04 : 0.4 + rand(i) * 0.2));
    });
    fx.flash.visible = !calm;
    fx.flash.position.set(WELL.x, DISC_Y + 0.02, WELL.z);
    fx.smoke.visible = !calm;
  }

  /** Integra las esquirlas: vuelan, giran y se tumban al tocar la cubierta o el techo; las demás se pierden. */
  function stepShards(dt: number): void {
    shards.forEach((sh, i) => {
      if (sh.rest || !sh.obj.visible) return;
      sh.v.y -= GRAVITY * dt;
      sh.obj.position.addScaledVector(sh.v, dt);
      sh.obj.rotation.x += sh.w.x * dt;
      sh.obj.rotation.y += sh.w.y * dt;
      sh.obj.rotation.z += sh.w.z * dt;
      if (sh.v.y > 0) return;
      const p = sh.obj.position;
      const floor = floorAt(p.x, p.z, i);
      if (floor !== null && p.y <= floor) restShard(sh, i, p.x, p.z);
      else if (p.y < -4) sh.obj.visible = false;
    });
  }

  /** Humo del pozo tras el estallido. */
  function stepSmoke(s: number): void {
    if (!fx.smoke.visible) return;
    fx.smokeMat.opacity = 0.55 * clamp01(1 - (s - 2.2) / 1.2);
    quat.identity();
    for (let i = 0; i < SMOKE; i += 1) {
      const life = clamp01((s - rand(i * 2.3) * 0.9) / 2.4);
      pos.set(WELL.x + (rand(i * 4.1) - 0.5) * 0.5 + life * 0.25, DECK_TOP + 0.05 + life * 1.1, WELL.z + (rand(i * 6.7) - 0.5) * 0.4);
      fx.smoke.setMatrixAt(i, m4.compose(pos, quat, scl.setScalar(life > 0 ? 0.5 + life * 2.2 : 0.001)));
      fx.smoke.setColorAt(i, cSmoke[i % 3]);
    }
    fx.smoke.instanceMatrix.needsUpdate = true;
    if (fx.smoke.instanceColor) fx.smoke.instanceColor.needsUpdate = true;
    if (fx.smokeMat.opacity <= 0) fx.smoke.visible = false;
  }

  /** Fallo: bamboleo, estallido, esquirlas, humo y destello. */
  function stepFailure(dt: number): void {
    if (!cracked && (calm || age >= F_CRACK)) crack();
    if (!cracked) return;
    stepShards(dt);
    const s = age - F_CRACK;
    fx.flash.visible = !calm && s < 0.35;
    fx.flash.scale.setScalar(1 + s * 6);
    fx.flashMat.opacity = 0.9 * clamp01(1 - s / 0.35);
    stepSmoke(s);
  }

  /** Ondas que salen del borde del disco al grabar y alrededor del disco de oro. */
  function stepRings(): void {
    const gold = phase === 'success' && age > S_FRAME && age < S_FLY + 0.6;
    const on = !calm && (phase === 'deploying' || gold);
    disc.rings.forEach((r, k) => {
      r.visible = on;
      if (!on) return;
      const u = (age * (gold ? 1.1 : 1.7) + k / 3) % 1;
      r.scale.setScalar(1 + steps(u, 10) * (gold ? 1.6 : 1.1));
      disc.ringMats[k].color.copy(gold ? cGold : cGreen);
      disc.ringMats[k].opacity = 0.6 * (1 - u);
    });
  }

  /** Coloca el píxel `i` (datos que suben del disco, o chispa dorada alrededor de la placa) en `pos`. */
  function placePixel(i: number, life: number, gold: boolean): void {
    const ang = rand(i * 7.7) * Math.PI * 2 + (gold ? 0 : age * 0.4);
    if (gold) {
      const c = disc.rig.position;
      const rad = 0.55 + life * 0.7;
      pos.set(snap(c.x + Math.cos(ang) * rad), snap(c.y + Math.sin(ang) * rad), c.z + 0.08);
      return;
    }
    const rad = R_IN + rand(i * 5.3) * (R_OUT - R_IN);
    pos.set(snap(WELL.x + Math.cos(ang) * rad), snap(DECK_TOP + 0.06 + life * 0.95), snap(WELL.z + Math.sin(ang) * rad));
  }

  /** Píxeles de datos que suben del disco al grabar; chispas doradas en torno a la placa. */
  function stepPixels(): void {
    const gold = phase === 'success' && age > S_FRAME && age < S_FLY + 0.8;
    const on = !calm && (phase === 'deploying' || gold);
    fx.pixels.visible = on;
    if (!on) return;
    const tone = gold ? 1 : 0;
    if (tone !== pixelTone) {
      pixelTone = tone;
      for (let i = 0; i < PIXELS; i += 1) fx.pixels.setColorAt(i, gold ? (i % 3 ? cGold : cWhite) : i % 4 ? cGreen : cAmber);
      if (fx.pixels.instanceColor) fx.pixels.instanceColor.needsUpdate = true;
    }
    quat.identity();
    for (let i = 0; i < PIXELS; i += 1) {
      const life = (age * 0.7 + rand(i * 3.1)) % 1;
      placePixel(i, life, gold);
      fx.pixels.setMatrixAt(i, m4.compose(pos, quat, scl.setScalar(Math.max(0.001, (1 - life) * (gold ? 1.3 : 1)))));
    }
    fx.pixels.instanceMatrix.needsUpdate = true;
  }

  /** Energía del visualizador según la fase. */
  function vizGain(): number {
    switch (phase) {
      case 'preparing': return 0.25 * steps((build - LID_AT) / LID_T, 6);
      case 'checking': return 0.5;
      case 'deploying': return 1;
      case 'success': return age < S_PACK ? 1 : 0.4;
      case 'failure': return cracked ? 0 : 1 - clamp01(age / F_CRACK) * 0.8;
      default: return 0.3;
    }
  }

  /** Nivel de la barra `i` (0–1), cuantizado a segmentos. */
  function barLevel(i: number, t: number): number {
    if (phase === 'unconfirmed') return i === 5 || i === 8 ? 0.8 : 0.06;
    if (phase === 'failure' && cracked) return 0.03;
    const raw = calm ? 0.35 + 0.3 * Math.cos(i * 0.9) : bandLevel(i, BARS, t * 1.6, vizGain());
    return Math.max(0.04, Math.ceil(raw * 10) / 10);
  }

  /** Barras y picos del visualizador de la tapa. */
  function stepViz(dt: number, t: number): void {
    const gold = phase === 'success' && age > S_GOLD;
    const tone = phase === 'failure' ? cWarn : phase === 'unconfirmed' ? cAmber : gold ? cGold : cGreen;
    lid.barMat.color.copy(tone);
    lid.peakMat.color.copy(phase === 'failure' ? cWarn : gold ? cWhite : cAmber);
    const H = LID_L - 0.42;
    for (let i = 0; i < BARS; i += 1) {
      const lv = barLevel(i, t);
      peakLv[i] = calm ? lv : Math.max(lv, peakLv[i] - dt * 0.5);
      const h = Math.max(0.01, lv * H);
      lid.bars[i].scale.z = h;
      lid.bars[i].position.z = 0.12 + h / 2;
      lid.peaks[i].position.z = 0.12 + peakLv[i] * H + 0.02;
    }
  }

  /** Mensaje de la LCD frontal, su tinta, si parpadea y la barra de progreso (negativa = sin barra). */
  function lcdText(): { text: string; ink: Ink; blink: boolean; bar: number } {
    switch (phase) {
      case 'preparing': return { text: build < DROP_AT ? 'ABRIENDO' : 'CARGANDO DISCO', ink: 'ok', blink: false, bar: -1 };
      case 'checking': return { text: 'SIMULACIÓN OPC', ink: 'warn', blink: false, bar: -1 };
      case 'deploying': return { text: 'GRABANDO', ink: 'ok', blink: false, bar: progress };
      case 'unconfirmed': return { text: '¿VERIFICAR?', ink: 'warn', blink: true, bar: progress };
      case 'success':
        if (age < S_FILL) return { text: 'CERRANDO SESIÓN', ink: 'ok', blink: false, bar: progress };
        return age < S_GOLD ? { text: 'EXPULSANDO', ink: 'ok', blink: false, bar: 1 } : { text: '* DISCO DE ORO *', ink: 'gold', blink: false, bar: 1 };
      case 'failure': return { text: cracked ? '!! DISCO DAÑADO' : 'BUFFER UNDERRUN', ink: 'error', blink: true, bar: progress };
      default: return { text: '', ink: 'ok', blink: false, bar: -1 };
    }
  }

  /** Título del visualizador según la fase. */
  function screenTitle(): { text: string; ink: Ink } {
    switch (phase) {
      case 'preparing': return { text: 'LLAMA CD-R · DISCO VIRGEN', ink: 'ok' };
      case 'checking': return { text: 'TEST DE ESCRITURA · 4X', ink: 'warn' };
      case 'deploying': return { text: `GRABANDO PISTA ${String(Math.min(TRACKS, Math.floor(progress * TRACKS) + 1)).padStart(2, '0')}/${TRACKS}`, ink: 'ok' };
      case 'unconfirmed': return { text: '|| SIN CONFIRMAR', ink: 'warn' };
      case 'success': return age < S_GOLD ? { text: 'SESIÓN CERRADA', ink: 'ok' } : { text: '** ENTREGADO **', ink: 'gold' };
      case 'failure': return { text: '!! BUFFER UNDERRUN', ink: 'error' };
      default: return { text: '', ink: 'ok' };
    }
  }

  /** Repinta la LCD frontal y la pantalla de la tapa solo cuando cambia lo que muestran. */
  function stepScreens(t: number): void {
    const l = lcdText();
    const lit = !l.blink || calm || Math.floor(t * 2.5) % 2 === 0;
    const key = `${l.text}|${l.ink}|${lit}|${l.bar < 0 ? -1 : Math.round(l.bar * 24)}`;
    if (b.lcd && key !== lcdKey) {
      lcdKey = key;
      paintFrontLcd(b.lcd, l.text, l.bar, l.ink, lit);
      b.lcd.tex.needsUpdate = true;
    }
    const s = screenTitle();
    const sKey = `${s.text}|${s.ink}`;
    if (lid.screen && sKey !== screenKey) {
      screenKey = sKey;
      paintScreen(lid.screen, s.text, s.ink);
      lid.screen.tex.needsUpdate = true;
    }
  }

  /** LEDs del frontal y botón de reproducir. */
  function stepLeds(t: number): void {
    const blink = calm || Math.floor(t * 4) % 2 === 0;
    const powered = calm || build > MAST_T + POP_T;
    const fail = phase === 'failure';
    b.leds.pwr.color.copy(fail ? cWarn : cGreen).multiplyScalar(powered ? 1 : 0.12);
    const busy = phase === 'checking' || phase === 'unconfirmed' || (phase === 'preparing' && build > DROP_AT);
    b.leds.busy.color.copy(cAmber).multiplyScalar(busy && blink ? 1 : 0.12);
    const rec = phase === 'deploying' || (phase === 'success' && age < S_FILL) || (fail && blink);
    b.leds.rec.color.copy(cWarn).multiplyScalar(rec ? 1 : 0.12);
    const play = phase === 'unconfirmed' ? cAmber : fail ? cWarn : cGreen;
    b.playMat.color.copy(play).multiplyScalar(phase === 'preparing' || phase === 'checking' ? 0.4 : 1);
  }

  /** Oculta el conjunto al terminar un desenlace. */
  function stepEnd(): void {
    const limit = phase === 'success' ? AFTER_SUCCESS : phase === 'failure' ? AFTER_FAILURE : Infinity;
    if (age > limit) root.visible = false;
  }

  return {
    get clearance(): number {
      return SCALE * (MAST_H + DECK_TOP + LID_L * Math.sin(LID_OPEN) + 0.2);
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
      if (opts.phase === phase) return;
      const prev = phase;
      phase = opts.phase;
      age = 0;
      root.visible = true;
      if (prev === 'idle' || prev === 'success' || prev === 'failure') {
        restore();
        // Solo la preparación monta el grabador desde cero; si la sesión retoma otra fase, ya está armado.
        build = phase === 'preparing' ? 0 : DROP_AT + DROP_T + 0.5;
        if (phase === 'success' || phase === 'failure') progress = 0.5;
      }
      if (phase === 'failure') stuck = Math.min(TRACKS - 1, Math.floor(progress * TRACKS));
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      build += dt;
      stepMast();
      stepLid();
      stepSpin(dt);
      if (phase === 'success') stepSuccess(dt);
      else stepDrop();
      stepArm(dt, t);
      stepBurn(dt, t);
      if (phase === 'failure') stepFailure(dt);
      stepRings();
      stepPixels();
      stepViz(dt, t);
      stepScreens(t);
      stepLeds(t);
      stepEnd();
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
