import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';
import { mountCrank } from './crank.ts';
import { installMasks } from './px.ts';
import { mountWallpaper } from './wallpaper.ts';

/**
 * Efectos de la piel Manivela: glifos y tramados de píxel publicados como variables CSS (`px.ts`), el papel tramado
 * del fondo (`wallpaper.ts`), la manivela del riel (`crank.ts`) y la coreografía a saltos con anime.js (`choreo.ts`,
 * cargada bajo demanda). Las capas que crean viven aparte de `.shell`; solo se animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita variables, capas, temporizadores y animaciones.
 */
export function mount(ctx: EffectContext): () => void {
  const removeMasks = installMasks(ctx.root);
  const wallpaper = mountWallpaper(ctx);
  const unmountCrank = mountCrank(ctx);
  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  const inks = new MutationObserver(() => wallpaper.redraw());
  inks.observe(ctx.root, { attributes: true, attributeFilter: ['data-mood'] });
  const unsubscribe = ctx.subscribe(() => choreo?.refresh());
  return () => {
    unsubscribe();
    inks.disconnect();
    choreo?.stop();
    unmountCrank();
    wallpaper.stop();
    removeMasks();
  };
}
