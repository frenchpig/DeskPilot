/**
 * Ship it de la piel CRT («CRT naranja»): no despega un cohete, se lanza un trabajo por lotes al mainframe. Sobre el
 * monitor de la torre se monta, en pedestales, un tramo de suelo técnico de sala de ordenadores (baldosas perforadas
 * por las que sube el aire frío) con la unidad de cinta, la lectora de fichas perforadas y la impresora de líneas con
 * su torre de formularios. En este mundo de fósforo ámbar, despachar es hacer SUBMIT y recoger el listado.
 *
 * Fases: preparar (el mazo de fichas cae ficha a ficha en la tolva, con la ficha JOB en ámbar arriba, y el pisón se
 * posa encima; visor «LOAd»), verificar (la lectora pasa las fichas bajo la lámpara de lectura hasta la apiladora
 * mientras el visor las cuenta y la cinta busca adelante y atrás), desplegar (la cinta gira a todo trapo, destellan los
 * martillos y el papel continuo pautado sube en acordeón por la torre, pasa el rodillo y cae a la cesta), éxito (salto
 * de página, el acordeón se estira y se imprime la página de bandera «SHIP»; la hoja se arranca por la perforación y
 * sube ondeando con persistencia de fósforo mientras el cajón de recortes revienta en confeti; visor «End »/«0000») y
 * fallo (ABEND S0C7: atasco que escupe las fichas por la sala, el papel se rasga y cae arrugado, la cinta se parte y
 * cuelga en lazo, chispas y humo; al final la sala se apaga como un tubo: se aplasta en una raya que se encoge a un
 * punto). Sin confirmar: el trabajo queda retenido («HOLd») con todo parado.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import {
  AMBER, AMBER_DEEP, AMBER_HOT, DANGER, DECK_H, edgeTracer, glowMaterial, monitorTop, OK, prefersCalm,
  seeded, showText, SMOKE, SOOT, WAIT,
  type Own, type Three,
} from './rocket-kit.ts';
import { buildBanner, buildCards, buildChads, buildFolds, CARD_COUNT, CARD_T, FOLD_POOL, type Fold } from './rocket-paper.ts';
import {
  BRIDGE_H, buildDrive, buildFloor, buildPrinter, buildReader, FLOOR_X, FLOOR_Z, FOLD_H, FOLD_TILT, fitStilts, HOPPER_X,
  PAPER_W, PRINTER_AT, READER_AT, READER_TOP, SLOT_Y, STACKER_X, TOWER_FOLDS,
} from './rocket-room.ts';
import { rand } from './world-tex.ts';

/** Escala de toda la sala (se lee bien desde la cámara del Mundo). */
const SCALE = 1.5;
/** Holgura de la losa sobre el techo del monitor: las antenas del tubo (~0,48) quedan debajo. */
const DECK_CLEAR = 0.52;
/** Altura sobre el ancla que libra la torre de formularios (para la marca «?»), sin contar el desfase de la losa. */
const TOP_LOCAL = DECK_H + SLOT_Y + TOWER_FOLDS * FOLD_H + 0.1;
/** Ritmos: fichas cargadas y leídas por segundo, pliegues impresos por segundo. */
const LOAD_RATE = 16;
const READ_RATE = 9;
const FEED_RATE = 1.5;
/** Papel asomando por la boca antes de imprimir. */
const LEADER = 1.5;
/** Tiempos del éxito: salto de página, bandera impresa, corte de la hoja. */
const FEED_END = 0.5;
const BANNER_END = 1.4;
const TEAR_AT = 1.6;
/** Tiempos del fallo: apagado de tubo (aplastar y encoger) y ocultación. */
const OFF_AT = 3.2;
const AFTER_SUCCESS = 7.5;
const AFTER_FAILURE = 4.4;
const PUFF_COUNT = 48;
const SPARK_COUNT = 26;
const GHOST_COUNT = 9;
/** Fichas que se quedan atascadas en la lectora cuando el trabajo aborta. */
const JAMMED = 3;

interface Puff {
  mesh: ThreeNs.Mesh;
  mat: ThreeNs.MeshLambertMaterial;
  vel: ThreeNs.Vector3;
  age: number;
  life: number;
  from: number;
  to: number;
  opacity: number;
  rise: number;
}

/** Ficha o pliegue suelto: vuela con gravedad y, si cae dentro de la losa, se queda tumbado como resto. */
interface Debris {
  part: ThreeNs.Object3D;
  vel: ThreeNs.Vector3;
  spin: ThreeNs.Vector3;
  /** Giro X con el que queda tumbado (fichas 0, pliegues boca arriba −π/2). */
  flat: number;
  rest: boolean;
}

interface Ghost {
  line: ThreeNs.LineSegments;
  mat: ThreeNs.LineBasicMaterial;
  age: number;
}

/**
 * Texto del visor de la unidad de cinta.
 *
 * @param phase fase actual.
 * @param age segundos en la fase.
 * @param read fichas leídas.
 * @param fed pliegues impresos.
 * @param t tiempo de escena (parpadeo).
 * @returns cuatro caracteres.
 */
function driveText(phase: RocketPhase, age: number, read: number, fed: number, t: number): string {
  const blink = Math.floor(t * 3) % 2 === 0;
  if (phase === 'preparing') return blink || age < 1 ? 'LOAd' : '    ';
  if (phase === 'checking') return String(Math.floor(read)).padStart(4, '0');
  if (phase === 'deploying') return String(Math.floor(fed * 66) % 10000).padStart(4, '0');
  if (phase === 'success') return Math.floor(age / 0.8) % 2 === 0 ? 'End ' : '0000';
  if (phase === 'failure') return Math.floor(age / 0.6) % 2 === 0 ? 'Abnd' : 'S0C7';
  return blink ? 'HOLd' : '    ';
}

/** @returns `x` suavizado en [0, 1]. */
function smooth(x: number): number {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}

/**
 * Monta la sala del lote CRT en el grafo de la escena.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control del Ship it con la interfaz común.
 */
export function createCrtRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    bag.push(o);
    return o;
  };
  const rnd = seeded(11);
  const calm = prefersCalm();
  const edges = edgeTracer(THREE, own);

  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);
  const base = new THREE.Group();
  base.scale.setScalar(SCALE);
  root.add(base);
  const floor = buildFloor(THREE, own, edges);
  const drive = buildDrive(THREE, own, edges);
  const reader = buildReader(THREE, own, edges);
  const printer = buildPrinter(THREE, own, edges);
  base.add(floor.group, drive.group, reader.group, printer.group);
  fitStilts(floor, DECK_CLEAR / SCALE);

  // Mangueras de datos de la lectora y la impresora a la unidad de cinta, por encima de la losa.
  const cableMat = own(new THREE.MeshLambertMaterial({ color: 0x1a1202 }));
  for (const [x0, z0, r] of [[READER_AT.x - 0.2, READER_AT.z - 0.12, 0.016], [PRINTER_AT.x - 0.2, PRINTER_AT.z - 0.18, 0.019]] as const) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x0, DECK_H + 0.06, z0), new THREE.Vector3(x0 - 0.06, DECK_H + 0.012, z0 - 0.08),
      new THREE.Vector3(-0.3, DECK_H + 0.012, -0.1), new THREE.Vector3(-0.34, DECK_H + 0.1, -0.16),
    ]);
    base.add(new THREE.Mesh(own(new THREE.TubeGeometry(curve, 16, r, 5)), cableMat));
  }

  const cards = buildCards(THREE, own);
  for (const c of cards) reader.group.add(c);
  const folds = buildFolds(THREE, own);
  for (const f of folds) printer.column.add(f.group);
  const banner = buildBanner(THREE, own);
  printer.column.add(banner);
  const bannerDots = banner.count;
  const chads = buildChads(THREE, own);
  for (const c of chads) base.add(c.mesh);

  const ghostGeo = own(new THREE.EdgesGeometry(own(new THREE.PlaneGeometry(PAPER_W, TOWER_FOLDS * FOLD_H))));
  ghostGeo.translate(0, (TOWER_FOLDS * FOLD_H) / 2, 0);
  const ghosts: Ghost[] = Array.from({ length: GHOST_COUNT }, () => {
    const mat = own(new THREE.LineBasicMaterial({ color: AMBER_HOT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    const line = new THREE.LineSegments(ghostGeo, mat);
    line.visible = false;
    printer.group.add(line);
    return { line, mat, age: 0 };
  });

  const puffGeo = own(new THREE.IcosahedronGeometry(1, 0));
  const puffs: Puff[] = Array.from({ length: PUFF_COUNT }, () => {
    const mat = own(new THREE.MeshLambertMaterial({ color: SMOKE, transparent: true, opacity: 0, depthWrite: false, flatShading: true }));
    const mesh = new THREE.Mesh(puffGeo, mat);
    mesh.visible = false;
    base.add(mesh);
    return { mesh, mat, vel: new THREE.Vector3(), age: 0, life: 0, from: 0, to: 0, opacity: 0, rise: 0 };
  });

  const sparkGeo = own(new THREE.BoxGeometry(0.03, 0.03, 0.03));
  const sparkMats = [AMBER_HOT, DANGER, AMBER].map((color) => own(new THREE.MeshBasicMaterial({ color })));
  const sparks = Array.from({ length: SPARK_COUNT }, (_, i) => {
    const mesh = new THREE.Mesh(sparkGeo, sparkMats[i % sparkMats.length]);
    mesh.visible = false;
    base.add(mesh);
    return { mesh, vel: new THREE.Vector3() };
  });

  // Apagado de tubo: raya horizontal que encara la cámara y se encoge hasta un punto.
  const offMat = own(new THREE.SpriteMaterial({ color: AMBER_HOT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  const offLine = new THREE.Sprite(offMat);
  offLine.position.set(0, (DECK_H + 0.5) * SCALE, 0);
  offLine.visible = false;
  root.add(offLine);
  const tearMat = glowMaterial(THREE, own, AMBER_HOT, 0);
  const tear = new THREE.Mesh(own(new THREE.BoxGeometry(PAPER_W + 0.06, 0.02, 0.02)), tearMat);
  tear.position.set(0, SLOT_Y + 0.01, printer.column.position.z);
  printer.group.add(tear);
  // Halo de fósforo tras la hoja arrancada: el listado despachado brilla como un trazo recién pintado en el tubo.
  const haloMat = glowMaterial(THREE, own, AMBER, 0);
  const halo = new THREE.Mesh(own(new THREE.PlaneGeometry(PAPER_W + 0.14, TOWER_FOLDS * FOLD_H + 0.14)), haloMat);
  halo.position.set(0, (TOWER_FOLDS * FOLD_H) / 2, -0.012);
  halo.visible = false;
  printer.column.add(halo);

  let phase: RocketPhase = 'idle';
  let age = 0;
  let loaded = 0;
  let read = 0;
  let fed = LEADER;
  let tilt = FOLD_TILT;
  let lift = 0;
  let speed = 0;
  let emit = 0;
  let ghostEmit = 0;
  let nextPuff = 0;
  let nextGhost = 0;
  let torn = false;
  let burst = 0;
  let debris: Debris[] = [];
  const tmp = new THREE.Vector3();

  /**
   * Lanza una bocanada (aire frío, humo de la impresora u hollín).
   *
   * @param at origen en el espacio de la sala.
   * @param vel velocidad inicial.
   * @param opts color, vida, tamaños inicial/final, opacidad y empuje vertical.
   */
  function puff(at: ThreeNs.Vector3, vel: ThreeNs.Vector3, opts: { color: number; life: number; from: number; to: number; opacity: number; rise: number }): void {
    const p = puffs[nextPuff];
    nextPuff = (nextPuff + 1) % PUFF_COUNT;
    p.mesh.position.copy(at);
    p.mesh.rotation.set(rnd() * 6, rnd() * 6, 0);
    p.vel.copy(vel);
    p.mat.color.set(opts.color);
    Object.assign(p, { age: 0, life: opts.life, from: opts.from, to: opts.to, opacity: opts.opacity, rise: opts.rise });
    p.mesh.visible = true;
  }

  /**
   * Avanza las bocanadas: crecen, suben, frenan y se desvanecen.
   *
   * @param dt segundos.
   * @returns `true` si queda alguna viva.
   */
  function stepPuffs(dt: number): boolean {
    let alive = false;
    for (const p of puffs) {
      if (!p.mesh.visible) continue;
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        p.mesh.visible = false;
        continue;
      }
      alive = true;
      p.mesh.scale.setScalar(p.from + (p.to - p.from) * (1 - (1 - k) * (1 - k)));
      p.mat.opacity = p.opacity * (1 - k) ** 1.4;
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 1.6));
      p.vel.y += p.rise * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
    }
    return alive;
  }

  /**
   * Coloca cada ficha según el estado del mazo: cayendo en la tolva, apilada, en vuelo bajo la lámpara o en la apiladora.
   */
  function placeCards(): void {
    const n = CARD_COUNT;
    const flying = phase === 'checking' && read < n ? Math.floor(read) : -1;
    let hopperTop = READER_TOP + 0.01;
    for (const [j, card] of cards.entries()) {
      if (card.parent !== reader.group) continue;
      const fromBottom = n - 1 - j;
      card.rotation.set(0, (rand(j * 3.1) - 0.5) * 0.06, 0);
      if (j < Math.floor(read) && j !== flying) {
        card.visible = true;
        card.position.set(STACKER_X + (rand(j) - 0.5) * 0.006, READER_TOP + 0.01 + j * CARD_T, 0);
        continue;
      }
      if (j === flying) {
        const f = read - j;
        const from = READER_TOP + 0.01 + fromBottom * CARD_T;
        const to = READER_TOP + 0.01 + j * CARD_T;
        card.visible = true;
        const y = from + (to - from) * f + Math.sin(Math.PI * f) * 0.05;
        card.position.set(HOPPER_X + (STACKER_X - HOPPER_X) * f, Math.min(y, READER_TOP + BRIDGE_H - 0.03), 0);
        card.rotation.z = Math.sin(Math.PI * f) * -0.25;
        continue;
      }
      const shown = fromBottom < loaded;
      card.visible = shown;
      if (!shown) continue;
      const drop = Math.max(0, Math.min(1, fromBottom + 1 - loaded));
      const y = READER_TOP + 0.01 + fromBottom * CARD_T;
      card.position.set(HOPPER_X + (rand(j * 7) - 0.5) * 0.006, y + drop * drop * 0.35, 0);
      if (drop === 0) hopperTop = Math.max(hopperTop, y + CARD_T);
    }
    reader.weight.position.y = loaded >= n ? hopperTop : READER_TOP + 0.33;
    const pass = flying >= 0 ? Math.max(0, 1 - Math.abs(read - flying - 0.5) * 4) : 0;
    reader.readMat.opacity = 0.15 + pass * 0.85;
  }

  /**
   * Coloca un pliegue del papel continuo según su posición en el recorrido: acordeón en la torre, vuelta sobre el
   * rodillo y caída por detrás hasta la cesta.
   *
   * @param fold pliegue.
   * @param k número de pliegue (0 = el primero impreso).
   * @param p posición del canto inferior en pliegues sobre la boca.
   */
  function placeFold(fold: Fold, k: number, p: number): void {
    const g = fold.group;
    const pitch = FOLD_H * Math.cos(tilt);
    const reach = FOLD_H * Math.sin(tilt);
    const odd = k % 2 === 1;
    const top = TOWER_FOLDS - 1;
    g.visible = true;
    if (p < top || torn) {
      g.position.set(0, p * pitch, odd ? reach : 0);
      g.rotation.set(odd ? -tilt : tilt, 0, 0);
      return;
    }
    const hinge = top * pitch;
    if (p < top + 1) {
      g.position.set(0, hinge, odd ? reach : 0);
      g.rotation.set((odd ? -tilt : tilt) + (-Math.PI + 0.5 - (odd ? -tilt : tilt)) * smooth(p - top), 0, 0);
      return;
    }
    const y = hinge + 0.03 - (p - top - 1) * FOLD_H;
    g.position.set(0, y, -0.12 - Math.min(0.12, (p - top - 1) * 0.05));
    g.rotation.set(-Math.PI + 0.2, 0, 0);
    g.visible = y > -0.02;
  }

  /** Recoloca todos los pliegues según el papel impreso (`fed`) y la inclinación del acordeón. */
  function placeFolds(): void {
    for (const f of folds) if (f.group.parent === printer.column) f.group.visible = false;
    const last = Math.ceil(fed);
    for (let k = Math.max(0, last - FOLD_POOL); k < last; k += 1) {
      const fold = folds[k % FOLD_POOL];
      if (fold.group.parent !== printer.column) continue;
      const p = fed - k - 1;
      if (torn && (p < 0 || p >= TOWER_FOLDS)) continue;
      placeFold(fold, k, p);
      // La página de bandera no lleva listado: solo las letras grandes.
      fold.ink.visible = !(banner.visible && p >= 0 && p < TOWER_FOLDS);
    }
    printer.pile.scale.y = Math.min(0.15, 0.03 + Math.max(0, fed - TOWER_FOLDS - 6) * 0.004);
  }

  /** Lámparas, visor, balizas, luces de borde y martillos según la fase. */
  function stepLights(t: number): void {
    const color = phase === 'failure' ? DANGER : phase === 'success' ? OK : phase === 'unconfirmed' ? WAIT : AMBER;
    const n = floor.chase.length;
    const head = Math.floor(t * (phase === 'checking' ? 16 : 8)) % n;
    for (const [i, m] of floor.chase.entries()) {
      let on: boolean;
      if (phase === 'deploying') on = (i + Math.floor(t * 10)) % 2 === 0;
      else if (phase === 'success' || phase === 'failure') on = Math.floor(t * 4) % 2 === 0;
      else if (phase === 'unconfirmed') on = i % 2 === Math.floor(t * 1.5) % 2;
      else on = (i - head + n) % n < 3;
      m.material = on ? floor.lightOn : floor.lightOff;
    }
    floor.lightOn.color.set(color);
    const rate = calm ? 1 : phase === 'checking' ? 12 : phase === 'deploying' ? 18 : phase === 'failure' ? 9 : 4;
    const tick = Math.floor(t * rate);
    for (const [i, lamp] of drive.lamps.entries()) {
      const on = phase === 'success' ? (i + tick) % 3 !== 0 : phase === 'unconfirmed' ? i % 4 === 0 : rand(tick * 31 + i * 7.3) > (phase === 'deploying' ? 0.25 : 0.55);
      lamp.material = on ? drive.lampOn : drive.lampOff;
    }
    drive.lampOn.color.set(color);
    drive.segOn.color.set(phase === 'success' ? OK : phase === 'failure' ? DANGER : phase === 'unconfirmed' ? WAIT : AMBER_HOT);
    showText(drive.digits, driveText(phase, age, read, fed, t), drive.segOn, drive.segOff);
    const blink = Math.floor(t * (phase === 'deploying' ? 6 : 2)) % 2 === 0;
    for (const b of floor.beacons) b.visible = blink;
    floor.beaconMat.color.set(phase === 'failure' ? DANGER : phase === 'success' ? OK : WAIT);
    drive.beacon.color.set(blink ? (phase === 'failure' ? DANGER : phase === 'success' ? OK : WAIT) : AMBER_DEEP);

    const fail = phase === 'failure';
    const [ready, eof, check] = reader.lamps;
    ready.visible = !fail && phase !== 'unconfirmed';
    eof.visible = read >= CARD_COUNT && !fail;
    check.visible = fail && blink;
    const [pReady, pPrint, pForms, pCheck] = printer.lamps;
    pReady.visible = !fail;
    pPrint.visible = (phase === 'deploying' || (phase === 'success' && age < BANNER_END)) && blink;
    pForms.visible = phase === 'unconfirmed' && blink;
    pCheck.visible = fail && !blink;
    const printing = phase === 'deploying' || (phase === 'success' && age < BANNER_END);
    for (const [i, h] of printer.hammers.entries()) h.visible = printing && (calm || rand(Math.floor(t * 24) * 13 + i * 5.7) > 0.45);
  }

  /** Carretes: enhebrar al preparar, buscar adelante y atrás al verificar, girar a todo trapo al desplegar. */
  function stepReels(dt: number, t: number): void {
    const k = calm ? 0.3 : 1;
    for (const [i, reel] of drive.reels.entries()) {
      const dir = i === 0 ? -1 : 1;
      if (phase === 'checking') reel.rotation.z += dir * Math.sin(t * 2.6) * 7 * k * dt;
      else if (phase === 'failure') reel.rotation.z += i === 0 ? -Math.max(0, 22 - age * 9) * k * dt : 0;
      else {
        const rate = phase === 'deploying' ? 11 : phase === 'preparing' ? 1.5 : phase === 'success' ? 3 : 0;
        reel.rotation.z += dir * rate * k * dt;
      }
    }
  }


  /**
   * Fantasmas de persistencia de la hoja que sube: su contorno se queda y se apaga como el fósforo.
   *
   * @param dt segundos.
   * @param spawn si hay que dejar una copia en la posición actual.
   * @returns `true` si queda alguno visible.
   */
  function stepGhosts(dt: number, spawn: boolean): boolean {
    ghostEmit += dt;
    if (spawn && ghostEmit > 0.08) {
      ghostEmit = 0;
      const g = ghosts[nextGhost];
      nextGhost = (nextGhost + 1) % GHOST_COUNT;
      g.line.position.copy(printer.column.position);
      g.line.rotation.copy(printer.column.rotation);
      g.age = 0;
      g.line.visible = true;
    }
    let alive = false;
    for (const g of ghosts) {
      if (!g.line.visible) continue;
      g.age += dt;
      g.mat.opacity = Math.max(0, (1 - g.age / 0.8) ** 1.5);
      g.line.visible = g.mat.opacity > 0.02;
      alive ||= g.line.visible;
    }
    return alive;
  }

  /**
   * Suelta una pieza por la sala (pasa al espacio de la sala conservando su pose).
   *
   * @param part ficha o pliegue.
   * @param vel velocidad inicial.
   * @param flat giro X con el que queda tumbado.
   */
  function fling(part: ThreeNs.Object3D, vel: ThreeNs.Vector3, flat: number): void {
    if (!part.visible) return;
    base.attach(part);
    debris.push({ part, vel, spin: new THREE.Vector3(rnd() * 10 - 5, rnd() * 6 - 3, rnd() * 10 - 5), flat, rest: false });
  }

  /**
   * Restos con gravedad y giro; dentro de la losa se quedan tumbados, fuera caen y desaparecen.
   *
   * @param dt segundos.
   */
  function stepDebris(dt: number): void {
    for (const [i, d] of debris.entries()) {
      if (d.rest || !d.part.visible) continue;
      d.vel.y -= 5.5 * dt;
      d.part.position.addScaledVector(d.vel, dt);
      d.part.rotation.x += d.spin.x * dt;
      d.part.rotation.y += d.spin.y * dt;
      d.part.rotation.z += d.spin.z * dt;
      const inside = Math.abs(d.part.position.x) < FLOOR_X - 0.04 && Math.abs(d.part.position.z) < FLOOR_Z - 0.04;
      if (inside && d.vel.y < 0 && d.part.position.y < DECK_H + 0.004 + (i % 6) * 0.004) {
        d.rest = true;
        d.part.position.y = DECK_H + 0.004 + (i % 6) * 0.004;
        d.part.rotation.set(d.flat, d.part.rotation.y, 0);
      }
      if (d.part.position.y < -3) d.part.visible = false;
    }
  }

  /** ABEND: la lectora escupe el mazo, el papel se rasga, la cinta se parte y saltan chispas de la impresora. */
  function abend(): void {
    base.updateMatrixWorld(true);
    const station = new THREE.Vector3(READER_AT.x, DECK_H + READER_TOP + 0.1, READER_AT.z);
    for (const [i, card] of cards.entries()) {
      if (i < JAMMED) {
        // Atasco: las primeras fichas quedan arrugadas en la garganta de la estación de lectura.
        card.visible = true;
        card.position.set((i - 1) * 0.03, READER_TOP + 0.03 + i * 0.03, 0);
        card.rotation.set((rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.5, (i - 1) * 0.55);
        continue;
      }
      card.getWorldPosition(tmp);
      base.worldToLocal(tmp);
      const out = tmp.clone().sub(station).setY(0);
      if (out.lengthSq() < 1e-4) out.set(rnd() - 0.5, 0, rnd() - 0.5);
      out.normalize().add(tmp.set(rnd() * 2 - 1, 0, rnd() * 2 - 1)).normalize().multiplyScalar(0.25 + rnd() * 0.55);
      fling(card, new THREE.Vector3(out.x, 1.1 + rnd() * 1.1, Math.abs(out.z) * 0.6 + 0.12), 0);
    }
    for (const fold of folds) {
      if (fold.group.position.y < 0) continue;
      fling(fold.group, new THREE.Vector3((rnd() - 0.5) * 0.4, 0.2 + rnd() * 0.5, 0.15 + rnd() * 0.35), -Math.PI / 2);
    }
    const slot = new THREE.Vector3(PRINTER_AT.x, DECK_H + SLOT_Y, PRINTER_AT.z);
    for (const s of sparks) {
      const a = rnd() * Math.PI * 2;
      s.vel.set(Math.cos(a) * (0.6 + rnd()), 1 + rnd() * 2, Math.sin(a) * (0.6 + rnd()) + 0.4);
      s.mesh.position.copy(slot).setX(slot.x + (rnd() - 0.5) * PAPER_W);
      s.mesh.visible = true;
    }
    drive.loop.visible = true;
    if (calm) for (let i = 0; i < 90; i += 1) stepDebris(1 / 30);
  }

  /**
   * Fallo: chispas, humo de la impresora, cinta suelta que se balancea y, al final, el apagado de tubo.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepFailure(dt: number, t: number): void {
    for (const s of sparks) {
      if (!s.mesh.visible) continue;
      s.vel.y -= 5 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.scale.setScalar(Math.max(0, 1 - age / 1.2));
      s.mesh.visible = age < 1.2;
    }
    drive.loop.rotation.z = calm ? 0.05 : Math.sin(t * 5) * 0.12 * Math.exp(-age * 0.5);
    emit += dt;
    if (age < OFF_AT && emit > 0.09) {
      emit = 0;
      puff(new THREE.Vector3(PRINTER_AT.x + (rnd() - 0.5) * 0.3, DECK_H + SLOT_Y + 0.02, PRINTER_AT.z), new THREE.Vector3((rnd() - 0.5) * 0.2, 0.5 + rnd() * 0.3, 0), {
        color: rnd() < 0.3 ? SMOKE : SOOT, life: 2.2, from: 0.06, to: 0.3, opacity: 0.85, rise: 0.35,
      });
    }
    if (age < OFF_AT) return;
    // Apagado de tubo: la sala se aplasta en una raya brillante que luego se encoge hasta un punto.
    const k = age - OFF_AT;
    base.scale.y = SCALE * Math.max(0.01, 1 - k / 0.3);
    base.visible = k < 0.32;
    offLine.visible = true;
    offLine.position.y = base.position.y + (DECK_H + 0.45) * SCALE * Math.max(0.01, 1 - k / 0.3);
    const span = k < 0.3 ? 1 : Math.max(0, 1 - (k - 0.3) / 0.45);
    offLine.scale.set(0.06 + 2.8 * span, 0.05, 1);
    offMat.opacity = k < 0.75 ? 1 : Math.max(0, 1 - (k - 0.75) / 0.35);
  }

  /** Revienta el cajón de recortes: confeti de fichas y papel que sube y cae revoloteando. */
  function confetti(from: ThreeNs.Vector3, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const c = chads[burst % chads.length];
      burst += 1;
      c.mesh.position.copy(from).add(tmp.set((rnd() - 0.5) * 0.12, 0, (rnd() - 0.5) * 0.1));
      const a = rnd() * Math.PI * 2;
      c.vel.set(Math.cos(a) * (0.3 + rnd() * 0.9), 2.2 + rnd() * 2.2, Math.sin(a) * (0.3 + rnd() * 0.9));
      c.spin.set(rnd() * 14 - 7, rnd() * 10 - 5, rnd() * 14 - 7);
      c.mesh.visible = true;
    }
  }

  /**
   * Confeti: sube, frena con el aire y cae revoloteando.
   *
   * @param dt segundos.
   * @returns `true` si queda alguno en el aire.
   */
  function stepChads(dt: number, t: number): boolean {
    let alive = false;
    for (const [i, c] of chads.entries()) {
      if (!c.mesh.visible) continue;
      alive = true;
      c.vel.y = Math.max(-0.7, c.vel.y - 3.2 * dt);
      c.vel.x *= 1 - dt * 0.8;
      c.vel.z *= 1 - dt * 0.8;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.position.x += Math.sin(t * 3 + i) * 0.12 * dt;
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.z += c.spin.z * dt;
      if (c.mesh.position.y < -2.5) c.mesh.visible = false;
    }
    return alive;
  }

  /**
   * Éxito: salto de página, el acordeón se estira y se imprime la bandera; la hoja se arranca y sube ondeando.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   * @returns `true` si algo sigue a la vista (hoja, fantasmas o confeti).
   */
  function stepSuccess(dt: number, t: number): boolean {
    if (age < FEED_END) fed = Math.min(fed + dt * 8, Math.ceil(Math.max(fed, TOWER_FOLDS)));
    else fed = Math.ceil(fed - 1e-6);
    tilt = FOLD_TILT * (1 - smooth((age - FEED_END) / 0.5));
    if (age > FEED_END) {
      banner.visible = true;
      banner.count = Math.round(bannerDots * smooth((age - FEED_END) / (BANNER_END - FEED_END)));
    }
    reader.chipBox.position.z = 0.15 + 0.1 * smooth((age - 1.1) / 0.3);
    if (!torn && age >= TEAR_AT) {
      torn = true;
      tearMat.opacity = 1;
      confetti(new THREE.Vector3(READER_AT.x - 0.1, DECK_H + 0.14, READER_AT.z + 0.28), calm ? 12 : 50);
    }
    if (age > TEAR_AT + 0.9 && burst < 70 && !calm) confetti(new THREE.Vector3(READER_AT.x + STACKER_X, DECK_H + READER_TOP + 0.1, READER_AT.z), 30);
    tearMat.opacity = Math.max(0, tearMat.opacity - dt * 2.5);
    halo.visible = age > BANNER_END;
    haloMat.opacity = halo.visible ? Math.min(0.3, (age - BANNER_END) * 0.6) * (calm ? 1 : 0.85 + 0.15 * Math.sin(t * 9)) : 0;
    if (torn) {
      speed += dt * (0.22 + speed * 0.38);
      lift = Math.min(14, lift + speed * dt);
      const sway = calm ? 0 : Math.sin(age * 2.2) * 0.07 * Math.min(1, lift);
      printer.column.position.set(sway * 1.5, SLOT_Y + lift, printer.column.position.z);
      printer.column.rotation.z = sway;
      if (lift >= 14) printer.column.visible = false;
    }
    placeFolds();
    // La hoja suelta ondea: cada pliegue cabecea un poco sobre su canto.
    if (torn && !calm) for (const [i, f] of folds.entries()) f.group.rotation.x = Math.sin(t * 5 + i * 1.3) * 0.08 * Math.min(1, lift);
    const ghostsAlive = stepGhosts(dt, torn && printer.column.visible && lift > 0.2 && !calm);
    return printer.column.visible || ghostsAlive;
  }

  /** Devuelve fichas y pliegues a sus soportes y deja la sala lista para un lote nuevo. */
  function resetAll(): void {
    for (const card of cards) if (card.parent !== reader.group) reader.group.add(card);
    for (const f of folds) {
      if (f.group.parent !== printer.column) printer.column.add(f.group);
      f.ink.visible = true;
    }
    debris = [];
    for (const p of puffs) p.mesh.visible = false;
    for (const s of sparks) s.mesh.visible = false;
    for (const c of chads) c.mesh.visible = false;
    for (const g of ghosts) g.line.visible = false;
    banner.visible = false;
    banner.count = bannerDots;
    printer.column.position.set(0, SLOT_Y, printer.column.position.z);
    printer.column.rotation.set(0, 0, 0);
    printer.column.visible = true;
    printer.group.position.set(PRINTER_AT.x, DECK_H, PRINTER_AT.z);
    reader.chipBox.position.z = 0.15;
    drive.loop.visible = false;
    base.scale.setScalar(SCALE);
    base.visible = true;
    offLine.visible = false;
    tearMat.opacity = 0;
    halo.visible = false;
    torn = false;
    lift = 0;
    speed = 0;
    burst = 0;
    tilt = FOLD_TILT;
  }

  /**
   * Estado del mazo y del papel al entrar en una fase (las fases pueden saltarse).
   *
   * @param prev fase anterior.
   */
  function enter(prev: RocketPhase): void {
    if (phase === 'preparing') {
      loaded = calm ? CARD_COUNT : 0;
      read = 0;
      fed = LEADER;
    } else if (phase === 'checking') {
      loaded = CARD_COUNT;
      read = prev === 'checking' ? read : 0;
    } else if (phase === 'deploying' || phase === 'unconfirmed') {
      loaded = CARD_COUNT;
      read = CARD_COUNT;
      if (prev === 'idle' || prev === 'preparing' || prev === 'checking') fed = LEADER;
    } else {
      loaded = CARD_COUNT;
      read = CARD_COUNT;
      if (prev === 'idle') fed = LEADER;
    }
  }

  /**
   * Avance de las fases de trabajo (preparar, verificar, desplegar, retenido).
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepWork(dt: number, t: number): void {
    if (phase === 'preparing') loaded = Math.min(CARD_COUNT, loaded + dt * LOAD_RATE);
    if (phase === 'checking') read = Math.min(CARD_COUNT, read + dt * (calm ? 30 : READ_RATE));
    if (phase === 'deploying') fed += dt * FEED_RATE * (calm ? 0.5 : 1);
    const amp = phase === 'deploying' && !calm ? 0.004 : 0;
    printer.group.position.set(PRINTER_AT.x + Math.sin(t * 53) * amp, DECK_H, PRINTER_AT.z + Math.cos(t * 47) * amp);
    placeFolds();
  }

  return {
    get clearance(): number {
      return base.position.y + TOP_LOCAL * SCALE + 0.25;
    },
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        phase = 'idle';
        root.visible = false;
        resetAll();
        return;
      }
      root.position.set(opts.x, opts.y, opts.z);
      // La losa se apoya siempre a DECK_CLEAR sobre el techo del monitor, sea cual sea la holgura del ancla.
      base.position.y = monitorTop(opts.y) + DECK_CLEAR - opts.y;
      if (opts.phase === phase) return;
      const prev = phase;
      phase = opts.phase;
      age = 0;
      emit = 0;
      root.visible = true;
      if (phase === 'failure') {
        if (prev === 'idle' || prev === 'success') resetAll();
        enter(prev);
        placeCards();
        placeFolds();
        abend();
        return;
      }
      if (phase !== 'success' || prev === 'idle' || prev === 'failure') resetAll();
      enter(prev);
      placeCards();
      placeFolds();
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      stepLights(t);
      stepReels(dt, t);
      const smoke = stepPuffs(dt);
      stepDebris(dt);
      const confettiAlive = stepChads(dt, t);
      if (phase === 'success') {
        const shown = stepSuccess(dt, t);
        if (age > AFTER_SUCCESS && !shown && !confettiAlive && !smoke) root.visible = false;
        return;
      }
      if (phase === 'failure') {
        stepFailure(dt, t);
        if (age > AFTER_FAILURE) root.visible = false;
        return;
      }
      stepWork(dt, t);
      placeCards();
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
