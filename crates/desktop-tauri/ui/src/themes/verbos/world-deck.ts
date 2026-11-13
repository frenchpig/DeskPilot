/**
 * Cubierta de proyecto del Mundo Verbos: un galeón pirata de lado a lado de la losa. Casco de madera con proa en punta,
 * cubierta de tablones, borda con cañones, castillo de popa con timón y faroles, mástiles con cofa, vela remendada que
 * se hincha y bandera pirata. Un proyecto largo (muchas sesiones) gana mástiles y cañones. Con movimiento completo el
 * barco cabecea, la vela y la bandera ondean, el timón gira y los faroles parpadean; trabajando todo va más vivo; al fallar
 * se escora, las velas cuelgan rotas y los faroles se vuelven rojos.
 */
import type * as ThreeNs from 'three';
import type { DeckArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import { createBuilder, extrudePlan, hullOutline, type GeoBuilder } from './world-geo.ts';
import { haloCanvas, ringCanvas } from './world-sky-tex.ts';
import { flagCanvas, plankCanvas, rand, sailCanvas, toTex } from './world-tex.ts';

type Three = typeof ThreeNs;

const DECK_Y = 0.12;
const BULWARK_H = 0.16;
const MAST_H = 1.44;
const MAST_Z = -0.18;
const SAIL_W = 0.9;
const SAIL_H = 0.58;
const SAIL_SEG = [6, 5] as const;
const FLAG_W = 0.36;
const FLAG_H = 0.24;
const FLAG_SEG = [6, 3] as const;
const WALL = 0.075;

/** Posiciones x de los mástiles: uno por cada ~4 unidades de eslora, repartidos a partes iguales. */
export function mastPositions(w: number): number[] {
  const n = Math.max(1, Math.round(w / 4));
  return Array.from({ length: n }, (_, i) => -w / 2 + (i + 0.5) * (w / n) + (n === 1 ? -0.05 : 0));
}

/** Posiciones x de los cañones de cada banda: entre el castillo de popa y la proa, cada ~1,05 unidades. */
export function cannonPositions(w: number): number[] {
  const lo = -w / 2 + 1.0;
  const hi = w / 2 - 0.8;
  if (hi <= lo) return [(lo + hi) / 2];
  const n = Math.floor((hi - lo) / 1.05) + 1;
  return n === 1 ? [(lo + hi) / 2] : Array.from({ length: n }, (_, i) => lo + (i * (hi - lo)) / (n - 1));
}

/** Casco, cubierta, borda y remate (todos con la textura de tablones, teñida por vértice). */
function addHull(b: GeoBuilder, THREE: Three, w: number, d: number): void {
  const bow = Math.min(0.55, w * 0.3);
  const outer = hullOutline(w, d, bow);
  const inner = hullOutline(w, d, bow, WALL);
  const uv = [1.5, 1.5] as const;
  b.geo(extrudePlan(THREE, outer, null, DECK_Y + 0.05 - 0.01), 0, -0.05, 0, 0x8a7060, { uv });
  b.geo(extrudePlan(THREE, hullOutline(w, d, bow, 0.02), null, 0.012), 0, DECK_Y - 0.002, 0, 0xe6d6c4, { uv });
  b.geo(extrudePlan(THREE, outer, inner, BULWARK_H), 0, DECK_Y - 0.01, 0, 0x9a7a60, { uv });
  b.geo(extrudePlan(THREE, outer, inner, 0.03), 0, DECK_Y + BULWARK_H - 0.01, 0, 0x4a2c18, { uv });
  b.box(0.1, 0.1, 0.14, w / 2 + 0.02, DECK_Y + 0.12, 0, 0x6a4326);
  b.cyl(0.03, 0.045, 0.5, w / 2 + 0.2, DECK_Y + 0.2, 0, 0x5a3820, 6, { rot: [0, 0, -Math.PI / 2 + 0.3] });
}

/** Castillo de popa con barandilla y cuatro candeleros para los faroles. */
function addQuarterdeck(b: GeoBuilder, w: number, d: number): void {
  const x = -w / 2 + 0.42;
  b.box(0.6, 0.14, d - 0.26, x, DECK_Y + 0.07, 0, 0xc8a888, { uv: [1, 1] });
  b.box(0.04, 0.1, d - 0.26, x + 0.31, DECK_Y + 0.05, 0, 0x5a3820);
  for (const z of [-1, 1]) b.box(0.62, 0.03, 0.03, x, DECK_Y + 0.22, z * (d / 2 - 0.15), 0x4a2c18);
  b.box(0.03, 0.03, d - 0.26, x - 0.3, DECK_Y + 0.22, 0, 0x4a2c18);
  b.box(0.07, 0.2, 0.1, x + 0.13, DECK_Y + 0.24, 0, 0x4a2c18);
  for (const z of [-1, 1]) {
    b.cyl(0.015, 0.015, 0.34, -w / 2 + 0.1, DECK_Y + 0.31, z * (d / 2 - 0.12), 0x3a2410, 5);
    b.box(0.1, 0.012, 0.012, -w / 2 + 0.1, DECK_Y + 0.46, z * (d / 2 - 0.12), 0x3a2410);
  }
}

/** Cañón: afuste, tubo hacia el costado y ruedas. */
function addCannon(b: GeoBuilder, x: number, side: number, d: number): void {
  const z = side * (d / 2 - 0.2);
  b.box(0.2, 0.05, 0.12, x, DECK_Y + 0.045, z - side * 0.05, 0x5a3820);
  b.cyl(0.04, 0.05, 0.3, x, DECK_Y + 0.1, z + side * 0.04, 0x30303c, 8, { rot: [Math.PI / 2, 0, 0] });
  b.cyl(0.055, 0.055, 0.03, x, DECK_Y + 0.1, z + side * 0.2, 0x20202a, 8, { rot: [Math.PI / 2, 0, 0] });
  for (const dx of [-0.07, 0.07]) b.cyl(0.04, 0.04, 0.015, x + dx, DECK_Y + 0.04, z - side * 0.05, 0x2a1810, 8, { rot: [0, 0, Math.PI / 2] });
}

/** Mástil con cofa, vergas y poste de la bandera. */
function addMast(b: GeoBuilder, x: number): void {
  b.cyl(0.04, 0.052, MAST_H, x, DECK_Y + MAST_H / 2, MAST_Z, 0xa88060, 8);
  b.cyl(0.1, 0.07, 0.04, x, DECK_Y + 0.04, MAST_Z, 0x4a2c18, 10);
  b.cyl(0.12, 0.09, 0.09, x, DECK_Y + MAST_H - 0.12, MAST_Z, 0x6a4326, 10);
  b.cyl(0.125, 0.125, 0.02, x, DECK_Y + MAST_H - 0.07, MAST_Z, 0x3a2410, 10);
  b.box(0.034, 0.034, SAIL_W + 0.14, x, DECK_Y + 1.18, MAST_Z, 0x8a6a48);
  b.box(0.03, 0.03, 0.55, x, DECK_Y + 0.5, MAST_Z, 0x8a6a48);
  b.cyl(0.012, 0.012, 0.16, x, DECK_Y + MAST_H + 0.07, MAST_Z, 0x3a2410, 5);
}

/** Barriles, cajón y rollo de cabo en la popa y en el combés, si hay sitio. */
function addCargo(b: GeoBuilder, w: number, d: number): void {
  if (w < 2.2) return;
  const x = -w / 2 + 1.05;
  b.cyl(0.1, 0.1, 0.22, x, DECK_Y + 0.11, d / 2 - 0.3, 0x7a4a22, 10);
  for (const dy of [0.05, 0.17]) b.cyl(0.104, 0.104, 0.02, x, DECK_Y + dy, d / 2 - 0.3, 0x2a2a3a, 10);
  b.box(0.2, 0.16, 0.2, x + 0.28, DECK_Y + 0.08, d / 2 - 0.32, 0x8a6038, { rot: [0, 0.4, 0] });
  b.cyl(0.11, 0.11, 0.07, x - 0.05, DECK_Y + 0.035, -d / 2 + 0.3, 0xb98a52, 12);
}

/** Aro, radios y mango del timón con su eje a lo largo de X (gira con `rotation.x`). */
function wheelGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = createBuilder(THREE);
  b.geo(new THREE.TorusGeometry(0.115, 0.014, 5, 16), 0, 0, 0, 0x6a4326, { rot: [0, Math.PI / 2, 0] });
  b.cyl(0.03, 0.03, 0.04, 0, 0, 0, 0x4a2c18, 8, { rot: [0, 0, Math.PI / 2] });
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    b.box(0.014, 0.28, 0.014, 0, 0, 0, 0x6a4326, { rot: [a, 0, 0] });
    b.sphere(0.016, 0, Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0x4a2c18, undefined, 4);
  }
  return b.build();
}

/** Plano con rejilla para vela o bandera, con el borde de anclaje en el origen. */
function clothGeometry(THREE: Three, w: number, h: number, seg: readonly [number, number], sailing: boolean): ThreeNs.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h, seg[0], seg[1]);
  if (sailing) g.rotateY(Math.PI / 2);
  else g.translate(-w / 2, 0, 0);
  return g;
}

/**
 * Crea el galeón de un proyecto y devuelve su animador.
 *
 * @param args grupo del árbol, centro y huella (`w` eslora, `d` manga).
 * @returns animador por fotograma.
 */
export function createVerbosDeck(args: DeckArgs): SkinAnimator | null {
  const { THREE, own, group, x, z, w, d } = args;
  const tex = (cv: HTMLCanvasElement, o: { repeat?: boolean; nearest?: boolean } = {}): ThreeNs.CanvasTexture => own(toTex(THREE, cv, o));
  const woodMat = own(new THREE.MeshLambertMaterial({ map: tex(plankCanvas(), { repeat: true }), vertexColors: true }));
  const propsMat = own(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const sailMat = own(new THREE.MeshLambertMaterial({ map: tex(sailCanvas()), side: THREE.DoubleSide }));
  const flagMat = own(new THREE.MeshLambertMaterial({ map: tex(flagCanvas(), { nearest: true }), side: THREE.DoubleSide }));

  const wood = createBuilder(THREE);
  addHull(wood, THREE, w, d);
  addQuarterdeck(wood, w, d);
  const masts = mastPositions(w);
  for (const mx of masts) addMast(wood, mx);
  const iron = createBuilder(THREE);
  for (const cx of cannonPositions(w)) for (const side of [-1, 1]) addCannon(iron, cx, side, d);
  addCargo(iron, w, d);

  const ship = new THREE.Group();
  ship.position.set(x, 0, z);
  const hull = new THREE.Group();
  ship.add(hull);
  hull.add(new THREE.Mesh(own(wood.build()), woodMat), new THREE.Mesh(own(iron.build()), propsMat));

  const wheel = new THREE.Mesh(own(wheelGeometry(THREE)), propsMat);
  wheel.position.set(-w / 2 + 0.55, DECK_Y + 0.14 + 0.17, 0);
  hull.add(wheel);

  const sailGeo = own(clothGeometry(THREE, SAIL_W, SAIL_H, SAIL_SEG, true));
  const flagGeo = own(clothGeometry(THREE, FLAG_W, FLAG_H, FLAG_SEG, false));
  const sailPos = sailGeo.getAttribute('position');
  const flagPos = flagGeo.getAttribute('position');
  const sailBase = Float32Array.from(sailPos.array);
  const flagBase = Float32Array.from(flagPos.array);
  masts.forEach((mx) => {
    const sail = new THREE.Mesh(sailGeo, sailMat);
    sail.position.set(mx + 0.04, DECK_Y + 1.18 - SAIL_H / 2, MAST_Z);
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(mx - 0.01, DECK_Y + MAST_H + 0.07, MAST_Z);
    hull.add(sail, flag);
  });

  const lampMat = own(new THREE.MeshBasicMaterial({ color: 0xffd070 }));
  const lampGeo = own(new THREE.SphereGeometry(0.05, 8, 6));
  const haloMat = own(new THREE.SpriteMaterial({ map: tex(haloCanvas()), color: 0xffb050, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  for (const side of [-1, 1]) {
    const lamp = new THREE.Mesh(lampGeo, lampMat);
    lamp.position.set(-w / 2 + 0.1, DECK_Y + 0.5, side * (d / 2 - 0.12));
    const halo = new THREE.Sprite(haloMat);
    halo.position.copy(lamp.position);
    halo.scale.set(0.55, 0.55, 1);
    hull.add(lamp, halo);
  }
  const foamMat = own(new THREE.MeshBasicMaterial({ map: tex(ringCanvas()), color: 0xd8ecff, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
  const foam = new THREE.Mesh(own(new THREE.PlaneGeometry(1, 1)), foamMat);
  foam.rotation.x = -Math.PI / 2;
  foam.scale.set(w + 1.5, d + 1.5, 1);
  foam.position.y = 0.012;
  ship.add(foam);
  group.add(ship);

  const phase = rand(x * 1.7 + z) * 6.28;
  const okTint = new THREE.Color(0xffffff);
  const errTint = new THREE.Color(0xff9a8a);
  let err = 0;
  let spin = 0;
  let last = 0;
  return {
    frame(t: number, ctx: WorldFxCtx): void {
      const dt = Math.min(0.1, Math.max(0, t - last));
      last = t;
      err += ((ctx.error ? 1 : 0) - err) * 0.08;
      const busy = Math.min(1, ctx.busy / 3);
      const move = ctx.calm ? 0 : 1;
      const rough = 1 + err * 3;
      hull.position.y = move * 0.014 * rough * Math.sin(t * 1.25 + phase);
      hull.rotation.x = move * 0.016 * rough * Math.sin(t * 0.95 + phase + 1) + err * 0.05;
      hull.rotation.z = move * 0.012 * rough * Math.sin(t * 0.8 + phase + 2);
      for (const m of [woodMat, sailMat]) m.color.copy(okTint).lerp(errTint, err * 0.7);

      const gust = 0.1 + busy * 0.05 - err * 0.08;
      for (let i = 0; i <= SAIL_SEG[0]; i += 1) {
        for (let j = 0; j <= SAIL_SEG[1]; j += 1) {
          const k = j * (SAIL_SEG[0] + 1) + i;
          const u = i / SAIL_SEG[0];
          const v = j / SAIL_SEG[1];
          const flutter = move * (0.02 + err * 0.04) * Math.sin(t * (2.2 + err * 6) + u * 5 + v * 3 + phase);
          sailPos.setX(k, sailBase[k * 3] + Math.sin(u * Math.PI) * Math.sin((1 - v) * Math.PI * 0.85 + 0.2) * gust + flutter);
        }
      }
      sailPos.needsUpdate = true;
      for (let i = 0; i <= FLAG_SEG[0]; i += 1) {
        for (let j = 0; j <= FLAG_SEG[1]; j += 1) {
          const k = j * (FLAG_SEG[0] + 1) + i;
          const u = 1 - i / FLAG_SEG[0];
          flagPos.setZ(k, flagBase[k * 3 + 2] + move * Math.sin(u * 7 - t * (5 + busy * 3 + err * 6) + phase) * 0.05 * u);
        }
      }
      flagPos.needsUpdate = true;

      spin += dt * move * (ctx.error ? 5 * Math.sin(t * 2) : 0.5 + busy * 1.5);
      wheel.rotation.x = spin;
      lampMat.color.setHex(ctx.error ? 0xff5a3a : 0xffd070).multiplyScalar(ctx.calm ? 0.9 : 0.78 + 0.22 * rand(Math.floor(t * 7) + phase));
      haloMat.color.setHex(ctx.error ? 0xff5a3a : 0xffb050);
      haloMat.opacity = ctx.calm ? 0.5 : 0.42 + 0.14 * Math.sin(t * 4.3 + phase);
      foamMat.opacity = ctx.calm ? 0.28 : 0.24 + 0.06 * Math.sin(t * 1.4 + phase);
    },
  };
}
