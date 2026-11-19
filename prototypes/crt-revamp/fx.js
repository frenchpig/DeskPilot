/* Coreografía de la piel CRT con anime.js v4: encendido del tubo, entradas escalonadas, golpe de glitch real (filtro SVG) y texto «descifrado». */
import { animate, createTimeline, stagger, spring } from 'anime';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const calm = () => document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const subtle = () => document.body.dataset.motion === 'subtle';
const k = () => (subtle() ? 0.5 : 1);

const GLYPHS = '█▓▒░▌▐╪╫#%&@01';

/** Descifra `el` hasta `text`: cada letra pasa por basura de fósforo antes de fijarse. */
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

/** Entrada escalonada desde la izquierda: filas, tarjetas, mensajes. */
export function staggerIn(targets, { from = -14, axis = 'translateX', each = 45, ms = 480 } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], [axis]: [from, 0], duration: ms * k(), delay: stagger(each * k()), ease: 'outExpo' });
}

/** Rebote elástico para la mascota y los chips al cambiar de estado. */
export function pop(el, scale = 1.28) {
  if (calm()) return;
  animate(el, { scale: [scale, 1], rotate: [stagger([-6, 6]), 0], duration: 750, ease: spring({ stiffness: 260, damping: 9 }) });
}

/** Cuenta animada de 0 a `to` con sufijo; ideal para porcentajes del inspector. */
export function countUp(el, to, suffix = ' %') {
  if (calm()) { el.textContent = to + suffix; return; }
  const o = { v: 0 };
  animate(o, { v: to, duration: 900, ease: 'outExpo', onUpdate: () => { el.textContent = Math.round(o.v) + suffix; } });
}

/** Llena una barra de bloques de 0 a `fill` de `of`. */
export function fillBlocks(el, fill, of, render) {
  if (calm()) { render(el, fill, of); return; }
  const o = { v: 0 };
  animate(o, { v: fill, duration: 800, ease: 'outCubic', onUpdate: () => render(el, Math.round(o.v), of) });
}

/** Encendido del tubo: la imagen es una línea que se abre, luego entra cada región con su propio ritmo. */
export function powerOn(app, screen) {
  if (calm()) return;
  screen?.pulse(420);
  createTimeline({ defaults: { ease: 'outExpo' } })
    .add(app, { scaleY: [0.004, 1], scaleX: [0.55, 1], duration: 620, ease: 'outQuart' })
    .add('.rail .ico', { opacity: [0, 1], translateY: [-16, 0], duration: 500, delay: stagger(50) }, 380)
    .add('.tree .row, .tree .proj, .tree .sec', { opacity: [0, 1], translateX: [-18, 0], duration: 460, delay: stagger(22) }, 460)
    .add('.center .head, .center .recent, .center .col > *', { opacity: [0, 1], translateY: [10, 0], duration: 520, delay: stagger(55) }, 560)
    .add('.side .card', { opacity: [0, 1], translateX: [22, 0], duration: 520, delay: stagger(70) }, 640)
    .add('.status', { opacity: [0, 1], duration: 400 }, 900);
}

/** Cambio de vista: colapso horizontal breve del centro y entrada del contenido nuevo. */
export function viewSwap(app, screen) {
  if (calm()) return;
  screen?.pulse(240);
  animate('.center', { scaleY: [0.985, 1], opacity: [0.35, 1], duration: 420, ease: 'outQuart' });
  staggerIn('.feed .col > *', { from: 12, axis: 'translateY', each: 40, ms: 420 });
}

/** Aparición de la tarjeta de permiso: cae con muelle y su borde se enciende. */
export function permitIn(card) {
  if (calm()) return;
  animate(card, { translateY: [-26, 0], scale: [0.94, 1], opacity: [0, 1], duration: 900, ease: spring({ stiffness: 190, damping: 13 }) });
}

/**
 * Golpe de error sobre el tubo: tearing real con feDisplacementMap, ghosts rojo/cian con feOffset y sacudida del chasis.
 * Sin picos de brillo: solo deformación, color y movimiento.
 */
export function errorBurst(app, tube, screen) {
  if (calm()) return;
  const disp = $('#gd'), turb = $('#gt'), r = $('#go-r'), c = $('#go-c');
  const o = { d: 0, off: 0, g: 0, seed: 1 };
  app.style.filter = 'url(#glitch)';
  const apply = () => {
    disp.setAttribute('scale', o.d.toFixed(1)); r.setAttribute('dx', o.off.toFixed(1)); c.setAttribute('dx', (-o.off).toFixed(1));
    turb.setAttribute('seed', String(Math.floor(o.seed))); if (screen) screen.uniforms.glitch.value = o.g;
  };
  animate(o, {
    d: [{ to: 110, duration: 90, ease: 'outQuad' }, { to: 22, duration: 160 }, { to: 76, duration: 120 }, { to: 0, duration: 520, ease: 'outExpo' }],
    off: [{ to: 16, duration: 90 }, { to: -9, duration: 160 }, { to: 12, duration: 120 }, { to: 0, duration: 520, ease: 'outExpo' }],
    g: [{ to: 1, duration: 90 }, { to: 0.5, duration: 280 }, { to: 0, duration: 520 }],
    seed: [1, 400], duration: 890, ease: 'linear',
    onUpdate: apply,
    onComplete: () => { app.style.filter = ''; if (screen) screen.uniforms.glitch.value = 0; },
  });
  animate(tube, { translateX: [{ to: -9, duration: 50 }, { to: 11, duration: 60 }, { to: -6, duration: 70 }, { to: 4, duration: 90 }, { to: 0, duration: 200 }], translateY: [{ to: 3, duration: 80 }, { to: -2, duration: 100 }, { to: 0, duration: 200 }], ease: 'outQuad' });
}

/** Alerta persistente del tubo: los bordes respiran en rojo mientras dura el error. */
export function alertTo(screen, v) {
  if (!screen) return;
  const o = { a: screen.uniforms.alert.value };
  animate(o, { a: v, duration: calm() ? 1 : 800, ease: 'outQuad', onUpdate: () => { screen.uniforms.alert.value = o.a; } });
}

/** Globo de la mascota: se escribe «descifrado» y se retira solo. */
export function say(bubble, text, hold = 3600) {
  bubble.hidden = false; bubble.style.opacity = 1;
  scramble(bubble, text, 420);
  if (!calm()) animate(bubble, { scale: [0.6, 1], translateX: [-10, 0], duration: 600, ease: spring({ stiffness: 240, damping: 12 }) });
  clearTimeout(say.t);
  say.t = setTimeout(() => { animate(bubble, { opacity: 0, duration: 400, onComplete: () => { bubble.hidden = true; } }); }, hold);
}

/** Cuenta atrás grande de Ship it con golpe de escala. */
export function slam(el, text) {
  el.textContent = text;
  if (!calm()) animate(el, { scale: [2.2, 1], opacity: [0, 1], duration: 520, ease: 'outBack' });
}
