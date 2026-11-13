/**
 * Raíz del Mundo Verbos: la Taberna Scumm. Posada de dos plantas con cimientos de piedra, entramado de madera, tejado a
 * dos aguas, chimenea con humo, ventanas con vela, cartel con una jarra que se balancea, farol del porche, barriles,
 * una bandera pirata y un loro posado en la cumbre. Es el punto de partida de todos los cabos. Con movimiento
 * completo: las ventanas parpadean como llamas, el humo sube, el cartel y la bandera se mecen y el loro mueve la
 * cabeza; trabajando todo va más vivo y al fallar la posada se tiñe de rojo, humea negro y el cartel se agita.
 */
import type * as ThreeNs from 'three';
import type { RootArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import { createBuilder } from './world-geo.ts';
import { buildParrot } from './world-parrot.ts';
import { haloCanvas, ringCanvas } from './world-sky-tex.ts';
import { flagCanvas, plasterCanvas, plankCanvas, rand, signCanvas, stoneCanvas, toTex } from './world-tex.ts';

type Three = typeof ThreeNs;

const W = 0.94;
const D = 0.7;
const Z0 = -0.1;
const FLOOR_Y = 0.12;
const WALL_H = 0.5;
const UP_H = 0.42;
const EAVE_Y = FLOOR_Y + WALL_H + UP_H;
const RIDGE_H = 0.52;
const SMOKE_N = 18;
const FLAG_W = 0.32;
const FLAG_H = 0.21;
const FLAG_SEG = [6, 3] as const;
/** Ventanas con vela: x, y, ancho y alto. */
const WINDOWS: readonly (readonly [number, number, number, number])[] = [
  [-0.3, 0.4, 0.15, 0.14], [0.3, 0.4, 0.15, 0.14], [-0.3, 0.83, 0.14, 0.15], [0, 0.83, 0.14, 0.15], [0.3, 0.83, 0.14, 0.15],
];
const WARM = 0xffc060;
const EMBER = 0xff5a3a;

/** Opciones de textura repetida en una pieza de `size` unidades (tesela de 0,55). */
const tile = (size: number): { uv: readonly [number, number] } => ({ uv: [Math.max(1, size / 0.55), Math.max(1, size / 0.55)] });

/** Cimientos, muros de piedra y chimenea. */
function stoneGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  b.box(1.1, FLOOR_Y, 0.9, 0, FLOOR_Y / 2, Z0 - 0.02, 0xaab0c8, tile(1.1));
  b.box(W, WALL_H, D, 0, FLOOR_Y + WALL_H / 2, Z0, 0xffffff, tile(W));
  b.box(0.15, 0.62, 0.15, 0.3, 1.32, Z0 - 0.17, 0xc8c8e0, tile(0.62));
  b.box(0.19, 0.04, 0.19, 0.3, 1.64, Z0 - 0.17, 0x8a8aa8);
  b.box(0.36, 0.04, 0.16, 0, FLOOR_Y + 0.02, Z0 + D / 2 + 0.09, 0xb8bed8);
  return b.build();
}

/** Planta alta de yeso y los dos frontones. */
function plasterGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  b.box(W + 0.06, UP_H, D + 0.06, 0, FLOOR_Y + WALL_H + UP_H / 2, Z0, 0xffffff, tile(W));
  const tri = new THREE.Shape([new THREE.Vector2(-(D / 2 + 0.07), 0), new THREE.Vector2(D / 2 + 0.07, 0), new THREE.Vector2(0, RIDGE_H)]);
  for (const sx of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(tri, { depth: 0.02, bevelEnabled: false });
    g.rotateY(Math.PI / 2);
    b.geo(g, sx * (W / 2 + 0.03) - 0.01, EAVE_Y, Z0, 0xdad0b0, { uv: [1.6, 1.6] });
  }
  return b.build();
}

/** Entramado, tejado, puerta, contraventanas, cartel fijo, porche, barriles y mástil. */
function woodGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  const wood = 0x6a4326;
  const dark = 0x3f2614;
  const fz = Z0 + D / 2;
  const upY = FLOOR_Y + WALL_H + UP_H / 2;
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(0.05, UP_H + WALL_H, 0.05, x * (W + 0.06) / 2, FLOOR_Y + (UP_H + WALL_H) / 2, Z0 + z * (D + 0.06) / 2, dark);
  for (const y of [FLOOR_Y + WALL_H, EAVE_Y]) b.box(W + 0.1, 0.05, D + 0.1, 0, y, Z0, wood, { uv: [2, 0.4] });
  for (const x of [-0.16, 0.16]) b.box(0.035, UP_H, 0.035, x, upY, fz + 0.035, dark);
  for (const [x, r] of [[-0.38, 0.75], [0.38, -0.75]]) b.box(0.03, 0.3, 0.03, x, upY, fz + 0.035, dark, { rot: [0, 0, r] });
  const slope = Math.atan2(RIDGE_H, D / 2 + 0.1);
  const slopeLen = Math.hypot(RIDGE_H, D / 2 + 0.12);
  for (const s of [-1, 1]) b.box(W + 0.3, 0.04, slopeLen, 0, EAVE_Y + RIDGE_H / 2 + 0.02, Z0 + s * (D / 4 + 0.05), 0xc0705a, { rot: [s * slope, 0, 0], uv: [3, 1.4] });
  b.box(W + 0.34, 0.05, 0.07, 0, EAVE_Y + RIDGE_H + 0.03, Z0, dark);
  b.box(0.2, 0.34, 0.03, 0, FLOOR_Y + 0.17, fz + 0.012, 0x4a2c18, { uv: [1, 1.5] });
  b.cyl(0.1, 0.1, 0.03, 0, FLOOR_Y + 0.34, fz + 0.012, 0x4a2c18, 10, { rot: [Math.PI / 2, 0, 0] });
  b.box(0.26, 0.03, 0.04, 0, FLOOR_Y + 0.355, fz + 0.03, dark);
  b.sphere(0.012, 0.06, FLOOR_Y + 0.17, fz + 0.034, 0xf7d23e, undefined, 5);
  for (const [x, y, w, h] of WINDOWS) {
    b.box(w + 0.05, h + 0.05, 0.02, x, y, fz + 0.003, dark);
    b.box(0.014, h + 0.04, 0.01, x, y, fz + 0.02, dark);
    b.box(w + 0.04, 0.014, 0.01, x, y, fz + 0.02, dark);
    b.box(0.06, h, 0.016, x - w / 2 - 0.05, y, fz + 0.012, 0x2a5a8a, { rot: [0, -0.5, 0] });
    b.box(0.06, h, 0.016, x + w / 2 + 0.05, y, fz + 0.012, 0x2a5a8a, { rot: [0, 0.5, 0] });
  }
  b.box(1.2, 0.05, 0.34, 0, FLOOR_Y + 0.045, fz + 0.2, wood, { uv: [3, 1] });
  b.box(0.03, 0.03, 0.26, 0.45, 0.98, fz + 0.15, dark);
  b.box(0.03, 0.2, 0.03, 0.45, 0.88, fz + 0.01, dark);
  b.cyl(0.02, 0.025, 0.5, -0.5, FLOOR_Y + 0.25, fz + 0.3, dark, 6);
  b.box(0.12, 0.012, 0.012, -0.44, FLOOR_Y + 0.5, fz + 0.3, dark);
  for (const [x, z, s] of [[-0.55, Z0 + 0.1, 1], [-0.6, Z0 - 0.15, 0.85]]) {
    b.cyl(0.1 * s, 0.1 * s, 0.22 * s, x, FLOOR_Y + 0.12 * s, z, 0x7a4a22, 10);
    for (const dy of [-0.07, 0.07]) b.cyl(0.103 * s, 0.103 * s, 0.02 * s, x, FLOOR_Y + (0.12 + dy) * s, z, 0x2a2a3a, 10);
  }
  b.box(0.2, 0.16, 0.2, 0.58, FLOOR_Y + 0.1, Z0 + 0.1, 0x8a6038, { rot: [0, 0.3, 0] });
  for (let i = 0; i < 6; i += 1) b.sphere(0.04, 0.58 + (i % 3) * 0.08 - 0.08, FLOOR_Y + 0.04 + (i > 2 ? 0.06 : 0), Z0 + 0.34 + (i % 2) * 0.05, 0x2a2a3a, undefined, 6);
  b.cyl(0.013, 0.013, 0.5, 0.6, EAVE_Y + RIDGE_H + 0.22, Z0, 0x2a2a3a, 5);
  return b.build();
}

/** Redondeles de luz en cristales y farol (cada ventana lleva su material para parpadear sola). */
function glowGeometry(THREE: Three, w: number, h: number): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  b.box(w, h, 0.012, 0, 0, 0, 0xffffff);
  return b.build();
}

/** Cartel de la jarra: tabla con cadenas, colgada de su pivote. */
function signMesh(THREE: Three, own: RootArgs['own'], fz: number): { pivot: ThreeNs.Group; mat: ThreeNs.MeshLambertMaterial } {
  const mat = own(new THREE.MeshLambertMaterial({ map: own(toTex(THREE, signCanvas(), { nearest: true })) }));
  const pivot = new THREE.Group();
  pivot.position.set(0.45, 0.98, fz + 0.15);
  const board = new THREE.Mesh(own(new THREE.BoxGeometry(0.025, 0.17, 0.22)), mat);
  board.position.y = -0.14;
  const b = createBuilder(THREE);
  for (const dz of [-0.09, 0.09]) b.cyl(0.004, 0.004, 0.06, 0, -0.03, dz, 0x2a2a3a, 4);
  pivot.add(board, new THREE.Mesh(own(b.build()), own(new THREE.MeshLambertMaterial({ vertexColors: true }))));
  return { pivot, mat };
}

/**
 * Crea la taberna y devuelve su animador.
 *
 * @param args grupo del árbol y posición de la raíz.
 * @returns animador por fotograma.
 */
export function createVerbosRoot(args: RootArgs): SkinAnimator | null {
  const { THREE, own, group, x, z } = args;
  const fz = Z0 + D / 2;
  const tex = (cv: HTMLCanvasElement, o: { repeat?: boolean; nearest?: boolean } = {}): ThreeNs.CanvasTexture => own(toTex(THREE, cv, o));
  const lit = (cv: HTMLCanvasElement | null): ThreeNs.MeshLambertMaterial => own(new THREE.MeshLambertMaterial({
    map: cv ? tex(cv, { repeat: true }) : null, vertexColors: true,
  }));
  const stoneMat = lit(stoneCanvas());
  const plasterMat = lit(plasterCanvas());
  const woodMat = lit(plankCanvas());
  const mats = [stoneMat, plasterMat, woodMat];

  const root = new THREE.Group();
  root.position.set(x, 0, z);
  root.add(
    new THREE.Mesh(own(stoneGeometry(THREE)), stoneMat),
    new THREE.Mesh(own(plasterGeometry(THREE)), plasterMat),
    new THREE.Mesh(own(woodGeometry(THREE)), woodMat),
  );

  const winMats = WINDOWS.map(([wx, wy, w, h]) => {
    const mat = own(new THREE.MeshBasicMaterial({ color: WARM }));
    const mesh = new THREE.Mesh(own(glowGeometry(THREE, w, h)), mat);
    mesh.position.set(wx, wy, fz + 0.016);
    root.add(mesh);
    return mat;
  });
  const lampMat = own(new THREE.MeshBasicMaterial({ color: 0xffe08a }));
  const lamp = new THREE.Mesh(own(new THREE.SphereGeometry(0.045, 8, 6)), lampMat);
  lamp.position.set(-0.5, FLOOR_Y + 0.55, fz + 0.3);
  root.add(lamp);

  const { pivot: sign } = signMesh(THREE, own, fz);
  root.add(sign);

  const warmMat = own(new THREE.MeshBasicMaterial({
    map: tex(haloCanvas()), color: 0xff9a40, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const spill = new THREE.Mesh(own(new THREE.PlaneGeometry(1.6, 1.6)), warmMat);
  spill.rotation.x = -Math.PI / 2;
  spill.position.set(0, 0.014, fz + 0.5);
  const foamMat = own(new THREE.MeshBasicMaterial({
    map: tex(ringCanvas()), color: 0xd8ecff, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const foam = new THREE.Mesh(own(new THREE.PlaneGeometry(1, 1)), foamMat);
  foam.rotation.x = -Math.PI / 2;
  foam.scale.set(2.9, 2.9, 1);
  foam.position.set(0, 0.01, Z0);
  root.add(spill, foam);

  const parrotMat = own(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const parrot = buildParrot(THREE, parrotMat);
  parrot.group.position.set(-0.3, EAVE_Y + RIDGE_H + 0.1, Z0 + 0.02);
  parrot.group.rotation.y = -Math.PI / 2 + 0.5;
  parrot.group.scale.setScalar(1.15);
  parrot.right.rotation.x = 0.9;
  parrot.left.rotation.x = -0.9;
  root.add(parrot.group);

  const flagGeo = own(new THREE.PlaneGeometry(FLAG_W, FLAG_H, FLAG_SEG[0], FLAG_SEG[1]));
  flagGeo.translate(FLAG_W / 2, 0, 0);
  const flagPos = flagGeo.getAttribute('position');
  const flagBase = Float32Array.from(flagPos.array);
  const flag = new THREE.Mesh(flagGeo, own(new THREE.MeshLambertMaterial({ map: tex(flagCanvas(), { nearest: true }), side: THREE.DoubleSide })));
  flag.position.set(0.6, EAVE_Y + RIDGE_H + 0.38, Z0);
  root.add(flag);

  const smokePos = new Float32Array(SMOKE_N * 3);
  const smokeCol = new Float32Array(SMOKE_N * 3);
  const smokeGeo = own(new THREE.BufferGeometry());
  const smokeAttr = new THREE.BufferAttribute(smokePos, 3);
  const smokeColAttr = new THREE.BufferAttribute(smokeCol, 3);
  smokeGeo.setAttribute('position', smokeAttr);
  smokeGeo.setAttribute('color', smokeColAttr);
  const smokeMat = own(new THREE.PointsMaterial({
    size: 0.24, map: tex(haloCanvas()), vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const smoke = new THREE.Points(smokeGeo, smokeMat);
  smoke.frustumCulled = false;
  root.add(smoke);
  group.add(root);

  const okTint = new THREE.Color(0xffffff);
  const errTint = new THREE.Color(0xff9a8a);
  const col = new THREE.Color();
  let err = 0;
  return {
    frame(t: number, ctx: WorldFxCtx): void {
      err += ((ctx.error ? 1 : 0) - err) * 0.08;
      const busy = Math.min(1, ctx.busy / 3);
      const move = ctx.calm ? 0 : 1;
      for (const m of mats) m.color.copy(okTint).lerp(errTint, err * 0.7);

      winMats.forEach((m, i) => {
        const cand = ctx.calm ? 0.85 : 0.72 + 0.28 * rand(Math.floor(t * (4 + busy * 6)) + i * 17);
        const out = ctx.error && !ctx.calm && rand(Math.floor(t * 9) + i * 5) > 0.6;
        m.color.setHex(ctx.error ? EMBER : WARM).multiplyScalar(out ? 0.15 : cand);
      });
      lampMat.color.setHex(ctx.error ? EMBER : 0xffe08a).multiplyScalar(ctx.calm ? 0.9 : 0.75 + 0.25 * Math.sin(t * 5.3));
      warmMat.opacity = ctx.calm ? 0.26 : 0.22 + 0.08 * Math.sin(t * 3.1) + busy * 0.08;
      warmMat.color.setHex(ctx.error ? EMBER : 0xff9a40);
      foamMat.opacity = ctx.calm ? 0.28 : 0.24 + 0.06 * Math.sin(t * 1.3);

      sign.rotation.z = move * (Math.sin(t * (ctx.error ? 7 : 1.4)) * (ctx.error ? 0.2 : 0.07) + busy * 0.03 * Math.sin(t * 3.7));

      for (let i = 0; i <= FLAG_SEG[0]; i += 1) {
        for (let j = 0; j <= FLAG_SEG[1]; j += 1) {
          const k = j * (FLAG_SEG[0] + 1) + i;
          const u = i / FLAG_SEG[0];
          flagPos.setZ(k, move * Math.sin(u * 7 - t * (5 + busy * 3 + err * 6)) * 0.045 * u + flagBase[k * 3 + 2]);
        }
      }
      flagPos.needsUpdate = true;

      parrot.group.position.y = EAVE_Y + RIDGE_H + 0.1 + (ctx.calm ? 0 : Math.max(0, Math.sin(t * 2.2)) * 0.012);
      parrot.group.rotation.y = -Math.PI / 2 + 0.5 + move * Math.sin(t * 1.1) * 0.5;

      const speed = ctx.error ? 0.5 : 0.22 + busy * 0.22;
      for (let i = 0; i < SMOKE_N; i += 1) {
        const u = ctx.calm ? i / SMOKE_N : (t * speed + i / SMOKE_N) % 1;
        const sway = Math.sin(u * 7 + i * 2.1) * 0.05 * u;
        smokePos[i * 3] = 0.3 + sway + u * 0.18;
        smokePos[i * 3 + 1] = 1.7 + u;
        smokePos[i * 3 + 2] = Z0 - 0.17 + sway * 0.4;
        const fade = (1 - u) ** 1.5 * (u < 0.08 ? u / 0.08 : 1);
        col.setHex(ctx.error ? 0xff6a4a : 0x9a9ac8).multiplyScalar(fade * (ctx.error ? 0.7 : 0.45));
        smokeCol[i * 3] = col.r;
        smokeCol[i * 3 + 1] = col.g;
        smokeCol[i * 3 + 2] = col.b;
      }
      smokeAttr.needsUpdate = true;
      smokeColAttr.needsUpdate = true;
    },
  };
}
