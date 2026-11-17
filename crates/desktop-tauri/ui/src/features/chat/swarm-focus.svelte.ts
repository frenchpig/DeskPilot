import { SvelteSet } from 'svelte/reactivity';

/**
 * Subagente que la persona señala en el chat (puntero o foco sobre su fila). El Mundo lo lee para resaltar su bloque
 * en la plaza 3D; fuera del Mundo no tiene efecto.
 */
class SwarmFocus {
  /** Clave `agentKey` del subagente señalado, o `null`. */
  key = $state<string | null>(null);

  /**
   * Señala un subagente o lo suelta.
   *
   * @param key clave del subagente; `null` quita el resalte solo si nadie más lo cambió entretanto.
   * @param from clave que se suelta (evita que un `leave` tardío borre el resalte de otra fila).
   */
  point(key: string | null, from?: string): void {
    if (key === null && from !== undefined && this.key !== from) return;
    this.key = key;
  }
}

export const swarmFocus = new SwarmFocus();

/** Subagentes fallidos que la persona ya revisó y quitó del swarm del chat (claves `agentKey`). */
export const swarmDismissed = new SvelteSet<string>();
