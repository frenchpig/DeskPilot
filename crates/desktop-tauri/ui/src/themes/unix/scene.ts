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
import { buildCityLayout } from '../consejo/city-layout.ts';
import { buildLayout, heightOf, shorten, type FsnSession, type Layout, type Tower } from './layout.ts';
import { createRocketFx, type RocketFx, type RocketPhase } from './rocket.ts';
import { AGENT_COLS, AGENT_PITCH, AGENT_Z0, EMPTY_ASSIGNMENT, MORE_SLOT, SLOT_COUNT, isLive, plazaRows, shownCount, slotOffset, type AgentState, type Assignment } from './swarm.ts';
import {
  aeroWireSegs,
  buildAeroFlora,
  buildAeroFountain,
  buildAeroPool,
  buildAeroSky,
  createAeroGeos,
  decorateAeroMonitor,
  layoutAeroMonitor,
  spawnAeroBubbles,
  type AeroGeos,
} from '../aero/world-build.ts';
import { createAeroSky, type AeroSky } from '../aero/world-sky.ts';
import { buildCrtDiskStack, buildCrtMainframe, createCrtGeos, layoutCrtMonitor, type CrtGeos } from '../crt/world-build.ts';
import {
  buildLlamaPlayer,
  buildLlamaTray,
  createLlamaGeos,
  layoutLlamaDeck,
  llamaWireSegs,
  type LlamaGeos,
} from '../llama/world-build.ts';
import {
  buildManivelaCartSlot,
  buildManivelaConsole,
  createManivelaGeos,
  layoutManivelaToy,
  manivelaWireSegs,
  type ManivelaGeos,
} from '../manivela/world-build.ts';
import {
  buildCityHall,
  buildPark,
  buildRoads,
  createBuildingFx,
  createConsejoGeos,
  createConsejoMats,
  createGrassTexture,
  createSkyTexture,
  layoutConsejoBuilding,
  updateBuildingFx,
  waveFlag,
  type BuildingFx,
  type ConsejoGeos,
  type ConsejoMats,
} from '../consejo/world-build.ts';
import { createCity, type City } from '../consejo/world-city.ts';
import {
  buildTurboIde,
  buildTurboPanel,
  createTurboGeos,
  layoutTurboWindow,
  turboWireSegs,
  type TurboGeos,
} from '../turbo/world-build.ts';
import { buildTuiProjectFrame, buildTuiShell, createTuiGeos, dashedWireSegs, layoutTuiPanel, type TuiGeos } from '../tui/world-build.ts';
import { createAmbient, type Ambient } from './world-ambient.ts';
import {
  buildFsnRoot,
  buildFsnWires,
  createFsnAtmosphere,
  createFsnKit,
  createFsnTowerSkin,
  decorateFsnDeck,
  type FsnAtmosphere,
  type FsnKit,
  type FsnRoot,
  type FsnWires,
} from './world-fsn.ts';
import { createFsnTraffic, type FsnTraffic } from './world-fsn-traffic.ts';
import {
  createSkinDeck, createSkinRoot, createTowerSkin, createWires, createWorldFx,
  type SkinAnimator, type TowerSkin, type WiresFx, type WorldFx,
} from './world-fx.ts';
import { UNIX_WORLD, type WorldPalette } from './world-palette.ts';

type Three = typeof ThreeNs;

/** Valor entre `lo` y `hi` que respira despacio (≈0,14 Hz) cuando no hay subagentes que atender. */
const breath = (t: number, lo: number, hi: number): number => lo + (hi - lo) * (0.5 + 0.5 * Math.sin(t * 0.9));

const MAX_DPR = 1.5;
const MARK_TEXT: Readonly<Record<string, string>> = { waiting: '?', ok: '✓', error: '×' };
/** Altura de la marca sobre la torre cuando hay cohete Ship it (libra plataforma, torre de servicio y ojiva). */
const MARK_OVER_ROCKET = 2.4;
const CAM = { dist: 8.6, height: 6.6, azimuth: 0.32, drift: 0.16, intro: { dist: 30, height: 20 } };
const ERROR_OFFSETS: readonly (readonly number[])[] = [[0, 0, 0, 0], [0.28, 0.06, 0.1, 0.32], [-0.5, -0.18, -0.2, -0.62]];
/** Extra de altura cuando la torre está activa y trabajando (crece, no se desarma). */
const BUSY_GROW = 1.14;
/** Anchura de cada tramo de la torre Unix: escalonada hacia arriba. */
const FSN_TIERS = [0.92, 0.8, 0.68] as const;

/** Personas y estaciones: todas las piezas son cajas de una sola geometría compartida. */
const PLAZA_Y = 0.06;
const MORE_SIZE = 0.7;
const WORKER_H = 0.85;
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

/** Controlador del paisaje que usa `effects.ts`. */
export interface Scene {
  /** Actualiza las sesiones; reconstruye el árbol solo si cambió su conjunto. */
  setModel(sessions: readonly FsnSession[]): void;
  setMood(mood: string): void;
  /** Fija los subagentes de la torre activa (casillas ya repartidas por `assignSlots`). */
  setSwarm(swarm: Assignment): void;
  /**
   * Resalta el bloque de un subagente (brillo, cable y etiqueta) mientras la persona lo señala en el chat.
   * @param key clave `agentKey` del subagente, o `null` para quitar el resalte.
   */
  setHighlight(key: string | null): void;
  /**
   * Encuadre del modo Mundo cuando un panel tapa parte del lienzo: la escena sigue ocupando todo, pero lo que la cámara
   * mira se dibuja centrado en la franja libre.
   * @param center centro horizontal de la franja libre, en fracción del ancho (0.5 = centro del lienzo).
   * @param span ancho de la franja libre, en fracción del ancho (1 = todo el lienzo).
   */
  setFrame(center: number, span: number): void;
  /**
   * En modo Mundo: acerca la cámara a la torre activa (`true`) o vuelve a la vista general.
   * La torre permanece intacta (estilo FSN); solo el fallo rojo la desarma.
   */
  setFocus(open: boolean): void;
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
  /** Clic en el vacío del mundo: quita el foco de cámara y pliega el chat. */
  onClearFocus?(): void;
  /** Paleta de la piel activa (por defecto Unix). */
  palette?: WorldPalette;
}

interface TowerView {
  t: Tower;
  slab: ThreeNs.Mesh;
  group: ThreeNs.Group;
  segs: ThreeNs.Mesh[];
  cap: ThreeNs.Mesh;
  capMat: ThreeNs.MeshBasicMaterial | ThreeNs.MeshPhongMaterial;
  bodyMat: ThreeNs.MeshLambertMaterial | ThreeNs.MeshPhongMaterial | ThreeNs.MeshBasicMaterial;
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
  const pal = hooks.palette ?? UNIX_WORLD;
  if (worldMode) host.dataset.world = 'true';
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  const crisp = pal.form === 'consejo';
  renderer.setPixelRatio(worldMode && !crisp ? 1 : Math.min(window.devicePixelRatio || 1, crisp ? 1.5 : MAX_DPR));
  renderer.setClearColor(pal.clear, 1);
  const canvas = renderer.domElement;
  canvas.className = 'fsn__canvas';
  canvas.setAttribute('aria-hidden', 'true');
  // Estilo propio del nodo (CSSOM): sin effects.css el canvas, en flujo, agrandaría al visor en cada setSize.
  for (const [name, value] of Object.entries({ position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' })) canvas.style.setProperty(name, value);
  host.prepend(canvas);
  const labelLayer = host.querySelector<HTMLElement>('.fsn__labels') ?? host;

  const v3 = (x: number, y: number, z: number): ThreeNs.Vector3 => new THREE.Vector3(x, y, z);
  const scene = new THREE.Scene();
  const crtForm = pal.form === 'crt';
  const tuiForm = pal.form === 'tui';
  const aeroForm = pal.form === 'aero';
  const manivelaForm = pal.form === 'manivela';
  const llamaForm = pal.form === 'llama';
  const turboForm = pal.form === 'turbo';
  const consejoForm = pal.form === 'consejo';
  const fsnForm = pal.form === 'fsn';
  /** Ciudad de datos con cielo, horizonte y atmósfera: solo en el mundo completo de Unix. */
  const fsnWorld = fsnForm && worldMode;
  const styled = crtForm || tuiForm || aeroForm || manivelaForm || llamaForm || turboForm;
  /** Pieles con mundo propio que no tienen ramas en esta escena: todo entra por los hooks de `world-fx.ts`. */
  const customWorld = worldMode && !fsnForm && !consejoForm && !styled;
  scene.fog = new THREE.Fog(
    pal.clear,
    pal.fog?.[0] ?? (fsnWorld ? 24 : consejoForm ? 26 : aeroForm ? 18 : manivelaForm ? 22 : llamaForm ? 14 : turboForm ? 16 : styled ? 10 : 15),
    pal.fog?.[1] ?? (fsnWorld ? 105 : consejoForm ? 70 : aeroForm ? 48 : manivelaForm ? 55 : llamaForm ? 36 : turboForm ? 40 : styled ? 28 : 38),
  );
  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, fsnWorld ? 180 : 80);
  scene.add(new THREE.HemisphereLight(
    pal.hemiSky,
    pal.hemiGround,
    pal.light?.hemi ?? (consejoForm ? 1.05 : aeroForm ? 2.8 : manivelaForm ? 1.2 : llamaForm ? 1.6 : turboForm ? 1.4 : styled ? 1.8 : 2.4),
  ));
  const sun = new THREE.DirectionalLight(
    pal.sun,
    pal.light?.sun ?? (consejoForm ? 3.6 : aeroForm ? 3.8 : manivelaForm ? 0.6 : llamaForm ? 2.4 : turboForm ? 1.2 : styled ? 2.2 : 3),
  );
  sun.position.set(aeroForm ? 8 : consejoForm ? -10 : -5, aeroForm ? 12 : consejoForm ? 9 : 9, aeroForm ? -4 : consejoForm ? 1 : 6);
  scene.add(sun);
  if (consejoForm) {
    // Sombras suaves del sol, tonos de cine y cielo en degradado: lo que separa una maqueta plana de una ciudad con volumen.
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 50 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
  }
  if (aeroForm) {
    const fill = new THREE.DirectionalLight(0xb8e8ff, 1.4);
    fill.position.set(-6, 4, 8);
    scene.add(fill);
  }
  if (manivelaForm) scene.add(new THREE.AmbientLight(pal.clear, 1.8));
  if (llamaForm) scene.add(new THREE.AmbientLight(0x1a3038, 1.1));
  if (turboForm) scene.add(new THREE.AmbientLight(0x0000aa, 2.0));

  /** Recursos fijos (viven mientras viva el paisaje) y recursos del árbol actual (se liberan al reconstruirlo). */
  const fixed: { dispose(): void }[] = [];
  let tree: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(o: T, bag: { dispose(): void }[] = fixed): T => {
    bag.push(o);
    return o;
  };
  if (consejoForm) scene.background = own(createSkyTexture(THREE, 0x4f8fd0, pal.clear));
  const world = new THREE.Group();
  const treeGroup = new THREE.Group();
  const dynamic = new THREE.Group();
  world.add(treeGroup);
  scene.add(world, dynamic);
  const rocket: RocketFx | null = worldMode ? createRocketFx(THREE, dynamic, pal.form) : null;
  /** Sesión cuyo cohete Ship it está en juego (solo mundo). */
  let shipSession: string | null = null;
  let shipPhase: RocketPhase = 'idle';

  const floorMat = aeroForm
    ? own(new THREE.MeshPhongMaterial({
      color: pal.floor,
      shininess: 28,
      specular: 0xa8e090,
    }))
    : consejoForm
      ? own(new THREE.MeshLambertMaterial({ color: pal.floor, map: own(createGrassTexture(THREE)) }))
      : fsnWorld
        ? own(new THREE.MeshLambertMaterial({ color: 0xffffff }))
        : own(new THREE.MeshBasicMaterial({ color: pal.floor }));
  const floor = new THREE.Mesh(own(new THREE.PlaneGeometry(fsnWorld ? 220 : 60, fsnWorld ? 220 : 60)), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.01;
  const gridDiv = pal.grid?.divisions ?? (crtForm ? 24 : tuiForm ? 64 : aeroForm ? 16 : manivelaForm ? 32 : llamaForm ? 20 : turboForm ? 40 : 48);
  const grid = new THREE.GridHelper(48, gridDiv, pal.gridMajor, pal.gridMinor);
  const gridRed = new THREE.GridHelper(48, gridDiv, pal.gridErrorMajor, pal.gridErrorMinor);
  gridRed.visible = false;
  if (aeroForm || consejoForm || fsnWorld || pal.grid?.visible === false) grid.visible = false; // césped / cuadrícula de datos propia, sin rejilla dura
  if (manivelaForm) {
    // Rejilla gruesa 1-bit: solo mayor, sin soft.
    const mats = Array.isArray(grid.material) ? grid.material : [grid.material];
    mats.forEach((m, i) => {
      m.transparent = true;
      m.opacity = i === 0 ? 0.55 : 0.2;
    });
  }
  floor.receiveShadow = true;
  /** Hace que las mallas opacas de un grupo proyecten y reciban sombra (solo la ciudad del Consejo la activa). */
  const enableShadows = (root: ThreeNs.Object3D): void => {
    root.traverse((o) => {
      const m = o as ThreeNs.Mesh;
      if (!m.isMesh) return;
      m.receiveShadow = true;
      m.castShadow = !(m.material as ThreeNs.Material).transparent;
    });
  };
  world.add(floor);
  for (const g of [grid, gridRed]) {
    own(g.geometry);
    own(g.material as ThreeNs.Material);
    world.add(g);
  }
  /** Scanlines CRT o celdas TUI en el suelo. */
  if (crtForm || tuiForm) {
    const scanMat = own(new THREE.MeshBasicMaterial({
      color: pal.wire,
      transparent: true,
      opacity: tuiForm ? 0.05 : 0.07,
      depthWrite: false,
    }));
    const stripeGeo = own(new THREE.PlaneGeometry(50, tuiForm ? 0.04 : 0.08));
    const count = tuiForm ? 28 : 14;
    const pitch = tuiForm ? 1.4 : 2.8;
    for (let i = 0; i < count; i += 1) {
      const stripe = new THREE.Mesh(stripeGeo, scanMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(0, 0.02, -18 + i * pitch);
      world.add(stripe);
    }
  }
  /** Tramado Bayer al suelo (píxeles de tinta). */
  if (manivelaForm) {
    const dotMat = own(new THREE.MeshBasicMaterial({ color: pal.wire }));
    const dotGeo = own(new THREE.BoxGeometry(0.08, 0.02, 0.08));
    for (let ix = -10; ix <= 10; ix += 1) {
      for (let iz = -10; iz <= 10; iz += 1) {
        if ((ix + iz) % 2 !== 0) continue;
        if ((ix * iz) % 3 === 0) continue;
        const dot = new THREE.Mesh(dotGeo, dotMat);
        dot.position.set(ix * 1.6, 0.01, iz * 1.6);
        world.add(dot);
      }
    }
  }
  /** Escritorio Turbo: puntos VGA cada 4 unidades. */
  if (turboForm) {
    const dotMat = own(new THREE.MeshBasicMaterial({ color: 0x5555aa }));
    const dotGeo = own(new THREE.BoxGeometry(0.1, 0.02, 0.1));
    for (let ix = -12; ix <= 12; ix += 1) {
      for (let iz = -12; iz <= 12; iz += 1) {
        if ((ix + iz) % 2 !== 0) continue;
        const dot = new THREE.Mesh(dotGeo, dotMat);
        dot.position.set(ix * 1.2, 0.01, iz * 1.2);
        world.add(dot);
      }
    }
  }

  const ambient: Ambient | null = worldMode ? createAmbient(THREE, pal, world, own) : null;
  const calmMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const boxGeo = own(new THREE.BoxGeometry(1, 1, 1));
  const edgeGeo = own(new THREE.EdgesGeometry(boxGeo));
  const aeroSlabGeo = aeroForm ? own(new THREE.CylinderGeometry(0.5, 0.5, 1, 40)) : boxGeo;
  const edgeMatSoft = own(new THREE.LineBasicMaterial({ color: pal.edgeSoft, transparent: true, opacity: styled ? 0.9 : 0.7 }));
  const edgeMatActive = own(new THREE.LineBasicMaterial({ color: pal.edgeActive }));
  const wireMat = own(new THREE.LineBasicMaterial({ color: pal.wire, transparent: true, opacity: 0.85 }));
  const pathMat = own(new THREE.LineBasicMaterial({ color: pal.path }));
  const packetMat = own(new THREE.MeshBasicMaterial({
    color: pal.packet,
    transparent: styled && !manivelaForm && !turboForm,
    opacity: manivelaForm || turboForm ? 1 : styled ? 0.95 : 1,
    blending: (styled && !manivelaForm && !turboForm) || llamaForm ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: !styled || manivelaForm || turboForm,
  }));
  const crtGeos: CrtGeos | null = crtForm ? createCrtGeos(THREE, own) : null;
  const tuiGeos: TuiGeos | null = tuiForm ? createTuiGeos(THREE, own) : null;
  const aeroGeos: AeroGeos | null = aeroForm ? createAeroGeos(THREE, own) : null;
  const manivelaGeos: ManivelaGeos | null = manivelaForm ? createManivelaGeos(THREE, own) : null;
  const llamaGeos: LlamaGeos | null = llamaForm ? createLlamaGeos(THREE, own) : null;
  const turboGeos: TurboGeos | null = turboForm ? createTurboGeos(THREE, own) : null;
  const consejoGeos: ConsejoGeos | null = consejoForm ? createConsejoGeos(THREE, own) : null;
  const consejoMats: ConsejoMats | null = consejoForm && consejoGeos ? createConsejoMats(THREE, own) : null;
  const city: City | null = worldMode && consejoGeos && consejoMats ? createCity(THREE, world, own, consejoGeos, consejoMats) : null;
  if (city) enableShadows(world);
  const fsnKit: FsnKit | null = fsnWorld ? createFsnKit(THREE, own) : null;
  const fsnAtmo: FsnAtmosphere | null = fsnWorld && fsnKit
    ? createFsnAtmosphere(THREE, scene, world, own, pal, floorMat as ThreeNs.MeshLambertMaterial)
    : null;
  const fsnTraffic: FsnTraffic | null = fsnWorld ? createFsnTraffic(THREE, world, own, pal) : null;
  const worldFx: WorldFx | null = worldMode ? createWorldFx({ THREE, scene, camera, parent: world, own, pal, floor, grid }) : null;
  /** Kernel, cables y pieles de torre del Mundo Unix (se recrean con el árbol). */
  let fsnRoot: FsnRoot | null = null;
  let fsnWires: FsnWires | null = null;
  let fsnSkins = new Map<string, TowerSkin>();
  /** Cables propios de la piel (CRT, TUI, Aero, Manivela, Llama, Turbo) si los define. */
  let skinWires: WiresFx | null = null;
  /** Raíz y cubiertas de proyecto de las pieles sin ramas propias (se recrean con el árbol). */
  let skinAnims: SkinAnimator[] = [];
  const fsnHalo = fsnWorld ? own(new THREE.MeshBasicMaterial({ color: pal.packet, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending })) : null;
  let consejoFlag: ThreeNs.Mesh | null = null;
  /** Grúa, llamas y humo de cada edificio, por sesión (se recrean con el árbol). */
  let consejoFx = new Map<string, BuildingFx>();
  let manivelaRootCrank: ThreeNs.Mesh | null = null;
  let manivelaRootKnob: ThreeNs.Object3D | null = null;
  let llamaRootEqs: ThreeNs.Mesh[] = [];
  const packetGeo = (crtForm && crtGeos)
    ? crtGeos.cursor
    : (tuiForm && tuiGeos)
      ? tuiGeos.cursor
      : (aeroForm && aeroGeos)
        ? aeroGeos.bubble
        : (manivelaForm && manivelaGeos)
          ? manivelaGeos.pixel
          : (llamaForm && llamaGeos)
            ? llamaGeos.bar
            : (turboForm && turboGeos)
              ? turboGeos.cursor
              : own(new THREE.SphereGeometry(0.1, 10, 8));
  /** Burbujas ambient + nubes Frutiger (viven toda la escena). */
  let aeroBubbles: { mesh: ThreeNs.Mesh; phase: number; speed: number; radius: number }[] = [];
  let aeroClouds: ThreeNs.Mesh[] = [];
  let aeroSky: AeroSky | null = null;
  if (aeroForm && aeroGeos) {
    const bubbleMat = own(new THREE.MeshPhongMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.32,
      shininess: 160,
      specular: 0xffffff,
      depthWrite: false,
    }));
    const cloudMat = own(new THREE.MeshPhongMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      shininess: 55,
      specular: 0xe8f6ff,
      depthWrite: false,
    }));
    aeroClouds = buildAeroSky(THREE, world, aeroGeos.sphere, cloudMat);
    aeroBubbles = spawnAeroBubbles(THREE, dynamic, aeroGeos.bubble, bubbleMat, 22);
    aeroSky = createAeroSky(THREE, scene, own, camera);
    floor.visible = false;
  }
  const ringGeo = own(new THREE.RingGeometry(0.98, 1.06, 48));
  const beamGeo = own(new THREE.CylinderGeometry(0.42, 0.42, 7, 20, 1, true));
  const beamMat = own(new THREE.MeshBasicMaterial({ color: pal.moodAccent.ok, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const selMat = own(new THREE.MeshBasicMaterial({ color: pal.edgeActive, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
  const pulseMats = [0, 1].map(() => own(new THREE.MeshBasicMaterial({ color: pal.moodAccent.running, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })));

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
  const plaza = new THREE.Mesh(boxGeo, own(new THREE.MeshLambertMaterial({ color: pal.plaza })));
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
  /** Subagente que la persona señala desde el chat (clave de `agentKey`); su bloque brilla y lleva la etiqueta. */
  let highlightKey: string | null = null;
  /** Ranura visible del subagente resaltado, o `-1`. */
  const litSlot = (): number => highlightKey === null ? -1 : views.findIndex((v, i) => i < MORE_SLOT && v.present && v.key === highlightKey);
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
  /** Foco de cámara en la torre activa (torre intacta). */
  let focused = false;
  let size = { w: 320, h: 250 };
  /** Bloques-archivo sobre las losas de proyecto (vida FSN). */
  let fileBlocks: { mesh: ThreeNs.Mesh; phase: number; project: string }[] = [];
  const fileMat = aeroForm
    ? own(new THREE.MeshPhongMaterial({
      color: pal.file,
      transparent: true,
      opacity: 0.45,
      shininess: 120,
      specular: 0xffffff,
      depthWrite: false,
    }))
    : own(new THREE.MeshLambertMaterial({ color: pal.file }));
  /** Último tamaño aplicado al renderer (0 hasta el primer `resize`). */
  let applied = { w: 0, h: 0 };
  /** Franja libre del lienzo (centro y ancho en fracción): ver `setFrame`. */
  const view = { center: 0.5, span: 1 };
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
    fileBlocks.forEach((fb) => dynamic.remove(fb.mesh));
    fileBlocks = [];
    labels.forEach((l) => l.el.remove());
    labels = [];
    mark = null;
    activeTower = null;
    activeLine = null;
    manivelaRootCrank = null;
    manivelaRootKnob = null;
    llamaRootEqs = [];
    consejoFlag = null;
    consejoFx = new Map();
    fsnRoot = null;
    fsnWires = null;
    skinWires = null;
    skinAnims = [];
    fsnSkins = new Map();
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
    // Aero: islotes circulares de cristal en vez de losas con aristas.
    const m = aeroForm
      ? new THREE.Mesh(aeroSlabGeo, own(new THREE.MeshPhongMaterial({ color, shininess: 120, specular: 0xffffff, transparent: true, opacity: 0.86 }), tree))
      : new THREE.Mesh(boxGeo, own(new THREE.MeshLambertMaterial({ color }), tree));
    m.scale.set(w, h, d);
    m.position.y = h / 2;
    group.add(m);
    if (!aeroForm && !consejoForm) {
      const e = new THREE.LineSegments(edgeGeo, edgeMatSoft);
      e.scale.copy(m.scale);
      e.position.copy(m.position);
      group.add(e);
    }
    group.position.set(x, 0, z);
    treeGroup.add(group);
    return m;
  }

  function buildTower(t: Tower): TowerView {
    const base = slab(
      consejoForm ? 1.3 : aeroForm || manivelaForm || llamaForm || turboForm ? 1.2 : crtForm || tuiForm ? 1.35 : 1.5,
      0.1,
      consejoForm ? 1.1 : manivelaForm ? 1.0 : llamaForm || turboForm ? 0.95 : aeroForm ? 1.2 : crtForm ? 1.1 : tuiForm ? 0.9 : 1.5,
      t.x,
      t.z,
      pal.towerBase,
    );
    const bodyMat = aeroForm
      ? own(new THREE.MeshPhongMaterial({
        color: pal.body,
        transparent: true,
        opacity: 0.38,
        shininess: 160,
        specular: 0xffffff,
        depthWrite: false,
      }), tree)
      : manivelaForm || turboForm
        ? own(new THREE.MeshBasicMaterial({ color: pal.body }), tree)
        : own(new THREE.MeshLambertMaterial({ color: pal.body }), tree);
    const capMat = aeroForm
      ? own(new THREE.MeshPhongMaterial({
        color: pal.cap.idle,
        transparent: true,
        opacity: 0.72,
        shininess: 200,
        specular: 0xffffff,
        depthWrite: false,
      }), tree)
      : own(new THREE.MeshBasicMaterial({
        color: pal.cap.idle,
        transparent: styled && !manivelaForm && !turboForm,
        opacity: manivelaForm || turboForm ? 1 : styled ? 0.95 : 1,
        blending: (styled && !manivelaForm && !turboForm) || llamaForm ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: !styled || manivelaForm || turboForm,
      }), tree);
    const group = new THREE.Group();
    group.position.set(t.x, 0.1, t.z);
    let segs: ThreeNs.Mesh[];
    let cap: ThreeNs.Mesh;
    let outline: ThreeNs.LineSegments;
    if (crtForm && crtGeos) {
      segs = [
        new THREE.Mesh(crtGeos.stand, bodyMat),
        new THREE.Mesh(crtGeos.chassis, bodyMat),
        new THREE.Mesh(crtGeos.screen, capMat),
      ];
      cap = new THREE.Mesh(crtGeos.led, capMat);
      outline = new THREE.LineSegments(edgeGeo, edgeMatActive);
      for (const s of segs) group.add(s);
      group.add(cap, outline);
    } else if (tuiForm && tuiGeos) {
      segs = [
        new THREE.Mesh(tuiGeos.bar, bodyMat),
        new THREE.Mesh(tuiGeos.panel, bodyMat),
        new THREE.Mesh(tuiGeos.panel, capMat),
      ];
      cap = new THREE.Mesh(tuiGeos.bar, capMat);
      outline = new THREE.LineSegments(edgeGeo, edgeMatActive);
      for (const s of segs) group.add(s);
      for (let i = 0; i < 4; i += 1) {
        const row = new THREE.Mesh(tuiGeos.line, capMat);
        row.scale.set(1.05, 0.04, 0.03);
        row.position.set(0, 0.35 + i * 0.16, 0.12);
        group.add(row);
      }
      group.add(cap, outline);
    } else if (aeroForm && aeroGeos) {
      const padMat = own(new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 110, specular: 0xc8f0ff }), tree);
      const bezelMat = own(new THREE.MeshPhongMaterial({
        color: 0x0b3a5c,
        transparent: true,
        opacity: 0.9,
        shininess: 160,
        specular: 0xffffff,
      }), tree);
      const darkMat = own(new THREE.MeshPhongMaterial({ color: 0x2a5878, shininess: 40 }), tree);
      const scanMat = own(new THREE.MeshBasicMaterial({
        map: aeroGeos.scan,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }), tree);
      const glossMat = own(new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }), tree);
      const shadeMat = own(new THREE.MeshBasicMaterial({
        color: 0x1a4a30,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      }), tree);
      segs = [
        new THREE.Mesh(aeroGeos.disc, padMat),
        new THREE.Mesh(aeroGeos.box, bodyMat),
        new THREE.Mesh(aeroGeos.box, capMat),
      ];
      decorateAeroMonitor(THREE, aeroGeos, segs[1], segs[2], {
        bezel: bezelMat, dark: darkMat, shell: bodyMat, knob: padMat, scan: scanMat, gloss: glossMat,
      });
      // Pantallas orientadas hacia la cámara por defecto (azimut 0,55).
      group.rotation.y = 0.5;
      cap = new THREE.Mesh(aeroGeos.bubble, capMat);
      outline = new THREE.LineSegments(edgeGeo, edgeMatActive);
      outline.visible = false;
      const shade = new THREE.Mesh(aeroGeos.disc, shadeMat);
      shade.scale.set(1.35, 1, 1.35);
      shade.position.y = 0.01;
      group.add(shade);
      for (const s of segs) group.add(s);
      group.add(cap, outline);
    } else if (manivelaForm && manivelaGeos) {
      const inkMat = own(new THREE.MeshBasicMaterial({ color: pal.wire }), tree);
      segs = [
        new THREE.Mesh(manivelaGeos.body, inkMat),
        new THREE.Mesh(manivelaGeos.body, bodyMat),
        new THREE.Mesh(manivelaGeos.crank, inkMat),
      ];
      cap = new THREE.Mesh(manivelaGeos.knob, capMat);
      outline = new THREE.LineSegments(edgeGeo, edgeMatActive);
      for (const s of segs) group.add(s);
      group.add(cap, outline);
    } else if (llamaForm && llamaGeos) {
      const lcdMat = own(new THREE.MeshBasicMaterial({
        color: 0x020f06,
        transparent: true,
        opacity: 0.95,
      }), tree);
      segs = [
        new THREE.Mesh(llamaGeos.chassis, bodyMat),
        new THREE.Mesh(llamaGeos.chassis, bodyMat),
        new THREE.Mesh(llamaGeos.lcd, lcdMat),
      ];
      cap = new THREE.Mesh(llamaGeos.bar, capMat);
      outline = new THREE.LineSegments(edgeGeo, edgeMatActive);
      for (const s of segs) group.add(s);
      // Mini EQ lateral (3 barras fijas + cap animado)
      for (let i = 0; i < 3; i += 1) {
        const eq = new THREE.Mesh(llamaGeos.bar, capMat);
        eq.scale.set(0.08, 0.2 + i * 0.08, 0.06);
        eq.position.set(-0.35 + i * 0.12, 0.25, 0.4);
        group.add(eq);
      }
      group.add(cap, outline);
    } else if (consejoForm && consejoGeos && consejoMats) {
      const facade = own(consejoGeos.windows.clone(), tree);
      facade.needsUpdate = true;
      (bodyMat as ThreeNs.MeshLambertMaterial).map = facade;
      segs = [
        new THREE.Mesh(consejoGeos.box, consejoMats.paving),
        new THREE.Mesh(consejoGeos.box, bodyMat),
        new THREE.Mesh(consejoGeos.box, consejoMats.stone),
      ];
      cap = new THREE.Mesh(consejoGeos.cyl, capMat);
      outline = new THREE.LineSegments(edgeGeo, edgeMatActive);
      for (const s of segs) group.add(s);
      const fx = createBuildingFx(THREE, consejoGeos, consejoMats);
      group.add(cap, outline, fx.group);
      consejoFx.set(t.id, fx);
    } else if (turboForm && turboGeos) {
      const shadowMat = own(new THREE.MeshBasicMaterial({ color: 0x000000 }), tree);
      const titleMat = own(new THREE.MeshBasicMaterial({ color: pal.plaza }), tree);
      segs = [
        new THREE.Mesh(turboGeos.shadow, shadowMat),
        new THREE.Mesh(turboGeos.panel, bodyMat),
        new THREE.Mesh(turboGeos.title, titleMat),
      ];
      cap = new THREE.Mesh(turboGeos.button, capMat);
      outline = new THREE.LineSegments(edgeGeo, edgeMatActive);
      for (const s of segs) group.add(s);
      group.add(cap, outline);
    } else {
      segs = [0, 1, 2].map(() => {
        const s = new THREE.Mesh(boxGeo, bodyMat);
        group.add(s);
        return s;
      });
      cap = new THREE.Mesh(boxGeo, capMat);
      cap.scale.set(fsnWorld ? 0.7 : 0.98, 0.1, fsnWorld ? 0.7 : 0.98);
      outline = new THREE.LineSegments(edgeGeo, edgeMatActive);
      group.add(cap, outline);
      if (fsnWorld && fsnKit) {
        const skin = createFsnTowerSkin(THREE, fsnKit, (o) => own(o, tree), bodyMat as ThreeNs.MeshLambertMaterial);
        group.add(skin.group);
        fsnSkins.set(t.id, skin);
      }
    }
    if (worldMode && !fsnForm && !consejoForm) {
      const skin = createTowerSkin({ THREE, own: (o) => own(o, tree), pal, group, segs, cap, bodyMat, capMat });
      if (skin) fsnSkins.set(t.id, skin);
    }
    treeGroup.add(group);
    const tag = addLabel('', v3(t.x, 0, t.z + 0.95), 'fsn__tag--tower', t.id);
    return { t, slab: base, group, segs, cap, capMat, bodyMat, outline, tag, h: 0.1, seg: ERROR_OFFSETS.map(() => [0, 0, 0, 0]) };
  }

  /** Construye pedestales, torres, cables y etiquetas a partir del trazado. */
  function buildTree(sessions: readonly FsnSession[]): void {
    clearTree();
    layout = consejoForm ? buildCityLayout(sessions) : buildLayout(sessions);
    if (crtForm && crtGeos) {
      const rootBody = own(new THREE.MeshLambertMaterial({ color: pal.rootSlab }), tree);
      const rootAccent = own(new THREE.MeshBasicMaterial({
        color: pal.moodAccent.running,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }), tree);
      buildCrtMainframe(THREE, treeGroup, crtGeos, rootBody, rootAccent, layout.root.x, layout.root.z);
    } else if (tuiForm && tuiGeos) {
      const rootBody = own(new THREE.MeshLambertMaterial({ color: pal.rootSlab }), tree);
      const rootAccent = own(new THREE.MeshBasicMaterial({
        color: pal.moodAccent.running,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }), tree);
      const rootLine = own(new THREE.MeshBasicMaterial({ color: pal.path }), tree);
      buildTuiShell(THREE, treeGroup, tuiGeos, rootBody, rootAccent, rootLine, layout.root.x, layout.root.z);
    } else if (aeroForm && aeroGeos) {
      const glassMat = own(new THREE.MeshPhongMaterial({
        color: 0xb4e9fb,
        transparent: true,
        opacity: 0.35,
        shininess: 140,
        specular: 0xffffff,
        depthWrite: false,
      }), tree);
      const waterMat = own(new THREE.MeshPhongMaterial({
        color: 0x4fc3f0,
        transparent: true,
        opacity: 0.55,
        shininess: 100,
        specular: 0xffffff,
        depthWrite: false,
      }), tree);
      const padMat = own(new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 80, specular: 0xa0e8ff }), tree);
      buildAeroFountain(THREE, treeGroup, aeroGeos, glassMat, waterMat, padMat, layout.root.x, layout.root.z);
    } else if (manivelaForm && manivelaGeos) {
      const bodyMat = own(new THREE.MeshBasicMaterial({ color: pal.plaza }), tree);
      const screenMat = own(new THREE.MeshBasicMaterial({ color: pal.plaza }), tree);
      const inkMat = own(new THREE.MeshBasicMaterial({ color: pal.rootSlab }), tree);
      manivelaRootCrank = buildManivelaConsole(
        THREE, treeGroup, manivelaGeos, bodyMat, screenMat, inkMat, layout.root.x, layout.root.z,
      );
      manivelaRootKnob = treeGroup.getObjectByName('manivela-root-knob') ?? null;
    } else if (llamaForm && llamaGeos) {
      const metalMat = own(new THREE.MeshLambertMaterial({ color: pal.rootSlab }), tree);
      const lcdMat = own(new THREE.MeshBasicMaterial({ color: 0x020f06 }), tree);
      const accentMat = own(new THREE.MeshBasicMaterial({
        color: pal.wire,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }), tree);
      llamaRootEqs = buildLlamaPlayer(
        THREE, treeGroup, llamaGeos, metalMat, lcdMat, accentMat, layout.root.x, layout.root.z,
      );
    } else if (consejoForm && consejoGeos && consejoMats) {
      consejoFlag = buildCityHall(THREE, treeGroup, consejoGeos, consejoMats, layout.root.x, layout.root.z);
    } else if (turboForm && turboGeos) {
      const shadowMat = own(new THREE.MeshBasicMaterial({ color: 0x000000 }), tree);
      const bodyMat = own(new THREE.MeshBasicMaterial({ color: pal.body }), tree);
      const titleMat = own(new THREE.MeshBasicMaterial({ color: pal.plaza }), tree);
      const accentMat = own(new THREE.MeshBasicMaterial({ color: pal.edgeSoft }), tree);
      buildTurboIde(
        THREE, treeGroup, turboGeos, shadowMat, bodyMat, titleMat, accentMat, layout.root.x, layout.root.z,
      );
    } else if (fsnWorld && fsnKit) {
      fsnRoot = buildFsnRoot(THREE, fsnKit, treeGroup, (o) => own(o, tree), pal, layout.root.x, layout.root.z);
      fsnAtmo?.setCenter(layout.root.x, layout.root.z);
    } else {
      const anim = customWorld ? createSkinRoot({ THREE, own: (o) => own(o, tree), pal, group: treeGroup, x: layout.root.x, z: layout.root.z }) : null;
      if (anim) skinAnims.push(anim);
      else slab(0.9, 0.12, 0.9, layout.root.x, layout.root.z, pal.rootSlab);
    }
    const rootLabel = pal.rootLabel ?? (crtForm ? 'MAINFRAME' : tuiForm ? '┤ SHELL ├' : aeroForm ? 'AQUA DOME' : manivelaForm ? 'PLAYDATE' : llamaForm ? 'WINAMP' : turboForm ? 'TURBO.PAS' : consejoForm ? 'AYUNTAMIENTO' : '/');
    addLabel(rootLabel, v3(layout.root.x, pal.rootLabelY ?? (crtForm || tuiForm || aeroForm || manivelaForm || llamaForm || turboForm ? 1.85 : consejoForm ? 1.75 : fsnWorld ? 2.3 : 0.5), layout.root.z), 'fsn__tag--root');
    for (const p of layout.projects) {
      let deckAnim: SkinAnimator | null = null;
      if (aeroForm && aeroGeos) {
        const waterMat = own(new THREE.MeshPhongMaterial({
          color: 0x62cdf3,
          transparent: true,
          opacity: 0.6,
          shininess: 110,
          specular: 0xffffff,
          depthWrite: false,
        }), tree);
        const rimMat = own(new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 70 }), tree);
        const lilyMat = own(new THREE.MeshPhongMaterial({ color: 0xa4e38a, shininess: 50 }), tree);
        const bloomMat = own(new THREE.MeshPhongMaterial({
          color: 0xff9ec4,
          shininess: 90,
          specular: 0xffffff,
        }), tree);
        buildAeroPool(THREE, treeGroup, aeroGeos, waterMat, rimMat, p.x, p.z, p.w);
        buildAeroFlora(THREE, treeGroup, aeroGeos.disc, lilyMat, bloomMat, p.x, p.z, Math.max(0.85, p.w * 0.32));
      } else if (manivelaForm && manivelaGeos) {
        const slotMat = own(new THREE.MeshBasicMaterial({ color: pal.wire }), tree);
        const cartMat = own(new THREE.MeshBasicMaterial({ color: pal.plaza }), tree);
        buildManivelaCartSlot(THREE, treeGroup, manivelaGeos, slotMat, cartMat, p.x, p.z, p.w);
      } else if (llamaForm && llamaGeos) {
        const metalMat = own(new THREE.MeshLambertMaterial({ color: pal.projectSlab }), tree);
        const discMat = own(new THREE.MeshLambertMaterial({ color: pal.file }), tree);
        buildLlamaTray(THREE, treeGroup, llamaGeos, metalMat, discMat, p.x, p.z, p.w);
      } else if (consejoForm && consejoGeos && consejoMats) {
        buildPark(THREE, treeGroup, consejoGeos, consejoMats, p.x, p.z, p.w, p.d);
      } else if (turboForm && turboGeos) {
        const shadowMat = own(new THREE.MeshBasicMaterial({ color: 0x000000 }), tree);
        const bodyMat = own(new THREE.MeshBasicMaterial({ color: pal.projectSlab }), tree);
        const titleMat = own(new THREE.MeshBasicMaterial({ color: pal.plaza }), tree);
        buildTurboPanel(THREE, treeGroup, turboGeos, shadowMat, bodyMat, titleMat, p.x, p.z, p.w);
      } else if (customWorld && (deckAnim = createSkinDeck({ THREE, own: (o) => own(o, tree), pal, group: treeGroup, x: p.x, z: p.z, w: p.w, d: p.d }))) {
        skinAnims.push(deckAnim);
      } else {
        slab(p.w, 0.12, p.d, p.x, p.z, fsnWorld ? 0x0a1740 : pal.projectSlab);
        if (fsnWorld && fsnKit) decorateFsnDeck(THREE, fsnKit, treeGroup, (o) => own(o, tree), pal, p.x, p.z, p.w, p.d, 0.12);
      }
      if (crtForm && crtGeos) {
        const diskMat = own(new THREE.MeshLambertMaterial({ color: pal.file }), tree);
        buildCrtDiskStack(THREE, treeGroup, crtGeos.disk, diskMat, p.x, p.z - p.d * 0.15, 3);
      } else if (tuiForm && tuiGeos) {
        const frameBody = own(new THREE.MeshLambertMaterial({ color: pal.projectSlab }), tree);
        const frameAccent = own(new THREE.MeshBasicMaterial({ color: pal.moodAccent.running }), tree);
        buildTuiProjectFrame(THREE, treeGroup, tuiGeos, frameBody, frameAccent, p.x, p.z, p.w);
      }
      addLabel(shorten(p.name, 20), v3(p.x, 0.3, p.z - p.d / 2 - 0.15), 'fsn__tag--proj');
    }
    towers = layout.towers.map(buildTower);
    if (consejoForm) enableShadows(treeGroup);
    packets = [0, 1, 2, 3, 4, 5].map(() => {
      const m = new THREE.Mesh(packetGeo, packetMat);
      if (crtForm) m.scale.set(0.16, 0.22, 0.05);
      else if (tuiForm) m.scale.set(0.12, 0.28, 0.06);
      else if (aeroForm) m.scale.setScalar(0.18);
      else if (manivelaForm) m.scale.set(0.14, 0.14, 0.14);
      else if (llamaForm) m.scale.set(0.08, 0.22, 0.06);
      else if (turboForm) m.scale.set(0.12, 0.22, 0.06);
      else if (fsnHalo) {
        const halo = new THREE.Mesh(packetGeo, fsnHalo);
        halo.scale.setScalar(2.8);
        m.add(halo);
      }
      m.visible = false;
      dynamic.add(m);
      return m;
    });
    for (const p of layout.projects) {
      for (let i = 0; i < 3; i += 1) {
        const mesh = new THREE.Mesh(
          crtForm && crtGeos ? crtGeos.floppy
            : tuiForm && tuiGeos ? tuiGeos.line
              : aeroForm && aeroGeos ? aeroGeos.bubble
                : manivelaForm && manivelaGeos ? manivelaGeos.cart
                  : llamaForm && llamaGeos ? llamaGeos.disc
                    : turboForm && turboGeos ? turboGeos.button
                      : boxGeo,
          fileMat,
        );
        if (crtForm) {
          mesh.scale.set(0.28, 0.02, 0.28);
          mesh.rotation.x = -0.4;
        } else if (tuiForm) {
          mesh.scale.set(0.5, 0.05, 0.08);
        } else if (aeroForm) {
          mesh.scale.setScalar(0.12 + i * 0.03);
        } else if (manivelaForm) {
          mesh.scale.set(0.32, 0.1, 0.45);
        } else if (llamaForm) {
          mesh.scale.set(0.28, 1, 0.28);
          mesh.rotation.x = Math.PI / 2;
        } else if (turboForm) {
          mesh.scale.set(0.55, 0.08, 0.1);
        } else {
          mesh.scale.set(0.16, 0.05, 0.2);
        }
        const ox = (i - 1) * 0.28;
        mesh.position.set(p.x + ox, 0.14, p.z + 0.15);
        dynamic.add(mesh);
        fileBlocks.push({ mesh, phase: i * 1.7 + p.x, project: p.name });
      }
    }
    buildWires(layout);
    mark = addLabel('', v3(0, 0, 0), 'fsn__tag--mark');
    applyMark();
  }

  function buildWires(l: Layout): void {
    if (consejoForm && consejoGeos && consejoMats) {
      buildRoads(THREE, treeGroup, consejoGeos, consejoMats, l.wires);
      return;
    }
    if (worldMode && !fsnForm) {
      skinWires = createWires({ THREE, own: (o) => own(o, tree), pal, group: treeGroup, paths: l.wires.map((w) => w.pts) });
      if (skinWires) return;
    }
    if (fsnWorld && fsnKit) {
      fsnWires = buildFsnWires(THREE, fsnKit, treeGroup, (o) => own(o, tree), pal, l.wires.map((w) => w.pts));
      return;
    }
    const seg: number[] = [];
    if (tuiForm) {
      for (const w of l.wires) seg.push(...dashedWireSegs(w.pts, 0.05));
    } else if (aeroForm) {
      for (const w of l.wires) seg.push(...aeroWireSegs(w.pts, 0.65));
    } else if (manivelaForm) {
      for (const w of l.wires) seg.push(...manivelaWireSegs(w.pts, 0.28));
    } else if (llamaForm) {
      for (const w of l.wires) seg.push(...llamaWireSegs(w.pts));
    } else if (turboForm) {
      for (const w of l.wires) seg.push(...turboWireSegs(w.pts, 0.24));
    } else {
      const ribbon = crtForm ? [-0.06, 0, 0.06] : [0];
      for (const w of l.wires) {
        for (let i = 0; i < w.pts.length - 1; i += 1) {
          for (const dx of ribbon) {
            seg.push(w.pts[i][0] + dx, 0.04, w.pts[i][1], w.pts[i + 1][0] + dx, 0.04, w.pts[i + 1][1]);
          }
        }
      }
    }
    const mat = aeroForm
      ? own(new THREE.LineBasicMaterial({
        color: pal.wire,
        transparent: true,
        opacity: 0.55,
      }), tree)
      : wireMat;
    const g = own(new THREE.BufferGeometry(), tree);
    g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
    treeGroup.add(new THREE.LineSegments(g, mat));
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
    const accent = pal.moodAccent[mood] ?? pal.moodAccent.idle;
    pulseMats.forEach((m) => m.color.setHex(accent));
    // Aero no usa rejilla: el fallo tiñe la laguna en vez de pintar líneas.
    const noGrid = aeroForm || consejoForm || pal.grid?.visible === false;
    grid.visible = !noGrid && mood !== 'error';
    gridRed.visible = !noGrid && mood === 'error';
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
    applyView();
  }

  /** Desplaza el frustum para que el punto mirado caiga en el centro de la franja libre (sin recortar el lienzo). */
  function applyView(): void {
    const { w, h } = applied;
    if (w > 0 && view.center !== 0.5) camera.setViewOffset(w, h, (0.5 - view.center) * w, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }

  function setFrame(center: number, span: number): void {
    const c = Number.isFinite(center) ? Math.min(0.9, Math.max(0.1, center)) : 0.5;
    const s = Number.isFinite(span) ? Math.min(1, Math.max(0.15, span)) : 1;
    if (c === view.center && s === view.span) return;
    view.center = c;
    view.span = s;
    applyView();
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
   * Cámara del modo Mundo: vista general del proyecto o zoom a la torre enfocada (intacta), con órbita del usuario.
   */
  function moveWorldCamera(dt: number): void {
    const az = orbit.az;
    const el = Math.min(1.35, Math.max(0.28, orbit.el));
    const zoom = Math.min(2.4, Math.max(0.42, orbit.dist));
    let target = v3(0, 0.7, (worldBounds.back + worldBounds.front) / 2);
    let dist: number;
    if (focused && activeTower) {
      const { x, z } = activeTower.t;
      target = v3(x, Math.max(0.55, activeTower.h * 0.45), z + (swarmRows > 0 ? (AGENT_Z0 + swarmRows * AGENT_PITCH.z) * 0.25 : 0.2));
      const lit = litSlot();
      const slot = lit >= 0 ? lit : swarm.newest;
      if (slot >= 0) {
        const off = slotOffset(slot);
        target.lerp(v3(x + off.dx, 0.55, z + off.dz), FOCUS_BLEND * (lit >= 0 ? 1.4 : 0.6));
      }
      const close = swarmRows > 0 ? SWARM_CLOSE : 0.72;
      // Una franja libre estrecha (chat completo) recorta la plaza a los lados: se aleja en proporción.
      const narrow = Math.max(1, Math.sqrt(1.15 / Math.max(0.3, camera.aspect * view.span)));
      dist = (CAM.dist * close + swarmRows * 0.28 + 1.2) * zoom * narrow;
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
   * Acerca o aleja la cámara de la torre activa (solo mundo). Torre intacta.
   * @param open `true` enfoca; `false` vista general.
   */
  function setFocus(open: boolean): void {
    if (!worldMode) return;
    focused = open;
    host.dataset.focus = String(open);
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
    // Techo armado: pad del cohete sobre la cara superior de la tapa (torre intacta; el grupo de la torre va a 0,1).
    rocket.set({ phase: shipPhase, x: tw.t.x, y: Math.max(tw.h + 0.12, tw.cap.position.y + 0.1 + 0.06), z: tw.t.z });
  }

  function updateTowers(dt: number, t: number): void {
    const kh = 1 - Math.exp(-dt * 5);
    const ke = 1 - Math.exp(-dt * 4);
    for (const tw of towers) {
      const isActive = tw === activeTower;
      const broken = isActive && state.mood === 'error';
      const working = tw.t.status === 'busy' || tw.t.status === 'starting';
      const grow = working ? (isActive ? BUSY_GROW : 1.08) : 1;
      tw.h = lerp(tw.h, tw.t.h * grow, kh);
      tw.segs.forEach((_s, i) => {
        const off = tw.seg[i];
        const pose = broken ? ERROR_OFFSETS[i] : ERROR_OFFSETS[0];
        for (let j = 0; j < 4; j += 1) off[j] = lerp(off[j], pose[j], ke);
      });
      if (crtForm) {
        layoutCrtMonitor(tw.segs, tw.cap, tw.outline, tw.h, tw.seg);
      } else if (tuiForm) {
        layoutTuiPanel(tw.segs, tw.cap, tw.outline, tw.h, tw.seg);
      } else if (aeroForm) {
        layoutAeroMonitor(tw.segs, tw.cap, tw.outline, tw.h, tw.seg);
        // Al trabajar la pantalla tiembla como un refresco de tubo; en reposo queda fija.
        if (working) tw.segs[2].scale.y *= 1 + 0.025 * Math.sin(t * 31 + tw.t.x);
      } else if (manivelaForm) {
        // Manivela a saltos (steps), nunca suave.
        const crank = working ? Math.floor(t * 5 + tw.t.x) * (Math.PI / 4) : Math.floor(t * 0.4) * (Math.PI / 8);
        layoutManivelaToy(tw.segs, tw.cap, tw.outline, tw.h, tw.seg, crank);
      } else if (llamaForm) {
        const eq = working ? 0.45 + 0.55 * Math.abs(Math.sin(t * 9 + tw.t.x)) : 0.2 + 0.1 * Math.abs(Math.sin(t * 2 + tw.t.x));
        layoutLlamaDeck(tw.segs, tw.cap, tw.outline, tw.h, tw.seg, eq);
      } else if (turboForm) {
        layoutTurboWindow(tw.segs, tw.cap, tw.outline, tw.h, tw.seg);
      } else if (consejoForm) {
        layoutConsejoBuilding(tw.segs, tw.cap, tw.outline, tw.h, tw.seg);
        const fx = consejoFx.get(tw.t.id);
        if (fx) updateBuildingFx(fx, tw.h + 0.1, t, working, broken, tw.t.x * 0.7, calmMotion);
      } else {
        const sh = tw.h / 3;
        tw.segs.forEach((s, i) => {
          const off = tw.seg[i];
          const girth = fsnWorld ? FSN_TIERS[i] : 0.9;
          s.scale.set(girth, sh * 0.98, girth);
          s.position.set(off[0], sh * (i + 0.5) + off[1], off[2]);
          s.rotation.z = off[3];
        });
        tw.cap.position.set(tw.seg[2][0], tw.h + 0.05 + tw.seg[2][1], tw.seg[2][2]);
        tw.cap.rotation.z = tw.seg[2][3];
        const outlineBoost = focused && isActive ? 0.12 : 0;
        tw.outline.scale.set(0.98 + outlineBoost, tw.h + 0.1, 0.98 + outlineBoost * 0.6);
        tw.outline.position.y = (tw.h + 0.1) / 2;
      }
      let pulse = 1;
      if (working) pulse = 0.55 + 0.45 * Math.sin(t * (styled ? 7.5 : 5.5) + tw.t.x);
      else if (tw.t.status === 'waiting') pulse = Math.sin(t * 4 + tw.t.x) > 0 ? 1 : 0.35;
      else if (isActive && !swarmLive) pulse = breath(t, 0.82, 1);
      else pulse = breath(t + tw.t.x, styled ? 0.75 : 0.88, 1);
      if (manivelaForm || turboForm) {
        // VGA / 1-bit: sin grises; parpadeo a steps.
        const blink = working ? Math.floor(t * 6 + tw.t.x) % 2 === 0 : true;
        const waitingBlink = tw.t.status === 'waiting' ? Math.floor(t * 3) % 2 === 0 : true;
        tw.capMat.color.setHex(
          broken ? pal.moodAccent.error
            : (working && !blink) || !waitingBlink ? pal.plaza
              : pal.cap[tw.t.status] ?? pal.cap.idle,
        );
        tw.bodyMat.color.setHex(broken ? pal.bodyError : isActive || working ? pal.bodyActive : pal.body);
        tw.outline.visible = isActive && !broken;
      } else {
        tw.capMat.color.setHex(broken ? pal.moodAccent.error : pal.cap[tw.t.status] ?? pal.cap.idle).multiplyScalar(pulse);
        if (crtForm || tuiForm || llamaForm) tw.capMat.opacity = 0.55 + 0.4 * pulse;
        if (aeroForm) {
          tw.capMat.opacity = 0.62 + 0.33 * pulse;
          tw.bodyMat.opacity = broken ? 0.6 : isActive ? 0.55 : 0.45;
        }
        const dim = worldMode && focused && !isActive;
        tw.bodyMat.color.setHex(broken ? pal.bodyError : isActive ? pal.bodyActive : pal.body).multiplyScalar(dim ? 0.5 : 1);
        tw.outline.visible = isActive && !broken && !aeroForm && !(customWorld && fsnSkins.has(tw.t.id));
      }
      fsnSkins.get(tw.t.id)?.update({
        h: tw.h,
        dt,
        t,
        working,
        waiting: tw.t.status === 'waiting',
        broken,
        active: isActive,
        dim: worldMode && focused && !isActive,
        accent: broken ? pal.moodAccent.error : pal.cap[tw.t.status] ?? pal.cap.idle,
        seed: tw.t.x * 1.7 + tw.t.z,
      });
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
    const skin = pal.skins[slot % pal.skins.length];
    const hair = pal.hairs[slot % pal.hairs.length];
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
      const color = role === 0 ? v.body : tint.setHex(role === 1 ? skin : role === 2 ? hair : role === 3 ? pal.desk[0] : role === 4 ? pal.desk[1] : role === 5 ? pal.desk[2] : pal.desk[3]);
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
      v.body.lerp(tint.setHex(more ? pal.moreBody : pal.agentBody[v.state]), dye);
      const fade = v.present ? 1 : Math.min(1, v.h / 0.3);
      tint.setHex(more ? pal.moreCap : pal.agentCap[v.state]).multiplyScalar(capLevel(v, i, t) * fade);
      const lit = !more && v.present && v.key === highlightKey;
      const flash = Math.max(0, 1 - (t - v.born) / SPAWN_FLASH) * 0.8;
      v.cap.copy(tint).lerp(white, lit ? 0.55 + 0.25 * Math.sin(t * 8) : flash);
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
      const glow = more ? 0 : lit ? 1 : v.present && isLive(v.state) ? 0.5 : 0.14;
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
  /** Coloca un paquete a lo largo de un cable (path xz). */
  function placeOnPath(obj: ThreeNs.Object3D, path: readonly [number, number][], u: number): void {
    if (path.length < 2) return;
    const lens: number[] = [];
    for (let i = 0; i < path.length - 1; i += 1) lens.push(Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]));
    let d = u * lens.reduce((a, b) => a + b, 0);
    for (let i = 0; i < lens.length; i += 1) {
      if (d <= lens[i] || i === lens.length - 1) {
        const f = lens[i] ? d / lens[i] : 0;
        obj.position.set(lerp(path[i][0], path[i + 1][0], f), styled ? 0.18 : 0.12, lerp(path[i][1], path[i + 1][1], f));
        return;
      }
      d -= lens[i];
    }
  }

  /** Anillo de selección, pulsos de busy, rayo de ok, paquetes en cables y bloques en la losa. */
  function updateEffects(dt: number, t: number): void {
    const tw = activeTower;
    selRing.visible = !!tw;
    if (tw) {
      const busyActive = tw.t.status === 'busy' || tw.t.status === 'starting' || state.mood === 'running';
      const accent = pal.moodAccent[state.mood] ?? pal.moodAccent.idle;
      selMat.color.setHex(busyActive ? accent : pal.edgeActive);
      selMat.opacity = swarmLive || busyActive || focused ? 0.95 : breath(t, 0.45, 0.95);
      for (const r of [selRing, ...pulses]) r.position.set(tw.t.x, 0.07, tw.t.z);
      selRing.scale.setScalar(0.92 + 0.04 * Math.sin(t * 2) + (focused ? 0.08 : 0));
      pulses.forEach((p, i) => {
        const live = busyActive || (state.mood === 'ok' && state.okFor < 1.6 && i === 0);
        const prog = state.mood === 'ok' ? state.okFor / 1.6 : (t * 0.8 + i * 0.5) % 1;
        p.scale.setScalar(1 + prog * 1.9);
        pulseMats[i].opacity = live ? 0.75 * (1 - prog) : 0;
      });
      beam.visible = state.mood === 'ok';
      beam.position.set(tw.t.x, 3.5, tw.t.z);
      beamMat.opacity = 0.16 + 0.07 * Math.sin(t * 3);
    }
    if (fsnAtmo) {
      const lamp = fsnAtmo.light;
      const target = tw ? 22 + (tw.t.status === 'busy' ? 8 * Math.sin(t * 6) : 0) : 0;
      lamp.intensity = lerp(lamp.intensity, target, 1 - Math.exp(-dt * 4));
      if (tw) {
        lamp.position.set(tw.t.x, tw.h + 1.4, tw.t.z + 0.4);
        lamp.color.setHex(pal.moodAccent[state.mood] ?? pal.moodAccent.idle);
      }
    }
    state.okFor += dt;

    const busyTowers = towers.filter((tower) => tower.t.status === 'busy' || tower.t.status === 'starting');
    packets.forEach((p, i) => {
      if (busyTowers.length === 0) {
        p.visible = false;
        return;
      }
      const hostTower = busyTowers[i % busyTowers.length];
      const path = hostTower.t.path;
      p.visible = path.length > 1;
      if (p.visible) {
        placeOnPath(p, path, (t * 0.35 + i / packets.length) % 1);
        if (crtForm) {
          p.rotation.z = Math.sin(t * 14 + i) * 0.15;
          p.visible = Math.sin(t * 18 + i * 2) > -0.35;
        } else if (tuiForm) {
          p.visible = Math.floor(t * 4 + i) % 2 === 0 || Math.sin(t * 9 + i) > 0;
          p.rotation.set(0, 0, 0);
        } else if (aeroForm) {
          p.position.y += 0.08 + 0.06 * Math.sin(t * 3 + i);
          p.scale.setScalar(0.14 + 0.06 * Math.abs(Math.sin(t * 2.5 + i)));
        } else if (manivelaForm) {
          p.visible = Math.floor(t * 5 + i) % 2 === 0;
          p.rotation.set(0, Math.floor(t * 3 + i) * (Math.PI / 2), 0);
        } else if (llamaForm) {
          p.scale.y = 0.16 + 0.2 * Math.abs(Math.sin(t * 10 + i));
          p.visible = Math.sin(t * 12 + i) > -0.2;
        } else if (turboForm) {
          p.visible = Math.floor(t * 4 + i) % 2 === 0;
          p.rotation.set(0, 0, 0);
        }
      }
    });

    for (const b of aeroBubbles) {
      b.mesh.position.y = 0.5 + ((t * b.speed + b.phase) % 4.5);
      b.mesh.position.x += Math.sin(t * 0.4 + b.phase) * 0.002;
      b.mesh.scale.setScalar(b.radius * 2 * (0.85 + 0.15 * Math.sin(t * 2 + b.phase)));
    }
    aeroClouds.forEach((c, i) => {
      c.position.x += Math.sin(t * 0.08 + i) * 0.004;
      c.position.y = 7.2 + i * 0.35 + 0.15 * Math.sin(t * 0.35 + i);
    });

    if (manivelaRootCrank) {
      const ang = Math.floor(t * 4) * (Math.PI / 4);
      manivelaRootCrank.rotation.z = ang;
      if (manivelaRootKnob) {
        manivelaRootKnob.position.y = 0.75 + Math.sin(ang) * 0.35;
        manivelaRootKnob.position.x = manivelaRootCrank.position.x + Math.cos(ang) * 0.35;
      }
    }

    llamaRootEqs.forEach((bar, i) => {
      const level = 0.2 + 0.55 * Math.abs(Math.sin(t * (7 + i) + i));
      bar.scale.y = level;
      bar.position.y = 0.45 + level / 2;
    });

    const busyProjects = new Set(busyTowers.map((tower) => tower.t.project));
    for (const fb of fileBlocks) {
      const live = busyProjects.has(fb.project);
      const bob = live ? 0.1 + 0.07 * Math.sin(t * 3.2 + fb.phase) : 0.02 * Math.sin(t * 0.7 + fb.phase);
      fb.mesh.position.y = 0.14 + bob;
      fb.mesh.visible = true;
      if (crtForm) {
        fb.mesh.rotation.y = live ? t * 2.8 + fb.phase : fb.phase * 0.2;
        fb.mesh.rotation.x = -0.4 + (live ? Math.sin(t * 4 + fb.phase) * 0.15 : 0);
      } else if (tuiForm) {
        fb.mesh.scale.x = live ? 0.5 + 0.14 * Math.abs(Math.sin(t * 5 + fb.phase)) : 0.5;
      } else if (aeroForm) {
        fb.mesh.position.y = 0.25 + bob * 1.4;
        fb.mesh.scale.setScalar((0.1 + (fb.phase % 1) * 0.05) * (live ? 1.2 : 1));
      } else if (manivelaForm) {
        fb.mesh.position.y = 0.2 + (live ? Math.floor(t * 4 + fb.phase) % 2 : 0) * 0.08;
        fb.mesh.visible = !live || Math.floor(t * 3 + fb.phase) % 4 !== 0;
      } else if (llamaForm) {
        fb.mesh.rotation.z = live ? t * 3.5 + fb.phase : fb.phase * 0.2;
        fb.mesh.position.y = 0.22 + bob;
      } else if (turboForm) {
        fb.mesh.scale.x = live ? 0.55 + 0.15 * (Math.floor(t * 5 + fb.phase) % 2) : 0.55;
        fb.mesh.position.y = 0.18;
      }
    }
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
    const lit = litSlot();
    if (lit >= 0) focus = lit;
    else if (pointer.inside) {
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
      // Con Ship it en esta torre la marca sube por encima de la plataforma, la torre de servicio y el cohete.
      const rocketHere = shipPhase !== 'idle' && shipSession === activeTower.t.id;
      mark.anchor.set(activeTower.t.x, 0.1 + activeTower.t.h + (rocketHere ? rocket?.clearance ?? MARK_OVER_ROCKET : 0.8), activeTower.t.z);
      anchorLabel(mark);
      // En el desenlace lo lanzado sube a través de la marca: se oculta mientras dura.
      if (rocketHere && (shipPhase === 'success' || shipPhase === 'failure')) mark.el.style.visibility = 'hidden';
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
    aeroSky?.frame(dt, t, calmMotion, state.mood === 'error');
    const busyCount = towers.filter((tw) => tw.t.status === 'busy' || tw.t.status === 'starting').length;
    city?.frame(dt, t, calmMotion, busyCount, state.mood === 'error');
    if (consejoFlag) waveFlag(consejoFlag, t, calmMotion);
    const fsnCtx = { busy: busyCount, error: state.mood === 'error', calm: calmMotion };
    fsnAtmo?.frame(dt, t, fsnCtx);
    fsnTraffic?.frame(t, fsnCtx);
    worldFx?.frame(dt, t, fsnCtx);
    fsnRoot?.frame(t, busyCount, fsnCtx.error, calmMotion);
    fsnWires?.frame(t, fsnCtx.error, busyCount, calmMotion);
    skinWires?.frame(t, fsnCtx.error, busyCount, calmMotion);
    for (const anim of skinAnims) anim.frame(t, fsnCtx);
    ambient?.frame(dt, t, {
      busy: busyCount,
      error: state.mood === 'error',
      calm: calmMotion,
    });
    updateLabels();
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
  return { setModel, setMood, setSwarm, setHighlight: (key) => { highlightKey = key; }, setFrame, setFocus, setShip, resetView, frame, resize, dispose };
}
