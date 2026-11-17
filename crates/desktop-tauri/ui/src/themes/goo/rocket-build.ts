/**
 * Piezas del Ship it de la piel Goo: el crisol de piedra pulida que se monta sobre la gota de la torre (trípode de
 * cromo, charco de mercurio con menisco, anillo de pilotos e incrustación), la perilla de cromo estriada con su
 * abanico de puntos de nivel, la lupa de lente que inspecciona, los tres aros de lente que se despliegan como el
 * cañón de un objetivo, la gota maestra con su cuello, las gotitas satélite, los cascos de arcilla del fallo y las
 * luces aditivas (ondas, choque, destello, aros de exploración y de espera). Solo construye: la animación vive en
 * `rocket.ts`. Las texturas se pintan en lienzo cuando hay DOM; sin él (pruebas) los materiales quedan sin mapa.
 */
import type * as ThreeNs from 'three';
import { CLAY, MERCURY } from './world-kit.ts';
import { crackTexture, envTexture, flareTexture, glowTexture } from './world-tex.ts';

type Three = typeof ThreeNs;
export type Own = <T extends { dispose(): void }>(o: T) => T;

/** Colores del taller (los de `tokens.css`). */
export const TINT = {
  lens: 0x5addeb,
  ok: 0x5bdb91,
  amber: 0xf9bb51,
  coral: 0xff8577,
  mercury: MERCURY,
  clay: CLAY,
  ash: 0x3a3a44,
} as const;

/** Medidas de diseño del crisol (unidades locales antes de escalar). */
export const DIM = {
  /** Radio de la gota maestra. */
  drop: 0.22,
  /** Nivel del charco vacío y lleno. */
  poolLow: 0.11,
  poolHigh: 0.165,
  poolR: 0.47,
  /** Borde del crisol (altura y radio). */
  rim: 0.2,
  rimR: 0.6,
  /** Aros de lente: altura de trabajo, radio y altura plegados sobre el borde. */
  ringY: [0.98, 1.5, 2.02] as const,
  ringR: [0.46, 0.4, 0.34] as const,
  ringFold: [0.235, 0.258, 0.281] as const,
  /** Cúspide donde la gota florece al salir del último aro. */
  top: 2.42,
  /** Centro del plato de la perilla. */
  knob: [0.82, 0.05, 0.4] as const,
} as const;

export const TICKS = 16;
export const DOTS = 7;
export const BEADS = 10;
/** Arco de los puntos de nivel: empieza en `DOT_FROM` y abarca `DOT_SPAN` (el hueco mira a la cámara, +Z). */
export const DOT_FROM = Math.PI * 0.75;
export const DOT_SPAN = Math.PI * 1.5;

/** Aro de lente desplegable. */
export interface LensRing {
  group: ThreeNs.Group;
  glowMat: ThreeNs.MeshBasicMaterial;
  haloMat: ThreeNs.MeshBasicMaterial;
}

/** Fragmento del casco de arcilla: sale en la dirección `dir` desde el centro de la gota. */
export interface Shard {
  mesh: ThreeNs.Mesh;
  dir: ThreeNs.Vector3;
  spin: ThreeNs.Vector3;
}

/** Todo el crisol, listo para animar. */
export interface Rig {
  rig: ThreeNs.Group;
  dropMat: ThreeNs.MeshStandardMaterial;
  poolMat: ThreeNs.MeshStandardMaterial;
  drop: ThreeNs.Mesh;
  crackMat: ThreeNs.MeshBasicMaterial;
  halo: ThreeNs.Sprite;
  haloMat: ThreeNs.SpriteMaterial;
  glint: ThreeNs.Sprite;
  neck: ThreeNs.Mesh;
  pool: ThreeNs.Group;
  beads: ThreeNs.Mesh[];
  shards: Shard[];
  core: ThreeNs.Mesh;
  splat: ThreeNs.Mesh;
  splatMat: ThreeNs.MeshStandardMaterial;
  rings: LensRing[];
  knob: ThreeNs.Group;
  pointerMat: ThreeNs.MeshBasicMaterial;
  dotMats: ThreeNs.MeshBasicMaterial[];
  ticks: ThreeNs.InstancedMesh;
  lens: ThreeNs.Group;
  scan: ThreeNs.Mesh;
  scanMat: ThreeNs.MeshBasicMaterial;
  waves: ThreeNs.Mesh[];
  waveMats: ThreeNs.MeshBasicMaterial[];
  shock: ThreeNs.Mesh;
  shockMat: ThreeNs.MeshBasicMaterial;
  flare: ThreeNs.Sprite;
  flareMat: ThreeNs.SpriteMaterial;
  wait: ThreeNs.Mesh;
  waitMat: ThreeNs.MeshBasicMaterial;
}

/** Recursos compartidos al construir. */
interface Kit {
  THREE: Three;
  own: Own;
  env: ThreeNs.Texture | null;
  glow: ThreeNs.Texture | null;
  crack: ThreeNs.Texture | null;
  flare: ThreeNs.Texture | null;
  chrome: ThreeNs.MeshStandardMaterial;
  stone: ThreeNs.MeshStandardMaterial;
  bead: ThreeNs.SphereGeometry;
  flatRing: ThreeNs.RingGeometry;
}

/** @returns `true` si hay DOM para pintar lienzos (en vitest con entorno node, no). */
function canPaint(): boolean {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

/**
 * Prepara texturas, materiales base y geometrías compartidas.
 *
 * @param THREE módulo three.
 * @param own registro de recursos que se liberan con el conjunto.
 * @returns kit de construcción.
 */
function createKit(THREE: Three, own: Own): Kit {
  const paint = canPaint();
  const env = paint ? own(envTexture(THREE, 0x0b0b10)) : null;
  const chrome = own(new THREE.MeshStandardMaterial({ color: 0xdfe5ee, metalness: 1, roughness: 0.16, envMap: env, envMapIntensity: 1.6 }));
  const stone = own(new THREE.MeshStandardMaterial({ color: 0x2c2c35, metalness: 0.15, roughness: 0.28, envMap: env, envMapIntensity: 0.8 }));
  const flatRing = own(new THREE.RingGeometry(0.9, 1, 56));
  flatRing.rotateX(-Math.PI / 2);
  return {
    THREE,
    own,
    env,
    glow: paint ? own(glowTexture(THREE)) : null,
    crack: paint ? own(crackTexture(THREE)) : null,
    flare: paint ? own(flareTexture(THREE)) : null,
    chrome,
    stone,
    bead: own(new THREE.SphereGeometry(1, 14, 10)),
    flatRing,
  };
}

/** Material de luz aditiva, sin escritura de profundidad. */
function light(k: Kit, color: number, opacity: number, map: ThreeNs.Texture | null = null): ThreeNs.MeshBasicMaterial {
  return k.own(new k.THREE.MeshBasicMaterial({
    color, map, transparent: true, opacity, depthWrite: false, blending: k.THREE.AdditiveBlending, side: k.THREE.DoubleSide,
  }));
}

/** Mercurio espejo (cada pieza que cambia de color tiene el suyo). */
function mercury(k: Kit): ThreeNs.MeshStandardMaterial {
  return k.own(new k.THREE.MeshStandardMaterial({ color: TINT.mercury, metalness: 1, roughness: 0.06, envMap: k.env, envMapIntensity: 1.9 }));
}

/** Sprite de resplandor aditivo. */
function sprite(k: Kit, map: ThreeNs.Texture | null, color: number, opacity: number): { s: ThreeNs.Sprite; mat: ThreeNs.SpriteMaterial } {
  const mat = k.own(new k.THREE.SpriteMaterial({ map, color, transparent: true, opacity, depthWrite: false, blending: k.THREE.AdditiveBlending }));
  return { s: new k.THREE.Sprite(mat), mat };
}

/** Perfil del crisol (radio, altura): pie, pared abombada, labio y cuenco interior hasta el fondo. */
const DISH_PROFILE = [
  [0, 0], [0.42, 0], [0.5, 0.012], [0.57, 0.045], [0.61, 0.1], [0.625, 0.15], [0.61, 0.19], [0.58, 0.205],
  [0.545, 0.2], [0.5, 0.17], [0.42, 0.13], [0.2, 0.105], [0, 0.1],
] as const;

/** Crisol de piedra con incrustación de mercurio, collar, trípode de cromo que abraza la gota de la torre y pilotos. */
function buildDish(k: Kit, rig: ThreeNs.Group): ThreeNs.InstancedMesh {
  const { THREE, own } = k;
  const dish = new THREE.Mesh(own(new THREE.LatheGeometry(DISH_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 56)), k.stone);
  const inlayGeo = own(new THREE.TorusGeometry(0.622, 0.011, 8, 72));
  const inlay = new THREE.Mesh(inlayGeo, k.chrome);
  inlay.rotation.x = Math.PI / 2;
  inlay.position.y = 0.15;
  const inlayLow = new THREE.Mesh(own(new THREE.TorusGeometry(0.585, 0.009, 8, 72)), k.chrome);
  inlayLow.rotation.x = Math.PI / 2;
  inlayLow.position.y = 0.06;
  const collar = new THREE.Mesh(own(new THREE.TorusGeometry(0.3, 0.03, 10, 48)), k.stone);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.005;
  rig.add(dish, inlay, inlayLow, collar);
  const leg = own(new THREE.CylinderGeometry(0.022, 0.016, 0.24, 10));
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const l = new THREE.Mesh(leg, k.chrome);
    l.position.set(Math.cos(a) * 0.27, -0.08, Math.sin(a) * 0.27);
    l.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
    const foot = new THREE.Mesh(k.bead, k.chrome);
    foot.scale.setScalar(0.035);
    foot.position.set(Math.cos(a) * 0.22, -0.19, Math.sin(a) * 0.22);
    rig.add(l, foot);
  }
  return buildTicks(k, rig);
}

/** Pilotos del borde: cajitas tangentes que se encienden en corro (como los del pedestal de la torre). */
function buildTicks(k: Kit, rig: ThreeNs.Group): ThreeNs.InstancedMesh {
  const { THREE, own } = k;
  const mesh = new THREE.InstancedMesh(own(new THREE.BoxGeometry(1, 1, 1)), own(new THREE.MeshBasicMaterial({ color: 0xffffff })), TICKS);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s = new THREE.Vector3(0.085, 0.014, 0.034);
  const c = new THREE.Color(0x1d2a30);
  for (let i = 0; i < TICKS; i += 1) {
    const a = (i / TICKS) * Math.PI * 2;
    q.setFromAxisAngle(up, -a + Math.PI / 2);
    mesh.setMatrixAt(i, m.compose(p.set(Math.cos(a) * 0.567, 0.207, Math.sin(a) * 0.567), q, s));
    mesh.setColorAt(i, c);
  }
  mesh.frustumCulled = false;
  rig.add(mesh);
  return mesh;
}

/** Charco de mercurio con menisco y la mancha de arcilla que deja el fallo. */
function buildPool(k: Kit, rig: ThreeNs.Group): Pick<Rig, 'pool' | 'poolMat' | 'splat' | 'splatMat'> {
  const { THREE, own } = k;
  const poolMat = mercury(k);
  const pool = new THREE.Group();
  const face = new THREE.Mesh(own(new THREE.CircleGeometry(DIM.poolR, 56).rotateX(-Math.PI / 2)), poolMat);
  const lip = new THREE.Mesh(own(new THREE.TorusGeometry(DIM.poolR, 0.02, 8, 64)), poolMat);
  lip.rotation.x = Math.PI / 2;
  const splatMat = own(new THREE.MeshStandardMaterial({ color: TINT.clay, roughness: 0.85, metalness: 0.1, map: k.crack, transparent: true, opacity: 0 }));
  const splat = new THREE.Mesh(own(new THREE.CircleGeometry(0.3, 40).rotateX(-Math.PI / 2)), splatMat);
  splat.position.y = 0.004;
  pool.add(face, lip, splat);
  pool.position.y = DIM.poolHigh;
  rig.add(pool);
  return { pool, poolMat, splat, splatMat };
}

/** Gota maestra con grietas, halo, brillo, cuello de menisco y gotitas satélite. */
function buildDrop(k: Kit, rig: ThreeNs.Group): Pick<Rig, 'drop' | 'dropMat' | 'crackMat' | 'halo' | 'haloMat' | 'glint' | 'neck' | 'beads'> {
  const { THREE, own } = k;
  const dropMat = mercury(k);
  const drop = new THREE.Mesh(own(new THREE.SphereGeometry(1, 40, 28)), dropMat);
  const crackMat = own(new THREE.MeshBasicMaterial({ map: k.crack, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
  const crack = new THREE.Mesh(drop.geometry, crackMat);
  crack.scale.setScalar(1.014);
  drop.add(crack);
  const pts: ThreeNs.Vector2[] = [];
  for (let i = 0; i <= 28; i += 1) {
    const y = i / 28;
    pts.push(new THREE.Vector2(0.06 + 0.17 * Math.exp(-y / 0.13) + 0.12 * Math.exp(-(1 - y) / 0.12), y));
  }
  const neck = new THREE.Mesh(own(new THREE.LatheGeometry(pts, 32)), dropMat);
  const { s: halo, mat: haloMat } = sprite(k, k.glow, TINT.lens, 0.3);
  const { s: glint } = sprite(k, k.flare, 0xffffff, 0.9);
  const beads = Array.from({ length: BEADS }, () => new THREE.Mesh(k.bead, dropMat));
  rig.add(drop, neck, halo, glint, ...beads);
  return { drop, dropMat, crackMat, halo, haloMat, glint, neck, beads };
}

/** Seis cascos de arcilla (dos hileras de tres) y el núcleo apagado que queda como un guijarro. */
function buildShards(k: Kit, rig: ThreeNs.Group): Pick<Rig, 'shards' | 'core'> {
  const { THREE, own } = k;
  const clay = own(new THREE.MeshStandardMaterial({ color: TINT.clay, roughness: 0.62, metalness: 0.25, envMap: k.env, envMapIntensity: 0.5, side: THREE.DoubleSide }));
  const shards: Shard[] = [];
  const R = DIM.drop;
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const phi = col * ((Math.PI * 2) / 3) + row * 0.6;
      const theta = row * (Math.PI / 2);
      const pc = phi + Math.PI / 3;
      const tc = theta + Math.PI / 4;
      const dir = new THREE.Vector3(-Math.cos(pc) * Math.sin(tc), Math.cos(tc), Math.sin(pc) * Math.sin(tc)).normalize();
      const geo = own(new THREE.SphereGeometry(R, 9, 6, phi, (Math.PI * 2) / 3, theta, Math.PI / 2));
      geo.translate(-dir.x * R * 0.7, -dir.y * R * 0.7, -dir.z * R * 0.7);
      const mesh = new THREE.Mesh(geo, clay);
      shards.push({ mesh, dir, spin: new THREE.Vector3(1.3 + row, 2.1 - col * 0.7, 0.8 + col * 0.5) });
      rig.add(mesh);
    }
  }
  const core = new THREE.Mesh(own(new THREE.IcosahedronGeometry(1, 1)), clay);
  rig.add(core);
  return { shards, core };
}

/** Tres aros de lente: banda de cromo, aro de luz, cuatro perlas y un halo plano. */
function buildRings(k: Kit, rig: ThreeNs.Group): LensRing[] {
  const { THREE, own } = k;
  return DIM.ringR.map((r, i) => {
    const group = new THREE.Group();
    const band = new THREE.Mesh(own(new THREE.TorusGeometry(r, 0.022, 10, 72)), k.chrome);
    band.rotation.x = Math.PI / 2;
    const glowMat = light(k, TINT.lens, 0.2);
    const glow = new THREE.Mesh(own(new THREE.TorusGeometry(r, 0.05, 8, 72)), glowMat);
    glow.rotation.x = Math.PI / 2;
    const haloMat = light(k, TINT.lens, 0.12, k.glow);
    const halo = new THREE.Mesh(own(new THREE.CircleGeometry(r * 1.7, 40).rotateX(-Math.PI / 2)), haloMat);
    group.add(band, glow, halo);
    for (let p = 0; p < 4; p += 1) {
      const a = (p / 4) * Math.PI * 2 + i * 0.4;
      const pearl = new THREE.Mesh(k.bead, k.chrome);
      pearl.scale.setScalar(0.04);
      pearl.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      group.add(pearl);
    }
    group.position.y = DIM.ringFold[i];
    rig.add(group);
    return { group, glowMat, haloMat };
  });
}

/** Perilla de cromo estriada sobre su plato de piedra, con brazo al crisol y abanico de puntos de nivel. */
function buildKnob(k: Kit, rig: ThreeNs.Group): Pick<Rig, 'knob' | 'pointerMat' | 'dotMats'> {
  const { THREE, own } = k;
  const [kx, ky, kz] = DIM.knob;
  const base = new THREE.Group();
  base.position.set(kx, ky, kz);
  const plate = new THREE.Mesh(own(new THREE.CylinderGeometry(0.2, 0.215, 0.06, 40)), k.stone);
  const bezel = new THREE.Mesh(own(new THREE.TorusGeometry(0.205, 0.01, 8, 48)), k.chrome);
  bezel.rotation.x = Math.PI / 2;
  bezel.position.y = 0.03;
  const arm = new THREE.Mesh(own(new THREE.BoxGeometry(0.34, 0.05, 0.13)), k.stone);
  const reach = Math.hypot(kx, kz);
  arm.position.set((-kx / reach) * 0.24, 0.0, (-kz / reach) * 0.24);
  arm.rotation.y = -Math.atan2(kz, kx);
  base.add(plate, bezel, arm);
  const dotGeo = k.bead;
  const dotMats = Array.from({ length: DOTS }, (_, i) => {
    const mat = own(new THREE.MeshBasicMaterial({ color: 0x1d2a30 }));
    const a = DOT_FROM + (i / (DOTS - 1)) * DOT_SPAN;
    const dot = new THREE.Mesh(dotGeo, mat);
    dot.scale.set(0.019, 0.01, 0.019);
    dot.position.set(Math.cos(a) * 0.168, 0.032, Math.sin(a) * 0.168);
    base.add(dot);
    return mat;
  });
  const knob = new THREE.Group();
  knob.position.y = 0.03;
  const body = new THREE.Mesh(own(new THREE.CylinderGeometry(0.118, 0.128, 0.17, 40)), k.chrome);
  body.position.y = 0.085;
  const cap = new THREE.Mesh(own(new THREE.CylinderGeometry(0.1, 0.116, 0.026, 40)), k.chrome);
  cap.position.y = 0.183;
  const pointerMat = own(new THREE.MeshBasicMaterial({ color: TINT.lens }));
  const pointer = new THREE.Mesh(own(new THREE.BoxGeometry(0.085, 0.012, 0.02)), pointerMat);
  pointer.position.set(0.052, 0.198, 0);
  knob.add(body, cap, pointer, buildRibs(k));
  base.add(knob);
  rig.add(base);
  return { knob, pointerMat, dotMats };
}

/** Estrías verticales de la perilla (instanciadas). */
function buildRibs(k: Kit): ThreeNs.InstancedMesh {
  const { THREE, own } = k;
  const n = 30;
  const ribs = new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.014, 0.14, 0.016)), k.chrome, n);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    q.setFromAxisAngle(up, -a);
    ribs.setMatrixAt(i, m.compose(p.set(Math.cos(a) * 0.124, 0.08, Math.sin(a) * 0.124), q, s));
  }
  return ribs;
}

/** Lupa de lente: aro de cromo, cristal frío con brillo, mango de cromo y empuñadura de piedra. */
function buildLens(k: Kit, rig: ThreeNs.Group): ThreeNs.Group {
  const { THREE, own } = k;
  const lens = new THREE.Group();
  const rim = new THREE.Mesh(own(new THREE.TorusGeometry(0.19, 0.022, 10, 56)), k.chrome);
  const glass = new THREE.Mesh(own(new THREE.CircleGeometry(0.185, 40)), own(new THREE.MeshStandardMaterial({
    color: 0xbfeff6, metalness: 0.1, roughness: 0.03, envMap: k.env, envMapIntensity: 2.2, transparent: true, opacity: 0.32, side: THREE.DoubleSide,
  })));
  const shine = new THREE.Mesh(own(new THREE.CircleGeometry(0.17, 32)), light(k, TINT.lens, 0.22, k.glow));
  shine.position.z = 0.004;
  const stem = new THREE.Mesh(own(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 10)), k.chrome);
  stem.position.y = -0.29;
  const grip = new THREE.Mesh(own(new THREE.CylinderGeometry(0.034, 0.03, 0.17, 14)), k.stone);
  grip.position.y = -0.44;
  const knot = new THREE.Mesh(k.bead, k.chrome);
  knot.scale.setScalar(0.034);
  knot.position.y = -0.53;
  lens.add(rim, glass, shine, stem, grip, knot);
  rig.add(lens);
  return lens;
}

/** Luces de efecto: ondas del charco, aro de exploración, choque, destello y aro de espera. */
function buildLights(k: Kit, rig: ThreeNs.Group): Pick<Rig, 'scan' | 'scanMat' | 'waves' | 'waveMats' | 'shock' | 'shockMat' | 'flare' | 'flareMat' | 'wait' | 'waitMat'> {
  const { THREE, own } = k;
  const waveMats = [0, 1, 2].map(() => light(k, TINT.lens, 0));
  const waves = waveMats.map((m) => new THREE.Mesh(k.flatRing, m));
  const scanMat = light(k, TINT.lens, 0);
  const scan = new THREE.Mesh(own(new THREE.TorusGeometry(1, 0.025, 6, 56)), scanMat);
  scan.rotation.x = Math.PI / 2;
  const shockMat = light(k, TINT.ok, 0);
  const shock = new THREE.Mesh(k.flatRing, shockMat);
  const { s: flare, mat: flareMat } = sprite(k, k.flare, 0xffffff, 0);
  const waitMat = light(k, TINT.amber, 0);
  const wait = new THREE.Mesh(own(new THREE.TorusGeometry(1, 0.03, 6, 56)), waitMat);
  rig.add(...waves, scan, shock, flare, wait);
  return { scan, scanMat, waves, waveMats, shock, shockMat, flare, flareMat, wait, waitMat };
}

/**
 * Construye el crisol completo bajo un grupo propio.
 *
 * @param THREE módulo three.
 * @param own registro de recursos (geometrías, materiales y texturas) que se liberan con el conjunto.
 * @returns piezas del Ship it de Goo.
 */
export function buildRig(THREE: Three, own: Own): Rig {
  const k = createKit(THREE, own);
  const rig = new THREE.Group();
  const ticks = buildDish(k, rig);
  return {
    rig,
    ticks,
    ...buildPool(k, rig),
    ...buildDrop(k, rig),
    ...buildShards(k, rig),
    rings: buildRings(k, rig),
    ...buildKnob(k, rig),
    lens: buildLens(k, rig),
    ...buildLights(k, rig),
  };
}
