/* UI completa en lenguaje TUI con datos simulados. Todo es texto: spinners braille, gauges 1/8, sparklines y half-blocks. */
import { ROCKET } from '../crt-app/sprites.js';
import { gauge, spark, halfBlocks } from './tui-lib.js';

const $ = (s) => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const BRAILLE = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';

const SESSIONS = [
  { id: 1, t: 'Revamp UI clásica', st: 'work', p: 'agent-team-claude', sub: 4 },
  { id: 2, t: 'usando rea necesito…', st: 'wait', p: 'agent-team-claude', note: 'permiso' },
  { id: 3, t: 'oye, usando equipo…', st: 'ask', p: 'agent-team-claude', note: 'pregunta' },
  { id: 4, t: 'CONTINUA', st: 'ok', p: 'agent-team-claude' },
  { id: 5, t: 'Podrías completar…', st: 'work', p: 'aima-facturas' },
  { id: 6, t: 'Migración DB', st: 'err', p: 'procasarebuild' },
];
const MISSIONS = [['Paridad visual Talk y…', '2/5'], ['Limpieza de worktrees', '1/3']];
const SUBS = [['visual-ux', 'Leyendo Tree.svelte', 'work'], ['funcional', 'Inventario de acciones', 'work'], ['estructural', 'Listo · 6 hallazgos', 'ok'], ['accesibilidad', 'Revisando landmarks', 'work']];
const MASCOT = {
  work: ['  ┌──────┐ ', '  │ ▓▓▒░ │ ', '  │ >_▌  │ ', '  └─┬──┬─┘ ', '    ▀▀▀▀   '],
  wait: ['  ┌──────┐ ?', '  │ ?    │ ', '  │ >_   │ ', '  └─┬──┬─┘ ', '    ▀▀▀▀   '],
  ok: ['  ┌──────┐ ✦', '  │ ✓ OK │ ', '  │ >_   │ ', '  └─┬──┬─┘ ', '    ▀▀▀▀   '],
  err: ['  ┌──────┐ ', '  │ ✗✗✗  │ ', '  │ >_!  │ ', '  └─┬──┬─┘ ', '    ▀▀▀▀   '],
};
const FRAMES = { work: ['░', '▒', '▓', '▒'] };

let sel = 1, tick = 0, view = 'chat';
const STG = { work: 'trabajando', wait: 'permiso', ask: 'pregunta', ok: 'listo', err: 'error' };
const dot = (s) => (s === 'work' ? `<span class="spin" data-sp>${BRAILLE[0]}</span>` : s === 'ok' ? '<span>●</span>' : s === 'err' ? '<span class="err">✗</span>' : '<span class="warn">◆</span>');

function renderBar() {
  const tabs = [['chat', 'F1 Chat'], ['missions', 'F2 Misiones'], ['usage', 'F3 Uso'], ['docs', 'F4 Docs'], ['settings', 'F5 Ajustes']];
  $('#topbar').innerHTML = `<b class="hi">AGENT-TEAM</b>` + tabs.map(([k, l]) => (k === view ? `<span class="inv">${l}</span>` : `<span class="dim">${l}</span>`)).join('') + `<span class="grow" style="flex:1"></span><span class="dim">Ctrl+K paleta</span>`;
}

function renderTree() {
  const t = $('#tree'); t.dataset.title = 'Sesiones';
  const wait = SESSIONS.filter((s) => s.note);
  const html = [`<div class="head">Te esperan <span class="warn">${wait.length}</span></div>`];
  const row = (s) => `<div class="row${s.id === sel ? ' sel' : ''}" data-id="${s.id}">${dot(s.st)}<span class="grow">${s.t}</span>${s.note ? `<span class="inv warn">${s.note}</span>` : s.sub ? `<span class="dim">x${s.sub}</span>` : ''}</div>`;
  wait.forEach((s) => html.push(row(s)));
  const byProj = {};
  SESSIONS.filter((s) => !s.note).forEach((s) => (byProj[s.p] ??= []).push(s));
  html.push('<div class="head">Proyectos</div>');
  Object.entries(byProj).forEach(([p, list]) => { html.push(`<div class="row dim">▾ ${p}</div>`); list.forEach((s) => html.push(row(s))); });
  html.push('<div class="head">Misiones</div>');
  MISSIONS.forEach(([n, f]) => html.push(`<div class="row"><span>▸</span><span class="grow">${n}</span><span class="dim">[${f}]</span></div>`));
  t.innerHTML = `<div class="in">${html.join('')}</div>`;
  t.querySelectorAll('.row[data-id]').forEach((r) => r.addEventListener('click', () => { sel = +r.dataset.id; renderTree(); renderChat(); renderSide(); }));
}

function chatBody() {
  const s = SESSIONS.find((x) => x.id === sel);
  const subs = s.sub ? `<div class="box"><h4>Subagentes · 3 activos</h4>${SUBS.map(([n, d, st]) => `<div class="row">${dot(st)}<span style="width:16ch">${n}</span><span class="dim grow">${d}</span>${st === 'ok' ? '<span>ok</span>' : ''}</div>`).join('')}</div>` : '';
  const perm = s.st === 'wait' ? `<div class="box perm"><h4>Permiso</h4>Bash: npm run build<div class="keys"><span><kbd>y</kbd> permitir</span><span><kbd>a</kbd> siempre</span><span><kbd>n</kbd> denegar</span></div></div>` : '';
  const ask = s.st === 'ask' ? `<div class="box perm"><h4>Pregunta · 3 opciones</h4>¿Qué lente priorizo?<div class="row sel">1 visual</div><div class="row">2 funcional</div><div class="row">3 estructural</div></div>` : '';
  return `<div class="msg user">usando equipo mejoras, necesito un revamp completo de la UI normal</div>
<div class="msg"><b>claude</b> Voy a lanzar cuatro lentes en paralelo y consolidar el informe.</div>
<div class="tool"><span>Read App.svelte</span><span>193 líneas</span></div>
<div class="tool"><span>Bash rg -n "Box" SidePanel.svelte</span><span>18 coincidencias</span></div>${subs}${perm}${ask}`;
}

function renderChat() {
  const s = SESSIONS.find((x) => x.id === sel);
  const c = $('#center'); c.dataset.title = s.t;
  const ctx = 42;
  c.innerHTML = `<div class="in"><div class="row dim" style="margin-bottom:6px"><span>${s.p} · master</span><span class="grow"></span><span>ctx [<span class="gauge" id="ctx-g">${gauge(ctx)}</span>] ${ctx}%</span><span>opus-5.5</span><span class="inv" id="ship-btn">Ship it</span></div><div id="chat-body">${chatBody()}</div></div>
<div class="composer"><div class="line"><span>❯</span><input id="msg" placeholder="escribe una orden · / comandos · @ archivos"><span class="cur"></span></div><div class="row dim"><span><kbd>Enter</kbd> envía</span><span><kbd>Esc</kbd> detiene</span><span class="grow"></span><span>${STG[s.st]}</span></div></div>`;
  $('#ship-btn').addEventListener('click', openShip);
  $('#msg').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.value.trim()) { toast('Orden enviada a la sesión'); e.target.value = ''; } });
}

function renderSide() {
  const s = SESSIONS.find((x) => x.id === sel);
  const m = MASCOT[s.st === 'ask' ? 'wait' : s.st];
  const usage = [3, 5, 4, 7, 6, 9, 8, 12, 10, 14, 11, 15];
  $('#side').dataset.title = 'Inspector';
  $('#side').innerHTML = `<div class="in">
<div class="head">Mascota</div><pre class="mascot" id="mascot">${m.join('\n')}</pre><div class="dim">estado: ${STG[s.st]}</div>
<div class="head">Plan 2/4</div><div>[${gauge(50, 20)}]</div>
<div class="row"><span>✓</span><span>Reconocimiento</span></div><div class="row"><span>✓</span><span>Lanzar lentes</span></div><div class="row"><span class="spin" data-sp>⠋</span><span>Mock de distribución</span></div><div class="row dim"><span>○</span><span>Consolidar informe</span></div>
<div class="head">Actividad</div><div class="row"><span class="grow">src/App.svelte</span><span class="dim">+18 -4</span></div><div class="row"><span class="grow">styles/tokens.css</span><span class="dim">+6 -2</span></div>
<div class="head">Tokens / min</div><div class="spark">${spark(usage)}</div>
<div class="head">Worktrees 9/16</div><div class="row"><span>▶</span><span class="grow">master</span><span class="dim">actual</span></div><div class="row"><span> </span><span class="grow">feat/misiones-notas</span><span class="dim">↓257</span></div></div>`;
}

function renderStatus() {
  $('#status').innerHTML = `<span>● CONECTADO</span><span class="dim">│</span><span>1 ms</span><span class="dim">│</span><span>2 te esperan · 2 trabajando</span><span style="flex:1"></span><span>15:34</span>`;
}

const GREENS = { 1: '#0a3d28', 2: '#0b8a57', 3: '#00ff9c', 4: '#b8ffe0', a: '#ff5c7a' };

function openShip() {
  const m = $('#ship'); m.hidden = false;
  const art = $('#ship-art'), msg = $('#ship-msg');
  const frames = ['compilando', 'probando', 'empaquetando', 'despegando'];
  let n = 0;
  const step = () => {
    if (m.hidden) return;
    const lift = Math.min(n * 2, 10);
    const rows = ROCKET.slice(); const pad = Array(10 - lift).fill(' '.repeat(rows[0].length));
    art.innerHTML = halfBlocks([...pad, ...rows], GREENS);
    msg.innerHTML = `<span class="dim">[</span>${gauge(Math.min(100, n * 12), 24)}<span class="dim">]</span> ${frames[Math.min(3, Math.floor(n / 3))]}…`;
    if (n++ < 9) setTimeout(step, reduced ? 0 : 260);
    else { msg.innerHTML = '<span class="inv">[ OK ]</span> publicado en main'; setTimeout(() => { m.hidden = true; toast('Ship it · publicado'); }, 1400); }
  };
  step();
}

function toast(t) { const e = el('div', 'toast', `<span class="dim">[tmux]</span> ${t}`); $('#toasts').append(e); setTimeout(() => e.remove(), 2600); }

const CMDS = ['Nueva sesión', 'Ship it', 'Ir a Misiones', 'Ir a Uso', 'Reiniciar servicio', 'Cambiar tema'];
function openFzf() {
  const m = $('#fzf'), input = $('#fzf-in'); m.hidden = false; input.value = ''; input.focus(); drawFzf('');
}
function drawFzf(q) {
  const list = CMDS.filter((c) => c.toLowerCase().includes(q.toLowerCase()));
  $('#fzf-list').innerHTML = list.map((c, i) => `<li class="${i ? '' : 'sel'}"><span>${c}</span><span class="dim">${list.length - i}/${CMDS.length}</span></li>`).join('');
}
$('#fzf-in').addEventListener('input', (e) => drawFzf(e.target.value));
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openFzf(); }
  if (e.key === 'Escape') { $('#fzf').hidden = true; $('#ship').hidden = true; }
});

const BOOT = ['agent-team 0.9 · inicializando', '[ OK ] cargando sesiones', '[ OK ] conectando con el servicio local', '[ OK ] restaurando proyectos', '[ OK ] listo'];
async function boot() {
  const b = $('#boot');
  if (reduced) { b.classList.add('out'); return; }
  for (const l of BOOT) { b.textContent += `${l}\n`; await new Promise((r) => setTimeout(r, 140)); }
  b.classList.add('out');
}
document.addEventListener('keydown', () => $('#boot').classList.add('out'), { once: true });

function loop() {
  tick++;
  document.querySelectorAll('[data-sp]').forEach((e) => { e.textContent = BRAILLE[tick % BRAILLE.length]; });
  const g = $('#ctx-g'); if (g) g.textContent = gauge(42 + (tick % 8 < 4 ? 0 : 1));
}

renderBar(); renderTree(); renderChat(); renderSide(); renderStatus(); boot();
if (!reduced) setInterval(loop, 90);
