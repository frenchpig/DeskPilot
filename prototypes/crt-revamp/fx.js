/* Coreografía de la piel CRT con anime.js v4: encendido del tubo, entradas escalonadas, golpe de glitch (shader + sacudida) y texto «descifrado». Solo transform y opacity; tiempos en motion.config.js. */
import { animate, createTimeline, stagger } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const GLYPHS = '█▓▒░▌▐╪╫#%&@01';

/** Descifra `el` hasta `text`: cada letra pasa por basura de fósforo antes de fijarse. */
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

/** Entrada escalonada desde la izquierda: filas, tarjetas, mensajes. */
export function staggerIn(targets, { from = M.stagger.from, axis = 'translateX', each = M.stagger.each, ms = M.stagger.ms } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], [axis]: [from, 0], duration: ms * k(), delay: stagger(each * k()), ease: M.stagger.ease });
}

/** Rebote elástico para la mascota y los chips al cambiar de estado. */
export function pop(el, scale = M.pop.scale) {
  if (calm()) return;
  const p = M.pop;
  animate(el, { scale: [scale, 1], rotate: [stagger([-p.tilt, p.tilt]), 0], duration: p.ms, ease: springOf(p.spring) });
}

/** Cuenta animada de 0 a `to` con sufijo; ideal para porcentajes del inspector. */
export function countUp(el, to, suffix = ' %') {
  if (calm()) { el.textContent = to + suffix; return; }
  const o = { v: 0 };
  animate(o, { v: to, duration: M.count.ms, ease: M.count.ease, onUpdate: () => { el.textContent = Math.round(o.v) + suffix; } });
}

/** Llena una barra de bloques de 0 a `fill` de `of`. */
export function fillBlocks(el, fill, of, render) {
  if (calm()) { render(el, fill, of); return; }
  const o = { v: 0 };
  animate(o, { v: fill, duration: M.fill.ms, ease: M.fill.ease, onUpdate: () => render(el, Math.round(o.v), of) });
}

/** Encendido del tubo: la imagen es una línea que se abre, luego entra cada región con su propio ritmo. */
export function powerOn(app, screen) {
  if (calm()) return;
  const P = M.powerOn;
  screen?.pulse(P.pulse);
  createTimeline({ defaults: { ease: 'outExpo' } })
    .add(app, { scaleY: [P.tube.y, 1], scaleX: [P.tube.x, 1], duration: P.tube.ms, ease: P.tube.ease })
    .add('[data-region="rail"] > button', { opacity: [0, 1], translateY: [P.rail.y, 0], duration: P.rail.ms, delay: stagger(P.rail.each) }, P.rail.at)
    .add('[data-slot="tree-body"] [data-role="row"], [data-slot="tree-body"] [data-role="proj"], [data-slot="tree-body"] [data-role="sec"]', { opacity: [0, 1], translateX: [P.tree.x, 0], duration: P.tree.ms, delay: stagger(P.tree.each) }, P.tree.at)
    .add('[data-region="center"] [data-role="head"], [data-region="center"] [data-role="recent"], [data-role="col"] > *', { opacity: [0, 1], translateY: [P.center.y, 0], duration: P.center.ms, delay: stagger(P.center.each) }, P.center.at)
    .add('[data-role="side-body"] [data-role="card"]', { opacity: [0, 1], translateX: [P.side.x, 0], duration: P.side.ms, delay: stagger(P.side.each) }, P.side.at)
    .add('[data-region="status"]', { opacity: [0, 1], duration: P.status.ms }, P.status.at);
}

/** Cambio de vista: colapso breve del centro y entrada del contenido nuevo. */
export function viewSwap(app, screen) {
  if (calm()) return;
  const V = M.view;
  screen?.pulse(V.pulse);
  animate('[data-region="center"]', { scaleY: [V.scale, 1], opacity: [V.dim, 1], duration: V.ms, ease: 'outQuart' });
  staggerIn('[data-role="col"] > *',{ from: V.rise, axis: 'translateY', each: V.each, ms: V.itemMs });
}

/** Aparición de la tarjeta de permiso: cae con muelle. */
export function permitIn(card) {
  if (calm()) return;
  const P = M.permit;
  animate(card, { translateY: [P.y, 0], scale: [P.scale, 1], opacity: [0, 1], duration: P.ms, ease: springOf(P.spring) });
}

/**
 * Golpe de error sobre el tubo: glitch del shader (celdas RGB desplazadas), sacudida del chasis y un apretón de escala.
 * Sin filtros ni picos de brillo.
 */
export function errorBurst(app, tube, screen) {
  if (calm()) return;
  const E = M.error;
  if (screen) {
    screen.uniforms.glitch.value = 1;
    animate(screen.uniforms.glitch, { value: E.glitch });
  }
  animate(tube, { translateX: E.shakeX, translateY: E.shakeY, scaleX: E.squeeze, ease: E.ease });
}

/** Alerta persistente del tubo: los bordes respiran en rojo mientras dura el error. */
export function alertTo(screen, v) {
  if (!screen) return;
  const o = { a: screen.uniforms.alert.value };
  animate(o, { a: v, duration: calm() ? 1 : M.alert.ms, ease: M.alert.ease, onUpdate: () => { screen.uniforms.alert.value = o.a; } });
}

/** Globo de la mascota: se escribe «descifrado» y se retira solo. */
export function say(bubble, text, hold = M.bubble.hold) {
  const B = M.bubble;
  bubble.hidden = false; bubble.style.opacity = 1;
  scramble(bubble, text, M.scramble.say);
  if (!calm()) animate(bubble, { scale: [B.scale, 1], translateX: [B.x, 0], duration: B.in, ease: springOf(B.spring) });
  clearTimeout(say.t);
  say.t = setTimeout(() => { animate(bubble, { opacity: 0, duration: B.out, onComplete: () => { bubble.hidden = true; } }); }, hold);
}

/** Cuenta atrás grande de Ship it con golpe de escala. */
export function slam(el, text) {
  el.textContent = text;
  const S = M.slam;
  if (!calm()) animate(el, { scale: [S.scale, 1], opacity: [0, 1], duration: S.ms, ease: S.ease });
}
