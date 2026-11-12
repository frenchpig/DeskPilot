/**
 * Registro de atmósferas por piel del Mundo (CRT, TUI, Aero, Manivela, Llama, Turbo). Cada piel vive en su propio
 * `world-fx.ts`; la escena solo llama a `createWorldFx`. Unix y Consejo tienen módulos propios y no pasan por aquí.
 */
import type * as ThreeNs from 'three';
import { createAeroFx } from '../aero/world-fx.ts';
import { createCrtFx } from '../crt/world-fx.ts';
import { createLlamaFx } from '../llama/world-fx.ts';
import { createManivelaFx } from '../manivela/world-fx.ts';
import { createTuiFx } from '../tui/world-fx.ts';
import { createTurboFx } from '../turbo/world-fx.ts';
import type { WorldPalette } from './world-palette.ts';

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
};

/** Crea la atmósfera de la piel o `null` si no tiene (FSN y Consejo van aparte). */
export function createWorldFx(args: WorldFxArgs): WorldFx | null {
  const build = BUILDERS[args.pal.form];
  return build ? build(args) : null;
}
