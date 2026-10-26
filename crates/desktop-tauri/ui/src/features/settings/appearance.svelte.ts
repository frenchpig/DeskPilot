import './sizes.css';
import { DEFAULT_SIZE, APPEARANCE_KEY, parseSize, type SizeId } from './appearance.ts';

/**
 * Tamaño de texto e interfaz. Se guarda en `localStorage` (`atc.appearance`) y se aplica como `data-size` en `<html>`;
 * `sizes.css` redefine los tokens de tipografía y altura de controles para cada tamaño.
 * La URL admite `?size=` para fijarlo sin guardarlo (capturas y pruebas).
 */
export class SizePref {
  size = $state<SizeId>(DEFAULT_SIZE);
  private persist = true;

  /**
   * Lee el tamaño guardado o el de la URL y lo aplica.
   *
   * @param search cadena de consulta de la URL.
   * @param storage almacenamiento donde se guarda.
   */
  init(search: string, storage: Pick<Storage, 'getItem' | 'setItem'> | undefined): void {
    this.storage = storage;
    const params = new URLSearchParams(search);
    this.persist = !params.has('size');
    this.size = parseSize(params.get('size'), this.read());
    this.apply();
  }

  /** Cambia el tamaño, lo aplica y lo guarda. */
  set(size: SizeId): void {
    this.size = size;
    this.apply();
    if (!this.persist || !this.storage) return;
    try {
      this.storage.setItem(APPEARANCE_KEY, JSON.stringify({ size }));
    } catch {
      // Sin almacenamiento (modo privado): el tamaño dura solo la sesión.
    }
  }

  private storage: Pick<Storage, 'getItem' | 'setItem'> | undefined;

  private read(): SizeId {
    try {
      const raw = JSON.parse(this.storage?.getItem(APPEARANCE_KEY) ?? '{}') as { size?: unknown };
      return parseSize(raw.size);
    } catch {
      return DEFAULT_SIZE;
    }
  }

  private apply(): void {
    if (typeof document !== 'undefined') document.documentElement.dataset.size = this.size;
  }
}

export const sizePref = new SizePref();

if (typeof document !== 'undefined' && typeof location !== 'undefined') {
  sizePref.init(location.search, typeof localStorage === 'undefined' ? undefined : localStorage);
}
