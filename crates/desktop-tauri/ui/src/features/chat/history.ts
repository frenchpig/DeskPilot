/** Historial de envíos del compositor y borradores por sesión (equivalente al `Editor` de `src/input.rs`). */

/** Máximo de envíos que conserva el historial (`HISTORY_LIMIT`). */
export const HISTORY_LIMIT = 50;

/**
 * Historial de un compositor: ↑ retrocede (guardando el borrador la primera vez), ↓ avanza y, tras el último,
 * restaura el borrador. No duplica envíos consecutivos iguales.
 */
export class ComposerHistory {
  private items: string[] = [];
  /** Posición en `items` durante la navegación; `null` si no se navega. */
  private at: number | null = null;
  private draft = '';

  get navigating(): boolean {
    return this.at !== null;
  }

  get size(): number {
    return this.items.length;
  }

  /**
   * Guarda un envío y sale de la navegación.
   *
   * @param text mensaje enviado; los vacíos se ignoran.
   */
  push(text: string): void {
    this.at = null;
    this.draft = '';
    const clean = text.trim();
    if (!clean || this.items.at(-1) === clean) return;
    this.items.push(clean);
    if (this.items.length > HISTORY_LIMIT) this.items.shift();
  }

  /**
   * Antepone envíos anteriores (p. ej. los de una sesión retomada) sin duplicar consecutivos.
   *
   * @param earlier textos en orden cronológico; los más antiguos se descartan si superan el límite.
   */
  seed(earlier: readonly string[]): void {
    const merged: string[] = [];
    for (const raw of [...earlier, ...this.items]) {
      const text = raw.trim();
      if (text && merged.at(-1) !== text) merged.push(text);
    }
    this.items = merged.slice(-HISTORY_LIMIT);
  }

  /**
   * Retrocede una entrada.
   *
   * @param current lo escrito ahora; se guarda como borrador al empezar a navegar.
   * @returns el texto a mostrar, o `null` si no hay más atrás.
   */
  back(current: string): string | null {
    if (this.items.length === 0) return null;
    if (this.at === null) {
      this.draft = current;
      this.at = this.items.length - 1;
    } else if (this.at > 0) {
      this.at -= 1;
    } else {
      return null;
    }
    return this.items[this.at];
  }

  /**
   * Avanza una entrada; tras la última restaura el borrador.
   *
   * @returns el texto a mostrar, o `null` si no se estaba navegando.
   */
  forward(): string | null {
    if (this.at === null) return null;
    if (this.at < this.items.length - 1) {
      this.at += 1;
      return this.items[this.at];
    }
    this.at = null;
    return this.draft;
  }

  /** Abandona la navegación conservando lo que haya en el editor (el usuario editó). */
  stop(): void {
    this.at = null;
  }
}

/** Historiales por sesión. */
export class HistoryBook {
  private map = new Map<string, ComposerHistory>();

  of(session: string): ComposerHistory {
    let h = this.map.get(session);
    if (!h) {
      h = new ComposerHistory();
      this.map.set(session, h);
    }
    return h;
  }

  drop(session: string): void {
    this.map.delete(session);
  }
}

export const histories = new HistoryBook();

/** Clave de `localStorage` de los borradores. */
export const DRAFTS_KEY = 'atc.drafts';
const MAX_DRAFTS = 24;
const MAX_DRAFT_CHARS = 20_000;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/**
 * Borradores por sesión que sobreviven a cambiar de pestaña y a recargar. Son locales a este cliente
 * (el servicio no los comparte). Se acotan en número y tamaño.
 */
export class DraftStore {
  private drafts = new Map<string, string>();
  private deleted = new Set<string>();

  /** Descarta definitivamente el borrador e impide que un compositor desmontándose lo restaure. */
  drop(session: string): void {
    this.set(session, '');
    this.deleted.add(session);
  }

  constructor(private readonly storage: Storage | null = typeof localStorage === 'undefined' ? null : localStorage) {
    try {
      const raw = JSON.parse(storage?.getItem(DRAFTS_KEY) ?? '{}') as Record<string, unknown>;
      for (const [id, text] of Object.entries(raw)) if (typeof text === 'string') this.drafts.set(id, text.slice(0, MAX_DRAFT_CHARS));
    } catch {
      this.drafts.clear();
    }
  }

  get(session: string): string {
    return this.drafts.get(session) ?? '';
  }

  /**
   * Guarda (o borra, si está vacío) el borrador de una sesión.
   *
   * @param session sesión.
   * @param text contenido del compositor.
   */
  set(session: string, text: string): void {
    if (this.deleted.has(session)) return;
    this.drafts.delete(session);
    if (text.trim()) this.drafts.set(session, text.slice(0, MAX_DRAFT_CHARS));
    while (this.drafts.size > MAX_DRAFTS) this.drafts.delete(this.drafts.keys().next().value as string);
    try {
      this.storage?.setItem(DRAFTS_KEY, JSON.stringify(Object.fromEntries(this.drafts)));
    } catch {
      // Sin cuota o sin almacenamiento: el borrador sigue en memoria.
    }
  }
}

export const drafts = new DraftStore();
