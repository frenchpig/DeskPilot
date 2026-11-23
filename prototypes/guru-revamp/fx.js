/* Coreografía de Gurú con anime.js v4: barras copper que barren la pantalla, parpadeo del Guru Meditation, reinicio Kickstart y el aviso «Disk inserted» de Ship it. Solo transform y opacity (el canvas del confeti y de three.js quedan fuera); tiempos en motion.config.js. */
import { animate, createTimeline, stagger } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';
import { createBoing } from './scenes.js';

const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const CONFETTI = ['#ffffff', '#ff8800', '#ff0000', '#000000'];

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
 * Barras copper sobre `host`: ocho franjas horizontales entran de lado a lado, `mid` ocurre con la pantalla tapada y salen.
 * @param {HTMLElement} host Ventana que contiene `.copper`.
 * @param {() => void} [mid] Cambio que debe ocurrir tapado.
 */
export function copper(host, mid) {
  const bars = $$('.copper .cb', host);
  if (calm() || !bars.length) { mid?.(); return; }
  const C = M.copper, span = C.in * k() + bars.length * C.each * k();
  createTimeline({ defaults: { ease: C.ease } })
    .add(bars, { translateX: ['-105%', '0%'], opacity: [1, 1], duration: C.in * k(), delay: stagger(C.each * k()) })
    .call(() => mid?.(), span)
    .add(bars, { translateX: ['0%', '105%'], duration: C.out * k(), delay: stagger(C.each * k()) }, span + C.hold)
    .add(bars, { opacity: [1, 0], duration: 1 });
}

/** Aparición del System Request de permiso: baja desde arriba y se asienta. */
export function permitIn(card) {
  if (calm() || !card) return;
  const P = M.permit;
  animate(card, { translateY: [P.y, 0], opacity: [0, 1], duration: P.ms, ease: springOf(P.spring) });
}

/** Diálogo o menú: baja unos píxeles desde arriba con la opacidad, sin rebote. */
export function dropIn(el, y = -22) {
  if (calm() || !el) return;
  animate(el, { translateY: [y, 0], opacity: [0, 1], duration: M.permit.ms * 0.55 * k(), ease: M.cut.ease });
}

/**
 * Guru Meditation: la ventana tiembla y el marco rojo de pantalla parpadea tres veces (0,5 Hz aprox.) antes de quedar visible en el panel.
 * @param {HTMLElement} host Ventana con `.guru-flash`.
 * @param {HTMLElement} win Elemento que tiembla.
 */
export function guruBlink(host, win) {
  const fl = $$('.guru-flash', host)[0];
  if (calm() || !fl) return;
  const G = M.guru, tl = createTimeline({ defaults: { ease: 'linear' } });
  tl.add(win, { translateX: G.shake }, 0);
  for (let i = 0; i < G.blinks; i++) tl.add(fl, { opacity: [{ to: 1, duration: 1 }, { to: 1, duration: G.on }, { to: 0, duration: 1 }, { to: 0, duration: G.off }] }, i * (G.on + G.off));
  tl.call(() => { fl.style.opacity = 0; });
}

/**
 * Reinicio Kickstart: pantalla blanca con el disquete que baja y «Insert Kickstart disk»; `mid` ocurre con la pantalla tapada.
 * @param {HTMLElement} host Ventana que contiene `.kick`.
 * @param {() => void} [mid] Cambio que debe ocurrir tapado.
 */
export function kickstart(host, mid) {
  const kk = $$('.kick', host)[0], disk = $$('.kick-disk', host)[0];
  if (calm() || !kk) { mid?.(); return; }
  const K = M.kick;
  createTimeline({ defaults: { ease: 'outCubic' } })
    .add(kk, { opacity: [0, 1], duration: K.in }, 0)
    .add(disk, { translateY: [-90, 0], opacity: [0, 1], duration: K.disk }, 60)
    .call(() => mid?.(), K.in + 120)
    .add(kk, { opacity: [1, 0], duration: K.out }, K.in + K.hold);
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

/* ── Ship it: System Request, barras copper, Boing Ball y disco insertado ── */

/**
 * Prepara el lanzamiento dentro de `root` (.launch).
 * @returns {{start: () => void, stop: () => void, time: () => number}} Control; los bucles de three.js y del confeti se detienen al cerrar.
 */
export function createLaunch(root) {
  const $ = (s) => root.querySelector(s);
  const win = $('.l-win'), stamp = $('.l-stamp'), cops = $$('.l-cop', root), prog = $('.l-prog i'), cv = $('.l-conf'), ctx = cv.getContext('2d');
  let t0 = 0, tl = null, raf = 0, parts = [], boing = null;

  const rnd = (a, b) => a + Math.random() * (b - a);
  const burst = () => {
    parts = Array.from({ length: M.ship.confetti }, () => ({ x: rnd(0.35, 0.65) * cv.width, y: cv.height * 0.6, vx: rnd(-300, 300), vy: rnd(-600, -220), s: Math.round(rnd(2, 4)) * 4, c: CONFETTI[Math.floor(rnd(0, CONFETTI.length))] }));
    let last = performance.now();
    cancelAnimationFrame(raf);
    const step = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.clearRect(0, 0, cv.width, cv.height);
      for (const p of parts) {
        p.vy += 900 * dt; p.vx *= 1 - dt * 0.8; p.x += p.vx * dt; p.y += p.vy * dt;
        ctx.fillStyle = p.c; ctx.fillRect(Math.round(p.x / 4) * 4, Math.round(p.y / 4) * 4, p.s, p.s);
      }
      parts = parts.filter((p) => p.y < cv.height + 40);
      if (parts.length) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };

  const finalState = () => {
    win.style.opacity = 1; stamp.style.opacity = 1; prog.style.transform = 'scaleX(1)';
  };

  return {
    time: () => (t0 ? (performance.now() - t0) / 1000 : 0),
    start() {
      t0 = performance.now(); tl?.pause(); ctx.clearRect(0, 0, cv.width, cv.height);
      for (const e of [win, stamp, ...cops]) { e.style.opacity = 0; e.style.transform = ''; }
      prog.style.transform = 'scaleX(0)';
      const mode = calm() ? '2d' : 'gl';
      if (!boing || boing.mode !== mode) {
        boing?.stop();
        const fresh = $('.l-boing').cloneNode(false); $('.l-boing').replaceWith(fresh);
        boing = createBoing(fresh, mode);
      }
      boing.start();
      if (calm()) { finalState(); t0 = performance.now() - M.ship.end * 1000; return; }
      const S = M.ship, c = S.count;
      tl = createTimeline({ defaults: { ease: 'outCubic' } })
        .add(win, { translateY: [-220, 0], opacity: [0, 1], duration: S.win, ease: springOf({ stiffness: 220, damping: 16 }) }, 0)
        .add(prog, { scaleX: [0, 1], duration: c[3] * 1000, ease: 'linear' }, 0)
        .add(cops[0], { translateX: ['-110%', '110%'], opacity: [1, 1], duration: S.cop, ease: 'inOutQuad' }, c[1] * 1000)
        .add(cops[1], { translateX: ['110%', '-110%'], opacity: [1, 1], duration: S.cop, ease: 'inOutQuad' }, c[2] * 1000)
        .add(cops[2], { translateX: ['-110%', '110%'], opacity: [1, 1], duration: S.cop + 120, ease: 'inOutQuad' }, c[3] * 1000 - 120)
        .add(stamp, { translateY: [30, 0], scale: [0.6, 1], opacity: [0, 1], duration: S.stamp, ease: springOf({ stiffness: 280, damping: 13 }) }, c[3] * 1000 + 220)
        .call(burst, c[3] * 1000 + 260);
    },
    stop() { tl?.pause(); boing?.stop(); cancelAnimationFrame(raf); ctx.clearRect(0, 0, cv.width, cv.height); t0 = 0; },
  };
}
