/**
 * Paisaje FSN en WebGL: suelo cuadriculado oscuro, proyectos como losas, sesiones como torres azules unidas por cables
 * y subagentes como bloques sobre una plaza delante de la torre activa: suben al nacer, brillan y envían paquetes por su
 * cable mientras trabajan, se hunden al terminar y parpadean en ámbar (esperan) o rojo (error). Las etiquetas y marcas
 * son DOM sobre el canvas.
 *
 * Los bloques comparten una geometría y se dibujan con tres `InstancedMesh` (cuerpos, tapas y paquetes): el coste no
 * crece con su número. Sin sombras y con tope de `devicePixelRatio`.
 *
 * Este módulo NO importa three: recibe el módulo ya cargado (`effects.ts` lo trae con `import('three')`), así three
 * solo existe en memoria mientras la piel está activa y el módulo se puede analizar sin él.
 */
import type * as ThreeNs from 'three';
import { shortTitle } from '../../features/chat/swarm-summary.ts';
import { buildLayout, heightOf, shorten, type FsnSession, type Layout, type Tower } from './layout.ts';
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

/** Bloques de subagentes: base de la plaza, tamaño, altura por estado y colores (cuerpo y tapa) por estado. */
const PLAZA_Y = 0.06;
const AGENT_SIZE = 0.44;
const MORE_SIZE = 0.7;
const AGENT_H: Readonly<Record<AgentState, number>> = { working: 0.85, waiting: 0.85, failed: 0.85, done: 0.1, stopped: 0.1 };
const AGENT_BODY: Readonly<Record<AgentState, number>> = { working: 0x2a86c4, waiting: 0x9a6a14, failed: 0xa02a3c, done: 0x1a3868, stopped: 0x1c2a4a };
const AGENT_CAP: Readonly<Record<AgentState, number>> = { working: 0x45d0ff, waiting: 0xffb020, failed: 0xff4d62, done: 0x55e08f, stopped: 0x7f95d0 };
const MORE_BODY = 0x4a5fa8;
const MORE_CAP = 0xe8f0ff;
/** Tiempo (s) que dura el destello al nacer un bloque. */
const SPAWN_FLASH = 0.8;
/** Distancia en píxeles a la que un puntero «toca» un bloque para mostrar su etiqueta. */
const HOVER_PX = 22;
/** Cuánto se acerca la cámara al subagente más reciente (0 = torre, 1 = subagente). */
const FOCUS_BLEND = 0.3;
/** Factor de acercamiento de la cámara cuando hay plaza de subagentes. */
const SWARM_CLOSE = 0.7;

/** Controlador del paisaje que usa `effects.ts`. */
export interface Scene {
  /** Actualiza las sesiones; reconstruye el árbol solo si cambió su conjunto. */
  setModel(sessions: readonly FsnSession[]): void;
  setMood(mood: string): void;
  /** Fija los subagentes de la torre activa (casillas ya repartidas por `assignSlots`). */
  setSwarm(swarm: Assignment): void;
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
}

interface TowerView {
  t: Tower;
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
  el: HTMLSpanElement;
  anchor: ThreeNs.Vector3;
}

/** Un bloque de subagente (o el agregado «+N» en `MORE_SLOT`). */
interface AgentView {
  /** `true` mientras la casilla tiene dueño; si no, el bloque se hunde y desaparece. */
  present: boolean;
  key: string;
  state: AgentState;
  kind: string;
  label: string;
  /** Altura actual (animada hacia la del estado). */
  h: number;
  /** Reloj en que nació, para el destello. */
  born: number;
  body: ThreeNs.Color;
  cap: ThreeNs.Color;
  /** Posición en pantalla (px) del último fotograma; sirve al puntero. */
  sx: number;
  sy: number;
  onScreen: boolean;
  /** Parte alta del bloque en el mundo (ancla de su etiqueta). */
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
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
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
  /** Cuerpos y tapas de los subagentes: una malla instanciada por capa, con el color de cada casilla. */
  const instanced = <M extends ThreeNs.Material>(geo: ThreeNs.BufferGeometry, mat: M): ThreeNs.InstancedMesh<ThreeNs.BufferGeometry, M> => {
    const mesh = new THREE.InstancedMesh(geo, mat, SLOT_COUNT);
    for (let i = 0; i < SLOT_COUNT; i += 1) mesh.setColorAt(i, white);
    mesh.frustumCulled = false;
    mesh.visible = false;
    dynamic.add(mesh);
    own(mesh);
    return mesh;
  };
  const agentBodies = instanced(boxGeo, own(new THREE.MeshLambertMaterial({ color: 0xffffff })));
  const agentCaps = instanced(boxGeo, own(new THREE.MeshBasicMaterial({ color: 0xffffff })));
  const agentPackets = instanced(packetGeo, own(new THREE.MeshBasicMaterial({ color: 0xffffff })));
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
    present: false, key: '', state: 'working', kind: '', label: '', h: 0, born: 0, body: new THREE.Color(), cap: new THREE.Color(), sx: 0, sy: 0, onScreen: false, wx: 0, wy: 0, wz: 0,
  }));
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = v3(0, 0, 0);
  const scl = v3(1, 1, 1);
  const tint = new THREE.Color();
  let swarm: Assignment = EMPTY_ASSIGNMENT;
  let swarmRows = 0;
  let swarmLive = false;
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

  function addLabel(text: string, anchor: ThreeNs.Vector3, cls: string): Label {
    const el = document.createElement('span');
    el.className = `fsn__tag ${cls}`;
    el.textContent = text;
    labelLayer.appendChild(el);
    const rec = { el, anchor };
    labels.push(rec);
    return rec;
  }

  function slab(w: number, h: number, d: number, x: number, z: number, color: number): void {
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
  }

  function buildTower(t: Tower): TowerView {
    slab(1.5, 0.1, 1.5, t.x, t.z, 0x14295e);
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
    const tag = addLabel('', v3(t.x, 0, t.z + 0.95), 'fsn__tag--tower');
    return { t, group, segs, cap, capMat, bodyMat, outline, tag, h: 0.1, seg: ERROR_OFFSETS.map(() => [0, 0, 0, 0]) };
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
      Object.assign(v, { state: dot.state, kind: dot.kind, label: dot.label });
    });
    const more = views[MORE_SLOT];
    more.present = next.overflow > 0;
    more.label = `+${next.overflow}`;
    canvas.dataset.agents = String(shownCount(next));
    canvas.dataset.agentsMore = String(next.overflow);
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

  function updateTowers(dt: number, t: number): void {
    const kh = 1 - Math.exp(-dt * 5);
    const ke = 1 - Math.exp(-dt * 4);
    for (const tw of towers) {
      const isActive = tw === activeTower;
      const broken = isActive && state.mood === 'error';
      tw.h = lerp(tw.h, tw.t.h, kh);
      const sh = tw.h / 3;
      tw.segs.forEach((s, i) => {
        const off = tw.seg[i];
        const goal = broken ? ERROR_OFFSETS[i] : ERROR_OFFSETS[0];
        for (let j = 0; j < 4; j += 1) off[j] = lerp(off[j], goal[j], ke);
        s.scale.set(0.9, sh * 0.98, 0.9);
        s.position.set(off[0], sh * (i + 0.5) + off[1], off[2]);
        s.rotation.z = off[3];
      });
      tw.cap.position.set(tw.seg[2][0], tw.h + 0.05 + tw.seg[2][1], tw.seg[2][2]);
      tw.cap.rotation.z = tw.seg[2][3];
      const pulse = state.mood === 'running' && tw.t.status === 'busy' ? 0.6 + 0.4 * Math.sin(t * 5 + tw.t.x) : isActive && !swarmLive ? breath(t, 0.82, 1) : 1;
      tw.capMat.color.setHex(broken ? MOOD_ACCENT.error : CAP[tw.t.status] ?? CAP.idle).multiplyScalar(pulse);
      tw.bodyMat.color.setHex(broken ? BODY_ERROR : isActive ? BODY_ACTIVE : BODY);
      tw.outline.visible = isActive && !broken;
      tw.outline.scale.set(0.98, tw.h + 0.1, 0.98);
      tw.outline.position.y = (tw.h + 0.1) / 2;
    }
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

  /** Oculta una casilla (escala cero) en las tres mallas instanciadas y en su cable. */
  function hideSlot(i: number): void {
    m4.makeScale(0, 0, 0);
    agentBodies.setMatrixAt(i, m4);
    agentCaps.setMatrixAt(i, m4);
    agentPackets.setMatrixAt(i, m4);
    linkPos.array.fill(0, i * 6, i * 6 + 6);
    views[i].onScreen = false;
  }

  /**
   * Coloca y colorea cada bloque de subagente, sus cables y paquetes, y la plaza. Los activos suben y brillan; los
   * terminados se hunden y se apagan; los que esperan o fallan parpadean; los paquetes viajan solo por los que trabajan.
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
      const goal = v.present ? (more ? 0.45 : AGENT_H[v.state]) : 0;
      v.h = lerp(v.h, goal, goal > v.h ? rise : sink);
      if (!v.present && v.h < 0.012) {
        v.h = 0;
        hideSlot(i);
        return;
      }
      const off = slotOffset(i);
      const x = tw.t.x + off.dx;
      const z = tw.t.z + off.dz;
      const side = more ? MORE_SIZE : AGENT_SIZE;
      const bob = !more && v.present && v.state === 'working' ? 0.04 * Math.sin(t * 3.2 + i * 1.3) : 0;
      const h = Math.max(0.02, v.h + bob);
      v.body.lerp(tint.setHex(more ? MORE_BODY : AGENT_BODY[v.state]), dye);
      const fade = v.present ? 1 : Math.min(1, v.h / 0.3);
      tint.setHex(more ? MORE_CAP : AGENT_CAP[v.state]).multiplyScalar(capLevel(v, i, t) * fade);
      v.cap.copy(tint).lerp(white, Math.max(0, 1 - (t - v.born) / SPAWN_FLASH) * 0.8);
      pos.set(x, PLAZA_Y + h / 2, z);
      scl.set(side, h, side);
      agentBodies.setMatrixAt(i, m4.compose(pos, quat, scl));
      agentBodies.setColorAt(i, v.body);
      pos.y = PLAZA_Y + h + 0.03;
      scl.set(side * 0.98, 0.06, side * 0.98);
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
      v.wy = PLAZA_Y + h;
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
    l.el.style.visibility = tmp.z < 1 ? '' : 'hidden';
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
      const text = `${v.kind || 'agente'} · ${shorten(shortTitle(v.label).text, 26)}`;
      if (text !== agentTag.text) {
        agentTag.text = text;
        agentTag.el.textContent = text;
      }
      agentTag.el.dataset.state = v.state;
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
    renderer.render(scene, camera);
  }

  const onPointerMove = (e: PointerEvent): void => {
    const box = host.getBoundingClientRect();
    pointer.x = e.clientX - box.left;
    pointer.y = e.clientY - box.top;
    pointer.inside = true;
  };
  const onPointerLeave = (): void => {
    pointer.inside = false;
  };

  const onLost = (e: Event): void => {
    e.preventDefault();
    if (!disposed) hooks.onLost();
  };

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    canvas.removeEventListener('webglcontextlost', onLost);
    host.removeEventListener('pointermove', onPointerMove);
    host.removeEventListener('pointerleave', onPointerLeave);
    clearTree();
    if (activeLine) activeLine.geometry.dispose();
    scene.clear();
    fixed.forEach((o) => o.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    labelLayer.replaceChildren();
  }

  canvas.addEventListener('webglcontextlost', onLost);
  host.addEventListener('pointermove', onPointerMove);
  host.addEventListener('pointerleave', onPointerLeave);
  setSwarm(EMPTY_ASSIGNMENT);
  resize();
  return { setModel, setMood, setSwarm, frame, resize, dispose };
}
