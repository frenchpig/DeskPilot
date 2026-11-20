/* Mascotas de Gurú en SVG de píxel plano, con personalidad: Boing (la bola del Amiga), Disquete y Puntero. Cada una es un personaje en capas (aura de copper y halo en tamaño grande, sombra, cuerpo que respira, cara con ojos que siguen al ratón, párpados, cejas, bocas por ánimo, accesorios y pies). El nombre del Guru Meditation viene del Joyboard (sentarse quieto como un gurú): en reposo meditan con halo y ojos entornados.
   Estado = data-mood en el <svg> (running | waiting | idle | error); las poses y bucles viven en guru.css con solo transform/opacity. Aquí: dibujo, cambio de ánimo con anticipación y asentamiento (anime.js), mirada, parpadeo y reacción a hover/clic. */
import { animate } from 'anime';
import { calm, motion as M, springOf } from './motion.config.js';

const W = '#ffffff', K = '#000000', O = '#ff8800', R = '#ff0000';
let uid = 0, current = 'idle';

/** Cara: ojos con pupila y párpado, ojos en X, cejas, cinco bocas (una por ánimo y la de alegría) y mejillas (solo tamaño grande). */
function face(cx, cy, { sp = 10, w = 14, h = 16, my = 15, bw = 12 } = {}) {
  const eye = (x) => `<g transform="translate(${x} 0)"><rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" fill="${W}" stroke="${K}" stroke-width="2"/><g class="m-pupil"><rect x="-3" y="-4" width="6" height="8" fill="${K}"/><rect x="-2" y="-3" width="2" height="2" fill="${W}"/></g><rect class="m-lid" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" fill="${K}"/></g>`;
  const xeye = (x) => `<path transform="translate(${x} 0)" d="M-5 -5l10 10M5 -5l-10 10" fill="none" stroke="${K}" stroke-width="3.5"/>`;
  return `<g transform="translate(${cx} ${cy})"><g class="m-face">
    <g class="m-eyes">${eye(-sp)}${eye(sp)}</g><g class="m-xeyes">${xeye(-sp)}${xeye(sp)}</g>
    <rect class="m-brow m-bl" x="${-sp - bw / 2}" y="${-h / 2 - 7}" width="${bw}" height="3" fill="${K}"/><rect class="m-brow m-br" x="${sp - bw / 2}" y="${-h / 2 - 7}" width="${bw}" height="3" fill="${K}"/>
    <g transform="translate(0 ${my})" fill="none" stroke="${K}" stroke-width="2.5">
      <path class="m-mo m-mo-run" d="M-6 -2v3h12v-3"/><rect class="m-mo m-mo-wait" x="-3" y="-3" width="6" height="7"/><path class="m-mo m-mo-idle" d="M-3 1h6"/><path class="m-mo m-mo-err" d="M-8 3l4-5 4 5 4-5 4 5"/><path class="m-mo m-mo-joy" d="M-8 -3h16v3l-3 5h-10l-3-5z" fill="${K}"/>
    </g>
    <g class="m-big" fill="${O}"><rect x="${-sp - w / 2 - 1}" y="${h / 2 + 1}" width="6" height="3"/><rect x="${sp + w / 2 - 5}" y="${h / 2 + 1}" width="6" height="3"/></g>
  </g></g>`;
}

/** Accesorios compartidos: líneas de velocidad, «?», Z, gota de sudor, estrellas mareadas y destellos. */
const PROPS = `
  <g class="m-speed" fill="none" stroke="${W}" stroke-width="4"><path d="M2 40h14"/><path d="M0 54h22"/><path d="M4 68h12"/></g>
  <g class="m-q"><rect x="76" y="4" width="20" height="6" fill="${W}" stroke="${K}" stroke-width="2"/><rect x="88" y="10" width="8" height="10" fill="${W}" stroke="${K}" stroke-width="2"/><rect x="78" y="20" width="10" height="6" fill="${W}" stroke="${K}" stroke-width="2"/><rect x="78" y="32" width="8" height="8" fill="${W}" stroke="${K}" stroke-width="2"/></g>
  <g class="m-z" font-family="VT323, monospace" fill="${W}" stroke="${K}" stroke-width="2" paint-order="stroke"><text x="72" y="26" font-size="30">Z</text><text x="86" y="10" font-size="20">z</text></g>
  <g class="m-sweat"><path d="M80 22l5 8a5 5 0 1 1-10 0z" fill="${W}" stroke="${K}" stroke-width="2"/></g>
  <g class="m-dizzy"><rect x="68" y="10" width="6" height="6" fill="${O}"/><rect x="26" y="10" width="6" height="6" fill="${W}"/><rect x="47" y="-10" width="6" height="6" fill="${O}"/><rect x="47" y="30" width="6" height="6" fill="${W}"/></g>
  <g class="m-spark">${[[12, 24], [88, 44], [18, 72]].map(([x, y], i) => `<g transform="translate(${x} ${y})"><path class="m-sp" d="M-1 -5h2v4h4v2h-4v4h-2v-4h-4v-2h4z" fill="${i % 2 ? O : W}"/></g>`).join('')}</g>`;

/** Aura de barras copper detrás del personaje (solo tamaño grande). */
const AURA = `<g class="m-aura m-big">${[34, 42, 50, 58, 66].map((y, i) => `<rect x="-16" y="${y}" width="132" height="5" fill="${i % 2 ? W : O}"/>`).join('')}</g>`;
const GFRAME = `<rect class="m-gframe m-big" x="-14" y="-10" width="128" height="122" fill="none" stroke="${R}" stroke-width="3"/>`;
const halo = (cx, cy) => `<ellipse class="m-halo m-big" cx="${cx}" cy="${cy}" rx="22" ry="5" fill="none" stroke="${O}" stroke-width="3"/>`;

/** Bola Boing: esfera roja y blanca con cara y pies; las franjas se desplazan bajo un recorte circular para rodar. */
function boing() {
  const id = `gb${uid++}`;
  const stripes = (dx) => `<g transform="translate(${dx} 0)">${Array.from({ length: 8 }, (_, i) => `<rect x="${-8 + i * 17}" y="-4" width="17" height="110" fill="${i % 2 ? W : R}" transform="skewX(-14)"/>`).join('')}</g>`;
  return `
    <defs><clipPath id="${id}t"><rect x="0" y="0" width="100" height="49"/></clipPath><clipPath id="${id}b"><rect x="0" y="49" width="100" height="60"/></clipPath><clipPath id="${id}c"><circle cx="50" cy="48" r="34"/></clipPath></defs>
    ${AURA}${GFRAME}
    <ellipse class="m-shadow" cx="52" cy="93" rx="30" ry="5" fill="${K}" opacity=".55"/>
    <g class="m-pose"><g class="m-breathe"><g class="m-body">
      <g class="m-ball">
        <g clip-path="url(#${id}c)"><g class="m-roll"><g clip-path="url(#${id}t)">${stripes(0)}</g><g clip-path="url(#${id}b)">${stripes(17)}</g></g></g>
        <circle cx="50" cy="48" r="34" fill="none" stroke="${K}" stroke-width="3"/>
        ${face(50, 48)}
      </g>
      <rect class="m-foot m-fl" x="33" y="80" width="13" height="7" fill="${K}" stroke="${W}" stroke-width="1.5"/><rect class="m-foot m-fr" x="54" y="80" width="13" height="7" fill="${K}" stroke="${W}" stroke-width="1.5"/>
    </g></g></g>
    ${halo(50, 6)}${PROPS}`;
}

/** Disquete de 3,5": cara en la etiqueta, obturador que se abre como gorro, LED, datos que salen y humo cuando falla. */
function disk() {
  return `
    ${AURA}${GFRAME}
    <ellipse class="m-shadow" cx="50" cy="98" rx="34" ry="4" fill="${K}" opacity=".5"/>
    <g class="m-pose"><g class="m-breathe"><g class="m-body">
      <path d="M12 10h64l12 12v68H12z" fill="${K}" stroke="${W}" stroke-width="3"/>
      <g class="m-shutterbox"><rect class="m-shutter" x="28" y="10" width="34" height="26" fill="${W}" stroke="${K}" stroke-width="3"/><rect x="48" y="15" width="8" height="16" fill="${K}"/></g>
      <rect x="22" y="50" width="54" height="38" fill="${W}"/>
      ${face(49, 68, { sp: 11, w: 14, h: 14, my: 13 })}
      <rect class="m-led" x="78" y="76" width="8" height="8" fill="${O}" stroke="${K}" stroke-width="2"/>
      <path class="m-crack" d="M24 50l6 8-5 5 7 7" fill="none" stroke="${R}" stroke-width="3"/>
      <rect class="m-foot m-fl" x="22" y="90" width="14" height="6" fill="${K}" stroke="${W}" stroke-width="1.5"/><rect class="m-foot m-fr" x="58" y="90" width="14" height="6" fill="${K}" stroke="${W}" stroke-width="1.5"/>
    </g></g></g>
    <g class="m-bits"><rect class="m-bit" x="64" y="14" width="5" height="5" fill="${O}"/><rect class="m-bit" x="64" y="22" width="5" height="5" fill="${W}"/><rect class="m-bit" x="64" y="30" width="5" height="5" fill="${O}"/></g>
    <g class="m-smoke"><rect class="m-smk" x="30" y="6" width="6" height="6" fill="${W}"/><rect class="m-smk" x="44" y="0" width="6" height="6" fill="${W}"/><rect class="m-smk" x="58" y="6" width="6" height="6" fill="${W}"/></g>
    ${halo(50, 4)}${PROPS}`;
}

/** Puntero del Workbench: flecha naranja con filo blanco, cara en el cuerpo, onda al hacer clic y eco fantasma cuando falla. */
function pointer() {
  const P = 'M24 4V86L42 68L56 96L70 89L56 62H82Z';
  return `
    ${AURA}${GFRAME}
    <ellipse class="m-shadow" cx="60" cy="99" rx="22" ry="3" fill="${K}" opacity=".5"/>
    <g class="m-pose"><g class="m-breathe"><g class="m-body">
      <path d="${P}" transform="translate(4 4)" fill="${K}"/>
      <path d="${P}" fill="${O}" stroke="${W}" stroke-width="3"/>
      ${face(38, 44, { sp: 7, w: 11, h: 14, my: 13, bw: 8 })}
      <path class="m-crack" d="M30 66l6 6-4 6" fill="none" stroke="${R}" stroke-width="3"/>
    </g></g></g>
    <g transform="translate(-5 -3)"><path class="m-ghost" d="${P}" fill="none" stroke="${R}" stroke-width="2"/></g>
    <rect class="m-ripple" x="16" y="-4" width="16" height="16" fill="none" stroke="${W}" stroke-width="3"/>
    ${halo(40, -2)}${PROPS}`;
}

const FIGURES = { boing, disquete: disk, puntero: pointer };

export const KINDS = ['boing', 'disquete', 'puntero'];

const all = () => [...document.querySelectorAll('svg.gk')];

/** Anticipación (aplasta), estiramiento y asentamiento con muelle al cambiar de ánimo; la cara llega con retraso (follow-through). */
function transition(s) {
  const pose = s.querySelector('.m-pose'), fc = s.querySelector('.m-face'), m = M.mascot;
  animate(pose, {
    scaleX: [{ to: 1.12, duration: m.squash }, { to: 0.94, duration: m.stretch }, { to: 1, duration: m.settle, ease: springOf(m.spring) }],
    scaleY: [{ to: 0.84, duration: m.squash }, { to: 1.1, duration: m.stretch }, { to: 1, duration: m.settle, ease: springOf(m.spring) }],
  });
  animate(fc, { translateY: [{ to: 2, duration: m.squash }, { to: -2, duration: m.stretch }, { to: 0, duration: m.settle, ease: springOf(m.spring) }] });
}

/** Reacción al clic: la bola da una vuelta; Disquete y Puntero saltan con inclinación. Deja la cara alegre un momento. */
function react(s) {
  s.classList.add('hov'); clearTimeout(react.t); react.t = setTimeout(() => s.classList.remove('hov'), 900);
  if (calm()) return;
  const pose = s.querySelector('.m-pose'), m = M.mascot;
  if (s.dataset.kind === 'boing') animate(pose, { rotate: [0, 360], duration: m.spin, ease: 'outBack' });
  else animate(pose, { translateY: [{ to: m.hop * 1.8, duration: 140 }, { to: 0, duration: 420, ease: springOf(m.spring) }], rotate: [{ to: -8, duration: 140 }, { to: 0, duration: 420, ease: springOf(m.spring) }] });
}

/**
 * Pinta la figura `kind` dentro de `el`.
 * @param {HTMLElement} el Contenedor de la mascota.
 * @param {string} kind Una de KINDS.
 * @param {{size?: 'small'|'big', fixed?: string|null}} [opts] `big` añade aura, halo, mejillas y marco; `fixed` fija un ánimo que setMood no cambia (galería, arranque).
 */
export function drawMascot(el, kind, { size = 'small', fixed = null } = {}) {
  el.innerHTML = `<svg class="gk" viewBox="0 0 100 100" aria-hidden="true" focusable="false" shape-rendering="crispEdges" data-kind="${kind}" data-size="${size}">${FIGURES[kind]()}</svg>`;
  const s = el.firstElementChild;
  s.dataset.mood = fixed ?? current;
  if (fixed) s.dataset.fixed = fixed;
  s.addEventListener('pointerenter', () => {
    if (s.dataset.mood === 'error') return;
    s.classList.add('hov');
    if (!calm()) animate(s.querySelector('.m-pose'), { translateY: [{ to: M.mascot.hop, duration: 100 }, { to: 0, duration: 320, ease: springOf(M.mascot.spring) }] });
  });
  s.addEventListener('pointerleave', () => s.classList.remove('hov'));
  s.addEventListener('click', () => react(s));
}

/**
 * Cambia el ánimo de todas las mascotas no fijas, con transición animada.
 * @param {string} mood running | waiting | idle | error
 */
export function setMood(mood) {
  current = mood;
  for (const s of all()) {
    if (s.dataset.fixed || s.dataset.mood === mood) continue;
    s.dataset.mood = mood;
    if (!calm() && s.getBoundingClientRect().width) transition(s);
  }
}

/* ── mirada al cursor (las pupilas se desplazan en píxeles de la rejilla) y parpadeo aleatorio ── */
let mx = 0, my = 0, raf = 0;
function look() {
  raf = 0;
  if (calm()) return;
  for (const s of all()) {
    const r = s.getBoundingClientRect(); if (!r.width) continue;
    const dx = mx - (r.left + r.width / 2), dy = my - (r.top + r.height * 0.45), d = Math.hypot(dx, dy) || 1, f = Math.min(1, d / 160), L = M.mascot.look;
    const px = Math.round((dx / d) * L * f), py = s.dataset.mood === 'waiting' ? -L : Math.round((dy / d) * L * f);
    for (const p of s.querySelectorAll('.m-pupil')) p.style.transform = `translate(${px}px, ${py}px)`;
  }
}
addEventListener('pointermove', (e) => { mx = e.clientX; my = e.clientY; if (!raf) raf = requestAnimationFrame(look); });

/** Programa el siguiente parpadeo: cada mascota cierra los párpados un instante, con desfase aleatorio. */
function blinkLoop() {
  setTimeout(() => {
    if (!calm() && !document.hidden) for (const s of all()) setTimeout(() => { s.classList.add('blink'); setTimeout(() => s.classList.remove('blink'), M.css.blink + 60); }, Math.random() * 280);
    blinkLoop();
  }, M.mascot.blinkMin + Math.random() * M.mascot.blinkSpan);
}
blinkLoop();
