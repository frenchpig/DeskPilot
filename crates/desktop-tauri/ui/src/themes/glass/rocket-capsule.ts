/**
 * Cápsula del correo neumático glass: un monolito de sesión en miniatura (cristal lila entre tapas de cerámica, banda
 * azul de firma y etiqueta lima) que lleva dentro el hilo de la conversación, burbujas que la llenan al cargarse, y un
 * núcleo de luz que sube como nivel de carga. La tapa superior es una pieza aparte que se enrosca al verificar y salta
 * al entregar. También el anillo de escaneo del orbe que barre la cápsula. Solo construye; la animación vive en
 * `rocket.ts`.
 */
import type * as ThreeNs from 'three';
import { CAPSULE_HALF, CERAMIC, glassMaterial, lightMaterial, type Own } from './rocket-build.ts';
import { G } from './world-core.ts';

type Three = typeof ThreeNs;

/** Radio del cuerpo de cristal. */
export const CAPSULE_R = 0.085;
/** Burbujas del hilo dentro de la cápsula. */
export const CAPSULE_BUBBLES = 9;
/** Tapa cerrada (en el espacio de la cápsula). */
const LID_Y = CAPSULE_HALF - 0.045;
const BODY_H = CAPSULE_HALF * 2 - 0.12;

/** Cápsula y sus piezas animables. */
export interface Capsule {
  group: ThreeNs.Group;
  lid: ThreeNs.Group;
  lidHome: ThreeNs.Vector3;
  bubbles: ThreeNs.Mesh[];
  bubbleMat: ThreeNs.MeshBasicMaterial;
  fill: ThreeNs.Mesh;
  fillMat: ThreeNs.MeshBasicMaterial;
  label: ThreeNs.MeshBasicMaterial;
  glassMat: ThreeNs.MeshPhongMaterial;
  /** Halo que la delata dentro del tubo (sin DOM no hay textura y no existe). */
  halo: ThreeNs.SpriteMaterial | null;
}

/**
 * Tapa superior: cúpula de cerámica con junta lima, rosca azul y un botón de cristal.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param ceramic material de cerámica.
 * @param blue material azul de firma.
 * @returns grupo de la tapa con su origen en la junta.
 */
function buildLid(THREE: Three, own: Own, ceramic: ThreeNs.Material, blue: ThreeNs.Material): ThreeNs.Group {
  const lid = new THREE.Group();
  const collar = new THREE.Mesh(own(new THREE.CylinderGeometry(CAPSULE_R + 0.008, CAPSULE_R + 0.008, 0.05, 24)), ceramic);
  collar.position.y = 0.025;
  const dome = new THREE.Mesh(own(new THREE.SphereGeometry(CAPSULE_R + 0.008, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2)), ceramic);
  dome.position.y = 0.05;
  dome.scale.y = 0.55;
  const seal = new THREE.Mesh(own(new THREE.TorusGeometry(CAPSULE_R + 0.008, 0.008, 6, 28)), own(new THREE.MeshBasicMaterial({ color: G.lime })));
  seal.rotation.x = Math.PI / 2;
  const thread = new THREE.Mesh(own(new THREE.TorusGeometry(CAPSULE_R + 0.01, 0.005, 5, 28)), blue);
  thread.rotation.x = Math.PI / 2;
  thread.position.y = 0.03;
  const knob = new THREE.Mesh(own(new THREE.SphereGeometry(0.022, 12, 8)), glassMaterial(THREE, own, 0xffffff, 0.7));
  knob.position.y = 0.1;
  lid.add(collar, dome, seal, thread, knob);
  return lid;
}

/**
 * Construye la cápsula con el eje en Y y el origen en su centro.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param glowTex textura de brillo para el halo (opcional).
 * @returns cápsula y piezas animables.
 */
export function buildCapsule(THREE: Three, own: Own, glowTex: ThreeNs.Texture | null): Capsule {
  const group = new THREE.Group();
  group.name = 'capsule';
  const ceramic = own(new THREE.MeshLambertMaterial({ color: CERAMIC }));
  const blue = own(new THREE.MeshLambertMaterial({ color: G.blue }));
  const glassMat = glassMaterial(THREE, own, 0xc9c9ff, 0.4);
  const body = new THREE.Mesh(own(new THREE.CylinderGeometry(CAPSULE_R, CAPSULE_R, BODY_H, 28, 1, true)), glassMat);
  const base = new THREE.Mesh(own(new THREE.CylinderGeometry(CAPSULE_R + 0.008, CAPSULE_R + 0.008, 0.05, 24)), ceramic);
  base.position.y = -CAPSULE_HALF + 0.07;
  const foot = new THREE.Mesh(own(new THREE.SphereGeometry(CAPSULE_R + 0.008, 24, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)), ceramic);
  foot.position.y = -CAPSULE_HALF + 0.045;
  foot.scale.y = 0.55;
  const band = new THREE.Mesh(own(new THREE.TorusGeometry(CAPSULE_R + 0.004, 0.011, 6, 32)), blue);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.01;
  const label = own(new THREE.MeshBasicMaterial({ color: G.lime }));
  const tag = new THREE.Mesh(own(new THREE.BoxGeometry(0.012, BODY_H * 0.55, 0.05)), label);
  tag.position.set(CAPSULE_R + 0.004, -0.02, 0);
  const tagBack = tag.clone();
  tagBack.position.x = -CAPSULE_R - 0.004;
  group.add(body, base, foot, band, tag, tagBack);

  // Núcleo de luz: crece desde el fondo como nivel de carga.
  const fillMat = lightMaterial(THREE, own, G.lime, 0.45);
  const fillGeo = own(new THREE.CylinderGeometry(CAPSULE_R * 0.55, CAPSULE_R * 0.55, 1, 16));
  fillGeo.translate(0, 0.5, 0);
  const fill = new THREE.Mesh(fillGeo, fillMat);
  fill.position.y = -BODY_H / 2;
  fill.scale.y = BODY_H * 0.95;
  group.add(fill);

  const bubbleMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const bubbleGeo = own(new THREE.SphereGeometry(1, 10, 8));
  const bubbles = Array.from({ length: CAPSULE_BUBBLES }, (_, i) => {
    const m = new THREE.Mesh(bubbleGeo, bubbleMat);
    m.scale.setScalar(0.014 + (i % 3) * 0.006);
    group.add(m);
    return m;
  });

  const lid = buildLid(THREE, own, ceramic, blue);
  const lidHome = new THREE.Vector3(0, LID_Y, 0);
  lid.position.copy(lidHome);
  group.add(lid);
  let halo: ThreeNs.SpriteMaterial | null = null;
  if (glowTex) {
    halo = own(new THREE.SpriteMaterial({ map: glowTex, color: G.lime, transparent: true, opacity: 0, depthWrite: false }));
    const sprite = new THREE.Sprite(halo);
    sprite.scale.setScalar(0.62);
    group.add(sprite);
  }
  return { group, lid, lidHome, bubbles, bubbleMat, fill, fillMat, label, glassMat, halo };
}

/**
 * Coloca las burbujas del hilo subiendo en espiral dentro de la cápsula.
 *
 * @param c cápsula.
 * @param flow avance cíclico del hilo (0–1).
 * @param shown cuántas burbujas se ven (carga parcial).
 * @param t tiempo de escena (giro de la espiral).
 */
export function placeCapsuleBubbles(c: Capsule, flow: number, shown: number, t: number): void {
  for (const [i, b] of c.bubbles.entries()) {
    b.visible = i < shown;
    const k = (i / CAPSULE_BUBBLES + flow) % 1;
    const a = i * 2.4 + t * 0.8;
    const r = 0.022 + (i % 3) * 0.014;
    b.position.set(Math.cos(a) * r, -BODY_H / 2 + 0.02 + k * (BODY_H - 0.04), Math.sin(a) * r);
  }
}

/**
 * Nivel de carga de la cápsula: alto del núcleo de luz y burbujas del hilo visibles.
 *
 * @param c cápsula.
 * @param k carga (0–1).
 * @returns cuántas burbujas del hilo deben verse.
 */
export function setCharge(c: Capsule, k: number): number {
  const q = Math.max(0, Math.min(1, k));
  c.fill.scale.y = Math.max(0.001, q * BODY_H * 0.95);
  return Math.round(q * CAPSULE_BUBBLES);
}

/** Burbujas que suben en espiral desde la boca de la cuna hasta la cápsula abierta. */
export interface Feed {
  /**
   * @param t tiempo de escena.
   * @param on si fluyen.
   */
  step(t: number, on: boolean): void;
}

/**
 * Hilo de burbujas que carga la cápsula: nacen en la boca de la cuna, giran alrededor de la cápsula y entran por
 * arriba, donde se apagan.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param parent grupo de la estación.
 * @param from centro de la boca (cara de la cubierta).
 * @param to boca de la cápsula abierta.
 * @returns hilo animable.
 */
export function createFeed(THREE: Three, own: Own, parent: ThreeNs.Object3D, from: ThreeNs.Vector3, to: ThreeNs.Vector3): Feed {
  const COUNT = 14;
  const mats = [0xffffff, G.lilac, G.lime].map((color) => own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false })));
  const geo = own(new THREE.SphereGeometry(1, 10, 8));
  const pool = Array.from({ length: COUNT }, (_, i) => {
    const m = new THREE.Mesh(geo, mats[i % 3 === 2 ? 2 : i % 2]);
    m.visible = false;
    parent.add(m);
    return m;
  });
  return {
    step(t, on) {
      for (const [i, m] of pool.entries()) {
        m.visible = on;
        if (!on) continue;
        const k = (i / COUNT + t * 0.32) % 1;
        const a = i * 1.7 + t * 2.6;
        const r = 0.2 * (1 - k) ** 0.7 + 0.015;
        m.position.set(from.x + Math.cos(a) * r, from.y + (to.y - from.y) * k, from.z + Math.sin(a) * r);
        m.scale.setScalar((0.016 + (i % 3) * 0.008) * Math.min(1, (1 - k) * 6, k * 10));
      }
    },
  };
}

/**
 * Anillo de escaneo con cuenta lima, como los del Thinking Orb pero abrazando la cápsula.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param color color del anillo.
 * @returns pivote (inclinación) con el anillo que gira dentro.
 */
export function scanRing(THREE: Three, own: Own, color: number): ThreeNs.Group {
  const pivot = new THREE.Group();
  const spin = new THREE.Group();
  spin.add(new THREE.Mesh(own(new THREE.TorusGeometry(0.17, 0.007, 6, 56)), own(new THREE.MeshBasicMaterial({ color }))));
  const bead = new THREE.Mesh(own(new THREE.SphereGeometry(0.02, 10, 8)), own(new THREE.MeshBasicMaterial({ color: G.lime })));
  bead.position.x = 0.17;
  spin.add(bead);
  pivot.add(spin);
  pivot.visible = false;
  return pivot;
}
