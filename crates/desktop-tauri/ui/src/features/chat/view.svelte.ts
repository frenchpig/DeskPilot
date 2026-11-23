/** Estado de la vista del chat que no pertenece al servicio: disposición, modo de selección, bandeja y diálogos del chat. */
import { prefs, settings } from '../../lib/stores/index.ts';
import { sideTab } from '../panels/feed.svelte.ts';
import { loadSwarmOpen, saveSwarmOpen } from './swarm-fold.ts';
import type { TrayChoice } from './tray.ts';

export const LAYOUTS = ['framed', 'zen', 'original'] as const;
export type ChatLayout = (typeof LAYOUTS)[number];

export const LAYOUT_LABELS: Record<ChatLayout, string> = { framed: 'Marcos', zen: 'Zen', original: 'Original' };

/** Etiquetas de los modos de permisos conocidos; los desconocidos se muestran tal cual. */
export const MODE_LABELS: Record<string, string> = {
  default: 'Preguntar', plan: 'Plan', force: 'Automático', acceptEdits: 'Aceptar ediciones', auto: 'Auto',
  bypassPermissions: 'Sin permisos', ask: 'Preguntar', 'on-request': 'A petición', untrusted: 'Solo de confianza',
  'on-failure': 'Si falla', never: 'Nunca',
};

/** Colaboración de Codex. */
export const COLLAB_LABELS: Record<string, string> = { default: 'Normal', plan: 'Plan' };

/**
 * Etiqueta de un modo de permisos.
 *
 * @param mode valor del servicio.
 */
export function modeLabel(mode: string): string {
  return MODE_LABELS[mode] ?? mode;
}

/**
 * Siguiente disposición (F3).
 *
 * @param current disposición vigente.
 */
export function nextLayout(current: ChatLayout): ChatLayout {
  return LAYOUTS[(LAYOUTS.indexOf(current) + 1) % LAYOUTS.length];
}

/**
 * Muestra el panel lateral en su pestaña «Ahora», también en ventana estrecha (< 1100 px) y en el modo Mundo, donde
 * el panel parte oculto.
 */
export function openNowPanel(): void {
  sideTab.id = 'now';
  if (prefs.interfaceMode === 'world') prefs.worldPanelOpen = true;
  else if (settings.narrow) settings.sideOpenNarrow = true;
  else settings.sideOpen = true;
}

/** Estado de la vista del chat. */
export class ChatViewStore {
  layout = $state<ChatLayout>('framed');
  /**
   * Panel de la bandeja elegido por la persona (Swarm o Cola); la terminal lleva su propio estado. Arranca con el
   * Swarm desplegado si así quedó la última vez.
   */
  tray = $state<TrayChoice | null>(loadSwarmOpen() ? 'swarm' : null);
  /** Modo de selección (F9): se marcan mensajes para copiarlos juntos. */
  selecting = $state(false);
  /** Secuencias marcadas en el modo de selección. */
  selected = $state.raw<Set<number>>(new Set());
  exportOpen = $state(false);
  /** Nombre de archivo escrito en `/export <nombre>`. */
  exportName = $state('');
  /** Sesiones a las que se pidió interrumpir y aún no cambiaron de estado: el botón muestra «Interrumpiendo…». */
  interrupting = $state.raw<ReadonlySet<string>>(new Set());

  /** Marca (o desmarca) una sesión como «interrumpiendo». */
  setInterrupting(session: string, on: boolean): void {
    if (this.interrupting.has(session) === on) return;
    const next = new Set(this.interrupting);
    if (on) next.add(session);
    else next.delete(session);
    this.interrupting = next;
  }

  /**
   * Elige el panel de la bandeja. El Swarm desplegado se recuerda entre arranques.
   *
   * @param choice panel a abrir, o `null` para cerrar el que esté abierto.
   */
  setTray(choice: TrayChoice | null): void {
    this.tray = choice;
    saveSwarmOpen(choice === 'swarm');
  }

  cycleLayout(): void {
    this.layout = nextLayout(this.layout);
  }

  toggleSelecting(): void {
    this.selecting = !this.selecting;
    this.selected = new Set();
  }

  toggleSelected(sequence: number): void {
    const next = new Set(this.selected);
    if (!next.delete(sequence)) next.add(sequence);
    this.selected = next;
  }
}

export const chatView = new ChatViewStore();
