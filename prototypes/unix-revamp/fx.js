/* Coreografía de la piel Unix con anime.js v4: ventanas que se abren como en 4Dwm, menú del Toolchest, selección del File Manager, volcado de core (error), reinicio del daemon (reparar), arranque de consola y la cuenta atrás de Ship it. Solo transform y opacity sobre el DOM; tiempos en motion.config.js. */
import { animate, createTimeline, stagger } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Entrada escalonada de bloques: suben un poco mientras aparecen. */
export function loadIn(targets, { each = M.load.each, ms = M.load.ms } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], translateY: [M.load.y, 0], duration: ms * k(), delay: stagger(each * k()), ease: M.load.ease });
}

/** Ventanas que se abren en cascada: escala desde casi 1 con opacidad, como el despliegue de 4Dwm. */
export function openWins(targets, { each = M.open.each } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], scale: [M.open.from, 1], duration: M.open.ms * k(), delay: stagger(each * k()), ease: M.open.ease });
}

/** Contorno punteado que contrae/expande el centro al cambiar de vista (el «rubber band» del gestor de ventanas). */
export function rubber(box, mid) {
  if (calm() || !box) { mid?.(); return; }
  animate(box, { scale: [0.96, 1], opacity: [{ to: 0.9, duration: 1 }, { to: 0, duration: M.view.ms * k() }], ease: 'outCubic' });
  setTimeout(() => mid?.(), 60);
}

/** Despliega las entradas del Toolchest una tras otra. */
export function menuIn(menu) {
  if (calm()) return;
  animate($$('li', menu), { opacity: [0, 1], translateY: [M.toolchest.y, 0], duration: M.toolchest.ms * k(), delay: stagger(M.toolchest.each * k()), ease: 'outCubic' });
}

/** Desliza la barra de selección hasta `y` (px dentro del contenedor) con alto `h`. */
export function slideSel(sel, y, h) {
  sel.style.height = `${h}px`;
  if (calm()) { sel.style.transform = `translateY(${y}px)`; return; }
  animate(sel, { translateY: y, duration: M.slide.ms, ease: springOf(M.slide.spring) });
}

/** Salto breve de la mascota al cambiar de estado. */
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

/** Aviso de permiso: se abre como un diálogo Motif con un pequeño muelle. */
export function permitIn(card) {
  if (calm()) return;
  const P = M.permit;
  animate(card, { scale: [P.scale, 1], opacity: [0, 1], duration: P.ms, ease: springOf(P.spring) });
}

/**
 * Core dumped: la ventana tiembla con un golpe seco y el diálogo de diagnóstico se planta.
 * @param {HTMLElement} win Elemento que tiembla.
 * @param {HTMLElement} dialog Ventana de diagnóstico.
 */
export function coreDump(win, dialog) {
  if (calm()) return;
  createTimeline({ defaults: { ease: 'linear' } })
    .add(win, { translateX: M.core.shake })
    .add(dialog, { scale: M.core.dialog.scale, opacity: [0, 1], duration: M.core.dialog.ms, ease: 'outBack' }, 140);
}

/** Reiniciar el daemon: el diálogo se encoge con opacidad mientras el pedestal se levanta en la escena. */
export function restartPulse(el) {
  if (calm()) return;
  animate(el, { opacity: [{ to: 0.4, duration: 120 }, { to: 1, duration: M.restart.ms }], scale: [{ to: 0.985, duration: 120 }, { to: 1, duration: M.restart.ms, ease: 'outBack' }] });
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

/* ── Ship it: vuelo fsn y despegue del cubo SGI ── */

/**
 * Prepara el lanzamiento dentro de `root` (.launch): la ventana de ship-it aparece, la cuenta baja y la escena despega el cubo.
 * @param {HTMLElement} root Overlay .launch.
 * @param {{start: () => void, stop: () => void, go: () => void} | null} ship Escena three.js, opcional.
 * @returns {{start: () => void, stop: () => void, time: () => number}} Control del lanzamiento.
 */
export function createLaunch(root, ship) {
  const $ = (s) => root.querySelector(s);
  const win = $('.l-win'), items = $$('.l-pl li', root), stamp = $('.l-stamp'), mascot = $('.l-mascot');
  let t0 = 0, tl = null;
  const S = M.ship;
  const hide = () => { for (const e of [win, ...items, stamp, mascot]) { e.style.opacity = 0; e.style.transform = ''; } };

  const final = () => {
    root.classList.add('go');
    for (const e of [win, ...items, stamp, mascot]) { e.style.opacity = 1; e.style.transform = ''; }
  };

  return {
    time: () => (t0 ? (performance.now() - t0) / 1000 : 0),
    start() {
      t0 = performance.now(); tl?.pause(); root.classList.remove('go');
      hide(); ship?.start();
      if (calm()) { final(); t0 = performance.now() - S.end * 1000; ship?.go(); return; }
      const go = S.count[3] * 1000;
      tl = createTimeline({ defaults: { ease: 'outExpo' } })
        .add(win, { scale: [0.9, 1], opacity: [0, 1], duration: S.enq, ease: springOf({ stiffness: 280, damping: 18 }) }, 0)
        .add(items, { opacity: [0, 1], translateX: [-10, 0], duration: 260, delay: stagger(S.itemEach) }, 260)
        .call(() => { root.classList.add('go'); ship?.go(); }, go)
        .add(mascot, { opacity: [0, 1], scale: [0.6, 1], duration: 520, ease: springOf({ stiffness: 260, damping: 12 }) }, go)
        .add(stamp, { scale: [1.8, 1], opacity: [0, 1], duration: 460, ease: springOf({ stiffness: 280, damping: 14 }) }, go + 1600);
    },
    stop() { tl?.pause(); ship?.stop(); t0 = 0; },
  };
}

/** Pantalla de arranque: líneas de consola IRIX que aparecen una a una, tarjeta y barra de carga. */
export function bootIn(card, bar, { onDone } = {}) {
  const fill = bar.firstElementChild;
  if (calm()) { fill.style.transform = 'scaleX(1)'; onDone?.(); return; }
  animate(card, { opacity: [0, 1], translateY: [-24, 0], duration: M.boot.card, ease: 'outCubic' });
  animate(fill, { scaleX: [0, 1], duration: M.boot.bar, delay: 300, ease: 'inOutQuad', onComplete: onDone });
}
