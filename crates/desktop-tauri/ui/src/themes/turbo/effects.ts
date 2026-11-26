import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';
import { mountDeskbar, type DeskbarDeps } from './deskbar.ts';
import { MOTION } from './motion.config.ts';

/**
 * Indica si el estado de sesión pasó a «error» (el aviso solo salta en la transición, no mientras dura).
 *
 * @param before valor anterior de `data-st` en la raíz, o `null`.
 * @param after valor actual.
 * @returns `true` si acaba de entrar en error.
 */
export function enteredError(before: string | null, after: string | null): boolean {
  return after === 'error' && before !== 'error';
}

/**
 * Cuadros WAAPI del aviso de error: el marco rojo parpadea `blinks` veces y vuelve a apagarse (solo `opacity`).
 *
 * @param blinks cuántas veces enciende.
 * @returns los cuadros con su `offset`, terminando en reposo.
 */
export function blinkFrames(blinks: number): Keyframe[] {
  const frames: Keyframe[] = [{ offset: 0, opacity: 0 }];
  const slot = 1 / blinks;
  for (let i = 0; i < blinks; i++) {
    frames.push({ offset: i * slot + slot * 0.1, opacity: 1 }, { offset: i * slot + slot * 0.6, opacity: 0 });
  }
  frames.push({ offset: 1, opacity: 0 });
  return frames;
}

/**
 * Hace parpadear la capa del marco cuando la sesión visible entra en error. La capa es `fixed` y está aparte de `.shell`,
 * así que no crea contextos de apilamiento sobre la interfaz.
 *
 * @param flash capa del marco rojo.
 * @param root raíz que publica `data-st`.
 * @param live devuelve `true` si hay movimiento completo y la ventana tiene foco.
 * @returns función que desconecta el observador.
 */
function watchError(flash: HTMLElement, root: HTMLElement, live: () => boolean): () => void {
  const observer = new MutationObserver((records) => {
    const hit = records.some((r) => enteredError(r.oldValue, root.getAttribute('data-st')));
    if (hit && live() && typeof flash.animate === 'function') {
      flash.animate(blinkFrames(MOTION.error.blinks), { duration: MOTION.error.ms, easing: 'steps(1, end)' });
    }
  });
  observer.observe(root, { attributes: true, attributeOldValue: true, attributeFilter: ['data-st'] });
  return () => observer.disconnect();
}

/**
 * Trae el registro de comandos y el almacén de atajos de la aplicación, que la barra de menú necesita. Se importan bajo
 * demanda: son módulos del paquete inicial (los usa la paleta), así que no suman peso.
 *
 * @returns las dependencias de la barra.
 */
async function loadDeps(): Promise<DeskbarDeps> {
  const [{ collectCommands }, { settings }] = await Promise.all([import('../../lib/keys/registry.ts'), import('../../lib/stores/index.ts')]);
  return {
    commands: () => collectCommands(),
    keyOf: (c) => (c.key ? settings.keys[c.key as keyof typeof settings.keys] : undefined),
  };
}

/**
 * Efectos de Turbo Azul: la barra de menú y la de teclas F reales (`deskbar.ts`), la coreografía a saltos con anime.js
 * (`choreo.ts`, cargada bajo demanda) y el marco rojo que parpadea al entrar en error. Todo corre solo con movimiento
 * completo y la ventana con foco; solo se animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita las capas y los elementos añadidos.
 */
export function mount(ctx: EffectContext): () => void {
  const flash = document.createElement('div');
  flash.className = 'fx-tb-flash';
  flash.setAttribute('aria-hidden', 'true');
  document.body.append(flash);

  const live = (): boolean => ctx.motion() === 'full' && ctx.active();
  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  const unsubscribe = ctx.subscribe(() => choreo?.refresh());
  const unerror = watchError(flash, ctx.root, live);

  let stopped = false;
  let undeskbar: (() => void) | null = null;
  void loadDeps()
    .then((deps) => {
      if (!stopped) undeskbar = mountDeskbar(ctx, deps);
    })
    .catch(() => undefined);

  return () => {
    stopped = true;
    undeskbar?.();
    unerror();
    unsubscribe();
    choreo?.stop();
    flash.remove();
  };
}
