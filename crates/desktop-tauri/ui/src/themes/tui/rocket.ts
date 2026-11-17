/**
 * Ship it propio de la piel TUI: no despega un cohete, sale un tren `sl`. En la terminal, el gesto clásico de
 * «despachar» con gracia es la locomotora de vapor ASCII que cruza la pantalla cuando tecleas `sl`; aquí esa D51 es
 * de celdas y parte de la estación `localhost`, montada sobre el techo de la torre activa, hacia `prod-01`.
 *
 * Preparar = `tar cvf`: las cajas del release (`tar`, `.rs`, `{}`, `bin`) caen una a una en el vagón de carga, el
 * tablero de salidas tmux lista el tren y la barra de bloques se llena; la caldera echa bocanadas `(@@)` sueltas.
 * Verificar = `make check`: una barra de selección en vídeo inverso recorre el tren de cola a cabeza y cada vagón
 * revisado muestra su `[ok]`; el semáforo pasa a ámbar. Desplegar = `sl --to prod-01`: semáforo verde, faro y hogar
 * encendidos, el cursor de bloque empieza a teclear vía más allá del andén y el tren arranca con bielas que giran a
 * octavos de vuelta y una bocanada por cada cuarto de rueda. Éxito = acelera por la vía que el cursor escribe delante
 * (y borra detrás, como una línea que se reescribe), sube por la rampa al cielo (`sl -F`) y deja su estela `(@@@@)`
 * `(    )`; el tablero dice `[ OK ] departed` y la tira ASCII se lleva su D51. Fallo = `sl -a`: la vía tecleada se
 * pone roja y se desploma, la locomotora queda colgando del borde balanceándose, ténder, vagón y coche descarrilan
 * en zigzag, las cajas salen despedidas y quedan tiradas por el andén, los pasajeros suben al techo pidiendo «Help!»
 * y aparece `[FAIL] core dumped`. Sin confirmar = tren parado en el andén, semáforo ámbar intermitente y
 * `[ ?? ] awaiting ack`. Todo se mueve a saltos de celda; con movimiento reducido no hay humo ni vaivén y los
 * desenlaces se muestran en su pose final.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import { PHASES, SMOKE_FULL, SMOKE_HOLLOW, STEAM, drawBubble, drawDialog, drawPuff } from './rocket-art.ts';
import {
  AMBER, BOARD_TOP, CYAN, DARK, DECK_HALF, DIM, DRIVER_R, GREEN, HOME_FRONT, MINT, RAIL_END, RAIL_START, RAIL_Y, RED,
  SAGE, SEG, SOOT, buildRail, buildStation, buildTrain, createKit, trackPitch, trackY, type Kit, type Own, type Three,
} from './rocket-build.ts';
import { blinkOn, tuiLive } from './world-live.ts';
import { ROWS, rand } from './world-tex.ts';

/** Escala del conjunto respecto a sus medidas de diseño. */
const S = 1;
/** Cuanto de movimiento del tren y de los restos, y de los giros. */
const CELL = 0.02;
const TURN = Math.PI / 8;
const PUFF_COUNT = 110;
const SPARK_COUNT = 18;
/** Radio de la manivela de las bielas. */
const CRANK = 0.028;
/** Ventaja del cursor sobre el frente del tren al teclear vía. */
const LEAD = 0.8;
/** Carga del vagón: una caja cada `LOAD_EVERY` s, que cae `DROP_H` en `DROP_TIME` s. */
const LOAD_EVERY = 0.34;
const DROP_TIME = 0.32;
const DROP_H = 0.95;
/** Fallo: arrancada hasta el borde y asentamiento del descarrilamiento. */
const LURCH = 0.45;
const SETTLE = 0.6;
const CRASH_FRONT = DECK_HALF - 0.08 + 0.39;
/** Desplazamiento (x, y, z) y giros (x, y) de cada vagón descarrilado (la locomotora va aparte). */
const DERAIL: [number, number, number, number, number][] = [
  [0, 0, 0, 0, 0],
  [0.05, 0.02, 0.08, 0.22, 0.32],
  [0.03, 0.03, -0.13, -0.26, -0.5],
  [-0.02, 0.07, 0.15, 0.55, 0.26],
];
/** Segundos de escena tras cada desenlace antes de apagarse. */
const AFTER_SUCCESS = 7;
const AFTER_FAILURE = 6.5;
const AFTER_CALM = 3;
const GRAVITY = 5;
const PHASE_TINT = [GREEN, CYAN, AMBER, GREEN, RED, AMBER];
/** Posición de reposo de la tira ASCII: la D51 asoma a la derecha del panel, lista para salir. */
const STRIP_REST = -0.34;
const DIALOG_Y = BOARD_TOP + 0.26;
/** Altura que libra el conjunto sobre el ancla (marca «?»). */
const CLEARANCE = (DIALOG_Y + 0.2) * S;

interface Puff {
  sprite: ThreeNs.Sprite;
  mat: ThreeNs.SpriteMaterial;
  ramp: (ThreeNs.CanvasTexture | null)[];
  vel: ThreeNs.Vector3;
  age: number;
  life: number;
  from: number;
  to: number;
  opacity: number;
  rise: number;
}

interface PuffOpts {
  ramp: (ThreeNs.CanvasTexture | null)[];
  color?: number;
  life: number;
  from: number;
  to: number;
  opacity?: number;
  rise?: number;
}

/** Pieza suelta con gravedad que se queda tendida si cae sobre la estación. */
interface Debris {
  part: ThreeNs.Object3D;
  pos: ThreeNs.Vector3;
  vel: ThreeNs.Vector3;
  rot: ThreeNs.Vector3;
  spin: ThreeNs.Vector3;
  half: number;
  rest: boolean;
}

/** Ajusta `v` al múltiplo de `q` más cercano: el movimiento a saltos de celda. */
const snap = (v: number, q: number): number => Math.round(v / q) * q;

/** @returns `true` si el sistema pide movimiento reducido (sin `window`, como en las pruebas, `false`). */
function prefersCalm(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Generador pseudoaleatorio con semilla: humo y restos varían entre sí pero se repiten igual en cada salida.
 *
 * @param seed semilla inicial.
 * @returns función que devuelve valores en [0, 1).
 */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Altura del suelo de la estación en (x, z) para los restos que caen: andén, losa o vacío.
 *
 * @param x posición.
 * @param z posición.
 * @returns altura del suelo o `null` fuera de la estación.
 */
function floorAt(x: number, z: number): number | null {
  if (Math.abs(x) > DECK_HALF || z < -0.53 || z > 0.21) return null;
  return z < -0.245 && x > -1.27 && x < 1.03 ? 0.2 : 0.1;
}

/**
 * Textura de bocanada para cada glifo de una rampa.
 *
 * @param kit kit.
 * @param ramp glifos de denso a ralo.
 * @returns texturas (nulas sin DOM).
 */
function puffRamp(kit: Kit, ramp: readonly string[]): (ThreeNs.CanvasTexture | null)[] {
  return ramp.map((text) => kit.canvas(128, 64, (g) => drawPuff(g, text)));
}

/**
 * Monta el tren `sl` de la piel TUI en el grafo de la escena.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control con la misma interfaz que el cohete genérico.
 */
export function createTuiRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    bag.push(o);
    return o;
  };
  const kit = createKit(THREE, own);
  const rnd = seeded(51);
  const calmPref = prefersCalm();
  const isCalm = (): boolean => calmPref || tuiLive.calm;

  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);
  const rig = new THREE.Group();
  rig.scale.setScalar(S);
  root.add(rig);
  const station = buildStation(kit);
  const train = buildTrain(kit);
  rig.add(station.group);
  for (const car of train.cars) rig.add(car.group);
  const rail = buildRail(kit, rig);
  const segHome = rail.segs.map((seg) => ({ p: seg.group.position.clone(), r: seg.group.rotation.clone() }));

  // Barra de selección (vídeo inverso) que revisa el tren y casillas `[ok]` de cada vagón.
  const scanMat = kit.glow(CYAN, 0.85);
  const scan = new THREE.Group();
  for (const z of [-0.19, 0.19]) kit.block(scan, scanMat, [0.03, 0.5, 0.02], [0, 0.4, z]);
  for (const y of [0.15, 0.65]) kit.block(scan, scanMat, [0.03, 0.02, 0.4], [0, y, 0]);
  scan.visible = false;
  rig.add(scan);
  const okMat = own(new THREE.SpriteMaterial({ color: GREEN, map: kit.canvas(128, 64, (g) => drawBubble(g, '[ok]')), transparent: true, depthWrite: false }));
  const oks = train.cars.map((car) => {
    const s = new THREE.Sprite(okMat);
    s.scale.set(0.2, 0.1, 1);
    s.position.set(HOME_FRONT - car.offset, 0.86, 0);
    s.visible = false;
    rig.add(s);
    return s;
  });

  const labelTex = {
    success: kit.canvas(512, 64, (g) => drawDialog(g, '[ OK ]', 'shipped  exit 0')),
    failure: kit.canvas(512, 64, (g) => drawDialog(g, '[FAIL]', 'core dumped')),
    unconfirmed: kit.canvas(512, 64, (g) => drawDialog(g, '[ ?? ]', 'awaiting ack')),
  };
  const labelMat = own(new THREE.SpriteMaterial({ color: GREEN, map: labelTex.success, transparent: true, depthWrite: false }));
  const label = new THREE.Sprite(labelMat);
  label.visible = false;
  rig.add(label);

  const ramps = { full: puffRamp(kit, SMOKE_FULL), hollow: puffRamp(kit, SMOKE_HOLLOW), steam: puffRamp(kit, STEAM) };
  // El material nace con mapa: cambiar de «sin mapa» a «con mapa» exigiría recompilar el shader.
  const puffs: Puff[] = Array.from({ length: PUFF_COUNT }, () => {
    const mat = own(new THREE.SpriteMaterial({ color: SAGE, map: ramps.full[0], transparent: true, opacity: 0, alphaTest: 0.05, depthWrite: false }));
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    rig.add(sprite);
    return { sprite, mat, ramp: ramps.full, vel: new THREE.Vector3(), age: 0, life: 1, from: 0, to: 0, opacity: 0, rise: 0 };
  });
  let nextPuff = 0;

  const sparkMats = [AMBER, RED, MINT, GREEN].map((color) => kit.basic(color));
  const sparks = Array.from({ length: SPARK_COUNT }, (_, i) => {
    const mesh = kit.block(rig, sparkMats[i % sparkMats.length], [0.035, 0.035, 0.035], [0, 0, 0]);
    mesh.visible = false;
    return { mesh, vel: new THREE.Vector3() };
  });

  let phase: RocketPhase = 'idle';
  let age = 0;
  let front = HOME_FRONT;
  let speed = 0;
  let typed = RAIL_START;
  let erased = -Infinity;
  let stripX = STRIP_REST;
  let chuffAcc = 0;
  let sinceChuff = 0;
  let idleAcc = 0;
  let puffCount = 0;
  let scanMax = -Infinity;
  let trainGone = false;
  let crashed = false;
  let flungCrates = false;
  let crashFrom = HOME_FRONT;
  let debris: Debris[] = [];
  const tmp = new THREE.Vector3();

  /**
   * Suelta una bocanada del grupo.
   *
   * @param at origen en el espacio del conjunto.
   * @param vel velocidad inicial.
   * @param opts rampa de glifos, color, vida, tamaños, opacidad y empuje vertical.
   */
  function puff(at: ThreeNs.Vector3, vel: ThreeNs.Vector3, opts: PuffOpts): void {
    const p = puffs[nextPuff];
    nextPuff = (nextPuff + 1) % PUFF_COUNT;
    p.sprite.position.copy(at);
    p.vel.copy(vel);
    p.mat.color.set(opts.color ?? SAGE);
    p.ramp = opts.ramp;
    p.age = 0;
    p.life = opts.life;
    p.from = opts.from;
    p.to = opts.to;
    p.opacity = opts.opacity ?? 0.9;
    p.rise = opts.rise ?? 0.15;
    p.sprite.visible = true;
  }

  /**
   * Avanza el humo: crece, sube y frena; el glifo pasa de `(@@@@)` a `.` a medida que se disipa.
   *
   * @param dt segundos.
   * @returns si queda alguna bocanada viva.
   */
  function stepPuffs(dt: number): boolean {
    let alive = false;
    for (const p of puffs) {
      if (!p.sprite.visible) continue;
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        p.sprite.visible = false;
        continue;
      }
      alive = true;
      const size = snap(p.from + (p.to - p.from) * (1 - (1 - k) * (1 - k)), 0.02);
      p.sprite.scale.set(size * 2, size, 1);
      p.mat.opacity = p.opacity * (1 - k) ** 1.2;
      p.mat.map = p.ramp[Math.min(p.ramp.length - 1, Math.floor(k * p.ramp.length))];
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 1.4));
      p.vel.y += p.rise * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
    }
    return alive;
  }

  /**
   * Punto de la locomotora pasado al espacio del conjunto.
   *
   * @param local punto en el espacio de la locomotora.
   * @returns vector temporal (se reutiliza).
   */
  function fromLoco(local: ThreeNs.Vector3): ThreeNs.Vector3 {
    train.loco.group.updateMatrix();
    return tmp.copy(local).applyMatrix4(train.loco.group.matrix);
  }

  /**
   * Bocanada de la chimenea (alterna `(@@@@)` y `(    )` como `sl`) y, si es golpe de pistón, vapor de cilindros.
   *
   * @param strong golpe de pistón (más grande y con vapor) o resoplido en reposo.
   * @param color color del humo.
   */
  function chimney(strong: boolean, color = SAGE): void {
    if (isCalm()) return;
    puffCount += 1;
    const at = fromLoco(train.stack).clone();
    const ramp = puffCount % 2 === 0 ? ramps.full : ramps.hollow;
    puff(at, new THREE.Vector3(-0.2 - rnd() * 0.15, strong ? 0.85 + rnd() * 0.3 : 0.4, (rnd() - 0.5) * 0.12), {
      ramp, color, life: strong ? 2.6 : 1.8, from: strong ? 0.09 : 0.06, to: strong ? 0.26 : 0.16, opacity: 0.95, rise: 0.12,
    });
    if (!strong) return;
    for (const c of train.cylinders) {
      const side = Math.sign(c.z);
      puff(fromLoco(c).clone(), new THREE.Vector3(0.05, 0.05, side * (0.5 + rnd() * 0.3)), { ramp: ramps.steam, color: MINT, life: 0.8, from: 0.04, to: 0.1, opacity: 0.8, rise: 0.2 });
    }
  }

  /**
   * Resoplidos de la caldera: un golpe por cada cuarto de vuelta de las ruedas motrices y bocanadas sueltas en
   * reposo.
   *
   * @param ds avance del tren en el fotograma.
   * @param dt segundos.
   * @param idleEvery segundos entre resoplidos en reposo.
   */
  function chuff(ds: number, dt: number, idleEvery: number): void {
    chuffAcc += ds;
    sinceChuff += dt;
    idleAcc += dt;
    const quarter = (Math.PI * DRIVER_R) / 2;
    if (chuffAcc >= quarter && sinceChuff > 0.075) {
      chuffAcc %= quarter;
      sinceChuff = 0;
      idleAcc = 0;
      chimney(true);
    } else if (idleAcc > idleEvery) {
      idleAcc = 0;
      chimney(false);
    }
  }

  /**
   * Coloca cada vagón sobre el trazado según el frente del tren y gira ruedas y bielas a octavos de vuelta.
   *
   * @param s frente del tren (coordenada de vía).
   */
  function placeTrain(s: number): void {
    const head = snap(s, CELL);
    for (const car of train.cars) {
      const c = head - car.offset;
      car.group.position.set(c, RAIL_Y + trackY(c), 0);
      car.group.rotation.set(0, 0, trackPitch(c));
      for (const w of car.wheels) w.obj.rotation.z = snap(-head / w.r, TURN);
    }
    const crank = snap(-head / DRIVER_R, TURN);
    for (const rod of train.rods) rod.mesh.position.set(rod.cx + CRANK * Math.cos(crank + rod.phase), rod.cy + CRANK * Math.sin(crank + rod.phase), rod.mesh.position.z);
  }

  /** Esconde humo, chispas, diálogos, revisión, cursor y pasajeros. */
  function hideFx(): void {
    for (const p of puffs) p.sprite.visible = false;
    for (const s of sparks) s.mesh.visible = false;
    for (const ok of oks) ok.visible = false;
    for (const p of train.passengers) p.group.visible = false;
    label.visible = false;
    scan.visible = false;
    rail.cursor.visible = false;
  }

  /** Devuelve las cajas al vagón, cargadas. */
  function restoreCrates(): void {
    for (const c of train.crates) {
      c.car.add(c.mesh);
      c.mesh.position.copy(c.home);
      c.mesh.rotation.set(0, 0, 0);
      c.mesh.visible = true;
    }
  }

  /** Recompone el tren en el andén, devuelve las cajas al vagón y borra la vía tecleada. */
  function resetTrain(): void {
    for (const car of train.cars) car.group.visible = true;
    restoreCrates();
    for (const [i, seg] of rail.segs.entries()) {
      seg.group.position.copy(segHome[i].p);
      seg.group.rotation.copy(segHome[i].r);
      seg.group.visible = false;
      for (const r of seg.rails) r.material = rail.railMat;
    }
    debris = [];
    front = HOME_FRONT;
    speed = 0;
    typed = RAIL_START;
    erased = -Infinity;
    stripX = STRIP_REST;
    chuffAcc = 0;
    scanMax = -Infinity;
    trainGone = false;
    crashed = false;
    flungCrates = false;
    placeTrain(front);
  }

  /**
   * Suma una pieza a los restos (pasa al espacio del conjunto) con velocidad y giro.
   *
   * @param part pieza.
   * @param vel velocidad inicial.
   * @param spin giro en rad/s.
   * @param half media altura para posarse.
   */
  function fling(part: ThreeNs.Object3D, vel: ThreeNs.Vector3, spin: ThreeNs.Vector3, half: number): void {
    rig.attach(part);
    debris.push({ part, pos: part.position.clone(), vel, rot: new THREE.Vector3(part.rotation.x, part.rotation.y, part.rotation.z), spin, half, rest: false });
  }

  /**
   * Restos con gravedad a saltos de celda y octavo de vuelta; se posan tendidos sobre la losa o el andén y los que
   * caen fuera se pierden bajo la estación.
   *
   * @param dt segundos.
   */
  function stepDebris(dt: number): void {
    for (const d of debris) {
      if (d.rest || !d.part.visible) continue;
      d.vel.y -= GRAVITY * dt;
      d.pos.addScaledVector(d.vel, dt);
      d.rot.addScaledVector(d.spin, dt);
      const floor = floorAt(d.pos.x, d.pos.z);
      if (floor !== null && d.vel.y < 0 && d.pos.y <= floor + d.half && d.pos.y > floor - 0.15) {
        d.pos.y = floor + d.half;
        d.rot.set(0, snap(d.rot.y, TURN), 0);
        d.rest = true;
      }
      d.part.position.set(snap(d.pos.x, CELL), snap(d.pos.y, CELL / 2), snap(d.pos.z, CELL));
      d.part.rotation.set(snap(d.rot.x, TURN), snap(d.rot.y, TURN), snap(d.rot.z, TURN));
      if (d.pos.y < -3) d.part.visible = false;
    }
  }

  /**
   * Vía tecleada: los tramos aparecen al paso del cursor (los dos últimos en verde vivo), desaparecen al borrarse y
   * el cursor de bloque marca dónde se escribe.
   *
   * @param t tiempo de escena.
   * @param typing si el cursor escribe (sólido) o espera (parpadea).
   */
  function stepRail(t: number, typing: boolean): void {
    for (const seg of rail.segs) {
      if (debris.some((d) => d.part === seg.group)) continue;
      const end = seg.s0 + SEG;
      seg.group.visible = end <= typed + 1e-6 && seg.s0 >= erased;
      if (!seg.group.visible) continue;
      const mat = typed - end < SEG * 1.5 ? rail.hotMat : rail.railMat;
      for (const r of seg.rails) r.material = mat;
    }
    const k = Math.min(rail.segs.length - 1, Math.floor((typed - RAIL_START) / SEG + 1e-6));
    const mid = RAIL_START + k * SEG + SEG / 2;
    rail.cursor.visible = !trainGone && typed < RAIL_END - 1e-6 && (typing || blinkOn(t, isCalm(), 2.4));
    rail.cursor.position.set(mid, trackY(mid) + 0.14, 0);
    rail.cursor.rotation.z = trackPitch(mid);
    rail.cursorMat.color.set(phase === 'failure' ? RED : GREEN);
  }

  /**
   * Tablero, semáforo, luces del borde, giro, barra de bloques, cabina, faro, hogar y farol de cola según la fase.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepStation(dt: number, t: number): void {
    const calm = isCalm();
    const idx = Math.max(0, PHASES.indexOf(phase as (typeof PHASES)[number]));
    const tint = PHASE_TINT[idx];
    station.boardMat.color.set(tint);
    station.stripMat.color.set(tint);
    station.lightOn.color.set(tint);
    station.corners.color.set(tint);
    if (station.boardTex) station.boardTex.offset.y = 1 - (idx + 1) / PHASES.length;
    if (!calm && phase === 'deploying') stripX += dt * 0.05;
    else if (!calm && phase === 'success') stripX += dt * 0.32;
    else if (phase !== 'failure') stripX = STRIP_REST;
    if (station.stripTex) station.stripTex.offset.x = snap(stripX, 1 / 128);
    station.spinMat.color.set(tint);
    station.spinMat.map = station.spinTex[calm ? 0 : Math.floor(t * 8) % station.spinTex.length];
    station.hutCursor.color.set(blinkOn(t, calm, 1.6) ? GREEN : DARK);
    stepChase(t, calm);
    stepSignal(t, calm);
    stepGauge(t, calm);
    const rolling = phase === 'deploying' || phase === 'success';
    train.headMat.color.set(rolling || phase === 'checking' ? CYAN : DIM);
    train.beamMat.opacity = rolling && !trainGone ? (phase === 'success' ? 0.32 : 0.22) : 0;
    const flick = calm ? 0.5 : 0.35 + rand(Math.floor(t * 14)) * 0.4;
    train.fireMat.opacity = phase === 'failure' ? 0 : rolling ? flick + 0.2 : phase === 'unconfirmed' ? 0.15 : 0.3;
    train.tailMat.color.set(rolling || phase === 'failure' ? (blinkOn(t, calm, 2) ? RED : 0x40101c) : RED);
    if (train.cabTex) train.cabTex.offset.y = calm ? 0 : Math.floor(t * (rolling ? 10 : 3)) / ROWS;
  }

  /**
   * Luces en cadena del borde: persecución al preparar y revisar, todas al desplegar, destellos en los desenlaces.
   *
   * @param t tiempo de escena.
   * @param calm reposo.
   */
  function stepChase(t: number, calm: boolean): void {
    const n = station.chase.length;
    const head = Math.floor(t * (phase === 'checking' ? 18 : 9)) % n;
    const flash = blinkOn(t, calm, 4);
    for (const [i, m] of station.chase.entries()) {
      let on: boolean;
      if (phase === 'deploying') on = true;
      else if (phase === 'success' || phase === 'failure') on = flash;
      else if (phase === 'unconfirmed') on = i % 2 === (calm ? 0 : Math.floor(t * 1.5) % 2);
      else on = calm || (i - head + n) % n < 4;
      m.material = on ? station.lightOn : station.lightOff;
    }
  }

  /**
   * Semáforo de salida: rojo al cargar, rojo y ámbar al revisar, verde al salir, rojo intermitente en el fallo y
   * ámbar intermitente sin confirmar.
   *
   * @param t tiempo de escena.
   * @param calm reposo.
   */
  function stepSignal(t: number, calm: boolean): void {
    const blink = blinkOn(t, calm, 3);
    const lit: [boolean, boolean, boolean] =
      phase === 'preparing' ? [true, false, false]
        : phase === 'checking' ? [true, blink, false]
          : phase === 'failure' ? [blink, false, false]
            : phase === 'unconfirmed' ? [false, blink, false]
              : [false, false, true];
    const colors = [RED, AMBER, GREEN];
    for (const [i, m] of station.signal.entries()) m.color.set(lit[i] ? colors[i] : DARK);
  }

  /**
   * Barra de bloques del tablero: se llena con las cajas cargadas, la recorre un cursor al revisar, alterna ámbar al
   * salir, queda verde en el éxito y titila en rojo en el fallo.
   *
   * @param t tiempo de escena.
   * @param calm reposo.
   */
  function stepGauge(t: number, calm: boolean): void {
    const m = station.gaugeMats;
    const n = station.gauge.length;
    const loaded = calm ? n : Math.floor((Math.max(0, age - 0.2) / (LOAD_EVERY * train.crates.length)) * n);
    const cursor = Math.floor(t * 12) % n;
    const tick = Math.floor(t * 10);
    for (const [i, cell] of station.gauge.entries()) {
      let mat = m.off;
      if (phase === 'preparing') mat = i < loaded ? m.on : m.off;
      else if (phase === 'checking') mat = i === cursor ? m.cur : m.on;
      else if (phase === 'deploying') mat = (i + tick) % 3 === 0 ? m.on : m.hot;
      else if (phase === 'success') mat = m.on;
      else if (phase === 'failure') mat = rand(i * 7 + tick) > 0.45 ? m.err : m.off;
      else mat = (i + Math.floor(t * 1.5)) % 2 === 0 ? m.hot : m.off;
      cell.material = mat;
    }
  }

  /** Carga del vagón: cada caja cae a saltos de celda desde lo alto y se encaja en su sitio. */
  function stepLoading(): void {
    for (const [i, c] of train.crates.entries()) {
      const k = isCalm() ? 1 : (age - 0.2 - i * LOAD_EVERY) / DROP_TIME;
      c.mesh.visible = k >= 0;
      const fall = (1 - Math.min(1, Math.max(0, k))) ** 2;
      c.mesh.position.set(c.home.x, c.home.y + snap(DROP_H * fall, CELL), c.home.z);
    }
  }

  /**
   * Revisión: la barra de selección recorre el tren de cola a cabeza y vuelta; cada vagón revisado enseña su `[ok]`.
   *
   * @param t tiempo de escena.
   */
  function stepInspection(t: number): void {
    const calm = isCalm();
    scan.visible = !calm;
    const tail = HOME_FRONT - train.length;
    const steps = Math.ceil(train.length / 0.06);
    const k = Math.floor(age * 12) % (steps * 2);
    const x = tail + (k < steps ? k : steps * 2 - k) * 0.06;
    scan.position.x = x;
    scanMax = calm ? Infinity : Math.max(scanMax, x);
    for (const [i, car] of train.cars.entries()) {
      oks[i].visible = scanMax >= HOME_FRONT - car.offset;
      oks[i].position.y = 0.86 + (oks[i].visible && blinkOn(t + i * 0.2, calm, 2) ? 0 : 0.02);
    }
  }

  /**
   * Diálogo flotante sobre el tablero: se «teclea» de izquierda a derecha y parpadea en el fallo.
   *
   * @param t tiempo de escena.
   * @param delay segundos de la fase antes de aparecer.
   */
  function stepLabel(t: number, delay: number): void {
    const key = phase === 'success' || phase === 'failure' || phase === 'unconfirmed' ? phase : null;
    label.visible = key !== null && age > delay;
    if (!key || !label.visible) return;
    const tex = labelTex[key];
    labelMat.map = tex;
    const calm = isCalm();
    const frac = calm ? 1 : Math.min(1, (Math.ceil((age - delay) * 24) / 24) * 2.2);
    if (tex) tex.repeat.x = frac;
    labelMat.color.set(key === 'success' ? GREEN : key === 'failure' ? RED : AMBER);
    const w = 1.34;
    label.scale.set(w * frac, 0.17, 1);
    label.position.set(-0.22 - w / 2 + (w * frac) / 2, DIALOG_Y, -0.36);
    labelMat.opacity = key === 'failure' && !blinkOn(t, calm, 3) ? 0.55 : 1;
  }

  /**
   * Salida: arranca despacio con la vía que empieza a teclearse por delante.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepDeploying(dt: number, t: number): void {
    const calm = isCalm();
    const target = calm ? HOME_FRONT : HOME_FRONT + 0.22 * (1 - Math.exp(-age * 0.7));
    const ds = target - front;
    front = target;
    placeTrain(front);
    if (!calm) train.loco.group.position.y += snap((rand(Math.floor(t * 20)) - 0.5) * 0.01, 0.004);
    typed = RAIL_START + (calm ? 3 : Math.min(3, Math.floor(age * 2))) * SEG;
    chuff(ds, dt, 0.32);
    stepRail(t, false);
  }

  /**
   * Éxito: acelera por la vía que el cursor escribe delante y borra detrás, sube la rampa y sale de cuadro.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   * @param alive si queda humo.
   */
  function stepSuccess(dt: number, t: number, alive: boolean): void {
    if (isCalm()) trainGone = true;
    if (!trainGone) {
      speed += dt * (0.55 + speed * 0.32);
      const ds = speed * dt;
      front += ds;
      typed = Math.min(RAIL_END, Math.max(typed, front + LEAD + speed * 0.3));
      erased = Math.max(erased, front - train.length - 1.4);
      placeTrain(front);
      chuff(ds, dt, 0.3);
      if (front - train.length > RAIL_END - 2.4) trainGone = true;
    } else erased = Math.max(erased, RAIL_START) + dt * 6;
    for (const car of train.cars) car.group.visible = !trainGone;
    stepRail(t, true);
    stepLabel(t, 0.8);
    const after = isCalm() ? AFTER_CALM : AFTER_SUCCESS;
    if (age > after && !alive) root.visible = false;
  }

  /** Inicio del fallo: la vía tecleada fuera del andén se pone roja y se desploma tramo a tramo. */
  function dropRail(): void {
    for (const seg of rail.segs) {
      if (!seg.group.visible) continue;
      for (const r of seg.rails) r.material = rail.errMat;
      const k = (seg.s0 - RAIL_START) / SEG;
      fling(seg.group, new THREE.Vector3(0.1, -0.2 - k * 0.15, (rnd() - 0.5) * 0.4), new THREE.Vector3((rnd() - 0.5) * 2, 0, (rnd() - 0.5) * 3), 0.05);
    }
  }

  /** Choque: chispas en el borde y humo negro con vapor. */
  function impact(): void {
    crashed = true;
    const at = new THREE.Vector3(DECK_HALF, RAIL_Y, 0);
    for (const s of sparks) {
      const a = rnd() * Math.PI * 2;
      s.vel.set(0.4 + Math.cos(a) * (0.6 + rnd()), 1 + rnd() * 1.6, Math.sin(a) * (0.6 + rnd()));
      s.mesh.position.copy(at);
      s.mesh.visible = !isCalm();
    }
    if (isCalm()) return;
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2;
      puff(at, new THREE.Vector3(Math.cos(a) * 0.9, 0.3 + rnd() * 0.5, Math.sin(a) * 0.9), { ramp: i % 2 ? ramps.full : ramps.steam, color: i % 3 === 0 ? AMBER : SOOT, life: 1.6, from: 0.08, to: 0.24, opacity: 1, rise: 0.4 });
    }
  }

  /** Las cajas del vagón salen despedidas; en reposo se resuelve su caída al instante. */
  function spillCrates(): void {
    flungCrates = true;
    rig.updateMatrixWorld(true);
    for (const [i, c] of train.crates.entries()) {
      const side = i % 2 === 0 ? 1 : -1;
      const far = i % 3 === 0 ? 2.2 : 1;
      fling(c.mesh, new THREE.Vector3((rnd() - 0.4) * 0.5 * far, 0.9 + rnd() * 0.8, side * (0.1 + rnd() * 0.3) * far), new THREE.Vector3(rnd() * 8 - 4, rnd() * 6 - 3, rnd() * 8 - 4), 0.055);
    }
    if (!isCalm()) return;
    for (let i = 0; i < 120; i += 1) stepDebris(1 / 30);
  }

  /**
   * Pose de descarrilamiento: la locomotora gira sobre el borde de la losa (morro abajo, cabina arriba) y el resto
   * de vagones se cruzan en zigzag.
   *
   * @param k avance del descarrilamiento (0–1, a saltos).
   * @param wobble vaivén de la locomotora (rad).
   */
  function derailPose(k: number, wobble: number): void {
    placeTrain(CRASH_FRONT);
    const loco = train.loco.group;
    const theta = k * -0.46 + wobble;
    const px = DECK_HALF + 0.02;
    const py = RAIL_Y - 0.01;
    const rx = loco.position.x - px;
    const ry = loco.position.y - py;
    loco.position.set(px + rx * Math.cos(theta) - ry * Math.sin(theta), py + rx * Math.sin(theta) + ry * Math.cos(theta), 0.03 * k);
    loco.rotation.set(0.1 * k, 0, theta);
    for (let i = 1; i < train.cars.length; i += 1) {
      const [dx, dy, dz, rx2, ry2] = DERAIL[i];
      const g = train.cars[i].group;
      g.position.set(g.position.x + dx * k, g.position.y + dy * k, dz * k);
      g.rotation.set(rx2 * k, ry2 * k, 0);
    }
  }

  /**
   * Pasajeros de `sl -a` en el techo del coche: agitan los brazos a saltos y piden «Help!» por turnos.
   *
   * @param t tiempo de escena.
   */
  function stepPassengers(t: number): void {
    const calm = isCalm();
    for (const [i, p] of train.passengers.entries()) {
      p.group.visible = calm || age > LURCH + 0.5 + i * 0.25;
      const wave = calm ? 0.6 : (Math.floor(t * 6 + i) % 2) * 0.9 + 0.3;
      p.arms[0].rotation.z = wave;
      p.arms[1].rotation.z = -wave;
      p.help.visible = calm || Math.floor(t * 2.5 + i * 0.7) % 3 !== 0;
    }
  }

  /**
   * Fallo: arrancada brusca hasta el borde, descarrilamiento, cajas por el aire, humo negro, chispas, pasajeros
   * pidiendo ayuda y diálogo `[FAIL] core dumped`.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   * @param alive si queda humo.
   */
  function stepFailure(dt: number, t: number, alive: boolean): void {
    const calm = isCalm();
    if (!calm && age < LURCH) {
      front = crashFrom + (CRASH_FRONT - crashFrom) * (age / LURCH) ** 2;
      placeTrain(front);
    } else {
      if (!crashed) impact();
      const k = calm ? 1 : snap(Math.min(1, (age - LURCH) / SETTLE), 1 / 6);
      const e = Math.max(0, age - LURCH);
      const wobble = calm ? 0 : snap(0.08 * Math.exp(-e * 0.9) * Math.sin(e * 7), 0.02);
      derailPose(k, wobble);
      if (!flungCrates && (calm || age > LURCH + 0.18)) spillCrates();
      stepPassengers(t);
    }
    for (const s of sparks) {
      if (!s.mesh.visible) continue;
      s.vel.y -= GRAVITY * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.visible = age < LURCH + 1.2;
    }
    idleAcc += dt;
    if (crashed && age < AFTER_FAILURE - 1.5 && idleAcc > 0.22) {
      idleAcc = 0;
      chimney(true, SOOT);
    }
    stepRail(t, false);
    stepLabel(t, LURCH + 0.1);
    if (age > (calm ? AFTER_CALM : AFTER_FAILURE) && !alive) root.visible = false;
  }

  /**
   * Fotograma de las fases previas al desenlace y del «sin confirmar».
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepWaiting(dt: number, t: number): void {
    placeTrain(front);
    if (phase === 'preparing') stepLoading();
    if (phase === 'checking') stepInspection(t);
    else scan.visible = false;
    chuff(0, dt, phase === 'checking' ? 0.42 : 0.7);
    stepRail(t, false);
    if (phase === 'unconfirmed') stepLabel(t, 0);
  }

  /**
   * Arranca el fallo desde donde esté el tren (o desde el andén si venía de reposo o ya había salido).
   *
   * @param prev fase anterior.
   */
  function startFailure(prev: RocketPhase): void {
    if (prev === 'idle' || trainGone || crashed || front > CRASH_FRONT) resetTrain();
    else restoreCrates();
    crashFrom = front;
    crashed = false;
    flungCrates = false;
    rig.updateMatrixWorld(true);
    dropRail();
  }

  return {
    clearance: CLEARANCE,
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        phase = 'idle';
        root.visible = false;
        hideFx();
        resetTrain();
        return;
      }
      root.position.set(opts.x, opts.y, opts.z);
      if (opts.phase === phase) return;
      const prev = phase;
      phase = opts.phase;
      age = 0;
      idleAcc = 0;
      root.visible = true;
      hideFx();
      if (phase === 'failure') startFailure(prev);
      else if (phase === 'success' && prev !== 'idle' && prev !== 'failure') restoreCrates();
      else resetTrain();
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      stepStation(dt, t);
      const alive = stepPuffs(dt);
      stepDebris(dt);
      if (phase === 'deploying') stepDeploying(dt, t);
      else if (phase === 'success') stepSuccess(dt, t, alive);
      else if (phase === 'failure') stepFailure(dt, t, alive);
      else stepWaiting(dt, t);
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
