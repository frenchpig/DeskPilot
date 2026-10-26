import type { EffectContext } from '../../lib/theme/types.ts';
import './effects.css';

/**
 * Ruido de 64 px sobre el degradado (da cuerpo al «vidrio» y evita bandas).
 * Es una capa fija sin pointer-events; no se aplica a contenedores con scroll.
 *
 * @param _ctx contexto del motor de temas (no se usa: el efecto es estático).
 * @returns función que quita la capa.
 */
export function mount(_ctx: EffectContext): () => void {
  const noise = document.createElement('div');
  noise.className = 'fx-glass-noise';
  noise.setAttribute('aria-hidden', 'true');
  document.body.append(noise);
  return () => noise.remove();
}
