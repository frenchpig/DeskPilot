import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';

/** Clase de la barra; su aspecto vive en `effects.css`. */
export const CHEST_CLASS = 'fx-ux-chest';
/** Idioma de la hora; el reloj sigue al resto de la interfaz. */
const CLOCK_LOCALE = 'es-CL';
/** Etiqueta de host de la barra, como la consola del prototipo. */
const HOST_LABEL = 'indigo2 · IRIX 6.5';

/** Una entrada del menú del Toolchest: su rótulo, su atajo y el control real de la interfaz que pulsa. */
export interface ChestItem {
  label: string;
  hint?: string;
  /** Selector del control de la interfaz al que equivale. */
  target: string;
}

/** Renglones del menú: las vistas y las acciones de uso diario, todas sobre controles que ya existen. */
export const CHEST_ITEMS: readonly (ChestItem | 'sep')[] = [
  { label: 'Nueva sesión', hint: 'F2', target: '.tree__act[aria-label="Nueva sesión"]' },
  { label: 'Ejecutar comando…', hint: 'Ctrl K', target: '[aria-label="Comandos"]' },
  'sep',
  { label: 'Chat', target: '.rail__btn[data-nav="chat"]' },
  { label: 'Historial', target: '.rail__btn[data-nav="conversations"]' },
  { label: 'Misiones', hint: 'Alt M', target: '.rail__btn[data-nav="missions"]' },
  { label: 'Uso', target: '.rail__btn[data-nav="usage"]' },
  { label: 'Biblioteca', hint: 'F1', target: '.rail__btn[data-nav="docs"]' },
  'sep',
  { label: 'Navegador fsn (Modo Mundo)', target: '.sbar__world' },
  { label: 'Apariencia…', hint: 'Alt T', target: '.rail__btn[data-nav="appearance"]' },
  { label: 'Ajustes', hint: 'Alt S', target: '.rail__btn[data-nav="settings"]' },
];

/** Color del LED del Toolchest por estado de la sesión visible (`data-st`). */
const LED: Record<string, string> = {
  trabajando: 'run', permiso: 'warn', plan: 'warn', pregunta: 'warn', error: 'err', desconectado: 'err',
};

/**
 * Hora de la barra: con movimiento completo lleva segundos; sin él, solo minutos (no hay nada que corra cada segundo).
 *
 * @param now instante a mostrar.
 * @param motion nivel de movimiento efectivo.
 * @returns hora lista para pintar.
 */
export function clockText(now: Date, motion: MotionLevel): string {
  const opts: Intl.DateTimeFormatOptions = motion === 'full' ? { hour: 'numeric', minute: '2-digit', second: '2-digit' } : { hour: 'numeric', minute: '2-digit' };
  return now.toLocaleTimeString(CLOCK_LOCALE, opts);
}

/**
 * Color del LED para un estado de sesión.
 *
 * @param st valor de `data-st` de la raíz, o `undefined`.
 * @returns `run`, `warn`, `err` u `ok` (reposo).
 */
export function ledOf(st: string | undefined): string {
  return (st && LED[st]) || 'ok';
}

/**
 * Crea un elemento con clase, texto y atributos.
 *
 * @param tag nombre de etiqueta.
 * @param className clases.
 * @param text contenido de texto opcional.
 * @returns el elemento.
 */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Construye el botón de un renglón del menú con su atajo.
 *
 * @param item renglón.
 * @returns botón `menuitem`.
 */
function menuButton(item: ChestItem): HTMLButtonElement {
  const button = el('button', 'fx-ux-chest__mi', item.label);
  button.type = 'button';
  button.setAttribute('role', 'menuitem');
  button.dataset.target = item.target;
  if (item.hint) button.append(el('kbd', 'fx-ux-chest__kbd', item.hint));
  return button;
}

/**
 * Pulsa el control de la interfaz que corresponde a un renglón.
 *
 * @param target selector del control.
 * @returns `true` si lo encontró y no estaba deshabilitado.
 */
export function pressTarget(target: string): boolean {
  const control = document.querySelector<HTMLElement>(target);
  if (!control || (control as HTMLButtonElement).disabled) return false;
  control.click();
  return true;
}

/**
 * Monta el Toolchest de Indigo Magic: una barra fija arriba con el menú principal, «Ejecutar…» y «Ajustes» (que pulsan
 * los controles reales de la interfaz), el host, un LED con el estado de la sesión y el reloj. El menú se cierra con
 * Escape, con un clic fuera o al elegir un renglón. La barra es una capa `fixed` aparte: nunca toca `.shell`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que retira la barra, el temporizador y las escuchas.
 */
export function mountChest(ctx: EffectContext): () => void {
  const bar = el('nav', CHEST_CLASS);
  bar.setAttribute('aria-label', 'Toolchest');

  const main = el('button', 'fx-ux-chest__main');
  main.type = 'button';
  main.setAttribute('aria-haspopup', 'menu');
  main.setAttribute('aria-expanded', 'false');
  main.append(el('i', 'fx-ux-chest__logo'), el('b', '', 'Toolchest'));

  const menu = el('div', 'fx-ux-chest__menu');
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  for (const item of CHEST_ITEMS) {
    if (item === 'sep') menu.append(el('hr', 'fx-ux-chest__sep'));
    else menu.append(menuButton(item));
  }

  const run = el('button', 'fx-ux-chest__i', 'Ejecutar…');
  run.type = 'button';
  run.dataset.target = '[aria-label="Comandos"]';
  run.append(el('kbd', 'fx-ux-chest__kbd', 'Ctrl K'));
  const settings = el('button', 'fx-ux-chest__i', 'Ajustes');
  settings.type = 'button';
  settings.dataset.target = '.rail__btn[data-nav="settings"]';
  settings.append(el('kbd', 'fx-ux-chest__kbd', 'Alt S'));

  const led = el('span', 'fx-ux-chest__led');
  led.setAttribute('aria-hidden', 'true');
  const clock = el('span', 'fx-ux-chest__clock');
  clock.setAttribute('aria-hidden', 'true');
  bar.append(main, menu, el('span', 'fx-ux-chest__bar'), run, settings, el('span', 'fx-ux-chest__spacer'), el('span', 'fx-ux-chest__host', HOST_LABEL), led, clock);
  bar.querySelector('.fx-ux-chest__host')?.setAttribute('aria-hidden', 'true');

  const setOpen = (open: boolean): void => {
    menu.hidden = !open;
    main.setAttribute('aria-expanded', String(open));
    bar.dataset.open = String(open);
    if (open) menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  };
  const onClick = (event: MouseEvent): void => {
    const node = event.target instanceof Element ? event.target : null;
    if (!node) return;
    if (node.closest('.fx-ux-chest__main')) return setOpen(menu.hidden === true);
    const button = node.closest<HTMLElement>('.fx-ux-chest [data-target]');
    if (button?.dataset.target) {
      setOpen(false);
      pressTarget(button.dataset.target);
    } else if (!node.closest(`.${CHEST_CLASS}`)) setOpen(false);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !menu.hidden) {
      setOpen(false);
      main.focus();
    }
  };

  let timer = 0;
  const paint = (): void => {
    clock.textContent = clockText(new Date(), ctx.motion());
    led.dataset.led = ledOf(ctx.root.dataset.st);
  };
  const schedule = (): void => {
    window.clearInterval(timer);
    timer = 0;
    paint();
    if (ctx.active()) timer = window.setInterval(paint, ctx.motion() === 'full' ? 1000 : 15_000);
  };

  const rootObserver = new MutationObserver(paint);
  rootObserver.observe(ctx.root, { attributes: true, attributeFilter: ['data-st'] });
  document.body.append(bar);
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  schedule();
  const unsubscribe = ctx.subscribe(schedule);

  return () => {
    window.clearInterval(timer);
    rootObserver.disconnect();
    unsubscribe();
    document.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKey);
    bar.remove();
  };
}
