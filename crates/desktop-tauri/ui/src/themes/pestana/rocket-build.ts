/**
 * Piezas del «arrastre a otro escritorio» del Ship it de Pestana: la Deskbar tumbada como plataforma (menú Be, bandeja
 * con reloj, LED de Pulse y una BeBox con sus columnas de luces), la ventana de instalación con pestaña amarilla,
 * paquete, lista de archivos, barra de estado de bloques y barra de desplazamiento (cada widget es una pieza suelta
 * para que pueda desmontarse en el fallo), el applet Workspaces con su rejilla 3 × 3, el puntero que arrastra, el hilo
 * de cuentas, las siluetas de arrastre, la alerta del Debugger y las partículas (pestañas de confeti y píxeles de humo).
 * Todo es geometría: sin lienzo, para que funcione igual en vitest (Node) que en el navegador.
 */
import type * as ThreeNs from 'three';
import { arrowGeometry, bevelBox, tabGeometry } from './world-geo.ts';
import { BE } from './world-palette.ts';
import { TAB_ASPECT, signTexture } from './world-tex.ts';

type Three = typeof ThreeNs;
export type Own = <T extends { dispose(): void }>(o: T) => T;

/** Hay lienzo 2D para la textura del rótulo «Be» (no lo hay en Node). */
const canPaintTex = (): boolean => typeof document !== 'undefined' && typeof document.createElement === 'function';

/** Deskbar tumbada: base sobre el techo de la torre (y = cara inferior). */
export const DESK = { w: 1.66, h: 0.15, d: 0.68, y: 0.08 } as const;
export const DESK_TOP = DESK.y + DESK.h;
/** Ventana de instalación (origen del rig = centro de su borde inferior). */
export const WIN = { w: 0.96, h: 0.7, d: 0.1, b: 0.05, x: -0.14, z: 0.05 } as const;
export const TAB = { w: 0.52, h: 0.52 / TAB_ASPECT, d: 0.07 } as const;
const SCROLL_W = 0.06;
const CLIENT_W = WIN.w - 2 * WIN.b - SCROLL_W;
const CLIENT_H = WIN.h - 2 * WIN.b;
const CLIENT_X = -SCROLL_W / 2;
const CLIENT_Z = WIN.d / 2 - 0.03;
/** Applet Workspaces que flota encima, detrás de la ventana. */
export const WS = { x: 0.34, y: 2.26, z: -0.42, w: 1.2, h: 0.84, tilt: 0.14 } as const;
/** Celda de destino (fila central, columna derecha). */
export const WS_TARGET = 5;
export const LINES = 4;
/** Altura de la línea `i` de la lista de archivos (espacio del panel de cliente). */
export const lineY = (i: number): number => CLIENT_H / 2 - 0.08 - i * 0.07;
export const SEGS = 12;
export const LEDS = 10;
export const METER_ROWS = 8;
export const BEADS = 16;
export const THREAD_PTS = 24;
export const GHOSTS = 4;
export const CONFETTI = 56;
export const SMOKE = 32;
/** Marcos que se expanden desde la celda al cambiar de escritorio. */
export const ZOOM_RECTS = 3;

const FACE = BE.face;
const INK = BE.black;

/** Material Lambert propio. */
const lit = (THREE: Three, own: Own, color: number): ThreeNs.MeshLambertMaterial => own(new THREE.MeshLambertMaterial({ color }));
/** Material plano propio (luces, pantallas). */
const flat = (THREE: Three, own: Own, color: number, extra: ThreeNs.MeshBasicMaterialParameters = {}): ThreeNs.MeshBasicMaterial =>
  own(new THREE.MeshBasicMaterial({ color, ...extra }));

/**
 * Caja de color en una posición, hija de `parent`.
 *
 * @returns la malla creada.
 */
function block(THREE: Three, parent: ThreeNs.Object3D, geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, s: [number, number, number], p: [number, number, number]): ThreeNs.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(...s);
  m.position.set(...p);
  parent.add(m);
  return m;
}

/** Recursos compartidos por todos los constructores. */
export interface Kit {
  THREE: Three;
  own: Own;
  unit: ThreeNs.BoxGeometry;
  tab: ThreeNs.ExtrudeGeometry;
  ink: ThreeNs.MeshBasicMaterial;
  face: ThreeNs.MeshLambertMaterial;
  hi: ThreeNs.MeshLambertMaterial;
  shade: ThreeNs.MeshLambertMaterial;
}

/**
 * Crea el kit de geometrías y materiales comunes.
 *
 * @param THREE módulo three.
 * @param own registro de recursos.
 * @returns kit compartido.
 */
export function createKit(THREE: Three, own: Own): Kit {
  return {
    THREE,
    own,
    unit: own(new THREE.BoxGeometry(1, 1, 1)),
    tab: own(tabGeometry(THREE)),
    ink: flat(THREE, own, INK),
    face: lit(THREE, own, FACE),
    hi: lit(THREE, own, BE.hi),
    shade: lit(THREE, own, 0xa9a9a9),
  };
}

/**
 * Pestaña de título con caja de cierre, título en tres trazos y caja de zoom. Origen en su esquina inferior izquierda.
 *
 * @param k kit.
 * @param w ancho de la pestaña.
 * @param mats material de la cara y de los cantos (se tiñen por fase).
 * @returns grupo de la pestaña.
 */
function buildTab(k: Kit, w: number, mats: [ThreeNs.Material, ThreeNs.Material]): ThreeNs.Group {
  const { THREE, unit } = k;
  const h = w / TAB_ASPECT;
  const g = new THREE.Group();
  const body = new THREE.Mesh(k.tab, mats);
  body.scale.set(w, h, TAB.d);
  body.position.z = -TAB.d / 2;
  g.add(body);
  const zf = TAB.d / 2;
  const box = h * 0.42;
  block(THREE, g, unit, k.ink, [box + 0.012, box + 0.012, 0.008], [0.05 * w + box / 2 + 0.01, h * 0.48, zf + 0.002]);
  block(THREE, g, unit, k.hi, [box, box, 0.012], [0.05 * w + box / 2 + 0.01, h * 0.48, zf + 0.004]);
  [0.42, 0.3, 0.36].forEach((len, i) => block(THREE, g, unit, k.ink, [len * w * 0.62, 0.012, 0.006], [0.2 * w + (len * w * 0.62) / 2, h * (0.68 - i * 0.2), zf + 0.003]));
  block(THREE, g, unit, k.ink, [box * 0.9 + 0.01, box * 0.9 + 0.01, 0.008], [0.74 * w, h * 0.48, zf + 0.002]);
  block(THREE, g, unit, k.hi, [box * 0.9, box * 0.9, 0.012], [0.74 * w, h * 0.48, zf + 0.004]);
  block(THREE, g, unit, k.ink, [box * 0.45, box * 0.45, 0.004], [0.74 * w + box * 0.12, h * 0.48 - box * 0.12, zf + 0.011]);
  return g;
}

/** Deskbar con su BeBox. */
export interface DeskParts {
  group: ThreeNs.Group;
  leds: ThreeNs.InstancedMesh;
  meter: ThreeNs.InstancedMesh;
  clock: ThreeNs.MeshBasicMaterial;
}

/**
 * Deskbar tumbada sobre el techo: losa biselada, bloque del menú Be, bandeja hundida con reloj e iconos, fila de LED de
 * Pulse, abrazadera que la ancla a la ventana-torre y una BeBox con dos columnas de luces.
 *
 * @param k kit.
 * @returns piezas de la Deskbar.
 */
export function buildDeskbar(k: Kit): DeskParts {
  const { THREE, own, unit } = k;
  const group = new THREE.Group();
  const zf = DESK.d / 2;
  const slab = new THREE.Mesh(own(bevelBox(THREE, DESK.w, DESK.h, DESK.d, 0.026)), k.face);
  slab.position.y = DESK.y + DESK.h / 2;
  group.add(slab);
  block(THREE, group, unit, k.ink, [DESK.w - 0.06, 0.006, 0.006], [0, DESK_TOP - 0.004, zf + 0.001]);
  block(THREE, group, unit, k.shade, [0.36, 0.2, 0.3], [0.26, DESK.y - 0.1, 0]);
  block(THREE, group, unit, k.shade, [0.36, 0.2, 0.3], [-0.5, DESK.y - 0.1, -0.12]);
  block(THREE, group, unit, lit(THREE, own, 0x7a7a7a), [DESK.w * 0.9, 0.02, DESK.d * 0.85], [0, DESK.y - 0.01, 0]);

  const beX = -DESK.w / 2 + 0.2;
  const beMenu = new THREE.Mesh(own(bevelBox(THREE, 0.36, DESK.h + 0.08, 0.14, 0.02)), k.hi);
  beMenu.position.set(beX, DESK.y + (DESK.h + 0.08) / 2 - 0.02, zf - 0.02);
  group.add(beMenu);
  const signMat = flat(THREE, own, BE.yellow, canPaintTex() ? { map: own(signTexture(THREE)), transparent: true, alphaTest: 0.3 } : {});
  const sign = new THREE.Mesh(own(new THREE.PlaneGeometry(1, 1)), signMat);
  sign.scale.set(0.3, 0.3 / 2.84, 1);
  sign.position.set(beX, DESK.y + DESK.h / 2 + 0.02, zf + 0.052);
  group.add(sign);
  if (!canPaintTex()) {
    block(THREE, group, unit, flat(THREE, own, BE.blue), [0.07, 0.07, 0.01], [beX - 0.05, DESK.y + DESK.h / 2 + 0.02, zf + 0.056]);
    block(THREE, group, unit, flat(THREE, own, BE.red), [0.05, 0.05, 0.01], [beX + 0.04, DESK.y + DESK.h / 2 + 0.01, zf + 0.056]);
  }

  // Cuna hundida donde se apoya la ventana y lista de equipos de la Deskbar sobre la franja delantera.
  const top = DESK_TOP + 0.003;
  block(THREE, group, unit, k.ink, [WIN.w + 0.1, 0.006, 0.24], [WIN.x, top, WIN.z]);
  block(THREE, group, unit, lit(THREE, own, 0xbebebe), [WIN.w + 0.08, 0.008, 0.22], [WIN.x, top, WIN.z]);
  const teams = [BE.yellow, 0x5d8fd0, BE.mint, 0xe0a77f];
  teams.forEach((c, i) => {
    const x = -0.34 + i * 0.27;
    block(THREE, group, unit, k.ink, [0.27, 0.01, 0.1], [x, top, zf - 0.08]);
    block(THREE, group, unit, k.hi, [0.26, 0.016, 0.09], [x, top + 0.002, zf - 0.08]);
    block(THREE, group, unit, flat(THREE, own, c), [0.05, 0.012, 0.05], [x - 0.08, top + 0.01, zf - 0.08]);
    block(THREE, group, unit, k.ink, [0.12 - (i % 2) * 0.03, 0.01, 0.014], [x + 0.03, top + 0.01, zf - 0.08]);
  });

  const trayX = -0.18;
  block(THREE, group, unit, k.ink, [0.46, 0.1, 0.01], [trayX, DESK.y + DESK.h / 2, zf + 0.002]);
  block(THREE, group, unit, lit(THREE, own, 0xc4c4c4), [0.44, 0.084, 0.012], [trayX, DESK.y + DESK.h / 2, zf + 0.004]);
  const clock = flat(THREE, own, BE.ledOn);
  for (let i = 0; i < 4; i += 1) block(THREE, group, unit, clock, [0.026, 0.044, 0.006], [trayX + 0.06 + i * 0.036 + (i > 1 ? 0.016 : 0), DESK.y + DESK.h / 2, zf + 0.012]);
  block(THREE, group, unit, flat(THREE, own, BE.ledOn), [0.008, 0.008, 0.006], [trayX + 0.13, DESK.y + DESK.h / 2 + 0.012, zf + 0.012]);
  block(THREE, group, unit, flat(THREE, own, BE.ledOn), [0.008, 0.008, 0.006], [trayX + 0.13, DESK.y + DESK.h / 2 - 0.012, zf + 0.012]);
  const trayIcons = [BE.yellow, 0x5d8fd0, BE.mint];
  trayIcons.forEach((c, i) => {
    block(THREE, group, unit, k.ink, [0.046, 0.046, 0.006], [trayX - 0.17 + i * 0.06, DESK.y + DESK.h / 2, zf + 0.009]);
    block(THREE, group, unit, flat(THREE, own, c), [0.036, 0.036, 0.008], [trayX - 0.17 + i * 0.06, DESK.y + DESK.h / 2, zf + 0.011]);
  });

  const leds = own(new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.05, 0.034, 0.016)), flat(THREE, own, 0xffffff), LEDS));
  leds.frustumCulled = false;
  const m4 = new THREE.Matrix4();
  const off = new THREE.Color(BE.ledOff);
  for (let i = 0; i < LEDS; i += 1) {
    leds.setMatrixAt(i, m4.makeTranslation(0.16 + i * 0.062, DESK.y + DESK.h / 2, zf + 0.008));
    leds.setColorAt(i, off);
  }
  group.add(leds);

  const bx = DESK.w / 2 - 0.17;
  const bz = -0.14;
  const box = new THREE.Mesh(own(bevelBox(THREE, 0.24, 0.66, 0.26, 0.018)), lit(THREE, own, 0x3d4047));
  box.position.set(bx, DESK_TOP + 0.33, bz);
  group.add(box);
  for (const sx of [-1, 1]) block(THREE, group, unit, k.ink, [0.05, 0.42, 0.01], [bx + sx * 0.04, DESK_TOP + 0.38, bz + 0.13]);
  block(THREE, group, unit, flat(THREE, own, BE.yellow), [0.18, 0.07, 0.01], [bx, DESK_TOP + 0.1, bz + 0.132]);
  block(THREE, group, unit, k.ink, [0.1, 0.012, 0.004], [bx + 0.02, DESK_TOP + 0.1, bz + 0.138]);
  block(THREE, group, unit, lit(THREE, own, 0x55585f), [0.2, 0.02, 0.24], [bx, DESK_TOP + 0.67, bz]);
  const meter = own(new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.034, 0.036, 0.012)), flat(THREE, own, 0xffffff), 2 * METER_ROWS));
  meter.frustumCulled = false;
  for (let c = 0; c < 2; c += 1) {
    for (let r = 0; r < METER_ROWS; r += 1) {
      meter.setMatrixAt(c * METER_ROWS + r, m4.makeTranslation(bx + (c ? 0.04 : -0.04), DESK_TOP + 0.2 + r * 0.05, bz + 0.138));
      meter.setColorAt(c * METER_ROWS + r, off);
    }
  }
  group.add(meter);
  return { group, leds, meter, clock };
}

/** Widget de la ventana que se desmonta en el fallo: cómo queda tendido sobre la Deskbar. */
export interface Piece {
  obj: ThreeNs.Object3D;
  /** Media altura al quedar tendido (eje que queda vertical). */
  lie: number;
  /** Punto de caída (x, z) en el espacio del conjunto. */
  land: [number, number];
  /** Si queda boca arriba (`rotation.x = -π/2`) o apoyado de pie (el paquete). */
  flat: boolean;
}

/** Ventana de instalación. */
export interface WinParts {
  rig: ThreeNs.Group;
  pieces: Piece[];
  tabMat: ThreeNs.MeshLambertMaterial;
  tabSide: ThreeNs.MeshLambertMaterial;
  client: ThreeNs.MeshLambertMaterial;
  bar: ThreeNs.InstancedMesh;
  ticks: ThreeNs.Mesh[];
  sel: ThreeNs.Mesh;
  brackets: ThreeNs.Group;
  thumb: ThreeNs.Mesh;
}

/** Punto de agarre de la pestaña (espacio del rig de la ventana). */
export const GRAB = { x: -WIN.w / 2 + TAB.w * 0.5, y: WIN.h + TAB.h * 0.55, z: TAB.d / 2 + 0.02 } as const;

/**
 * Paquete de SoftwareValet en 3D: caja gris biselada con cinta amarilla cruzada y etiqueta «Be».
 *
 * @param k kit.
 * @returns grupo del paquete (centrado).
 */
function buildPackage(k: Kit): ThreeNs.Group {
  const { THREE, own, unit } = k;
  const g = new THREE.Group();
  const s = 0.17;
  g.add(new THREE.Mesh(own(bevelBox(THREE, s, s, s, 0.014)), lit(THREE, own, 0xc9a35a)));
  const tape = lit(THREE, own, BE.yellow);
  block(THREE, g, unit, tape, [0.04, s + 0.004, s + 0.004], [0, 0, 0]);
  block(THREE, g, unit, tape, [s + 0.004, s + 0.004, 0.04], [0, 0, 0]);
  block(THREE, g, unit, k.hi, [0.07, 0.05, 0.006], [-0.035, -0.035, s / 2 + 0.003]);
  block(THREE, g, unit, k.ink, [0.04, 0.008, 0.004], [-0.04, -0.03, s / 2 + 0.007]);
  block(THREE, g, unit, k.ink, [0.03, 0.008, 0.004], [-0.045, -0.044, s / 2 + 0.007]);
  g.rotation.set(0.25, -0.45, 0);
  return g;
}

/**
 * Ventana de BeOS que se instala: marco de cuatro barras biseladas, placa trasera, área de cliente con paquete, lista de
 * archivos con marcas de verificado, fila de selección, barra de estado de bloques y botón, barra de desplazamiento,
 * asa de redimensionado, pestaña amarilla y esquinas de selección del Tracker.
 *
 * @param k kit.
 * @returns piezas de la ventana.
 */
export function buildWindow(k: Kit): WinParts {
  const { THREE, own, unit } = k;
  const rig = new THREE.Group();
  const { w: W, h: H, d: D, b: B } = WIN;
  const pieces: Piece[] = [];
  const add = (obj: ThreeNs.Object3D, lie: number, land: [number, number], isFlat = true): void => {
    rig.add(obj);
    pieces.push({ obj, lie, land, flat: isFlat });
  };

  const back = new THREE.Mesh(unit, k.shade);
  back.scale.set(W - 0.04, H - 0.04, 0.03);
  back.position.set(0, H / 2, -0.025);
  add(back, 0.015, [-0.2, -0.12]);
  const hBar = own(bevelBox(THREE, W, B, D, 0.016));
  const vBar = own(bevelBox(THREE, B, H - 2 * B, D, 0.016));
  const top = new THREE.Mesh(hBar, k.face);
  top.position.set(0, H - B / 2, 0);
  add(top, D / 2, [-0.42, 0.26]);
  const bottom = new THREE.Mesh(hBar, k.face);
  bottom.position.set(0, B / 2, 0);
  add(bottom, D / 2, [0.08, 0.24]);
  const left = new THREE.Mesh(vBar, k.face);
  left.position.set(-W / 2 + B / 2, H / 2, 0);
  add(left, D / 2, [-0.66, -0.06]);
  const right = new THREE.Mesh(vBar, k.face);
  right.position.set(W / 2 - B / 2, H / 2, 0);
  add(right, D / 2, [0.38, -0.02]);

  const clientMat = lit(THREE, own, BE.field);
  const client = new THREE.Mesh(unit, clientMat);
  client.scale.set(CLIENT_W, CLIENT_H, 0.014);
  client.position.set(CLIENT_X, H / 2, CLIENT_Z);
  const pane = new THREE.Group();
  pane.position.copy(client.position);
  client.position.set(0, 0, 0);
  pane.add(client);
  for (const sy of [-1, 1]) block(THREE, pane, unit, k.ink, [CLIENT_W + 0.014, 0.007, 0.016], [0, (sy * (CLIENT_H + 0.007)) / 2, 0]);
  for (const sx of [-1, 1]) block(THREE, pane, unit, k.ink, [0.007, CLIENT_H, 0.016], [(sx * (CLIENT_W + 0.007)) / 2, 0, 0]);
  const lineMat = flat(THREE, own, 0x2a2a2a);
  const tickMat = flat(THREE, own, BE.ledOn);
  const selMat = flat(THREE, own, 0xadbee2);
  const lx = -CLIENT_W / 2 + 0.3;
  const widths = [0.34, 0.26, 0.3, 0.2];
  const ticks: ThreeNs.Mesh[] = [];
  for (let i = 0; i < LINES; i += 1) {
    const y = lineY(i);
    block(THREE, pane, unit, lineMat, [widths[i], 0.02, 0.004], [lx + widths[i] / 2, y, 0.009]);
    block(THREE, pane, unit, lineMat, [0.03, 0.03, 0.004], [lx - 0.04, y, 0.009]);
    ticks.push(block(THREE, pane, unit, tickMat, [0.034, 0.034, 0.006], [lx - 0.04, y, 0.011]));
  }
  const sel = block(THREE, pane, unit, selMat, [0.46, 0.056, 0.002], [lx + 0.19, lineY(0), 0.008]);
  const trackW = CLIENT_W - 0.2;
  const trackX = -CLIENT_W / 2 + 0.03 + trackW / 2;
  const trackY = -CLIENT_H / 2 + 0.09;
  block(THREE, pane, unit, k.ink, [trackW + 0.012, 0.07, 0.004], [trackX, trackY, 0.008]);
  block(THREE, pane, unit, flat(THREE, own, 0xe6e6e6), [trackW, 0.058, 0.006], [trackX, trackY, 0.009]);
  block(THREE, pane, unit, lineMat, [0.24, 0.016, 0.004], [-CLIENT_W / 2 + 0.03 + 0.12, trackY + 0.065, 0.009]);
  const segW = (trackW - 0.01) / SEGS;
  const bar = own(new THREE.InstancedMesh(own(new THREE.BoxGeometry(segW - 0.008, 0.044, 0.008)), flat(THREE, own, 0xffffff), SEGS));
  bar.frustumCulled = false;
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < SEGS; i += 1) bar.setMatrixAt(i, m4.makeTranslation(trackX - trackW / 2 + 0.005 + segW * (i + 0.5), trackY, 0.014));
  pane.add(bar);
  const btnX = CLIENT_W / 2 - 0.08;
  block(THREE, pane, unit, k.ink, [0.13, 0.07, 0.01], [btnX, trackY, 0.01]);
  block(THREE, pane, unit, k.face, [0.118, 0.058, 0.016], [btnX, trackY, 0.012]);
  block(THREE, pane, unit, k.ink, [0.06, 0.012, 0.004], [btnX, trackY, 0.021]);
  add(pane, 0.012, [-0.02, 0.06]);

  const pkg = buildPackage(k);
  pkg.position.set(-CLIENT_W / 2 + 0.14 + CLIENT_X, H / 2 + 0.1, CLIENT_Z + 0.1);
  add(pkg, 0.085, [-0.5, 0.18], false);

  const scroll = new THREE.Group();
  scroll.position.set(W / 2 - B - SCROLL_W / 2, H / 2, CLIENT_Z);
  block(THREE, scroll, unit, lit(THREE, own, 0xc2c2c2), [SCROLL_W - 0.006, CLIENT_H, 0.016], [0, 0, 0]);
  for (const sy of [-1, 1]) block(THREE, scroll, unit, k.face, [SCROLL_W - 0.012, 0.05, 0.026], [0, sy * (CLIENT_H / 2 - 0.03), 0.004]);
  const thumb = block(THREE, scroll, unit, lit(THREE, own, 0x8d8d8d), [SCROLL_W - 0.02, 0.14, 0.026], [0, 0.08, 0.004]);
  add(scroll, 0.013, [0.22, -0.16]);

  const grip = new THREE.Group();
  grip.position.set(W / 2 - 0.035, 0.035, D / 2 + 0.004);
  block(THREE, grip, unit, k.hi, [0.05, 0.05, 0.01], [0, 0, 0]);
  for (let i = 0; i < 3; i += 1) block(THREE, grip, unit, k.ink, [0.008, 0.008, 0.006], [0.014 - i * 0.012, -0.014 + i * 0.012, 0.007]);
  add(grip, 0.005, [0.5, 0.2]);

  const tabMat = lit(THREE, own, BE.yellow);
  const tabSide = lit(THREE, own, BE.yellowLo);
  const tab = buildTab(k, TAB.w, [tabMat, tabSide]);
  tab.position.set(-W / 2, H - 0.004, 0);
  add(tab, TAB.d / 2, [-0.18, 0.3]);

  const brackets = new THREE.Group();
  const arm = 0.16;
  const tk = 0.016;
  const bw = W + 0.12;
  const bh = H + TAB.h + 0.12;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cx = (sx * bw) / 2;
      const cy = bh / 2 + (sy * bh) / 2 - 0.06;
      block(THREE, brackets, unit, flat(THREE, own, BE.blue), [arm, tk, tk], [cx - (sx * arm) / 2, cy, D / 2 + 0.03]);
      block(THREE, brackets, unit, flat(THREE, own, BE.blue), [tk, arm, tk], [cx, cy - (sy * arm) / 2, D / 2 + 0.03]);
    }
  }
  rig.add(brackets);
  return { rig, pieces, tabMat, tabSide, client: clientMat, bar, ticks, sel, brackets, thumb };
}

/** Applet Workspaces. */
export interface WsParts {
  group: ThreeNs.Group;
  cells: ThreeNs.MeshBasicMaterial[];
  arrived: ThreeNs.Group;
  tabMat: ThreeNs.MeshLambertMaterial;
  /** Centro de la celda de destino (espacio del grupo). */
  target: ThreeNs.Vector3;
  /** Escala de la ventana al caber en la celda. */
  fit: number;
  /** Tamaño de una celda. */
  cell: { w: number; h: number };
}

/**
 * Applet Workspaces de BeOS: ventana con pestaña y rejilla de 3 × 3 escritorios azules, con miniaturas de ventanas en
 * algunos. La celda de destino guarda una miniatura oculta que aparece cuando la ventana llega.
 *
 * @param k kit.
 * @returns piezas del applet.
 */
export function buildWorkspaces(k: Kit): WsParts {
  const { THREE, own, unit } = k;
  const group = new THREE.Group();
  group.position.set(WS.x, WS.y, WS.z);
  group.rotation.x = WS.tilt;
  const d = 0.07;
  group.add(new THREE.Mesh(own(bevelBox(THREE, WS.w, WS.h, d, 0.018)), k.face));
  const tabMat = lit(THREE, own, BE.yellow);
  const tab = buildTab(k, 0.56, [tabMat, lit(THREE, own, BE.yellowLo)]);
  tab.position.set(-WS.w / 2, WS.h / 2 - 0.004, 0);
  group.add(tab);
  const gw = WS.w - 0.1;
  const gh = WS.h - 0.1;
  block(THREE, group, unit, k.ink, [gw, gh, 0.01], [0, 0, d / 2]);
  const cw = gw / 3;
  const ch = gh / 3;
  const cells: ThreeNs.MeshBasicMaterial[] = [];
  const miniFrame = flat(THREE, own, BE.face);
  const miniTab = flat(THREE, own, BE.yellow);
  const minis: Record<number, [number, number, number][]> = { 0: [[-0.04, 0.01, 0.5]], 2: [[0.03, -0.02, 0.45], [-0.05, 0.03, 0.35]], 4: [[0, 0, 0.55]], 7: [[0.02, 0.01, 0.4]], 8: [[-0.03, -0.01, 0.3]] };
  let target = new THREE.Vector3();
  const arrived = new THREE.Group();
  for (let i = 0; i < 9; i += 1) {
    const cx = -gw / 2 + cw * ((i % 3) + 0.5);
    const cy = gh / 2 - ch * (Math.floor(i / 3) + 0.5);
    const mat = flat(THREE, own, BE.desk);
    cells.push(mat);
    block(THREE, group, unit, mat, [cw - 0.014, ch - 0.014, 0.012], [cx, cy, d / 2 + 0.002]);
    for (const [mx, my, ms] of minis[i] ?? []) {
      block(THREE, group, unit, miniFrame, [cw * ms, ch * ms * 0.8, 0.008], [cx + mx, cy + my, d / 2 + 0.01]);
      block(THREE, group, unit, miniTab, [cw * ms * 0.45, ch * 0.1, 0.008], [cx + mx - cw * ms * 0.27, cy + my + ch * ms * 0.45, d / 2 + 0.01]);
    }
    if (i === WS_TARGET) {
      target = new THREE.Vector3(cx, cy, d / 2 + 0.02);
      arrived.position.copy(target);
      block(THREE, arrived, unit, miniFrame, [cw * 0.62, ch * 0.5, 0.01], [0, -0.01, 0]);
      block(THREE, arrived, unit, flat(THREE, own, BE.field), [cw * 0.48, ch * 0.32, 0.012], [0, -0.016, 0.001]);
      block(THREE, arrived, unit, miniTab, [cw * 0.3, ch * 0.12, 0.01], [-cw * 0.16, ch * 0.21, 0]);
      arrived.visible = false;
      group.add(arrived);
    }
  }
  return { group, cells, arrived, tabMat, target, fit: (cw * 0.62) / WIN.w, cell: { w: cw, h: ch } };
}

/** Puntero de BeOS: flecha negra con contorno blanco y onda amarilla de clic. */
export interface PointerParts {
  group: ThreeNs.Group;
  ring: ThreeNs.Mesh;
  ringMat: ThreeNs.MeshBasicMaterial;
}

/**
 * Puntero que arrastra la ventana por su pestaña.
 *
 * @param k kit.
 * @returns puntero y onda de clic.
 */
export function buildPointer(k: Kit): PointerParts {
  const { THREE, own } = k;
  const geo = own(arrowGeometry(THREE, 0.1));
  const group = new THREE.Group();
  const rim = new THREE.Mesh(geo, flat(THREE, own, BE.white));
  rim.scale.set(1.16, 1.12, 0.7);
  rim.position.set(-0.04, 0.04, -0.05);
  group.add(rim, new THREE.Mesh(geo, k.ink));
  group.scale.setScalar(0.3);
  const ringMat = flat(THREE, own, BE.yellow, { transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(own(new THREE.RingGeometry(0.1, 0.13, 28)), ringMat);
  ring.visible = false;
  return { group, ring, ringMat };
}

/** Hilo de cuentas que une la ventana con su escritorio. */
export interface ThreadParts {
  line: ThreeNs.Line;
  lineMat: ThreeNs.LineBasicMaterial;
  pos: ThreeNs.BufferAttribute;
  beads: ThreeNs.InstancedMesh;
}

/**
 * Hilo de BeOS («un hilo por tarea»): línea curva y cuentas que la recorren.
 *
 * @param k kit.
 * @returns línea y cuentas.
 */
export function buildThread(k: Kit): ThreadParts {
  const { THREE, own } = k;
  const geo = own(new THREE.BufferGeometry());
  const pos = new THREE.BufferAttribute(new Float32Array(THREAD_PTS * 3), 3);
  geo.setAttribute('position', pos);
  const lineMat = own(new THREE.LineBasicMaterial({ color: BE.yellowHi }));
  const line = new THREE.Line(geo, lineMat);
  line.frustumCulled = false;
  const beads = own(new THREE.InstancedMesh(own(new THREE.OctahedronGeometry(0.035)), flat(THREE, own, 0xffffff), BEADS));
  beads.frustumCulled = false;
  const c = new THREE.Color(BE.yellow);
  for (let i = 0; i < BEADS; i += 1) beads.setColorAt(i, c);
  return { line, lineMat, pos, beads };
}

/**
 * Siluetas de arrastre: contornos de la ventana que quedan atrás mientras se arrastra.
 *
 * @param k kit.
 * @returns contornos (cada uno con material propio para desvanecerse).
 */
export function buildGhosts(k: Kit): ThreeNs.LineSegments[] {
  const { THREE, own } = k;
  const { w: W, h: H } = WIN;
  const tw = TAB.w;
  const th = TAB.h;
  const pts = [
    -W / 2, 0, 0, W / 2, 0, 0, W / 2, 0, 0, W / 2, H, 0, W / 2, H, 0, -W / 2, H, 0, -W / 2, H, 0, -W / 2, 0, 0,
    -W / 2, H, 0, -W / 2, H + th * 0.78, 0, -W / 2, H + th * 0.78, 0, -W / 2 + tw * 0.08, H + th, 0,
    -W / 2 + tw * 0.08, H + th, 0, -W / 2 + tw * 0.86, H + th, 0, -W / 2 + tw * 0.86, H + th, 0, -W / 2 + tw, H, 0,
  ];
  const geo = own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return Array.from({ length: GHOSTS }, () => {
    const g = new THREE.LineSegments(geo, own(new THREE.LineBasicMaterial({ color: BE.black, transparent: true, opacity: 0 })));
    g.visible = false;
    return g;
  });
}

/**
 * Alerta del Debugger de BeOS: caja gris con la franja lateral rayada, octógono rojo de parada con aspa, tres líneas de
 * texto y los botones «Debug» (por defecto, con doble borde) y «OK».
 *
 * @param k kit.
 * @returns grupo de la alerta (centrado).
 */
export function buildAlert(k: Kit): ThreeNs.Group {
  const { THREE, own, unit } = k;
  const g = new THREE.Group();
  const w = 0.82;
  const h = 0.46;
  const d = 0.06;
  const zf = d / 2;
  g.add(new THREE.Mesh(own(bevelBox(THREE, w, h, d, 0.016)), k.face));
  block(THREE, g, unit, k.ink, [w + 0.012, h + 0.012, d - 0.01], [0, 0, 0]);
  const red = flat(THREE, own, BE.red);
  block(THREE, g, unit, red, [w - 0.04, 0.06, 0.006], [0, h / 2 - 0.05, zf + 0.002]);
  block(THREE, g, unit, k.ink, [0.04, 0.04, 0.006], [-w / 2 + 0.06, h / 2 - 0.05, zf + 0.005]);
  block(THREE, g, unit, flat(THREE, own, BE.white), [0.26, 0.012, 0.004], [-w / 2 + 0.24, h / 2 - 0.05, zf + 0.006]);
  const stripe = flat(THREE, own, 0xa6a6a6);
  block(THREE, g, unit, stripe, [0.16, h - 0.12, 0.004], [-w / 2 + 0.1, -0.04, zf + 0.002]);
  for (let i = 0; i < 6; i += 1) block(THREE, g, unit, flat(THREE, own, 0x8b8b8b), [0.16, 0.012, 0.004], [-w / 2 + 0.1, h / 2 - 0.13 - i * 0.05, zf + 0.004]);
  const oct = own(new THREE.CylinderGeometry(1, 1, 1, 8));
  const rim = new THREE.Mesh(oct, k.ink);
  rim.rotation.set(Math.PI / 2, Math.PI / 8, 0);
  rim.scale.set(0.105, 0.02, 0.105);
  rim.position.set(-w / 2 + 0.13, 0.02, zf + 0.012);
  const stop = new THREE.Mesh(oct, flat(THREE, own, BE.redHi));
  stop.rotation.copy(rim.rotation);
  stop.scale.set(0.09, 0.024, 0.09);
  stop.position.set(-w / 2 + 0.13, 0.02, zf + 0.016);
  g.add(rim, stop);
  const white = flat(THREE, own, BE.white);
  for (const a of [-1, 1]) {
    const bar = block(THREE, g, unit, white, [0.11, 0.022, 0.006], [-w / 2 + 0.13, 0.02, zf + 0.03]);
    bar.rotation.z = (a * Math.PI) / 4;
  }
  [0.4, 0.32, 0.22].forEach((len, i) => block(THREE, g, unit, flat(THREE, own, 0x2a2a2a), [len, 0.02, 0.004], [-w / 2 + 0.28 + len / 2, 0.1 - i * 0.06, zf + 0.003]));
  const btn = (x: number, isDefault: boolean): void => {
    const bw = 0.16;
    if (isDefault) block(THREE, g, unit, k.ink, [bw + 0.03, 0.1, 0.006], [x, -h / 2 + 0.08, zf + 0.002]);
    block(THREE, g, unit, isDefault ? flat(THREE, own, BE.yellow) : k.hi, [bw + 0.012, 0.082, 0.008], [x, -h / 2 + 0.08, zf + 0.005]);
    block(THREE, g, unit, k.face, [bw, 0.07, 0.012], [x, -h / 2 + 0.08, zf + 0.008]);
    block(THREE, g, unit, k.ink, [bw * 0.5, 0.014, 0.004], [x, -h / 2 + 0.08, zf + 0.016]);
  };
  btn(w / 2 - 0.13, false);
  btn(w / 2 - 0.33, true);
  return g;
}

/** Marco que se expande al cambiar de escritorio. */
export interface ZoomRect {
  group: ThreeNs.Group;
  mat: ThreeNs.MeshBasicMaterial;
}

/**
 * Marcos de cambio de escritorio: contornos del tamaño de una celda que salen de ella a saltos y se desvanecen.
 *
 * @param k kit.
 * @param w ancho de la celda.
 * @param h alto de la celda.
 * @returns marcos ocultos, cada uno con material propio.
 */
export function buildZoomRects(k: Kit, w: number, h: number): ZoomRect[] {
  const { THREE, own, unit } = k;
  return Array.from({ length: ZOOM_RECTS }, (_v, i) => {
    const group = new THREE.Group();
    const mat = flat(THREE, own, i % 2 ? BE.mint : BE.yellow, { transparent: true, opacity: 0, depthWrite: false });
    const t = 0.014;
    for (const sy of [-1, 1]) block(THREE, group, unit, mat, [w + t, t, t], [0, (sy * h) / 2, 0]);
    for (const sx of [-1, 1]) block(THREE, group, unit, mat, [t, h + t, t], [(sx * w) / 2, 0, 0]);
    group.visible = false;
    return { group, mat };
  });
}

/** Partículas: pestañas de confeti (éxito) y píxeles de humo gris (fallo). */
export interface FxParts {
  confetti: ThreeNs.InstancedMesh;
  smoke: ThreeNs.InstancedMesh;
}

/**
 * Partículas instanciadas del desenlace.
 *
 * @param k kit.
 * @returns confeti de pestañas y humo de píxeles.
 */
export function buildFx(k: Kit): FxParts {
  const { THREE, own } = k;
  const confetti = own(new THREE.InstancedMesh(k.tab, flat(THREE, own, 0xffffff, { side: THREE.DoubleSide }), CONFETTI));
  confetti.frustumCulled = false;
  confetti.visible = false;
  const smoke = own(new THREE.InstancedMesh(k.unit, lit(THREE, own, 0xffffff), SMOKE));
  smoke.frustumCulled = false;
  smoke.visible = false;
  return { confetti, smoke };
}
