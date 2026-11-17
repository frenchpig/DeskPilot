/**
 * Ship it de la piel Goo: no despega un cohete, se desprende una gota. Sobre la gota de la torre se posa un crisol de
 * piedra pulida con su charco de mercurio, una perilla de cromo y una lupa de lente. Preparar = el charco sube y de él
 * brota la gota maestra, que se amasa entre gotitas satélite mientras la perilla gira su marca; verificar = la lupa
 * se alza y orbita la gota, un aro de luz la recorre como un nivel y los pilotos del borde se llenan; desplegar = la
 * perilla llega al tope, los tres aros de lente salen del crisol como el cañón de un objetivo y la gota se estira
 * hacia ellos colgando de un cuello de mercurio que vibra; éxito = el cuello se rompe, el charco ondea y la gota sube
 * disparada por los aros (cada uno destella al cruzarla) hasta florecer en un destello de lente con su corona de
 * perlas y una onda verde: la forma asentada; fallo = la gota se enfría a arcilla, se agrieta, cae al crisol y se
 * parte en cascos que quedan tirados junto a su núcleo apagado, mientras los aros se desploman torcidos sobre el
 * borde y la perilla vuelve de golpe al cero; sin confirmar = la gota queda suspendida dentro del primer aro con un
 * aro ámbar girando, como la mascota que espera tu gesto.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import { BEADS, DIM, DOT_FROM, DOT_SPAN, DOTS, TICKS, TINT, buildRig, type Own, type Rig } from './rocket-build.ts';

type Three = typeof ThreeNs;

/** Escala del crisol respecto a sus medidas de diseño. */
const S = 1.3;
/** Pie del crisol respecto al ancla (el trípode abraza la gota de la torre). */
const BASE_Y = 0.02;
const R = DIM.drop;
/** Altura del centro de la gota en reposo sobre el charco y tensa bajo el primer aro. */
const REST_Y = DIM.poolHigh + R * 0.78;
const TENSE_Y = 0.74;
/** Ascenso del éxito: velocidad inicial y aceleración (unidades locales por segundo). */
const LAUNCH_V = 0.55;
const LAUNCH_A = 3.4;
/** Caída del fallo: momento en que el cuello cede, gravedad y altura del impacto. */
const BREAK_AT = 0.62;
const GRAVITY = 5.2;
const IMPACT_Y = DIM.poolHigh + R * 0.55;
/** Lupa aparcada contra el crisol (posición y giro) y radio de su órbita al inspeccionar. */
const PARK = { x: -0.66, y: 0.5, z: 0.36, ry: 0.5, rz: 0.42 } as const;
const ORBIT_R = 0.56;
/** Segundos hasta ocultar el conjunto tras cada desenlace. */
const AFTER_SUCCESS = 5;
const AFTER_FAILURE = 5.6;
const AFTER_CALM = 3;
/** Edad fija que se muestra con movimiento reducido (la pose más legible de cada fase). */
const CALM_AGE: Record<RocketPhase, number> = {
  idle: 0, preparing: 2.4, checking: 1.2, deploying: 2.4, success: 1.05, failure: 4, unconfirmed: 1.5,
};
/** Altura total que libra el conjunto sobre el ancla (marca «?»). */
const CLEARANCE = BASE_Y + (DIM.top + 0.3) * S;

/** @returns `true` si el sistema pide movimiento reducido (sin `window`, como en las pruebas, `false`). */
function prefersCalm(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Suavizado cúbico de `u` acotado a [0, 1]. */
function ease(u: number): number {
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
}

/** Interpolación lineal. */
function mix(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

/** Segundos que tarda la gota lanzada en subir `d` (0 si ya está por encima). */
function launchTime(d: number): number {
  if (d <= 0) return 0;
  return (-LAUNCH_V + Math.sqrt(LAUNCH_V * LAUNCH_V + 2 * LAUNCH_A * d)) / LAUNCH_A;
}

/**
 * Monta el desprendimiento de la gota del Ship it de Goo.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control del Ship it con el contrato de `RocketFx`.
 */
export function createGooRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    bag.push(o);
    return o;
  };
  const calm = prefersCalm();
  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);
  const P: Rig = buildRig(THREE, own);
  P.rig.scale.setScalar(S);
  P.rig.position.y = BASE_Y;
  root.add(P.rig);

  const col = new THREE.Color();
  const mercury = new THREE.Color(TINT.mercury);
  const clay = new THREE.Color(TINT.clay);
  const ash = new THREE.Color(TINT.ash);
  const dark = new THREE.Color(0x1d2a30);
  const tmp = new THREE.Color();
  let phase: RocketPhase = 'idle';
  let age = 0;
  /** Altura desde la que arranca el desenlace (o la espera) y si la gota aún colgaba de su cuello. */
  let fromY = TENSE_Y;
  let necked = true;
  /** Momentos del éxito en que la gota cruza cada aro, florece arriba y, en el fallo, toca el charco. */
  const pass = [0, 0, 0];
  let bloomAt = 0;
  let impactAt = 0;

  // ── Piezas sueltas ─────────────────────────────────────────────

  /** Perilla: `level` 0..1 gira la marca por el arco y enciende los puntos hasta ella. */
  const knob = (level: number, hex: number, blink = 1): void => {
    P.knob.rotation.y = -(DOT_FROM + level * DOT_SPAN);
    P.pointerMat.color.setHex(hex);
    col.setHex(hex).multiplyScalar(blink);
    P.dotMats.forEach((m, i) => m.color.copy(i / (DOTS - 1) <= level + 1e-3 ? col : dark));
  };

  /** Pilotos del borde: `fill` 0..1 en corro, más un destello que gira (`chase` < 0 = sin él). */
  const ticks = (fill: number, hex: number, chase: number, gain = 1): void => {
    for (let i = 0; i < TICKS; i += 1) {
      const lit = i / TICKS < fill ? 1 : 0.06;
      const run = chase >= 0 ? Math.max(0, 1 - ((((chase - i) % TICKS) + TICKS) % TICKS) / 4) : 0;
      tmp.setHex(hex).multiplyScalar(Math.min(1, (lit + run * 0.9) * gain) + 0.02);
      P.ticks.setColorAt(i, tmp);
    }
    if (P.ticks.instanceColor) P.ticks.instanceColor.needsUpdate = true;
  };

  /** Gota: centro, radios (ancho y alto) y cuánto se ha enfriado a arcilla y agrietado. */
  const drop = (y: number, rx: number, ry: number, cool = 0, crack = 0): void => {
    P.drop.visible = rx > 1e-3;
    P.drop.position.set(0, y, 0);
    P.drop.scale.set(Math.max(rx, 1e-3), Math.max(ry, 1e-3), Math.max(rx, 1e-3));
    P.dropMat.color.copy(mercury).lerp(clay, cool);
    P.dropMat.roughness = mix(0.06, 0.6, cool);
    P.dropMat.metalness = mix(1, 0.35, cool);
    P.crackMat.opacity = crack;
    P.halo.visible = P.drop.visible;
    P.halo.position.set(0, y, 0);
    P.halo.scale.setScalar(Math.max(rx, ry, 1e-3) * 5.2);
  };

  /** Cuello de mercurio entre el charco y la base de la gota (`k` = grosor relativo; 0 lo oculta). */
  const neck = (top: number, k: number): void => {
    const base = P.pool.position.y;
    const len = top - base;
    P.neck.visible = k > 0.02 && len > 0.02;
    P.neck.position.set(0, base, 0);
    P.neck.scale.set(Math.max(k, 1e-3), Math.max(len, 0.02), Math.max(k, 1e-3));
  };

  /** Lupa: mezcla `u` entre la pose aparcada y la órbita alrededor de la gota a la altura `y`, en el ángulo `a`. */
  const lens = (u: number, y: number, a: number): void => {
    const ox = Math.sin(a) * ORBIT_R;
    const oz = Math.cos(a) * ORBIT_R;
    P.lens.position.set(mix(PARK.x, ox, u), mix(PARK.y, y, u), mix(PARK.z, oz, u));
    P.lens.rotation.set(0, mix(PARK.ry, a + Math.PI, u), mix(PARK.rz, 0, u));
  };

  /** Aros de lente: despliegue `u` (0 plegados .. 1 en su sitio), giro, brillo y color por aro. */
  const rings = (u: (i: number) => number, spin: number, glow: (i: number) => number, hex: (i: number) => number): void => {
    P.rings.forEach((r, i) => {
      r.group.position.set(0, mix(DIM.ringFold[i], DIM.ringY[i], u(i)), 0);
      r.group.rotation.set(0, spin * (1 + i * 0.4) * (i % 2 ? -1 : 1), 0);
      const g = glow(i);
      r.glowMat.color.setHex(hex(i));
      r.haloMat.color.setHex(hex(i));
      r.glowMat.opacity = Math.min(1, 0.12 + 0.6 * g);
      r.haloMat.opacity = Math.min(0.7, 0.05 + 0.4 * g);
    });
  };

  /** Gotitas satélite en órbita alrededor de la gota (`n` visibles, radio `rad`, tamaño `size`). */
  const orbit = (n: number, y: number, rad: number, size: number, t: number): void => {
    P.beads.forEach((b, i) => {
      b.visible = i < n && size > 1e-3;
      if (!b.visible) return;
      const a = t * 2.4 + (i * Math.PI * 2) / n;
      b.position.set(Math.cos(a) * rad, y + Math.sin(a * 1.3 + i) * R * 0.45, Math.sin(a) * rad);
      b.scale.setScalar(size * (0.8 + 0.15 * (i % 3)));
    });
  };

  /** Onda `i` del charco: edad `a` (segundos desde que nació; negativa = aún no) y color. */
  const wave = (i: number, a: number, hex: number): void => {
    const on = a >= 0 && a < 1.1;
    P.waves[i].visible = on;
    if (!on) return;
    P.waves[i].position.set(0, P.pool.position.y + 0.006, 0);
    P.waves[i].scale.setScalar(0.12 + a * 0.36);
    P.waveMats[i].color.setHex(hex);
    P.waveMats[i].opacity = 0.75 * (1 - a / 1.1);
  };

  /** Charco al nivel `fill` (0 vacío .. 1 lleno), virando hacia `tone` en `k`. */
  const pool = (fill: number, tone: ThreeNs.Color = mercury, k = 0): void => {
    P.pool.position.y = mix(DIM.poolLow, DIM.poolHigh, fill);
    P.pool.scale.setScalar(mix(0.75, 1, fill));
    P.poolMat.color.copy(mercury).lerp(tone, k);
    P.poolMat.roughness = mix(0.06, 0.5, k);
  };

  /** Apaga las piezas que solo aparecen en algunas fases y devuelve el color base del halo. */
  const clearExtras = (): void => {
    for (const s of P.shards) s.mesh.visible = false;
    P.core.visible = false;
    P.splatMat.opacity = 0;
    P.scan.visible = false;
    P.shock.visible = false;
    P.flare.visible = false;
    P.wait.visible = false;
    P.glint.visible = false;
    P.haloMat.color.setHex(TINT.lens);
    for (const w of P.waves) w.visible = false;
    for (const b of P.beads) b.visible = false;
  };

  // ── Fases ──────────────────────────────────────────────────────

  /** Preparar: el charco sube, la gota brota y se amasa con sus satélites; la perilla gira al primer tercio. */
  function preparing(a: number, t: number): void {
    pool(ease(a / 1.3));
    const g = ease((a - 0.45) / 1.2);
    const squash = 1 + 0.14 * g * Math.sin(t * 7.5);
    drop(DIM.poolHigh + R * 0.78 * g - (1 - g) * 0.04, (R * g) / Math.sqrt(squash), R * g * squash);
    P.haloMat.opacity = 0.18 + 0.12 * g;
    orbit(4, REST_Y, R * 1.75, 0.032 * ease((a - 1.1) / 0.6), t);
    neck(0, 0);
    knob(0.32 * ease(a / 1.8), TINT.lens);
    ticks(0, TINT.lens, (t * 10) % TICKS);
    rings(() => 0, t * 0.15, () => 0.15 + 0.1 * Math.sin(t * 2), () => TINT.lens);
    lens(0, 0, 0);
    wave(0, a - 0.5, TINT.lens);
    wave(1, a - 1.2, TINT.lens);
  }

  /** Verificar: la lupa orbita la gota, un aro de nivel la recorre y los pilotos se llenan. */
  function checking(a: number, t: number): void {
    pool(1);
    const breathe = 1 + 0.03 * Math.sin(t * 2.2);
    drop(REST_Y, R / Math.sqrt(breathe), R * breathe);
    P.haloMat.opacity = 0.3;
    const lift = ease(a / 0.8);
    lens(lift, REST_Y + 0.05, a * 1.5 + 0.3);
    const dy = Math.sin(t * 2.6) * R * 0.92;
    P.scan.visible = true;
    P.scan.position.set(0, REST_Y + dy, 0);
    P.scan.scale.setScalar(Math.sqrt(Math.max(0, R * R - dy * dy)) * 1.12 + 0.01);
    P.scanMat.opacity = 0.85 * lift;
    P.glint.visible = true;
    P.glint.position.set(-R * 0.45, REST_Y + R * 0.5, R * 0.75);
    P.glint.scale.setScalar(0.18 + 0.1 * Math.max(0, Math.sin(t * 3.1)));
    knob(mix(0.32, 0.64, ease(a / 2.2)), TINT.lens);
    ticks(Math.min(1, a / 3.2), TINT.lens, (t * 6) % TICKS);
    rings(() => 0, t * 0.2, (i) => 0.2 + 0.25 * Math.max(0, Math.sin(t * 3 - i)), () => TINT.lens);
  }

  /** Desplegar: la perilla llega al tope, los aros se despliegan y la gota se estira colgada de su cuello. */
  function deploying(a: number, t: number): void {
    const u = ease(a / 1.6);
    pool(1 - 0.28 * u);
    const y = mix(REST_Y, TENSE_Y, u) + 0.012 * u * Math.sin(t * 23);
    drop(y, R * (1 - 0.1 * u), R * (1 + 0.22 * u));
    P.haloMat.opacity = 0.32 + 0.2 * u;
    neck(y - R * 0.6, mix(0.9, 0.42, u) * (1 + 0.06 * Math.sin(t * 17)));
    lens(1 - ease(a / 0.6), REST_Y, 0.3);
    knob(mix(0.64, 1, ease(a)), TINT.lens);
    ticks(1, TINT.lens, -1, 0.75 + 0.25 * Math.sin(t * 8));
    const rise = (i: number): number => ease((a - 0.2 - i * 0.28) / 0.9);
    rings(rise, t * 0.9, (i) => rise(i) * (0.6 + 0.4 * Math.sin(t * 6 - i * 1.4)), () => TINT.lens);
    climb(y - R * 0.6, t, u);
    wave(0, (a * 1.4) % 1.1, TINT.lens);
  }

  /** Gotitas que trepan por el cuello hacia la gota (desplegar). */
  function climb(top: number, t: number, u: number): void {
    const base = P.pool.position.y;
    P.beads.forEach((b, i) => {
      b.visible = i < 3 && u > 0.2;
      if (!b.visible) return;
      const f = (t * 0.8 + i / 3) % 1;
      const a = f * 9 + i * 2.1;
      b.position.set(Math.cos(a) * 0.085, mix(base, top, f), Math.sin(a) * 0.085);
      b.scale.setScalar(0.03 * Math.sin(Math.PI * f) + 0.005);
    });
  }

  /** Éxito: el cuello se rompe, la gota sube por los aros y florece arriba en destello, corona de perlas y onda verde. */
  function success(a: number, t: number): void {
    pool(1 - 0.28 * (1 - ease(a / 0.8)));
    const flown = Math.min(a, bloomAt);
    const y = fromY + LAUNCH_V * flown + 0.5 * LAUNCH_A * flown * flown;
    const v = Math.min(1, (LAUNCH_V + LAUNCH_A * flown) / 3.5);
    const shrink = 1 - ease((a - bloomAt) / 0.12);
    drop(Math.min(y, DIM.top), R * (1 - 0.18 * v) * shrink, R * (1 + 0.35 * v) * shrink);
    P.haloMat.opacity = 0.5;
    const snap = ease(a / 0.3);
    neck(necked ? mix(fromY - R * 0.6, P.pool.position.y, snap) : 0, necked ? 0.42 * (1 - snap) : 0);
    knob(1, TINT.ok);
    ticks(1, TINT.ok, -1, 0.9);
    const flash = (i: number): number => (a >= pass[i] ? Math.exp(-(a - pass[i]) * 3) : 0);
    rings(() => 1, t * 0.9, (i) => 0.25 + flash(i) * 1.2, (i) => (a >= pass[i] ? TINT.ok : TINT.lens));
    lens(0, 0, 0);
    wave(0, a - 0.05, TINT.lens);
    wave(1, a - 0.35, TINT.lens);
    bloom(a - bloomAt, t);
  }

  /** Floración en la cúspide: destello de lente, onda verde y corona de perlas que se abre y cae (`b` = edad). */
  function bloom(b: number, t: number): void {
    const on = b >= 0;
    P.flare.visible = on && b < 1.6;
    P.shock.visible = on && b < 1.4;
    if (!on) return;
    P.flare.position.set(0, DIM.top, 0);
    P.flare.scale.setScalar(0.6 + 2.4 * ease(b / 0.25) - 0.8 * ease((b - 0.4) / 1.2));
    P.flareMat.opacity = Math.max(0, Math.min(1, 1.4 - b));
    P.flareMat.rotation = t * 0.4;
    P.shock.position.set(0, DIM.top - 0.02, 0);
    P.shock.scale.setScalar(0.25 + b * 1.25);
    P.shockMat.opacity = 0.9 * (1 - b / 1.4);
    P.beads.forEach((bead, i) => {
      const a = (i / BEADS) * Math.PI * 2;
      const r = 0.18 + b * 0.85;
      bead.visible = b < 2.4;
      bead.position.set(Math.cos(a) * r, DIM.top + 0.6 * b - 0.75 * b * b, Math.sin(a) * r);
      bead.scale.setScalar(0.045 * (1 - ease((b - 1.4) / 1)) + 1e-3);
    });
  }

  /** Fallo: la gota se enfría a arcilla, se agrieta, cae y se parte; los aros se desploman y la perilla vuelve al cero. */
  function failure(a: number, t: number): void {
    const cool = ease(a / 0.6);
    pool(1, ash, ease((a - impactAt) / 0.5) * 0.8);
    const falling = Math.max(0, a - BREAK_AT);
    const y = Math.max(IMPACT_Y, fromY - 0.5 * GRAVITY * falling * falling);
    const intact = a < impactAt;
    drop(y, intact ? R : 0, intact ? R * (1 + 0.12 * (1 - cool)) : 0, cool, ease((a - 0.25) / 0.35));
    P.haloMat.color.setHex(TINT.coral);
    P.haloMat.opacity = intact ? 0.3 : 0;
    neck(necked && a < BREAK_AT ? y - R * 0.6 : 0, 0.42 * (1 - ease((a - 0.3) / 0.3)));
    const snap = ease((a - BREAK_AT) / 0.25);
    const blink = Math.sin(t * 12) > 0 ? 1 : 0.35;
    knob(Math.max(0, 1 - snap + (snap < 0.99 ? 0.04 * Math.sin(a * 40) : 0)), TINT.coral, blink);
    ticks(1 - ease((a - 1) / 1.5), TINT.coral, -1, blink);
    collapse(a);
    shatter(a - impactAt);
    wave(0, a - impactAt, TINT.coral);
    wave(1, a - impactAt - 0.25, TINT.coral);
    lens(0, 0, 0);
  }

  /** Los aros pierden la luz y caen torcidos sobre el borde del crisol, uno encima de otro. */
  function collapse(a: number): void {
    const deployed = fromY > REST_Y + 0.05;
    P.rings.forEach((r, i) => {
      const f = Math.max(0, a - 0.35 - i * 0.16);
      const top = deployed ? DIM.ringY[i] : DIM.ringFold[i];
      const rest = DIM.rim + 0.03 + i * 0.045;
      const y = Math.max(rest, top - 0.5 * GRAVITY * f * f);
      const landed = top - rest > 0.01 ? ease(1 - (y - rest) / (top - rest)) : 1;
      r.group.position.set((i - 1) * 0.04, y, 0);
      r.group.rotation.set(landed * (i % 2 ? 0.16 : -0.13), 0, landed * (i === 1 ? -0.11 : 0.09));
      r.glowMat.color.setHex(TINT.coral);
      r.haloMat.color.setHex(TINT.coral);
      r.glowMat.opacity = 0.5 * (1 - ease(f / 0.8));
      r.haloMat.opacity = 0.25 * (1 - ease(f / 0.8));
    });
  }

  /** Cascos de arcilla que saltan del impacto y quedan tendidos en el charco, el núcleo apagado y la mancha. */
  function shatter(b: number): void {
    const on = b >= 0;
    P.core.visible = on;
    for (const s of P.shards) s.mesh.visible = on;
    P.splatMat.opacity = on ? 0.95 * ease(b / 0.3) : 0;
    P.splat.scale.setScalar(on ? 0.4 + 0.6 * ease(b / 0.3) : 1);
    if (!on) return;
    const floor = P.pool.position.y + 0.035;
    P.core.position.set(0, P.pool.position.y + 0.05, 0);
    P.core.scale.set(0.11, 0.11 * mix(1, 0.62, ease(b / 0.2)), 0.11);
    for (const s of P.shards) {
      const lift = 0.9 + s.dir.y * 0.8;
      const land = (lift + Math.sqrt(lift * lift + 2 * GRAVITY * Math.max(0, IMPACT_Y - floor))) / GRAVITY;
      const f = Math.min(b, land);
      const h = Math.hypot(s.dir.x, s.dir.z) || 1;
      const out = R * 0.7 + 0.4 * f;
      s.mesh.position.set((s.dir.x / h) * out, Math.max(floor, IMPACT_Y + lift * f - 0.5 * GRAVITY * f * f), (s.dir.z / h) * out);
      s.mesh.rotation.set(s.spin.x * f * 3, s.spin.y * f * 3, s.spin.z * f * 3);
    }
  }

  /** Sin confirmar: la gota queda suspendida dentro del primer aro con un aro ámbar girando a su alrededor. */
  function unconfirmed(a: number, t: number): void {
    pool(0.9);
    const y = mix(fromY, DIM.ringY[0], ease(a / 0.9)) + 0.035 * Math.sin(t * 2.2);
    drop(y, R, R);
    P.haloMat.color.setHex(TINT.amber);
    P.haloMat.opacity = 0.28;
    neck(0, 0);
    P.wait.visible = true;
    P.wait.position.set(0, y, 0);
    P.wait.scale.setScalar(R * 1.55);
    P.wait.rotation.set(1.1, 0, t * 0.8);
    P.waitMat.opacity = 0.85 * (0.7 + 0.3 * Math.sin(t * 2.4));
    const slow = Math.sin(t * 2.5) > 0 ? 1 : 0.45;
    knob(0.5, TINT.amber, slow);
    ticks(0.5, TINT.amber, -1, 0.6 + 0.4 * slow);
    rings(() => 1, t * 0.2, () => 0.25 + 0.1 * Math.sin(t * 2), () => TINT.amber);
    lens(0, 0, 0);
    orbit(3, y, R * 1.9, 0.026, t * 0.4);
  }

  /** Pose de la fase actual a la edad `a` (segundos desde que empezó) y el reloj `t`. */
  function pose(a: number, t: number): void {
    clearExtras();
    if (phase === 'preparing') preparing(a, t);
    else if (phase === 'checking') checking(a, t);
    else if (phase === 'deploying') deploying(a, t);
    else if (phase === 'success') success(a, t);
    else if (phase === 'failure') failure(a, t);
    else if (phase === 'unconfirmed') unconfirmed(a, t);
  }

  /** Recuerda desde dónde parte la fase nueva según cómo quedó la gota y precalcula sus momentos clave. */
  function arm(prev: RocketPhase): void {
    const lifted = prev === 'deploying' || prev === 'unconfirmed';
    fromY = lifted ? Math.max(REST_Y, P.drop.position.y) : prev === 'idle' ? TENSE_Y : REST_Y;
    necked = prev === 'deploying' || prev === 'idle';
    DIM.ringY.forEach((y, i) => {
      pass[i] = launchTime(y - fromY);
    });
    bloomAt = launchTime(DIM.top - fromY);
    impactAt = BREAK_AT + Math.sqrt((2 * Math.max(0, fromY - IMPACT_Y)) / GRAVITY);
  }

  return {
    clearance: CLEARANCE,
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        phase = 'idle';
        root.visible = false;
        clearExtras();
        return;
      }
      root.position.set(opts.x, opts.y, opts.z);
      if (opts.phase === phase) return;
      arm(phase);
      phase = opts.phase;
      root.visible = true;
      age = 0;
      pose(calm ? CALM_AGE[phase] : 0, 0);
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      if (!calm) pose(age, t);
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
