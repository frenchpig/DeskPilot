/* Subagentes: tira plegable con fichas + ticker, árbol desplegado y panel lateral con pistas y maestro-detalle. */
(() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const TICK_MS = 250;
  const ANNOUNCE_DELAY_MS = 1500;
  const MAX_FICHAS = 6;
  const KIND = { explorador: 'Explorador', analista: 'Analista', constructor: 'Constructor', revisor: 'Revisor', codex: 'Codex' };
  const STATUS = { working: 'trabajando', done: 'terminó', failed: 'falló' };
  const GLYPH = { working: '', done: '✓', failed: '✕' };

  let spec = null;
  let agents = [];
  let t = 0;
  let timer = null;
  let paused = false;
  let open = false;
  let selected = null;
  let sigChat = '';
  let sigSide = '';
  let sigDetail = '';
  let announceTimer = null;
  const dismissed = new Set();
  const lastStatus = new Map();

  const $ = (id) => document.getElementById(id);
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const fmtTok = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', ',')}k` : String(Math.round(n)));

  /** Estado derivado de un agente en el instante t (null si aún no empezó). */
  function view(a) {
    if (t < a.start) return null;
    const run = t - a.start;
    const end = a.fail ? Math.min(a.dur, a.failAt ?? a.dur) : a.dur;
    const finished = run >= end;
    const elapsed = Math.min(run, end);
    const tools = a.tools.filter(([at]) => at <= elapsed);
    const s = finished ? (a.fail ? 'failed' : 'done') : 'working';
    return { ...a, s, elapsed, tools, last: tools[tools.length - 1], tokens: elapsed * a.rate };
  }

  const live = () => agents.map(view).filter(Boolean);
  const visible = () => live().filter((v) => !dismissed.has(v.id));
  const rank = { failed: 0, working: 1, done: 2 };
  const sorted = (list) => [...list].sort((a, b) => rank[a.s] - rank[b.s] || a.start - b.start);

  function start(data) {
    spec = data;
    agents = data.agents.map((a) => ({ ...a }));
    t = 0; dismissed.clear(); lastStatus.clear(); selected = null; sigChat = sigSide = sigDetail = '';
    $('swarm').hidden = false;
    $('swarm').innerHTML = `
      <button type="button" class="swarm__bar" id="sw-bar" aria-expanded="false" aria-controls="sw-tree">
        <span class="fichas" id="sw-fichas" aria-hidden="true"></span>
        <span class="swarm__sum"><span class="swarm__count" id="sw-count"></span><span class="ticker" id="sw-ticker"></span></span>
        <span class="caret" aria-hidden="true"></span>
      </button>
      <div class="swarm__tree" id="sw-tree"></div>`;
    $('sw-bar').addEventListener('click', toggle);
    clearInterval(timer);
    timer = setInterval(tick, TICK_MS);
    tick();
  }

  function toggle() {
    open = !open;
    $('swarm').toggleAttribute('data-open', open);
    $('sw-bar').setAttribute('aria-expanded', String(open));
  }

  function tick() {
    if (!paused) t += TICK_MS / 1000;
    const all = live();
    const working = all.some((v) => v.s === 'working');
    $('busy').hidden = !working;
    trackChanges(all);
    renderChat();
    renderSide(all);
    renderDetail();
    if (!working && all.length === agents.length && agents.every((a) => t >= a.start + a.dur)) clearInterval(timer);
  }

  /** Agrega altas, bajas y fallos en un solo anuncio con retardo para no saturar al lector de pantalla. */
  function trackChanges(all) {
    let changed = false;
    for (const v of all) {
      const prev = lastStatus.get(v.id);
      if (prev !== v.s) {
        changed = true;
        if (v.s === 'failed') $('live-alert').textContent = `Falló el subagente ${v.title}: ${v.fail}`;
      }
      lastStatus.set(v.id, v.s);
    }
    if (!changed) return;
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      const c = counts(live());
      $('live').textContent = summary(c);
    }, ANNOUNCE_DELAY_MS);
  }

  const counts = (list) => ({ working: list.filter((v) => v.s === 'working').length, done: list.filter((v) => v.s === 'done').length, failed: list.filter((v) => v.s === 'failed').length });
  function summary(c) {
    const parts = [];
    if (c.working) parts.push(`${c.working} trabajando`);
    if (c.done) parts.push(`${c.done} ${c.done === 1 ? 'terminó' : 'terminaron'}`);
    if (c.failed) parts.push(`${c.failed} ${c.failed === 1 ? 'falló' : 'fallaron'}`);
    return parts.length ? `Subagentes: ${parts.join(' · ')}` : 'Sin subagentes';
  }

  function renderChat() {
    const list = sorted(visible());
    const c = counts(list);
    $('sw-fichas').innerHTML = list.slice(0, MAX_FICHAS).map((v) => `<span class="ficha" data-s="${v.s}">${esc(v.kind.slice(0, 2).toUpperCase())}</span>`).join('')
      + (list.length > MAX_FICHAS ? `<span class="ficha__more">+${list.length - MAX_FICHAS}</span>` : '');
    const parts = [];
    if (c.working) parts.push(`${c.working} trabajando`);
    if (c.done) parts.push(`${c.done} ${c.done === 1 ? 'terminó' : 'terminaron'}`);
    if (c.failed) parts.push(`<span class="bad">${c.failed} ${c.failed === 1 ? 'falló' : 'fallaron'}</span>`);
    $('sw-count').innerHTML = parts.join(' · ') || 'Sin subagentes';
    const latest = list.filter((v) => v.s === 'working' && v.last).sort((a, b) => (b.start + b.last[0]) - (a.start + a.last[0]))[0];
    $('sw-ticker').innerHTML = latest
      ? `<b>${esc(KIND[latest.kind])}</b> · ${esc(latest.last[1])} <code>${esc(latest.last[2])}</code> · ${fmt(latest.elapsed)}`
      : (c.working ? 'arrancando…' : 'Ronda terminada · pulsa para ver resultados');

    const sig = list.map((v) => `${v.id}:${v.s}`).join('|');
    if (sig !== sigChat) { sigChat = sig; $('sw-tree').innerHTML = treeHtml(list); }
    for (const v of list) {
      const n = $('sw-tree').querySelector(`[data-node="${v.id}"]`);
      if (!n) continue;
      n.querySelector('.node__time').textContent = fmt(v.elapsed);
      const tool = n.querySelector('.node__tool');
      if (tool && v.s === 'working') tool.innerHTML = v.last ? `<em>${esc(v.last[1])}</em> ${esc(v.last[2])}` : 'pensando…';
      const meta = n.querySelector('.node__meta');
      if (meta) meta.textContent = `${v.tools.length} tools · ${fmtTok(v.tokens)} tok`;
    }
    const orch = $('sw-tree').querySelector('[data-node="orch"] .node__time');
    if (orch) orch.textContent = fmt(t);
  }

  function nodeHtml(v) {
    const line2 = v.s === 'failed'
      ? `<span class="node__tool node__err">${esc(v.fail)}</span>`
      : `<span class="node__tool">${v.last ? `<em>${esc(v.last[1])}</em> ${esc(v.last[2])}` : 'pensando…'}</span><span class="node__meta"></span>`;
    const actions = v.s === 'failed'
      ? `<div class="node__act"><button type="button" class="btn" data-sw="retry" data-id="${v.id}">Reintentar</button><button type="button" class="btn btn--ghost" data-sw="see" data-id="${v.id}">Ver detalle</button></div>` : '';
    return `<div class="node" data-node="${v.id}">
      <span class="node__glyph" data-s="${v.s}" aria-hidden="true">${GLYPH[v.s]}</span>
      <span class="node__title"><b>${esc(v.title)}</b><span class="node__kind">${esc(KIND[v.kind])} · ${esc(v.model)}</span></span>
      <span class="node__time"></span>
      <span class="sr-only">${STATUS[v.s]}</span>
      <span class="node__line2">${line2}</span>${actions}</div>`;
  }

  function treeHtml(list) {
    const ids = new Set(list.map((v) => v.id));
    const kids = (parent) => list.filter((v) => (v.parent ?? null) === parent || (parent === null && v.parent && !ids.has(v.parent)));
    const branch = (parent) => {
      const items = kids(parent);
      if (!items.length) return '';
      return `<ul class="kids">${items.map((v) => `<li data-s="${v.s}"><button type="button" class="sr-only" data-sw="see" data-id="${v.id}">Ver ${esc(v.title)}</button>${nodeHtml(v)}${branch(v.id)}</li>`).join('')}</ul>`;
    };
    const doneN = list.filter((v) => v.s !== 'working').length;
    return `<div class="node node--orch" data-node="orch">
        <span class="node__glyph" data-s="orch" aria-hidden="true"></span>
        <span class="node__title"><b>${esc(spec.orchestrator.title)}</b><span class="node__kind">${esc(spec.orchestrator.model)} · orquestando</span></span>
        <span class="node__time"></span></div>
      ${branch(null)}
      <div class="swarm__foot"><span>Los fallidos se fijan arriba; los terminados quedan atenuados.</span>
        <button type="button" class="btn btn--ghost" data-sw="dismiss" ${doneN ? '' : 'disabled'}>Cerrar terminados${doneN ? ` (${doneN})` : ''}</button></div>`;
  }

  function renderSide(all) {
    const list = sorted(all);
    const c = counts(list);
    $('box-chips').innerHTML = [
      c.working ? `<span class="chip" data-tone="accent">● ${c.working}</span>` : '',
      c.done ? `<span class="chip" data-tone="ok">✓ ${c.done}</span>` : '',
      c.failed ? `<span class="chip" data-tone="danger">✕ ${c.failed}</span>` : ''
    ].join('');
    const span = Math.max(30, ...agents.map((a) => a.start + a.dur), t);
    const ordered = [];
    const add = (parent, depth) => list.filter((v) => (v.parent ?? null) === parent).forEach((v) => { ordered.push([v, depth]); add(v.id, depth + 1); });
    add(null, 0);
    const sig = ordered.map(([v]) => `${v.id}:${v.s}`).join('|');
    if (sig !== sigSide) {
      sigSide = sig;
      $('box-body').innerHTML = ordered.length ? `
        <ul class="rows">${ordered.map(([v, d]) => `<li><button type="button" class="row" data-s="${v.s}" data-depth="${d}" data-sw="see" data-id="${v.id}" aria-label="${esc(v.title)}, ${STATUS[v.s]}. Ver detalle">
          <span class="node__glyph" data-s="${v.s}" aria-hidden="true">${GLYPH[v.s]}</span>
          <span class="row__t">${esc(v.title)}<small>${esc(KIND[v.kind])}</small></span>
          <span class="row__time"></span>
          <span class="track" aria-hidden="true"><i></i></span></button></li>`).join('')}</ul>
        <div class="axis" aria-hidden="true"><span>0s</span><span id="ax-mid"></span><span id="ax-end"></span></div>
        <button type="button" class="box__more">Ver rondas anteriores (4)</button>
        <div class="detail" id="detail"></div>`
        : '<p class="empty">Sin subagentes en esta ronda.</p><div class="detail" id="detail"></div>';
      if (selected) renderDetail(true);
    }
    for (const [v] of ordered) {
      const row = $('box-body').querySelector(`.row[data-id="${v.id}"]`);
      row.querySelector('.row__time').textContent = fmt(v.elapsed);
      const bar = row.querySelector('.track i');
      bar.style.setProperty('--s', (v.start / span) * 100);
      bar.style.setProperty('--w', (v.elapsed / span) * 100);
    }
    if ($('ax-mid')) { $('ax-mid').textContent = `${Math.round(span / 2)}s`; $('ax-end').textContent = `${Math.round(span)}s`; }
  }

  function renderDetail(force = false) {
    const box = $('detail');
    if (!box) return;
    const v = selected && live().find((x) => x.id === selected);
    box.toggleAttribute('data-open', !!v);
    if (!v) { sigDetail = ''; return; }
    const sig = `${v.id}:${v.s}:${v.tools.length}`;
    if (sig !== sigDetail || force) {
      const back = box.contains(document.activeElement) && document.activeElement.matches('[data-sw="back"]');
      sigDetail = sig;
      box.innerHTML = `
        <div class="detail__head"><button type="button" class="btn btn--ghost" data-sw="back">← Ronda</button><span class="badge" data-s="${v.s}">${GLYPH[v.s] || '●'} ${STATUS[v.s]}</span></div>
        <div class="detail__body">
          <div><h3>${esc(v.title)}</h3><p class="node__kind">${esc(KIND[v.kind])} · ${esc(v.model)}${v.parent ? ` · hijo de ${esc(agents.find((a) => a.id === v.parent)?.title ?? '')}` : ''}</p></div>
          <div class="stats"><div class="stat"><b data-k="time"></b><span>tiempo</span></div><div class="stat"><b>${v.tools.length}</b><span>tools</span></div><div class="stat"><b data-k="tok"></b><span>tokens</span></div><div class="stat"><b>${v.s === 'failed' ? 1 : 0}</b><span>errores</span></div></div>
          <div><h4>Encargo</h4><p class="prompt">${esc(v.prompt)}</p></div>
          <div><h4>Actividad</h4><ol class="tl">${v.tools.map(([at, k, arg]) => `<li><time>${fmt(at)}</time><span><b>${esc(k)}</b> <code>${esc(arg)}</code></span></li>`).join('') || '<li><time>—</time><span>pensando…</span></li>'}</ol></div>
          ${v.s !== 'working' ? `<div><h4>Resultado</h4><p class="result" data-s="${v.s}">${esc(v.s === 'failed' ? v.fail : v.result)}</p></div>` : ''}
        </div>`;
      if (back || force) box.querySelector('[data-sw="back"]').focus();
    }
    box.querySelector('[data-k="time"]').textContent = fmt(v.elapsed);
    box.querySelector('[data-k="tok"]').textContent = fmtTok(v.tokens);
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-sw]');
    if (!el) return;
    const act = el.dataset.sw;
    if (act === 'see') { selected = el.dataset.id; sigDetail = ''; renderDetail(true); }
    else if (act === 'back') {
      const id = selected; selected = null; renderDetail();
      $('box-body').querySelector(`.row[data-id="${id}"]`)?.focus();
    } else if (act === 'dismiss') {
      live().filter((v) => v.s !== 'working').forEach((v) => dismissed.add(v.id));
      sigChat = '';
      renderChat();
      $('sw-bar').focus();
      if (!visible().length) $('swarm').hidden = true;
    } else if (act === 'retry') {
      const a = agents.find((x) => x.id === el.dataset.id);
      Object.assign(a, { start: t, fail: null, result: 'Reintento correcto: 1–9 no colisiona; la hoja captura las teclas solo con el foco dentro.' });
      lastStatus.delete(a.id);
      clearInterval(timer);
      timer = setInterval(tick, TICK_MS);
    }
  });

  window.Swarm = { start, setPaused: (p) => { paused = p; } };
})();
