/* Coreografía de la piel Llama con anime.js v4: carga de pistas, marquesina LCD, cambio de pista, disco rayado (error), rebobinado (reparar) y el ENQUEUE → PLAY de Ship it. Solo transform y opacity sobre el DOM; tiempos en motion.config.js. */
import { animate, createTimeline, stagger } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Entrada escalonada tipo «pista que carga»: cada elemento sube un poco mientras aparece. */
export function loadIn(targets, { each = M.load.each, ms = M.load.ms } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], translateY: [M.load.y, 0], duration: ms * k(), delay: stagger(each * k()), ease: M.load.ease });
}

/** Desliza la barra de selección hasta `y` (px dentro del contenedor) con alto `h`. */
export function slideSel(sel, y, h) {
  sel.style.height = `${h}px`;
  if (calm()) { sel.style.transform = `translateY(${y}px)`; return; }
  animate(sel, { translateY: y, duration: M.slide.ms, ease: springOf(M.slide.spring) });
}

/** Salto breve para mascota y botones al cambiar de estado. */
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

let mq = null;
/** Marquesina del título en la pantalla LCD: si el texto no cabe, va y viene con transform. */
export function marquee(box) {
  mq?.revert(); mq = null;
  const inner = box.firstElementChild; inner.style.transform = '';
  const over = inner.scrollWidth - box.clientWidth;
  box.classList.toggle('over', over > 0);
  if (over <= 0 || calm()) return;
  mq = animate(inner, { translateX: [0, -(over + 14)], duration: (over + 14) * 32, ease: 'linear', alternate: true, loop: true, loopDelay: 1400 });
}

/**
 * Cambio de pista: una barra LCD cruza la ventana, `mid` ocurre tapado y se retira.
 * @param {HTMLElement} host Ventana que contiene `.curtain`.
 * @param {() => void} [mid] Cambio que ocurre con la barra encima.
 */
export function trackChange(host, mid) {
  const c = $$('.curtain .cu', host);
  if (calm() || !c.length) { mid?.(); return; }
  const T = M.track;
  createTimeline({ defaults: { ease: T.ease } })
    .add(c, { translateX: ['-110%', '0%'], opacity: [1, 1], duration: T.in * k(), delay: stagger(40) })
    .call(() => mid?.(), T.in * k() + 60)
    .add(c, { translateX: ['0%', '110%'], duration: T.out * k(), delay: stagger(40) }, T.in * k() + T.hold + 60)
    .add(c, { opacity: [1, 0], duration: 1 });
}

/** Aparición del aviso de permiso: baja con muelle como una ventana de diálogo. */
export function permitIn(card) {
  if (calm()) return;
  const P = M.permit;
  animate(card, { translateY: [P.y, 0], opacity: [0, 1], duration: P.ms, ease: springOf(P.spring) });
}

/**
 * Disco rayado: bandas horizontales desplazadas (glitch de audio) cruzan la ventana y la ventana tiembla.
 * @param {HTMLElement} host Ventana con `.bands`.
 * @param {HTMLElement} win Elemento que tiembla.
 */
export function skip(host, win) {
  const b = $$('.bands .bd', host);
  if (calm() || !b.length) return;
  const S = M.skip, dir = (i) => (i % 2 ? 1 : -1);
  host.querySelector('.bands').dataset.kind = 'skip';
  createTimeline({ defaults: { ease: 'outQuart' } })
    .add(b, { translateX: (_, i) => [`${dir(i) * 40}%`, `${dir(i) * -4}%`], opacity: [0.95, 0.95], duration: S.in, delay: stagger(28) })
    .add(win, { translateX: S.shake, ease: 'linear' }, 30)
    .add(b, { translateX: (_, i) => `${dir(i) * -30}%`, opacity: [0.95, 0], duration: S.out, delay: stagger(36) }, S.in + 180 + S.hold)
    .call(() => b.forEach((e) => { e.style.transform = ''; e.style.opacity = '0'; }));
}

/** Rebobinado al reparar: las bandas barren de derecha a izquierda como una cinta que vuelve. */
export function rewind(host) {
  const b = $$('.bands .bd', host);
  if (calm() || !b.length) return;
  host.querySelector('.bands').dataset.kind = 'rew';
  createTimeline({ defaults: { ease: M.rewind.ease } })
    .add(b, { translateX: ['120%', '-120%'], opacity: [0.9, 0.9], duration: M.rewind.ms, delay: stagger(50) })
    .call(() => b.forEach((e) => { e.style.transform = ''; e.style.opacity = '0'; }));
}

/** Menús y diálogos: bajan un poco con muelle mientras aparecen, como una ventana que se abre. */
export function dropIn(el, y = M.drop.y) {
  if (calm() || !el) return;
  animate(el, { translateY: [y, 0], opacity: [0, 1], duration: M.drop.ms * k(), ease: springOf(M.drop.spring) });
}

/** Barras del ecualizador de consumo: suben una a una hasta su nivel (`data-v`, 0..1). */
export function eqIn(knobs) {
  const level = (el) => +el.closest('[data-v]').dataset.v;
  if (calm()) { knobs.forEach((i) => { i.style.transform = `scaleY(${level(i)})`; }); return; }
  animate(knobs, { scaleY: (el) => [0, level(el)], duration: M.eq.ms * k(), delay: stagger(M.eq.each * k()), ease: 'outBack' });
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

/* ── Ship it: ENQUEUE → PLAY ── */

/**
 * Prepara el lanzamiento dentro de `root` (.launch): la pantalla encola la pista, cuenta y pasa a PLAY con la llama saltando al ritmo.
 * @param {HTMLElement} root Overlay .launch.
 * @param {{start: () => void, stop: () => void, burst: () => void} | null} milk Fondo shader, opcional.
 * @returns {{start: () => void, stop: () => void, time: () => number}} Control del lanzamiento.
 */
export function createLaunch(root, milk) {
  const $ = (s) => root.querySelector(s);
  const lcd = $('.l-lcd'), items = $$('.l-pl li', root), stamp = $('.l-stamp'), llama = $('.l-llama');
  let t0 = 0, tl = null, jump = null;
  const S = M.ship;

  const final = () => {
    root.classList.add('go');
    for (const e of [lcd, ...items, stamp]) { e.style.opacity = 1; e.style.transform = ''; }
    stamp.style.transform = 'rotate(-3deg)';
  };

  return {
    time: () => (t0 ? (performance.now() - t0) / 1000 : 0),
    start() {
      t0 = performance.now(); tl?.pause(); jump?.revert(); root.classList.remove('go');
      for (const e of [lcd, ...items, stamp]) { e.style.opacity = 0; e.style.transform = ''; }
      milk?.start();
      if (calm()) { final(); t0 = performance.now() - S.end * 1000; milk?.burst(); return; }
      const go = S.count[3] * 1000;
      tl = createTimeline({ defaults: { ease: 'outExpo' } })
        .add(lcd, { translateY: [-36, 0], opacity: [0, 1], duration: S.enq, ease: springOf({ stiffness: 240, damping: 16 }) }, 0)
        .add(items, { translateX: [-14, 0], opacity: [0, 1], duration: 300, delay: stagger(S.itemEach) }, 260)
        .call(() => { root.classList.add('go'); milk?.burst(); }, go)
        .add(stamp, { scale: [2.4, 1], rotate: [-12, -3], opacity: [0, 1], duration: 520, ease: springOf({ stiffness: 260, damping: 12 }) }, go + 200)
        .call(() => milk?.burst(), go + 1500)
        .call(() => milk?.burst(), go + 3000);
      jump = animate(llama, { translateY: [{ to: -54, duration: 230, ease: 'outQuad' }, { to: 0, duration: 250, ease: 'inQuad' }], delay: go, loop: S.jump, loopDelay: 200 });
    },
    stop() { tl?.pause(); jump?.revert(); milk?.stop(); t0 = 0; },
  };
}

/** Pantalla de arranque: la tarjeta cae, la barra de carga se llena y el conjunto sube. */
export function bootIn(card, bar, { onDone } = {}) {
  if (calm()) { bar.firstElementChild.style.transform = 'scaleX(1)'; onDone?.(); return; }
  animate(card, { translateY: [-300, 0], opacity: [0, 1], duration: M.boot.card, ease: springOf({ stiffness: 220, damping: 15 }) });
  animate(bar.firstElementChild, { scaleX: [0, 1], duration: M.boot.bar, delay: 300, ease: 'inOutQuad', onComplete: onDone });
}
