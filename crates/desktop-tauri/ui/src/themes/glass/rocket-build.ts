/**
 * Estación del Ship it de la piel Glass (Neo Wiwo): el correo neumático de cristal. La torre de sesión glass lleva su
 * Thinking Orb flotando sobre el techo, así que la estación no se apoya en él: una cubierta translúcida levita por
 * encima, sostenida por un cono de luz que nace del orbe. Sobre ella esperan la cuna donde se carga la cápsula (con su
 * boca de burbujas), el orbe regulador que mide la presión y la consola con la tecla lima «›» de Neo Wiwo, con su
 * sombra dura azul. Aquí viven también las medidas y materiales comunes; el tubo, la cápsula y el buzón tienen su
 * módulo y la animación vive en `rocket.ts`.
 */
import type * as ThreeNs from 'three';
import { G, glowTexture, slabGeometry } from './world-core.ts';

type Three = typeof ThreeNs;
export type Own = <T extends { dispose(): void }>(o: T) => T;

/** Altura del centro de la cubierta sobre el techo de la torre (deja libre el orbe de la sesión y sus anillos). */
export const DECK_Y = 1.02;
/** Cara superior de la cubierta. */
export const DECK_TOP = DECK_Y + 0.045;
/** Semiejes de la cubierta: los restos que caen dentro se quedan sobre ella. */
export const DECK_HALF_X = 0.82;
export const DECK_HALF_Z = 0.54;
/** Cámara de envío: de su techo arranca el tubo. */
export const SENDER_X = -0.5;
export const CHAMBER_R = 0.17;
export const CHAMBER_BASE = DECK_TOP + 0.06;
export const CHAMBER_H = 0.62;
/** Semilargo de la cápsula (de tapa a tapa). */
export const CAPSULE_HALF = 0.22;
/** Centro de la cápsula dentro de la cámara y sobre la cuna. */
export const CHAMBER_Y = CHAMBER_BASE + CHAMBER_H / 2;
export const CRADLE_X = 0.02;
export const CRADLE_Y = DECK_TOP + 0.08 + CAPSULE_HALF;
/** Orbe regulador (manómetro de la estación). */
export const REGULATOR = { x: -0.12, y: DECK_TOP + 0.5, z: -0.3 } as const;

export const CERAMIC = G.paper;
export const SMOKE = 0xdcdcf2;
export const LILAC_VAPOR = 0xe4e2ff;

/** Cubierta de la estación y sus piezas animables. */
export interface Deck {
  group: ThreeNs.Group;
  chase: ThreeNs.Mesh[];
  lightOn: ThreeNs.MeshBasicMaterial;
  lightOff: ThreeNs.MeshBasicMaterial;
  leds: ThreeNs.MeshBasicMaterial[];
  beacons: ThreeNs.MeshBasicMaterial;
  port: ThreeNs.MeshBasicMaterial;
  glow: ThreeNs.MeshBasicMaterial;
  lift: ThreeNs.MeshBasicMaterial;
  tethers: ThreeNs.MeshBasicMaterial;
  inlay: ThreeNs.MeshPhongMaterial;
  cracks: ThreeNs.LineSegments;
  key: ThreeNs.Object3D;
  keyMat: ThreeNs.MeshLambertMaterial;
}

/** Orbe regulador: un Thinking Orb pequeño que late con la presión del envío. */
export interface Regulator {
  group: ThreeNs.Group;
  core: ThreeNs.MeshBasicMaterial;
  rings: ThreeNs.Object3D[];
  glow: ThreeNs.SpriteMaterial | null;
}

/**
 * Textura de brillo del mundo glass si hay DOM (en pruebas sin navegador no hay lienzo y el brillo se omite).
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns textura o `null` sin DOM.
 */
export function maybeGlow(THREE: Three, own: Own): ThreeNs.Texture | null {
  if (typeof document === 'undefined') return null;
  try {
    return own(glowTexture(THREE));
  } catch {
    return null;
  }
}

/** Cristal translúcido con brillo especular, como los monolitos de sesión. */
export function glassMaterial(THREE: Three, own: Own, color: number, opacity: number): ThreeNs.MeshPhongMaterial {
  return own(new THREE.MeshPhongMaterial({ color, specular: 0xffffff, shininess: 120, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
}

/** Material plano translúcido sin escritura de profundidad (luces, haces y estelas). */
export function lightMaterial(THREE: Three, own: Own, color: number, opacity: number): ThreeNs.MeshBasicMaterial {
  return own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
}

/** Coloca una caja unidad escalada (atajo para piezas rectas). */
function boxPart(THREE: Three, box: ThreeNs.BufferGeometry, mat: ThreeNs.Material, size: readonly [number, number, number], at: readonly [number, number, number]): ThreeNs.Mesh {
  const m = new THREE.Mesh(box, mat);
  m.scale.set(...size);
  m.position.set(...at);
  return m;
}

/**
 * Rayos quebrados que parten del punto `(cx, cz)` sobre la cara de la cubierta (solo se ven tras un fallo).
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param cx centro x de las grietas.
 * @param cz centro z.
 * @returns segmentos de las grietas, ocultos.
 */
function buildCracks(THREE: Three, own: Own, cx: number, cz: number): ThreeNs.LineSegments {
  const pts: number[] = [];
  for (let i = 0; i < 11; i += 1) {
    let a = (i / 11) * Math.PI * 2 + 0.3;
    let r = 0.06;
    let x = cx + Math.cos(a) * r;
    let z = cz + Math.sin(a) * r;
    for (let k = 0; k < 4; k += 1) {
      a += ((i * 7 + k * 3) % 5) * 0.09 - 0.18;
      r += 0.09 + ((i + k) % 3) * 0.04;
      const nx = Math.max(-DECK_HALF_X + 0.06, Math.min(DECK_HALF_X - 0.06, cx + Math.cos(a) * r));
      const nz = Math.max(-DECK_HALF_Z + 0.06, Math.min(DECK_HALF_Z - 0.06, cz + Math.sin(a) * r));
      pts.push(x, DECK_TOP + 0.003, z, nx, DECK_TOP + 0.003, nz);
      x = nx;
      z = nz;
    }
  }
  const geo = own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const cracks = new THREE.LineSegments(geo, own(new THREE.LineBasicMaterial({ color: G.ink, transparent: true, opacity: 0.75 })));
  cracks.visible = false;
  return cracks;
}

/**
 * Cono de luz y tirantes lima bajo la cubierta: el orbe de la sesión la sostiene en el aire.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param group grupo de la cubierta.
 * @param glowTex textura de brillo (opcional).
 * @returns materiales del cono y de los tirantes.
 */
function buildLift(THREE: Three, own: Own, group: ThreeNs.Group, glowTex: ThreeNs.Texture | null): { lift: ThreeNs.MeshBasicMaterial; tethers: ThreeNs.MeshBasicMaterial } {
  const lift = lightMaterial(THREE, own, G.blue300, 0.1);
  const cone = new THREE.Mesh(own(new THREE.CylinderGeometry(0.5, 0.12, DECK_Y - 0.12, 32, 1, true)), lift);
  cone.position.y = (DECK_Y + 0.12) / 2 - 0.02;
  cone.renderOrder = -1;
  group.add(cone);
  const tethers = lightMaterial(THREE, own, G.lime, 0.55);
  const tetherGeo = own(new THREE.CylinderGeometry(0.006, 0.006, 1, 5));
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const top = new THREE.Vector3(Math.cos(a) * 0.62, DECK_Y - 0.04, Math.sin(a) * 0.42);
    const bottom = new THREE.Vector3(Math.cos(a) * 0.12, 0.08, Math.sin(a) * 0.12);
    const m = new THREE.Mesh(tetherGeo, tethers);
    m.position.addVectors(top, bottom).multiplyScalar(0.5);
    m.scale.y = top.distanceTo(bottom);
    m.quaternion.setFromUnitVectors(up, top.sub(bottom).normalize());
    group.add(m);
  }
  if (glowTex) {
    const under = new THREE.Mesh(own(new THREE.PlaneGeometry(1.9, 1.3)), own(new THREE.MeshBasicMaterial({ map: glowTex, color: G.blue300, transparent: true, opacity: 0.45, depthWrite: false })));
    under.position.y = DECK_Y - 0.045;
    under.rotation.x = Math.PI / 2;
    group.add(under);
  }
  return { lift, tethers };
}

/**
 * Luces de seguimiento por el borde de la cubierta (perlas planas que se encienden en cadena).
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param group grupo de la cubierta.
 * @returns luces en orden horario y sus materiales encendido/apagado.
 */
function buildChase(THREE: Three, own: Own, group: ThreeNs.Group): Pick<Deck, 'chase' | 'lightOn' | 'lightOff'> {
  const lightOn = own(new THREE.MeshBasicMaterial({ color: G.blue }));
  const lightOff = own(new THREE.MeshBasicMaterial({ color: 0xc9caf5 }));
  const pill = own(new THREE.SphereGeometry(1, 10, 6));
  const chase: ThreeNs.Mesh[] = [];
  const hx = DECK_HALF_X - 0.035;
  const hz = DECK_HALF_Z - 0.035;
  const edge = (x: number, z: number, along: 'x' | 'z') => {
    const m = new THREE.Mesh(pill, lightOff);
    m.position.set(x, DECK_TOP + 0.014, z);
    m.scale.set(along === 'x' ? 0.03 : 0.012, 0.01, along === 'z' ? 0.03 : 0.012);
    group.add(m);
    chase.push(m);
  };
  for (let i = 0; i < 9; i += 1) edge(-0.64 + i * 0.16, -hz, 'x');
  for (let i = 0; i < 6; i += 1) edge(hx, -0.4 + i * 0.16, 'z');
  for (let i = 0; i < 9; i += 1) edge(0.64 - i * 0.16, hz, 'x');
  for (let i = 0; i < 6; i += 1) edge(-hx, 0.4 - i * 0.16, 'z');
  return { chase, lightOn, lightOff };
}

/**
 * Cuna de carga: boca de burbujas (pozo de tinta con anillo lima) y tres garras de cerámica con aro de cristal.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param group grupo de la cubierta.
 * @param box caja unidad compartida.
 * @returns material del anillo de la boca.
 */
function buildCradle(THREE: Three, own: Own, group: ThreeNs.Group, box: ThreeNs.BufferGeometry): ThreeNs.MeshBasicMaterial {
  const pit = new THREE.Mesh(own(new THREE.CircleGeometry(0.15, 28)), own(new THREE.MeshBasicMaterial({ color: G.ink })));
  pit.rotation.x = -Math.PI / 2;
  pit.position.set(CRADLE_X, DECK_TOP + 0.004, 0);
  const port = lightMaterial(THREE, own, G.lime, 0.9);
  const ring = new THREE.Mesh(own(new THREE.RingGeometry(0.17, 0.2, 48)), port);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(CRADLE_X, DECK_TOP + 0.006, 0);
  const hoop = new THREE.Mesh(own(new THREE.TorusGeometry(0.12, 0.014, 8, 32)), glassMaterial(THREE, own, 0xffffff, 0.75));
  hoop.rotation.x = Math.PI / 2;
  hoop.position.set(CRADLE_X, DECK_TOP + 0.12, 0);
  group.add(pit, ring, hoop);
  const ceramic = own(new THREE.MeshLambertMaterial({ color: CERAMIC }));
  const claw = own(new THREE.MeshLambertMaterial({ color: G.blue700 }));
  for (let i = 0; i < 3; i += 1) {
    const a = Math.PI / 6 + (i * Math.PI * 2) / 3;
    const leg = boxPart(THREE, box, ceramic, [0.035, 0.14, 0.035], [CRADLE_X + Math.cos(a) * 0.15, DECK_TOP + 0.06, Math.sin(a) * 0.15]);
    leg.rotation.set(-Math.sin(a) * 0.35, 0, Math.cos(a) * 0.35);
    group.add(leg, boxPart(THREE, box, claw, [0.04, 0.04, 0.04], [CRADLE_X + Math.cos(a) * 0.12, DECK_TOP + 0.13, Math.sin(a) * 0.12]));
  }
  return port;
}

/**
 * Consola de envío: atril de cerámica con la tecla lima de Neo Wiwo (sombra dura azul y el «›» del prompt en tinta).
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param group grupo de la cubierta.
 * @param box caja unidad compartida.
 * @returns tecla (se hunde al enviar) y su material.
 */
function buildConsole(THREE: Three, own: Own, group: ThreeNs.Group, box: ThreeNs.BufferGeometry): { key: ThreeNs.Object3D; keyMat: ThreeNs.MeshLambertMaterial } {
  const desk = new THREE.Group();
  desk.position.set(0.5, DECK_TOP, 0.24);
  desk.rotation.y = -0.35;
  const ceramic = own(new THREE.MeshLambertMaterial({ color: CERAMIC }));
  const top = new THREE.Group();
  top.position.y = 0.16;
  top.rotation.x = 0.5;
  desk.add(boxPart(THREE, box, ceramic, [0.3, 0.14, 0.14], [0, 0.07, -0.02]));
  top.add(new THREE.Mesh(own(slabGeometry(THREE, 0.42, 0.26, 0.05, 0.035, 0.008)), ceramic));
  const blue = own(new THREE.MeshLambertMaterial({ color: G.blue }));
  top.add(boxPart(THREE, box, blue, [0.25, 0.03, 0.13], [0.025, 0.024, 0.02]));
  const keyMat = own(new THREE.MeshLambertMaterial({ color: G.lime, emissive: 0x0d2a00 }));
  const key = new THREE.Group();
  key.position.y = 0.045;
  key.add(new THREE.Mesh(own(slabGeometry(THREE, 0.25, 0.13, 0.04, 0.05, 0.01)), keyMat));
  const ink = own(new THREE.MeshBasicMaterial({ color: G.ink }));
  for (const s of [-1, 1]) {
    const stroke = boxPart(THREE, box, ink, [0.06, 0.012, 0.016], [-0.02, 0.03, s * 0.017]);
    stroke.rotation.y = s * 0.7;
    key.add(stroke);
  }
  key.add(boxPart(THREE, box, ink, [0.06, 0.012, 0.012], [0.055, 0.03, 0.035]));
  top.add(key);
  const leds = [G.lime, G.blue300, G.amber];
  for (const [i, color] of leds.entries()) {
    const led = new THREE.Mesh(own(new THREE.SphereGeometry(0.013, 8, 6)), own(new THREE.MeshBasicMaterial({ color })));
    led.position.set(-0.15 + i * 0.03, 0.025, -0.09);
    top.add(led);
  }
  desk.add(top);
  group.add(desk);
  return { key, keyMat };
}

/**
 * Cubierta de la estación: losa de cerámica con panel de cristal lila, marco azul de firma, pestaña lima de dock,
 * LED, luces de seguimiento, balizas, cuna de carga, consola y el cono de luz que la sostiene sobre el orbe.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param glowTex textura de brillo (opcional).
 * @returns cubierta y piezas animables.
 */
export function buildDeck(THREE: Three, own: Own, glowTex: ThreeNs.Texture | null): Deck {
  const group = new THREE.Group();
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const w = DECK_HALF_X * 2;
  const d = DECK_HALF_Z * 2;
  const slab = new THREE.Mesh(own(slabGeometry(THREE, w, d, 0.22, 0.06, 0.014)), own(new THREE.MeshLambertMaterial({ color: CERAMIC })));
  slab.position.y = DECK_Y - 0.01;
  const inlay = glassMaterial(THREE, own, 0xb9b9ff, 0.55);
  const glassTop = new THREE.Mesh(own(slabGeometry(THREE, w - 0.16, d - 0.16, 0.16, 0.03, 0.008)), inlay);
  glassTop.position.y = DECK_Y + 0.03;
  group.add(slab, glassTop);
  const blue = own(new THREE.MeshLambertMaterial({ color: G.blue }));
  for (const s of [-1, 1]) {
    group.add(boxPart(THREE, box, blue, [w - 0.3, 0.018, 0.022], [0, DECK_TOP + 0.002, s * (DECK_HALF_Z - 0.06)]));
    group.add(boxPart(THREE, box, blue, [0.022, 0.018, d - 0.3], [s * (DECK_HALF_X - 0.06), DECK_TOP + 0.002, 0]));
  }
  group.add(boxPart(THREE, box, own(new THREE.MeshLambertMaterial({ color: G.lime })), [0.26, 0.03, 0.05], [0.3, DECK_Y, DECK_HALF_Z + 0.015]));
  const leds = [G.lime, G.blue300, G.amber, G.blue].map((color, i) => {
    const mat = own(new THREE.MeshBasicMaterial({ color }));
    const m = new THREE.Mesh(own(new THREE.SphereGeometry(0.018, 10, 8)), mat);
    m.position.set(-0.5 + i * 0.07, DECK_Y + 0.005, DECK_HALF_Z + 0.015);
    group.add(m);
    return mat;
  });

  const glow = lightMaterial(THREE, own, G.lime, 0);
  const glowDisc = new THREE.Mesh(own(new THREE.CircleGeometry(0.5, 32)), glow);
  glowDisc.rotation.x = -Math.PI / 2;
  glowDisc.position.set(SENDER_X, DECK_TOP + 0.012, 0);
  group.add(glowDisc);

  const beacons = own(new THREE.MeshBasicMaterial({ color: G.blue300 }));
  const shell = glassMaterial(THREE, own, 0xffffff, 0.35);
  const ceramic = own(new THREE.MeshLambertMaterial({ color: CERAMIC }));
  const bx = DECK_HALF_X - 0.08;
  const bz = DECK_HALF_Z - 0.08;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pearl = new THREE.Mesh(own(new THREE.SphereGeometry(0.026, 12, 8)), beacons);
      pearl.position.set(sx * bx, DECK_TOP + 0.05, sz * bz);
      const halo = new THREE.Mesh(own(new THREE.SphereGeometry(0.04, 14, 10)), shell);
      halo.position.copy(pearl.position);
      group.add(pearl, halo, boxPart(THREE, box, ceramic, [0.05, 0.03, 0.05], [sx * bx, DECK_TOP + 0.015, sz * bz]));
    }
  }

  const port = buildCradle(THREE, own, group, box);
  const cracks = buildCracks(THREE, own, 0.05, -0.05);
  group.add(cracks);
  const { lift, tethers } = buildLift(THREE, own, group, glowTex);
  const { key, keyMat } = buildConsole(THREE, own, group, box);
  return { group, ...buildChase(THREE, own, group), leds, beacons, port, glow, lift, tethers, inlay, cracks, key, keyMat };
}

/**
 * Orbe regulador sobre su pedestal: núcleo luminoso, cáscara de cristal, dos anillos con cuenta lima y halo.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param glowTex textura de brillo (opcional).
 * @returns orbe y piezas animables.
 */
export function buildRegulator(THREE: Three, own: Own, glowTex: ThreeNs.Texture | null): Regulator {
  const group = new THREE.Group();
  group.position.set(REGULATOR.x, 0, REGULATOR.z);
  const ceramic = own(new THREE.MeshLambertMaterial({ color: CERAMIC }));
  const stem = new THREE.Mesh(own(new THREE.CylinderGeometry(0.035, 0.07, REGULATOR.y - DECK_TOP - 0.12, 12)), ceramic);
  stem.position.y = (REGULATOR.y - 0.12 + DECK_TOP) / 2;
  const cup = new THREE.Mesh(own(new THREE.CylinderGeometry(0.08, 0.05, 0.04, 20)), ceramic);
  cup.position.y = REGULATOR.y - 0.12;
  group.add(stem, cup);
  const core = own(new THREE.MeshBasicMaterial({ color: G.blue300 }));
  const orb = new THREE.Mesh(own(new THREE.SphereGeometry(0.07, 22, 16)), core);
  orb.position.y = REGULATOR.y;
  const glassShell = new THREE.Mesh(own(new THREE.SphereGeometry(0.1, 24, 18)), glassMaterial(THREE, own, 0xffffff, 0.3));
  glassShell.position.y = REGULATOR.y;
  group.add(orb, glassShell);
  const ringGeo = own(new THREE.TorusGeometry(0.14, 0.005, 6, 56));
  const beadGeo = own(new THREE.SphereGeometry(0.014, 8, 6));
  const bead = own(new THREE.MeshBasicMaterial({ color: G.lime }));
  const rings = ([[1.15, 0.2, G.blue], [0.35, 1.0, G.lime]] as const).map(([rx, rz, color]) => {
    const pivot = new THREE.Group();
    pivot.position.y = REGULATOR.y;
    pivot.rotation.set(rx, 0, rz);
    const spin = new THREE.Group();
    spin.add(new THREE.Mesh(ringGeo, own(new THREE.MeshBasicMaterial({ color }))));
    const b = new THREE.Mesh(beadGeo, bead);
    b.position.x = 0.14;
    spin.add(b);
    pivot.add(spin);
    group.add(pivot);
    return spin;
  });
  let glow: ThreeNs.SpriteMaterial | null = null;
  if (glowTex) {
    glow = own(new THREE.SpriteMaterial({ map: glowTex, color: G.blue300, transparent: true, opacity: 0.55, depthWrite: false }));
    const sprite = new THREE.Sprite(glow);
    sprite.scale.setScalar(0.5);
    sprite.position.y = REGULATOR.y;
    group.add(sprite);
  }
  return { group, core, rings, glow };
}
