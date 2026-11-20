/* Coreografía de Neo Wiwo con anime.js v4: resortes suaves y la curva expresiva de la marca. Solo transform y opacity; tiempos en motion.config.js. */
import { animate, createTimeline, stagger } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Escribe `text` letra a letra (sin glifos basura): cadencia de pensamiento. */
export function write(el, text, ms = 380) {
  if (calm()) { el.textContent = text; return; }
  const o = { p: 0 };
  animate(o, { p: 1, duration: ms, ease: 'linear', onUpdate: () => { el.textContent = text.slice(0, Math.ceil(o.p * text.length)); }, onComplete: () => { el.textContent = text; } });
}

/** Entrada escalonada: sube un poco y se hace opaca con la curva expresiva. */
export function staggerIn(targets, { each = M.stagger.each, ms = M.stagger.ms, y = M.stagger.rise, x = 0 } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], translateY: [y, 0], translateX: [x, 0], duration: ms * k(), delay: stagger(each * k()), ease: M.stagger.ease });
}

/** Rebote suave para la mascota y los chips al cambiar de estado. */
export function pop(el) {
  if (calm()) return;
  const p = M.pop;
  animate(el, { translateY: [{ to: p.lift, duration: 140 }, { to: 0, duration: p.ms, ease: springOf(p.spring) }], scale: [{ to: p.scale, duration: 140 }, { to: 1, duration: p.ms, ease: springOf(p.spring) }] });
}

/** Cuenta animada de 0 a `to` con sufijo; ideal para porcentajes del inspector. */
export function countUp(el, to, suffix = ' %') {
  if (calm()) { el.textContent = to + suffix; return; }
  const o = { v: 0 };
  animate(o, { v: to, duration: M.count.ms, ease: M.count.ease, onUpdate: () => { el.textContent = Math.round(o.v) + suffix; } });
}

/** Llena una barra: la fracción animada se aplica con `render(el, valor)` (transform scaleX). */
export function fillBar(el, fill, render) {
  if (calm()) { render(el, fill); return; }
  const o = { v: 0 };
  animate(o, { v: fill, duration: M.fill.ms, ease: M.fill.ease, onUpdate: () => render(el, o.v) });
}

/** Arranque: el lienzo se asienta y cada región entra a su ritmo. */
export function intro(app) {
  if (calm()) return;
  const I = M.intro;
  createTimeline({ defaults: { ease: M.stagger.ease } })
    .add(app, { opacity: [0, 1], translateY: [I.shell.y, 0], duration: I.shell.ms }, 0)
    .add('[data-region="rail"] button', { opacity: [0, 1], translateY: [I.rail.y, 0], duration: I.rail.ms, delay: stagger(I.rail.each) }, I.rail.at)
    .add('[data-slot="tree-body"] [data-role="row"], [data-slot="tree-body"] [data-role="proj"], [data-slot="tree-body"] [data-role="sec"]', { opacity: [0, 1], translateX: [I.tree.x, 0], duration: I.tree.ms, delay: stagger(I.tree.each) }, I.tree.at)
    .add('[data-region="center"] [data-role="head"], [data-region="center"] [data-role="recent"], [data-role="col"] > *', { opacity: [0, 1], translateY: [I.center.y, 0], duration: I.center.ms, delay: stagger(I.center.each) }, I.center.at)
    .add('[data-region="side"] [data-role="card"]', { opacity: [0, 1], translateX: [I.side.x, 0], duration: I.side.ms, delay: stagger(I.side.each) }, I.side.at)
    .add('[data-region="status"]', { opacity: [0, 1], duration: I.status.ms }, I.status.at);
}

/** Cambio de vista: el centro respira y el contenido nuevo entra por capas. */
export function viewSwap() {
  if (calm()) return;
  const V = M.view;
  animate('[data-region="center"]', { scale: [V.scale, 1], opacity: [V.dim, 1], duration: V.ms, ease: M.stagger.ease });
  staggerIn('[data-role="col"] > *', { each: V.each, ms: V.ms, y: V.rise });
}

/** Entrada de popover o diálogo: escala y opacidad con la curva expresiva. */
export function popIn(el) {
  if (!el || calm()) return;
  animate(el, { opacity: [0, 1], scale: [0.96, 1], translateY: [8, 0], duration: M.sheet.ms * k(), ease: M.stagger.ease });
}

/** Aparición de la tarjeta de permiso: baja con resorte suave. */
export function permitIn(card) {
  if (calm()) return;
  const P = M.permit;
  animate(card, { translateY: [P.y, 0], scale: [P.scale, 1], opacity: [0, 1], duration: P.ms, ease: springOf(P.spring) });
}

/** Golpe de error: sacudida corta de la ventana y un velo rojo (opacity) que se disipa. */
export function errorBurst(win) {
  if (calm()) return;
  const E = M.error;
  animate(win, { translateX: E.shakeX, translateY: E.shakeY, ease: 'outQuad' });
  const veil = $('#veil');
  if (veil) animate(veil, { opacity: E.flash });
}

/** Globo de la mascota: se escribe y se retira solo. */
export function say(bubble, text, hold = M.bubble.hold) {
  const B = M.bubble;
  bubble.hidden = false; bubble.style.opacity = 1;
  write(bubble, text, M.scramble.say);
  if (!calm()) animate(bubble, { translateX: [B.x, 0], scale: [B.scale, 1], duration: B.in, ease: springOf(B.spring) });
  clearTimeout(say.t);
  say.t = setTimeout(() => { animate(bubble, { opacity: 0, duration: B.out, onComplete: () => { bubble.hidden = true; } }); }, hold);
}

/** Cuenta atrás grande de Ship it: el dígito cae y se asienta con resorte. */
export function slam(el, text) {
  el.textContent = text;
  const S = M.slam;
  if (!calm()) animate(el, { translateY: [S.from, 0], scale: [S.scale, 1], opacity: [0, 1], duration: S.ms, ease: springOf(S.spring) });
}
