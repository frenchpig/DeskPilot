/*
 * Monta la maqueta de la app y la barra de control. Sin dependencias ni build.
 *
 * Contrato con la piel (ver ../README.md):
 *  - <html data-skin="<id>"> identifica la piel.
 *  - window.TEMA_VOICE (voice.js) trae los textos de marca (misma forma que ThemeManifest.voice).
 *  - ./mascot.svg se inyecta inline en cada ranura .mascot-slot para que el CSS de la piel alcance sus partes.
 *  - El estado se expone en <html>: data-mood, data-subagents, y la clase .reduced-motion.
 */
(() => {
  'use strict';

  /** Estados de la mascota (subconjunto de MascotState en features/shell/mascot.ts; `killed` queda fuera del prototipo). */
  const MOODS = ['idle', 'running', 'waiting', 'ok', 'error'];
  const MOOD_LABEL = { idle: 'idle', running: 'running', waiting: 'waiting', ok: 'ok', error: 'error' };
  /** Estado de sesión (SessionStatus) que corresponde a cada mood de la sesión activa; `error` es enlace caído, no sesión. */
  const STATUS_OF_MOOD = { idle: 'idle', running: 'busy', waiting: 'waiting', ok: 'ended', error: 'idle' };
  const TOOL_STATUS_OF_MOOD = { idle: 'Completed', running: 'Running', waiting: 'Pending', ok: 'Completed', error: 'Failed' };
  const TOOL_STATUS_TEXT = { Running: 'En curso', Pending: 'Pendiente', Completed: 'Completada', Failed: 'Falló' };
  const MAX_SUBAGENTS = 8;
  const SUB_ACTS = ['leyendo src/shared_sessions.rs', 'rg "SessionStatus"', 'editando usage.rs', 'cargo test -p core', 'leyendo tabs.svelte', 'ejecutando vitest'];

  const root = document.documentElement;
  const voice = Object.assign(
    { brand: 'agent team', prompt: '› ', assistant: 'Asistente', user: '›', live: 'Trabajando', idle: 'Inactiva', waiting: 'Esperando' },
    window.TEMA_VOICE || {},
  );
  const params = new URLSearchParams(location.search);
  const state = {
    mood: MOODS.includes(params.get('mood')) ? params.get('mood') : 'idle',
    subagents: clamp(parseInt(params.get('n') ?? '0', 10) || 0, 0, MAX_SUBAGENTS),
    reduced: params.has('rm') ? params.get('rm') === '1' : matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
  let mascotSvg = null;

  /** Acota `v` al rango [lo, hi]. */
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  /** Escapa texto para interpolarlo en HTML. */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  /** Texto de estado con la voz de la piel (como StatusMark.svelte). */
  function statusText(s) {
    return s === 'busy' ? voice.live : s === 'waiting' ? voice.waiting : s === 'idle' ? voice.idle : s === 'ended' ? 'Terminada' : s === 'interrupted' ? 'Interrumpida' : 'Iniciando';
  }

  function statusMark(s) {
    return `<span class="status" data-s="${s}" data-compact="true" title="${esc(statusText(s))}"><span class="status__mark" aria-hidden="true"></span><span class="sr-only">${esc(statusText(s))}</span></span>`;
  }

  function slot(size) { return `<span class="mascot-slot" data-size="${size}"></span>`; }

  /** Datos de la maqueta. La primera sesión es la activa y toma su estado del selector de mood. */
  function sessions() {
    const active = STATUS_OF_MOOD[state.mood];
    return [
      { id: 's1', project: 'agent-team-claude', label: 'Rediseño del panel', agent: 'C', status: active, pending: state.mood === 'waiting' ? 1 : 0, act: actOf(active), subs: state.subagents, active: true },
      { id: 's2', project: 'agent-team-claude', label: 'Migrar settings', agent: 'X', status: 'busy', pending: 0, act: 'editando settings.rs', subs: 2 },
      { id: 's3', project: 'agent-team-claude', label: 'Revisar PR 214', agent: 'C', status: 'waiting', pending: 2, act: 'permiso: cargo build', subs: 0 },
      { id: 's4', project: 'primeros-pueblos', label: 'Banner de la portada', agent: 'U', status: 'idle', pending: 0, act: '', subs: 0 },
    ];
  }

  function actOf(status) {
    return status === 'busy' ? 'lanzando subagentes' : status === 'waiting' ? 'permiso: cargo test' : status === 'ended' ? 'terminó sin errores' : '';
  }

  function renderTree() {
    const list = sessions();
    const projects = [...new Set(list.map((s) => s.project))];
    document.getElementById('tree-scroll').innerHTML = projects.map((p) => {
      const items = list.filter((s) => s.project === p).map((s) => `
        <li><button class="sess hv" type="button" ${s.active ? 'aria-current="true"' : ''} title="${esc(s.label)} · ${esc(p)}">
          <span class="agent-badge" aria-hidden="true">${s.agent}</span>
          <span class="sess__text"><span class="sess__label">${esc(s.label)}</span>${s.act ? `<span class="sess__act" data-status="${s.status}">${esc(s.act)}</span>` : ''}</span>
          ${s.pending ? `<span class="badge num" aria-label="${s.pending} pendientes">${s.pending}</span>` : ''}
          ${statusMark(s.status)}
        </button></li>`).join('');
      return `<section class="proj" aria-label="Proyecto ${esc(p)}"><button class="proj__head hv" type="button" aria-expanded="true"><span class="proj__name">${esc(p)}</span><span class="proj__count num">${list.filter((s) => s.project === p).length}</span></button><ul class="proj__list">${items}</ul></section>`;
    }).join('');
  }

  function renderTabs() {
    const tabs = sessions().filter((s) => s.id !== 's4');
    document.getElementById('tabs-list').innerHTML = tabs.map((s) => `
      <li class="tab" data-active="${!!s.active}" data-pending="${s.pending > 0}">
        <button class="tab__main hv" type="button" ${s.active ? 'aria-current="true"' : ''} title="${esc(s.label)} · ${esc(s.project)}">
          ${statusMark(s.status)}
          <span class="agent-badge" aria-hidden="true">${s.agent}</span>
          <span class="tab__label">${esc(s.label)}</span>
          ${s.subs > 0 ? `<span class="subs num" title="${s.subs} subagentes" aria-label="${s.subs} subagentes">×${s.subs}</span>` : ''}
          ${s.pending ? `<span class="badge num" aria-label="${s.pending} pendientes">${s.pending}</span>` : ''}
        </button>
        <button class="tab__close hv" type="button" aria-label="Cerrar sesión ${esc(s.label)}">×</button>
      </li>`).join('');
  }

  function subRows() {
    const status = STATUS_OF_MOOD[state.mood];
    return Array.from({ length: state.subagents }, (_, i) => ({ name: `Subagente ${i + 1}`, status, act: SUB_ACTS[i % SUB_ACTS.length] }));
  }

  /** Cabecera fija del chat: no se vuelve a pintar al cambiar de mood. */
  function renderChatHead() {
    document.getElementById('chat-head').innerHTML = `
      <div class="row" data-kind="User"><article class="msg msg--user"><header class="msg__head"><span class="msg__who">${esc(voice.user)} Tú</span></header><p class="msg__text">Revisa el panel de sesiones y propón cómo repartir el trabajo entre agentes.</p></article></div>
      <div class="row" data-kind="Assistant"><article class="msg msg--assistant"><header class="msg__head"><span class="msg__who">${esc(voice.assistant)}</span></header><p class="msg__text">Leí <code>shared_sessions.rs</code> y <code>usage.rs</code>. Hay tres frentes independientes: delego cada uno.</p></article></div>`;
  }

  /** Cola del chat: herramienta de delegación y cierre según el mood. */
  function renderChatTail() {
    const { mood, subagents: n } = state;
    const ts = TOOL_STATUS_OF_MOOD[mood];
    const spinner = ts === 'Running' ? '<span class="tool__spin" aria-hidden="true"></span>' : '';
    const live = mood === 'running' && n > 0
      ? `<ul class="tool__live" aria-label="Subagentes trabajando">${subRows().map((r) => `<li><strong>${esc(r.name)}</strong><span>${esc(r.act)}</span></li>`).join('')}</ul>` : '';
    let tail = '';
    if (mood === 'running') {
      tail = `<div class="row"><article class="msg msg--assistant" aria-label="Respuesta en curso"><header class="msg__head"><span class="msg__who">${esc(voice.assistant)}</span><span class="chip" data-tone="accent">${esc(voice.live)}</span>${slot('xs').replace('class="', 'class="msg__mascot ')}</header><p class="msg__text">Mientras terminan, resumo lo que ya encontré<span class="caret" aria-hidden="true"></span></p></article></div>`;
    } else if (mood === 'waiting') {
      tail = `<div class="row"><section class="card" aria-label="Permiso pendiente"><p class="card__title">${esc(voice.waiting)}</p><p>El subagente quiere ejecutar un comando:</p><code class="card__code">cargo test -p core --lib</code><div class="card__actions"><button class="btn btn--primary" type="button">Permitir</button><button class="btn" type="button">Denegar</button></div></section></div>`;
    } else if (mood === 'error') {
      tail = `<div class="row"><div class="err" role="group" aria-label="Error"><span aria-hidden="true">!</span><p>Se perdió el enlace con el servicio. Reintentando…</p></div></div>`;
    } else {
      const done = mood === 'ok';
      tail = `<div class="row"><article class="msg msg--assistant"><header class="msg__head"><span class="msg__who">${esc(voice.assistant)}</span>${slot('xs').replace('class="', 'class="msg__mascot ')}</header><p class="msg__text">${done ? 'Listo: los tres frentes terminaron sin errores. Te dejo el resumen en la misión.' : 'Cuando quieras, lanzo los subagentes.'}</p></article></div>${done ? '<p class="note"><span>Sesión terminada</span></p>' : ''}`;
    }
    document.getElementById('chat-tail').innerHTML = `
      <div class="row"><div class="tool" data-status="${ts}" data-kind="Spawn"><button class="tool__line" type="button" aria-expanded="${mood === 'running'}">
        <span class="tool__kind" aria-hidden="true">⑂</span><span class="tool__name">Agent</span><span class="tool__label">Revisar sesiones, uso y misiones${n > 0 ? ` · ${n} ${n === 1 ? 'subagente' : 'subagentes'}` : ''}</span>
        <span class="tool__state" data-status="${ts}">${spinner}<span class="tool__state-text">${TOOL_STATUS_TEXT[ts]}</span></span></button>${live}</div></div>${tail}`;
  }

  function renderSide() {
    const rows = subRows();
    document.getElementById('agents').innerHTML = rows.length
      ? rows.map((r) => `<li class="agent">${statusMark(r.status)}<span class="agent__name">${esc(r.name)}</span><span class="agent-badge" aria-hidden="true">C</span><span class="agent__act">${esc(r.act)}</span></li>`).join('')
      : '<li class="agents__empty">Sin subagentes. Súbelos desde la barra de control.</li>';
    document.getElementById('side-count').textContent = rows.length ? `×${rows.length}` : '';
  }

  function renderStatusBar() {
    const offline = state.mood === 'error';
    const link = document.getElementById('sbar-link');
    link.dataset.state = offline ? 'offline' : 'online';
    link.querySelector('.sbar__text').textContent = offline ? 'Sin enlace' : 'Conectado · 14 ms';
  }

  function renderAll() {
    renderTree(); renderTabs(); renderChatTail(); renderSide(); renderStatusBar();
    mountMascots();
  }

  /** Marco fijo de la maqueta; los datos que cambian se pintan en las regiones con id. */
  function buildShell() {
    document.body.insertAdjacentHTML('afterbegin', `
<div class="shell">
  <nav class="tree pane" aria-label="Proyectos y sesiones">
    <div class="tree__brand"><span class="tree__brand-name">${esc(voice.brand)}</span></div>
    <ul class="tree__nav" aria-label="Vistas">
      <li><button class="navbtn hv" type="button" aria-current="page">Chat</button></li>
      <li><button class="navbtn hv" type="button">Misiones</button></li>
      <li><button class="navbtn hv" type="button">Uso</button></li>
      <li><button class="navbtn hv" type="button">Ajustes</button></li>
    </ul>
    <div class="tree__tools"><button class="btn tree__tool" type="button">Proyectos</button></div>
    <div class="tree__scroll" id="tree-scroll"></div>
    <div class="tree__foot">${slot('md')}<button class="btn tree__palette" type="button"><span>Comandos</span><span class="kbd">Ctrl K</span></button></div>
  </nav>
  <main class="main pane" aria-label="Sesión">
    <div class="tabs"><ul class="tabs__list" id="tabs-list" aria-label="Sesiones abiertas"></ul>
      <button class="btn btn--icon" type="button" aria-label="Nueva sesión">+</button></div>
    <header class="abar"><div class="abar__id"><h2 class="abar__title">Rediseño del panel</h2><span class="abar__cwd">~/vacio/agent-team-claude</span></div>
      <div class="abar__tools"><button class="btn btn--danger" type="button">Interrumpir</button></div></header>
    <div class="chat" id="chat" tabindex="0" aria-label="Conversación"><div id="chat-head" style="display:contents"></div><div id="chat-tail" style="display:contents"></div></div>
    <form class="composer" onsubmit="return false"><div class="composer__box"><span class="composer__prompt">${esc(voice.prompt)}</span>
      <textarea class="composer__input" rows="1" placeholder="Escribe un mensaje…" aria-label="Mensaje"></textarea>
      <button class="btn btn--primary" type="submit">Enviar</button></div></form>
  </main>
  <aside class="side pane" aria-label="Panel de agentes">
    <div class="pane__title"><span>Agentes</span><span class="num" id="side-count"></span><span class="pane__tail">${slot('sm')}</span></div>
    <div class="side__body">
      <ul class="agents" id="agents" aria-label="Subagentes"></ul>
      <div class="gauge" aria-label="Contexto"><div class="gauge__row"><span>Contexto</span><span class="num">38 %</span></div><div class="gauge__track"><div class="gauge__bar" style="--w:38%"></div></div></div>
    </div>
  </aside>
  <footer class="sbar" aria-label="Barra de estado">
    <span class="sbar__item sbar__link" id="sbar-link" data-state="online"><span class="sbar__dot" aria-hidden="true"></span><span class="sbar__text"></span></span>
    <span class="sbar__item sbar__cwd">~/vacio/agent-team-claude</span>
  </footer>
</div>
<aside id="proto-bar" aria-label="Controles del prototipo">
  <header><span>Prototipo · ${esc(root.dataset.skin || '?')}</span><button type="button" id="pb-toggle" aria-expanded="true">Ocultar</button></header>
  <div class="pb-row"><span class="pb-label" id="pb-mood-l">Estado de la mascota</span><div class="pb-moods" role="radiogroup" aria-labelledby="pb-mood-l">
    ${MOODS.map((m) => `<button type="button" role="radio" data-mood="${m}" aria-checked="false">${MOOD_LABEL[m]}</button>`).join('')}</div></div>
  <div class="pb-row"><span class="pb-label" id="pb-n-l">Subagentes</span><div class="pb-step" role="group" aria-labelledby="pb-n-l">
    <button type="button" id="pb-minus" aria-label="Menos subagentes">−</button><output id="pb-n" aria-live="polite">0</output><button type="button" id="pb-plus" aria-label="Más subagentes">+</button></div></div>
  <div class="pb-row"><label class="pb-check"><input type="checkbox" id="pb-rm"> Reducir movimiento</label></div>
</aside>`);
  }

  /** Refleja el estado en <html> (lo que animan las pieles por CSS), en la barra y en la URL. */
  function applyState() {
    root.dataset.mood = state.mood;
    root.dataset.subagents = String(state.subagents);
    root.classList.toggle('reduced-motion', state.reduced);
    root.dataset.motion = state.reduced ? 'none' : 'full';
    document.querySelectorAll('#proto-bar [role="radio"]').forEach((b) => {
      b.setAttribute('aria-checked', String(b.dataset.mood === state.mood));
      b.tabIndex = b.dataset.mood === state.mood ? 0 : -1;
    });
    document.getElementById('pb-n').textContent = String(state.subagents);
    document.getElementById('pb-rm').checked = state.reduced;
    document.querySelectorAll('.mascot-slot > svg').forEach((s) => s.setAttribute('aria-label', `Mascota: ${state.mood}`));
    const q = new URLSearchParams({ mood: state.mood, n: String(state.subagents), rm: state.reduced ? '1' : '0' });
    history.replaceState(null, '', `?${q}`);
  }

  function setState(patch) {
    Object.assign(state, patch);
    applyState();
    renderAll();
    applyState();
  }

  function bindControls() {
    const bar = document.getElementById('proto-bar');
    bar.addEventListener('click', (e) => {
      const r = e.target.closest('[role="radio"]');
      if (r) setState({ mood: r.dataset.mood });
    });
    bar.addEventListener('keydown', (e) => {
      const r = e.target.closest('[role="radio"]');
      if (!r || !['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
      e.preventDefault();
      const i = (MOODS.indexOf(r.dataset.mood) + (e.key === 'ArrowRight' ? 1 : MOODS.length - 1)) % MOODS.length;
      setState({ mood: MOODS[i] });
      bar.querySelector(`[data-mood="${MOODS[i]}"]`).focus();
    });
    document.getElementById('pb-minus').addEventListener('click', () => setState({ subagents: clamp(state.subagents - 1, 0, MAX_SUBAGENTS) }));
    document.getElementById('pb-plus').addEventListener('click', () => setState({ subagents: clamp(state.subagents + 1, 0, MAX_SUBAGENTS) }));
    document.getElementById('pb-rm').addEventListener('change', (e) => setState({ reduced: e.target.checked }));
    const toggle = document.getElementById('pb-toggle');
    toggle.addEventListener('click', () => {
      const collapsed = bar.dataset.collapsed !== 'true';
      bar.dataset.collapsed = String(collapsed);
      toggle.setAttribute('aria-expanded', String(!collapsed));
      toggle.textContent = collapsed ? 'Mostrar' : 'Ocultar';
    });
  }

  /** Inyecta el SVG de la mascota (caché) en las ranuras vacías, con el mismo marcado para que `data-part` sea alcanzable. */
  function mountMascots() {
    document.querySelectorAll('.mascot-slot').forEach((el) => {
      if (el.firstElementChild) return;
      if (!mascotSvg) { el.innerHTML = `<span class="mascot-slot__miss">${mascotSvg === null ? '…' : 'sin mascot.svg'}</span>`; return; }
      el.innerHTML = mascotSvg;
      const svg = el.querySelector('svg');
      if (svg) { svg.classList.add('mascot'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `Mascota: ${state.mood}`); }
    });
  }

  async function loadMascot() {
    try {
      const res = await fetch('mascot.svg');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      mascotSvg = await res.text();
      document.querySelectorAll('.mascot-slot').forEach((el) => { el.innerHTML = ''; });
    } catch (err) {
      mascotSvg = '';
      console.warn('[temas] no se pudo cargar mascot.svg (¿abierto con file://? usa python3 -m http.server)', err);
      document.querySelectorAll('.mascot-slot').forEach((el) => { el.innerHTML = '<span class="mascot-slot__miss">sin mascot.svg</span>'; });
      return;
    }
    mountMascots();
    applyState();
  }

  buildShell();
  renderChatHead();
  bindControls();
  applyState();
  renderAll();
  applyState();
  void loadMascot();
})();
