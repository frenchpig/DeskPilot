/* Coreografía de la piel TUI con anime.js v4: todo ocurre en pasos de celda (redibujado, texto descifrado, sacudida de una celda) y nunca altera el brillo. */
import { animate, createTimeline, stagger, spring } from 'anime';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const calm = () => document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);
const CELL = 8.4;

const GLYPHS = '░▒▓█▌▐▄▀■□0123456789ABCDEF┼╬╪╫';

/** Descifra `el` hasta `text`: cada letra pasa por celdas basura antes de fijarse. */
export function scramble(el, text, ms = 700) {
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

/** Entrada escalonada en pasos de celda: cada elemento se barre de izquierda a derecha como una línea que se pinta. */
export function staggerIn(targets, { each = 40, ms = 360 } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  for (const [i, el] of els.entries()) {
    const o = { p: 0 };
    animate(o, {
      p: 1, duration: ms * k(), delay: i * each * k(), ease: 'linear',
      onBegin: () => { el.style.clipPath = 'inset(0 100% 0 0)'; },
      onUpdate: () => { el.style.clipPath = `inset(0 ${(100 - Math.ceil(o.p * 24) / 24 * 100).toFixed(1)}% 0 0)`; },
      onComplete: () => { el.style.clipPath = ''; },
    });
  }
}

/** Salto de una celda y vuelta para la mascota y los chips al cambiar de estado. */
export function pop(el) {
  if (calm()) return;
  animate(el, { translateY: [{ to: -6, duration: 90 }, { to: 0, duration: 520, ease: spring({ stiffness: 320, damping: 10 }) }] });
}

/** Cuenta animada de 0 a `to` con sufijo; ideal para porcentajes del inspector. */
export function countUp(el, to, suffix = ' %') {
  if (calm()) { el.textContent = to + suffix; return; }
  const o = { v: 0 };
  animate(o, { v: to, duration: 900, ease: 'outExpo', onUpdate: () => { el.textContent = Math.round(o.v) + suffix; } });
}

/** Llena una barra de bloques de 0 a `fill` (0..1) animando la fracción. */
export function fillBlocks(el, fill, of, render) {
  if (calm()) { render(el, fill, of); return; }
  const o = { v: 0 };
  animate(o, { v: fill, duration: 800, ease: 'outCubic', onUpdate: () => render(el, o.v, of) });
}

/** Arranque: el primer fotograma se repinta celda a celda y luego cada región se rellena a su ritmo. */
export function powerOn(app, screen) {
  if (calm()) return;
  screen?.wipe(null, 900);
  createTimeline({ defaults: { ease: 'linear' } })
    .call(() => staggerIn('.rail .ico', { each: 40, ms: 300 }), 250)
    .call(() => staggerIn('.tree .row, .tree .proj, .tree .sec', { each: 24, ms: 300 }), 350)
    .call(() => staggerIn('.center .head, .center .recent, .center .col > *', { each: 70, ms: 360 }), 450)
    .call(() => staggerIn('.side .card', { each: 80, ms: 360 }), 600)
    .call(() => staggerIn('.status > *', { each: 40, ms: 260 }), 750);
}

/** Cambio de vista: el centro se repinta celda a celda y el contenido nuevo entra por líneas. */
export function viewSwap(screen) {
  if (calm()) return;
  const r = $('.center')?.getBoundingClientRect();
  screen?.wipe(r, 420);
  staggerIn('.feed .col > *', { each: 40, ms: 300 });
}

/** Aparición de la tarjeta de permiso: baja una celda y su borde doble parpadea una vez. */
export function permitIn(card) {
  if (calm()) return;
  animate(card, { translateY: [-CELL * 2, 0], opacity: [0, 1], duration: 700, ease: spring({ stiffness: 240, damping: 14 }) });
}

/**
 * Golpe de error: destello rojo de celdas, barras de corrupción, sacudida de una celda y los bloques pasan a vídeo inverso rojo.
 * Sin filtros ni picos de brillo: solo celdas que cambian.
 */
export function errorBurst(app, win, screen) {
  if (calm()) return;
  screen?.pulse(700);
  if (screen) {
    screen.uniforms.glitch.value = 1;
    animate(screen.uniforms.glitch, { value: [{ to: 1, duration: 160 }, { to: 0.4, duration: 260 }, { to: 0, duration: 500, ease: 'outQuad' }] });
  }
  const h = $('.center .head');
  if (h) animate(h, { translateX: [{ to: -CELL, duration: 50 }, { to: CELL, duration: 60 }, { to: -CELL, duration: 60 }, { to: 0, duration: 80 }], ease: 'linear' });
  animate(win, { translateX: [{ to: CELL, duration: 50 }, { to: -CELL, duration: 60 }, { to: CELL, duration: 60 }, { to: 0, duration: 120 }], translateY: [{ to: -2, duration: 70 }, { to: 3, duration: 70 }, { to: 0, duration: 120 }], ease: 'linear' });
  app.classList.add('hit'); setTimeout(() => app.classList.remove('hit'), 420);
}

/** Alerta persistente: los bordes de la ventana dejan celdas rojas parpadeando mientras dura el error. */
export function alertTo(screen, v) {
  if (!screen) return;
  const o = { a: screen.uniforms.alert.value };
  animate(o, { a: v, duration: calm() ? 1 : 600, ease: 'linear', onUpdate: () => { screen.uniforms.alert.value = o.a; } });
}

/** Globo de la mascota: se escribe descifrado y se retira solo. */
export function say(bubble, text, hold = 3600) {
  bubble.hidden = false; bubble.style.opacity = 1;
  scramble(bubble, text, 380);
  if (!calm()) animate(bubble, { translateX: [-CELL * 2, 0], duration: 500, ease: spring({ stiffness: 260, damping: 14 }) });
  clearTimeout(say.t);
  say.t = setTimeout(() => { animate(bubble, { opacity: 0, duration: 300, onComplete: () => { bubble.hidden = true; } }); }, hold);
}

/** Cuenta atrás grande de Ship it: el dígito cae desde arriba y se fija con un rebote. */
export function slam(el, text) {
  el.textContent = text;
  if (!calm()) animate(el, { translateY: [-30, 0], opacity: [0, 1], duration: 520, ease: spring({ stiffness: 300, damping: 11 }) });
}
