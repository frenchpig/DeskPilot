/**
 * Paisaje FSN en WebGL: suelo cuadriculado oscuro, proyectos como losas, sesiones como torres azules unidas por cables
 * y subagentes como pequeñas personas low-poly trabajando en terminales sobre una plaza: suben al nacer, teclean y envían
 * paquetes por su cable mientras trabajan, gesticulan al esperar y cambian de postura al terminar o fallar. Las etiquetas y marcas
 * son DOM sobre el canvas.
 *
 * Las personas comparten una geometría en tres `InstancedMesh` (piezas, pantallas y paquetes): tres draw calls fijos para
 * hasta 24 subagentes y el agregado «+N». Sin sombras y con tope de `devicePixelRatio`.
 *
 * Este módulo NO importa three: recibe el módulo ya cargado (`effects.ts` lo trae con `import('three')`), así three
 * solo existe en memoria mientras la piel está activa y el módulo se puede analizar sin él.
 */
import type * as ThreeNs from 'three';
import type { ShipPhase } from '../../features/chat/ship.ts';
import { shortTitle } from '../../features/chat/swarm-summary.ts';
import { buildLayout, heightOf, shorten, type FsnSession, type Layout, type Tower } from './layout.ts';
import { createRocketFx, type RocketFx, type RocketPhase } from './rocket.ts';
import { AGENT_COLS, AGENT_PITCH, AGENT_Z0, EMPTY_ASSIGNMENT, MORE_SLOT, SLOT_COUNT, isLive, plazaRows, shownCount, slotOffset, type AgentState, type Assignment } from './swarm.ts';

type Three = typeof ThreeNs;

/** Valor entre `lo` y `hi` que respira despacio (≈0,14 Hz) cuando no hay subagentes que atender. */
const breath = (t: number, lo: number, hi: number): number => lo + (hi - lo) * (0.5 + 0.5 * Math.sin(t * 0.9));

const MAX_DPR = 1.5;
const CLEAR = 0x060b1c;
const BODY = 0x2a5fd6;
const BODY_ACTIVE = 0x3f7bff;
const BODY_ERROR = 0xd0344a;
const CAP: Readonly<Record<string, number>> = { idle: 0x7f95d0, busy: 0x45d0ff, waiting: 0xffb020, ended: 0x55e08f, interrupted: 0xff5a5a, starting: 0x7f95d0 };
const MOOD_ACCENT: Readonly<Record<string, number>> = { idle: 0x7fb2ff, running: 0x45d0ff, waiting: 0xffb020, ok: 0x55e08f, error: 0xff4d62 };
const MARK_TEXT: Readonly<Record<string, string>> = { waiting: '?', ok: '✓', error: '×' };
const CAM = { dist: 8.6, height: 6.6, azimuth: 0.32, drift: 0.16, intro: { dist: 30, height: 20 } };
const ERROR_OFFSETS: readonly (readonly number[])[] = [[0, 0, 0, 0], [0.28, 0.06, 0.1, 0.32], [-0.5, -0.18, -0.2, -0.62]];
/**
 * Desarme intencional en modo Mundo: la torre se abre hacia la derecha (bahía de info/chat), no es el fallo rojo.
 * Cada fila es `[dx, dy, dz, rotZ]` de un segmento de abajo hacia arriba.
 */
const OPEN_OFFSETS: readonly (readonly number[])[] = [
  [-0.22, 0.02, 0.12, 0.12],
  [0.72, 0.28, 0.22, -0.42],
  [1.45, 0.62, 0.08, -0.78],
];
/** Ancla de la bahía de info relativa a la torre abierta (unidades de mundo). */
const INSPECT_BAY = { x: 2.35, y: 0.55, z: 0.15 } as const;

/** Personas y estaciones: todas las piezas son cajas de una sola geometría compartida. */
const PLAZA_Y = 0.06;
const MORE_SIZE = 0.7;
const WORKER_H = 0.85;
const AGENT_BODY: Readonly<Record<AgentState, number>> = { working: 0x2a86c4, waiting: 0x9a6a14, failed: 0xa02a3c, done: 0x1a3868, stopped: 0x1c2a4a };
const AGENT_CAP: Readonly<Record<AgentState, number>> = { working: 0x45d0ff, waiting: 0xffb020, failed: 0xff4d62, done: 0x55e08f, stopped: 0x7f95d0 };
const MORE_BODY = 0x4a5fa8;
const MORE_CAP = 0xe8f0ff;
const SKIN = [0xf0b994, 0xc98962, 0x9b6549, 0xe0a77f] as const;
const HAIR = [0x182c50, 0x38252d, 0x76533e, 0x1f2637] as const;
/** Índices de piezas: torso, cabeza, pelo, brazos, manos, piernas y muebles del puesto. */
const PART = { torso: 0, head: 1, hair: 2, leftArm: 3, rightArm: 4, leftHand: 5, rightHand: 6, leftLeg: 7, rightLeg: 8, desk: 9, deskLeft: 10, deskRight: 11, keyboard: 12, monitor: 13, chair: 14 } as const;
/** [x, y, z, ancho, alto, fondo, tipo de color]. Coordenadas relativas al centro de una casilla. */
const WORKER_PARTS: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [0, 0.58, 0.16, 0.23, 0.30, 0.15, 0],
  [0, 0.82, 0.15, 0.19, 0.19, 0.18, 1],
  [0, 0.93, 0.15, 0.205, 0.055, 0.19, 2],
  [-0.16, 0.53, 0.09, 0.072, 0.22, 0.075, 0],
  [0.16, 0.53, 0.09, 0.072, 0.22, 0.075, 0],
  [-0.16, 0.40, -0.03, 0.065, 0.065, 0.075, 1],
  [0.16, 0.40, -0.03, 0.065, 0.065, 0.075, 1],
  [-0.07, 0.25, 0.17, 0.09, 0.28, 0.11, 3],
  [0.07, 0.25, 0.17, 0.09, 0.28, 0.11, 3],
  [0, 0.42, -0.19, 0.44, 0.04, 0.28, 4],
  [-0.19, 0.23, -0.28, 0.035, 0.35, 0.035, 4],
  [0.19, 0.23, -0.28, 0.035, 0.35, 0.035, 4],
  [0, 0.45, -0.095, 0.26, 0.018, 0.075, 5],
  [0, 0.69, -0.29, 0.30, 0.21, 0.045, 6],
  [0, 0.29, 0.24, 0.30, 0.045, 0.24, 4],
];
const PART_COUNT = WORKER_PARTS.length;
/** Tiempo (s) que dura el destello al nacer un bloque. */
const SPAWN_FLASH = 0.8;
/** Distancia en píxeles a la que un puntero «toca» un bloque para mostrar su etiqueta. */
const HOVER_PX = 22;
/** Cuánto se acerca la cámara al subagente más reciente (0 = torre, 1 = subagente). */
const FOCUS_BLEND = 0.3;
/** Factor de acercamiento de la cámara cuando hay plaza de subagentes. */
const SWARM_CLOSE = 0.52;

/** Posición en pantalla de la bahía que abre una torre inspeccionada. */
export interface InspectAnchor {
  /** Píxeles desde la esquina del host. */
  x: number;
  y: number;
  /** `true` mientras la torre está desarmada y enfocada. */
  open: boolean;
  /** Sesión de la torre abierta. */
  id: string;
  /** 0 = armada, 1 = totalmente abierta (para fundidos de UI). */
  progress: number;
}

/** Controlador del paisaje que usa `effects.ts`. */
export interface Scene {
  /** Actualiza las sesiones; reconstruye el árbol solo si cambió su conjunto. */
  setModel(sessions: readonly FsnSession[]): void;
  setMood(mood: string): void;
  /** Fija los subagentes de la torre activa (casillas ya repartidas por `assignSlots`). */
  setSwarm(swarm: Assignment): void;
  /**
   * En modo Mundo: desarma la torre activa hacia la bahía de info/chat (`true`) o la rearma y vuelve a la vista general.
   * @param open `true` para inspeccionar; `false` para overview.
   */
  setInspect(open: boolean): void;
  /**
   * Cohete Ship it en la torre de la sesión (modo Mundo).
   * @param run fase y sesión, o `null` para ocultarlo.
   */
  setShip(run: { sessionId: string; phase: ShipPhase } | null): void;
  /** Restaura el ángulo y la distancia de la cámara del modo Mundo (no mueve el foco de sesión). */
  resetView(): void;
  /** Avanza la simulación `dt` segundos (reloj `t`) y dibuja un fotograma. */
  frame(dt: number, t: number): void;
  /** Ajusta canvas y cámara al tamaño actual del contenedor. */
  resize(): void;
  /** Libera geometrías, materiales, etiquetas, el renderer y el contexto WebGL. Idempotente. */
  dispose(): void;
}

/** Ganchos hacia quien monta el paisaje. */
export interface SceneHooks {
  /** El navegador perdió el contexto WebGL (no por `dispose`). */
  onLost(): void;
  /** Vista compacta existente o mundo completo navegable. */
  mode?: 'panel' | 'world';
  /** Abre la sesión elegida en una torre o en la plaza de sus subagentes. */
  onSelectSession?(id: string): void;
  /** Clic en el vacío del mundo: cierra la inspección y rearma. */
  onClearFocus?(): void;
  /** Cada fotograma con la bahía de la torre abierta (o `null` si no hay). */
  onInspectAnchor?(anchor: InspectAnchor | null): void;
}

interface TowerView {
  t: Tower;
  slab: ThreeNs.Mesh;
  group: ThreeNs.Group;
  segs: ThreeNs.Mesh[];
  cap: ThreeNs.Mesh;
  capMat: ThreeNs.MeshBasicMaterial;
  bodyMat: ThreeNs.MeshLambertMaterial;
  outline: ThreeNs.LineSegments;
  tag: Label;
  h: number;
  seg: number[][];
}

interface Label {
  el: HTMLElement;
  anchor: ThreeNs.Vector3;
}

/** Una persona y su terminal (o el agregado «+N» en `MORE_SLOT`). */
interface AgentView {
  /** `true` mientras la casilla tiene dueño; si no, la figura se hunde y desaparece. */
  present: boolean;
  key: string;
  state: AgentState;
  kind: string;
  label: string;
  /** Acción en curso (edición, comando…); vacío si no hay. */
  tool: string;
  /** Altura actual de entrada o salida. */
  h: number;
  /** Reloj en que nació, para el destello. */
  born: number;
  body: ThreeNs.Color;
  cap: ThreeNs.Color;
  /** Posición en pantalla (px) del último fotograma; sirve al puntero. */
  sx: number;
  sy: number;
  onScreen: boolean;
  /** Parte alta de la figura en el mundo (ancla de su etiqueta). */
  wx: number;
  wy: number;
  wz: number;
}

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

/**
 * Monta el paisaje dentro de `host`.
 *
 * @param THREE módulo three ya cargado.
 * @param host contenedor posicionado, con tamaño propio, que ya incluye `.fsn__labels`.
 * @param hooks avisos hacia `effects.ts`.
 * @returns controlador del paisaje.
 * @throws Error si no se puede crear el contexto WebGL.
 */
export function createScene(THREE: Three, host: HTMLElement, hooks: SceneHooks): Scene {
  const worldMode = hooks.mode === 'world';
  if (worldMode) host.dataset.world = 'true';
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(worldMode ? 1 : Math.min(window.devicePixelRatio || 1, MAX_DPR));
  renderer.setClearColor(CLEAR, 1);
  const canvas = renderer.domElement;
  canvas.className = 'fsn__canvas';
  canvas.setAttribute('aria-hidden', 'true');
  // Estilo propio del nodo (CSSOM): sin effects.css el canvas, en flujo, agrandaría al visor en cada setSize.
  for (const [name, value] of Object.entries({ position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' })) canvas.style.setProperty(name, value);
  host.prepend(canvas);
  const labelLayer = host.querySelector<HTMLElement>('.fsn__labels') ?? host;

  const v3 = (x: number, y: number, z: number): ThreeNs.Vector3 => new THREE.Vector3(x, y, z);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(CLEAR, 15, 38);
  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 80);
  scene.add(new THREE.HemisphereLight(0xb9ccff, 0x0a1230, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.position.set(-5, 9, 6);
  scene.add(sun);

  /** Recursos fijos (viven mientras viva el paisaje) y recursos del árbol actual (se liberan al reconstruirlo). */
  const fixed: { dispose(): void }[] = [];
  let tree: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(o: T, bag: { dispose(): void }[] = fixed): T => {
    bag.push(o);
    return o;
  };
  const world = new THREE.Group();
  const treeGroup = new THREE.Group();
  const dynamic = new THREE.Group();
  world.add(treeGroup);
  scene.add(world, dynamic);
  const rocket: RocketFx | null = worldMode ? createRocketFx(THREE, dynamic) : null;
  /** Sesión cuyo cohete Ship it está en juego (solo mundo). */
  let shipSession: string | null = null;
  let shipPhase: RocketPhase = 'idle';

  const floor = new THREE.Mesh(own(new THREE.PlaneGeometry(60, 60)), own(new THREE.MeshBasicMaterial({ color: 0x070d24 })));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.01;
  const grid = new THREE.GridHelper(48, 48, 0x3a6ad0, 0x18337a);
  const gridRed = new THREE.GridHelper(48, 48, 0xff5a6e, 0x6a1a2c);
  gridRed.visible = false;
  world.add(floor);
  for (const g of [grid, gridRed]) {
    own(g.geometry);
    own(g.material as ThreeNs.Material);
    world.add(g);
  }

  const boxGeo = own(new THREE.BoxGeometry(1, 1, 1));
  const edgeGeo = own(new THREE.EdgesGeometry(boxGeo));
  const edgeMatSoft = own(new THREE.LineBasicMaterial({ color: 0x3f6ad0, transparent: true, opacity: 0.7 }));
  const edgeMatActive = own(new THREE.LineBasicMaterial({ color: 0xffffff }));
  const wireMat = own(new THREE.LineBasicMaterial({ color: 0x4f86ff, transparent: true, opacity: 0.85 }));
  const pathMat = own(new THREE.LineBasicMaterial({ color: 0xaee8ff }));
  const packetMat = own(new THREE.MeshBasicMaterial({ color: 0xe8fbff }));
  const packetGeo = own(new THREE.SphereGeometry(0.1, 10, 8));
  const ringGeo = own(new THREE.RingGeometry(0.98, 1.06, 48));
  const beamGeo = own(new THREE.CylinderGeometry(0.42, 0.42, 7, 20, 1, true));
  const beamMat = own(new THREE.MeshBasicMaterial({ color: MOOD_ACCENT.ok, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const selMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
  const pulseMats = [0, 1].map(() => own(new THREE.MeshBasicMaterial({ color: MOOD_ACCENT.running, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })));

  let signature = '';
  let layout: Layout | null = null;
  let towers: TowerView[] = [];
  let labels: Label[] = [];
  let mark: Label | null = null;
  let packets: ThreeNs.Mesh[] = [];
  let activeTower: TowerView | null = null;
  let activePath: [number, number][] = [];
  let activeLine: ThreeNs.Line | null = null;
  const white = new THREE.Color(0xffffff);
  /** Una malla instanciada por capa; se prepara una vez y nunca cambia de capacidad. */
  const instanced = <M extends ThreeNs.Material>(geo: ThreeNs.BufferGeometry, mat: M, count: number): ThreeNs.InstancedMesh<ThreeNs.BufferGeometry, M> => {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    for (let i = 0; i < count; i += 1) mesh.setColorAt(i, white);
    mesh.frustumCulled = false;
    mesh.visible = false;
    dynamic.add(mesh);
    own(mesh);
    return mesh;
  };
  const agentBodies = instanced(boxGeo, own(new THREE.MeshLambertMaterial({ color: 0xffffff })), SLOT_COUNT * PART_COUNT);
  const agentCaps = instanced(boxGeo, own(new THREE.MeshBasicMaterial({ color: 0xffffff })), SLOT_COUNT);
  const agentPackets = instanced(packetGeo, own(new THREE.MeshBasicMaterial({ color: 0xffffff })), SLOT_COUNT);
  const plaza = new THREE.Mesh(boxGeo, own(new THREE.MeshLambertMaterial({ color: 0x10224f })));
  const plazaEdge = new THREE.LineSegments(edgeGeo, edgeMatSoft);
  const linkGeo = own(new THREE.BufferGeometry());
  const linkPos = new THREE.Float32BufferAttribute(new Float32Array(SLOT_COUNT * 6), 3);
  const linkCol = new THREE.Float32BufferAttribute(new Float32Array(SLOT_COUNT * 6), 3);
  linkGeo.setAttribute('position', linkPos);
  linkGeo.setAttribute('color', linkCol);
  const links = new THREE.LineSegments(linkGeo, own(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 })));
  links.frustumCulled = false;
  links.visible = false;
  plaza.visible = false;
  plazaEdge.visible = false;
  dynamic.add(plaza, plazaEdge, links);
  const views: AgentView[] = Array.from({ length: SLOT_COUNT }, () => ({
    present: false, key: '', state: 'working', kind: '', label: '', tool: '', h: 0, born: 0, body: new THREE.Color(), cap: new THREE.Color(), sx: 0, sy: 0, onScreen: false, wx: 0, wy: 0, wz: 0,
  }));
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const sideQuat = new THREE.Quaternion();
  const axisX = v3(1, 0, 0);
  const axisZ = v3(0, 0, 1);
  const pos = v3(0, 0, 0);
  const scl = v3(1, 1, 1);
  const tint = new THREE.Color();
  let swarm: Assignment = EMPTY_ASSIGNMENT;
  let swarmRows = 0;
  let swarmLive = false;
  const worldBounds = { extent: 2.5, back: -4.6, front: 4.4 };
  let clock = 0;
  const pointer = { x: 0, y: 0, inside: false };
  const agentTag = (() => {
    const el = document.createElement('span');
    el.className = 'fsn__tag fsn__tag--agent';
    el.hidden = true;
    labelLayer.appendChild(el);
    return { el, anchor: v3(0, 0, 0), text: '' };
  })();
  const moreTag = (() => {
    const el = document.createElement('span');
    el.className = 'fsn__tag fsn__tag--more';
    el.hidden = true;
    labelLayer.appendChild(el);
    return { el, anchor: v3(0, 0, 0) };
  })();
  const selRing = new THREE.Mesh(ringGeo, selMat);
  const pulses = pulseMats.map((mat) => new THREE.Mesh(ringGeo, mat));
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.visible = false;
  for (const r of [selRing, ...pulses]) {
    r.rotation.x = -Math.PI / 2;
    r.position.y = 0.07;
    dynamic.add(r);
  }
  dynamic.add(beam);

  const state = { mood: 'idle', shake: 0, okFor: 99 };
  const cam = { pos: v3(0, CAM.intro.height, CAM.intro.dist), look: v3(0, 0, 0), ready: false };
  /** Órbita del modo Mundo: el usuario gira y acerca; al elegir un chat se enfoca la torre. */
  const orbit = { az: 0.55, el: 0.78, dist: 1, dragging: false, sx: 0, sy: 0, moved: false, pointerId: -1 };
  const ORBIT_DEFAULT = { az: 0.55, el: 0.78, dist: 1 };
  /** Inspección: la torre activa se desarma y la cámara se acerca a su bahía de info. */
  let inspect = false;
  /** Progreso 0–1 del desarme (sigue a `inspect` con suavizado). */
  let openProgress = 0;
  let size = { w: 320, h: 250 };
  /** Último tamaño aplicado al renderer (0 hasta el primer `resize`). */
  let applied = { w: 0, h: 0 };
  let disposed = false;
  const tmp = v3(0, 0, 0);

  /** Quita del grafo y libera lo creado por la última construcción del árbol. */
  function clearTree(): void {
    treeGroup.clear();
    tree.forEach((o) => o.dispose());
    tree = [];
    towers = [];
    packets.forEach((p) => dynamic.remove(p));
    packets = [];
    labels.forEach((l) => l.el.remove());
    labels = [];
    mark = null;
    activeTower = null;
    activeLine = null;
  }

  function addLabel(text: string, anchor: ThreeNs.Vector3, cls: string, sessionId?: string): Label {
    const el = worldMode && sessionId ? document.createElement('button') : document.createElement('span');
    el.className = `fsn__tag ${cls}`;
    el.textContent = text;
    if (el instanceof HTMLButtonElement && sessionId) {
      el.type = 'button';
      el.dataset.sessionId = sessionId;
      el.style.pointerEvents = 'auto';
    }
    labelLayer.appendChild(el);
    const rec = { el, anchor };
    labels.push(rec);
    return rec;
  }

  function slab(w: number, h: number, d: number, x: number, z: number, color: number): ThreeNs.Mesh {
    const group = new THREE.Group();
    const m = new THREE.Mesh(boxGeo, own(new THREE.MeshLambertMaterial({ color }), tree));
    m.scale.set(w, h, d);
    m.position.y = h / 2;
    const e = new THREE.LineSegments(edgeGeo, edgeMatSoft);
    e.scale.copy(m.scale);
    e.position.copy(m.position);
    group.add(m, e);
    group.position.set(x, 0, z);
    treeGroup.add(group);
    return m;
  }

  function buildTower(t: Tower): TowerView {
    const base = slab(1.5, 0.1, 1.5, t.x, t.z, 0x14295e);
    const bodyMat = own(new THREE.MeshLambertMaterial({ color: BODY }), tree);
    const capMat = own(new THREE.MeshBasicMaterial({ color: CAP.idle }), tree);
    const group = new THREE.Group();
    group.position.set(t.x, 0.1, t.z);
    const segs = [0, 1, 2].map(() => {
      const s = new THREE.Mesh(boxGeo, bodyMat);
      group.add(s);
      return s;
    });
    const cap = new THREE.Mesh(boxGeo, capMat);
    cap.scale.set(0.98, 0.1, 0.98);
    const outline = new THREE.LineSegments(edgeGeo, edgeMatActive);
    group.add(cap, outline);
    treeGroup.add(group);
    const tag = addLabel('', v3(t.x, 0, t.z + 0.95), 'fsn__tag--tower', t.id);
    return { t, slab: base, group, segs, cap, capMat, bodyMat, outline, tag, h: 0.1, seg: ERROR_OFFSETS.map(() => [0, 0, 0, 0]) };
  }

  /** Construye pedestales, torres, cables y etiquetas a partir del trazado. */
  function buildTree(sessions: readonly FsnSession[]): void {
    clearTree();
    layout = buildLayout(sessions);
    slab(0.9, 0.12, 0.9, layout.root.x, layout.root.z, 0x1d3a86);
    addLabel('/', v3(layout.root.x, 0.5, layout.root.z), 'fsn__tag--root');
    for (const p of layout.projects) {
      slab(p.w, 0.12, p.d, p.x, p.z, 0x16316f);
      addLabel(shorten(p.name, 20), v3(p.x, 0.3, p.z - p.d / 2 - 0.15), 'fsn__tag--proj');
    }
    towers = layout.towers.map(buildTower);
    packets = [0, 1, 2].map(() => {
      const m = new THREE.Mesh(packetGeo, packetMat);
      m.visible = false;
      dynamic.add(m);
      return m;
    });
    buildWires(layout);
    mark = addLabel('', v3(0, 0, 0), 'fsn__tag--mark');
    applyMark();
  }

  function buildWires(l: Layout): void {
    const seg: number[] = [];
    for (const w of l.wires) {
      for (let i = 0; i < w.pts.length - 1; i += 1) seg.push(w.pts[i][0], 0.04, w.pts[i][1], w.pts[i + 1][0], 0.04, w.pts[i + 1][1]);
    }
    const g = own(new THREE.BufferGeometry(), tree);
    g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
    treeGroup.add(new THREE.LineSegments(g, wireMat));
  }

  /** Refleja el mood en la marca flotante («?», «✓», «×») sobre la torre activa. */
  function applyMark(): void {
    if (!mark) return;
    const txt = MARK_TEXT[state.mood];
    mark.el.hidden = !txt;
    mark.el.textContent = txt ?? '';
    mark.el.dataset.mood = state.mood;
  }

  /** Actualiza qué torre está activa, estado y alturas objetivo. */
  function syncTowers(sessions: readonly FsnSession[]): void {
    const shown = layout?.towers ?? [];
    shown.forEach((t, i) => {
      const tw = towers[i];
      const s = sessions.find((x) => x.id === t.id);
      if (!tw || !s) return;
      Object.assign(tw.t, { status: s.status, active: s.active, subs: s.subs, h: heightOf(s) });
      tw.tag.el.textContent = shorten(s.label, s.active ? 22 : 12);
      tw.tag.el.dataset.active = String(s.active);
      tw.tag.el.dataset.status = s.status;
      if (worldMode) {
        tw.tag.el.setAttribute('aria-pressed', String(s.active));
        tw.tag.el.setAttribute('aria-label', `Abrir chat ${s.label}`);
      }
    });
    activeTower = towers.find((tw) => tw.t.active) ?? towers[0] ?? null;
    activePath = activeTower ? activeTower.t.path : [];
  }

  /** Línea resaltada del camino raíz → proyecto → sesión activa. */
  function rebuildActiveLine(): void {
    if (activeLine) {
      dynamic.remove(activeLine);
      activeLine.geometry.dispose();
      activeLine = null;
    }
    if (!activePath.length) return;
    activeLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(activePath.map(([x, z]) => v3(x, 0.06, z))), pathMat);
    dynamic.add(activeLine);
  }

  function setModel(sessions: readonly FsnSession[]): void {
    const sig = sessions.map((s) => `${s.id}|${s.project}|${s.label}`).join(';');
    if (sig !== signature) {
      signature = sig;
      buildTree(sessions);
    }
    const prev = activeTower;
    syncTowers(sessions);
    if (activeTower !== prev || !activeLine) rebuildActiveLine();
    if (worldMode) updateWorldBounds();
  }

  /** Recalcula los límites del mundo al cambiar sesiones o casillas, nunca durante el dibujo. */
  function updateWorldBounds(): void {
    worldBounds.extent = Math.max(2.5, layout?.extent ?? 0);
    worldBounds.back = (layout?.root.z ?? -3.8) - 0.8;
    let front = 4.4;
    for (const tower of towers) front = Math.max(front, tower.t.z + 0.8);
    if (activeTower && swarmRows > 0) {
      front = Math.max(front, activeTower.t.z + AGENT_Z0 + swarmRows * AGENT_PITCH.z + 0.5);
    }
    worldBounds.front = front;
  }

  /** Reparte los subagentes en bloques: los nuevos nacen desde el suelo, los que se van se hunden. */
  function setSwarm(next: Assignment): void {
    swarm = next;
    swarmRows = plazaRows(next);
    swarmLive = next.slots.some((d) => !!d && isLive(d.state));
    next.slots.forEach((dot, i) => {
      const v = views[i];
      v.present = !!dot;
      if (!dot) return;
      if (v.key !== dot.key) Object.assign(v, { key: dot.key, h: 0, born: clock });
      Object.assign(v, { state: dot.state, kind: dot.kind, label: dot.label, tool: dot.tool });
    });
    const more = views[MORE_SLOT];
    more.present = next.overflow > 0;
    more.label = `+${next.overflow}`;
    more.tool = '';
    canvas.dataset.agents = String(shownCount(next));
    canvas.dataset.agentsMore = String(next.overflow);
    if (worldMode) updateWorldBounds();
  }

  function setMood(mood: string): void {
    if (mood === 'error' && state.mood !== 'error') state.shake = 1;
    if (mood === 'ok' && state.mood !== 'ok') state.okFor = 0;
    state.mood = mood;
    const accent = MOOD_ACCENT[mood] ?? MOOD_ACCENT.idle;
    pulseMats.forEach((m) => m.color.setHex(accent));
    grid.visible = mood !== 'error';
    gridRed.visible = mood === 'error';
    applyMark();
  }

  function resize(): void {
    if (disposed) return;
    const w = Math.max(80, Math.round(host.clientWidth));
    const h = Math.max(80, Math.round(host.clientHeight));
    if (w === applied.w && h === applied.h) return;
    applied = { w, h };
    size = { w, h };
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  /** Coloca (con suavizado exponencial) la cámara orbitando ligeramente alrededor de la torre activa. */
  function moveCamera(dt: number, t: number): void {
    if (worldMode) {
      moveWorldCamera(dt);
      return;
    }
    const target = activeTower ? v3(activeTower.t.x + 1, 0.6, activeTower.t.z - 0.6) : v3(0, 0.5, 1);
    if (activeTower && swarmRows > 0) {
      const { x, z } = activeTower.t;
      target.set(x + 0.3, 0.4, z + (AGENT_Z0 + swarmRows * AGENT_PITCH.z) / 2);
      if (swarm.newest >= 0) {
        const off = slotOffset(swarm.newest);
        target.lerp(v3(x + off.dx, 0.5, z + off.dz), FOCUS_BLEND);
      }
    }
    const az = CAM.azimuth + CAM.drift * Math.sin(t * 0.14);
    const close = activeTower && swarmRows > 0 ? SWARM_CLOSE : 1;
    const wide = (layout ? Math.max(0, layout.extent - 3.2) * 0.35 : 0) * close + (activeTower ? swarmRows * 0.3 : 0);
    const dist = CAM.dist * close + wide;
    const want = v3(target.x + Math.sin(az) * dist, CAM.height * close + wide * 0.4, target.z + Math.cos(az) * dist);
    cam.pos.lerp(want, 1 - Math.exp(-dt * (cam.ready ? 2.2 : 1.4)));
    cam.look.lerp(target, 1 - Math.exp(-dt * 3));
    if (!cam.ready && cam.pos.distanceTo(want) < 0.4) cam.ready = true;
    camera.position.copy(cam.pos);
    if (state.shake > 0.01) {
      camera.position.x += Math.sin(t * 61) * 0.08 * state.shake;
      camera.position.y += Math.sin(t * 47 + 1) * 0.06 * state.shake;
      state.shake *= Math.exp(-dt * 3.2);
    }
    camera.lookAt(cam.look);
    camera.updateMatrixWorld();
  }

  /**
   * Cámara del modo Mundo: vista general del proyecto o zoom a la torre abierta (inspección), con órbita del usuario.
   */
  function moveWorldCamera(dt: number): void {
    const az = orbit.az;
    const el = Math.min(1.35, Math.max(0.28, orbit.el));
    const zoom = Math.min(2.4, Math.max(0.42, orbit.dist));
    let target = v3(0, 0.7, (worldBounds.back + worldBounds.front) / 2);
    let dist: number;
    if (inspect && activeTower) {
      const { x, z } = activeTower.t;
      target = v3(x + INSPECT_BAY.x * 0.45, 0.7, z + (swarmRows > 0 ? (AGENT_Z0 + swarmRows * AGENT_PITCH.z) * 0.35 : INSPECT_BAY.z));
      if (swarm.newest >= 0) {
        const off = slotOffset(swarm.newest);
        target.lerp(v3(x + off.dx, 0.55, z + off.dz), FOCUS_BLEND * 0.6);
      }
      const close = swarmRows > 0 ? SWARM_CLOSE : 0.78;
      dist = (CAM.dist * close + swarmRows * 0.28 + 1.6) * zoom;
    } else {
      const { extent, back, front } = worldBounds;
      const halfDepth = (front - back) / 2;
      const tanV = Math.tan((camera.fov * Math.PI) / 360);
      const horizontal = (extent + 1.5) / Math.max(0.1, tanV * camera.aspect);
      const vertical = (halfDepth * 0.72 + 2.2) / tanV;
      dist = (Math.max(10, horizontal, vertical) + halfDepth * 0.72) * zoom;
    }
    const height = Math.max(2.2, dist * el);
    const want = v3(target.x + Math.sin(az) * dist, height, target.z + Math.cos(az) * dist);
    const follow = 1 - Math.exp(-dt * (orbit.dragging ? 10 : cam.ready ? 2.2 : 1.4));
    cam.pos.lerp(want, follow);
    cam.look.lerp(target, 1 - Math.exp(-dt * (orbit.dragging ? 10 : 3)));
    if (!cam.ready && cam.pos.distanceTo(want) < 0.4) cam.ready = true;
    camera.position.copy(cam.pos);
    camera.lookAt(cam.look);
    camera.updateMatrixWorld();
  }

  /** Devuelve el ángulo y el zoom del modo Mundo a los valores iniciales. */
  function resetView(): void {
    Object.assign(orbit, ORBIT_DEFAULT);
  }

  /**
   * Activa o apaga el desarme de la torre activa (solo mundo).
   * @param open `true` abre la bahía de info; `false` rearma.
   */
  function setInspect(open: boolean): void {
    if (!worldMode) return;
    inspect = open;
    host.dataset.inspect = String(open);
  }

  /** @param run fase Ship it de una sesión, o `null`. */
  function setShip(run: { sessionId: string; phase: ShipPhase } | null): void {
    if (!worldMode || !rocket) return;
    if (!run) {
      shipSession = null;
      shipPhase = 'idle';
      rocket.set(null);
      return;
    }
    shipSession = run.sessionId;
    shipPhase = run.phase;
  }

  /** Ancla el cohete a la torre de la sesión en curso (o idle). */
  function syncRocket(): void {
    if (!rocket) return;
    if (!shipSession || shipPhase === 'idle') {
      rocket.set(null);
      return;
    }
    const tw = towers.find((tower) => tower.t.id === shipSession) ?? (activeTower?.t.id === shipSession ? activeTower : null);
    if (!tw) {
      rocket.set(null);
      return;
    }
    rocket.set({ phase: shipPhase, x: tw.t.x, y: tw.h + 0.15, z: tw.t.z });
  }

  function updateTowers(dt: number, t: number): void {
    const kh = 1 - Math.exp(-dt * 5);
    const ke = 1 - Math.exp(-dt * (inspect ? 3.2 : 4));
    openProgress = lerp(openProgress, inspect && activeTower ? 1 : 0, 1 - Math.exp(-dt * 3.4));
    for (const tw of towers) {
      const isActive = tw === activeTower;
      const broken = isActive && state.mood === 'error';
      const opening = worldMode && isActive && !broken && openProgress > 0.02;
      tw.h = lerp(tw.h, tw.t.h * (opening ? 1.08 : 1), kh);
      const sh = tw.h / 3;
      tw.segs.forEach((s, i) => {
        const off = tw.seg[i];
        const assembled = ERROR_OFFSETS[0];
        const pose = broken ? ERROR_OFFSETS[i] : opening ? OPEN_OFFSETS[i] : assembled;
        const goal = opening && !broken
          ? [pose[0] * openProgress, pose[1] * openProgress, pose[2] * openProgress, pose[3] * openProgress]
          : pose;
        for (let j = 0; j < 4; j += 1) off[j] = lerp(off[j], goal[j], ke);
        const flare = opening ? 0.9 + 0.12 * openProgress : 0.9;
        s.scale.set(flare, sh * 0.98, flare);
        s.position.set(off[0], sh * (i + 0.5) + off[1], off[2]);
        s.rotation.z = off[3];
      });
      tw.cap.position.set(tw.seg[2][0], tw.h + 0.05 + tw.seg[2][1], tw.seg[2][2]);
      tw.cap.rotation.z = tw.seg[2][3];
      const pulse = state.mood === 'running' && tw.t.status === 'busy' ? 0.6 + 0.4 * Math.sin(t * 5 + tw.t.x) : isActive && !swarmLive ? breath(t, 0.82, 1) : 1;
      tw.capMat.color.setHex(broken ? MOOD_ACCENT.error : CAP[tw.t.status] ?? CAP.idle).multiplyScalar(pulse);
      const dim = worldMode && inspect && !isActive;
      tw.bodyMat.color.setHex(broken ? BODY_ERROR : isActive ? BODY_ACTIVE : BODY).multiplyScalar(dim ? 0.45 : 1);
      tw.outline.visible = isActive && !broken;
      tw.outline.scale.set(0.98 + (opening ? 0.35 * openProgress : 0), tw.h + 0.1, 0.98 + (opening ? 0.2 * openProgress : 0));
      tw.outline.position.y = (tw.h + 0.1) / 2;
    }
  }

  /** Avisa el progreso del desarme para anclar la UI DOM a la bahía. */
  function reportInspectAnchor(): void {
    const tw = activeTower;
    if (!hooks.onInspectAnchor) return;
    if (!worldMode || !inspect || !tw || openProgress < 0.08) {
      hooks.onInspectAnchor(null);
      return;
    }
    tmp.set(tw.t.x + INSPECT_BAY.x * openProgress, tw.t.h * INSPECT_BAY.y + 0.4, tw.t.z + INSPECT_BAY.z).project(camera);
    if (tmp.z >= 1) {
      hooks.onInspectAnchor(null);
      return;
    }
    hooks.onInspectAnchor({
      x: (tmp.x * 0.5 + 0.5) * size.w,
      y: (-tmp.y * 0.5 + 0.5) * size.h,
      open: true,
      id: tw.t.id,
      progress: openProgress,
    });
  }

  /** Brillo (0–1+) de la tapa de un bloque según su estado: pulso al trabajar, parpadeo al esperar o fallar. */
  function capLevel(v: AgentView, i: number, t: number): number {
    if (i === MORE_SLOT) return 0.9;
    switch (v.state) {
      case 'working': return 0.62 + 0.38 * Math.sin(t * 5 + i * 1.7);
      case 'waiting': return Math.sin(t * 6 + i) > 0 ? 1 : 0.22;
      case 'failed': return Math.sin(t * 9 + i) > 0 ? 1 : 0.18;
      case 'done': return 0.5;
      default: return 0.38;
    }
  }

  /**
   * Escribe una pieza en el lote compartido usando vectores y matrices reutilizados.
   * @param slot casilla del agente.
   * @param part índice de la pieza en el rig.
   * @param x posición horizontal en el mundo.
   * @param y altura en el mundo.
   * @param z profundidad en el mundo.
   * @param w ancho de la pieza.
   * @param h alto de la pieza.
   * @param d fondo de la pieza.
   * @param color color compartido, copiado al buffer.
   * @param pitch inclinación sobre X en radianes.
   * @param roll inclinación sobre Z en radianes.
   * @returns nada; actualiza los buffers de la instancia. No lanza excepciones propias.
   */
  function putPart(slot: number, part: number, x: number, y: number, z: number, w: number, h: number, d: number, color: ThreeNs.Color, pitch = 0, roll = 0): void {
    pos.set(x, y, z);
    scl.set(w, h, d);
    quat.setFromAxisAngle(axisX, pitch);
    if (roll) quat.multiply(sideQuat.setFromAxisAngle(axisZ, roll));
    agentBodies.setMatrixAt(slot * PART_COUNT + part, m4.compose(pos, quat, scl));
    agentBodies.setColorAt(slot * PART_COUNT + part, color);
  }

  /**
   * Dibuja persona y estación; la postura expresa el estado real del subagente.
   * @param slot casilla estable que determina aspecto y fase de animación.
   * @param v estado y colores interpolados del agente.
   * @param x centro horizontal de la casilla.
   * @param z profundidad de la casilla.
   * @param t reloj de animación en segundos.
   * @returns nada; actualiza las piezas del lote. No lanza excepciones propias.
   */
  function drawWorker(slot: number, v: AgentView, x: number, z: number, t: number): void {
    const growth = Math.min(1, v.h / WORKER_H);
    const typing = v.present && v.state === 'working';
    const waiting = v.present && v.state === 'waiting';
    const failed = v.state === 'failed';
    const resting = v.state === 'done' || v.state === 'stopped';
    const phase = t * 10 + slot * 1.7;
    const pulse = typing ? Math.sin(phase) : 0;
    const breathe = typing ? 0.012 * Math.sin(t * 3.2 + slot * 1.3) : 0;
    const skin = SKIN[slot % SKIN.length];
    const hair = HAIR[slot % HAIR.length];
    for (let part = 0; part < PART_COUNT; part += 1) {
      const [px, py, pz, width, height, depth, role] = WORKER_PARTS[part];
      let dx = 0;
      let dy = 0;
      let dz = 0;
      let pitch = 0;
      let roll = 0;
      if (part <= PART.hair) {
        dy += breathe;
        if (failed) {
          dy -= part === PART.torso ? 0.07 : 0.13;
          dz -= part === PART.torso ? 0.035 : 0.12;
          pitch = part === PART.torso ? -0.65 : -0.3;
        }
      } else if (part === PART.leftArm || part === PART.rightArm) {
        if (typing) {
          dz -= 0.035;
          dy += 0.018 * (part === PART.leftArm ? pulse : -pulse);
          pitch = 0.45 + 0.15 * (part === PART.leftArm ? pulse : -pulse);
        } else if (waiting && part === PART.rightArm) {
          dy += 0.22;
          dz += 0.05;
          roll = 2.65 + 0.25 * Math.sin(t * 3 + slot);
        } else if (failed) {
          dy -= 0.09;
          dz -= 0.07;
          pitch = -0.35;
        } else if (resting) {
          dy -= 0.07;
          dz += 0.07;
        }
      } else if (part === PART.leftHand || part === PART.rightHand) {
        if (typing) {
          dy += 0.018 * (part === PART.leftHand ? pulse : -pulse);
          dx += 0.016 * (part === PART.leftHand ? pulse : -pulse);
        } else if (waiting && part === PART.rightHand) {
          dy += 0.50 + 0.02 * Math.sin(t * 3 + slot);
          dz += 0.13;
        } else if (failed) {
          dy -= 0.11;
          dz -= 0.06;
        } else if (resting) {
          dy -= 0.08;
          dz += 0.16;
        }
      }
      const color = role === 0 ? v.body : tint.setHex(role === 1 ? skin : role === 2 ? hair : role === 3 ? 0x17264a : role === 4 ? 0x263961 : role === 5 ? 0x364b72 : 0x142441);
      putPart(slot, part, x + px + dx, PLAZA_Y + (py + dy) * growth, z + pz + dz, width, height * growth, depth, color, pitch, roll);
    }
  }

  /** Oculta una casilla (escala cero) en las tres mallas instanciadas y en su cable. */
  function hideSlot(i: number): void {
    m4.makeScale(0, 0, 0);
    for (let part = 0; part < PART_COUNT; part += 1) agentBodies.setMatrixAt(i * PART_COUNT + part, m4);
    agentCaps.setMatrixAt(i, m4);
    agentPackets.setMatrixAt(i, m4);
    linkPos.array.fill(0, i * 6, i * 6 + 6);
    views[i].onScreen = false;
  }

  /**
   * Coloca personas y terminales, cables, paquetes y plaza. Los agentes terminados descansan en su puesto; todos se
   * hunden al salir. Los paquetes viajan solo por los cables de quienes trabajan.
   */
  function updateSwarm(dt: number, t: number): void {
    const tw = activeTower;
    const show = !!tw && views.some((v) => v.present || v.h > 0.01);
    for (const o of [agentBodies, agentCaps, agentPackets, links]) o.visible = show;
    plaza.visible = plazaEdge.visible = !!tw && swarmRows > 0;
    if (!tw || !show) return;
    const rise = 1 - Math.exp(-dt * 6);
    const sink = 1 - Math.exp(-dt * 3);
    const dye = 1 - Math.exp(-dt * 8);
    const foot = { x: tw.t.x, z: tw.t.z + 0.8 };
    const plazaD = swarmRows * AGENT_PITCH.z + 0.2;
    plaza.scale.set(AGENT_COLS * AGENT_PITCH.x + 0.2, PLAZA_Y, plazaD);
    plaza.position.set(tw.t.x, PLAZA_Y / 2, tw.t.z + AGENT_Z0 + ((swarmRows - 1) * AGENT_PITCH.z) / 2);
    plazaEdge.scale.copy(plaza.scale);
    plazaEdge.position.copy(plaza.position);
    const lp = linkPos.array as Float32Array;
    const lc = linkCol.array as Float32Array;
    views.forEach((v, i) => {
      const more = i === MORE_SLOT;
      const goal = v.present ? (more ? 0.45 : WORKER_H) : 0;
      v.h = lerp(v.h, goal, goal > v.h ? rise : sink);
      if (!v.present && v.h < 0.012) {
        v.h = 0;
        hideSlot(i);
        return;
      }
      const off = slotOffset(i);
      const x = tw.t.x + off.dx;
      const z = tw.t.z + off.dz;
      const h = Math.max(0.02, v.h);
      v.body.lerp(tint.setHex(more ? MORE_BODY : AGENT_BODY[v.state]), dye);
      const fade = v.present ? 1 : Math.min(1, v.h / 0.3);
      tint.setHex(more ? MORE_CAP : AGENT_CAP[v.state]).multiplyScalar(capLevel(v, i, t) * fade);
      v.cap.copy(tint).lerp(white, Math.max(0, 1 - (t - v.born) / SPAWN_FLASH) * 0.8);
      if (more) {
        m4.makeScale(0, 0, 0);
        for (let part = 1; part < PART_COUNT; part += 1) agentBodies.setMatrixAt(i * PART_COUNT + part, m4);
        putPart(i, 0, x, PLAZA_Y + h / 2, z, MORE_SIZE, h, MORE_SIZE, v.body);
      } else {
        drawWorker(i, v, x, z, t);
      }
      pos.set(x, more ? PLAZA_Y + h + 0.03 : PLAZA_Y + 0.69 * Math.min(1, v.h / WORKER_H), more ? z : z - 0.263);
      scl.set(more ? MORE_SIZE * 0.98 : 0.24, more ? 0.06 : 0.145 * Math.min(1, v.h / WORKER_H), more ? MORE_SIZE * 0.98 : 0.012);
      quat.identity();
      agentCaps.setMatrixAt(i, m4.compose(pos, quat, scl));
      agentCaps.setColorAt(i, v.cap);
      const flowing = v.present && !more && v.state === 'working';
      const u = (t * 0.45 + i * 0.173) % 1;
      pos.set(lerp(x, foot.x, u), PLAZA_Y + 0.14 + 0.25 * Math.sin(Math.PI * u), lerp(z, foot.z, u));
      scl.setScalar(flowing ? 1 : 0);
      agentPackets.setMatrixAt(i, m4.compose(pos, quat, scl));
      const o = i * 6;
      const glow = more ? 0 : v.present && isLive(v.state) ? 0.5 : 0.14;
      lp[o] = x;
      lp[o + 1] = 0.07;
      lp[o + 2] = z;
      lp[o + 3] = foot.x;
      lp[o + 4] = 0.07;
      lp[o + 5] = foot.z;
      lc[o] = lc[o + 3] = v.cap.r * glow;
      lc[o + 1] = lc[o + 4] = v.cap.g * glow;
      lc[o + 2] = lc[o + 5] = v.cap.b * glow;
      v.wx = x;
      v.wy = PLAZA_Y + (more ? h : 0.96 * Math.min(1, v.h / WORKER_H));
      v.wz = z;
      tmp.set(x, v.wy + 0.2, z).project(camera);
      v.onScreen = tmp.z < 1;
      v.sx = (tmp.x * 0.5 + 0.5) * size.w;
      v.sy = (-tmp.y * 0.5 + 0.5) * size.h;
    });
    for (const m of [agentBodies, agentCaps]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    agentPackets.instanceMatrix.needsUpdate = true;
    linkPos.needsUpdate = true;
    linkCol.needsUpdate = true;
  }

  /** Coloca `obj` a la fracción `u` (0–1) de la longitud total del camino activo. */
  function placeOnPath(obj: ThreeNs.Object3D, u: number): void {
    const lens: number[] = [];
    for (let i = 0; i < activePath.length - 1; i += 1) lens.push(Math.hypot(activePath[i + 1][0] - activePath[i][0], activePath[i + 1][1] - activePath[i][1]));
    let d = u * lens.reduce((a, b) => a + b, 0);
    for (let i = 0; i < lens.length; i += 1) {
      if (d <= lens[i] || i === lens.length - 1) {
        const f = lens[i] ? d / lens[i] : 0;
        obj.position.set(lerp(activePath[i][0], activePath[i + 1][0], f), 0.12, lerp(activePath[i][1], activePath[i + 1][1], f));
        return;
      }
      d -= lens[i];
    }
  }

  /** Anillo de selección, pulsos de `running`, rayo de `ok` y paquetes que viajan por el cable. */
  function updateEffects(dt: number, t: number): void {
    const tw = activeTower;
    selRing.visible = !!tw;
    if (!tw) return;
    const accent = MOOD_ACCENT[state.mood] ?? MOOD_ACCENT.idle;
    selMat.color.setHex(state.mood === 'idle' ? 0xffffff : accent);
    selMat.opacity = swarmLive || state.mood !== 'idle' ? 0.9 : breath(t, 0.45, 0.95);
    for (const r of [selRing, ...pulses]) r.position.set(tw.t.x, 0.07, tw.t.z);
    selRing.scale.setScalar(0.92 + 0.04 * Math.sin(t * 2));
    pulses.forEach((p, i) => {
      const live = state.mood === 'running' || (state.mood === 'ok' && state.okFor < 1.6 && i === 0);
      const prog = state.mood === 'ok' ? state.okFor / 1.6 : (t * 0.8 + i * 0.5) % 1;
      p.scale.setScalar(1 + prog * 1.9);
      pulseMats[i].opacity = live ? 0.75 * (1 - prog) : 0;
    });
    state.okFor += dt;
    beam.visible = state.mood === 'ok';
    beam.position.set(tw.t.x, 3.5, tw.t.z);
    beamMat.opacity = 0.16 + 0.07 * Math.sin(t * 3);
    const run = state.mood === 'running' && activePath.length > 1;
    packets.forEach((p, i) => {
      p.visible = run;
      if (run) placeOnPath(p, (t * 0.32 + i / packets.length) % 1);
    });
  }

  function anchorLabel(l: Label): void {
    tmp.copy(l.anchor).project(camera);
    l.el.style.visibility = tmp.z < 1 ? (worldMode ? 'visible' : '') : 'hidden';
    l.el.style.transform = `translate(${((tmp.x * 0.5 + 0.5) * size.w).toFixed(1)}px, ${((-tmp.y * 0.5 + 0.5) * size.h).toFixed(1)}px) translate(-50%, -50%)`;
  }

  /**
   * Etiqueta del subagente que el puntero toca o, si no toca ninguno, del más reciente; y «+N» del bloque agregado.
   * Se escribe el texto solo cuando cambia.
   */
  function updateAgentLabels(): void {
    let focus = swarm.newest;
    if (pointer.inside) {
      let best = HOVER_PX * HOVER_PX;
      for (let i = 0; i < MORE_SLOT; i += 1) {
        const v = views[i];
        const d = (v.sx - pointer.x) ** 2 + (v.sy - pointer.y) ** 2;
        if (v.present && v.onScreen && d < best) {
          best = d;
          focus = i;
        }
      }
    }
    const v = activeTower && focus >= 0 ? views[focus] : null;
    agentTag.el.hidden = !v || !v.present;
    if (v?.present) {
      const who = shorten(shortTitle(v.label).text, 18);
      const action = v.tool ? shorten(shortTitle(v.tool).text, 28) : '';
      const text = action ? `${who} · ${action}` : `${v.kind || 'agente'} · ${who}`;
      if (text !== agentTag.text) {
        agentTag.text = text;
        agentTag.el.textContent = text;
        agentTag.el.title = v.tool || v.label;
      }
      agentTag.el.dataset.state = v.state;
      agentTag.el.dataset.busy = String(!!v.tool && isLive(v.state));
      agentTag.anchor.set(v.wx, v.wy + 0.32, v.wz);
      anchorLabel(agentTag);
    }
    const more = views[MORE_SLOT];
    moreTag.el.hidden = !activeTower || !more.present || more.h < 0.05;
    if (!moreTag.el.hidden) {
      moreTag.el.textContent = more.label;
      moreTag.anchor.set(more.wx, more.wy + 0.3, more.wz);
      anchorLabel(moreTag);
    }
  }

  /** Proyecta las etiquetas DOM sobre el canvas con una sola escritura de `transform` cada una. */
  function updateLabels(): void {
    for (const l of labels) if (l !== mark) anchorLabel(l);
    if (mark && activeTower && !mark.el.hidden) {
      mark.anchor.set(activeTower.t.x, 0.1 + activeTower.t.h + 0.8, activeTower.t.z);
      anchorLabel(mark);
    }
    updateAgentLabels();
  }

  function frame(dt: number, t: number): void {
    if (disposed) return;
    clock = t;
    moveCamera(dt, t);
    updateTowers(dt, t);
    updateSwarm(dt, t);
    updateEffects(dt, t);
    updateLabels();
    reportInspectAnchor();
    syncRocket();
    rocket?.frame(dt, t);
    renderer.render(scene, camera);
  }

  const onPointerMove = (e: PointerEvent): void => {
    const box = host.getBoundingClientRect();
    pointer.x = e.clientX - box.left;
    pointer.y = e.clientY - box.top;
    pointer.inside = true;
    if (!worldMode || !orbit.dragging || e.pointerId !== orbit.pointerId) return;
    const dx = e.clientX - orbit.sx;
    const dy = e.clientY - orbit.sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) orbit.moved = true;
    orbit.az -= dx * 0.008;
    orbit.el = Math.min(1.35, Math.max(0.28, orbit.el + dy * 0.004));
    orbit.sx = e.clientX;
    orbit.sy = e.clientY;
  };
  const onPointerLeave = (): void => {
    pointer.inside = false;
  };
  const onPointerDown = (e: PointerEvent): void => {
    if (!worldMode || e.button !== 0 || e.target !== canvas) return;
    orbit.dragging = true;
    orbit.moved = false;
    orbit.pointerId = e.pointerId;
    orbit.sx = e.clientX;
    orbit.sy = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  };
  const endOrbitDrag = (e: PointerEvent): void => {
    if (!orbit.dragging || e.pointerId !== orbit.pointerId) return;
    const moved = orbit.moved;
    orbit.dragging = false;
    orbit.pointerId = -1;
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* ya liberado */ }
    if (moved || !hooks.onSelectSession) return;
    pickSessionAt(e.clientX, e.clientY);
  };

  /** El botón nativo entrega la misma selección con puntero, Enter o Espacio. */
  const onLabelClick = (e: MouseEvent): void => {
    if (!(e.target instanceof Element)) return;
    const button = e.target.closest<HTMLButtonElement>('button[data-session-id]');
    const id = button?.dataset.sessionId;
    if (button && id && labelLayer.contains(button)) hooks.onSelectSession?.(id);
  };

  /** Elige la torre bajo el puntero (clic sin arrastre); el vacío cierra la inspección. */
  function pickSessionAt(clientX: number, clientY: number): void {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const point = new THREE.Vector2(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(point, camera);
    scene.updateMatrixWorld(true);
    const targets: ThreeNs.Object3D[] = towers.flatMap((tw) => [tw.slab, ...tw.segs, tw.cap]);
    if (activeTower && plaza.visible) targets.push(plaza, agentBodies, agentCaps);
    const hit = raycaster.intersectObjects(targets, false)[0];
    if (!hit) {
      hooks.onClearFocus?.();
      return;
    }
    const owner = towers.find((tw) => tw.slab === hit.object || tw.group === hit.object.parent);
    const session = owner ?? (hit.object === plaza || hit.object === agentBodies || hit.object === agentCaps ? activeTower : null);
    if (session) hooks.onSelectSession?.(session.t.id);
  }

  const onWheel = (e: WheelEvent): void => {
    if (!worldMode) return;
    e.preventDefault();
    const factor = Math.exp(Math.sign(e.deltaY) * 0.08);
    orbit.dist = Math.min(2.4, Math.max(0.42, orbit.dist * factor));
  };

  const onLost = (e: Event): void => {
    e.preventDefault();
    if (!disposed) hooks.onLost();
  };

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerup', endOrbitDrag);
    canvas.removeEventListener('pointercancel', endOrbitDrag);
    canvas.removeEventListener('wheel', onWheel);
    labelLayer.removeEventListener('click', onLabelClick);
    host.removeEventListener('pointermove', onPointerMove);
    host.removeEventListener('pointerleave', onPointerLeave);
    rocket?.dispose();
    clearTree();
    if (activeLine) activeLine.geometry.dispose();
    scene.clear();
    fixed.forEach((o) => o.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    labelLayer.replaceChildren();
    if (worldMode) delete host.dataset.world;
  }

  canvas.addEventListener('webglcontextlost', onLost);
  if (worldMode) {
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', endOrbitDrag);
    canvas.addEventListener('pointercancel', endOrbitDrag);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    labelLayer.addEventListener('click', onLabelClick);
    canvas.style.cursor = 'grab';
  }
  host.addEventListener('pointermove', onPointerMove);
  host.addEventListener('pointerleave', onPointerLeave);
  setSwarm(EMPTY_ASSIGNMENT);
  resize();
  return { setModel, setMood, setSwarm, setInspect, setShip, resetView, frame, resize, dispose };
}
