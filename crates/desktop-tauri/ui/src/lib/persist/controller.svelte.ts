/**
 * Restaura el estado de la interfaz guardado por la ejecución anterior: `hydrateUi` lo vuelca en los stores antes de
 * montar la app. El guardado en vivo (`startPersist`) está en `track.svelte.ts` y se carga en diferido.
 */
import { sessions, settings } from '../stores/index.ts';
import { loadUiState, type ScrollAnchor, type StoredUiState } from './state.ts';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export interface PersistOptions {
  /** Almacenamiento (por defecto `localStorage`). */
  storage?: Storage | null;
  /** Normaliza un id de vista guardado (descarta vistas que ya no existen). */
  parseView?: (id: string) => string;
}

/** Último estado leído; los campos que aún no se conocen (p. ej. las pestañas antes de la primera lista) se conservan al guardar. */
let base: StoredUiState = {};
/** Posición recordada de cada conversación (la más reciente al final). */
export const anchors = new Map<string, ScrollAnchor>();

/**
 * Restaura en los stores lo guardado por la ejecución anterior. Llamar antes de montar la app y de que llegue
 * la primera lista de sesiones.
 *
 * @param search cadena de consulta: un `?view=` explícito manda sobre la vista guardada.
 * @param opts almacenamiento y validación de vistas.
 * @returns lo que se restauró, o `null` si no había nada válido.
 */
export function hydrateUi(search: string, opts: PersistOptions = {}): StoredUiState | null {
  const stored = loadUiState(opts.storage);
  base = stored ?? {};
  anchors.clear();
  if (!stored) return null;
  if (stored.view && !new URLSearchParams(search).has('view')) settings.view = opts.parseView ? opts.parseView(stored.view) : stored.view;
  if (stored.sideOpen !== undefined) settings.sideOpen = stored.sideOpen;
  if (stored.treeOpen !== undefined) settings.treeOpen = stored.treeOpen;
  sessions.restoreOrder(stored.order ?? [], stored.projectOrder ?? []);
  if (stored.openTabs) sessions.restore(stored.openTabs, stored.activeId ?? null);
  for (const [id, anchor] of Object.entries(stored.scroll ?? {})) anchors.set(id, anchor);
  return stored;
}

/** Estado vigente: lo que los stores ya conocen más lo recordado de lo que aún no han recibido. */
export function currentState(): StoredUiState {
  const known = sessions.hydrated;
  return {
    view: settings.view,
    sideOpen: settings.sideOpen,
    treeOpen: settings.treeOpen,
    openTabs: known ? [...sessions.openTabs] : base.openTabs,
    activeId: known ? sessions.activeId : base.activeId,
    scroll: Object.fromEntries(anchors),
    order: [...sessions.order],
    projectOrder: [...sessions.projectOrder],
  };
}
