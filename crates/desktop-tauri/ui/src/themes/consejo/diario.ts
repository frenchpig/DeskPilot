import type { EffectContext } from '../../lib/theme/types.ts';
import type { City, Climate } from './city.ts';
import { MOTION as M } from './motion.config.ts';

/** Clase de la raíz del diario y prefijo de sus piezas (su aspecto vive en `effects.css`). */
const PAPER = 'fx-cn-paper';
/** Estado que se muestra mientras la raíz aún no publica `data-st`. */
const FALLBACK_STATE = 'vacio';
/** Resolución interna del lienzo de la ciudad (baja a propósito: se escala con `image-rendering: pixelated`). */
const CITY_SIZE = { w: 190, h: 75 } as const;

/** Titular del diario según el estado de la sesión visible. */
const HEADLINE: Readonly<Record<string, string>> = {
  trabajando: 'OBRAS EN MARCHA: CUATRO CUADRILLAS AL TAJO',
  permiso: 'EL CONCEJO ESPERA SU FIRMA PARA LA LICENCIA DE OBRA',
  plan: 'PROYECTO DE ORDENANZA SOBRE LA MESA: AGUARDA SU APROBACIÓN',
  pregunta: 'EL ALCALDE ABRE TURNO DE PREGUNTAS AL PÚBLICO',
  vacio: 'CIUDAD EN CALMA: NO HAY OBRAS PENDIENTES',
  terminada: 'OBRA ENTREGADA: EL CONCEJO DA POR CERRADA LA SESIÓN',
  desconectado: 'SIN SEÑAL: EL TELÉGRAFO MUNICIPAL ESTÁ CAÍDO',
  error: '¡DESASTRE! INCENDIO EN EL SECTOR 7',
};

/** Cintillo de noticias según el estado (se repite dos veces para que el desplazamiento cierre el bucle). */
const TICKER: Readonly<Record<string, string>> = {
  trabajando: 'Cuatro subagentes trabajan en el ensanche · Sube la actividad en edición de estilos · Se avista una grúa sobre el código · ',
  permiso: 'Una herramienta pide licencia para ejecutarse · El alcalde no firmará solo · Hay sesiones aguardando en la sala de espera · ',
  plan: 'Pasos de obra en el orden del día · El concejo pide revisar la hoja de ruta antes de abrir zanjas · ',
  pregunta: 'Hay preguntas aguardando respuesta del vecino · La sesión queda en pausa hasta que se conteste · ',
  vacio: 'Sin obras en curso · Pronóstico: despejado · Se recomienda abrir una sesión nueva o retomar una anterior · ',
  terminada: 'Entrega firmada y archivada · Los operarios regresan a la cuadra · Se felicita a la cuadrilla · ',
  desconectado: 'El servicio local no responde · Se muestra la copia del archivo municipal · Reintente cuando vuelva la línea · ',
  error: 'ÚLTIMA HORA: la sesión se detuvo con un error · Los bomberos del reintento están en camino · Se pide calma · ',
};

/** Clima de la ciudad por estado (la ciudad solo distingue cuatro). */
const CLIMATE: Readonly<Record<string, Climate>> = {
  trabajando: 'trabajando',
  permiso: 'permiso',
  plan: 'permiso',
  pregunta: 'permiso',
  vacio: 'vacio',
  terminada: 'vacio',
  desconectado: 'vacio',
  error: 'error',
};

/**
 * Titular del diario para un estado.
 *
 * @param st valor de `data-st` (o `null` si aún no existe).
 * @returns el titular; el de «ciudad en calma» si el estado se desconoce.
 */
export function headlineOf(st: string | null): string {
  return HEADLINE[st ?? FALLBACK_STATE] ?? HEADLINE[FALLBACK_STATE];
}

/**
 * Texto del cintillo para un estado, repetido para el bucle del desplazamiento.
 *
 * @param st valor de `data-st` (o `null`).
 * @returns el cintillo dos veces seguidas.
 */
export function tickerOf(st: string | null): string {
  const text = TICKER[st ?? FALLBACK_STATE] ?? TICKER[FALLBACK_STATE];
  return text.repeat(2);
}

/**
 * Clima que la ciudad dibuja para un estado de sesión.
 *
 * @param st valor de `data-st` (o `null`).
 * @returns uno de los cuatro climas; «vacio» si el estado se desconoce.
 */
export function climateOf(st: string | null): Climate {
  return CLIMATE[st ?? FALLBACK_STATE] ?? 'vacio';
}

/** Piezas del diario que se repintan. */
interface Paper {
  root: HTMLElement;
  headline: HTMLElement;
  tick: HTMLElement;
  canvas: HTMLCanvasElement;
}

/** Ganchos que `choreo.ts` aporta al diario para animar sin que éste dependa de anime.js. */
export interface DiarioHooks {
  /** Estampa el titular recién cambiado. */
  stamp(headline: HTMLElement): void;
}

/**
 * Crea un elemento con clase de la familia del diario.
 *
 * @param tag etiqueta HTML.
 * @param name sufijo de la pieza (vacío para la raíz).
 * @returns el elemento.
 */
function piece(tag: string, name: string): HTMLElement {
  const el = document.createElement(tag);
  el.className = name === '' ? PAPER : `${PAPER}__${name}`;
  return el;
}

/**
 * Construye el diario: cabecera de periódico, titular, cintillo y la ciudad. Es decorativo y queda fuera del árbol de
 * accesibilidad (el estado ya lo dicen la cabecera del chat y la barra de estado).
 *
 * @returns las piezas que se repintan.
 */
function build(): Paper {
  const root = piece('section', '');
  root.setAttribute('aria-hidden', 'true');
  const news = piece('div', 'news');
  const mast = piece('div', 'mast');
  const name = document.createElement('b');
  name.textContent = 'El Diario Municipal';
  const edn = piece('span', 'edn');
  edn.textContent = 'Edición de la tarde · Año 3';
  mast.append(name, edn);
  const headline = piece('h2', 'hl');
  const tickBox = piece('div', 'tick');
  const tick = document.createElement('span');
  tick.style.setProperty('--cn-tick', `${M.tickMs}ms`);
  tickBox.append(tick);
  news.append(mast, headline, tickBox);
  const city = piece('div', 'city');
  const canvas = document.createElement('canvas');
  canvas.width = CITY_SIZE.w;
  canvas.height = CITY_SIZE.h;
  city.append(canvas);
  const body = piece('div', 'body');
  body.append(news, city);
  root.append(body);
  return { root, headline, tick, canvas };
}

/**
 * Monta el diario bajo la cabecera del chat y lo mantiene al día con `data-st`. La ciudad (three.js) se carga bajo
 * demanda tras una breve espera, anima solo con movimiento completo y la ventana activa, y se libera al apagar la piel.
 * Si la región central se repinta, el diario vuelve a su sitio.
 *
 * @param ctx contexto del motor de temas.
 * @param hooks animaciones aportadas por la coreografía.
 * @returns función que retira el diario, observadores y la escena.
 */
export function mountDiario(ctx: EffectContext, hooks: DiarioHooks): () => void {
  const paper = build();
  const observers: MutationObserver[] = [];
  let city: City | null = null;
  let loading = 0;
  let disposed = false;
  let shown: string | null = null;

  const state = (): string | null => ctx.root.getAttribute('data-st');

  const paint = (): void => {
    const st = state();
    const climate = climateOf(st);
    if (st !== shown) {
      const first = shown === null;
      shown = st;
      paper.headline.textContent = headlineOf(st);
      paper.tick.textContent = tickerOf(st);
      if (!first) hooks.stamp(paper.headline);
    }
    city?.setClimate(climate);
  };

  const sync = (): void => {
    if (!city) return;
    if (ctx.motion() === 'full' && ctx.active()) city.setAnimated(true);
    else if (ctx.motion() === 'full') city.pause();
    else city.setAnimated(false);
  };

  const startCity = (): void => {
    void import('./city.ts').then(({ createCity }) => {
      if (disposed) return;
      try {
        city = createCity(paper.canvas, { ...CITY_SIZE, frameMs: M.cityFrameMs, motion: () => ctx.motion() === 'full' && ctx.active() });
      } catch {
        paper.root.dataset.city = 'off';
        return;
      }
      city.setClimate(climateOf(state()));
      sync();
    });
  };

  const attach = (): Element | null => {
    const chat = document.querySelector('[data-region="center"] .chat');
    if (!chat) return null;
    if (paper.root.parentElement !== chat) {
      const bar = chat.querySelector(':scope > .abar');
      if (bar) bar.after(paper.root);
      else chat.prepend(paper.root);
    }
    return chat;
  };

  /** Vigila los hijos directos de la región central (el chat se sustituye al cambiar de vista) y los del chat (la cabecera se repinta). */
  const watchCenter = (): void => {
    const center = document.querySelector('[data-region="center"]');
    if (!center) return;
    const chatWatch = new MutationObserver(attach);
    const follow = (): void => {
      const chat = attach();
      chatWatch.disconnect();
      if (chat) chatWatch.observe(chat, { childList: true });
    };
    const placement = new MutationObserver(follow);
    placement.observe(center, { childList: true });
    observers.push(placement, chatWatch);
    follow();
  };

  const waiting = new MutationObserver(() => {
    if (!attach()) return;
    waiting.disconnect();
    watchCenter();
  });
  if (attach()) watchCenter();
  else {
    waiting.observe(document.body, { childList: true, subtree: true });
    observers.push(waiting);
  }

  const stateObserver = new MutationObserver(paint);
  stateObserver.observe(ctx.root, { attributes: true, attributeFilter: ['data-st'] });
  observers.push(stateObserver);
  paint();
  loading = window.setTimeout(startCity, M.cityDelayMs);
  const unsubscribe = ctx.subscribe(sync);

  return () => {
    disposed = true;
    window.clearTimeout(loading);
    observers.forEach((o) => o.disconnect());
    unsubscribe();
    city?.dispose();
    city = null;
    paper.root.remove();
  };
}
