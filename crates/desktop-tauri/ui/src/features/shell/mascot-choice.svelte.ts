import { DEFAULT_AERO_MASCOT, MASCOT_KEY, parseAeroMascot, type AeroMascot } from './mascot-choice.ts';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Mascota elegida para la piel Aero. Se guarda en `localStorage` (`atc.mascot`); la URL admite `?mascot=` para fijarla
 * sin guardarla (capturas y pruebas).
 */
export class MascotChoice {
  aero = $state<AeroMascot>(DEFAULT_AERO_MASCOT);
  private persist = true;
  private storage: Store | undefined;

  /**
   * Lee la mascota guardada o la de la URL.
   *
   * @param search cadena de consulta de la URL.
   * @param storage almacenamiento donde se guarda.
   */
  init(search: string, storage: Store | undefined): void {
    this.storage = storage;
    const params = new URLSearchParams(search);
    this.persist = !params.has('mascot');
    this.aero = parseAeroMascot(params.get('mascot'), this.read());
  }

  /** Cambia la mascota y la guarda. */
  set(mascot: AeroMascot): void {
    this.aero = mascot;
    if (!this.persist || !this.storage) return;
    try {
      this.storage.setItem(MASCOT_KEY, JSON.stringify({ aero: mascot }));
    } catch {
      // Sin almacenamiento (modo privado): la elección dura solo la sesión.
    }
  }

  private read(): AeroMascot {
    try {
      const raw = JSON.parse(this.storage?.getItem(MASCOT_KEY) ?? '{}') as { aero?: unknown };
      return parseAeroMascot(raw.aero);
    } catch {
      return DEFAULT_AERO_MASCOT;
    }
  }
}

export const mascotChoice = new MascotChoice();

if (typeof location !== 'undefined') {
  mascotChoice.init(location.search, typeof localStorage === 'undefined' ? undefined : localStorage);
}
