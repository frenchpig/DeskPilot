/* Prototipo: la UI completa de Agent Team en el lenguaje CRT pixelart. Datos simulados, interacciones reales. */
import {
  C, motion, reduced, setAccents, rect, sprite, paint, text, ctext, ROCKET, TERMINAL, INVADER, PUF,
  icon, drawMascot, beep, anim,
} from './sprites.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const blocks = (pct, n = 10) => { const k = Math.round(pct / 100 * n); return `${'▓'.repeat(k)}<i>${'░'.repeat(n - k)}</i>`; };

/* ───────── datos ───────── */
const SESSIONS = [
  { id: 's1', title: 'Revamp UI clásica', proj: 'agent-team-claude', state: 'working', ctx: 42, branch: 'master', meta: 'Trabajando · 4 subagentes · 3 min',
    subs: [['visual-ux', 'Leyendo Tree.svelte', 1], ['funcional', 'Inventario de acciones', 1], ['estructural', 'Listo · 6 hallazgos', 0], ['accesibilidad', 'Revisando landmarks', 1]],
    feed: [{ k: 'u', t: 'usando equipo mejoras, necesito un revamp completo de la UI normal' }, { k: 'a', t: 'Voy a lanzar cuatro lentes en paralelo y consolidar el informe.' },
      { k: 'tool', n: 'Read', t: 'App.svelte', r: '193 líneas' }, { k: 'tool', n: 'Bash', t: 'rg -n "Box" SidePanel.svelte', r: '18 coincidencias' }, { k: 'swarm' }] },
  { id: 's2', title: 'usando rea necesito…', proj: 'chizpa', state: 'waiting', ctx: 71, branch: 'main', meta: 'Permiso · Bash: npm run build',
    feed: [{ k: 'u', t: 'usando rea necesito que compiles el front' }, { k: 'a', t: 'Para comprobar el build necesito ejecutar un comando.' }, { k: 'perm', cmd: 'npm run build --prefix crates/desktop-tauri/ui' }] },
  { id: 's3', title: 'oye, usando equipo…', proj: 'wiwo.center', state: 'waiting', ctx: 18, branch: 'dev', meta: 'Pregunta · 3 opciones',
    feed: [{ k: 'u', t: 'oye, usando equipo revisa el flujo de tickets' }, { k: 'a', t: 'Encontré tres formas de resolverlo. ¿Cuál prefieres?' }, { k: 'ask', opts: ['Migrar a cola', 'Mantener polling', 'Híbrido'] }] },
  { id: 's4', title: 'CONTINUA', proj: 'agent-team-claude', state: 'ok', ctx: 55, branch: 'master', meta: 'Listo · hace 2 h',
    feed: [{ k: 'u', t: 'continúa con el fix de paridad' }, { k: 'tool', n: 'Edit', t: 'docs/cursor-parity.md', r: '+12 −3' }, { k: 'diff' }, { k: 'a', t: 'Listo: la paridad Claude|Cursor|Codex quedó documentada.' }] },
  { id: 's5', title: 'Podrías completar…', proj: 'aima-facturas', state: 'working', ctx: 33, branch: 'main', meta: 'Trabajando · Edit facturas.ts',
    feed: [{ k: 'u', t: 'Podrías completar el cálculo de IVA?' }, { k: 'tool', n: 'Edit', t: 'facturas.ts', r: 'en curso' }] },
  { id: 's6', title: 'Migración DB', proj: 'procasarebuild', state: 'error', ctx: 88, branch: 'wip', meta: 'Error · conexión perdida',
    feed: [{ k: 'u', t: 'corre la migración 0042' }, { k: 'a', t: 'La conexión con la base se cayó a mitad de la migración.' }, { k: 'panic' }] },
  { id: 's7', title: 'Sesión nueva', proj: 'agent-team-claude', state: 'empty', ctx: 0, branch: 'master', meta: 'Sin mensajes', feed: [] },
];
const MISSIONS = [
  { id: 'm1', title: 'Paridad visual Talk y Ops', state: 'running', done: 2, steps: ['Auditar componentes', 'Tokens compartidos', 'Migrar Talk', 'Migrar Ops', 'Revisión final'] },
  { id: 'm2', title: 'Limpieza de worktrees', state: 'paused', done: 1, steps: ['Listar ramas', 'Archivar fusionadas', 'Borrar huérfanas'] },
  { id: 'm3', title: 'Informe semanal green flags', state: 'done', done: 4, steps: ['Leer commits', 'Agrupar', 'Redactar', 'Publicar'] },
];
const DOCS = {
  README: '# README\n\nAgent Team: servicio local que coordina sesiones de Claude, Codex y Cursor.\n\n> agent-team --status\n3 agentes en línea · 0 errores',
  'cursor-parity': '# Paridad Claude | Cursor | Codex\n\nMisma superficie para los tres agentes, salvo excepción documentada.\n\n- planes, Ask, MCP y force\n- TUI respond/interrupt\n- CTX: result.usage + ventana inferida',
  'ui-shell': '# UI clásica del escritorio\n\nRail de vistas, árbol de sesiones, centro de chat e inspector.\nUn propietario por dato: cabecera = identidad, panel = métricas, barra = estado.',
  graphify: '# Reporte de graphify\n\nGrafo de 1.204 nodos y 3.870 aristas.\nComunidades: shell, chat, misiones, mundo, temas.',
};
const VIEWS = [['chat', 'Chat'], ['missions', 'Misiones'], ['usage', 'Uso'], ['docs', 'Docs'], ['settings', 'Ajustes']];
const MASCOT = { state: 'idle', kind: 'terminal' };
const ST = { view: 'chat', active: 's1', tab: 'work', offline: false, term: false, accents: true };
const stateOf = (s) => ({ working: 'running', waiting: 'waiting', ok: 'ok', error: 'error', empty: 'idle' })[s.state];
const sess = (id = ST.active) => SESSIONS.find((s) => s.id === id);
const LED = { working: 'busy', waiting: 'wait', ok: 'ok', error: 'err', empty: '' };

/* ───────── toasts, sonido y estática ───────── */
function toast(title, msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = `<b>▒ ${esc(title)} ▒</b>${esc(msg)}`;
  $('toasts').append(t); beep([440, 440]);
  setTimeout(() => { t.classList.add('tear'); setTimeout(() => t.remove(), 450); }, 3800);
}
const fsG = $('focus-static').getContext('2d');
function focusStatic() {
  if (reduced || motion.level === 'none') return;
  let k = 0; $('focus-static').classList.add('on');
  const id = setInterval(() => {
    const d = fsG.createImageData(80, 45);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data.set([v, v * 0.69, 0, 255], i); }
    fsG.putImageData(d, 0, 0);
    if (++k > 7) { clearInterval(id); $('focus-static').classList.remove('on'); }
  }, 35);
}
addEventListener('focus', focusStatic);
function glare() { const el = $('glare'); el.classList.remove('go'); void el.offsetWidth; if (motion.level !== 'none' && !reduced) el.classList.add('go'); }
setInterval(glare, 40000);

/* ───────── rail ───────── */
function renderRail() {
  const waiting = SESSIONS.some((s) => s.state === 'waiting');
  $('rail').innerHTML = VIEWS.map(([id, name]) => `<button class="nav" type="button" data-view="${id}" title="${name}" aria-label="${name}"${ST.view === id ? ' aria-current="page"' : ''}><canvas width="12" height="12" data-icon="${id}"></canvas>${id === 'chat' && waiting ? '<span class="dot"></span>' : ''}</button>`).join('')
    + '<div class="sp"></div><button class="nav" type="button" data-act="palette" title="Paleta (Ctrl K)" aria-label="Paleta de comandos"><span class="glow" style="font-size:26px">⌘K</span></button>'
    + '<canvas id="rail-mascot" class="mascot" width="20" height="22" title="Estado global de los agentes"></canvas><span class="mlabel" id="rail-state">—</span>';
  $('rail').querySelectorAll('[data-icon]').forEach((cv) => icon(cv, cv.dataset.icon, ST.view === cv.dataset.icon ? C.hi : C.mid));
  $('rail').querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => go(b.dataset.view); });
  $('rail').querySelector('[data-act=palette]').onclick = openPalette;
  anim($('rail-mascot'), (g, n) => { drawMascot(g, MASCOT.kind, MASCOT.state, n); }, 7);
  $('rail-mascot').onclick = () => { MASCOT.kind = { terminal: 'owl', owl: 'cassette', cassette: 'terminal' }[MASCOT.kind]; toast('MASCOTA', `Ahora: ${MASCOT.kind}`); };
  updateMascot();
}
function updateMascot() {
  const any = (st) => SESSIONS.some((s) => s.state === st);
  MASCOT.state = ST.offline ? 'error' : any('waiting') ? 'waiting' : any('error') && !any('working') ? 'error' : any('working') ? 'running' : 'ok';
  const lbl = $('rail-state');
  if (lbl) lbl.textContent = { running: 'TRABAJA', waiting: 'TE ESPERA', error: ST.offline ? 'SIN RED' : 'ERROR', ok: 'LISTO' }[MASCOT.state];
}

/* ───────── árbol de sesiones ───────── */
function rowHtml(s) {
  const chip = s.state === 'waiting' ? `<span class="chip solid">${s.id === 's2' ? 'permiso' : 'pregunta'}</span>` : s.subs ? `<span class="chip">×${s.subs.filter((x) => x[2]).length}</span>` : '<span></span>';
  return `<button class="row" type="button" data-id="${s.id}"${ST.active === s.id ? ' aria-current="true"' : ''}><i class="st ${LED[s.state]}"></i><span class="t">${esc(s.title)}</span>${chip}<span class="m">${esc(s.meta)}</span></button>`;
}
function renderTree() {
  const waiting = SESSIONS.filter((s) => s.state === 'waiting');
  const projects = [...new Set(SESSIONS.map((s) => s.proj))];
  $('tree').innerHTML = `<div class="th"><h3>SESIONES</h3><span class="sp"></span><button class="pri" type="button" data-act="new">+ Nueva</button></div>
    <button class="search" type="button" data-act="palette" style="background:transparent;min-height:0"><span>Filtrar sesiones…</span><kbd>Ctrl K</kbd></button>
    <div class="tb">
      <div class="sec"><span>Te esperan</span><span>${waiting.length}</span></div>${waiting.map(rowHtml).join('') || '<div class="m" style="color:var(--dim)">Nada pendiente</div>'}
      <div class="sec"><span>Proyectos</span><span>${projects.length} · ${SESSIONS.length}</span></div>
      ${projects.map((p) => `<div class="proj">▾ ${esc(p)}</div>${SESSIONS.filter((s) => s.proj === p && s.state !== 'waiting').map(rowHtml).join('')}`).join('')}
      <div class="sec"><span>Misiones</span><span>${MISSIONS.filter((m) => m.state === 'running').length}</span></div>
      ${MISSIONS.map((m) => `<button class="row" type="button" data-mission="1"><i class="st ${m.state === 'running' ? 'busy' : m.state === 'done' ? 'ok' : ''}"></i><span class="t">${esc(m.title)}</span><span class="chip">${m.done}/${m.steps.length}</span></button>`).join('')}
    </div><div class="tf"><button type="button" data-act="open" style="width:100%">Abrir proyecto…</button></div>`;
  $('tree').querySelectorAll('[data-id]').forEach((b) => { b.onclick = () => selectSession(b.dataset.id); });
  $('tree').querySelectorAll('[data-mission]').forEach((b) => { b.onclick = () => go('missions'); });
  $('tree').querySelector('[data-act=new]').onclick = () => { selectSession('s7'); toast('SESIÓN', 'Sesión nueva en agent-team-claude'); };
  $('tree').querySelector('[data-act=palette]').onclick = openPalette;
  $('tree').querySelector('[data-act=open]').onclick = () => toast('PROYECTO', 'Selector de carpeta (simulado)');
}

/* ───────── centro: chat ───────── */
function typeInto(el, str, cps = 60) {
  if (reduced || motion.level === 'none') { el.textContent = str; return Promise.resolve(); }
  return new Promise((res) => {
    let i = 0; const label = document.createTextNode(''), cur = document.createElement('span');
    cur.className = 'blink'; cur.textContent = '█'; el.replaceChildren(label, cur);
    const id = setInterval(() => {
      i += 2; label.data = str.slice(0, i);
      if (i >= str.length || !el.isConnected) { clearInterval(id); cur.remove(); label.data = str; res(); }
    }, 1000 / cps * 2);
  });
}
function feedItem(it, s) {
  if (it.k === 'u') return `<div class="msg-u">${esc(it.t)}</div>`;
  if (it.k === 'a') return `<div class="msg-a"><span class="who">${s.agent ?? 'CLAUDE'}</span><span class="atext">${esc(it.t)}</span></div>`;
  if (it.k === 'tool') return `<div class="tool${it.run ? ' run' : ''}"><b>${esc(it.n)}</b> ${esc(it.t)} <span class="sp"></span>${esc(it.r ?? '')}</div>`;
  if (it.k === 'swarm') return `<div class="card swarm"><h5>SUBAGENTES <span class="chip">${s.subs.filter((x) => x[2]).length} activos</span></h5>${s.subs.map(([n, t, a], i) => `<div class="ag"><canvas width="10" height="8" data-inv="${i}" data-on="${a}"></canvas><span>${esc(n)}</span><span style="color:var(--mut)">${esc(t)}</span><span>${a ? '…' : 'ok'}</span></div>`).join('')}</div>`;
  if (it.k === 'perm') return `<div class="card perm" id="perm"><h5>PERMISO PEDIDO <span class="chip">Bash</span><span class="sp"></span><kbd>Y</kbd> <kbd>N</kbd></h5><code>${esc(it.cmd)}</code><div class="acts"><button class="pri" type="button" data-perm="y">Permitir</button><button type="button" data-perm="a">Siempre en este proyecto</button><button class="ghost" type="button" data-perm="n">Denegar</button></div></div>`;
  if (it.k === 'ask') return `<div class="card"><h5>PREGUNTA</h5><div class="acts">${it.opts.map((o) => `<button type="button" data-ask="${esc(o)}">${esc(o)}</button>`).join('')}</div></div>`;
  if (it.k === 'diff') return '<div class="card code diff"><div class="del">- const phase = "idle";</div><div class="add">+ const phase = "preparing";</div><div class="add">+ beep(RAMP_UP);</div></div>';
  if (it.k === 'panic') return '<pre class="panic" id="panic"></pre>';
  return '';
}
function renderChat() {
  const s = sess();
  const head = `<header class="head"><div class="ttl"><b>${esc(s.title)}</b><small>${esc(s.proj)} · ${esc(s.branch)}</small></div>
    <span class="chip${s.state === 'waiting' ? ' solid' : ''}">${{ working: 'Trabajando', waiting: 'Te espera', ok: 'Listo', error: 'Error', empty: 'Lista' }[s.state]}</span>
    ${s.state === 'working' ? '<canvas id="pacbar" class="pacbar px" width="128" height="16"></canvas>' : ''}
    <span class="sp"></span><span class="ctx">CTX <span class="bar">${blocks(s.ctx, 8)}</span> ${s.ctx}%</span>
    <button type="button" data-act="model">Opus 5.5 ▾</button><button class="pri" type="button" data-act="ship">Ship it</button></header>
    <div class="recent">${SESSIONS.filter((x) => x.state !== 'empty').slice(0, 5).map((x) => `<button class="tab" type="button" data-id="${x.id}"${x.id === s.id ? ' aria-current="true"' : ''}><i class="st ${LED[x.state]}"></i>${esc(x.title)}</button>`).join('')}</div>`;
  const body = s.state === 'empty' && !s.feed.length
    ? `<div class="empty"><canvas id="empty-owl" width="20" height="22"></canvas><h4>Sesión nueva en ${esc(s.proj)}</h4><div>Escribe una orden, usa / para comandos o @ para archivos.</div><div class="sugs"><button type="button" data-sug="/equipo-mejoras">/equipo-mejoras</button><button type="button" data-sug="/commit">/commit</button><button type="button" data-sug="Retomar CONTINUA">Retomar «CONTINUA»</button></div></div>`
    : `<div class="col">${s.feed.map((it) => feedItem(it, s)).join('')}</div>`;
  $('center').innerHTML = `${head}<section class="feed" id="feed">${body}<div class="offline-cover"><div><canvas id="nosig" width="64" height="48"></canvas><div class="glow" style="font-size:30px">SIN SEÑAL</div><div style="color:var(--mut)">Reconectando con el servicio local…</div></div></div></section>
    <div class="composer"><div class="box"><textarea id="input" placeholder="Escribe una orden · / comandos · @ archivos" aria-label="Mensaje"></textarea>
    <div class="tools"><button type="button" class="ghost" title="Adjuntar">+</button><button type="button" class="ghost" title="Archivo">@</button><button type="button" class="ghost" title="Comandos">/</button><span class="sp"></span><span><kbd>Enter</kbd> envía</span>${s.state === 'working' ? '<button type="button" data-act="stop">Detener <kbd>Esc</kbd></button>' : ''}<button class="pri" type="button" data-act="send">Enviar</button></div></div></div>`;
  bindChat(s);
  const feed = $('feed'); feed.scrollTop = feed.scrollHeight;
}
function bindChat(s) {
  $('center').querySelectorAll('[data-id]').forEach((b) => { b.onclick = () => selectSession(b.dataset.id); });
  $('center').querySelector('[data-act=ship]').onclick = () => openShip(false);
  $('center').querySelector('[data-act=model]').onclick = () => toast('MODELO', 'Selector de modelo (simulado)');
  $('center').querySelector('[data-act=send]').onclick = send;
  $('center').querySelector('[data-act=stop]')?.addEventListener('click', () => { s.state = 'ok'; s.meta = 'Detenido'; refresh(); });
  $('input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  $('center').querySelectorAll('[data-sug]').forEach((b) => { b.onclick = () => { $('input').value = b.dataset.sug; $('input').focus(); }; });
  $('center').querySelectorAll('[data-perm]').forEach((b) => { b.onclick = () => resolvePerm(s, b.dataset.perm); });
  $('center').querySelectorAll('[data-ask]').forEach((b) => { b.onclick = () => resolveAsk(s, b.dataset.ask); });
  const pac = $('pacbar'); if (pac) pacman(pac);
  const swarm = $('center').querySelectorAll('[data-inv]'); swarm.forEach((cv) => invader(cv));
  const owl = $('empty-owl'); if (owl) anim(owl, (g, n) => drawMascot(g, 'owl', 'idle', n), 7);
  const ns = $('nosig'); if (ns) noSignal(ns);
  const pn = $('panic'); if (pn) panicDump(pn);
}
function pacman(cv) {
  const PAC = { open: ['..111..', '.1111..', '11111..', '1111...', '11111..', '.1111..', '..111..'], shut: ['..111..', '.11111.', '1111111', '1111111', '1111111', '.11111.', '..111..'] };
  const GHOST = ['..111..', '.11111.', '1011101', '1111111', '1111111', '1111111', '1.1.1.1'];
  anim(cv, (g, n) => {
    const p = (n % 70) / 70, px = 4 + p * 110;
    for (let i = 0; i < 20; i++) { const x = 8 + i * 5.6; if (x > px + 4) rect(g, x, 8, 2, 2, i % 7 === 0 ? C.hi : C.mid); }
    paint(g, n % 2 ? PAC.open : PAC.shut, Math.round(px), 4, { 1: C.hi });
    paint(g, GHOST, Math.round(px) - 22, 4, { 1: C.err, 0: C.dark });
  }, 12);
}
function invader(cv) {
  const on = cv.dataset.on === '1', i = Number(cv.dataset.inv);
  anim(cv, (g, n) => { paint(g, INVADER[(n + i) % 2], 1, 1, { 1: on ? (i % 2 ? C.fg : C.hi) : C.dark }); }, 6);
}
function noSignal(cv) {
  anim(cv, (g, n) => {
    const d = g.createImageData(64, 48);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 230; d.data.set([v, v * 0.69, 0, 255], i); }
    g.putImageData(d, 0, 0); rect(g, 12, 18, 40, 11, '#000'); if (n % 6 < 4) ctext(g, 'NO SIGNAL', 64, 21, C.hi);
  }, 14);
}
function panicDump(el) {
  const lines = [];
  const id = setInterval(() => {
    if (!el.isConnected) return clearInterval(id);
    const hex = () => (Math.random() * 255 | 0).toString(16).toUpperCase().padStart(2, '0');
    lines.push(`0x${(Math.random() * 65535 | 0).toString(16).toUpperCase().padStart(4, '0')}: ${Array.from({ length: 8 }, hex).join(' ')}`);
    if (lines.length > 7) lines.shift();
    el.innerHTML = `<b>KERNEL PANIC — migrate worker</b>${lines.join('\n')}\nSIGPIPE: conexión con la base perdida`;
  }, 180);
}

/* Simulación de una orden: tools, pac-man, permiso opcional y aviso al terminar */
function pushFeed(s, it) { s.feed.push(it); if (ST.active === s.id && ST.view === 'chat') renderChat(); }
async function send() {
  const s = sess(), box = $('input'), msg = box.value.trim();
  if (!msg || s.state === 'working') return;
  s.feed.push({ k: 'u', t: msg }); s.state = 'working'; s.meta = 'Trabajando · pensando…'; refresh();
  await wait(700);
  s.feed.push({ k: 'tool', n: 'Read', t: 'App.svelte', r: '193 líneas', run: false }); refresh(); await wait(900);
  s.feed.push({ k: 'tool', n: 'Grep', t: 'rg -n "Box"', r: '18 coincidencias' }); refresh(); await wait(900);
  if (/build|compil|test/i.test(msg)) {
    s.state = 'waiting'; s.meta = 'Permiso · Bash'; s.feed.push({ k: 'perm', cmd: 'npm run build --prefix crates/desktop-tauri/ui' }); refresh();
    toast('PERMISO', `${s.title} te espera`); beep([660, 880, 660]); return;
  }
  await finish(s, 'Listo. Apliqué el cambio y verifiqué que el flujo completo funcione.');
}
async function finish(s, answer) {
  s.feed.push({ k: 'a', t: answer }); s.state = 'ok'; s.meta = 'Listo · ahora'; refresh();
  toast('IMPRESORA 01', `${s.title}: tarea completada.`); beep([523, 659, 784, 1047]);
}
async function resolvePerm(s, how) {
  s.feed = s.feed.filter((x) => x.k !== 'perm');
  if (how === 'n') { s.state = 'ok'; s.meta = 'Permiso denegado'; s.feed.push({ k: 'a', t: 'Entendido, no ejecuto el comando.' }); refresh(); return; }
  s.state = 'working'; s.meta = 'Trabajando · Bash'; s.feed.push({ k: 'tool', n: 'Bash', t: 'npm run build', r: 'ok · 12 s' }); refresh();
  await wait(1600); await finish(s, 'El build pasó sin errores.');
}
async function resolveAsk(s, opt) {
  s.feed = s.feed.filter((x) => x.k !== 'ask'); s.feed.push({ k: 'u', t: opt }); s.state = 'working'; s.meta = 'Trabajando'; refresh();
  await wait(1800); await finish(s, `Voy con «${opt}». Cambio aplicado.`);
}

/* ───────── inspector ───────── */
function renderSide() {
  const s = sess();
  const tabs = [['work', 'Trabajo'], ['state', 'Estado'], ['log', 'Registro']];
  let body = '';
  if (ST.tab === 'work') {
    const plan = [['Reconocimiento', 1], ['Lanzar lentes', 1], ['Mock de distribución', 0], ['Consolidar informe', 0]];
    body = `<div class="card"><h5>ACTIVIDAD <span class="sp"></span><span class="chip">${s.state === 'working' ? 'Edit' : '—'}</span></h5><div class="file"><b>src/App.svelte</b><span>+18 −4</span></div><div class="file"><b>styles/tokens.css</b><span>+6 −2</span></div></div>
      <div class="card"><h5>PLAN <span class="sp"></span>2 / 4</h5><div class="bar" style="margin-bottom:4px">${blocks(50, 16)}</div>${plan.map(([t, d], i) => `<div class="file"><b>${d ? '✓' : i === 2 ? '●' : '○'} ${t}</b></div>`).join('')}</div>
      <div class="card"><h5>SUBAGENTES <span class="sp"></span>${s.subs?.length ?? 0}</h5>${(s.subs ?? []).map(([n, , a]) => `<div class="file"><b><i class="st ${a ? 'busy' : 'ok'}"></i> ${esc(n)}</b><span>${a ? '1:40' : '2:55'}</span></div>`).join('') || '<div class="file">Sin subagentes</div>'}</div>
      <div class="card"><h5>WORKTREES <span class="sp"></span>9 de 16</h5><div class="file"><b>▶ ${esc(s.branch)}</b><span>actual</span></div><div class="file"><b>feat/misiones-notas</b><span>↓257</span></div><div class="file"><b>feat/mundo-crt</b><span>↓50</span></div></div>`;
  } else if (ST.tab === 'state') {
    body = `<div class="card"><h5>CONTEXTO</h5><div class="meter"><div class="top"><span>Usado</span><b>${s.ctx} %</b></div><div class="bar">${blocks(s.ctx, 14)}</div><small style="color:var(--dim)">${s.ctx * 10}k de 1000k</small></div><button type="button" data-act="compact">Compactar</button></div>
      <div class="card"><h5>SEMANA</h5><div class="meter"><div class="top"><span>Cupo</span><b>42 %</b></div><div class="bar">${blocks(42, 14)}</div><small style="color:var(--dim)">Renueva en 3 d 14 h</small></div></div>
      <div class="card"><h5>AGENTE</h5><div class="file"><b>Claude</b><span>Opus 5.5 · Auto</span></div></div>`;
  } else body = '<pre class="log card" id="log"></pre>';
  $('side').innerHTML = `<div class="stabs" role="tablist">${tabs.map(([id, n]) => `<button type="button" role="tab" data-tab="${id}" aria-selected="${ST.tab === id}">${n}</button>`).join('')}</div><div class="sb">${body}</div>`;
  $('side').querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { ST.tab = b.dataset.tab; renderSide(); }; });
  $('side').querySelector('[data-act=compact]')?.addEventListener('click', () => { s.ctx = Math.max(8, s.ctx - 30); toast('COMPACTAR', `Contexto al ${s.ctx} %`); refresh(); });
  const log = $('log'); if (log) {
    const rows = [];
    const id = setInterval(() => {
      if (!log.isConnected) return clearInterval(id);
      rows.push(`${new Date().toTimeString().slice(0, 8)} ${pick(['tool.start Read', 'tool.end Grep', 'agent.spawn visual-ux', 'ctx.update', 'ws.ping 1ms'])}`);
      if (rows.length > 12) rows.shift(); log.textContent = rows.join('\n');
    }, 600);
  }
}

/* ───────── estado ───────── */
function renderStatus() {
  const w = SESSIONS.filter((s) => s.state === 'waiting').length, b = SESSIONS.filter((s) => s.state === 'working').length;
  $('status').innerHTML = `<span><i class="st ${ST.offline ? 'err' : 'ok'}"></i> ${ST.offline ? 'DESCONECTADO' : 'CONECTADO · 1 ms'}</span><span>${w} te esperan · ${b} trabajando</span><span class="sp"></span>
    <button class="ghost" type="button" data-act="offline" style="min-height:22px">${ST.offline ? 'Reconectar' : 'Simular corte'}</button><span id="clock"></span>`;
  $('status').querySelector('[data-act=offline]').onclick = toggleOffline;
}
setInterval(() => { const c = $('clock'); if (c) { const d = new Date(); c.innerHTML = `${String(d.getHours()).padStart(2, '0')}<span${d.getSeconds() % 2 ? ' style="opacity:.3"' : ''}>:</span>${String(d.getMinutes()).padStart(2, '0')}`; } }, 500);
function toggleOffline() {
  ST.offline = !ST.offline; $('app').dataset.offline = ST.offline ? 'on' : 'off';
  if (ST.offline) { toast('SIN SEÑAL', 'Se perdió la conexión.'); beep([220, 165]); } else { focusStatic(); toast('EN LÍNEA', 'Conexión restablecida.'); beep([880]); }
  updateMascot(); renderStatus();
}

/* ───────── vistas ───────── */
function viewShell(h1, sub, inner) { return `<div class="view view-in"><h1>${h1} <span class="blink">█</span></h1><p class="sub">${sub}</p>${inner}</div>`; }
function renderMissions() {
  $('center').innerHTML = viewShell('MISIONES', 'Trabajo coordinado entre agentes. Cada una avanza por pasos.', `<div class="grid2">${MISSIONS.map((m) => `
    <div class="card mission"><h5><i class="st ${m.state === 'running' ? 'busy' : m.state === 'done' ? 'ok' : ''}"></i> ${esc(m.title)} <span class="sp"></span><span class="chip">${{ running: 'Ejecutando', paused: 'Pausada', done: 'Lista' }[m.state]}</span></h5>
    ${m.state === 'running' ? `<canvas class="px" width="128" height="16" data-pac="1"></canvas>` : `<div class="bar">${blocks(m.done / m.steps.length * 100, 20)}</div>`}
    <div class="steps">${m.steps.map((t, i) => `<div>${i < m.done ? '✓' : i === m.done && m.state === 'running' ? '●' : '○'} ${esc(t)}</div>`).join('')}</div>
    <div class="acts">${m.state === 'running' ? `<button type="button" data-m="${m.id}">Pausar</button>` : m.state === 'paused' ? `<button class="pri" type="button" data-m="${m.id}">Reanudar</button>` : '<button type="button" data-m="x">Ver informe</button>'}</div></div>`).join('')}</div>`);
  $('center').querySelectorAll('[data-pac]').forEach(pacman);
  $('center').querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => { const m = MISSIONS.find((x) => x.id === b.dataset.m); if (m) { m.state = m.state === 'running' ? 'paused' : 'running'; toast('MISIÓN', `${m.title}: ${m.state === 'running' ? 'reanudada' : 'pausada'}`); renderTree(); renderMissions(); } else toast('INFORME', 'Informe abierto (simulado)'); }; });
}
function renderUsage() {
  $('center').innerHTML = viewShell('USO', 'Consumo por agente y cupo semanal.', `<div class="grid2">
    <div class="card"><h5>CONSUMO DE LA SEMANA</h5><canvas id="u-bars" class="px" width="128" height="64"></canvas></div>
    <div class="card"><h5>CUPOS</h5>${[['Claude', 42], ['Codex', 67], ['Cursor', 23]].map(([n, p]) => `<div class="meter"><div class="top"><span>${n}</span><b>${p} %</b></div><div class="bar">${blocks(p, 20)}</div></div>`).join('')}</div>
    <div class="card"><h5>MEDIDOR</h5><canvas id="u-vu" class="px" width="128" height="48"></canvas></div>
    <div class="card"><h5>RENUEVA EN</h5><canvas id="u-seg" class="px" width="96" height="24"></canvas></div></div>`);
  const days = [[22, 8, 3], [30, 12, 5], [18, 20, 7], [36, 10, 9], [28, 24, 4], [12, 6, 2], [20, 14, 6]];
  anim($('u-bars'), (g, n) => {
    days.forEach(([a, b, c], i) => { const x = 6 + i * 17; let y = 60; [[a, C.fg], [b, C.hi], [c, C.mid]].forEach(([v, col]) => { const h = Math.min(v, Math.round(v * Math.min(1, (n + 1) / 8))); y -= h; rect(g, x, y, 12, h, col); }); });
    rect(g, 2, 61, 124, 1, C.mid);
  }, 8);
  let vu = 0.4, tgt = 0.5;
  anim($('u-vu'), (g, n) => {
    if (n % 5 === 0) tgt = Math.random() < 0.15 ? rnd(0.85, 1) : rnd(0.2, 0.75);
    vu += (tgt - vu) * 0.35;
    rect(g, 0, 0, 64, 48, '#1a1000'); rect(g, 2, 2, 60, 44, C.dark);
    for (let i = 0; i <= 6; i++) { const a = (-60 + i * 20) * Math.PI / 180; rect(g, 32 + Math.sin(a) * 33, 44 - Math.cos(a) * 33, 1, 3, i >= 5 ? C.err : C.hi); }
    const a = (-60 + vu * 120) * Math.PI / 180;
    for (let s = 0; s < 30; s++) rect(g, 32 + Math.sin(a) * s, 44 - Math.cos(a) * s, 1, 1, C.hi);
    rect(g, 29, 43, 7, 4, C.mid);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 12; i++) rect(g, 70 + i * 5, 14 + r * 14, 4, 8, i < vu * 12 + r ? (i < 7 ? C.ok : i < 10 ? C.warn : C.err) : C.dark);
  }, 14);
  const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
  const R = { a: [1, 0, 6, 2], f: [0, 1, 2, 6], b: [6, 1, 2, 6], g: [1, 6, 6, 2], e: [0, 7, 2, 6], c: [6, 7, 2, 6], d: [1, 12, 6, 2] };
  anim($('u-seg'), (g) => { let x = 8; [...'03:14'].forEach((ch) => { if (ch === ':') { rect(g, x, 9, 2, 2, C.hi); rect(g, x, 15, 2, 2, C.hi); x += 6; return; } Object.entries(R).forEach(([k, [sx, sy, w, h]]) => rect(g, x + sx, 5 + sy, w, h, SEG[ch].includes(k) ? C.hi : '#2a1c00')); x += 11; }); text(g, 'D', 74, 8, C.mid); text(g, '14H', 80, 8, C.mid); }, 4);
}
function renderDocs(name = 'README') {
  $('center').innerHTML = viewShell('DOCS', 'Documentación del proyecto en una terminal.', `<div class="docs"><div class="doclist">${Object.keys(DOCS).map((d) => `<button type="button" data-doc="${d}"${d === name ? ' class="on"' : ''}>${d}.md</button>`).join('')}<button type="button" class="pri" data-graph="1">Abrir grafo</button></div><div class="docbody" id="docbody"></div></div>`);
  $('center').querySelectorAll('[data-doc]').forEach((b) => { b.onclick = () => renderDocs(b.dataset.doc); });
  $('center').querySelector('[data-graph]').onclick = () => toast('GRAFO', 'Abriendo graphify en el navegador (simulado)');
  const [h, ...rest] = DOCS[name].split('\n'), body = $('docbody');
  body.innerHTML = `<h2>${esc(h.replace('# ', ''))}</h2><span id="doctext"></span>`;
  typeInto($('doctext'), rest.join('\n'), 140);
}
function renderSettings() {
  const sw = (id, label, on) => `<label>${label}<button type="button" data-sw="${id}" aria-pressed="${on}">${on ? 'ON' : 'OFF'}</button></label>`;
  const b = document.body.dataset;
  $('center').innerHTML = viewShell('AJUSTES', 'Apariencia CRT naranja, movimiento y sonido.', `<div class="set">
    ${sw('scan', 'Scanlines y viñeta', b.scan === 'on')}${sw('roll', 'Barra de refresco (roll bar)', b.roll === 'on')}${sw('glow', 'Brillo de fósforo', b.glow === 'on')}${sw('accents', 'Acentos verde/rojo (si no, ámbar estricto)', ST.accents)}${sw('sound', 'Sonido 8-bit', motion.sound)}
    <label>Movimiento<span class="seg">${['full', 'subtle', 'none'].map((m) => `<button type="button" data-motion="${m}" aria-pressed="${motion.level === m}">${{ full: 'Completo', subtle: 'Sutil', none: 'Ninguno' }[m]}</button>`).join('')}</span></label>
    <label>Modo de interfaz<span class="seg"><button type="button" aria-pressed="true">Ligero</button><button type="button" data-world="1" aria-pressed="false">Mundo</button></span></label>
    <div><div style="margin:8px 0">Mascota</div><div class="mpick">${['terminal', 'owl', 'cassette'].map((k) => `<button type="button" data-kind="${k}" aria-pressed="${MASCOT.kind === k}"><canvas width="20" height="22" data-m="${k}"></canvas>${{ terminal: 'VT100', owl: 'Búho', cassette: 'Casete' }[k]}</button>`).join('')}</div></div>
    <div class="acts" style="margin-top:12px"><button type="button" data-act="ship">Probar Ship it</button><button type="button" data-act="fail">Ship it con fallo</button><button type="button" data-act="static">Estática de foco</button><button type="button" data-act="glare">Reflejo</button></div></div>`);
  $('center').querySelectorAll('[data-sw]').forEach((el) => {
    el.onclick = () => {
      const k = el.dataset.sw;
      if (k === 'sound') motion.sound = !motion.sound;
      else if (k === 'accents') { ST.accents = !ST.accents; setAccents(ST.accents); }
      else document.body.dataset[k] = document.body.dataset[k] === 'on' ? 'off' : 'on';
      renderSettings();
    };
  });
  $('center').querySelectorAll('[data-motion]').forEach((el) => { el.onclick = () => { motion.level = el.dataset.motion; document.body.dataset.motion = motion.level; renderSettings(); }; });
  $('center').querySelectorAll('[data-kind]').forEach((el) => { el.onclick = () => { MASCOT.kind = el.dataset.kind; renderSettings(); }; });
  $('center').querySelectorAll('canvas[data-m]').forEach((cv) => anim(cv, (g, n) => drawMascot(g, cv.dataset.m, MASCOT.state, n), 7));
  $('center').querySelector('[data-world]').onclick = () => toast('MUNDO', 'El modo Mundo (3D) queda para otra fase.');
  $('center').querySelector('[data-act=ship]').onclick = () => openShip(false);
  $('center').querySelector('[data-act=fail]').onclick = () => openShip(true);
  $('center').querySelector('[data-act=static]').onclick = focusStatic;
  $('center').querySelector('[data-act=glare]').onclick = glare;
}

/* ───────── Ship it (pixelart) ───────── */
let shipRun = 0;
function openShip(fail) {
  const id = ++shipRun, modal = $('ship-modal'), cv = $('ship'), g = cv.getContext('2d');
  modal.hidden = false;
  const PH = [['preparing', 3, 'Preparando el lanzamiento'], ['checking', 2.2, 'Comprobando el despliegue'], ['deploying', 2.4, 'Motores encendidos'], [fail ? 'failure' : 'success', 6, fail ? 'No pudo despegar' : '¡Despliegue confirmado!']];
  const stars = Array.from({ length: 40 }, (_, i) => ({ x: (i * 53) % 128, y: (i * 37) % 86, s: i % 3 }));
  let pi = 0, t = 0, last = performance.now(), parts = [], boom = false;
  const GROUND = 86;
  const emit = (n, f) => { for (let i = 0; i < n; i++) parts.push(f()); };
  const frame = (now) => {
    if (id !== shipRun || modal.hidden) return;
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    if (t > PH[pi][1] && pi < PH.length - 1) { pi++; t = 0; boom = false; }
    const ph = PH[pi][0], tick = Math.floor(now / 120);
    $('ship-label').textContent = PH[pi][2];
    g.clearRect(0, 0, 128, 96);
    let ry = GROUND - 16, flame = 0, shake = 0, off = 0, show = true;
    if (ph === 'checking') shake = tick % 2;
    if (ph === 'deploying') { shake = tick % 2; flame = t > 0.6 ? 1 : 0.5; emit(1, () => ({ x: 64 + rnd(-3, 3), y: GROUND - 1, vx: rnd(-18, 18), vy: rnd(-10, -2), life: rnd(0.8, 1.4), max: 1.4, k: 's' })); }
    if (ph === 'success') { const l = t < 0.8 ? 0 : (t - 0.8) ** 2 * 26; off = l; ry = GROUND - 16 - Math.min(l, 40); flame = 1.3; if (t < 2.5) emit(1, () => ({ x: 64 + rnd(-3, 3), y: GROUND - 1, vx: rnd(-18, 18), vy: rnd(-10, -2), life: 1, max: 1.4, k: 's' })); }
    if (ph === 'failure') {
      const l = t < 1.1 ? t * t * 9 : 0; ry = GROUND - 16 - l; flame = t < 1.1 ? 1 : 0; shake = t < 1.1 ? tick % 2 : 0;
      if (t >= 1.1) { show = false; if (!boom) { boom = true; emit(70, () => ({ x: 64 + rnd(-4, 4), y: ry + 8 + rnd(-6, 6), vx: rnd(-48, 48), vy: rnd(-56, 12), g: 70, life: rnd(1, 2.6), max: 2.6, c: pick([C.hi, C.fg, C.err, C.mid]) })); } }
    }
    stars.forEach((s, i) => rect(g, s.x, (s.y + off * (0.4 + s.s * 0.3)) % GROUND, 1, 1, s.s === 2 ? C.hi : C.mid));
    const gs = Math.max(0, off - 40) * 1.4;
    g.save(); g.translate(0, Math.round(gs));
    rect(g, 0, GROUND, 128, 10, C.dark); rect(g, 0, GROUND, 128, 1, C.mid); rect(g, 48, GROUND - 1, 32, 2, C.fg); rect(g, 84, 36, 3, GROUND - 36, C.mid);
    for (let y = 40; y < GROUND; y += 6) rect(g, 84, y, 3, 1, C.dark);
    g.restore();
    if (show) {
      if (flame) { const f = [3, 5, 4, 6][tick % 4] * flame; rect(g, 62, ry + 16, 4, Math.round(f * 0.5) + 1, C.hi); rect(g, 61, ry + 16, 6, Math.round(f * 0.8), C.fg); rect(g, 60, ry + 16, 8, Math.round(f), C.err); }
      sprite(g, ROCKET, 58 + shake, ry);
    }
    parts.forEach((p) => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.g ?? 0) * dt; p.life -= dt; });
    parts = parts.filter((p) => p.life > 0 && p.y < 100);
    g.save(); g.translate(0, Math.round(gs));
    parts.forEach((p) => { const f = p.life / p.max; if (p.k === 's') rect(g, p.x, p.y, f > 0.5 ? 3 : 2, f > 0.5 ? 3 : 2, f > 0.5 ? C.mid : C.dark); else rect(g, p.x, p.y, 1, 1, p.c); });
    g.restore();
    const on = tick % 4 < 2;
    if (ph === 'preparing') { text(g, String(3 - Math.min(2, Math.floor(t))), 8, 6, C.hi); text(g, 'LISTO', 16, 6, C.mid); }
    if (ph === 'checking') ['O2 OK', 'NAV OK', 'FUEL OK'].forEach((l, i) => { if (t > i * 0.7) text(g, l, 8, 6 + i * 8, C.ok); });
    if (ph === 'deploying') for (let i = 0; i < 10; i++) rect(g, 8 + i * 4, 8, 3, 5, i < Math.floor(t / 2.4 * 11) ? C.fg : C.dark);
    if (ph === 'success' && t > 3.2 && (on || t > 5.5)) ctext(g, 'SHIP IT!', 128, 40, C.ok);
    if (ph === 'failure' && t > 2.4) { if (on) ctext(g, 'GAME OVER', 128, 38, C.err); ctext(g, 'REINTENTAR', 128, 48, C.mid); }
  };
  beep([392, 523, 659]);
  requestAnimationFrame(frame);
}
$('ship-close').onclick = () => { $('ship-modal').hidden = true; shipRun++; };

/* ───────── paleta de comandos ───────── */
const CMDS = [
  ...VIEWS.map(([id, n]) => [`Ir a ${n}`, () => go(id)]),
  ['Ship it', () => openShip(false)], ['Ship it (simular fallo)', () => openShip(true)],
  ['Nueva sesión', () => selectSession('s7')], ['Simular corte de red', toggleOffline],
  ['Estática de foco', focusStatic], ['Reflejo del cristal', glare], ['Repetir arranque BIOS', bootSeq],
  ...SESSIONS.map((s) => [`Sesión: ${s.title}`, () => selectSession(s.id)]),
];
let palSel = 0, palItems = [];
function openPalette() { $('palette').hidden = false; $('pal-input').value = ''; palSel = 0; filterPalette(); $('pal-input').focus(); }
function closePalette() { $('palette').hidden = true; }
function filterPalette() {
  const q = $('pal-input').value.toLowerCase();
  palItems = CMDS.filter(([n]) => n.toLowerCase().includes(q)).slice(0, 12);
  palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
  $('pal-list').innerHTML = palItems.map(([n], i) => `<li role="option" data-i="${i}" aria-selected="${i === palSel}">${esc(n)}</li>`).join('') || '<li>Sin resultados</li>';
  $('pal-list').querySelectorAll('[data-i]').forEach((li) => { li.onclick = () => runPalette(Number(li.dataset.i)); });
}
function runPalette(i) { const c = palItems[i]; closePalette(); c?.[1](); }
$('pal-input').addEventListener('input', () => { palSel = 0; filterPalette(); });
$('pal-input').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { palSel = Math.min(palItems.length - 1, palSel + 1); filterPalette(); e.preventDefault(); }
  if (e.key === 'ArrowUp') { palSel = Math.max(0, palSel - 1); filterPalette(); e.preventDefault(); }
  if (e.key === 'Enter') runPalette(palSel);
});
$('palette').addEventListener('click', (e) => { if (e.target === $('palette')) closePalette(); });
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('palette').hidden ? openPalette() : closePalette(); return; }
  if (e.key === 'Escape') { closePalette(); if (!$('ship-modal').hidden) $('ship-close').click(); }
  const s = sess();
  if (ST.view === 'chat' && s.state === 'waiting' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) {
    if (e.key.toLowerCase() === 'y') $('perm') && resolvePerm(s, 'y');
    if (e.key.toLowerCase() === 'n') $('perm') && resolvePerm(s, 'n');
  }
});

/* ───────── navegación ───────── */
function selectSession(id) { ST.active = id; ST.view = 'chat'; refresh(true); }
function go(view) { ST.view = view; refresh(true); }
/** Redibuja todo el shell; `glitch` aplica la transición con glitch RGB al centro. */
function refresh(glitch = false) {
  $('app').dataset.view = ST.view;
  renderRail(); renderTree(); renderStatus(); updateMascot();
  if (ST.view === 'chat') { renderChat(); renderSide(); }
  else { ({ missions: renderMissions, usage: renderUsage, docs: renderDocs, settings: renderSettings })[ST.view](); }
  if (glitch && !reduced && motion.level !== 'none') { const c = $('center'); c.classList.remove('view-in'); void c.offsetWidth; c.classList.add('view-in'); }
}

/* ───────── arranque BIOS ───────── */
const BOOT = ['AGENT-TEAM BIOS v1.9  (C) 2026 WIWO SYSTEMS', '', 'CPU: AMBER-6502 @ 2.0 MHz ........ OK', 'MEM: 640K', 'VIDEO: CRT 80x24 PHOSPHOR ..... OK', 'SERVICIO: 127.0.0.1 ............. OK', '', 'CARGANDO AGENTES: CLAUDE ▓▓▓▓▓▓▓▓▓▓', '                  CODEX  ▓▓▓▓▓▓▓▓▓▓', '                  CURSOR ▓▓▓▓▓▓▓▓▓▓', '', 'LISTO_'];
let bootRun = 0;
function bootSeq() {
  const el = $('boot'), out = $('boot-text'), id = ++bootRun;
  el.classList.remove('off'); out.textContent = '';
  const done = () => { if (id === bootRun) { el.classList.add('off'); beep([660, 880]); } };
  if (reduced) return done();
  let line = 0, ch = 0, mem = 0;
  const step = () => {
    if (id !== bootRun) return;
    if (line >= BOOT.length) return setTimeout(done, 450);
    const l = BOOT[line];
    if (l.startsWith('MEM')) {
      mem += 80; out.textContent = `${BOOT.slice(0, line).join('\n')}\nMEM: ${Math.min(mem, 640)}K${mem >= 640 ? ' ................ OK' : ''}`;
      if (mem >= 640) line++;
      return setTimeout(step, 50);
    }
    ch += 3; out.textContent = BOOT.slice(0, line).join('\n') + (line ? '\n' : '') + l.slice(0, ch);
    if (ch >= l.length) { line++; ch = 0; return setTimeout(step, l === '' ? 40 : 90); }
    setTimeout(step, 14);
  };
  step();
}
const skip = () => { bootRun++; $('boot').classList.add('off'); };
$('boot').addEventListener('click', skip);
addEventListener('keydown', () => { if (!$('boot').classList.contains('off')) skip(); });

setAccents(true);
refresh();
bootSeq();
