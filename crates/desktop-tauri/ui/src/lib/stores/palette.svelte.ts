/** Duración del aviso breve de la barra de estado. */
export const NOTICE_MS = 4000;

/** Estado de la paleta de comandos y del aviso breve que usan los comandos sin pantalla aún. */
export class PaletteStore {
  open = $state(false);
  /** Texto del aviso vigente, o `null`. */
  notice = $state<string | null>(null);
  /** Último comando ejecutado por atajo o paleta (lo usan las pruebas y el pie de pantalla). */
  lastCommand = $state<string | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;

  toggle(): void {
    this.open = !this.open;
  }

  /**
   * Muestra un aviso breve y no intrusivo.
   *
   * @param text mensaje.
   * @param ms duración en milisegundos.
   */
  say(text: string, ms = NOTICE_MS): void {
    clearTimeout(this.timer);
    this.notice = text;
    this.timer = setTimeout(() => (this.notice = null), ms);
  }
}
