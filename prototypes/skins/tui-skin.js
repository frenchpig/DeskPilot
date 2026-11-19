/* Piel TUI: entrega al shell común glifos, gauges 1/8, spinners braille, mascotas ASCII y Ship it en texto. */
import { mount } from './shell.js';
import { gauge } from './tui-lib.js';
import { motion, beep } from './crt-sprites.js';

const BRAILLE = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
const GLYPHS = { chat: '▣', hist: '◷', missions: '⚑', usage: '▂▅', lib: '☰', palette: '⌕', settings: '≡', term: '>_' };
const LEDS = { ok: '●', empty: '○', waiting: '◆', error: '✗' };
const spin = (n) => BRAILLE[n % BRAILLE.length];

/** Mascotas ASCII: cada una devuelve las líneas del cuadro según estado y tic. */
const FACES = {
  terminal: { running: ['░▒▓', '▒▓░', '▓░▒'], idle: ['>_ ', '>_▌', '>_ '], waiting: ['?  ', '?_ ', '?  '], ok: ['✓ok', '✓ok', '✓ok'], error: ['✗✗✗', '!!!', '✗✗✗'] },
  owl: { running: ['◉ ◉', '● ◉', '◉ ●'], idle: ['– –', '– –', '- -'], waiting: ['◉ ◉', '◎ ◎', '◉ ◉'], ok: ['^ ^', '^ ^', '^ ^'], error: ['✗ ✗', 'x x', '✗ ✗'] },
  cassette: { running: ['◌ ◍', '◍ ◌', '◌ ◍'], idle: ['○ ○', '○ ○', '○ ○'], waiting: ['◎ ◎', '○ ○', '◎ ◎'], ok: ['● ●', '● ●', '● ●'], error: ['✗ ✗', '╳ ╳', '✗ ✗'] },
};
const FRAME = {
  terminal: (f) => ['┌─────┐', `│ ${f} │`, '└─┬─┬─┘', ' ▀▀▀▀▀ '],
  owl: (f) => [' ▲   ▲ ', '╭─────╮', `│ ${f} │`, '╰──▼──╯'],
  cassette: (f) => ['┌─────┐', `│ ${f} │`, '│ ▒▒▒ │', '└─────┘'],
};
const MARK = { waiting: '?', ok: '✦', error: '!', idle: 'z', running: ' ' };
const face = (kind, state, n) => { const f = FACES[kind][state] ?? FACES[kind].idle; return FRAME[kind](f[Math.floor(n / 3) % 3]).concat(MARK[state] ?? ' ').join('\n'); };

const W = 30;
/** Escena de una línea: estrellas que corren, cohete ▄█▶ con estela, explosión en fallo. */
function shipFrame(t, fail) {
  const cells = Array(W).fill(' ');
  for (let i = 0; i < 9; i++) { const sp = t > 2.2 ? 9 : 2, x = ((i * 7 + 3 - Math.floor(t * sp)) % W + W) % W; cells[x] = '·'; }
  let x = 2;
  if (t >= 3.4) x = fail ? 2 + Math.min(22, Math.floor((t - 3.4) ** 2 * 20)) : 2 + Math.floor((t - 3.4) ** 2 * 22);
  const boom = fail && x >= 24;
  const flame = t >= 2.2 ? (t < 3.4 ? '≈' : '≋≈') : '';
  if (boom) { const r = Math.min(4, Math.floor((t - 4.6) * 6)); for (let i = -r; i <= r; i++) if (x + i >= 0 && x + i < W) cells[x + i] = '*✦·✧'[Math.abs(i) % 4]; }
  else [...flame, ...'▄█▶'].reverse().forEach((c, i) => { const px = x - i + 2; if (px >= 0 && px < W) cells[px] = c; });
  let label = t < 1.2 ? `${3 - Math.floor(t / 0.4)}… listo` : t < 2.2 ? 'chequeo ok' : t < 3.4 ? 'ignición' : fail ? (t > 4.8 ? 'GAME OVER' : 'fallo') : t > 4.6 ? 'SHIP IT!' : 'en vuelo';
  if (!fail && t > 4.6) label = Math.floor(t * 4) % 2 ? 'SHIP IT!' : '';
  return `${cells.join('')}\n[${gauge(Math.min(100, t / 6.2 * 100), 18)}] ${label}`;
}

const skin = {
  label: 'TUI Verde',
  motion,
  mascots: [['terminal', 'Terminal'], ['owl', 'Búho'], ['cassette', 'Casete']],
  toggles: [['cursor', 'Cursor de bloque parpadeante'], ['frames', 'Marcos de caja']],
  motionLabel: () => ({ full: 'completo', subtle: 'sutil', none: 'ninguno' }[motion.level]),
  beep,
  icon: (id) => `<span class="glyph">${GLYPHS[id]}</span>`,
  bar: (pct, w = 14) => `<span class="gauge">${gauge(pct, w)}</span>`,
  working: () => '<span data-sp>⠋</span>',
  agent: (i, on) => `<i class="st ${on ? 'busy' : ''}" data-s="${on ? 'working' : 'ok'}"></i>`,
  chart: (vals) => { const m = Math.max(...vals), rows = []; for (let r = 5; r >= 0; r--) rows.push(vals.map((v) => (v / m * 6 > r ? ' ██ ' : '    ')).join('')); return `<pre class="chart">${rows.join('\n')}\n${vals.map((_, i) => ` ${'LMXJVSD'[i]}  `).join('')}</pre>`; },
  ship(host, { fail, done }) {
    const pre = Object.assign(document.createElement('pre'), { className: 'shipline' });
    host.replaceChildren(pre); let t = 0;
    const iv = setInterval(() => { t += 0.1; pre.textContent = shipFrame(t, fail); }, 100); pre.textContent = shipFrame(0, fail);
    const id = setTimeout(() => done(!fail), 6400); beep([392, 523, 659]);
    return () => { clearInterval(iv); clearTimeout(id); host.replaceChildren(); };
  },
  paint(root) {
    root.querySelectorAll('[data-mascot]').forEach((el) => { if (!el.firstChild) el.append(Object.assign(document.createElement('pre'), { className: 'ascii' })); el.firstChild.textContent = face(el.dataset.mascot, el.dataset.mstate, 0); });
    root.querySelectorAll('.st').forEach((e) => { e.textContent = e.dataset.s === 'working' ? spin(0) : LEDS[e.dataset.s] ?? '○'; });
  },
  tick(n) {
    const f = motion.level === 'none' ? 0 : n;
    document.querySelectorAll('[data-sp]').forEach((e) => { e.textContent = spin(f); });
    document.querySelectorAll('.st.busy').forEach((e) => { e.textContent = spin(f); });
    document.querySelectorAll('[data-mascot] .ascii').forEach((p) => { const el = p.parentElement; p.textContent = face(el.dataset.mascot, el.dataset.mstate, f); });
  },
  async boot() {
    const b = document.getElementById('boot'), lines = ['agent-team · inicializando', '[ OK ] cargando sesiones', '[ OK ] conectando con el servicio local', '[ OK ] restaurando proyectos', '[ OK ] listo'];
    document.addEventListener('keydown', () => b.classList.add('out'), { once: true });
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return b.classList.add('out');
    for (const l of lines) { b.textContent += `${l}\n`; await new Promise((r) => setTimeout(r, 130)); }
    b.classList.add('out');
  },
};
mount(skin);
