/* Coreografía de Verbos con anime.js v4: cortina de columnas pixeladas, frase del narrador que se escribe letra a letra, diálogo de permiso que baja, caída por la borda y cuenta atrás de Ship it. Solo transform y opacity (los canvas de píxeles viven en scenes.js); tiempos en motion.config.js. */
import { animate, createTimeline, stagger } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Entrada escalonada: cada elemento llega desde la izquierda con la opacidad. */
export function cutIn(targets, { each = M.cut.each, ms = M.cut.ms } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], translateX: [M.cut.x, 0], duration: ms * k(), delay: stagger(each * k()), ease: M.cut.ease });
}

/** Desliza el bloque de selección hasta `y` (px dentro del contenedor) con alto `h`. */
export function slideSel(sel, y, h) {
  sel.style.height = `${h}px`;
  if (calm()) { sel.style.transform = `translateY(${y}px)`; return; }
  animate(sel, { translateY: y, duration: M.slide.ms, ease: springOf(M.slide.spring) });
}

/** Salto breve para la mascota al cambiar de estado. */
export function pop(el) {
  if (calm()) return;
  const p = M.pop;
  animate(el, { translateY: [{ to: p.lift, duration: p.up }, { to: 0, duration: p.down, ease: springOf(p.spring) }] });
}

/** Cuenta animada de 0 a `to` con sufijo. */
export function countUp(el, to, suffix = ' %') {
  if (calm()) { el.textContent = to + suffix; return; }
  const o = { v: 0 };
  animate(o, { v: to, duration: M.count.ms, ease: M.count.ease, onUpdate: () => { el.textContent = Math.round(o.v) + suffix; } });
}

/** Rellena una barra (hijo `i` escalado en X) hasta `ratio` 0..1. */
export function fillBar(el, ratio) {
  const bar = el.firstElementChild;
  if (calm()) { bar.style.transform = `scaleX(${ratio})`; return; }
  animate(bar, { scaleX: [0, ratio], duration: M.fill.ms, ease: M.fill.ease });
}

/**
 * Cortina de columnas: las barras suben, `mid` ocurre con la pantalla tapada y se retiran.
 * @param {HTMLElement} host Contiene `.wipe` con columnas `i`.
 * @param {() => void} [mid] Cambio que debe ocurrir tapado.
 * @param {{label?: string}} [o] Texto central opcional (p. ej. «Cargando partida…»).
 */
export function wipe(host, mid, { label = '' } = {}) {
  const w = $$('.wipe i', host), box = host.querySelector('.wipe');
  if (calm() || !w.length) { mid?.(); return; }
  const W = M.wipe, span = (W.in + w.length * W.each) * k();
  box.dataset.label = label; box.classList.add('on');
  createTimeline({ defaults: { ease: W.ease } })
    .add(w, { scaleY: [0, 1], duration: W.in * k(), delay: stagger(W.each * k(), { from: 'center' }) })
    .call(() => mid?.(), span)
    .add(w, { scaleY: [1, 0], duration: W.out * k(), delay: stagger(W.each * k(), { from: 'edges' }) }, span + W.hold * (label ? 7 : 1))
    .call(() => box.classList.remove('on'));
}

/**
 * Frase del narrador: aparece y se escribe letra a letra con su color; llama a `onTalk` al empezar y al acabar.
 * @param {HTMLElement} el Globo (`#bubble`).
 * @param {string} text Frase.
 * @param {{color?: string, onTalk?: (on: boolean) => void}} [o]
 * @returns {() => void} Cancela la frase en curso.
 */
let speechTimers = [];
export function say(el, text, { color = '#ffea6e', onTalk } = {}) {
  speechTimers.forEach(clearTimeout); speechTimers.forEach(clearInterval); speechTimers = [];
  const S = M.speech;
  el.hidden = false; el.style.setProperty('--voice', color); el.textContent = '';
  if (!calm()) animate(el, { opacity: [0, 1], translateY: [8, 0], duration: S.in * k(), ease: 'outCubic' }); else el.style.opacity = 1;
  let i = 0; onTalk?.(true);
  const tick = () => {
    i = calm() ? text.length : i + 1; el.textContent = text.slice(0, i);
    if (i < text.length) { speechTimers.push(setTimeout(tick, /[.,;:¿?¡!]/.test(text[i - 1]) ? 1000 / S.cps * 4 : 1000 / S.cps)); return; }
    onTalk?.(false);
    speechTimers.push(setTimeout(() => {
      if (calm()) { el.hidden = true; return; }
      animate(el, { opacity: [1, 0], duration: S.out * k(), ease: 'linear', onComplete: () => { el.hidden = true; } });
    }, S.hold));
  };
  tick();
  return () => { speechTimers.forEach(clearTimeout); onTalk?.(false); el.hidden = true; };
}

/** Diálogo de permiso: baja desde arriba y se asienta; las opciones (líneas de diálogo) llegan una a una. */
export function permitIn(el) {
  if (calm() || !el) return;
  animate(el, { translateY: [M.permit.y, 0], opacity: [0, 1], duration: M.permit.ms, ease: springOf(M.permit.spring) });
  animate($$('[data-role="actions"] > button', el), { opacity: [0, 1], translateX: [-10, 0], duration: 260, delay: stagger(90, { start: 260 }), ease: 'outCubic' });
}

/** Menús y diálogos: caen unos píxeles desde `y` (por omisión el de la piel) y se asientan. */
export function dropIn(el, y = M.drop.y) {
  if (calm() || !el) return;
  animate(el, { translateY: [y, 0], opacity: [0, 1], duration: M.drop.ms * k(), ease: M.drop.ease });
}

/** «¡Has caído por la borda!»: la ventana cae un poco; el cartel de error se ladea y se asienta. */
export function overboard(win, card) {
  if (calm() || !card) return;
  animate(win, { translateY: M.overboard.drop });
  animate(card, { opacity: [0, 1], translateY: [-28, 0], rotate: [-3, 0], duration: 620, delay: 220, ease: 'outCubic' });
}

/** Número de la cuenta atrás: llega grande y se asienta. */
export function slam(el, text) {
  el.textContent = text;
  if (calm()) return;
  animate(el, { scale: [M.slam.scale, 1], opacity: [0, 1], duration: M.slam.ms * k(), ease: M.slam.ease });
}

/** Título del arranque: las letras caen una a una. */
export function titleIn(letters) {
  if (calm()) return;
  animate(letters, { translateY: [M.title.y, 0], opacity: [0, 1], duration: M.title.ms, delay: stagger(M.title.each), ease: M.title.ease });
}
