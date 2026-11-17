/**
 * Jardín de cristal del Ship it Aero: plataforma blanca con estanque en anillo, colina «Bliss» en el centro, luces orbe
 * que giran como el anillo de espera de Vista, farolillos de cristal, aerogenerador que marca el viento, campana de
 * pétalos de cristal que se abre como un tulipán y koi que nadan en el anillo de agua.
 */
import type * as ThreeNs from 'three';
import {
  AMBER,
  AQUA,
  AQUA_LIGHT,
  BLISS,
  BUD_H,
  CHROME,
  DECK_Y,
  GLASS,
  KOI,
  LEAF,
  LEAF_DARK,
  LED_OFF,
  LIME,
  PAD_R,
  PEARL,
  POND_R,
  POND_Y,
  TURBINE_AT,
  TURBINE_H,
  TURBINE_R,
  WATER,
  WHITE,
  glossy,
  put,
  type Own,
  type Three,
} from './rocket-kit.ts';

export interface Pad {
  group: ThreeNs.Group;
  /** Luces orbe del borde, en orden de giro. */
  chase: ThreeNs.Mesh[];
  lightOn: ThreeNs.MeshPhongMaterial;
  lightOff: ThreeNs.MeshPhongMaterial;
  /** Farolillos de cristal (cambian de color con el estado). */
  lamps: ThreeNs.MeshPhongMaterial;
}

export interface Turbine {
  group: ThreeNs.Group;
  rotor: ThreeNs.Object3D;
  /** Orbe de estado en la góndola. */
  orb: ThreeNs.MeshPhongMaterial;
}

export interface Bud {
  group: ThreeNs.Group;
  /** Bisagras de los pétalos (giran hacia fuera) y su eje de giro. */
  hinges: { pivot: ThreeNs.Object3D; axis: ThreeNs.Vector3 }[];
}

export interface Koi {
  fish: ThreeNs.Group;
  tail: ThreeNs.Object3D;
}

/**
 * Hoja verde en punta para la hierba del borde.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns geometría de hoja de 1 de largo apuntando a +y.
 */
export function bladeGeometry(THREE: Three, own: Own): ThreeNs.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(0.42, 0.4, 0, 1);
  shape.quadraticCurveTo(-0.42, 0.4, 0, 0);
  const geo = own(new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false }));
  geo.translate(0, 0, -0.02);
  return geo;
}

/**
 * Estanque en anillo con nenúfares, flores rosas y hierba en matas por el borde de la cubierta.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param group grupo de la plataforma.
 * @param blade geometría de hoja.
 */
function buildPond(THREE: Three, own: Own, group: ThreeNs.Group, blade: ThreeNs.BufferGeometry): void {
  const mat = glossy(THREE, own);
  put(group, new THREE.Mesh(own(new THREE.RingGeometry(PAD_R * 0.72, PAD_R - 0.03, 48)), mat(WATER, 0.82, 200)), 0, POND_Y, 0).rotation.x = -Math.PI / 2;
  const lilyMat = mat(LIME, 1, 80);
  const lilyGeo = own(new THREE.CircleGeometry(0.045, 14, 0.4, Math.PI * 2 - 0.4));
  for (let i = 0; i < 7; i += 1) {
    const a = 0.3 + i * 0.9;
    put(group, new THREE.Mesh(lilyGeo, lilyMat), Math.cos(a) * POND_R, POND_Y + 0.004, Math.sin(a) * POND_R).rotation.set(-Math.PI / 2, 0, a * 3);
  }
  const bloom = mat(0xffb6d5, 1, 120);
  const bloomGeo = own(new THREE.SphereGeometry(0.017, 8, 6));
  for (const a of [0.3, 2.1, 4.8]) put(group, new THREE.Mesh(bloomGeo, bloom), Math.cos(a) * POND_R, POND_Y + 0.02, Math.sin(a) * POND_R);
  const grass = mat(LEAF, 1, 90);
  const grassDark = mat(LEAF_DARK, 1, 90);
  for (let i = 0; i < 12; i += 1) {
    const a = i * 0.52 + 0.2;
    for (let j = 0; j < 3; j += 1) {
      const b = put(group, new THREE.Mesh(blade, j === 1 ? grassDark : grass), Math.cos(a) * PAD_R * 0.69, DECK_Y, Math.sin(a) * PAD_R * 0.69);
      b.scale.set(0.035, 0.06 + j * 0.025, 0.6);
      b.rotation.set(0, -a, (j - 1) * 0.45);
    }
  }
}

/**
 * Colina «Bliss» del centro: loma verde brillante con su reflejo, de donde brota el diente de león.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param group grupo de la plataforma.
 * @param blade geometría de hoja.
 */
function buildHill(THREE: Three, own: Own, group: ThreeNs.Group, blade: ThreeNs.BufferGeometry): void {
  const mat = glossy(THREE, own);
  const dome = own(new THREE.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2));
  put(group, new THREE.Mesh(dome, mat(BLISS, 1, 120)), 0, DECK_Y, 0).scale.set(0.34, 0.085, 0.34);
  put(group, new THREE.Mesh(dome, mat(WHITE, 0.35, 240)), -0.06, DECK_Y + 0.02, 0.05).scale.set(0.16, 0.06, 0.12);
  const grass = mat(LEAF, 1, 90);
  for (let i = 0; i < 14; i += 1) {
    const a = i * 0.45;
    const r = 0.22 + (i % 3) * 0.03;
    const b = put(group, new THREE.Mesh(blade, grass), Math.cos(a) * r, DECK_Y + 0.03, Math.sin(a) * r);
    b.scale.set(0.03, 0.06 + (i % 2) * 0.03, 0.6);
    b.rotation.set(0, -a, 0.3);
  }
}

/**
 * Plataforma de cristal blanco: disco con canto cromado, estanque, colina, veinte luces orbe en el borde que giran
 * como el anillo de espera de Vista y cuatro farolillos de cristal sobre postes de cromo.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param blade geometría de hoja compartida.
 * @returns grupo y piezas animables de la plataforma.
 */
export function buildPad(THREE: Three, own: Own, blade: ThreeNs.BufferGeometry): Pad {
  const group = new THREE.Group();
  const mat = glossy(THREE, own);
  const cyl = own(new THREE.CylinderGeometry(1, 1, 1, 48));
  put(group, new THREE.Mesh(cyl, mat(CHROME, 1, 200)), 0, 0.015, 0).scale.set(PAD_R + 0.02, 0.03, PAD_R + 0.02);
  put(group, new THREE.Mesh(cyl, mat(PEARL, 1, 160)), 0, 0.055, 0).scale.set(PAD_R, 0.05, PAD_R);
  put(group, new THREE.Mesh(own(new THREE.TorusGeometry(PAD_R, 0.02, 8, 56)), mat(WHITE, 1, 220)), 0, 0.08, 0).rotation.x = Math.PI / 2;
  put(group, new THREE.Mesh(cyl, mat(WHITE, 1, 180)), 0, 0.08, 0).scale.set(PAD_R * 0.7, 0.04, PAD_R * 0.7);
  buildPond(THREE, own, group, blade);
  buildHill(THREE, own, group, blade);

  const lightOn = mat(AQUA_LIGHT, 1, 220);
  lightOn.emissive.set(AQUA);
  const lightOff = mat(LED_OFF, 1, 220);
  const orbGeo = own(new THREE.SphereGeometry(0.024, 10, 8));
  const chase: ThreeNs.Mesh[] = [];
  for (let i = 0; i < 20; i += 1) {
    const a = -(i / 20) * Math.PI * 2;
    chase.push(put(group, new THREE.Mesh(orbGeo, lightOff), Math.cos(a) * (PAD_R - 0.005), 0.1, Math.sin(a) * (PAD_R - 0.005)));
  }
  const chrome = mat(CHROME, 1, 220);
  const lamps = mat(AQUA_LIGHT, 0.85, 240);
  lamps.emissive.set(0x1a6a90);
  const postGeo = own(new THREE.CylinderGeometry(0.009, 0.013, 0.16, 8));
  const lampGeo = own(new THREE.SphereGeometry(0.036, 16, 12));
  const capGeo = own(new THREE.SphereGeometry(0.04, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.4));
  for (const a of [0.75, 2.4, 3.95, 5.5]) {
    const x = Math.cos(a) * (PAD_R - 0.06);
    const z = Math.sin(a) * (PAD_R - 0.06);
    put(group, new THREE.Mesh(postGeo, chrome), x, 0.17, z);
    put(group, new THREE.Mesh(lampGeo, lamps), x, 0.28, z);
    put(group, new THREE.Mesh(capGeo, chrome), x, 0.3, z);
  }
  return { group, chase, lightOn, lightOff, lamps };
}

/**
 * Aspa del aerogenerador: perfil curvo blanco con punta aguamarina.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns geometría de un aspa que nace en el origen y apunta a +y.
 */
function vaneGeometry(THREE: Three, own: Own): ThreeNs.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.012, 0);
  s.quadraticCurveTo(-0.05, TURBINE_R * 0.3, -0.022, TURBINE_R);
  s.quadraticCurveTo(0.004, TURBINE_R * 1.04, 0.014, TURBINE_R * 0.96);
  s.quadraticCurveTo(0.03, TURBINE_R * 0.4, 0.012, 0);
  s.lineTo(-0.012, 0);
  return own(new THREE.ExtrudeGeometry(s, { depth: 0.01, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2 }));
}

/**
 * Aerogenerador blanco junto al jardín: mástil cónico, góndola con orbe de estado en cúpula de cristal, buje y tres
 * aspas; su giro marca la fuerza del viento que dispersa las semillas.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns grupo, rotor y material del orbe.
 */
export function buildTurbine(THREE: Three, own: Own): Turbine {
  const group = new THREE.Group();
  group.position.set(TURBINE_AT.x, DECK_Y, TURBINE_AT.z);
  const mat = glossy(THREE, own);
  const white = mat(WHITE, 1, 200);
  const chrome = mat(CHROME, 1, 220);
  put(group, new THREE.Mesh(own(new THREE.CylinderGeometry(0.06, 0.08, 0.05, 20)), chrome), 0, 0.025, 0);
  put(group, new THREE.Mesh(own(new THREE.CylinderGeometry(0.016, 0.034, TURBINE_H, 16)), white), 0, TURBINE_H / 2, 0);
  for (const y of [0.4, 0.9, 1.4]) put(group, new THREE.Mesh(own(new THREE.TorusGeometry(0.03 - y * 0.007, 0.006, 6, 16)), mat(AQUA, 1, 200)), 0, y, 0).rotation.x = Math.PI / 2;
  const nacelle = put(group, new THREE.Mesh(own(new THREE.CapsuleGeometry(0.032, 0.11, 6, 14)), white), 0, TURBINE_H + 0.02, -0.02);
  nacelle.rotation.x = Math.PI / 2;
  const orb = mat(AQUA, 1, 240);
  put(group, new THREE.Mesh(own(new THREE.SphereGeometry(0.026, 16, 12)), orb), 0, TURBINE_H + 0.06, -0.05);
  put(group, new THREE.Mesh(own(new THREE.SphereGeometry(0.03, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2)), mat(WHITE, 0.35, 240)), 0, TURBINE_H + 0.06, -0.05);
  const rotor = new THREE.Group();
  const hub = new THREE.Mesh(own(new THREE.SphereGeometry(0.03, 14, 10)), white);
  hub.scale.set(1, 1, 1.5);
  rotor.add(hub);
  const vane = vaneGeometry(THREE, own);
  const tip = mat(AQUA_LIGHT, 1, 220);
  const tipGeo = own(new THREE.SphereGeometry(0.012, 8, 6));
  for (let i = 0; i < 3; i += 1) {
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI * 2) / 3;
    const v = new THREE.Mesh(vane, white);
    v.rotation.y = 0.25;
    arm.add(v);
    put(arm, new THREE.Mesh(tipGeo, tip), -0.006, TURBINE_R * 0.98, 0.005);
    rotor.add(arm);
  }
  put(group, rotor, 0, TURBINE_H + 0.02, 0.06);
  return { group, rotor, orb };
}

/**
 * Campana de cristal en forma de capullo: cinco pétalos de cristal con su brillo vertical y un aro cromado al pie. Cada
 * pétalo cuelga de una bisagra en la base y se abre hacia fuera como un tulipán.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns grupo y bisagras de la campana.
 */
export function buildBud(THREE: Three, own: Own): Bud {
  const group = new THREE.Group();
  group.position.y = DECK_Y + 0.02;
  const mat = glossy(THREE, own);
  const profile = [
    [0.33, 0], [0.42, 0.18], [0.49, 0.55], [0.51, 0.95], [0.49, 1.3], [0.41, 1.62], [0.26, 1.86], [0.08, 1.99], [0, BUD_H],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const shine = profile.map((p) => new THREE.Vector2(p.x + 0.006, p.y));
  const n = 5;
  const span = (Math.PI * 2) / n;
  const glass = mat(GLASS, 0.24, 240);
  const gloss = mat(WHITE, 0.55, 260);
  const rim = mat(WHITE, 1, 220);
  const rimGeo = own(new THREE.TorusGeometry(0.33, 0.016, 8, 56));
  put(group, new THREE.Mesh(rimGeo, mat(CHROME, 1, 220)), 0, 0, 0).rotation.x = Math.PI / 2;
  const hinges: Bud['hinges'] = [];
  for (let i = 0; i < n; i += 1) {
    const start = i * span + 0.5;
    const mid = start + span / 2;
    const dir = new THREE.Vector3(Math.sin(mid), 0, Math.cos(mid));
    const pivot = new THREE.Group();
    pivot.position.set(dir.x * 0.33, 0, dir.z * 0.33);
    const body = new THREE.Mesh(own(new THREE.LatheGeometry(profile, 24, start + 0.015, span - 0.03)), glass);
    const streak = new THREE.Mesh(own(new THREE.LatheGeometry(shine, 16, mid - span * 0.2, span * 0.12)), gloss);
    const edge = new THREE.Mesh(own(new THREE.LatheGeometry(shine, 2, start + 0.015, 0.012)), rim);
    for (const m of [body, streak, edge]) {
      m.position.set(-pivot.position.x, 0, -pivot.position.z);
      pivot.add(m);
    }
    group.add(pivot);
    hinges.push({ pivot, axis: new THREE.Vector3(dir.z, 0, -dir.x) });
  }
  put(group, new THREE.Mesh(own(new THREE.SphereGeometry(0.035, 14, 10)), mat(AQUA_LIGHT, 0.9, 260)), 0, BUD_H + 0.02, 0);
  return { group, hinges };
}

/**
 * Abre la campana: cada pétalo gira hacia fuera sobre su bisagra.
 *
 * @param bud campana montada.
 * @param open apertura en [0, 1].
 * @param tip el remate de cristal se ve solo con la campana cerrada.
 */
export function openBud(bud: Bud, open: number): void {
  for (const h of bud.hinges) h.pivot.quaternion.setFromAxisAngle(h.axis, open * 0.62);
  const tip = bud.group.children[bud.group.children.length - 1];
  tip.visible = open < 0.02;
}

/**
 * Koi naranja y blanco con aletas, para el anillo de agua.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns el pez (mira a +x) y su cola, que se anima.
 */
export function buildKoi(THREE: Three, own: Own): Koi {
  const fish = new THREE.Group();
  const mat = glossy(THREE, own);
  const ball = own(new THREE.SphereGeometry(1, 14, 10));
  const body = new THREE.Mesh(ball, mat(KOI, 1, 160));
  body.scale.set(0.06, 0.026, 0.024);
  const patch = new THREE.Mesh(ball, mat(WHITE, 1, 160));
  patch.scale.set(0.028, 0.02, 0.022);
  patch.position.set(0.018, 0.01, 0);
  const patch2 = new THREE.Mesh(ball, mat(WHITE, 1, 160));
  patch2.scale.set(0.018, 0.016, 0.02);
  patch2.position.set(-0.026, 0.008, 0);
  const tail = new THREE.Group();
  const fin = new THREE.Mesh(own(new THREE.ConeGeometry(0.026, 0.045, 4)), mat(KOI, 0.85, 120));
  fin.scale.set(1, 1, 0.22);
  fin.rotation.z = Math.PI / 2;
  fin.position.x = -0.02;
  tail.add(fin);
  tail.position.x = -0.055;
  const side = own(new THREE.ConeGeometry(0.012, 0.03, 4));
  for (const z of [-1, 1]) {
    const f = new THREE.Mesh(side, mat(WHITE, 0.8, 120));
    f.scale.set(1, 1, 0.2);
    f.rotation.set(z * 0.7, 0, Math.PI * 0.75);
    f.position.set(0.012, -0.012, z * 0.022);
    fish.add(f);
  }
  const eye = mat(0x10223a, 1, 200);
  for (const z of [-1, 1]) put(fish, new THREE.Mesh(ball, eye), 0.045, 0.007, z * 0.014).scale.setScalar(0.005);
  fish.add(body, patch, patch2, tail);
  return { fish, tail };
}

/** Color del farolillo y del orbe según el estado (aguamarina, ámbar, verde o rojo). */
export const STATUS = { busy: AQUA_LIGHT, wait: AMBER, ok: 0x78d06a, bad: 0xff5d7a } as const;
