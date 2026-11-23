/* Coreografía de Golpe de Teatro con anime.js v4: cortes diagonales, cortinas rojo/negro, golpe que parte la pantalla y sello de misión cumplida. Solo transform y opacity (los clip-path son estáticos); tiempos en motion.config.js. */
import { animate, createTimeline, stagger } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const RANSOM = 6;
const PAPER = ['#f9f8f5', '#dfdeda', '#dd0011', '#090707', '#f9db38'];

/** Convierte `el` en título de nota de rescate: cada letra recortada con su propia fuente, giro y fondo. */
export function ransom(el, text = el.textContent) {
  el.textContent = '';
  let n = 0;
  for (const ch of text) {
    if (ch === ' ') { const g = document.createElement('span'); g.className = 'rn-sp'; el.append(g); continue; }
    const s = document.createElement('span');
    s.className = `rn rn-${(n * 7 + 3) % RANSOM}`; s.textContent = ch; n++;
    el.append(s);
  }
}

/** Entrada escalonada con corte: cada elemento llega desde la izquierda con la opacidad. */
export function cutIn(targets, { each = M.cut.each, ms = M.cut.ms } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], translateX: [M.cut.x, 0], duration: ms * k(), delay: stagger(each * k()), ease: M.cut.ease });
}

/** Desliza el polígono de selección hasta `y` (px dentro del contenedor) con alto `h`. */
export function slideSel(sel, y, h) {
  sel.style.height = `${h}px`;
  if (calm()) { sel.style.transform = `translateY(${y}px)`; return; }
  animate(sel, { translateY: y, duration: M.slide.ms, ease: springOf(M.slide.spring) });
}

/** Salto breve para mascota y chips al cambiar de estado. */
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
 * Cortina diagonal rojo/negro que descubre la vista nueva: el contrato ya cambió el DOM, así que las tiras
 * arrancan cubriendo la ventana (mismo fotograma) y se retiran barriendo hacia la derecha.
 * @param {HTMLElement} host Ventana que contiene `.curtain`.
 */
export function wipe(host) {
  const c = $$('.curtain .cu', host);
  if (calm() || !c.length) return;
  const C = M.curtain;
  createTimeline({ defaults: { ease: C.ease } })
    .add(c, { translateX: ['0%', '130%'], opacity: [1, 1], duration: (C.hold + C.out) * k(), delay: stagger(60) })
    .add(c, { opacity: [1, 0], duration: 1 });
}

/** Diálogo nativo: baja con un giro leve y se asienta, como una tarjeta recortada que cae sobre la mesa. */
export function dialogIn(dlg) {
  if (calm() || !dlg) return;
  const D = M.dialog;
  animate(dlg, { translateY: [D.y, 0], rotate: [D.rot, 0], opacity: [0, 1], duration: D.ms * k(), ease: D.ease });
}

/** Menú desplegable: los ítems entran en cadena corta. */
export function menuIn(items) {
  if (calm() || !items.length) return;
  animate(items, { opacity: [0, 1], translateX: [M.cut.x * 0.5, 0], duration: M.view.ms * k() * 0.7, delay: stagger(M.view.each * k() * 0.8), ease: M.view.ease });
}

/** Aparición de la tarjeta de aviso de permiso: cae girada y se asienta con muelle. */
export function permitIn(card) {
  if (calm()) return;
  const P = M.permit;
  animate(card, { translateY: [P.y, 0], rotate: [P.rot, -1.2], opacity: [0, 1], duration: P.ms, ease: springOf(P.spring) });
}

/**
 * Golpe de error: la pantalla se parte en tiras diagonales rojo/negro/papel que caen, la ventana tiembla y las tiras saltan.
 * @param {HTMLElement} host Ventana con `.shards`.
 * @param {HTMLElement} win Elemento que tiembla.
 */
export function shatter(host, win) {
  const strips = $$('.shards .sh', host);
  if (calm() || !strips.length) return;
  const S = M.shatter;
  const dir = (i) => (i % 2 ? 1 : -1);
  createTimeline({ defaults: { ease: 'outQuart' } })
    .add(strips, { translateY: (_, i) => [`${dir(i) * -115}%`, '0%'], opacity: [1, 1], duration: S.slam, delay: stagger(24) })
    .add(win, { translateX: S.shake, ease: 'linear' }, 40)
    .add(strips, { translateY: (_, i) => `${dir(i) * 115}%`, translateX: (_, i) => `${dir(i) * 6}%`, rotate: (_, i) => dir(i) * 3, opacity: [1, 0], duration: S.burst, delay: stagger(30) }, S.slam + 140 + S.hold)
    .call(() => strips.forEach((s) => { s.style.transform = ''; s.style.opacity = '0'; }));
}

/** Reparación: las tiras vuelven a juntarse y se retiran, como el cuadro que se recompone. */
export function mend(host) {
  const strips = $$('.shards .sh', host);
  if (calm() || !strips.length) return;
  const S = M.shatter;
  createTimeline({ defaults: { ease: 'inOutQuad' } })
    .add(strips, { translateX: (_, i) => [`${i % 2 ? 40 : -40}%`, '0%'], opacity: [0, 0.85], duration: S.mend, delay: stagger(20) })
    .add(strips, { opacity: [0.85, 0], duration: S.mend }, S.mend + 60)
    .call(() => strips.forEach((s) => { s.style.transform = ''; s.style.opacity = '0'; }));
}

/** Globo de la mascota: entra de lado y se retira solo. */
export function say(bubble, text, hold = M.bubble.hold) {
  const B = M.bubble;
  bubble.hidden = false; bubble.style.opacity = 1; bubble.textContent = text;
  if (!calm()) animate(bubble, { translateX: [B.x, 0], rotate: [-4, -2], duration: B.in, ease: springOf(B.spring) });
  clearTimeout(say.t);
  say.t = setTimeout(() => { animate(bubble, { opacity: 0, duration: B.out, onComplete: () => { bubble.hidden = true; } }); }, hold);
}

/** Dígito grande de la cuenta atrás: cae con escala y se fija. */
export function slam(el, text) {
  el.textContent = text;
  if (!calm()) animate(el, { scale: [M.slam.from, 1], opacity: [0, 1], duration: M.slam.ms, ease: springOf(M.slam.spring) });
}

/* ── Ship it: tarjeta de aviso, cortes, sello y confeti de papel ── */

/**
 * Prepara el lanzamiento dentro de `root` (.launch).
 * @returns {{start: () => void, stop: () => void, time: () => number}} Control; el bucle del confeti se detiene al cerrar.
 */
export function createLaunch(root) {
  const $ = (s) => root.querySelector(s);
  const card = $('.l-card'), stamp = $('.l-stamp'), cuts = $$('.l-cut', root), puffs = $$('.l-puff', root), cv = $('.l-conf'), ctx = cv.getContext('2d');
  let t0 = 0, tl = null, raf = 0, parts = [];

  const rnd = (a, b) => a + Math.random() * (b - a);
  const burst = () => {
    parts = Array.from({ length: M.ship.confetti }, () => ({ x: rnd(0.3, 0.7) * cv.width, y: cv.height * 0.62, vx: rnd(-320, 320), vy: rnd(-620, -240), w: rnd(8, 18), h: rnd(5, 11), a: rnd(0, 6.28), va: rnd(-9, 9), c: PAPER[Math.floor(rnd(0, PAPER.length))] }));
    let last = performance.now();
    cancelAnimationFrame(raf);
    const step = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.clearRect(0, 0, cv.width, cv.height);
      for (const p of parts) {
        p.vy += 900 * dt; p.vx *= 1 - dt * 0.9; p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.va * dt;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      }
      parts = parts.filter((p) => p.y < cv.height + 40);
      if (parts.length) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };

  const finalState = () => {
    card.style.opacity = 1; card.style.transform = 'rotate(-5deg)';
    stamp.style.opacity = 1; stamp.style.transform = 'rotate(-10deg)';
  };

  return {
    time: () => (t0 ? (performance.now() - t0) / 1000 : 0),
    start() {
      t0 = performance.now(); tl?.pause(); ctx.clearRect(0, 0, cv.width, cv.height);
      for (const e of [card, stamp, ...cuts, ...puffs]) { e.style.opacity = 0; e.style.transform = ''; }
      if (calm()) { finalState(); t0 = performance.now() - M.ship.end * 1000; return; }
      const S = M.ship;
      tl = createTimeline({ defaults: { ease: 'outExpo' } })
        .add(card, { scale: [2.6, 1], rotate: [-16, -5], opacity: [0, 1], duration: S.card, ease: springOf({ stiffness: 220, damping: 22 }) }, 0)
        .add(cuts[0], { translateX: ['-130%', '130%'], opacity: [1, 1], duration: S.cut, ease: 'inOutQuart' }, S.count[1] * 1000)
        .add(cuts[1], { translateX: ['130%', '-130%'], opacity: [1, 1], duration: S.cut, ease: 'inOutQuart' }, S.count[2] * 1000)
        .add(cuts[2], { translateX: ['-130%', '130%'], opacity: [1, 1], duration: S.cut + 120, ease: 'inOutQuart' }, S.count[3] * 1000 - 120)
        .add(stamp, { scale: [3.4, 1], rotate: [-26, -10], opacity: [0, 1], duration: S.stamp, ease: springOf({ stiffness: 300, damping: 24 }) }, S.count[3] * 1000 + 260)
        .add(puffs, { translateY: [0, (_, i) => -90 - i * 24], translateX: (_, i) => (i - puffs.length / 2) * 38, scale: [0.4, 1.7], opacity: [0.8, 0], duration: 1300, delay: stagger(60) }, S.count[3] * 1000 + 300)
        .call(burst, S.count[3] * 1000 + 300);
    },
    stop() { tl?.pause(); cancelAnimationFrame(raf); ctx.clearRect(0, 0, cv.width, cv.height); t0 = 0; },
  };
}
