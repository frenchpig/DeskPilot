/**
 * Lógica de los cajones de la ventana estrecha (≤ 1099 px): el árbol de sesiones y el panel lateral pasan a ser
 * cajones superpuestos y solo hay uno abierto a la vez. Aquí viven las reglas puras (qué cajón queda abierto, cuándo
 * se cierra) y el manejo del foco; el estado reactivo está en `SettingsStore` y el marcado en `App.svelte`.
 */

/** Cajón abierto: `tree` (sesiones), `side` (panel lateral) o vacío (ninguno). */
export type Drawer = '' | 'tree' | 'side';

/** Cajones que existen; cada uno se localiza en el DOM por su `data-region`. */
export const DRAWERS: readonly Exclude<Drawer, ''>[] = ['tree', 'side'];

/** Fotograma de espera máximo para que un panel cargado bajo demanda llegue al DOM antes de darle el foco. */
const FOCUS_RETRY_FRAMES = 30;

/**
 * Cajón resultante de pulsar el botón de uno: lo abre, o lo cierra si ya era el abierto. Abrir uno cierra el otro.
 *
 * @param current cajón abierto ahora.
 * @param target cajón cuyo botón se pulsó.
 * @returns el cajón que queda abierto.
 */
export function toggleDrawer(current: Drawer, target: Exclude<Drawer, ''>): Drawer {
  return current === target ? '' : target;
}

/**
 * Cajón que se pinta: en ventana ancha o en modo Mundo no hay cajones, y un cajón sin contenido (el lateral en una vista
 * sin panel) tampoco se abre.
 *
 * @param drawer cajón pedido.
 * @param available `false` si la ventana no es estrecha o el modo no usa cajones.
 * @param hasSide la vista actual tiene panel lateral.
 * @returns el cajón efectivamente abierto.
 */
export function visibleDrawer(drawer: Drawer, available: boolean, hasSide: boolean): Drawer {
  if (!available) return '';
  if (drawer === 'side' && !hasSide) return '';
  return drawer;
}

/** Lo que se compara entre dos pasadas para decidir si navegar cierra el cajón. */
export interface NavSnapshot {
  /** Identifica el destino visible (vista y sesión activa). */
  key: string;
  drawer: Drawer;
}

/**
 * Navegar (cambiar de vista o de sesión) cierra el cajón, salvo que el cajón haya cambiado en la misma pasada: entonces
 * se acaba de abrir a propósito (p. ej. el inspector de un agente) y no debe cerrarse.
 *
 * @param prev instantánea anterior.
 * @param next instantánea actual.
 * @returns `true` si hay que cerrar el cajón.
 */
export function closesOnNavigate(prev: NavSnapshot, next: NavSnapshot): boolean {
  return next.drawer !== '' && next.key !== prev.key && next.drawer === prev.drawer;
}

/**
 * Esc cierra el cajón solo si nada más lo ha gestionado antes: ni un menú, ni un diálogo modal abierto.
 *
 * @param e evento de teclado.
 * @param doc documento donde buscar diálogos abiertos.
 * @returns `true` si la pulsación debe cerrar el cajón.
 */
export function isDrawerDismiss(e: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'isComposing'>, doc: Pick<Document, 'querySelector'>): boolean {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return false;
  return doc.querySelector('dialog[open], [role="dialog"]:not([hidden]), [role="menu"]') === null;
}

/**
 * Coloca el foco en el cajón recién abierto. El panel lateral se carga bajo demanda: si aún no está en el DOM se reintenta
 * unos fotogramas.
 *
 * @param doc documento de la ventana.
 * @param drawer cajón al que entrar.
 * @param schedule planificador de fotogramas (inyectable en pruebas).
 */
export function focusDrawer(doc: Document, drawer: Exclude<Drawer, ''>, schedule: (cb: () => void) => void = requestAnimationFrame): void {
  let frames = 0;
  const attempt = (): void => {
    const el = doc.querySelector<HTMLElement>(`[data-region="${drawer}"]`);
    if (el) {
      el.focus({ preventScroll: true });
      return;
    }
    if (++frames < FOCUS_RETRY_FRAMES) schedule(attempt);
  };
  attempt();
}

/**
 * Devuelve el foco al botón que abrió el cajón, pero solo si el foco quedó huérfano (en el `body`, en el telón o en el
 * propio cajón ya desmontado): si la persona pulsó otra cosa, su foco se respeta.
 *
 * @param doc documento de la ventana.
 * @param opener elemento que tenía el foco al abrir (puede haber desaparecido).
 * @param drawer cajón que se cerró; si `opener` no sirve se usa su botón (`data-drawer-toggle`).
 */
export function restoreFocus(doc: Document, opener: HTMLElement | null, drawer: Exclude<Drawer, ''>): void {
  const active = doc.activeElement;
  const orphan = !active || active === doc.body || active === doc.documentElement || active.closest('[data-role="scrim"]') !== null;
  if (!orphan) return;
  const target = opener?.isConnected ? opener : doc.querySelector<HTMLElement>(`[data-drawer-toggle="${drawer}"]`);
  target?.focus({ preventScroll: true });
}

/**
 * Sigue los cambios del cajón visible para mover el foco: entra al abrirse y vuelve al botón al cerrarse.
 */
export class DrawerFocus {
  private prev: Drawer = '';
  private opener: HTMLElement | null = null;

  constructor(private readonly doc: Document) {}

  /**
   * Aplica el foco que corresponde al paso de `prev` a `drawer`. Llamar tras actualizarse el DOM.
   *
   * @param drawer cajón visible ahora.
   */
  sync(drawer: Drawer): void {
    const prev = this.prev;
    this.prev = drawer;
    if (drawer === prev) return;
    if (drawer !== '') {
      const active = this.doc.activeElement;
      if (active instanceof HTMLElement && active !== this.doc.body && !active.closest('[data-region="tree"], [data-region="side"]')) this.opener = active;
      focusDrawer(this.doc, drawer);
    } else if (prev !== '') {
      restoreFocus(this.doc, this.opener, prev);
      this.opener = null;
    }
  }
}
