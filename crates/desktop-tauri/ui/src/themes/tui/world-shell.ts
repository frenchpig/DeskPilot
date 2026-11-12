/**
 * Shell raíz y marcos de proyecto del Mundo TUI. El shell es un gestor de archivos a dos paneles (estilo Midnight
 * Commander) sobre un pedestal escalonado: listados que se desplazan, fila seleccionada, cursor de la línea de
 * órdenes, giro en la barra de menú, ecualizador de CPU, dos ventanas tmux de registros y una antena-cursor.
 * Cada proyecto lleva una ventana tmux con listado vivo y un perímetro de caja con esquinas. Las animaciones se
 * registran en `world-live` y las mueve `createTuiFx`; todo el color sale de un tinte común que vira a rojo en fallo.
 */
import type * as ThreeNs from 'three';
import { addTuiAnim, blinkOn, resetTuiAnims, type TuiLive } from './world-live.ts';
import { TUI_WORLD } from './world-palette.ts';
import {
  LIST_FILES, LIST_L, LIST_R, LIST_ROW, PROJ_LIST, PROJ_PX_H, PROJ_PX_W, WIN_H, WIN_W,
  listTexture, projectTexture, spinnerTexture, windowTexture,
} from './world-shell-tex.ts';

type Three = typeof ThreeNs;
type Own = <T extends { dispose(): void }>(o: T) => T;

/** Píxeles por unidad de mundo de las texturas del shell. */
const S = 288;
/** Profundidad de la losa de proyecto (la fija `unix/layout.ts`). */
const PROJ_D = 1.5;
const WIN_Y = 1.4;
const WIN_Z = -0.2;
const CPU_CELLS = 28;

/** Lista con su material y textura de desplazamiento. */
interface ListMat {
  mat: ThreeNs.MeshBasicMaterial;
  tex: ThreeNs.CanvasTexture;
}

/** Recursos compartidos del shell y los marcos; viven lo que la escena. */
export interface TuiKit {
  unit: ThreeNs.BoxGeometry;
  plane: ThreeNs.PlaneGeometry;
  edges: ThreeNs.EdgesGeometry;
  /** Materiales que reciben el tinte común (verde ↔ rojo de fallo). */
  tint: Array<{ color: ThreeNs.Color }>;
  dark: ThreeNs.MeshBasicMaterial;
  glow: ThreeNs.MeshBasicMaterial;
  glowSoft: ThreeNs.MeshBasicMaterial;
  line: ThreeNs.LineBasicMaterial;
  win: ThreeNs.MeshBasicMaterial;
  cmdX: number;
  spin: ThreeNs.MeshBasicMaterial;
  spinTex: ThreeNs.CanvasTexture;
  filesL: ListMat;
  filesR: ListMat;
  logA: ListMat;
  logB: ListMat;
  proj: ThreeNs.MeshBasicMaterial;
  projPool: ListMat[];
  projUsed: number;
  own: Own;
  three: Three;
}

/** Material con mapa que recibe tinte. */
function mapMat(THREE: Three, own: Own, kit: Pick<TuiKit, 'tint'>, tex: ThreeNs.Texture): ThreeNs.MeshBasicMaterial {
  const mat = own(new THREE.MeshBasicMaterial({ map: own(tex), color: 0xffffff }));
  kit.tint.push(mat);
  return mat;
}

/** Listado desplazable con su textura propia (`kind`, ancho en px, alto visible en px). */
function listMat(THREE: Three, own: Own, kit: Pick<TuiKit, 'tint'>, kind: 'files' | 'log', w: number, h: number): ListMat {
  const tex = own(listTexture(THREE, kind, w));
  tex.repeat.set(1, h / LIST_ROW / LIST_FILES);
  return { mat: mapMat(THREE, own, kit, tex), tex };
}

/**
 * Crea los recursos compartidos (texturas, geometrías y materiales) del shell y los marcos.
 *
 * @param THREE módulo three.
 * @param own registra en la escena para liberar al cerrarla.
 */
export function createTuiKit(THREE: Three, own: Own): TuiKit {
  const tint: Array<{ color: ThreeNs.Color }> = [];
  const unit = own(new THREE.BoxGeometry(1, 1, 1));
  const glowMat = (opacity: number): ThreeNs.MeshBasicMaterial => {
    const m = own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
    tint.push(m);
    return m;
  };
  const line = own(new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }));
  tint.push(line);
  const { tex, cmdX } = windowTexture(THREE);
  const spinTex = own(spinnerTexture(THREE));
  spinTex.repeat.x = 0.25;
  const kit: TuiKit = {
    unit,
    plane: own(new THREE.PlaneGeometry(1, 1)),
    edges: own(new THREE.EdgesGeometry(unit)),
    tint,
    dark: own(new THREE.MeshBasicMaterial({ color: 0x050805 })),
    glow: glowMat(0.85),
    glowSoft: glowMat(0.22),
    line,
    win: null as unknown as ThreeNs.MeshBasicMaterial,
    cmdX,
    spin: own(new THREE.MeshBasicMaterial({ map: spinTex, transparent: true })),
    spinTex,
    filesL: null as unknown as ListMat,
    filesR: null as unknown as ListMat,
    logA: null as unknown as ListMat,
    logB: null as unknown as ListMat,
    proj: null as unknown as ThreeNs.MeshBasicMaterial,
    projPool: [],
    projUsed: 0,
    own,
    three: THREE,
  };
  kit.win = mapMat(THREE, own, kit, tex);
  kit.filesL = listMat(THREE, own, kit, 'files', LIST_L.w, LIST_L.h);
  kit.filesR = listMat(THREE, own, kit, 'files', LIST_R.w, LIST_R.h);
  kit.logA = listMat(THREE, own, kit, 'log', 250, 300);
  kit.logB = listMat(THREE, own, kit, 'log', 250, 300);
  kit.proj = mapMat(THREE, own, kit, projectTexture(THREE));
  return kit;
}

/** Desplaza un listado repetible: `row` filas desde arriba, anclado al borde superior del visor. */
function scrollTo(l: ListMat, row: number): void {
  l.tex.offset.y = 1 - l.tex.repeat.y - (Math.floor(row) % LIST_FILES) / LIST_FILES;
}

/** Caja unitaria colocada y escalada. */
function box(THREE: Three, kit: TuiKit, parent: ThreeNs.Object3D, mat: ThreeNs.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number): ThreeNs.Mesh {
  const m = new THREE.Mesh(kit.unit, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/** Plano con su material sobre el rectángulo `r` (px) de una textura de `pw`x`ph` píxeles, centrada en el origen del padre. */
function planeOn(THREE: Three, kit: TuiKit, parent: ThreeNs.Object3D, mat: ThreeNs.Material, r: { x: number; y: number; w: number; h: number }, pw: number, ph: number, k: number, cy: number, z: number): ThreeNs.Mesh {
  const m = new THREE.Mesh(kit.plane, mat);
  m.scale.set((r.w / k), (r.h / k), 1);
  m.position.set((r.x + r.w / 2 - pw / 2) / k, cy + (ph / 2 - r.y - r.h / 2) / k, z);
  parent.add(m);
  return m;
}

/** Pedestal escalonado con filetes luminosos en el canto frontal de cada escalón. */
function buildPlinth(THREE: Three, kit: TuiKit, g: ThreeNs.Object3D, bodyMat: ThreeNs.Material): void {
  const steps: Array<[number, number, number]> = [[3.6, 1.8, 0.05], [3.2, 1.45, 0.13], [2.9, 1.1, 0.21]];
  for (const [w, d, y] of steps) {
    box(THREE, kit, g, bodyMat, w, 0.08, d, 0, y, -0.75 + d / 2);
    box(THREE, kit, g, kit.glow, w, 0.014, 0.022, 0, y + 0.047, -0.75 + d);
  }
  box(THREE, kit, g, bodyMat, 1.1, 0.12, 0.3, 0, 0.3, WIN_Z);
}

/** Ventana principal: marco, pantalla, listados vivos, fila seleccionada, cursor de órdenes y giro del menú. */
function buildWindow(THREE: Three, kit: TuiKit, g: ThreeNs.Object3D, bodyMat: ThreeNs.Material): void {
  const frameZ = WIN_Z + 0.1;
  box(THREE, kit, g, bodyMat, WIN_W + 0.1, WIN_H + 0.1, 0.2, 0, WIN_Y, WIN_Z);
  const edge = new THREE.LineSegments(kit.edges, kit.line);
  edge.scale.set(WIN_W + 0.12, WIN_H + 0.12, 0.22);
  edge.position.set(0, WIN_Y, WIN_Z);
  g.add(edge);
  const screen = new THREE.Mesh(kit.plane, kit.win);
  screen.scale.set(WIN_W, WIN_H, 1);
  screen.position.set(0, WIN_Y, frameZ + 0.002);
  g.add(screen);
  const pw = WIN_W * S;
  const ph = WIN_H * S;
  const lists: Array<[typeof LIST_L, ListMat]> = [[LIST_L, kit.filesL], [LIST_R, kit.filesR]];
  const sels = lists.map(([r, l]) => {
    planeOn(THREE, kit, g, l.mat, r, pw, ph, S, WIN_Y, frameZ + 0.004);
    const sel = planeOn(THREE, kit, g, kit.glowSoft, { ...r, h: LIST_ROW }, pw, ph, S, WIN_Y, frameZ + 0.006);
    return { sel, r };
  });
  const cmd = new THREE.Mesh(kit.plane, kit.glow);
  cmd.scale.set(13 / S, 22 / S, 1);
  cmd.position.set((kit.cmdX + 7 - pw / 2) / S, WIN_Y + (ph / 2 - 517) / S, frameZ + 0.006);
  g.add(cmd);
  planeOn(THREE, kit, g, kit.spin, { x: pw - 34, y: 6, w: 28, h: 28 }, pw, ph, S, WIN_Y, frameZ + 0.006);
  let acc = 0;
  addTuiAnim((l) => {
    acc += l.calm ? 0 : l.dt * (l.error > 0.5 ? 0.3 : 2 + l.busy * 4);
    scrollTo(kit.filesL, acc);
    scrollTo(kit.filesR, acc * 0.6 + 7);
    sels.forEach(({ sel, r }, i) => {
      const row = l.calm ? 3 : Math.floor(l.t * (1.3 + i * 0.5) + i * 4) % 18;
      sel.position.y = WIN_Y + (ph / 2 - r.y - LIST_ROW * (row + 0.5)) / S;
    });
    cmd.visible = blinkOn(l.t, l.calm);
    kit.spinTex.offset.x = (l.calm ? 0 : Math.floor(l.t * 8) % 4) * 0.25;
  });
}

/** Coronación: ecualizador de CPU sobre la ventana y antena-cursor parpadeante. */
function buildCrown(THREE: Three, kit: TuiKit, g: ThreeNs.Object3D): void {
  const top = WIN_Y + WIN_H / 2 + 0.08;
  const cells = new THREE.InstancedMesh(kit.unit, kit.glow, CPU_CELLS);
  cells.frustumCulled = false;
  g.add(cells);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const mast = box(THREE, kit, g, kit.glow, 0.12, 0.62, 0.12, WIN_W / 2 - 0.1, top + 0.37, WIN_Z);
  addTuiAnim((l) => {
    for (let i = 0; i < CPU_CELLS; i += 1) {
      const wave = 0.5 + 0.5 * Math.sin(Math.floor(l.t * 4) * 0.9 + i * 1.7) * Math.sin(Math.floor(l.t * 4) * 0.37 + i * 0.6);
      const level = l.calm ? 0.5 : l.error > 0.5 ? 0.08 : wave * (0.6 + l.busy * 0.6);
      const h = 0.06 + Math.floor(level * 8) * 0.05;
      cells.setMatrixAt(i, m4.compose(pos.set(-1.17 + i * 0.09, top + h / 2, WIN_Z), quat, scl.set(0.07, h, 0.07)));
    }
    cells.instanceMatrix.needsUpdate = true;
    mast.visible = blinkOn(l.t, l.calm, 1.1);
  });
}

/** Dos ventanas tmux de registros a los lados del shell, giradas hacia el centro. */
function buildWings(THREE: Three, kit: TuiKit, g: ThreeNs.Object3D, bodyMat: ThreeNs.Material): void {
  const wings: Array<[number, ListMat]> = [[-1, kit.logA], [1, kit.logB]];
  wings.forEach(([side, log], i) => {
    const wing = new THREE.Group();
    wing.position.set(side * 2.2, 0.8, 0.2);
    wing.rotation.y = -side * 0.5;
    g.add(wing);
    box(THREE, kit, wing, bodyMat, 1.0, 1.3, 0.1, 0, 0.55, 0);
    const edge = new THREE.LineSegments(kit.edges, kit.line);
    edge.scale.set(1.02, 1.32, 0.12);
    edge.position.set(0, 0.55, 0);
    wing.add(edge);
    box(THREE, kit, wing, kit.glow, 0.94, 0.08, 0.01, 0, 1.12, 0.056);
    const screen = new THREE.Mesh(kit.plane, log.mat);
    screen.scale.set(250 / S, 300 / S, 1);
    screen.position.set(0, 0.5, 0.056);
    wing.add(screen);
    let acc = i * 5;
    addTuiAnim((l) => {
      acc += l.calm || l.error > 0.5 ? 0 : l.dt * (2.5 + l.busy * 3);
      scrollTo(log, acc);
    });
  });
}

/**
 * Monta el shell raíz.
 *
 * @param kit recursos compartidos.
 * @param bodyMat material de los volúmenes; `accentMat` fija el tinte base.
 * @param x posición del shell en el suelo.
 * @param z posición del shell en el suelo.
 */
export function buildShell(THREE: Three, parent: ThreeNs.Object3D, kit: TuiKit, bodyMat: ThreeNs.Material, accentMat: ThreeNs.Material, x: number, z: number): void {
  resetTuiAnims();
  kit.projUsed = 0;
  const base = (accentMat as ThreeNs.MeshBasicMaterial).color.clone();
  const errCol = new THREE.Color(TUI_WORLD.moodAccent.error);
  const col = new THREE.Color();
  addTuiAnim((l: TuiLive) => {
    col.copy(base).lerp(errCol, l.error);
    for (const m of kit.tint) m.color.copy(col);
  });
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  parent.add(g);
  buildPlinth(THREE, kit, g, bodyMat);
  buildWindow(THREE, kit, g, bodyMat);
  buildCrown(THREE, kit, g);
  buildWings(THREE, kit, g, bodyMat);
}

/** Obtiene (o crea) un listado de proyecto del pool; el pool se reinicia al reconstruir el shell. */
function poolList(kit: TuiKit): ListMat {
  if (!kit.projPool[kit.projUsed]) kit.projPool[kit.projUsed] = listMat(kit.three, kit.own, kit, 'files', PROJ_LIST.w, PROJ_LIST.h);
  const l = kit.projPool[kit.projUsed];
  kit.projUsed += 1;
  return l;
}

/** Perímetro de caja de una losa: cuatro filetes y cuatro postes de esquina. */
function buildPerimeter(THREE: Three, kit: TuiKit, parent: ThreeNs.Object3D, x: number, z: number, w: number): void {
  const hx = w / 2 - 0.04;
  const hz = PROJ_D / 2 - 0.04;
  for (const s of [-1, 1]) {
    box(THREE, kit, parent, kit.glow, w - 0.2, 0.016, 0.03, x, 0.14, z + s * hz);
    box(THREE, kit, parent, kit.glow, 0.03, 0.016, PROJ_D - 0.2, x + s * hx, 0.14, z);
    for (const t of [-1, 1]) box(THREE, kit, parent, kit.glow, 0.1, 0.2, 0.1, x + s * hx, 0.2, z + t * hz);
  }
}

/**
 * Marco de proyecto: ventanas tmux con listado vivo, selección y scrollbar, y el perímetro de la losa.
 *
 * @param w anchura de la losa del proyecto.
 */
export function buildProject(THREE: Three, parent: ThreeNs.Object3D, kit: TuiKit, bodyMat: ThreeNs.Material, x: number, z: number, w: number): void {
  buildPerimeter(THREE, kit, parent, x, z, w);
  const n = Math.max(1, Math.round(w / 2.4));
  const pitch = w / n;
  const pw = Math.min(2.0, Math.max(1.2, pitch - 0.25));
  const ph = (pw * PROJ_PX_H) / PROJ_PX_W;
  const k = PROJ_PX_W / pw;
  for (let i = 0; i < n; i += 1) {
    const wx = x + (i - (n - 1) / 2) * pitch;
    const win = new THREE.Group();
    win.position.set(wx, 0.26 + ph / 2, z - 0.1);
    parent.add(win);
    box(THREE, kit, win, bodyMat, 0.5, 0.2, 0.14, 0, -ph / 2 - 0.04, 0);
    box(THREE, kit, win, bodyMat, pw + 0.06, ph + 0.06, 0.08, 0, 0, 0);
    const edge = new THREE.LineSegments(kit.edges, kit.line);
    edge.scale.set(pw + 0.08, ph + 0.08, 0.1);
    win.add(edge);
    const screen = new THREE.Mesh(kit.plane, kit.proj);
    screen.scale.set(pw, ph, 1);
    screen.position.z = 0.042;
    win.add(screen);
    const list = poolList(kit);
    planeOn(THREE, kit, win, list.mat, PROJ_LIST, PROJ_PX_W, PROJ_PX_H, k, 0, 0.044);
    const sel = planeOn(THREE, kit, win, kit.glowSoft, { ...PROJ_LIST, h: LIST_ROW }, PROJ_PX_W, PROJ_PX_H, k, 0, 0.046);
    const thumb = box(THREE, kit, win, kit.glow, 0.025, ph * 0.18, 0.006, pw / 2 - 0.045, 0, 0.048);
    const rows = Math.floor(PROJ_LIST.h / LIST_ROW);
    let acc = i * 9 + x;
    addTuiAnim((l) => {
      acc += l.calm || l.error > 0.5 ? 0 : l.dt * (0.8 + l.busy * 2.4);
      scrollTo(list, acc);
      const row = l.calm ? 2 : Math.floor(l.t * 0.9 + i * 3 + x) % rows;
      sel.position.y = (PROJ_PX_H / 2 - PROJ_LIST.y - LIST_ROW * (row + 0.5)) / k;
      thumb.position.y = ph * 0.4 - ((acc / LIST_FILES) % 1) * ph * 0.7;
    });
  }
}
