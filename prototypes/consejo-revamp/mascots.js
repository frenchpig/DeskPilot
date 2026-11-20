/* Asesores del Consejo en SVG con cara y personalidad: Alcalde (casco de obra / chistera), Semáforo (la cara salta de lámpara en lámpara) y Torre del reloj (ojos en el campanario, esfera de vientre). Cada uno tiene 4 poses por estado, parpadeo, mirada al cursor, reacción a hover/clic y transición con anticipación y squash & stretch. Las partes se mueven con transform/opacity desde consejo.css; aquí solo se arma el SVG y la vida en JS. */
import { animate } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const INK = '#0a0d12';
const SKIN = '#f0c9a0';
const STONE = '#d4d0c4';
const LAMP = ['#ff3b2e', '#ffb62e', '#5df04a'];

/** Ojo con esclerótica, pupila que mira, párpado (parpadeo/sueño) y pestaña de ojo cerrado. */
const eye = (cx, cy, r, lid) => `<g class="eye"><ellipse cx="${cx}" cy="${cy}" rx="${r}" ry="${r * 1.12}" fill="#fff" stroke="${INK}" stroke-width="1.6"/><g class="pupil"><circle cx="${cx}" cy="${cy}" r="${r * 0.55}" fill="${INK}"/><circle cx="${cx - r * 0.2}" cy="${cy - r * 0.25}" r="${r * 0.2}" fill="#fff"/></g><rect class="lid" x="${cx - r - 1.2}" y="${cy - r * 1.12 - 1.4}" width="${r * 2 + 2.4}" height="${r * 2.24 + 1.4}" fill="${lid}"/><path class="lash" d="M${cx - r} ${cy}q${r} ${r} ${r * 2} 0" fill="none" stroke="${INK}" stroke-width="1.7" stroke-linecap="round"/></g>`;

/** Ceja de ancho `len` desde `x` a altura `y`; `side` l|r decide la inclinación por estado. */
const brow = (x, y, len, side, col = INK) => `<path class="brow b${side}" d="M${x} ${y}h${len}" stroke="${col}" stroke-width="3" stroke-linecap="round" fill="none"/>`;

/** Cinco bocas superpuestas; consejo.css muestra la que toca por estado. */
const mouths = (cx, cy, w) => `<g class="mouth">
  <path class="f-smile" d="M${cx - w} ${cy}Q${cx} ${cy + w * 1.5} ${cx + w} ${cy}Z" fill="#7a1f1f" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
  <path class="f-flat" d="M${cx - w * 0.8} ${cy + 1}q${w * 0.4} -2 ${w * 0.8} 0t${w * 0.8} 0" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
  <ellipse class="f-o" cx="${cx}" cy="${cy + 1.5}" rx="${w * 0.45}" ry="${w * 0.62}" fill="#5a1515" stroke="${INK}" stroke-width="1.8"/>
  <g class="f-grit"><rect x="${cx - w}" y="${cy - 1}" width="${w * 2}" height="${w * 0.9}" rx="1.5" fill="#fff" stroke="${INK}" stroke-width="1.8"/><path d="M${cx - w * 0.33} ${cy - 1}v${w * 0.9}M${cx + w * 0.33} ${cy - 1}v${w * 0.9}" stroke="${INK}" stroke-width="1"/></g>
  <ellipse class="f-sleep" cx="${cx + 1}" cy="${cy + 1.5}" rx="${w * 0.28}" ry="${w * 0.22}" fill="#5a1515" stroke="${INK}" stroke-width="1.4"/>
</g>`;

const FX = `
  <g class="m-q" font-family="Rozha One, serif" fill="#ffb62e" stroke="${INK}" stroke-width="2.4" paint-order="stroke"><text x="78" y="22" font-size="28">?</text></g>
  <g class="m-z" font-family="VT323, monospace" fill="#fff" stroke="${INK}" stroke-width="2.4" paint-order="stroke"><text class="z1" x="74" y="22" font-size="24">Z</text><text class="z2" x="86" y="10" font-size="16">z</text></g>
  <g class="m-x" font-family="Rozha One, serif" fill="#ff5a4a" stroke="${INK}" stroke-width="2.4" paint-order="stroke"><text x="80" y="22" font-size="30">!</text></g>`;

const ALCALDE = `
  <ellipse class="xl" cx="50" cy="97" rx="32" ry="4" fill="#000" opacity=".25"/>
  <g class="xl" opacity=".4" fill="#152e74" stroke="${INK}" stroke-width="1.4"><rect x="3" y="52" width="13" height="42"/><rect x="84" y="42" width="13" height="52"/><rect x="9" y="40" width="9" height="12"/></g>
  <g class="m-all"><g class="m-bob">
    <ellipse cx="40" cy="95" rx="9" ry="4" fill="${INK}"/><ellipse cx="60" cy="95" rx="9" ry="4" fill="${INK}"/>
    <rect x="35" y="84" width="10" height="11" fill="#1a2250"/><rect x="55" y="84" width="10" height="11" fill="#1a2250"/>
    <path d="M23 92Q21 62 37 58H63Q79 62 77 92Z" fill="#152e74" stroke="${INK}" stroke-width="2.4"/>
    <path d="M44 58L50 75L56 58Z" fill="#fff" stroke="${INK}" stroke-width="1.5"/>
    <path d="M30 61L38 58L76 86L72 93Z" fill="#ffb62e" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"/>
    <circle cx="63" cy="72" r="4.4" fill="#ffd24a" stroke="${INK}" stroke-width="1.5"/><path d="M60 76l-2 7l5-2l3 3l-1-8z" fill="#b3201a" stroke="${INK}" stroke-width="1"/>
    <g class="arm arm-l"><path d="M27 64L18 80" stroke="${INK}" stroke-width="12" stroke-linecap="round"/><path d="M27 64L18 80" stroke="#152e74" stroke-width="8.6" stroke-linecap="round"/><circle cx="18" cy="81" r="5" fill="${SKIN}" stroke="${INK}" stroke-width="1.8"/>
      <g class="prop prop-bp"><rect x="9" y="68" width="7" height="28" rx="3.4" transform="rotate(14 12.5 82)" fill="#6aa7e0" stroke="${INK}" stroke-width="1.6"/><path d="M11 74l5 1M10 80l5 1" stroke="#fff" stroke-width="1.2" transform="rotate(14 12.5 82)"/></g>
      <g class="prop prop-pad"><rect x="6" y="70" width="19" height="24" rx="1.5" fill="#c9a46a" stroke="${INK}" stroke-width="1.7"/><rect x="9" y="74" width="13" height="17" fill="#f6f0d8"/><path d="M11 78h9M11 82h9M11 86h6" stroke="#4a4636" stroke-width="1.2"/><rect x="12" y="70" width="7" height="4" fill="#868a8f" stroke="${INK}" stroke-width="1.2"/></g></g>
    <g class="arm arm-r"><path d="M73 64L82 80" stroke="${INK}" stroke-width="12" stroke-linecap="round"/><path d="M73 64L82 80" stroke="#152e74" stroke-width="8.6" stroke-linecap="round"/><circle cx="82" cy="81" r="5" fill="${SKIN}" stroke="${INK}" stroke-width="1.8"/>
      <g class="prop prop-ham"><rect x="80.5" y="62" width="3.4" height="19" rx="1" fill="#8a5a2a" stroke="${INK}" stroke-width="1.2"/><rect x="75" y="57" width="14" height="8" rx="1.5" fill="#868a8f" stroke="${INK}" stroke-width="1.6"/></g>
      <g class="prop prop-pen"><path d="M82 82L87 64" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/><path d="M87 64l1-4" stroke="#ffb62e" stroke-width="2.6" stroke-linecap="round"/></g></g>
    <g class="head">
      <circle cx="27" cy="42" r="4.6" fill="${SKIN}" stroke="${INK}" stroke-width="1.8"/><circle cx="73" cy="42" r="4.6" fill="${SKIN}" stroke="${INK}" stroke-width="1.8"/>
      <ellipse cx="50" cy="40" rx="23" ry="21.5" fill="${SKIN}" stroke="${INK}" stroke-width="2.4"/>
      <circle cx="36.5" cy="48" r="4.2" fill="#e98f7a" opacity=".55"/><circle cx="63.5" cy="48" r="4.2" fill="#e98f7a" opacity=".55"/>
      ${eye(41, 38, 5, SKIN)}${eye(59, 38, 5, SKIN)}${brow(35, 29, 12, 'l', '#3a2a1a')}${brow(53, 29, 12, 'r', '#3a2a1a')}
      <ellipse cx="50" cy="45" rx="5" ry="4" fill="#e3a98a" stroke="${INK}" stroke-width="1.4"/>
      ${mouths(50, 56.5, 4.6)}
      <path class="stache" d="M50 49Q44 46.5 38 50Q32 53 36 58Q39 55 44 54Q48 54 50 52Q52 54 56 54Q61 55 64 58Q68 53 62 50Q56 46.5 50 49Z" fill="#6b4a2a" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
      <g class="hat hat-top"><rect x="35" y="1" width="30" height="19" rx="2" fill="#111827" stroke="${INK}" stroke-width="2"/><rect x="35" y="12" width="30" height="5" fill="#b3201a"/><rect x="28" y="17" width="44" height="5.5" rx="2.5" fill="#111827" stroke="${INK}" stroke-width="2"/></g>
      <g class="hat hat-hard"><path d="M29 23Q29 5 50 5Q71 5 71 23Z" fill="#ffcf33" stroke="${INK}" stroke-width="2.2"/><rect x="46.5" y="5" width="7" height="17" fill="#f2b705" stroke="${INK}" stroke-width="1.2"/><rect x="25" y="21.5" width="50" height="4.5" rx="2.2" fill="#ffcf33" stroke="${INK}" stroke-width="2"/><circle cx="50" cy="14" r="2.6" fill="#fff" stroke="${INK}" stroke-width="1"/></g>
    </g>
    <g class="sweat" fill="#8ad4ff" stroke="${INK}" stroke-width="1.2"><path class="d1" d="M24 28q3 5 0 7q-3 -2 0 -7z"/><path class="d2" d="M77 24q3 5 0 7q-3 -2 0 -7z"/></g>
  </g></g>${FX}`;

const SEMAFORO = `
  <ellipse class="xl" cx="50" cy="97" rx="34" ry="4" fill="#000" opacity=".25"/>
  <g class="xl" fill="#fff" opacity=".85"><rect x="8" y="94" width="10" height="4"/><rect x="24" y="94" width="10" height="4"/><rect x="66" y="94" width="10" height="4"/><rect x="82" y="94" width="10" height="4"/></g>
  <g class="m-all"><g class="m-bob">
    <rect x="36" y="88" width="11" height="8" rx="3" fill="#152e74" stroke="${INK}" stroke-width="2"/><rect x="53" y="88" width="11" height="8" rx="3" fill="#152e74" stroke="${INK}" stroke-width="2"/>
    <rect x="45" y="76" width="10" height="14" fill="#868a8f" stroke="${INK}" stroke-width="2"/>
    <g class="xl"><rect x="55" y="78" width="7" height="9" rx="1.5" fill="#ffd23f" stroke="${INK}" stroke-width="1.4"/><circle class="btn-dot" cx="58.5" cy="82.5" r="1.8" fill="#b3201a"/></g>
    <g class="arm arm-l"><path d="M25 42L14 56" stroke="${INK}" stroke-width="10" stroke-linecap="round"/><path d="M25 42L14 56" stroke="#5a5d61" stroke-width="6.4" stroke-linecap="round"/><circle cx="13" cy="58" r="5.4" fill="#fff" stroke="${INK}" stroke-width="1.8"/></g>
    <g class="arm arm-r"><path d="M75 42L86 56" stroke="${INK}" stroke-width="10" stroke-linecap="round"/><path d="M75 42L86 56" stroke="#5a5d61" stroke-width="6.4" stroke-linecap="round"/><circle cx="87" cy="58" r="5.4" fill="#fff" stroke="${INK}" stroke-width="1.8"/>
      <polygon class="prop prop-stop" points="82,48 87,45 93,45 98,48 98,54 93,57 87,57 82,54" fill="#d8261c" stroke="#fff" stroke-width="1.8" transform="translate(-4 -2)"/></g>
    <rect x="24" y="4" width="52" height="74" rx="9" fill="#2b3140" stroke="${INK}" stroke-width="2.6"/><rect x="28" y="8" width="5" height="66" rx="2.5" fill="#fff" opacity=".12"/>
    <g fill="#1d2230" stroke="${INK}" stroke-width="1.8"><path d="M34 11Q50 -2 66 11Z"/><path d="M34 33Q50 20 66 33Z"/><path d="M34 55Q50 42 66 55Z"/></g>
    <circle class="glow g0" cx="50" cy="19" r="17" fill="${LAMP[0]}"/><circle class="glow g1" cx="50" cy="41" r="17" fill="${LAMP[1]}"/><circle class="glow g2" cx="50" cy="63" r="17" fill="${LAMP[2]}"/>
    <circle class="lamp lamp-0" cx="50" cy="19" r="12.5" fill="${LAMP[0]}" stroke="${INK}" stroke-width="2"/><circle class="lamp lamp-1" cx="50" cy="41" r="12.5" fill="${LAMP[1]}" stroke="${INK}" stroke-width="2"/><circle class="lamp lamp-2" cx="50" cy="63" r="12.5" fill="${LAMP[2]}" stroke="${INK}" stroke-width="2"/>
    <g class="sface">
      <circle cx="40" cy="22" r="3" fill="#ff8a7a" opacity=".5"/><circle cx="60" cy="22" r="3" fill="#ff8a7a" opacity=".5"/>
      ${eye(43.6, 17, 3.7, 'currentColor')}${eye(56.4, 17, 3.7, 'currentColor')}${brow(39.5, 10.6, 8, 'l')}${brow(52.5, 10.6, 8, 'r')}
      ${mouths(50, 24, 4.2)}
    </g>
    <circle cx="50" cy="3" r="2.4" fill="#ffb62e" stroke="${INK}" stroke-width="1.4"/>
  </g></g>${FX}`;

const TORRE = `
  <ellipse class="xl" cx="50" cy="97" rx="34" ry="4" fill="#000" opacity=".25"/>
  <g class="xl"><circle cx="10" cy="88" r="7" fill="#378c52" stroke="${INK}" stroke-width="1.6"/><rect x="9" y="90" width="2.4" height="6" fill="#6b4a2a"/><circle cx="91" cy="90" r="6" fill="#3e9a5b" stroke="${INK}" stroke-width="1.6"/><rect x="90" y="92" width="2.4" height="5" fill="#6b4a2a"/></g>
  <g class="m-all"><g class="m-bob">
    <rect x="23" y="58" width="6" height="37" fill="#9a9da1" stroke="${INK}" stroke-width="2"/><rect x="71" y="58" width="6" height="37" fill="#9a9da1" stroke="${INK}" stroke-width="2"/>
    <rect x="28" y="46" width="44" height="49" fill="#b1b4b8" stroke="${INK}" stroke-width="2.4"/>
    <path d="M28 58h44M28 70h44M28 82h44M39 46v12M61 46v12M33 58v12M50 58v1M67 58v12M39 70v12M61 70v12" stroke="${INK}" stroke-width="1" opacity=".35"/>
    <rect class="win-l" x="31" y="62" width="5" height="8" rx="2" fill="#ffd23f" stroke="${INK}" stroke-width="1.2"/><rect class="win-r" x="64" y="62" width="5" height="8" rx="2" fill="#ffd23f" stroke="${INK}" stroke-width="1.2"/>
    <circle cx="50" cy="60" r="11.5" fill="#fff" stroke="${INK}" stroke-width="2.4"/><path d="M50 49.5v2.5M50 68v2.5M39.5 60h2.5M58 60h2.5" stroke="${INK}" stroke-width="1.6"/>
    <path class="hand-h" d="M50 60V54.5" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><path class="hand-m" d="M50 60V51.8" stroke="${INK}" stroke-width="2" stroke-linecap="round"/><circle cx="50" cy="60" r="1.9" fill="#b3201a"/>
    ${mouths(50, 75.5, 4)}
    <path d="M43 95V88Q50 80.5 57 88V95Z" fill="#5a3a22" stroke="${INK}" stroke-width="1.8"/><circle cx="54.5" cy="90" r="1" fill="#ffd23f"/>
    <path class="crack" d="M60 47l-4 8l5 5l-4 9" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
    <rect x="25" y="24" width="50" height="23" fill="${STONE}" stroke="${INK}" stroke-width="2.4"/><rect x="22" y="44" width="56" height="5" fill="#9a9da1" stroke="${INK}" stroke-width="2"/>
    <circle cx="33" cy="42" r="3.6" fill="#e98f7a" opacity=".5"/><circle cx="67" cy="42" r="3.6" fill="#e98f7a" opacity=".5"/>
    ${eye(40.5, 36, 5.2, STONE)}${eye(59.5, 36, 5.2, STONE)}${brow(34, 28.5, 12, 'l')}${brow(54, 28.5, 12, 'r')}
    <g class="roof"><path d="M21 25L50 5L79 25Z" fill="#b3201a" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/><path d="M33 20L50 8L67 20" fill="none" stroke="#ff7a6a" stroke-width="1.4" opacity=".6"/>
      <path class="flag" d="M51 5l15 4l-15 4z" fill="#ffb62e" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/><path d="M50 4V-1" stroke="${INK}" stroke-width="2"/><circle class="beacon" cx="50" cy="0" r="2.8" fill="#ff3b2e" stroke="${INK}" stroke-width="1.4"/></g>
    <g class="xl pigeon" fill="#9aa4b2" stroke="${INK}" stroke-width="1.2"><ellipse cx="26" cy="22.5" rx="4" ry="3"/><circle cx="23" cy="20" r="2"/><ellipse class="pg2" cx="74" cy="22.5" rx="4" ry="3"/><circle cx="77" cy="20" r="2"/></g>
    <g class="smoke" fill="#4a4d52" stroke="${INK}" stroke-width="1.2"><circle class="s1" cx="40" cy="14" r="4"/><circle class="s2" cx="58" cy="10" r="3.4"/></g>
  </g></g>${FX}`;

const FIGURES = { alcalde: ALCALDE, semaforo: SEMAFORO, torre: TORRE };
export const KINDS = ['alcalde', 'semaforo', 'torre'];
const LAMP_OF = { running: 2, waiting: 1, error: 0 };
const svgs = () => [...document.querySelectorAll('svg.ck')];

/**
 * Pinta el asesor `kind` dentro de `el`; el estado se fija con setMood.
 * @param {HTMLElement} el Contenedor del asesor.
 * @param {string} kind Una de KINDS.
 * @param {'sm'|'lg'} [size] `lg` añade los detalles extra (escenario, palomas, ventanas).
 */
export function drawMascot(el, kind, size = 'sm') {
  el.innerHTML = `<svg class="ck" viewBox="0 -4 100 104" aria-hidden="true" focusable="false" data-kind="${kind}" data-size="${size}" data-lamp="0">${FIGURES[kind]}</svg>`;
}

/** Squash & stretch con anticipación: se agacha, estira al saltar y se asienta con muelle. */
function squash(svg, strength = 1) {
  if (calm()) return;
  const all = svg.querySelector('.m-all'), s = strength;
  animate(all, {
    scaleY: [{ to: 1 - 0.16 * s, duration: 90 * k() }, { to: 1 + 0.14 * s, duration: 120 * k() }, { to: 1, duration: 420 * k(), ease: springOf(M.pop.spring) }],
    scaleX: [{ to: 1 + 0.1 * s, duration: 90 * k() }, { to: 1 - 0.07 * s, duration: 120 * k() }, { to: 1, duration: 420 * k(), ease: springOf(M.pop.spring) }],
    translateY: [{ to: 0, duration: 90 * k() }, { to: -9 * s, duration: 120 * k() }, { to: 0, duration: 420 * k(), ease: springOf(M.pop.spring) }],
  });
}

/**
 * Cambia el ánimo de todos los asesores: pose, cara y movimiento por CSS; la transición añade anticipación y rebote.
 * @param {string} mood running | waiting | idle | error
 */
export function setMood(mood) {
  for (const s of svgs()) {
    const changed = s.dataset.mood && s.dataset.mood !== mood;
    s.dataset.mood = mood;
    if (mood in LAMP_OF) s.dataset.lamp = LAMP_OF[mood];
    if (changed) squash(s, mood === 'error' ? 1.5 : 1);
  }
}

/** Reacción al clic: sorpresa breve y salto elástico. */
export function react(svg) {
  if (!svg) return;
  svg.dataset.react = '1'; squash(svg, 1.4);
  clearTimeout(react.t); react.t = setTimeout(() => svgs().forEach((s) => delete s.dataset.react), 900);
}

/** Pone la vida de los asesores: mirada al cursor, parpadeo, semáforo que cambia en reposo y reacciones a hover/clic. Llamar una sola vez. */
export function armMascots() {
  let px = 0, py = 0, raf = 0;
  addEventListener('pointermove', (e) => {
    px = e.clientX; py = e.clientY;
    if (calm() || raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const boxes = svgs().map((s) => [s, s.getBoundingClientRect()]);
      for (const [s, r] of boxes) {
        const dx = Math.max(-1, Math.min(1, (px - (r.left + r.width / 2)) / 260)), dy = Math.max(-1, Math.min(1, (py - (r.top + r.height / 2)) / 260));
        for (const p of s.querySelectorAll('.pupil')) p.style.transform = `translate(${(dx * 1.8).toFixed(2)}px, ${(dy * 1.4).toFixed(2)}px)`;
      }
    });
  });
  const blink = () => {
    if (!calm()) { svgs().forEach((s) => { s.dataset.blink = '1'; }); setTimeout(() => svgs().forEach((s) => delete s.dataset.blink), 140); }
    setTimeout(blink, 2200 + Math.random() * 3200);
  };
  setTimeout(blink, 1800);
  setInterval(() => { if (calm()) return; for (const s of svgs()) if (s.dataset.mood === 'idle' && s.dataset.kind === 'semaforo') s.dataset.lamp = (+s.dataset.lamp + 1) % 3; }, 2400);
  const host = (e) => e.target.closest?.('.avatar, .mx');
  document.addEventListener('pointerover', (e) => { const h = host(e); if (!h || h.contains(e.relatedTarget)) return; const s = h.querySelector('svg.ck'); if (s) { s.dataset.hover = '1'; if (!calm()) animate(s.querySelector('.m-all'), { rotate: [{ to: -4, duration: 70 }, { to: 4, duration: 100 }, { to: 0, duration: 260 }] }); } });
  document.addEventListener('pointerout', (e) => { const h = host(e); if (!h || h.contains(e.relatedTarget)) return; h.querySelector('svg.ck')?.removeAttribute('data-hover'); });
  document.addEventListener('click', (e) => { const h = e.target.closest?.('.mx'); if (h) react(h.querySelector('svg.ck')); });
}
