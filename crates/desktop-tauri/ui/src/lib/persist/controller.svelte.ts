/**
 * Une el estado de la interfaz con su persistencia: `hydrateUi` lo restaura antes de montar la app y
 * `startPersist` lo guarda (con antirrebote y al recargar/ocultar la página) mientras se usa.
 */
import { untrack } from 'svelte';
import { chat, sessions, settings } from '../stores/index.ts';
import { flushAll, onFlush } from './flush.ts';
import { captureAnchor, CHAT_SCROLLER, restoreAnchor, waitForScroller } from './scroll.ts';
import { loadUiState, MAX_ANCHORS, saveUiState, type ScrollAnchor, type StoredUiState } from './state.ts';

/** Espera tras el último cambio antes de escribir en `localStorage`. */
const SAVE_DELAY_MS = 250;
/** Vista cuya lista de conversación se ancla. */
const CHAT_VIEW = 'chat';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export interface PersistOptions {
  /** Almacenamiento (por defecto `localStorage`). */
  storage?: Storage | null;
  /** Normaliza un id de vista guardado (descarta vistas que ya no existen). */
  parseView?: (id: string) => string;
}

/** Último estado leído; los campos que aún no se conocen (p. ej. las pestañas antes de la primera lista) se conservan al guardar. */
let base: StoredUiState = {};
const anchors = new Map<string, ScrollAnchor>();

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
  if (stored.openTabs) sessions.restore(stored.openTabs, stored.activeId ?? null);
  for (const [id, anchor] of Object.entries(stored.scroll ?? {})) anchors.set(id, anchor);
  return stored;
}

/** Estado vigente: lo que los stores ya conocen más lo recordado de lo que aún no han recibido. */
function currentState(): StoredUiState {
  const known = sessions.hydrated;
  return {
    view: settings.view,
    sideOpen: settings.sideOpen,
    treeOpen: settings.treeOpen,
    openTabs: known ? [...sessions.openTabs] : base.openTabs,
    activeId: known ? sessions.activeId : base.activeId,
    scroll: Object.fromEntries(anchors),
  };
}

/**
 * Empieza a guardar el estado y a recordar el scroll de cada conversación.
 *
 * @param opts almacenamiento.
 * @returns función que lo detiene (y desinstala los listeners).
 */
export function startPersist(opts: PersistOptions = {}): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Sesiones cuya posición guardada ya se aplicó: hasta entonces el scroll inicial no pisa lo guardado. */
  const settled = new Set<string>();
  const settling = new Set<string>();

  const write = (): void => {
    clearTimeout(timer);
    timer = undefined;
    saveUiState(currentState(), opts.storage);
  };
  const schedule = (): void => {
    clearTimeout(timer);
    timer = setTimeout(write, SAVE_DELAY_MS);
  };
  const flush = (): void => {
    if (timer !== undefined) write();
  };

  /** Aplica la posición guardada de la sesión visible (una vez por carga de página) y empieza a seguirla. */
  const settle = async (id: string): Promise<void> => {
    if (settled.has(id) || settling.has(id)) return;
    settling.add(id);
    try {
      const scroller = await waitForScroller();
      if (!scroller || sessions.activeId !== id) return;
      const anchor = anchors.get(id);
      if (anchor && !anchor.bottom) await restoreAnchor(scroller, anchor, id);
      settled.add(id);
    } finally {
      settling.delete(id);
    }
  };

  const onScroll = (e: Event): void => {
    const id = sessions.activeId;
    const target = e.target;
    if (!id || !settled.has(id) || !(target instanceof HTMLElement) || !target.matches(CHAT_SCROLLER)) return;
    const anchor = captureAnchor(target);
    if (!anchor) return;
    anchors.delete(id);
    anchors.set(id, anchor);
    while (anchors.size > MAX_ANCHORS) anchors.delete(anchors.keys().next().value as string);
    schedule();
  };

  const stopEffects = $effect.root(() => {
    $effect(() => {
      void [settings.view, settings.sideOpen, settings.treeOpen, sessions.openTabs, sessions.activeId, sessions.hydrated];
      schedule();
    });
    $effect(() => {
      const id = sessions.activeId;
      if (settings.view !== CHAT_VIEW || id === null || !chat.has(id)) return;
      untrack(() => void settle(id));
    });
  });

  const stopFlush = onFlush(flush);
  window.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('pagehide', flushAll);
  import.meta.hot?.on('vite:beforeFullReload', flushAll);

  return () => {
    flush();
    stopEffects();
    stopFlush();
    window.removeEventListener('scroll', onScroll, { capture: true });
    window.removeEventListener('pagehide', flushAll);
  };
}
