/* Coreografía de la piel Expediente con anime.js v4: solo transform y opacity; tiempos y curvas en motion.config.js. */
import { animate, createTimeline, stagger } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const GLYPHS = '¿?!·:;§†‡¶ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';

/** Descifra `el` hasta `text`: cada letra pasa por signos de pregunta y mayúsculas antes de fijarse. */
export function scramble(el, text, ms = M.scramble.ms) {
  if (calm()) { el.textContent = text; return; }
  const o = { p: 0 };
  animate(o, {
    p: 1, duration: ms * k(), ease: 'linear',
    onUpdate: () => {
      const fixed = Math.floor(o.p * text.length);
      el.textContent = text.slice(0, fixed) + [...text.slice(fixed)].map((c) => (/\s/.test(c) ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join('');
    },
    onComplete: () => { el.textContent = text; },
  });
}

/** Entrada escalonada: cada elemento sube unos píxeles mientras aparece, como una hoja que se posa. */
export function staggerIn(targets, { each = M.stagger.each, ms = M.stagger.ms } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], translateY: [M.stagger.rise, 0], duration: ms * k(), delay: stagger(each * k()), ease: M.stagger.ease });
}

/** Salto con rebote para la mascota al cambiar de estado. */
export function pop(el) {
  if (calm()) return;
  const p = M.pop;
  animate(el, { translateY: [{ to: p.lift, duration: p.up }, { to: 0, duration: p.down, ease: springOf(p.spring) }], rotate: [{ to: -p.tilt, duration: p.up }, { to: 0, duration: p.down, ease: springOf(p.spring) }] });
}

/** Cuenta animada de 0 a `to` con sufijo. */
export function countUp(el, to, suffix = ' %') {
  if (calm()) { el.textContent = to + suffix; return; }
  const o = { v: 0 };
  animate(o, { v: to, duration: M.count.ms * k(), ease: M.count.ease, onUpdate: () => { el.textContent = Math.round(o.v) + suffix; } });
}

/** Llena un medidor (`<i>` interior) con scaleX hasta `ratio` (0..1). */
export function fillGauge(el, ratio) {
  const bar = $('i', el); if (!bar) return;
  if (calm()) { bar.style.transform = `scaleX(${ratio})`; return; }
  animate(bar, { scaleX: [0, ratio], duration: M.gauge.ms * k(), ease: M.gauge.ease });
}

/** Arranque: cada región se posa por turnos, de la cabecera al estado. */
export function powerOn(app) {
  if (calm()) return;
  const P = M.powerOn, tl = createTimeline();
  for (const [sel, [at, each, ms]] of [
    ['[data-region="rail"] .ico', P.rail], ['[data-region="tree"] [data-role="row"], [data-region="tree"] [data-role="proj"]', P.tree],
    ['[data-region="center"] [data-role="head"], [data-region="center"] [data-role="col"] > *', P.center], ['[data-region="side"] [data-role="card"]', P.side], ['[data-region="status"] > *', P.status],
  ]) tl.call(() => staggerIn(sel, { each, ms }), at);
  animate(app, { opacity: [0, 1], duration: P.head[2] * k(), ease: 'outCubic' });
}

/** Pasar página: la vista ya cambió bajo una hoja de papel que se retira con scaleX (el contrato cambia la vista al instante). */
export function pageReveal(sheet) {
  if (calm()) return;
  sheet.style.display = 'block';
  animate(sheet, { scaleX: [1, 0], duration: M.page.reveal * k(), ease: M.page.ease, onComplete: () => { sheet.style.display = 'none'; } });
}

/** Entrada del permiso: la hoja baja con muelle. */
export function permitIn(el) {
  if (calm()) return;
  const P = M.permit;
  animate(el, { translateY: [P.y, 0], rotate: [P.tilt, 0], opacity: [0, 1], duration: P.ms, ease: springOf(P.spring) });
}

/** Viñeta de error: opacidad del velo rojo hacia `to` (0 o 1). */
export function tintTo(el, to) {
  if (calm()) { el.style.opacity = String(to); return; }
  animate(el, { opacity: to * M.error.tint.peak, duration: to ? M.error.tint.in : M.error.tint.out, ease: 'outCubic' });
}

/** Sacudida de pantalla y sello al caer una tirada crítica fallida. */
export function errorBurst(win, stamp) {
  if (calm()) return;
  animate(win, { translateX: M.error.shake });
  if (stamp) animate(stamp, { scale: [M.error.stamp.scale, 1], opacity: [0, 1], duration: M.error.stamp.ms, ease: springOf(M.error.stamp.spring) });
}

/** Globo de la mascota con un comentario breve; se retira solo. */
export function say(el, text) {
  if (!text) return;
  el.textContent = text; el.hidden = false;
  clearTimeout(say.t);
  if (!calm()) animate(el, { opacity: [0, 1], translateX: [M.bubble.x, 0], duration: M.bubble.in * k(), ease: springOf(M.bubble.spring) });
  say.t = setTimeout(() => {
    if (calm()) { el.hidden = true; return; }
    animate(el, { opacity: 0, duration: M.bubble.out, onComplete: () => { el.hidden = true; } });
  }, M.bubble.hold);
}

/** Voz interior: el globo cambia de texto con un fundido y un leve ascenso. */
export function voiceSwap(el, apply) {
  if (calm()) { apply(); return; }
  animate(el, { opacity: 0, translateY: -M.voice.y, duration: M.voice.out * k(), ease: 'inCubic', onComplete: () => {
    apply();
    animate(el, { opacity: [0, 1], translateY: [M.voice.y, 0], duration: M.voice.in * k(), ease: 'outCubic' });
  } });
}

/** Sello que cae sobre el papel: escala grande a 1 con giro y rebote. */
export function stampDown(el, rotate = M.stamp.rotate) {
  el.style.opacity = '1';
  if (calm()) { el.style.transform = `rotate(${rotate}deg)`; return; }
  animate(el, { scale: [M.stamp.scale, 1], rotate: [rotate * 2.2, rotate], opacity: [0, 1], duration: M.stamp.ms * 2, ease: springOf(M.stamp.spring) });
}

/** Número que entra golpeando desde arriba. */
export function slam(el, text) {
  el.textContent = text;
  if (calm()) return;
  animate(el, { translateY: [M.slam.from, 0], opacity: [0, 1], duration: M.slam.ms, ease: springOf(M.slam.spring) });
}
