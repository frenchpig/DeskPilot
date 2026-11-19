/**
 * Shell común del revamp: misma estructura, mismas funciones y mismos datos simulados para todas las pieles.
 * Una piel entrega: bar(pct,w), icon(id), paint(root), ship(host, opts), chart(vals), working(), mascots, toggles, tick(n).
 */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const LED = { working: 'busy', waiting: 'wait', ok: '', error: 'err', empty: '' };
const STATE_TXT = { working: 'Trabajando', waiting: 'Espera permiso', ok: 'Listo', error: 'Error', empty: 'Lista' };
const VIEWS = [['chat', 'Chat'], ['hist', 'Historial'], ['missions', 'Misiones'], ['usage', 'Uso'], ['lib', 'Biblioteca']];

const SUBS = [['visual-ux', 'Leyendo Tree.svelte', 1, '1:40'], ['funcional', 'Inventario de acciones', 1, '1:38'], ['estructural', 'Listo · 6 hallazgos', 0, '2:55'], ['accesibilidad', 'Revisando landmarks', 1, '1:12']];
const SESSIONS = [
  { id: 's1', title: 'Revamp UI clásica', proj: 'agent-team-claude', branch: 'master', state: 'working', meta: 'Trabajando · 4 subagentes · 3 min', ctx: 42, subs: SUBS, feed: [
    { k: 'u', t: 'usando equipo mejoras, necesito un revamp completo de la UI normal' },
    { k: 'a', t: 'Voy a lanzar cuatro lentes en paralelo y consolidar el informe.' },
    { k: 'tool', n: 'Read', t: 'App.svelte', r: '193 líneas · 0,2 s' }, { k: 'tool', n: 'Bash', t: 'rg -n "Box" SidePanel.svelte', r: '18 coincidencias' }, { k: 'swarm' }] },
  { id: 's2', title: 'usando rea necesito…', proj: 'chizpa', branch: 'main', state: 'waiting', meta: 'Bash: npm run build', ctx: 61, subs: [], feed: [
    { k: 'u', t: 'usando rea necesito que compiles el front' }, { k: 'perm', cmd: 'npm run build --prefix crates/desktop-tauri/ui' }] },
  { id: 's3', title: 'oye, usando equipo…', proj: 'wiwo.center', branch: 'dev', state: 'waiting', meta: 'Pregunta · 3 opciones', ctx: 30, subs: [], feed: [
    { k: 'u', t: 'oye, usando equipo mejoras revisa el home' }, { k: 'ask', q: '¿Qué lente priorizo?', opts: ['visual', 'funcional', 'estructural'] }] },
  { id: 's4', title: 'CONTINUA', proj: 'agent-team-claude', branch: 'master', state: 'ok', meta: 'Listo · hace 2 h', ctx: 18, subs: [], feed: [
    { k: 'u', t: 'continúa donde lo dejamos' }, { k: 'a', t: 'Retomé el plan: faltan los tests de paridad.' }, { k: 'diff' }] },
  { id: 's5', title: 'Podrías completar…', proj: 'aima-facturas', branch: 'feat/facturas', state: 'working', meta: 'Trabajando · Edit facturas.ts', ctx: 55, subs: [], feed: [
    { k: 'u', t: 'Podrías completar el cálculo de IVA' }, { k: 'tool', n: 'Edit', t: 'facturas.ts', r: '+24 −6', run: 1 }] },
  { id: 's6', title: 'Migración DB', proj: 'procasarebuild', branch: 'main', state: 'error', meta: 'Error · conexión perdida', ctx: 74, subs: [], feed: [
    { k: 'u', t: 'migra la base de producción' }, { k: 'tool', n: 'Bash', t: 'sqlx migrate run', r: 'falló' }, { k: 'a', t: 'La conexión con la base se perdió; reintenta cuando vuelva.' }] },
  { id: 's7', title: 'Sesión nueva', proj: 'agent-team-claude', branch: 'master', state: 'empty', meta: 'Sin mensajes', ctx: 0, subs: [], feed: [] },
];
const ARCHIVED = ['Auditoría de permisos', 'Limpieza de worktrees', 'Piel Tango', 'Migrar tokens', 'Docs normalizadas', 'Paridad Cursor', 'Fix scroll chat', 'Ajustes de uso', 'Mascotas ASCII', 'Revisión SEO', 'Plan de ramas', 'Backups'];
const MISSIONS = [
  { id: 'm1', title: 'Paridad visual Talk y Ops', state: 'running', done: 2, steps: ['Inventario', 'Tokens', 'Piel Talk', 'Piel Ops', 'Verificar'] },
  { id: 'm2', title: 'Limpieza de worktrees', state: 'paused', done: 1, steps: ['Listar', 'Revisar cambios', 'Borrar'] },
  { id: 'm3', title: 'Informe de uso semanal', state: 'done', done: 3, steps: ['Reunir', 'Resumir', 'Enviar'] },
];
const DOCS = {
  README: '# README\n\nAgent Team coordina sesiones de Claude, Codex y Cursor.\n\n- Servicio local con sesiones y misiones\n- Escritorio Tauri + Svelte\n- Pieles intercambiables',
  ARQUITECTURA: '# Arquitectura\n\nservicio -> websocket -> escritorio\nLa piel solo viste: el layout es un contrato común.',
  'PIEL-TUI': '# Piel TUI\n\nCeldas, box-drawing, un solo verde y cursor de bloque.',
};
const ST = { view: 'chat', active: 's1', tab: 'work', collapsed: new Set(['chizpa', 'wiwo.center', 'procasarebuild']), archived: false, filter: '', model: 'Opus 5.5', mode: 'Auto', offline: false, mascot: 'terminal', logs: [] };

let SK, shipStop = null;

const sess = () => SESSIONS.find((s) => s.id === ST.active);
const globalState = () => (SESSIONS.some((s) => s.state === 'error') ? 'error' : SESSIONS.some((s) => s.state === 'waiting') ? 'waiting' : SESSIONS.some((s) => s.state === 'working') ? 'running' : 'ok');
const st = (state) => `<i class="st ${LED[state] ?? ''}" data-s="${state}"></i>`;

export function toast(title, msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = `<b>${esc(title)}</b> ${esc(msg)}`;
  $('toasts').append(t); SK.beep?.([660, 880]); setTimeout(() => t.remove(), 3200);
}

/* ───── rail ───── */
function renderRail() {
  const waiting = SESSIONS.some((s) => s.state === 'waiting');
  $('rail').innerHTML = VIEWS.map(([id, n]) => `<button class="ico" type="button" data-view="${id}" title="${n}" aria-label="${n}"${ST.view === id ? ' aria-current="page"' : ''}>${SK.icon(id)}${id === 'chat' && waiting ? '<i class="dot"></i>' : ''}</button>`).join('')
    + `<div class="grow"></div><button class="ico" type="button" data-act="palette" title="Paleta de comandos (Ctrl K)" aria-label="Paleta">${SK.icon('palette')}</button>
    <button class="ico" type="button" data-view="settings" title="Ajustes y apariencia" aria-label="Ajustes"${ST.view === 'settings' ? ' aria-current="page"' : ''}>${SK.icon('settings')}</button>
    <div class="avatar" title="Mascota: estado global" data-mascot="${ST.mascot}" data-mstate="${globalState()}"></div>`;
  $('rail').querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => go(b.dataset.view); });
  $('rail').querySelector('[data-act=palette]').onclick = openPalette;
}

/* ───── árbol ───── */
function rowHtml(s) {
  const wait = s.state === 'waiting';
  const chip = wait ? `<span class="chip solid">${s.feed.some((f) => f.k === 'ask') ? 'pregunta' : 'permiso'}</span>` : s.subs.length ? `<span class="chip">×${s.subs.length}</span>` : '<span></span>';
  return `<button class="row${s.id === ST.active ? ' on' : ''}${wait ? ' wait' : ''}" type="button" data-id="${s.id}">${st(s.state)}<span class="t">${esc(s.title)}</span>${chip}<span class="m">${esc(wait ? `${s.proj} · ${s.meta}` : s.meta)}</span></button>`;
}
function renderTree() {
  const q = ST.filter.toLowerCase();
  const list = SESSIONS.filter((s) => !q || `${s.title} ${s.proj}`.toLowerCase().includes(q));
  const waiting = list.filter((s) => s.state === 'waiting');
  const projects = [...new Set(SESSIONS.map((s) => s.proj))].filter((p) => !q || list.some((s) => s.proj === p));
  $('tree').innerHTML = `<div class="tree-head"><h3>Sesiones</h3><button class="btn pri" type="button" data-act="new">+ Nueva ▾</button><button class="btn ghost" type="button" data-act="fold" title="Plegar sesiones" aria-expanded="true">⇤</button></div>
    <label class="search"><span>⌕</span><input id="filter" placeholder="Filtrar sesiones y proyectos" value="${esc(ST.filter)}" aria-label="Filtrar"><kbd>Ctrl P</kbd></label>
    <div class="tree-body"><div class="sec">Te esperan <span class="n">${waiting.length}</span></div>${waiting.map(rowHtml).join('') || '<div class="proj">Nada pendiente</div>'}
    <div class="sec">Proyectos <span class="n">${projects.length} · ${list.length} sesiones</span></div>
    ${projects.map((p) => { const mine = list.filter((s) => s.proj === p && s.state !== 'waiting'), open = !ST.collapsed.has(p) || q; return `<div class="proj" data-proj="${esc(p)}">${open ? '▾' : '▸'} ${esc(p)} <span class="n">${mine.length || 'sin sesiones'}</span><span class="plus" data-plus="${esc(p)}" title="Nueva sesión aquí">+</span></div>${open ? mine.map(rowHtml).join('') : ''}`; }).join('')}
    <div class="sec">Misiones <span class="n">${MISSIONS.filter((m) => m.state === 'running').length}</span></div>
    ${MISSIONS.map((m) => `<button class="row" type="button" data-mission="${m.id}">${st(m.state === 'running' ? 'working' : 'ok')}<span class="t">${esc(m.title)}</span><span class="chip">${m.done}/${m.steps.length}</span><span class="m">${{ running: 'Ejecutando', paused: 'Pausada', done: 'Lista' }[m.state]}</span></button>`).join('')}
    <div class="sec" data-act="arch" style="cursor:pointer">${ST.archived ? '▾' : '▸'} Archivadas <span class="n">${ARCHIVED.length}</span></div>${ST.archived ? ARCHIVED.map((a) => `<div class="proj">${esc(a)}</div>`).join('') : ''}</div>
    <div class="tree-foot"><button class="btn wide" type="button" data-act="open">Abrir proyecto…</button></div>`;
  const t = $('tree');
  t.querySelectorAll('[data-id]').forEach((b) => { b.onclick = () => selectSession(b.dataset.id); });
  t.querySelectorAll('[data-mission]').forEach((b) => { b.onclick = () => go('missions'); });
  t.querySelectorAll('[data-proj]').forEach((b) => { b.onclick = (e) => { if (e.target.dataset.plus) return; ST.collapsed.has(b.dataset.proj) ? ST.collapsed.delete(b.dataset.proj) : ST.collapsed.add(b.dataset.proj); renderTree(); }; });
  t.querySelectorAll('[data-plus]').forEach((b) => { b.onclick = () => newSession(b.dataset.plus); });
  t.querySelector('[data-act=new]').onclick = () => newSession(sess().proj);
  t.querySelector('[data-act=fold]').onclick = () => toggle('tree');
  t.querySelector('[data-act=arch]').onclick = () => { ST.archived = !ST.archived; renderTree(); };
  t.querySelector('[data-act=open]').onclick = () => toast('PROYECTO', 'Selector de carpeta (simulado)');
  const f = $('filter'); f.oninput = () => { ST.filter = f.value; const pos = f.selectionStart; renderTree(); const n = $('filter'); n.focus(); n.setSelectionRange(pos, pos); };
  SK.paint(t);
}
function newSession(proj) {
  const s = { id: `s${SESSIONS.length + 1}`, title: 'Sesión nueva', proj, branch: 'master', state: 'empty', meta: 'Sin mensajes', ctx: 0, subs: [], feed: [] };
  SESSIONS.push(s); ST.collapsed.delete(proj); selectSession(s.id); toast('SESIÓN', `Nueva en ${proj}`);
}
function selectSession(id) { ST.active = id; ST.view = 'chat'; refresh(); }

/* ───── centro: chat ───── */
function feedItem(it, s) {
  if (it.k === 'u') return `<div class="msg-u">${esc(it.t)}</div>`;
  if (it.k === 'a') return `<div class="msg-a"><span class="who">Claude</span><span>${esc(it.t)}</span></div>`;
  if (it.k === 'tool') return `<div class="tool${it.run ? ' run' : ''}"><b>${esc(it.n)}</b> ${esc(it.t)} <span class="sp"></span>${esc(it.r ?? '')}</div>`;
  if (it.k === 'swarm') return `<div class="swarm"><div class="hd">Subagentes <span class="chip">${s.subs.filter((x) => x[2]).length} activos</span><span class="sp"></span><button class="more" type="button" data-tab-go="work">Ver en inspector</button></div>${s.subs.map(([n, t, a, tm], i) => `<div class="ag">${SK.agent(i, a)}<span>${esc(n)}</span><span class="dimtxt">${esc(t)}</span><span>${tm}</span></div>`).join('')}</div>`;
  if (it.k === 'perm') return `<div class="perm"><div class="hd">Permiso pedido <span class="chip">Bash</span><span class="sp"></span><kbd>Y</kbd> <kbd>N</kbd></div><code>${esc(it.cmd)}</code><div class="acts"><button class="btn pri" type="button" data-perm="y">Permitir</button><button class="btn" type="button" data-perm="a">Siempre en este proyecto</button><button class="btn ghost" type="button" data-perm="n">Denegar con motivo…</button></div></div>`;
  if (it.k === 'ask') return `<div class="ask"><div class="hd">Pregunta <span class="chip">${it.opts.length} opciones</span></div><div>${esc(it.q)}</div><div class="acts">${it.opts.map((o) => `<button class="btn" type="button" data-ask="${esc(o)}">${esc(o)}</button>`).join('')}</div></div>`;
  if (it.k === 'diff') return '<div class="diff"><div class="del">- const phase = "idle";</div><div class="add">+ const phase = "preparing";</div><div class="add">+ beep(RAMP_UP);</div></div>';
  return '';
}
function renderChat() {
  const s = sess();
  const recent = SESSIONS.filter((x) => x.state !== 'empty' || x.id === s.id).slice(0, 6);
  const body = s.state === 'empty' && !s.feed.length
    ? `<div class="empty"><div class="avatar big" data-mascot="${ST.mascot}" data-mstate="idle"></div><h4>Sesión nueva en ${esc(s.proj)}</h4><div>Escribe una orden, usa / para comandos o @ para archivos.</div><div class="sugs"><button class="chip" type="button" data-sug="/equipo-mejoras">/equipo-mejoras</button><button class="chip" type="button" data-sug="/commit">/commit</button><button class="chip" type="button" data-sug="Retomar «CONTINUA»">Retomar «CONTINUA»</button></div></div>`
    : `<div class="col">${s.feed.map((it) => feedItem(it, s)).join('')}</div>`;
  const run = s.state === 'working';
  $('center').innerHTML = `<header class="head" id="head"><div class="ttl"><b>${esc(s.title)}</b><small>${esc(s.proj)} · ${esc(s.branch)}</small></div>
      <span class="chip${s.state === 'waiting' ? ' solid' : ''}">${STATE_TXT[s.state]}${run ? ' ' + SK.working() : ''}</span>
      <div class="shipslot" id="shipslot" aria-live="polite"></div><div class="sp"></div>
      <div class="ctx" title="Contexto usado">Contexto ${SK.bar(s.ctx, 8)} ${s.ctx} %</div><span class="sep"></span>
      <button class="btn" type="button" data-act="model">${ST.model} ▾</button><button class="btn" type="button" data-act="mode">${ST.mode} ▾</button><span class="sep"></span>
      <button class="btn" type="button" data-act="ship">Ship it</button><button class="btn ghost" type="button" data-act="more" title="Más acciones">⋯</button></header>
    <div class="recent" aria-label="Sesiones abiertas recientes">${recent.map((x) => `<button class="tab" type="button" data-id="${x.id}"${x.id === s.id ? ' aria-current="true"' : ''}>${st(x.state)}<span>${esc(x.title)}</span></button>`).join('')}</div>
    <section class="feed" id="feed" aria-label="Conversación">${body}<div class="cover"><div class="avatar big" data-mascot="${ST.mascot}" data-mstate="error"></div><b>SIN SEÑAL</b><span>Reconectando con el servicio local…</span></div></section>
    <div class="term"><div class="bar"><button class="btn ghost" type="button" data-act="term">${SK.icon('term')} Terminal</button><span class="chip">~/vacio/${esc(s.proj)}</span><span class="sp"></span><span>Corre con tus permisos, no pasa por el agente</span> <kbd>Ctrl \`</kbd></div>
      <div class="body" id="termbody">$ git status\nOn branch ${esc(s.branch)}\n<span class="cmd">$ <input id="termin" aria-label="Terminal" spellcheck="false"></span></div></div>
    <div class="composer"><div class="box">${run ? '<div class="strip"><span class="chip">En cola: «y luego commitea»</span><span class="chip">captura.png ×</span></div>' : ''}
      <textarea class="input" id="input" placeholder="Escribe una orden · / comandos · @ archivos" aria-label="Mensaje"></textarea>
      <div class="tools"><button class="iconb" type="button" title="Adjuntar">+</button><button class="iconb" type="button" title="Mencionar archivo">@</button><button class="iconb" type="button" title="Comandos">/</button><button class="iconb" type="button" data-act="term" title="Terminal (Ctrl \`)">&gt;_</button><span class="sp"></span>
      <span class="hint"><kbd>Enter</kbd> envía · <kbd>Shift Enter</kbd> salto</span>${run ? '<button class="btn" type="button" data-act="stop">Detener <kbd>Esc</kbd></button>' : ''}<button class="btn pri" type="button" data-act="send">Enviar</button></div></div></div>`;
  const c = $('center');
  c.querySelectorAll('[data-id]').forEach((b) => { b.onclick = () => selectSession(b.dataset.id); });
  c.querySelector('[data-act=model]').onclick = () => { ST.model = ST.model === 'Opus 5.5' ? 'Sonnet 5.5' : 'Opus 5.5'; toast('MODELO', ST.model); renderChat(); renderSide(); };
  c.querySelector('[data-act=mode]').onclick = () => { ST.mode = ST.mode === 'Auto' ? 'Plan' : 'Auto'; toast('MODO', ST.mode); renderChat(); renderSide(); };
  c.querySelector('[data-act=ship]').onclick = ship;
  c.querySelector('[data-act=more]').onclick = openPalette;
  c.querySelectorAll('[data-act=term]').forEach((b) => { b.onclick = toggleTerm; });
  c.querySelector('[data-act=send]').onclick = send;
  c.querySelector('[data-act=stop]')?.addEventListener('click', () => { s.state = 'ok'; s.meta = 'Detenido'; refresh(); });
  c.querySelector('[data-tab-go]')?.addEventListener('click', () => { ST.tab = 'work'; ST.side = 'on'; $('app').dataset.side = 'on'; renderSide(); });
  $('input').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  $('termin').onkeydown = (e) => { if (e.key !== 'Enter') return; const v = e.target.value.trim(); if (v) { const l = document.createElement('div'); l.textContent = `$ ${v}\n${v.startsWith('git') ? 'nada que confirmar' : `${v}: ok`}`; $('termbody').insertBefore(l, e.target.parentElement); e.target.value = ''; } };
  c.querySelectorAll('[data-sug]').forEach((b) => { b.onclick = () => { $('input').value = b.dataset.sug; $('input').focus(); }; });
  c.querySelectorAll('[data-perm]').forEach((b) => { b.onclick = () => resolvePerm(s, b.dataset.perm); });
  c.querySelectorAll('[data-ask]').forEach((b) => { b.onclick = () => resolveAsk(s, b.dataset.ask); });
  $('feed').scrollTop = $('feed').scrollHeight;
  SK.paint(c);
}
function toggleTerm() { const a = $('app'); a.dataset.term = a.dataset.term === 'open' ? 'closed' : 'open'; if (a.dataset.term === 'open') $('termin')?.focus(); }
function toggle(what) { const a = $('app'); a.dataset[what] = a.dataset[what] === 'off' ? 'on' : 'off'; if (what === 'tree') { $('tree').querySelector('[data-act=fold]').setAttribute('aria-expanded', a.dataset.tree); } }

/* ───── Ship it en la cabecera ───── */
function ship(fail = false) {
  const head = $('head'); if (!head || head.dataset.ship === 'on') return;
  head.dataset.ship = 'on';
  const done = (ok) => { setTimeout(() => { head.dataset.ship = 'off'; shipStop?.(); shipStop = null; toast('SHIP IT', ok ? 'Publicado en main' : 'No pudo despegar'); }, 1800); };
  shipStop = SK.ship($('shipslot'), { fail: fail === true, done });
  $('input')?.focus();
}

/* ───── simulación ───── */
function pushLog(m) { ST.logs.push(`${new Date().toTimeString().slice(0, 8)} ${m}`); if (ST.logs.length > 14) ST.logs.shift(); }
async function send() {
  const s = sess(), box = $('input'), msg = box?.value.trim();
  if (!msg || s.state === 'working') return;
  s.feed.push({ k: 'u', t: msg }); s.state = 'working'; s.meta = 'Trabajando · pensando…'; if (s.title === 'Sesión nueva') s.title = msg.slice(0, 22); refresh();
  await wait(700); s.feed.push({ k: 'tool', n: 'Read', t: 'App.svelte', r: '193 líneas' }); refresh();
  await wait(800); s.feed.push({ k: 'tool', n: 'Grep', t: 'rg -n "Box"', r: '18 coincidencias' }); refresh(); await wait(800);
  if (/build|compil|test/i.test(msg)) { s.state = 'waiting'; s.meta = 'Permiso · Bash'; s.feed.push({ k: 'perm', cmd: 'npm run build --prefix crates/desktop-tauri/ui' }); refresh(); toast('PERMISO', `${s.title} te espera`); return; }
  finish(s, 'Listo. Apliqué el cambio y verifiqué el flujo completo.');
}
function finish(s, text) { s.feed.push({ k: 'a', t: text }); s.state = 'ok'; s.meta = 'Listo · ahora'; refresh(); toast('LISTO', `${s.title}: tarea completada`); }
async function resolvePerm(s, how) {
  s.feed = s.feed.filter((x) => x.k !== 'perm');
  if (how === 'n') { s.state = 'ok'; s.meta = 'Permiso denegado'; s.feed.push({ k: 'a', t: 'Entendido, no ejecuto el comando.' }); return refresh(); }
  s.state = 'working'; s.meta = 'Trabajando · Bash'; s.feed.push({ k: 'tool', n: 'Bash', t: 'npm run build', r: 'ok · 12 s' }); refresh();
  await wait(1500); finish(s, 'El build pasó sin errores.');
}
async function resolveAsk(s, opt) {
  s.feed = s.feed.filter((x) => x.k !== 'ask'); s.feed.push({ k: 'u', t: opt }); s.state = 'working'; s.meta = 'Trabajando'; refresh();
  await wait(1500); finish(s, `Voy con «${opt}». Cambio aplicado.`);
}

/* ───── inspector ───── */
function renderSide() {
  const s = sess();
  const tabs = [['work', 'Trabajo'], ['state', 'Estado'], ['log', 'Registro']];
  let body;
  if (ST.tab === 'work') {
    const plan = [['Reconocimiento', 1], ['Lanzar lentes', 1], ['Mock de distribución', 0], ['Consolidar informe', 0]];
    body = `<div class="card"><h5>Actividad <span class="sp"></span><span class="chip">${s.state === 'working' ? 'Edit' : '—'}</span></h5><div class="file"><b>src/App.svelte</b><span>+18 −4</span></div></div>
      <div class="card"><h5>Plan <span class="sp"></span>3 / 7</h5>${SK.bar(43, 16)}${plan.map(([t, d], i) => `<div class="file"><b>${d ? '✓' : i === 2 ? '●' : '○'} ${t}</b></div>`).join('')}</div>
      <div class="card"><h5>Subagentes <span class="sp"></span>${s.subs.length}</h5>${s.subs.map(([n, , a, tm]) => `<div class="wt">${st(a ? 'working' : 'ok')}${esc(n)}<span class="sp"></span>${tm}</div>`).join('') || '<div class="wt">Sin subagentes</div>'}</div>
      <div class="card"><h5>Cambios en ${esc(s.branch)} <span class="sp"></span>4 archivos</h5><div class="file"><b>src/App.svelte</b><span>+18 −4</span></div><div class="file"><b>styles/tokens.css</b><span>+6 −2</span></div><button class="more" type="button" data-more="diff">Ver diff</button></div>
      <div class="card"><h5>Worktrees <span class="sp"></span>9 con cambios de 16</h5><div class="wt"><b>▶ ${esc(s.branch)}</b> ?4<span class="sp"></span>actual</div><div class="wt">feat/misiones-notas ~19 ?1<span class="sp"></span>↓257</div><div class="wt">feat/mundo-crt ~7 ?13<span class="sp"></span>↓50</div><button class="more" type="button" data-more="wt">+13 más · Detalle y cambios <kbd>Alt W</kbd></button></div>`;
  } else if (ST.tab === 'state') {
    body = `<div class="card"><h5>Contexto</h5><div class="meter"><div class="top"><span>Usado</span><b>${s.ctx} %</b></div>${SK.bar(s.ctx, 16)}<small>${s.ctx * 10}k de 1000k</small></div><button class="btn" type="button" data-act="compact">Compactar</button></div>
      <div class="card"><h5>Semana</h5><div class="meter"><div class="top"><span>Cupo</span><b>42 %</b></div>${SK.bar(42, 16)}<small>Renueva en 3 d 14 h · bajo ritmo</small></div></div>
      <div class="card"><h5>Agente</h5><div class="file"><b>Claude</b><span>${ST.model} · ${ST.mode}</span></div></div>`;
  } else body = '<div class="card"><h5>Registro</h5><div class="logbox" id="log"></div></div>';
  $('side').innerHTML = `<div class="side-head" role="tablist">${tabs.map(([id, n]) => `<button class="stab" type="button" role="tab" data-tab="${id}" aria-selected="${ST.tab === id}">${n}</button>`).join('')}<span class="sp"></span><button class="btn ghost" type="button" data-act="foldside" title="Plegar inspector">⇥</button></div><div class="side-body">${body}</div>`;
  const side = $('side');
  side.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { ST.tab = b.dataset.tab; renderSide(); }; });
  side.querySelector('[data-act=foldside]').onclick = () => toggle('side');
  side.querySelector('[data-act=compact]')?.addEventListener('click', () => { s.ctx = Math.max(8, s.ctx - 30); toast('COMPACTAR', `Contexto al ${s.ctx} %`); refresh(); });
  side.querySelectorAll('[data-more]').forEach((b) => { b.onclick = () => toast('INSPECTOR', 'Detalle abierto (simulado)'); });
  const log = $('log'); if (log) log.textContent = ST.logs.join('\n');
  SK.paint(side);
}

/* ───── estado ───── */
function renderStatus() {
  const w = SESSIONS.filter((s) => s.state === 'waiting').length, b = SESSIONS.filter((s) => s.state === 'working').length;
  $('status').innerHTML = `<span class="on">${ST.offline ? 'Desconectado' : 'Conectado · 1 ms'}</span><span>${w} te esperan · ${b} trabajando</span><span class="sp"></span><span>Deskbar en calma</span>
    <button class="btn ghost" type="button" data-act="offline" style="height:22px">${ST.offline ? 'Reconectar' : 'Simular corte'}</button>
    <button class="btn ghost" type="button" data-act="look" style="height:22px">Apariencia: ${SK.label} · Movimiento ${SK.motionLabel()} · Clásico/Mundo ▾</button><span id="clock"></span>`;
  $('status').querySelector('[data-act=offline]').onclick = () => { ST.offline = !ST.offline; $('app').dataset.offline = ST.offline ? 'on' : 'off'; toast(ST.offline ? 'SIN SEÑAL' : 'EN LÍNEA', ST.offline ? 'Se perdió la conexión' : 'Conexión restablecida'); renderStatus(); renderRail(); };
  $('status').querySelector('[data-act=look]').onclick = () => go('settings');
}
setInterval(() => { const c = $('clock'); if (c) { const d = new Date(); c.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; } }, 1000);

/* ───── vistas ───── */
const shell = (h, sub, inner) => `<div class="view"><h1>${h}</h1><p class="sub">${sub}</p>${inner}</div>`;
function renderView() {
  const c = $('center'), v = ST.view;
  if (v === 'hist') {
    c.innerHTML = shell('Historial', 'Todas las conversaciones, de la más reciente a la más antigua.', `<div class="list">${SESSIONS.map(rowHtml).join('')}${ARCHIVED.map((a) => `<div class="proj">▸ ${esc(a)} <span class="n">archivada</span></div>`).join('')}</div>`);
    c.querySelectorAll('[data-id]').forEach((b) => { b.onclick = () => selectSession(b.dataset.id); });
  } else if (v === 'missions') {
    c.innerHTML = shell('Misiones', 'Trabajo coordinado entre agentes. Cada una avanza por pasos.', `<div class="grid2">${MISSIONS.map((m) => `<div class="card"><h5>${st(m.state === 'running' ? 'working' : 'ok')} ${esc(m.title)} <span class="sp"></span><span class="chip">${{ running: 'Ejecutando', paused: 'Pausada', done: 'Lista' }[m.state]}</span></h5>${SK.bar(m.done / m.steps.length * 100, 20)}${m.steps.map((t, i) => `<div>${i < m.done ? '✓' : i === m.done && m.state === 'running' ? '●' : '○'} ${esc(t)}</div>`).join('')}<div class="acts"><button class="btn${m.state === 'paused' ? ' pri' : ''}" type="button" data-m="${m.id}">${m.state === 'running' ? 'Pausar' : m.state === 'paused' ? 'Reanudar' : 'Ver informe'}</button></div></div>`).join('')}</div>`);
    c.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => { const m = MISSIONS.find((x) => x.id === b.dataset.m); if (m.state === 'done') return toast('INFORME', 'Informe abierto (simulado)'); m.state = m.state === 'running' ? 'paused' : 'running'; toast('MISIÓN', `${m.title}: ${m.state === 'running' ? 'reanudada' : 'pausada'}`); renderTree(); renderView(); }; });
  } else if (v === 'usage') {
    c.innerHTML = shell('Uso', 'Consumo por agente y cupo semanal.', `<div class="grid2"><div class="card"><h5>Consumo de la semana</h5>${SK.chart([22, 30, 18, 36, 28, 12, 20])}</div>
      <div class="card"><h5>Cupos</h5>${[['Claude', 42], ['Codex', 67], ['Cursor', 23]].map(([n, p]) => `<div class="meter"><div class="top"><span>${n}</span><b>${p} %</b></div>${SK.bar(p, 20)}</div>`).join('')}</div>
      <div class="card"><h5>Renueva en</h5><b>3 d 14 h</b></div></div>`);
  } else if (v === 'lib') renderDocs();
  else if (v === 'settings') renderSettings();
  SK.paint(c);
}
function renderDocs(name = 'README') {
  const [h, ...rest] = DOCS[name].split('\n');
  $('center').innerHTML = shell('Biblioteca', 'Documentación del proyecto.', `<div class="docs"><div class="doclist">${Object.keys(DOCS).map((d) => `<button class="btn${d === name ? ' pri' : ''}" type="button" data-doc="${d}">${d}.md</button>`).join('')}<button class="btn" type="button" data-graph="1">Abrir grafo</button></div><div class="docbody"><b>${esc(h.replace('# ', ''))}</b>${esc(rest.join('\n'))}</div></div>`);
  $('center').querySelectorAll('[data-doc]').forEach((b) => { b.onclick = () => { renderDocs(b.dataset.doc); SK.paint($('center')); }; });
  $('center').querySelector('[data-graph]').onclick = () => toast('GRAFO', 'Abriendo graphify (simulado)');
}
function renderSettings() {
  const d = document.body.dataset, a = $('app').dataset;
  const sw = (id, label, on) => `<div class="setrow"><span>${label}</span><button class="btn${on ? ' pri' : ''}" type="button" data-sw="${id}" aria-pressed="${on}">${on ? 'ON' : 'OFF'}</button></div>`;
  $('center').innerHTML = shell('Ajustes', `Apariencia ${SK.label}, movimiento y sonido.`, `<div class="card">
    ${SK.toggles.map(([id, label]) => sw(id, label, d[id] !== 'off')).join('')}${sw('sound', 'Sonido', !!SK.motion.sound)}${sw('tabs', 'Pestañas recientes', a.tabs !== 'off')}
    <div class="setrow"><span>Movimiento</span><span class="seg">${['full', 'subtle', 'none'].map((m) => `<button class="btn${SK.motion.level === m ? ' pri' : ''}" type="button" data-motion="${m}">${{ full: 'Completo', subtle: 'Sutil', none: 'Ninguno' }[m]}</button>`).join('')}</span></div>
    <div class="setrow"><span>Modo de interfaz</span><span class="seg"><button class="btn pri" type="button">Clásico</button><button class="btn" type="button" data-world="1">Mundo</button></span></div>
    <div class="setrow"><span>Mascota</span><span class="mpick">${SK.mascots.map(([k, n]) => `<button class="btn${ST.mascot === k ? ' pri' : ''}" type="button" data-kind="${k}"><span class="avatar" data-mascot="${k}" data-mstate="running"></span>${n}</button>`).join('')}</span></div>
    <div class="acts"><button class="btn" type="button" data-act="ship">Probar Ship it</button><button class="btn" type="button" data-act="fail">Ship it con fallo</button></div></div>`);
  const c = $('center');
  c.querySelectorAll('[data-sw]').forEach((b) => { b.onclick = () => { const k = b.dataset.sw; if (k === 'sound') SK.motion.sound = !SK.motion.sound; else if (k === 'tabs') a.tabs = a.tabs === 'off' ? 'on' : 'off'; else d[k] = d[k] === 'off' ? 'on' : 'off'; renderSettings(); SK.paint(c); }; });
  c.querySelectorAll('[data-motion]').forEach((b) => { b.onclick = () => { SK.motion.level = b.dataset.motion; d.motion = b.dataset.motion; renderStatus(); renderSettings(); SK.paint(c); }; });
  c.querySelectorAll('[data-kind]').forEach((b) => { b.onclick = () => { ST.mascot = b.dataset.kind; renderRail(); renderSettings(); SK.paint(c); }; });
  c.querySelector('[data-world]').onclick = () => toast('MUNDO', 'El modo Mundo queda para otra fase');
  const goShip = (f) => { ST.view = 'chat'; refresh(); ship(f); };
  c.querySelector('[data-act=ship]').onclick = () => goShip(false);
  c.querySelector('[data-act=fail]').onclick = () => goShip(true);
}

/* ───── paleta de comandos ───── */
const CMDS = () => [...VIEWS.map(([id, n]) => [`Ir a ${n}`, () => go(id)]), ['Ajustes', () => go('settings')], ['Nueva sesión', () => newSession(sess().proj)], ['Ship it', () => { go('chat'); ship(); }], ['Ship it (simular fallo)', () => { go('chat'); ship(true); }], ['Alternar terminal', () => { go('chat'); toggleTerm(); }], ['Alternar sesiones', () => toggle('tree')], ['Alternar inspector', () => toggle('side')], ['Simular corte', () => $('status').querySelector('[data-act=offline]').click()]];
function openPalette() { const m = $('palette'); m.hidden = false; $('pal-in').value = ''; drawPalette(''); $('pal-in').focus(); }
function drawPalette(q) {
  const list = CMDS().filter(([n]) => n.toLowerCase().includes(q.toLowerCase()));
  $('pal-list').innerHTML = list.map(([n], i) => `<li class="${i ? '' : 'sel'}" data-i="${i}"><span>${n}</span><span class="dimtxt">${list.length - i}/${CMDS().length}</span></li>`).join('');
  $('pal-list').querySelectorAll('li').forEach((li) => { li.onclick = () => { $('palette').hidden = true; list[li.dataset.i][1](); }; });
}

/* ───── navegación y arranque ───── */
function go(v) { ST.view = v; $('app').dataset.view = v; refresh(); }
function refresh() { $('app').dataset.view = ST.view; renderRail(); renderTree(); ST.view === 'chat' ? renderChat() : renderView(); renderSide(); renderStatus(); SK.paint(document.body); }

export function mount(skin) {
  SK = skin; document.body.dataset.motion = skin.motion.level;
  $('pal-in').oninput = (e) => drawPalette(e.target.value);
  $('pal-in').onkeydown = (e) => { if (e.key === 'Enter') $('pal-list').querySelector('li')?.click(); };
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
    if ((e.ctrlKey || e.metaKey) && e.key === '`') { e.preventDefault(); go('chat'); toggleTerm(); }
    if (e.key === 'Escape') { $('palette').hidden = true; if (document.activeElement?.id !== 'input') sess().state === 'working' && $('center').querySelector('[data-act=stop]')?.click(); }
    if (['y', 'n'].includes(e.key) && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName) && sess().state === 'waiting') $('center').querySelector(`[data-perm=${e.key}]`)?.click();
  });
  $('palette').addEventListener('click', (e) => { if (e.target === $('palette')) $('palette').hidden = true; });
  setInterval(() => { pushLog(pick(['tool.start Read', 'tool.end Grep', 'agent.spawn visual-ux', 'ctx.update', 'ws.ping 1ms'])); const l = $('log'); if (l) l.textContent = ST.logs.join('\n'); }, 700);
  let n = 0; setInterval(() => SK.tick?.(n++), 100);
  refresh(); SK.boot?.();
}
