/**
 * Raíz del Mundo Expediente: «el caso», el despacho del detective. Escritorio de nogal sobre una alfombra desgastada,
 * con lámpara de pantalla verde, máquina de escribir, expediente abierto, lupa, taza, cenicero y un par de dados; detrás,
 * el tablón de pistas con notas, polaroids, hilos rojos entre chinchetas y el sombrero colgado. Ocupado, los dados
 * ruedan y la máquina escribe; en fallo la lámpara parpadea en rojo, los hilos se encienden y los dados dan un doble uno.
 * En reposo (`calm`) todo queda quieto.
 */
import type * as ThreeNs from 'three';
import type { RootArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import { barX, boxAt, cylAt, dieGeometry, hatGeometry, mergeParts, scaleUv, threadBetween, type Part } from './world-geo.ts';
import { prefersCalm, rand, shared, type Three } from './world-kit.ts';
import { dieHop, type DiePose } from './world-logic.ts';
import { EX } from './world-palette.ts';
import { createSmoke } from './world-smoke.ts';
import { blobTexture, boardTexture, dieAtlas, glowTexture, leatherTexture, rugTexture, typedTexture, woodTexture } from './world-tex.ts';

const TOP_Y = 0.57;
const BOARD = { x: 0, y: 1.05, z: -0.52, w: 1.0, h: 0.72 } as const;
const ASH = { x: -0.16, z: -0.1 } as const;
const MUG = { x: 0.52, z: 0.14 } as const;
const DIE_SIZE = 0.075;
const DICE_REST: readonly (readonly [number, number, number, number])[] = [[-0.03, 0.27, Math.PI / 2, 0.4], [0.07, 0.3, -Math.PI / 2, -0.3]];
const THREAD_LINKS: readonly (readonly [number, number])[] = [[0, 4], [4, 2], [2, 5], [5, 8], [4, 6], [1, 4], [3, 4], [7, 4], [0, 3]];

/** Posición de la chincheta de la nota `i` del tablón (misma disposición que `boardTexture`). */
function pinSpot(i: number, out: ThreeNs.Vector3): ThreeNs.Vector3 {
  const cx = 12 + (i % 3) * 78 + rand(i) * 10 + 28;
  const cy = 10 + Math.floor(i / 3) * 58 + rand(i + 9) * 8 + 20 - 14;
  return out.set(BOARD.x + (cx / 256 - 0.5) * BOARD.w, BOARD.y + (0.5 - cy / 192) * BOARD.h, BOARD.z + 0.034);
}

/** Cuerpo fijo del escritorio, la máquina de escribir, la lámpara, la taza, el sombrero y los pies del tablón. */
function furniture(THREE: Three): ThreeNs.BufferGeometry {
  const parts: Part[] = [];
  const add = (geo: ThreeNs.BufferGeometry, color: number): void => {
    parts.push({ geo, color });
  };
  for (const sx of [-1, 1]) {
    add(boxAt(THREE, 0.3, 0.5, 0.6, sx * 0.4, 0.25, 0.05), EX.woodDark);
    for (let d = 0; d < 3; d += 1) {
      add(boxAt(THREE, 0.26, 0.13, 0.014, sx * 0.4, 0.1 + d * 0.15, 0.355), 0x5a3d29);
      const knob = new THREE.SphereGeometry(0.017, 8, 6);
      knob.translate(sx * 0.4, 0.1 + d * 0.15, 0.372);
      add(knob, EX.brass);
    }
  }
  add(boxAt(THREE, 0.6, 0.46, 0.02, 0, 0.27, -0.24), EX.woodDark);
  add(boxAt(THREE, 1.2, 0.012, 0.7, 0, 0.5, 0.05), 0x1a120b);
  // Lámpara: base y pie de latón.
  add(cylAt(THREE, 0.07, 0.085, 0.03, -0.4, TOP_Y, -0.1, 16), EX.brass);
  add(cylAt(THREE, 0.011, 0.011, 0.3, -0.4, TOP_Y + 0.03, -0.1, 8), EX.brass);
  // Máquina de escribir: carrocería, rodillo, teclas y barra.
  const tx = 0.27;
  const tz = 0.02;
  add(boxAt(THREE, 0.36, 0.07, 0.26, tx, TOP_Y + 0.035, tz), 0x15181b);
  add(boxAt(THREE, 0.36, 0.09, 0.1, tx, TOP_Y + 0.115, tz - 0.08), 0x1d2125);
  add(barX(THREE, 0.024, 0.42, tx, TOP_Y + 0.17, tz - 0.1), 0x0c0d0f);
  add(barX(THREE, 0.014, 0.1, tx + 0.23, TOP_Y + 0.17, tz - 0.1), EX.brass);
  for (let r = 0; r < 3; r += 1) {
    for (let k = 0; k < 8; k += 1) {
      add(cylAt(THREE, 0.0125, 0.0125, 0.012, tx - 0.14 + k * 0.04, TOP_Y + 0.07 + r * 0.005, tz + 0.02 + r * 0.035, 8), k % 3 === 1 ? EX.ochre : 0xe9dcb8);
    }
  }
  // Taza de café con asa.
  add(cylAt(THREE, 0.036, 0.03, 0.065, MUG.x, TOP_Y, MUG.z, 14), 0xdcd6c6);
  const handle = new THREE.TorusGeometry(0.02, 0.006, 6, 10, Math.PI);
  handle.rotateZ(-Math.PI / 2);
  handle.translate(MUG.x + 0.038, TOP_Y + 0.034, MUG.z);
  add(handle, 0xdcd6c6);
  // Cenicero con colilla.
  add(cylAt(THREE, 0.06, 0.05, 0.026, ASH.x, TOP_Y, ASH.z, 16), EX.brass);
  add(cylAt(THREE, 0.048, 0.048, 0.008, ASH.x, TOP_Y + 0.02, ASH.z, 16), 0x1a1410);
  add(boxAt(THREE, 0.1, 0.012, 0.012, ASH.x - 0.01, TOP_Y + 0.032, ASH.z + 0.01, 0.4), EX.parch);
  // Lupa tumbada.
  const rim = new THREE.TorusGeometry(0.05, 0.007, 6, 18);
  rim.rotateX(Math.PI / 2);
  rim.translate(0.02, TOP_Y + 0.011, 0.2);
  add(rim, EX.brass);
  add(boxAt(THREE, 0.1, 0.012, 0.014, 0.12, TOP_Y + 0.011, 0.2), 0x2a1c12);
  // Tablón: marco, repisa y patas de caballete.
  const { x, y, z, w, h } = BOARD;
  add(boxAt(THREE, w + 0.08, 0.04, 0.045, x, y + h / 2 + 0.02, z), EX.woodDark);
  add(boxAt(THREE, w + 0.08, 0.04, 0.045, x, y - h / 2 - 0.02, z), EX.woodDark);
  add(boxAt(THREE, 0.04, h, 0.045, x - w / 2 - 0.02, y, z), EX.woodDark);
  add(boxAt(THREE, 0.04, h, 0.045, x + w / 2 + 0.02, y, z), EX.woodDark);
  add(boxAt(THREE, w * 0.9, 0.025, 0.08, x, y - h / 2 - 0.05, z + 0.04), EX.wood);
  for (const sx of [-1, 1]) add(boxAt(THREE, 0.04, y + 0.2, 0.04, sx * 0.43, (y - 0.4) / 2 + 0.2, z - 0.06), EX.woodDark);
  // Sombrero colgado de la esquina del marco.
  const hat = hatGeometry(THREE, 1.15);
  hat.rotateZ(-0.35);
  hat.rotateX(0.2);
  hat.translate(x + w / 2 - 0.12, y + h / 2 + 0.045, z + 0.02);
  add(hat, 0x3a3228);
  const band = new THREE.TorusGeometry(0.2, 0.012, 6, 20);
  band.rotateX(Math.PI / 2);
  band.translate(0, 0.06, 0);
  band.scale(1.15, 1.15, 1.15);
  band.rotateZ(-0.35);
  band.rotateX(0.2);
  band.translate(x + w / 2 - 0.12, y + h / 2 + 0.045, z + 0.02);
  add(band, EX.tie);
  return mergeParts(THREE, parts);
}

/** Hilos y chinchetas del tablón en una sola geometría coloreada. */
function threads(THREE: Three): ThreeNs.BufferGeometry {
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const parts: Part[] = THREAD_LINKS.map(([i, j]) => ({ geo: threadBetween(THREE, pinSpot(i, a), pinSpot(j, b), 0.012, 0.0045), color: 0xb3392f }));
  for (let i = 0; i < 9; i += 1) {
    const head = new THREE.SphereGeometry(0.016, 8, 6);
    pinSpot(i, a);
    head.translate(a.x, a.y, a.z + 0.006);
    parts.push({ geo: head, color: i % 2 ? EX.ochre : EX.red });
  }
  return mergeParts(THREE, parts);
}

/**
 * Modela la raíz del árbol como el despacho del detective.
 *
 * @param args three, registro de recursos, paleta, grupo del árbol y centro de la raíz.
 * @returns animador por fotograma.
 */
export function createExpedienteRoot({ THREE, own, group, x, z }: RootArgs): SkinAnimator {
  const calm = prefersCalm();
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  group.add(root);
  const plane = shared('ex:plane', () => new THREE.PlaneGeometry(1, 1), own);
  const flat = (p: ThreeNs.MeshBasicMaterialParameters): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial(p));
  const lambert = (p: ThreeNs.MeshLambertMaterialParameters): ThreeNs.MeshLambertMaterial => own(new THREE.MeshLambertMaterial(p));
  const lay = (geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, px: number, py: number, pz: number, rx = -Math.PI / 2): ThreeNs.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    mesh.rotation.x = rx;
    root.add(mesh);
    return mesh;
  };
  const sized = (mesh: ThreeNs.Mesh, sx: number, sy: number): ThreeNs.Mesh => {
    mesh.scale.set(sx, sy, 1);
    return mesh;
  };

  sized(lay(plane, flat({ map: shared('ex:blob', () => blobTexture(THREE), own), transparent: true, depthWrite: false, opacity: 0.9 }), 0, 0.003, 0.12), 2.5, 1.9);
  sized(lay(plane, lambert({ map: shared('ex:rug', () => rugTexture(THREE), own) }), 0, 0.006, 0.12), 1.95, 1.3);
  root.add(new THREE.Mesh(own(furniture(THREE)), lambert({ vertexColors: true })));
  const wood = shared('ex:wood', () => woodTexture(THREE), own);
  lay(own(scaleUv(new THREE.BoxGeometry(1.2, 0.05, 0.7), 1.6, 1)), lambert({ map: wood }), 0, TOP_Y - 0.025, 0.05, 0);
  sized(lay(own(scaleUv(new THREE.PlaneGeometry(1, 1), 2, 1)), lambert({ map: shared('ex:leather', () => leatherTexture(THREE), own) }), 0, TOP_Y + 0.0015, 0.08), 1.02, 0.52);
  sized(lay(plane, lambert({ map: shared('ex:board', () => boardTexture(THREE), own) }), BOARD.x, BOARD.y, BOARD.z + 0.024, 0), BOARD.w, BOARD.h);
  const threadMat = lambert({ vertexColors: true, emissive: 0x000000 });
  root.add(new THREE.Mesh(own(threads(THREE)), threadMat));

  const typed = shared('ex:typed', () => typedTexture(THREE), own);
  const sheetTex = own(typed.clone());
  sheetTex.repeat.set(0.7, 0.3);
  sheetTex.needsUpdate = true;
  sized(lay(plane, lambert({ map: sheetTex, side: THREE.DoubleSide }), 0.27, TOP_Y + 0.27, -0.13, -0.15), 0.24, 0.3);
  const fileTex = own(typed.clone());
  fileTex.repeat.set(0.9, 0.5);
  fileTex.needsUpdate = true;
  const manila = lambert({ color: EX.manila });
  const sheetMat = lambert({ map: fileTex });
  sized(lay(plane, manila, -0.1, TOP_Y + 0.006, 0.18, -Math.PI / 2), 0.3, 0.36).rotation.z = 0.2;
  sized(lay(plane, manila, -0.34, TOP_Y + 0.008, 0.2, -Math.PI / 2), 0.28, 0.34).rotation.z = -0.15;
  sized(lay(plane, sheetMat, -0.1, TOP_Y + 0.012, 0.18, -Math.PI / 2), 0.25, 0.3).rotation.z = 0.2;
  sized(lay(plane, flat({ color: 0xa8d4d8, transparent: true, opacity: 0.28, depthWrite: false }), 0.02, TOP_Y + 0.013, 0.2), 0.092, 0.092);

  // Lámpara de pantalla verde, su resplandor y su charco de luz sobre el cuero.
  const lampTop = TOP_Y + 0.33;
  const shadeMat = own(new THREE.MeshLambertMaterial({ color: 0x1f7a5a, emissive: 0x0e3a2a, side: THREE.DoubleSide }));
  const shade = new THREE.Mesh(own(new THREE.CylinderGeometry(0.035, 0.11, 0.1, 18, 1, true)), shadeMat);
  shade.position.set(-0.4, lampTop - 0.02, -0.1);
  root.add(shade);
  const glow = shared('ex:glow', () => glowTexture(THREE), own);
  const poolMat = flat({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: EX.amber, opacity: 0.5 });
  sized(lay(plane, poolMat, -0.36, TOP_Y + 0.004, 0.0), 1.2, 1.0);
  const bulbMat = own(new THREE.SpriteMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: EX.amber, opacity: 0.85 }));
  const bulb = new THREE.Sprite(bulbMat);
  bulb.scale.setScalar(0.5);
  bulb.position.set(-0.4, lampTop - 0.09, -0.1);
  root.add(bulb);

  // Dados, humo de la colilla y vapor del café.
  const dice = own(new THREE.InstancedMesh(shared('ex:die', () => dieGeometry(THREE), own), lambert({ map: shared('ex:die-atlas', () => dieAtlas(THREE), own) }), DICE_REST.length));
  dice.frustumCulled = false;
  root.add(dice);
  const ashSmoke = createSmoke(THREE, own, 6, 0.2, 0.7, [0.62, 0.72, 0.78]);
  const steam = createSmoke(THREE, own, 4, 0.16, 0.32, [0.55, 0.6, 0.62]);
  root.add(ashSmoke.points, steam.points);

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(DIE_SIZE, DIE_SIZE, DIE_SIZE);
  const hop: DiePose = { y: 0, rz: 0, ry: 0 };
  const lampColor = new THREE.Color();
  let lastKey = -1;

  /** Coloca los dados: reposo con un 3 y un 4, rodando al trabajar, doble uno en fallo. */
  const poseDice = (t: number, busy: boolean, error: boolean): void => {
    DICE_REST.forEach(([dx, dz, rz, ry], i) => {
      let y = TOP_Y + DIE_SIZE / 2 + 0.004;
      let zr = error ? 0 : rz;
      let yr = ry;
      if (busy && !error) {
        dieHop(t, i * 0.5, hop);
        y += hop.y * 0.16;
        zr = rz + hop.rz;
        yr = ry + hop.ry;
      }
      quat.setFromEuler(eul.set(0, yr, zr));
      dice.setMatrixAt(i, m4.compose(pos.set(dx, y, dz), quat, scl));
    });
    dice.instanceMatrix.needsUpdate = true;
  };

  poseDice(0, false, false);
  return {
    frame(t: number, ctx: WorldFxCtx): void {
      const time = calm ? 0 : t;
      const busy = ctx.busy > 0;
      const flick = ctx.error && !calm ? (rand(Math.floor(t * 13)) > 0.4 ? 1 : 0.35) : 1;
      const breathe = calm ? 1 : 0.94 + 0.06 * Math.sin(t * 1.7);
      lampColor.setHex(ctx.error ? EX.red : EX.amber);
      shadeMat.emissive.setHex(ctx.error ? 0x5a1a14 : 0x0e3a2a).multiplyScalar(flick * breathe * 2);
      poolMat.color.copy(lampColor);
      poolMat.opacity = 0.5 * flick * breathe;
      bulbMat.color.copy(lampColor);
      bulbMat.opacity = 0.85 * flick * breathe;
      threadMat.emissive.setHex(ctx.error ? 0x5a1410 : 0x000000);
      const key = (busy ? 1 : 0) + (ctx.error ? 2 : 0);
      if (busy && !calm) poseDice(time, true, ctx.error);
      else if (key !== lastKey) poseDice(0, false, ctx.error);
      lastKey = key;
      sheetTex.offset.y = busy && !calm ? 1 - (t * 0.3) % 1 : sheetTex.offset.y;
      ashSmoke.update(ASH.x + 0.045, TOP_Y + 0.045, ASH.z + 0.018, time, 0.55, 0.3);
      steam.update(MUG.x, TOP_Y + 0.07, MUG.z, time, 0.5, 0.7);
    },
  };
}
