/**
 * Formas del Mundo Unix (FSN): una ciudad de datos nocturna. Torres-servidor con ventanas que escanean, el kernel como
 * obelisco con anillos en órbita, cables de luz con datos fluyendo, cielo con estrellas, aurora y horizonte de rascacielos.
 * Todo procedural (canvas, instancias y puntos aditivos), sin recursos externos ni posprocesado.
 */
import type * as ThreeNs from 'three';
import type { WorldPalette } from './world-palette.ts';

type Three = typeof ThreeNs;
type Own = <T extends { dispose(): void }>(o: T) => T;

/** Pseudoaleatorio determinista en [0,1) (escenas reproducibles, sin `Math.random`). */
function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** Lienzo 2D del tamaño dado. */
function paint(w: number, h: number): { cv: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (!g) throw new Error('canvas 2d no disponible');
  return { cv, g };
}

/** Textura repetible a partir de un lienzo. */
function sheet(THREE: Three, cv: HTMLCanvasElement, srgb = true): ThreeNs.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Cuadrícula de datos: losa oscura con trama fina (color) y rejilla luminosa (emisivo). */
function gridTextures(THREE: Three, own: Own, pal: WorldPalette): { color: ThreeNs.CanvasTexture; glow: ThreeNs.CanvasTexture } {
  const n = 256;
  const base = paint(n, n);
  base.g.fillStyle = '#050a1c';
  base.g.fillRect(0, 0, n, n);
  for (let i = 0; i < 260; i += 1) {
    base.g.fillStyle = `rgba(${40 + rand(i) * 30},${70 + rand(i + 5) * 40},${150 + rand(i + 9) * 60},${0.04 + rand(i + 2) * 0.08})`;
    base.g.fillRect(rand(i + 31) * n, rand(i + 63) * n, 2 + rand(i + 7) * 14, 2 + rand(i + 8) * 14);
  }
  const glow = paint(n, n);
  glow.g.fillStyle = '#000';
  glow.g.fillRect(0, 0, n, n);
  const line = (at: number, width: number, alpha: number, color: string): void => {
    glow.g.fillStyle = color;
    glow.g.globalAlpha = alpha;
    glow.g.fillRect(at - width / 2, 0, width, n);
    glow.g.fillRect(0, at - width / 2, n, width);
  };
  const minor = hex(pal.gridMinor);
  const major = hex(pal.gridMajor);
  for (let k = 1; k < 4; k += 1) line(k * (n / 4), 1, 0.9, minor);
  for (const at of [0, n]) line(at, 8, 0.28, major);
  for (const at of [0, n]) line(at, 2.5, 1, major);
  glow.g.globalAlpha = 1;
  for (let k = 0; k < 4; k += 1) {
    for (let j = 0; j < 4; j += 1) {
      glow.g.fillStyle = major;
      glow.g.fillRect(k * (n / 4) - 3, j * (n / 4) - 3, 6, 6);
    }
  }
  return { color: own(sheet(THREE, base.cv)), glow: own(sheet(THREE, glow.cv)) };
}

/** Fachada de servidor: paneles con ranuras (color) y diodos encendidos en grises (emisivo, se tiñen por estado). */
function facadeTextures(THREE: Three, own: Own): { color: ThreeNs.CanvasTexture; glow: ThreeNs.CanvasTexture } {
  const w = 64;
  const h = 128;
  const cols = 4;
  const rows = 16;
  const cw = w / cols;
  const ch = h / rows;
  const base = paint(w, h);
  base.g.fillStyle = '#12224d';
  base.g.fillRect(0, 0, w, h);
  const glow = paint(w, h);
  glow.g.fillStyle = '#000';
  glow.g.fillRect(0, 0, w, h);
  for (let r = 0; r < rows; r += 1) {
    base.g.fillStyle = r % 4 === 0 ? '#0b1736' : '#1a2e66';
    base.g.fillRect(0, r * ch, w, 1);
    for (let c = 0; c < cols; c += 1) {
      const i = r * cols + c;
      base.g.fillStyle = '#0a1330';
      base.g.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);
      base.g.fillStyle = 'rgba(120,160,255,0.18)';
      base.g.fillRect(c * cw + 2, r * ch + 2, cw - 4, 1);
      const lit = rand(i + 11) > 0.38;
      if (!lit) continue;
      const level = 150 + Math.floor(rand(i + 3) * 105);
      glow.g.fillStyle = `rgb(${level},${level},${level})`;
      glow.g.fillRect(c * cw + 3, r * ch + 3, cw - 6, ch - 6);
    }
  }
  return { color: own(sheet(THREE, base.cv)), glow: own(sheet(THREE, glow.cv)) };
}

/** Cielo nocturno: del negro azulado del cénit a un horizonte violeta-índigo que enlaza con la niebla. */
function skyTexture(THREE: Three, horizon: number): ThreeNs.CanvasTexture {
  const { cv, g } = paint(4, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#01030c');
  grad.addColorStop(0.45, '#071336');
  grad.addColorStop(0.8, '#14246a');
  grad.addColorStop(1, hex(horizon));
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Cortina de aurora: franjas verticales de altura irregular con degradado verde-cian-violeta. */
function auroraTexture(THREE: Three): ThreeNs.CanvasTexture {
  const w = 512;
  const h = 128;
  const { cv, g } = paint(w, h);
  for (let x = 0; x < w; x += 1) {
    const wave = 0.5 + 0.5 * Math.sin(x * 0.045) * Math.sin(x * 0.013 + 1.3);
    const top = h * (0.12 + 0.5 * (1 - wave) * (0.5 + 0.5 * rand(Math.floor(x / 6))));
    const grad = g.createLinearGradient(0, top, 0, h);
    grad.addColorStop(0, 'rgba(120,80,255,0)');
    grad.addColorStop(0.35, `rgba(70,${190 + Math.floor(wave * 60)},230,${0.35 + 0.3 * wave})`);
    grad.addColorStop(1, 'rgba(40,255,170,0)');
    g.fillStyle = grad;
    g.fillRect(x, top, 1, h - top);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Ventanas del horizonte: puntos cian, violetas y ámbar sobre fondo casi negro. */
function skylineTexture(THREE: Three): ThreeNs.CanvasTexture {
  const w = 32;
  const h = 64;
  const { cv, g } = paint(w, h);
  g.fillStyle = '#04081a';
  g.fillRect(0, 0, w, h);
  const colors = ['#59d8ff', '#8e7bff', '#ffb36b', '#59d8ff'];
  for (let r = 0; r < 16; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      const i = r * 4 + c;
      if (rand(i + 77) < 0.5) continue;
      g.fillStyle = colors[Math.floor(rand(i + 13) * colors.length)];
      g.globalAlpha = 0.45 + rand(i + 21) * 0.5;
      g.fillRect(c * 8 + 2, r * 4 + 1, 4, 2);
    }
  }
  return sheet(THREE, cv);
}

/** Trazo de datos para los cables: pulsos brillantes con cola sobre fondo transparente. */
function flowTexture(THREE: Three): ThreeNs.CanvasTexture {
  const w = 128;
  const { cv, g } = paint(w, 8);
  g.fillStyle = 'rgba(255,255,255,0.10)';
  g.fillRect(0, 0, w, 8);
  const grad = g.createLinearGradient(0, 0, w * 0.55, 0);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.85, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = grad;
  g.fillRect(0, 0, w * 0.55, 8);
  const tex = sheet(THREE, cv);
  tex.anisotropy = 8;
  return tex;
}

/** Círculo difuso para los puntos de luz (estrellas, motas). */
function spriteTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(32, 32);
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(cv);
}

/** Datos crudos de una cinta de luz sobre un camino. */
export interface Ribbon {
  positions: number[];
  uvs: number[];
  indices: number[];
}

/**
 * Convierte un camino ortogonal en una cinta plana con coordenada `u` acumulada (para que los datos fluyan en continuo).
 *
 * @param paths caminos en pares [x, z].
 * @param width ancho de la cinta.
 * @param y altura sobre el suelo.
 * @param tile longitud del suelo que ocupa una repetición de la textura.
 * @returns posiciones, UV e índices de los cuadriláteros (cada tramo se alarga medio ancho para cerrar las esquinas).
 */
export function ribbonGeometry(paths: readonly (readonly [number, number][])[], width: number, y: number, tile: number): Ribbon {
  const out: Ribbon = { positions: [], uvs: [], indices: [] };
  const half = width / 2;
  for (const pts of paths) {
    let run = 0;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 1e-6) continue;
      const dx = (x1 - x0) / len;
      const dz = (z1 - z0) / len;
      const ax = x0 - dx * half;
      const az = z0 - dz * half;
      const bx = x1 + dx * half;
      const bz = z1 + dz * half;
      const nx = -dz * half;
      const nz = dx * half;
      const base = out.positions.length / 3;
      out.positions.push(ax + nx, y, az + nz, ax - nx, y, az - nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz);
      const u0 = (run - half) / tile;
      const u1 = (run + len + half) / tile;
      out.uvs.push(u0, 0, u0, 1, u1, 0, u1, 1);
      out.indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      run += len;
    }
  }
  return out;
}

/** Contexto de movimiento que modula el ambiente en cada fotograma. */
export interface FsnCtx {
  /** Torres trabajando ahora mismo. */
  busy: number;
  /** La torre activa está en fallo. */
  error: boolean;
  /** `prefers-reduced-motion`: todo queda en reposo. */
  calm: boolean;
}

/** Decorado que vive toda la escena: cielo, estrellas, aurora, horizonte, motas, onda de escaneo y luz del foco. */
export interface FsnAtmosphere {
  /** Luz de acento que sigue a la torre activa. */
  light: ThreeNs.PointLight;
  /** Centro de la onda de escaneo (el kernel). */
  setCenter(x: number, z: number): void;
  frame(dt: number, t: number, ctx: FsnCtx): void;
}

const MOTES = 260;
const STARS = 700;
const BUILDINGS = 70;

/**
 * Crea la atmósfera del Mundo Unix.
 *
 * @param scene escena (se le pone el fondo en degradado).
 * @param parent grupo al que se añade el decorado.
 * @param floorMat material del suelo (recibe la cuadrícula de datos).
 */
export function createFsnAtmosphere(
  THREE: Three,
  scene: ThreeNs.Scene,
  parent: ThreeNs.Object3D,
  own: Own,
  pal: WorldPalette,
  floorMat: ThreeNs.MeshLambertMaterial,
): FsnAtmosphere {
  scene.background = own(skyTexture(THREE, pal.clear));
  const grid = gridTextures(THREE, own, pal);
  floorMat.map = grid.color;
  floorMat.emissiveMap = grid.glow;
  floorMat.emissive = new THREE.Color(0xffffff);
  floorMat.emissiveIntensity = 0.85;
  for (const tex of [grid.color, grid.glow]) tex.repeat.set(55, 55);
  floorMat.needsUpdate = true;

  const sprite = own(spriteTexture(THREE));
  const root = new THREE.Group();
  parent.add(root);

  const starPos = new Float32Array(STARS * 3);
  const starCol = new Float32Array(STARS * 3);
  const tint = new THREE.Color();
  for (let i = 0; i < STARS; i += 1) {
    const a = rand(i + 1) * Math.PI * 2;
    const el = 0.08 + rand(i + 2) * 1.35;
    starPos.set([Math.cos(a) * Math.cos(el) * 135, Math.sin(el) * 135, Math.sin(a) * Math.cos(el) * 135], i * 3);
    tint.setHSL(0.55 + rand(i + 3) * 0.15, 0.6, 0.6 + rand(i + 4) * 0.4);
    starCol.set([tint.r, tint.g, tint.b], i * 3);
  }
  const starGeo = own(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  const starMat = own(new THREE.PointsMaterial({
    size: 2.6, sizeAttenuation: false, map: sprite, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, fog: false,
  }));
  root.add(new THREE.Points(starGeo, starMat));

  const auroraMat = own(new THREE.MeshBasicMaterial({
    map: own(auroraTexture(THREE)), transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide, fog: false,
  }));
  const aurora = new THREE.Mesh(own(new THREE.CylinderGeometry(118, 118, 46, 48, 1, true)), auroraMat);
  aurora.position.y = 22;
  root.add(aurora);

  const skyline = new THREE.InstancedMesh(
    own(new THREE.BoxGeometry(1, 1, 1)),
    own(new THREE.MeshBasicMaterial({ map: own(skylineTexture(THREE)), color: 0xffffff })),
    BUILDINGS,
  );
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const beacons: number[] = [];
  for (let i = 0; i < BUILDINGS; i += 1) {
    const a = (i / BUILDINGS) * Math.PI * 2 + rand(i + 5) * 0.08;
    const r = 78 + rand(i + 9) * 22;
    const w = 3 + rand(i + 3) * 5;
    const h = 6 + Math.pow(rand(i + 1), 2) * 30;
    quat.setFromAxisAngle(up, -a);
    skyline.setMatrixAt(i, m4.compose(pos.set(Math.cos(a) * r, h / 2 - 0.5, Math.sin(a) * r), quat, scl.set(w, h, w * (0.8 + rand(i + 4) * 0.6))));
    skyline.setColorAt(i, tint.setHSL(0.58 + rand(i + 6) * 0.12, 0.55, 0.42 + rand(i + 7) * 0.3));
    if (h > 22) beacons.push(Math.cos(a) * r, h, Math.sin(a) * r);
  }
  skyline.frustumCulled = false;
  root.add(skyline);
  const beaconGeo = own(new THREE.BufferGeometry());
  beaconGeo.setAttribute('position', new THREE.Float32BufferAttribute(beacons, 3));
  const beaconMat = own(new THREE.PointsMaterial({
    size: 7, sizeAttenuation: false, map: sprite, color: 0xff5a6e, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }));
  root.add(new THREE.Points(beaconGeo, beaconMat));

  const motePos = new Float32Array(MOTES * 3);
  const moteSeed = new Float32Array(MOTES * 3);
  for (let i = 0; i < MOTES; i += 1) {
    moteSeed.set([rand(i + 21) * 52 - 26, rand(i + 22) * 9, rand(i + 23) * 40 - 22], i * 3);
  }
  const moteGeo = own(new THREE.BufferGeometry());
  const moteAttr = new THREE.BufferAttribute(motePos, 3);
  moteGeo.setAttribute('position', moteAttr);
  const moteMat = own(new THREE.PointsMaterial({
    size: 0.16, map: sprite, color: pal.path, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.frustumCulled = false;
  root.add(motes);

  const waveMat = own(new THREE.MeshBasicMaterial({ color: pal.wire, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const wave = new THREE.Mesh(own(new THREE.RingGeometry(0.97, 1, 128)), waveMat);
  wave.rotation.x = -Math.PI / 2;
  wave.position.y = 0.04;
  root.add(wave);

  const streakMat = own(new THREE.MeshBasicMaterial({ color: 0xcfeaff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  const streak = new THREE.Mesh(own(new THREE.PlaneGeometry(14, 0.12)), streakMat);
  root.add(streak);

  const light = new THREE.PointLight(pal.wire, 0, 11, 1.4);
  light.position.set(0, 1.6, 0);
  parent.add(light);

  const accent = new THREE.Color(pal.packet);
  const accentError = new THREE.Color(pal.moodAccent.error);
  const center = { x: 0, z: 0 };
  let nextStreak = 6;
  let streakAt = -99;

  return {
    light,
    setCenter(x, z) {
      center.x = x;
      center.z = z;
    },
    frame(dt, t, ctx) {
      const drive = ctx.calm ? 0 : 0.35 + Math.min(1, ctx.busy / 3) * 0.9;
      const flow = ctx.calm ? 0 : t;
      aurora.rotation.y = flow * 0.012;
      auroraMat.opacity = 0.3 + 0.12 * Math.sin(flow * 0.25);
      starMat.opacity = ctx.calm ? 0.85 : 0.7 + 0.2 * Math.sin(t * 0.9);
      beaconMat.opacity = ctx.calm ? 0.9 : Math.sin(t * 2.2) > 0 ? 1 : 0.15;

      for (let i = 0; i < MOTES; i += 1) {
        const sx = moteSeed[i * 3];
        const sy = moteSeed[i * 3 + 1];
        const sz = moteSeed[i * 3 + 2];
        const rise = (sy + flow * (0.12 + rand(i) * 0.25) * drive * 2) % 9;
        motePos[i * 3] = sx + Math.sin(flow * 0.3 + i) * 0.4;
        motePos[i * 3 + 1] = 0.1 + rise;
        motePos[i * 3 + 2] = sz + Math.cos(flow * 0.25 + i * 1.7) * 0.4;
      }
      moteAttr.needsUpdate = true;
      moteMat.color.copy(ctx.error ? accentError : accent);
      moteMat.opacity = 0.5 + 0.3 * Math.min(1, drive);

      if (!ctx.calm) {
        const cycle = (t % 7) / 7;
        wave.position.set(center.x, 0.04, center.z);
        wave.scale.setScalar(0.5 + cycle * 60);
        waveMat.opacity = 0.5 * (1 - cycle) * (1 - cycle);
        waveMat.color.set(ctx.error ? pal.gridErrorMajor : pal.wire);
        if (t > nextStreak) {
          streakAt = t;
          nextStreak = t + 9 + rand(Math.floor(t)) * 14;
          streak.position.set(-40 + rand(Math.floor(t) + 2) * 80, 55 + rand(Math.floor(t) + 3) * 25, -90);
          streak.rotation.z = -0.35;
        }
        const k = (t - streakAt) / 0.9;
        streakMat.opacity = k >= 0 && k < 1 ? 0.9 * (1 - k) : 0;
        if (k >= 0 && k < 1) streak.position.x += dt * 90;
      } else {
        waveMat.opacity = 0;
        streakMat.opacity = 0;
      }
    },
  };
}

/** Piezas del Mundo Unix creadas con el árbol (se liberan al reconstruirlo). */
export interface FsnKit {
  boxGeo: ThreeNs.BufferGeometry;
  edgeGeo: ThreeNs.BufferGeometry;
  ringGeo: ThreeNs.BufferGeometry;
  torusGeo: ThreeNs.BufferGeometry;
  beamGeo: ThreeNs.BufferGeometry;
  sphereGeo: ThreeNs.BufferGeometry;
  coneGeo: ThreeNs.BufferGeometry;
  cylGeo: ThreeNs.BufferGeometry;
  facade: { color: ThreeNs.CanvasTexture; glow: ThreeNs.CanvasTexture };
  flow: ThreeNs.CanvasTexture;
}

/** Geometrías y texturas compartidas por torres, kernel, losas y cables (viven con la escena). */
export function createFsnKit(THREE: Three, own: Own): FsnKit {
  const boxGeo = own(new THREE.BoxGeometry(1, 1, 1));
  return {
    boxGeo,
    edgeGeo: own(new THREE.EdgesGeometry(boxGeo)),
    ringGeo: own(new THREE.RingGeometry(0.74, 0.9, 48)),
    torusGeo: own(new THREE.TorusGeometry(1, 0.014, 6, 72)),
    beamGeo: own(new THREE.CylinderGeometry(0.2, 0.2, 1, 16, 1, true)),
    sphereGeo: own(new THREE.SphereGeometry(1, 12, 10)),
    coneGeo: own(new THREE.ConeGeometry(1, 1, 4)),
    cylGeo: own(new THREE.CylinderGeometry(1, 1, 1, 10)),
    facade: facadeTextures(THREE, own),
    flow: own(flowTexture(THREE)),
  };
}

const additive = (THREE: Three, color: number, opacity: number, extra: ThreeNs.MeshBasicMaterialParameters = {}): ThreeNs.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, ...extra });

/** Estado de una torre en el fotograma. */
export interface TowerPulse {
  /** Altura actual del cuerpo (sin base). */
  h: number;
  dt: number;
  t: number;
  working: boolean;
  waiting: boolean;
  broken: boolean;
  active: boolean;
  /** Atenuada porque otra torre tiene el foco. */
  dim: boolean;
  /** Color de acento del estado. */
  accent: number;
  /** Parte de la torre para desfasar animaciones. */
  seed: number;
}

/** Cobertura de una torre: ventanas que escanean, halo, antena, anillo de escaneo y haz de selección. */
export interface FsnTowerSkin {
  group: ThreeNs.Group;
  update(p: TowerPulse): void;
}

/**
 * Viste una torre: asigna fachada con diodos a su material y añade halo, antena, anillo de escaneo y haz.
 *
 * @param own registra recursos en el árbol (se liberan al reconstruirlo).
 * @param bodyMat material del cuerpo (Lambert); recibe color, emisivo y texturas propias.
 */
export function createFsnTowerSkin(THREE: Three, kit: FsnKit, own: Own, bodyMat: ThreeNs.MeshLambertMaterial): FsnTowerSkin {
  const color = own(kit.facade.color.clone());
  const glow = own(kit.facade.glow.clone());
  color.needsUpdate = true;
  glow.needsUpdate = true;
  bodyMat.map = color;
  bodyMat.emissiveMap = glow;
  bodyMat.emissive = new THREE.Color(0x45d0ff);
  bodyMat.needsUpdate = true;

  const group = new THREE.Group();
  const haloMat = own(additive(THREE, 0x45d0ff, 0.3));
  const halo = new THREE.Mesh(kit.ringGeo, haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.03;
  const scanMat = own(additive(THREE, 0x9fe8ff, 0.8));
  const scan = new THREE.Mesh(kit.torusGeo, scanMat);
  scan.rotation.x = Math.PI / 2;
  scan.scale.setScalar(0.62);
  const mastMat = own(new THREE.MeshBasicMaterial({ color: 0x9fb4e8 }));
  const mast = new THREE.Mesh(kit.cylGeo, mastMat);
  mast.scale.set(0.012, 0.5, 0.012);
  const tipMat = own(additive(THREE, 0x45d0ff, 1));
  const tip = new THREE.Mesh(kit.sphereGeo, tipMat);
  const tipGlowMat = own(additive(THREE, 0x45d0ff, 0.28));
  const tipGlow = new THREE.Mesh(kit.sphereGeo, tipGlowMat);
  const beamMat = own(additive(THREE, 0x45d0ff, 0.1));
  const beam = new THREE.Mesh(kit.beamGeo, beamMat);
  beam.scale.set(1.2, 8, 1.2);
  beam.position.y = 4;
  group.add(halo, scan, mast, tip, tipGlow, beam);
  const tmp = new THREE.Color();
  const white = new THREE.Color(0xffffff);

  return {
    group,
    update(p) {
      const lit = p.dim ? 0.35 : 1;
      const blink = p.waiting ? (Math.sin(p.t * 4 + p.seed) > 0 ? 1 : 0.25) : 1;
      const flicker = p.broken ? 0.55 + 0.45 * Math.sin(p.t * 37 + p.seed * 3) : 1;
      const pulse = p.working ? 0.85 + 0.35 * Math.sin(p.t * 6 + p.seed) : 0.55 + 0.1 * Math.sin(p.t * 0.9 + p.seed);
      bodyMat.emissive.set(p.accent);
      bodyMat.emissiveIntensity = pulse * blink * flicker * lit * (p.active ? 1.35 : 1);
      const sh = p.h / 3;
      color.repeat.set(1.4, Math.max(0.3, sh * 1.6));
      glow.repeat.copy(color.repeat);
      if (p.working && p.dt > 0) glow.offset.y -= p.dt * 0.9;

      tmp.set(p.accent);
      haloMat.color.copy(tmp);
      haloMat.opacity = (p.working ? 0.55 + 0.3 * Math.sin(p.t * 5 + p.seed) : p.active ? 0.5 : 0.22) * lit;
      halo.scale.setScalar(1 + (p.working ? 0.14 * Math.abs(Math.sin(p.t * 3 + p.seed)) : 0.03 * Math.sin(p.t + p.seed)));

      scan.visible = p.working;
      if (p.working) {
        const u = (p.t * 0.55 + p.seed * 0.13) % 1;
        scan.position.y = 0.05 + u * p.h;
        scan.scale.setScalar(0.5 - 0.05 * Math.sin(u * Math.PI));
        scanMat.opacity = 0.8 * Math.sin(u * Math.PI);
        scanMat.color.copy(tmp).lerp(white, 0.45);
      }

      const top = p.h + 0.1;
      mast.position.y = top + 0.25;
      tip.position.y = top + 0.52;
      tipGlow.position.y = top + 0.52;
      const beat = p.working ? 0.5 + 0.5 * Math.sin(p.t * 9 + p.seed) : p.active ? 0.8 : 0.3 + 0.2 * Math.sin(p.t * 1.6 + p.seed);
      tip.scale.setScalar(0.045 + 0.02 * beat);
      tipGlow.scale.setScalar(0.12 + 0.1 * beat);
      tipMat.color.copy(tmp);
      tipGlowMat.color.copy(tmp);
      tipGlowMat.opacity = 0.18 + 0.2 * beat;
      beam.visible = p.active;
      beamMat.color.copy(tmp);
      beamMat.opacity = 0.07 + 0.04 * Math.sin(p.t * 2.4);
    },
  };
}

/** Kernel «/»: obelisco de cristal sobre dos escalones, anillos en órbita y un haz que sube al cielo. */
export interface FsnRoot {
  frame(t: number, busy: number, error: boolean, calm: boolean): void;
}

/**
 * Construye el kernel del Mundo Unix.
 *
 * @param group grupo del árbol al que se añade.
 * @param own registra recursos en el árbol.
 */
export function buildFsnRoot(THREE: Three, kit: FsnKit, group: ThreeNs.Group, own: Own, pal: WorldPalette, x: number, z: number): FsnRoot {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  group.add(root);
  const stepMat = own(new THREE.MeshLambertMaterial({ color: pal.rootSlab }));
  const edgeMat = own(new THREE.LineBasicMaterial({ color: pal.edgeSoft, transparent: true, opacity: 0.85 }));
  const steps: [number, number][] = [[1.9, 0.1], [1.35, 0.1]];
  let y = 0;
  for (const [w, h] of steps) {
    const m = new THREE.Mesh(kit.boxGeo, stepMat);
    m.scale.set(w, h, w);
    m.position.y = y + h / 2;
    const e = new THREE.LineSegments(kit.edgeGeo, edgeMat);
    e.scale.copy(m.scale);
    e.position.copy(m.position);
    root.add(m, e);
    y += h;
  }
  const bodyMat = own(new THREE.MeshLambertMaterial({ color: 0x0c1c4e, emissive: pal.cap.busy, emissiveIntensity: 0.8 }));
  const color = own(kit.facade.color.clone());
  const glow = own(kit.facade.glow.clone());
  color.needsUpdate = true;
  glow.needsUpdate = true;
  color.repeat.set(1, 2.4);
  glow.repeat.set(1, 2.4);
  bodyMat.map = color;
  bodyMat.emissiveMap = glow;
  const obelisk = new THREE.Mesh(kit.boxGeo, bodyMat);
  obelisk.scale.set(0.5, 1.5, 0.5);
  obelisk.position.y = y + 0.75;
  const capMat = own(additive(THREE, 0xdff8ff, 1));
  const tipMesh = new THREE.Mesh(kit.coneGeo, capMat);
  tipMesh.scale.set(0.34, 0.45, 0.34);
  tipMesh.rotation.y = Math.PI / 4;
  tipMesh.position.y = y + 1.5 + 0.22;
  root.add(obelisk, tipMesh);

  const ringMats = [0.7, 0.95, 1.2].map((_r, i) => own(additive(THREE, i === 1 ? pal.path : pal.cap.busy, 0.75 - i * 0.12)));
  const rings = [0.7, 0.95, 1.2].map((r, i) => {
    const ring = new THREE.Mesh(kit.torusGeo, ringMats[i]);
    ring.scale.setScalar(r);
    ring.position.y = y + 0.55 + i * 0.3;
    root.add(ring);
    return ring;
  });
  const beamMat = own(additive(THREE, pal.cap.busy, 0.16));
  const beam = new THREE.Mesh(kit.beamGeo, beamMat);
  beam.scale.set(0.9, 24, 0.9);
  beam.position.y = 12;
  root.add(beam);
  const haloMat = own(additive(THREE, pal.cap.busy, 0.32));
  const halo = new THREE.Mesh(kit.ringGeo, haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.scale.setScalar(1.45);
  halo.position.y = 0.02;
  root.add(halo);
  const tmp = new THREE.Color();

  return {
    frame(t, busy, error, calm) {
      const k = calm ? 0 : 1;
      rings.forEach((r, i) => {
        r.rotation.x = Math.PI / 2 + Math.sin(t * k * (0.5 + i * 0.2) + i) * 0.5;
        r.rotation.y = t * k * (0.6 + i * 0.25) * (i % 2 ? -1 : 1);
        r.position.y = y + 0.55 + i * 0.3 + 0.08 * Math.sin(t * k * 1.3 + i * 2);
      });
      obelisk.rotation.y = t * k * 0.12;
      tipMesh.rotation.y = Math.PI / 4 + t * k * 0.9;
      tmp.set(error ? pal.moodAccent.error : pal.cap.busy);
      bodyMat.emissive.copy(tmp);
      bodyMat.emissiveIntensity = 0.65 + 0.2 * Math.sin(t * k * 2) + Math.min(1, busy / 3) * 0.35;
      glow.offset.y -= k * 0.004 * (1 + busy);
      beamMat.color.copy(tmp);
      beamMat.opacity = 0.11 + 0.05 * Math.sin(t * k * 1.7) + Math.min(1, busy / 3) * 0.06;
      haloMat.color.copy(tmp);
      haloMat.opacity = 0.25 + 0.12 * Math.sin(t * k * 2.4);
      halo.scale.setScalar(1.45 + 0.08 * Math.sin(t * k * 1.5));
      for (const m of ringMats) m.color.copy(tmp);
    },
  };
}

/**
 * Remata una losa de proyecto: placa de circuito brillante en la cara superior y cuatro pilones de luz en las esquinas.
 *
 * @param group grupo del árbol.
 * @param own registra recursos en el árbol.
 */
export function decorateFsnDeck(THREE: Three, kit: FsnKit, group: ThreeNs.Group, own: Own, pal: WorldPalette, x: number, z: number, w: number, d: number, top: number): void {
  const plate = new THREE.Mesh(
    own(new THREE.PlaneGeometry(w * 0.9, d * 0.9)),
    own(additive(THREE, pal.wire, 0.1)),
  );
  plate.rotation.x = -Math.PI / 2;
  plate.position.set(x, top + 0.004, z);
  group.add(plate);
  const postMat = own(new THREE.MeshLambertMaterial({ color: pal.projectSlab, emissive: pal.wire, emissiveIntensity: 0.4 }));
  const lampMat = own(additive(THREE, pal.path, 0.95));
  const glowMat = own(additive(THREE, pal.wire, 0.3));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = x + sx * (w / 2 - 0.05);
      const pz = z + sz * (d / 2 - 0.05);
      const post = new THREE.Mesh(kit.boxGeo, postMat);
      post.scale.set(0.07, 0.34, 0.07);
      post.position.set(px, top + 0.17, pz);
      const lamp = new THREE.Mesh(kit.sphereGeo, lampMat);
      lamp.scale.setScalar(0.05);
      lamp.position.set(px, top + 0.37, pz);
      const halo = new THREE.Mesh(kit.sphereGeo, glowMat);
      halo.scale.setScalar(0.16);
      halo.position.copy(lamp.position);
      group.add(post, lamp, halo);
    }
  }
}

/** Cables de luz: cinta base tenue y cinta con pulsos que fluyen hacia las torres. */
export interface FsnWires {
  frame(t: number, error: boolean, busy: number, calm: boolean): void;
}

/**
 * Construye los cables como cintas luminosas con datos en movimiento.
 *
 * @param group grupo del árbol.
 * @param own registra recursos en el árbol.
 * @param paths caminos del trazado (pares [x, z]).
 */
export function buildFsnWires(THREE: Three, kit: FsnKit, group: ThreeNs.Group, own: Own, pal: WorldPalette, paths: readonly (readonly [number, number][])[]): FsnWires {
  const tex = own(kit.flow.clone());
  tex.needsUpdate = true;
  const build = (width: number, y: number, tile: number): ThreeNs.BufferGeometry => {
    const r = ribbonGeometry(paths, width, y, tile);
    const g = own(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(r.positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(r.uvs, 2));
    g.setIndex(r.indices);
    return g;
  };
  const baseMat = own(additive(THREE, pal.wire, 0.22));
  const flowMat = own(additive(THREE, pal.path, 0.95, { map: tex }));
  group.add(new THREE.Mesh(build(0.16, 0.03, 1), baseMat));
  group.add(new THREE.Mesh(build(0.06, 0.036, 1.6), flowMat));
  return {
    frame(t, error, busy, calm) {
      if (!calm) tex.offset.x = -((t * (error ? 0.05 : 0.35 + Math.min(1, busy / 3) * 0.9)) % 1);
      flowMat.color.set(error ? pal.moodAccent.error : pal.path);
      baseMat.color.set(error ? pal.gridErrorMajor : pal.wire);
    },
  };
}
