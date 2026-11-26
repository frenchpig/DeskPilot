import type { EffectContext } from '../../lib/theme/types.ts';
import { MOTION as M } from './motion.config.ts';

/** Clase de la cubierta y de sus piezas (su aspecto vive en `effects.css`). */
const DECK = 'fx-llama-deck';
const STATUS_WORKING = 'trabajando';
const MS_SECOND = 1000;
const SECONDS_MINUTE = 60;
const MINUTES_HOUR = 60;
/** A partir de esta cantidad de minutos el cronómetro pasa de MM:SS a H:MM (solo cuatro dígitos de siete segmentos). */
const CLOCK_MINUTES_MAX = 99;

/** Tiempo acumulado de una pista (sesión): lo ya sonado y, si corre, desde cuándo. */
export interface Track {
  acc: number;
  since: number | null;
}

/**
 * Actualiza el cronómetro de una pista según si la sesión está trabajando: corre mientras trabaja y se detiene (sin
 * perder lo acumulado) en pausa, espera o error.
 *
 * @param track estado anterior, o `undefined` si la pista es nueva.
 * @param working `true` si la sesión está trabajando.
 * @param now instante actual en ms.
 * @returns estado nuevo (no muta el anterior).
 */
export function advance(track: Track | undefined, working: boolean, now: number): Track {
  const base = track ?? { acc: 0, since: null };
  if (working) return { acc: base.acc, since: base.since ?? now };
  if (base.since === null) return base;
  return { acc: base.acc + (now - base.since), since: null };
}

/**
 * Milisegundos que lleva sonando una pista.
 *
 * @param track estado de la pista.
 * @param now instante actual en ms.
 * @returns acumulado más lo que corre desde `since`.
 */
export function elapsedMs(track: Track, now: number): number {
  return track.acc + (track.since === null ? 0 : now - track.since);
}

/**
 * Texto del cronómetro: «MM:SS» hasta 99 min y «H:MM» después.
 *
 * @param ms milisegundos transcurridos (negativos cuentan como 0).
 * @returns texto para los dígitos de siete segmentos.
 */
export function clockText(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / MS_SECOND);
  const minutes = Math.floor(total / SECONDS_MINUTE);
  const two = (n: number): string => String(n).padStart(2, '0');
  if (minutes > CLOCK_MINUTES_MAX) return `${Math.floor(minutes / MINUTES_HOUR)}:${two(minutes % MINUTES_HOUR)}`;
  return `${two(minutes)}:${two(total % SECONDS_MINUTE)}`;
}

/**
 * Nombre del proyecto a partir de su ruta.
 *
 * @param cwd ruta de trabajo de la sesión (puede ir vacía).
 * @returns último tramo de la ruta, o cadena vacía.
 */
export function projectName(cwd: string): string {
  return cwd.replace(/\/+$/, '').split('/').pop() ?? '';
}

/** Piezas de la cubierta que se repintan. */
interface Deck {
  root: HTMLElement;
  time: HTMLElement;
  title: HTMLElement;
  project: HTMLElement;
}

/**
 * Crea un elemento decorativo con clase.
 *
 * @param tag etiqueta HTML.
 * @param name sufijo BEM de la pieza (vacío para la raíz).
 * @returns el elemento.
 */
function piece(tag: string, name: string): HTMLElement {
  const el = document.createElement(tag);
  el.className = name === '' ? DECK : `${DECK}__${name}`;
  return el;
}

/**
 * Construye la cubierta: cronómetro de siete segmentos, pantalla con espectro y título, y teclas de transporte. Todo es
 * decorativo y va fuera del árbol de accesibilidad (el estado y el título ya los dicen la cabecera y la barra de estado).
 *
 * @returns las piezas que se repintan.
 */
function buildDeck(): Deck {
  const root = piece('div', '');
  root.setAttribute('aria-hidden', 'true');
  const time = piece('output', 'time');
  const screen = piece('div', 'screen');
  const bars = piece('div', 'bars');
  for (let i = 0; i < M.deck.bars; i += 1) {
    const bar = piece('i', 'bar');
    bar.style.setProperty('--deck-i', String(i));
    bar.style.setProperty('--deck-h', String(M.deck.heights[i % M.deck.heights.length]));
    bar.append(document.createElement('b'));
    bars.append(bar);
  }
  const title = piece('b', 'title');
  const project = piece('span', 'project');
  const line = piece('div', 'line');
  line.append(title, project);
  screen.append(bars, line);
  const keys = piece('div', 'keys');
  for (const kind of ['prev', 'stop', 'next', 'eject']) {
    const key = piece('i', 'key');
    key.dataset.key = kind;
    keys.append(key);
  }
  root.append(time, screen, keys);
  return { root, time, title, project };
}

/**
 * Lee del DOM de la interfaz el título y el proyecto de la pista activa (cabecera del chat).
 *
 * @returns título y ruta de trabajo; vacíos si la cabecera aún no existe.
 */
function readTrack(): { title: string; cwd: string } {
  const title = document.querySelector('.abar__rename')?.textContent?.trim() ?? '';
  const cwdEl = document.querySelector('.abar__cwd');
  return { title, cwd: cwdEl?.getAttribute('title') ?? cwdEl?.textContent?.trim() ?? '' };
}

/**
 * Cubierta del reproductor sobre el chat: cronómetro de siete segmentos con el tiempo que lleva trabajando la pista,
 * espectro (que anima el CSS solo con movimiento completo), título en LCD con el proyecto y teclas de transporte
 * decorativas. Lee el título y la ruta de la cabecera y el estado de `data-st`; no toca ningún componente. El cronómetro
 * solo corre mientras la sesión trabaja y con la ventana activa. Si la región central aún no existe, espera a que se pinte.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que retira la cubierta, el temporizador y los observadores.
 */
export function mountDeck(ctx: EffectContext): () => void {
  const deck = buildDeck();
  const tracks = new Map<string, Track>();
  const observers: MutationObserver[] = [];
  let timer = 0;

  const paint = (): void => {
    const now = Date.now();
    const { title, cwd } = readTrack();
    const key = `${cwd}\u0000${title}`;
    const working = ctx.root.getAttribute('data-st') === STATUS_WORKING;
    const next = advance(tracks.get(key), working, now);
    tracks.set(key, next);
    deck.time.textContent = clockText(elapsedMs(next, now));
    deck.title.textContent = title === '' ? 'Sin pista' : title;
    deck.project.textContent = projectName(cwd);
  };

  const schedule = (): void => {
    window.clearInterval(timer);
    timer = 0;
    paint();
    if (ctx.active() && ctx.root.getAttribute('data-st') === STATUS_WORKING) timer = window.setInterval(paint, M.deck.tickMs);
  };

  const attach = (): Element | null => {
    const center = document.querySelector('[data-region="center"]');
    if (!center) return null;
    if (deck.root.parentElement !== center) {
      const tabs = center.querySelector(':scope > .tabs');
      if (tabs) tabs.after(deck.root);
      else center.prepend(deck.root);
    }
    return center;
  };

  const watch = (center: Element): void => {
    const placement = new MutationObserver(() => {
      attach();
      schedule();
    });
    placement.observe(center, { childList: true });
    observers.push(placement);
    const tabs = center.querySelector(':scope > .tabs');
    if (tabs) {
      const switched = new MutationObserver(schedule);
      switched.observe(tabs, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-current', 'data-active'] });
      observers.push(switched);
    }
  };

  const state = new MutationObserver(schedule);
  state.observe(ctx.root, { attributes: true, attributeFilter: ['data-st'] });
  observers.push(state);

  const placed = attach();
  if (placed) watch(placed);
  else {
    const waiting = new MutationObserver(() => {
      const center = attach();
      if (!center) return;
      waiting.disconnect();
      watch(center);
      schedule();
    });
    waiting.observe(document.body, { childList: true, subtree: true });
    observers.push(waiting);
  }
  schedule();
  const unsubscribe = ctx.subscribe(schedule);

  return () => {
    window.clearInterval(timer);
    observers.forEach((o) => o.disconnect());
    unsubscribe();
    deck.root.remove();
  };
}
