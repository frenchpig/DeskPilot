import type { IpcClient } from '../ipc/client.ts';
import { DEFAULT_KEYS, type KeysCfg } from '../keys/config.ts';
import { Keymap } from '../keys/keymap.ts';

/**
 * Identificador de una vista. Las registra cada feature (`features/<x>/views.ts`, ver `features/shell/registry.ts`),
 * así que el conjunto no es cerrado: chat, usage, docs, appearance, settings, startup, missions...
 */
export type View = string;
/** Vistas de serie del shell; `parseView` solo valida contra estas (el registro completo vive en `features/shell`). */
export const VIEWS: readonly View[] = ['chat', 'usage', 'appearance', 'docs'];

/** Ajustes de la interfaz y atajos vigentes. */
export class SettingsStore {
  view = $state<View>('chat');
  sideOpen = $state(true);
  treeOpen = $state(true);
  /** Ventana estrecha (< 1100 px): el panel lateral parte oculto para que el chat conserve su ancho. */
  narrow = $state(false);
  /** Preferencia del panel lateral mientras la ventana es estrecha (independiente de `sideOpen`). */
  sideOpenNarrow = $state(false);
  keys = $state.raw<KeysCfg>({ ...DEFAULT_KEYS });
  keymap = $state.raw(Keymap.defaults());
  /** Motivo por el que `[keys]` no es válido; mientras tanto rigen los atajos por defecto. */
  keysError = $state<string | null>(null);

  /** El panel lateral está a la vista según el ancho de la ventana. */
  get sideShown(): boolean {
    return this.narrow ? this.sideOpenNarrow : this.sideOpen;
  }

  /** Muestra u oculta el panel lateral (con la preferencia que corresponde al ancho actual). */
  toggleSide(): void {
    if (this.narrow) this.sideOpenNarrow = !this.sideOpenNarrow;
    else this.sideOpen = !this.sideOpen;
  }

  /**
   * Aplica una sección `[keys]`. Si no es válida se conservan los atajos por defecto y se guarda el motivo.
   *
   * @param cfg sección `[keys]` del servicio.
   */
  setKeys(cfg: KeysCfg): void {
    try {
      this.keymap = Keymap.fromCfg(cfg);
      this.keys = cfg;
      this.keysError = null;
    } catch (e) {
      this.keymap = Keymap.defaults();
      this.keys = { ...DEFAULT_KEYS };
      this.keysError = (e as Error).message;
    }
  }

  /** Lee los ajustes del servicio; si falla, rigen los de por defecto. */
  async load(ipc: IpcClient): Promise<void> {
    try {
      const doc = await ipc.call('settings_get', {});
      this.setKeys({ ...DEFAULT_KEYS, ...doc.keys });
    } catch {
      this.setKeys({ ...DEFAULT_KEYS });
    }
  }
}

/**
 * Valida un nombre de vista.
 *
 * @param value valor desconocido.
 * @param fallback vista si no es válido.
 */
export function parseView(value: unknown, fallback: View = 'chat'): View {
  return VIEWS.includes(value as View) ? (value as View) : fallback;
}
