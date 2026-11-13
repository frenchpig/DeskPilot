/**
 * Torre de sesión del Mundo Bitácora: atalaya de exploradores de tres cuerpos de madera (postes, tablones, tirantes
 * en aspa) sobre un zócalo de piedra con enseres de campamento. Arriba, una plataforma con farol, bandera y marca de
 * aterrizaje; en el cuerpo medio, un tablón de registro con letra a mano. Los tres cuerpos siguen a las piezas base,
 * así que el fallo (que las desplaza) las desarma. Estado: trabajar = farol vivo, faro giratorio, brasas y letra que
 * se escribe; esperar = farol ámbar que respira y «?» en el tablón; fallar = farol rojo errático, humo, bandera caída
 * y tablón tachado; reposo = brasa tenue. `dim` apaga y `active` realza (halo en el suelo).
 */
import type * as ThreeNs from 'three';
import type { TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { geoBuilder, type GeoBuilder } from './world-geo.ts';
import { lanternLevel, rand, towerLook, type TowerLook } from './world-logic.ts';
import { glowTexture, paint, paintLog, toTex, woodTexture } from './world-tex.ts';

type Three = typeof ThreeNs;

const POST = 0x8a6038;
const PLANK = 0x5c3d26;
const BRACE = 0xa07044;
const RING = 0x6e4a2c;
const STONE = [0x5a5e7a, 0x4a4e68, 0x686c8a];
/** Anchos [abajo, arriba] entre centros de postes de cada cuerpo. */
const WIDTHS: readonly (readonly [number, number])[] = [[0.8, 0.7], [0.7, 0.6], [0.6, 0.52]];
/** Posición del farol y del mástil en el sistema local de la plataforma. */
const LANTERN = [0.3, 0.58, -0.3] as const;
const MAST = [-0.3, 0.55, -0.3] as const;
const FLAG_COLS = 6;
const FLAG_LEN = 0.34;
const EMBERS = 10;
const SMOKE = 8;

interface Kit {
  levels: ThreeNs.BufferGeometry[];
  plinths: ThreeNs.BufferGeometry[];
  gallery: ThreeNs.BufferGeometry;
  beam: ThreeNs.BufferGeometry;
  glass: ThreeNs.BufferGeometry;
  quad: ThreeNs.BufferGeometry;
  ground: ThreeNs.BufferGeometry;
  ring: ThreeNs.BufferGeometry;
  decal: ThreeNs.BufferGeometry;
  wood: ThreeNs.MeshLambertMaterial;
  woodDim: ThreeNs.MeshLambertMaterial;
  stone: ThreeNs.MeshLambertMaterial;
  stoneDim: ThreeNs.MeshLambertMaterial;
  embers: ThreeNs.PointsMaterial;
  smoke: ThreeNs.PointsMaterial;
  glowTex: ThreeNs.Texture;
}

let shared: Kit | null = null;

/**
 * Cuerpo de la atalaya: postes en cuña, tablones por las cuatro caras, vigas de remate y tirantes en aspa.
 * La geometría ocupa y ∈ [-0.5, 0.5] para escalarla a la altura del cuerpo.
 */
function levelGeometry(THREE: Three, i: number): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 10 + i);
  const [wb, wt] = WIDTHS[i];
  const hb = wb / 2;
  const ht = wt / 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.beam([sx * hb, -0.5, sz * hb], [sx * ht, 0.5, sz * ht], 0.075, 0.075, POST);
  for (let j = 0; j < 4; j += 1) {
    const f = (j + 0.5) / 4 - 0.5;
    const wide = ((wb - 0.1) / 4) * 0.92;
    for (const s of [-1, 1]) {
      b.beam([f * (wb - 0.1), -0.5, s * (hb - 0.02)], [f * (wt - 0.1), 0.5, s * (ht - 0.02)], wide, 0.035, PLANK);
      b.beam([s * (hb - 0.02), -0.5, f * (wb - 0.1)], [s * (ht - 0.02), 0.5, f * (wt - 0.1)], 0.035, wide, PLANK);
    }
  }
  for (const y of [-0.5, 0.5]) {
    const hw = y < 0 ? hb : ht;
    b.box(hw * 2 + 0.06, 0.12, 0.09, 0, y, hw, RING);
    b.box(hw * 2 + 0.06, 0.12, 0.09, 0, y, -hw, RING);
    b.box(0.09, 0.12, hw * 2 + 0.06, hw, y, 0, RING);
    b.box(0.09, 0.12, hw * 2 + 0.06, -hw, y, 0, RING);
  }
  b.beam([-hb + 0.04, -0.46, hb + 0.02], [ht - 0.04, 0.46, ht + 0.02], 0.05, 0.03, BRACE);
  b.beam([hb - 0.04, -0.46, hb + 0.02], [-ht + 0.04, 0.46, ht + 0.02], 0.05, 0.03, BRACE);
  const flip = i % 2 === 0 ? 1 : -1;
  b.beam([hb + 0.02, -0.46, -flip * (hb - 0.04)], [ht + 0.02, 0.46, flip * (ht - 0.04)], 0.03, 0.05, BRACE);
  b.beam([-hb - 0.02, -0.46, flip * (hb - 0.04)], [-ht - 0.02, 0.46, -flip * (ht - 0.04)], 0.03, 0.05, BRACE);
  b.beam([-hb + 0.04, -0.46, -hb - 0.02], [ht - 0.04, 0.46, -ht - 0.02], 0.05, 0.03, BRACE);
  return b.build({ y0: -0.5, y1: 0.5, lo: 0.74 });
}

/** Rodea la base con piedras y deja el cimiento: `n` piedras alrededor de un cuadrado. */
function footing(b: GeoBuilder, seed: number): void {
  b.box(0.96, 0.1, 0.96, 0, 0, 0, STONE[1]);
  for (let k = 0; k < 11; k += 1) {
    const a = (k / 11) * Math.PI * 2 + rand(seed + k) * 0.4;
    const r = 0.54 + rand(seed + k + 20) * 0.08;
    b.ball(0.08 + rand(seed + k + 40) * 0.06, Math.cos(a) * r, 0.02, Math.sin(a) * r, STONE[k % 3], 0.7, 0);
  }
}

/** Zócalos de piedra con enseres distintos (barril y caja, caja y petate, leña y cuerda). */
function plinthGeometry(THREE: Three, variant: number): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 40 + variant);
  footing(b, variant * 7);
  if (variant === 0) {
    b.cyl(0.12, 0.11, 0.28, 0.5, 0.13, 0.4, 0x7a5030, 10);
    b.cyl(0.125, 0.125, 0.03, 0.5, 0.06, 0.4, 0x3a3a44, 10);
    b.cyl(0.125, 0.125, 0.03, 0.5, 0.2, 0.4, 0x3a3a44, 10);
    b.box(0.2, 0.2, 0.2, -0.52, 0.08, 0.42, 0x8a6038, 0.4);
    b.box(0.13, 0.13, 0.13, -0.5, 0.22, 0.44, 0x9a7048, 0.9);
  } else if (variant === 1) {
    const roll = new THREE.CylinderGeometry(0.075, 0.075, 0.3, 10);
    roll.rotateZ(Math.PI / 2);
    roll.rotateY(0.5);
    roll.translate(0.5, 0.09, 0.44);
    b.custom(roll, 0x2a6a70);
    b.box(0.22, 0.2, 0.22, -0.5, 0.08, 0.44, 0x7a5030, -0.3);
    b.box(0.22, 0.04, 0.22, -0.5, 0.2, 0.44, 0x4a3020, -0.3);
  } else {
    for (let k = 0; k < 3; k += 1) {
      const log = new THREE.CylinderGeometry(0.06, 0.06, 0.34, 8);
      log.rotateZ(Math.PI / 2);
      log.translate(-0.5, 0.06 + (k === 2 ? 0.1 : 0), 0.42 + (k === 1 ? 0.12 : 0) - (k === 2 ? 0.06 : 0));
      b.custom(log, 0x5a3c26);
    }
    const coil = new THREE.TorusGeometry(0.08, 0.025, 6, 12);
    coil.rotateX(Math.PI / 2);
    coil.translate(0.5, 0.05, 0.42);
    b.custom(coil, 0xc9a46a);
  }
  return b.build({ y0: -0.05, y1: 0.3, lo: 0.7 });
}

/** Plataforma superior: tablazón, barandilla, mástil de bandera y poste del farol (origen: centro de la cima). */
function galleryGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 77);
  b.box(0.84, 0.07, 0.84, 0, -0.035, 0, RING);
  for (let j = 0; j < 6; j += 1) b.box(0.122, 0.04, 0.8, (j - 2.5) * 0.128, 0.02, 0, j % 2 === 0 ? 0x9a6a40 : 0x8a5c36);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.beam([sx * 0.3, -0.06, sz * 0.3], [sx * 0.4, 0, sz * 0.4], 0.04, 0.04, BRACE);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.045, 0.2, 0.045, sx * 0.37, 0.14, sz * 0.37, POST);
  for (const y of [0.1, 0.2]) {
    b.box(0.78, 0.028, 0.028, 0, y, 0.37, BRACE);
    b.box(0.028, 0.028, 0.78, 0.37, y, 0, BRACE);
    b.box(0.028, 0.028, 0.78, -0.37, y, 0, BRACE);
    b.box(0.78, 0.028, 0.028, 0, y, -0.37, BRACE);
  }
  b.box(0.045, 0.52, 0.045, LANTERN[0], 0.26, LANTERN[2], POST);
  b.cyl(0.075, 0.05, 0.04, LANTERN[0], 0.52, LANTERN[2], 0x3a3a44, 8);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.014, 0.12, 0.014, LANTERN[0] + sx * 0.055, 0.6, LANTERN[2] + sz * 0.055, 0x3a3a44);
  b.cyl(0.0, 0.11, 0.1, LANTERN[0], 0.71, LANTERN[2], 0x8a5a30, 8);
  b.ball(0.022, LANTERN[0], 0.775, LANTERN[2], 0xe0b44a, 1, 0);
  b.box(0.03, 0.55, 0.03, MAST[0], 0.275, MAST[2], POST);
  b.ball(0.028, MAST[0], 0.57, MAST[2], 0xe0b44a, 1, 0);
  return b.build();
}

/** Haz del faro: cono abierto con el vértice en el origen apuntando a +X, que se apaga hacia el extremo. */
function beamGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const len = 1.5;
  const g = new THREE.ConeGeometry(0.34, len, 14, 1, true);
  g.translate(0, -len / 2, 0);
  g.rotateZ(Math.PI / 2 - 0.16);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const k = 1 - Math.min(1, Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)) / len);
    col.set([k, k, k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Recursos compartidos por todas las torres (geometrías y materiales); se crean una vez. */
function kit(THREE: Three): Kit {
  if (shared) return shared;
  const grain = woodTexture(THREE);
  const lit = (color: number, map: ThreeNs.Texture | null): ThreeNs.MeshLambertMaterial => new THREE.MeshLambertMaterial({ vertexColors: true, color, map });
  const decal = new THREE.CircleGeometry(0.165, 28);
  decal.rotateX(-Math.PI / 2);
  const ringGeo = new THREE.RingGeometry(0.14, 0.17, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const ground = new THREE.PlaneGeometry(1.9, 1.9);
  ground.rotateX(-Math.PI / 2);
  const lens = new THREE.CylinderGeometry(0.05, 0.05, 0.12, 10);
  shared = {
    levels: [0, 1, 2].map((i) => levelGeometry(THREE, i)),
    plinths: [0, 1, 2].map((v) => plinthGeometry(THREE, v)),
    gallery: galleryGeometry(THREE),
    beam: beamGeometry(THREE),
    glass: lens,
    quad: new THREE.PlaneGeometry(1, 1),
    ground,
    ring: ringGeo,
    decal,
    wood: lit(0xffffff, grain),
    woodDim: lit(0x58587a, grain),
    stone: lit(0xffffff, null),
    stoneDim: lit(0x58587a, null),
    embers: new THREE.PointsMaterial({ color: 0xffa040, size: 0.075, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }),
    smoke: new THREE.PointsMaterial({ color: 0x2c2434, size: 0.26, transparent: true, opacity: 0.6, depthWrite: false }),
    glowTex: glowTexture(THREE),
  };
  return shared;
}

/** Bandera de gallardete: tira de `FLAG_COLS` columnas cuyo vértice superior e inferior ondulan. */
function flagGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const n = (FLAG_COLS + 1) * 2;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  const idx: number[] = [];
  for (let i = 0; i < FLAG_COLS; i += 1) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  g.setIndex(idx);
  return g;
}

/** Posiciones iniciales de las brasas y del humo (se reescriben cada fotograma). */
function pointsGeometry(THREE: Three, count: number): ThreeNs.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  return g;
}

/** Brillo relativo del tablón y del halo del suelo según el estado. */
const GROUND_GLOW: Readonly<Record<TowerLook, number>> = { working: 0.5, waiting: 0.34, error: 0.4, idle: 0.14 };

/**
 * Viste la torre de una sesión como atalaya de exploradores.
 *
 * @param args grupo de la torre, piezas base (se ocultan) y registro de recursos.
 * @returns piel con `update` por fotograma.
 */
export function createBitacoraTowerSkin(args: TowerSkinArgs): TowerSkin {
  const { THREE, own, group, segs, cap } = args;
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const k = kit(THREE);
  for (const s of segs) s.visible = false;
  cap.visible = false;

  const variant = Math.abs(Math.floor(group.position.x * 3.1 + group.position.z * 1.7)) % 3;
  const plinth = new THREE.Mesh(own(k.plinths[variant]), own(k.stone));
  group.add(plinth);
  const levels = k.levels.map((g) => {
    const m = new THREE.Mesh(own(g), own(k.wood));
    group.add(m);
    return m;
  });
  own(k.woodDim);
  own(k.stoneDim);

  const gallery = new THREE.Group();
  gallery.add(new THREE.Mesh(own(k.gallery), k.wood));
  group.add(gallery);

  const accentMat = (opacity: number, additive: boolean): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  }));
  const glassMat = own(new THREE.MeshBasicMaterial({ color: 0xffa040 }));
  const glass = new THREE.Mesh(own(k.glass), glassMat);
  glass.position.set(LANTERN[0], 0.585, LANTERN[2]);
  const haloMat = own(new THREE.SpriteMaterial({ map: own(k.glowTex), color: 0xffa040, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  const halo = new THREE.Sprite(haloMat);
  halo.position.copy(glass.position);
  const beamMat = own(new THREE.MeshBasicMaterial({ color: 0xffa040, vertexColors: true, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const beamPivot = new THREE.Group();
  beamPivot.position.copy(glass.position);
  beamPivot.add(new THREE.Mesh(own(k.beam), beamMat));
  const decalMat = accentMat(0.55, true);
  const decal = new THREE.Mesh(own(k.decal), decalMat);
  decal.position.y = 0.043;
  const ringMat = own(new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
  const ring = new THREE.Mesh(own(k.ring), ringMat);
  const emberGeo = own(pointsGeometry(THREE, EMBERS));
  const emberPts = new THREE.Points(emberGeo, own(k.embers));
  const smokeGeo = own(pointsGeometry(THREE, SMOKE));
  const smokePts = new THREE.Points(smokeGeo, own(k.smoke));
  emberPts.frustumCulled = false;
  smokePts.frustumCulled = false;
  gallery.add(glass, halo, beamPivot, decal, emberPts, smokePts);

  const flagGeo = own(flagGeometry(THREE));
  const flagMat = own(new THREE.MeshBasicMaterial({ color: 0xffa040, vertexColors: true, side: THREE.DoubleSide }));
  const flagPivot = new THREE.Group();
  flagPivot.position.set(MAST[0] - 0.012, MAST[1] + 0.02, MAST[2]);
  flagPivot.add(new THREE.Mesh(flagGeo, flagMat));
  gallery.add(flagPivot);

  const ground = new THREE.Mesh(own(k.ground), accentMat(0.3, true));
  (ground.material as ThreeNs.MeshBasicMaterial).map = own(k.glowTex);
  ground.position.y = 0.012;
  ring.position.y = 0.016;
  group.add(ground, ring);

  const log = paint(64, 80);
  const logTex = own(toTex(THREE, log.cv));
  const logMat = own(new THREE.MeshBasicMaterial({ map: logTex, alphaTest: 0.3, color: 0xffffff }));
  const board = new THREE.Mesh(own(k.quad), logMat);
  group.add(board);

  let logKey = -1;
  let wasDim = false;
  const tint = new THREE.Color();

  /** Repinta el tablón solo si cambió el estado o el paso de escritura. */
  const repaintLog = (look: TowerLook, step: number, seed: number, accent: number): void => {
    const key = { error: 1, working: 2, waiting: 3, idle: 4 }[look] * 1_000_000 + (look === 'working' ? step : 0);
    if (key === logKey) return;
    logKey = key;
    paintLog(log.g, { look, step, seed, accent: `#${accent.toString(16).padStart(6, '0')}` });
    logTex.needsUpdate = true;
  };

  /** Ondula el gallardete: cae y se acorta al fallar, ondea rápido al trabajar. */
  const waveFlag = (t: number, look: TowerLook, seed: number, level: number): void => {
    const pos = flagGeo.getAttribute('position');
    const col = flagGeo.getAttribute('color');
    const speed = calm ? 0 : look === 'working' ? 9 : look === 'error' ? 3 : 2.2;
    const amp = look === 'error' ? 0.09 : look === 'working' ? 0.075 : 0.05;
    const len = look === 'error' ? FLAG_LEN * 0.62 : FLAG_LEN;
    flagPivot.rotation.z += ((look === 'error' ? 1.25 : 0) - flagPivot.rotation.z) * 0.12;
    for (let i = 0; i <= FLAG_COLS; i += 1) {
      const u = i / FLAG_COLS;
      const hh = 0.075 * (1 - 0.78 * u);
      const wave = Math.sin(t * speed - u * 4.6 + seed) * amp * u;
      const z = Math.sin(t * speed * 0.8 - u * 3.2 + seed * 2) * amp * u * 1.4;
      pos.setXYZ(2 * i, -u * len, wave + hh, z);
      pos.setXYZ(2 * i + 1, -u * len, wave - hh, z);
      const shade = (0.82 + 0.18 * Math.cos(t * speed - u * 4.6 + seed)) * (0.4 + 0.6 * Math.min(1, level));
      col.setXYZ(2 * i, shade, shade, shade);
      col.setXYZ(2 * i + 1, shade * 0.78, shade * 0.78, shade * 0.78);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  };

  /** Mueve brasas (suben y se dispersan) o humo (sube y se ensancha) alrededor del farol. */
  const drift = (geo: ThreeNs.BufferGeometry, n: number, t: number, seed: number, rise: number, spread: number, period: number): void => {
    const pos = geo.getAttribute('position');
    for (let i = 0; i < n; i += 1) {
      const life = (t / period + rand(i * 1.7 + seed)) % 1;
      const a = rand(i + seed * 3) * 6.283 + life * 2;
      pos.setXYZ(i, LANTERN[0] + Math.cos(a) * spread * life, LANTERN[1] + 0.06 + life * rise, LANTERN[2] + Math.sin(a) * spread * life);
    }
    pos.needsUpdate = true;
  };

  return {
    update(p) {
      const look = towerLook(p);
      const seed = p.seed;
      for (let i = 0; i < 3; i += 1) {
        const s = segs[i];
        levels[i].position.copy(s.position);
        levels[i].rotation.z = s.rotation.z;
        levels[i].scale.set(1, s.scale.y, 1);
      }
      const top = segs[2];
      gallery.position.set(top.position.x, top.position.y + top.scale.y / 2, top.position.z);
      gallery.rotation.z = top.rotation.z;

      if (p.dim !== wasDim) {
        wasDim = p.dim;
        for (const l of levels) l.material = p.dim ? k.woodDim : k.wood;
        (gallery.children[0] as ThreeNs.Mesh).material = p.dim ? k.woodDim : k.wood;
        plinth.material = p.dim ? k.stoneDim : k.stone;
      }

      const level = lanternLevel(p, p.t, seed, calm);
      tint.setHex(p.accent);
      glassMat.color.copy(tint).multiplyScalar(0.3 + 0.7 * Math.min(1, level));
      haloMat.color.copy(tint);
      haloMat.opacity = Math.min(1, 0.6 * level);
      halo.scale.setScalar(0.5 + 0.45 * level);
      beamMat.color.copy(tint);
      decalMat.color.copy(tint);
      decalMat.opacity = 0.18 + 0.4 * Math.min(1, level);
      ringMat.color.copy(tint);
      ringMat.opacity = p.active && !p.dim ? 0.55 + (calm ? 0 : 0.2 * Math.sin(p.t * 3)) : 0;
      ring.visible = ringMat.opacity > 0;
      const groundMat = ground.material as ThreeNs.MeshBasicMaterial;
      groundMat.color.copy(tint);
      groundMat.opacity = GROUND_GLOW[look] * Math.min(1.3, level) * (p.active ? 1.35 : 1) * (p.dim ? 0.5 : 1);

      const shining = look === 'working' && !p.dim;
      beamPivot.visible = shining;
      if (shining) {
        beamPivot.rotation.y = calm ? 0.7 : p.t * 1.5 + seed;
        beamMat.opacity = calm ? 0.16 : 0.16 + 0.05 * Math.sin(p.t * 5);
      }
      emberPts.visible = shining && !calm;
      if (emberPts.visible) drift(emberGeo, EMBERS, p.t, seed, 0.75, 0.22, 1.7);
      smokePts.visible = look === 'error';
      if (smokePts.visible) drift(smokeGeo, SMOKE, calm ? 0 : p.t, seed + 9, 0.8, 0.3, 3.4);

      waveFlag(p.t, look, seed, level);

      const bodyH = Math.max(0.2, segs[1].scale.y);
      const bh = Math.min(0.46, Math.max(0.24, bodyH * 0.92));
      board.scale.set(bh * 0.8, bh, 1);
      board.position.set(segs[1].position.x, segs[1].position.y, segs[1].position.z + 0.375);
      board.rotation.z = segs[1].rotation.z;
      const step = shining && !calm ? Math.floor(p.t * 6 + seed * 5) : 0;
      repaintLog(look, step, Math.floor(Math.abs(seed) * 10), p.accent);
      logMat.color.setHex(p.dim ? 0x5a5a72 : 0xffffff).multiplyScalar(look === 'working' ? 1.05 : 0.92);
    },
  };
}
