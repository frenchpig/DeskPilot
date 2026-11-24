import type { EffectContext } from '../../lib/theme/types.ts';
import { shouldBoot, startBoot, type Boot } from './boot.ts';
import { mountChest } from './chest.ts';
import { startChoreo } from './choreo.ts';
import { mountCore } from './core.ts';
import { mountDeskbar } from './deskbar.ts';

/** Regiones que, al tocarlas, pasan a ser la ventana activa del escritorio (su barra de título se pinta índigo). */
const FOCUSABLE = ['rail', 'tree', 'center', 'side'] as const;
/** Atributo de la raíz con la ventana activa; lo leen las reglas de `effects.css`. */
export const FOCUS_ATTR = 'data-ux-win';
/** Ventana activa de partida: el chat, como en el prototipo. */
const DEFAULT_WIN = 'center';

/**
 * Región que contiene el punto tocado, si es una de las ventanas del escritorio.
 *
 * @param target elemento del evento, o `null`.
 * @returns el nombre de la región (`rail`, `tree`, `center`, `side`) o `null`.
 */
export function windowOf(target: EventTarget | null): string | null {
  const name = target instanceof Element ? target.closest<HTMLElement>('[data-region]')?.dataset.region : undefined;
  return name && (FOCUSABLE as readonly string[]).includes(name) ? name : null;
}

/**
 * Sigue qué ventana está activa: la última región tocada o enfocada con el teclado. Publica `data-ux-win` en la raíz.
 *
 * @param root raíz del documento.
 * @returns función que retira las escuchas y el atributo.
 */
function trackFocus(root: HTMLElement): () => void {
  root.setAttribute(FOCUS_ATTR, DEFAULT_WIN);
  const set = (event: Event): void => {
    const name = windowOf(event.target);
    if (name) root.setAttribute(FOCUS_ATTR, name);
  };
  document.addEventListener('pointerdown', set, true);
  document.addEventListener('focusin', set, true);
  return () => {
    document.removeEventListener('pointerdown', set, true);
    document.removeEventListener('focusin', set, true);
    root.removeAttribute(FOCUS_ATTR);
  };
}

/**
 * Monta lo que la piel Unix añade al DOM de la interfaz: Toolchest, extras de la barra de estado, marco de error, ventana
 * activa, arranque de consola IRIX (una vez por carga, solo con movimiento completo) y coreografía de ventanas con anime.js.
 * Todo vive en capas `fixed` aparte o en la barra de estado; nada toca `.shell`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que lo retira todo.
 */
export function mountChrome(ctx: EffectContext): () => void {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const boot = shouldBoot(ctx.motion(), reduced, navigator.webdriver === true);
  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx, !boot) : null;
  let curtain: Boot | null = null;
  if (boot) curtain = startBoot(() => choreo?.openWindows());

  const stops = [trackFocus(ctx.root), mountChest(ctx), mountDeskbar(ctx), mountCore(ctx)];
  const unsubscribe = ctx.subscribe(() => choreo?.refresh());

  return () => {
    unsubscribe();
    stops.forEach((stop) => stop());
    curtain?.stop();
    choreo?.stop();
  };
}
