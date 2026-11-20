/* Coreografía de la piel TUI con anime.js v4: solo transform y opacity en pasos de celda; tiempos y curvas en motion.config.js. */
import { animate, createTimeline } from 'anime';
import { calm, k, CELL, motion as M, springOf } from './motion.config.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const GLYPHS = '░▒▓█▌▐▄▀■□0123456789ABCDEF┼╬╪╫';
const FADE_STEPS = 5;

/** Descifra `el` hasta `text`: cada letra pasa por celdas basura antes de fijarse. */
export function scramble(el, text, ms = M.scramble.ms) {
  if (calm()) { el.textContent = text; return; }
  const o = { p: 0 };
  animate(o, {
    p: 1, duration: ms, ease: 'linear',
    onUpdate: () => {
      const fixed = Math.floor(o.p * text.length);
      el.textContent = text.slice(0, fixed) + [...text.slice(fixed)].map((c) => (c === ' ' || c === '\n' ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join('');
    },
    onComplete: () => { el.textContent = text; },
  });
}

/** Entrada escalonada en pasos: la opacidad sube en escalones discretos y el elemento avanza una celda, como una línea que se repinta. */
export function staggerIn(targets, { each = M.stagger.each, ms = M.stagger.ms } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  for (const [i, el] of els.entries()) {
    const o = { p: 0 };
    animate(o, {
      p: 1, duration: ms * k(), delay: i * each * k(), ease: 'linear',
      onBegin: () => { el.style.opacity = '0'; },
      onUpdate: () => {
        const q = Math.ceil(o.p * FADE_STEPS) / FADE_STEPS;
        el.style.opacity = String(q);
        el.style.transform = `translateX(${((q - 1) * CELL * 2).toFixed(1)}px)`;
      },
      onComplete: () => { el.style.opacity = ''; el.style.transform = ''; },
    });
  }
}

/** Salto de una celda y vuelta para la mascota y los chips al cambiar de estado. */
export function pop(el) {
  if (calm()) return;
  const p = M.pop;
  animate(el, { translateY: [{ to: p.lift, duration: p.up }, { to: 0, duration: p.down, ease: springOf(p.spring) }] });
}

/** Cuenta animada de 0 a `to` con sufijo; ideal para porcentajes del inspector. */
export function countUp(el, to, suffix = ' %') {
  if (calm()) { el.textContent = to + suffix; return; }
  const o = { v: 0 };
  animate(o, { v: to, duration: M.count.ms, ease: M.count.ease, onUpdate: () => { el.textContent = Math.round(o.v) + suffix; } });
}

/** Llena una barra de bloques de 0 a `fill` (0..1) animando la fracción. */
export function fillBlocks(el, fill, of, render) {
  if (calm()) { render(el, fill, of); return; }
  const o = { v: 0 };
  animate(o, { v: fill, duration: M.fill.ms, ease: M.fill.ease, onUpdate: () => render(el, o.v, of) });
}

/** Arranque: el primer fotograma se repinta celda a celda y luego cada región se rellena a su ritmo. */
export function powerOn(app, screen) {
  if (calm()) return;
  const P = M.powerOn;
  const region = (sel, [at, each, ms]) => [() => staggerIn(sel, { each, ms }), at];
  screen?.wipe(null, P.wipe);
  const tl = createTimeline({ defaults: { ease: 'linear' } });
  for (const [sel, cfg] of [
    ['[data-region="rail"] > button', P.rail],
    ['[data-region="tree"] [data-role="row"], [data-region="tree"] [data-role="proj"], [data-region="tree"] [data-role="sec"]', P.tree],
    ['[data-region="center"] [data-role="head"], [data-region="center"] [data-role="recent"], [data-region="center"] [data-role="col"] > *', P.center],
    ['[data-region="side"] [data-role="card"]', P.side],
    ['[data-region="status"] > *', P.status],
  ]) tl.call(...region(sel, cfg));
}

/** Cambio de vista: el centro se repinta celda a celda y el contenido nuevo entra por líneas. */
export function viewSwap(screen) {
  if (calm()) return;
  const r = $('[data-region="center"]')?.getBoundingClientRect();
  screen?.wipe(r, M.view.wipe);
  staggerIn('[data-region="center"] > [data-view]:not([hidden]) [data-role="col"] > *, [data-region="center"] > [data-view]:not([hidden]) [data-role="viewbody"] > *', { each: M.view.each, ms: M.view.ms });
}

/** Aparición de la tarjeta de permiso: baja dos celdas con muelle mientras se hace opaca. */
export function permitIn(card) {
  if (calm()) return;
  const P = M.permit;
  animate(card, { translateY: [-P.drop, 0], opacity: [0, 1], duration: P.ms, ease: springOf(P.spring) });
}

/**
 * Golpe de error: destello rojo de celdas (shader), sacudida de una celda del encabezado y la ventana, y vídeo inverso rojo por clase.
 * Sin filtros ni picos de brillo.
 */
export function errorBurst(app, win, screen) {
  if (calm()) return;
  const E = M.error;
  screen?.pulse(E.pulse);
  if (screen) {
    screen.uniforms.glitch.value = 1;
    animate(screen.uniforms.glitch, { value: E.glitch });
  }
  const h = $('[data-region="center"] [data-role="head"]');
  if (h) animate(h, { translateX: E.head, ease: 'linear' });
  animate(win, { translateX: E.winX, translateY: E.winY, ease: 'linear' });
  app.classList.add('hit'); setTimeout(() => app.classList.remove('hit'), E.hit);
}

/** Alerta persistente: los bordes de la ventana dejan celdas rojas parpadeando mientras dura el error. */
export function alertTo(screen, v) {
  if (!screen) return;
  const o = { a: screen.uniforms.alert.value };
  animate(o, { a: v, duration: calm() ? 1 : M.alert.ms, ease: 'linear', onUpdate: () => { screen.uniforms.alert.value = o.a; } });
}

/** Globo de la mascota: se escribe descifrado y se retira solo. */
export function say(bubble, text, hold = M.bubble.hold) {
  const B = M.bubble;
  bubble.hidden = false; bubble.style.opacity = 1;
  scramble(bubble, text, M.scramble.say);
  if (!calm()) animate(bubble, { translateX: [-CELL * 2, 0], duration: B.in, ease: springOf(B.spring) });
  clearTimeout(say.t);
  say.t = setTimeout(() => { animate(bubble, { opacity: 0, duration: B.out, onComplete: () => { bubble.hidden = true; } }); }, hold);
}

/** Cuenta atrás grande de Ship it: el dígito cae desde arriba y se fija con un rebote. */
export function slam(el, text) {
  el.textContent = text;
  const S = M.slam;
  if (!calm()) animate(el, { translateY: [S.from, 0], opacity: [0, 1], duration: S.ms, ease: springOf(S.spring) });
}
