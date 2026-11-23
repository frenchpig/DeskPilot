/* Coreografía de la piel Goo con anime.js v4: gelatina (squash & stretch con resortes), solo transform y opacity. El mercurio vive en los shaders de mercury.js. Tiempos en motion.config.js. */
import { animate, createTimeline } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Escribe `text` letra a letra como tinta que gotea. */
export function type(el, text, ms = M.type.ms) {
  if (calm()) { el.textContent = text; return; }
  const o = { p: 0 };
  animate(o, { p: 1, duration: ms * k(), ease: 'linear', onUpdate: () => { el.textContent = text.slice(0, Math.ceil(o.p * text.length)); }, onComplete: () => { el.textContent = text; } });
}

/** Entrada gelatinosa y escalonada: cada elemento sube aplastado y se estira al asentarse. */
export function jelly(targets, { each = M.jelly.each, y = M.jelly.y } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  els.forEach((el, i) => animate(el, { translateY: [y, 0], scaleY: [0.78, 1], scaleX: [1.05, 1], opacity: [0, 1], delay: i * each * k(), ease: springOf(M.jelly.spring) }));
}

/** Sello: una entrada del registro cae como una gota y se asienta. */
export function stamp(el) {
  if (calm()) return;
  animate(el, { scale: [M.stamp.s, 1], opacity: [0, 1], ease: springOf(M.stamp.spring) });
}

/** Brinco de la mascota al cambiar de estado: se estira, salta y se aplasta al caer. */
export function pop(el) {
  if (calm()) return;
  animate(el, { translateY: [M.pop.lift, 0], scaleY: [1.18, 1], scaleX: [0.86, 1], ease: springOf(M.pop.spring) });
}

/** Mueve la perla de selección a `y` estirándose en el viaje (a una fila del árbol). */
export function moveBead(bead, y) {
  const from = +bead.dataset.y || 0; bead.dataset.y = y;
  if (calm() || bead.dataset.ready !== '1') { bead.style.transform = `translateY(${y}px)`; bead.dataset.ready = '1'; return; }
  const dist = Math.abs(y - from), stretch = 1 + Math.min(M.bead.stretch - 1, dist / 90);
  animate(bead, { translateY: [from, y], scaleY: [{ to: stretch, duration: M.bead.ms * 0.3 }, { to: 1, duration: M.bead.ms * 0.7 }], scaleX: [{ to: 0.8, duration: M.bead.ms * 0.3 }, { to: 1, duration: M.bead.ms * 0.7 }], ease: springOf(M.bead.spring) });
}

/** Arranque: cada región se asienta como gelatina a su ritmo. */
export function powerOn() {
  if (calm()) return;
  const P = M.powerOn, tl = createTimeline();
  const region = (sel, [at, each]) => tl.call(() => jelly(sel, { each }), at);
  region('[data-region="rail"] button', [P.rail.at, P.rail.each]);
  region('[data-slot="tree-body"] [data-role="row"], [data-slot="tree-body"] [data-role="proj"], [data-slot="tree-body"] [data-role="sec"]', [P.tree.at, P.tree.each]);
  region('[data-role="head"], [data-role="recent"] > *, [data-role="col"] > *', [P.center.at, P.center.each]);
  region('[data-role="side-body"] [data-role="card"]', [P.side.at, P.side.each]);
  region('[data-region="status"] > *', [P.status.at, 30]);
}

/** Cambio de vista: el contenido nuevo entra deslizando con un resorte flojo y sus piezas se asientan como gelatina. */
export function viewSwap(view) {
  if (calm()) return;
  const c = $(`[data-region="center"] > [data-view="${view}"]`);
  if (!c) return;
  animate(c, { translateX: [M.view.x, 0], opacity: [0, 1], ease: springOf(M.view.spring) });
  const parts = view === 'chat' ? $$('[data-role="col"] > *', c) : $$('[data-role="card"], [data-role="setting"], [data-role="row"], [data-role="meter"]', c).slice(0, 18);
  jelly(parts, { each: 34 });
}

/** Permiso: la tarjeta cae como una gota grande y se asienta. */
export function permitIn(card) {
  if (calm()) return;
  animate(card, { translateY: [M.permit.y, 0], scaleY: [1.12, 1], scaleX: [0.94, 1], opacity: [0, 1], ease: springOf(M.permit.spring) });
}

/** Diálogo: cae como una gota desde arriba y se asienta con un resorte flojo. */
export function dialogIn(dlg) {
  if (calm()) return;
  animate(dlg, { translateY: [M.dialog.y, 0], scaleY: [0.9, 1], scaleX: [1.03, 1], opacity: [0, 1], ease: springOf(M.dialog.spring) });
}

/** Menú desplegable: sus entradas suben escalonadas, como gotas que se asientan. */
export function menuIn(menu) {
  if (calm()) return;
  jelly($$('[role^="menuitem"]', menu), { each: 22, y: M.menu.y });
}

/** Golpe de error: la ventana tiembla y el cuerpo vira su luz a coral. */
export function errorBurst(win) {
  document.body.dataset.mood = 'error';
  if (calm()) return;
  animate(win, { translateX: M.error.shakeX, ease: 'linear' });
}

/** Globo de la mascota: texto que gotea y se retira solo. */
export function say(bubble, text, hold = M.bubble.hold) {
  const B = M.bubble;
  bubble.hidden = false; bubble.style.opacity = 1;
  type(bubble, text, M.type.say);
  if (!calm()) animate(bubble, { translateX: [B.x, 0], scaleX: [0.7, 1], ease: springOf(B.spring) });
  clearTimeout(say.t);
  say.t = setTimeout(() => { animate(bubble, { opacity: 0, duration: B.out, ease: 'outQuad', onComplete: () => { bubble.hidden = true; } }); }, hold);
}

/** Cuenta atrás de Ship it: el dígito cae grande y rebota hasta asentarse. */
export function slam(el, text) {
  el.textContent = text;
  if (!calm()) animate(el, { scale: [M.slam.from, 1], opacity: [0, 1], ease: springOf(M.slam.spring) });
}
