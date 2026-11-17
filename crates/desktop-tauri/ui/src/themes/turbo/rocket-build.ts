/**
 * Piezas del Ship it de Turbo Azul: escritorio ░ con sombra dura, Smartmodem 2400 con sus ocho LED, diálogo de Turbo
 * Vision con botón 3D que se hunde en su sombra, cordón de teléfono en espiral partido en dos tramos, letrero ANSI de
 * la BBS, paquetes ZMODEM, el AGENTE.ZIP y las ráfagas de bloques. Medidas en unidades de diseño (el conjunto se escala
 * en `rocket.ts`); sin `document` (pruebas) las pantallas quedan sin lienzo y solo con su color.
 */
import type * as ThreeNs from 'three';
import {
  BADGE_PX,
  BUTTON_PX,
  DESK_PX,
  DIALOG_PX,
  LEDS_PX,
  LED_NAMES,
  SIGN_PX,
  ZIP_PX,
  drawBadge,
  drawButton,
  drawDesk,
  drawDialog,
  drawLedLabels,
  drawSign,
  drawZip,
  type DialogMode,
  type SignMode,
} from './rocket-art.ts';
import { VGA, canvas, crisp, rand } from './world-pix.ts';

type Three = typeof ThreeNs;
type Vec3 = ThreeNs.Vector3;
/** Registra un recurso para liberarlo con el conjunto. */
export type Own = <T extends { dispose(): void }>(o: T) => T;

/** Altura del tablero del escritorio. */
export const DESK_TOP = 0.06;
/** Medio ancho y medio fondo del escritorio (suelo de los restos). */
export const DESK_HW = 0.85;
export const DESK_HD = 0.45;
/** Centro del diálogo y su tamaño. */
export const DIALOG = { x: -0.05, y: 0.76, z: -0.2, w: 1.5, h: 0.96 } as const;
/** Centro del letrero de la BBS y su tamaño. */
export const SIGN = { x: 0.4, y: 2.02, z: -0.36, w: 1.2, h: 0.5 } as const;
/** Paquetes ZMODEM que viajan a la vez por el cordón. */
export const PACKETS = 7;
/** Bloques de la ráfaga ANSI del éxito. */
export const BURST = 80;
/** Bloques de chispa del corte del cordón. */
export const SPARKS = 12;
/** Bocanadas de humo del módem quemado. */
export const PUFFS = 6;
/** Lado de un paquete. */
export const PACKET = 0.1;
/** Tramos del cordón (cada uno con su `drawRange`). */
export const CORD_SEGS = 140;
const CORD_RADIAL = 5;
/** Parámetro del cordón donde se parte en el fallo. */
export const CORD_SPLIT = 0.52;
/** Altura del módem (techo de la carcasa). */
export const MODEM_TOP = 0.215;
/** Caja del módem en planta (para que los restos se apoyen encima). */
export const MODEM_BOX = { x0: -0.15, x1: 0.75, z0: -0.08, z1: 0.42 } as const;

/** Pantalla de píxeles: repinta su lienzo solo si cambió la clave. */
export interface Screen<M> {
  paint(mode: M, k: number): void;
}

/** Botón 3D: cara con rótulo y sombra negra; se hunde desplazándose sobre su sombra. */
export interface Button {
  group: ThreeNs.Group;
  face: ThreeNs.Group;
  shadow: ThreeNs.Mesh;
  screen: Screen<'OK' | 'ABORTA' | 'SI'> | null;
}

/** Todo lo que anima `rocket.ts`. */
export interface TurboRig {
  rig: ThreeNs.Group;
  modem: ThreeNs.Group;
  /** Materiales de los ocho LED, en el orden de `LED_NAMES`. */
  leds: ThreeNs.MeshBasicMaterial[];
  dialog: ThreeNs.Group;
  dialogScreen: Screen<DialogMode> | null;
  dialogMat: ThreeNs.MeshBasicMaterial;
  button: Button;
  /** Cordón del módem hasta el corte. */
  cordLow: ThreeNs.Mesh;
  /** Cordón del corte hasta la BBS. */
  cordHigh: ThreeNs.Mesh;
  /** Eje del cordón por el que viajan los paquetes (0 = módem, 1 = BBS). */
  path: ThreeNs.Curve<Vec3>;
  sign: ThreeNs.Group;
  signScreen: Screen<SignMode> | null;
  signMat: ThreeNs.MeshBasicMaterial;
  packets: ThreeNs.Group[];
  /** Material del paquete corrupto (rojo VGA). */
  deadMat: ThreeNs.MeshBasicMaterial;
  liveMat: ThreeNs.MeshBasicMaterial;
  zip: ThreeNs.Group;
  burst: ThreeNs.InstancedMesh;
  sparks: ThreeNs.InstancedMesh;
  puffs: ThreeNs.Mesh[];
}

/**
 * Crea una pantalla de píxeles con su material. Sin `document` devuelve el material liso y ninguna pantalla.
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @param px tamaño del lienzo.
 * @param draw pinta un modo en un paso.
 * @param fallback color del material sin lienzo.
 * @returns material y pantalla (o `null`).
 */
function screen<M>(
  THREE: Three,
  own: Own,
  px: { w: number; h: number },
  draw: (g: CanvasRenderingContext2D, mode: M, k: number) => void,
  fallback: number,
): { mat: ThreeNs.MeshBasicMaterial; screen: Screen<M> | null } {
  const mat = own(new THREE.MeshBasicMaterial({ color: typeof document === 'undefined' ? fallback : VGA.white, fog: false }));
  if (typeof document === 'undefined') return { mat, screen: null };
  const { c, g } = canvas(px.w, px.h);
  const tex = own(crisp(THREE, c));
  mat.map = tex;
  let last = '';
  return {
    mat,
    screen: {
      paint(mode, k) {
        const key = `${String(mode)}:${k}`;
        if (key === last) return;
        last = key;
        draw(g, mode, k);
        tex.needsUpdate = true;
      },
    },
  };
}

/** Lámina fija con un dibujo de píxeles (o color liso sin `document`). */
function decal(THREE: Three, own: Own, px: { w: number; h: number }, draw: (g: CanvasRenderingContext2D) => void, fallback: number): ThreeNs.MeshBasicMaterial {
  const made = screen<0>(THREE, own, px, (g) => draw(g), fallback);
  made.screen?.paint(0, 0);
  return made.mat;
}

/** Caja con su material, colocada. */
function box(THREE: Three, geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number): ThreeNs.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

/** Plano con su material, colocado; `flat` lo tumba mirando arriba. */
function plane(THREE: Three, geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, w: number, h: number, x: number, y: number, z: number, flat = false): ThreeNs.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(w, h, 1);
  m.position.set(x, y, z);
  if (flat) m.rotation.x = -Math.PI / 2;
  return m;
}

interface Kit {
  THREE: Three;
  own: Own;
  cube: ThreeNs.BufferGeometry;
  quad: ThreeNs.BufferGeometry;
  black: ThreeNs.MeshBasicMaterial;
  lambert(color: number): ThreeNs.MeshLambertMaterial;
}

/** Geometrías compartidas y fábrica de materiales mate (uno por color). */
function createKit(THREE: Three, own: Own): Kit {
  const mats = new Map<number, ThreeNs.MeshLambertMaterial>();
  return {
    THREE,
    own,
    cube: own(new THREE.BoxGeometry(1, 1, 1)),
    quad: own(new THREE.PlaneGeometry(1, 1)),
    black: own(new THREE.MeshBasicMaterial({ color: VGA.black })),
    lambert(color) {
      let m = mats.get(color);
      if (!m) {
        m = own(new THREE.MeshLambertMaterial({ color, flatShading: true }));
        mats.set(color, m);
      }
      return m;
    },
  };
}

/** Escritorio ░ de Turbo Vision con sombra dura abajo a la derecha. */
function buildDesk(k: Kit): ThreeNs.Group {
  const { THREE, cube, quad } = k;
  const g = new THREE.Group();
  g.add(box(THREE, cube, k.black, DESK_HW * 2, 0.05, DESK_HD * 2, 0.07, 0.005, 0.07));
  g.add(box(THREE, cube, k.lambert(VGA.dblue), DESK_HW * 2, DESK_TOP, DESK_HD * 2, 0, DESK_TOP / 2, 0));
  const top = decal(THREE, k.own, DESK_PX, drawDesk, VGA.blue);
  g.add(plane(THREE, quad, top, DESK_HW * 2, DESK_HD * 2, 0, DESK_TOP + 0.002, 0, true));
  // Ribete cian del borde delantero, como el marco de una ventana.
  g.add(box(THREE, cube, k.lambert(VGA.lcyan), DESK_HW * 2, 0.012, 0.012, 0, DESK_TOP - 0.006, DESK_HD + 0.006));
  return g;
}

/** Smartmodem 2400: carcasa gris, tapa, frontal negro con rótulos y LED, patas, interruptor y clavija. */
function buildModem(k: Kit): { group: ThreeNs.Group; leds: ThreeNs.MeshBasicMaterial[] } {
  const { THREE, cube, quad, own } = k;
  const g = new THREE.Group();
  g.position.set(0.3, 0, 0.17);
  for (const [fx, fz] of [[-0.38, -0.2], [0.38, -0.2], [-0.38, 0.2], [0.38, 0.2]]) g.add(box(THREE, cube, k.black, 0.07, 0.025, 0.07, fx, DESK_TOP + 0.012, fz));
  g.add(box(THREE, cube, k.lambert(VGA.gray), 0.9, 0.13, 0.5, 0, 0.145, 0));
  g.add(box(THREE, cube, k.lambert(VGA.dgray), 0.84, 0.014, 0.42, 0, 0.217, -0.01));
  g.add(box(THREE, cube, k.lambert(VGA.white), 0.9, 0.006, 0.5, 0, 0.083, 0));
  const badge = decal(THREE, own, BADGE_PX, drawBadge, VGA.blue);
  g.add(plane(THREE, quad, badge, 0.35, 0.1, -0.18, 0.2255, 0.06, true));
  // Rejilla del altavoz: ranuras negras en la tapa.
  for (let i = 0; i < 6; i += 1) g.add(box(THREE, cube, k.black, 0.012, 0.004, 0.2, 0.16 + i * 0.035, 0.2255, 0.02));
  g.add(box(THREE, cube, k.black, 0.82, 0.11, 0.012, 0, 0.145, 0.251));
  const labels = decal(THREE, own, LEDS_PX, drawLedLabels, VGA.black);
  g.add(plane(THREE, quad, labels, 0.72, 0.07, 0, 0.165, 0.2575));
  const ledGeo = own(new THREE.BoxGeometry(0.05, 0.026, 0.024));
  const leds = LED_NAMES.map((_, i) => {
    const mat = own(new THREE.MeshBasicMaterial({ color: VGA.dgray }));
    const led = new THREE.Mesh(ledGeo, mat);
    led.position.set(-0.315 + 0.09 * i, 0.112, 0.262);
    g.add(led);
    return mat;
  });
  g.add(box(THREE, cube, k.lambert(VGA.red), 0.03, 0.05, 0.08, 0.455, 0.15, 0.12));
  g.add(box(THREE, cube, k.black, 0.1, 0.05, 0.05, 0.3, 0.13, -0.27));
  return { group: g, leds };
}

/** Botón 3D de Turbo Vision con su sombra negra. */
function buildButton(k: Kit): Button {
  const { THREE, cube, quad, own } = k;
  const group = new THREE.Group();
  const shadow = box(THREE, cube, k.black, 0.3, 0.09, 0.03, 0.035, -0.035, 0);
  const face = new THREE.Group();
  const made = screen<'OK' | 'ABORTA' | 'SI'>(THREE, own, BUTTON_PX, (g, label, f) => drawButton(g, label, f === 1), VGA.green);
  face.add(box(THREE, cube, k.lambert(VGA.green), 0.3, 0.09, 0.05, 0, 0, 0.01));
  face.add(plane(THREE, quad, made.mat, 0.3, 0.09, 0, 0, 0.0365));
  group.add(shadow, face);
  return { group, face, shadow, screen: made.screen };
}

/** Diálogo de Turbo Vision: cuerpo, cara de píxeles, sombra dura y botón 3D. */
function buildDialog(k: Kit): { group: ThreeNs.Group; screen: Screen<DialogMode> | null; mat: ThreeNs.MeshBasicMaterial; button: Button } {
  const { THREE, cube, quad, own } = k;
  const group = new THREE.Group();
  group.position.set(DIALOG.x, DIALOG.y, DIALOG.z);
  group.add(box(THREE, cube, k.black, DIALOG.w, DIALOG.h, 0.04, 0.1, -0.1, -0.05));
  group.add(box(THREE, cube, k.lambert(VGA.gray), DIALOG.w, DIALOG.h, 0.05, 0, 0, 0));
  const made = screen<DialogMode>(THREE, own, DIALOG_PX, drawDialog, VGA.gray);
  group.add(plane(THREE, quad, made.mat, DIALOG.w, DIALOG.h, 0, 0, 0.0265));
  const button = buildButton(k);
  button.group.position.set(0.43, -0.29, 0.045);
  group.add(button.group);
  return { group, screen: made.screen, mat: made.mat, button };
}

/** Letrero ANSI de la BBS: caja negra, cara de píxeles, sombra dura, clavija y dos antenas de cuernos. */
function buildSign(k: Kit): { group: ThreeNs.Group; screen: Screen<SignMode> | null; mat: ThreeNs.MeshBasicMaterial } {
  const { THREE, cube, quad, own } = k;
  const group = new THREE.Group();
  group.position.set(SIGN.x, SIGN.y, SIGN.z);
  group.add(box(THREE, cube, k.black, SIGN.w, SIGN.h, 0.04, 0.09, -0.09, -0.05));
  group.add(box(THREE, cube, k.lambert(VGA.dgray), SIGN.w, SIGN.h, 0.07, 0, 0, 0));
  const made = screen<SignMode>(THREE, own, SIGN_PX, drawSign, VGA.black);
  group.add(plane(THREE, quad, made.mat, SIGN.w - 0.03, SIGN.h - 0.03, 0, 0, 0.0365));
  group.add(box(THREE, cube, k.black, 0.1, 0.07, 0.07, 0.45, -SIGN.h / 2 - 0.03, 0));
  for (const side of [-1, 1]) {
    const rod = box(THREE, cube, k.lambert(VGA.gray), 0.018, 0.42, 0.018, side * 0.12 - 0.3, SIGN.h / 2 + 0.19, 0);
    rod.rotation.z = -side * 0.42;
    group.add(rod);
    group.add(box(THREE, cube, k.lambert(VGA.lred), 0.045, 0.045, 0.045, side * 0.21 - 0.3, SIGN.h / 2 + 0.38, 0));
  }
  group.add(box(THREE, cube, k.lambert(VGA.gray), 0.12, 0.04, 0.06, -0.3, SIGN.h / 2 + 0.02, 0));
  return { group, screen: made.screen, mat: made.mat };
}

/**
 * Eje del cordón: de la clavija trasera del módem a la de la BBS, abriéndose por la derecha del diálogo.
 *
 * @param THREE módulo three.
 * @returns curva paramétrica (0 = módem, 1 = BBS).
 */
function cordPath(THREE: Three): ThreeNs.CubicBezierCurve3 {
  return new THREE.CubicBezierCurve3(
    new THREE.Vector3(0.6, 0.13, -0.15),
    new THREE.Vector3(1.4, 0.3, -0.2),
    new THREE.Vector3(1.5, 1.45, -0.32),
    new THREE.Vector3(SIGN.x + 0.45, SIGN.y - SIGN.h / 2 - 0.06, SIGN.z),
  );
}

/** Vueltas de la espiral del cordón entero. */
const CORD_TURNS = 64;

/**
 * Tramo de cordón en espiral entre dos parámetros del eje (en ese orden, para que `drawRange` crezca desde `from`).
 *
 * @param k kit de piezas.
 * @param axis eje del cordón.
 * @param from parámetro de arranque del dibujo.
 * @param to parámetro final.
 * @returns malla del tramo.
 */
function cordPiece(k: Kit, axis: ThreeNs.Curve<Vec3>, from: number, to: number): ThreeNs.Mesh {
  const { THREE, own } = k;
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const n = new THREE.Vector3();
  const b = new THREE.Vector3();
  const up = new THREE.Vector3(0, 0, 1);
  /** Espiral del cordón telefónico enrollada sobre el eje. */
  class Coil extends THREE.Curve<Vec3> {
    public constructor() {
      super();
    }

    override getPoint(u: number, target = new THREE.Vector3()): Vec3 {
      const s = from + (to - from) * u;
      axis.getPoint(s, p);
      axis.getTangent(s, t);
      n.crossVectors(t, up).normalize();
      b.crossVectors(t, n).normalize();
      // Fase absoluta: los dos tramos casan en el corte sin salto de la espiral.
      const a = s * CORD_TURNS * Math.PI * 2;
      return target.copy(p).addScaledVector(n, Math.cos(a) * 0.034).addScaledVector(b, Math.sin(a) * 0.034);
    }
  }
  const geo = own(new THREE.TubeGeometry(new Coil(), CORD_SEGS, 0.012, CORD_RADIAL, false));
  return new THREE.Mesh(geo, k.lambert(VGA.dgray));
}

/** Índices de un tramo de cordón completo (para `drawRange`). */
export const CORD_INDEX = CORD_SEGS * CORD_RADIAL * 6;

/** Paquete ZMODEM: bloque amarillo con su sombra negra. */
function buildPacket(k: Kit, mat: ThreeNs.Material): ThreeNs.Group {
  const { THREE, cube } = k;
  const g = new THREE.Group();
  g.add(box(THREE, cube, mat, PACKET, PACKET, PACKET, 0, 0, 0));
  g.add(box(THREE, cube, k.black, PACKET, PACKET, PACKET * 0.6, 0.028, -0.028, -0.03));
  g.visible = false;
  return g;
}

/** El AGENTE.ZIP: ficha amarilla con etiqueta y sombra dura. */
function buildZip(k: Kit): ThreeNs.Group {
  const { THREE, cube, quad, own } = k;
  const g = new THREE.Group();
  g.add(box(THREE, cube, k.black, 0.36, 0.12, 0.05, 0.04, -0.04, -0.03));
  g.add(box(THREE, cube, k.lambert(VGA.yellow), 0.36, 0.12, 0.06, 0, 0, 0));
  const label = decal(THREE, own, ZIP_PX, drawZip, VGA.yellow);
  g.add(plane(THREE, quad, label, 0.36, 0.12, 0, 0, 0.0305));
  g.visible = false;
  return g;
}

/** Ráfaga de bloques de colores VGA (una sola malla instanciada). */
function buildBlocks(k: Kit, count: number, size: number, colors: readonly number[]): ThreeNs.InstancedMesh {
  const { THREE, own } = k;
  const mesh = new THREE.InstancedMesh(own(new THREE.BoxGeometry(size, size, size)), own(new THREE.MeshBasicMaterial({ color: VGA.white })), count);
  const c = new THREE.Color();
  for (let i = 0; i < count; i += 1) mesh.setColorAt(i, c.setHex(colors[Math.floor(rand(i * 3.7) * colors.length)]));
  mesh.frustumCulled = false;
  mesh.visible = false;
  own({ dispose: () => mesh.dispose() });
  return mesh;
}

/**
 * Monta el puesto entero del Ship it de Turbo.
 *
 * @param THREE módulo three.
 * @param own registro de recursos del conjunto.
 * @returns piezas animables.
 */
export function buildTurboRig(THREE: Three, own: Own): TurboRig {
  const k = createKit(THREE, own);
  const rig = new THREE.Group();
  rig.add(buildDesk(k));
  const modem = buildModem(k);
  const dialog = buildDialog(k);
  const sign = buildSign(k);
  const path = cordPath(THREE);
  const cordLow = cordPiece(k, path, 0, CORD_SPLIT);
  const cordHigh = cordPiece(k, path, CORD_SPLIT, 1);
  const liveMat = own(new THREE.MeshBasicMaterial({ color: VGA.yellow }));
  const deadMat = own(new THREE.MeshBasicMaterial({ color: VGA.red }));
  const packets = Array.from({ length: PACKETS }, () => buildPacket(k, liveMat));
  const zip = buildZip(k);
  const burst = buildBlocks(k, BURST, 0.1, [VGA.lcyan, VGA.yellow, VGA.lgreen, VGA.white, 0xff55ff, VGA.lblue]);
  const sparks = buildBlocks(k, SPARKS, 0.05, [VGA.yellow, VGA.lred, VGA.white]);
  const puffGeo = own(new THREE.BoxGeometry(0.11, 0.11, 0.11));
  const puffs = Array.from({ length: PUFFS }, (_, i) => {
    const m = new THREE.Mesh(puffGeo, k.lambert(i % 2 === 0 ? VGA.dgray : VGA.gray));
    m.visible = false;
    return m;
  });
  rig.add(modem.group, dialog.group, sign.group, cordLow, cordHigh, zip, burst, sparks, ...packets, ...puffs);
  return {
    rig,
    modem: modem.group,
    leds: modem.leds,
    dialog: dialog.group,
    dialogScreen: dialog.screen,
    dialogMat: dialog.mat,
    button: dialog.button,
    cordLow,
    cordHigh,
    path,
    sign: sign.group,
    signScreen: sign.screen,
    signMat: sign.mat,
    packets,
    deadMat,
    liveMat,
    zip,
    burst,
    sparks,
    puffs,
  };
}

/**
 * Altura del suelo bajo (x, z) del puesto: techo del módem, tablero del escritorio o vacío.
 *
 * @param x posición en el puesto.
 * @param z posición en el puesto.
 * @returns altura de apoyo; negativa fuera del escritorio.
 */
export function floorAt(x: number, z: number): number {
  if (x > MODEM_BOX.x0 && x < MODEM_BOX.x1 && z > MODEM_BOX.z0 && z < MODEM_BOX.z1) return MODEM_TOP;
  if (Math.abs(x) < DESK_HW && Math.abs(z) < DESK_HD) return DESK_TOP;
  return -9;
}
