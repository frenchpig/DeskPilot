import { parseSkin } from '../../lib/theme/registry.ts';
import type { SkinId } from '../../lib/theme/registry.ts';
import { MASCOT_KEY, parseMascotPicks, parseSkinMascot, SKIN_MASCOTS, type SkinMascotPicks } from './mascot-choice.ts';
import type { MascotKind } from './mascot.ts';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Mascota elegida por piel. Se guarda en `localStorage` (`atc.mascot`); la URL admite `?mascot=` (con `?skin=`) para
 * fijarla sin guardarla (capturas y pruebas).
 */
export class MascotChoice {
  picks = $state<SkinMascotPicks>({});
  private persist = true;
  private storage: Store | undefined;

  /**
   * Lee las mascotas guardadas o la de la URL.
   *
   * @param search cadena de consulta de la URL.
   * @param storage almacenamiento donde se guarda.
   */
  init(search: string, storage: Store | undefined): void {
    this.storage = storage;
    const params = new URLSearchParams(search);
    this.persist = !params.has('mascot');
    this.picks = this.read();
    const urlKind = params.get('mascot');
    if (urlKind) {
      const skin = parseSkin(params.get('skin'));
      if ((SKIN_MASCOTS[skin] as readonly string[]).includes(urlKind)) {
        this.picks = { ...this.picks, [skin]: urlKind as MascotKind };
      }
    }
  }

  /** Figura activa de una piel. */
  of(skin: SkinId, own: MascotKind): MascotKind {
    return parseSkinMascot(skin, this.picks[skin], own);
  }

  /** Cambia la mascota de una piel y la guarda. */
  set(skin: SkinId, mascot: MascotKind): void {
    if (!(SKIN_MASCOTS[skin] as readonly string[]).includes(mascot)) return;
    this.picks = { ...this.picks, [skin]: mascot };
    if (!this.persist || !this.storage) return;
    try {
      this.storage.setItem(MASCOT_KEY, JSON.stringify(this.picks));
    } catch {
      // Sin almacenamiento (modo privado): la elección dura solo la sesión.
    }
  }

  private read(): SkinMascotPicks {
    try {
      return parseMascotPicks(JSON.parse(this.storage?.getItem(MASCOT_KEY) ?? '{}'));
    } catch {
      return {};
    }
  }
}

export const mascotChoice = new MascotChoice();

if (typeof location !== 'undefined') {
  mascotChoice.init(location.search, typeof localStorage === 'undefined' ? undefined : localStorage);
}
