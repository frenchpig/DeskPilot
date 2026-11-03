/* Maqueta «Organización»: estado en memoria, render por funciones y delegación de eventos. Sin build. */
(() => {
  'use strict';
  const O = window.ORG;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clone = (o) => JSON.parse(JSON.stringify(o));

  /* ---------- Iconos (trazo, 24x24) ---------- */
  const P = {
    chat: 'M4 5h16v11H9l-5 4z', list: 'M4 6h16M4 12h16M4 18h10', chart: 'M5 20V11M12 20V5M19 20v-7',
    flag: 'M5 21V4M5 4h11l-2 4 2 4H5', book: 'M5 4h10a3 3 0 013 3v13H8a3 3 0 01-3-3zM5 17a3 3 0 013-3h10',
    sliders: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M8 15v4', plus: 'M12 5v14M5 12h14',
    pencil: 'M4 20l4-1L19 8l-3-3L5 16z', x: 'M6 6l12 12M18 6L6 18', chev: 'M6 9l6 6 6-6',
    send: 'M4 12l16-8-6 16-3-7z', stop: 'M7 7h10v10H7z', restart: 'M20 12a8 8 0 11-3-6.2M20 4v5h-5',
    more: 'M5 12h.01M12 12h.01M19 12h.01', search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
    term: 'M4 5h16v14H4zM8 10l3 2-3 2M13 15h4', queue: 'M5 7h14M5 12h14M5 17h9', pulse: 'M3 12h4l3-7 4 14 3-7h4',
    swarm: 'M12 8a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM6 21a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM18 21a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM12 8v4M12 12l-6 4M12 12l6 4',
    plan: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3', branch: 'M7 4v12M17 8a2 2 0 100-4 2 2 0 000 4zM7 20a2 2 0 100-4 2 2 0 000 4zM17 8c0 5-10 3-10 8',
    rocket: 'M5 19c0-3 2-5 2-5l3 3s-2 2-5 2zM9 15l6-6c3-3 5-4 5-4s-1 2-4 5l-6 6zM14 5l5 5',
    compass: 'M12 21a9 9 0 100-18 9 9 0 000 18zM15 9l-2 5-5 2 2-5z', compress: 'M5 9h4V5M19 9h-4V5M5 15h4v4M19 15h-4v4',
    diff: 'M5 4h10l4 4v12H5zM9 12h6M9 16h6', broom: 'M14 4l6 6-7 7-6-6zM7 11l-3 9 9-3',
    warn: 'M12 4l9 16H3zM12 10v4M12 17v.01', check: 'M5 12l5 5 9-10', panel: 'M4 5h16v14H4zM15 5v14',
    cmd: 'M9 6a3 3 0 10-3 3h12a3 3 0 10-3-3v12a3 3 0 103-3H6a3 3 0 103 3z', folder: 'M3 6h6l2 2h10v11H3z',
    up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
    clip: 'M20 11l-8 8a5 5 0 01-7-7l9-9a3.5 3.5 0 015 5l-9 9a2 2 0 01-3-3l8-8', at: 'M16 12a4 4 0 11-4-4 4 4 0 014 4zm0 0v1.5a2.5 2.5 0 005 0V12a9 9 0 10-3.5 7',
    slash: 'M8 20L16 4', map: 'M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14', table: 'M4 5h16v14H4zM4 10h16M10 5v14',
    spark: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z', bolt: 'M13 3L5 13h6l-1 8 8-10h-6z', globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
    copy: 'M9 9h11v11H9zM5 15V4h11', link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  };
  const ic = (n, s = 16, cls = '') => `<svg class="ic ${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n] || P.spark}"/></svg>`;
  const MACRO_ICONS = ['plan', 'broom', 'compress', 'diff', 'rocket', 'compass', 'flag', 'spark', 'bolt', 'search', 'branch', 'term', 'swarm', 'book', 'link'];

  /* ---------- Estado ---------- */
  const S = {
    view: 'after', nav: 'chat', map: false, n: 9, pend: 'none', side: true, tray: null,
    sections: { ahora: true, cambios: false, hist: false }, cambTab: 'diff', histFilter: 'all', subFilter: 'all',
    model: 'Opus 5.5', perm: 'Pedir permiso', collab: 'Plan', ctx: 62, working: true,
    activeSess: 's1', tabs: ['s1', 's2', 's3'], bibTab: 'docs', ajTab: 'general', draft: '', menu: null,
    macros: clone(O.macros), worktrees: clone(O.worktrees), mapLegend: true,
    queue: ['Cuando termines, corre los tests de ui/', 'Y actualiza docs/index.md'],
    term: ['$ git status -sb', '## feat/temas-alma', ' M prototypes/temas/organizacion/app.js'],
    projects: [
      { id: 'p1', name: 'agent-team-claude', sessions: [
        { id: 's1', name: 'temas alma', agent: 'CL', state: 'running' },
        { id: 's2', name: 'cursor estabilidad', agent: 'CU', state: 'idle' },
        { id: 's5', name: 'misiones notas', agent: 'CL', state: 'idle' }],
        missions: [{ name: 'Paridad Cursor/Codex', state: 'running', pr: '3/5' }, { name: 'Revisión pausada', state: 'waiting', pr: '2/2' }] },
      { id: 'p2', name: 'primeros-pueblos', sessions: [
        { id: 's3', name: 'dev · hero', agent: 'CX', state: 'waiting' },
        { id: 's4', name: 'merge a main', agent: 'CL', state: 'idle' }],
        missions: [{ name: 'Promoción dev→main', state: 'ok', pr: '5/5' }] },
      { id: 'p3', name: 'wiwo-site', sessions: [{ id: 's6', name: 'seo cornerstone', agent: 'CL', state: 'idle' }], missions: [] },
    ],
    msgs: [
      { r: 'user', t: 'Revisa por qué el chat se ve tan desordenado y propón cómo ordenarlo sin perder funciones.' },
      { r: 'asst', t: 'Voy a mapear los componentes del chat y del panel lateral antes de proponer nada.' },
      { r: 'tool', name: 'Read', arg: 'ui/src/features/chat/ChatView.svelte', out: 'AgentBar · SearchBar · MessageList · PermissionDock · SwarmBox · ActivityPill · QueueList · TerminalPane · Composer' },
      { r: 'tool', name: 'Grep', arg: 'SwarmBox|OrchestratorCard', out: '4 coincidencias en 3 archivos: chat, panel lateral, historial, inspector' },
      { r: 'asst', t: 'Hallazgos principales:', list: ['La pila inferior no tiene presupuesto de altura: cola, terminal y swarm compiten con los mensajes.', 'Modelo, permisos y contexto aparecen tres veces (AgentBar, caja Cabecera y barra de estado).', 'El swarm se pinta en cuatro sitios y en el chat crece una tarjeta por subagente.', 'El panel lateral tiene 13 cajas que se reordenan solas.'] },
      { r: 'user', t: 'Hazme una maqueta antes de tocar código. Quiero acciones rápidas para repetir secuencias.' },
      { r: 'think', t: 'Pensando · 4 s' },
      { r: 'asst', t: 'Propuesta: rail de vistas, árbol solo de proyectos, cabecera única, bandeja con altura máxima y macros con vista previa.' },
      { r: 'work', t: 'Escribiendo prototypes/temas/organizacion/app.js' },
    ],
    timeline: [
      { t: '10:02', k: 'origen', x: 'Sesión creada desde el lanzador · plan antes de actuar' },
      { t: '10:03', k: 'preguntado', x: 'Revisa por qué el chat se ve tan desordenado…' },
      { t: '10:04', k: 'log', x: 'Read ChatView.svelte · Grep SwarmBox' },
      { t: '10:06', k: 'dicho', x: 'Hallazgos: pila inferior sin presupuesto, estado repetido…' },
      { t: '10:11', k: 'preguntado', x: 'Hazme una maqueta antes de tocar código.' },
      { t: '10:12', k: 'log', x: 'Permiso concedido · Bash git worktree list' },
      { t: '10:15', k: 'resumen', x: 'Compactado: 71 % → 38 % (se conservan decisiones y pendientes)' },
      { t: '10:19', k: 'dicho', x: 'Propuesta de rail + cabecera única + bandeja' },
      { t: '10:22', k: 'log', x: 'Edit prototypes/temas/organizacion/style.css' },
      { t: '10:24', k: 'origen', x: 'Rama feat/temas-alma desde master 1b53fc0' },
    ],
  };
  const SESS = () => S.projects.flatMap((p) => p.sessions.map((s) => ({ ...s, project: p.name })));
  const sessById = (id) => SESS().find((s) => s.id === id) || SESS()[0];

  /* ---------- Subagentes derivados de S.n ---------- */
  const TOOLS = ['Bash', 'Edit', 'Read', 'Grep', 'Write', 'WebFetch'];
  const TYPES = ['explorador', 'constructor', 'revisor', 'analista', 'codex', 'cursor'];
  const TASKS = ['mapear ChatView', 'buscar SwarmBox', 'editar style.css', 'leer shell.js', 'revisar diff', 'probar en 1280×720', 'redactar tabla', 'medir alturas'];
  function swarm() {
    const n = S.n, w = Math.round(n * 0.75), d = Math.floor((n - w) / 2);
    const list = Array.from({ length: n }, (_, i) => {
      const st = i < w ? 'w' : i < w + d ? 'd' : 'q';
      return { i, st, type: TYPES[i % TYPES.length], task: TASKS[i % TASKS.length], tool: TOOLS[i % TOOLS.length], sec: 12 + ((i * 17) % 90) };
    });
    return { n, w, d, q: n - w - d, list };
  }
  const swarmLine = () => {
    const s = swarm();
    if (!s.n) return 'Orquestador · inactivo';
    const used = [...new Set(s.list.filter((a) => a.st === 'w').map((a) => a.tool))];
    return `Orquestador · ${s.w} trabajando · ${used.slice(0, 2).join(', ')}${used.length > 2 ? '…' : ''}`;
  };
  const STATE_TXT = { w: 'trabajando', d: 'listo', q: 'en espera' };

  /* ---------- Variables y macros ---------- */
  const resolve = (tpl) => String(tpl).replace(/\{([^}]+)\}/g, (m, k) => (O.vars[k] !== undefined ? O.vars[k] : m));
  const macroById = (id) => S.macros.find((m) => m.id === id);
  function wtSel(checked) {
    const sel = S.worktrees.filter((w) => checked.has(w.id));
    return { paths: sel.map((w) => '../' + w.path), merged: sel.filter((w) => w.state === 'fusionado').map((w) => w.branch), kept: sel.filter((w) => w.state === 'obsoleto').map((w) => w.branch) };
  }
  function stepText(m, st, checked) {
    let v = resolve(st.value);
    if (m.checklist === 'worktrees' && checked) {
      const sel = wtSel(checked);
      v = v.replace('<marcados>', sel.paths.join(' ') || '<ninguno>').replace('<fusionadas marcadas>', sel.merged.join(' ') || '<ninguna>');
    }
    return v;
  }

  /* ---------- Utilidades UI ---------- */
  function toast(msg, icon = 'check') {
    const box = $('#toasts'), el = document.createElement('div');
    el.className = 'toast'; el.innerHTML = `${ic(icon, 15)}<span>${esc(msg)}</span>`;
    box.appendChild(el); setTimeout(() => el.remove(), 3600);
  }
  const dlg = () => $('#dlg');
  function openDlg(html, cls = '') {
    const d = dlg(); d.className = cls; d.innerHTML = html;
    if (!d.open) d.showModal();
  }
  function closeDlg() { const d = dlg(); if (d.open) d.close(); d.innerHTML = ''; }
  const dlgHead = (icon, title, sub) => `<div class="dlg__head"><span class="big">${ic(icon, 18)}</span><div><h2>${esc(title)}</h2><p>${esc(sub || '')}</p></div><button class="iconbtn" data-act="close" aria-label="Cerrar">${ic('x')}</button></div>`;

  /* ---------- Rail, árbol, pestañas ---------- */
  const NAV = [
    ['chat', 'chat', 'Chat'], ['conv', 'list', 'Conversaciones'], ['uso', 'chart', 'Uso'], ['mis', 'flag', 'Misiones'], ['bib', 'book', 'Biblioteca'],
  ];
  function renderRail() {
    const btn = ([id, icon, label], badge) => `<button class="rail__btn" data-act="nav" data-arg="${id}" ${S.nav === id ? 'aria-current="page"' : ''} aria-label="${label}">${ic(icon, 19)}${badge ? `<span class="badge">${badge}</span>` : ''}<span class="tip">${label}</span></button>`;
    $('#m-rail').innerHTML = `<div class="rail__brand" aria-hidden="true">AT</div>${NAV.map((n) => btn(n, n[0] === 'mis' ? 2 : 0)).join('')}<div class="rail__sp"></div>${btn(['aj', 'sliders', 'Ajustes'])}`;
  }
  function sessRow(s) {
    return `<li class="sess" tabindex="0" data-act="sess" data-arg="${s.id}" ${S.activeSess === s.id ? 'aria-current="true"' : ''}><span class="agent" title="${s.agent === 'CL' ? 'Claude' : s.agent === 'CX' ? 'Codex' : 'Cursor'}">${s.agent}</span><span class="name trunc">${esc(s.name)}</span><span class="acts"><button class="iconbtn" data-act="rename" data-arg="${s.id}" aria-label="Renombrar">${ic('pencil', 13)}</button><button class="iconbtn" data-act="closesess" data-arg="${s.id}" aria-label="Cerrar sesión">${ic('x', 13)}</button></span><span class="dot ${s.state}" title="${s.state}"></span></li>`;
  }
  function renderTree() {
    $('#m-tree').innerHTML = `<div class="tree__head"><h2>Proyectos</h2><button class="iconbtn" data-act="clone" aria-label="Abrir o clonar proyecto" title="Abrir / clonar de GitHub">${ic('folder', 15)}</button></div>
    <div class="tree__scroll">${S.projects.map((p) => `<div class="proj"><div class="proj__row">${ic('chev', 13)}<span class="name trunc">${esc(p.name)}</span><span class="count">${p.sessions.length}</span><button class="iconbtn" data-act="launch" data-arg="${p.id}" aria-label="Nueva sesión en ${esc(p.name)}" title="Nueva sesión">${ic('plus', 15)}</button></div>
      <ul>${p.sessions.map(sessRow).join('')}</ul>
      ${p.missions.length ? `<div class="mis"><div class="mis__title">Misiones</div><ul>${p.missions.map((m) => `<li data-act="nav" data-arg="mis"><span class="dot ${m.state}"></span><span class="trunc">${esc(m.name)}</span><small>${m.pr}</small></li>`).join('')}</ul></div>` : ''}</div>`).join('')}</div>
    <div class="tree__foot"><div class="mascot" title="Mascota: trabajando" aria-label="Mascota"><i></i></div><button class="cmdbtn" data-act="palette">${ic('cmd', 15)}<span>Comandos</span><kbd>Ctrl K</kbd></button></div>`;
  }
  function renderTabs() {
    const tabs = S.tabs.map((id) => { const s = sessById(id); return `<button class="tab" role="tab" data-act="sess" data-arg="${id}" aria-selected="${S.activeSess === id}"><span class="dot ${s.state}"></span><span class="trunc">${esc(s.name)}</span><span class="x" data-act="closetab" data-arg="${id}" role="button" aria-label="Cerrar pestaña">${ic('x', 12)}</span></button>`; }).join('');
    $('#m-tabs').innerHTML = `${tabs}<span class="sp"></span><button class="iconbtn" data-act="side" aria-pressed="${S.side}" aria-label="Panel lateral" title="Panel lateral">${ic('panel', 16)}</button>`;
  }

  /* ---------- Chat ---------- */
  function renderChatHeader() {
    const s = sessById(S.activeSess);
    const cls = S.ctx > 85 ? 'crit' : S.ctx > 70 ? 'hot' : '';
    const pill = (id, label, val, icon) => `<button class="pill" data-act="menu" data-arg="${id}" aria-haspopup="menu" aria-expanded="${S.menu === id}" aria-label="${label}: ${val}">${icon ? ic(icon, 14) : ''}<small>${label}</small><span>${esc(val)}</span>${ic('chev', 12)}</button>`;
    $('#m-chead').innerHTML = `<div class="chead__title"><b><span class="dot ${S.working ? 'running' : 'idle'}"></span><span class="trunc">${esc(s.name)}</span></b><small class="trunc">~/vacio/agent-team-claude-wt-temas-alma · ${S.working ? 'trabajando' : 'listo'}</small></div>
    ${pill('model', '', S.model, 'spark')}${pill('perm', '', S.perm)}${pill('collab', '', S.collab)}
    <button class="pill" data-act="menu" data-arg="ctx" aria-haspopup="menu" aria-expanded="${S.menu === 'ctx'}" aria-label="Contexto ${S.ctx}%"><span class="gauge ${cls}"><i style="width:${S.ctx}%"></i></span><span>${S.ctx}%</span></button>
    <span class="sep"></span>
    <button class="iconbtn" data-act="interrupt" aria-label="Interrumpir" title="Interrumpir">${ic('stop', 15)}</button>
    <button class="iconbtn" data-act="restart" aria-label="Reiniciar" title="Reiniciar">${ic('restart', 15)}</button>
    <button class="iconbtn" data-act="menu" data-arg="more" aria-haspopup="menu" aria-expanded="${S.menu === 'more'}" aria-label="Más acciones" title="Más acciones">${ic('more', 16)}</button>`;
  }
  function msgHtml(m) {
    if (m.r === 'user') return `<div class="msg user"><span class="msg__who">Tú</span><div class="bubble">${esc(m.t).replace(/\n/g, '<br>')}</div></div>`;
    if (m.r === 'sys') return `<div class="msg sys"><span class="bubble">${esc(m.t)}</span></div>`;
    if (m.r === 'tool') return `<details class="tool"><summary>${ic('chev', 12)}<b>${esc(m.name)}</b><span class="mono trunc muted">${esc(m.arg)}</span></summary><pre>${esc(m.out)}</pre></details>`;
    if (m.r === 'think') return `<div class="think">${ic('spark', 13)}${esc(m.t)}</div>`;
    if (m.r === 'work') return `<div class="working"><span class="dots"><i></i><i></i><i></i></span><span>${esc(m.t)}</span></div>`;
    return `<div class="msg asst"><span class="msg__who">Claude</span><p>${esc(m.t)}</p>${m.list ? `<ul>${m.list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`;
  }
  function renderMsgs(stick = true) {
    const el = $('#m-msgs'); if (!el) return;
    el.innerHTML = `<div class="msgs__in">${S.msgs.map(msgHtml).join('')}</div>`;
    if (stick) el.scrollTop = el.scrollHeight;
  }
  function renderCard() {
    const el = $('#m-cardwrap'); if (!el) return;
    const c = {
      perm: `<div class="card" id="m-card" data-map="5" data-tag="Prioridad" role="alert"><div class="card__row">${ic('warn', 18)}<div class="main"><b>Permiso · Bash</b> <code>git worktree remove ../agent-team-claude-wt-cursor-ctx</code></div><button class="btn sm" data-act="resolve" data-arg="Denegado">Denegar</button><button class="btn sm" data-act="resolve" data-arg="Permitido una vez">Una vez</button><button class="btn sm primary" data-act="resolve" data-arg="Permitido siempre">Permitir siempre</button></div></div>`,
      plan: `<div class="card plan" id="m-card" data-map="5" data-tag="Prioridad" role="alert"><div class="card__row">${ic('plan', 18)}<div class="main"><b>Plan listo para aprobar</b> · 5 pasos, 4 archivos</div><button class="btn sm" data-act="resolve" data-arg="Cambios pedidos">Pedir cambios</button><button class="btn sm primary" data-act="resolve" data-arg="Plan aprobado: implementando">Aprobar e implementar</button></div><ul><li>Rail de vistas y árbol solo de proyectos</li><li>Cabecera única de modelo, permisos y contexto</li><li>Bandeja con altura máxima y panel en tres secciones</li></ul></div>`,
      ask: `<div class="card ask" id="m-card" data-map="5" data-tag="Prioridad" role="alert"><div class="card__row">${ic('chat', 18)}<div class="main"><b>El agente pregunta:</b> ¿Qué piel base uso para la maqueta?</div></div><div class="opts"><button class="btn sm" data-act="resolve" data-arg="Respuesta: Neo Wiwo clara">Neo Wiwo clara</button><button class="btn sm" data-act="resolve" data-arg="Respuesta: base neutra">Base neutra</button><button class="btn sm" data-act="resolve" data-arg="Respuesta: Otra…">Otra…</button></div></div>`,
    }[S.pend];
    el.innerHTML = c || '';
  }
  function trayBody() {
    const s = swarm();
    if (S.tray === 'swarm') return `<div class="traybody" role="region" aria-label="Subagentes"><h4>Subagentes · ${s.n}</h4><div class="legend"><span><i style="background:var(--acc)"></i>${s.w} trabajando</span><span><i style="background:#8fc5a0"></i>${s.d} listos</span><span><i style="background:#e0b66a"></i>${s.q} en espera</span><button class="btn sm" style="margin-left:auto" data-act="opennow">Detalle en el panel ${ic('chev', 12)}</button></div><div class="cells">${s.list.map((a) => `<i class="${a.st}" title="${a.type} · ${a.task} · ${STATE_TXT[a.st]}"></i>`).join('')}</div><p class="muted">El detalle completo vive en «Ahora». Esta fila mide lo mismo con 0 o con 30 subagentes.</p></div>`;
    if (S.tray === 'cola') return `<div class="traybody" role="region" aria-label="Cola"><h4>Cola de mensajes · ${S.queue.length}</h4>${S.queue.map((q, i) => `<div class="q-item"><span class="muted">${i + 1}</span><span class="t trunc">${esc(q)}</span><button class="btn sm" data-act="qsend" data-arg="${i}">Enviar ahora</button><button class="iconbtn" data-act="qdel" data-arg="${i}" aria-label="Quitar">${ic('x', 13)}</button></div>`).join('') || '<p class="muted">Cola vacía.</p>'}</div>`;
    if (S.tray === 'term') return `<div class="traybody" role="region" aria-label="Terminal"><div class="term" id="m-term">${S.term.map((l) => `<div>${esc(l)}</div>`).join('')}<div><span class="p">$</span> <input id="m-terminp" aria-label="Comando" autocomplete="off" spellcheck="false"></div></div></div>`;
    if (S.tray === 'act') return `<div class="traybody act" role="region" aria-label="Actividad"><h4>Actividad</h4><ul>${[['Edit', 'prototypes/temas/organizacion/app.js', 'ahora'], ['Bash', 'node check.mjs', '12 s'], ['Read', '_base/shell.css', '31 s'], ['Grep', 'SwarmBox', '48 s']].map((a, i) => `<li>${ic(i ? 'check' : 'pulse', 14)}<b>${a[0]}</b><span class="mono trunc muted">${a[1]}</span><time style="margin-left:auto">${a[2]}</time></li>`).join('')}</ul></div>`;
    return '';
  }
  function renderTray() {
    const el = $('#m-trayarea'); if (!el) return;
    const s = swarm(), lock = S.pend !== 'none';
    const cells = Math.min(s.n, 12);
    const heat = Array.from({ length: cells }, (_, i) => `<i class="${s.list[Math.floor((i * s.n) / cells)].st}"></i>`).join('');
    const chip = (id, icon, label, n) => `<button class="chip" data-act="tray" data-arg="${id}" aria-expanded="${S.tray === id}" ${lock ? 'disabled title="Resuelve la solicitud primero"' : ''}>${ic(icon, 14)}${label}${n ? `<span class="n">${n}</span>` : ''}</button>`;
    el.innerHTML = `${lock ? '' : trayBody()}<div class="trayrow" id="m-tray" data-map="6" data-tag="Bandeja"><button class="chip swarm" data-act="tray" data-arg="swarm" aria-expanded="${S.tray === 'swarm'}" ${lock ? 'disabled title="Resuelve la solicitud primero"' : ''}>${ic('swarm', 14)}<b>${swarmLine().split(' · ')[0]}</b><span class="trunc">${esc(swarmLine().split(' · ').slice(1).map((x) => '· ' + x).join(' '))}</span><span class="heat" aria-hidden="true">${heat}</span></button>${chip('cola', 'queue', 'Cola', S.queue.length)}${chip('term', 'term', 'Terminal')}${chip('act', 'pulse', 'Actividad')}</div>`;
  }
  function renderMacroBar() {
    const el = $('#m-macros'); if (!el) return;
    el.innerHTML = `<div class="macros__scroll">${S.macros.map((m) => `<button class="mchip ${m.confirm ? 'warn' : ''}" data-act="macro" data-arg="${m.id}" title="${esc(m.desc)}">${ic(m.icon, 14)}${esc(m.name)}</button>`).join('')}</div><button class="iconbtn" data-act="editmacros" aria-label="Editar macros" title="Editar macros">${ic('sliders', 15)}</button>`;
  }
  function renderChat() {
    $('#m-view').innerHTML = `<header class="chead" id="m-chead" data-map="3" data-tag="Cabecera única"></header>
    <div class="chatbody" id="m-chatbody"><div class="msgs" id="m-msgs" data-map="4" data-tag="Mensajes ≥ 60 %" tabindex="0" aria-label="Conversación"></div>
      <div class="dock" id="m-dock"><div id="m-cardwrap"></div><div id="m-trayarea"></div>
        <div class="composer" id="m-composer" data-map="8" data-tag="Composer"><div class="cbox"><div class="macros" id="m-macros" data-map="7" data-tag="Acciones rápidas"></div>
          <div class="cbox__row"><textarea id="m-input" rows="1" placeholder="Escribe… · / comandos · @ archivos" aria-label="Mensaje"></textarea><span class="tools"><button class="iconbtn" aria-label="Adjuntar" title="Adjuntar">${ic('clip', 15)}</button><button class="iconbtn" data-act="ins" data-arg="@" aria-label="Mencionar archivo" title="@ archivos">${ic('at', 15)}</button><button class="iconbtn" data-act="ins" data-arg="/" aria-label="Comando" title="/ comandos">${ic('slash', 15)}</button></span><button class="btn primary" id="m-send" data-act="send">${ic('send', 14)}<span id="m-sendlbl"></span></button></div></div></div></div></div>`;
    $('#m-input').value = S.draft; growInput(); setSendLabel();
    renderChatHeader(); renderMsgs(); renderCard(); renderTray(); renderMacroBar();
  }
  const setSendLabel = () => { const l = $('#m-sendlbl'); if (l) l.textContent = S.working ? 'Encolar' : 'Enviar'; };
  function growInput() { const t = $('#m-input'); if (!t) return; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 120) + 'px'; }

  /* Menús desplegables de la cabecera */
  function menuHtml(id) {
    const opt = (cur, items, act) => items.map((v) => `<button role="menuitemradio" aria-checked="${v === cur}" data-act="${act}" data-arg="${esc(v)}">${esc(v)}${v === cur ? `<span class="chk">${ic('check', 14)}</span>` : ''}</button>`).join('');
    if (id === 'model') return `<h4>Modelo</h4>${opt(S.model, ['Opus 5.5', 'Sonnet 5.5', 'Haiku 4.5'], 'setmodel')}`;
    if (id === 'perm') return `<h4>Permisos</h4>${opt(S.perm, ['Pedir permiso', 'Aceptar ediciones', 'Plan (solo lectura)', 'Sin preguntar'], 'setperm')}`;
    if (id === 'collab') return `<h4>Colaboración</h4>${opt(S.collab, ['Individual', 'Plan', 'Equipo (swarm)'], 'setcollab')}`;
    if (id === 'ctx') return `<h4>Contexto</h4><div class="lim"><div class="trunc">${S.ctx} % de 200 k tokens · entrada + caché</div><div class="gauge ${S.ctx > 70 ? 'hot' : ''}"><i style="width:${S.ctx}%"></i></div></div><hr><h4>Límites de uso</h4><div class="lim"><div>Ventana de 5 h · 41 %</div><div class="gauge"><i style="width:41%"></i></div></div><div class="lim"><div>Semana · 82 %</div><div class="gauge hot"><i style="width:82%"></i></div></div><hr><button data-act="macro" data-arg="compactar">${ic('compress', 14)}Compactar ahora</button><button data-act="nav" data-arg="uso">${ic('chart', 14)}Ver uso detallado</button>`;
    return `<button data-act="toast" data-arg="Buscar en la conversación">${ic('search', 14)}Buscar<small>Ctrl F</small></button><button data-act="tray" data-arg="term">${ic('term', 14)}Terminal</button><button data-act="toast" data-arg="Conversación exportada a Markdown">${ic('copy', 14)}Exportar…</button><button data-act="toast" data-arg="Disposición: panel a la derecha">${ic('panel', 14)}Disposición</button><hr><button data-act="macro" data-arg="compactar">${ic('compress', 14)}Compactar<small>macro</small></button><button data-act="editmacros">${ic('sliders', 14)}Editar acciones rápidas</button>`;
  }
  function openMenu(id, btn) {
    closeMenu();
    S.menu = id;
    const view = $('#m-view'), vr = view.getBoundingClientRect(), br = btn.getBoundingClientRect();
    const m = document.createElement('div'); m.className = 'menu'; m.id = 'm-menu'; m.setAttribute('role', 'menu'); m.innerHTML = menuHtml(id);
    view.appendChild(m);
    const w = m.offsetWidth; m.style.top = br.bottom - vr.top + 4 + 'px';
    m.style.left = Math.max(8, Math.min(br.left - vr.left, vr.width - w - 8)) + 'px';
    renderChatHeader();
  }
  function closeMenu() { const m = $('#m-menu'); if (m) m.remove(); if (S.menu) { S.menu = null; if ($('#m-chead')) renderChatHeader(); } }

  /* ---------- Panel lateral ---------- */
  function sec(id, title, sum, body, mapN, tag) {
    return `<section class="sec" id="sec-${id}" data-open="${S.sections[id]}" data-map="${mapN}" data-tag="${tag}"><button class="sec__head" data-act="sec" data-arg="${id}" aria-expanded="${S.sections[id]}"><h3>${title}</h3><span class="sum trunc">${sum}</span>${ic('chev', 14, 'chev')}</button><div class="sec__body">${body}</div></section>`;
  }
  function ahoraBody() {
    const s = swarm();
    const rows = s.list.filter((a) => S.subFilter === 'all' || a.st === S.subFilter);
    const chip = (v, l) => `<button data-act="subf" data-arg="${v}" aria-pressed="${S.subFilter === v}">${l}</button>`;
    return `<div class="blk"><h4>${ic('plan', 13)}Plan<span class="n">3 de 5</span></h4><div class="progress"><i style="width:60%"></i></div><ul class="todo">${[['Inventario del chat y del panel', 'done'], ['Estructura: rail, árbol, cabecera', 'done'], ['Bandeja con presupuesto de altura', 'done'], ['Macros y vista previa', 'now'], ['Capturas 1440 y 1280', '']].map((t) => `<li class="${t[1]}"><span class="box">${t[1] === 'done' ? ic('check', 10) : ''}</span><span>${t[0]}</span></li>`).join('')}</ul></div>
    <div class="blk"><h4>${ic('pulse', 13)}Actividad</h4><div class="frow"><span class="dot running"></span><b>Edit</b><span class="mono trunc muted name">organizacion/app.js</span><span class="muted">ahora</span></div><div class="frow"><span class="dot ok"></span><b>Bash</b><span class="mono trunc muted name">node check.mjs</span><span class="muted">12 s</span></div></div>
    <div class="blk"><h4>${ic('swarm', 13)}Swarm · detalle<span class="n">${s.n} subagentes</span></h4>${s.n ? `<div class="fchips">${chip('all', 'Todos ' + s.n)}${chip('w', 'Trabajando ' + s.w)}${chip('d', 'Listos ' + s.d)}${chip('q', 'Espera ' + s.q)}</div>${rows.map((a) => `<div class="sub"><span class="dot ${a.st === 'w' ? 'running' : a.st === 'd' ? 'ok' : 'waiting'}"></span><span class="who"><b>${a.type} ${a.i + 1}</b><small class="trunc">${a.task}</small></span><span class="tag ${a.st === 'w' ? 'acc' : ''}">${a.st === 'w' ? a.tool : STATE_TXT[a.st]}</span></div>`).join('') || '<p class="muted">Ninguno en este estado.</p>'}` : '<p class="muted">Sin subagentes activos.</p>'}</div>
    <div class="blk"><h4>${ic('branch', 13)}Flujos<span class="n">2</span></h4><div class="frow"><span class="dot running"></span><span class="name">Paridad Claude/Cursor/Codex</span><span class="tag">3/5</span></div><div class="frow"><span class="dot waiting"></span><span class="name">Revisión pausada</span><span class="tag warn">espera</span></div></div>`;
  }
  function cambiosBody() {
    const tab = (id, l) => `<button role="tab" data-act="camb" data-arg="${id}" aria-selected="${S.cambTab === id}">${l}</button>`;
    let b = '';
    if (S.cambTab === 'diff') b = `${[['src/app.rs', '+58', '−12'], ['src/usage.rs', '+31', '−9'], ['src/shared_sessions.rs', '+27', '−6'], ['ui/src/lib/stores/sync.ts', '+19', '−4'], ['ui/src/lib/stores/sync.test.ts', '+7', '−0']].map((f) => `<div class="frow"><span class="mono trunc name">${f[0]}</span><span class="add">${f[1]}</span><span class="del">${f[2]}</span></div>`).join('')}<div class="code" style="margin-top:8px"><span class="d">- let w = windows.get(agent);</span>\n<span class="a">+ let w = windows.get(agent).filter(|v| *v &gt; 0);</span>\n<span class="a">+ if w.is_none() { return None; }</span></div>`;
    else if (S.cambTab === 'wt') b = `${S.worktrees.map((w) => `<div class="frow"><span class="name"><b class="trunc" style="display:block">${esc(w.branch)}</b><small class="muted">${esc(w.note)}</small></span><span class="tag ${w.state === 'fusionado' ? 'ok' : w.state === 'obsoleto' ? 'warn' : 'acc'}">${w.state}</span></div>`).join('') || '<p class="muted">Sin worktrees.</p>'}<button class="btn sm" style="margin-top:8px" data-act="macro" data-arg="worktrees">${ic('broom', 13)}Limpiar worktrees…</button>`;
    else b = `<div class="muted mono" style="margin-bottom:4px">src/shared_sessions.rs · 118–142</div><div class="code">fn merge(a: &amp;Session, b: &amp;Session) -&gt; Session {\n    let mut out = a.clone();\n    out.tags.extend(b.tags.iter().cloned());\n    out.updated = a.updated.max(b.updated);\n    out\n}</div>`;
    return `<div class="subtabs" role="tablist">${tab('diff', 'Diff 5')}${tab('wt', 'Worktrees ' + S.worktrees.length)}${tab('code', 'Código')}</div>${b}`;
  }
  const KIND = { preguntado: 'acc', dicho: '', origen: 'ok', resumen: 'warn', log: '' };
  function histBody() {
    const fl = ['all', 'preguntado', 'dicho', 'origen', 'resumen', 'log'];
    const rows = S.timeline.filter((e) => S.histFilter === 'all' || e.k === S.histFilter);
    return `<div class="fchips">${fl.map((f) => `<button data-act="histf" data-arg="${f}" aria-pressed="${S.histFilter === f}">${f === 'all' ? 'Todo' : f[0].toUpperCase() + f.slice(1)}</button>`).join('')}</div><ul class="tl">${rows.map((e) => `<li><time>${e.t}</time><div class="k"><span class="tag ${KIND[e.k]}">${e.k}</span><span>${esc(e.x)}</span></div></li>`).join('')}</ul>`;
  }
  function renderSide() {
    const el = $('#m-side'); if (!el) return;
    const s = swarm();
    el.innerHTML = sec('ahora', 'Ahora', `Plan 3/5 · ${s.w} trabajando`, ahoraBody(), 9, 'Ahora') + sec('cambios', 'Cambios', '5 archivos · +142 −31', cambiosBody(), 10, 'Cambios') + sec('hist', 'Historial', `${S.timeline.length} eventos`, histBody(), 11, 'Historial');
  }
  function renderStatus() {
    $('#m-status').innerHTML = `<button data-act="toast" data-arg="Enlace reconectado · 12 ms"><span class="dot ok"></span>Conectado · 12 ms</button>${S.pend !== 'none' ? `<button class="warn" data-act="goalert">${ic('warn', 13)}1 solicitud pendiente</button>` : ''}<button data-act="nav" data-arg="uso" class="warn">${ic('chart', 13)}Semana 82 %</button><span class="sp"></span><button data-act="palette">${ic('cmd', 13)}Comandos<span class="kbd">Ctrl K</span></button>`;
  }

  /* ---------- Vistas secundarias ---------- */
  function renderStub() {
    const t = (cur, set, items) => `<div class="tabsm" role="tablist">${items.map(([id, l]) => `<button role="tab" data-act="${set}" data-arg="${id}" aria-selected="${cur === id}">${l}</button>`).join('')}</div>`;
    const box = (a, b) => `<div class="box"><b>${a}</b><span class="muted">${b}</span></div>`;
    const V = {
      conv: ['Conversaciones', 'Historial de todas las sesiones, por proyecto.', `<div class="grid">${box('Rediseño de la UI', 'agent-team-claude · hoy')}${box('Paridad Cursor', 'agent-team-claude · ayer')}${box('Hero de la home', 'primeros-pueblos · lun')}</div>`],
      uso: ['Uso', 'Consumo y límites por agente.', `<div class="grid">${box('Ventana 5 h', '41 %')}${box('Semana', '82 % · aviso en la barra de estado')}${box('Contexto activo', S.ctx + ' %')}</div>`],
      mis: ['Misiones', 'Vista principal de misiones multiagente.', `<div class="grid">${box('Paridad Cursor/Codex', 'en curso · 3/5')}${box('Revisión pausada', 'en espera · 2/2')}${box('Promoción dev→main', 'hecha')}</div><div class="note">Las misiones también aparecen agrupadas bajo cada proyecto del árbol.</div>`],
      bib: ['Biblioteca', 'Un solo nombre para Docs y Planes.', t(S.bibTab, 'bibtab', [['docs', 'Docs · F1'], ['planes', 'Planes · F8']]) + (S.bibTab === 'docs' ? `<div class="grid">${box('README.md', 'raíz')}${box('docs/cursor-parity.md', 'paridad')}${box('docs/index.md', 'índice')}</div>` : `<div class="grid">${box('Plan de la sesión', 'visor: y / i implementan esta sesión')}${box('desktop-implementation-plan.md', 'borrador')}</div>`)],
      aj: ['Ajustes', 'Configuración y apariencia en una sola vista.', t(S.ajTab, 'ajtab', [['general', 'General'], ['apariencia', 'Apariencia']]) + (S.ajTab === 'general' ? `<div class="grid">${box('Agentes', 'rutas, modelos por defecto')}${box('Permisos', 'modo por defecto: pedir')}${box('Atajos', 'Ctrl K, Ctrl F, F8')}</div>` : `<div class="grid">${box('Piel', 'Neo Wiwo clara')}${box('Movimiento', 'completo / reducido')}${box('Densidad', 'cómoda')}</div><div class="note">Aquí viven la piel y el movimiento que antes ocupaban la barra de estado.</div>`)],
    }[S.nav];
    $('#m-view').innerHTML = `<div class="stub"><h1>${V[0]}</h1><p class="lead">${V[1]}</p>${V[2]}</div>`;
  }

  /* ---------- Vista DESPUÉS ---------- */
  function renderAfter() {
    const keep = $('#m-input') ? $('#m-input').value : S.draft; S.draft = keep;
    $('#stage').innerHTML = `<div class="app ${S.side && S.nav === 'chat' ? '' : 'no-side'} view-after" id="app"><nav class="rail" id="m-rail" data-map="1" data-tag="Rail de vistas" aria-label="Vistas"></nav><aside class="tree" id="m-tree" data-map="2" data-tag="Árbol"></aside><main class="center"><div class="tabs" id="m-tabs" role="tablist" data-map="" ></div><div class="view" id="m-view"></div></main><aside class="side" id="m-side" aria-label="Panel lateral"></aside><footer class="status" id="m-status" data-map="12" data-tag="Estado"></footer></div>`;
    $('#m-tabs').removeAttribute('data-map');
    renderRail(); renderTree(); renderTabs(); renderStatus();
    if (S.nav === 'chat') { renderChat(); renderSide(); } else renderStub();
    legend();
  }
  function legend() {
    $$('.maplegend').forEach((e) => e.remove());
    if (!S.map || !S.mapLegend || S.view === 'table') return;
    const notes = S.view === 'before' ? O.notesBefore : O.notesAfter;
    const host = S.view === 'before' ? $('.b-center') : $('#m-view');
    if (!host) return;
    const el = document.createElement('div'); el.className = 'maplegend';
    el.innerHTML = `<h3>${S.view === 'before' ? 'Antes · lo que estorba' : 'Después · dónde está cada cosa'} <button class="btn sm ghost" data-act="legendoff" style="float:right">Ocultar</button></h3><ol>${notes.map((n, i) => `<li><b>${i + 1}</b><span>${n[0]}</span></li>`).join('')}</ol>`;
    host.appendChild(el);
  }

  /* ---------- Vista ANTES (reproducción del desorden) ---------- */
  function renderBefore() {
    const s = swarm();
    const nav = [['chat', 'Chat'], ['list', 'Conversaciones'], ['chart', 'Uso'], ['flag', 'Misiones'], ['book', 'Biblioteca · Docs F1 / Planes F8'], ['sliders', 'Ajustes'], ['spark', 'Apariencia']];
    const boxes = ['Cabecera', 'Plan', 'Worktrees', 'Diff', 'Código', 'Origen', 'Preguntado', 'Dicho', 'Flujos', 'Swarm', 'Actividad', 'Resumen', 'Log'];
    const dock = S.pend !== 'none' ? `<div class="b-dock" style="padding:8px 10px;border-top:1px solid var(--line);background:#fdf6e7;height:150px"><b>${S.pend === 'perm' ? 'Permiso · Bash' : S.pend === 'plan' ? 'Aprobación de plan' : 'Pregunta del agente'}</b><p class="muted">git worktree remove ../agent-team-claude-wt-cursor-ctx</p><div style="display:flex;gap:6px;margin-top:6px"><button class="btn sm">Denegar</button><button class="btn sm">Una vez</button><button class="btn sm primary">Siempre</button></div></div>` : '';
    $('#stage').innerHTML = `<div class="app view-before" id="app">
    <aside class="b-tree" data-map="1" data-tag="NAV + sesiones + misiones"><div class="tree__head" style="padding:4px 4px 6px"><h2>Agent Team</h2></div>${nav.map((n, i) => `<div class="b-nav ${i === 0 ? 'on' : ''}">${ic(n[0], 15)}${n[1]}</div>`).join('')}<div class="b-sep"></div>
      ${S.projects.map((p) => `<div style="font-weight:600;padding:2px 6px">${p.name} <span class="muted">${p.sessions.length}</span></div>${p.sessions.slice(0, 2).map((x) => `<div class="b-nav" style="padding:2px 6px 2px 18px"><span class="agent">${x.agent}</span>${x.name}<span class="muted" style="margin-left:auto;display:flex">${ic('pencil', 12)}${ic('x', 12)}</span></div>`).join('')}${p.missions.length ? `<div class="muted" style="padding:2px 6px 2px 18px">Misiones: ${p.missions.map((m) => m.name).join(', ')}</div>` : ''}`).join('')}
      <div style="flex:1"></div><div class="b-nav">${ic('cmd', 15)}Comandos<small>Ctrl K</small></div><div class="mascot" style="width:70px;height:70px;border-radius:20px"><i></i></div></aside>
    <main class="b-center"><div class="tabs">${S.tabs.map((id, i) => `<span class="tab" ${i === 0 ? 'aria-selected="true"' : ''}><span class="dot ${sessById(id).state}"></span>${sessById(id).name}</span>`).join('')}<span class="sp"></span><span class="iconbtn">${ic('panel', 16)}</span></div>
      <div class="b-bar" data-map="3" data-tag="AgentBar"><b>temas alma</b><span class="mono muted">~/vacio/agent-team-claude-wt-temas-alma</span><span class="tag acc">trabajando</span><span class="pill">Modelo: ${S.model} ${ic('chev', 11)}</span><span class="pill">Permisos: ${S.perm} ${ic('chev', 11)}</span><span class="pill">Colab: ${S.collab} ${ic('chev', 11)}</span><span class="pill">ctx ${S.ctx}%</span><span style="flex:1"></span><span class="btn">Interrumpir</span><span class="btn">Reiniciar</span><span class="btn">Más acciones ${ic('chev', 11)}</span></div>
      <div class="b-search muted">${ic('search', 13)} Buscar en la conversación…</div>
      <div class="b-msgs" data-map="4" data-tag="Mensajes: lo que sobra">${S.msgs.slice(-4).map(msgHtml).join('<div style="height:8px"></div>')}</div>
      ${dock}
      <div class="b-swarm" data-map="5" data-tag="Swarm sin tope"><b>${ic('swarm', 14)} Orquestador</b> <span class="muted">${s.n} subagentes · ${s.w} trabajando</span><div class="b-swarm__grid">${s.list.map((a) => `<div class="b-agent"><b>${a.type} ${a.i + 1}</b><small>${a.task} · ${a.st === 'w' ? a.tool : STATE_TXT[a.st]}</small></div>`).join('')}</div></div>
      <div class="b-queue" data-map="6" data-tag="Pila inferior"><div class="pill" style="margin-bottom:4px">${ic('pulse', 13)} Escribiendo app.js · 1 min</div><b>Cola · 2</b><div class="muted">1. Cuando termines, corre los tests de ui/</div><div class="muted">2. Y actualiza docs/index.md</div></div>
      <div class="b-term"><div class="term" style="height:100%;border-radius:0">$ git status -sb<br>## feat/temas-alma<br> M prototypes/temas/organizacion/app.js<br><span class="p">$</span> _</div></div>
      <div class="b-comp"><textarea aria-label="Mensaje" placeholder="Escribe… · / comandos · @ archivos"></textarea><div style="display:flex;gap:6px;margin-top:4px">${ic('clip', 15)}${ic('term', 15)}<span style="flex:1"></span><span class="btn primary">Enviar</span></div></div></main>
    <aside class="b-side" data-map="7" data-tag="13 cajas, orden cambiante"><div class="note muted" style="font-size:11.5px;padding:0 4px">El orden cambia solo según la actividad →</div>${[boxes[9], boxes[0], boxes[10], boxes[1], boxes[3], boxes[2], boxes[8], boxes[6], boxes[7], boxes[5], boxes[4], boxes[11], boxes[12]].map((b, i) => `<div class="b-box"><div>${ic('chev', 12)}${b}${b === 'Swarm' ? `<span class="tag">${s.n}</span>` : ''}</div>${i % 3 === 0 ? '<p>Contenido de la caja…</p>' : ''}</div>`).join('')}</aside>
    <footer class="status" data-map="8" data-tag="Estado repetido"><span><span class="dot ok"></span> enlace 12 ms</span><span class="mono">~/vacio/agent-team-claude-wt-temas-alma</span><span>claude · ${S.model}</span><span>ctx ${S.ctx}%</span><span>piel Neo Wiwo</span><span>movimiento: completo</span><span style="flex:1"></span><span>Ctrl K</span></footer></div>`;
    legend();
  }

  /* ---------- Vista TABLA ---------- */
  function renderTable(q = '') {
    const rows = O.inventory.filter((r) => !q || r.join(' ').toLowerCase().includes(q.toLowerCase()));
    let cat = '', html = '';
    rows.forEach((r) => {
      if (r[0] !== cat) { cat = r[0]; html += `<tr class="cat"><td colspan="5">${cat}</td></tr>`; }
      const kind = { nueva: 'acc', fusionada: 'warn', eliminada: 'danger', promovida: 'acc', condensada: 'warn', rediseñada: 'warn' }[r[4]] || (r[4] === 'conservada' ? 'ok' : '');
      html += `<tr><td>${esc(r[1])}</td><td class="muted">${esc(r[2])}</td><td>${esc(r[3])}</td><td><span class="tag ${kind}">${r[4]}</span></td><td class="go"><button data-act="locate" data-arg="${r[5]}">Ver →</button></td></tr>`;
    });
    $('#stage').innerHTML = `<div class="tbl view-table" id="tbl"><div class="tbl__top"><h1>Dónde quedó cada función</h1><span class="muted">${O.inventory.length} funciones del inventario · todas tienen sitio. Lo único que desaparece es el reordenado automático del panel y la caja «Cabecera» (ya está en la cabecera del chat).</span><input class="in" id="tq" style="max-width:260px;margin-left:auto" placeholder="Filtrar…" aria-label="Filtrar" value="${esc(q)}"></div><table><thead><tr><th>Función</th><th>Antes</th><th>Después</th><th>Cambio</th><th></th></tr></thead><tbody>${html}</tbody></table></div>`;
    const inp = $('#tq'); if (q) { inp.focus(); inp.setSelectionRange(q.length, q.length); }
  }

  /* ---------- Diálogos: macros ---------- */
  function macroDlg(id) {
    const m = macroById(id); if (!m) return;
    const checked = new Set(m.checklist === 'worktrees' ? S.worktrees.filter((w) => w.state !== 'activo').map((w) => w.id) : []);
    const prompt = resolve(m.prompt);
    const hasP = m.mode !== 'none';
    const used = [...new Set([...(m.prompt + m.steps.map((s) => s.value).join(' ')).matchAll(/\{([^}]+)\}/g)].map((x) => x[1]))];
    const ck = m.checklist === 'worktrees' ? `<div class="checks" role="group" aria-label="Worktrees a limpiar">${S.worktrees.map((w) => `<label aria-disabled="${w.state === 'activo'}"><input type="checkbox" data-chg="wt" value="${w.id}" ${checked.has(w.id) ? 'checked' : ''} ${w.state === 'activo' ? 'disabled' : ''}><span class="name trunc"><b>${esc(w.branch)}</b> <span class="muted">${esc(w.note)}</span></span><span class="tag ${w.state === 'fusionado' ? 'ok' : w.state === 'obsoleto' ? 'warn' : 'acc'}" style="margin-left:auto">${w.state}</span></label>`).join('')}</div>` : '';
    const list = m.steps.map((st, i) => `<li data-i="${i}"><span class="num">${i + 1}</span><div><span class="tag ${st.destructive ? 'danger' : ''}">${O.stepTypes[st.type].label}${st.destructive ? ' · destructivo' : ''}</span> <span class="why">${esc(st.why || '')}</span><code>${esc(stepText(m, st, checked))}</code></div></li>`).join('')
      + (hasP ? `<li data-i="p"><span class="num">${m.steps.length + 1}</span><div><span class="tag acc">Prompt</span> <span class="why">${O.modes[m.mode]}</span></div></li>` : '');
    const html = `${dlgHead(m.icon, m.name, m.desc)}<div class="dlg__body"><div class="cols"><div><h3>Pasos (${m.steps.length + (hasP ? 1 : 0)})</h3><ol class="steps" id="d-steps">${list}</ol>${ck}</div>
      <div><h3>Prompt resultante</h3>${hasP ? `<textarea class="ptext" id="d-prompt" aria-label="Prompt resultante">${esc(prompt)}</textarea>` : '<p class="muted">Esta macro no genera prompt: ejecuta solo los pasos de la izquierda.</p>'}<div class="vars">${used.map((k) => `<span><b>{${esc(k)}}</b> = ${esc(O.vars[k] || '?')}</span>`).join('')}</div></div></div>
      ${m.confirm ? `<div class="confirm">${ic('warn', 16)}<label><input type="checkbox" data-chg="ok"><span>Esta macro contiene pasos destructivos. Confirmo que los revisé antes de ejecutarla.</span></label></div>` : ''}</div>
      <div class="dlg__foot"><button class="btn ghost" data-act="editmacros" data-arg="${m.id}">${ic('sliders', 14)}Editar macro</button><span class="sp"></span><button class="btn" data-act="close">Cancelar</button><button class="btn primary" id="d-run" data-act="run" data-arg="${m.id}" ${m.confirm ? 'disabled' : ''}>${ic(m.mode === 'composer' ? 'plan' : 'bolt', 14)}${m.mode === 'composer' ? 'Preparar en el composer' : 'Ejecutar ' + (m.steps.length + (m.mode === 'send' ? 1 : 0)) + ' pasos'}</button></div>`;
    S.dlgMacro = { id, checked, ok: !m.confirm };
    openDlg(html, 'dlg-macro');
    syncRun();
  }
  function syncRun() {
    const st = S.dlgMacro; if (!st) return; const m = macroById(st.id), b = $('#d-run'); if (!b) return;
    const noSel = m.checklist === 'worktrees' && st.checked.size === 0;
    b.disabled = !st.ok || noSel;
    b.title = !st.ok ? 'Confirma los pasos destructivos' : noSel ? 'Marca al menos un worktree' : '';
    if (m.checklist === 'worktrees') $$('#d-steps li').forEach((li, i) => { const c = $('code', li); if (c) c.textContent = stepText(m, m.steps[i], st.checked); });
  }
  async function runMacro(id) {
    const st = S.dlgMacro, m = macroById(id); if (!m || !st) return;
    const run = $('#d-run'); run.disabled = true;
    const lis = $$('#d-steps li');
    for (const li of lis) { li.classList.add('run'); await sleep(300); li.classList.remove('run'); li.classList.add('done'); $('.num', li).innerHTML = ic('check', 12); }
    const prompt = $('#d-prompt') ? $('#d-prompt').value : '';
    const E = {
      planificar() { S.model = 'Opus 5.5'; S.perm = 'Plan (solo lectura)'; S.draft = prompt; if ($('#m-input')) { $('#m-input').value = prompt; growInput(); $('#m-input').focus(); } toast('Plantilla en el composer: complétala y envía'); },
      worktrees() { const sel = wtSel(st.checked); S.worktrees = S.worktrees.filter((w) => !st.checked.has(w.id)); S.timeline.push({ t: '10:31', k: 'log', x: `worktrees eliminados: ${sel.paths.length} · ramas borradas: ${sel.merged.length}` }); toast(`${sel.paths.length} worktrees eliminados · ${sel.merged.length} ramas borradas`); },
      compactar() { S.msgs.splice(S.msgs.length - 1, 0, { r: 'sys', t: `Compactado: ${S.ctx} % → 18 %` }); S.ctx = 18; S.timeline.push({ t: '10:31', k: 'resumen', x: 'Compactado a 18 % conservando decisiones y pendientes' }); toast('Contexto compactado al 18 %'); },
      revisar() { S.msgs.splice(S.msgs.length - 1, 0, { r: 'user', t: prompt }); toast('Revisión enviada a la sesión'); },
      ship() { S.timeline.push({ t: '10:31', k: 'log', x: '/commit · merge --no-ff feat/temas-alma · push origin main' }); toast('Commit, merge y push (simulado)'); },
      investigar() { S.perm = 'Plan (solo lectura)'; S.msgs.splice(S.msgs.length - 1, 0, { r: 'user', t: prompt }); toast('Investigación enviada al explorador'); },
      mision() { toast('Formulario de misión abierto con plantilla'); },
    };
    (E[id] || (() => { S.msgs.splice(S.msgs.length - 1, 0, { r: 'sys', t: `Macro «${m.name}» ejecutada` }); toast(`Macro «${m.name}» ejecutada`); }))();
    await sleep(250); closeDlg();
    if (id === 'mision') missionDlg(prompt);
    refreshAll();
  }
  function missionDlg(tpl) {
    openDlg(`${dlgHead('flag', 'Nueva misión', 'Formulario precargado por la macro')}<div class="dlg__body"><div class="field"><label for="mf-t">Plantilla de la misión</label><textarea class="ptext" id="mf-t" style="min-height:200px">${esc(tpl)}</textarea></div><div class="row2"><div class="field"><label>Equipo</label><select class="in"><option>claude + cursor + codex</option><option>solo claude</option></select></div><div class="field"><label>Modo</label><select class="in"><option>pausa para revisión</option><option>autónoma</option></select></div></div></div><div class="dlg__foot"><span class="sp"></span><button class="btn" data-act="close">Cancelar</button><button class="btn primary" data-act="close">Iniciar misión</button></div>`);
  }
  function refreshAll() {
    if (S.view !== 'after') return;
    renderStatus(); renderTree();
    if (S.nav === 'chat') { renderChatHeader(); renderMsgs(); renderTray(); renderMacroBar(); renderSide(); setSendLabel(); }
  }

  /* ---------- Diálogos: editor de macros ---------- */
  let ED = null;
  function editorDlg(selId) {
    if (!ED) ED = { draft: clone(S.macros), sel: 0 };
    if (selId) { const i = ED.draft.findIndex((m) => m.id === selId); if (i >= 0) ED.sel = i; }
    const m = ED.draft[ED.sel];
    const body = m ? `<div class="field"><label for="e-name">Nombre</label><input class="in" id="e-name" data-f="name" value="${esc(m.name)}"></div>
      <div class="field"><label>Icono</label><div class="iconpick">${MACRO_ICONS.map((i) => `<button data-act="eicon" data-arg="${i}" aria-pressed="${m.icon === i}" aria-label="${i}">${ic(i, 15)}</button>`).join('')}</div></div>
      <div class="field"><label for="e-desc">Descripción</label><input class="in" id="e-desc" data-f="desc" value="${esc(m.desc)}"></div>
      <div class="field"><span class="lab">Pasos</span>${m.steps.map((st, i) => `<div class="stepedit"><select class="in" data-fs="type" data-i="${i}" aria-label="Tipo de paso">${Object.entries(O.stepTypes).map(([k, v]) => `<option value="${k}" ${st.type === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select><input class="in mono" data-fs="value" data-i="${i}" value="${esc(st.value)}" placeholder="${esc(O.stepTypes[st.type].ph)}" aria-label="Paso ${i + 1}"><span class="acts"><label class="iconbtn" title="Destructivo" style="cursor:pointer"><input type="checkbox" data-fs="destructive" data-i="${i}" ${st.destructive ? 'checked' : ''} aria-label="Destructivo"></label><button class="iconbtn" data-act="estepup" data-arg="${i}" aria-label="Subir">${ic('up', 13)}</button><button class="iconbtn" data-act="estepdn" data-arg="${i}" aria-label="Bajar">${ic('down', 13)}</button><button class="iconbtn" data-act="estepdel" data-arg="${i}" aria-label="Quitar">${ic('trash', 13)}</button></span></div>`).join('')}<button class="btn sm" data-act="estepadd" style="align-self:flex-start">${ic('plus', 13)}Añadir paso</button></div>
      <div class="row2"><div class="field"><label for="e-mode">Prompt</label><select class="in" id="e-mode" data-f="mode">${Object.entries(O.modes).map(([k, v]) => `<option value="${k}" ${m.mode === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div class="field"><label>Confirmación</label><label style="display:flex;gap:6px;align-items:center;padding:5px 0"><input type="checkbox" data-f="confirm" ${m.confirm ? 'checked' : ''}>Pedir confirmación (destructiva)</label></div></div>
      <div class="field"><label for="e-prompt">Plantilla de prompt</label><div class="inschips">${Object.keys(O.vars).map((k) => `<button data-act="evar" data-arg="${esc(k)}">{${esc(k)}}</button>`).join('')}</div><textarea class="ptext" id="e-prompt" data-f="prompt" style="min-height:120px">${esc(m.prompt)}</textarea></div>
      <div class="field"><span class="lab">Vista previa resuelta</span><pre class="code" id="e-prev" style="white-space:pre-wrap;margin:0;max-height:110px">${esc(resolve(m.prompt)) || '(sin prompt)'}</pre></div>` : '<p class="muted">No hay macros.</p>';
    openDlg(`${dlgHead('sliders', 'Editor de macros', 'Cada macro = pasos + plantilla de prompt + confirmación')}<div class="dlg__body"><div class="edit"><div class="mlist"><h3 class="lab" style="margin-bottom:6px">Macros</h3>${ED.draft.map((x, i) => `<button data-act="esel" data-arg="${i}" aria-selected="${ED.sel === i}">${ic(x.icon, 14)}<span class="trunc">${esc(x.name || 'Sin nombre')}</span></button>`).join('')}<button data-act="enew" style="color:var(--acc-t)">${ic('plus', 14)}Nueva macro</button><button data-act="ereset" style="color:var(--fg3)">${ic('restart', 14)}Restablecer ejemplos</button></div><div>${body}</div></div></div><div class="dlg__foot">${m ? `<button class="btn ghost" data-act="edel">${ic('trash', 14)}Eliminar</button>` : ''}<span class="sp"></span><button class="btn" data-act="ecancel">Cancelar</button><button class="btn primary" data-act="esave">Guardar</button></div>`, 'dlg-edit');
    const d = dlg(); d.style.width = 'min(940px, calc(100vw - 32px))';
  }

  /* ---------- Otros diálogos ---------- */
  function launchDlg(pid) {
    const p = S.projects.find((x) => x.id === pid) || S.projects[0];
    openDlg(`${dlgHead('plus', 'Nueva sesión', p.name)}<div class="dlg__body"><div class="row2"><div class="field"><label>Agente</label><select class="in"><option>Claude</option><option>Codex</option><option>Cursor</option></select></div><div class="field"><label>Modelo</label><select class="in"><option>Opus 5.5</option><option>Sonnet 5.5</option></select></div></div><label style="display:flex;gap:6px;align-items:center;margin-bottom:10px"><input type="checkbox" checked> Pedir plan antes de actuar <span class="muted">(usa la plantilla de «Planificar»)</span></label><div class="field"><label>Retomar sesión</label><select class="in"><option>Nueva conversación</option><option>temas alma · hace 2 h</option><option>cursor estabilidad · ayer</option></select></div></div><div class="dlg__foot"><span class="sp"></span><button class="btn" data-act="close">Cancelar</button><button class="btn primary" data-act="close">Abrir sesión</button></div>`);
  }
  function simpleDlg(icon, title, sub, body, ok) {
    openDlg(`${dlgHead(icon, title, sub)}<div class="dlg__body">${body}</div><div class="dlg__foot"><span class="sp"></span><button class="btn" data-act="close">Cancelar</button><button class="btn ${ok === 'Cerrar sesión' ? 'danger' : 'primary'}" data-act="close">${ok}</button></div>`);
  }
  function paletteDlg() {
    const items = [...NAV.map(([id, icon, l]) => ({ g: 'Vistas', icon, l, act: 'nav', arg: id })), { g: 'Vistas', icon: 'sliders', l: 'Ajustes', act: 'nav', arg: 'aj' },
      ...S.macros.map((m) => ({ g: 'Acciones rápidas', icon: m.icon, l: m.name, act: 'macro', arg: m.id, s: 'macro' })),
      { g: 'Maqueta', icon: 'map', l: 'Mostrar mapa', act: 'togglemap' }, { g: 'Maqueta', icon: 'table', l: 'Tabla «dónde quedó»', act: 'view', arg: 'table' }];
    openDlg(`<input id="p-q" placeholder="Buscar vistas y acciones…" aria-label="Buscar comando" autocomplete="off"><ul id="p-list" style="max-height:340px;overflow:auto;padding-bottom:8px"></ul>`, 'palette');
    const draw = (q) => { let g = ''; $('#p-list').innerHTML = items.filter((i) => !q || i.l.toLowerCase().includes(q.toLowerCase())).map((i) => { const h = g !== i.g ? `<h4>${i.g}</h4>` : ''; g = i.g; return `${h}<li><button data-act="${i.act}" data-arg="${i.arg || ''}" data-close="1">${ic(i.icon, 15)}${i.l}<small>${i.s || ''}</small></button></li>`; }).join(''); const f = $('#p-list button'); if (f) f.classList.add('sel'); };
    draw('');
    $('#p-q').addEventListener('input', (e) => draw(e.target.value));
    $('#p-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const f = $('#p-list button'); if (f) f.click(); } });
    $('#p-q').focus();
  }

  /* ---------- Acciones ---------- */
  function setView(v) {
    S.view = v; document.body.className = (S.map ? 'map-on ' : '') + 'view-' + v;
    $$('.seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.arg === v)));
    if (v === 'after') renderAfter(); else if (v === 'before') renderBefore(); else renderTable();
  }
  function goto(region) {
    const map = { rail: '#m-rail', tree: '#m-tree', tabs: '#m-tabs', chead: '#m-chead', msgs: '#m-msgs', card: '#m-cardwrap', tray: '#m-tray', composer: '#m-composer', macros: '#m-macros', ahora: '#sec-ahora', cambios: '#sec-cambios', hist: '#sec-hist', side: '#m-side', status: '#m-status' };
    S.nav = region === 'rail' ? S.nav : 'chat';
    if (region === 'card' && S.pend === 'none') S.pend = 'perm';
    if (['ahora', 'cambios', 'hist'].includes(region)) { S.side = true; S.sections[region] = true; }
    if (region === 'side') S.side = true;
    $('#pend').value = S.pend;
    setView('after');
    const el = $(map[region]); if (el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1700); }
  }
  const ACT = {
    close: closeDlg,
    nav(a) { S.nav = a; closeMenu(); renderAfter(); },
    sess(a) { S.activeSess = a; if (!S.tabs.includes(a)) S.tabs.push(a); S.nav = 'chat'; renderAfter(); },
    closetab(a) { if (S.tabs.length > 1) { S.tabs = S.tabs.filter((t) => t !== a); if (S.activeSess === a) S.activeSess = S.tabs[0]; } renderAfter(); },
    side() { S.side = !S.side; $('#app').classList.toggle('no-side', !S.side || S.nav !== 'chat'); renderTabs(); },
    menu(a, el) { if (S.menu === a) closeMenu(); else openMenu(a, el); },
    setmodel(a) { S.model = a; closeMenu(); toast('Modelo: ' + a); },
    setperm(a) { S.perm = a; closeMenu(); toast('Permisos: ' + a); },
    setcollab(a) { S.collab = a; closeMenu(); toast('Colaboración: ' + a); },
    interrupt() { S.working = false; S.msgs = S.msgs.filter((m) => m.r !== 'work'); renderChatHeader(); renderMsgs(); setSendLabel(); toast('Turno interrumpido'); },
    restart() { toast('Sesión reiniciada'); },
    toast(a) { closeMenu(); toast(a); },
    tray(a) { closeMenu(); if (a === 'term' && $('#m-menu')) closeMenu(); S.tray = S.tray === a ? null : a; renderTray(); if (S.tray === 'term' && $('#m-terminp')) $('#m-terminp').focus(); },
    opennow() { S.side = true; S.sections.ahora = true; S.tray = null; renderTabs(); $('#app').classList.remove('no-side'); renderTray(); renderSide(); const e = $('#sec-ahora'); e.classList.add('flash'); setTimeout(() => e.classList.remove('flash'), 1700); },
    resolve(a) { S.pend = 'none'; $('#pend').value = 'none'; S.msgs.splice(S.msgs.length - 1, 0, { r: 'sys', t: a }); renderCard(); renderTray(); renderStatus(); renderMsgs(); },
    goalert() { const c = $('#m-card'); if (c) { c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1700); } },
    sec(a) { S.sections[a] = !S.sections[a]; renderSide(); },
    camb(a) { S.cambTab = a; renderSide(); },
    histf(a) { S.histFilter = a; renderSide(); },
    subf(a) { S.subFilter = a; renderSide(); },
    qsend(a) { const [q] = S.queue.splice(+a, 1); S.msgs.splice(S.msgs.length - 1, 0, { r: 'user', t: q }); renderTray(); renderMsgs(); },
    qdel(a) { S.queue.splice(+a, 1); renderTray(); },
    ins(a) { const t = $('#m-input'); t.value += a; t.focus(); S.draft = t.value; },
    send() {
      const t = $('#m-input'), v = t.value.trim(); if (!v) { toast('Escribe algo primero', 'warn'); return; }
      if (S.working) { S.queue.push(v); toast('Mensaje en cola'); renderTray(); } else { S.msgs.push({ r: 'user', t: v }); renderMsgs(); }
      t.value = ''; S.draft = ''; growInput();
    },
    macro(a) { closeMenu(); macroDlg(a); },
    run(a) { runMacro(a); },
    editmacros(a) { ED = null; closeMenu(); editorDlg(a); },
    esel(a) { ED.sel = +a; editorDlg(); }, enew() { ED.draft.push({ id: 'm' + Date.now(), icon: 'spark', name: 'Nueva macro', desc: '', confirm: false, mode: 'composer', steps: [{ type: 'slash', value: '/', why: '' }], prompt: '' }); ED.sel = ED.draft.length - 1; editorDlg(); },
    ereset() { ED.draft = clone(O.macros); ED.sel = 0; editorDlg(); },
    eicon(a) { ED.draft[ED.sel].icon = a; editorDlg(); },
    estepadd() { ED.draft[ED.sel].steps.push({ type: 'shell', value: '', why: '' }); editorDlg(); },
    estepdel(a) { ED.draft[ED.sel].steps.splice(+a, 1); editorDlg(); },
    estepup(a) { const s = ED.draft[ED.sel].steps, i = +a; if (i > 0) [s[i - 1], s[i]] = [s[i], s[i - 1]]; editorDlg(); },
    estepdn(a) { const s = ED.draft[ED.sel].steps, i = +a; if (i < s.length - 1) [s[i + 1], s[i]] = [s[i], s[i + 1]]; editorDlg(); },
    evar(a) { const t = $('#e-prompt'); const p = t.selectionStart; t.value = t.value.slice(0, p) + '{' + a + '}' + t.value.slice(t.selectionEnd); ED.draft[ED.sel].prompt = t.value; $('#e-prev').textContent = resolve(t.value) || '(sin prompt)'; t.focus(); },
    edel() { ED.draft.splice(ED.sel, 1); ED.sel = 0; editorDlg(); },
    ecancel() { ED = null; closeDlg(); },
    esave() { S.macros = clone(ED.draft); ED = null; closeDlg(); renderMacroBar(); toast('Macros guardadas'); },
    launch(a) { launchDlg(a); }, clone() { simpleDlg('folder', 'Abrir o clonar proyecto', 'Carpeta local o repositorio de GitHub', '<div class="field"><label>Repositorio o ruta</label><input class="in mono" placeholder="github.com/usuario/repo · ~/vacio/proyecto"></div>', 'Abrir'); },
    rename(a) { simpleDlg('pencil', 'Renombrar sesión', sessById(a).name, `<div class="field"><label>Nombre</label><input class="in" value="${esc(sessById(a).name)}"></div>`, 'Renombrar'); },
    closesess(a) { simpleDlg('x', 'Cerrar sesión', sessById(a).name, '<p>Se detiene el agente y se cierra la pestaña. La conversación queda en Conversaciones.</p>', 'Cerrar sesión'); },
    palette() { paletteDlg(); },
    togglemap() { setMap(!S.map); },
    view(a) { setView(a); },
    legendoff() { S.mapLegend = false; legend(); },
    bibtab(a) { S.bibTab = a; renderStub(); }, ajtab(a) { S.ajTab = a; renderStub(); },
    locate(a) { goto(a); },
  };
  function setMap(on) {
    S.map = on; S.mapLegend = true; $('#map').checked = on; document.body.classList.toggle('map-on', on); legend();
  }

  /* ---------- Eventos ---------- */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!e.target.closest('.menu') && !e.target.closest('[data-act=menu]')) closeMenu();
    if (!t) return;
    const f = ACT[t.dataset.act]; if (!f) return;
    if (t.dataset.act === 'closetab') e.stopPropagation();
    if (t.dataset.close) closeDlg();
    f(t.dataset.arg, t);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); paletteDlg(); return; }
    if (e.key === 'Escape') closeMenu();
    const t = e.target;
    if (t.id === 'm-input' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ACT.send(); }
    if (t.id === 'm-terminp' && e.key === 'Enter') { S.term.push('$ ' + t.value, '(maqueta) comando simulado'); renderTray(); $('#m-terminp').focus(); }
    if ((t.classList.contains('sess')) && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); ACT.sess(t.dataset.arg); }
  });
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'm-input') { S.draft = t.value; growInput(); }
    if (t.id === 'tq') renderTable(t.value);
    if (ED && dlg().open) {
      const m = ED.draft[ED.sel];
      if (t.dataset.f && m) { m[t.dataset.f] = t.type === 'checkbox' ? t.checked : t.value; if (t.dataset.f === 'prompt') $('#e-prev').textContent = resolve(t.value) || '(sin prompt)'; }
      if (t.dataset.fs && m) { const st = m.steps[+t.dataset.i]; st[t.dataset.fs] = t.type === 'checkbox' ? t.checked : t.value; if (t.dataset.fs === 'type') editorDlg(); }
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target, st = S.dlgMacro;
    if (t.dataset.chg === 'wt' && st) { t.checked ? st.checked.add(t.value) : st.checked.delete(t.value); syncRun(); }
    if (t.dataset.chg === 'ok' && st) { st.ok = t.checked; syncRun(); }
    if (ED && dlg().open && (t.dataset.f === 'mode' || t.dataset.f === 'confirm')) { ED.draft[ED.sel][t.dataset.f] = t.type === 'checkbox' ? t.checked : t.value; }
  });
  dlg().addEventListener('close', () => { S.dlgMacro = null; dlg().style.width = ''; });
  dlg().addEventListener('click', (e) => { if (e.target === dlg()) closeDlg(); });

  /* Barra de la maqueta */
  $$('.seg button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.arg)));
  $('#map').addEventListener('change', (e) => setMap(e.target.checked));
  $('#n').addEventListener('input', (e) => {
    S.n = +e.target.value; $('#nOut').textContent = S.n;
    if (S.view === 'after' && S.nav === 'chat') { renderTray(); renderSide(); } else if (S.view === 'before') renderBefore();
  });
  $('#pend').addEventListener('change', (e) => {
    S.pend = e.target.value;
    if (S.view === 'after' && S.nav === 'chat') { renderCard(); renderTray(); renderStatus(); } else if (S.view === 'before') renderBefore();
  });

  /* Estado inicial por URL: ?v=after|before|table&n=30&map=1&pend=perm&tray=swarm */
  const q = new URLSearchParams(location.search);
  if (q.has('n')) { S.n = Math.max(0, Math.min(30, +q.get('n'))); $('#n').value = S.n; $('#nOut').textContent = S.n; }
  else $('#nOut').textContent = S.n;
  if (q.has('pend')) { S.pend = q.get('pend'); $('#pend').value = S.pend; }
  if (q.has('tray')) S.tray = q.get('tray');
  if (q.get('map') === '1') { S.map = true; $('#map').checked = true; }
  window.__ORG = S;
  setView(q.get('v') || 'after');
})();
