/**
 * Mundo 3D de la piel Goo: un taller de esferas de mercurio sobre piedra pulida bajo luz fría de lente. La atmósfera
 * (cúpula de estudio con cajas de luz, suelo de piedra con cáusticas, haces, destellos de lente y motas) vive aquí; los
 * orbes, mojones y gotas en `world-life.ts`; la torre, la raíz, las cubiertas y los cables, cada uno en su módulo.
 * Procedural, determinista y sin asignaciones por fotograma. Al fallar todo vira a coral y el mercurio se enfría a
 * arcilla; con `calm` todo queda en reposo.
 */
import type * as ThreeNs from 'three';
import type { WorldFx, WorldFxArgs } from '../unix/world-fx.ts';
import { ensureKit, lightMaterial, type GooKit, type Mood } from './world-kit.ts';
import { createLife } from './world-life.ts';
import { clamp01, fract, rand } from './world-math.ts';

type Three = typeof ThreeNs;
type Tick = (m: Mood) => void;

const LENS = 0x5addeb;
const CORAL = 0xff8577;
const DOME_RADIUS = 52;
const BEAMS = 5;
const MOTES = 220;
const MOTE_TOP = 8;
const FLOOR_OPACITY = 0.86;
/** Lado, en unidades del mundo, que cubre una repetición de la textura de piedra del suelo. */
const FLOOR_TILE = 15;
const FLOOR_SIDE = 60;
/** Opacidad base de las dos capas de cáusticas que derivan sobre el suelo. */
const CAUSTIC_A = 0.045;
const CAUSTIC_B = 0.03;

/** Material de luz cuyo color base vira hacia coral en fallo. */
interface Tinted {
  mat: { color: ThreeNs.Color };
  base: ThreeNs.Color;
}

/** Cúpula de estudio: la misma textura que refleja el mercurio, vista desde dentro. */
function buildDome(THREE: Three, args: WorldFxArgs, kit: GooKit): ThreeNs.MeshBasicMaterial {
  const mat = args.own(new THREE.MeshBasicMaterial({ map: kit.env, side: THREE.BackSide, fog: false, depthWrite: false }));
  const dome = new THREE.Mesh(args.own(new THREE.SphereGeometry(DOME_RADIUS, 48, 24)), mat);
  dome.renderOrder = -10;
  args.parent.add(dome);
  return mat;
}

/** Suelo de piedra pulida semitransparente (deja ver los reflejos bajo él), con cáusticas y un charco de luz. */
function buildFloor(THREE: Three, args: WorldFxArgs, kit: GooKit, tinted: Tinted[]): (t: number, calm: boolean) => void {
  const { floor, parent, own } = args;
  const floorMat = floor.material as ThreeNs.MeshBasicMaterial;
  kit.floor.repeat.set(FLOOR_SIDE / FLOOR_TILE, FLOOR_SIDE / FLOOR_TILE);
  floorMat.map = kit.floor;
  floorMat.color.setHex(0xffffff);
  floorMat.transparent = true;
  floorMat.opacity = FLOOR_OPACITY;
  floorMat.needsUpdate = true;
  floor.renderOrder = -5;

  const layer = (repeat: number, color: number, opacity: number, angle: number): { tex: ThreeNs.Texture; mat: ThreeNs.MeshBasicMaterial } => {
    const tex = own(kit.caustic.clone());
    tex.needsUpdate = true;
    tex.repeat.set(repeat, repeat);
    const mat = lightMaterial(THREE, own, color, opacity, tex);
    const mesh = new THREE.Mesh(own(new THREE.PlaneGeometry(52, 52).rotateX(-Math.PI / 2)), mat);
    mesh.position.y = 0.01;
    mesh.rotation.y = angle;
    parent.add(mesh);
    tinted.push({ mat, base: new THREE.Color(color) });
    return { tex, mat };
  };
  const a = layer(5, 0x7fe6f2, CAUSTIC_A, 0);
  const b = layer(3.4, 0xb8c8ff, CAUSTIC_B, 0.35);
  const poolMat = lightMaterial(THREE, own, LENS, 0.16, kit.glow);
  const pool = new THREE.Mesh(kit.disc, poolMat);
  pool.scale.setScalar(22);
  pool.position.y = 0.008;
  parent.add(pool);
  tinted.push({ mat: poolMat, base: new THREE.Color(LENS) });
  return (t, calm) => {
    const s = calm ? 0 : t;
    a.tex.offset.set(s * 0.011, s * 0.007);
    b.tex.offset.set(-s * 0.008, s * 0.012);
    a.mat.opacity = calm ? CAUSTIC_A * 0.8 : CAUSTIC_A * (1 + 0.3 * Math.sin(t * 0.9));
  };
}

/** Haces de luz que cuelgan del techo y se mecen lentamente. */
function buildBeams(THREE: Three, args: WorldFxArgs, kit: GooKit, tinted: Tinted[]): Tick {
  const geo = args.own(new THREE.CylinderGeometry(0.12, 1.5, 16, 24, 1, true));
  const beams = Array.from({ length: BEAMS }, (_, i) => {
    const mat = lightMaterial(THREE, args.own, LENS, 0.06, kit.beam);
    tinted.push({ mat, base: new THREE.Color(LENS) });
    const mesh = new THREE.Mesh(geo, mat);
    const a = (i / BEAMS) * Math.PI * 2 + 0.5;
    const r = 15 + rand(i + 31) * 8;
    mesh.position.set(Math.cos(a) * r, 8, Math.sin(a) * r * 0.9);
    args.parent.add(mesh);
    return { mesh, mat, ph: rand(i + 33) * 6.28, lean: (rand(i + 35) - 0.5) * 0.3 };
  });
  return (m) => {
    for (const b of beams) {
      const sway = m.calm ? 0 : Math.sin(m.t * 0.2 + b.ph);
      b.mesh.rotation.set(b.lean + sway * 0.05, 0, b.lean * 0.6 + sway * 0.04);
      b.mat.opacity = (0.045 + 0.03 * m.busy + (m.calm ? 0 : 0.015 * Math.sin(m.t * 0.7 + b.ph))) * (1 - 0.5 * m.err);
    }
  };
}

/** Destellos de lente anamórficos en el horizonte. */
function buildFlares(THREE: Three, args: WorldFxArgs, kit: GooKit, tinted: Tinted[]): Tick {
  const spots: readonly (readonly [number, number, number, number])[] = [[-30, 11, -34, 22], [32, 7, -28, 16]];
  const flares = spots.map(([x, y, z, size], i) => {
    const mat = args.own(new THREE.SpriteMaterial({ map: kit.flare, color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    tinted.push({ mat, base: new THREE.Color(0xffffff) });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(size, size, 1);
    args.parent.add(sprite);
    return { mat, i };
  });
  return (m) => {
    for (const f of flares) {
      const pulse = m.calm ? 0.5 : 0.5 + 0.1 * Math.sin(m.t * 0.5 + f.i * 2) + 0.15 * m.busy;
      f.mat.opacity = pulse * (1 - 0.3 * m.err);
    }
  };
}

/** Motas de luz fría que suben despacio (en fallo se detienen). */
function buildMotes(THREE: Three, args: WorldFxArgs, kit: GooKit, tinted: Tinted[]): Tick {
  const pos = new Float32Array(MOTES * 3);
  const col = new Float32Array(MOTES * 3);
  const base = Array.from({ length: MOTES }, (_, i) => ({
    x: (rand(i + 101) - 0.5) * 40, z: (rand(i + 103) - 0.5) * 40, y: rand(i + 105) * MOTE_TOP, v: 0.12 + rand(i + 107) * 0.25, ph: rand(i + 109) * 6.28,
  }));
  const c = new THREE.Color();
  base.forEach((_, i) => {
    c.setHex(rand(i + 111) > 0.5 ? LENS : 0xdfe8ff).multiplyScalar(0.5 + rand(i + 113) * 0.5);
    col.set([c.r, c.g, c.b], i * 3);
  });
  const geo = args.own(new THREE.BufferGeometry());
  const attr = new THREE.BufferAttribute(pos, 3);
  geo.setAttribute('position', attr);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = args.own(new THREE.PointsMaterial({ size: 0.1, map: kit.dot, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
  tinted.push({ mat, base: new THREE.Color(0xffffff) });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  args.parent.add(points);
  let drift = 0;
  return (m) => {
    drift += m.calm ? 0 : m.dt * (1 + m.busy * 0.8) * (1 - m.err);
    base.forEach((b, i) => {
      pos[i * 3] = b.x + (m.calm ? 0 : Math.sin(m.t * 0.3 + b.ph) * 0.4);
      pos[i * 3 + 1] = fract((b.y + drift * b.v) / MOTE_TOP) * MOTE_TOP;
      pos[i * 3 + 2] = b.z;
    });
    attr.needsUpdate = true;
  };
}

/**
 * Atmósfera de la piel Goo (se crea una vez por escena).
 *
 * @param args escena, grupo del mundo, `own`, paleta, suelo y rejilla.
 * @returns animador por fotograma que respeta `calm` (reposo) y `error` (coral y arcilla).
 */
export function createGooFx(args: WorldFxArgs): WorldFx {
  const { THREE, parent, own, pal } = args;
  const kit = ensureKit(THREE, own, pal.clear, true);
  const tinted: Tinted[] = [];
  const dome = buildDome(THREE, args, kit);
  const floorTick = buildFloor(THREE, args, kit, tinted);
  const beamTick = buildBeams(THREE, args, kit, tinted);
  const flareTick = buildFlares(THREE, args, kit, tinted);
  const moteTick = buildMotes(THREE, args, kit, tinted);
  const life = createLife(THREE, own, parent, kit);
  const rim = new THREE.DirectionalLight(LENS, 0.9);
  rim.position.set(7, 4, -9);
  parent.add(rim);
  const coral = new THREE.Color(CORAL);
  const lens = new THREE.Color(LENS);
  const mood: Mood = { dt: 0, t: 0, err: 0, busy: 0, calm: false };

  return {
    frame(dt, t, ctx) {
      mood.dt = dt;
      mood.t = t;
      mood.calm = ctx.calm;
      mood.err += ((ctx.error ? 1 : 0) - mood.err) * (1 - Math.exp(-dt * 3));
      mood.busy = clamp01(ctx.busy / 3);
      for (const e of tinted) e.mat.color.copy(e.base).lerp(coral, mood.err);
      dome.color.setRGB(1, 1 - 0.18 * mood.err, 1 - 0.22 * mood.err);
      rim.color.copy(lens).lerp(coral, mood.err);
      rim.intensity = 0.9 + 0.4 * mood.busy;
      floorTick(t, ctx.calm);
      beamTick(mood);
      flareTick(mood);
      moteTick(mood);
      life.frame(mood);
    },
  };
}

export { createGooDeck } from './world-deck.ts';
export { createGooRoot } from './world-root.ts';
export { createGooTowerSkin } from './world-tower.ts';
export { createGooWires } from './world-wires.ts';
