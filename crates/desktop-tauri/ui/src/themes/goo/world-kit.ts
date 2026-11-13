/**
 * Kit compartido del Mundo Goo: texturas y geometrías que se crean una vez por escena (`createGooFx`) y que usan la
 * atmósfera, las torres, la raíz, las cubiertas y los cables, más las fábricas de materiales (mercurio, piedra,
 * luz aditiva). Los recursos del kit se registran en el `own` de la escena.
 */
import type * as ThreeNs from 'three';
import {
  beamTexture, causticTexture, crackTexture, dotTexture, envTexture, flareTexture, floorTexture, flowTexture, glowTexture, stoneTexture,
} from './world-tex.ts';

type Three = typeof ThreeNs;
export type Own = <T extends { dispose(): void }>(o: T) => T;

/** Estado del mundo por fotograma que modula la atmósfera (`busy` normalizado a 0–1, `err` suavizado 0–1). */
export interface Mood {
  dt: number;
  t: number;
  err: number;
  busy: number;
  calm: boolean;
}

/** Color del mercurio vivo y de la arcilla en que se enfría al fallar (mismos tonos que las mascotas). */
export const MERCURY = 0xf2f5fb;
export const CLAY = 0x8a6248;
/** Multiplicador de color de la piedra (el tono ya viene en su textura). */
export const STONE = 0xffffff;

/** Texturas y geometrías compartidas. */
export interface GooKit {
  env: ThreeNs.CanvasTexture;
  stone: ThreeNs.CanvasTexture;
  floor: ThreeNs.CanvasTexture;
  caustic: ThreeNs.CanvasTexture;
  crack: ThreeNs.CanvasTexture;
  glow: ThreeNs.CanvasTexture;
  dot: ThreeNs.CanvasTexture;
  flare: ThreeNs.CanvasTexture;
  beam: ThreeNs.CanvasTexture;
  flow: ThreeNs.CanvasTexture;
  /** Esfera unitaria de alta resolución (cabezas, orbes). */
  sphere: ThreeNs.SphereGeometry;
  /** Esfera unitaria ligera (gotas pequeñas). */
  bead: ThreeNs.SphereGeometry;
  /** Pedestal de piedra de una torre (radio 0,68, alto 0,14). */
  plinth: ThreeNs.LatheGeometry;
  /** Cuello de mercurio de longitud 1 que une la fuente con la gota de la raíz. */
  neck: ThreeNs.LatheGeometry;
  /** Aro unitario de sección fina, tumbado en el plano XY (se gira al usarlo). */
  ring: ThreeNs.TorusGeometry;
  /** Disco unitario tumbado (XZ) para resplandores. */
  disc: ThreeNs.CircleGeometry;
  /** Anillo plano unitario tumbado (XZ) para ondas. */
  wave: ThreeNs.RingGeometry;
  box: ThreeNs.BoxGeometry;
}

let current: GooKit | null = null;

/**
 * Perfil del pedestal de una torre (radio, altura), de abajo arriba.
 *
 * @param THREE módulo three.
 * @returns geometría de revolución.
 */
function plinthGeometry(THREE: Three): ThreeNs.LatheGeometry {
  const pts = [[0, 0], [0.68, 0], [0.68, 0.035], [0.64, 0.075], [0.64, 0.095], [0.58, 0.125], [0.5, 0.14], [0, 0.14]];
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 40);
}

/** Cuello en reloj de arena de longitud 1: ensancha en ambos extremos como un menisco. */
function neckGeometry(THREE: Three): ThreeNs.LatheGeometry {
  const pts: ThreeNs.Vector2[] = [];
  for (let i = 0; i <= 24; i += 1) {
    const y = i / 24;
    pts.push(new THREE.Vector2(0.065 + 0.15 * Math.exp(-y / 0.12) + 0.14 * Math.exp(-(1 - y) / 0.1), y));
  }
  return new THREE.LatheGeometry(pts, 28);
}

/**
 * Devuelve el kit de la escena; lo crea si no existe o si `fresh` (al crear la atmósfera de una escena nueva).
 *
 * @param THREE módulo three.
 * @param own registro de recursos que los libera con la escena.
 * @param horizon color del horizonte del entorno (el de la niebla).
 * @param fresh fuerza un kit nuevo.
 * @returns el kit compartido.
 */
export function ensureKit(THREE: Three, own: Own, horizon = 0x0b0b10, fresh = false): GooKit {
  if (current && !fresh) return current;
  const flat = <T extends ThreeNs.BufferGeometry>(g: T): T => {
    g.rotateX(-Math.PI / 2);
    return g;
  };
  current = {
    env: own(envTexture(THREE, horizon)),
    stone: own(stoneTexture(THREE)),
    floor: own(floorTexture(THREE, 0x121218)),
    caustic: own(causticTexture(THREE)),
    crack: own(crackTexture(THREE)),
    glow: own(glowTexture(THREE)),
    dot: own(dotTexture(THREE)),
    flare: own(flareTexture(THREE)),
    beam: own(beamTexture(THREE)),
    flow: own(flowTexture(THREE)),
    sphere: own(new THREE.SphereGeometry(1, 32, 20)),
    bead: own(new THREE.SphereGeometry(1, 14, 10)),
    plinth: own(plinthGeometry(THREE)),
    neck: own(neckGeometry(THREE)),
    ring: own(new THREE.TorusGeometry(1, 0.03, 8, 56)),
    disc: own(flat(new THREE.CircleGeometry(1, 48))),
    wave: own(flat(new THREE.RingGeometry(0.9, 1, 56))),
    box: own(new THREE.BoxGeometry(1, 1, 1)),
  };
  return current;
}

/** Mercurio: metal espejo con el entorno de estudio. */
export function mercuryMaterial(THREE: Three, kit: GooKit, own: Own): ThreeNs.MeshStandardMaterial {
  return own(new THREE.MeshStandardMaterial({ color: MERCURY, metalness: 1, roughness: 0.07, envMap: kit.env, envMapIntensity: 1.9 }));
}

/** Piedra pulida con veta y un reflejo suave del entorno. */
export function stoneMaterial(THREE: Three, kit: GooKit, own: Own, color = STONE): ThreeNs.MeshStandardMaterial {
  return own(new THREE.MeshStandardMaterial({ color, map: kit.stone, roughness: 0.3, metalness: 0.12, envMap: kit.env, envMapIntensity: 0.7 }));
}

/** Material de luz: mezcla aditiva, sin escritura de profundidad. */
export function lightMaterial(THREE: Three, own: Own, color: number, opacity: number, map: ThreeNs.Texture | null = null): ThreeNs.MeshBasicMaterial {
  return own(new THREE.MeshBasicMaterial({
    color, map, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
}

/** `prefers-reduced-motion`: las pieles sin `ctx` (torres) consultan aquí. */
export function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
