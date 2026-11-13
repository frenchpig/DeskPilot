/**
 * Torre de sesión del Mundo Goo: una gota de mercurio sobre su copa, en una columna líquida que nace de un pedestal de
 * piedra con anillo de pilotos. Trabajando: ondas y gotas trepan por el tallo, la cabeza respira y orbitan perlas.
 * Esperando: la cabeza levita con un aro ámbar. Fallo: el mercurio se enfría a arcilla agrietada y la cabeza rueda
 * fuera del pedestal (como el mojón de la mascota). La activa gana un aro de lente; las demás se atenúan al enfocar.
 */
import type * as ThreeNs from 'three';
import type { TowerPulse } from '../unix/world-fsn.ts';
import type { TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { createColumn } from './world-column.ts';
import {
  CLAY, ensureKit, lightMaterial, MERCURY, mercuryMaterial, reducedMotion, STONE, stoneMaterial, type GooKit,
} from './world-kit.ts';
import { clamp01, columnRadius, fract, lerp, tickLevel, type ColumnSpec, type TickState } from './world-math.ts';

type Three = typeof ThreeNs;

/** Radio de la cabeza, altura del pedestal, pilotos y radio de su anillo. */
const HEAD_R = 0.3;
const PLINTH_TOP = 0.14;
const TICKS = 12;
const TICK_R = 0.6;
/** Hasta dónde rueda la cabeza (hacia delante, +Z) al fallar y a qué altura queda (sobre el suelo, bajo la losa). */
const FALL_Z = 1.08;
const FALL_Y = -0.1 + HEAD_R * 0.85;

/** Piezas de una torre. */
interface Parts {
  root: ThreeNs.Group;
  merc: ThreeNs.MeshStandardMaterial;
  stone: ThreeNs.MeshStandardMaterial;
  head: ThreeNs.Mesh;
  crack: ThreeNs.Mesh;
  crackMat: ThreeNs.MeshBasicMaterial;
  column: ReturnType<typeof createColumn>;
  halo: ThreeNs.Sprite;
  glow: ThreeNs.Mesh;
  glowMat: ThreeNs.MeshBasicMaterial;
  lens: ThreeNs.Mesh;
  lensMat: ThreeNs.MeshBasicMaterial;
  ticks: ThreeNs.InstancedMesh;
  buds: ThreeNs.Mesh[];
  climbers: ThreeNs.Mesh[];
  waitRing: ThreeNs.Mesh;
  waitMat: ThreeNs.MeshBasicMaterial;
}

/** Instancia los pilotos del pedestal: cajitas tangentes en un anillo. */
function buildTicks(THREE: Three, kit: GooKit, own: TowerSkinArgs['own']): ThreeNs.InstancedMesh {
  const mesh = new THREE.InstancedMesh(kit.box, own(new THREE.MeshBasicMaterial({ color: 0xffffff })), TICKS);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s = new THREE.Vector3(0.1, 0.014, 0.05);
  const c = new THREE.Color(0xffffff);
  for (let i = 0; i < TICKS; i += 1) {
    const a = (i / TICKS) * Math.PI * 2;
    q.setFromAxisAngle(up, -a);
    mesh.setMatrixAt(i, m.compose(p.set(Math.cos(a) * TICK_R, 0.12 + 0.012, Math.sin(a) * TICK_R), q, s));
    mesh.setColorAt(i, c);
  }
  mesh.frustumCulled = false;
  return mesh;
}

/** Monta todas las piezas de la torre bajo un grupo propio. */
function buildParts(args: TowerSkinArgs, kit: GooKit): Parts {
  const { THREE, own, group } = args;
  const root = new THREE.Group();
  const merc = mercuryMaterial(THREE, kit, own);
  const stone = stoneMaterial(THREE, kit, own);
  const column = createColumn(THREE);
  own(column.geometry);
  const colMesh = new THREE.Mesh(column.geometry, merc);
  colMesh.position.y = PLINTH_TOP;
  colMesh.frustumCulled = false;
  const plinth = new THREE.Mesh(kit.plinth, stone);
  const inlay = new THREE.Mesh(kit.ring, merc);
  inlay.rotation.x = Math.PI / 2;
  inlay.scale.setScalar(0.66);
  inlay.position.y = 0.09;
  const head = new THREE.Mesh(kit.sphere, merc);
  const crackMat = own(new THREE.MeshBasicMaterial({ map: kit.crack, transparent: true, opacity: 0, depthWrite: false }));
  const crack = new THREE.Mesh(kit.sphere, crackMat);
  crack.scale.setScalar(1.012);
  head.add(crack);
  const halo = new THREE.Sprite(own(new THREE.SpriteMaterial({
    map: kit.glow, color: 0x5addeb, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending,
  })));
  const glowMat = lightMaterial(THREE, own, 0x5addeb, 0.2, kit.glow);
  const glow = new THREE.Mesh(kit.disc, glowMat);
  glow.scale.setScalar(1.3);
  glow.position.y = 0.004;
  const lensMat = lightMaterial(THREE, own, 0x5addeb, 0, null);
  const lens = new THREE.Mesh(kit.ring, lensMat);
  lens.rotation.x = Math.PI / 2;
  lens.scale.setScalar(0.74);
  lens.position.y = 0.006;
  const waitMat = lightMaterial(THREE, own, 0xf9bb51, 0, null);
  const waitRing = new THREE.Mesh(kit.ring, waitMat);
  const ticks = buildTicks(THREE, kit, own);
  const buds = [0, 1, 2].map(() => new THREE.Mesh(kit.bead, merc));
  const climbers = [0, 1].map(() => new THREE.Mesh(kit.bead, merc));
  root.add(glow, lens, plinth, inlay, ticks, colMesh, head, halo, waitRing, ...buds, ...climbers);
  group.add(root);
  return { root, merc, stone, head, crack, crackMat, column, halo, glow, glowMat, lens, lensMat, ticks, buds, climbers, waitRing, waitMat };
}

/**
 * Viste la torre de una sesión como gota de mercurio sobre su columna.
 *
 * @param args grupo de la torre, piezas base (se ocultan), materiales y paleta.
 * @returns piel actualizable por fotograma.
 */
export function createGooTowerSkin(args: TowerSkinArgs): TowerSkin | null {
  const { THREE, own, group, segs, cap } = args;
  const kit = ensureKit(THREE, own);
  for (const s of segs) s.visible = false;
  cap.visible = false;
  const outline = group.children.find((c) => c.type === 'LineSegments') ?? null;
  const calm = reducedMotion();
  const P = buildParts(args, kit);
  const st: TickState = { work: 0, wait: 0, err: 0, active: 0 };
  const spec: ColumnSpec = { len: 0.5, neck: 0.11, foot: 0.4, cup: HEAD_R * 0.88, amp: 0, k: 13, phase: 0 };
  const accent = new THREE.Color();
  const tint = new THREE.Color();
  const clay = new THREE.Color(CLAY);
  const level = new THREE.Color();
  let dim = 0;
  let builtLen = -1;

  /** Suaviza los estados hacia los objetivos del pulso. */
  const follow = (p: TowerPulse): void => {
    const k = 1 - Math.exp(-Math.min(p.dt, 0.1) * 6);
    st.work += ((p.working && !p.broken ? 1 : 0) - st.work) * k;
    st.wait += ((p.waiting && !p.broken ? 1 : 0) - st.wait) * k;
    st.err += ((p.broken ? 1 : 0) - st.err) * k * 0.8;
    st.active += ((p.active ? 1 : 0) - st.active) * k;
    dim += ((p.dim ? 1 : 0) - dim) * k;
  };

  /** Colores y rugosidad del mercurio y la piedra según estado. */
  const paintMaterials = (): void => {
    tint.setHex(MERCURY).lerp(accent, 0.08 + 0.2 * st.work + 0.16 * st.wait + 0.06 * st.active);
    tint.lerp(clay, st.err).multiplyScalar(1 - 0.5 * dim);
    P.merc.color.copy(tint);
    P.merc.roughness = lerp(0.07, 0.55, st.err);
    P.merc.metalness = lerp(1, 0.4, st.err);
    P.merc.envMapIntensity = lerp(1.5, 0.7, st.err);
    P.stone.color.setHex(STONE).multiplyScalar(1 - 0.45 * dim);
  };

  /** Recalcula la columna y coloca la cabeza (`P.head`); devuelve el radio de la cabeza. */
  const shape = (p: TowerPulse, t: number): number => {
    const rh = HEAD_R * (1 + 0.1 * st.active);
    const motion = calm ? 0 : 1;
    spec.len = Math.max(0.3, p.h - 0.09 - rh * 1.75);
    spec.neck = 0.11 + 0.03 * st.work;
    spec.cup = rh * 0.88;
    spec.amp = (0.03 + 0.2 * st.work) * (1 - st.err) * (calm ? 0.3 : 1);
    spec.phase = t * (1.4 + 8 * st.work) * motion + p.seed;
    if (!calm || Math.abs(spec.len - builtLen) > 1e-3) {
      P.column.update(spec);
      builtLen = spec.len;
    }
    const bob = motion * (0.012 * Math.sin(t * 1.3 + p.seed) + st.wait * 0.04 * Math.sin(t * 2.2 + p.seed));
    const gap = st.wait * 0.2 + motion * st.work * 0.015 * (1 + Math.sin(t * 11 + p.seed));
    const rest = PLINTH_TOP + spec.len + rh * 0.78 + gap + bob;
    const f = st.err * st.err;
    P.head.position.set(0, lerp(rest, FALL_Y, f), FALL_Z * f);
    const squash = 1 + motion * st.work * 0.07 * Math.sin(t * 9 + p.seed) - 0.16 * st.err;
    P.head.scale.set(rh / Math.sqrt(squash), rh * squash, rh / Math.sqrt(squash));
    P.head.rotation.x = (FALL_Z * f) / rh;
    return rh;
  };

  /** Gotas que trepan por el tallo y perlas que orbitan la cabeza al trabajar. */
  const swarm = (rh: number, t: number, seed: number): void => {
    const on = st.work > 0.05 && !calm;
    P.climbers.forEach((c, i) => {
      c.visible = on;
      if (!on) return;
      const y = fract(t * 0.7 + i * 0.5 + seed * 0.13) * spec.len;
      const r = columnRadius(y, spec) + 0.03;
      const a = y * 6 + i * Math.PI + t * 2;
      c.position.set(Math.cos(a) * r, PLINTH_TOP + y, Math.sin(a) * r);
      c.scale.setScalar(0.05 * st.work * (0.4 + 0.6 * Math.sin((Math.PI * y) / spec.len)));
    });
    P.buds.forEach((b, i) => {
      b.visible = on;
      if (!on) return;
      const a = t * 2.6 + (i * Math.PI * 2) / 3 + seed;
      b.position.set(P.head.position.x + Math.cos(a) * rh * 1.65, P.head.position.y + Math.sin(a * 1.3) * rh * 0.4, P.head.position.z + Math.sin(a) * rh * 1.65);
      b.scale.setScalar(0.045 * st.work);
    });
  };

  /** Halo, resplandor del suelo, aro de lente, aro de espera y pilotos. */
  const glows = (p: TowerPulse, t: number, rh: number): void => {
    const pulse = calm ? 1 : 0.8 + 0.2 * Math.sin(t * 5 + p.seed);
    const att = 1 - 0.65 * dim;
    P.halo.position.copy(P.head.position);
    P.halo.scale.setScalar(rh * (5 + 1.5 * st.work));
    const flick = st.err > 0.5 && !calm ? (Math.sin(t * 13 + p.seed) > 0.2 ? 1 : 0.4) : 1;
    (P.halo.material as ThreeNs.SpriteMaterial).color.copy(accent);
    (P.halo.material as ThreeNs.SpriteMaterial).opacity = (0.16 + 0.12 * st.active + 0.34 * st.work * pulse + 0.18 * st.wait + 0.2 * st.err * flick) * att;
    P.glowMat.color.copy(accent);
    P.glowMat.opacity = (0.1 + 0.22 * st.active + 0.2 * st.work * pulse) * att;
    P.lensMat.color.copy(accent);
    P.lensMat.opacity = st.active * 0.75 * (calm ? 1 : 0.8 + 0.2 * Math.sin(t * 2 + p.seed)) * att;
    P.lens.visible = st.active > 0.02;
    const w = st.wait > 0.03;
    P.waitRing.visible = w;
    if (w) {
      P.waitRing.position.copy(P.head.position);
      P.waitRing.scale.setScalar(rh * 1.5);
      P.waitRing.rotation.set(1.1, 0, calm ? 0.4 : t * 0.7 + p.seed);
      P.waitMat.opacity = st.wait * 0.85 * (0.7 + 0.3 * Math.sin(t * 2.4 + p.seed)) * att;
    }
    for (let i = 0; i < TICKS; i += 1) {
      const v = tickLevel(i, TICKS, t, st, p.seed);
      level.copy(accent).multiplyScalar(clamp01(v) * (1 - 0.6 * dim) + 0.04);
      P.ticks.setColorAt(i, level);
    }
    if (P.ticks.instanceColor) P.ticks.instanceColor.needsUpdate = true;
  };

  return {
    update(p: TowerPulse): void {
      if (outline) outline.visible = false;
      follow(p);
      accent.setHex(p.accent);
      const t = calm ? 0 : p.t;
      paintMaterials();
      const rh = shape(p, t);
      P.crackMat.opacity = clamp01(st.err * 1.3);
      P.crack.visible = st.err > 0.02;
      swarm(rh, t, p.seed);
      glows(p, t, rh);
    },
  };
}
