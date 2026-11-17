/**
 * Piezas del grabador de CD del Ship it de Llama: un mástil cromado telescópico que sale del techo del deck, el
 * grabador de sobremesa (chasis de metal cepillado, barra de marca, LCD frontal, botones de transporte y LEDs), el
 * CD-R con sus doce pistas, el brazo láser al estilo del brazo de los platos, la tapa abatible cuyo interior es un
 * visualizador de espectro, la placa del disco de oro y los efectos (ondas, píxeles, humo y esquirlas).
 * Solo construye; `rocket.ts` anima. Todas las medidas son locales al grupo `deck` (y = 0 en su base).
 */
import type * as ThreeNs from 'three';
import { AMBER, LCD_GREEN, WARN, rand } from './world-tex.ts';
import { brandTexture, brushedTexture, discTexture, painter, plateTexture, type Painter } from './rocket-tex.ts';

type Three = typeof ThreeNs;
export type Own = <T extends { dispose(): void }>(o: T) => T;

export const GOLD = 0xffc83a;
export const BURN = 0x2a1a3a;
export const SMOKE_GRAY = 0x2c3236;

/** Chasis del grabador. */
export const DECK_W = 1.7;
export const DECK_D = 1.1;
export const DECK_TOP = 0.27;
/** Mástil: altura de la base del grabador sobre el techo del deck (libra la antena de la torre). */
export const MAST_H = 0.74;
/** Centro del pozo del disco y radios del CD-R y de la zona grabable. */
export const WELL = { x: -0.28, z: 0.06 } as const;
export const DISC_R = 0.46;
export const R_IN = 0.15;
export const R_OUT = 0.44;
export const TRACKS = 12;
/** Pivote del brazo láser y largo hasta la lente. */
export const ARM = { x: 0.48, z: -0.34, y: DECK_TOP + 0.2, len: 0.74 } as const;
/** Ángulo del brazo en reposo (fuera del disco, sobre su soporte). */
export const ARM_PARK = 0.95;
/** Tapa del visualizador: cubre el pozo; largo (alto al abrirla), ancho y barras. */
export const LID_L = 0.92;
export const LID_W = 1.08;
export const BARS = 14;
/** Punto (local del grabador) donde se monta el disco de oro. */
export const APEX = { x: 0, y: DECK_TOP + 1.05, z: 0.18 } as const;
export const PIXELS = 40;
export const SMOKE = 14;
export const SHARDS = 9;

const ARM_TO_WELL = Math.hypot(WELL.x - ARM.x, WELL.z - ARM.z);
const ARM_BASE_DIR = Math.atan2(WELL.z - ARM.z, WELL.x - ARM.x);

/**
 * Dirección (radianes en el plano XZ, `atan2(z, x)`) del brazo abierto `a` radianes desde la línea pivote–disco.
 *
 * @param a apertura del brazo.
 */
export function armHeading(a: number): number {
  return ARM_BASE_DIR - a;
}

/** Punto a distancia `len` del pivote siguiendo el brazo abierto `a`. */
export function armPoint(a: number, len: number = ARM.len): { x: number; z: number } {
  const h = armHeading(a);
  return { x: ARM.x + Math.cos(h) * len, z: ARM.z + Math.sin(h) * len };
}

/**
 * Apertura del brazo que deja la lente sobre el radio `r` del disco (ley de los cosenos).
 *
 * @param r radio en el disco (se acota a lo alcanzable).
 * @returns apertura en radianes.
 */
export function armAngleFor(r: number): number {
  const L = ARM.len;
  const d = ARM_TO_WELL;
  const c = (d * d + L * L - r * r) / (2 * d * L);
  return Math.acos(Math.min(1, Math.max(-1, c)));
}

/** Disco y lo que gira con él. `rig` mueve/voltea, `tilt` bambolea, `spin` gira. */
export interface Disc {
  rig: ThreeNs.Group;
  tilt: ThreeNs.Group;
  spin: ThreeNs.Group;
  body: ThreeNs.Mesh;
  topMat: ThreeNs.MeshLambertMaterial;
  edgeMat: ThreeNs.MeshLambertMaterial;
  tracks: ThreeNs.Mesh[];
  trackMats: ThreeNs.MeshBasicMaterial[];
  sheen: ThreeNs.Mesh;
  sheenMat: ThreeNs.MeshBasicMaterial;
  rings: ThreeNs.Mesh[];
  ringMats: ThreeNs.MeshBasicMaterial[];
}

/** Brazo láser: guiñada en `yaw`, cabeceo en `pitch`; el haz y su punto de luz en el disco. */
export interface Arm {
  yaw: ThreeNs.Group;
  pitch: ThreeNs.Group;
  beam: ThreeNs.Mesh;
  glow: ThreeNs.Mesh;
  beamMat: ThreeNs.MeshBasicMaterial;
  glowMat: ThreeNs.MeshBasicMaterial;
  lensMat: ThreeNs.MeshBasicMaterial;
  dot: ThreeNs.Mesh;
  dotMat: ThreeNs.MeshBasicMaterial;
}

/** Tapa con el visualizador por dentro. */
export interface Lid {
  hinge: ThreeNs.Group;
  bars: ThreeNs.Mesh[];
  peaks: ThreeNs.Mesh[];
  barMat: ThreeNs.MeshBasicMaterial;
  peakMat: ThreeNs.MeshBasicMaterial;
  screen: Painter | null;
}

/** Placa del disco de oro (marco, fieltro, rayos y latón). */
export interface Award {
  group: ThreeNs.Group;
  rays: ThreeNs.Group;
  rayMat: ThreeNs.MeshBasicMaterial;
}

/** Efectos de partículas del conjunto. */
export interface Fx {
  pixels: ThreeNs.InstancedMesh;
  pixelMat: ThreeNs.MeshBasicMaterial;
  smoke: ThreeNs.InstancedMesh;
  smokeMat: ThreeNs.MeshBasicMaterial;
  flash: ThreeNs.Mesh;
  flashMat: ThreeNs.MeshBasicMaterial;
}

/** Conjunto completo. */
export interface Burner {
  mast: { group: ThreeNs.Group; sections: ThreeNs.Mesh[]; cable: ThreeNs.Mesh };
  deck: ThreeNs.Group;
  body: ThreeNs.Group;
  disc: Disc;
  shards: ThreeNs.Mesh[];
  arm: Arm;
  lid: Lid;
  award: Award;
  fx: Fx;
  leds: { pwr: ThreeNs.MeshBasicMaterial; busy: ThreeNs.MeshBasicMaterial; rec: ThreeNs.MeshBasicMaterial };
  playMat: ThreeNs.MeshBasicMaterial;
  lcd: Painter | null;
}

/** Fábrica de mallas con posición y escala. */
type Mk = (geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material | ThreeNs.Material[], p: readonly [number, number, number], s?: readonly [number, number, number]) => ThreeNs.Mesh;

/** Materiales comunes del grabador. */
interface Mats {
  metal: ThreeNs.MeshLambertMaterial;
  trim: ThreeNs.MeshLambertMaterial;
  dark: ThreeNs.MeshLambertMaterial;
  black: ThreeNs.MeshLambertMaterial;
  chrome: ThreeNs.MeshLambertMaterial;
  button: ThreeNs.MeshLambertMaterial;
}

/** Geometrías unitarias compartidas. */
interface Geos {
  box: ThreeNs.BoxGeometry;
  cyl: ThreeNs.CylinderGeometry;
  sphere: ThreeNs.SphereGeometry;
  circle: ThreeNs.CircleGeometry;
}

/** Material aditivo sin escritura de profundidad (luces, haces, LCD encendida). */
function glowMat(THREE: Three, own: Own, color: number, opacity: number): ThreeNs.MeshBasicMaterial {
  return own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
}

/** Crea `mk` que añade la malla a `parent`. */
function maker(THREE: Three, parent: ThreeNs.Object3D): Mk {
  return (geo, mat, p, s = [1, 1, 1]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(p[0], p[1], p[2]);
    m.scale.set(s[0], s[1], s[2]);
    parent.add(m);
    return m;
  };
}

/** Mástil telescópico de tres tramos con placa atornillada al techo y cable en espiral. */
function buildMast(THREE: Three, own: Own, g: Geos, m: Mats): Burner['mast'] {
  const group = new THREE.Group();
  const mk = maker(THREE, group);
  mk(g.cyl, m.dark, [0, 0.02, 0], [0.4, 0.04, 0.4]);
  mk(g.cyl, m.trim, [0, 0.045, 0], [0.3, 0.02, 0.3]);
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    mk(g.sphere, m.chrome, [Math.cos(a) * 0.15, 0.045, Math.sin(a) * 0.15], [0.035, 0.03, 0.035]);
  }
  const sections = [0.13, 0.1, 0.075].map((d, i) => {
    const s = mk(g.cyl, i === 1 ? m.trim : m.chrome, [0, 0, 0], [d, 1, d]);
    s.name = `llama-mast-${i}`;
    return s;
  });
  const pts: ThreeNs.Vector3[] = [];
  for (let i = 0; i <= 64; i += 1) {
    const u = i / 64;
    pts.push(new THREE.Vector3(0.16 + Math.cos(u * Math.PI * 14) * 0.035, 0.05 + u * 0.95, -0.02 + Math.sin(u * Math.PI * 14) * 0.035));
  }
  const cable = new THREE.Mesh(own(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.009, 5, false)), m.black);
  group.add(cable);
  return { group, sections, cable };
}

/** Chasis, biseles, patas, bisagras y la cara frontal con marca, LCD, botones y LEDs. */
function buildChassis(THREE: Three, own: Own, g: Geos, m: Mats, body: ThreeNs.Group): Pick<Burner, 'leds' | 'playMat' | 'lcd'> {
  const mk = maker(THREE, body);
  const front = DECK_D / 2;
  mk(g.box, m.black, [0, 0.03, 0], [DECK_W + 0.06, 0.06, DECK_D + 0.06]);
  mk(g.box, m.metal, [0, 0.06 + (DECK_TOP - 0.06) / 2, 0], [DECK_W, DECK_TOP - 0.06, DECK_D]);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) mk(g.cyl, m.dark, [sx * (DECK_W / 2 - 0.12), 0.0, sz * (DECK_D / 2 - 0.12)], [0.14, 0.05, 0.14]);
    mk(g.box, m.trim, [sx * DECK_W / 2, DECK_TOP - 0.01, 0], [0.05, 0.05, DECK_D + 0.02]).rotation.z = Math.PI / 4;
    mk(g.box, m.dark, [sx * (DECK_W / 2 + 0.006), DECK_TOP / 2 + 0.03, 0], [0.012, 0.12, DECK_D - 0.2]);
  }
  mk(g.box, m.trim, [0, DECK_TOP - 0.01, front], [DECK_W + 0.02, 0.05, 0.05]).rotation.x = Math.PI / 4;
  mk(g.box, m.trim, [0, DECK_TOP - 0.01, -front], [DECK_W + 0.02, 0.05, 0.05]).rotation.x = Math.PI / 4;
  const brandTex = brandTexture(THREE, "LLAMA '99  ·  CD-R WRITER  ·  4X  ·  BURN-PROOF");
  if (brandTex) own(brandTex);
  mk(g.box, own(new THREE.MeshBasicMaterial({ color: brandTex ? 0xffffff : 0x1a7a6e, map: brandTex })), [0, DECK_TOP - 0.045, front + 0.004], [DECK_W - 0.1, 0.035, 0.01]);

  const lcd = painter(THREE, 512, 64);
  if (lcd) own(lcd.tex);
  mk(g.box, m.black, [-0.33, 0.14, front + 0.006], [0.96, 0.13, 0.02]);
  mk(g.box, own(new THREE.MeshBasicMaterial({ color: lcd ? 0xffffff : 0x0a3a1a, map: lcd?.tex ?? null })), [-0.33, 0.14, front + 0.018], [0.9, 0.1, 0.01]);

  const playMat = own(new THREE.MeshBasicMaterial({ color: LCD_GREEN }));
  const glyph = own(new THREE.MeshBasicMaterial({ color: 0xc8d0d8 }));
  for (let i = 0; i < 5; i += 1) {
    const x = 0.27 + i * 0.12;
    mk(g.box, i === 2 ? playMat : m.button, [x, 0.16, front + 0.02], [0.1, 0.07, 0.03]);
    mk(g.box, glyph, [x, 0.16, front + 0.037], [i === 0 ? 0.05 : 0.035, 0.012, 0.004]);
  }
  mk(g.box, m.dark, [0.51, 0.09, front + 0.008], [0.58, 0.022, 0.01]);
  const leds = { pwr: own(new THREE.MeshBasicMaterial({ color: LCD_GREEN })), busy: own(new THREE.MeshBasicMaterial({ color: AMBER })), rec: own(new THREE.MeshBasicMaterial({ color: WARN })) };
  [leds.pwr, leds.busy, leds.rec].forEach((mat, i) => {
    mk(g.cyl, m.black, [-0.74 + i * 0.07, 0.07, front + 0.01], [0.05, 0.02, 0.05]).rotation.x = Math.PI / 2;
    mk(g.sphere, mat, [-0.74 + i * 0.07, 0.07, front + 0.02], [0.035, 0.035, 0.025]);
  });
  for (const sx of [-1, 1]) {
    const knob = mk(g.cyl, m.chrome, [sx * 0.78, 0.15, front + 0.03], [0.09, 0.04, 0.09]);
    knob.rotation.x = Math.PI / 2;
  }
  return { leds, playMat, lcd };
}

/** Pozo del disco, eje y rejilla de ventilación de la cubierta. */
function buildTop(THREE: Three, g: Geos, m: Mats, body: ThreeNs.Group, vent: ThreeNs.Material): void {
  const mk = maker(THREE, body);
  mk(g.cyl, m.trim, [WELL.x, DECK_TOP + 0.004, WELL.z], [DISC_R * 2 + 0.1, 0.012, DISC_R * 2 + 0.1]);
  mk(g.cyl, m.black, [WELL.x, DECK_TOP + 0.008, WELL.z], [DISC_R * 2 + 0.04, 0.012, DISC_R * 2 + 0.04]);
  mk(g.cyl, m.dark, [WELL.x, DECK_TOP + 0.016, WELL.z], [0.2, 0.012, 0.2]);
  mk(g.cyl, m.chrome, [WELL.x, DECK_TOP + 0.04, WELL.z], [0.05, 0.06, 0.05]);
  for (let i = 0; i < 7; i += 1) mk(g.box, vent, [0.62, DECK_TOP + 0.003, 0.08 + i * 0.05], [0.32, 0.006, 0.018]);
}

/** CD-R: cuerpo con cara de datos, doce pistas, brillo irisado fijo y ondas. */
function buildDisc(THREE: Three, own: Own, deck: ThreeNs.Group): Disc {
  const rig = new THREE.Group();
  const tilt = new THREE.Group();
  const spin = new THREE.Group();
  rig.add(tilt);
  tilt.add(spin);
  deck.add(rig);
  const tex = discTexture(THREE);
  if (tex) own(tex);
  const topMat = own(new THREE.MeshLambertMaterial({ color: tex ? 0xffffff : 0x8fd8c8, map: tex, emissive: 0x000000 }));
  const edgeMat = own(new THREE.MeshLambertMaterial({ color: 0xc8d4da, emissive: 0x000000 }));
  const body = new THREE.Mesh(own(new THREE.CylinderGeometry(DISC_R, DISC_R, 0.014, 48)), [edgeMat, topMat, edgeMat]);
  body.name = 'llama-disc';
  spin.add(body);
  const tracks: ThreeNs.Mesh[] = [];
  const trackMats: ThreeNs.MeshBasicMaterial[] = [];
  const step = (R_OUT - R_IN) / TRACKS;
  for (let i = 0; i < TRACKS; i += 1) {
    const mat = own(new THREE.MeshBasicMaterial({ color: BURN, transparent: true, opacity: 0, depthWrite: false }));
    const ring = new THREE.Mesh(own(new THREE.RingGeometry(R_IN + i * step, R_IN + (i + 1) * step - 0.004, 48).rotateX(-Math.PI / 2)), mat);
    ring.position.y = 0.0085;
    spin.add(ring);
    tracks.push(ring);
    trackMats.push(mat);
  }
  const sheenMat = own(new THREE.MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending }));
  const sheen = new THREE.Mesh(own(new THREE.RingGeometry(0.13, DISC_R - 0.01, 12, 1, -0.25, 0.5).rotateX(-Math.PI / 2)), sheenMat);
  sheen.position.y = 0.01;
  tilt.add(sheen);
  const ringGeo = own(new THREE.RingGeometry(DISC_R - 0.02, DISC_R + 0.01, 48).rotateX(-Math.PI / 2));
  const ringMats = [0, 1, 2].map(() => own(new THREE.MeshBasicMaterial({ color: LCD_GREEN, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })));
  const rings = ringMats.map((mat) => {
    const r = new THREE.Mesh(ringGeo, mat);
    r.visible = false;
    tilt.add(r);
    return r;
  });
  return { rig, tilt, spin, body, topMat, edgeMat, tracks, trackMats, sheen, sheenMat, rings, ringMats };
}

/**
 * Esquirlas del CD roto: cuñas de distinto ángulo (una casi media luna, el «posavasos») que comparten la cara de datos.
 *
 * @returns esquirlas ocultas, hijas de `deck`.
 */
function buildShards(THREE: Three, own: Own, disc: Disc, deck: ThreeNs.Group): ThreeNs.Mesh[] {
  const weights = Array.from({ length: SHARDS }, (_, i) => (i === 0 ? 5 : 0.7 + rand(i * 4.3) * 0.9));
  const total = weights.reduce((a, b) => a + b, 0);
  let start = 0;
  return weights.map((w, i) => {
    const len = (w / total) * Math.PI * 2;
    const geo = own(new THREE.CylinderGeometry(DISC_R * (i === 0 ? 1 : 0.92 + rand(i) * 0.08), DISC_R, 0.014, Math.max(3, Math.round(len * 10)), 1, false, start, len));
    start += len;
    const shard = new THREE.Mesh(geo, [disc.edgeMat, disc.topMat, disc.edgeMat]);
    shard.name = 'llama-shard';
    shard.visible = false;
    deck.add(shard);
    return shard;
  });
}

/** Brazo láser: base con anillo, poste, tubo cromado con contrapeso, cabeza con lente y haz rojo. */
function buildArm(THREE: Three, own: Own, g: Geos, m: Mats, deck: ThreeNs.Group): Arm {
  const mk = maker(THREE, deck);
  mk(g.cyl, m.dark, [ARM.x, DECK_TOP + 0.02, ARM.z], [0.22, 0.04, 0.22]);
  mk(g.cyl, m.chrome, [ARM.x, DECK_TOP + 0.045, ARM.z], [0.16, 0.015, 0.16]);
  mk(g.cyl, m.trim, [ARM.x, (DECK_TOP + ARM.y) / 2, ARM.z], [0.05, ARM.y - DECK_TOP, 0.05]);
  const restAt = armPoint(ARM_PARK, ARM.len * 0.82);
  mk(g.cyl, m.dark, [restAt.x, (DECK_TOP + ARM.y - 0.02) / 2, restAt.z], [0.035, ARM.y - 0.02 - DECK_TOP, 0.035]);
  mk(g.box, m.trim, [restAt.x, ARM.y - 0.02, restAt.z], [0.07, 0.015, 0.03]);
  const yaw = new THREE.Group();
  yaw.position.set(ARM.x, ARM.y, ARM.z);
  deck.add(yaw);
  const pitch = new THREE.Group();
  yaw.add(pitch);
  const am = maker(THREE, pitch);
  am(g.sphere, m.chrome, [0, 0, 0], [0.07, 0.07, 0.07]);
  am(g.box, m.chrome, [ARM.len / 2 - 0.04, 0, 0], [ARM.len - 0.04, 0.024, 0.024]);
  am(g.cyl, m.dark, [-0.12, 0, 0], [0.07, 0.11, 0.07]).rotation.z = Math.PI / 2;
  am(g.box, m.dark, [ARM.len, -0.012, 0], [0.13, 0.04, 0.08]);
  am(g.box, m.trim, [ARM.len + 0.07, -0.004, 0], [0.025, 0.012, 0.06]);
  const lensMat = own(new THREE.MeshBasicMaterial({ color: WARN }));
  am(g.sphere, lensMat, [ARM.len, -0.034, 0], [0.04, 0.02, 0.04]);
  const beamMat = glowMat(THREE, own, WARN, 0.85);
  const beam = am(g.cyl, beamMat, [ARM.len, -0.034, 0], [0.012, 1, 0.012]);
  const glowM = glowMat(THREE, own, WARN, 0.25);
  const glow = am(own(new THREE.CylinderGeometry(0.25, 1, 1, 10, 1, true)), glowM, [ARM.len, -0.034, 0], [0.05, 1, 0.05]);
  const dotMat = glowMat(THREE, own, WARN, 0.9);
  const dot = new THREE.Mesh(g.circle, dotMat);
  dot.rotation.x = -Math.PI / 2;
  dot.scale.setScalar(0.07);
  deck.add(dot);
  return { yaw, pitch, beam, glow, beamMat, glowMat: glowM, lensMat, dot, dotMat };
}

/** Tapa abatible: marco metálico, barra de título y, por dentro, la pantalla y las barras del visualizador. */
function buildLid(THREE: Three, own: Own, g: Geos, m: Mats, deck: ThreeNs.Group): Lid {
  const hinge = new THREE.Group();
  hinge.position.set(WELL.x, DECK_TOP + 0.02, -DECK_D / 2 + 0.03);
  deck.add(hinge);
  const mk = maker(THREE, hinge);
  const w = LID_W;
  mk(g.box, m.metal, [0, 0.015, LID_L / 2], [w, 0.03, LID_L]);
  for (const sx of [-1, 1]) {
    mk(g.box, m.trim, [sx * (w / 2 - 0.02), -0.012, LID_L / 2], [0.04, 0.03, LID_L]);
    mk(g.cyl, m.chrome, [sx * (w / 2 - 0.16), 0, 0], [0.06, 0.18, 0.06]).rotation.z = Math.PI / 2;
  }
  mk(g.box, m.trim, [0, -0.012, LID_L - 0.02], [w, 0.03, 0.04]);
  const title = brandTexture(THREE, 'VISUALIZACIÓN  ·  ESPECTRO DE GRABACIÓN');
  if (title) own(title);
  const titleBar = mk(g.box, own(new THREE.MeshBasicMaterial({ color: title ? 0xffffff : 0x1a7a6e, map: title })), [0, -0.016, LID_L - 0.08], [w - 0.1, 0.01, 0.07]);
  titleBar.rotation.x = Math.PI;
  const screen = painter(THREE, 512, 256);
  if (screen) own(screen.tex);
  const sm = own(new THREE.MeshBasicMaterial({ color: screen ? 0xffffff : 0x02100a, map: screen?.tex ?? null }));
  const plane = new THREE.Mesh(own(new THREE.PlaneGeometry(w - 0.12, LID_L - 0.2)), sm);
  plane.rotation.x = Math.PI / 2;
  plane.position.set(0, -0.012, (LID_L - 0.2) / 2 + 0.04);
  hinge.add(plane);
  const barMat = glowMat(THREE, own, LCD_GREEN, 0.95);
  const peakMat = glowMat(THREE, own, AMBER, 0.95);
  const span = w - 0.24;
  const bars: ThreeNs.Mesh[] = [];
  const peaks: ThreeNs.Mesh[] = [];
  for (let i = 0; i < BARS; i += 1) {
    const x = -span / 2 + (i + 0.5) * (span / BARS);
    const bar = mk(g.box, barMat, [x, -0.03, 0.14], [span / BARS - 0.025, 0.02, 0.1]);
    bar.name = 'llama-viz-bar';
    bars.push(bar);
    peaks.push(mk(g.box, peakMat, [x, -0.032, 0.2], [span / BARS - 0.025, 0.022, 0.018]));
  }
  return { hinge, bars, peaks, barMat, peakMat, screen };
}

/** Placa del disco de oro: fieltro, marco dorado con tornillos, rayos detrás del disco y chapa de latón. */
function buildAward(THREE: Three, own: Own, g: Geos, m: Mats, deck: ThreeNs.Group): Award {
  const group = new THREE.Group();
  group.position.set(APEX.x, APEX.y, APEX.z - 0.06);
  group.visible = false;
  deck.add(group);
  const mk = maker(THREE, group);
  const felt = own(new THREE.MeshLambertMaterial({ color: 0x0b3436 }));
  const goldFrame = own(new THREE.MeshLambertMaterial({ color: GOLD, emissive: 0x3a2400 }));
  const W = 1.2;
  const H = 1.42;
  const cy = -0.12;
  mk(g.box, m.black, [0, cy, -0.05], [W + 0.04, H + 0.04, 0.04]);
  mk(g.box, felt, [0, cy, -0.02], [W - 0.08, H - 0.08, 0.03]);
  for (const sx of [-1, 1]) {
    mk(g.box, goldFrame, [sx * (W / 2 - 0.03), cy, 0], [0.07, H, 0.07]);
    mk(g.box, goldFrame, [0, cy + sx * (H / 2 - 0.03), 0], [W, 0.07, 0.07]);
    for (const sy of [-1, 1]) mk(g.sphere, m.chrome, [sx * (W / 2 - 0.03), cy + sy * (H / 2 - 0.03), 0.04], [0.035, 0.035, 0.02]);
  }
  const plate = plateTexture(THREE, ['DISCO DE ORO', "LLAMA '99 · ENTREGADO"]);
  if (plate) own(plate);
  mk(g.box, own(new THREE.MeshBasicMaterial({ color: plate ? 0xffffff : GOLD, map: plate })), [0, cy - H / 2 + 0.17, 0.0], [0.62, 0.15, 0.015]);
  const rays = new THREE.Group();
  rays.position.z = -0.002;
  group.add(rays);
  const rayMat = glowMat(THREE, own, AMBER, 0.4);
  const rayGeo = own(new THREE.PlaneGeometry(1, 1));
  for (let i = 0; i < 16; i += 1) {
    const holder = new THREE.Group();
    holder.rotation.z = (i / 16) * Math.PI * 2;
    const ray = new THREE.Mesh(rayGeo, rayMat);
    ray.scale.set(0.05, i % 2 ? 0.34 : 0.5, 1);
    ray.position.y = DISC_R + (i % 2 ? 0.12 : 0.2);
    holder.add(ray);
    rays.add(holder);
  }
  return { group, rays, rayMat };
}

/** Píxeles de datos (también chispas doradas), humo y destello del estallido. */
function buildFx(THREE: Three, own: Own, deck: ThreeNs.Group): Fx {
  const pixelMat = glowMat(THREE, own, 0xffffff, 0.95);
  const pixels = new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.035, 0.035, 0.035)), pixelMat, PIXELS);
  pixels.frustumCulled = false;
  pixels.visible = false;
  const smokeMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false }));
  const smoke = new THREE.InstancedMesh(own(new THREE.IcosahedronGeometry(0.1, 0)), smokeMat, SMOKE);
  smoke.frustumCulled = false;
  smoke.visible = false;
  const flashMat = glowMat(THREE, own, 0xffffff, 0.9);
  const flash = new THREE.Mesh(own(new THREE.RingGeometry(0.2, 0.5, 40).rotateX(-Math.PI / 2)), flashMat);
  flash.visible = false;
  for (let i = 0; i < PIXELS; i += 1) pixels.setColorAt(i, new THREE.Color(LCD_GREEN));
  for (let i = 0; i < SMOKE; i += 1) smoke.setColorAt(i, new THREE.Color(SMOKE_GRAY));
  deck.add(pixels, smoke, flash);
  return { pixels, pixelMat, smoke, smokeMat, flash, flashMat };
}

/**
 * Monta el grabador completo (oculto) dentro de `root`.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos en `dispose`.
 * @param root grupo raíz del Ship it (ya orientado hacia la cámara).
 * @returns piezas para animar.
 */
export function buildBurner(THREE: Three, own: Own, root: ThreeNs.Object3D): Burner {
  const g: Geos = {
    box: own(new THREE.BoxGeometry(1, 1, 1)),
    cyl: own(new THREE.CylinderGeometry(0.5, 0.5, 1, 24)),
    sphere: own(new THREE.SphereGeometry(0.5, 12, 8)),
    circle: own(new THREE.CircleGeometry(0.5, 24)),
  };
  const brushed = brushedTexture(THREE);
  if (brushed) own(brushed);
  const lambert = (color: number, map: ThreeNs.Texture | null = null) => own(new THREE.MeshLambertMaterial({ color, map }));
  const m: Mats = {
    metal: lambert(brushed ? 0x9aa3ad : 0x6a727c, brushed),
    trim: lambert(brushed ? 0xc0c8d0 : 0x8a929a, brushed),
    dark: lambert(0x23272c),
    black: lambert(0x0f1519),
    chrome: lambert(0xdfe6ec, brushed),
    button: lambert(0x39444b),
  };
  const mast = buildMast(THREE, own, g, m);
  root.add(mast.group);
  const deck = new THREE.Group();
  deck.position.y = MAST_H;
  root.add(deck);
  const body = new THREE.Group();
  deck.add(body);
  const face = buildChassis(THREE, own, g, m, body);
  buildTop(THREE, g, m, body, m.black);
  const disc = buildDisc(THREE, own, deck);
  const shards = buildShards(THREE, own, disc, deck);
  const arm = buildArm(THREE, own, g, m, deck);
  const lid = buildLid(THREE, own, g, m, deck);
  const award = buildAward(THREE, own, g, m, deck);
  const fx = buildFx(THREE, own, deck);
  return { mast, deck, body, disc, shards, arm, lid, award, fx, ...face };
}
