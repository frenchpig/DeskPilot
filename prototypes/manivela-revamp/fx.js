/* Coreografía de la piel Manivela con anime.js v4: movimiento a saltos (steps), solo transform y opacity; el tramado del barrido va en shader. Tiempos en motion.config.js. */
import { animate, createTimeline } from 'anime';
import { calm, k, motion as M, stepsOf } from './motion.config.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/**
 * Anima `el` y, al terminar, devuelve sus estilos en línea a su valor original: así un transform residual no crea contextos de apilado que escondan menús.
 * @param {Element|Element[]} el Destino(s).
 * @param {object} params Parámetros de anime.js.
 * @returns {object} Animación.
 */
function fleeting(el, params) {
  const a = animate(el, { ...params, onComplete: () => { params.onComplete?.(); a.revert(); } });
  return a;
}

/** Escribe `text` carácter a carácter con paso fijo, como una pantalla de baja frecuencia. */
export function type(el, text, ms = M.type.ms) {
  if (calm()) { el.textContent = text; return; }
  const o = { p: 0 };
  animate(o, { p: 1, duration: ms * k(), ease: stepsOf(Math.max(4, Math.min(text.length, 40))), onUpdate: () => { el.textContent = text.slice(0, Math.ceil(o.p * text.length)); }, onComplete: () => { el.textContent = text; } });
}

/**
 * Reparte elementos: cada uno aparece a saltos, como fichas que caen en su casilla.
 * @param {string|Element[]} targets Selector o lista.
 * @param {{each?:number, ms?:number, rise?:number}} [o] `rise` en px: 0 deja el elemento quieto y solo parpadea su opacidad (repintados que no deben mover botones).
 */
export function deal(targets, { each = M.deal.each, ms = M.deal.ms, rise = 0 } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  els.forEach((el, i) => fleeting(el, { ...(rise ? { translateY: [rise, 0] } : {}), opacity: [0, 1], duration: ms * k(), delay: i * each * k(), ease: stepsOf(M.deal.steps) }));
}

/** Sello: la entrada nueva parpadea a saltos como una pantalla de baja frecuencia (solo opacidad: no mueve los botones del mensaje). */
export function stamp(el) {
  if (calm()) return;
  fleeting(el, { opacity: [0, 1], duration: M.stamp.ms * k(), ease: stepsOf(M.stamp.steps) });
}

/** Brinco breve de la mascota al cambiar de estado. */
export function pop(el) {
  if (calm()) return;
  fleeting(el, { translateY: [{ to: M.pop.lift, duration: M.pop.ms * 0.4 }, { to: 0, duration: M.pop.ms * 0.6 }], ease: stepsOf(M.pop.steps) });
}

/** Cuenta de 0 a `to`, entero a entero, con sufijo. */
export function countUp(el, to, suffix = ' %') {
  if (calm()) { el.textContent = to + suffix; return; }
  const o = { v: 0 };
  animate(o, { v: to, duration: M.count.ms, ease: stepsOf(to), onUpdate: () => { el.textContent = Math.round(o.v) + suffix; } });
}

/** Coloca un medidor tramado: la pista oculta la parte no llena desplazando el relleno (no se estira el patrón). */
export function setMeter(i, ratio) { i.style.transform = `translateX(${-(1 - ratio) * 100}%)`; }

/** Llena un medidor de 0 a `ratio` a saltos. */
export function fillMeter(i, ratio) {
  if (calm()) { setMeter(i, ratio); return; }
  animate(i, { translateX: ['-100%', `${-(1 - ratio) * 100}%`], duration: M.fill.ms, ease: stepsOf(16) });
}

/**
 * Barrido tramado sobre una región: la tinta cubre y se retira. `mid` se llama con la región cubierta.
 * @param {{fit:Function,set:Function}} wipe Barrido de dither.js.
 * @param {HTMLCanvasElement} cv Lienzo del barrido.
 * @param {DOMRect} rect Región a cubrir.
 * @param {()=>void} [mid] Cambio que ocurre bajo la tinta.
 */
export function sweep(wipe, cv, rect, mid) {
  if (calm()) { mid?.(); return; }
  Object.assign(cv.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, display: 'block' });
  wipe.fit(rect);
  const o = { p: 0 }; let midDone = false;
  animate(o, {
    p: [{ to: 1, duration: M.page.wipe * 0.5 * k(), ease: stepsOf(8) }, { to: 0, duration: M.page.wipe * 0.5 * k(), ease: stepsOf(8) }],
    onUpdate: () => { wipe.set(o.p); if (!midDone && o.p >= 0.99) { midDone = true; mid?.(); } },
    onComplete: () => { cv.style.display = 'none'; },
  });
}

/**
 * Barrido de revelado: la región nace cubierta de tinta y la tinta se retira a saltos (el contenido ya cambió debajo).
 * @param {{fit:Function,set:Function}} wipe Barrido de dither.js.
 * @param {HTMLCanvasElement} cv Lienzo del barrido.
 * @param {DOMRect} rect Región a revelar.
 */
export function sweepIn(wipe, cv, rect) {
  if (calm()) return;
  Object.assign(cv.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, display: 'block' });
  wipe.fit(rect); wipe.set(1);
  const o = { p: 1 };
  animate(o, { p: 0, duration: M.page.wipe * 0.7 * k(), ease: stepsOf(8), onUpdate: () => wipe.set(o.p), onComplete: () => { cv.style.display = 'none'; } });
}

/** Arranque: cada región del contrato se reparte a su ritmo. */
export function powerOn() {
  if (calm()) return;
  const P = M.powerOn, tl = createTimeline();
  const region = (sel, [at, each, ms]) => tl.call(() => deal(sel, { each, ms }), at);
  region('[data-region="rail"] > button', P.rail); region('[data-slot="tree-body"] > *', P.tree);
  region('[data-role="head"], [data-role="recent"] > *, [data-role="col"] > *, [data-role="composer"]', P.center); region('[data-role="side-body"] [data-role="card"]', P.side); region('[data-region="status"] > *', P.status);
}

/** Cambio de vista: el contenido nuevo entra desplazándose a saltos. */
export function viewSwap() {
  if (calm()) return;
  const v = $('[data-region="center"] > [data-view]:not([hidden])');
  if (v) fleeting(v, { opacity: [0, 1], duration: M.page.ms * k(), ease: stepsOf(M.page.steps) });
}

/** Ventana de diálogo: cae unos píxeles a saltos al abrirse. */
export function dialogIn(dlg) {
  if (calm()) return;
  fleeting(dlg, { opacity: [0, 1], duration: M.permit.ms * 0.6 * k(), ease: stepsOf(M.permit.steps) });
}

/** Permiso: la tarjeta cae a saltos y su borde parpadea como pantalla de llamada. */
export function permitIn(card) {
  if (calm()) return;
  const P = M.permit;
  fleeting(card, { opacity: [0, 1, 0, 1], duration: P.ms * k(), ease: stepsOf(P.steps) });
}

/** Golpe de error: pantalla que se invierte a parpadeos (cambia las tintas) y sacudida de la ventana. */
export function errorBurst(win) {
  const E = M.error, body = document.body;
  if (calm()) { body.dataset.mood = 'error'; return; }
  body.dataset.mood = 'calm';
  for (const [i, t] of E.flicker.entries()) setTimeout(() => { body.dataset.mood = i % 2 === 0 ? 'error' : 'calm'; if (i === E.flicker.length - 1) body.dataset.mood = 'error'; }, t);
  fleeting(win, { translateX: E.shake.x, translateY: E.shake.y, ease: 'linear' });
}

/** Globo de la mascota: texto bitmap que se escribe y se retira solo. */
export function say(bubble, text, hold = M.bubble.hold) {
  const B = M.bubble;
  bubble.hidden = false; bubble.style.opacity = 1;
  type(bubble, text, M.type.say);
  if (!calm()) animate(bubble, { translateX: [B.x, 0], duration: B.in, ease: stepsOf(B.steps) });
  clearTimeout(say.t);
  say.t = setTimeout(() => { animate(bubble, { opacity: 0, duration: B.out, ease: stepsOf(3), onComplete: () => { bubble.hidden = true; } }); }, hold);
}

/** Cuenta atrás de Ship it: el dígito cae grande y se asienta a saltos. */
export function slam(el, text) {
  el.textContent = text;
  if (!calm()) fleeting(el, { scale: [M.slam.from, 1], opacity: [0, 1], duration: M.slam.ms, ease: stepsOf(M.slam.steps) });
}
