import { sound } from '../sound/engine.ts';

/** Duración del aviso breve informativo. */
export const NOTICE_MS = 4000;
/** Duración de un aviso con acción (p. ej. «Deshacer»): da tiempo a leerlo y pulsar. */
export const ACTION_NOTICE_MS = 8000;

export type NoticeTone = 'info' | 'danger';

/** Aviso visible: informativo (se apaga solo) o de error (persiste hasta que se descarte). */
export interface Toast {
  text: string;
  tone: NoticeTone;
  /** Acción opcional del aviso (p. ej. deshacer un borrado). */
  action?: { label: string; run: () => void };
}

/** Estado de la paleta de comandos y de los avisos que usan los comandos sin pantalla aún. */
export class PaletteStore {
  open = $state(false);
  /** Texto del aviso vigente, o `null`. */
  notice = $state<string | null>(null);
  /** El aviso vigente con su tono y acción, o `null`. */
  toast = $state.raw<Toast | null>(null);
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
    this.show({ text, tone: 'info' }, ms);
  }

  /**
   * Muestra un error: tono de peligro y persistente hasta que se descarte (un fallo no debe desaparecer solo).
   *
   * @param text mensaje.
   */
  error(text: string): void {
    this.show({ text, tone: 'danger' }, null);
    sound.play('fail');
  }

  /**
   * Aviso con una acción (p. ej. «Deshacer»).
   *
   * @param text mensaje.
   * @param action etiqueta y función de la acción.
   * @param ms duración en milisegundos.
   */
  offer(text: string, action: { label: string; run: () => void }, ms = ACTION_NOTICE_MS): void {
    this.show({ text, tone: 'info', action }, ms);
  }

  /** Descarta el aviso vigente. */
  dismiss(): void {
    clearTimeout(this.timer);
    this.notice = null;
    this.toast = null;
  }

  private show(toast: Toast, ms: number | null): void {
    clearTimeout(this.timer);
    this.notice = toast.text;
    this.toast = toast;
    if (ms !== null) {
      this.timer = setTimeout(() => {
        this.notice = null;
        this.toast = null;
      }, ms);
    }
  }
}
