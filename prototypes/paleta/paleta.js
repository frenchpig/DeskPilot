import { C, text, icon, ICONS, ROCKET, TERMINAL, OWL, CASSETTE, INVADER, PUF, sprite, paint, drawMascot, anim } from '../skins/crt-sprites.js';
import { halfBlocks, gauge, spark } from '../skins/tui-lib.js';

const $ = (s) => document.querySelector(s);
const swatches = (target, list) => { $(target).innerHTML = list.map(([n, hex, role]) => `<div style="background:${hex};color:${parseInt(hex.slice(1, 3), 16) > 140 ? '#000' : '#fff'}"><b>${n}</b>${hex}<span>${role}</span></div>`).join(''); };

swatches('#crt-sw', [
  ['dark', C.dark, 'sombras, fondo de pantalla'], ['mid', C.mid, 'texto secundario, bordes'], ['fg', C.fg, 'texto principal'], ['hi', C.hi, 'foco, selección, avisos'],
  ['ok', C.ok, 'acento conmutable: éxito'], ['err', C.err, 'acento conmutable: error'], ['fondo', '#0d0900', 'lienzo'],
]);
swatches('#tui-sw', [
  ['fg', '#00ff9c', 'texto, bordes activos'], ['hi', '#b8ffe0', 'títulos, selección'], ['dim', '#0b8a57', 'secundario, bordes'], ['faint', '#0a3d28', 'hover, guías'],
  ['sel', '#003d27', 'fila seleccionada'], ['warn', '#ffd166', 'permiso, pregunta'], ['err', '#ff5c7a', 'error'], ['bg', '#050a07', 'lienzo'],
]);

/* fuente e iconos */
const f = $('#crt-font').getContext('2d');
text(f, 'ABCDEFGHIJKLMNOPQRS', 1, 1, C.fg); text(f, 'TUVWXYZ 0123456789 ?!:', 1, 8, C.mid); text(f, '- . _ > /', 1, 15, C.hi);
const names = Object.keys(ICONS);
$('#crt-icons').width = names.length * 14;
names.forEach((n, i) => { const t = document.createElement('canvas'); t.width = t.height = 12; icon(t, n, C.fg); $('#crt-icons').getContext('2d').drawImage(t, i * 14, 0); });

/* sprites y mascotas CRT */
const fig = (label, w, h, draw, fps = 0, scale = 6) => {
  const fg = document.createElement('figure');
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.style.cssText = `width:${w * scale}px;height:${h * scale}px`;
  fg.append(cv, Object.assign(document.createElement('figcaption'), { textContent: label }));
  $('#crt-sprites').append(fg);
  if (fps) anim(cv, draw, fps); else draw(cv.getContext('2d'), 0);
};
fig('cohete 12×16', 12, 16, (g) => sprite(g, ROCKET, 0, 0));
fig('terminal', 16, 16, (g) => sprite(g, TERMINAL, 0, 0));
fig('búho', 16, 16, (g) => sprite(g, OWL, 0, 0));
fig('casete', 16, 16, (g) => sprite(g, CASSETTE, 0, 0));
fig('invader (2 frames)', 8, 6, (g, n) => { g.clearRect(0, 0, 8, 6); paint(g, INVADER[n % 2], 0, 0, { 1: C.fg }); }, 3, 8);
fig('puf (2 frames)', 5, 5, (g, n) => { g.clearRect(0, 0, 5, 5); paint(g, PUF[n % 2], 0, 0, { 1: C.hi }); }, 4, 8);
['terminal', 'owl', 'cassette'].forEach((k) => ['idle', 'running', 'waiting', 'ok', 'error'].forEach((s) => fig(`${k} · ${s}`, 20, 22, (g, n) => drawMascot(g, k, s, n), 8, 4)));

const rows = (t, list) => { $(t).innerHTML = list.map(([n, d]) => `<tr><td>${n}</td><td style="opacity:.7">${d}</td></tr>`).join(''); };
rows('#crt-anims', [
  ['Arranque BIOS', 'líneas POST con parpadeo y beep de onda cuadrada'], ['Ship it', 'cohete 128×96 por fases: carga, ignición, ascenso, estrellas, humo; fallo = explosión'],
  ['Mascotas', 'terminal / búho / casete con 5 estados y flotadores ?, Z, humo, destellos'], ['Invaders', 'subagentes como sprites de 2 frames'],
  ['Scanlines + rolling bar', 'capas fijas, conmutables'], ['Curvatura y aberración', 'shader three.js: barrel, RGB split (opcional)'],
  ['Foco', 'estática breve al cambiar de panel, brillo de fósforo'], ['Toasts / modales', 'entrada por pasos en 3 cuadros'],
  ['Niveles de movimiento', 'full / subtle / none + prefers-reduced-motion; pausa fuera de vista'], ['Sonido', 'beeps WebAudio, apagado por defecto'],
]);

/* TUI */
const GREENS = { 1: '#0a3d28', 2: '#0b8a57', 3: '#00ff9c', 4: '#b8ffe0', a: '#ff5c7a' };
$('#tui-hb').innerHTML = `${halfBlocks(ROCKET, GREENS)}`;
const BR = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
const live = $('#tui-live'); let k = 0;
const draw = () => { live.textContent = `spinner  ${BR[k % 10]}  trabajando\ngauge    [${gauge((k * 7) % 100, 16)}] ${(k * 7) % 100}%\nspark    ${spark([3, 5, 4, 7, 6, 9, 8, 12, 10, 14, 11, 15])}\ncursor   ${k % 2 ? '█' : ' '}\narranque [ OK ] listo`; };
draw(); setInterval(() => { k++; draw(); }, 140);
const MASCOTS = {
  trabajando: ['  ┌──────┐ ', '  │ ▓▒░  │ ', '  │ >_▌  │ ', '  └─┬──┬─┘ ', '    ▀▀▀▀   '],
  esperando: ['  ┌──────┐ ?', '  │ ?    │ ', '  │ >_   │ ', '  └─┬──┬─┘ ', '    ▀▀▀▀   '],
  listo: ['  ┌──────┐ ✦', '  │ ✓ OK │ ', '  │ >_   │ ', '  └─┬──┬─┘ ', '    ▀▀▀▀   '],
  error: ['  ┌──────┐ ', '  │ ✗✗✗  │ ', '  │ >_!  │ ', '  └─┬──┬─┘ ', '    ▀▀▀▀   '],
};
$('#tui-mascots').innerHTML = Object.entries(MASCOTS).map(([s, a]) => `<figure><pre style="font-size:12px;line-height:14px">${a.join('\n')}</pre><figcaption>terminal · ${s}</figcaption></figure>`).join('');
rows('#tui-anims', [
  ['Arranque', 'líneas [ OK ] tipo systemd, cualquier tecla salta'], ['Spinner braille', '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏ en sesiones, plan y subagentes'],
  ['Gauges 1/8', 'ctx, plan y Ship it con resolución de 1/8 de celda'], ['Sparklines', '▁▂▃▄▅▆▇█ para tokens por minuto'],
  ['Cursor de bloque', 'parpadeo steps(1) en el compositor'], ['Half-blocks', 'cohete y sprites como texto con ▀▄'],
  ['Toast tmux', '[tmux] mensaje entra por pasos desde la derecha'], ['Paleta fzf', 'Ctrl+K, filtro en vivo, contador n/total'],
  ['Ship it', 'cohete en half-blocks + gauge de fases + [ OK ]'], ['Movimiento reducido', 'sin parpadeo ni entradas; spinner estático'],
]);
