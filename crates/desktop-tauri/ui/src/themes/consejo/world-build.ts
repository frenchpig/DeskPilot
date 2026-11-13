/**
 * Formas del Mundo del Consejo: una ciudad a lo SimCity. El ayuntamiento hace de raíz, cada proyecto es un parque,
 * cada sesión un edificio de oficinas (con grúa mientras trabaja y llamas si falla) y los cables son calles asfaltadas.
 * Todo procedural: cajas, cilindros y conos compartidos, sin recursos externos.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;
type Own = <T extends { dispose(): void }>(o: T) => T;

/** Geometrías y textura de ventanas compartidas por toda la ciudad. */
export interface ConsejoGeos {
  box: ThreeNs.BufferGeometry;
  cyl: ThreeNs.BufferGeometry;
  cone: ThreeNs.BufferGeometry;
  /** Prisma triangular (frontón). */
  prism: ThreeNs.BufferGeometry;
  /** Media esfera (cúpula). */
  dome: ThreeNs.BufferGeometry;
  /** Fachada: 2 columnas × 4 plantas de ventanas, repetible. */
  windows: ThreeNs.DataTexture;
}

/** Materiales fijos de la ciudad (los de cada edificio viven en el árbol). */
export interface ConsejoMats {
  paving: ThreeNs.MeshLambertMaterial;
  stone: ThreeNs.MeshLambertMaterial;
  copper: ThreeNs.MeshLambertMaterial;
  glass: ThreeNs.MeshLambertMaterial;
  asphalt: ThreeNs.MeshLambertMaterial;
  curb: ThreeNs.MeshLambertMaterial;
  line: ThreeNs.MeshBasicMaterial;
  grass: ThreeNs.MeshLambertMaterial;
  path: ThreeNs.MeshLambertMaterial;
  wood: ThreeNs.MeshLambertMaterial;
  leaf: ThreeNs.MeshLambertMaterial;
  leafDark: ThreeNs.MeshLambertMaterial;
  flag: ThreeNs.MeshLambertMaterial;
  crane: ThreeNs.MeshLambertMaterial;
  steel: ThreeNs.MeshLambertMaterial;
  flameA: ThreeNs.MeshBasicMaterial;
  flameB: ThreeNs.MeshBasicMaterial;
  smoke: ThreeNs.MeshLambertMaterial;
}

/** Celdas de la fachada (2 columnas × 4 plantas) y píxeles por celda. */
const FACADE_CELL = 16;

/**
 * Color de un píxel de una celda de fachada: muro con relieve, marco, cristal con reflejo en degradado y alféizar.
 *
 * @param cx píxel x dentro de la celda.
 * @param cy píxel y dentro de la celda.
 * @param lit ventana encendida.
 * @returns RGB 0–255.
 */
function facadePixel(cx: number, cy: number, lit: boolean): [number, number, number] {
  const inWindow = cx >= 3 && cx <= 12 && cy >= 3 && cy <= 11;
  if (!inWindow) {
    const sill = cy === 12 || cy === 13 && cx >= 2 && cx <= 13;
    const shade = sill ? 0.82 : 1 - (cy / FACADE_CELL) * 0.06;
    return [250 * shade, 247 * shade, 238 * shade];
  }
  const edge = cx === 3 || cx === 12 || cy === 3 || cy === 11;
  const mullion = cx === 7 || cx === 8 || cy === 7;
  if (edge || mullion) return lit ? [120, 96, 56] : [58, 70, 96];
  const k = (cy - 3) / 8;
  if (lit) return [255 - k * 20, 232 - k * 40, 150 - k * 40];
  const glint = cx + cy < 13 ? 26 : 0;
  return [64 + glint - k * 18, 96 + glint - k * 22, 150 + glint - k * 26];
}

/**
 * Crea la textura de fachada: muro claro con ventanas de marco, cristal reflectante y algunas luces encendidas.
 *
 * @returns textura de 32×64 px que se repite, con filtrado y mipmaps para que no parpadee de lejos.
 */
function windowTexture(THREE: Three): ThreeNs.DataTexture {
  const w = FACADE_CELL * 2;
  const h = FACADE_CELL * 4;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const lit = (Math.floor(x / FACADE_CELL) * 3 + Math.floor(y / FACADE_CELL) * 5) % 7 === 0;
      const rgb = facadePixel(x % FACADE_CELL, y % FACADE_CELL, lit);
      data.set([rgb[0], rgb[1], rgb[2], 255], (y * w + x) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, w, h);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Textura de césped: ruido suave de dos octavas para romper el verde plano (se multiplica por el color del suelo).
 *
 * @returns textura de 64×64 px repetible.
 */
export function createGrassTexture(THREE: Three): ThreeNs.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  const lattice = (x: number, y: number, s: number): number => {
    const v = Math.sin(((x + s) % s) * 12.9898 + ((y + s) % s) * 78.233 + s) * 43758.5453;
    return v - Math.floor(v);
  };
  /** Ruido de valor con interpolación suave sobre una retícula de `s` celdas (repetible). */
  const smooth = (x: number, y: number, s: number): number => {
    const gx = (x / n) * s;
    const gy = (y / n) * s;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const top = lattice(x0, y0, s) * (1 - sx) + lattice(x0 + 1, y0, s) * sx;
    const bottom = lattice(x0, y0 + 1, s) * (1 - sx) + lattice(x0 + 1, y0 + 1, s) * sx;
    return top * (1 - sy) + bottom * sy;
  };
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const coarse = smooth(x, y, 4);
      const fine = smooth(x, y, 16);
      const v = 232 + coarse * 14 + fine * 9;
      data.set([v, v, v, 255], (y * n + x) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, n, n);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.repeat.set(10, 10);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Fondo de cielo en degradado vertical, del cenit al horizonte (donde se funde con la niebla).
 *
 * @param top color del cenit (0xRRGGBB).
 * @param horizon color del horizonte (0xRRGGBB).
 * @returns textura de 2×128 px para `scene.background`.
 */
export function createSkyTexture(THREE: Three, top: number, horizon: number): ThreeNs.DataTexture {
  const w = 2;
  const h = 128;
  const data = new Uint8Array(w * h * 4);
  const ch = (c: number, s: number): number => (c >> s) & 255;
  for (let y = 0; y < h; y += 1) {
    const k = Math.pow(Math.max(0, (y / (h - 1) - 0.4) / 0.6), 0.85);
    for (let x = 0; x < w; x += 1) {
      data.set([0, 8, 16].map((s) => ch(horizon, 16 - s) * (1 - k) + ch(top, 16 - s) * k), (y * w + x) * 4);
      data[(y * w + x) * 4 + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Geometrías compartidas del paisaje del Consejo. */
export function createConsejoGeos(THREE: Three, own: Own): ConsejoGeos {
  return {
    box: own(new THREE.BoxGeometry(1, 1, 1)),
    cyl: own(new THREE.CylinderGeometry(0.5, 0.5, 1, 14)),
    cone: own(new THREE.ConeGeometry(0.5, 1, 8)),
    prism: own(new THREE.CylinderGeometry(0.5, 0.5, 1, 3)),
    dome: own(new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2)),
    windows: own(windowTexture(THREE)),
  };
}

/** Materiales fijos de la ciudad. */
export function createConsejoMats(THREE: Three, own: Own): ConsejoMats {
  const lam = (color: number): ThreeNs.MeshLambertMaterial => own(new THREE.MeshLambertMaterial({ color }));
  const basic = (color: number): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({ color }));
  return {
    paving: lam(0xcfc9b8),
    stone: lam(0xe8e1cc),
    copper: lam(0x3f9a86),
    glass: lam(0x4a6ea8),
    asphalt: lam(0x44474d),
    curb: lam(0xb8b5aa),
    line: basic(0xf2d24a),
    grass: lam(0x86bd72),
    path: lam(0xe6dcb8),
    wood: lam(0x7a5636),
    leaf: lam(0x3f8f4a),
    leafDark: lam(0x2f7a40),
    flag: lam(0xc0392b),
    crane: lam(0xf2b705),
    steel: lam(0x8d9097),
    flameA: basic(0xff7a1a),
    flameB: basic(0xffd23a),
    smoke: own(new THREE.MeshLambertMaterial({ color: 0x55585e, transparent: true, opacity: 0.7, depthWrite: false })),
  };
}

/** Coloca una malla de un golpe: tamaño y posición. */
function put(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geo: ThreeNs.BufferGeometry,
  mat: ThreeNs.Material,
  size: readonly [number, number, number],
  pos: readonly [number, number, number],
): ThreeNs.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(size[0], size[1], size[2]);
  m.position.set(pos[0], pos[1], pos[2]);
  parent.add(m);
  return m;
}

/**
 * Ayuntamiento: plinto, escalinata, cuerpo con columnas y frontón, alas, cúpula de cobre y mástil con bandera.
 *
 * @returns la bandera, para que la escena la ondee.
 */
export function buildCityHall(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: ConsejoGeos,
  mats: ConsejoMats,
  x: number,
  z: number,
): ThreeNs.Mesh {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  parent.add(g);
  put(THREE, g, geos.box, mats.paving, [2.9, 0.08, 1.6], [0, 0.04, 0.05]);
  put(THREE, g, geos.box, mats.curb, [1.5, 0.06, 0.24], [0, 0.11, 0.62]);
  put(THREE, g, geos.box, mats.curb, [1.3, 0.06, 0.2], [0, 0.17, 0.55]);
  put(THREE, g, geos.box, mats.stone, [1.3, 0.46, 0.8], [0, 0.31, 0]);
  for (const side of [-1, 1]) {
    put(THREE, g, geos.box, mats.stone, [0.55, 0.3, 0.7], [side * 0.97, 0.23, 0]);
    put(THREE, g, geos.box, mats.copper, [0.6, 0.04, 0.76], [side * 0.97, 0.4, 0]);
    for (let i = 0; i < 2; i += 1) put(THREE, g, geos.box, mats.glass, [0.1, 0.12, 0.02], [side * (0.8 + i * 0.34), 0.25, 0.36]);
  }
  for (let i = 0; i < 6; i += 1) put(THREE, g, geos.cyl, mats.stone, [0.09, 0.4, 0.09], [-0.55 + i * 0.22, 0.34, 0.47]);
  const pediment = put(THREE, g, geos.prism, mats.stone, [1.5, 0.14, 0.32], [0, 0.7, 0.45]);
  pediment.rotation.x = -Math.PI / 2;
  put(THREE, g, geos.box, mats.stone, [1.0, 0.16, 0.5], [0, 0.62, 0]);
  put(THREE, g, geos.cyl, mats.stone, [0.46, 0.18, 0.46], [0, 0.78, -0.02]);
  put(THREE, g, geos.dome, mats.copper, [0.6, 0.6, 0.6], [0, 0.87, -0.02]);
  put(THREE, g, geos.cyl, mats.steel, [0.025, 0.5, 0.025], [0, 1.28, -0.02]);
  const flag = put(THREE, g, geos.box, mats.flag, [0.26, 0.15, 0.015], [0.14, 1.42, -0.02]);
  for (let i = 0; i < 4; i += 1) put(THREE, g, geos.box, mats.glass, [0.14, 0.2, 0.02], [-0.45 + i * 0.3, 0.4, 0.41]);
  return flag;
}

/** Ondea la bandera del ayuntamiento; en calma queda lacia y quieta. */
export function waveFlag(flag: ThreeNs.Object3D, t: number, calm: boolean): void {
  flag.rotation.y = calm ? 0 : 0.35 * Math.sin(t * 3.2);
  flag.scale.x = calm ? 0.26 : 0.26 * (0.9 + 0.1 * Math.sin(t * 6.1));
}

/**
 * Parque de un proyecto: césped con sendero y árboles de dos tonos repartidos de forma determinista.
 *
 * @param w anchura del parque (la de la losa del proyecto).
 */
export function buildPark(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: ConsejoGeos,
  mats: ConsejoMats,
  x: number,
  z: number,
  w: number,
  depth: number,
): void {
  put(THREE, parent, geos.box, mats.curb, [w + 0.1, 0.05, depth + 0.1], [x, 0.025, z]);
  put(THREE, parent, geos.box, mats.grass, [w, 0.07, depth], [x, 0.035, z]);
  put(THREE, parent, geos.box, mats.path, [w - 0.2, 0.08, 0.2], [x, 0.04, z]);
  const n = Math.max(3, Math.min(10, Math.round(w * 1.1)));
  for (let i = 0; i < n; i += 1) {
    const tx = x - w / 2 + ((i + 0.5) * w) / n;
    const tz = z + (i % 2 === 0 ? -0.5 : 0.5);
    const scale = 0.85 + ((i * 37) % 5) * 0.08;
    put(THREE, parent, geos.cyl, mats.wood, [0.07, 0.2 * scale, 0.07], [tx, 0.1 + 0.1 * scale, tz]);
    put(THREE, parent, geos.cone, i % 2 === 0 ? mats.leaf : mats.leafDark, [0.34 * scale, 0.42 * scale, 0.34 * scale], [tx, 0.35 + 0.2 * scale, tz]);
    put(THREE, parent, geos.cone, i % 2 === 0 ? mats.leaf : mats.leafDark, [0.26 * scale, 0.34 * scale, 0.26 * scale], [tx, 0.52 + 0.24 * scale, tz]);
  }
}

/**
 * Calles: cada tramo del cableado del trazado (siempre en ejes) pasa a ser asfalto con bordillo y línea discontinua.
 *
 * @param wires polilíneas de pares [x, z].
 */
export function buildRoads(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: ConsejoGeos,
  mats: ConsejoMats,
  wires: readonly { pts: readonly (readonly [number, number])[] }[],
): void {
  const road = 0.4;
  for (const w of wires) {
    for (let i = 0; i < w.pts.length - 1; i += 1) {
      const [x0, z0] = w.pts[i];
      const [x1, z1] = w.pts[i + 1];
      const horizontal = Math.abs(x1 - x0) > Math.abs(z1 - z0);
      const len = Math.hypot(x1 - x0, z1 - z0);
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const [sx, sz] = horizontal ? [len + road, road] : [road, len + road];
      put(THREE, parent, geos.box, mats.curb, [sx + 0.06, 0.02, sz + 0.06], [cx, 0.01, cz]);
      put(THREE, parent, geos.box, mats.asphalt, [sx, 0.03, sz], [cx, 0.015, cz]);
      const dashes = Math.max(1, Math.floor(len / 0.38));
      for (let d = 0; d < dashes; d += 1) {
        const u = (d + 0.5) / dashes;
        const px = x0 + (x1 - x0) * u;
        const pz = z0 + (z1 - z0) * u;
        put(THREE, parent, geos.box, mats.line, horizontal ? [0.16, 0.01, 0.025] : [0.025, 0.01, 0.16], [px, 0.034, pz]);
      }
    }
  }
}

/** Efectos de un edificio: grúa de obra (trabajando), llamas y humo (fallo). */
export interface BuildingFx {
  group: ThreeNs.Group;
  crane: ThreeNs.Group;
  jib: ThreeNs.Group;
  fire: ThreeNs.Group;
  flames: ThreeNs.Mesh[];
  smoke: ThreeNs.Mesh[];
}

/** Crea las piezas de grúa, llamas y humo de un edificio, ocultas hasta que haga falta. */
export function createBuildingFx(THREE: Three, geos: ConsejoGeos, mats: ConsejoMats): BuildingFx {
  const group = new THREE.Group();
  const crane = new THREE.Group();
  const jib = new THREE.Group();
  put(THREE, crane, geos.box, mats.crane, [0.05, 0.6, 0.05], [0, 0.3, 0]);
  put(THREE, crane, geos.box, mats.steel, [0.12, 0.08, 0.12], [0, 0.04, 0]);
  jib.position.y = 0.62;
  put(THREE, jib, geos.box, mats.crane, [0.9, 0.04, 0.05], [0.25, 0, 0]);
  put(THREE, jib, geos.box, mats.steel, [0.16, 0.1, 0.08], [-0.28, -0.03, 0]);
  put(THREE, jib, geos.box, mats.steel, [0.012, 0.26, 0.012], [0.62, -0.15, 0]);
  put(THREE, jib, geos.box, mats.crane, [0.07, 0.05, 0.07], [0.62, -0.3, 0]);
  crane.add(jib);
  crane.position.set(-0.22, 0, -0.1);
  crane.visible = false;
  const fire = new THREE.Group();
  const flames = [0, 1, 2].map((i) => put(THREE, fire, geos.cone, i === 1 ? mats.flameB : mats.flameA, [0.2, 0.4, 0.2], [(i - 1) * 0.2, 0.18, (i % 2) * 0.12 - 0.06]));
  const smoke = [0, 1, 2].map((i) => put(THREE, fire, geos.box, mats.smoke, [0.2, 0.2, 0.2], [(i - 1) * 0.08, 0.5, 0]));
  fire.visible = false;
  group.add(crane, fire);
  return { group, crane, jib, fire, flames, smoke };
}

/**
 * Anima los efectos de un edificio.
 *
 * @param topY altura del tejado.
 * @param working hay una orden en curso (grúa visible y girando).
 * @param broken la sesión activa falla (llamas y humo).
 * @param seed desfase por edificio para que no vayan a coro.
 * @param calm movimiento reducido: todo queda en su pose de reposo.
 */
export function updateBuildingFx(fx: BuildingFx, topY: number, t: number, working: boolean, broken: boolean, seed: number, calm: boolean): void {
  fx.crane.visible = working;
  fx.crane.position.y = topY;
  if (working) fx.jib.rotation.y = calm ? 0.6 : Math.sin(t * 0.9 + seed) * 1.1;
  fx.fire.visible = broken;
  fx.fire.position.y = topY;
  if (!broken) return;
  fx.flames.forEach((f, i) => {
    const k = calm ? 1 : 0.75 + 0.35 * Math.abs(Math.sin(t * (9 + i * 2.3) + seed + i));
    f.scale.set(0.2 * (1.1 - (k - 0.75) * 0.5), 0.4 * k, 0.2 * (1.1 - (k - 0.75) * 0.5));
    f.position.y = 0.04 + 0.2 * k;
  });
  fx.smoke.forEach((s, i) => {
    const u = calm ? 0.3 + i * 0.2 : (t * 0.45 + i / 3 + seed) % 1;
    s.position.y = 0.45 + u * 0.9;
    s.position.x = (i - 1) * 0.1 + u * 0.18;
    s.scale.setScalar(0.14 + u * 0.3);
    (s.material as ThreeNs.MeshLambertMaterial).opacity = 0.7;
  });
}

/**
 * Coloca las piezas de un edificio de oficinas: zócalo, cuerpo con ventanas, remate y baliza del tejado.
 *
 * @param segs [zócalo, cuerpo, remate].
 * @param cap baliza del tejado (color de estado).
 * @param off desvíos por pieza [x, y, z, giro] que usa el fallo para descolocar el edificio.
 */
export function layoutConsejoBuilding(
  segs: ThreeNs.Mesh[],
  cap: ThreeNs.Mesh,
  outline: ThreeNs.Object3D,
  h: number,
  off: number[][],
): void {
  const o = [0, 1, 2].map((i) => off[i] ?? [0, 0, 0, 0]);
  const bodyH = Math.max(0.4, h - 0.2);
  segs[0].scale.set(1.1, 0.12, 0.95);
  segs[0].position.set(o[0][0], 0.06 + o[0][1], o[0][2]);
  segs[0].rotation.z = o[0][3];
  segs[1].scale.set(0.82, bodyH, 0.7);
  segs[1].position.set(o[1][0], 0.12 + bodyH / 2 + o[1][1], o[1][2]);
  segs[1].rotation.z = o[1][3];
  const map = (segs[1].material as ThreeNs.MeshLambertMaterial).map;
  if (map) map.repeat.set(1, bodyH * 1.4);
  segs[2].scale.set(0.58, 0.14, 0.48);
  segs[2].position.set(o[2][0], 0.12 + bodyH + 0.07 + o[2][1], o[2][2]);
  segs[2].rotation.z = o[2][3];
  cap.scale.set(0.1, 0.1, 0.1);
  cap.position.set(o[2][0], 0.12 + bodyH + 0.19 + o[2][1], o[2][2]);
  cap.rotation.z = o[2][3];
  outline.scale.set(1.2, bodyH + 0.4, 1.05);
  outline.position.y = (bodyH + 0.4) / 2;
}
