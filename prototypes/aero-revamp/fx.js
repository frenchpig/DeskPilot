/* Coreografía de la piel Aero con anime.js v4: el vidrio se despliega, los elementos flotan hacia su sitio con rebote suave. Solo transform y opacity; tiempos en motion.config.js. */
import { animate, createTimeline, stagger } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Entrada escalonada: cada elemento sube flotando y se hace opaco. */
export function staggerIn(targets, { each = M.stagger.each, ms = M.stagger.ms, y = M.stagger.y } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], translateY: [y, 0], duration: ms * k(), delay: stagger(each * k()), ease: M.stagger.ease });
}

/** Rebote de gel para la mascota y los chips al cambiar de estado. */
export function pop(el) {
  if (calm()) return;
  animate(el, { scale: [M.pop.scale, 1], duration: M.pop.ms, ease: springOf(M.pop.spring) });
}

/** Cuenta animada de 0 a `to` con sufijo. */
export function countUp(el, to, suffix = ' %') {
  if (calm()) { el.textContent = to + suffix; return; }
  const o = { v: 0 };
  animate(o, { v: to, duration: M.count.ms, ease: M.count.ease, onUpdate: () => { el.textContent = Math.round(o.v) + suffix; } });
}

/** Llena un tubo de gel de 0 a `ratio` escalando su relleno (transform). */
export function fillGel(bar, ratio) {
  const fill = bar.firstElementChild;
  if (calm()) { fill.style.transform = `scaleX(${ratio})`; return; }
  animate(fill, { scaleX: [0, ratio], duration: M.fill.ms, ease: M.fill.ease });
}

/** Aparición de un panel de vidrio: se despliega desde su borde superior. */
export function unfold(el, origin = 'top') {
  if (calm()) return;
  el.style.transformOrigin = `50% ${origin === 'top' ? '0%' : '100%'}`;
  animate(el, { scaleY: [0.86, 1], opacity: [0, 1], translateY: [origin === 'top' ? -10 : 10, 0], duration: 520, ease: springOf({ stiffness: 220, damping: 16 }) });
}

/** Diálogo nativo: se despliega como una gota que cae sobre el agua (transform y opacity). */
export function popIn(dlg) {
  if (calm()) return;
  animate(dlg, { scale: [0.9, 1], translateY: [-16, 0], opacity: [0, 1], duration: 620, ease: springOf({ stiffness: 230, damping: 15 }) });
}

/** Arranque: la ventana de cristal sube y cada región flota a su lugar. */
export function powerOn(app) {
  if (calm()) return;
  const P = M.powerOn;
  createTimeline({ defaults: { ease: 'outExpo' } })
    .add(app, { opacity: [0, 1], translateY: [P.app.y, 0], scale: [P.app.scale, 1], duration: P.app.ms, ease: P.app.ease })
    .add('[data-region="rail"] button', { opacity: [0, 1], translateX: [P.rail.x, 0], duration: P.rail.ms, delay: stagger(P.rail.each) }, P.rail.at)
    .add('[data-slot="tree-body"] [data-role="row"], [data-slot="tree-body"] [data-role="proj"], [data-slot="tree-body"] [data-role="sec"]', { opacity: [0, 1], translateX: [P.tree.x, 0], duration: P.tree.ms, delay: stagger(P.tree.each) }, P.tree.at)
    .add('[data-view="chat"] [data-role="head"], [data-view="chat"] [data-role="recent"], [data-view="chat"] [data-role="col"] > *', { opacity: [0, 1], translateY: [P.center.y, 0], duration: P.center.ms, delay: stagger(P.center.each) }, P.center.at)
    .add('[data-region="side"] [data-role="card"]', { opacity: [0, 1], translateX: [P.side.x, 0], duration: P.side.ms, delay: stagger(P.side.each) }, P.side.at)
    .add('[data-region="status"]', { opacity: [0, 1], duration: P.status.ms }, P.status.at);
}

/** Cambio de vista: el centro se aclara un instante y el contenido nuevo flota hacia arriba. */
export function viewSwap() {
  if (calm()) return;
  animate('[data-region="center"]', { opacity: [M.view.dim, 1], translateX: [48, 0], duration: M.view.ms * 1.4, ease: 'outExpo' });
  staggerIn('[data-view="chat"] [data-role="col"] > *', { each: M.view.each, ms: M.view.ms, y: M.view.y });
}

/** Aparición de la tarjeta de permiso: cae con muelle como una gota sobre el agua. */
export function permitIn(card) {
  if (calm()) return;
  const P = M.permit;
  animate(card, { translateY: [P.y, 0], scale: [P.scale, 1], opacity: [0, 1], duration: P.ms, ease: springOf(P.spring) });
}

/** Golpe de error: sacudida del cristal y un destello rojo (capa propia, solo opacidad). */
export function errorBurst(app, win) {
  if (calm()) return;
  const E = M.error;
  animate(win, { translateX: E.shakeX, ease: 'outQuad' });
  const f = $('#flash'); if (f) animate(f, { opacity: [{ to: 0.5, duration: 90 }, { to: 0, duration: 520 }], ease: 'outQuad' });
  app.dataset.hit = 'on'; setTimeout(() => { delete app.dataset.hit; }, E.hit);
}

/** Globo de la mascota: pompa de diálogo que aparece con muelle y se retira sola. */
export function say(bubble, text, hold = M.bubble.hold) {
  const B = M.bubble;
  bubble.hidden = false; bubble.style.opacity = 1; bubble.textContent = text;
  if (!calm()) animate(bubble, { translateX: [B.x, 0], scale: [B.scale, 1], duration: B.in, ease: springOf(B.spring) });
  clearTimeout(say.t);
  say.t = setTimeout(() => { animate(bubble, { opacity: 0, duration: B.out, onComplete: () => { bubble.hidden = true; } }); }, hold);
}

/** Cuenta atrás grande de Ship it con golpe de escala. */
export function slam(el, text) {
  el.textContent = text;
  if (!calm()) animate(el, { scale: [M.slam.scale, 1], opacity: [0, 1], duration: M.slam.ms, ease: M.slam.ease });
}
