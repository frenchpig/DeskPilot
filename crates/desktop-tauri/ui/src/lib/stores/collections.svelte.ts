import type { MissionBoard } from '../ipc/types.ts';
import type { Interaction, JsonValue, Panels } from '../types.ts';

/** Interacciones pendientes (permisos, preguntas, planes) por sesión. */
export class InteractionsStore {
  private map = $state.raw(new Map<string, Interaction[]>());

  list(session: string | null): Interaction[] {
    return (session && this.map.get(session)) || NONE;
  }

  /** La interacción que se muestra primero, si la hay. */
  head(session: string | null): Interaction | null {
    return this.list(session)[0] ?? null;
  }

  set(session: string, list: Interaction[]): void {
    const prev = this.map.get(session);
    if (prev && prev.length === list.length && prev.every((p, i) => p.id === list[i].id && p.revision === list[i].revision)) return;
    this.map = new Map(this.map).set(session, list);
  }

  drop(session: string): void {
    if (!this.map.has(session)) return;
    const next = new Map(this.map);
    next.delete(session);
    this.map = next;
  }

  clear(): void {
    this.map = new Map();
  }
}

const NONE: Interaction[] = [];

interface PanelsEntry { panels: Panels | null; rev: string; raw: JsonValue | null }

/** Paneles laterales por sesión; solo se reemplazan si cambia su huella (`panels_rev`). */
export class PanelsStore {
  private map = $state.raw(new Map<string, PanelsEntry>());

  panels(session: string | null): Panels | null {
    return (session && this.map.get(session)?.panels) || null;
  }

  /** Huella conocida, para pedir `sessions_snapshot` sin los paneles que no cambiaron. */
  rev(session: string): string | undefined {
    return this.map.get(session)?.rev;
  }

  /** `snapshot.panels` completo tal como lo envió el servicio (las 14 cajas, cola, comandos `/`...), o `null`. */
  raw(session: string | null): JsonValue | null {
    return (session && this.map.get(session)?.raw) || null;
  }

  /**
   * Guarda los paneles de una sesión si cambió su huella.
   *
   * @param session sesión.
   * @param panels recorte para la vista (`toPanels`), o `null` si la vista no entiende lo recibido: la huella
   *   se guarda igual, porque el núcleo ya la dio por entregada.
   * @param rev huella (`panels_rev`).
   * @param raw JSON completo de `snapshot.panels`.
   */
  set(session: string, panels: Panels | null, rev: string, raw: JsonValue | null = null): void {
    if (this.map.get(session)?.rev === rev) return;
    this.map = new Map(this.map).set(session, { panels, rev, raw });
  }

  drop(session: string): void {
    if (!this.map.has(session)) return;
    const next = new Map(this.map);
    next.delete(session);
    this.map = next;
  }

  clear(): void {
    this.map = new Map();
  }
}

/** Tablero de misiones. */
export class MissionsStore {
  board = $state.raw<MissionBoard | null>(null);

  set(board: MissionBoard): void {
    if (this.board && board.revision < this.board.revision) return;
    this.board = board;
  }
}
