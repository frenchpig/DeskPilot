/* Mascotas de Pestaña Amarilla en SVG: Ventana, Caja y Pila, con cara (cejas, ojos, boca, mejillas), accesorios por estado y comportamiento propio.
   Capas de transform sin choques: pose (CSS por ánimo) > react (anime: hover/clic) > squash (anime: transición entre estados); la pestaña lleva tabx (CSS) > tab (anime); los ojos llevan blink (anime) y look (mirada al cursor, transición CSS).
   Todo se mueve solo con transform y opacity; con movimiento reducido solo queda la pose estática. Tiempos y curvas en motion.config.js. */
import { animate } from 'anime';
import { calm, motion as M, springOf } from './motion.config.js';

const $ = (el, s) => el.querySelector(s);
const $$ = (el, s) => [...el.querySelectorAll(s)];
const rnd = (a, b) => a + Math.random() * (b - a);

/* ── piezas comunes de la cara ── */

/** Cejas: dos trazos cortos que el CSS inclina según el ánimo. */
const brows = (l, r, y) => `<path class="k-brow bl" d="M${l[0]} ${y}L${l[1]} ${y - 1}"/><path class="k-brow br" d="M${r[0]} ${y - 1}L${r[1]} ${y}"/>`;

/** Boca: cinco formas superpuestas; el CSS enciende la del ánimo (o la sonrisa de hover/clic). */
const mouth = (cx, y, w) => `<g class="k-mouth">
  <path class="m-idle" d="M${cx - w} ${y}Q${cx} ${y + 2.4} ${cx + w} ${y}"/>
  <path class="m-run" d="M${cx - w} ${y - 1}Q${cx} ${y + w * 0.95} ${cx + w} ${y - 1}Z"/>
  <ellipse class="m-wait" cx="${cx}" cy="${y + 1}" rx="2.2" ry="2.7"/>
  <path class="m-err" d="M${cx - w} ${y + 2.4}Q${cx} ${y - 3.2} ${cx + w} ${y + 2.4}"/>
  <path class="m-happy" d="M${cx - w - 1.5} ${y - 1.5}Q${cx} ${y + w + 1} ${cx + w + 1.5} ${y - 1.5}Z"/></g>`;

const cheeks = (a, b, y) => `<ellipse class="k-cheek" cx="${a}" cy="${y}" rx="3.4" ry="2"/><ellipse class="k-cheek" cx="${b}" cy="${y}" rx="3.4" ry="2"/>`;

const tab = (d, box, lines, shine) => `<g class="k-tabx"><g class="k-tab"><path class="k-tab-body" d="${d}"/><path class="k-tab-shine" d="${shine}"/>${box}${lines}</g></g>`;
const led = (xs, y, w, h) => xs.map((x) => `<rect class="k-led" x="${x}" y="${y}" width="${w}" height="${h}" rx=".6"/>`).join('');

/** Accesorios por ánimo, dibujados alrededor de (0,0) y colocados con translate: nota «?», zZ, chispas con humo e hilos que suben. */
const props = (x, y) => `<g transform="translate(${x} ${y})">
  <g class="k-prop k-p-q"><g class="k-anim"><rect class="k-note" x="-8" y="-9" width="17" height="17" rx="2"/><path class="k-note" d="M-2 8l1.5 4 2.5-4z"/><text x="0.5" y="4.6" text-anchor="middle" class="k-qt">?</text></g></g>
  <g class="k-prop k-p-z"><text class="k-zt z1" x="-2" y="4">z</text><text class="k-zt z2" x="5" y="-4">Z</text></g>
  <g class="k-prop k-p-e"><g class="k-anim"><path class="k-spark" d="M-9 3l4-6 2 5 5-7 1 6 5-4"/><circle class="k-sdot" cx="-6" cy="-6" r="1.6"/><circle class="k-sdot" cx="9" cy="-5" r="1.2"/></g><circle class="k-smoke s1" cx="-8" cy="10" r="3.2"/><circle class="k-smoke s2" cx="0" cy="12" r="4"/></g>
  <g class="k-prop k-p-r"><rect class="k-chip c1" x="-13" y="6" width="9" height="5"/><rect class="k-chip c2" x="-3" y="6" width="9" height="5"/><rect class="k-chip c3" x="7" y="6" width="9" height="5"/></g></g>`;

/* ── figuras ── */

/** Ventana: la de Be con su pestaña amarilla; las letras «B» y «e» son los ojos y el amarillo de su centro es la mirada. */
function ventana() {
  const B = 'M27 41V69M27 41H37C43 41 46 44 46 48.5C46 53 43 55.5 37 55.5H27M37 55.5C44 55.5 48 58 48 62.5C48 67 44 69 37 69H27';
  const E = 'M54 56H78C78 47 73 41 66 41C59 41 54 47 54 56C54 64 59 70 66 70C71 70 75 67.5 77 63.5';
  return `
    <ellipse class="k-shadow" cx="52" cy="95.5" rx="38" ry="2.6"/>
    <g class="k-pose"><g class="k-react"><g class="k-squash">
      <g class="lg"><rect class="k-ghost" x="15" y="21.5" width="72" height="12"/><rect class="k-ghost g2" x="23" y="14.5" width="66" height="12"/></g>
      <rect class="k-frame" x="8.5" y="28.5" width="83" height="62"/>
      <path class="k-hi" d="M10 89V30H90"/><path class="k-sh" d="M10.5 89.5H90.5V30.5"/>
      <rect class="k-screen" x="14.5" y="34.5" width="71" height="41"/>
      <g class="lg"><rect class="k-scan" x="15" y="35" width="70" height="2.2"/></g>
      <path class="k-crack" d="M84 35l-7 9 5 3-8 11"/>
      <g class="k-face">
        <g class="k-eyes"><g transform="translate(5.4 5) scale(.85)">
          <g class="k-blink"><path class="k-letter" d="${B}"/><g class="k-look"><g class="k-glance"><circle class="k-glint" cx="37" cy="48.2" r="2.4"/></g></g></g>
          <g class="k-blink"><path class="k-letter" d="${E}"/><g class="k-look"><g class="k-glance"><circle class="k-glint" cx="66" cy="48.6" r="2.4"/></g></g></g>
          <path class="k-x" d="M34.4 45.6L39.6 50.8M39.6 45.6L34.4 50.8M63.4 46L68.6 51.2M68.6 46L63.4 51.2"/></g></g>
        ${brows([27, 38], [62, 73], 37.2)}${mouth(50, 69.4, 6)}${cheeks(24, 76, 66)}
      </g>
      <g class="k-leds">${led([15, 21, 27, 33, 39], 78, 4, 9)}</g>
      <g class="k-cpu lg">${[0, 1, 2, 3].map((i) => `<rect class="k-cb" x="${55 + i * 8}" y="78" width="5" height="9"/>`).join('')}</g>
      ${tab('M8.5 28.5V19.5Q8.5 13.5 14.5 13.5H47.5L57.5 28.5Z', '<rect class="k-box" x="13.5" y="18.5" width="7" height="7"/>', '<path class="k-lines" d="M25 19.5H42M25 22.5H42M25 25.5H42"/>', 'M10 28V19.5Q10 15 14.5 15H46')}
      <path class="k-cursor lg" d="M80 60v13l3.2-3.2 2.8 6 2.2-1-2.8-5.8h4.6z"/>
    </g></g></g>${props(78, 9)}`;
}

/** Caja: el equipo de sobremesa, ancho y bajo, con dos columnas de LED que miden la carga y dos ojos redondos. */
function caja() {
  const eye = (cx) => `<g class="k-blink"><circle class="k-ball" cx="${cx}" cy="56" r="9.5"/><g class="k-look"><g class="k-glance"><circle class="k-pupil" cx="${cx + 0.6}" cy="56.6" r="4.2"/><circle class="k-gl" cx="${cx + 2}" cy="55" r="1.4"/></g></g></g>`;
  return `
    <ellipse class="k-shadow" cx="50" cy="90" rx="42" ry="3"/>
    <g class="k-pose"><g class="k-react"><g class="k-squash">
      <path class="k-cable lg" d="M95 66q9-4 5-18"/>
      <rect class="k-foot" x="12" y="78" width="16" height="6"/><rect class="k-foot" x="72" y="78" width="16" height="6"/>
      <rect class="k-frame" x="4.5" y="30.5" width="91" height="49" rx="2"/>
      <path class="k-hi" d="M6 78V32H94"/><path class="k-sh" d="M6.5 78.5H94.5V32.5"/>
      ${tab('M5 31H95V40H5Z', '<rect class="k-box" x="9" y="33" width="5" height="5"/>', '<path class="k-lines" d="M17 34H34M17 37H34"/>', 'M6.5 32.5H93')}
      <g class="k-face">
        <g class="k-eyes">${eye(26)}${eye(52)}<path class="k-x" d="M21.5 51.5L30.5 60.5M30.5 51.5L21.5 60.5M47.5 51.5L56.5 60.5M56.5 51.5L47.5 60.5"/></g>
        ${brows([19, 33], [45, 59], 43.4)}${mouth(39, 70, 7)}${cheeks(15, 63, 66)}
      </g>
      <g class="lg"><circle class="k-pwr" cx="11" cy="73" r="2.6"/><path class="k-vent" d="M64 74h5M64 76.4h5"/></g>
      <g class="k-leds">${led([70, 82], 46, 9, 3.4)}${led([70, 82], 52, 9, 3.4)}${led([70, 82], 58, 9, 3.4)}${led([70, 82], 64, 9, 3.4)}${led([70, 82], 70, 9, 3.4)}</g>
    </g></g></g>${props(82, 14)}`;
}

/** Pila: tres ventanas en escalera, una por hilo; la de delante es la activa y lleva la cara. */
function pila() {
  const bar = (x) => `<g class="k-blink"><rect class="k-bar" x="${x}" y="53" width="9" height="11" rx="4.5"/><g class="k-look"><g class="k-glance"><circle class="k-gl" cx="${x + 3}" cy="57" r="1.7"/></g></g></g>`;
  return `
    <ellipse class="k-shadow" cx="42" cy="94" rx="36" ry="2.8"/>
    <g class="k-pose"><g class="k-react"><g class="k-squash">
      <g class="k-card c3"><path class="k-tab-lo" d="M34.5 16.5V11.5Q34.5 8.5 37.5 8.5H52L58 16.5Z"/><rect class="k-frame dim" x="34.5" y="16.5" width="57" height="42"/><g class="lg"><path class="k-tx" d="M40 24h30M40 29h22M40 34h26"/><circle class="k-dot g" cx="85" cy="22" r="2.2"/></g></g>
      <g class="k-card c2"><path class="k-tab-idle" d="M21.5 28.5V23.5Q21.5 20.5 24.5 20.5H39L45 28.5Z"/><rect class="k-frame" x="21.5" y="28.5" width="61" height="46"/><path class="k-hi" d="M23 73V30H81"/><g class="lg"><path class="k-tx" d="M60 38h16M60 43h12"/><circle class="k-dot a" cx="76" cy="34" r="2.2"/></g></g>
      <g class="k-card c1">
        <path class="k-crack" d="M62 43l-6 8 4 3-6 9"/>
        ${tab('M8.5 42.5V37.5Q8.5 34.5 11.5 34.5H26L32 42.5Z', '<rect class="k-box" x="12" y="37" width="4.5" height="4.5"/>', '<path class="k-lines" d="M19 38H26M19 40.5H26"/>', 'M10 42V37.5Q10 36 11.5 36H25')}
        <rect class="k-frame" x="8.5" y="42.5" width="61" height="45"/>
        <path class="k-hi" d="M10 86V44H68"/><path class="k-sh" d="M10.5 86.5H68.5V44.5"/>
        <rect class="k-screen" x="14.5" y="48.5" width="49" height="22"/>
        <g class="lg"><rect class="k-scan" x="15" y="49" width="48" height="2"/></g>
        <g class="k-face"><g class="k-eyes">${bar(23)}${bar(46)}<path class="k-x" d="M23.5 54.5L31.5 62.5M31.5 54.5L23.5 62.5M46.5 54.5L54.5 62.5M54.5 54.5L46.5 62.5"/></g>
          ${brows([22, 33], [45, 56], 51.2)}${mouth(39, 67.6, 4.4)}${cheeks(19, 59, 65)}</g>
        <g class="k-leds">${led([15, 22, 29, 36, 43], 75, 4.5, 9)}</g>
      </g>
    </g></g></g>${props(80, 2)}`;
}

const FIGURES = { ventana, caja, pila };

export const KINDS = ['ventana', 'caja', 'pila'];
export const MOODS = ['running', 'waiting', 'idle', 'error'];

/** Alcance máximo de la mirada (unidades del viewBox) por figura. */
const LOOK = { ventana: 3.4, caja: 3.2, pila: 1.8 };
const live = new Set();
const blinkTimer = new WeakMap();

/* ── comportamiento ── */

/** Transición animada entre ánimos: anticipación, estirón, asentamiento con muelle y seguimiento de la pestaña; el error además tiembla. */
function transition(svg, mood) {
  if (calm() || !svg.isConnected || !svg.clientWidth) return;
  const T = M.mascot.trans, squash = $(svg, '.k-squash'), tabEl = $(svg, '.k-tab'), react = $(svg, '.k-react');
  const slow = mood === 'idle' ? 1.6 : 1;
  animate(squash, { scaleX: [{ to: 1.07, duration: T.anticip }, { to: 0.96, duration: T.stretch * slow }, { to: 1, duration: T.settle, ease: springOf(T.spring) }], scaleY: [{ to: mood === 'idle' ? 1.03 : 0.88, duration: T.anticip }, { to: mood === 'idle' ? 0.95 : 1.08, duration: T.stretch * slow }, { to: 1, duration: T.settle, ease: springOf(T.spring) }] });
  animate(tabEl, { rotate: [{ to: -T.tab, duration: T.anticip }, { to: T.tab * 1.4, duration: T.stretch }, { to: -T.tab * 0.5, duration: 160 }, { to: 0, duration: 200 }] });
  if (mood === 'error') animate(react, { translateX: [{ to: -3, duration: 50 }, { to: 3, duration: 60 }, { to: -2, duration: 60 }, { to: 1.5, duration: 60 }, { to: 0, duration: 80 }] });
  else if (mood !== 'idle') animate(react, { translateY: [{ to: 0, duration: T.anticip }, { to: mood === 'waiting' ? -7 : -4, duration: T.stretch }, { to: 0, duration: T.settle, ease: springOf(T.spring) }] });
}

/** Aplica el ánimo a una figura y lanza su transición; la primera vez solo lo fija. */
export function setMoodOne(svg, mood) {
  const prev = svg.dataset.mood;
  if (prev === mood) return;
  svg.dataset.mood = mood;
  if (prev) transition(svg, mood);
}

/** Fija el ánimo (running | waiting | idle | error) en todas las mascotas pintadas. */
export function setMood(mood) { for (const s of [...live]) { if (s.isConnected) setMoodOne(s, mood); else live.delete(s); } }

/** Parpadeo: rápido y alerta al trabajar, lento y soñoliento en reposo; a veces doble. Sin parpadeo con error. */
function blink(svg) {
  const mood = svg.dataset.mood;
  if (!calm() && mood !== 'error' && svg.clientWidth && !document.hidden) {
    const slow = mood === 'idle', eyes = $$(svg, '.k-blink'), d = slow ? M.mascot.blink * 1.7 : M.mascot.blink;
    animate(eyes, { scaleY: [{ to: 0.08, duration: d }, { to: 1, duration: d * 1.2 }] });
    if (!slow && Math.random() < 0.25) setTimeout(() => animate(eyes, { scaleY: [{ to: 0.08, duration: d }, { to: 1, duration: d * 1.2 }] }), d * 3);
  }
  schedule(svg);
}
function schedule(svg) {
  if (!svg.isConnected) { live.delete(svg); return; }
  const mood = svg.dataset.mood, [a, b] = mood === 'waiting' ? M.mascot.gapWait : mood === 'idle' ? M.mascot.gapIdle : M.mascot.gap;
  blinkTimer.set(svg, setTimeout(() => blink(svg), rnd(a, b)));
}

/** Sonrisa y saltito al pasar el cursor o hacer clic; la sonrisa dura `ms`. */
function happy(svg, ms) {
  svg.dataset.happy = 'true'; clearTimeout(happy.t?.get(svg));
  (happy.t ??= new WeakMap()).set(svg, setTimeout(() => { svg.dataset.happy = 'false'; }, ms));
}
function hover(svg) {
  happy(svg, M.mascot.hoverMs);
  if (calm()) return;
  animate($(svg, '.k-react'), { translateY: [{ to: -4, duration: 120 }, { to: 0, duration: 380, ease: springOf(M.mascot.spring) }] });
  animate($(svg, '.k-tab'), { rotate: [{ to: -9, duration: 110 }, { to: 5, duration: 140 }, { to: 0, duration: 200 }] });
}
function click(svg) {
  happy(svg, M.mascot.clickMs);
  if (calm()) return;
  const C = M.mascot.click;
  animate($(svg, '.k-react'), { translateY: [{ to: C.lift, duration: C.up }, { to: 0, duration: C.down, ease: springOf(C.spring) }] });
  animate($(svg, '.k-squash'), { scaleY: [{ to: 0.86, duration: 80 }, { to: 1.1, duration: 140 }, { to: 1, duration: 300, ease: springOf(C.spring) }], scaleX: [{ to: 1.08, duration: 80 }, { to: 0.94, duration: 140 }, { to: 1, duration: 300 }] });
  animate($(svg, '.k-tab'), { rotate: [{ to: -C.spin, duration: 140 }, { to: C.spin / 2, duration: 160 }, { to: 0, duration: 260 }] });
  animate($$(svg, '.k-blink'), { scaleY: [{ to: 0.08, duration: 70 }, { to: 1, duration: 140 }] });
}

/** Mirada al cursor: lee todos los rectángulos y luego escribe, con un solo cálculo por movimiento de puntero. */
let px = 0, py = 0, rafLook = 0;
function lookAll() {
  rafLook = 0;
  const rows = [...live].filter((s) => s.isConnected && s.clientWidth).map((s) => [s, s.getBoundingClientRect()]);
  for (const [svg, r] of rows) {
    const dx = px - (r.left + r.width / 2), dy = py - (r.top + r.height / 2), d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 220);
    const a = LOOK[svg.dataset.kind] * (svg.dataset.mood === 'error' ? 0.3 : 1), x = (dx / d) * k * a, y = (dy / d) * k * a;
    for (const l of $$(svg, '.k-look')) l.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px)`;
    $(svg, '.k-face').style.transform = `translate(${(x * 0.45).toFixed(2)}px,${(y * 0.3).toFixed(2)}px)`;
  }
}
addEventListener('pointermove', (e) => { if (calm()) return; px = e.clientX; py = e.clientY; if (!rafLook) rafLook = requestAnimationFrame(lookAll); }, { passive: true });

/**
 * Pinta la figura `kind` dentro de `el` y la conecta (parpadeo, mirada, hover, clic).
 * @param {HTMLElement} el Contenedor de la mascota.
 * @param {string} kind Una de KINDS.
 * @param {'sm'|'lg'} [size] `lg` añade los detalles de la versión grande.
 * @returns {SVGElement} El svg creado.
 */
export function drawMascot(el, kind, size = 'sm') {
  const old = $(el, 'svg.pk'); if (old) { clearTimeout(blinkTimer.get(old)); live.delete(old); }
  el.innerHTML = `<svg class="pk" viewBox="0 0 100 100" aria-hidden="true" focusable="false" data-kind="${kind}" data-size="${size}" data-happy="false">${FIGURES[kind]()}</svg>`;
  el.dataset.kind = kind;
  const svg = $(el, 'svg.pk'); live.add(svg); schedule(svg);
  if (!el.dataset.wired) {
    el.dataset.wired = '1';
    el.addEventListener('pointerenter', () => { const s = $(el, 'svg.pk'); if (s) hover(s); });
    el.addEventListener('click', () => { const s = $(el, 'svg.pk'); if (s) click(s); });
  }
  return svg;
}
