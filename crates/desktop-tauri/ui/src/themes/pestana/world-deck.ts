/**
 * Cubierta de proyecto de Pestana: una ventana del Tracker tendida sobre el escritorio. Carcasa gris con bisel, pestaña
 * amarilla de título en el borde trasero, cabecera de lista, campo claro con iconos de carpeta, documento y disquete
 * en pie, barra de estado con progreso y barra de desplazamiento. Con trabajo la selección salta de icono en icono y
 * la barra avanza; en reposo apenas respira; en fallo la selección y la barra se quedan rojas.
 */
import type * as ThreeNs from 'three';
import type { DeckArgs, SkinAnimator } from '../unix/world-fx.ts';
import { bevelBox, tabGeometry } from './world-geo.ts';
import { BE } from './world-palette.ts';
import { TAB_ASPECT, deckFieldTexture, deckHeaderTexture, gripTexture, iconTexture, shadowTexture, tabTexture } from './world-tex.ts';
import { approach, rand } from './world-tone.ts';

const PLATE_H = 0.12;
const MARGIN = 0.15;
const HEADER_H = 0.1;
const STATUS_H = 0.09;
const SCROLL_W = 0.07;
const CELL = 0.46;
const ICON = 0.28;
const ROWS_Z = [-0.2, 0.22] as const;
const MAX_COLS = 40;
const TAB_D = 0.07;
const KINDS = ['folder', 'doc', 'disk'] as const;

/** Un icono colocado: tipo, instancia dentro de su malla y posición sobre el campo. */
interface Item {
  kind: number;
  slot: number;
  x: number;
  z: number;
}

/**
 * Reparte iconos en una rejilla de dos filas con huecos deterministas.
 *
 * @param w ancho de la cubierta.
 * @param seed semilla de la cubierta.
 * @returns iconos colocados y cuántos hay de cada tipo.
 */
export function layoutIcons(w: number, seed: number): { items: Item[]; counts: number[] } {
  const cols = Math.max(1, Math.min(MAX_COLS, Math.floor((w - 0.55) / CELL)));
  const counts = [0, 0, 0];
  const items: Item[] = [];
  for (let c = 0; c < cols; c += 1) {
    for (let r = 0; r < ROWS_Z.length; r += 1) {
      const roll = rand(seed + c * 3.1 + r * 17.3);
      if (roll < 0.12) continue;
      const kind = roll < 0.42 ? 0 : roll < 0.88 ? 1 : 2;
      items.push({ kind, slot: counts[kind], x: (c - (cols - 1) / 2) * CELL - SCROLL_W / 2, z: ROWS_Z[r] });
      counts[kind] += 1;
    }
  }
  return { items, counts };
}

/**
 * Viste la cubierta de un proyecto como una ventana del Tracker.
 *
 * @param args three, paleta, grupo, centro [x, z] y huella w × d.
 * @returns animador por fotograma.
 */
export function createPestanaDeck({ THREE, own, group, x, z, w, d }: DeckArgs): SkinAnimator {
  const rig = new THREE.Group();
  rig.position.set(x, 0, z);
  group.add(rig);
  const plane = own(new THREE.PlaneGeometry(1, 1));
  const upright = own(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0));
  const flatMat = (color: number, extra: ThreeNs.MeshBasicMaterialParameters = {}): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({ color, ...extra }));
  const lay = (mat: ThreeNs.Material, sx: number, sz: number, px: number, py: number, pz: number): ThreeNs.Mesh => {
    const m = new THREE.Mesh(plane, mat);
    m.rotation.x = -Math.PI / 2;
    m.scale.set(sx, sz, 1);
    m.position.set(px, py, pz);
    rig.add(m);
    return m;
  };

  const shadowMat = flatMat(0xffffff, { map: own(shadowTexture(THREE)), transparent: true, depthWrite: false });
  lay(shadowMat, w + 0.7, d + 0.7, 0.14, 0.004, -0.08);
  const plate = new THREE.Mesh(own(bevelBox(THREE, w, PLATE_H, d, 0.025)), own(new THREE.MeshLambertMaterial({ color: BE.face })));
  plate.position.y = PLATE_H / 2;
  rig.add(plate);

  const fieldW = w - MARGIN * 2 - SCROLL_W - 0.02;
  const fieldTop = -d / 2 + MARGIN + HEADER_H + 0.02;
  const fieldBottom = d / 2 - MARGIN - STATUS_H - 0.02;
  const fieldD = fieldBottom - fieldTop;
  const fieldX = -(SCROLL_W + 0.02) / 2;
  const fieldZ = (fieldTop + fieldBottom) / 2;
  const fieldTex = own(deckFieldTexture(THREE));
  fieldTex.repeat.set(fieldW / 1.0, fieldD / 1.0);
  const headerTex = own(deckHeaderTexture(THREE));
  headerTex.repeat.set(fieldW / 1.2, 1);
  lay(flatMat(BE.black), fieldW + 0.02, fieldD + 0.02, fieldX, PLATE_H + 0.001, fieldZ);
  lay(flatMat(0xffffff, { map: fieldTex }), fieldW, fieldD, fieldX, PLATE_H + 0.002, fieldZ);
  lay(flatMat(0xffffff, { map: headerTex }), fieldW, HEADER_H, fieldX, PLATE_H + 0.003, -d / 2 + MARGIN + HEADER_H / 2);
  lay(flatMat(BE.black), SCROLL_W + 0.02, fieldD + 0.02, w / 2 - MARGIN - SCROLL_W / 2, PLATE_H + 0.001, fieldZ);
  lay(flatMat(0xc2c2c2), SCROLL_W, fieldD, w / 2 - MARGIN - SCROLL_W / 2, PLATE_H + 0.002, fieldZ);
  const thumbH = Math.max(0.2, fieldD * 0.34);
  const thumb = lay(flatMat(0x8d8d8d), SCROLL_W - 0.02, thumbH, w / 2 - MARGIN - SCROLL_W / 2, PLATE_H + 0.003, fieldZ);
  lay(flatMat(0xffffff, { map: own(gripTexture(THREE)) }), 0.1, 0.1, w / 2 - 0.09, PLATE_H + 0.003, d / 2 - 0.09);

  const barW = w - MARGIN * 2;
  const barZ = d / 2 - MARGIN - STATUS_H / 2;
  lay(flatMat(BE.black), barW + 0.02, STATUS_H + 0.02, 0, PLATE_H + 0.001, barZ);
  lay(flatMat(0xbfbfbf), barW, STATUS_H, 0, PLATE_H + 0.002, barZ);
  const fillMat = flatMat(BE.blue);
  const fill = lay(fillMat, 1, STATUS_H - 0.03, 0, PLATE_H + 0.003, barZ);
  const barLeft = -barW / 2 + 0.015;
  const barInner = barW - 0.03;

  const tabLen = Math.min(0.9, Math.max(0.5, w / 2 - 0.25));
  const tabH = tabLen / TAB_ASPECT;
  const tabMat = own(new THREE.MeshLambertMaterial({ color: BE.tabIdle, map: own(tabTexture(THREE)) }));
  const tabSide = own(new THREE.MeshLambertMaterial({ color: BE.yellowLo }));
  const tab = new THREE.Mesh(own(tabGeometry(THREE)), [tabMat, tabSide]);
  tab.rotation.x = -Math.PI / 2;
  tab.scale.set(tabLen, tabH, TAB_D);
  tab.position.set(-w / 2 + 0.12, PLATE_H - 0.06, -d / 2 + 0.02);
  rig.add(tab);
  const lampMat = flatMat(BE.mint);
  const lamp = new THREE.Mesh(own(new THREE.BoxGeometry(1, 1, 1)), lampMat);
  lamp.scale.set(0.034, 0.012, 0.034);
  lamp.position.set(-w / 2 + 0.12 + 0.154 * tabLen, PLATE_H + 0.012, -d / 2 + 0.02 - 0.425 * tabH);
  rig.add(lamp);

  const { items, counts } = layoutIcons(w, x * 7.3 + z * 3.1);
  const iconMeshes = KINDS.map((kind, k) => {
    const mat = flatMat(0xffffff, { map: own(iconTexture(THREE, kind)), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide });
    const mesh = own(new THREE.InstancedMesh(upright, mat, Math.max(1, counts[k])));
    mesh.frustumCulled = false;
    mesh.count = counts[k];
    rig.add(mesh);
    return mesh;
  });
  const captions = own(new THREE.InstancedMesh(plane, flatMat(0x4a4a4a), Math.max(1, items.length)));
  captions.frustumCulled = false;
  captions.count = items.length;
  rig.add(captions);
  const selMat = flatMat(BE.blue, { transparent: true, opacity: 0.4, depthWrite: false });
  const sel = lay(selMat, 0.4, 0.34, 0, PLATE_H + 0.004, ROWS_Z[0]);
  sel.visible = items.length > 0;

  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const euler = new THREE.Euler(-0.2, 0.28, 0);
  quat.setFromEuler(euler);
  const capQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));

  /** Coloca el icono `i` (con elevación y tamaño de «pulsado» para el seleccionado). */
  const setItem = (i: number, lift: number, pop: number): void => {
    const it = items[i];
    iconMeshes[it.kind].setMatrixAt(it.slot, m4.compose(pos.set(it.x, PLATE_H + 0.012 + lift, it.z), quat, scl.setScalar(ICON * pop)));
    iconMeshes[it.kind].instanceMatrix.needsUpdate = true;
  };
  items.forEach((it, i) => {
    setItem(i, 0, 1);
    const cw = 0.14 + rand(i * 2.3 + 5) * 0.12;
    captions.setMatrixAt(i, m4.compose(pos.set(it.x, PLATE_H + 0.0035, it.z + 0.1), capQuat, scl.set(cw, 0.022, 1)));
  });

  let clock = rand(x * 1.7 + z) * 10;
  let sIdx = -1;
  let lastT = -1;
  let err = 0;
  const lampOn = new THREE.Color();

  return {
    frame(t, ctx) {
      const dt = lastT < 0 ? 0 : Math.min(0.25, Math.max(0, t - lastT));
      lastT = t;
      const busy = ctx.busy > 0 && !ctx.error;
      err = approach(err, ctx.error ? 1 : 0, ctx.calm ? 99 : dt, 6);
      if (!ctx.calm && !ctx.error) clock += dt * (busy ? 1.3 + Math.min(ctx.busy, 4) * 0.25 : 0.3);

      if (items.length > 0) {
        const next = Math.floor(clock) % items.length;
        if (next !== sIdx) {
          if (sIdx >= 0) setItem(sIdx, 0, 1);
          sIdx = next;
          sel.position.x = items[sIdx].x;
          sel.position.z = items[sIdx].z + 0.02;
        }
        const hop = ctx.calm ? 0 : Math.max(0, Math.sin((clock % 1) * Math.PI)) * 0.05 * (1 - err);
        setItem(sIdx, hop, 1.12);
        selMat.color.setHex(ctx.error ? BE.redHi : BE.blue);
        selMat.opacity = ctx.calm ? 0.4 : 0.3 + 0.15 * Math.sin(t * 5) * (1 - err) + err * (Math.floor(t * 3) % 2 === 0 ? 0.25 : 0);
      }

      const frac = ctx.error ? 1 : busy ? clock % 1 : 0.06 + 0.04 * Math.sin(t * 0.8);
      const fillW = Math.max(0.02, barInner * (ctx.calm ? 0.5 : frac));
      fill.scale.x = fillW;
      fill.position.x = barLeft + fillW / 2;
      fillMat.color.setHex(ctx.error ? BE.red : busy ? BE.blue : BE.ledOn);

      const k = (clock * 0.07) % 1;
      thumb.position.z = fieldTop + thumbH / 2 + (k < 0.5 ? k * 2 : 2 - k * 2) * (fieldD - thumbH);

      lampOn.setHex(ctx.error ? BE.redHi : busy ? BE.yellow : BE.mint);
      lampMat.color.copy(lampOn).multiplyScalar(busy && !ctx.calm ? 0.7 + 0.3 * Math.sin(t * 8) : 1);
      tabMat.color.setHex(ctx.error ? BE.red : busy ? BE.yellow : BE.tabIdle);
      tabSide.color.setHex(ctx.error ? 0x6e1510 : busy ? BE.yellowLo : 0x9c957a);
    },
  };
}
