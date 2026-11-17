/**
 * Ship it propio de la piel Bitácora: en el campamento de exploradores «despachar» es soltar un farol volador de
 * papel que lleva enrollada la nueva entrada de la bitácora; al llegar al cielo se convierte en una estrella que se une
 * a la constelación de rumores. Las piezas viven en `rocket-build.ts`; aquí, la puesta en escena de cada fase:
 * - preparar: el brasero aviva las ascuas y humea, el farol se infla en su horquilla, la pluma escribe la entrada y
 *   la guirnalda de farolillos se enciende en cadena;
 * - verificar: se prende la pastilla de cera, el hilo rojo une las chinchetas del mapa una a una y la brújula oscila
 *   hasta asentarse;
 * - desplegar: el farol brilla entero y sube hasta tensar la amarra mientras el cabrestante da cuerda, la bitácora se
 *   cierra y saltan chispas;
 * - éxito: se suelta la amarra, el farol asciende en espiral dejando un reguero de chispas y, arriba, estalla en una
 *   estrella que traza líneas hacia otras tres (rumores conectados);
 * - fallo: el papel prende, arde y se deshace en ceniza que cae sobre la cofa; el esqueleto de caña chamuscado se
 *   desploma humeante en la horquilla, el rollo cae medio quemado, el hilo del mapa se rompe y la brújula enloquece;
 * - sin confirmar: el farol queda flotando con la amarra tensa y la llama baja, la brújula duda y el último hilo
 *   parpadea.
 * Sin lienzos ni luces dinámicas: funciona sin DOM ni WebGL. Con `prefers-reduced-motion` no hay vaivenes, temblores
 * ni giros, y las partículas se reducen a la mitad.
 */
import type * as ThreeNs from 'three';
import type { RocketFx, RocketPhase } from '../unix/rocket.ts';
import {
  CRADLE_Y, FACE, FESTOON_COLORS, HALO_LAYERS, NEST_R, NEST_Y, NEST_Z, buildBrazier, buildCompass, buildEasel, buildLantern, buildLectern,
  buildNest, buildWindlass, starShape, strandGeometry, type Own,
} from './rocket-build.ts';
import { rand } from './world-logic.ts';

type Three = typeof ThreeNs;

/** Altura que sube el farol con la amarra tensa. */
const TETHER = 0.42;
/** Altura (sobre la horquilla) a la que el farol se vuelve estrella. */
const LIFT_MAX = 4.6;
const AFTER_SUCCESS = 6.2;
const AFTER_FAILURE = 5.4;
/** Altura sobre el ancla que libra el farol flotando (la marca «?» va encima). */
const CLEARANCE = 2.55;
const PUFFS = 26;
const EMBERS = 56;
const ASH = 30;
/** Estrellas de la constelación del éxito, relativas a la primera (la que fue farol). */
const SKY_STARS: readonly (readonly [number, number, number])[] = [[0, 0, 0], [-1.05, 0.45, -0.2], [0.9, 0.75, -0.3], [1.55, 0.05, 0.1]];
/** Líneas de la constelación: pares de estrellas. */
const SKY_LINES: readonly (readonly [number, number])[] = [[0, 1], [0, 2], [2, 3]];
const PAPER_DIM = 0xa8949a;
const PAPER_HOT = 0xffa050;
const CHAR = 0x2a1a14;
const RIB_CHAR = 0x3a2418;
const SCROLL_SINGED = 0x8a6040;
const ERROR = 0xff6a5f;
const SMOKE = 0x2c2434;
const SMOKE_EMBER = 0x5a2a20;
const STEAM = 0xbcb4cc;

/** Nube de humo o vaho. */
interface Puff {
  mesh: ThreeNs.Mesh;
  mat: ThreeNs.MeshBasicMaterial;
  vel: ThreeNs.Vector3;
  age: number;
  life: number;
  from: number;
  to: number;
  opacity: number;
}

/** Chispa con vida propia. */
interface Ember {
  mesh: ThreeNs.Mesh;
  vel: ThreeNs.Vector3;
  age: number;
  life: number;
  drag: number;
}

/** Copo de ceniza: revolotea al caer y se posa en la cofa. */
interface Ash {
  mesh: ThreeNs.Mesh;
  vel: ThreeNs.Vector3;
  spin: ThreeNs.Vector3;
  landed: boolean;
}

/** Si el usuario pidió menos movimiento (sin `window`, en pruebas, no). */
function prefersCalm(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Interpolación suave en [0, 1] de `x` entre `a` y `b`. */
function smooth(a: number, b: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

/**
 * Coloca un cilindro unitario (0..1 en Y) entre `a` y `b`.
 *
 * @param mesh malla con `strandGeometry`.
 * @param a extremo inicial.
 * @param b extremo final.
 * @param up eje Y.
 * @param dir vector auxiliar (se sobrescribe).
 */
function stretch(mesh: ThreeNs.Object3D, a: ThreeNs.Vector3, b: ThreeNs.Vector3, up: ThreeNs.Vector3, dir: ThreeNs.Vector3): void {
  mesh.position.copy(a);
  dir.subVectors(b, a);
  const len = dir.length();
  mesh.scale.set(1, Math.max(1e-4, len), 1);
  if (len > 1e-6) mesh.quaternion.setFromUnitVectors(up, dir.divideScalar(len));
}

/** Pozo de luz en la cofa: disco aditivo que se apaga hacia el borde. */
function poolGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const r = NEST_R - 0.03;
  const g = new THREE.CircleGeometry(r, 36);
  g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const k = Math.pow(1 - Math.min(1, Math.hypot(pos.getX(i), pos.getZ(i)) / r), 1.6);
    col.set([k, k * 0.62, k * 0.25], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/**
 * Monta el farol volador de la Bitácora en el grafo de la escena.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @returns control con la misma interfaz que el cohete genérico.
 */
export function createBitacoraRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own: Own = (o) => {
    bag.push(o);
    return o;
  };
  const calm = prefersCalm();
  const rate = calm ? 2 : 1;
  let seed = 0;
  const rnd = (): number => rand((seed += 1) * 1.618 + 0.37);
  const up = new THREE.Vector3(0, 1, 0);

  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);

  const wood = own(new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xffffff }));
  const bulbOff = own(new THREE.MeshLambertMaterial({ color: 0x5a4a44 }));
  const bulbOn = FESTOON_COLORS.map((color) => own(new THREE.MeshBasicMaterial({ color })));
  const bulbErr = own(new THREE.MeshBasicMaterial({ color: ERROR }));
  const nest = buildNest(THREE, own, wood, bulbOff);
  const brazier = buildBrazier(THREE, own, wood);
  const lantern = buildLantern(THREE, own);
  const windlass = buildWindlass(THREE, own, wood);
  const lectern = buildLectern(THREE, own, wood);
  const easel = buildEasel(THREE, own, wood);
  const compass = buildCompass(THREE, own, wood);
  root.add(nest.group, brazier.group, lantern.group, windlass.group, lectern.group, easel.group, compass.group);

  const poolMat = own(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
  const pool = new THREE.Mesh(own(poolGeometry(THREE)), poolMat);
  pool.position.set(0, NEST_Y + 0.004, NEST_Z);
  root.add(pool);

  // Amarra: dos tramos (del cabrestante a un punto que cuelga y de ahí al aro del farol).
  const ropeGeo = own(strandGeometry(THREE, 0.007));
  const ropeMat = own(new THREE.MeshLambertMaterial({ color: 0xc9a46a }));
  const rope = [new THREE.Mesh(ropeGeo, ropeMat), new THREE.Mesh(ropeGeo, ropeMat)];
  root.add(...rope);

  // Constelación del éxito: estrellas planas que miran a la cámara, líneas de oro y una onda al nacer.
  const sky = new THREE.Group();
  sky.visible = false;
  root.add(sky);
  const starGeo = own(starShape(THREE, 1));
  const starMat = own(new THREE.MeshBasicMaterial({ color: 0xf6eed8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const starGlowMat = own(new THREE.MeshBasicMaterial({ color: 0xfaca4b, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  const glowGeo = own(new THREE.SphereGeometry(1, 14, 10));
  const skyStars = SKY_STARS.map(() => {
    const g = new THREE.Group();
    const face = new THREE.Group();
    face.rotation.y = FACE;
    face.add(new THREE.Mesh(starGeo, starMat));
    const halo = new THREE.Mesh(glowGeo, starGlowMat);
    halo.scale.setScalar(0.45);
    g.add(face, halo);
    g.visible = false;
    sky.add(g);
    return { g, star: face.children[0] };
  });
  const lineGeo = own(strandGeometry(THREE, 0.018));
  const lineMat = own(new THREE.MeshBasicMaterial({ color: 0xfaca4b, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const skyLines = SKY_LINES.map(() => {
    const m = new THREE.Mesh(lineGeo, lineMat);
    m.visible = false;
    sky.add(m);
    return m;
  });
  const waveMat = own(new THREE.MeshBasicMaterial({ color: 0x65d2d2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const wave = new THREE.Mesh(own(new THREE.RingGeometry(0.88, 1, 40)), waveMat);
  wave.rotation.y = FACE;
  sky.add(wave);

  // Partículas: humo y vaho, chispas y ceniza.
  const puffGeo = own(new THREE.SphereGeometry(1, 10, 8));
  const puffs: Puff[] = Array.from({ length: PUFFS }, () => {
    const mat = own(new THREE.MeshBasicMaterial({ color: SMOKE, transparent: true, opacity: 0, depthWrite: false }));
    const mesh = new THREE.Mesh(puffGeo, mat);
    mesh.visible = false;
    root.add(mesh);
    return { mesh, mat, vel: new THREE.Vector3(), age: 0, life: 1, from: 0, to: 0, opacity: 0 };
  });
  let nextPuff = 0;
  const emberGeo = own(new THREE.OctahedronGeometry(0.017, 0));
  const emberMats = [0xff8a24, 0xffd060, 0xfff0b8].map((color) => own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending })));
  const embers: Ember[] = Array.from({ length: EMBERS }, (_, i) => {
    const mesh = new THREE.Mesh(emberGeo, emberMats[i % emberMats.length]);
    mesh.visible = false;
    root.add(mesh);
    return { mesh, vel: new THREE.Vector3(), age: 0, life: 1, drag: 0 };
  });
  let nextEmber = 0;
  const ashGeo = own(new THREE.PlaneGeometry(0.06, 0.042));
  const ashMats = [0x2a2226, 0x4a3a34, 0x8a4a24].map((color) => own(new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })));
  const ashes: Ash[] = Array.from({ length: ASH }, (_, i) => {
    const mesh = new THREE.Mesh(ashGeo, ashMats[i % ashMats.length]);
    mesh.visible = false;
    root.add(mesh);
    return { mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), landed: false };
  });
  let nextAsh = 0;

  let phase: RocketPhase = 'idle';
  let age = 0;
  let emit = 0;
  /** Acumulador aparte para la ceniza del fallo y el reguero del éxito (el humo usa `emit`). */
  let burstEmit = 0;
  let lift = 0;
  let speed = 0;
  let inflate = 0.45;
  let glow = 0;
  let close = 0;
  let needle = 0;
  let skyAge = -1;
  let scrollFree = false;
  let scrollLanded = false;
  let released = false;
  const scrollVel = new THREE.Vector3();
  const looseEnd = new THREE.Vector3();
  const looseVel = new THREE.Vector3();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpM = new THREE.Vector3();
  const tmpD = new THREE.Vector3();
  const paperTint = new THREE.Color();
  const tmpColor = new THREE.Color();
  const cDim = new THREE.Color(PAPER_DIM);
  const cWhite = new THREE.Color(0xffffff);
  const cHot = new THREE.Color(PAPER_HOT);
  const cChar = new THREE.Color(CHAR);
  const scrollHome = { p: lantern.scroll.position.clone(), r: lantern.scroll.rotation.clone() };
  const tongueHome = lantern.tongues.map((m) => m.position.clone());

  /**
   * Suelta una nube.
   *
   * @param at origen (espacio del conjunto).
   * @param vel velocidad inicial.
   * @param o color, vida, tamaños y opacidad.
   */
  function puff(at: ThreeNs.Vector3, vel: ThreeNs.Vector3, o: { color: number; life: number; from: number; to: number; opacity: number }): void {
    const p = puffs[nextPuff];
    nextPuff = (nextPuff + 1) % PUFFS;
    p.mesh.position.copy(at);
    p.vel.copy(vel);
    p.mat.color.setHex(o.color);
    p.mat.opacity = 0;
    p.age = 0;
    p.life = o.life;
    p.from = o.from;
    p.to = o.to;
    p.opacity = o.opacity;
    p.mesh.scale.setScalar(o.from);
    p.mesh.visible = true;
  }

  /**
   * Suelta una chispa.
   *
   * @param at origen.
   * @param vel velocidad inicial.
   * @param life segundos de vida.
   * @param drag frenado del aire (las que frenan flotan; sin frenado caen).
   */
  function spark(at: ThreeNs.Vector3, vel: ThreeNs.Vector3, life: number, drag: number): void {
    const e = embers[nextEmber];
    nextEmber = (nextEmber + 1) % EMBERS;
    e.mesh.position.copy(at);
    e.vel.copy(vel);
    e.age = 0;
    e.life = life;
    e.drag = drag;
    e.mesh.visible = true;
  }

  /**
   * Desprende un copo de ceniza del papel que arde.
   *
   * @param at punto del papel.
   */
  function flake(at: ThreeNs.Vector3): void {
    const a = ashes[nextAsh];
    nextAsh = (nextAsh + 1) % ASH;
    a.mesh.position.copy(at);
    const out = Math.atan2(at.z - NEST_Z, at.x) + (rnd() - 0.5) * 0.8;
    const away = 0.06 + rnd() * 0.26;
    a.vel.set(Math.cos(out) * away, 0.3 + rnd() * 0.45, Math.sin(out) * away);
    a.spin.set(rnd() * 6 - 3, rnd() * 6 - 3, rnd() * 6 - 3);
    a.mesh.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    a.mesh.scale.setScalar(0.6 + rnd() * 0.8);
    a.landed = false;
    a.mesh.visible = true;
  }

  /**
   * Avanza humo y vaho: crecen, suben y se desvanecen.
   *
   * @param dt segundos.
   * @returns si queda alguna nube.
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
      p.mat.opacity = p.opacity * Math.min(1, k * 6) * (1 - k);
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 0.8));
      p.vel.y += 0.12 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
    }
    return alive;
  }

  /**
   * Avanza las chispas: suben o caen, frenan, parpadean y se encogen.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   * @returns si queda alguna chispa.
   */
  function stepEmbers(dt: number, t: number): boolean {
    let alive = false;
    for (const [i, e] of embers.entries()) {
      if (!e.mesh.visible) continue;
      e.age += dt;
      const k = e.age / e.life;
      if (k >= 1) {
        e.mesh.visible = false;
        continue;
      }
      alive = true;
      e.vel.multiplyScalar(Math.max(0, 1 - dt * e.drag));
      e.vel.y -= (e.drag > 0 ? 0.6 : 4.5) * dt;
      e.mesh.position.addScaledVector(e.vel, dt);
      const flick = calm ? 1 : 0.7 + 0.3 * Math.sin(t * 30 + i * 2.1);
      e.mesh.scale.setScalar((1 - k) * 1.3 * flick + 0.1);
    }
    return alive;
  }

  /**
   * Avanza la ceniza: revolotea al caer y se posa plana en la cofa (o se pierde por el borde).
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepAsh(dt: number, t: number): void {
    for (const [i, a] of ashes.entries()) {
      if (!a.mesh.visible || a.landed) continue;
      a.vel.multiplyScalar(Math.max(0, 1 - dt * 1.4));
      a.vel.y -= 0.9 * dt;
      a.mesh.position.addScaledVector(a.vel, dt);
      if (!calm) a.mesh.position.x += Math.sin(t * 3 + i) * 0.12 * dt;
      a.mesh.rotation.x += a.spin.x * dt;
      a.mesh.rotation.y += a.spin.y * dt;
      a.mesh.rotation.z += a.spin.z * dt;
      const onDeck = Math.hypot(a.mesh.position.x, a.mesh.position.z - NEST_Z) < NEST_R - 0.04;
      if (onDeck && a.vel.y < 0 && a.mesh.position.y < NEST_Y + 0.008) {
        a.landed = true;
        a.mesh.position.y = NEST_Y + 0.006 + (i % 4) * 0.001;
        a.mesh.rotation.set(-Math.PI / 2, 0, rnd() * 3);
      } else if (a.mesh.position.y < -3) a.mesh.visible = false;
    }
  }

  /**
   * Guirnalda: cadena al preparar (rápida al verificar), todo encendido al desplegar, ola dorada en éxito, rojo de
   * alarma en fallo y ámbar alterno sin confirmar.
   *
   * @param t tiempo de escena.
   */
  function stepFestoon(t: number): void {
    const n = nest.festoon.length;
    const head = Math.floor(t * (phase === 'checking' ? 14 : 6)) % n;
    for (const [i, m] of nest.festoon.entries()) {
      const tone = bulbOn[i % bulbOn.length];
      let mat: ThreeNs.Material = bulbOff;
      if (phase === 'deploying') mat = calm || Math.sin(t * 9 + i * 1.7) > -0.6 ? tone : bulbOff;
      else if (phase === 'success') mat = calm || Math.sin(t * 6 - i * 0.9) > -0.2 ? bulbOn[0] : tone;
      else if (phase === 'failure') mat = (i + Math.floor(t * 4)) % 2 === 0 ? bulbErr : bulbOff;
      else if (phase === 'unconfirmed') mat = i % 2 === Math.floor(t * 1.4) % 2 ? bulbOn[0] : bulbOff;
      else if (calm || (i - head + n) % n < 4) mat = tone;
      m.material = mat;
    }
  }

  /**
   * Ascuas, pozo de luz y llama de la pastilla de cera según el brillo del farol.
   *
   * @param t tiempo de escena.
   */
  function stepFire(t: number): void {
    const flick = calm ? 0.9 : 0.75 + 0.25 * Math.sin(t * 13) * Math.sin(t * 7.3 + 1);
    const coal = (phase === 'failure' ? 0.45 : phase === 'success' ? 0.6 : phase === 'unconfirmed' ? 0.55 : 0.85) * flick;
    brazier.coalMat.color.setRGB(coal + 0.15, coal * (phase === 'failure' ? 0.35 : 0.75), coal * 0.4);
    const near = Math.max(0, 1 - lift / 1.5) * (lantern.group.visible ? 1 : 0);
    poolMat.opacity = 0.12 + 0.12 * coal + 0.42 * glow * near;
    const lit = phase !== 'preparing' && !(phase === 'failure' && age > 1.4);
    lantern.flame.visible = lit && lantern.group.visible;
    if (!lantern.flame.visible) return;
    const big = phase === 'deploying' || phase === 'success' ? 1.25 : phase === 'unconfirmed' ? 0.7 : phase === 'failure' ? 1.6 : 0.85;
    const f = calm ? 1 : 0.85 + 0.2 * Math.sin(t * 27) + 0.1 * Math.sin(t * 41 + 2);
    lantern.flame.scale.set(1 + 0.08 * Math.sin(t * 19), big * f, 1 + 0.08 * Math.cos(t * 23));
  }

  /**
   * Papel, emblema, halo y varillas según inflado, brillo y quemado.
   *
   * @param t tiempo de escena.
   */
  function paintLantern(t: number): void {
    const s = 0.78 + 0.22 * inflate;
    lantern.envelope.scale.set(s, inflate, s);
    lantern.skeleton.scale.set(s, phase === 'failure' ? lantern.skeleton.scale.y : inflate, s);
    const burn = phase === 'failure' ? Math.min(1, age / 1.1) : 0;
    paperTint.copy(cDim).lerp(cWhite, glow);
    if (burn > 0) paperTint.lerp(cHot, Math.min(1, burn * 2.5)).lerp(cChar, smooth(0.3, 1, burn));
    lantern.paperMat.color.copy(paperTint);
    lantern.emblemMat.color.copy(paperTint);
    const fade = 1 - smooth(0.45, 1, burn);
    lantern.paperMat.opacity = fade;
    lantern.emblemMat.opacity = fade;
    lantern.envelope.visible = fade > 0.02;
    if (phase === 'failure') {
      paintHalo(0xff5a2a, Math.max(0, 0.26 * Math.min(1, age / 0.15) * (1 - age / 1.1)), 0.3 + Math.min(1, age) * 0.1);
      return;
    }
    const pulse = calm ? 1 : 0.85 + 0.15 * Math.sin(t * 5.3);
    paintHalo(0xffa040, (0.04 + 0.22 * glow) * pulse, (0.3 + 0.06 * glow) * (0.78 + 0.22 * inflate));
  }

  /**
   * Pinta el halo y sus capas exteriores, que se desvanecen hacia fuera.
   *
   * @param color color del resplandor.
   * @param opacity opacidad del núcleo.
   * @param scale radio del núcleo.
   */
  function paintHalo(color: number, opacity: number, scale: number): void {
    lantern.haloMat.color.setHex(color);
    lantern.haloMat.opacity = opacity;
    lantern.halo.scale.setScalar(scale);
    for (const [i, mat] of lantern.haloLayers.entries()) {
      mat.color.setHex(color);
      mat.opacity = opacity * HALO_LAYERS[i][1];
    }
  }

  /**
   * Amarra del cabrestante al aro: cuelga floja, se tensa al subir y, suelta, cae con su extremo libre.
   *
   * @param dt segundos.
   */
  function stepRope(dt: number): void {
    tmpA.copy(windlass.ropeOut);
    if (released) {
      if (looseEnd.y > NEST_Y + 0.02) {
        looseVel.y -= 6 * dt;
        looseEnd.addScaledVector(looseVel, dt);
        looseEnd.y = Math.max(NEST_Y + 0.02, looseEnd.y);
      }
      tmpB.copy(looseEnd);
    } else {
      lantern.group.updateMatrix();
      tmpB.set(0.12, 0, -0.12).applyMatrix4(lantern.group.matrix);
    }
    const taut = released ? 0 : phase === 'deploying' || phase === 'unconfirmed' ? 1 : phase === 'checking' ? 0.4 : 0;
    tmpM.copy(tmpA).add(tmpB).multiplyScalar(0.5);
    tmpM.y = Math.max(NEST_Y + 0.02, tmpM.y - (0.16 * (1 - taut) + 0.008));
    stretch(rope[0], tmpA, tmpM, up, tmpD);
    stretch(rope[1], tmpM, tmpB, up, tmpD);
  }

  /**
   * Bitácora: la pluma escribe renglón a renglón; al desplegar el libro se cierra; en fallo las hojas aletean.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepBook(dt: number, t: number): void {
    const target = phase === 'deploying' || phase === 'success' ? 1 : 0;
    close += (target - close) * (1 - Math.exp(-dt * 3.2));
    const flap = phase === 'failure' && !calm ? Math.abs(Math.sin(t * 7)) * 0.5 * Math.min(1, age) : 0;
    lectern.leaf.rotation.z = close * Math.PI + flap;
    lectern.leaf.position.y = 0.043 * smooth(0.5, 1, close);
    const lines = lectern.lines;
    const writing = phase === 'preparing' && !calm;
    let shown = lines.length;
    if (writing) shown = Math.floor(age / 0.34) % (lines.length + 3);
    else if (phase === 'unconfirmed') shown = lines.length - 1;
    const k = writing ? (age / 0.34) % 1 : 1;
    for (const [i, m] of lines.entries()) {
      const full = i === lines.length - 1 ? 0.55 : 0.75 + ((i * 37) % 25) / 100;
      const partial = i === shown && (writing || phase === 'unconfirmed');
      m.scale.x = partial ? full * (phase === 'unconfirmed' ? 0.5 : k) : full;
      m.visible = i <= shown && m.scale.x > 0.01;
    }
    const q = lectern.quill;
    q.visible = close < 0.3 || phase === 'failure';
    if ((writing || phase === 'unconfirmed') && shown < lines.length) {
      const line = lines[shown];
      const hover = writing ? Math.abs(Math.sin(t * 18)) * 0.008 : 0.02 + (calm ? 0 : Math.sin(t * 2) * 0.005);
      q.position.set(line.position.x + line.scale.x * 0.088, 0.03 + hover, line.position.z);
      q.rotation.z = writing ? Math.sin(t * 9) * 0.12 : 0;
      return;
    }
    q.position.copy(lectern.quillRest);
    q.rotation.z = 0;
  }

  /**
   * Mapa de rumores: el hilo rojo une las chinchetas; en fallo se rompe y cuelga.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepMap(dt: number, t: number): void {
    const n = easel.threads.length;
    const run = phase === 'checking' && !calm ? (age * 2.6) % (n + 2) : n;
    const reached = new Set<number>();
    for (const [i, th] of easel.threads.entries()) {
      if (phase === 'failure') {
        th.mesh.rotation.z += (-Math.PI / 2 - (i % 2) * 0.3 - th.mesh.rotation.z) * (1 - Math.exp(-dt * 5));
        th.mesh.scale.x = th.len * (1 - 0.55 * Math.min(1, age / 0.6));
        th.mesh.visible = true;
        continue;
      }
      let k = phase === 'preparing' ? 0 : Math.min(1, Math.max(0, run - i));
      if (phase === 'unconfirmed' && i === n - 1) k = Math.floor(t * 2) % 2 === 0 ? 1 : 0.35;
      th.mesh.rotation.z = th.angle;
      th.mesh.scale.x = Math.max(1e-4, th.len * k);
      th.mesh.visible = k > 0.01;
      if (k > 0.01) reached.add(th.from);
      if (k > 0.98) reached.add(th.to);
    }
    easel.threadMat.color.setHex(phase === 'failure' ? 0x6a2a24 : 0xd4352a);
    for (const [p, pin] of easel.pins.entries()) pin.material = reached.has(p) ? easel.pinOn : easel.pinOff;
  }

  /**
   * Aguja de la brújula (oscila al verificar, duda sin confirmar, enloquece en fallo) y cabrestante.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepTools(dt: number, t: number): void {
    if (calm) needle = phase === 'failure' ? Math.PI * 0.75 : 0;
    else if (phase === 'checking') {
      const c = age % 2.4;
      needle = 2.2 * Math.exp(-c * 2.2) * Math.cos(c * 9);
    } else if (phase === 'failure') needle += dt * (10 + 6 * Math.sin(t * 3));
    else if (phase === 'unconfirmed') needle = Math.sin(t * 1.3) * 0.9;
    else needle = Math.sin(t * 1.7) * 0.05;
    compass.needle.rotation.y = needle;
    let turn = 0;
    if (phase === 'deploying' && lift < TETHER * 0.98) turn = 6;
    else if (phase === 'success') turn = Math.max(0, 14 - age * 6);
    if (calm) return;
    windlass.drum.rotation.x -= turn * dt;
    windlass.crank.rotation.x -= turn * dt;
  }

  /**
   * Humo del brasero y vaho de la campana; en fallo, humo negro y pavesas desde los restos.
   *
   * @param dt segundos.
   */
  function stepSmoke(dt: number): void {
    emit += dt;
    const every = (phase === 'preparing' ? 0.2 : phase === 'deploying' ? 0.09 : phase === 'failure' ? 0.08 : 0.18) * rate;
    if (emit < every) return;
    emit = 0;
    const p = lantern.group.position;
    if (phase === 'failure') {
      if (age > AFTER_FAILURE - 1.2) return;
      tmpA.set(p.x + (rnd() - 0.5) * 0.2, p.y + 0.15 + rnd() * 0.2, p.z + (rnd() - 0.5) * 0.2);
      puff(tmpA, tmpB.set((rnd() - 0.5) * 0.2, 0.5 + rnd() * 0.3, (rnd() - 0.5) * 0.2), { color: rnd() < 0.3 ? SMOKE_EMBER : SMOKE, life: 2.4, from: 0.05, to: 0.24, opacity: 0.55 });
      if (age > 1 && rnd() < 0.6) spark(tmpA.set(p.x + (rnd() - 0.5) * 0.25, p.y + 0.1, p.z + (rnd() - 0.5) * 0.25), tmpB.set((rnd() - 0.5) * 0.2, 0.5 + rnd() * 0.4, (rnd() - 0.5) * 0.2), 1.2, 1.4);
      return;
    }
    tmpA.set((rnd() - 0.5) * 0.1, NEST_Y + 0.3, NEST_Z + 0.1 + (rnd() - 0.5) * 0.06);
    const preparing = phase === 'preparing';
    puff(tmpA, tmpB.set((rnd() - 0.5) * 0.12, 0.18 + rnd() * 0.12, 0.18 + rnd() * 0.1), { color: preparing ? SMOKE : STEAM, life: 2.2, from: 0.035, to: 0.16, opacity: preparing ? 0.55 : 0.3 });
    if (phase === 'deploying' || phase === 'checking') {
      spark(tmpA.set((rnd() - 0.5) * 0.12, NEST_Y + 0.22, NEST_Z + (rnd() - 0.5) * 0.12), tmpB.set((rnd() - 0.5) * 0.5, 0.6 + rnd() * 0.6, (rnd() - 0.5) * 0.5), 1 + rnd() * 0.6, 1.2);
    }
  }

  /**
   * Preparar, verificar, desplegar y sin confirmar: el farol en su horquilla o sujeto por la amarra.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepTethered(dt: number, t: number): void {
    const k = 1 - Math.exp(-dt * 2.4);
    let goal = 0;
    let glowGoal = 0.12;
    let inflateGoal = 0.45 + 0.47 * smooth(0, 1.8, age);
    if (phase === 'checking') {
      goal = calm ? 0 : 0.012 * (0.5 + 0.5 * Math.sin(t * 6));
      glowGoal = 0.5;
      inflateGoal = 1;
    } else if (phase === 'deploying') {
      goal = TETHER;
      glowGoal = 1;
      inflateGoal = 1;
    } else if (phase === 'unconfirmed') {
      goal = TETHER * 0.82 + (calm ? 0 : Math.sin(t * 1.1) * 0.035);
      glowGoal = 0.42 + (calm ? 0 : 0.12 * Math.sin(t * 9) * Math.sin(t * 3.1));
      inflateGoal = 1;
    }
    lift += (goal - lift) * k;
    glow += (glowGoal - glow) * k;
    inflate += (inflateGoal - inflate) * k;
    const sway = calm ? 0 : Math.min(1, lift / TETHER);
    const sag = phase === 'preparing' && !calm ? Math.sin(t * 2.3) * 0.02 : 0;
    lantern.group.position.set(Math.sin(t * 1.3) * 0.03 * sway, CRADLE_Y + lift, NEST_Z + Math.cos(t * 1.1) * 0.025 * sway);
    lantern.group.rotation.set(Math.sin(t * 1.5) * 0.04 * sway, 0, Math.sin(t * 1.7) * 0.05 * sway + sag);
    lantern.scroll.rotation.x = calm ? 0 : Math.sin(t * 2.1) * 0.12 * sway;
  }

  /**
   * Éxito: el farol asciende en espiral con su reguero de chispas y, arriba, se vuelve estrella.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepAscent(dt: number, t: number): void {
    glow += (1 - glow) * (1 - Math.exp(-dt * 3));
    inflate = 1;
    if (lantern.group.visible) {
      speed += dt * (0.45 + speed * 0.55);
      lift = Math.min(LIFT_MAX, lift + speed * dt);
      const wide = calm ? 0 : Math.min(1, lift / 1.5);
      lantern.group.position.set(Math.sin(lift * 0.9) * 0.28 * wide, CRADLE_Y + lift, NEST_Z + (Math.cos(lift * 0.9) - 1) * 0.18 * wide);
      lantern.group.rotation.set(calm ? 0 : Math.sin(age * 1.7) * 0.05, lift * 0.4, calm ? 0 : Math.sin(age * 2) * 0.07);
      lantern.scroll.rotation.x = calm ? 0 : Math.sin(age * 3) * 0.22;
      burstEmit += dt;
      if (burstEmit > 0.045 * rate) {
        burstEmit = 0;
        const p = lantern.group.position;
        spark(tmpA.set(p.x + (rnd() - 0.5) * 0.1, p.y + 0.02, p.z + (rnd() - 0.5) * 0.1), tmpB.set((rnd() - 0.5) * 0.12, -0.35 - rnd() * 0.2, (rnd() - 0.5) * 0.12), 1.3 + rnd() * 0.6, 0.8);
      }
      if (lift >= LIFT_MAX) becomeStar();
    }
    if (skyAge >= 0) stepSky(dt, t);
  }

  /** El farol, ya arriba, se apaga y en su lugar nace la estrella con un anillo de chispas. */
  function becomeStar(): void {
    const p = lantern.group.position;
    lantern.group.visible = false;
    sky.position.set(p.x, p.y + 0.36, p.z);
    skyAge = 0;
    sky.visible = true;
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      spark(sky.position, tmpB.set(Math.cos(a) * 1.1, Math.sin(a) * 1.1, 0).applyAxisAngle(up, FACE), 0.9, 2.2);
    }
  }

  /**
   * Constelación: la estrella nace con una onda, traza sus líneas y las otras estrellas se encienden al recibirlas.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepSky(dt: number, t: number): void {
    skyAge += dt;
    const fade = 1 - smooth(AFTER_SUCCESS - 1.6, AFTER_SUCCESS - 0.3, age);
    for (const [i, s] of skyStars.entries()) {
      const line = SKY_LINES.findIndex(([, b]) => b === i);
      const born = i === 0 ? 0 : 0.85 + line * 0.4;
      const k = skyAge - born;
      s.g.visible = k > 0 && fade > 0.01;
      s.g.position.set(...SKY_STARS[i]);
      const pop = k < 0.25 ? (k / 0.25) * 1.3 : 1 + 0.3 * Math.max(0, 1 - (k - 0.25) * 4);
      const tw = calm ? 1 : 0.85 + 0.15 * Math.sin(t * 6 + i * 2);
      s.g.scale.setScalar(Math.max(1e-3, (i === 0 ? 0.26 : 0.13) * pop * tw));
      s.star.rotation.z = calm ? 0 : t * 0.4 * (i % 2 === 0 ? 1 : -1);
    }
    for (const [i, [a, b]] of SKY_LINES.entries()) {
      const k = smooth(0.45 + i * 0.4, 0.85 + i * 0.4, skyAge);
      const m = skyLines[i];
      m.visible = k > 0.01 && fade > 0.01;
      tmpA.set(...SKY_STARS[a]);
      tmpB.set(...SKY_STARS[b]);
      tmpM.copy(tmpA).lerp(tmpB, k);
      stretch(m, tmpA, tmpM, up, tmpD);
    }
    starMat.opacity = fade;
    starGlowMat.opacity = 0.35 * fade;
    lineMat.opacity = 0.85 * fade;
    const w = Math.min(1, skyAge / 0.9);
    wave.visible = w < 1;
    wave.scale.setScalar(0.1 + w * 1.3);
    waveMat.opacity = 0.8 * (1 - w);
  }

  /**
   * Fallo: el papel arde y se deshace en ceniza; el esqueleto chamuscado se desploma y el rollo cae a la cofa.
   *
   * @param dt segundos.
   * @param t tiempo de escena.
   */
  function stepBurn(dt: number, t: number): void {
    glow += (1 - glow) * (1 - Math.exp(-dt * 6));
    const burn = Math.min(1, age / 1.1);
    const life = 1 - smooth(1.0, 1.7, age);
    for (const [i, m] of lantern.tongues.entries()) {
      m.visible = life > 0.02 && burn > (i % 8) * 0.06;
      const f = calm ? 1 : 0.65 + 0.5 * Math.abs(Math.sin(t * (11 + i * 1.7) + i));
      m.scale.set(0.8 + burn * 0.5, (0.45 + burn) * f * life, 0.8 + burn * 0.5);
      m.position.copy(tongueHome[i]);
      m.position.y += burn * 0.1;
    }
    if (age > 0.15 && age < 1.35) shedAsh(dt);
    if (lift > 0) {
      speed += 3.5 * dt;
      lift = Math.max(0, lift - speed * dt);
    }
    const slump = smooth(0.7, 1.6, age);
    lantern.group.position.set(slump * 0.06, CRADLE_Y + lift - slump * 0.05, NEST_Z);
    lantern.group.rotation.set(slump * 0.25, 0, slump * 0.62);
    lantern.skeleton.scale.y = 1 - 0.42 * slump;
    lantern.ribMat.color.copy(cWhite).lerp(tmpColor.setHex(RIB_CHAR), smooth(0.2, 1.3, age));
    stepScroll(dt);
  }

  /**
   * Desprende copos de ceniza alrededor del papel en llamas.
   *
   * @param dt segundos.
   */
  function shedAsh(dt: number): void {
    const p = lantern.group.position;
    const every = 0.05 * rate;
    burstEmit += dt;
    while (burstEmit > every) {
      burstEmit -= every;
      const a = rnd() * Math.PI * 2;
      flake(tmpA.set(p.x + Math.cos(a) * 0.24, p.y + 0.1 + rnd() * 0.5, p.z + Math.sin(a) * 0.24));
    }
  }

  /**
   * El rollo se suelta del farol en llamas, cae girando y queda tendido, chamuscado, sobre la cofa.
   *
   * @param dt segundos.
   */
  function stepScroll(dt: number): void {
    lantern.scrollMat.color.copy(cWhite).lerp(tmpColor.setHex(SCROLL_SINGED), smooth(0.1, 0.9, age));
    if (!scrollFree && age > 0.45) {
      scrollFree = true;
      root.attach(lantern.scroll);
      scrollVel.set(0.2, 0.45, 0.6);
    }
    if (!scrollFree || scrollLanded) return;
    const s = lantern.scroll;
    scrollVel.y -= 4.5 * dt;
    s.position.addScaledVector(scrollVel, dt);
    s.rotation.x += (-Math.PI / 2 - s.rotation.x) * (1 - Math.exp(-dt * 4));
    if (scrollVel.y < 0 && s.position.y <= NEST_Y + 0.03) {
      s.position.y = NEST_Y + 0.03;
      s.rotation.set(-Math.PI / 2, FACE + 0.4, 0);
      scrollLanded = true;
    }
  }

  /** Arranca el fallo: llamarada y chispas desde el papel. */
  function ignite(): void {
    speed = 0;
    emit = 0;
    burstEmit = 0;
    const p = lantern.group.position;
    for (let i = 0; i < 26; i += 1) {
      const a = rnd() * Math.PI * 2;
      spark(tmpA.set(p.x, p.y + 0.3, p.z), tmpB.set(Math.cos(a) * (0.6 + rnd()), 0.6 + rnd() * 1.4, Math.sin(a) * (0.6 + rnd())), 0.9 + rnd() * 0.8, 1.6);
    }
    for (let i = 0; i < 6; i += 1) {
      tmpA.set(p.x + (rnd() - 0.5) * 0.3, p.y + 0.3 + rnd() * 0.3, p.z + (rnd() - 0.5) * 0.3);
      puff(tmpA, tmpB.set((rnd() - 0.5) * 0.4, 0.6, (rnd() - 0.5) * 0.4), { color: SMOKE_EMBER, life: 1.8, from: 0.1, to: 0.36, opacity: 0.7 });
    }
  }

  /** Suelta la amarra: el extremo libre cae; vaho y chispas de oro desde el aro. */
  function release(): void {
    released = true;
    speed = 0.25;
    emit = 0;
    burstEmit = 0;
    lantern.group.updateMatrix();
    looseEnd.set(0.12, 0, -0.12).applyMatrix4(lantern.group.matrix);
    looseVel.set(0.15, 0.2, 0.1);
    const p = lantern.group.position;
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * Math.PI * 2;
      spark(tmpA.set(p.x + Math.cos(a) * 0.17, p.y, p.z + Math.sin(a) * 0.17), tmpB.set(Math.cos(a) * 0.7, 0.1 + rnd() * 0.4, Math.sin(a) * 0.7), 0.9 + rnd() * 0.4, 1.5);
    }
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2;
      puff(tmpA.set(Math.cos(a) * 0.2, NEST_Y + 0.3, NEST_Z + Math.sin(a) * 0.2), tmpB.set(Math.cos(a) * 0.5, 0.15, Math.sin(a) * 0.5), { color: STEAM, life: 1.4, from: 0.04, to: 0.16, opacity: 0.25 });
    }
  }

  /** Devuelve cada pieza a su sitio y apaga los efectos. */
  function reset(): void {
    if (lantern.scroll.parent !== lantern.group) lantern.group.add(lantern.scroll);
    lantern.scroll.position.copy(scrollHome.p);
    lantern.scroll.rotation.copy(scrollHome.r);
    lantern.scrollMat.color.copy(cWhite);
    lantern.ribMat.color.copy(cWhite);
    lantern.group.visible = true;
    lantern.group.position.set(0, CRADLE_Y, NEST_Z);
    lantern.group.rotation.set(0, 0, 0);
    lantern.skeleton.scale.set(1, 1, 1);
    for (const m of lantern.tongues) m.visible = false;
    for (const p of puffs) p.mesh.visible = false;
    for (const e of embers) e.mesh.visible = false;
    for (const a of ashes) a.mesh.visible = false;
    sky.visible = false;
    for (const s of skyStars) s.g.visible = false;
    for (const m of skyLines) m.visible = false;
    skyAge = -1;
    scrollFree = false;
    scrollLanded = false;
    released = false;
    lift = 0;
    speed = 0;
    inflate = 0.45;
    glow = 0;
    close = 0;
    emit = 0;
    burstEmit = 0;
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
      root.visible = true;
      if (prev === 'idle' || prev === 'failure' || prev === 'success') reset();
      if (phase === 'failure') ignite();
      else if (phase === 'success') release();
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      const puffsAlive = stepPuffs(dt);
      const embersAlive = stepEmbers(dt, t);
      stepAsh(dt, t);
      if (phase === 'success') stepAscent(dt, t);
      else if (phase === 'failure') stepBurn(dt, t);
      else stepTethered(dt, t);
      if (phase !== 'success' || age < 1.5) stepSmoke(dt);
      paintLantern(t);
      stepFire(t);
      stepRope(dt);
      stepBook(dt, t);
      stepMap(dt, t);
      stepTools(dt, t);
      stepFestoon(t);
      const alive = puffsAlive || embersAlive;
      const end = phase === 'success' ? AFTER_SUCCESS : phase === 'failure' ? AFTER_FAILURE : Infinity;
      if (age > end && (!alive || age > end + 2)) root.visible = false;
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
