/**
 * Datos de la sesión que el servicio envía dentro de `panels` y que los stores de `lib/` no conservan:
 * la cola de mensajes, los comandos `/` del agente, el catálogo de modelos y los modos de permisos.
 * Los alimenta `tap.ts`, que observa el canal de sincronización y los snapshots.
 */

export interface QueueItem {
  id: string;
  text: string;
  /** La entrega quedó incierta (se cortó el enlace): hay que revisarla antes de reanudar. */
  uncertain: boolean;
  attachments: string[];
}

export interface QueueView {
  paused: boolean;
  items: QueueItem[];
}

export interface SlashCommand {
  name: string;
  description: string;
}

export interface SessionExtras {
  queue: QueueView;
  slashCommands: SlashCommand[];
  models: string[];
  permissionModes: string[];
}

export const EMPTY_EXTRAS: SessionExtras = { queue: { paused: false, items: [] }, slashCommands: [], models: [], permissionModes: [] };

/** Sesiones cuyos extras se recuerdan (los de las demás se vuelven a pedir al mostrarlas). */
const MAX_SESSIONS = 16;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * Lee la cola de `panels.queue`.
 *
 * @param raw valor sin procesar.
 * @returns la cola, o `null` si no tiene la forma esperada.
 */
export function parseQueue(raw: unknown): QueueView | null {
  if (!isObj(raw) || !Array.isArray(raw.items)) return null;
  const items = raw.items.filter(isObj).map((i) => ({
    id: String(i.id ?? ''),
    text: String(i.text ?? ''),
    uncertain: i.uncertain === true,
    attachments: strings(i.attachments),
  })).filter((i) => i.id !== '');
  return { paused: raw.paused === true, items };
}

/**
 * Lee los comandos `/` (`[{name, description}]`; un servicio antiguo puede enviar solo nombres).
 *
 * @param raw valor sin procesar.
 */
export function parseSlashCommands(raw: unknown): SlashCommand[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((c): SlashCommand[] => {
    if (typeof c === 'string') return [{ name: c, description: '' }];
    return isObj(c) && typeof c.name === 'string' ? [{ name: c.name, description: String(c.description ?? '') }] : [];
  });
}

/** Extras por sesión (solo los que llegan; lo que falta en un mensaje conserva el valor anterior). */
export class ExtrasStore {
  private map = $state.raw(new Map<string, SessionExtras>());

  /** Extras de la sesión, o los vacíos. */
  of(session: string | null): SessionExtras {
    return (session && this.map.get(session)) || EMPTY_EXTRAS;
  }

  /**
   * Incorpora los `panels` sin procesar de una sesión.
   *
   * @param session sesión.
   * @param panels `snapshot.panels` o `PanelsMsg.panels`.
   */
  ingest(session: string, panels: unknown): void {
    if (!isObj(panels)) return;
    const prev = this.map.get(session) ?? EMPTY_EXTRAS;
    const queue = 'queue' in panels ? parseQueue(panels.queue) : null;
    const next: SessionExtras = {
      queue: queue ?? prev.queue,
      slashCommands: 'slash_commands' in panels ? parseSlashCommands(panels.slash_commands) : prev.slashCommands,
      models: 'available_models' in panels ? strings(panels.available_models) : prev.models,
      permissionModes: 'permission_modes' in panels ? strings(panels.permission_modes) : prev.permissionModes,
    };
    this.set(session, next);
  }

  /** Guarda extras ya procesados (los usa el servidor simulado). */
  set(session: string, extras: SessionExtras): void {
    const map = new Map(this.map);
    map.delete(session);
    map.set(session, extras);
    while (map.size > MAX_SESSIONS) map.delete(map.keys().next().value as string);
    this.map = map;
  }

  /** Cambia la cola de una sesión sin tocar el resto. */
  setQueue(session: string, queue: QueueView): void {
    this.set(session, { ...this.of(session), queue });
  }

  /** Olvida una sesión (`null` = todas), p. ej. tras un `resync`. */
  drop(session: string | null): void {
    if (session === null) {
      this.map = new Map();
      return;
    }
    if (!this.map.delete(session)) return;
    this.map = new Map(this.map);
  }
}

export const extras = new ExtrasStore();
