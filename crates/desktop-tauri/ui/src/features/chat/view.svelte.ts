/** Estado de la vista del chat que no pertenece al servicio: disposición, modo de selección y diálogos del chat. */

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

/** Estado de la vista del chat. */
export class ChatViewStore {
  layout = $state<ChatLayout>('framed');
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
