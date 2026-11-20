/* Mascotas de Golpe de Teatro en SVG por capas: Máscara, Tarjeta de aviso y Cuervo con antifaz. Cada una tiene pose, expresión y movimiento propios por estado (data-mood, ver golpe.css), parpadeo, mirada al cursor, reacción a hover/clic y un cut-in con smear al cambiar de estado. Todo movimiento usa transform/opacity; los tiempos viven en motion.config.js. */
import { animate, createTimeline } from 'anime';
import { calm, k, motion as M, springOf } from './motion.config.js';

const INK = '#090707', INK2 = '#1d1717', PAPER = '#f9f8f5', PAPER2 = '#dfdeda', RED = '#dd0011', YEL = '#f9db38';
export const KINDS = ['mascara', 'tarjeta', 'cuervo'];
let uid = 0, currentMood = 'idle';

/* ── piezas compartidas ── */
const eye = (cx, cy, rx = 8, ry = 6) => `<g class="m-eye"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${PAPER}"/><g class="m-look"><circle cx="${cx}" cy="${cy}" r="${ry * 0.62}" fill="${RED}"/><circle cx="${cx}" cy="${cy}" r="${ry * 0.3}" fill="${INK}"/><circle cx="${cx + 1.6}" cy="${cy - 1.8}" r="1.1" fill="${PAPER}"/></g></g>`;
const cross = (cx, cy) => `<path d="M${cx - 6} ${cy - 6}L${cx + 6} ${cy + 6}M${cx + 6} ${cy - 6}L${cx - 6} ${cy + 6}" stroke="${PAPER}" stroke-width="3.6" stroke-linecap="square" fill="none"/>`;
const brow = (cls, d, c = RED) => `<path class="m-brow ${cls}" d="${d}" stroke="${c}" stroke-width="4.5" fill="none"/>`;
const hand = (x, y, cls) => `<g transform="translate(${x} ${y})"><g class="m-hand ${cls}"><ellipse rx="8.5" ry="7.5" fill="${PAPER}" stroke="${INK}" stroke-width="2.5"/><path d="M-4 -4V2M0 -5V2M4 -4V2" stroke="${INK}" stroke-width="1.4"/></g></g>`;
const mouths = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><path class="mo-run" d="M-20 -4Q0 16 20 -4Q0 2 -20 -4Z" fill="${INK}"/><path class="mo-run" d="M-14 -1l4 6 4-4zM6 1l4 4 4-6z" fill="${PAPER}"/><ellipse class="mo-wait" cx="0" cy="2" rx="5" ry="6" fill="${INK}"/><path class="mo-idle" d="M-10 0Q0 7 10 0" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/><path class="mo-err" d="M-18 2L-12-4-6 4 0-4 6 4 12-4 18 2" stroke="${INK}" stroke-width="3.4" fill="none"/><path class="mo-hov" d="M-12-4Q0 14 12-4Z" fill="${INK}"/><path class="mo-hov" d="M-6 4Q0 10 6 4Z" fill="${RED}"/></g>`;
const sweat = (x, y) => `<g transform="translate(${x} ${y})"><path class="m-sweat" d="M0 0Q7 12 0 19Q-7 12 0 0Z" fill="${PAPER}" stroke="${INK}" stroke-width="2"/></g>`;
const crack = `<g class="m-crack"><path d="M50 12L60 34 51 45 66 64 57 76 72 104" stroke="${INK}" stroke-width="7" fill="none" stroke-linejoin="miter"/><path d="M50 12L60 34 51 45 66 64 57 76 72 104" stroke="${RED}" stroke-width="3.4" fill="none" stroke-linejoin="miter"/></g>`;

const FX = `
  <g transform="translate(4 8)"><g class="m-speed" fill="none" stroke-linecap="square"><path d="M0 44h22" stroke="${PAPER}" stroke-width="3.5"/><path d="M-2 60h32" stroke="${RED}" stroke-width="3.5"/><path d="M2 76h16" stroke="${PAPER}" stroke-width="3.5"/></g></g>
  <g transform="translate(14 -2)"><g class="m-q"><polygon points="74,2 98,2 92,26 80,26 84,14 74,14" fill="${YEL}" stroke="${INK}" stroke-width="2"/><rect x="80" y="30" width="9" height="9" fill="${YEL}" stroke="${INK}" stroke-width="2"/></g></g>
  <g class="m-z" font-family="Anton, Impact, sans-serif" fill="${PAPER}" stroke="${INK}" stroke-width="2" paint-order="stroke"><text x="86" y="30" font-size="24">Z</text><text x="100" y="14" font-size="16">z</text></g>
  <g transform="translate(14 -2)"><g class="m-burst"><polygon points="70,4 78,4 96,22 96,30 88,30 70,12" fill="${RED}" stroke="${PAPER}" stroke-width="2"/><polygon points="96,4 96,12 78,30 70,30 70,22 88,4" fill="${RED}" stroke="${PAPER}" stroke-width="2"/></g></g>
  <g transform="translate(18 24)"><g class="m-bang"><path d="M10 0L15 12 28 8 20 19 30 28 17 28 10 40 3 28-10 28 0 19-8 8 5 12Z" fill="${YEL}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/></g></g>
  <g class="m-bigfx"><path class="m-spark s1" d="M12 30L15.5 40 12 50 8.5 40Z" fill="${PAPER}"/><path class="m-spark s2" d="M106 66L109 74 106 82 103 74Z" fill="${YEL}"/><path class="m-spark s3" d="M20 96L23 104 20 112 17 104Z" fill="${PAPER}"/></g>`;

/** Fondo: cortes rojo/papel con trama halftone; en la versión grande suma rayos giratorios. */
const bg = (id) => {
  const rays = Array.from({ length: 8 }, (_, i) => `<path d="M60 62L51-40H69Z" transform="rotate(${i * 45} 60 62)" fill="${RED}" opacity=".22"/>`).join('');
  return `<defs><pattern id="ht${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><circle cx="3" cy="3" r="1.5" fill="${INK}"/></pattern></defs>
  <g class="m-bg"><g class="m-bigfx"><g class="m-rays">${rays}</g></g><polygon class="m-cut" points="6,100 82,4 118,4 118,44 44,118 6,118" fill="${RED}"/><polygon points="6,100 6,118 44,118 118,44 118,24" fill="url(#ht${id})" opacity=".5"/><polygon class="m-cut2" points="0,112 104,0 116,0 116,12 18,120 0,120" fill="${PAPER}"/><ellipse cx="60" cy="116" rx="32" ry="4" fill="${INK}" opacity=".55"/></g>`;
};

/* ── figuras ── */
const FIGURES = {
  mascara: (id) => `
    <path class="m-body" d="M10 120L22 100Q40 90 60 92 80 90 98 100L110 120Z" fill="${INK}" stroke="${PAPER}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M44 94L60 114 76 94Q60 88 44 94Z" fill="${RED}"/><path d="M53 96L60 110 67 96Z" fill="${PAPER}" stroke="${INK}" stroke-width="2"/>
    <g class="m-head">
      <path d="M26 46L16 22 38 34 42 8 56 28 66 4 74 28 90 8 92 34 106 22 96 50Z" fill="${INK}" stroke="${PAPER}" stroke-width="2" stroke-linejoin="round"/>
      <path d="M26 40L32 24 46 36Q60 32 74 36L88 24 94 40Q102 58 90 76 78 98 60 102 42 98 30 76 18 58 26 40Z" fill="${PAPER}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M74 36L88 24 94 40Q102 58 90 76 80 96 62 102 82 80 78 58Z" fill="${PAPER2}"/><path d="M74 36L88 24 94 40Q102 58 90 76 80 96 62 102 82 80 78 58Z" fill="url(#ht${id})" opacity=".45"/>
      <path d="M30 70L40 76 30 82ZM90 70L80 76 90 82Z" fill="${RED}"/>
      <path d="M27 54Q42 44 57 54L55 66Q42 70 30 64ZM93 54Q78 44 63 54L65 66Q78 70 90 64Z" fill="${INK}"/>
      <g class="m-eyes">${eye(43, 58)}${eye(77, 58)}</g><g class="m-eyex">${cross(43, 58)}${cross(77, 58)}</g>
      ${brow('m-brow-l', 'M28 46L56 42')}${brow('m-brow-r', 'M64 42L92 46')}
      <path d="M54 66H66L60 78Z" fill="${RED}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      ${mouths(60, 90)}${sweat(98, 38)}
    </g>
    ${hand(26, 108, 'm-hand-l')}${hand(94, 108, 'm-hand-r')}${crack}`,

  tarjeta: (id) => `
    <g class="m-legs"><path d="M46 100L44 112M74 100L76 112" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M36 115h14l-2-6H38zM70 115h14l-2-6H72z" fill="${PAPER}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/></g>
    <g class="m-head"><g class="m-card" transform="rotate(-6 60 58)">
      <rect x="27" y="19" width="74" height="84" fill="${INK}"/>
      <rect class="m-body" x="22" y="14" width="74" height="84" fill="${PAPER}" stroke="${INK}" stroke-width="3"/>
      <polygon points="22,14 60,14 22,50" fill="${RED}"/><polygon points="96,50 96,98 62,98" fill="url(#ht${id})" opacity=".5"/>
      <g transform="translate(80 29)"><path class="m-star" d="M0-12L3.5-4 12-4 5 2 8 11 0 6-8 11-5 2-12-4-3.5-4Z" fill="${RED}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/></g>
      <polygon points="22,44 96,38 96,66 22,72" fill="${INK}"/>
      <g class="m-eyes">${eye(42, 58, 8.5, 6.5)}${eye(76, 54, 8.5, 6.5)}</g><g class="m-eyex">${cross(42, 58)}${cross(76, 54)}</g>
      ${brow('m-brow-l', 'M30 41L54 38')}${brow('m-brow-r', 'M64 35L90 31')}
      ${mouths(58, 80, 0.78)}
      <rect x="30" y="90" width="58" height="6" fill="${INK}"/>${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${31 + i * 9.4}" y="91" width="7.4" height="4" fill="${i % 2 ? RED : PAPER}"/>`).join('')}
      <polygon class="m-fold" points="96,82 96,98 80,98" fill="${PAPER2}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
    </g>${sweat(104, 30)}</g>
    ${hand(14, 70, 'm-hand-l')}${hand(106, 66, 'm-hand-r')}${crack}`,

  cuervo: (id) => `
    <path class="m-wing m-wing-l" d="M32 82Q6 78 4 106 18 98 24 110 26 98 36 102Z" fill="${INK}" stroke="${PAPER}" stroke-width="2" stroke-linejoin="round"/>
    <path class="m-wing m-wing-r" d="M88 82Q114 78 116 106 102 98 96 110 94 98 84 102Z" fill="${INK}" stroke="${PAPER}" stroke-width="2" stroke-linejoin="round"/>
    <path class="m-body" d="M24 120Q20 88 44 76H76Q100 88 96 120Z" fill="${INK2}" stroke="${PAPER}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M42 92l6 8 6-8 6 8 6-8 6 8 6-8M44 106l6 8 6-8 6 8 6-8" stroke="${PAPER2}" stroke-width="1.6" fill="none" stroke-linejoin="miter"/>
    <path d="M36 76Q60 90 84 76L86 86Q60 100 34 86Z" fill="${RED}" stroke="${INK}" stroke-width="2"/><path d="M70 90L80 112 70 108 64 96Z" fill="${RED}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
    <g class="m-head">
      <path d="M44 28L34 6 52 20 58 2 66 20 82 4 78 28Z" fill="${INK2}" stroke="${PAPER}" stroke-width="2" stroke-linejoin="round"/>
      <path d="M30 52Q30 22 60 22 90 22 90 52 90 74 60 80 30 74 30 52Z" fill="${INK2}" stroke="${PAPER}" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M30 52Q30 22 60 22 90 22 90 52 90 74 60 80 30 74 30 52Z" fill="url(#ht${id})" opacity=".22"/>
      <path d="M30 46Q46 38 60 46 74 38 90 46L88 62Q74 68 62 58H58Q46 68 32 62Z" fill="${RED}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      <g class="m-eyes">${eye(45, 53, 6.5, 5.5)}${eye(75, 53, 6.5, 5.5)}</g><g class="m-eyex">${cross(45, 53)}${cross(75, 53)}</g>
      ${brow('m-brow-l', 'M33 43L56 39', INK)}${brow('m-brow-r', 'M64 39L87 43', INK)}
      <path d="M53 70H67L61 86Z" fill="${INK}"/>
      <g class="m-beak-l"><path d="M53 72H67L60 86Z" fill="${YEL}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/></g>
      <path d="M50 60H70L60 76Z" fill="${YEL}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      ${sweat(96, 34)}
    </g>${crack}`,
};

/** Pinta la figura `kind` dentro de `el`. opts.big añade rayos y destellos; opts.enter lanza el cut-in. */
export function drawMascot(el, kind, opts = {}) {
  const id = ++uid;
  el.innerHTML = `<svg class="gk" viewBox="0 0 120 120" aria-hidden="true" focusable="false" data-kind="${kind}" data-mood="${currentMood}"${opts.big ? ' data-big' : ''}>${bg(id)}<g class="m-pose"><g class="m-rig">${FIGURES[kind](id)}</g></g>${FX}<g transform="translate(-60 0)"><g class="m-flash"><polygon points="-40,0 -10,0 20,120 -10,120" fill="${PAPER}"/><polygon points="-70,0 -44,0 -14,120 -40,120" fill="${RED}"/></g></g></svg>`;
  bind(el);
  if (opts.enter) cutIn(el.firstElementChild);
  requestAnimationFrame(gaze);
}

/**
 * Cambia el ánimo de todas las mascotas; las que cambian entran con cut-in.
 * @param {string} mood running | waiting | idle | error
 */
export function setMood(mood) {
  const prev = currentMood;
  currentMood = mood;
  for (const s of document.querySelectorAll('svg.gk')) {
    if (s.dataset.mood === mood) continue;
    s.dataset.mood = mood;
    if (prev !== mood) cutIn(s);
  }
  requestAnimationFrame(gaze);
}

/* ── cut-in: anticipación, barrido de cortes, smear y asentamiento con muelle ── */
function cutIn(svg) {
  if (calm()) return;
  const pose = svg.querySelector('.m-pose'), flash = svg.querySelector('.m-flash'), bgEl = svg.querySelector('.m-bg');
  const C = M.mascot.cut, t = k();
  svg._busy = true;
  createTimeline({ onComplete: () => { svg._busy = false; pose.style.transform = ''; bgEl.style.transform = ''; } })
    .add(flash, { translateX: [0, 230], duration: C.flash * t, ease: 'inOutQuart' }, 0)
    .add(flash, { opacity: [{ from: 0, to: 1, duration: 40 }, { to: 0, duration: C.flash * t - 40 }] }, 0)
    .add(pose, { translateX: 5, scaleX: 0.94, scaleY: 1.04, duration: C.anticip, ease: 'outQuad' }, 0)
    .add(pose, { translateX: [-18, 0], scaleX: [1.32, 1], scaleY: [0.8, 1], rotate: [-6, 0], duration: C.snap * t, ease: springOf(C.spring) }, C.anticip)
    .add(bgEl, { scale: [1.14, 1], duration: C.snap * t, ease: 'outExpo' }, C.anticip);
}

/* ── hover y clic ── */
function bind(host) {
  if (host._gBound) return;
  host._gBound = true;
  host.addEventListener('pointerenter', () => hover(host, true));
  host.addEventListener('pointerleave', () => hover(host, false));
  host.addEventListener('pointerdown', () => poke(host));
}
function hover(host, on) {
  const svg = host.querySelector('svg.gk'); if (!svg) return;
  if (on) svg.dataset.react = ''; else delete svg.dataset.react;
  if (calm() || svg._busy) return;
  const H = M.mascot.hover;
  animate(svg.querySelector('.m-pose'), { translateY: on ? H.lift : 0, rotate: on ? H.rot : 0, duration: H.ms, ease: springOf(H.spring) });
}
function poke(host) {
  const svg = host.querySelector('svg.gk'); if (!svg || svg._busy) return;
  const P = M.mascot.poke, pose = svg.querySelector('.m-pose');
  svg.dataset.poke = ''; clearTimeout(svg._pt); svg._pt = setTimeout(() => delete svg.dataset.poke, P.hold);
  if (calm()) return;
  svg._busy = true;
  createTimeline({ onComplete: () => { svg._busy = false; pose.style.transform = ''; } })
    .add(pose, { scaleY: 0.82, scaleX: 1.12, duration: P.crouch, ease: 'outQuad' }, 0)
    .add(pose, { translateY: P.lift, scaleY: 1.1, scaleX: 0.94, duration: P.jump, ease: 'outQuad' })
    .add(pose, { translateY: 0, scaleY: 1, scaleX: 1, duration: P.land, ease: springOf(P.spring) });
}

/* ── mirada al cursor (lecturas en lote, luego escrituras) ── */
let px = innerWidth / 2, py = innerHeight / 2, gazeRaf = 0;
addEventListener('pointermove', (e) => { px = e.clientX; py = e.clientY; if (!gazeRaf) gazeRaf = requestAnimationFrame(gaze); }, { passive: true });
function gaze() {
  gazeRaf = 0;
  const svgs = [...document.querySelectorAll('svg.gk')], rects = svgs.map((s) => s.getBoundingClientRect());
  svgs.forEach((s, i) => {
    const r = rects[i]; if (!r.width) return;
    const mood = s.dataset.mood, R = M.mascot.gaze.range * (mood === 'waiting' ? 1.3 : 1);
    const dx = px - (r.left + r.width / 2), dy = py - (r.top + r.height / 2), d = Math.hypot(dx, dy) || 1, f = Math.min(1, d / 160);
    let x = (dx / d) * R * f, y = (dy / d) * R * f * 0.55;
    if (calm() || mood === 'idle') { x = 0; y = 0; } else if (mood === 'running') { x = R * 0.8; y = 0; }
    for (const l of s.querySelectorAll('.m-look')) l.style.transform = `translate(${x}px,${y}px)`;
  });
}

/* ── parpadeo (cerrados en reposo: asoman un instante) ── */
const rnd = (a, b) => a + Math.random() * (b - a);
function blinkLoop() {
  setTimeout(() => { if (!calm() && !document.hidden) blinkAll(); blinkLoop(); }, rnd(M.mascot.blink.min, M.mascot.blink.max));
}
function blinkAll() {
  for (const svg of document.querySelectorAll('svg.gk')) {
    const mood = svg.dataset.mood; if (mood === 'error' || !svg.getBoundingClientRect().width) continue;
    const eyes = [...svg.querySelectorAll('.m-eye')], asleep = mood === 'idle';
    animate(eyes, { scaleY: asleep ? [0.1, 0.6, 0.1] : [1, 0.08, 1], duration: asleep ? 700 : M.mascot.blink.ms * 2, ease: 'inOutQuad', onComplete: () => eyes.forEach((e) => { e.style.transform = ''; }) });
  }
}
blinkLoop();
