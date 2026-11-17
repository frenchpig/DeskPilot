/**
 * Ship it propio de la piel Glass (Neo Wiwo): el correo neumático de cristal. En el mundo de Neo Wiwo despachar es
 * mandar el hilo de la conversación, sellado, por tubo. Sobre la torre activa levita una estación translúcida
 * sostenida por el cono de luz del orbe de la sesión; de su cámara de envío sale un gran arco de cristal que cruza por
 * encima de la torre y baja a un buzón flotante.
 *
 * Fases: al preparar, el hilo de burbujas sube en espiral desde la boca de la cuna y llena la cápsula abierta (un
 * monolito de sesión en miniatura) mientras su núcleo lima sube como nivel de carga; al verificar la tapa se enrosca,
 * dos anillos de orbe barren la cápsula y un cometa azul prueba el tubo de punta a punta; al desplegar la cápsula entra
 * en la cámara, la puerta giratoria se cierra, se hunde la tecla lima «›», sube la barra de presión y el aire corre en
 * burbujas por el arco. En éxito, soplido de vapor lila: la cápsula recorre el arco encendiendo cada tramo, cae en el
 * buzón, salta la tapa, se alza la banderita, aparece la insignia lima de visto y el acuse vuelve por el tubo hasta el
 * orbe regulador. En fallo la cápsula se atasca a media subida, el tramo se hincha en rojo y revienta: tramos de tubo,
 * esquirlas, la cápsula y su tapa caen sobre la cubierta agrietada y los cabos rotos fugan vapor. Sin confirmar, la
 * cápsula espera tumbada en el buzón con la banderita a medias y todo late en ámbar. Piezas en `rocket-build.ts`,
 * `rocket-tube.ts`, `rocket-capsule.ts` y `rocket-receiver.ts`; partículas en `rocket-fx.ts`.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import { CAPSULE_HALF, CHAMBER_H, CHAMBER_Y, CRADLE_X, CRADLE_Y, DECK_TOP, LILAC_VAPOR, SENDER_X, buildDeck, buildRegulator, maybeGlow, type Own } from './rocket-build.ts';
import { CAPSULE_R, buildCapsule, createFeed, placeCapsuleBubbles, scanRing, setCharge } from './rocket-capsule.ts';
import { createGlints, createPuffs, createShards, seeded, stepBody, type Body } from './rocket-fx.ts';
import { CHIP_Y, buildReceiver } from './rocket-receiver.ts';
import { RECV, TUBE_R, TUBE_SEGMENTS, buildTube } from './rocket-tube.ts';
import { G } from './world-core.ts';

type Three = typeof ThreeNs;

/** Segundos que tarda la cápsula de la cuna a la cámara al desplegar. */
const TRANSFER = 0.8;
/** Éxito: soplido, recorrido del arco, caída al buzón y vuelta del acuse. */
const LAUNCH = 0.35;
const TRANSIT = 2;
const DROP = 0.35;
const ARRIVE = LAUNCH + TRANSIT + DROP;
const ACK = 1.1;
const AFTER_SUCCESS = 7.5;
/** Fallo: punto del arco donde se atasca, cuándo llega y cuándo revienta. */
const U_STALL = 0.4;
const STALL_AT = 0.7;
const BURST_AT = 1.5;
const AFTER_FAILURE = BURST_AT + 4.2;
const RED_VAPOR = 0xffc4bc;
const IDLE_PEARL = 0xc9caf5;

/** Color del orbe regulador, el tubo y las balizas en cada fase. */
const PHASE_COLOR: Readonly<Record<RocketPhase, number>> = {
  idle: G.blue300, preparing: G.blue300, checking: G.blue, deploying: G.lime, success: G.lime, failure: G.red, unconfirmed: G.amber,
};

/** `prefers-reduced-motion`: sin temblores ni balanceos (las fases siguen leyéndose por color, luz y recorrido). */
function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Interpolación suave en [0,1]. */
function smooth(k: number): number {
  const c = Math.max(0, Math.min(1, k));
  return c * c * (3 - 2 * c);
}

/** Rebote final suave (la insignia y la banderita se pasan un poco y vuelven). */
function backOut(k: number): number {
  const c = Math.max(0, Math.min(1, k)) - 1;
  return 1 + 2.70158 * c * c * c + 1.70158 * c * c;
}

/**
 * Monta el correo neumático Glass en el grafo de la escena.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control del Ship it con la misma interfaz que el genérico.
 */
export function createGlassRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    bag.push(o);
    return o;
  };
  const rnd = seeded(11);
  const calm = reducedMotion();
  const glowTex = maybeGlow(THREE, own);

  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);
  const deck = buildDeck(THREE, own, glowTex);
  const regulator = buildRegulator(THREE, own, glowTex);
  const tube = buildTube(THREE, own);
  const receiver = buildReceiver(THREE, own, glowTex);
  const capsule = buildCapsule(THREE, own, glowTex);
  root.add(deck.group, regulator.group, tube.group, receiver.group, capsule.group);
  const scans = [scanRing(THREE, own, G.blue), scanRing(THREE, own, G.blue300)];
  for (const s of scans) root.add(s);
  const feed = createFeed(THREE, own, root, new THREE.Vector3(CRADLE_X, DECK_TOP + 0.01, 0), new THREE.Vector3(CRADLE_X, CRADLE_Y + CAPSULE_HALF + 0.03, 0));
  const puffs = createPuffs(THREE, own, root, rnd);
  const shards = createShards(THREE, own, root, rnd);
  const glints = createGlints(THREE, own, root, rnd);

  const Y = new THREE.Vector3(0, 1, 0);
  const tubeStart = tube.curve.getPointAt(0);
  const tubeEnd = tube.curve.getPointAt(1);
  const tubeLength = tube.curve.getLength();
  /** Tramo de subida dentro de la cámara, en tubos (del centro de la cámara a la boca del arco). */
  const s0 = (tubeStart.y - CHAMBER_Y) / tubeLength;
  const restPos = new THREE.Vector3(RECV.x, RECV.y + CAPSULE_R + 0.014, RECV.z);
  const lieQuat = new THREE.Quaternion().setFromUnitVectors(Y, new THREE.Vector3(-1, 0, 0.12).normalize());
  const fromQuat = new THREE.Quaternion();
  const tan = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const leakA = new THREE.Vector3();
  const leakB = new THREE.Vector3();

  let phase: RocketPhase = 'idle';
  let age = 0;
  let emit = 0;
  let flow = 0;
  let pressure = 0;
  let travel = 0;
  let where: 'cradle' | 'chamber' | 'tube' | 'receiver' | 'loose' = 'cradle';
  let kicked = false;
  let arrived = false;
  let burst = false;
  let debris: Body[] = [];

  /**
   * Lleva la cápsula a lo largo del recorrido: valores negativos son la subida dentro de la cámara hasta la boca del
   * tubo; de 0 a 1, el arco (orientada según su tangente).
   *
   * @param s posición en tubos (negativa dentro de la cámara).
   */
  function placeAlong(s: number): void {
    const g = capsule.group;
    where = 'tube';
    travel = s;
    if (s < 0) {
      g.position.set(SENDER_X, tubeStart.y + s * tubeLength, 0);
      g.quaternion.identity();
      return;
    }
    const u = Math.min(1, s);
    tube.curve.getPointAt(u, g.position);
    g.quaternion.setFromUnitVectors(Y, tube.curve.getTangentAt(u, tan));
  }

  /** Cápsula erguida en la cuna o en la cámara. */
  function placeUpright(at: 'cradle' | 'chamber'): void {
    where = at;
    capsule.group.position.set(at === 'cradle' ? CRADLE_X : SENDER_X, at === 'cradle' ? CRADLE_Y : CHAMBER_Y, 0);
    capsule.group.quaternion.identity();
  }

  /** Cápsula tumbada en la bandeja del buzón. */
  function placeInReceiver(): void {
    where = 'receiver';
    capsule.group.position.copy(restPos);
    capsule.group.quaternion.copy(lieQuat);
  }

  /** Devuelve cápsula, tapa y tramos de tubo a su sitio (tras un reventón o una entrega). */
  function resetCraft(): void {
    root.add(capsule.group);
    capsule.group.add(capsule.lid);
    capsule.lid.position.copy(capsule.lidHome);
    capsule.lid.rotation.set(0, 0, 0);
    capsule.group.visible = true;
    capsule.lid.visible = true;
    capsule.bubbleMat.color.setHex(0xffffff);
    capsule.fillMat.color.setHex(G.lime);
    placeUpright('cradle');
    for (const seg of tube.segments) {
      const home = tube.home.get(seg.mesh);
      tube.group.add(seg.mesh);
      if (home) {
        seg.mesh.position.copy(home.p);
        seg.mesh.rotation.copy(home.r);
      }
      seg.mesh.scale.setScalar(1);
      seg.mesh.visible = true;
      seg.sleeve.opacity = 0;
    }
    tube.hatch.rotation.y = Math.PI;
    tube.chamber.position.set(SENDER_X, 0, 0);
    receiver.flag.rotation.z = -Math.PI / 2;
    deck.key.position.y = 0.045;
    debris = [];
    pressure = 0;
    travel = 0;
    kicked = false;
    arrived = false;
    burst = false;
  }

  /** Apaga todos los efectos y devuelve la cubierta a su estado intacto. */
  function hideFx(): void {
    puffs.hide();
    shards.hide();
    glints.hide();
    feed.step(0, false);
    for (const s of scans) s.visible = false;
    tube.flow(0, 0, 0);
    tube.comet(0, false);
    receiver.chip.visible = false;
    for (const w of receiver.waves) w.m.visible = false;
    deck.cracks.visible = false;
    deck.inlay.color.setHex(0xb9b9ff);
    deck.glow.opacity = 0;
    deck.group.position.set(0, 0, 0);
    tube.flowMat.color.setHex(0xffffff);
  }

  /**
   * Fundas de luz del tubo: se apagan poco a poco y se encienden cerca de `u` (el paso de la cápsula o del cometa).
   *
   * @param dt segundos.
   * @param u punto encendido a lo largo del arco (fuera de [0,1] = ninguno).
   * @param color color de la luz.
   * @param reach tramos de alcance.
   */
  function glowTube(dt: number, u: number, color: number, reach: number): void {
    for (const seg of tube.segments) {
      const near = Math.max(0, 1 - (Math.abs(seg.u - u) * TUBE_SEGMENTS) / reach);
      if (near > 0) seg.sleeve.color.setHex(color);
      seg.sleeve.opacity = Math.max(seg.sleeve.opacity * Math.exp(-dt * 2.4), near * 0.7);
    }
  }

  /**
   * Luces de la cubierta, perlas del tubo, boca de la cuna, buzón y tecla según la fase.
   *
   * @param t tiempo de escena.
   */
  function stepLights(t: number): void {
    const color = PHASE_COLOR[phase];
    const blink = Math.floor(t * (phase === 'deploying' || phase === 'failure' ? 6 : 2)) % 2 === 0;
    const n = deck.chase.length;
    const head = Math.floor(t * (phase === 'checking' ? 20 : 9)) % n;
    for (const [i, m] of deck.chase.entries()) {
      let on = (i - head + n) % n < 4;
      if (phase === 'deploying') on = true;
      else if (phase === 'success' || phase === 'failure') on = blink;
      else if (phase === 'unconfirmed') on = i % 2 === Math.floor(t * 1.5) % 2;
      m.material = on ? deck.lightOn : deck.lightOff;
    }
    deck.lightOn.color.setHex(phase === 'preparing' || phase === 'checking' ? G.blue : phase === 'success' ? G.green : color);
    deck.beacons.color.setHex(blink ? color : IDLE_PEARL);
    for (const [i, led] of deck.leds.entries()) led.color.setHex(Math.floor(t * 3 + i) % 3 === 0 ? color : IDLE_PEARL);
    deck.port.color.setHex(phase === 'failure' ? G.red : phase === 'preparing' ? G.lime : G.blue300);
    deck.lift.color.setHex(phase === 'failure' ? G.red : G.blue300);
    deck.lift.opacity = phase === 'failure' ? 0.06 + 0.08 * Math.abs(Math.sin(t * 11)) : 0.1 + 0.04 * pressure;
    deck.tethers.color.setHex(phase === 'failure' ? G.red : G.lime);
    tube.mastBeacon.color.setHex(blink ? color : IDLE_PEARL);

    const m = tube.segments.length;
    const run = Math.floor(t * (phase === 'deploying' ? 12 : 6)) % m;
    for (const [i, seg] of tube.segments.entries()) {
      let on = (run - i + m) % m < 3;
      if (phase === 'success') on = arrived ? blink : Math.abs(seg.u - travel) < 0.1;
      else if (phase === 'failure') on = blink;
      else if (phase === 'unconfirmed') on = i % 2 === Math.floor(t * 1.5) % 2;
      seg.pearl.color.setHex(on ? color : IDLE_PEARL);
    }
    const landed = phase === 'success' && arrived;
    receiver.ring.color.setHex(landed ? G.lime : phase === 'failure' ? (blink ? G.red : 0x7a2420) : phase === 'unconfirmed' ? (blink ? G.amber : IDLE_PEARL) : blink ? G.blue300 : G.blue);
    receiver.lamp.color.setHex(landed ? G.lime : phase === 'unconfirmed' ? G.amber : phase === 'failure' ? G.red : G.blue300);
    const pressed = phase === 'deploying' || (phase === 'success' && !arrived);
    deck.key.position.y = pressed ? 0.024 : 0.045;
    deck.keyMat.emissive.setHex(pressed ? 0x2f7a00 : 0x0d2a00);
    tube.pressureMat.color.setHex(phase === 'failure' ? (blink ? G.red : G.amber) : pressure > 0.9 ? 0xffffff : G.lime);
    tube.pressure.scale.y = Math.max(0.02, pressure * CHAMBER_H * 0.68);
  }

  /**
   * Orbe regulador: toma el color de la fase, late sin confirmar y gira sus anillos más rápido con la presión.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepRegulator(dt: number, t: number): void {
    const acked = phase === 'success' && age > ARRIVE + ACK + 0.4;
    const flicker = phase === 'failure' ? 0.5 + 0.5 * Math.abs(Math.sin(t * 13)) : 1;
    const pulse = phase === 'unconfirmed' ? 0.6 + 0.4 * Math.abs(Math.sin(t * 2.6)) : flicker;
    const color = acked ? G.lime : phase === 'success' ? G.blue300 : PHASE_COLOR[phase];
    regulator.core.color.setHex(color).multiplyScalar(pulse);
    if (regulator.glow) {
      regulator.glow.color.setHex(color);
      regulator.glow.opacity = 0.3 + 0.3 * pulse + (acked ? 0.25 * Math.max(0, 1 - (age - ARRIVE - ACK - 0.4)) : 0);
    }
    const rate = (phase === 'unconfirmed' ? 0.3 : phase === 'checking' ? 3 : 1.2) + pressure * 6;
    for (const [i, r] of regulator.rings.entries()) r.rotation.z += dt * rate * (i === 0 ? 1 : -0.7);
  }

  /**
   * Cápsula en la cuna: abierta y llenándose de burbujas al preparar; enroscada y escaneada al verificar.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepLoading(dt: number, t: number): void {
    const checking = phase === 'checking';
    placeUpright('cradle');
    tube.hatch.rotation.y = Math.PI;
    const shown = setCharge(capsule, checking ? 1 : 0.12 + age / 4);
    flow = (flow + dt * (checking ? 0.35 : 0.2)) % 1;
    placeCapsuleBubbles(capsule, flow, shown, t);
    feed.step(t, !checking);
    const close = checking ? smooth(age / 0.9) : 0;
    const bob = calm ? 0 : Math.sin(t * 2.4) * 0.015;
    capsule.lid.position.set(0, capsule.lidHome.y + (1 - close) * (0.17 + bob), 0);
    capsule.lid.rotation.set(0, (1 - close) * Math.PI * 4, (1 - close) * 0.45);
    for (const [i, s] of scans.entries()) {
      s.visible = checking && close >= 1;
      const y = CRADLE_Y + Math.sin(t * 2.3 + i * Math.PI) * CAPSULE_HALF * 0.95;
      s.position.set(CRADLE_X, y, 0);
      s.rotation.set(0.28 * (i === 0 ? 1 : -1), t * 0.8, 0.15);
      s.children[0].rotation.z = t * (i === 0 ? 5 : -4);
    }
    // Prueba del tubo: un cometa azul lo recorre de punta a punta.
    const probe = checking ? (age * 0.55) % 1.25 : -1;
    tube.cometMat.color.setHex(G.blue);
    tube.comet(probe, checking);
    glowTube(dt, probe, G.blue, 1.4);
    tube.flow(dt, 0.25, checking ? 0.35 : 0);
    pressure += ((checking ? 0.3 : 0) - pressure) * (1 - Math.exp(-dt * 2));
  }

  /**
   * Desplegar: la cápsula pasa de la cuna a la cámara, la puerta se cierra, sube la presión y el aire corre por el arco.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepPressurize(dt: number, t: number): void {
    const k = smooth(age / TRANSFER);
    const shake = calm || k < 1 ? 0 : 0.006;
    capsule.group.position.set(CRADLE_X + (SENDER_X - CRADLE_X) * k + Math.sin(t * 47) * shake, CRADLE_Y + (CHAMBER_Y - CRADLE_Y) * k + Math.sin(Math.PI * k) * 0.14, Math.cos(t * 41) * shake);
    capsule.group.quaternion.identity();
    where = k >= 1 ? 'chamber' : 'cradle';
    setCharge(capsule, 1);
    flow = (flow + dt * 0.5) % 1;
    placeCapsuleBubbles(capsule, flow, 99, t);
    tube.hatch.rotation.y = Math.PI * (1 - smooth((age - TRANSFER) / 0.5));
    tube.chamber.position.set(SENDER_X + Math.sin(t * 53) * shake * 0.5, 0, 0);
    pressure += ((age > TRANSFER ? 0.86 + 0.06 * Math.sin(t * 3) : 0.35) - pressure) * (1 - Math.exp(-dt * 1.6));
    tube.flow(dt, 0.6, 0.4 + 0.6 * pressure);
    glowTube(dt, -1, G.lime, 1);
    deck.glow.opacity = 0.2 + 0.25 * pressure + 0.06 * Math.sin(t * 9);
    emit += dt;
    if (emit > 0.16 && age > TRANSFER) {
      emit = 0;
      const side = rnd() < 0.5 ? -1 : 1;
      puffs.emit(tmp.set(SENDER_X + (rnd() - 0.5) * 0.2, DECK_TOP + 0.1, side * 0.18), new THREE.Vector3((rnd() - 0.5) * 0.2, 0.05, side * (0.3 + rnd() * 0.3)), { color: LILAC_VAPOR, life: 1.6, from: 0.04, to: 0.16, opacity: 0.75, rise: 0.25 });
    }
  }

  /** Soplido de salida: corona de vapor lila alrededor de la cámara. */
  function kick(): void {
    kicked = true;
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      puffs.emit(tmp.set(SENDER_X + Math.cos(a) * 0.2, DECK_TOP + 0.12, Math.sin(a) * 0.2), new THREE.Vector3(Math.cos(a) * 1.3, 0.2 + rnd() * 0.3, Math.sin(a) * 1.3), { color: i % 3 === 0 ? 0xffffff : LILAC_VAPOR, life: 1.2 + rnd() * 0.4, from: 0.04, to: 0.15, opacity: 0.6, rise: 0.3 });
    }
  }

  /** Llegada: la tapa salta, el hilo escapa como destellos y el buzón suelta sus ondas. */
  function land(): void {
    arrived = true;
    placeInReceiver();
    glints.burst(tmp.set(RECV.x, RECV.y + 0.15, RECV.z));
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2;
      puffs.emit(tmp.set(RECV.x + Math.cos(a) * 0.3, RECV.y + 0.02, RECV.z + Math.sin(a) * 0.3), new THREE.Vector3(Math.cos(a) * 0.9, 0.15, Math.sin(a) * 0.9), { color: i % 2 ? 0xffffff : LILAC_VAPOR, life: 1.3, from: 0.04, to: 0.16, opacity: 0.8, rise: 0.2 });
    }
  }

  /**
   * Éxito: soplido, la cápsula recorre el arco encendiendo cada tramo, cae al buzón, salta la tapa, se alza la
   * banderita, aparece la insignia y el acuse vuelve por el tubo hasta el orbe regulador.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   * @param alive si quedan nubes vivas.
   */
  function stepSuccess(dt: number, t: number, alive: boolean): void {
    for (const s of scans) s.visible = false;
    tube.hatch.rotation.y = 0;
    setCharge(capsule, 1);
    pressure += ((arrived ? 0 : age < LAUNCH ? 1 : 0.3) - pressure) * (1 - Math.exp(-dt * 4));
    deck.glow.opacity = age < LAUNCH + 0.4 ? 0.7 * (1 - age / (LAUNCH + 0.4)) : 0;
    if (age >= LAUNCH && !kicked) kick();
    if (!arrived) {
      const k = Math.max(0, (age - LAUNCH) / TRANSIT);
      if (age < LAUNCH) placeUpright('chamber');
      else if (k < 1) placeAlong(-s0 + (1 + s0) * (k * k * (2.2 - 1.2 * k)));
      else stepDrop(Math.min(1, (age - LAUNCH - TRANSIT) / DROP));
      glowTube(dt, travel, G.lime, 1.6);
      tube.cometMat.color.setHex(G.lime);
      tube.comet(travel, where === 'tube' && travel > 0);
      tube.flow(dt, 1.4, 1);
      flow = (flow + dt * 0.8) % 1;
      placeCapsuleBubbles(capsule, flow, 99, t);
      if (age >= ARRIVE) land();
      return;
    }
    stepDelivered(dt, t);
    if (age > AFTER_SUCCESS && !alive) root.visible = false;
  }

  /**
   * Caída de la boca del tubo a la bandeja: la cápsula baja y se tumba.
   *
   * @param k avance de la caída (0–1).
   */
  function stepDrop(k: number): void {
    where = 'tube';
    travel = 1;
    const e = k * k;
    capsule.group.position.lerpVectors(tubeEnd, restPos, e);
    tube.curve.getTangentAt(1, tan);
    fromQuat.setFromUnitVectors(Y, tan);
    capsule.group.quaternion.slerpQuaternions(fromQuat, lieQuat, smooth(k));
  }

  /**
   * Tras la entrega: tapa abierta, banderita alzada con rebote, insignia que asoma girando, ondas en la bandeja y el
   * acuse que vuelve por el tubo.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepDelivered(dt: number, t: number): void {
    const since = age - ARRIVE;
    const pop = smooth(since / 0.3);
    capsule.lid.position.set(0, capsule.lidHome.y + pop * 0.13, 0);
    capsule.lid.rotation.set(0, 0, pop * 0.7);
    placeCapsuleBubbles(capsule, flow, since < 0.2 ? 99 : 0, t);
    receiver.flag.rotation.z = -Math.PI / 2 + (Math.PI / 2) * backOut((since - 0.15) / 0.55);
    receiver.chip.visible = since > 0.25;
    receiver.chip.scale.setScalar(Math.max(0.001, backOut((since - 0.25) / 0.5)));
    receiver.chip.position.y = RECV.y + CHIP_Y + Math.min(0.15, since * 0.05);
    receiver.chip.rotation.y = calm ? 0 : Math.sin(since * 1.2) * 0.45;
    for (const [i, w] of receiver.waves.entries()) {
      const k = Math.max(0, since - i * 0.3) / 1.4;
      w.m.visible = k > 0 && k < 1;
      w.m.scale.setScalar(1 + k * 4.5);
      w.mat.opacity = 0.9 * (1 - k);
    }
    const back = (since - 0.4) / ACK;
    const head = back >= 0 && back <= 1 ? 1 - back : -1;
    tube.cometMat.color.setHex(G.blue300);
    tube.comet(head, head >= 0);
    glowTube(dt, head, G.blue300, 1.4);
    tube.flow(dt, 0.4, Math.max(0, 1 - since / 1.5));
    glints.step(dt);
  }

  /**
   * Reventón: los tres tramos alrededor del atasco, la cápsula y su tapa salen volando; esquirlas y vapor rojo.
   */
  function rupture(): void {
    burst = true;
    where = 'loose';
    const s = Math.min(TUBE_SEGMENTS - 2, Math.max(1, Math.floor(U_STALL * TUBE_SEGMENTS)));
    const center = tube.curve.getPointAt(U_STALL);
    tube.curve.getPointAt((s - 1) / TUBE_SEGMENTS, leakA);
    tube.curve.getPointAt((s + 2) / TUBE_SEGMENTS, leakB);
    root.updateMatrixWorld(true);
    for (const seg of tube.segments.slice(s - 1, s + 2)) {
      root.attach(seg.mesh);
      seg.sleeve.opacity = 0;
      const out = tmp.copy(seg.mesh.position).sub(center).setY(0);
      if (out.lengthSq() < 1e-4) out.set(rnd() - 0.5, 0, rnd() - 0.5);
      out.normalize().multiplyScalar(0.12 + rnd() * 0.2);
      debris.push({ part: seg.mesh, vel: new THREE.Vector3(out.x, 0.6 + rnd() * 0.8, out.z + (rnd() - 0.5) * 0.25), spin: new THREE.Vector3(rnd() * 4 - 2, rnd() * 3 - 1.5, rnd() * 4 - 2), rest: false, lift: TUBE_R * 0.5 });
    }
    root.attach(capsule.lid);
    debris.push({ part: capsule.lid, vel: new THREE.Vector3(0.3, 1.4, 0.2), spin: new THREE.Vector3(7, 4, 5), rest: false, lift: 0.04 });
    capsule.group.rotation.set(0, rnd() * 3, Math.PI / 2);
    debris.push({ part: capsule.group, vel: new THREE.Vector3((rnd() - 0.5) * 0.5, 0.5, 0.25), spin: new THREE.Vector3(2.5, 1.5, 0), rest: false, lift: CAPSULE_R });
    capsule.bubbleMat.color.setHex(G.red);
    capsule.fillMat.color.setHex(G.red);
    shards.burst(center);
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * Math.PI * 2;
      puffs.emit(center, new THREE.Vector3(Math.cos(a) * 1.4, 0.2 + rnd() * 0.6, Math.sin(a) * 1.4), { color: i % 3 === 0 ? 0xffffff : i % 3 === 1 ? RED_VAPOR : LILAC_VAPOR, life: 1.2 + rnd() * 0.5, from: 0.05, to: 0.19, opacity: 0.65, rise: 0.3 });
    }
  }

  /**
   * Fallo: la cápsula sube despacio, se atasca, el tramo se hincha en rojo y revienta; después caen los restos, los
   * cabos rotos fugan vapor y la cubierta se agrieta.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   * @param alive si quedan nubes vivas.
   */
  function stepFailure(dt: number, t: number, alive: boolean): void {
    for (const s of scans) s.visible = false;
    tube.hatch.rotation.y = 0;
    if (!burst) {
      const k = Math.min(1, age / STALL_AT);
      const jam = calm || k < 1 ? 0 : 0.006 * Math.sin(t * 61);
      placeAlong(-s0 + (U_STALL + s0) * (1 - (1 - k) ** 2) + jam);
      setCharge(capsule, 1);
      placeCapsuleBubbles(capsule, flow, 99, t);
      pressure = Math.min(1, pressure + dt * 1.4);
      const swell = k < 1 ? 0 : (age - STALL_AT) / (BURST_AT - STALL_AT);
      for (const seg of tube.segments) {
        const near = Math.max(0, 1 - (Math.abs(seg.u - U_STALL) * TUBE_SEGMENTS) / 1.6);
        seg.mesh.scale.setScalar(1 + near * swell * (0.12 + (calm ? 0 : 0.04 * Math.sin(t * 30))));
        seg.sleeve.color.setHex(G.red);
        seg.sleeve.opacity = near * (0.25 + 0.6 * swell);
      }
      tube.flowMat.color.setHex(0xffb4ac);
      tube.flow(dt, 0.2, 0.8);
      if (age >= BURST_AT) rupture();
      return;
    }
    tube.flow(dt, 0, 0);
    pressure = Math.max(0, pressure - dt * 0.8);
    shards.step(dt);
    const since = age - BURST_AT;
    deck.cracks.visible = since > 0.5;
    deck.inlay.color.setHex(since > 0.5 ? 0xd9b8c8 : 0xb9b9ff);
    const shake = calm ? 0 : Math.max(0, 0.03 * (1 - since / 0.8));
    deck.group.position.set(Math.sin(t * 53) * shake, 0, Math.cos(t * 59) * shake);
    emit += dt;
    if (since < 3 && emit > 0.07) {
      emit = 0;
      const end = rnd() < 0.5 ? leakA : leakB;
      puffs.emit(end, new THREE.Vector3((rnd() - 0.5) * 0.4, 0.1 + rnd() * 0.2, (rnd() - 0.5) * 0.4), { color: rnd() < 0.5 ? RED_VAPOR : LILAC_VAPOR, life: 1.6, from: 0.03, to: 0.14, opacity: 0.6, rise: 0.35 });
    }
    if (age > AFTER_FAILURE && !alive) root.visible = false;
  }

  /**
   * Sin confirmar: la cápsula espera tumbada en el buzón con la banderita a medias y el ámbar latiendo.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepUnconfirmed(dt: number, t: number): void {
    placeInReceiver();
    setCharge(capsule, 1);
    placeCapsuleBubbles(capsule, flow, 99, t);
    tube.hatch.rotation.y = 0;
    receiver.flag.rotation.z = -Math.PI / 4 + (calm ? 0 : Math.sin(t * 2.2) * 0.18);
    pressure += (0 - pressure) * (1 - Math.exp(-dt * 2));
    tube.flow(dt, 0, 0);
    glowTube(dt, -1, G.amber, 1);
  }

  /**
   * Halo de la cápsula: lima mientras viaja (se ve a través del cristal), rojo latiendo atascada, ámbar en espera.
   *
   * @param t tiempo de escena.
   */
  function stepHalo(t: number): void {
    const halo = capsule.halo;
    if (!halo) return;
    let color: number = G.lime;
    let opacity = 0;
    if (phase === 'success') opacity = arrived ? Math.max(0, 0.8 - (age - ARRIVE)) : where === 'tube' ? 0.85 : 0;
    else if (phase === 'failure' && !burst) {
      color = G.red;
      opacity = age < STALL_AT ? 0.5 : 0.5 + 0.35 * Math.abs(Math.sin(t * 9));
    } else if (phase === 'unconfirmed') {
      color = G.amber;
      opacity = 0.3 + 0.25 * Math.abs(Math.sin(t * 2.6));
    }
    halo.color.setHex(color);
    halo.opacity = opacity;
  }

  return {
    // La estación flota DECK_Y sobre el ancla y el arco cruza por encima de la torre: la marca «?» queda sobre él.
    clearance: 3.85,
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        phase = 'idle';
        root.visible = false;
        hideFx();
        resetCraft();
        return;
      }
      root.position.set(opts.x, opts.y, opts.z);
      if (opts.phase === phase) return;
      const prev = phase;
      phase = opts.phase;
      age = 0;
      emit = 0;
      root.visible = true;
      const fresh = prev === 'idle' || prev === 'success' || prev === 'failure';
      if (phase === 'success') {
        if (fresh) {
          hideFx();
          resetCraft();
        }
        // Si ya esperaba en el buzón, la entrega se confirma sin repetir el viaje.
        if (where === 'receiver') {
          age = ARRIVE;
          kicked = true;
        }
        return;
      }
      hideFx();
      resetCraft();
      // El fallo siempre sale de la cámara cerrada: la cápsula se atasca a media subida.
      if (phase === 'failure') placeUpright('chamber');
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      stepLights(t);
      stepRegulator(dt, t);
      const alive = puffs.step(dt);
      for (const d of debris) stepBody(d, dt);
      if (phase === 'preparing' || phase === 'checking') stepLoading(dt, t);
      else if (phase === 'deploying') stepPressurize(dt, t);
      else if (phase === 'success') stepSuccess(dt, t, alive);
      else if (phase === 'failure') stepFailure(dt, t, alive);
      else stepUnconfirmed(dt, t);
      stepHalo(t);
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
