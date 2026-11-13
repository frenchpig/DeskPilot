/**
 * Registro de atmósferas por piel del Mundo (CRT, TUI, Aero, Manivela, Llama, Turbo). Cada piel vive en su propio
 * `world-fx.ts`; la escena solo llama a `createWorldFx`. Unix y Consejo tienen módulos propios y no pasan por aquí.
 */
import type * as ThreeNs from 'three';
import { createAeroFx, createAeroTowerSkin, createAeroWires } from '../aero/world-fx.ts';
import { createCrtFx, createCrtTowerSkin, createCrtWires } from '../crt/world-fx.ts';
import { createLlamaFx, createLlamaTowerSkin, createLlamaWires } from '../llama/world-fx.ts';
import { createManivelaFx, createManivelaTowerSkin, createManivelaWires } from '../manivela/world-fx.ts';
import { createTuiFx, createTuiTowerSkin, createTuiWires } from '../tui/world-fx.ts';
import { createTurboFx, createTurboTowerSkin, createTurboWires } from '../turbo/world-fx.ts';
import { createBitacoraDeck, createBitacoraFx, createBitacoraRoot, createBitacoraTowerSkin, createBitacoraWires } from '../bitacora/world-fx.ts';
import { createExpedienteDeck, createExpedienteFx, createExpedienteRoot, createExpedienteTowerSkin, createExpedienteWires } from '../expediente/world-fx.ts';
import { createGlassDeck, createGlassFx, createGlassRoot, createGlassTowerSkin, createGlassWires } from '../glass/world-fx.ts';
import { createGolpeDeck, createGolpeFx, createGolpeRoot, createGolpeTowerSkin, createGolpeWires } from '../golpe/world-fx.ts';
import { createGooDeck, createGooFx, createGooRoot, createGooTowerSkin, createGooWires } from '../goo/world-fx.ts';
import { createGuruDeck, createGuruFx, createGuruRoot, createGuruTowerSkin, createGuruWires } from '../guru/world-fx.ts';
import { createPestanaDeck, createPestanaFx, createPestanaRoot, createPestanaTowerSkin, createPestanaWires } from '../pestana/world-fx.ts';
import { createVerbosDeck, createVerbosFx, createVerbosRoot, createVerbosTowerSkin, createVerbosWires } from '../verbos/world-fx.ts';
import type { TowerPulse } from './world-fsn.ts';
import type { WorldPalette } from './world-palette.ts';

export type { TowerPulse };

/** Estado del mundo que modula el movimiento en cada fotograma. */
export interface WorldFxCtx {
  /** Torres trabajando ahora mismo. */
  busy: number;
  /** La torre activa está en fallo. */
  error: boolean;
  /** `prefers-reduced-motion`: todo queda en reposo. */
  calm: boolean;
}

/** Animador de una atmósfera. */
export interface WorldFx {
  frame(dt: number, t: number, ctx: WorldFxCtx): void;
}

/** Entradas que recibe cada atmósfera. */
export interface WorldFxArgs {
  THREE: typeof ThreeNs;
  scene: ThreeNs.Scene;
  camera: ThreeNs.PerspectiveCamera;
  /** Grupo del mundo (se le añade el decorado). */
  parent: ThreeNs.Object3D;
  /** Registra recursos para liberarlos con la escena. */
  own: <T extends { dispose(): void }>(o: T) => T;
  pal: WorldPalette;
  floor: ThreeNs.Mesh;
  grid: ThreeNs.GridHelper;
}

type Builder = (args: WorldFxArgs) => WorldFx;

const BUILDERS: Partial<Record<WorldPalette['form'], Builder>> = {
  crt: createCrtFx,
  tui: createTuiFx,
  aero: createAeroFx,
  manivela: createManivelaFx,
  llama: createLlamaFx,
  turbo: createTurboFx,
  bitacora: createBitacoraFx,
  expediente: createExpedienteFx,
  glass: createGlassFx,
  golpe: createGolpeFx,
  goo: createGooFx,
  guru: createGuruFx,
  pestana: createPestanaFx,
  verbos: createVerbosFx,
};

/** Crea la atmósfera de la piel o `null` si no tiene (FSN y Consejo van aparte). */
export function createWorldFx(args: WorldFxArgs): WorldFx | null {
  const build = BUILDERS[args.pal.form];
  return build ? build(args) : null;
}

/** Entradas de la piel de una torre. */
export interface TowerSkinArgs {
  THREE: typeof ThreeNs;
  /** Registra recursos en el árbol (se liberan al reconstruirlo). */
  own: <T extends { dispose(): void }>(o: T) => T;
  pal: WorldPalette;
  /** Grupo de la torre (en su base); añade aquí los extras. */
  group: ThreeNs.Group;
  /** Piezas del cuerpo y de la tapa, tal como las montó `world-build`. */
  segs: readonly ThreeNs.Mesh[];
  cap: ThreeNs.Mesh;
  bodyMat: ThreeNs.Material;
  capMat: ThreeNs.Material;
}

/** Piel animada de una torre: se actualiza en cada fotograma con su estado. */
export interface TowerSkin {
  update(p: TowerPulse): void;
}

/** Entradas de los cables. */
export interface WiresArgs {
  THREE: typeof ThreeNs;
  own: <T extends { dispose(): void }>(o: T) => T;
  pal: WorldPalette;
  /** Grupo del árbol. */
  group: ThreeNs.Group;
  /** Caminos del trazado en pares [x, z]. */
  paths: readonly (readonly [number, number][])[];
}

/** Cables de la piel: animación por fotograma. */
export interface WiresFx {
  frame(t: number, error: boolean, busy: number, calm: boolean): void;
}

/** Entradas del modelo de la raíz del árbol (centro del trazado en `x`, `z`). */
export interface RootArgs {
  THREE: typeof ThreeNs;
  own: <T extends { dispose(): void }>(o: T) => T;
  pal: WorldPalette;
  group: ThreeNs.Group;
  x: number;
  z: number;
}

/** Entradas del decorado de la cubierta de un proyecto (centrada en `x`, `z`; huella `w` × `d`). */
export interface DeckArgs extends RootArgs {
  w: number;
  d: number;
}

/** Decorado con animación propia por fotograma (raíz o cubierta). */
export interface SkinAnimator {
  frame(t: number, ctx: WorldFxCtx): void;
}

type SkinKit = {
  tower: (a: TowerSkinArgs) => TowerSkin | null;
  wires: (a: WiresArgs) => WiresFx | null;
  /** Solo pieles sin ramas propias en `scene.ts`: reemplaza la losa de la raíz. */
  root?: (a: RootArgs) => SkinAnimator | null;
  /** Solo pieles sin ramas propias en `scene.ts`: reemplaza la losa de cada proyecto. */
  deck?: (a: DeckArgs) => SkinAnimator | null;
};

const KITS: Partial<Record<WorldPalette['form'], SkinKit>> = {
  crt: { tower: createCrtTowerSkin, wires: createCrtWires },
  tui: { tower: createTuiTowerSkin, wires: createTuiWires },
  aero: { tower: createAeroTowerSkin, wires: createAeroWires },
  manivela: { tower: createManivelaTowerSkin, wires: createManivelaWires },
  llama: { tower: createLlamaTowerSkin, wires: createLlamaWires },
  turbo: { tower: createTurboTowerSkin, wires: createTurboWires },
  bitacora: { tower: createBitacoraTowerSkin, wires: createBitacoraWires, root: createBitacoraRoot, deck: createBitacoraDeck },
  expediente: { tower: createExpedienteTowerSkin, wires: createExpedienteWires, root: createExpedienteRoot, deck: createExpedienteDeck },
  glass: { tower: createGlassTowerSkin, wires: createGlassWires, root: createGlassRoot, deck: createGlassDeck },
  golpe: { tower: createGolpeTowerSkin, wires: createGolpeWires, root: createGolpeRoot, deck: createGolpeDeck },
  goo: { tower: createGooTowerSkin, wires: createGooWires, root: createGooRoot, deck: createGooDeck },
  guru: { tower: createGuruTowerSkin, wires: createGuruWires, root: createGuruRoot, deck: createGuruDeck },
  pestana: { tower: createPestanaTowerSkin, wires: createPestanaWires, root: createPestanaRoot, deck: createPestanaDeck },
  verbos: { tower: createVerbosTowerSkin, wires: createVerbosWires, root: createVerbosRoot, deck: createVerbosDeck },
};

/** Piel animada de una torre de la forma dada, o `null` si no la tiene. */
export function createTowerSkin(args: TowerSkinArgs): TowerSkin | null {
  return KITS[args.pal.form]?.tower(args) ?? null;
}

/** Modelo propio de la raíz de la forma dada, o `null` si no lo define. */
export function createSkinRoot(args: RootArgs): SkinAnimator | null {
  return KITS[args.pal.form]?.root?.(args) ?? null;
}

/** Decorado propio de la cubierta de proyecto de la forma dada, o `null` si no lo define. */
export function createSkinDeck(args: DeckArgs): SkinAnimator | null {
  return KITS[args.pal.form]?.deck?.(args) ?? null;
}

/** Cables propios de la forma dada, o `null` para usar los de `world-build`. */
export function createWires(args: WiresArgs): WiresFx | null {
  return KITS[args.pal.form]?.wires(args) ?? null;
}
