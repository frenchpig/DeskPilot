/* Coreografía de la piel Bitácora con anime.js v4: solo transform y opacity; tiempos y curvas en motion.config.js. */
import { animate, createTimeline } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Escribe `text` como tinta que se asienta: aparece letra a letra. */
export function scramble(el, text, ms = M.scramble.ms) {
  if (calm()) { el.textContent = text; return; }
  const o = { p: 0 };
  animate(o, { p: 1, duration: ms, ease: 'linear', onUpdate: () => { el.textContent = text.slice(0, Math.ceil(o.p * text.length)); }, onComplete: () => { el.textContent = text; } });
}

/** Reparte tarjetas: cada elemento sube con un giro leve, como papeles sobre la mesa. */
export function deal(targets, { each = M.deal.each, ms = M.deal.ms } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  els.forEach((el, i) => animate(el, {
    translateY: [M.deal.rise, 0], rotate: [(i % 2 ? 1 : -1) * M.deal.tilt, 0], opacity: [0, 1],
    duration: ms * k(), delay: i * each * k(), ease: M.deal.ease,
  }));
}

/** Descubrimiento: el aviso o la entrada nueva se sella con un golpe de escala. */
export function discover(el) {
  if (calm() || !el) return;
  const D = M.discover;
  animate(el, { scale: [D.scale, 1], opacity: [0, 1], duration: D.ms, ease: springOf(D.spring) });
}

/** Diálogo que se abre: la hoja cae sobre la mesa con un giro leve y un muelle. */
export function pageIn(el) {
  if (calm() || !el) return;
  animate(el, { translateY: [M.deal.rise * 2, 0], rotate: [-0.8, 0], opacity: [0, 1], duration: M.deal.ms * k(), ease: M.deal.ease });
}

/** Salto breve para la mascota y los chips al cambiar de estado. */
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

/** Llena un indicador (`<i>` con scaleX) de 0 a `ratio` con la curva de llenado. */
export function fillGauge(el, ratio) {
  if (calm()) { el.style.transform = `scaleX(${ratio})`; return; }
  animate(el, { scaleX: [0, ratio], duration: M.fill.ms, ease: M.fill.ease });
}

/** Arranque: el cielo se enciende y cada región se despliega a su ritmo. */
export function powerOn(app) {
  if (calm()) return;
  const P = M.powerOn, tl = createTimeline({ defaults: { ease: 'outQuart' } });
  const region = (sel, [at, each, ms]) => tl.call(() => deal(sel, { each, ms }), at);
  region('[data-region="rail"] button', P.rail); region('[data-slot="tree-body"] [data-role="row"], [data-slot="tree-body"] [data-role="proj"], [data-slot="tree-body"] [data-role="sec"]', P.tree);
  region('[data-view="chat"] [data-role="head"], [data-view="chat"] [data-role="recent"], [data-role="col"] > *', P.center); region('[data-role="side-body"] [data-role="card"]', P.side); region('[data-region="status"] > *', P.status);
  animate('.stage', { opacity: [0.2, 1], duration: P.sky, ease: 'outQuad' });
}

/** Cambio de vista: la hoja se pasa; el contenido nuevo entra desplazándose. */
export function viewSwap(view) {
  if (calm()) return;
  const P = M.page, c = $(`[data-view="${view}"]`);
  if (c) animate(c, { translateX: [P.shift, 0], opacity: [0, 1], duration: P.ms, ease: P.ease });
  const s = $('.sweep'); if (s) animate(s, { translateX: ['-110%', '110%'], opacity: [{ to: 0.5, duration: 120 }, { to: 0, duration: P.sweep - 120 }], duration: P.sweep, ease: 'inOutQuad' });
  deal(view === 'chat' ? '[data-role="col"] > *' : $$(`[data-view="${view}"] [data-role="card"], [data-view="${view}"] [data-role="setting"], [data-view="${view}"] [data-role="row"]`).slice(0, 24), { each: 40, ms: 380 });
}

/** Señal de radio: la tarjeta de permiso cae con muelle y emite ondas concéntricas. */
export function permitIn(card) {
  if (calm()) return;
  const S = M.signal;
  animate(card, { translateY: [S.drop, 0], opacity: [0, 1], duration: S.ms, ease: springOf(S.spring) });
  for (const [i, r] of $$('.ripple', card).entries()) animate(r, { scale: [0.2, 1.6], opacity: [{ to: 0.55, duration: 80 }, { to: 0, duration: S.ripple }], duration: S.ripple, delay: i * 420, ease: 'outQuad' });
}

/** Golpe de error: destello cálido, sacudida de la ventana y pulso del cielo. */
export function errorBurst(win, sky) {
  if (calm()) return;
  const E = M.error;
  sky?.pulse(E.nova);
  animate(win, { translateX: E.shake.x, translateY: E.shake.y, ease: 'linear' });
  const f = $('#flash'); if (f) animate(f, { opacity: E.flash, ease: 'linear' });
}

/** Alerta persistente del cielo: tiñe el cielo de rojo mientras dura el error. */
export function alertTo(sky, v) {
  if (!sky) return;
  const o = { a: sky.alert ?? 0 };
  animate(o, { a: v, duration: calm() ? 1 : M.alert.ms, ease: 'linear', onUpdate: () => { sky.alert = o.a; sky.setAlert(o.a); } });
}

/** Globo de la mascota: texto manuscrito que se asienta y se retira solo. */
export function say(bubble, text, hold = M.bubble.hold) {
  const B = M.bubble;
  bubble.hidden = false; bubble.style.opacity = 1;
  scramble(bubble, text, M.scramble.say);
  if (!calm()) animate(bubble, { translateX: [B.x, 0], scale: [0.85, 1], duration: B.in, ease: springOf(B.spring) });
  clearTimeout(say.t);
  say.t = setTimeout(() => { animate(bubble, { opacity: 0, duration: B.out, onComplete: () => { bubble.hidden = true; } }); }, hold);
}

/** Cuenta atrás de Ship it: el dígito cae grande y se asienta. */
export function slam(el, text) {
  el.textContent = text;
  if (!calm()) animate(el, { scale: [M.slam.from, 1], opacity: [0, 1], duration: M.slam.ms, ease: M.slam.ease });
}
