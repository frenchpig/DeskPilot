/**
 * Piezas del «golpe» del Ship it (piel Golpe): el decorado volado que baja de la tramoya (tablado, proscenio con rótulo
 * de recortes, marquesina, telón, fondo de abanico, focos y candilejas), la tarjeta de aviso con sus dos mitades y los
 * efectos (estela de recortes, confeti, humo y viñetas). Solo construye; la animación vive en `rocket.ts`.
 */
import type * as ThreeNs from 'three';
import { boxAt, curtainGeometry, mergeColored, slantPrism, type Curtain } from './world-geo.ts';
import { MARQUEE_WORD, burstTexture, callingCardTexture, canPaint, cardBackTexture, lettersTexture } from './rocket-tex.ts';
import { beamTexture, glowTexture, stageTexture, starTexture } from './world-tex.ts';
import { beamGeometry } from './world-geo.ts';

type Three = typeof ThreeNs;
/** Registra un recurso para liberarlo en `dispose`. */
export type Own = <T extends { dispose(): void }>(o: T) => T;

export const INK0 = 0x090707;
export const INK1 = 0x141110;
export const INK2 = 0x231e1e;
export const INK3 = 0x352e2e;
export const PAPER = 0xf9f8f5;
export const RED = 0xdd0011;
export const RED_HOT = 0xff2b3c;
export const RED_DEEP = 0xa90000;
export const YELLOW = 0xf9db38;
export const BEAM_WARM = 0xfff0e8;

/** Alto del tablado (cara de las tablas). */
export const FLOOR_Y = 0.12;
/** Media anchura y medio fondo del tablado. */
export const DECK_HW = 0.73;
export const DECK_HD = 0.49;
/** Centro de la tarjeta en reposo sobre el elevador. */
export const CARD_HOME = { x: 0, y: FLOOR_Y + 0.44, z: 0.12 } as const;
export const CARD_W = 0.6;
export const CARD_H = 0.38;
/** Pilares del proscenio (x) y alto del rótulo. */
export const PILLAR_X = 0.64;
export const HEADER_Y = FLOOR_Y + 1.2;
/** Vara de la que cuelga el decorado. */
export const BATTEN_Y = HEADER_Y + 0.48;
export const BULBS = 22;
export const CONFETTI = 96;
export const TRAIL = 26;
export const SMOKE = 14;

/** Foco de un pilar: pivote orientable, haz y lente. */
export interface Spot {
  pivot: ThreeNs.Group;
  beam: ThreeNs.Mesh;
  beamMat: ThreeNs.MeshBasicMaterial;
  lensMat: ThreeNs.MeshBasicMaterial;
  pool: ThreeNs.Mesh;
  poolMat: ThreeNs.MeshBasicMaterial;
  side: number;
}

/** Mitad de telón: grupo con pivote en el borde exterior y su geometría animable. */
export interface CurtainHalf {
  rig: ThreeNs.Group;
  mesh: ThreeNs.Mesh;
  folds: Curtain;
  side: number;
}

/** Decorado volado completo. */
export interface StageSet {
  group: ThreeNs.Group;
  pillars: ThreeNs.Group[];
  header: ThreeNs.Group;
  letters: ThreeNs.Mesh[];
  bulbs: ThreeNs.InstancedMesh;
  bulbPos: ThreeNs.Vector3[];
  curtains: CurtainHalf[];
  valance: Curtain;
  fan: ThreeNs.Group;
  fanMats: ThreeNs.MeshBasicMaterial[];
  spots: Spot[];
  footMat: ThreeNs.MeshBasicMaterial;
  footGlowMat: ThreeNs.MeshBasicMaterial;
  leaves: ThreeNs.Group[];
  lift: ThreeNs.Group;
  ropes: ThreeNs.Mesh[];
  snapRope: ThreeNs.Mesh;
}

/** Tarjeta de aviso entera, sus mitades rasgadas y el tajo de verificación. */
export interface CardSet {
  rig: ThreeNs.Group;
  card: ThreeNs.Mesh;
  halves: ThreeNs.Mesh[];
  scan: ThreeNs.Mesh;
  frontMat: ThreeNs.MeshBasicMaterial;
}

/** Efectos de partículas y viñetas. */
export interface FxSet {
  trail: ThreeNs.InstancedMesh;
  confetti: ThreeNs.InstancedMesh;
  smoke: ThreeNs.InstancedMesh;
  smokeMat: ThreeNs.MeshBasicMaterial;
  win: ThreeNs.Sprite;
  winMat: ThreeNs.SpriteMaterial;
  fail: ThreeNs.Sprite;
  failMat: ThreeNs.SpriteMaterial;
  slash: ThreeNs.Mesh;
  slashMat: ThreeNs.MeshBasicMaterial;
}

/** Textura propia si hay lienzo; `undefined` en Node. */
function maybe(own: Own, make: () => ThreeNs.Texture): ThreeNs.Texture | undefined {
  return canPaint() ? own(make()) : undefined;
}

/** Material aditivo sin escritura de profundidad (haces, brillos, tajos). */
function additive(THREE: Three, own: Own, color: number, opacity: number, map?: ThreeNs.Texture, extra: ThreeNs.MeshBasicMaterialParameters = {}): ThreeNs.MeshBasicMaterial {
  return own(new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, ...(map ? { map } : {}), ...extra,
  }));
}

/** Tablado: losa negra con filos rojo y papel, tablas con banda oblicua y trampilla con dos hojas abatibles y elevador. */
function buildDeck(THREE: Three, own: Own, group: ThreeNs.Group): Pick<StageSet, 'leaves' | 'lift'> {
  const deck = new THREE.Mesh(own(mergeColored(THREE, [
    { geo: boxAt(THREE, DECK_HW * 2 - 0.1, 0.05, DECK_HD * 2 - 0.08, 0, 0.025, 0), color: INK0 },
    { geo: boxAt(THREE, DECK_HW * 2, 0.07, DECK_HD * 2, 0, 0.085, 0), color: INK1 },
    { geo: boxAt(THREE, DECK_HW * 2 - 0.16, 0.03, 0.02, 0, 0.07, DECK_HD + 0.005), color: RED },
    { geo: boxAt(THREE, DECK_HW * 2 + 0.01, 0.012, 0.02, 0, 0.114, DECK_HD + 0.005), color: PAPER },
    { geo: boxAt(THREE, 0.02, 0.03, DECK_HD * 2 - 0.16, -DECK_HW - 0.005, 0.07, 0), color: RED },
    { geo: boxAt(THREE, 0.02, 0.03, DECK_HD * 2 - 0.16, DECK_HW + 0.005, 0.07, 0), color: RED },
    { geo: boxAt(THREE, 0.06, 0.06, 0.06, -DECK_HW + 0.03, 0.06, DECK_HD - 0.01), color: PAPER },
    { geo: boxAt(THREE, 0.06, 0.06, 0.06, DECK_HW - 0.03, 0.06, DECK_HD - 0.01), color: PAPER },
  ])), own(new THREE.MeshLambertMaterial({ vertexColors: true })));
  const boardsTex = maybe(own, () => stageTexture(THREE));
  if (boardsTex) boardsTex.repeat.set(0.5, 0.33);
  const boards = new THREE.Mesh(own(new THREE.PlaneGeometry(DECK_HW * 2 - 0.04, DECK_HD * 2 - 0.04)), own(new THREE.MeshLambertMaterial({ color: boardsTex ? 0xffffff : INK2, ...(boardsTex ? { map: boardsTex } : {}) })));
  boards.rotation.x = -Math.PI / 2;
  boards.position.y = FLOOR_Y + 0.001;
  const pit = new THREE.Mesh(own(new THREE.PlaneGeometry(0.42, 0.3)), own(new THREE.MeshBasicMaterial({ color: INK0 })));
  pit.rotation.x = -Math.PI / 2;
  pit.position.set(CARD_HOME.x, FLOOR_Y + 0.003, CARD_HOME.z);
  group.add(deck, boards, pit);

  const leafGeo = own(new THREE.BoxGeometry(0.21, 0.014, 0.3));
  leafGeo.translate(0.105, 0, 0);
  const leafMat = own(new THREE.MeshLambertMaterial({ color: INK3 }));
  const stripeGeo = own(new THREE.BoxGeometry(0.03, 0.016, 0.3));
  const stripeMat = own(new THREE.MeshBasicMaterial({ color: RED }));
  const leaves = [-1, 1].map((side) => {
    const hinge = new THREE.Group();
    hinge.position.set(CARD_HOME.x + side * 0.21, FLOOR_Y + 0.008, CARD_HOME.z);
    hinge.rotation.y = side > 0 ? Math.PI : 0;
    const leaf = new THREE.Mesh(leafGeo, leafMat);
    const stripe = new THREE.Mesh(stripeGeo, stripeMat);
    stripe.position.x = 0.17;
    hinge.add(leaf, stripe);
    group.add(hinge);
    return hinge;
  });

  const lift = new THREE.Group();
  const plate = new THREE.Mesh(own(new THREE.BoxGeometry(0.34, 0.03, 0.2)), own(new THREE.MeshLambertMaterial({ color: INK2 })));
  const plateEdge = new THREE.Mesh(own(new THREE.BoxGeometry(0.35, 0.012, 0.21)), stripeMat);
  plateEdge.position.y = 0.018;
  const post = new THREE.Mesh(own(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 8)), leafMat);
  post.position.y = -0.15;
  const clamp = new THREE.Mesh(own(new THREE.BoxGeometry(0.08, 0.05, 0.05)), own(new THREE.MeshLambertMaterial({ color: PAPER })));
  clamp.position.y = 0.045;
  lift.add(plate, plateEdge, post, clamp);
  lift.position.set(CARD_HOME.x, FLOOR_Y - 0.2, CARD_HOME.z);
  group.add(lift);
  return { leaves, lift };
}

/** Pilar del proscenio: panel negro, panel rojo cortado y filo de papel, con rombos blancos y zapata. */
function buildPillar(THREE: Three, own: Own, side: number, mats: { ink: ThreeNs.Material; red: ThreeNs.Material; paper: ThreeNs.Material }): ThreeNs.Group {
  const rig = new THREE.Group();
  rig.position.set(side * PILLAR_X, FLOOR_Y, -0.08);
  const back = new THREE.Mesh(own(slantPrism(THREE, side * 0.12)), mats.ink);
  back.scale.set(0.2, HEADER_Y - FLOOR_Y + 0.05, 0.2);
  const red = new THREE.Mesh(own(slantPrism(THREE, -side * 0.1)), mats.red);
  red.scale.set(0.15, HEADER_Y - FLOOR_Y - 0.08, 0.22);
  red.position.set(side * 0.02, 0, 0.015);
  const sliver = new THREE.Mesh(own(new THREE.BoxGeometry(0.035, 1, 0.23)), mats.paper);
  sliver.scale.y = HEADER_Y - FLOOR_Y - 0.14;
  sliver.position.set(-side * 0.075, sliver.scale.y / 2, 0.02);
  const foot = new THREE.Mesh(own(new THREE.BoxGeometry(0.26, 0.06, 0.26)), mats.ink);
  foot.position.y = 0.03;
  rig.add(back, red, sliver, foot);
  const studGeo = own(new THREE.BoxGeometry(0.05, 0.05, 0.02));
  for (let i = 0; i < 4; i += 1) {
    const stud = new THREE.Mesh(studGeo, mats.paper);
    stud.rotation.z = Math.PI / 4;
    stud.position.set(side * 0.02, 0.22 + i * 0.24, 0.13);
    rig.add(stud);
  }
  return rig;
}

/** Rótulo del proscenio: panel inclinado con filos y las letras recortadas de `MARQUEE_WORD`. */
function buildHeader(THREE: Three, own: Own, mats: { ink: ThreeNs.Material; red: ThreeNs.Material; paper: ThreeNs.Material }): Pick<StageSet, 'header' | 'letters'> {
  const header = new THREE.Group();
  header.position.set(0, HEADER_Y, -0.08);
  const panel = new THREE.Mesh(own(slantPrism(THREE, 0.1)), mats.ink);
  panel.scale.set(1.6, 0.3, 0.2);
  panel.position.y = -0.04;
  const band = new THREE.Mesh(own(new THREE.BoxGeometry(1.52, 0.05, 0.22)), mats.red);
  band.position.y = -0.045;
  const lip = new THREE.Mesh(own(new THREE.BoxGeometry(1.5, 0.018, 0.225)), mats.paper);
  lip.position.y = -0.074;
  header.add(panel, band, lip);
  const atlas = maybe(own, () => lettersTexture(THREE));
  const n = MARQUEE_WORD.length;
  const tileGeo = own(new THREE.BoxGeometry(0.17, 0.21, 0.02));
  const letters = [...MARQUEE_WORD].map((_, i) => {
    const tex = atlas ? own(atlas.clone()) : undefined;
    if (tex) {
      tex.repeat.set(1 / n, 1);
      tex.offset.set(i / n, 0);
    }
    const face = own(new THREE.MeshBasicMaterial({ color: tex ? 0xffffff : [RED, PAPER, INK0, PAPER, RED][i % 5], ...(tex ? { map: tex } : {}) }));
    const m = new THREE.Mesh(tileGeo, [mats.ink, mats.ink, mats.ink, mats.ink, face, mats.ink]);
    m.position.set((i - (n - 1) / 2) * 0.22, 0.13, 0.115);
    m.rotation.z = (i % 2 ? 1 : -1) * (0.05 + 0.03 * (i % 3));
    header.add(m);
    return m;
  });
  return { header, letters };
}

/** Bombillas de marquesina bajo el rótulo y por el canto interior de los pilares. */
function buildBulbs(THREE: Three, own: Own): Pick<StageSet, 'bulbs' | 'bulbPos'> {
  const bulbs = new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.042, 0.042, 0.03)), own(new THREE.MeshBasicMaterial({ color: 0xffffff })), BULBS);
  bulbs.frustumCulled = false;
  const bulbPos: ThreeNs.Vector3[] = [];
  const side = 6;
  for (let i = 0; i < side; i += 1) bulbPos.push(new THREE.Vector3(-PILLAR_X + 0.1, FLOOR_Y + 0.2 + i * 0.17, 0.04));
  const top = BULBS - side * 2;
  for (let i = 0; i < top; i += 1) bulbPos.push(new THREE.Vector3(-0.48 + (i / (top - 1)) * 0.96, HEADER_Y - 0.1, 0.04));
  for (let i = side - 1; i >= 0; i -= 1) bulbPos.push(new THREE.Vector3(PILLAR_X - 0.1, FLOOR_Y + 0.2 + i * 0.17, 0.04));
  const m4 = new THREE.Matrix4();
  bulbPos.forEach((p, i) => bulbs.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)));
  bulbs.setColorAt(0, new THREE.Color(0xffffff));
  return { bulbs, bulbPos };
}

/** Telón de terciopelo en dos mitades (pivote en el borde exterior) y bambalina de pliegues. */
function buildCurtains(THREE: Three, own: Own, group: ThreeNs.Group): Pick<StageSet, 'curtains' | 'valance'> {
  const mat = own(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const w = PILLAR_X - 0.08;
  const h = HEADER_Y - FLOOR_Y - 0.12;
  const curtains = [-1, 1].map((side) => {
    const folds = curtainGeometry(THREE, w, h, 3, 0.03);
    own(folds.geo);
    const rig = new THREE.Group();
    rig.position.set(side * (PILLAR_X - 0.08), FLOOR_Y, -0.2);
    const mesh = new THREE.Mesh(folds.geo, mat);
    mesh.position.x = -side * w / 2;
    rig.add(mesh);
    group.add(rig);
    return { rig, mesh, folds, side };
  });
  const valance = curtainGeometry(THREE, PILLAR_X * 2 - 0.12, 0.17, 7, 0.02);
  own(valance.geo);
  const top = new THREE.Mesh(valance.geo, mat);
  top.position.set(0, HEADER_Y - 0.26, -0.12);
  group.add(top);
  return { curtains, valance };
}

/** Fondo tras el telón: panel negro con abanico de cuchillas de papel y estrella central (se revela al abrir). */
function buildBackdrop(THREE: Three, own: Own, group: ThreeNs.Group): Pick<StageSet, 'fan' | 'fanMats'> {
  const cy = FLOOR_Y + 0.55;
  const wall = new THREE.Mesh(own(new THREE.BoxGeometry(PILLAR_X * 2 - 0.1, HEADER_Y - FLOOR_Y, 0.03)), own(new THREE.MeshBasicMaterial({ color: INK0 })));
  wall.position.set(0, FLOOR_Y + (HEADER_Y - FLOOR_Y) / 2, -0.3);
  group.add(wall);
  const fan = new THREE.Group();
  fan.position.set(0, cy, -0.28);
  const fanMats = [RED, PAPER, INK3].map((c) => own(new THREE.MeshBasicMaterial({ color: c })));
  const bladeGeo = own(slantPrism(THREE, 0.35));
  for (let i = 0; i < 12; i += 1) {
    const blade = new THREE.Mesh(bladeGeo, fanMats[i % 3]);
    blade.scale.set(0.13, i % 2 ? 0.48 : 0.6, 0.008);
    blade.rotation.z = (i / 12) * Math.PI * 2;
    fan.add(blade);
  }
  const starTex = maybe(own, () => starTexture(THREE));
  const star = new THREE.Mesh(own(new THREE.CircleGeometry(0.17, 16)), own(new THREE.MeshBasicMaterial({ color: starTex ? 0xffffff : RED, ...(starTex ? { map: starTex } : {}) })));
  star.position.z = 0.012;
  fan.add(star);
  group.add(fan);
  return { fan, fanMats };
}

/** Focos de los pilares: horquilla, lata con viseras, lente, haz aditivo y charco de luz sobre las tablas. */
function buildSpots(THREE: Three, own: Own, group: ThreeNs.Group, mats: { ink: ThreeNs.Material; red: ThreeNs.Material }): Spot[] {
  const beamTex = maybe(own, () => beamTexture(THREE));
  const poolTex = maybe(own, () => glowTexture(THREE));
  const canGeo = own(new THREE.CylinderGeometry(0.07, 0.085, 0.2, 10));
  canGeo.rotateX(Math.PI / 2);
  const ringGeo = own(new THREE.TorusGeometry(0.075, 0.012, 6, 16));
  const doorGeo = own(new THREE.BoxGeometry(0.15, 0.008, 0.08));
  const yokeGeo = own(new THREE.BoxGeometry(0.02, 0.16, 0.03));
  const barGeo = own(new THREE.BoxGeometry(0.22, 0.02, 0.03));
  const lensGeo = own(new THREE.CircleGeometry(0.066, 16));
  const beamGeo = own(beamGeometry(THREE, 1, 0.3, true));
  const poolGeo = own(new THREE.PlaneGeometry(1, 1));
  return [-1, 1].map((side) => {
    const base = new THREE.Group();
    base.position.set(side * PILLAR_X, HEADER_Y + 0.12, 0.02);
    const bar = new THREE.Mesh(barGeo, mats.ink);
    bar.position.y = -0.02;
    base.add(bar);
    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(yokeGeo, mats.red);
      arm.position.set(s * 0.1, 0.06, 0);
      base.add(arm);
    }
    const pivot = new THREE.Group();
    pivot.position.y = 0.1;
    const can = new THREE.Mesh(canGeo, mats.ink);
    const ring = new THREE.Mesh(ringGeo, mats.red);
    ring.position.z = 0.1;
    const lensMat = own(new THREE.MeshBasicMaterial({ color: BEAM_WARM }));
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.z = 0.101;
    pivot.add(can, ring, lens);
    for (let k = 0; k < 4; k += 1) {
      const door = new THREE.Mesh(doorGeo, mats.ink);
      const a = (k / 4) * Math.PI * 2;
      door.position.set(Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0.14);
      door.rotation.z = a + Math.PI / 2;
      door.rotation.x = 0.35;
      pivot.add(door);
    }
    const beamMat = additive(THREE, own, BEAM_WARM, 0, beamTex, { side: THREE.DoubleSide, fog: false });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.z = 0.1;
    pivot.add(beam);
    base.add(pivot);
    const poolMat = additive(THREE, own, BEAM_WARM, 0, poolTex);
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.scale.setScalar(0.5);
    group.add(base, pool);
    return { pivot, beam, beamMat, lensMat, pool, poolMat, side };
  });
}

/** Candilejas: conchas negras con bombilla y resplandor a lo largo del borde del tablado. */
function buildFootlights(THREE: Three, own: Own, group: ThreeNs.Group, ink: ThreeNs.Material): Pick<StageSet, 'footMat' | 'footGlowMat'> {
  const shellGeo = own(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 8, 1, false, 0, Math.PI));
  shellGeo.rotateZ(Math.PI / 2);
  const bulbGeo = own(new THREE.BoxGeometry(0.05, 0.025, 0.025));
  const glowGeo = own(new THREE.PlaneGeometry(0.22, 0.14));
  const footMat = own(new THREE.MeshBasicMaterial({ color: BEAM_WARM }));
  const glowTex = maybe(own, () => glowTexture(THREE));
  const footGlowMat = additive(THREE, own, BEAM_WARM, 0.3, glowTex);
  for (let i = 0; i < 7; i += 1) {
    const x = -0.54 + i * 0.18;
    const shell = new THREE.Mesh(shellGeo, ink);
    shell.position.set(x, FLOOR_Y, DECK_HD - 0.06);
    shell.rotation.x = -Math.PI / 2 - 0.5;
    const bulb = new THREE.Mesh(bulbGeo, footMat);
    bulb.position.set(x, FLOOR_Y + 0.02, DECK_HD - 0.07);
    const glow = new THREE.Mesh(glowGeo, footGlowMat);
    glow.position.set(x, FLOOR_Y + 0.08, DECK_HD - 0.08);
    group.add(shell, bulb, glow);
  }
  return { footMat, footGlowMat };
}

/** Vara de tramoya y cuerdas que suben al peine (fuera de cuadro). */
function buildRigging(THREE: Three, own: Own, group: ThreeNs.Group, mats: { ink: ThreeNs.Material; red: ThreeNs.Material }): Pick<StageSet, 'ropes' | 'snapRope'> {
  const batten = new THREE.Mesh(own(new THREE.CylinderGeometry(0.025, 0.025, PILLAR_X * 2 + 0.4, 8)), mats.ink);
  batten.rotation.z = Math.PI / 2;
  batten.position.set(0, BATTEN_Y, -0.08);
  const ropeMat = own(new THREE.MeshLambertMaterial({ color: 0xcfc8bd }));
  const ropeGeo = own(new THREE.CylinderGeometry(0.008, 0.008, 1, 5));
  ropeGeo.translate(0, 0.5, 0);
  const tagGeo = own(new THREE.BoxGeometry(0.05, 0.08, 0.012));
  group.add(batten);
  const ropes: ThreeNs.Mesh[] = [];
  const anchors: [number, number, number, number][] = [
    [-PILLAR_X - 0.18, BATTEN_Y, -0.08, 20], [PILLAR_X + 0.18, BATTEN_Y, -0.08, 20],
    [-PILLAR_X, HEADER_Y + 0.06, -0.08, BATTEN_Y - HEADER_Y - 0.06], [PILLAR_X, HEADER_Y + 0.06, -0.08, BATTEN_Y - HEADER_Y - 0.06],
    [-DECK_HW + 0.02, FLOOR_Y, DECK_HD - 0.03, 20], [DECK_HW - 0.02, FLOOR_Y, DECK_HD - 0.03, 20],
  ];
  for (const [x, y, z, len] of anchors) {
    const rope = new THREE.Mesh(ropeGeo, ropeMat);
    rope.position.set(x, y, z);
    rope.scale.y = len;
    const tag = new THREE.Mesh(tagGeo, mats.red);
    tag.position.y = 0.35 / len;
    tag.scale.y = 1 / len;
    rope.add(tag);
    group.add(rope);
    ropes.push(rope);
  }
  return { ropes, snapRope: ropes[5] };
}

/**
 * Decorado volado completo.
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @returns piezas animables del escenario.
 */
export function buildStageSet(THREE: Three, own: Own): StageSet {
  const group = new THREE.Group();
  const mats = {
    ink: own(new THREE.MeshLambertMaterial({ color: INK1 })),
    red: own(new THREE.MeshBasicMaterial({ color: RED })),
    paper: own(new THREE.MeshLambertMaterial({ color: PAPER, emissive: 0x2a2626 })),
  };
  const deck = buildDeck(THREE, own, group);
  const pillars = [-1, 1].map((side) => buildPillar(THREE, own, side, mats));
  group.add(...pillars);
  const head = buildHeader(THREE, own, mats);
  group.add(head.header);
  const marquee = buildBulbs(THREE, own);
  group.add(marquee.bulbs);
  const curtains = buildCurtains(THREE, own, group);
  const backdrop = buildBackdrop(THREE, own, group);
  const spots = buildSpots(THREE, own, group, mats);
  const foot = buildFootlights(THREE, own, group, mats.ink);
  const rig = buildRigging(THREE, own, group, mats);
  return { group, pillars, ...head, ...marquee, ...curtains, ...backdrop, spots, ...foot, ...deck, ...rig };
}

/**
 * Tarjeta de aviso: anverso con la nota de rescate, reverso rojo con el antifaz, canto rojo; dos mitades para el tajo
 * del fallo y una raya de luz que la recorre al verificarla.
 */
export function buildCard(THREE: Three, own: Own): CardSet {
  const front = maybe(own, () => callingCardTexture(THREE));
  const back = maybe(own, () => cardBackTexture(THREE));
  const edge = own(new THREE.MeshBasicMaterial({ color: RED }));
  const faceMat = (tex: ThreeNs.Texture | undefined, color: number): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({ color: tex ? 0xffffff : color, ...(tex ? { map: tex } : {}) }));
  const frontMat = faceMat(front, PAPER);
  const card = new THREE.Mesh(own(new THREE.BoxGeometry(CARD_W, CARD_H, 0.014)), [edge, edge, edge, edge, frontMat, faceMat(back, RED)]);
  const rig = new THREE.Group();
  rig.add(card);
  const scan = new THREE.Mesh(own(new THREE.PlaneGeometry(CARD_W + 0.08, 0.035)), additive(THREE, own, 0xffffff, 0.9));
  scan.position.z = 0.012;
  scan.rotation.z = -0.12;
  scan.visible = false;
  rig.add(scan);
  const halfGeo = own(new THREE.BoxGeometry(CARD_W / 2, CARD_H, 0.014));
  const halves = [0, 1].map((k) => {
    const half = (tex: ThreeNs.Texture | undefined, flip: boolean, color: number): ThreeNs.MeshBasicMaterial => {
      const t = tex ? own(tex.clone()) : undefined;
      if (t) {
        t.repeat.set(0.5, 1);
        t.offset.set(flip ? (1 - k) * 0.5 : k * 0.5, 0);
      }
      return faceMat(t, color);
    };
    const m = new THREE.Mesh(halfGeo, [edge, edge, edge, edge, half(front, false, PAPER), half(back, true, RED)]);
    m.visible = false;
    return m;
  });
  return { rig, card, halves, scan, frontMat };
}

/** Estela de recortes, confeti, humo, viñetas de éxito y alarma y el tajo blanco del fallo. */
export function buildFx(THREE: Three, own: Own): FxSet {
  const trail = new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.16, 0.1, 0.006)), own(new THREE.MeshBasicMaterial({ color: 0xffffff })), TRAIL);
  const confetti = new THREE.InstancedMesh(own(new THREE.PlaneGeometry(0.05, 0.1)), own(new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })), CONFETTI);
  const smokeMat = own(new THREE.MeshBasicMaterial({ color: 0x2a2424, transparent: true, opacity: 0.55, depthWrite: false }));
  const smoke = new THREE.InstancedMesh(own(new THREE.IcosahedronGeometry(0.1, 0)), smokeMat, SMOKE);
  const black = new THREE.Color(INK0);
  for (const mesh of [trail, confetti, smoke]) {
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.setColorAt(0, black);
  }
  const sprite = (kind: 'win' | 'fail'): { s: ThreeNs.Sprite; m: ThreeNs.SpriteMaterial } => {
    const map = maybe(own, () => burstTexture(THREE, kind));
    const m = own(new THREE.SpriteMaterial({ color: map ? 0xffffff : kind === 'win' ? RED : INK0, transparent: true, depthWrite: false, fog: false, ...(map ? { map } : {}) }));
    const s = new THREE.Sprite(m);
    s.visible = false;
    return { s, m };
  };
  const win = sprite('win');
  const fail = sprite('fail');
  const slashMat = additive(THREE, own, 0xffffff, 0);
  const slash = new THREE.Mesh(own(new THREE.PlaneGeometry(1.4, 0.07)), slashMat);
  slash.rotation.z = -0.6;
  slash.visible = false;
  return { trail, confetti, smoke, smokeMat, win: win.s, winMat: win.m, fail: fail.s, failMat: fail.m, slash, slashMat };
}
