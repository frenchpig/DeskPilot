import { MOTION } from './motion.config.ts';
import { BUBBLE_CLASS } from './narrator.ts';

/** Clases de la línea de frase y del panel de verbos; su aspecto vive en `effects.css`. */
export const SENTENCE_CLASS = 'fx-vb-sentence';
export const VERBS_CLASS = 'fx-vb-verbs';
const VERB_CLASS = 'fx-vb-verb';
const COMPOSER_SELECTOR = 'form.composer';
const DEFAULT_VERB = 'Mirar';
/** Longitud máxima del objeto que se muestra en la línea de frase. */
const OBJECT_MAX = 34;
const HOVER_SELECTOR = '[data-role="row"], [data-role="tab"], [data-role="proj"], [data-role="tool"], [data-role="card"], [role="tab"], button, input, textarea';

/** Un verbo del panel: su rótulo, su pista y los controles reales sobre los que actúa. */
export interface Verb {
  id: string;
  hint: string;
  title: string;
  /** Frase del narrador al usarlo. */
  line: string;
  /** Control de la interfaz que dispara; `null` si el verbo solo se elige. */
  target: ((root: ParentNode) => HTMLElement | null) | null;
}

const byLabel = (label: RegExp) => (root: ParentNode): HTMLElement | null =>
  [...root.querySelectorAll<HTMLElement>('button')].find((b) => label.test(b.getAttribute('aria-label') ?? ''))
  ?? null;

/** Los nueve verbos de la aventura y su equivalente en la interfaz (el mapeo del prototipo, sobre controles reales). */
export const VERBS: readonly Verb[] = [
  { id: 'Dar', hint: 'cola', title: 'Dar: ver los mensajes en cola', line: 'Mirando qué espera su turno.', target: (r) => r.querySelector<HTMLElement>('.tray__chip:not([aria-label])') },
  { id: 'Abrir', hint: 'terminal', title: 'Abrir: terminal del proyecto', line: 'Terminal a mano. Corre con tus permisos.', target: byLabel(/la terminal/i) },
  { id: 'Cerrar', hint: 'detener', title: 'Cerrar: detener al agente', line: 'Cerrando lo que esté en marcha…', target: byLabel(/^Interrumpir/i) },
  { id: 'Coger', hint: 'adjuntar', title: 'Coger: adjuntar un archivo al mensaje', line: 'Elige qué coger: va al mensaje.', target: byLabel(/^Adjuntar/i) },
  { id: 'Mirar', hint: 'ver diff', title: 'Mirar: ver los cambios en el inventario', line: 'Mirando el inventario…', target: null },
  { id: 'Hablar', hint: 'preguntar', title: 'Hablar: escribir al agente', line: '¿Qué quieres preguntarle al agente?', target: (r) => r.querySelector<HTMLElement>('.composer__input') },
  { id: 'Usar', hint: 'ejecutar', title: 'Usar: enviar el mensaje', line: 'Usando la orden escrita.', target: (r) => r.querySelector<HTMLElement>('.composer__bar .btn--primary') },
  { id: 'Empujar', hint: 'ship it', title: 'Empujar: push y Ship it', line: 'Empujando el barco al agua.', target: (r) => r.querySelector<HTMLElement>('[data-role="ship"] > .btn') },
  { id: 'Tirar', hint: 'reintentar', title: 'Tirar de: reintentar desde el último punto', line: 'Tirando del cabo… reanudando desde el último punto.', target: null },
];

/**
 * Etiqueta corta de un control para la línea de frase: su nombre accesible, su título o su texto sin números sueltos.
 *
 * @param el control señalado.
 * @returns texto de hasta `OBJECT_MAX` caracteres; vacío si no tiene nombre.
 */
export function objectLabel(el: Element): string {
  const named = el.getAttribute('aria-label') ?? el.getAttribute('data-obj') ?? el.querySelector('[data-role="t"], h5')?.textContent ?? el.getAttribute('title') ?? el.textContent ?? '';
  return named.replace(/[▾▸▼]|\s+/g, ' ').trim().replace(/\s\d+$/, '').slice(0, OBJECT_MAX);
}

/** Control del panel: `stop` lo desmonta. */
export interface VerbsHandle {
  stop(): void;
}

/**
 * Monta la línea de frase y el panel de nueve verbos dentro del compositor del chat (el prototipo los pone a su lado).
 * Cada verbo es un `<button>` real: marca el verbo elegido (`aria-pressed`), hace que el narrador diga su frase y pulsa el
 * control de la interfaz que le corresponde (Interrumpir, Adjuntar, Enviar, Terminal, Ship it...). Los que no tienen
 * equivalente (Mirar abre el panel lateral en «Cambios»; Tirar) solo se eligen. La línea de frase, decorativa, compone
 * «verbo + objeto» con lo que señala el puntero. Si el compositor se vuelve a pintar, reinyecta el panel.
 *
 * @param say frase al narrador.
 * @returns control para desmontarlo.
 */
export function mountVerbs(say: (text: string) => void): VerbsHandle {
  let verb = DEFAULT_VERB;
  let frame = 0;
  let tabTimer = 0;
  const sentence = document.createElement('div');
  sentence.className = SENTENCE_CLASS;
  sentence.setAttribute('aria-hidden', 'true');
  const panel = document.createElement('div');
  panel.className = VERBS_CLASS;
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Verbos');
  const buttons = new Map<string, HTMLButtonElement>();

  for (const v of VERBS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = VERB_CLASS;
    button.title = v.title;
    button.dataset.verb = v.id;
    const name = document.createElement('b');
    name.textContent = v.id;
    const hint = document.createElement('small');
    hint.textContent = v.hint;
    button.append(name, hint);
    buttons.set(v.id, button);
    panel.append(button);
  }

  let shown = '';
  const compose = (object = ''): void => {
    if (`${verb}|${object}` === shown) return;
    shown = `${verb}|${object}`;
    const word = document.createElement('span');
    word.className = 'fx-vb-sentence__verb';
    word.textContent = verb;
    sentence.replaceChildren(word, object === '' ? '' : ` ${object}`);
  };
  const choose = (id: string): void => {
    verb = id;
    buttons.forEach((b, key) => b.setAttribute('aria-pressed', String(key === id)));
    compose();
  };
  const openSideTab = (): void => {
    const tab = (): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('.side__tab')].find((t) => /cambios/i.test(t.textContent ?? ''));
    if (tab()) return tab()?.click();
    document.querySelector<HTMLElement>('.tabs__side')?.click();
    tabTimer = window.setTimeout(() => tab()?.click(), MOTION.verbs.tabWaitMs);
  };
  const run = (v: Verb): void => {
    choose(v.id);
    say(v.line);
    if (v.id === 'Mirar') return openSideTab();
    const control = v.target?.(document) ?? null;
    if (!control || (control as HTMLButtonElement).disabled) return;
    if (control instanceof HTMLTextAreaElement || control instanceof HTMLInputElement) control.focus();
    else control.click();
  };

  panel.addEventListener('click', (event) => {
    const id = event.target instanceof Element ? event.target.closest<HTMLElement>(`.${VERB_CLASS}`)?.dataset.verb : undefined;
    const v = VERBS.find((x) => x.id === id);
    if (v) run(v);
  });
  const hover = (event: MouseEvent): void => {
    const el = event.target instanceof Element ? event.target.closest(HOVER_SELECTOR) : null;
    compose(el && !el.closest(`.${VERBS_CLASS}, dialog`) ? objectLabel(el) : '');
  };
  const leave = (): void => compose();
  document.addEventListener('mouseover', hover);
  document.documentElement.addEventListener('mouseleave', leave);

  const attach = (): void => {
    frame = 0;
    const form = document.querySelector(COMPOSER_SELECTOR);
    if (!form || panel.parentElement === form) return;
    form.prepend(sentence, panel);
  };
  const schedule = (): void => {
    if (!frame) frame = requestAnimationFrame(attach);
  };
  // El compositor puede pintarse después del montaje y bajo cualquier contenedor: se observa el cuerpo y se ignora lo propio.
  const watcher = new MutationObserver((records) => {
    if (records.some((r) => r.addedNodes.length > 0 && !(r.target instanceof Element && r.target.closest(`.${SENTENCE_CLASS}, .${VERBS_CLASS}, .${BUBBLE_CLASS}`)))) schedule();
  });
  watcher.observe(document.body, { childList: true, subtree: true });
  choose(DEFAULT_VERB);
  attach();

  return {
    stop: () => {
      watcher.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(tabTimer);
      document.removeEventListener('mouseover', hover);
      document.documentElement.removeEventListener('mouseleave', leave);
      sentence.remove();
      panel.remove();
    },
  };
}
