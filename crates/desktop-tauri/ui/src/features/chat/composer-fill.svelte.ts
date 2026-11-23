/**
 * Señal hacia el compositor: «el borrador de esta sesión cambió desde fuera, vuélvelo a leer y enfócalo». El
 * compositor solo lee el borrador al cambiar de sesión; quien rellena el de la sesión visible (las macros) deja el
 * texto en `drafts` y lo pide aquí. Si la sesión aún no es la visible, la petición espera a que lo sea.
 */
export class ComposerFill {
  /** Contador de peticiones; el compositor reacciona a su cambio. */
  seq = $state(0);
  private pending: string | null = null;

  /**
   * Pide que el compositor de `session` relea su borrador y se enfoque.
   *
   * @param session sesión cuyo borrador cambió.
   */
  request(session: string): void {
    this.pending = session;
    this.seq += 1;
  }

  /**
   * Consume la petición pendiente si es de esta sesión.
   *
   * @param session sesión que muestra el compositor.
   * @returns `true` si el compositor debe releer el borrador y enfocarse ahora.
   */
  take(session: string): boolean {
    if (this.pending !== session) return false;
    this.pending = null;
    return true;
  }
}

export const composerFill = new ComposerFill();
