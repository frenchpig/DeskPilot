/**
 * Vida del Mundo Verbos alrededor del tablero: loros en vuelo, el barco fantasma que rodea la bahía, fuegos fatuos sobre
 * el agua, botellas a la deriva, boyas de balizamiento con lámpara intermitente, islotes con palmeras y líneas de
 * diálogo de colores flotando como en una aventura gráfica. Todo es decorado: nada se dibuja dentro de las filas del
 * tablero. Sin asignaciones por fotograma; en reposo (`calm`) queda fijo y con un fallo se tiñe de rojo.
 */
import type * as ThreeNs from 'three';
import type { WorldFxArgs, WorldFxCtx } from '../unix/world-fx.ts';
import { createBuilder, extrudePlan, hullOutline } from './world-geo.ts';
import { buildParrot, type Parrot } from './world-parrot.ts';
import { haloCanvas } from './world-sky-tex.ts';
import { dialogueCanvas, hex, rand, toTex } from './world-tex.ts';
import { bottleGeometry } from './world-wires.ts';

type Three = typeof ThreeNs;

/** Frases flotantes (color del personaje, texto). Cada una es una línea de diálogo de la aventura. */
export const DIALOGUES: readonly (readonly [number, string])[] = [
  [0xffea6e, '¿Dónde está la bitácora?'],
  [0x7ff4ff, 'Usar loro con sesión'],
  [0xfe75e5, 'No es un fallo, es misterio'],
  [0x6ef278, 'Mira detrás de ti: un mono de tres cabezas'],
  [0xffa24a, 'Ahora tengo cuatro compilaciones'],
  [0xb8c4ff, 'Eso fue en otra rama'],
];
/** Posiciones (x, y, z) de las líneas de diálogo, fuera de las filas del tablero. */
const DIALOGUE_SPOTS: readonly (readonly [number, number, number])[] = [
  [-7.5, 3.1, -8], [8, 3.4, -9.5], [-11, 2.8, 6], [12.5, 3.2, 5.5], [-2.5, 3.6, -12.5], [4.5, 2.9, 11.5],
];
/** Islotes con palmeras (x, z, escala). */
const ISLETS: readonly (readonly [number, number, number])[] = [
  [-9, -12, 1.2], [8, -14, 1], [18, -9, 1.3], [-17, -7, 1.1], [0, -19, 1.5], [-12, 11, 1], [13, 12, 1.2],
];
/** Boyas de balizamiento (x, z, color de la lámpara). */
const BUOYS: readonly (readonly [number, number, number])[] = [
  [-6, -10, 0xff726b], [6.5, -11, 0x6ef278], [-14, 2, 0xffea6e], [15, 1, 0xff726b], [-5, 13, 0x6ef278], [7, 14, 0xffea6e],
];
/** Botellas a la deriva (x, z). */
const DRIFT_BOTTLES: readonly (readonly [number, number])[] = [
  [-8, -9], [9, -10.5], [-13, 5], [14, -3], [-4, 11.5], [6, 12.5], [-16, -2],
];
const PARROTS = 3;
const WISPS = 36;
const GHOST_RADIUS = 21;
const GHOST_SCALE = 1.5;

/** Resultado de la vida: animador por fotograma. */
export interface Life {
  frame(dt: number, t: number, ctx: WorldFxCtx): void;
}

/** Palmera: tronco curvo en tres tramos y seis hojas caídas. */
function addPalm(b: ReturnType<typeof createBuilder>, x: number, z: number, lean: number): void {
  const seg = 0.26;
  let px = x;
  let py = 0.28;
  for (let i = 0; i < 3; i += 1) {
    const tilt = lean * (0.35 + i * 0.22);
    b.cyl(0.035, 0.05, seg, px, py + seg / 2, z, 0x6a4a2a, 6, { rot: [0, 0, -tilt] });
    px += Math.sin(tilt) * seg;
    py += Math.cos(tilt) * seg;
  }
  b.sphere(0.05, px, py + 0.02, z, 0x7a5a30, undefined, 6);
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    b.box(0.34, 0.012, 0.09, px + Math.cos(a) * 0.15, py - 0.02, z + Math.sin(a) * 0.15, i % 2 ? 0x2f9a4a : 0x3fbf5a, { rot: [0, -a, -0.45] });
  }
}

/** Islote de arena con roca, palmeras y un cofre a medio enterrar. */
function isletGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  ISLETS.forEach(([x, z, s], i) => {
    b.cyl(0.62 * s, 0.95 * s, 0.34, x, 0.0, z, 0xd9b878, 12);
    b.cyl(0.5 * s, 0.62 * s, 0.1, x, 0.2, z, 0xeed9a0, 12);
    b.sphere(0.22 * s, x + 0.55 * s, 0.14, z + 0.2 * s, 0x6a6a82, { scale: [1, 0.7, 1] }, 6);
    addPalm(b, x - 0.1 * s, z, 0.25 + rand(i + 60) * 0.25);
    if (i % 2 === 0) addPalm(b, x + 0.28 * s, z - 0.22 * s, -0.3);
    if (i % 3 === 0) b.box(0.16, 0.1, 0.1, x + 0.3 * s, 0.3, z + 0.3 * s, 0x8a5a2a, { rot: [0, 0.6, 0.2] });
  });
  return b.build();
}

/** Boya de balizamiento: flotador rojo y blanco con mástil. */
function buoyGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  BUOYS.forEach(([x, z]) => {
    b.cyl(0.16, 0.26, 0.3, x, 0.12, z, 0xe04a3c, 8);
    b.cyl(0.21, 0.19, 0.12, x, 0.28, z, 0xf4f0e6, 8);
    b.cyl(0.02, 0.02, 0.6, x, 0.65, z, 0x2a2a3a, 4);
    b.sphere(0.05, x, 0.97, z, 0x2a2a3a, undefined, 5);
  });
  return b.build();
}

/** Barco fantasma: casco, tres mástiles y velas rotas (un solo modelo traslúcido). */
function ghostGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  b.geo(extrudePlan(THREE, hullOutline(4.2, 1.3, 1.3), null, 0.5), 0, 0, 0, 0xbfeedd);
  b.geo(extrudePlan(THREE, hullOutline(4.2, 1.3, 1.3, 0.12), null, 0.2), 0, 0.5, 0, 0x7fd6c0);
  b.box(0.6, 0.35, 0.9, -1.5, 0.78, 0, 0xbfeedd);
  [-0.9, 0.2, 1.1].forEach((x, i) => {
    const h = i === 1 ? 2.6 : 2.1;
    b.cyl(0.04, 0.05, h, x, 0.5 + h / 2, 0, 0xdff8ee, 5);
    b.box(0.05, 0.05, 1.1, x, 0.5 + h * 0.62, 0, 0xdff8ee);
    b.box(0.04, h * 0.45, 0.95, x + 0.05, 0.5 + h * 0.4, 0, 0x9fffe0, { rot: [0.04 * (i - 1), 0, 0.08] });
    b.box(0.04, h * 0.2, 0.8, x + 0.05, 0.5 + h * 0.85, 0.05, 0x9fffe0, { rot: [0, 0, -0.06] });
  });
  b.cyl(0.03, 0.03, 1.1, 2.1, 0.62, 0, 0xdff8ee, 5, { rot: [0, 0, Math.PI / 2 - 0.35] });
  return b.build();
}

/** Línea de diálogo flotante. */
interface Line {
  sprite: ThreeNs.Sprite;
  mat: ThreeNs.SpriteMaterial;
  y: number;
  phase: number;
}

/**
 * Crea la vida del mundo.
 *
 * @param args contexto de la atmósfera.
 * @returns animador de la vida.
 */
export function createLife(args: WorldFxArgs): Life {
  const { THREE, parent, own } = args;
  const root = new THREE.Group();
  parent.add(root);
  const haloTex = own(toTex(THREE, haloCanvas()));

  const solid = own(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const islets = new THREE.Mesh(own(isletGeometry(THREE)), solid);
  const buoys = new THREE.Mesh(own(buoyGeometry(THREE)), solid);
  root.add(islets, buoys);

  const lampPos = new Float32Array(BUOYS.length * 3);
  const lampCol = new Float32Array(BUOYS.length * 3);
  const lampBase = BUOYS.map(([, , c]) => new THREE.Color(c));
  BUOYS.forEach(([x, z], i) => lampPos.set([x, 0.97, z], i * 3));
  const lampGeo = own(new THREE.BufferGeometry());
  const lampAttr = new THREE.BufferAttribute(lampCol, 3);
  lampGeo.setAttribute('position', new THREE.BufferAttribute(lampPos, 3));
  lampGeo.setAttribute('color', lampAttr);
  const lamps = new THREE.Points(lampGeo, own(new THREE.PointsMaterial({
    map: haloTex, size: 1.1, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  })));
  lamps.frustumCulled = false;
  root.add(lamps);

  const parrotMat = own(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x180806 }));
  const parrots: Parrot[] = [];
  for (let i = 0; i < PARROTS; i += 1) {
    const p = buildParrot(THREE, parrotMat);
    p.group.rotation.order = 'YXZ';
    p.group.scale.setScalar(1.7);
    root.add(p.group);
    parrots.push(p);
  }

  const ghostMat = own(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false }));
  const ghost = new THREE.Mesh(own(ghostGeometry(THREE)), ghostMat);
  ghost.scale.setScalar(GHOST_SCALE);
  root.add(ghost);

  const wispPos = new Float32Array(WISPS * 3);
  const wispGeo = own(new THREE.BufferGeometry());
  const wispAttr = new THREE.BufferAttribute(wispPos, 3);
  wispGeo.setAttribute('position', wispAttr);
  const wispMat = own(new THREE.PointsMaterial({
    map: haloTex, color: 0x7fffd4, size: 0.42, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const wisps = new THREE.Points(wispGeo, wispMat);
  wisps.frustumCulled = false;
  root.add(wisps);

  const bottleMat = own(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x0a3a1a }));
  const bottles = new THREE.InstancedMesh(own(bottleGeometry(THREE)), bottleMat, DRIFT_BOTTLES.length);
  bottles.frustumCulled = false;
  root.add(bottles);
  own(bottles);

  const lines: Line[] = DIALOGUES.map(([color, text], i) => {
    const cv = dialogueCanvas(text, hex(color));
    const mat = own(new THREE.SpriteMaterial({ map: own(toTex(THREE, cv, { nearest: true })), transparent: true, depthWrite: false, fog: false }));
    const sprite = new THREE.Sprite(mat);
    const h = 0.95;
    sprite.scale.set((cv.width / cv.height) * h, h, 1);
    const [x, y, z] = DIALOGUE_SPOTS[i % DIALOGUE_SPOTS.length];
    sprite.position.set(x, y, z);
    root.add(sprite);
    return { sprite, mat, y, phase: rand(i + 90) * 6.28 };
  });

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const okSay = new THREE.Color(0xffffff);
  const errSay = new THREE.Color(0xff8a78);
  const tmp = new THREE.Color();
  let err = 0;

  return {
    frame(dt, t, ctx) {
      const calm = ctx.calm;
      err += ((ctx.error ? 1 : 0) - err) * (1 - Math.exp(-dt * 3));
      const move = calm ? 0 : 1;
      const speed = 1 + err * 1.6;

      parrots.forEach((p, i) => {
        const r = 7 + i * 4.5;
        const a = calm ? i * 2.1 : t * (0.16 + i * 0.03) * speed * (i % 2 ? -1 : 1) + i * 2.1;
        const dir = i % 2 ? -1 : 1;
        p.group.position.set(Math.cos(a) * r, 2.6 + i * 0.5 + move * 0.25 * Math.sin(t * 0.9 + i), Math.sin(a) * r - 2);
        p.group.rotation.y = Math.atan2(-Math.cos(a) * dir, -Math.sin(a) * dir);
        p.group.rotation.x = move * dir * -0.3;
        const flap = calm ? 0.15 : 0.7 * Math.sin(t * (9 + i * 1.3) * speed + i);
        p.right.rotation.x = flap;
        p.left.rotation.x = -flap;
      });

      const ga = calm ? 0.6 : t * 0.045 + 0.6;
      const gr = GHOST_RADIUS - err * 3;
      ghost.position.set(Math.cos(ga) * gr, 0.05 + move * 0.08 * Math.sin(t * 0.8), Math.sin(ga) * gr - 2);
      ghost.rotation.set(move * 0.05 * Math.sin(t * 0.6), Math.atan2(-Math.cos(ga), -Math.sin(ga)) + Math.PI, 0);
      ghostMat.opacity = calm ? 0.3 : 0.26 + 0.1 * Math.sin(t * 0.7) + err * 0.12;
      ghostMat.color.setHex(err > 0.5 ? 0xff7a7a : 0xffffff);

      for (let i = 0; i < WISPS; i += 1) {
        const a = rand(i + 1) * Math.PI * 2 + move * t * (0.03 + rand(i + 2) * 0.05);
        const r = 6 + rand(i + 3) * 14;
        wispPos[i * 3] = Math.cos(a) * r;
        wispPos[i * 3 + 1] = 0.35 + rand(i + 4) * 0.9 + move * 0.2 * Math.sin(t * 0.8 + i);
        wispPos[i * 3 + 2] = Math.sin(a) * r - 2;
      }
      wispAttr.needsUpdate = true;
      wispMat.opacity = calm ? 0.55 : 0.55 + 0.25 * Math.sin(t * 1.3) + (ctx.busy > 0 ? 0.15 : 0);
      wispMat.color.setHex(err > 0.5 ? 0xff9a7a : 0x7fffd4);

      for (let i = 0; i < DRIFT_BOTTLES.length; i += 1) {
        const [x, z] = DRIFT_BOTTLES[i];
        const drift = move * Math.sin(t * 0.25 + i * 1.7) * 0.6;
        quat.setFromEuler(eul.set(move * 0.25 * Math.sin(t * 1.8 + i), rand(i + 70) * 6.28 + move * t * 0.05, 0));
        bottles.setMatrixAt(i, m4.compose(pos.set(x + drift, 0.09 + move * 0.02 * Math.sin(t * 2.2 + i), z), quat, one));
      }
      bottles.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < BUOYS.length; i += 1) {
        const on = calm ? 1 : Math.max(0, Math.sin(t * (1.4 + rand(i + 50) * 0.8) + i * 2.3) * 2 - 0.6);
        tmp.copy(lampBase[i]).multiplyScalar(Math.min(1, on));
        lampCol[i * 3] = tmp.r;
        lampCol[i * 3 + 1] = tmp.g;
        lampCol[i * 3 + 2] = tmp.b;
      }
      lampAttr.needsUpdate = true;

      for (const l of lines) {
        l.sprite.position.y = l.y + move * 0.18 * Math.sin(t * 0.7 + l.phase);
        l.mat.opacity = calm ? 0.85 : 0.35 + 0.6 * Math.max(0, Math.sin(t * 0.22 + l.phase) * 1.4);
        l.mat.color.copy(okSay).lerp(errSay, err);
      }
    },
  };
}
