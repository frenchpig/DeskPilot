/**
 * Registro de vistas del shell. Cada feature declara las suyas en `src/features/<carpeta>/views.ts`
 * (exporta `views(): ViewDef[]`) y el shell las descubre con `import.meta.glob`, sin editarlo.
 * Las vistas incluidas de serie (chat, uso, docs, apariencia) viven en `builtin-views.ts`; si una
 * feature declara el mismo `id`, la suya sustituye a la de serie.
 */
import type { Component } from 'svelte';
import { goToView } from '../../lib/stores/nav.ts';
import { BUILTIN_VIEWS } from './builtin-views.ts';

export type AnyComponent = Component<any>;
export type Loader = () => Promise<{ default: AnyComponent }>;

export interface ViewDef {
  /** Identificador único (también el valor de `settings.view` y de `?view=`). */
  id: string;
  /** Texto de la navegación y de «Ir a …» en la paleta. */
  title: string;
  /** Rótulo corto bajo el icono del rail (≤ 9 caracteres); por defecto, `title`. */
  short?: string;
  /** Icono (componente de phosphor-svelte) de la navegación. */
  icon?: AnyComponent;
  /** Posición en la navegación (menor primero); por defecto 100. */
  order?: number;
  /** Componente de la vista. Alternativa a `load`. */
  component?: AnyComponent;
  /** Carga diferida de la vista (`() => import('./MiVista.svelte')`); mantiene fuera del JS inicial lo que no se usa al arrancar. */
  load?: Loader;
  /** Panel lateral que acompaña a la vista (se puede ocultar desde las pestañas). Alternativa a `sideLoad`. */
  side?: AnyComponent;
  /** Carga diferida del panel lateral. */
  sideLoad?: Loader;
  /** `false` la oculta de la navegación lateral (se alcanza por comando o atajo). */
  nav?: boolean;
  /** `false` evita generar el comando `view.<id>` de la paleta (si la feature ya tiene el suyo). */
  command?: boolean;
}

/**
 * Forma abreviada que usan algunas features: `label` en lugar de `title`, y un `key` informativo
 * (el atajo ya lo declara su `commands.ts`). Se adapta a `ViewDef`.
 */
export type ViewEntry = Omit<ViewDef, 'title'> & { label: string; key?: string };

/** Una feature exporta `views` como lista (`ViewDef[]`/`ViewEntry[]`) o como función que la devuelve. */
export type ViewModule = { views?: (ViewDef | ViewEntry)[] | (() => (ViewDef | ViewEntry)[]) };

const DEFAULT_ORDER = 100;

/** Posición en la navegación de las vistas conocidas cuando su feature no declara `order`. */
const KNOWN_ORDER: Readonly<Record<string, number>> = { chat: 10, usage: 20, missions: 25, docs: 30, settings: 35, appearance: 40, startup: 90 };

const orderOf = (v: ViewDef): number => v.order ?? KNOWN_ORDER[v.id] ?? DEFAULT_ORDER;

/**
 * Normaliza una entrada de una feature a `ViewDef`.
 *
 * @param entry definición completa o forma abreviada con `label`.
 */
export function toViewDef(entry: ViewDef | ViewEntry): ViewDef {
  if ('title' in entry) return entry;
  const { label, key: _key, ...rest } = entry;
  return { ...rest, title: label };
}

/**
 * Vistas que solo se abren por comando o paleta (la instalación): sin `nav` explícito no salen en la navegación.
 */
export const PALETTE_ONLY_VIEWS: readonly string[] = ['startup'];

function declared(module: ViewModule): ViewDef[] {
  const list = typeof module.views === 'function' ? module.views() : (module.views ?? []);
  return list.map(toViewDef).map((v) => (v.nav === undefined && PALETTE_ONLY_VIEWS.includes(v.id) ? { ...v, nav: false } : v));
}

const modules = import.meta.glob<ViewModule>('/src/features/*/views.ts', { eager: true });

/**
 * Valida una definición de vista.
 *
 * @param def definición a comprobar.
 * @throws Error si falta `id`, `title` o el modo de obtener el componente, o si trae ambos.
 */
export function assertView(def: ViewDef): void {
  if (!def.id || !/^[a-z][a-z0-9-]*$/.test(def.id)) throw new Error(`id de vista inválido: «${def.id}»`);
  if (!def.title) throw new Error(`la vista ${def.id} no tiene título`);
  if (!def.component === !def.load) throw new Error(`la vista ${def.id} necesita exactamente uno de component o load`);
}

/**
 * Reúne las vistas de serie y las de las features.
 *
 * @param source módulos `views.ts` (por defecto, los descubiertos con `import.meta.glob`).
 * @param builtin vistas de serie.
 * @returns vistas con ids únicos ordenadas por `order` y luego por `id`; las de una feature sustituyen a las de serie.
 * @throws Error si dos features declaran el mismo id o una definición es inválida.
 */
export function collectViews(source: Record<string, ViewModule> = modules, builtin: ViewDef[] = BUILTIN_VIEWS): ViewDef[] {
  const byId = new Map<string, ViewDef>(builtin.map((v) => [v.id, v]));
  const fromFeatures = new Set<string>();
  for (const path of Object.keys(source).sort()) {
    for (const def of declared(source[path])) {
      assertView(def);
      if (fromFeatures.has(def.id)) throw new Error(`vista duplicada: ${def.id}`);
      fromFeatures.add(def.id);
      byId.set(def.id, def);
    }
  }
  for (const def of byId.values()) assertView(def);
  return [...byId.values()].sort((a, b) => orderOf(a) - orderOf(b) || a.id.localeCompare(b.id));
}

let cached: ViewDef[] | null = null;

/** Vistas registradas (se calculan una vez). */
export function allViews(): ViewDef[] {
  cached ??= collectViews();
  return cached;
}

/**
 * Busca una vista por id.
 *
 * @param id identificador.
 * @param views lista donde buscar.
 */
export function findView(id: string, views: ViewDef[] = allViews()): ViewDef | undefined {
  return views.find((v) => v.id === id);
}

/**
 * Valida un id de vista (p. ej. el de `?view=`).
 *
 * @param value valor desconocido.
 * @param fallback vista a usar si no existe.
 * @param views lista donde buscar.
 */
export function parseViewId(value: unknown, fallback = 'chat', views: ViewDef[] = allViews()): string {
  return typeof value === 'string' && views.some((v) => v.id === value) ? value : fallback;
}

/**
 * Cambia de vista con la transición del nivel de movimiento vigente.
 *
 * @param id identificador de una vista registrada.
 * @returns promesa que se resuelve cuando el DOM ya cambió.
 */
export function navigate(id: string): Promise<void> {
  return goToView(id);
}
