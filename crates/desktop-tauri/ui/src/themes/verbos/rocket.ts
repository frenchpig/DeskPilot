/**
 * Ship it de la piel Verbos: no despega un cohete, se dispara un cañonazo de aventura gráfica. Sobre el faro se monta
 * una plataforma de artillería (cañón de hierro en su cureña, pescante con el loro en la cofa, barril «XXX», balas, farol
 * y botafuego). Cada fase se narra con la línea de frase de SCUMM en cian y el loro contesta en el color de su diálogo.
 *
 * - preparing «Usar cofre con cañón»: la plataforma aparece a saltos, el cañón rueda a su sitio y el pescante iza el
 *   cofre del tesoro desde el mar, lo gira hasta la boca y lo embute dentro.
 * - checking «Mirar cañón»: el cañón se eleva en tres golpes de cuña y el escobillón entra y sale atacando la carga.
 * - deploying «Usar mecha con cañón»: el botafuego prende la mecha, que arde enroscada por la cubierta hacia el fogón
 *   mientras el cañón tiembla y el loro aletea nervioso.
 * - success «¡Eso funcionó!»: ¡BUM! Retroceso, humo y fogonazo; el cofre vuela dejando un reguero de doblones y revienta
 *   en lo alto en una lluvia de oro y chispas EGA; sube la bandera pirata y el loro lo celebra.
 * - failure «No puedo usar eso con eso»: el cañón revienta abierto como una piel de plátano entre humo negro; el cofre cae
 *   y se astilla soltando monedas, tablas, un pollo de goma con polea y un sombrero de tres picos; una rueda escapa
 *   rodando, la cureña se vence y el loro queda tiznado entre plumas.
 * - unconfirmed «¿Y ahora qué?»: la mecha se apaga a un palmo del fogón y humea; el loro mira a un lado y a otro.
 *
 * Con `prefers-reduced-motion` no hay vaivenes ni partículas: cada fase muestra su pose final.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import {
  AIM, BOOM, DECK_HD, DECK_HW, DECK_Y, EGA, GUN_X, LINE_Y, LINSTOCK, MAST, MUZZLE, TRUNNION, WOOD_LIGHT,
  buildChest, buildChicken, buildDerrick, buildGun, buildHat, buildLine, buildLinstock, buildMats, buildPlatform, haloSprite, paintLine,
  type LineKey, type Own,
} from './rocket-build.ts';
import { clearPool, createPool, spawn, stepPool, type Pool } from './rocket-fx.ts';
import { rand } from './world-tex.ts';

type Three = typeof ThreeNs;

/** Giro del conjunto hacia la cámara del Mundo (el cañón dispara hacia la derecha de la pantalla). */
const FACING = 0.5;
/** Aparición y retirada a saltos de la plataforma. */
const POP = 0.3;
const LOAD_END = 2.85;
const AIM_TIME = 1.2;
const RAM_PERIOD = 1.4;
/** Botafuego: inclinación en reposo y al prender; momento en que prende. */
const LEAN = 0.15;
const DIP = 1.5;
const LIGHT_AT = 0.35;
const FUSE_MAX = 0.9;
const FUSE_TAU = 3.5;
/** En éxito y fallo, segundos hasta que la chispa llega al fogón. */
const FIRE_AT = 0.32;
const FLIGHT = 0.95;
const APEX = { x: 1.0, y: 2.0, z: 0.25 } as const;
const GRAVITY = 6.5;
const AFTER_SUCCESS = 6;
const AFTER_FAILURE = 5.6;
const CLEARANCE = DECK_Y + LINE_Y + 0.36;
/** Pescante: ángulo de izado (fuera de la cubierta, sobre el mar) y de carga (ante la boca). */
const PICKUP = 0.5;
const BOOM_H = Math.cos(BOOM.tilt) * BOOM.len;
const TIP_Y = MAST.pivot + Math.sin(BOOM.tilt) * BOOM.len - 0.06;
const LOAD_X = GUN_X + TRUNNION.x + MUZZLE + 0.14;
const SWING_TO = Math.atan2(MAST.z, LOAD_X - MAST.x);
const HOIST = { from: -0.95, to: 0.55 } as const;
const FLAG = { low: 0.36, high: MAST.top - 0.06 } as const;
const PARROT_Y = MAST.top + 0.1;
/** Giro base del loro (mira a +X): tres cuartos hacia la cámara del Mundo. */
const PARROT_YAW = -0.95;
const FUSE_SEGS = 96;
const FUSE_RADIAL = 5;

const clamp01 = (u: number): number => Math.min(1, Math.max(0, u));
const easeOut = (u: number): number => 1 - (1 - clamp01(u)) ** 3;
const easeInOut = (u: number): number => {
  const k = clamp01(u);
  return k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
};
/** Avance en `n` saltos (el movimiento de la piel va a pasos, como los sprites de la época). */
const cut = (u: number, n: number): number => Math.floor(clamp01(u) * n) / n;

/** Pieza suelta que cae hasta la cubierta (pollo, sombrero). */
interface Faller {
  obj: ThreeNs.Object3D;
  v: ThreeNs.Vector3;
  w: ThreeNs.Vector3;
  floor: number;
  rest: boolean;
}

/** Reduce movimiento: lo decide el sistema; en Node no hay `window`. */
function prefersCalm(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Recorrido de la mecha: desde donde baja el botafuego, rizo sobre la cubierta, por detrás de la cureña y hasta el fogón
 * con el cañón ya apuntado.
 *
 * @param THREE módulo three.
 * @returns curva en coordenadas de la cubierta.
 */
function fuseCurve(THREE: Three): ThreeNs.CatmullRomCurve3 {
  const tx = GUN_X + TRUNNION.x - 0.2 * Math.cos(AIM) - 0.12 * Math.sin(AIM);
  const ty = TRUNNION.y - 0.2 * Math.sin(AIM) + 0.12 * Math.cos(AIM);
  const startZ = LINSTOCK.z + (LINSTOCK.len + 0.03) * Math.sin(DIP);
  const pts = [
    [LINSTOCK.x, 0.012, startZ], [-0.48, 0.012, 0.42], [-0.32, 0.012, 0.415], [-0.22, 0.012, 0.4], [-0.215, 0.012, 0.32],
    [-0.27, 0.012, 0.3], [-0.33, 0.012, 0.34], [-0.36, 0.012, 0.24], [-0.39, 0.012, 0.13], [-0.42, 0.1, 0.04], [-0.38, 0.24, 0.012], [tx, ty, 0],
  ];
  return new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
}

/**
 * Monta el cañonazo de la piel Verbos.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control de la animación del Ship it.
 */
export function createVerbosRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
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
  const deck = new THREE.Group();
  deck.position.y = DECK_Y;
  root.add(deck);

  const mats = buildMats(THREE, own);
  const plat = buildPlatform(THREE, own, mats);
  const gun = buildGun(THREE, own, mats);
  const chest = buildChest(THREE, own, mats);
  const derrick = buildDerrick(THREE, own, mats);
  const linstock = buildLinstock(THREE, own, mats);
  const chicken = buildChicken(THREE, own, mats);
  const hat = buildHat(THREE, own, mats);
  const line = buildLine(THREE, own);
  const lineTex = new Map<LineKey, ThreeNs.Texture>();
  const flash = haloSprite(THREE, own, 0xfff0b0, 1);
  flash.renderOrder = 8;

  const curve = fuseCurve(THREE);
  const fuse = new THREE.Mesh(own(new THREE.TubeGeometry(curve, FUSE_SEGS, 0.015, FUSE_RADIAL, false)), own(new THREE.MeshLambertMaterial({ color: 0xc8a46a, emissive: 0x2a1808 })));
  const spark = new THREE.Group();
  const sparkGeo = own(new THREE.BoxGeometry(0.07, 0.016, 0.016));
  for (const [rz, ry] of [[0, 0], [Math.PI / 2, 0], [Math.PI / 4, Math.PI / 2], [-Math.PI / 4, Math.PI / 2]]) {
    const ray = new THREE.Mesh(sparkGeo, mats.gold);
    ray.rotation.set(0, ry, rz);
    spark.add(ray);
  }
  spark.add(haloSprite(THREE, own, 0xff9a3c, 0.3));

  const coins = createPool(THREE, own, new THREE.CylinderGeometry(0.028, 0.028, 0.009, 10), own(new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x5a3c00 })), 64, { gravity: GRAVITY, land: true });
  const stars = createPool(THREE, own, new THREE.BoxGeometry(0.045, 0.045, 0.045), own(new THREE.MeshBasicMaterial({ color: 0xffffff })), 72, { gravity: 1.4, drag: 1.3 });
  const smoke = createPool(THREE, own, new THREE.BoxGeometry(0.1, 0.1, 0.1), own(new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.88, depthWrite: false })), 48, { gravity: -0.35, drag: 1.6, puff: true });
  const planks = createPool(THREE, own, new THREE.BoxGeometry(0.17, 0.02, 0.05), own(new THREE.MeshLambertMaterial({ color: WOOD_LIGHT })), 12, { gravity: GRAVITY, land: true });
  const feathers = createPool(THREE, own, new THREE.BoxGeometry(0.06, 0.006, 0.022), own(new THREE.MeshLambertMaterial({ color: 0xffffff })), 16, { gravity: 0.6, drag: 2.4, land: true });
  const pools: Pool[] = [coins, stars, smoke, planks, feathers];

  deck.add(plat.group, gun.group, chest.group, derrick.group, derrick.rope, derrick.hook, derrick.slings, linstock.group, chicken, hat, fuse, spark, line, flash, ...pools.map((p) => p.mesh));

  const wheelHome = gun.wheels.map((w) => w.position.clone());
  const falls: Faller[] = [chicken, hat].map((obj, i) => ({ obj, v: new THREE.Vector3(), w: new THREE.Vector3(), floor: i === 0 ? 0.06 : 0, rest: false }));
  const goldTones = [0xffd23e, 0xf3c53a, 0xffe27a, 0xd9a83a].map((c) => new THREE.Color(c));
  const egaTones = EGA.map((c) => new THREE.Color(c));
  const featherTones = [0xe04a3c, 0x3d7bf0, 0xf7d23e, 0x6ef278].map((c) => new THREE.Color(c));
  const col = new THREE.Color();
  const tmp = new THREE.Vector3();
  const vel = new THREE.Vector3();
  const muzzleAt = new THREE.Vector3();
  const aimDir = new THREE.Vector3();
  const from = new THREE.Vector3();
  const ctrl = new THREE.Vector3();
  const chestV = new THREE.Vector3();
  const wheelV = new THREE.Vector3();

  let phase: RocketPhase = 'idle';
  let age = 0;
  let build = 0;
  let fuseU = 0;
  let fuseFrom = 0;
  let relight = true;
  let fired = false;
  let burst = false;
  let crashed = false;
  let clock = 0;
  let gunX = GUN_X;
  let elev = 0;

  /** Vuelve todo a su sitio para un cañonazo nuevo. */
  function restore(): void {
    deck.scale.setScalar(1);
    gun.group.position.set(GUN_X, 0, 0);
    gun.group.rotation.set(0, 0, 0);
    gun.pivot.rotation.set(0, 0, 0);
    gun.barrel.visible = true;
    gun.barrel.scale.set(1, 1, 1);
    gun.burst.visible = false;
    gun.hinges.forEach((h, i) => {
      h.rotation.z = 0;
      gun.tips[i].rotation.z = 0;
    });
    gun.wheels.forEach((w, i) => {
      w.position.copy(wheelHome[i]);
      w.rotation.set(0, 0, 0);
      w.visible = true;
    });
    gun.rammer.visible = false;
    plat.ramrod.visible = true;
    mats.barrel.color.setHex(0xffffff);
    mats.parrot.color.setHex(0xffffff);
    chest.group.visible = false;
    chest.group.scale.setScalar(1);
    chest.group.rotation.set(0, 0, 0);
    chest.lid.rotation.x = 0;
    chest.shine.visible = false;
    derrick.flag.position.y = FLAG.low;
    linstock.group.rotation.set(LEAN, 0, 0);
    for (const f of falls) {
      f.obj.visible = false;
      f.rest = false;
    }
    for (const p of pools) clearPool(p);
    fuse.visible = false;
    spark.visible = false;
    flash.visible = false;
    line.visible = false;
    fuseU = 0;
    fired = false;
    burst = false;
    crashed = false;
  }

  /** Coloca el cañón: rodada, elevación, retroceso y temblor. */
  function poseGun(recoil: number, tremble: number, t: number): void {
    gun.group.position.x = gunX - recoil;
    const jig = tremble > 0 ? rand(Math.floor(t * 22)) - 0.5 : 0;
    gun.group.position.z = jig * tremble;
    gun.pivot.rotation.z = elev + recoil * 0.45 + jig * tremble * 0.6;
    const travel = gunX - recoil - GUN_X;
    gun.wheels.forEach((w, i) => {
      if (!(phase === 'failure' && i === 1 && fired)) w.rotation.z = -travel / gun.wheelR[i];
    });
  }

  /** Boca del cañón y dirección del ánima en coordenadas de la cubierta. */
  function muzzle(): void {
    const r = MUZZLE + 0.02;
    const e = gun.pivot.rotation.z;
    aimDir.set(Math.cos(e), Math.sin(e), 0);
    muzzleAt.set(gun.group.position.x + TRUNNION.x + r * aimDir.x, TRUNNION.y + r * aimDir.y, gun.group.position.z);
  }

  /** Cuelga el gancho de la polea a la altura dada. */
  function hang(x: number, z: number, hookY: number): void {
    derrick.rope.visible = true;
    derrick.hook.visible = true;
    derrick.rope.position.set(x, TIP_Y, z);
    derrick.rope.scale.y = Math.max(0.02, TIP_Y - hookY);
    derrick.hook.position.set(x, hookY, z);
  }

  /** Izado y embutido del cofre (segundos desde que empezó a cargar). */
  function poseLoad(sec: number): void {
    gunX = GUN_X - 0.34 * (1 - easeOut((sec - 0.15) / 0.75));
    if (sec >= LOAD_END) {
      derrick.boom.rotation.y = SWING_TO;
      hang(MAST.x + BOOM_H * Math.cos(SWING_TO), MAST.z - BOOM_H * Math.sin(SWING_TO), TIP_Y - 0.14);
      derrick.slings.visible = false;
      // Cargado: el cofre está dentro del cañón hasta el disparo; después su vuelo o su caída mandan.
      if (!fired) chest.group.visible = false;
      return;
    }
    const a = PICKUP + (SWING_TO - PICKUP) * easeInOut((sec - 1.2) / 0.8);
    derrick.boom.rotation.y = a;
    const tipX = MAST.x + BOOM_H * Math.cos(a);
    const tipZ = MAST.z - BOOM_H * Math.sin(a);
    const stuff = clamp01((sec - 2.4) / 0.4);
    const sway = sec > 1.2 && !calm ? Math.sin((sec - 1.2) * 7) * 0.05 * Math.max(0, 1 - (sec - 1.2) / 1.2) : 0;
    const scale = 1 - 0.7 * stuff;
    let cy = HOIST.from + (HOIST.to - HOIST.from) * easeInOut((sec - 0.3) / 0.9) - (HOIST.to - (TRUNNION.y - 0.06)) * easeInOut((sec - 2.0) / 0.4);
    if (stuff > 0) cy = TRUNNION.y - 0.06 * scale;
    const cx = stuff > 0 ? tipX + (LOAD_X - 0.24 - tipX) * stuff : tipX + sway;
    chest.group.visible = sec > 0.3 && stuff < 1;
    chest.group.position.set(cx, cy, tipZ);
    chest.group.scale.setScalar(scale);
    chest.group.rotation.set(0, 0, sway * 2);
    const hookY = stuff > 0 ? TRUNNION.y + 0.14 + (TIP_Y - 0.28 - TRUNNION.y) * easeOut(stuff) : cy + 0.2;
    hang(stuff > 0 ? tipX : tipX + sway, tipZ, hookY);
    derrick.rope.visible = sec > 0.3;
    derrick.hook.visible = sec > 0.3;
    derrick.slings.visible = chest.group.visible && stuff === 0;
    derrick.slings.position.copy(chest.group.position);
    derrick.slings.rotation.copy(chest.group.rotation);
  }

  /** Puntería a golpes de cuña y escobillón atacando la carga (segundos de revisión; < 0 = sin apuntar). */
  function poseAim(sec: number): void {
    elev = sec < 0 ? 0 : AIM * cut(sec / AIM_TIME, 3);
    const ram = phase === 'checking' && !calm && sec > AIM_TIME;
    gun.rammer.visible = ram;
    plat.ramrod.visible = !ram;
    if (ram) gun.rammer.position.x = MUZZLE + 0.03 - 0.3 * (0.5 - 0.5 * Math.cos(((sec - AIM_TIME) / RAM_PERIOD) * Math.PI * 2));
  }

  /** Chispas y humillo de la mecha encendida, o hilo de humo de la mecha apagada. */
  function fuseBits(dt: number, t: number, lit: boolean): void {
    clock += dt;
    if (clock < (lit ? 0.06 : 0.3)) return;
    clock = 0;
    if (lit) {
      spawn(stars, tmp, vel.set((rand(t * 7) - 0.5) * 0.8, 0.5 + rand(t * 3) * 0.6, (rand(t * 5) - 0.5) * 0.8), 0.35, 0.35, egaTones[rand(t * 11) > 0.5 ? 2 : 5]);
      if (rand(t * 13) > 0.5) spawn(smoke, tmp, vel.set(0, 0.25, 0), 0.32, 0.9, col.setHex(0x9a96a8));
    } else if (phase === 'unconfirmed') {
      spawn(smoke, tmp, vel.set((rand(t) - 0.5) * 0.08, 0.3, 0), 0.3, 1.8, col.setHex(0x8a8698));
    }
  }

  /** Mecha, chispa y botafuego según la fase. */
  function poseFuse(dt: number, t: number): void {
    let lit = false;
    let rot = LEAN;
    if (phase === 'deploying' && calm) {
      fuseU = Math.max(fuseFrom, 0.55);
      lit = true;
    } else if (phase === 'deploying') {
      const start = relight ? LIGHT_AT : 0;
      if (relight) rot = age < LIGHT_AT ? LEAN + (DIP - LEAN) * easeInOut(age / LIGHT_AT) : LEAN + (DIP - LEAN) * (1 - easeInOut((age - LIGHT_AT) / 0.4));
      lit = age >= start;
      if (lit) fuseU = fuseFrom + (FUSE_MAX - fuseFrom) * (1 - Math.exp(-(age - start) / FUSE_TAU));
    } else if (phase === 'success' || phase === 'failure') {
      fuseU = fuseFrom + (1 - fuseFrom) * clamp01(age / FIRE_AT);
      lit = !fired;
    } else if (phase === 'unconfirmed') {
      fuseU = fuseFrom;
    }
    linstock.group.rotation.x = rot;
    fuse.visible = phase === 'deploying' || phase === 'unconfirmed' || ((phase === 'success' || phase === 'failure') && !fired);
    fuse.geometry.setDrawRange(Math.floor(fuseU * FUSE_SEGS) * FUSE_RADIAL * 6, Infinity);
    spark.visible = lit && fuse.visible;
    if (!fuse.visible) return;
    curve.getPointAt(clamp01(fuseU), tmp);
    spark.position.copy(tmp);
    if (spark.visible && !calm) {
      spark.scale.setScalar(0.7 + 0.6 * rand(Math.floor(t * 24)));
      spark.rotation.y = Math.floor(t * 12) * 0.6;
    }
    if (!calm) fuseBits(dt, t, lit);
  }

  /** Fogonazo en un punto (escala y opacidad según el tiempo desde el disparo). */
  function poseFlash(at: ThreeNs.Vector3, k: number, size: number, color: number): void {
    flash.visible = k >= 0 && k < 0.4;
    if (!flash.visible) return;
    flash.position.copy(at);
    flash.scale.setScalar(size * (0.4 + 2.2 * k));
    flash.material.color.setHex(color);
    flash.material.opacity = 1 - k / 0.4;
  }

  /** Salva de humo blanco en corona alrededor de la boca. */
  function salute(): void {
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * Math.PI * 2;
      vel.copy(aimDir).multiplyScalar(0.9 + rand(i) * 0.5);
      vel.y += Math.cos(a) * 0.7;
      vel.z += Math.sin(a) * 0.7;
      spawn(smoke, muzzleAt, vel, 0.9 + rand(i + 4) * 0.6, 1.8, col.setHex(i % 2 ? 0xe8e4f0 : 0xb8b4c8));
    }
  }

  /** Lluvia de doblones y chispas EGA donde revienta el cofre. */
  function goldBurst(): void {
    tmp.set(APEX.x, APEX.y, APEX.z);
    for (let i = 0; i < 36; i += 1) {
      const a = (i / 36) * Math.PI * 2;
      const sp = 0.7 + rand(i * 3) * 1.1;
      spawn(coins, tmp, vel.set(Math.cos(a) * sp, 1.0 + rand(i) * 1.8, Math.sin(a) * sp), 1.1, 3.2, goldTones[i % 4]);
    }
    for (let i = 0; i < 56; i += 1) {
      const a = (i / 56) * Math.PI * 6;
      const up = rand(i + 50) * 2 - 1;
      const ring = Math.sqrt(1 - up * up);
      spawn(stars, tmp, vel.set(Math.cos(a) * ring * 2.4, up * 2.4 + 0.6, Math.sin(a) * ring * 2.4), 1.2, 1.4 + rand(i) * 0.6, egaTones[i % egaTones.length]);
    }
  }

  /** Vuelo del cofre por una curva de la boca a lo alto, con reguero de doblones. */
  function flyChest(k: number, dt: number, t: number): void {
    const u = easeOut(k / FLIGHT);
    const a = (1 - u) * (1 - u);
    const b = 2 * (1 - u) * u;
    const c = u * u;
    chest.group.visible = true;
    chest.group.position.set(a * from.x + b * ctrl.x + c * APEX.x, a * from.y + b * ctrl.y + c * APEX.y, a * from.z + b * ctrl.z + c * APEX.z);
    chest.group.scale.setScalar(0.3 + 0.9 * clamp01(k / 0.25));
    chest.group.rotation.set(k * 4, 0, -k * 7);
    chest.lid.rotation.x = -0.4 - 0.5 * Math.abs(Math.sin(k * 26));
    chest.shine.visible = true;
    clock += dt;
    if (clock < 0.035) return;
    clock = 0;
    spawn(coins, chest.group.position, vel.set((rand(t * 3) - 0.5) * 0.6, -0.2, (rand(t * 5) - 0.5) * 0.6), 1, 2.4, goldTones[Math.floor(rand(t * 9) * 4)]);
  }

  /** ¡BUM! Retroceso, salva, vuelo del cofre y lluvia de oro en lo alto. Devuelve segundos desde el disparo. */
  function stepSuccess(dt: number, t: number): number {
    if (!fired && (calm || age >= FIRE_AT)) {
      fired = true;
      muzzle();
      from.copy(muzzleAt);
      ctrl.copy(muzzleAt).addScaledVector(aimDir, 0.9);
      ctrl.y += 0.3;
      if (!calm) salute();
    }
    if (!fired) return 0;
    const k = calm ? 99 : age - FIRE_AT;
    if (k < FLIGHT) {
      poseFlash(muzzleAt, k, 0.9, 0xfff0b0);
      flyChest(k, dt, t);
      return k;
    }
    if (!burst) {
      burst = true;
      chest.group.visible = false;
      if (!calm) goldBurst();
    }
    if (calm) flash.visible = false;
    else poseFlash(tmp.set(APEX.x, APEX.y, APEX.z), k - FLIGHT, 2.2, 0xffe27a);
    return k;
  }

  /** Pose de reposo del fallo con movimiento reducido: los restos ya están en la cubierta. */
  function calmWreck(): void {
    chicken.visible = true;
    chicken.position.set(0.22, 0.06, 0.24);
    chicken.rotation.set(0, 0.6, 0.25);
    hat.visible = true;
    hat.position.set(-0.08, 0, 0.3);
    hat.rotation.set(0, 0.3, 0.2);
    gun.wheels[1].visible = false;
  }

  /** Humo negro del reventón, plumas del loro y el cofre despedido hacia arriba. */
  function backfire(): void {
    for (let i = 0; i < 22; i += 1) {
      const back = i % 3 === 0;
      tmp.set(back ? gunX - 0.25 : muzzleAt.x, back ? 0.3 : muzzleAt.y, (rand(i) - 0.5) * 0.1);
      spawn(smoke, tmp, vel.set((rand(i + 2) - 0.5) * 0.9, 0.5 + rand(i + 9) * 0.9, (rand(i + 5) - 0.5) * 0.9), 1.2 + rand(i + 3) * 0.9, 2.6, col.setHex(i % 2 ? 0x1a1820 : 0x3a3640));
    }
    tmp.set(MAST.x, PARROT_Y + 0.05, MAST.z);
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      spawn(feathers, tmp, vel.set(Math.cos(a) * 0.9, 0.8 + rand(i) * 0.6, Math.sin(a) * 0.9), 1, 5, featherTones[i % 4]);
    }
    chest.group.visible = true;
    chest.group.position.copy(muzzleAt);
    chest.group.scale.setScalar(0.5);
    chestV.set(-0.2, 2.5, 0.3);
  }

  /** Reventón: duelas abiertas, cureña vencida, cofre astillado y rueda fugitiva. Devuelve segundos desde el disparo. */
  function stepFailure(dt: number, t: number): number {
    if (!fired) {
      const swell = calm ? 0 : clamp01(age / FIRE_AT) * 0.22 * (0.8 + 0.4 * rand(Math.floor(t * 30)));
      gun.barrel.scale.set(1, 1 + swell, 1 + swell);
    }
    if (!fired && (calm || age >= FIRE_AT)) {
      fired = true;
      gun.barrel.visible = false;
      gun.burst.visible = true;
      mats.barrel.color.setHex(0x55505c);
      mats.parrot.color.setHex(0x4a4650);
      muzzle();
      wheelV.set(1.05, 0.9, 0.2);
      if (calm) calmWreck();
      else backfire();
    }
    if (!fired) return 0;
    const k = calm ? 99 : age - FIRE_AT;
    if (!calm) poseFlash(muzzleAt, k, 1.1, 0xff7a2a);
    const open = easeOut(k / 0.2) * 2.0;
    gun.hinges.forEach((h, i) => {
      h.rotation.z = open * (0.85 + 0.3 * rand(i + 1));
      gun.tips[i].rotation.z = open * 0.7;
    });
    const sag = easeOut(k / 0.4);
    gun.group.rotation.set(0.14 * sag, 0, -0.1 * sag);
    if (!calm) {
      stepChestFall(dt, t);
      stepWheel(dt);
      for (const f of falls) stepFaller(f, dt);
    }
    return k;
  }

  /** El cofre cae sobre la cubierta y se astilla: tablas, monedas, polvo, el pollo de goma y el sombrero. */
  function stepChestFall(dt: number, t: number): void {
    if (crashed || !chest.group.visible) return;
    chestV.y -= GRAVITY * dt;
    chest.group.position.addScaledVector(chestV, dt);
    chest.group.scale.setScalar(Math.min(1, chest.group.scale.x + dt * 2));
    chest.group.rotation.x += dt * 5;
    chest.group.rotation.z += dt * 3;
    chest.lid.rotation.x = -0.3 - 0.4 * Math.abs(Math.sin(t * 20));
    if (chest.group.position.y > 0.02 || chestV.y > 0) return;
    crashed = true;
    chest.group.visible = false;
    const at = chest.group.position;
    at.y = 0.05;
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      spawn(planks, at, vel.set(Math.cos(a) * 0.8, 1.4 + rand(i) * 0.8, Math.sin(a) * 0.6), 1, 9, null);
    }
    for (let i = 0; i < 26; i += 1) {
      const a = (i / 26) * Math.PI * 2;
      spawn(coins, at, vel.set(Math.cos(a) * (0.5 + rand(i) * 0.7), 1.2 + rand(i + 7), Math.sin(a) * (0.4 + rand(i + 3) * 0.5)), 1, 9, goldTones[i % 4]);
    }
    for (let i = 0; i < 6; i += 1) spawn(smoke, at, vel.set((rand(i) - 0.5) * 0.6, 0.3, (rand(i + 1) - 0.5) * 0.6), 0.6, 1.2, col.setHex(0xb89a70));
    launch(falls[0], at, 0.45, 2.3, 0.35);
    launch(falls[1], at, -0.5, 2.6, 0.2);
  }

  /** Lanza una pieza suelta desde un punto. */
  function launch(f: Faller, at: ThreeNs.Vector3, vx: number, vy: number, vz: number): void {
    f.obj.visible = true;
    f.obj.position.copy(at);
    f.obj.rotation.set(0, 0, 0);
    f.v.set(vx, vy, vz);
    f.w.set(4 + vx * 3, 2, 5 - vz * 4);
    f.rest = false;
  }

  /** Cae con gravedad; si aterriza en la cubierta queda en reposo, si no, se pierde por debajo. */
  function stepFaller(f: Faller, dt: number): void {
    if (!f.obj.visible || f.rest) return;
    const prevY = f.obj.position.y;
    f.v.y -= GRAVITY * dt;
    f.obj.position.addScaledVector(f.v, dt);
    f.obj.rotation.x += f.w.x * dt;
    f.obj.rotation.y += f.w.y * dt;
    f.obj.rotation.z += f.w.z * dt;
    const p = f.obj.position;
    const over = Math.abs(p.x) < DECK_HW && Math.abs(p.z) < DECK_HD;
    if (over && prevY >= f.floor && p.y <= f.floor) {
      p.y = f.floor;
      f.obj.rotation.set(0, f.obj.rotation.y, 0.25);
      f.rest = true;
    } else if (p.y < -4) {
      f.obj.visible = false;
    }
  }

  /** La rueda delantera escapa rodando por la cubierta y cae al mar. */
  function stepWheel(dt: number): void {
    const w = gun.wheels[1];
    if (!w.visible) return;
    const r = gun.wheelR[1];
    const onDeck = gun.group.position.x + w.position.x < DECK_HW;
    wheelV.y -= GRAVITY * dt;
    w.position.addScaledVector(wheelV, dt);
    if (onDeck && w.position.y < r) {
      w.position.y = r;
      wheelV.y = Math.abs(wheelV.y) * 0.3;
    }
    w.rotation.z -= (wheelV.x / r) * dt;
    if (w.position.y < -4) w.visible = false;
  }

  /** Loro: se balancea, mira a los lados, aletea nervioso, celebra o queda tiznado. */
  function poseParrot(t: number, k: number): void {
    const p = derrick.parrot;
    let y = PARROT_Y;
    let yaw = 0;
    let roll = 0;
    let wing = 0.9;
    const wrecked = phase === 'failure' && fired;
    if (wrecked) {
      wing = 1.4;
      roll = calm ? -0.35 : -0.35 + 0.1 * Math.sin(k * 4);
    } else if (!calm && (phase === 'preparing' || phase === 'checking')) {
      y += (Math.floor(t * 3) % 2) * 0.014;
      if (phase === 'checking') yaw = Math.floor(t * 0.8) % 2 ? 0.55 : -0.25;
    } else if (!calm && phase === 'deploying' && Math.sin(t * 1.7) > 0.55) {
      wing = Math.floor(t * 12) % 2 ? -0.5 : 0.9;
      y += 0.02;
    } else if (!calm && phase === 'unconfirmed') {
      yaw = [0.9, -0.9, 0][Math.floor(t * 1.2) % 3];
    } else if (!calm && phase === 'success' && burst) {
      wing = Math.floor(t * 14) % 2 ? -0.7 : 0.9;
      y += Math.abs(Math.sin(t * 9)) * 0.06;
    }
    p.group.position.y = y;
    p.group.rotation.set(0, PARROT_YAW + yaw, roll);
    p.right.rotation.x = wing;
    p.left.rotation.x = -wing;
  }

  /** Frase de la fase en la línea de SCUMM. */
  function poseLine(k: number): void {
    let key: LineKey | null = null;
    if (phase === 'preparing') key = 'load';
    else if (phase === 'checking') key = 'aim';
    else if (phase === 'deploying') key = 'fuse';
    else if (phase === 'unconfirmed') key = 'wait';
    else if (phase === 'success') key = burst ? 'ok' : fired ? null : 'fuse';
    else if (phase === 'failure') key = !fired ? 'fuse' : k > 0.25 ? 'fail' : null;
    line.visible = key !== null;
    if (key) paintLine(THREE, own, line, key, lineTex);
  }

  /** Farol, ascua del botafuego y bandera (que sube en el éxito). */
  function poseProps(t: number, k: number): void {
    const flick = calm ? 1 : 0.85 + 0.15 * rand(Math.floor(t * 8));
    plat.lantern.scale.setScalar(0.42 * flick);
    linstock.ember.scale.setScalar(0.22 * (calm ? 1 : 0.8 + 0.4 * rand(Math.floor(t * 10) + 3)));
    const raise = phase === 'success' && burst ? (calm ? 1 : cut(easeOut((k - FLIGHT) / 1.0), 6)) : 0;
    derrick.flag.position.y = FLAG.low + (FLAG.high - FLAG.low) * raise;
    derrick.flag.rotation.y = calm ? 0 : Math.floor(t * 4) % 2 ? 0.18 : -0.12;
  }

  /** Aparición a saltos y retirada al acabar un desenlace. */
  function stepStage(): void {
    const limit = phase === 'success' ? AFTER_SUCCESS : phase === 'failure' ? AFTER_FAILURE : Infinity;
    if (age > limit) {
      root.visible = false;
      return;
    }
    if (age > limit - POP) deck.scale.setScalar(Math.max(0.001, 1 - cut((age - (limit - POP)) / POP, 3)));
    else deck.scale.setScalar(build < POP ? Math.max(0.001, cut(build / POP, 3)) : 1);
  }

  return {
    clearance: CLEARANCE,
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        phase = 'idle';
        root.visible = false;
        restore();
        return;
      }
      root.position.set(opts.x, opts.y, opts.z);
      if (opts.phase === phase) return;
      const prev = phase;
      phase = opts.phase;
      age = 0;
      clock = 0;
      root.visible = true;
      if (prev === 'idle' || prev === 'success' || prev === 'failure') {
        restore();
        build = phase === 'preparing' && !calm ? 0 : 99;
      }
      const burning = prev === 'deploying' || prev === 'unconfirmed';
      fuseFrom = burning ? fuseU : phase === 'success' || phase === 'failure' ? 0.82 : 0;
      relight = !burning;
      fired = false;
      burst = false;
      crashed = false;
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      build += dt;
      poseLoad(phase === 'preparing' ? build : LOAD_END);
      poseAim(phase === 'preparing' ? -1 : phase === 'checking' && !calm ? age : 99);
      poseFuse(dt, t);
      let k = 0;
      let recoil = 0;
      if (phase === 'success') {
        k = stepSuccess(dt, t);
        if (fired && !calm) recoil = k < 0.07 ? (0.2 * k) / 0.07 : 0.2 * Math.exp(-(k - 0.07) * 2.2);
      } else if (phase === 'failure') {
        k = stepFailure(dt, t);
      }
      const shaking = (phase === 'success' || phase === 'failure') && !fired;
      const tremble = calm ? 0 : phase === 'deploying' ? 0.003 + 0.012 * (fuseU / FUSE_MAX) : shaking ? 0.016 : 0;
      poseGun(recoil, tremble, t);
      poseParrot(t, k);
      poseLine(k);
      poseProps(t, k);
      for (const p of pools) stepPool(p, dt);
      stepStage();
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
