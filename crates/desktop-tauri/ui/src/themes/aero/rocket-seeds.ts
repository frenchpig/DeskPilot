/**
 * Vilano del diente de león Aero: 110 semillas con su gota aguamarina (el paquete del release), pico blanco y paraguas
 * de filamentos. Prendidas en la cabezuela, el viento las suelta y vuelan a la deriva en espiral hacia el cielo; sin
 * confirmar quedan flotando en corro; en el fallo se empapan, se cierran y caen sobre la colina, la cubierta y el agua.
 * Tres mallas instanciadas, sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import { AQUA, AQUA_LIGHT, DECK_Y, PAD_R, POND_Y, WATER, WHITE, glossy, seeded, type Own, type Three } from './rocket-kit.ts';

export const SEED_COUNT = 110;
/** Altura del paraguas sobre la base de la semilla. */
const PAPPUS_AT = 0.285;
const RAYS = 14;
const GRAVITY = 2.4;
/** Límites a partir de los cuales una semilla ya salió de cuadro. */
const GONE_Y = 7.5;
const GONE_X = 7;

type Mode = 'head' | 'fly' | 'hover' | 'fall' | 'rest' | 'gone';

interface Seed {
  /** Dirección en la cabezuela (espacio de la cabezuela). */
  dir: ThreeNs.Vector3;
  qDir: ThreeNs.Quaternion;
  mode: Mode;
  pos: ThreeNs.Vector3;
  vel: ThreeNs.Vector3;
  quat: ThreeNs.Quaternion;
  /** Orden de suelta en [0, 1] (primero las de sotavento y arriba). */
  order: number;
  phase: number;
  /** Espera antes de caer (fallo escalonado). */
  wait: number;
  wet: number;
  floats: boolean;
}

/** Contexto del fotograma que manda el controlador. */
export interface SeedCtx {
  /** Matriz de la cabezuela respecto a la raíz. */
  headRel: ThreeNs.Matrix4;
  /** Tamaño de las semillas aún prendidas (paso de flor a vilano). */
  grown: number;
  /** Fuerza del viento. */
  wind: number;
  /** Centro de la cabezuela en la raíz (para el corro de espera). */
  headAt: ThreeNs.Vector3;
  /** Brillo de escaneo: altura de la franja en la cabezuela (−1 a 1) o `null`. */
  scan: number | null;
  /** Empapado por la lluvia en [0, 1]. */
  soak: number;
}

export interface Seeds {
  meshes: ThreeNs.InstancedMesh[];
  /** Vuelve a prender todas las semillas. */
  reset(): void;
  /** Suelta al viento las semillas con orden ≤ `fraction`. @returns cuántas soltó. */
  release(fraction: number): number;
  /** Las que vuelan se quedan flotando en corro. */
  hold(): void;
  /** Las que flotan siguen viaje. */
  resume(): void;
  /** Todas se empapan y caen, escalonadas en `spread` segundos. */
  drop(spread: number): void;
  /** Lleva cada semilla a su pose final al instante (movimiento reducido). */
  settle(): void;
  /** @returns cuántas siguen en la cabezuela. */
  attached(): number;
  update(dt: number, t: number, ctx: SeedCtx): void;
}

/**
 * Paraguas de filamentos: rayos finos que se abren hacia arriba, cada uno en dos láminas cruzadas para verse de lado.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns geometría con el centro del paraguas a `PAPPUS_AT` sobre el origen.
 */
function pappusGeometry(THREE: Three, own: Own): ThreeNs.BufferGeometry {
  const pts: number[] = [];
  const u = new THREE.Vector3();
  const w1 = new THREE.Vector3();
  const w2 = new THREE.Vector3();
  const quad = (a: ThreeNs.Vector3, b: ThreeNs.Vector3, w: ThreeNs.Vector3, base: number, tip: number) => {
    const v = [
      [a.x - w.x * base, a.y - w.y * base, a.z - w.z * base],
      [a.x + w.x * base, a.y + w.y * base, a.z + w.z * base],
      [b.x + w.x * tip, b.y + w.y * tip, b.z + w.z * tip],
      [b.x - w.x * tip, b.y - w.y * tip, b.z - w.z * tip],
    ];
    for (const i of [0, 1, 2, 0, 2, 3]) pts.push(...v[i]);
  };
  const a = new THREE.Vector3(0, PAPPUS_AT, 0);
  const b = new THREE.Vector3();
  for (let r = 0; r < RAYS; r += 1) {
    const th = (r / RAYS) * Math.PI * 2;
    const e = 0.42 + (r % 2) * 0.16;
    const len = 0.082 + (r % 3) * 0.008;
    u.set(Math.cos(th) * Math.cos(e), Math.sin(e), Math.sin(th) * Math.cos(e));
    w1.set(-Math.sin(th), 0, Math.cos(th));
    w2.crossVectors(u, w1).normalize();
    b.copy(u).multiplyScalar(len).add(a);
    quad(a, b, w1, 0.0012, 0.0055);
    quad(a, b, w2, 0.0012, 0.004);
  }
  const geo = own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return geo;
}

/**
 * Reparte las semillas sobre la esfera (espiral de Fibonacci) salvo el casquete de abajo, donde está el tallo.
 *
 * @param THREE módulo three.
 * @returns semillas en reposo, prendidas.
 */
function layout(THREE: Three): Seed[] {
  const rnd = seeded(7007);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const up = new THREE.Vector3(0, 1, 0);
  const seeds: Seed[] = [];
  for (let i = 0; i < SEED_COUNT; i += 1) {
    const y = 1 - (i / (SEED_COUNT - 1)) * 1.62;
    const r = Math.sqrt(1 - y * y);
    const dir = new THREE.Vector3(Math.cos(i * golden) * r, y, Math.sin(i * golden) * r).normalize();
    const key = dir.x * 0.55 + dir.y * 0.35 + rnd() * 0.5;
    seeds.push({
      dir,
      qDir: new THREE.Quaternion().setFromUnitVectors(up, dir),
      mode: 'head',
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      order: key,
      phase: rnd() * Math.PI * 2,
      wait: 0,
      wet: 0,
      floats: false,
    });
  }
  const sorted = [...seeds].sort((p, q) => q.order - p.order);
  sorted.forEach((s, i) => {
    s.order = i / (SEED_COUNT - 1);
  });
  return seeds;
}

/**
 * Altura del suelo bajo `(x, z)`: colina, cubierta o agua del estanque.
 *
 * @returns altura y si es agua.
 */
function ground(x: number, z: number): { y: number; water: boolean } {
  const r = Math.hypot(x, z);
  if (r < 0.34) return { y: DECK_Y + 0.085 * Math.sqrt(1 - (r / 0.34) ** 2) + 0.005, water: false };
  if (r < PAD_R * 0.72 || r > PAD_R - 0.03) return { y: DECK_Y + 0.006, water: false };
  return { y: POND_Y + 0.004, water: true };
}

/**
 * Monta el vilano: tres mallas instanciadas (gota, pico y paraguas) colgadas de la raíz.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param root raíz de la escena del Ship it.
 * @returns control de las semillas.
 */
export function createSeeds(THREE: Three, own: Own, root: ThreeNs.Object3D): Seeds {
  const mat = glossy(THREE, own);
  const dropGeo = own(new THREE.SphereGeometry(1, 12, 10));
  dropGeo.scale(0.017, 0.034, 0.017);
  dropGeo.translate(0, 0.05, 0);
  const packet = mat(WATER, 1, 240);
  packet.emissive.set(0x0a4a70);
  const beakGeo = own(new THREE.CylinderGeometry(0.0022, 0.003, 0.21, 5));
  beakGeo.translate(0, 0.18, 0);
  const pappusMat = own(new THREE.MeshBasicMaterial({ color: WHITE, transparent: true, opacity: 0.93, side: THREE.DoubleSide, depthWrite: false }));
  const make = (geo: ThreeNs.BufferGeometry, m: ThreeNs.Material, name: string) => {
    const mesh = own(new THREE.InstancedMesh(geo, m, SEED_COUNT));
    mesh.name = name;
    mesh.frustumCulled = false;
    root.add(mesh);
    return mesh;
  };
  const achenes = make(dropGeo, packet, 'aero-seed-drop');
  const beaks = make(beakGeo, mat(0xf4fbff, 1, 120), 'aero-seed-beak');
  const pappi = make(pappusGeometry(THREE, own), pappusMat, 'aero-seed-pappus');
  const white = new THREE.Color(WHITE);
  const glow = new THREE.Color(AQUA_LIGHT);
  const deep = new THREE.Color(AQUA);
  const tint = new THREE.Color();
  for (let i = 0; i < SEED_COUNT; i += 1) pappi.setColorAt(i, white);

  const seeds = layout(THREE);
  const m = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  const wetM = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const target = new THREE.Vector3();
  const qT = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const zero = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  /** Última pose conocida de la cabezuela, para soltar semillas entre fotogramas. */
  const lastHead = new THREE.Matrix4();
  let lastGrown = 1;

  /** Pasa una semilla prendida al espacio de la raíz para que siga sola. */
  function detach(s: Seed, headRel: ThreeNs.Matrix4, grown: number): void {
    local.compose(zero, s.qDir, scale.setScalar(grown));
    m.multiplyMatrices(headRel, local).decompose(s.pos, s.quat, scale);
  }

  /** Lleva `vel` hacia el viento del lugar: corriente hacia +x que sube y se enrosca. */
  function flow(s: Seed, dt: number, t: number, wind: number): void {
    const w = Math.max(wind, 0.15);
    const swirl = 0.42 * w;
    const a = t * 2.1 + s.phase;
    target.set(
      w * (0.85 + 0.25 * Math.sin(t * 0.7 + s.phase)) + Math.cos(a) * swirl * 0.4,
      w * (0.32 + 0.16 * Math.max(0, s.pos.x)) + 0.08 + Math.sin(a) * swirl,
      w * 0.28 * Math.sin(t * 1.3 + s.phase * 3) + Math.cos(a) * swirl * 0.6,
    );
    s.vel.lerp(target, Math.min(1, dt * 2.2));
    s.pos.addScaledVector(s.vel, dt);
    qT.setFromAxisAngle(axis.set(Math.cos(s.phase), 0, Math.sin(s.phase)), Math.sin(t * 3 + s.phase) * 0.35);
    s.quat.slerp(qT, Math.min(1, dt * 2.5));
    if (s.pos.y > GONE_Y || s.pos.x > GONE_X) s.mode = 'gone';
  }

  /** Corro de espera alrededor de la cabezuela. */
  function hover(s: Seed, dt: number, t: number, at: ThreeNs.Vector3): void {
    const a = t * 0.35 + s.order * Math.PI * 2 * 3;
    const r = 0.55 + (s.order % 0.2) * 1.4;
    target.set(at.x + Math.cos(a) * r, at.y + 0.15 + Math.sin(t * 0.9 + s.phase) * 0.08 + s.order * 0.4, at.z + Math.sin(a) * r);
    s.pos.lerp(target, Math.min(1, dt * 1.2));
    qT.setFromAxisAngle(axis.set(0, 0, 1), Math.sin(t * 1.4 + s.phase) * 0.25);
    s.quat.slerp(qT, Math.min(1, dt * 2));
  }

  /** Caída empapada hasta el suelo; al tocarlo queda tumbada (o flotando en el estanque). */
  function fall(s: Seed, dt: number): void {
    s.vel.y = Math.max(-1.3, s.vel.y - GRAVITY * dt);
    s.vel.x *= 1 - dt * 1.5;
    s.vel.z *= 1 - dt * 1.5;
    s.pos.addScaledVector(s.vel, dt);
    const r = Math.hypot(s.pos.x, s.pos.z);
    const rim = PAD_R - 0.05;
    if (r > rim) {
      s.pos.x *= rim / r;
      s.pos.z *= rim / r;
    }
    qT.setFromAxisAngle(axis.set(Math.sin(s.phase), 0, Math.cos(s.phase)), Math.PI / 2 - 0.15);
    s.quat.slerp(qT, Math.min(1, dt * 3));
    const g = ground(s.pos.x, s.pos.z);
    if (s.pos.y <= g.y) {
      s.pos.y = g.y;
      s.floats = g.water;
      s.mode = 'rest';
    }
  }

  /** Escribe las tres matrices de la semilla `i`. */
  function write(i: number, s: Seed, ctx: SeedCtx): void {
    if (s.mode === 'gone') {
      m.makeScale(0, 0, 0);
      achenes.setMatrixAt(i, m);
      beaks.setMatrixAt(i, m);
      pappi.setMatrixAt(i, m);
      return;
    }
    if (s.mode === 'head') m.multiplyMatrices(ctx.headRel, local.compose(zero, s.qDir, scale.setScalar(Math.max(0.0001, ctx.grown))));
    else m.compose(s.pos, s.quat, one);
    achenes.setMatrixAt(i, m);
    beaks.setMatrixAt(i, m);
    const shut = 1 - s.wet * 0.62;
    wetM.makeScale(shut, 1 - s.wet * 0.15, shut);
    pappi.setMatrixAt(i, local.multiplyMatrices(m, wetM));
    if (ctx.scan === null) tint.copy(white);
    else {
      const band = Math.max(0, 1 - Math.abs(s.dir.y - ctx.scan) / 0.22);
      tint.copy(white).lerp(band > 0.6 ? deep : glow, band);
    }
    pappi.setColorAt(i, tint);
  }

  return {
    meshes: [achenes, beaks, pappi],
    reset() {
      for (const s of seeds) {
        s.mode = 'head';
        s.vel.set(0, 0, 0);
        s.wait = 0;
        s.wet = 0;
        s.floats = false;
      }
    },
    release(fraction) {
      let n = 0;
      for (const s of seeds) {
        if (s.mode !== 'head' || s.order > fraction) continue;
        detach(s, lastHead, lastGrown);
        s.mode = 'fly';
        s.vel.set(s.dir.x * 0.4, s.dir.y * 0.3 + 0.1, s.dir.z * 0.4);
        n += 1;
      }
      return n;
    },
    hold() {
      for (const s of seeds) if (s.mode === 'fly') s.mode = 'hover';
    },
    resume() {
      for (const s of seeds) if (s.mode === 'hover') s.mode = 'fly';
    },
    drop(spread) {
      for (const s of seeds) {
        if (s.mode === 'gone' || s.mode === 'rest') continue;
        if (s.mode === 'head') s.wait = 0.0001 + (1 - s.order) * spread;
        else {
          s.mode = 'fall';
          s.vel.multiplyScalar(0.2);
        }
      }
    },
    settle() {
      for (const s of seeds) {
        if (s.mode === 'fly' || s.mode === 'hover') s.mode = 'gone';
        if (s.mode === 'fall' || (s.mode === 'head' && s.wait > 0)) {
          s.pos.set(s.dir.x * 0.45, 0, s.dir.z * 0.45 + 0.05);
          s.pos.y = ground(s.pos.x, s.pos.z).y;
          qT.setFromAxisAngle(axis.set(Math.sin(s.phase), 0, Math.cos(s.phase)), Math.PI / 2 - 0.15);
          s.quat.copy(qT);
          s.wet = 1;
          s.mode = 'rest';
        }
      }
    },
    attached() {
      let n = 0;
      for (const s of seeds) if (s.mode === 'head' && s.wait <= 0) n += 1;
      return n;
    },
    update(dt, t, ctx) {
      lastHead.copy(ctx.headRel);
      lastGrown = Math.max(0.0001, ctx.grown);
      seeds.forEach((s, i) => {
        if (s.mode === 'head' && s.wait > 0) {
          s.wait -= dt;
          s.wet = Math.max(s.wet, ctx.soak);
          if (s.wait <= 0) {
            detach(s, ctx.headRel, ctx.grown);
            s.vel.set(s.dir.x * 0.55 + Math.cos(s.phase) * 0.3, 0.15, s.dir.z * 0.55 + Math.sin(s.phase) * 0.3);
            s.mode = 'fall';
          }
        } else if (s.mode === 'fly') flow(s, dt, t, ctx.wind);
        else if (s.mode === 'hover') hover(s, dt, t, ctx.headAt);
        else if (s.mode === 'fall') {
          s.wet = Math.min(1, s.wet + dt * 1.5);
          fall(s, dt);
        } else if (s.mode === 'rest' && s.floats) s.pos.y = POND_Y + 0.004 + Math.sin(t * 2 + s.phase) * 0.003;
        if (s.mode === 'head') s.wet = Math.max(s.wet, ctx.soak);
        write(i, s, ctx);
      });
      for (const mesh of [achenes, beaks, pappi]) mesh.instanceMatrix.needsUpdate = true;
      if (pappi.instanceColor) pappi.instanceColor.needsUpdate = true;
    },
  };
}
