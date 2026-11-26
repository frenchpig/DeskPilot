/** Reglas de la bandeja del chat (F4a): qué panel está abierto entre Swarm, Cola y Terminal. Solo uno a la vez. */

/** Paneles que la bandeja puede desplegar. «Actividad» es una lectura en línea y no abre panel. */
export type TrayPanel = 'swarm' | 'queue' | 'terminal';

/** Paneles que se guardan en la vista (la terminal tiene su propio estado). */
export type TrayChoice = Exclude<TrayPanel, 'terminal'>;

/** Qué hay disponible y qué pide la persona en este instante. */
export interface TrayInput {
  /** Panel elegido por la persona (sin contar la terminal). */
  choice: TrayChoice | null;
  /** La terminal está abierta. */
  terminal: boolean;
  /** Hay una acción pendiente (permiso, plan o pregunta): los chips no se pueden usar. */
  locked: boolean;
  /** Hay subagentes que trabajan o fallidos fijados. */
  hasSwarm: boolean;
  /** Hay mensajes en cola o la cola está en pausa. */
  hasQueue: boolean;
}

/**
 * Panel que se ve ahora. La terminal manda aunque haya una acción pendiente (el permiso la abre con «Ejecutar yo»);
 * Swarm y Cola solo se ven con la bandeja libre y su contenido presente.
 *
 * @param input estado de la bandeja.
 * @returns el panel abierto o `null`.
 */
export function visiblePanel(input: TrayInput): TrayPanel | null {
  if (input.terminal) return 'terminal';
  if (input.locked) return null;
  if (input.choice === 'swarm' && input.hasSwarm) return 'swarm';
  if (input.choice === 'queue' && input.hasQueue) return 'queue';
  return null;
}

/**
 * Elección que resulta de pulsar un chip: lo abierto se cierra y lo cerrado se abre, cerrando lo demás.
 *
 * @param open panel que se ve ahora.
 * @param chip chip pulsado.
 * @returns el panel que debe quedar abierto, o `null` si todos se cierran.
 */
export function toggledPanel(open: TrayPanel | null, chip: TrayPanel): TrayPanel | null {
  return open === chip ? null : chip;
}
