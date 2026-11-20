/* Coreografía del Consejo con anime.js v4: ventanas que caen en su sitio, selector que se desliza, titular que se estampa, terremoto de error y recorte de edición extraordinaria. Solo transform y opacity; tiempos en motion.config.js. */
import { animate, createTimeline, stagger } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';
import { createCity } from './city.js';

const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Entrada escalonada: cada elemento baja unos píxeles hasta su sitio con la opacidad. */
export function dropIn(targets, { each = M.drop.each, ms = M.drop.ms } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], translateY: [M.drop.y, 0], duration: ms * k(), delay: stagger(each * k()), ease: M.drop.ease });
}

/** Desliza la barra azul de selección hasta `y` (px dentro del contenedor) con alto `h`. */
export function slideSel(sel, y, h) {
  sel.style.height = `${h}px`;
  if (calm()) { sel.style.transform = `translateY(${y}px)`; return; }
  animate(sel, { translateY: y, duration: M.slide.ms, ease: springOf(M.slide.spring) });
}

/** Salto breve para el asesor y los chips al cambiar de estado. */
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

/** Rellena una barra segmentada (hijo `i` escalado en X) hasta `ratio` 0..1. */
export function fillBar(el, ratio) {
  const bar = el.firstElementChild;
  if (calm()) { bar.style.transform = `scaleX(${ratio})`; return; }
  animate(bar, { scaleX: [0, ratio], duration: M.fill.ms, ease: M.fill.ease });
}

/** Ventana emergente (permiso, apariencia, paleta): sube desde abajo hasta su sitio. */
export function windowIn(el) {
  if (calm()) return;
  animate(el, { translateY: [M.window.y, 0], opacity: [0, 1], duration: M.window.ms, ease: M.window.ease });
}

/** Titular del diario: cambia el texto y se estampa desde arriba. */
export function setHeadline(el, text) {
  el.textContent = text;
  if (!calm()) animate(el, { translateY: [M.headline.y, 0], opacity: [0, 1], duration: M.headline.ms, ease: M.headline.ease });
}

/** Destello rojo o verde sobre `layer` (opacidad que cae). */
function flash(layer, peak) {
  if (!calm()) animate(layer, { opacity: [peak, 0], duration: M.quake.flash, ease: 'outQuad' });
}

/**
 * Desastre: la ventana tiembla como en un terremoto y la pantalla destella en rojo.
 * @param {HTMLElement} win Elemento que tiembla.
 * @param {HTMLElement} layer Capa de destello.
 */
export function quake(win, layer) {
  if (calm()) return;
  animate(win, { translateX: M.quake.shake, ease: 'linear' });
  flash(layer, 0.45);
}

/** Reconstrucción: destello suave verde (ocupa la capa de destello con otro color) al reintentar. */
export function mend(layer) {
  layer.style.background = '#7dff6a'; flash(layer, 0.3);
  setTimeout(() => { layer.style.background = ''; }, M.quake.flash + 40);
}

/** Globo del asesor: entra de lado y se retira solo. */
export function say(bubble, text, hold = M.bubble.hold) {
  const B = M.bubble;
  bubble.hidden = false; bubble.style.opacity = 1; bubble.textContent = text;
  if (!calm()) animate(bubble, { translateX: [B.x, 0], duration: B.in, ease: springOf(B.spring) });
  clearTimeout(say.t);
  say.t = setTimeout(() => { animate(bubble, { opacity: 0, duration: B.out, onComplete: () => { bubble.hidden = true; } }); }, hold);
}

/** Dígito grande de la cuenta atrás: cae con escala y se fija. */
export function slam(el, text) {
  el.textContent = text;
  if (!calm()) animate(el, { scale: [M.slam.from, 1], opacity: [0, 1], duration: M.slam.ms, ease: springOf(M.slam.spring) });
}

/**
 * Barra de carga del arranque: se llena a saltos y avisa de cada fase.
 * @param {HTMLElement} bar Barra `.bar`.
 * @param {HTMLElement} label Texto de fase.
 * @param {() => void} done Se llama al terminar.
 * @returns {() => void} Cancela la animación.
 */
export function bootBar(bar, label, done) {
  const phases = ['Cargando terreno…', 'Trazando calles…', 'Contratando al alcalde…', 'Abriendo el diario…'];
  if (calm()) { label.textContent = phases.at(-1); fillBar(bar, 1); done(); return () => {}; }
  const o = { v: 0 };
  const a = animate(o, { v: 1, duration: M.boot.blocks, ease: 'linear', onUpdate: () => {
    const r = Math.floor(o.v * 14) / 14; bar.firstElementChild.style.transform = `scaleX(${r})`;
    label.textContent = phases[Math.min(phases.length - 1, Math.floor(o.v * phases.length))];
  }, onComplete: done });
  return () => a.pause();
}

/**
 * Prepara el Ship it dentro de `root` (.launch): ciudad nocturna, cinta, fuegos y globo en three.js más el recorte de edición extraordinaria.
 * @returns {{start: () => void, stop: () => void, time: () => number}} Control; `stop` libera el contexto WebGL.
 */
export function createLaunch(root) {
  const $ = (s) => root.querySelector(s);
  const clip = $('.l-extra'), cv = $('.l-city');
  let city = null, tl = null, t0 = 0;
  return {
    time: () => (t0 ? (performance.now() - t0) / 1000 : 0),
    start() {
      city?.dispose(); city = createCity(cv, { w: 380, h: 210, inaug: true }); city.start();
      t0 = performance.now(); tl?.pause(); clip.style.opacity = 0; clip.style.transform = 'rotate(-3deg)';
      if (calm()) { clip.style.opacity = 1; t0 = performance.now() - M.ship.end * 1000; return; }
      tl = createTimeline({ defaults: { ease: 'outBack' } })
        .add(clip, { scale: [2, 1], rotate: [-12, -3], opacity: [0, 1], duration: M.ship.clip * k(), ease: springOf({ stiffness: 240, damping: 14 }) }, M.ship.count[3] * 1000 + 200);
    },
    stop() { tl?.pause(); city?.dispose(); city = null; t0 = 0; },
  };
}
