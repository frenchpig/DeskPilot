import type { EffectContext } from '../../lib/theme/types.ts';
import { MOTION } from './motion.config.ts';

/** Personaje que narra, el de la mascota activa del pie del árbol. */
export type Narrator = 'loro' | 'calavera' | 'cangrejo';
/** Ánimo que resume el estado de la sesión para elegir la frase. */
export type Mood = 'running' | 'waiting' | 'idle' | 'error';

/** Clase del bocadillo; su aspecto vive en `effects.css`. */
export const BUBBLE_CLASS = 'fx-vb-bubble';
const MOOD_OF: Readonly<Record<string, Mood>> = {
  trabajando: 'running',
  permiso: 'waiting',
  plan: 'waiting',
  pregunta: 'waiting',
  vacio: 'idle',
  terminada: 'idle',
  error: 'error',
  desconectado: 'error',
};
const LINES: Readonly<Record<Narrator, Readonly<Record<Mood, string>>>> = {
  loro: { running: '¡Rawk! Manos a la obra, capitán.', waiting: '¡Rawk! ¿Tenemos permiso, grumete?', idle: 'Mar en calma… ¿zarpamos?', error: '¡Rawk! ¡Hombre al agua!' },
  calavera: { running: 'Trabajando… como en mis mejores años.', waiting: 'Pregunta, vivo: ¿lo dejamos pasar?', idle: 'Nada que hacer. Descanso eterno.', error: 'He visto cosas peores. Pocas.' },
  cangrejo: { running: 'Avanzando de lado, como siempre.', waiting: 'Esto necesita una decisión… ¡pinza arriba!', idle: 'Todo tranquilo en la orilla.', error: '¡Nos hundimos! ...No, es el build.' },
};
const POKES: Readonly<Record<Narrator, readonly string[]>> = {
  loro: ['¡Rawk! ¡Eso son cosquillas!', '¡Rawk! ¡Galleta! ¿Traes galleta?', '¡Rawk! Cuidado con el sombrero.'],
  calavera: ['Ay. Eso me ha crujido.', 'Tócame otra vez y te cuento mi muerte.', 'Mis huesos no son juguetes.'],
  cangrejo: ['¡Clic-clac! ¡Pinzas fuera!', 'Eh, de lado, que me desequilibras.', '¡Cosquillas! ¡Cosquillas en el caparazón!'],
};
/** Tinta del contorno y del texto de cada narrador. */
const VOICE: Readonly<Record<Narrator, string>> = { loro: 'var(--v-red)', calavera: 'var(--v-cyan)', cangrejo: 'var(--v-orange)' };
const FIGURE_SELECTOR = '.vbm[data-size="md"]';
const KIND_PREFIX = 'verbos-';

/**
 * Narrador al que pertenece el tipo de mascota publicado en el DOM.
 *
 * @param kind `data-kind` de la figura (`verbos-loro`...), o vacío.
 * @returns el narrador; el loro si no se reconoce.
 */
export function narratorOf(kind: string | null | undefined): Narrator {
  const name = (kind ?? '').slice(KIND_PREFIX.length);
  return name === 'calavera' || name === 'cangrejo' ? name : 'loro';
}

/**
 * Frase de un narrador para el estado de la sesión.
 *
 * @param narrator personaje que habla.
 * @param st valor de `data-st` de la raíz.
 * @returns la frase; la de «en calma» si el estado no se conoce.
 */
export function lineFor(narrator: Narrator, st: string | null): string {
  return LINES[narrator][MOOD_OF[st ?? ''] ?? 'idle'];
}

/**
 * Reacción del narrador a que lo toquen; rota por las tres que tiene.
 *
 * @param narrator personaje que habla.
 * @param n cuántas veces lo han tocado ya.
 * @returns la frase.
 */
export function pokeLine(narrator: Narrator, n: number): string {
  const set = POKES[narrator];
  return set[n % set.length];
}

/**
 * Cuántas letras de una frase se han escrito tras `elapsed` ms.
 *
 * @param elapsed milisegundos desde que empezó a hablar.
 * @param total largo de la frase.
 * @param cps letras por segundo.
 * @returns letras visibles, entre 0 y `total`.
 */
export function typedCount(elapsed: number, total: number, cps: number): number {
  return Math.min(total, Math.max(0, Math.floor((elapsed / 1000) * cps)));
}

/** Control del narrador: `say` habla una frase (la del estado si no se da) y `stop` lo desmonta. */
export interface NarratorHandle {
  say(text?: string): void;
  stop(): void;
}

/**
 * Monta el bocadillo del narrador sobre la figura del pie del árbol. Habla al cambiar el estado de la sesión, cuando
 * toca un verbo (`say`) y cuando alguien toca la figura. Escribe letra a letra solo con movimiento completo y ventana
 * activa; si no, la frase sale entera. Es decorativo (`aria-hidden`): el estado ya lo dice la barra.
 *
 * @param ctx contexto del motor de temas.
 * @returns control del narrador.
 */
export function mountNarrator(ctx: EffectContext): NarratorHandle {
  const bubble = document.createElement('div');
  bubble.className = BUBBLE_CLASS;
  bubble.setAttribute('aria-hidden', 'true');
  bubble.hidden = true;
  document.body.append(bubble);
  const { cps, hold, pause } = MOTION.speech;
  let timer = 0;
  let pokes = 0;

  const narrator = (): Narrator => narratorOf(document.querySelector(FIGURE_SELECTOR)?.getAttribute('data-kind'));
  const clear = (): void => {
    window.clearTimeout(timer);
    timer = 0;
  };
  const place = (): boolean => {
    const figure = document.querySelector(FIGURE_SELECTOR);
    const tree = document.querySelector('[data-region="tree"]');
    if (!figure || !tree || figure.getClientRects().length === 0) return false;
    const f = figure.getBoundingClientRect();
    const t = tree.getBoundingClientRect();
    Object.assign(bubble.style, { left: `${t.left + 8}px`, maxWidth: `${t.width - 16}px`, bottom: `${window.innerHeight - f.top + 2}px` });
    return true;
  };
  const finish = (): void => {
    timer = window.setTimeout(() => {
      bubble.hidden = true;
    }, hold);
  };
  const type = (text: string, started: number): void => {
    const shown = typedCount(performance.now() - started, text.length, cps);
    bubble.textContent = text.slice(0, shown);
    if (shown < text.length) {
      const last = text[Math.max(0, shown - 1)];
      timer = window.setTimeout(() => type(text, started), /[.,;:¿?¡!]/.test(last) ? (1000 / cps) * pause : 1000 / cps);
    } else finish();
  };
  const say = (text?: string): void => {
    clear();
    const line = text ?? lineFor(narrator(), ctx.root.getAttribute('data-st'));
    if (!place()) {
      bubble.hidden = true;
      return;
    }
    bubble.style.setProperty('--vb-voice', VOICE[narrator()]);
    bubble.hidden = false;
    if (ctx.motion() === 'full' && ctx.active() && navigator.webdriver !== true) type(line, performance.now());
    else {
      bubble.textContent = line;
      finish();
    }
  };

  const state = new MutationObserver(() => say());
  state.observe(ctx.root, { attributes: true, attributeFilter: ['data-st'] });
  const poke = (event: Event): void => {
    if (event.target instanceof Element && event.target.closest(FIGURE_SELECTOR)) say(pokeLine(narrator(), pokes++));
  };
  document.addEventListener('click', poke);
  const first = window.setTimeout(() => say(), MOTION.speech.first);

  return {
    say,
    stop: () => {
      state.disconnect();
      document.removeEventListener('click', poke);
      window.clearTimeout(first);
      clear();
      bubble.remove();
    },
  };
}
