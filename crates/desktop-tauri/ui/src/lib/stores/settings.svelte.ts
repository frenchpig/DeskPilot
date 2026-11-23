import type { IpcClient } from '../ipc/client.ts';
import { DEFAULT_KEYS, type KeysCfg } from '../keys/config.ts';
import { Keymap } from '../keys/keymap.ts';
import { toggleDrawer, type Drawer } from '../../features/shell/drawers.ts';
import type { NotifyMode } from '../sound/engine.ts';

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
  /** Ventana estrecha (< 1100 px): el árbol y el panel lateral son cajones superpuestos en vez de columnas. */
  narrow = $state(false);
  /** Cajón abierto en ventana estrecha (solo uno a la vez); en ventana ancha no se usa. */
  drawer = $state<Drawer>('');
  keys = $state.raw<KeysCfg>({ ...DEFAULT_KEYS });
  keymap = $state.raw(Keymap.defaults());
  /** Motivo por el que `[keys]` no es válido; mientras tanto rigen los atajos por defecto. */
  keysError = $state<string | null>(null);
  /** `ui.notify` del perfil: `off` silencia los sonidos de la app. */
  notify = $state<NotifyMode>('bell');

  /** El panel lateral está a la vista: columna abierta en ventana ancha, cajón abierto en ventana estrecha. */
  get sideShown(): boolean {
    return this.narrow ? this.drawer === 'side' : this.sideOpen;
  }

  /** El árbol de sesiones está a la vista: columna abierta en ventana ancha, cajón abierto en ventana estrecha. */
  get treeShown(): boolean {
    return this.narrow ? this.drawer === 'tree' : this.treeOpen;
  }

  /** Muestra u oculta el panel lateral (cajón en ventana estrecha, columna en la ancha). */
  toggleSide(): void {
    if (this.narrow) this.drawer = toggleDrawer(this.drawer, 'side');
    else this.sideOpen = !this.sideOpen;
  }

  /** Muestra u oculta el árbol de sesiones (cajón en ventana estrecha, columna en la ancha). */
  toggleTree(): void {
    if (this.narrow) this.drawer = toggleDrawer(this.drawer, 'tree');
    else this.treeOpen = !this.treeOpen;
  }

  /** Muestra el panel lateral sin alternarlo: abre el cajón en ventana estrecha o la columna en la ancha. */
  openSide(): void {
    if (this.narrow) this.drawer = 'side';
    else this.sideOpen = true;
  }

  /** Cierra el cajón abierto; sin efecto si no hay ninguno. */
  closeDrawer(): void {
    if (this.drawer !== '') this.drawer = '';
  }

  /**
   * Fija si la ventana es estrecha; al ensancharla se descarta el cajón para que no reaparezca al volver a estrecharla.
   *
   * @param narrow `true` si el ancho es ≤ 1099 px.
   */
  setNarrow(narrow: boolean): void {
    this.narrow = narrow;
    if (!narrow) this.closeDrawer();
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

  setNotify(value: string): void {
    this.notify = value === 'off' || value === 'osc9' || value === 'bell' ? value : 'bell';
  }

  /** Lee los ajustes del servicio; si falla, rigen los de por defecto. */
  async load(ipc: IpcClient): Promise<void> {
    try {
      const doc = await ipc.call('settings_get', {});
      this.setKeys({ ...DEFAULT_KEYS, ...doc.keys });
      this.setNotify(notifyFromFields(doc.fields));
    } catch {
      this.setKeys({ ...DEFAULT_KEYS });
    }
  }
}

/** Lee `ui.notify` de los campos de `settings_get`. */
function notifyFromFields(fields: unknown): NotifyMode {
  if (!Array.isArray(fields)) return 'bell';
  for (const item of fields) {
    if (!item || typeof item !== 'object') continue;
    const f = item as { section?: unknown; key?: unknown; value?: unknown };
    if (f.section === 'ui' && f.key === 'notify') {
      const v = String(f.value ?? '');
      if (v === 'off' || v === 'osc9' || v === 'bell') return v;
    }
  }
  return 'bell';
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
