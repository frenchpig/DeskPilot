import { animate } from 'animejs';
import type { MotionLevel } from '../../../lib/motion/engine.ts';
import { MOTION } from '../motion.config.ts';
import { hash, type ArtState } from './art.ts';

/** Frase del globo para cada estado de la mascota. */
export const PHRASES: Readonly<Record<ArtState, string>> = { running: 'compilando…', waiting: '¿permiso?', idle: 'zzz…', error: 'panic!' };

/**
 * Texto a mitad de descifrado: las letras ya resueltas van de izquierda a derecha y el resto son celdas de ruido.
 *
 * @param text frase final.
 * @param p avance de 0 (todo ruido) a 1 (frase completa).
 * @param tick fotograma del ruido (cambia los glifos sin mover el avance).
 * @returns cadena de la misma longitud que `text`; los espacios se conservan.
 */
export function scrambled(text: string, p: number, tick = 0): string {
  const glyphs = MOTION.bubble.glyphs;
  const settled = Math.floor(Math.max(0, Math.min(1, p)) * text.length);
  let out = '';
  for (let i = 0; i < text.length; i++) {
    out += i < settled || text[i] === ' ' ? text[i] : glyphs[Math.floor(hash(i, tick) * glyphs.length)];
  }
  return out;
}

/** Globo de texto junto a la mascota. */
export interface Bubble {
  /** Muestra la frase (descifrándola con movimiento completo) y la oculta pasado `MOTION.bubble.hold`. */
  say(text: string): void;
  /** Cancela los temporizadores y oculta el globo. */
  dispose(): void;
}

/**
 * Crea el globo sobre un elemento ya montado (parte del DOM de la mascota).
 *
 * @param el elemento que recibe el texto; se oculta con el atributo `hidden`.
 * @param level devuelve el nivel de movimiento efectivo; sin movimiento la frase aparece de golpe.
 * @returns manejador del globo.
 */
export function createBubble(el: HTMLElement, level: () => MotionLevel): Bubble {
  let hold = 0;
  let tween: { cancel(): unknown } | null = null;
  const stop = (): void => {
    window.clearTimeout(hold);
    tween?.cancel();
    tween = null;
  };
  return {
    say(text) {
      stop();
      el.hidden = false;
      if (level() === 'full') {
        const proxy = { p: 0 };
        tween = animate(proxy, {
          p: 1,
          duration: MOTION.bubble.scrambleMs,
          ease: 'linear',
          onUpdate: () => {
            el.textContent = scrambled(text, proxy.p, Math.floor(proxy.p * 24));
          },
          onComplete: () => {
            el.textContent = text;
          },
        });
      } else el.textContent = text;
      hold = window.setTimeout(() => {
        el.hidden = true;
      }, MOTION.bubble.hold);
    },
    dispose() {
      stop();
      el.hidden = true;
    },
  };
}
