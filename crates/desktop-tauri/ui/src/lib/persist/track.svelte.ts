/**
 * Guardado del estado de la interfaz mientras se usa (antirrebote, al recargar y al ocultar la página) y memoria del
 * scroll de cada conversación. Se carga en diferido, después de montar la app: no pesa en el JS inicial.
 */
import { untrack } from 'svelte';
import { chat, sessions, settings } from '../stores/index.ts';
import { anchors, currentState, type PersistOptions } from './controller.svelte.ts';
import { flushAll, onFlush } from './flush.ts';
import { captureAnchor, CHAT_SCROLLER, restoreAnchor, waitForScroller } from './scroll.ts';
import { MAX_ANCHORS, saveUiState } from './state.ts';

/** Espera tras el último cambio antes de escribir en `localStorage`. */
const SAVE_DELAY_MS = 250;
/** Vista cuya lista de conversación se ancla. */
const CHAT_VIEW = 'chat';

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
      void [settings.view, settings.sideOpen, settings.treeOpen, sessions.openTabs, sessions.activeId, sessions.hydrated, sessions.order, sessions.projectOrder];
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
