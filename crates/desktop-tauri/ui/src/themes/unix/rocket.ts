/**
 * Cohete low-poly del Ship it: sale del techo de la torre activa, tiembla al preparar,
 * despega en éxito o estalla en fallo (misma lógica de fases que el panel 2D).
 * Escala pensada para leerse con la torre cerrada (sin desarme de inspección).
 */
import type * as ThreeNs from 'three';
import type { ShipPhase } from '../../features/chat/ship.ts';
import { createAeroRocketFx } from '../aero/rocket.ts';
import { createBitacoraRocketFx } from '../bitacora/rocket.ts';
import { createConsejoRocketFx } from '../consejo/rocket.ts';
import { createCrtRocketFx } from '../crt/rocket.ts';
import { createExpedienteRocketFx } from '../expediente/rocket.ts';
import { createGlassRocketFx } from '../glass/rocket.ts';
import { createGolpeRocketFx } from '../golpe/rocket.ts';
import { createGooRocketFx } from '../goo/rocket.ts';
import { createGuruRocketFx } from '../guru/rocket.ts';
import { createLlamaRocketFx } from '../llama/rocket.ts';
import { createManivelaRocketFx } from '../manivela/rocket.ts';
import { createPestanaRocketFx } from '../pestana/rocket.ts';
import { createTuiRocketFx } from '../tui/rocket.ts';
import { createTurboRocketFx } from '../turbo/rocket.ts';
import { createVerbosRocketFx } from '../verbos/rocket.ts';
import { createUnixRocketFx } from './rocket-unix.ts';
import type { WorldForm } from './world-palette.ts';

type Three = typeof ThreeNs;
type RocketFactory = (THREE: Three, parent: ThreeNs.Object3D) => RocketFx;

/** Cohete propio de cada idioma de formas; las que faltan usan el genérico. */
const ROCKETS: Partial<Record<WorldForm, RocketFactory>> = {
  fsn: createUnixRocketFx,
  crt: createCrtRocketFx,
  tui: createTuiRocketFx,
  glass: createGlassRocketFx,
  aero: createAeroRocketFx,
  expediente: createExpedienteRocketFx,
  bitacora: createBitacoraRocketFx,
  manivela: createManivelaRocketFx,
  golpe: createGolpeRocketFx,
  llama: createLlamaRocketFx,
  pestana: createPestanaRocketFx,
  guru: createGuruRocketFx,
  verbos: createVerbosRocketFx,
  turbo: createTurboRocketFx,
  consejo: createConsejoRocketFx,
  goo: createGooRocketFx,
};

/** Fase visual: `idle` = oculto; el resto copia `ShipPhase`. */
export type RocketPhase = ShipPhase | 'idle';

export interface RocketFx {
  /** Altura sobre el techo de la torre que libra todo el conjunto (para la marca «?»); por defecto la de la escena. */
  readonly clearance?: number;
  /** Coloca el cohete en la torre o lo apaga (`null`). */
  set(opts: { phase: RocketPhase; x: number; y: number; z: number } | null): void;
  /** Avanza animación `dt` segundos. */
  frame(dt: number, t: number): void;
  /** Libera geometrías y materiales. Idempotente. */
  dispose(): void;
}

const BODY = 0xe8f0ff;
const ACCENT = 0x65d6ff;
const FLAME = 0xffb020;
const BURST = 0xff5a6e;
const PAD = 0x2a4a8a;
/** Escala global respecto a la primera versión (torre cerrada = menos altura visual). */
const SCALE = 1.65;

/**
 * Monta el cohete de la piel: las que tienen uno propio lo usan; el resto, el genérico.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 * @param form idioma de formas del mundo de la piel.
 * @returns control del cohete.
 */
export function createRocketFx(THREE: Three, parent: ThreeNs.Object3D, form?: WorldForm): RocketFx {
  return (form && ROCKETS[form] ? ROCKETS[form] : createGenericRocketFx)(THREE, parent);
}

/**
 * Monta el cohete genérico en el grafo de la escena.
 *
 * @param THREE módulo three.
 * @param parent grupo dinámico del paisaje.
 */
function createGenericRocketFx(THREE: Three, parent: ThreeNs.Object3D): RocketFx {
  const bag: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(o: T): T => {
    bag.push(o);
    return o;
  };

  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);

  const bodyMat = own(new THREE.MeshLambertMaterial({ color: BODY }));
  const accentMat = own(new THREE.MeshLambertMaterial({ color: ACCENT }));
  const flameMat = own(new THREE.MeshBasicMaterial({ color: FLAME }));
  const burstMat = own(new THREE.MeshBasicMaterial({ color: BURST }));
  const padMat = own(new THREE.MeshLambertMaterial({ color: PAD }));

  const pad = new THREE.Mesh(own(new THREE.CylinderGeometry(0.28, 0.32, 0.06, 8)), padMat);
  pad.position.y = 0.03;

  const body = new THREE.Mesh(own(new THREE.CylinderGeometry(0.14, 0.19, 0.62, 6)), bodyMat);
  body.position.y = 0.42;
  const nose = new THREE.Mesh(own(new THREE.ConeGeometry(0.16, 0.32, 6)), accentMat);
  nose.position.y = 0.9;
  const finGeo = own(new THREE.BoxGeometry(0.07, 0.22, 0.26));
  const finL = new THREE.Mesh(finGeo, accentMat);
  finL.position.set(-0.2, 0.16, 0);
  const finR = new THREE.Mesh(finGeo, accentMat);
  finR.position.set(0.2, 0.16, 0);
  const flame = new THREE.Mesh(own(new THREE.ConeGeometry(0.14, 0.42, 5)), flameMat);
  flame.rotation.x = Math.PI;
  flame.position.y = -0.06;
  flame.visible = false;
  const trail = new THREE.Mesh(own(new THREE.ConeGeometry(0.08, 0.55, 5)), flameMat);
  trail.rotation.x = Math.PI;
  trail.position.y = -0.28;
  trail.visible = false;

  const craft = new THREE.Group();
  craft.add(body, nose, finL, finR, flame, trail);
  craft.scale.setScalar(SCALE);
  root.add(pad, craft);

  const sparks: ThreeNs.Mesh[] = [];
  const sparkGeo = own(new THREE.BoxGeometry(0.1, 0.1, 0.1));
  for (let i = 0; i < 12; i += 1) {
    const spark = new THREE.Mesh(sparkGeo, burstMat);
    spark.visible = false;
    root.add(spark);
    sparks.push(spark);
  }

  let phase: RocketPhase = 'idle';
  let padPos = { x: 0, y: 0, z: 0 };
  let age = 0;
  let lift = 0;
  let burstAge = -1;
  const sparkVel = sparks.map(() => ({ x: 0, y: 0, z: 0 }));

  function hideSparks(): void {
    for (const spark of sparks) spark.visible = false;
    burstAge = -1;
  }

  function armBurst(): void {
    burstAge = 0;
    for (let i = 0; i < sparks.length; i += 1) {
      const a = (i / sparks.length) * Math.PI * 2;
      sparkVel[i] = { x: Math.cos(a) * (1.4 + (i % 3) * 0.4), y: 1.6 + (i % 4) * 0.45, z: Math.sin(a) * (1.4 + (i % 3) * 0.4) };
      sparks[i].position.set(0, 0.5 * SCALE, 0);
      sparks[i].visible = true;
      sparks[i].scale.setScalar(1.2);
    }
  }

  return {
    set(opts) {
      if (!opts || opts.phase === 'idle') {
        phase = 'idle';
        root.visible = false;
        hideSparks();
        lift = 0;
        age = 0;
        return;
      }
      const phaseChanged = opts.phase !== phase;
      phase = opts.phase;
      padPos = { x: opts.x, y: opts.y, z: opts.z };
      root.visible = true;
      root.position.set(padPos.x, padPos.y, padPos.z);
      if (phaseChanged) {
        age = 0;
        if (phase === 'success') lift = 0;
        if (phase === 'failure') {
          craft.visible = true;
          armBurst();
        } else {
          hideSparks();
          craft.visible = true;
          craft.rotation.set(0, 0, 0);
          if (phase !== 'success') lift = 0;
        }
      }
    },
    frame(dt, t) {
      if (phase === 'idle' || !root.visible) return;
      age += dt;
      // Misma cadencia que el SVG: tiembla/quema en checking|deploying; preparing solo espera en la torre.
      const rumble = phase === 'checking' || phase === 'deploying';
      const hot = rumble || phase === 'success';
      flame.visible = hot;
      trail.visible = hot && (phase === 'deploying' || phase === 'success');
      if (hot) {
        const pulse = phase === 'deploying' || phase === 'success' ? 0.9 + 0.4 * Math.sin(t * 28) : 0.75 + 0.28 * Math.sin(t * 14);
        flame.scale.set(1, pulse, 1);
        if (trail.visible) trail.scale.set(0.85, 0.9 + 0.5 * Math.sin(t * 22), 0.85);
      }

      if (rumble) {
        const amp = phase === 'deploying' ? 0.04 : 0.022;
        craft.position.set(Math.sin(t * 40) * amp, lift, Math.cos(t * 33) * amp * 0.6);
        craft.rotation.z = Math.sin(t * 22) * amp * 2;
      } else if (phase === 'preparing') {
        craft.position.set(0, 0, 0);
        craft.rotation.set(0, 0, 0);
      } else if (phase === 'success') {
        lift = Math.min(18, lift + dt * (2.2 + lift * 1.4));
        craft.position.set(0, lift, 0);
        craft.rotation.z = Math.sin(age * 3) * 0.04;
        if (lift > 14) root.visible = false;
      } else if (phase === 'failure') {
        if (burstAge >= 0) {
          burstAge += dt;
          craft.visible = burstAge < 0.25;
          craft.position.set(0.15 * burstAge, -0.05 * burstAge, 0);
          craft.rotation.z = burstAge * 1.8;
          for (let i = 0; i < sparks.length; i += 1) {
            const spark = sparks[i];
            const v = sparkVel[i];
            spark.position.x += v.x * dt;
            spark.position.y += v.y * dt;
            spark.position.z += v.z * dt;
            v.y -= 4.5 * dt;
            const fade = Math.max(0, 1 - burstAge / 0.9);
            spark.scale.setScalar(fade * 1.2);
            spark.visible = fade > 0.05;
          }
          if (burstAge > 1.1) root.visible = false;
        }
      } else {
        // unconfirmed: cohete en la torre, motores apagados
        flame.visible = false;
        trail.visible = false;
        craft.position.set(0, 0, 0);
        craft.rotation.set(0, 0, 0);
      }
    },
    dispose() {
      parent.remove(root);
      for (const o of bag) o.dispose();
      bag.length = 0;
    },
  };
}
