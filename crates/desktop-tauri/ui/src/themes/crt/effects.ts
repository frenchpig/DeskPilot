import type { EffectContext } from '../../lib/theme/types.ts';
import './effects.css';

/**
 * Capas del CRT: scanlines con viñeta (estáticas, una sola capa) y un parpadeo de
 * fósforo de ≤0,5 Hz que solo corre con movimiento completo y la ventana con foco.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita las capas.
 */
export function mount(ctx: EffectContext): () => void {
  const scan = document.createElement('div');
  scan.className = 'fx-crt-scan';
  const flicker = document.createElement('div');
  flicker.className = 'fx-crt-flicker';
  for (const layer of [scan, flicker]) layer.setAttribute('aria-hidden', 'true');
  document.body.append(scan, flicker);

  const apply = (): void => {
    flicker.dataset.on = String(ctx.motion() === 'full' && ctx.active());
  };
  apply();
  const unsubscribe = ctx.subscribe(apply);

  return () => {
    unsubscribe();
    scan.remove();
    flicker.remove();
  };
}
