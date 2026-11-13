/**
 * Thinking Orb del Mundo Glass: esfera de cristal con núcleo luminoso, halo, anillos orbitales con cuentas y chispas.
 * «El orbe habla por el estado»: en reposo respira en azul, al trabajar gira rápido en lima con chispas, al esperar
 * late en ámbar con los anillos casi quietos y en fallo se vuelve rojo, tiembla y sus anillos se descolocan.
 * Se usa grande en la raíz y pequeño sobre cada torre. Sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import { G, MOOD_COLOR, approach, glowTexture, rand, type Mood } from './world-core.ts';

type Three = typeof ThreeNs;

/** Parámetros de construcción del orbe. */
export interface OrbOptions {
  THREE: Three;
  own: <T extends { dispose(): void }>(o: T) => T;
  /** Radio de la esfera de cristal. */
  radius: number;
  /** Textura del núcleo (remolino); si falta, el núcleo es un color plano del estado. */
  swirl?: ThreeNs.Texture;
  /** Anillos orbitales (0–3). */
  rings: number;
  /** Chispas en órbita (0 = ninguna). */
  sparks: number;
  /** Desfase para que dos orbes no latan a la vez. */
  seed: number;
}

/** Entradas de cada fotograma. */
export interface OrbFrame {
  t: number;
  dt: number;
  mood: Mood;
  /** Reposo de movimiento (`prefers-reduced-motion`). */
  calm: boolean;
  /** Atenuado porque otra torre tiene el foco. */
  dim: boolean;
  /** Multiplicador de ritmo extra (p. ej. más agentes ocupados). */
  drive: number;
  /** Color de acento que sustituye al del estado en reposo (sesión terminada o interrumpida); 0 = el del estado. */
  accent: number;
}

/** Orbe construido: añade `group` a la escena y llama a `frame` en cada fotograma. */
export interface OrbKit {
  group: ThreeNs.Group;
  frame(f: OrbFrame): void;
}

const RING_TILTS: readonly (readonly [number, number])[] = [[1.15, 0.2], [0.35, 1.0], [1.5, -0.7]];
const RING_RATES = [0.9, -0.62, 0.45] as const;
const RING_COLORS = [G.blue, G.lime, G.blue700] as const;
/** Tinte que se multiplica con el remolino del núcleo según el estado. */
const SWIRL_TINT: Readonly<Record<Mood, number>> = { idle: 0xffffff, busy: 0xffffff, waiting: 0xffd9a0, error: 0xff8a80 };

/**
 * Construye un Thinking Orb.
 *
 * @param o opciones (tamaño, textura, anillos y chispas).
 * @returns grupo y animador por fotograma.
 */
export function createOrb(o: OrbOptions): OrbKit {
  const { THREE, own, radius: r, seed } = o;
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const accent = new THREE.Color(G.blue300);
  const tint = new THREE.Color(0xffffff);
  const target = new THREE.Color();
  const coreMat = own(new THREE.MeshBasicMaterial({ map: o.swirl ?? null, color: o.swirl ? 0xffffff : G.blue300, fog: false }));
  const core = new THREE.Mesh(own(new THREE.SphereGeometry(r * 0.66, 28, 18)), coreMat);
  const shellMat = own(new THREE.MeshPhongMaterial({
    color: 0xffffff, specular: 0xffffff, shininess: 160, transparent: true, opacity: 0.26, depthWrite: false,
  }));
  const shell = new THREE.Mesh(own(new THREE.SphereGeometry(r, 32, 20)), shellMat);
  const glowMat = own(new THREE.SpriteMaterial({
    map: own(glowTexture(THREE, 1.4)), color: G.blue300, transparent: true, opacity: 0.4, depthWrite: false, fog: false,
  }));
  const glow = new THREE.Sprite(glowMat);
  glow.scale.setScalar(r * 5.2);
  body.add(glow, core, shell);

  const ringGeo = own(new THREE.TorusGeometry(1, 0.026, 8, 72));
  const beadGeo = own(new THREE.SphereGeometry(1, 10, 8));
  const rings = Array.from({ length: Math.min(o.rings, 3) }, (_, i) => {
    const pivot = new THREE.Group();
    pivot.rotation.set(RING_TILTS[i][0], 0, RING_TILTS[i][1]);
    const spin = new THREE.Group();
    const ringR = r * (1.55 + i * 0.2);
    const mat = own(new THREE.MeshBasicMaterial({ color: RING_COLORS[i], transparent: true, opacity: 0.8, fog: false }));
    const ring = new THREE.Mesh(ringGeo, mat);
    ring.scale.set(ringR, ringR, ringR * 1.4);
    const beadMat = own(new THREE.MeshBasicMaterial({ color: G.lime, fog: false }));
    const bead = new THREE.Mesh(beadGeo, beadMat);
    bead.scale.setScalar(r * 0.1);
    bead.position.set(ringR, 0, 0);
    spin.add(ring, bead);
    pivot.add(spin);
    body.add(pivot);
    return { pivot, spin, mat, beadMat, rate: RING_RATES[i] };
  });

  const sparkN = o.sparks;
  const sparkPos = new Float32Array(sparkN * 3);
  const sparkGeo = own(new THREE.BufferGeometry());
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = own(new THREE.PointsMaterial({
    map: own(glowTexture(THREE)), color: G.lime, size: r * 0.32, transparent: true, opacity: 0, depthWrite: false, fog: false,
  }));
  const sparks = sparkN > 0 ? new THREE.Points(sparkGeo, sparkMat) : null;
  if (sparks) {
    sparks.frustumCulled = false;
    body.add(sparks);
  }

  let spinAngle = 0;
  let ringAngle = 0;
  let level = 0;
  let chaos = 0;
  let sparkOn = 0;
  let sparkPhase = 0;

  /** Coloca las chispas en espirales alrededor del núcleo. */
  const placeSparks = (phase: number): void => {
    for (let i = 0; i < sparkN; i += 1) {
      const a = phase * (1 + rand(i + 3) * 0.8) + rand(i * 2 + 9) * 6.283;
      const lift = Math.sin(phase * 0.7 + i * 1.9) * r * 0.9;
      const rad = r * (1.15 + rand(i + 21) * 0.5);
      const flat = Math.sqrt(Math.max(0, rad * rad - lift * lift * 0.5));
      sparkPos[i * 3] = Math.cos(a) * flat;
      sparkPos[i * 3 + 1] = lift;
      sparkPos[i * 3 + 2] = Math.sin(a) * flat;
    }
    sparkGeo.attributes.position.needsUpdate = true;
  };
  if (sparks) placeSparks(0);

  return {
    group,
    frame(f) {
      const motion = f.calm ? 0 : 1;
      const busy = f.mood === 'busy';
      const rate = f.mood === 'busy' ? 2.6 * f.drive : f.mood === 'waiting' ? 0.25 : f.mood === 'error' ? 0.08 : 0.5;
      spinAngle += f.dt * rate * 0.7 * motion;
      ringAngle += f.dt * rate * motion;
      chaos = approach(chaos, f.mood === 'error' && !f.calm ? 1 : 0, 6, f.dt);
      sparkOn = approach(sparkOn, busy ? 1 : 0, 4, f.dt);

      let pulse: number;
      if (f.mood === 'busy') pulse = 0.5 + 0.5 * Math.sin(f.t * 7 + seed);
      else if (f.mood === 'waiting') pulse = Math.sin(f.t * 3.2 + seed) > 0 ? 1 : 0.25;
      else if (f.mood === 'error') pulse = rand(Math.floor(f.t * 14) + seed) > 0.4 ? 1 : 0.35;
      else pulse = 0.5 + 0.5 * Math.sin(f.t * 1.5 + seed);
      level = approach(level, pulse, 14, f.dt);

      target.setHex(f.accent !== 0 && f.mood === 'idle' ? f.accent : MOOD_COLOR[f.mood]);
      accent.lerp(target, 1 - Math.exp(-6 * f.dt));
      if (o.swirl) {
        tint.lerp(target.setHex(SWIRL_TINT[f.mood]), 1 - Math.exp(-6 * f.dt));
        coreMat.color.copy(tint);
      } else {
        coreMat.color.copy(accent);
      }
      core.rotation.y = spinAngle;
      core.rotation.x = Math.sin(spinAngle * 0.6) * 0.3;
      const swell = 1 + (f.mood === 'idle' ? 0.04 : 0.07) * level * motion;
      core.scale.setScalar(swell);
      glowMat.color.copy(accent);
      glowMat.opacity = (f.dim ? 0.12 : 0.22 + 0.3 * level) * (f.mood === 'idle' ? 0.8 : 1);
      shellMat.opacity = f.dim ? 0.18 : 0.26;

      const shake = chaos * r * 0.05;
      body.position.set((rand(Math.floor(f.t * 30)) - 0.5) * shake, (rand(Math.floor(f.t * 30) + 7) - 0.5) * shake, 0);
      for (let i = 0; i < rings.length; i += 1) {
        const ring = rings[i];
        ring.spin.rotation.z = ringAngle * ring.rate + i * 1.7;
        ring.pivot.rotation.y = chaos * Math.sin(f.t * 9 + i * 2) * 0.35;
        ring.mat.opacity = f.dim ? 0.3 : f.mood === 'waiting' ? 0.35 + 0.5 * level : 0.8;
        if (f.mood === 'error') ring.mat.color.setHex(G.red);
        else ring.mat.color.setHex(i === 1 && busy ? G.lime : RING_COLORS[i]);
        ring.beadMat.color.copy(accent);
      }
      if (sparks) {
        sparkPhase += f.dt * (1.4 + sparkOn * 1.6) * motion;
        placeSparks(sparkPhase + seed);
        sparkMat.opacity = sparkOn * 0.95 * (f.dim ? 0.3 : 1);
        sparks.visible = sparkOn > 0.02;
      }
    },
  };
}
