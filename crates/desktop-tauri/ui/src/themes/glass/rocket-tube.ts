/**
 * Tubo del correo neumático glass: la cámara de envío de cristal (con puerta giratoria de cerámica y barra de presión)
 * y un gran arco de cristal que sube desde ella, cruza por encima de la torre y baja al buzón. El arco va en tramos con
 * collarines de cerámica, una perla de luz por collarín, espina azul de firma por fuera y una funda de luz interior
 * por tramo (se enciende al pasar la cápsula); un mástil de cristal lo sostiene en lo alto. Dentro corre el aire como
 * burbujas y un cometa de luz recorre el tubo al probarlo. Cada tramo tiene su origen en su centro para poder partirse.
 */
import type * as ThreeNs from 'three';
import { CERAMIC, CHAMBER_BASE, CHAMBER_H, CHAMBER_R, DECK_HALF_X, DECK_TOP, SENDER_X, glassMaterial, lightMaterial, type Own } from './rocket-build.ts';
import { G, slabGeometry } from './world-core.ts';

type Three = typeof ThreeNs;

/** Radio exterior del tubo. */
export const TUBE_R = 0.12;
/** Tramos en que se divide el arco. */
export const TUBE_SEGMENTS = 16;
/** Burbujas de aire dentro del tubo. */
const FLOW_COUNT = 44;
/** Cuentas del cometa de luz. */
const COMET_COUNT = 9;
/** Posición del buzón (centro de su bandeja). */
export const RECV = { x: 1.9, y: 1.16, z: 0.05 } as const;
/** X del mástil que sostiene el arco (cerca del borde de la cubierta, bajo la cima). */
const MAST_X = 0.62;

/** Puntos de control del arco: sale de la cámara, sube, cruza sobre la torre y baja al buzón. */
const PATH: readonly (readonly [number, number, number])[] = [
  [SENDER_X, CHAMBER_BASE + CHAMBER_H + 0.04, 0],
  [SENDER_X, 2.15, 0],
  [SENDER_X + 0.13, 2.8, -0.08],
  [SENDER_X + 0.62, 3.28, -0.15],
  [SENDER_X + 1.35, 3.4, -0.15],
  [SENDER_X + 1.95, 3.02, -0.08],
  [RECV.x - 0.06, 2.35, 0],
  [RECV.x, 1.85, RECV.z],
  [RECV.x, RECV.y + 0.45, RECV.z],
];

/** Tramo del arco. */
export interface TubeSegment {
  mesh: ThreeNs.Mesh;
  sleeve: ThreeNs.MeshBasicMaterial;
  pearl: ThreeNs.MeshBasicMaterial;
  /** Posición del tramo a lo largo del arco (0–1, su centro). */
  u: number;
}

/** Tubo construido y sus piezas animables. */
export interface Tube {
  group: ThreeNs.Group;
  curve: ThreeNs.CatmullRomCurve3;
  segments: TubeSegment[];
  home: Map<ThreeNs.Object3D, { p: ThreeNs.Vector3; r: ThreeNs.Euler }>;
  glass: ThreeNs.MeshPhongMaterial;
  hatch: ThreeNs.Object3D;
  chamber: ThreeNs.Object3D;
  pressure: ThreeNs.Mesh;
  pressureMat: ThreeNs.MeshBasicMaterial;
  flowMat: ThreeNs.MeshBasicMaterial;
  cometMat: ThreeNs.MeshBasicMaterial;
  mastBeacon: ThreeNs.MeshBasicMaterial;
  /**
   * Avanza las burbujas de aire por el tubo.
   *
   * @param dt segundos.
   * @param rate tubos por segundo (0 = quietas).
   * @param shown fracción de burbujas visibles (0–1).
   */
  flow(dt: number, rate: number, shown: number): void;
  /**
   * Coloca el cometa de luz con la cabeza en `u` (fuera de [0,1] o `visible=false` lo oculta).
   *
   * @param u posición de la cabeza a lo largo del arco.
   * @param visible si se ve.
   */
  comet(u: number, visible: boolean): void;
}

/**
 * Funda de tubo sobre un tramo del arco, con la geometría centrada en el tramo.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param curve arco completo.
 * @param u0 inicio del tramo.
 * @param u1 fin del tramo.
 * @param radius radio de la funda.
 * @param center centro del tramo (la geometría se traslada a él).
 * @param offset desplazamiento opcional por punto (espina exterior).
 * @returns geometría del tramo.
 */
function segmentGeometry(THREE: Three, own: Own, curve: ThreeNs.Curve<ThreeNs.Vector3>, u0: number, u1: number, radius: number, center: ThreeNs.Vector3, offset?: (p: ThreeNs.Vector3) => void): ThreeNs.TubeGeometry {
  const pts: ThreeNs.Vector3[] = [];
  for (let k = 0; k <= 6; k += 1) {
    const p = curve.getPointAt(u0 + ((u1 - u0) * k) / 6);
    offset?.(p);
    pts.push(p.sub(center));
  }
  return own(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, radius, radius > 0.05 ? 20 : 6, false));
}

/**
 * Cámara de envío: base y techo de cerámica, cilindro de cristal con bandas azules, puerta giratoria de cerámica con
 * tirador lima y barra de presión en un visor.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param glass material del cristal del tubo.
 * @returns cámara, puerta y barra de presión.
 */
function buildChamber(THREE: Three, own: Own, glass: ThreeNs.Material): Pick<Tube, 'chamber' | 'hatch' | 'pressure' | 'pressureMat'> {
  const chamber = new THREE.Group();
  chamber.position.set(SENDER_X, 0, 0);
  const ceramic = own(new THREE.MeshLambertMaterial({ color: CERAMIC }));
  const blue = own(new THREE.MeshLambertMaterial({ color: G.blue }));
  const base = new THREE.Mesh(own(slabGeometry(THREE, 0.5, 0.5, 0.12, CHAMBER_BASE - DECK_TOP + 0.02, 0.01)), ceramic);
  base.position.y = (CHAMBER_BASE + DECK_TOP) / 2;
  const body = new THREE.Mesh(own(new THREE.CylinderGeometry(CHAMBER_R, CHAMBER_R, CHAMBER_H, 32, 1, true)), glass);
  body.position.y = CHAMBER_BASE + CHAMBER_H / 2;
  const roof = new THREE.Mesh(own(new THREE.CylinderGeometry(TUBE_R + 0.03, CHAMBER_R + 0.03, 0.08, 32)), ceramic);
  roof.position.y = CHAMBER_BASE + CHAMBER_H + 0.03;
  chamber.add(base, body, roof);
  for (const k of [0.06, 0.5, 0.94]) {
    const band = new THREE.Mesh(own(new THREE.TorusGeometry(CHAMBER_R + 0.005, 0.012, 6, 40)), blue);
    band.rotation.x = Math.PI / 2;
    band.position.y = CHAMBER_BASE + CHAMBER_H * k;
    chamber.add(band);
  }
  const hatch = new THREE.Group();
  hatch.position.y = CHAMBER_BASE + CHAMBER_H / 2;
  const door = new THREE.Mesh(own(new THREE.CylinderGeometry(CHAMBER_R + 0.02, CHAMBER_R + 0.02, CHAMBER_H * 0.78, 24, 1, true, Math.PI / 2 - 0.85, 1.7)), own(new THREE.MeshLambertMaterial({ color: CERAMIC, side: THREE.DoubleSide })));
  const grip = new THREE.Mesh(own(new THREE.BoxGeometry(0.03, CHAMBER_H * 0.5, 0.05)), own(new THREE.MeshBasicMaterial({ color: G.lime })));
  grip.position.x = CHAMBER_R + 0.035;
  hatch.add(door, grip);
  chamber.add(hatch);
  // Visor de presión: ranura de tinta con barra lima que se llena hacia arriba.
  const slot = new THREE.Mesh(own(new THREE.BoxGeometry(0.05, CHAMBER_H * 0.7, 0.02)), own(new THREE.MeshBasicMaterial({ color: G.ink })));
  slot.position.set(0, CHAMBER_BASE + CHAMBER_H / 2, CHAMBER_R + 0.045);
  const pressureMat = own(new THREE.MeshBasicMaterial({ color: G.lime }));
  const barGeo = own(new THREE.BoxGeometry(0.032, 1, 0.012));
  barGeo.translate(0, 0.5, 0);
  const pressure = new THREE.Mesh(barGeo, pressureMat);
  pressure.position.set(0, CHAMBER_BASE + CHAMBER_H * 0.16, CHAMBER_R + 0.058);
  pressure.scale.y = 0.02;
  const frame = new THREE.Mesh(own(new THREE.BoxGeometry(0.08, CHAMBER_H * 0.76, 0.012)), ceramic);
  frame.position.set(0, CHAMBER_BASE + CHAMBER_H / 2, CHAMBER_R + 0.032);
  chamber.add(frame, slot, pressure);
  return { chamber, hatch, pressure, pressureMat };
}

/**
 * Punto del arco que pasa sobre `MAST_X` (por muestreo, en el tramo alto).
 *
 * @param curve arco.
 * @returns punto del arco.
 */
function mastPoint(curve: ThreeNs.Curve<ThreeNs.Vector3>): ThreeNs.Vector3 {
  let best = curve.getPointAt(0.5);
  for (let i = 20; i <= 80; i += 1) {
    const p = curve.getPointAt(i / 100);
    if (Math.abs(p.x - MAST_X) < Math.abs(best.x - MAST_X)) best = p;
  }
  return best;
}

/**
 * Mástil de cristal con tapas de cerámica, espina azul y horquilla bajo el arco; en la cima, una perla baliza.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param at punto del arco donde apoya.
 * @returns mástil y material de la baliza.
 */
function buildMast(THREE: Three, own: Own, at: ThreeNs.Vector3): { mast: ThreeNs.Group; beacon: ThreeNs.MeshBasicMaterial } {
  const mast = new THREE.Group();
  mast.position.set(Math.min(at.x, DECK_HALF_X - 0.15), DECK_TOP, at.z);
  const h = at.y - TUBE_R - 0.04 - DECK_TOP;
  const unit = own(slabGeometry(THREE, 1, 1, 0.25, 1));
  const column = new THREE.Mesh(unit, glassMaterial(THREE, own, 0x9fa2ff, 0.32));
  column.scale.set(0.12, h, 0.12);
  column.position.y = h / 2;
  const spine = new THREE.Mesh(own(new THREE.BoxGeometry(0.03, h, 0.03)), own(new THREE.MeshBasicMaterial({ color: G.blue300 })));
  spine.position.y = h / 2;
  mast.add(column, spine);
  const lid = own(slabGeometry(THREE, 0.16, 0.16, 0.05, 0.022, 0.005));
  const ceramic = own(new THREE.MeshLambertMaterial({ color: CERAMIC }));
  for (let i = 0; i <= 6; i += 1) {
    const m = new THREE.Mesh(lid, ceramic);
    m.position.y = (i * h) / 6;
    mast.add(m);
  }
  const yoke = new THREE.Mesh(own(new THREE.TorusGeometry(TUBE_R + 0.03, 0.022, 8, 24, Math.PI)), ceramic);
  yoke.position.y = h + TUBE_R + 0.04;
  // Media argolla bajo el tubo, en el plano perpendicular al arco (que aquí corre casi en X).
  yoke.rotation.set(0, Math.PI / 2, Math.PI);
  const beacon = own(new THREE.MeshBasicMaterial({ color: G.blue300 }));
  const pearl = new THREE.Mesh(own(new THREE.SphereGeometry(0.035, 12, 8)), beacon);
  pearl.position.set(0, h * 0.5, 0.09);
  mast.add(yoke, pearl);
  return { mast, beacon };
}

/**
 * Construye la cámara, el arco en tramos, el mástil, las burbujas de aire y el cometa.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns tubo y piezas animables.
 */
export function buildTube(THREE: Three, own: Own): Tube {
  const group = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3(PATH.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'centripetal');
  // Solo la cara exterior: con las dos caras el arco se lee como una tubería opaca y tapa la cápsula.
  const glass = glassMaterial(THREE, own, 0x9fa2ff, 0.2);
  glass.side = THREE.FrontSide;
  const spineMat = own(new THREE.MeshLambertMaterial({ color: G.blue }));
  const ceramic = own(new THREE.MeshLambertMaterial({ color: CERAMIC }));
  const collarGeo = own(new THREE.TorusGeometry(TUBE_R + 0.008, 0.02, 8, 28));
  const pearlGeo = own(new THREE.SphereGeometry(0.024, 10, 8));
  const home: Tube['home'] = new Map();
  // La espina va por la cara exterior del arco: se aleja del centro aproximado de la curva.
  const hub = new THREE.Vector3(0.7, 1.9, 0);
  const outward = (p: ThreeNs.Vector3) => {
    const dx = p.x - hub.x;
    const dy = p.y - hub.y;
    const len = Math.hypot(dx, dy) || 1;
    p.x += (dx / len) * TUBE_R * 0.92;
    p.y += (dy / len) * TUBE_R * 0.92;
  };
  const tangent = new THREE.Vector3();
  const up = new THREE.Vector3(0, 0, 1);
  const segments: TubeSegment[] = [];
  for (let i = 0; i < TUBE_SEGMENTS; i += 1) {
    const u0 = i / TUBE_SEGMENTS;
    const u1 = (i + 1) / TUBE_SEGMENTS;
    const center = curve.getPointAt((u0 + u1) / 2);
    const mesh = new THREE.Mesh(segmentGeometry(THREE, own, curve, u0, u1, TUBE_R, center), glass);
    mesh.position.copy(center);
    const sleeve = lightMaterial(THREE, own, G.lime, 0);
    mesh.add(new THREE.Mesh(segmentGeometry(THREE, own, curve, u0, u1, TUBE_R * 0.8, center), sleeve));
    mesh.add(new THREE.Mesh(segmentGeometry(THREE, own, curve, u0, u1, 0.014, center, outward), spineMat));
    const start = curve.getPointAt(u0).sub(center);
    const collar = new THREE.Mesh(collarGeo, ceramic);
    collar.position.copy(start);
    collar.quaternion.setFromUnitVectors(up, curve.getTangentAt(u0, tangent));
    const pearl = own(new THREE.MeshBasicMaterial({ color: 0xc9caf5 }));
    const bead = new THREE.Mesh(pearlGeo, pearl);
    const rim = start.clone().add(center);
    outward(rim);
    bead.position.copy(rim).sub(center).sub(start).normalize().multiplyScalar(TUBE_R + 0.04).add(start);
    mesh.add(collar, bead);
    group.add(mesh);
    home.set(mesh, { p: mesh.position.clone(), r: mesh.rotation.clone() });
    segments.push({ mesh, sleeve, pearl, u: (u0 + u1) / 2 });
  }
  const endCollar = new THREE.Mesh(own(new THREE.CylinderGeometry(TUBE_R + 0.03, TUBE_R + 0.03, 0.06, 24)), ceramic);
  endCollar.position.copy(curve.getPointAt(1));
  group.add(endCollar);

  const parts = buildChamber(THREE, own, glass);
  const { mast, beacon } = buildMast(THREE, own, mastPoint(curve));
  group.add(parts.chamber, mast);

  const flowMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
  const flowGeo = own(new THREE.SphereGeometry(1, 8, 6));
  const flowers = Array.from({ length: FLOW_COUNT }, (_, i) => {
    const m = new THREE.Mesh(flowGeo, flowMat);
    m.scale.setScalar(0.014 + (i % 4) * 0.008);
    m.visible = false;
    group.add(m);
    return { m, k: i / FLOW_COUNT, a: i * 2.3, r: 0.02 + (i % 3) * 0.025 };
  });
  const cometMat = lightMaterial(THREE, own, G.lime, 0.9);
  const cometGeo = own(new THREE.SphereGeometry(1, 12, 8));
  const cometBeads = Array.from({ length: COMET_COUNT }, () => {
    const m = new THREE.Mesh(cometGeo, cometMat);
    m.visible = false;
    group.add(m);
    return m;
  });
  const p = new THREE.Vector3();

  return {
    group, curve, segments, home, glass, ...parts, flowMat, cometMat, mastBeacon: beacon,
    flow(dt, rate, shown) {
      for (const [i, f] of flowers.entries()) {
        f.m.visible = i < shown * FLOW_COUNT;
        if (!f.m.visible) continue;
        f.k = (f.k + dt * rate * (0.8 + (i % 5) * 0.08)) % 1;
        f.a += dt * 3;
        curve.getPointAt(f.k, p);
        f.m.position.set(p.x + Math.cos(f.a) * f.r, p.y + Math.sin(f.a * 0.7) * f.r * 0.6, p.z + Math.sin(f.a) * f.r);
      }
    },
    comet(u, visible) {
      for (const [i, m] of cometBeads.entries()) {
        const k = u - i * 0.014;
        m.visible = visible && k >= 0 && k <= 1;
        if (!m.visible) continue;
        curve.getPointAt(k, m.position);
        m.scale.setScalar(0.07 * (1 - i / COMET_COUNT) + 0.01);
      }
    },
  };
}
