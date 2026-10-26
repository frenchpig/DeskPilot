import { prefs } from '../../lib/stores/prefs.svelte.ts';
import { mascotRuns } from './aero-mascot.ts';

/** Con qué frecuencia se revisa el tiempo sin uso. */
const POLL_MS = 1000;
const EVENTS = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;

/**
 * Cuándo se animan las mascotas de SVG (gota de Aero y orbe de Glass): solo con movimiento completo, con la ventana
 * activa y con uso reciente. Un único conjunto de escuchas para todas las instancias (árbol, chat y cabecera).
 */
class MascotRun {
  private idleFor = $state(0);
  private lastActivity = performance.now();
  private users = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  /** `true` si las mascotas deben moverse ahora. */
  get running(): boolean {
    return mascotRuns(prefs.effective, prefs.active, this.idleFor);
  }

  private touch = (): void => {
    this.lastActivity = performance.now();
    this.idleFor = 0;
  };

  /**
   * Pide que se vigile el uso hasta que se llame a la función devuelta.
   *
   * @returns función que libera la petición.
   */
  watch(): () => void {
    if (this.users++ === 0) {
      this.touch();
      for (const e of EVENTS) window.addEventListener(e, this.touch, { passive: true });
      this.timer = setInterval(() => { this.idleFor = performance.now() - this.lastActivity; }, POLL_MS);
    }
    return () => {
      if (--this.users > 0) return;
      this.users = 0;
      for (const e of EVENTS) window.removeEventListener(e, this.touch);
      clearInterval(this.timer);
      this.timer = undefined;
    };
  }
}

export const mascotRun = new MascotRun();
