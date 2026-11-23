/* Coreografía de Pestaña Amarilla con anime.js v4: ventanas que llegan con zoom desde su pestaña, error que desprende la ventana (y reparar que la encaja), cambio de vista, pestaña que se asienta y Ship it con la pila de ventanas que vuela al Deskbar. Solo transform y opacity; tiempos en motion.config.js. */
import { animate, createTimeline, stagger } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Entrada escalonada: cada elemento llega desde la izquierda con la opacidad. */
export function cutIn(targets, { each = M.cut.each, ms = M.cut.ms } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], translateX: [M.cut.x, 0], duration: ms * k(), delay: stagger(each * k()), ease: M.cut.ease });
}

/** Zoom de ventana: crece desde su pestaña (esquina superior izquierda) mientras aparece. */
export function zoomIn(targets, { each = M.zoom.each } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  for (const e of els) e.style.transformOrigin = '0 0';
  animate(els, { opacity: [0, 1], scale: [M.zoom.from, 1], duration: M.zoom.ms * k(), delay: stagger(each * k()), ease: M.zoom.ease });
}

/** Desliza el bloque de selección hasta `y` (px dentro del contenedor) con alto `h`. */
export function slideSel(sel, y, h) {
  sel.style.height = `${h}px`;
  if (calm()) { sel.style.transform = `translateY(${y}px)`; return; }
  animate(sel, { translateY: y, duration: M.slide.ms, ease: springOf(M.slide.spring) });
}

/** La pestaña recién activada se asienta desde unos píxeles más abajo. */
export function tabIn(el) {
  if (calm() || !el) return;
  animate(el, { translateY: [M.tab.y, 0], duration: M.tab.ms * k(), ease: springOf(M.tab.spring) });
}

/** Salto breve para mascota y chips al cambiar de estado. */
export function pop(el) {
  if (calm()) return;
  const p = M.pop;
  animate(el, { translateY: [{ to: p.lift, duration: p.up }, { to: 0, duration: p.down, ease: springOf(p.spring) }] });
}

/** Aparición de la ventana de permiso: baja desde arriba y se asienta. */
export function permitIn(card) {
  if (calm()) return;
  const P = M.permit;
  animate(card, { translateY: [P.y, 0], opacity: [0, 1], duration: P.ms, ease: springOf(P.spring) });
}

/** Error: la ventana se desprende (gira un poco y cae) y se queda así hasta repararla. */
export function detach(card) {
  const D = M.detach;
  if (calm()) { card.style.transform = `translate(${D.x}px,${D.y}px) rotate(${D.rot}deg)`; return; }
  card.style.transformOrigin = '0 0';
  animate(card, { translateX: [0, D.x], translateY: [-18, D.y], rotate: [0, D.rot], opacity: [0, 1], duration: D.ms, ease: springOf(D.spring) });
}

/** Reparar: la ventana parte torcida (como la dejó el error) y vuelve a encajar en su sitio. */
export function reseat(win) {
  if (calm()) return;
  const D = M.detach;
  win.style.transformOrigin = '0 0';
  animate(win, { translateX: [D.x, 0], translateY: [D.y, 0], rotate: [D.rot, 0], duration: D.snap * k(), ease: D.snapEase, onComplete: () => { win.style.transform = ''; } });
}

/** Cambio de vista: la vista que llega al centro sube desde abajo mientras aparece. */
export function viewIn(el) {
  if (calm() || !el) return;
  animate(el, { opacity: [0, 1], translateY: [M.view.y, 0], duration: M.view.in * k(), ease: 'outCubic' });
}

/** Globo de la mascota: entra de lado y se retira solo. */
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

/* ── Ship it: la pila de ventanas se alinea, hace zoom de pestaña y vuela al Deskbar ── */

/**
 * Prepara el lanzamiento dentro de `root` (.launch).
 * @returns {{start: () => void, stop: () => void, time: () => number}} Control; `time` da los segundos desde el inicio.
 */
export function createLaunch(root) {
  const $ = (s) => root.querySelector(s);
  const wins = $$('.l-w', root), stamp = $('.l-stamp'), dock = $('.l-dock'), leaf = dock.querySelector('.leaf');
  for (const w of wins) if (!w.querySelector('.l-led i')) w.querySelector('.l-led').append(document.createElement('i'));
  const leds = wins.map((w) => w.querySelector('.l-led i'));
  let t0 = 0, tl = null;

  const stair = (i) => ({ x: (i - 1.5) * 18, y: (i - 1.5) * 22 });
  const scatter = [{ x: -280, y: -170, r: -9 }, { x: 260, y: -190, r: 7 }, { x: -240, y: 150, r: 6 }, { x: 290, y: 130, r: -7 }];
  const finalState = () => {
    for (const [i, w] of wins.entries()) { w.style.opacity = 0; w.style.transform = ''; leds[i].style.opacity = 1; }
    stamp.style.opacity = 1; stamp.style.transform = ''; dock.dataset.on = 'true';
  };

  return {
    time: () => (t0 ? (performance.now() - t0) / 1000 : 0),
    start() {
      t0 = performance.now(); tl?.pause();
      stamp.style.opacity = 0; dock.dataset.on = 'false';
      for (const [i, w] of wins.entries()) { w.style.opacity = 0; w.style.transform = `translate(${scatter[i].x}px,${scatter[i].y}px) rotate(${scatter[i].r}deg)`; leds[i].style.opacity = 0; }
      if (calm()) { finalState(); t0 = performance.now() - M.ship.end * 1000; return; }
      const S = M.ship, c = S.count, dr = dock.getBoundingClientRect(), sr = $('.l-stack').getBoundingClientRect();
      const dx = dr.left + dr.width / 2 - (sr.left + sr.width / 2), dy = dr.top + dr.height / 2 - (sr.top + sr.height / 2);
      tl = createTimeline({ defaults: { ease: 'outCubic' } });
      tl.add(wins, { opacity: [0, 1], translateX: (_, i) => [scatter[i].x, scatter[i].x * 0.6], translateY: (_, i) => [scatter[i].y, scatter[i].y * 0.6], rotate: (_, i) => [scatter[i].r, scatter[i].r * 0.6], duration: S.cascade, delay: stagger(S.each) }, 0);
      tl.add(wins, { translateX: (_, i) => stair(i).x, translateY: (_, i) => stair(i).y, rotate: 0, duration: S.align, ease: springOf(S.alignSpring), delay: stagger(60) }, c[1] * 1000);
      tl.add(leds, { opacity: [0, 1], duration: 160, delay: stagger(220) }, c[1] * 1000 + 300);
      tl.add(wins, { scale: [1, 1.05, 1], duration: S.zoom, delay: stagger(90), ease: 'inOutSine' }, c[2] * 1000 + 200);
      tl.add(wins, { translateX: (_, i) => stair(i).x + dx, translateY: (_, i) => stair(i).y + dy, scale: 0.1, opacity: [1, 0], duration: S.fly, ease: 'inCubic', delay: stagger(80) }, c[3] * 1000);
      tl.add(leaf, { scale: [1, 1.25, 1], duration: 360, ease: 'inOutSine' }, c[3] * 1000 + S.fly + 200);
      tl.call(() => { dock.dataset.on = 'true'; }, c[3] * 1000 + S.fly + 160);
      tl.add(stamp, { translateY: [24, 0], scale: [0.85, 1], opacity: [0, 1], duration: S.stamp, ease: springOf(S.stampSpring) }, c[3] * 1000 + S.fly + 240);
    },
    stop() { tl?.pause(); t0 = 0; },
  };
}
