/**
 * Torre del Mundo Expediente: cada sesión es un expediente, una pila de carpetas de manila sobre un secante de cuero que
 * crece con el trabajo, coronada por el dado de la tirada. Trabajando, el dado rueda y salta y vuelan hojas; esperando,
 * flota con una duda encima y el cigarrillo del cenicero humea; en fallo la pila se desploma, el dado cae de lado y un
 * sello rojo marca el expediente. La tarjeta mecanografiada apoyada al frente escribe mientras hay trabajo. Los
 * materiales son propios de cada torre (para atenuarla); geometrías y texturas se comparten.
 */
import type * as ThreeNs from 'three';
import type { TowerPulse } from '../unix/world-fsn.ts';
import type { TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { boxAt, cylAt, dieGeometry, mergeParts } from './world-geo.ts';
import { prefersCalm, rand, shared, type Own, type Three } from './world-kit.ts';
import { dieHop, stackCuts, type DiePose } from './world-logic.ts';
import { EX } from './world-palette.ts';
import { createSmoke } from './world-smoke.ts';
import { blobTexture, dieAtlas, glowTexture, glyphTexture, leatherTexture, paperTexture, ringTexture, stampTexture, typedTexture } from './world-tex.ts';

const FOLDERS = 16;
const STACK_W = 0.84;
const STACK_D = 0.62;
const DIE = 0.34;
const SHEETS = 8;
const PUFFS = 6;
const EMBER = { x: 0.5, y: 0.058, z: 0.5 } as const;
const SMOKE_TINT = [0.62, 0.72, 0.78] as const;
const FOLDER_COLORS = [EX.manila, EX.manila, 0xe0b45f, EX.paper, EX.manila, 0x6d9a9c, 0xa8403a, 0x5d7f93, 0x8b8a55, 0xe0b45f];

interface Geos {
  unit: ThreeNs.BoxGeometry;
  plane: ThreeNs.PlaneGeometry;
  die: ThreeNs.BufferGeometry;
  props: ThreeNs.BufferGeometry;
}

/** Geometrías compartidas por todas las torres. */
function geos(THREE: Three, own: Own): Geos {
  return {
    unit: shared('ex:unit', () => new THREE.BoxGeometry(1, 1, 1), own),
    plane: shared('ex:plane', () => new THREE.PlaneGeometry(1, 1), own),
    die: shared('ex:die', () => dieGeometry(THREE), own),
    props: shared('ex:tower-props', () => mergeParts(THREE, [
      { geo: cylAt(THREE, 0.1, 0.085, 0.034, EMBER.x, 0, EMBER.z, 18), color: EX.brass },
      { geo: cylAt(THREE, 0.078, 0.078, 0.01, EMBER.x, 0.028, EMBER.z, 18), color: 0x16100a },
      { geo: boxAt(THREE, 0.15, 0.014, 0.016, EMBER.x - 0.02, 0.058, EMBER.z - 0.01, 0.35), color: EX.parch },
      { geo: boxAt(THREE, 0.34, 0.016, 0.016, -0.56, 0.01, -0.12, 1.2), color: 0xc9a227 },
      { geo: boxAt(THREE, 0.04, 0.016, 0.016, -0.46, 0.01, -0.27, 1.2), color: 0x3a1f18 },
    ]), own),
  };
}

/**
 * Viste la torre de una sesión como pila de expedientes con su dado.
 *
 * @param args grupo de la torre, piezas base (se ocultan), paleta y registro de recursos.
 * @returns piel actualizable por fotograma.
 */
export function createExpedienteTowerSkin(args: TowerSkinArgs): TowerSkin {
  const { THREE, own, group, segs, cap } = args;
  for (const s of segs) s.visible = false;
  cap.visible = false;
  const calm = prefersCalm();
  const g = geos(THREE, own);
  const seed = group.position.x * 1.7 + group.position.z;
  const cuts = stackCuts(FOLDERS, seed);
  const glow = shared('ex:glow', () => glowTexture(THREE), own);
  const lambert = (p: ThreeNs.MeshLambertMaterialParameters): ThreeNs.MeshLambertMaterial => own(new THREE.MeshLambertMaterial(p));
  const flat = (p: ThreeNs.MeshBasicMaterialParameters): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial(p));

  const blotterMat = lambert({ map: shared('ex:leather', () => leatherTexture(THREE), own) });
  const folderMat = lambert({ map: shared('ex:paper', () => paperTexture(THREE), own) });
  const tabMat = lambert({ map: shared('ex:paper', () => paperTexture(THREE), own) });
  const sheetMat = lambert({ color: 0xefe4c4 });
  const dieMat = lambert({ map: shared('ex:die-atlas', () => dieAtlas(THREE), own) });
  const propsMat = lambert({ vertexColors: true });
  const flyMat = lambert({ map: shared('ex:typed', () => typedTexture(THREE), own), side: THREE.DoubleSide });
  const cardTex = own(shared('ex:typed', () => typedTexture(THREE), own).clone());
  cardTex.repeat.set(0.62, 0.28);
  cardTex.needsUpdate = true;
  const cardMat = lambert({ map: cardTex, color: 0xf3dd8a });
  const stampMat = flat({ map: shared('ex:stamp', () => stampTexture(THREE), own), transparent: true, depthWrite: false, opacity: 0 });
  const blobMat = flat({ map: shared('ex:blob', () => blobTexture(THREE), own), transparent: true, depthWrite: false, opacity: 0.8 });
  const ringMat = flat({ map: shared('ex:ring', () => ringTexture(THREE), own), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: EX.ochre, opacity: 0.8 });
  const poolMat = flat({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: EX.ochre, opacity: 0.3 });
  const emberMat = flat({ color: EX.amber });
  const glyphQ = shared('ex:glyph-q', () => glyphTexture(THREE, '?'), own);
  const glyphX = shared('ex:glyph-x', () => glyphTexture(THREE, '!'), own);
  const spriteMat = own(new THREE.SpriteMaterial({ map: glyphQ, transparent: true, depthWrite: false, opacity: 0 }));
  const mats = [blotterMat, folderMat, tabMat, sheetMat, dieMat, propsMat, flyMat];

  const place = (mesh: ThreeNs.Mesh, rx: number, y: number, sx = 1, sz = 1): ThreeNs.Mesh => {
    mesh.rotation.x = rx;
    mesh.position.y = y;
    mesh.scale.set(sx, sz, 1);
    group.add(mesh);
    return mesh;
  };
  place(new THREE.Mesh(g.plane, blotterMat), -Math.PI / 2, 0.003, 1.38, 1.38);
  place(new THREE.Mesh(g.plane, blobMat), -Math.PI / 2, 0.008, 1.5, 1.5);
  const pool = place(new THREE.Mesh(g.plane, poolMat), -Math.PI / 2, 0.011, 2.1, 2.1);
  const ring = place(new THREE.Mesh(g.plane, ringMat), -Math.PI / 2, 0.013, 1.5, 1.5);
  const stamp = place(new THREE.Mesh(g.plane, stampMat), -Math.PI / 2, 1, 0.5, 0.5);
  group.add(new THREE.Mesh(g.props, propsMat));
  const ember = new THREE.Mesh(g.die, emberMat);
  ember.scale.setScalar(0.022);
  ember.position.set(EMBER.x + 0.075, EMBER.y, EMBER.z - 0.035);
  group.add(ember);
  const smoke = createSmoke(THREE, own, PUFFS, 0.26, 0.95, SMOKE_TINT);
  group.add(smoke.points);

  const inst = (geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, n: number): ThreeNs.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.frustumCulled = false;
    group.add(mesh);
    return own(mesh);
  };
  const folders = inst(g.unit, folderMat, FOLDERS);
  const tabs = inst(g.unit, tabMat, FOLDERS);
  const sheets = inst(g.unit, sheetMat, FOLDERS);
  const fly = inst(g.plane, flyMat, SHEETS);
  const dieMesh = new THREE.Mesh(g.die, dieMat);
  dieMesh.scale.setScalar(DIE);
  const card = new THREE.Mesh(g.plane, cardMat);
  card.position.set(0.16, 0.2, 0.43);
  card.rotation.x = -0.2;
  card.scale.set(0.5, 0.34, 1);
  const sprite = new THREE.Sprite(spriteMat);
  sprite.scale.setScalar(0.34);
  group.add(dieMesh, card, sprite);

  const col = new THREE.Color();
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const hop: DiePose = { y: 0, rz: 0, ry: 0 };
  const jit = Array.from({ length: FOLDERS }, (_, i) => ({
    x: (rand(seed + i * 3.1) - 0.5) * 0.07,
    z: (rand(seed + i * 5.3 + 1) - 0.5) * 0.06,
    yaw: (rand(seed + i * 7.7 + 2) - 0.5) * 0.16,
    slide: rand(seed + i * 2.9 + 3) - 0.35,
    twist: (rand(seed + i * 4.1 + 4) - 0.5) * 0.7,
    w: STACK_W + (rand(seed + i + 5) - 0.5) * 0.08,
    d: STACK_D + (rand(seed + i + 6) - 0.5) * 0.05,
    tab: ((i * 7) % 3 - 1) * 0.27,
  }));
  for (let i = 0; i < FOLDERS; i += 1) {
    const base = FOLDER_COLORS[Math.floor(rand(seed * 2 + i * 1.9) * FOLDER_COLORS.length)];
    folders.setColorAt(i, col.setHex(base));
    tabs.setColorAt(i, col.setHex(base).offsetHSL(0, 0.02, 0.08));
    sheets.setColorAt(i, col.setHex(0xffffff));
  }
  for (const m of [folders, tabs, sheets]) if (m.instanceColor) m.instanceColor.needsUpdate = true;

  const top = { x: 0, z: 0, tilt: 0 };

  /** Recoloca las carpetas, solapas y hojas para la altura `h` y el desplome `e` (0 a 1). */
  const layout = (h: number, e: number): void => {
    for (let i = 0; i < FOLDERS; i += 1) {
      const j = jit[i];
      const y0 = cuts[i] * h;
      const th = Math.max(0.01, (cuts[i + 1] - cuts[i]) * h * 0.94);
      const f = (i + 0.5) / FOLDERS;
      const lean = e * f * f;
      const x = j.x + lean * 0.32 + e * j.slide * f * 0.16;
      const z = j.z + e * j.slide * f * 0.08;
      const yaw = j.yaw + e * j.twist * f;
      const tilt = -e * f * 0.12;
      const yc = y0 + th / 2 + 0.012;
      quat.setFromEuler(eul.set(0, yaw, tilt));
      folders.setMatrixAt(i, m4.compose(pos.set(x, yc, z), quat, scl.set(j.w, th, j.d)));
      sheets.setMatrixAt(i, m4.compose(pos.set(x + 0.022, yc + th * 0.05, z + 0.012), quat, scl.set(j.w - 0.03, Math.min(0.016, th * 0.5), j.d + 0.03)));
      const fz = j.d / 2 + 0.024;
      pos.set(x + j.tab * Math.cos(yaw) + fz * Math.sin(yaw), yc + th * 0.18, z - j.tab * Math.sin(yaw) + fz * Math.cos(yaw));
      tabs.setMatrixAt(i, m4.compose(pos, quat, scl.set(0.24, th * 0.5, 0.06)));
      if (i === FOLDERS - 1) {
        top.x = x;
        top.z = z;
        top.tilt = tilt;
      }
    }
    for (const m of [folders, tabs, sheets]) m.instanceMatrix.needsUpdate = true;
  };

  /** Posición del dado según el estado: salta, flota, reposa o cae de lado. */
  const poseDie = (p: TowerPulse, e: number, t: number): void => {
    const rest = p.h + DIE / 2 + 0.015;
    let x = top.x;
    let y = rest;
    let rz = Math.floor(rand(seed) * 4) * (Math.PI / 2);
    let ry = seed * 2;
    if (p.working) {
      dieHop(t, seed, hop);
      y += hop.y;
      rz = hop.rz;
      ry = hop.ry + seed;
    } else if (p.waiting) {
      y += 0.16 + 0.05 * Math.sin(t * 2.2 + seed);
      ry = t * 0.7 + seed;
      rz = 0.25 * Math.sin(t * 1.3 + seed) + Math.PI / 2;
    }
    x += e * 0.3;
    y -= e * 0.07;
    dieMesh.position.set(x, y, top.z + e * 0.06);
    dieMesh.rotation.set(0, ry, rz - e * 0.55);
  };

  /** Hojas que escapan de la pila mientras se trabaja. */
  const flyPapers = (h: number, t: number, on: boolean): void => {
    fly.visible = on;
    if (!on) return;
    for (let i = 0; i < SHEETS; i += 1) {
      const u = (t * 0.42 + i / SHEETS + seed) % 1;
      const a = i * 2.4 + u * 3.2;
      const r = 0.3 + u * 0.75;
      quat.setFromEuler(eul.set(u * 7 + i, a, u * 5 + i * 0.6));
      const s = u > 0.8 ? (1 - u) * 5 : 1;
      fly.setMatrixAt(i, m4.compose(pos.set(Math.cos(a) * r, h * 0.55 + u * 1.5, Math.sin(a) * r), quat, scl.set(0.2 * s, 0.26 * s, 1)));
    }
    fly.instanceMatrix.needsUpdate = true;
  };

  let err = 0;
  let lastH = -1;
  let lastErr = -1;
  let lastDim: boolean | null = null;

  return {
    update(p: TowerPulse): void {
      const dt = Math.min(p.dt, 0.1);
      const goal = p.broken ? 1 : 0;
      err += (goal - err) * (1 - Math.exp(-dt * 4));
      if (Math.abs(goal - err) < 0.003) err = goal;
      if (p.h !== lastH || err !== lastErr) {
        layout(p.h, err);
        lastH = p.h;
        lastErr = err;
      }
      const t = calm ? 0 : p.t;
      const rest = !p.working && !p.waiting && !p.broken;
      if (p.dim !== lastDim) {
        lastDim = p.dim;
        for (const m of mats) m.color.setScalar(p.dim ? 0.42 : 1);
      }
      poseDie(p, err, t);
      dieMat.emissive.setHex(p.accent).multiplyScalar(p.working ? 0.32 : p.waiting ? 0.2 : err * 0.3);
      smoke.update(EMBER.x + 0.075, EMBER.y + 0.02, EMBER.z - 0.035, t, p.waiting ? 1 : p.broken ? 0.55 : rest ? 0.4 : 0.25, seed);
      flyPapers(p.h, t, p.working && !p.dim);
      const pulse = calm ? 1 : 0.8 + 0.2 * Math.sin(p.t * 6 + seed);
      emberMat.color.setHex(EX.amber).multiplyScalar(p.waiting ? pulse : rest ? 0.45 : 0.7);
      ring.visible = p.active;
      pool.visible = p.active || p.working;
      if (p.active) {
        ringMat.color.setHex(p.accent);
        ring.scale.setScalar(1.5 + (calm ? 0 : 0.05 * Math.sin(p.t * 2.4 + seed)));
      }
      poolMat.color.setHex(p.accent);
      poolMat.opacity = p.dim ? 0.1 : p.active ? 0.34 : 0.2;

      const flag = p.waiting || p.broken;
      spriteMat.opacity += ((flag && !p.dim ? 1 : 0) - spriteMat.opacity) * (1 - Math.exp(-dt * 8));
      spriteMat.map = p.broken ? glyphX : glyphQ;
      sprite.position.set(dieMesh.position.x, dieMesh.position.y + 0.5 + (calm ? 0 : 0.04 * Math.sin(p.t * 3)), dieMesh.position.z);
      stampMat.opacity += ((p.broken ? 0.9 : 0) - stampMat.opacity) * (1 - Math.exp(-dt * 6));
      stamp.position.set(top.x - 0.05, p.h + 0.012, top.z + 0.02);
      stamp.rotation.z = 0.4;
      cardTex.offset.y = calm ? 0 : p.working ? (1 - (p.t * 0.18 + seed) % 1) : cardTex.offset.y;
      cardMat.color.setHex(p.broken ? 0xe89a8a : 0xf3dd8a).multiplyScalar(p.dim ? 0.42 : 1);
    },
  };
}
