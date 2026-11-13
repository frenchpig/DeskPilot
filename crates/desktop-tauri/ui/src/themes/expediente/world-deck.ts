/**
 * Cubierta de proyecto del Mundo Expediente: la mesa de archivo del caso. Tablero de nogal con un secante de cuero
 * enmarcado en latón, un abanico de carpetas con sus solapas y hojas mecanografiadas, un plano de la ciudad, dos dados
 * sueltos, un portalápices y el tampón con su sello. Mientras hay trabajo el sello baja y estampa («tramitado»); en fallo
 * se queda hundido sobre la tinta, que se enciende en rojo. Tamaño y reparto dependen del ancho `w` y de la posición.
 */
import type * as ThreeNs from 'three';
import type { DeckArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import { boxAt, cylAt, dieGeometry, mergeParts, scaleUv, type Part } from './world-geo.ts';
import { clamp01, placeSeed, prefersCalm, rand, shared, type Three } from './world-kit.ts';
import { STAMP_UP, stampHeight } from './world-logic.ts';
import { EX } from './world-palette.ts';
import { dieAtlas, leatherTexture, mapTexture, paperTexture, stampTexture, typedTexture, woodTexture } from './world-tex.ts';

const SLAB_H = 0.12;
const TOP = SLAB_H + 0.0015;
const FOLDER_COLORS = [EX.manila, 0xe0b45f, EX.paper, EX.manila, 0x6d9a9c, 0xa8403a, 0x5d7f93];

/** Piezas fijas coloreadas: marco de latón, tampón, portalápices con lápices y placa de latón. */
function fixtures(THREE: Three, w: number, d: number): ThreeNs.BufferGeometry {
  const parts: Part[] = [];
  const iw = w - 0.28;
  const id = d - 0.28;
  parts.push({ geo: boxAt(THREE, iw + 0.03, 0.007, 0.016, 0, TOP, -id / 2), color: EX.brass });
  parts.push({ geo: boxAt(THREE, iw + 0.03, 0.007, 0.016, 0, TOP, id / 2), color: EX.brass });
  parts.push({ geo: boxAt(THREE, 0.016, 0.007, id, -iw / 2, TOP, 0), color: EX.brass });
  parts.push({ geo: boxAt(THREE, 0.016, 0.007, id, iw / 2, TOP, 0), color: EX.brass });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push({ geo: boxAt(THREE, 0.07, 0.01, 0.07, sx * (iw / 2 + 0.005), TOP + 0.002, sz * (id / 2 + 0.005)), color: EX.ochreDeep });
  parts.push({ geo: boxAt(THREE, 0.32, 0.018, 0.05, 0, SLAB_H + 0.009, d / 2 - 0.07), color: EX.brass });
  const cupX = -w / 2 + 0.28;
  parts.push({ geo: cylAt(THREE, 0.036, 0.03, 0.085, cupX, SLAB_H, -d / 2 + 0.3, 12), color: 0x30343a });
  for (let i = 0; i < 3; i += 1) {
    const pen = boxAt(THREE, 0.008, 0.11, 0.008, cupX + (i - 1) * 0.012, SLAB_H + 0.1, -d / 2 + 0.3 + (i % 2) * 0.008);
    pen.rotateZ((i - 1) * 0.18);
    parts.push({ geo: pen, color: [EX.tie, EX.ochre, 0x2f5a8a][i] });
  }
  const padX = w / 2 - 0.5;
  parts.push({ geo: boxAt(THREE, 0.22, 0.026, 0.15, padX, SLAB_H + 0.013, 0.12), color: 0x24170e });
  return mergeParts(THREE, parts);
}

/**
 * Decora la cubierta de un proyecto como mesa de archivo.
 *
 * @param args three, registro de recursos, paleta, grupo del árbol, centro y huella `w × d`.
 * @returns animador por fotograma (el sello).
 */
export function createExpedienteDeck({ THREE, own, group, x, z, w, d }: DeckArgs): SkinAnimator {
  const calm = prefersCalm();
  const seed = placeSeed(x, z);
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  group.add(root);
  const unit = shared('ex:unit', () => new THREE.BoxGeometry(1, 1, 1), own);
  const plane = shared('ex:plane', () => new THREE.PlaneGeometry(1, 1), own);
  const lambert = (p: ThreeNs.MeshLambertMaterialParameters): ThreeNs.MeshLambertMaterial => own(new THREE.MeshLambertMaterial(p));
  const flat = (p: ThreeNs.MeshBasicMaterialParameters): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial(p));
  const add = (geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, px: number, py: number, pz: number, rx = 0): ThreeNs.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    mesh.rotation.x = rx;
    root.add(mesh);
    return mesh;
  };

  const wood = shared('ex:wood', () => woodTexture(THREE), own);
  add(own(scaleUv(new THREE.BoxGeometry(w, SLAB_H, d), w / 1.3, d / 1.3)), lambert({ map: wood }), 0, SLAB_H / 2, 0);
  const iw = w - 0.28;
  const id = d - 0.28;
  add(own(scaleUv(new THREE.PlaneGeometry(iw, id), iw / 0.9, id / 0.9)), lambert({ map: shared('ex:leather', () => leatherTexture(THREE), own) }), 0, TOP, 0, -Math.PI / 2);
  root.add(new THREE.Mesh(own(fixtures(THREE, w, d)), lambert({ vertexColors: true })));

  // Abanico de carpetas, solapas y hojas mecanografiadas.
  const n = Math.max(2, Math.min(9, Math.round(w / 1.0)));
  const folders = own(new THREE.InstancedMesh(unit, lambert({ map: shared('ex:paper', () => paperTexture(THREE), own) }), n));
  const tabs = own(new THREE.InstancedMesh(unit, lambert({ map: shared('ex:paper', () => paperTexture(THREE), own) }), n));
  const sheets = own(new THREE.InstancedMesh(plane, lambert({ map: shared('ex:typed', () => typedTexture(THREE), own), side: THREE.DoubleSide }), n));
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const flatQ = new THREE.Quaternion();
  const eul = new THREE.Euler(0, 0, 0, 'YXZ');
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const span = Math.max(0, iw - 1.1);
  for (let i = 0; i < n; i += 1) {
    const px = n === 1 ? 0 : -span / 2 + (span * i) / (n - 1) + (rand(seed + i) - 0.5) * 0.12;
    const pz = -0.05 + (rand(seed + i * 2.3) - 0.5) * 0.3;
    const yaw = (rand(seed + i * 4.1) - 0.5) * 1.0;
    const y = TOP + 0.008 + (i % 3) * 0.013;
    quat.setFromEuler(eul.set(0, yaw, 0));
    folders.setMatrixAt(i, m4.compose(pos.set(px, y, pz), quat, scl.set(0.5, 0.012, 0.38)));
    folders.setColorAt(i, col.setHex(FOLDER_COLORS[Math.floor(rand(seed + i * 1.7) * FOLDER_COLORS.length)]));
    const fz = 0.19 + 0.025;
    const tab = (rand(seed + i * 6.1) - 0.5) * 0.28;
    tabs.setMatrixAt(i, m4.compose(pos.set(px + tab * Math.cos(yaw) + fz * Math.sin(yaw), y + 0.002, pz - tab * Math.sin(yaw) + fz * Math.cos(yaw)), quat, scl.set(0.2, 0.011, 0.05)));
    tabs.setColorAt(i, col.offsetHSL(0, 0.02, 0.08));
    flatQ.setFromEuler(eul.set(-Math.PI / 2, yaw + (rand(seed + i) - 0.5) * 0.2, 0));
    sheets.setMatrixAt(i, m4.compose(pos.set(px + 0.03, y + 0.0095, pz + 0.01), flatQ, scl.set(0.4, 0.3, 1)));
  }
  for (const m of [folders, tabs, sheets]) {
    m.frustumCulled = false;
    m.instanceMatrix.needsUpdate = true;
    root.add(m);
  }
  if (folders.instanceColor) folders.instanceColor.needsUpdate = true;
  if (tabs.instanceColor) tabs.instanceColor.needsUpdate = true;

  // Plano de la ciudad y dos dados sueltos.
  const mapMesh = add(plane, lambert({ map: shared('ex:map', () => mapTexture(THREE), own) }), -0.2 * rand(seed + 9), TOP + 0.003, id / 2 - 0.3, -Math.PI / 2);
  mapMesh.scale.set(0.46, 0.34, 1);
  mapMesh.rotation.z = (rand(seed + 3) - 0.5) * 0.5;
  const dice = own(new THREE.InstancedMesh(shared('ex:die', () => dieGeometry(THREE), own), lambert({ map: shared('ex:die-atlas', () => dieAtlas(THREE), own) }), 2));
  dice.frustumCulled = false;
  for (let i = 0; i < 2; i += 1) {
    quat.setFromEuler(eul.set(rand(seed + i * 8) * 0.2, rand(seed + i * 5) * 6, Math.floor(rand(seed + i * 3) * 4) * (Math.PI / 2)));
    dice.setMatrixAt(i, m4.compose(pos.set(iw / 2 - 1.0 + i * 0.1 - rand(seed) * 0.4, TOP + 0.036, -id / 2 + 0.3 + i * 0.12), quat, scl.setScalar(0.07)));
  }
  root.add(dice);

  // Tampón y sello que estampa.
  const padX = w / 2 - 0.5;
  const inkMat = flat({ color: 0x9c2a26 });
  add(plane, inkMat, padX, SLAB_H + 0.027, 0.12, -Math.PI / 2).scale.set(0.19, 0.12, 1);
  const stampMat = flat({ map: shared('ex:stamp', () => stampTexture(THREE), own), transparent: true, depthWrite: false, opacity: 0.4 });
  const mark = add(plane, stampMat, 0, 0, 0, -Math.PI / 2);
  mark.scale.set(0.24, 0.24, 1);
  const stampX = padX - 0.32;
  mark.position.set(stampX, TOP + 0.004, 0.12);
  const stamp = new THREE.Group();
  stamp.add(new THREE.Mesh(own(mergeParts(THREE, [
    { geo: cylAt(THREE, 0.04, 0.04, 0.02, 0, 0, 0, 14), color: EX.woodDark },
    { geo: cylAt(THREE, 0.018, 0.022, 0.07, 0, 0.02, 0, 12), color: 0x5a3d29 },
    { geo: cylAt(THREE, 0.03, 0.02, 0.025, 0, 0.09, 0, 12), color: 0x5a3d29 },
  ])), lambert({ vertexColors: true })));
  stamp.position.set(stampX, TOP + 0.002 + STAMP_UP, 0.12);
  root.add(stamp);

  return {
    frame(t: number, ctx: WorldFxCtx): void {
      const busy = ctx.busy > 0 && !calm;
      const period = 1.5 / (1 + Math.min(ctx.busy, 4) * 0.35);
      const phase = (t / period + seed) % 1;
      stamp.position.y = TOP + 0.002 + (ctx.error ? 0 : busy ? stampHeight(phase) : STAMP_UP);
      inkMat.color.setHex(ctx.error ? 0xe0463c : 0x9c2a26);
      stampMat.opacity = ctx.error ? 0.9 : busy ? 0.85 * clamp01(1 - (phase - 0.12) * 1.1) : 0.4;
    },
  };
}
