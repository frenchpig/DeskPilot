/**
 * Raíz del árbol del Mundo Goo: «el taller». Una fuente de mercurio sobre un pedestal escalonado de piedra pulida:
 * una gran gota levita sobre su cubeta, unida por un hilo líquido, con dos aros giroscópicos de cromo, perlas en
 * órbita, ondas que nacen en la cubeta y una luz de lente que baña el suelo. Con trabajo en curso los aros giran
 * rápido y las ondas se aceleran; en fallo la gota se hunde, se enfría a arcilla agrietada y todo se apaga a coral.
 */
import type * as ThreeNs from 'three';
import type { RootArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import {
  CLAY, ensureKit, lightMaterial, MERCURY, mercuryMaterial, stoneMaterial, type GooKit,
} from './world-kit.ts';
import { clamp01, fract, lerp } from './world-math.ts';

type Three = typeof ThreeNs;

const LENS = 0x5addeb;
const CORAL = 0xff8577;
const DROP_R = 0.46;
const DROP_Y = 1.15;
const SUNK_Y = 0.56;
const POOL_Y = 0.205;
const PEARLS = 6;
const TICKS = 16;
const WAVES = 3;

/** Pedestal escalonado con cubeta central (perfil de revolución). */
function plinthGeometry(THREE: Three): ThreeNs.LatheGeometry {
  const pts = [[0, 0], [0.74, 0], [0.74, 0.04], [0.7, 0.09], [0.7, 0.12], [0.64, 0.16], [0.64, 0.2], [0.56, 0.25], [0.5, 0.25], [0.46, 0.17], [0, 0.17]];
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 56);
}

/** Pilotos del pedestal: cajitas tangentes sobre el primer escalón. */
function buildTicks(THREE: Three, kit: GooKit, own: RootArgs['own']): ThreeNs.InstancedMesh {
  const mesh = new THREE.InstancedMesh(kit.box, own(new THREE.MeshBasicMaterial({ color: 0xffffff })), TICKS);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s = new THREE.Vector3(0.1, 0.012, 0.045);
  const c = new THREE.Color(0xffffff);
  for (let i = 0; i < TICKS; i += 1) {
    const a = (i / TICKS) * Math.PI * 2;
    q.setFromAxisAngle(up, -a);
    mesh.setMatrixAt(i, m.compose(p.set(Math.cos(a) * 0.68, 0.138, Math.sin(a) * 0.68), q, s));
    mesh.setColorAt(i, c);
  }
  return mesh;
}

/** Aro giroscópico de cromo con una perla engarzada. */
function buildGyro(THREE: Three, kit: GooKit, merc: ThreeNs.Material, radius: number): { tilt: ThreeNs.Group; spin: ThreeNs.Group } {
  const tilt = new THREE.Group();
  const spin = new THREE.Group();
  const ring = new THREE.Mesh(kit.ring, merc);
  ring.scale.setScalar(radius);
  const pearl = new THREE.Mesh(kit.bead, merc);
  pearl.scale.setScalar(0.055);
  pearl.position.x = radius;
  spin.add(ring, pearl);
  tilt.add(spin);
  return { tilt, spin };
}

/**
 * Modelo de la raíz del árbol.
 *
 * @param args grupo del árbol, centro (`x`, `z`) y paleta.
 * @returns animador por fotograma.
 */
export function createGooRoot(args: RootArgs): SkinAnimator | null {
  const { THREE, own, group, x, z } = args;
  const kit = ensureKit(THREE, own);
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  const merc = mercuryMaterial(THREE, kit, own);
  const stone = stoneMaterial(THREE, kit, own);
  const plinth = new THREE.Mesh(own(plinthGeometry(THREE)), stone);
  const pool = new THREE.Mesh(kit.disc, merc);
  pool.scale.setScalar(0.46);
  pool.position.y = POOL_Y;
  const rim = new THREE.Mesh(kit.ring, merc);
  rim.rotation.x = Math.PI / 2;
  rim.scale.setScalar(0.5);
  rim.position.y = 0.255;
  const step = new THREE.Mesh(kit.ring, merc);
  step.rotation.x = Math.PI / 2;
  step.scale.setScalar(0.7);
  step.position.y = 0.125;
  const inlayMat = lightMaterial(THREE, own, LENS, 0.9, null);
  const inlay = new THREE.Mesh(kit.ring, inlayMat);
  inlay.rotation.x = Math.PI / 2;
  inlay.scale.setScalar(0.6);
  inlay.position.y = 0.224;
  const ticks = buildTicks(THREE, kit, own);
  const neck = new THREE.Mesh(kit.neck, merc);
  neck.position.y = POOL_Y;
  const drop = new THREE.Mesh(kit.sphere, merc);
  const crackMat = own(new THREE.MeshBasicMaterial({ map: kit.crack, transparent: true, opacity: 0, depthWrite: false }));
  const crack = new THREE.Mesh(kit.sphere, crackMat);
  crack.scale.setScalar(1.012);
  drop.add(crack);
  const g1 = buildGyro(THREE, kit, merc, 0.78);
  const g2 = buildGyro(THREE, kit, merc, 0.64);
  g1.tilt.rotation.x = 0.55;
  g2.tilt.rotation.z = -0.9;
  const pearls = Array.from({ length: PEARLS }, () => new THREE.Mesh(kit.bead, merc));
  const haloMat = own(new THREE.SpriteMaterial({ map: kit.glow, color: LENS, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }));
  const halo = new THREE.Sprite(haloMat);
  const flareMat = own(new THREE.SpriteMaterial({ map: kit.flare, color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
  const flare = new THREE.Sprite(flareMat);
  const groundMat = lightMaterial(THREE, own, LENS, 0.3, kit.glow);
  const ground = new THREE.Mesh(kit.disc, groundMat);
  ground.scale.setScalar(2.1);
  ground.position.y = 0.006;
  const lamp = new THREE.PointLight(LENS, 1.4, 7, 1.6);
  const waves = Array.from({ length: WAVES }, () => {
    const mat = lightMaterial(THREE, own, LENS, 0, null);
    const mesh = new THREE.Mesh(kit.wave, mat);
    mesh.position.y = POOL_Y + 0.01;
    return { mesh, mat };
  });
  root.add(ground, plinth, pool, rim, step, inlay, ticks, neck, drop, g1.tilt, g2.tilt, ...pearls, halo, flare, lamp, ...waves.map((w) => w.mesh));
  group.add(root);

  const accent = new THREE.Color(LENS);
  const coral = new THREE.Color(CORAL);
  const clay = new THREE.Color(CLAY);
  const tint = new THREE.Color();
  const level = new THREE.Color();
  let err = 0;
  let busy = 0;
  let last = 0;
  let spin1 = 0;
  let spin2 = 0;
  let wavePhase = 0;
  let pearlPhase = 0;

  return {
    frame(t: number, ctx: WorldFxCtx): void {
      const dt = clamp01(t - last);
      last = t;
      const k = 1 - Math.exp(-dt * 3);
      err += ((ctx.error ? 1 : 0) - err) * k;
      busy += (Math.min(1, ctx.busy / 3) - busy) * k;
      const m = ctx.calm ? 0 : 1;
      spin1 += dt * m * (0.35 + 2.2 * busy) * (1 - err);
      spin2 += dt * m * (0.5 + 2.8 * busy) * (1 - err);
      wavePhase += dt * m * (0.35 + 0.9 * busy) * (1 - err);
      pearlPhase += dt * m * (0.4 + 1.2 * busy) * (1 - err);
      accent.setHex(LENS).lerp(coral, err);

      tint.setHex(MERCURY).lerp(accent, 0.07 + 0.1 * busy).lerp(clay, err);
      merc.color.copy(tint);
      merc.roughness = lerp(0.07, 0.55, err);
      merc.metalness = lerp(1, 0.4, err);

      const bob = m * 0.04 * Math.sin(t * 1.3);
      const cy = lerp(DROP_Y + bob, SUNK_Y, err * err);
      const sq = 1 + m * busy * 0.05 * Math.sin(t * 7) - 0.12 * err;
      drop.position.set(0, cy, 0);
      drop.scale.set(DROP_R / Math.sqrt(sq), DROP_R * sq, DROP_R / Math.sqrt(sq));
      crackMat.opacity = clamp01(err * 1.3);
      crack.visible = err > 0.02;
      const neckLen = Math.max(0.05, cy - DROP_R * 0.8 - POOL_Y);
      neck.scale.set(1 + 0.45 * busy, neckLen, 1 + 0.45 * busy);

      g1.tilt.position.set(0, cy, 0);
      g2.tilt.position.set(0, cy, 0);
      g1.tilt.rotation.x = lerp(0.55, 1.45, err);
      g2.tilt.rotation.z = lerp(-0.9, -1.35, err);
      g1.spin.rotation.y = spin1;
      g2.spin.rotation.y = -spin2 + 1.2;
      pearls.forEach((p, i) => {
        const a = pearlPhase + (i * Math.PI * 2) / PEARLS;
        const r = 0.98 + 0.08 * Math.sin(i * 2.3);
        p.position.set(Math.cos(a) * r, cy + 0.32 * Math.sin(a * 1.7 + i), Math.sin(a) * r);
        p.scale.setScalar((0.045 + 0.012 * (i % 3)) * (1 - 0.4 * err));
      });

      halo.position.set(0, cy, 0);
      halo.scale.setScalar(3.4 + busy * 0.9);
      haloMat.color.copy(accent);
      haloMat.opacity = (0.3 + 0.25 * busy) * (1 - 0.5 * err);
      flare.position.set(-0.2, cy + 0.22, 0.52);
      flare.scale.setScalar(2.2 + busy * 0.8);
      flareMat.opacity = (0.5 + 0.2 * busy * (0.8 + 0.2 * Math.sin(t * 6))) * (1 - err);
      lamp.position.set(0, cy + 0.2, 0);
      lamp.color.copy(accent);
      lamp.intensity = 1.4 + busy * 1.2 - err * 0.6;
      groundMat.color.copy(accent);
      groundMat.opacity = 0.28 + 0.2 * busy;
      inlayMat.color.copy(accent);
      inlayMat.opacity = 0.7 + 0.25 * busy * (0.8 + 0.2 * Math.sin(t * 5)) - 0.4 * err;

      waves.forEach((w, i) => {
        const f = fract(wavePhase + i / WAVES);
        w.mesh.scale.setScalar(0.1 + f * 0.36);
        w.mat.color.copy(accent);
        w.mat.opacity = (1 - f) * (1 - f) * 0.6 * (1 - err) * (ctx.calm ? 0.3 : 1);
      });
      for (let i = 0; i < TICKS; i += 1) {
        const chase = Math.pow(Math.max(0, Math.cos((i / TICKS - fract(spin1 * 0.16)) * Math.PI * 2)), 5);
        level.copy(accent).multiplyScalar(0.18 + 0.1 * Math.sin(i + m * t) + busy * chase * 0.8 - err * 0.1);
        ticks.setColorAt(i, level);
      }
      if (ticks.instanceColor) ticks.instanceColor.needsUpdate = true;
    },
  };
}
