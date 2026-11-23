/**
 * contrato.js · Contrato funcional de DeskPilot (revamp UI, fase 1).
 *
 * Agnóstico de estilo: engancha SOLO por atributos data-* (data-view, data-dialog, data-act,
 * data-state, data-region, data-role, data-fn…), nunca por clases. Una piel reutiliza este archivo
 * tal cual y aporta marcado + CSS. Ver CONTRATO.md para la lista completa de ganchos.
 *
 * Datos simulados, sin backend. Expone `window.Contrato` para pruebas y pieles.
 */
(() => {
'use strict';

const app = document.getElementById('app');
const $ = (s, r = app) => r.querySelector(s);
const $$ = (s, r = app) => [...r.querySelectorAll(s)];
/**
 * Ganchos para pieles: emite `contrato:<tipo>` (CustomEvent con `detail`) en #app, con bubbles.
 * Tipos: ready, view {view, sub}, state {st, conn}, conn {conn}, dialog {name, open, dlg}, menu {name, open},
 * toast {msg, el}, render {part}, act {act, arg, el}. Solo notifican; nunca alteran el contrato.
 */
const emit = (type, detail) => app.dispatchEvent(new CustomEvent(`contrato:${type}`, { detail, bubbles: true }));
const on = (type, fn) => { app.addEventListener(`contrato:${type}`, (e) => fn(e.detail, e)); };
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Crea un elemento. `attrs.text` fija textContent; null/false se omiten; true produce atributo vacío.
 * @param {string} tag @param {Object} [attrs] @param {...(Node|string|Array)} kids @returns {HTMLElement}
 */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'text') el.textContent = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(k));
  return el;
}
const btn = (label, act, arg, o) => h('button', { type: 'button', 'data-act': act, 'data-arg': arg, ...o }, label);
const chip = (text, tone, o) => h('span', { 'data-role': 'chip', 'data-tone': tone, text, ...o });
const kbd = (t) => h('kbd', { text: t });
const card = (title, ...kids) => h('section', { 'data-role': 'card' }, title && h('h5', { text: title }), ...kids);
const field = (label, control, hint, o) => h('label', { 'data-role': 'field', ...o }, h('span', { 'data-role': 'label', text: label }), control, hint && h('small', { text: hint }));
const select = (opts, cur, attrs) => h('select', attrs, opts.map((o) => h('option', { value: o, selected: o === cur }, o)));
const input = (attrs) => h('input', { type: 'text', ...attrs });
const rowOf = (...kids) => h('div', { 'data-role': 'row' }, ...kids);
const stIcon = (s) => h('i', { 'data-role': 'st', 'data-status': s, 'aria-hidden': 'true' });
const clear = (el) => { el.replaceChildren(); return el; };
/** Segmento exclusivo: botones con aria-pressed; el click los sincroniza (ver dispatcher). */
const seg = (act, opts, cur, o) => h('div', { 'data-role': 'seg', role: 'group', ...o }, opts.map(([v, l, fn]) => btn(l, act, v, { 'aria-pressed': String(v === cur), 'data-fn': fn })));
/** Pestañas: contenedor `data-tabgroup` con `[data-tab]` y `[data-panel]`; act = tab.set. */
const tabs = (items, cur, o, act = 'tab.set') => h('div', { 'data-role': 'tabs', role: 'tablist', ...o }, items.map(([v, l, fn]) => btn(l, act, v, { role: 'tab', 'data-tab': v, 'aria-selected': String(v === cur), 'data-fn': fn })));

/* ───────────────────────── Datos simulados ───────────────────────── */
const PROJECTS = [
  { id: 'p1', name: 'agent-team-claude', path: '~/vacio/agent-team-claude' },
  { id: 'p2', name: 'aima-facturas', path: '~/trabajo/aima-facturas' },
  { id: 'p3', name: 'chizpa', path: '~/trabajo/chizpa' },
  { id: 'p4', name: 'wiwo.center', path: '~/trabajo/wiwo.center' },
  { id: 'p5', name: 'procasarebuild', path: '~/trabajo/procasarebuild' },
];
const SESSIONS = [
  { id: 's1', title: 'Revamp UI clásica', project: 'agent-team-claude', agent: 'claude', status: 'busy', st: 'trabajando', meta: 'Trabajando · 4 subagentes · 3 min', open: true, model: 'Opus 5.5', branch: 'master' },
  { id: 's2', title: 'usando rea necesito…', project: 'chizpa', agent: 'claude', status: 'wait', st: 'permiso', meta: 'Bash: npm run build', open: true, model: 'Sonnet 5.5', branch: 'main' },
  { id: 's3', title: 'oye, usando equipo…', project: 'wiwo.center', agent: 'codex', status: 'wait', st: 'pregunta', meta: '3 opciones', open: true, model: 'GPT-5.5 Codex', branch: 'dev' },
  { id: 's4', title: 'CONTINUA', project: 'agent-team-claude', agent: 'claude', status: 'idle', st: 'terminada', meta: 'Listo · hace 2 h', open: true, model: 'Opus 5.5', branch: 'master' },
  { id: 's5', title: 'Podrías completar…', project: 'aima-facturas', agent: 'cursor', status: 'busy', st: 'trabajando', meta: 'Edit facturas.ts', open: true, model: 'Composer 2', branch: 'main' },
  { id: 's6', title: 'Migrar rutas de pago', project: 'chizpa', agent: 'claude', status: 'idle', st: 'terminada', meta: 'Cerrada · ayer', open: false, model: 'Opus 5.5', branch: 'main' },
  { id: 's7', title: 'Auditoría de permisos', project: 'wiwo.center', agent: 'codex', status: 'idle', st: 'terminada', meta: 'Cerrada · hace 3 d', open: false, model: 'GPT-5.5 Codex', branch: 'dev' },
  { id: 's8', title: 'Prototipo del Mundo', project: 'agent-team-claude', agent: 'cursor', status: 'idle', st: 'terminada', meta: 'Cerrada · hace 1 sem', open: false, model: 'Composer 2', branch: 'feat/mundo' },
];
const MODELS = { claude: ['Opus 5.5', 'Sonnet 5.5', 'Haiku 4.5'], codex: ['GPT-5.5 Codex', 'GPT-5.5 mini'], cursor: ['Composer 2', 'Auto'] };
const MODES = ['Auto', 'Plan', 'Aceptar ediciones', 'Manual'];
const SUBS = [
  { id: 'a1', name: 'visual-ux', task: 'Leyendo Tree.svelte', status: 'busy', t: '1:40' },
  { id: 'a2', name: 'funcional', task: 'Inventario de acciones', status: 'busy', t: '1:38' },
  { id: 'a3', name: 'estructural', task: 'Listo · 6 hallazgos', status: 'idle', t: '2:55' },
  { id: 'a4', name: 'accesibilidad', task: 'Revisando landmarks', status: 'busy', t: '1:12' },
];
const WORKTREES = [
  { name: 'master', note: '?4 · actual', cur: true }, { name: 'feat/misiones-notas', note: '~19 ?1 · ↓257' },
  { name: 'feat/mundo-crt', note: '~7 ?13 · ↓50' }, { name: 'feat/temas-alma', note: '~2 · ↓12' }, { name: 'fix/olvidar-sesion', note: 'limpio · ↓0' },
];
const MISSIONS = [
  { id: 'm1', title: 'Paridad visual Talk y Ops', state: 'running', label: 'Ejecutando', team: 'Equipo mejoras', progress: '2/5', when: 'hace 12 min' },
  { id: 'm2', title: 'Auditoría de pagos', state: 'approval', label: 'Esperando aprobación del plan', team: 'Equipo auditoría', progress: '0/4', when: 'hace 3 min' },
  { id: 'm3', title: 'Migrar backend a Rust', state: 'stuck', label: 'Atascada', team: 'Equipo mejoras', progress: '3/6', when: 'hace 1 h' },
  { id: 'm4', title: 'Informe mensual de uso', state: 'done', label: 'Lista para aceptar', team: 'Equipo informes', progress: '4/4', when: 'ayer' },
];
const TASKS = [
  { id: 't1', title: 'Inventario de huecos', agent: 'Claude', status: 'done', deps: [], arts: ['inventario.md'] },
  { id: 't2', title: 'Piel CRT', agent: 'Codex', status: 'running', deps: ['t1'], arts: [] },
  { id: 't3', title: 'Piel TUI', agent: 'Codex', status: 'failed', deps: ['t1'], arts: ['log-error.txt'] },
  { id: 't4', title: 'Revisión visual', agent: 'Cursor', status: 'pending', deps: ['t2', 't3'], arts: [] },
  { id: 't5', title: 'Informe final', agent: 'Claude', status: 'pending', deps: ['t4'], arts: [] },
];
const TEAMS = [
  { id: 'e1', name: 'Equipo mejoras', members: [{ n: 'coordinador', b: 'Claude', p: '~/vacio/agent-team-claude', m: 'Opus 5.5' }, { n: 'visual', b: 'Codex', p: '~/vacio/agent-team-claude', m: 'GPT-5.5 Codex' }] },
  { id: 'e2', name: 'Equipo auditoría', members: [{ n: 'seguridad', b: 'Claude', p: '~/trabajo/chizpa', m: 'Sonnet 5.5' }] },
];
const SKINS = [
  ['Consola', ['unix', 'crt', 'tui', 'neo', 'turbo', 'guru', 'verbos', 'manivela']],
  ['Escritorio', ['aero', 'bitacora', 'consejo', 'expediente', 'golpe', 'goo', 'llama', 'pestana']],
];

/* ───────────────────────── Estado ───────────────────────── */
const BUSY = ['trabajando', 'permiso', 'plan', 'pregunta'];
const S = {
  st: 'trabajando', view: 'chat', sel: 's1', conn: 'ok', layout: 'marcos', mode: 'Auto', collab: 'Normal',
  select: false, selected: new Set(), search: '', queue: [], qPaused: false, qEdit: null, attach: [], history: [], hIdx: -1, drafts: {},
  q: { step: 0, answers: [{}, {}, {}], min: false }, ship: { open: false, status: 'idle', runs: 0 },
  subs: SUBS.map((x) => ({ ...x })), subsFold: false, tHist: [], tIdx: -1, projects: PROJECTS.map((x) => ({ ...x })),
  fold: {}, treeFilter: '', mission: 'm1', task: 't2', team: 'e1', skin: 'unix', saved: { motion: 'full', size: 'md' },
};
const sessionOf = (id) => SESSIONS.find((s) => s.id === id);
const cur = () => sessionOf(S.sel);

const acts = {};          // data-act → (arg, el) => void
const dialogs = {};       // nombre → { title, wide, build(body, dlg), open(dlg, ctx) }
const views = {};         // nombre → (section) => void
const commands = [];      // paleta + atajos (fuente única)

/* ───────────────────────── Atributos de estado ───────────────────────── */
/** Escribe data-<k> en #app y sincroniza la barra de control del prototipo. */
function setA(k, v) {
  app.dataset[k] = v;
  for (const b of $$(`[data-ctl="${k}"] button`, document)) b.setAttribute('aria-pressed', String(b.dataset.v === v));
}

/** Muestra solo los elementos `[data-state]` que listan el estado actual y ajusta el composer. */
function applyState() {
  setA('st', S.st);
  for (const el of $$('[data-state]')) el.hidden = !el.dataset.state.split(' ').includes(S.st);
  const busy = BUSY.includes(S.st), down = S.conn === 'down';
  for (const el of $$('[data-role="input"], [data-act="composer.send"], [data-act="composer.queue"]')) el.disabled = down;
  $('[data-role="input"]').placeholder = down ? 'Sin conexión: no se puede enviar' : busy ? 'El agente trabaja: Enter encola tu mensaje' : 'Escribe una orden · / comandos · @ archivos';
  renderHeader(); renderTree(); renderTabs(); renderQueue();
  const feed = $('[data-role="feed"]');
  feed.dataset.empty = String(S.st === 'vacio');
  feed.scrollTop = feed.scrollHeight;
}
/** Cambia el estado de la sesión activa (barra de control, interrupciones, resoluciones). */
function setSt(st) {
  const wasDown = S.st === 'desconectado';
  S.st = st;
  if (st === 'desconectado') setConn('down'); else if (wasDown) setConn('ok');
  if (st === 'pregunta') { S.q = { step: 0, answers: [{}, {}, {}], min: false }; renderQuestions(); }
  applyState();
}
function setConn(v) {
  S.conn = v; setA('conn', v);
  const b = $('[data-region="conn"]'); b.hidden = v === 'ok';
  for (const el of $$('[data-conn-only]', b)) el.hidden = el.dataset.connOnly !== v;
  for (const el of $$('[data-role="input"], [data-act="composer.send"], [data-act="composer.queue"]')) el.disabled = v === 'down';
}

/* ───────────────────────── Avisos (AV) ───────────────────────── */
/** Muestra un aviso. o.undo: función de Deshacer (AV-04); o.relay: aviso del relevo de sesión con «Cancelar relevo» (data-relay="armed"); siempre descartable (AV-05). */
function toast(msg, o = {}) {
  const host = $('[data-region="notices"]');
  const t = h('div', { 'data-role': 'toast', role: 'status', 'data-tone': o.tone, 'data-relay': o.relay ? 'armed' : null },
    h('span', { text: msg }),
    o.undo && btn('Deshacer', 'notice.undo', null, { 'data-fn': 'AV-04' }),
    o.relay && btn('Cancelar relevo', 'relay.cancel', null, { 'data-fn': 'RL-02' }),
    btn('✕', 'notice.dismiss', null, { 'data-fn': 'AV-05', 'aria-label': 'Descartar aviso' }));
  t._undo = o.undo; host.append(t);
  while (host.children.length > 4) host.firstChild.remove();
  if (!o.undo && !o.relay) setTimeout(() => t.remove(), 5000);
  emit('toast', { msg, el: t, tone: o.tone });
}
acts['relay.cancel'] = (_, el) => { el.closest('[data-role="toast"]').remove(); toast('Relevo cancelado: la sesión sigue aquí'); };
acts['notice.undo'] = (_, el) => { const t = el.closest('[data-role="toast"]'); t._undo?.(); t.remove(); };
acts['notice.dismiss'] = (_, el) => el.closest('[data-role="toast"]').remove();

/* ───────────────────────── Diálogos (DI) ───────────────────────── */
/** Crea los <dialog> nativos (focus trap, Esc) una sola vez a partir de `dialogs`. */
function buildDialogs() {
  for (const [name, d] of Object.entries(dialogs)) {
    const id = `dlg-${name}-t`;
    const dlg = h('dialog', { 'data-dialog': name, 'aria-labelledby': d.bare ? null : id, 'aria-label': d.bare ? d.title : null, 'data-wide': d.wide ? '' : null });
    if (!d.bare) dlg.append(h('header', { 'data-role': 'dialog-head' }, h('h2', { id, 'data-bind': 'dlg-title', text: d.title }), btn('✕', 'dialog.close', null, { 'data-fn': 'DI-01', 'aria-label': 'Cerrar' })));
    const body = h('div', { 'data-role': 'dialog-body' });
    dlg.append(body); d.build(body, dlg); app.append(dlg);
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', () => { dlg._opener?.isConnected && dlg._opener.focus?.(); emit('dialog', { name, open: false, dlg }); });
  }
}
/** Abre un diálogo por nombre con contexto opcional; devuelve el <dialog>. */
function openDialog(name, ctx = {}) {
  const dlg = $(`dialog[data-dialog="${name}"]`);
  if (!dlg) { console.error('diálogo inexistente', name); return null; }
  dlg._opener = document.activeElement; dlg.ctx = ctx;
  dialogs[name].open?.(dlg, ctx);
  if (!dlg.open) dlg.showModal();
  emit('dialog', { name, open: true, dlg });
  (dlg.querySelector('[autofocus]') || dlg.querySelector('input:not([type=checkbox]),textarea,select'))?.focus();
  return dlg;
}
const closeDialog = (name) => $(`dialog[data-dialog="${name}"]`)?.close();
const closeAllDialogs = () => $$('dialog[open]').forEach((d) => d.close());
const openDlgEl = () => $('dialog[open]');
const setTitle = (dlg, t) => { dlg.querySelector('[data-bind="dlg-title"]').textContent = t; };
acts['dialog.open'] = (arg) => openDialog(arg);
acts['dialog.close'] = (_, el) => el.closest('dialog').close();

/** Confirmación genérica: {title, body, ok, danger, then}. */
function confirmDlg(o) {
  const dlg = openDialog('confirm', o);
  setTitle(dlg, o.title);
}
dialogs.confirm = {
  title: 'Confirmar',
  build: (b) => b.append(h('p', { 'data-bind': 'confirm-body' }), h('footer', { 'data-role': 'actions' }, btn('Cancelar', 'dialog.close', null, { 'data-fn': 'AJ-08 AR-04' }), btn('Confirmar', 'confirm.ok', null, { 'data-variant': 'primary', 'data-fn': 'AJ-08 AR-03', autofocus: true }))),
  open: (d, o) => { $('[data-bind="confirm-body"]', d).textContent = o.body || ''; const ok = $('[data-act="confirm.ok"]', d); ok.textContent = o.ok || 'Confirmar'; ok.dataset.variant = o.danger ? 'danger' : 'primary'; },
};
acts['confirm.ok'] = (_, el) => { const d = el.closest('dialog'); const then = d.ctx.then; d.close(); then?.(); };

/* ───────────────────────── Router de vistas (SH-03) ───────────────────────── */
const RAIL_OF = { apariencia: 'ajustes', permisos: 'ajustes', instalacion: 'ajustes' };
/** Activa una vista (`data-view`) y marca el rail. Sale del Modo Mundo salvo que la vista sea `mundo`. */
function go(view, sub) {
  if (view === 'mundo') setA('mode', 'mundo'); else if (app.dataset.mode === 'mundo') setA('mode', 'ligero');
  S.view = view; setA('view', view);
  for (const v of $$('[data-view]')) v.hidden = v.dataset.view !== view;
  for (const b of $$('[data-region="rail"] [data-act="view.go"]')) b.setAttribute('aria-current', String(b.dataset.arg === (RAIL_OF[view] || view)));
  if (sub) subview(view, sub);
  app.dataset.drawer = '';
}
/** Subvista dentro de una vista: secciones `[data-sub]` hijas del `data-view`. */
function subview(view, sub) {
  const v = $(`[data-view="${view}"]`);
  for (const s of $$('[data-sub]', v)) if (s.closest('[data-view]') === v) s.hidden = s.dataset.sub !== sub;
  v.dataset.subActive = sub;
}
acts['view.go'] = (arg) => go(arg);
acts['sub.go'] = (arg) => { const [v, s] = arg.split(':'); go(v); subview(v, s); };

/** Pestañas genéricas: act `tab.set` dentro de `[data-tabgroup]`; emite `tabchange`. */
acts['tab.set'] = (arg, el) => {
  const g = el.closest('[data-tabgroup]'); if (!g) return;
  const own = (x) => x.closest('[data-tabgroup]') === g;
  for (const t of $$('[data-tab]', g).filter(own)) t.setAttribute('aria-selected', String(t.dataset.tab === arg));
  for (const p of $$('[data-panel]', g).filter(own)) p.hidden = p.dataset.panel !== arg;
  g.dispatchEvent(new CustomEvent('tabchange', { detail: arg, bubbles: true }));
};
function tabTo(groupSel, name) { const g = $(groupSel); const t = $(`[data-tab="${name}"]`, g); t?.click(); }

/* ───────────────────────── Menús y dispatcher ───────────────────────── */
function closeMenus() { for (const m of $$('[data-menu]')) { m.hidden = true; } for (const b of $$('[data-act="menu.toggle"]')) b.setAttribute('aria-expanded', 'false'); }
acts['menu.toggle'] = (arg, el) => {
  const m = $(`[data-menu="${arg}"]`); const open = m.hidden; closeMenus(); m.hidden = !open; el.setAttribute('aria-expanded', String(open));
  if (open) $('button,[role=menuitem]', m)?.focus();
  emit('menu', { name: arg, open, el: m });
};
acts['box.toggle'] = (_, el) => { const box = el.closest('[data-box]'); const open = el.getAttribute('aria-expanded') !== 'true'; el.setAttribute('aria-expanded', String(open)); $('[data-role="box-body"]', box).hidden = !open; };
acts['noop'] = () => {};

/** Ejecuta la acción de un elemento; antepone confirmación si tiene `data-confirm`. */
function run(el, confirmed) {
  const name = el.dataset.act, fn = acts[name];
  if (!fn) { console.error('acción sin handler:', name); return; }
  if (el.dataset.confirm && !confirmed) { confirmDlg({ title: el.dataset.confirm, body: el.dataset.body, ok: el.dataset.ok, danger: el.dataset.variant === 'danger', then: () => run(el, true) }); return; }
  fn(el.dataset.arg, el);
  emit('act', { act: name, arg: el.dataset.arg, el });
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') { if (!e.target.closest('[data-menu],[data-act="menu.toggle"]')) closeMenus(); return; }
  const sg = el.closest('[data-role="seg"]');
  if (sg) for (const b of $$('button', sg)) b.setAttribute('aria-pressed', String(b === el));
  const inMenu = el.closest('[data-menu]');
  if (el.dataset.act !== 'menu.toggle') closeMenus();
  run(el);
  if (inMenu) inMenu.hidden = true;
});
for (const ev of ['input', 'change']) document.addEventListener(ev, (e) => {
  const el = e.target.closest(`[data-on${ev}]`); if (!el) return;
  const fn = acts[el.dataset['on' + ev]]; if (!fn) { console.error('handler faltante', el.dataset['on' + ev]); return; }
  fn(el.type === 'checkbox' ? el.checked : el.value, el);
});

/* ───────────────────────── Utilidades de shell ───────────────────────── */
const bind = (name, text) => $$(`[data-bind="${name}"]`).forEach((e) => { e.textContent = text; });
let uidN = 0; const uid = () => `u${++uidN}`;
const copyText = (t) => navigator.clipboard?.writeText(t).catch(() => {});
const STATE_LABEL = { trabajando: 'Trabajando 3:12', permiso: 'Espera permiso', plan: 'Espera aprobar plan', pregunta: 'Espera tu respuesta', vacio: 'Lista', error: 'Error', desconectado: 'Sin conexión', terminada: 'Terminada' };
const input$ = () => $('[data-role="input"]');

/* ───────────────────────── Árbol de sesiones (SE) ───────────────────────── */
/** Fila de sesión: seleccionar (SE-06), renombrar (SE-07) y cerrar (SE-08). */
function sessionRow(s) {
  const sub = s.id === 's1' ? 4 : s.id === 's5' ? 1 : 0;
  return h('div', { 'data-role': 'row', 'data-status': s.status, 'data-active': String(s.id === S.sel) },
    h('button', { type: 'button', 'data-role': 'row-main', 'data-act': 'session.select', 'data-arg': s.id, 'data-fn': 'SE-06', 'aria-current': s.id === S.sel ? 'true' : null },
      stIcon(s.status), h('span', { 'data-role': 't', text: s.title }), s.status === 'wait' ? chip(s.st === 'permiso' ? 'permiso' : 'pregunta', 'solid') : sub ? chip('×' + sub) : null, h('span', { 'data-role': 'm', text: s.status === 'wait' ? `${s.project} · ${s.meta}` : s.meta })),
    h('span', { 'data-role': 'row-actions' },
      btn('✎', 'session.rename', s.id, { 'data-fn': 'SE-07', 'aria-label': `Renombrar ${s.title}` }),
      btn('✕', 'session.close', s.id, { 'data-fn': 'SE-08', 'aria-label': `Cerrar ${s.title}` })));
}
/** Reconstruye el árbol: Te esperan, Proyectos (plegables), Misiones y Archivadas. */
function renderTree() {
  const body = clear($('[data-slot="tree-body"]'));
  const f = norm(S.treeFilter), ok = (s) => !f || norm(s.title + s.project).includes(f);
  const open = SESSIONS.filter((s) => s.open && ok(s)), wait = open.filter((s) => s.status === 'wait');
  if (wait.length) body.append(h('div', { 'data-role': 'sec' }, 'Te esperan', chip(String(wait.length))), ...wait.map(sessionRow));
  body.append(h('div', { 'data-role': 'sec' }, 'Proyectos', chip(`${S.projects.length} proyectos · ${open.length} sesiones`)));
  for (const p of S.projects) {
    const ss = open.filter((s) => s.project === p.name && s.status !== 'wait');
    const folded = S.fold[p.id] ?? ss.length === 0;
    body.append(h('div', { 'data-role': 'proj' },
      btn(`${folded ? '▸' : '▾'} ${p.name}`, 'project.fold', p.id, { 'aria-expanded': String(!folded), 'data-fn': 'SE-11' }),
      h('span', { 'data-role': 'n', text: ss.length ? String(ss.length) : 'sin sesiones' }),
      btn('+', 'session.new-in', p.name, { 'data-fn': 'SE-12', 'aria-label': `Nueva sesión en ${p.name}` })));
    if (!folded) body.append(...ss.map(sessionRow));
  }
  body.append(h('div', { 'data-role': 'sec' }, 'Misiones', chip(String(MISSIONS.length))));
  for (const m of MISSIONS.slice(0, 2)) body.append(h('div', { 'data-role': 'row', 'data-status': m.state === 'running' ? 'busy' : 'wait' },
    h('button', { type: 'button', 'data-role': 'row-main', 'data-act': 'mission.open', 'data-arg': m.id, 'data-fn': 'SE-13' }, stIcon(m.state === 'running' ? 'busy' : 'wait'), h('span', { 'data-role': 't', text: m.title }), chip(m.progress), h('span', { 'data-role': 'm', text: m.label }))));
  const closed = SESSIONS.filter((s) => !s.open);
  body.append(h('div', { 'data-role': 'sec' }, btn('Archivadas', 'view.go', 'conv'), chip(String(closed.length + 9))));
}
acts['tree.filter'] = (v) => { S.treeFilter = v; renderTree(); const i = $('[data-oninput="tree.filter"]'); i.focus(); i.setSelectionRange(v.length, v.length); };
acts['project.fold'] = (id) => { const p = S.projects.find((x) => x.id === id); const was = S.fold[id] ?? !SESSIONS.some((s) => s.open && s.project === p.name && s.status !== 'wait'); S.fold[id] = !was; renderTree(); };
acts['project.pick'] = () => openDialog('projects');
acts['tree.toggle'] = () => {
  if (app.dataset.narrow === 'on') { app.dataset.drawer = app.dataset.drawer === 'tree' ? '' : 'tree'; return; }
  setA('tree', app.dataset.tree === 'on' ? 'off' : 'on');
  for (const b of $$('[data-act="tree.toggle"]')) b.setAttribute('aria-expanded', String(app.dataset.tree === 'on'));
};
acts['panel.toggle'] = () => {
  if (app.dataset.narrow === 'on') { app.dataset.drawer = app.dataset.drawer === 'side' ? '' : 'side'; return; }
  setA('side', app.dataset.side === 'on' ? 'off' : 'on');
  for (const b of $$('[data-act="panel.toggle"]')) b.setAttribute('aria-expanded', String(app.dataset.side === 'on'));
};

/** Pestañas recientes (SE-01..05): seleccionar, renombrar con doble clic, cerrar, nueva, panel. */
function renderTabs() {
  const bar = clear($('[data-role="recent"]'));
  for (const s of SESSIONS.filter((x) => x.open).slice(0, 6)) bar.append(h('span', { 'data-role': 'tab', 'data-active': String(s.id === S.sel) },
    h('button', { type: 'button', 'data-role': 'tab-main', 'data-act': 'session.select', 'data-arg': s.id, 'data-fn': 'SE-01 SE-02', 'aria-current': s.id === S.sel ? 'true' : null, title: 'Doble clic: renombrar' }, stIcon(s.status), h('span', { text: s.title })),
    btn('✕', 'session.close', s.id, { 'data-fn': 'SE-03', 'aria-label': `Cerrar ${s.title}` })));
  bar.append(btn('+', 'launcher.open', null, { 'data-fn': 'SE-04', 'aria-label': 'Nueva sesión' }), h('span', { 'data-spacer': '' }),
    btn('⇥ Panel', 'panel.toggle', null, { 'data-fn': 'SE-05', 'aria-expanded': String(app.dataset.side === 'on') }));
}
document.addEventListener('dblclick', (e) => { const b = e.target.closest('[data-role="tab-main"]'); if (b) openDialog('rename', { kind: 'session', id: b.dataset.arg }); });

/** Cabecera de sesión (CH-01..06): título, estado, contexto, modelo, modo y colaboración. */
function renderHeader() {
  const s = cur(), P = S.projects.find((p) => p.name === s.project);
  bind('title', s.title); bind('subtitle', `${s.project} · ${s.branch} · ${P?.path ?? ''}`);
  bind('statechip', STATE_LABEL[S.st]); bind('model', s.model); bind('mode', S.mode); bind('collab', S.collab); bind('agent', s.agent);
  const chipEl = $('[data-bind="statechip"]'); chipEl.dataset.tone = ['permiso', 'plan', 'pregunta', 'error', 'desconectado'].includes(S.st) ? 'solid' : '';
  for (const el of $$('[data-agent-only]')) el.hidden = el.dataset.agentOnly !== s.agent;
  const mm = clear($('[data-menu="model"]')), mo = clear($('[data-menu="mode"]'));
  for (const m of MODELS[s.agent]) mm.append(btn(m, 'chat.set-model', m, { role: 'menuitemradio', 'aria-checked': String(m === s.model) }));
  for (const m of MODES) mo.append(btn(m, 'chat.set-mode', m, { role: 'menuitemradio', 'aria-checked': String(m === S.mode) }));
  const tt = $('[data-act="term.toggle"]'); if (tt) tt.setAttribute('aria-expanded', String(app.dataset.term === 'open'));
}
acts['chat.set-model'] = (m) => { cur().model = m; renderHeader(); toast(`Modelo: ${m}`); };
acts['chat.set-mode'] = (m) => { S.mode = m; renderHeader(); toast(`Modo de permisos: ${m}`); };
acts['chat.cycle-model'] = () => { const l = MODELS[cur().agent]; acts['chat.set-model'](l[(l.indexOf(cur().model) + 1) % l.length]); };
acts['chat.cycle-mode'] = () => acts['chat.set-mode'](MODES[(MODES.indexOf(S.mode) + 1) % MODES.length]);
acts['chat.set-collab'] = (v) => { S.collab = v; renderHeader(); toast(`Colaboración: ${v}`); };

/** Selección de sesión: guarda el borrador (CO-17), cambia de sesión y adopta su estado. */
acts['session.select'] = (id) => {
  S.drafts[S.sel] = input$().value; S.sel = id; input$().value = S.drafts[id] || ''; updateDraftHint();
  go('chat'); const s = cur(); if (s.st !== S.st && S.st !== 'vacio') setSt(s.st); else applyState();
};
acts['session.new-in'] = (p) => openDialog('launcher', { project: p });
acts['launcher.open'] = () => openDialog('launcher');
acts['session.rename'] = (id) => openDialog('rename', { kind: 'session', id });
acts['session.rename-active'] = () => openDialog('rename', { kind: 'session', id: S.sel });
acts['session.close'] = (id) => openDialog('close', { id });
acts['session.hide'] = (id) => { sessionOf(id).open = false; if (S.sel === id) S.sel = SESSIONS.find((s) => s.open)?.id ?? S.sel; applyState(); };

/* ───────────────────────── Transcript (CT) ───────────────────────── */
const MSGS = [
  ['user', 'usando equipo mejoras, necesito un revamp completo de la UI normal: distribución, vistas y diálogos.'],
  ['think', 'Primero reviso el inventario de funciones y el wireframe actual para ver qué huecos tiene el contrato.'],
  ['agent', 'Voy a empezar por el reconocimiento: leo el inventario de 306 funciones y lanzo lentes en paralelo.'],
  ['tool', 'Read', 'App.svelte', '193 líneas · 0,2 s', 'Lee src/App.svelte (193 líneas). Sin cambios.'],
  ['tool', 'Bash', 'rg -n "Box" SidePanel.svelte', '18 coincidencias', 'SidePanel.svelte:112 Box…\nSidePanel.svelte:140 Box…'],
  ['task', 'Task', 'visual-ux · auditar árbol y pestañas', '1:40', 'Subagente visual-ux: leyendo Tree.svelte'],
  ['agent', 'Los subagentes devolvieron hallazgos: el árbol repite el estado en tres sitios y la barra de pestañas compite con la navegación.'],
  ['user', 'Perfecto, prioriza el alto del transcript y deja la terminal plegada.'],
  ['agent', 'Hecho: la terminal queda plegada por defecto y el composer es una sola caja. Ahora preparo el mock de distribución.'],
];
/** Mensaje de usuario o agente: seleccionable (CT-05) y copiable (CT-08). */
function msgRow(i, role, text) {
  return h('article', { 'data-role': role === 'user' ? 'msg-user' : 'msg-agent', 'data-msg': i },
    h('label', { 'data-role': 'sel-box', 'data-select-only': '', hidden: true, 'data-fn': 'CT-05' }, h('input', { type: 'checkbox', 'data-onchange': 'select.mark', 'data-arg': i, 'aria-label': `Marcar mensaje ${i + 1}` })),
    role === 'agent' && h('span', { 'data-role': 'who', text: 'Claude' }),
    h('div', { 'data-role': 'msg-body', 'data-text': text, text }),
    btn('Copiar', 'msg.copy', i, { 'data-fn': 'CT-08', 'data-compact': '', 'aria-label': 'Copiar mensaje' }));
}
function toolRow(i, name, arg, meta, detail, kind) {
  const open = h('div', { 'data-role': 'tool-detail', hidden: true }, h('pre', { text: detail }), kind === 'task' && h('div', { 'data-role': 'actions' }, btn('Ver actividad del subagente', 'sub.inspect', 'a1', { 'data-fn': 'CT-11' }), btn('Ver historial del swarm', 'swarm.history', null, { 'data-fn': 'CT-12' })));
  return h('div', { 'data-role': 'tool', 'data-msg': i }, h('button', { type: 'button', 'data-act': 'tool.toggle', 'aria-expanded': 'false', 'data-fn': 'CT-10' }, h('b', { text: name }), h('span', { text: arg }), h('span', { 'data-spacer': '' }), h('span', { text: meta })), open);
}
acts['tool.toggle'] = (_, el) => { const o = el.getAttribute('aria-expanded') !== 'true'; el.setAttribute('aria-expanded', String(o)); el.nextElementSibling.hidden = !o; };
acts['think.toggle'] = (_, el) => { const o = el.getAttribute('aria-expanded') !== 'true'; el.setAttribute('aria-expanded', String(o)); el.nextElementSibling.hidden = !o; };
acts['msg.copy'] = (i) => { copyText(MSGS[i][1]); toast('Mensaje copiado'); };

/** Construye el feed una vez; cada bloque lleva `data-state` con los estados donde se ve. */
function renderFeed() {
  const col = clear($('[data-role="col"]')); const ALL = 'trabajando permiso plan pregunta error desconectado terminada';
  const wrap = (st, el) => { el.dataset.state = st; return el; };
  col.append(wrap(ALL, h('div', { 'data-role': 'older' }, btn('Cargar historia anterior', 'feed.older', null, { 'data-fn': 'CT-02', 'data-variant': 'ghost' }), h('small', { text: 'También se carga solo al llegar arriba' }))));
  MSGS.forEach((m, i) => {
    if (m[0] === 'user' || m[0] === 'agent') col.append(wrap(ALL, msgRow(i, m[0], m[1])));
    else if (m[0] === 'think') col.append(wrap(ALL, h('div', { 'data-role': 'thinking' }, h('button', { type: 'button', 'data-act': 'think.toggle', 'aria-expanded': 'false', 'data-fn': 'CT-13' }, 'Pensamiento'), h('p', { hidden: true, text: m[1] }))));
    else col.append(wrap(ALL, toolRow(i, m[1], m[2], m[3], m[4], m[0])));
  });
  col.append(wrap('trabajando', h('div', { 'data-role': 'streaming', text: 'Claude está escribiendo…' })));
  col.append(wrap('desconectado', h('div', { 'data-role': 'note', text: 'Mostrando la copia local de la conversación. No se sincroniza hasta recuperar la conexión.' })));
  col.append(wrap('error', h('div', { 'data-role': 'banner', 'data-tone': 'error', role: 'alert' },
    h('b', { text: 'No se pudo sincronizar la conversación.' }), h('span', { text: 'El agente se detuvo con un error de red.' }),
    h('div', { 'data-role': 'actions' }, btn('Reintentar', 'feed.retry', null, { 'data-fn': 'CT-03' }), btn('Reiniciar y retomar', 'chat.restart', null, { 'data-fn': 'CH-06' })))));
  col.append(wrap('permiso', permCard()), wrap('plan', planCard()));
}
acts['feed.older'] = () => toast('Historia anterior cargada (simulado)');
acts['feed.retry'] = () => { toast('Sincronización reintentada'); setSt('terminada'); };
acts['feed.bottom'] = () => { const f = $('[data-role="feed"]'); f.scrollTop = f.scrollHeight; };
$('[data-role="feed"]').addEventListener('scroll', (e) => { const f = e.target; $('[data-role="jump"]').hidden = f.scrollHeight - f.scrollTop - f.clientHeight < 80; });

/** Tarjeta de permiso: Y/S/A/N/D/E (CT-14..20). */
function permCard() {
  const cmd = 'npm run build --prefix crates/desktop-tauri/ui && cp -r dist/ ../../deploy/staging/ && echo "build listo"';
  return h('section', { 'data-role': 'perm', 'aria-label': 'Permiso solicitado' },
    h('header', null, h('b', { text: 'Permiso pedido' }), chip('Bash'), h('span', { 'data-spacer': '' }), h('small', { text: 'Teclas Y · S · A · N · D · E' })),
    h('code', { 'data-role': 'perm-cmd', 'data-clamp': 'on', text: cmd }),
    btn('Ver más', 'perm.more', null, { 'aria-expanded': 'false', 'data-fn': 'CT-14', 'data-variant': 'link' }),
    h('div', { 'data-role': 'actions' },
      btn('Permitir', 'perm.allow', null, { 'data-variant': 'primary', 'data-fn': 'CT-15' }), kbd('Y'),
      btn('En esta sesión', 'perm.session', null, { 'data-fn': 'CT-16' }), kbd('S'),
      btn('Siempre aquí', 'perm.always', null, { 'data-fn': 'CT-17' }), kbd('A'),
      btn('Denegar', 'perm.deny', null, { 'data-fn': 'CT-18' }), kbd('N'),
      btn('Denegar con motivo…', 'perm.deny-reason', null, { 'data-fn': 'CT-19' }), kbd('D'),
      btn('Ejecutar yo', 'perm.run-myself', null, { 'data-fn': 'CT-20' }), kbd('E')));
}
const resolve = (msg, next = 'trabajando') => { toast(msg); setSt(next); };
acts['perm.more'] = (_, el) => { const c = $('[data-role="perm-cmd"]'); const o = el.getAttribute('aria-expanded') !== 'true'; el.setAttribute('aria-expanded', String(o)); c.dataset.clamp = o ? 'off' : 'on'; el.textContent = o ? 'Ver menos' : 'Ver más'; };
acts['perm.allow'] = () => resolve('Permitido: Bash');
acts['perm.session'] = () => resolve('Permitido en esta sesión: Bash');
acts['perm.always'] = () => resolve('Permitido siempre en este proyecto: Bash');
acts['perm.deny'] = () => resolve('Denegado: Bash');
acts['perm.deny-reason'] = () => openDialog('deny', { mode: 'perm' });
acts['perm.run-myself'] = () => { setTermOpen(true); termRun('npm run build --prefix crates/desktop-tauri/ui'); resolve('Comando enviado a tu terminal; el agente sigue sin ejecutarlo'); };

/** Tarjeta de aprobación de plan (CT-21..25). */
function planCard() {
  return h('section', { 'data-role': 'plan', 'aria-label': 'Plan para aprobar' },
    h('header', null, h('b', { text: 'Plan propuesto' }), chip('7 pasos'), h('span', { 'data-spacer': '' }), h('small', { text: 'Teclas E · M · D · N' })),
    h('ol', null, ['Inventariar las 306 funciones', 'Separar contrato.js y wire.css', 'Vistas Historial, Misiones, Uso, Biblioteca', 'Ajustes, Apariencia, Permisos', 'Diálogos y paleta', 'Atajos reales', 'Verificar con navegador headless'].map((t) => h('li', { text: t }))),
    h('div', { 'data-role': 'actions' },
      btn('Aprobar', 'plan.approve', 'cfg', { 'data-variant': 'primary', 'data-fn': 'CT-21' }),
      btn('Aprobar · aceptar ediciones', 'plan.approve', 'edits', { 'data-fn': 'CT-22' }), kbd('E'),
      btn('Aprobar · manual', 'plan.approve', 'manual', { 'data-fn': 'CT-23' }), kbd('M'),
      btn('Pedir cambios…', 'plan.changes', null, { 'data-fn': 'CT-24' }), kbd('D'),
      btn('Rechazar', 'plan.reject', null, { 'data-fn': 'CT-25' }), kbd('N')));
}
acts['plan.approve'] = (m) => resolve(`Plan aprobado (${{ cfg: `modo ${S.mode}`, edits: 'aceptar ediciones', manual: 'manual' }[m]})`);
acts['plan.changes'] = () => openDialog('deny', { mode: 'plan' });
acts['plan.reject'] = () => resolve('Plan rechazado', 'terminada');

/* ───────────────────────── Hoja de preguntas (CT-26..31) ───────────────────────── */
const QUESTIONS = [
  { q: '¿Qué alcance debe tener el revamp?', multi: false, opts: ['Solo el chat', 'Chat y vistas', 'Todo el sistema'] },
  { q: '¿Qué pieles priorizas primero?', multi: true, opts: ['unix', 'crt', 'tui'] },
  { q: '¿Algo más que debamos saber?', multi: false, opts: ['No', 'Sí, léelo en la nota'] },
];
const ansText = (i) => { const a = S.q.answers[i]; const l = [...(a.sel || [])]; if (a.other) l.push(`Otra: ${a.other}`); return l.join(', ') || '— sin respuesta —'; };
/** Dibuja la hoja según S.q: paso de pregunta, revisión o versión minimizada. */
function renderQuestions() {
  const box = clear($('[data-role="sheet-body"]')), min = $('[data-role="sheet-min"]'), n = QUESTIONS.length, st = S.q.step;
  box.hidden = S.q.min; min.hidden = !S.q.min; if (S.q.min) return;
  box.append(h('header', null, h('b', { text: st < n ? `Pregunta ${st + 1} de ${n}` : 'Revisar respuestas' }), h('span', { 'data-spacer': '' }), btn('Minimizar', 'q.minimize', null, { 'data-fn': 'CT-30' })));
  if (st < n) {
    const Q = QUESTIONS[st], a = S.q.answers[st], type = Q.multi ? 'checkbox' : 'radio';
    box.append(h('fieldset', null, h('legend', { text: Q.q }), ...Q.opts.map((o) => h('label', { 'data-role': 'opt' }, h('input', { type, name: `q${st}`, 'data-onchange': 'q.pick', 'data-opt': o, checked: (a.sel || []).includes(o), 'data-fn': 'CT-27' }), o)),
      h('label', { 'data-role': 'opt', 'data-fn': 'CT-28' }, h('input', { type, name: `q${st}`, 'data-onchange': 'q.pick', 'data-opt': '__otra', checked: a.otra }), 'Otra', h('input', { type: 'text', 'data-oninput': 'q.other', value: a.other || '', placeholder: 'Escribe tu respuesta', 'aria-label': 'Otra respuesta', disabled: !a.otra }))));
  } else {
    box.append(h('ol', { 'data-role': 'review' }, QUESTIONS.map((Q, i) => h('li', null, h('b', { text: Q.q }), h('span', { text: ansText(i) }), btn('Cambiar', 'q.goto', i, { 'data-fn': 'CT-29' }), btn('Descartar', 'q.discard', i, { 'data-fn': 'CT-29' })))));
  }
  box.append(h('footer', { 'data-role': 'actions' }, btn('Atrás', 'q.nav', '-1', { disabled: st === 0, 'data-fn': 'CT-26' }),
    st < n ? btn(st === n - 1 ? 'Revisar' : 'Siguiente', 'q.nav', '1', { 'data-variant': 'primary', 'data-fn': 'CT-26' }) : btn('Enviar respuestas', 'q.send', null, { 'data-variant': 'primary', 'data-fn': 'CT-31' }), kbd('Enter')));
}
acts['q.pick'] = (_, el) => {
  const a = S.q.answers[S.q.step], o = el.dataset.opt, multi = el.type === 'checkbox';
  if (o === '__otra') { a.otra = el.checked; if (!multi) a.sel = []; } else if (multi) { a.sel = el.checked ? [...(a.sel || []), o] : (a.sel || []).filter((x) => x !== o); } else { a.sel = [o]; a.otra = false; a.other = ''; }
  const t = $('[data-oninput="q.other"]'); if (t) { t.disabled = !a.otra; if (a.otra) t.focus(); }
};
acts['q.other'] = (v) => { S.q.answers[S.q.step].other = v; };
acts['q.nav'] = (d) => { S.q.step = Math.max(0, Math.min(QUESTIONS.length, S.q.step + Number(d))); renderQuestions(); $('[data-role="sheet-body"] input, [data-role="sheet-body"] button')?.focus(); };
acts['q.goto'] = (i) => { S.q.step = Number(i); renderQuestions(); };
acts['q.discard'] = (i) => { S.q.answers[Number(i)] = {}; renderQuestions(); };
acts['q.minimize'] = () => { S.q.min = true; renderQuestions(); };
acts['q.restore'] = () => { S.q.min = false; renderQuestions(); };
acts['q.send'] = () => resolve('Respuestas enviadas');
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.target.closest('[data-role="sheet-body"]') || e.target.matches('button,textarea')) return;
  e.preventDefault(); acts[S.q.step < QUESTIONS.length ? 'q.nav' : 'q.send']('1');
});

/* ───────────────────────── Cola (BT-05..09) ───────────────────────── */
/** Tira de cola: pausar/reanudar, editar (solo pausada), reordenar y descartar. */
function renderQueue() {
  const el = clear($('[data-role="queue"]')); el.hidden = !BUSY.includes(S.st) || !S.queue.length;
  if (el.hidden) return;
  el.append(h('header', null, h('b', { text: `En cola (${S.queue.length})` }), h('span', { 'data-spacer': '' }), S.qPaused ? btn('Reanudar cola', 'queue.resume', null, { 'data-fn': 'BT-06' }) : btn('Pausar cola', 'queue.pause', null, { 'data-fn': 'BT-05' })));
  S.queue.forEach((q, i) => el.append(h('div', { 'data-role': 'row' },
    S.qEdit === q.id ? [h('input', { type: 'text', value: q.text, 'data-oninput': 'queue.draft', 'aria-label': 'Editar mensaje en cola' }), btn('Guardar', 'queue.save', q.id, { 'data-fn': 'BT-07' })] : h('span', { 'data-role': 't', text: q.text }),
    h('span', { 'data-role': 'row-actions' },
      btn('✎', 'queue.edit', q.id, { 'data-fn': 'BT-07', 'aria-label': 'Editar', 'aria-disabled': String(!S.qPaused), title: S.qPaused ? 'Editar' : 'Pausa la cola para editar' }),
      btn('↑', 'queue.move', `${q.id}:-1`, { 'data-fn': 'BT-08', 'aria-label': 'Subir', disabled: i === 0 }),
      btn('↓', 'queue.move', `${q.id}:1`, { 'data-fn': 'BT-08', 'aria-label': 'Bajar', disabled: i === S.queue.length - 1 }),
      btn('✕', 'queue.discard', q.id, { 'data-fn': 'BT-09', 'aria-label': 'Descartar' })))));
}
acts['queue.pause'] = () => { S.qPaused = true; renderQueue(); };
acts['queue.resume'] = () => { S.qPaused = false; S.qEdit = null; renderQueue(); };
acts['queue.edit'] = (id) => { if (!S.qPaused) { toast('Pausa la cola para editar un mensaje'); return; } S.qEdit = id; renderQueue(); };
acts['queue.draft'] = (v) => { S.queue.find((q) => q.id === S.qEdit).text = v; };
acts['queue.save'] = () => { S.qEdit = null; renderQueue(); };
acts['queue.move'] = (arg) => { const [id, d] = arg.split(':'); const i = S.queue.findIndex((q) => q.id === id), j = i + Number(d); if (j < 0 || j >= S.queue.length) return; [S.queue[i], S.queue[j]] = [S.queue[j], S.queue[i]]; renderQueue(); };
acts['queue.discard'] = (id) => { const i = S.queue.findIndex((q) => q.id === id), [q] = S.queue.splice(i, 1); renderQueue(); toast('Mensaje descartado de la cola', { undo: () => { S.queue.splice(i, 0, q); renderQueue(); } }); };

/* ───────────────────────── Swarm en vivo (BT-10..13) ───────────────────────── */
function renderSwarm() {
  const el = clear($('[data-role="swarm"]')), subs = S.subs;
  el.append(h('header', null, h('button', { type: 'button', 'data-act': 'swarm.fold', 'aria-expanded': String(!S.subsFold), 'data-fn': 'BT-10' }, `Subagentes · ${subs.filter((x) => x.status === 'busy').length} activos`), h('span', { 'data-spacer': '' }), btn('Ver todos', 'swarm.history', null, { 'data-fn': 'BT-11' }), kbd('F12')));
  if (!S.subsFold) for (const a of subs) el.append(h('div', { 'data-role': 'row' }, stIcon(a.status), h('span', { 'data-role': 't', text: a.name }), h('span', { 'data-role': 'm', text: a.task }), h('small', { text: a.t }),
    btn('Inspeccionar', 'sub.inspect', a.id, { 'data-fn': 'BT-12', 'data-compact': '' }), a.status === 'idle' && btn('Quitar', 'sub.remove', a.id, { 'data-fn': 'BT-13', 'data-compact': '', 'aria-label': `Quitar ${a.name}` })));
}
acts['swarm.fold'] = () => { S.subsFold = !S.subsFold; renderSwarm(); };
acts['sub.remove'] = (id) => { const i = S.subs.findIndex((x) => x.id === id), [a] = S.subs.splice(i, 1); renderSwarm(); toast(`Subagente ${a.name} quitado`, { undo: () => { S.subs.splice(i, 0, a); renderSwarm(); } }); };
acts['sub.inspect'] = (id) => openDialog('subagent', { id });
acts['swarm.history'] = () => openDialog('swarm');

/* ───────────────────────── Composer (CO) ───────────────────────── */
const SLASH = ['/commit', '/equipo-mejoras', '/export', '/worktrees', '/mision', '/equipo', '/team', '/permissions', '/compact'];
const FILES = ['@src/App.svelte', '@src/features/chat/Composer.svelte', '@prototypes/revamp-ui/index.html', '@docs/mejoras/ui-shell-2026-11-18.md'];
const LOCAL = {
  export: () => openDialog('export'), worktrees: () => openDialog('worktrees'), mision: () => go('mis', 'form'),
  equipo: () => go('mis', 'teams'), team: () => toast('Enviar al equipo: solo aviso en escritorio'), permissions: () => go('permisos'),
};
const SAMPLE_FILES = [['captura.png', 2], ['informe.pdf', 6], ['video.mp4', 8], ['enorme.png', 24]];
S.comp = { items: [], idx: 0 };

/** Calcula el autocompletado `/` o `@` según el texto antes del cursor (CO-04). */
function updateCompletion() {
  const ta = input$(), pre = ta.value.slice(0, ta.selectionStart), m = pre.match(/(^|\s)([\/@])(\S*)$/), box = $('[data-role="completion"]');
  if (!m) { box.hidden = true; S.comp.items = []; return; }
  const list = m[2] === '/' ? SLASH : FILES;
  S.comp = { items: list.filter((x) => norm(x).startsWith(norm(m[2] + m[3]))), idx: 0, from: pre.length - m[2].length - m[3].length, to: ta.selectionStart };
  renderCompletion();
}
function renderCompletion() {
  const box = clear($('[data-role="completion"]')), c = S.comp; box.hidden = !c.items.length; if (box.hidden) return;
  c.items.forEach((x, i) => box.append(h('button', { type: 'button', role: 'option', 'aria-selected': String(i === c.idx), 'data-act': 'comp.pick', 'data-arg': i, 'data-fn': LOCAL[x.slice(1)] ? 'CO-04 CO-05 CO-06' : 'CO-04 CO-05' }, x, LOCAL[x.slice(1)] ? h('small', { text: 'local' }) : null)));
  box.append(h('small', { text: 'Tab/Enter acepta · Esc descarta' }));
}
acts['comp.pick'] = (i) => { const ta = input$(), c = S.comp, x = c.items[Number(i)]; ta.setRangeText(x + ' ', c.from, c.to, 'end'); c.items = []; renderCompletion(); ta.focus(); ta.dispatchEvent(new Event('input')); };
acts['comp.dismiss'] = () => { S.comp.items = []; renderCompletion(); };

function updateDraftHint() { const t = input$().value; $('[data-role="draft"]').hidden = !t; }
/** Envía o encola (CO-01/CO-15) o ejecuta un comando local (CO-06). */
function sendMsg() {
  const ta = input$(), text = ta.value.trim();
  if (!text && !S.attach.length) return;
  const local = text.match(/^\/(export|worktrees|mision|equipo|team|permissions)\b/);
  S.history.unshift(text); S.hIdx = -1;
  ta.value = ''; S.drafts[S.sel] = ''; S.attach = []; renderAttach(); updateDraftHint(); acts['comp.dismiss']();
  if (local) { LOCAL[local[1]](); return; }
  if (BUSY.includes(S.st)) { S.queue.push({ id: uid(), text }); renderQueue(); toast('Mensaje en cola'); return; }
  const i = MSGS.length; MSGS.push(['user', text]); const msg = msgRow(i, 'user', text); msg.dataset.state = 'trabajando permiso plan pregunta error desconectado terminada';
  $('[data-role="col"]').insertBefore(msg, $('[data-role="streaming"]')); setSt('trabajando'); acts['feed.bottom']();
}
acts['composer.send'] = sendMsg;
acts['composer.queue'] = sendMsg;
input$().addEventListener('input', () => { S.drafts[S.sel] = input$().value; updateDraftHint(); updateCompletion(); });
input$().addEventListener('keydown', (e) => {
  const ta = e.target, c = S.comp, open = c.items.length;
  if (open && (e.key === 'Tab' || e.key === 'Enter') && !e.shiftKey) { e.preventDefault(); acts['comp.pick'](c.idx); return; }
  if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); acts['comp.dismiss'](); return; }
  if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); c.idx = (c.idx + (e.key === 'ArrowDown' ? 1 : -1) + c.items.length) % c.items.length; renderCompletion(); return; }
  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey) { e.preventDefault(); sendMsg(); return; }
  if (e.key === 'j' && e.ctrlKey) { e.preventDefault(); ta.setRangeText('\n', ta.selectionStart, ta.selectionEnd, 'end'); return; }
  if (e.key === 'ArrowUp' && (ta.selectionStart === 0 || S.hIdx >= 0) && S.history.length) { e.preventDefault(); S.hIdx = Math.min(S.hIdx + 1, S.history.length - 1); ta.value = S.history[S.hIdx]; return; }
  if (e.key === 'ArrowDown' && S.hIdx >= 0) { e.preventDefault(); S.hIdx--; ta.value = S.hIdx >= 0 ? S.history[S.hIdx] : ''; }
});
input$().addEventListener('blur', () => setTimeout(() => acts['comp.dismiss'](), 150));

/** Adjuntos con validación (CO-16): máx. 8, 16 MiB, png/jpg/gif/webp/pdf. */
function addAttach(name, mb) {
  if (S.attach.length >= 8) { toast('Máximo 8 adjuntos', { tone: 'error' }); return; }
  if (!/\.(png|jpe?g|gif|webp|pdf)$/i.test(name)) { toast(`${name}: formato no admitido (png, jpg, gif, webp, pdf)`, { tone: 'error' }); return; }
  if (mb > 16) { toast(`${name}: supera los 16 MiB`, { tone: 'error' }); return; }
  S.attach.push({ name, mb }); renderAttach();
}
function renderAttach() {
  const strip = clear($('[data-role="strip"]')); strip.hidden = !S.attach.length;
  S.attach.forEach((a, i) => strip.append(h('span', { 'data-role': 'chip' }, `${a.name} · ${a.mb} MiB`, btn('✕', 'attach.remove', i, { 'data-fn': 'CO-10', 'aria-label': `Quitar ${a.name}` }))));
}
acts['attach.menu'] = () => acts['menu.toggle']('attach', $('[data-act="attach.menu"]'));
acts['attach.add'] = (arg) => { const [n, mb] = arg.split('|'); addAttach(n, Number(mb)); };
acts['attach.paste'] = () => addAttach('pegado.png', 1);
acts['attach.remove'] = (i) => { S.attach.splice(Number(i), 1); renderAttach(); };
const composerEl = () => $('[data-role="composer"]');
composerEl().addEventListener('dragover', (e) => { e.preventDefault(); composerEl().dataset.drop = 'on'; });
composerEl().addEventListener('dragleave', () => { composerEl().dataset.drop = 'off'; });
composerEl().addEventListener('drop', (e) => { e.preventDefault(); composerEl().dataset.drop = 'off'; for (const f of e.dataTransfer?.files || []) addAttach(f.name, Math.round(f.size / 1048576)); });

/* ───────────────────────── Terminal (BT-01..04) ───────────────────────── */
const FAKE = { 'git status': 'On branch master\nnothing to commit', ls: 'crates  docs  prototypes  reviews', pwd: '~/vacio/agent-team-claude' };
function setTermOpen(o) { setA('term', o ? 'open' : 'closed'); const t = $('[data-act="term.toggle"]'); t?.setAttribute('aria-expanded', String(o)); if (o) $('[data-role="term-input"]').focus(); }
acts['term.toggle'] = () => setTermOpen(app.dataset.term !== 'open');
acts['term.close'] = () => setTermOpen(false);
/** Ejecuta un comando simulado; `sleep*` queda corriendo hasta Esc (BT-03). */
function termRun(cmd) {
  const log = $('[data-role="term-log"]'); log.append(h('div', { text: `$ ${cmd}` }));
  S.tHist.unshift(cmd); S.tIdx = -1;
  if (cmd.startsWith('sleep')) { S.tRun = h('div', { text: '… ejecutando (Esc cancela)' }); log.append(S.tRun); }
  else log.append(h('div', { text: FAKE[cmd] ?? `bash: ${cmd}: comando simulado` }));
  log.scrollTop = log.scrollHeight;
}
$('[data-role="term-input"]').addEventListener('keydown', (e) => {
  const ti = e.target;
  if (e.key === 'Enter' && ti.value.trim()) { termRun(ti.value.trim()); ti.value = ''; }
  else if (e.key === 'ArrowUp') { e.preventDefault(); S.tIdx = Math.min(S.tIdx + 1, S.tHist.length - 1); ti.value = S.tHist[S.tIdx] ?? ''; }
  else if (e.key === 'ArrowDown') { e.preventDefault(); S.tIdx = Math.max(S.tIdx - 1, -1); ti.value = S.tHist[S.tIdx] ?? ''; }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (S.tRun) { S.tRun.textContent = '^C cancelado'; S.tRun = null; } else setTermOpen(false); }
});

/* ───────────────────────── Ship it (CO-12..14) ───────────────────────── */
const SHIP_STEPS = ['Verificar diff', 'Merge a main', 'Push', 'Verificar despliegue'];
/** Panel de despliegue: pasos simulados; el segundo lanzamiento falla en «Push» para mostrar Reintentar. */
function renderShip() {
  const el = clear($('[data-role="ship"]')), sh = S.ship; el.hidden = !sh.open; if (!sh.open) return;
  el.dataset.status = sh.status;
  el.append(h('header', null, h('b', { text: 'Ship it' }), chip({ idle: 'listo', running: 'lanzando', done: 'publicado', failed: 'falló' }[sh.status]), h('span', { 'data-spacer': '' }), btn('Ocultar', 'ship.hide', null, { 'data-fn': 'CO-13' })),
    h('ol', null, SHIP_STEPS.map((s, i) => h('li', { 'data-status': i < (sh.step ?? 0) ? 'done' : i === sh.step && sh.status === 'running' ? 'busy' : i === sh.step && sh.status === 'failed' ? 'err' : 'idle', text: s }))),
    (sh.status === 'done' || sh.status === 'failed') && h('div', { 'data-role': 'actions' }, btn(sh.status === 'failed' ? 'Reintentar' : 'Nuevo lanzamiento', 'ship.go', null, { 'data-fn': 'CO-14' })));
}
acts['ship.go'] = () => {
  const sh = S.ship; sh.open = true; sh.status = 'running'; sh.step = 0; sh.runs++; renderShip();
  const failAt = sh.runs === 2 ? 2 : -1;
  const tick = () => { if (sh.status !== 'running') return; if (sh.step === failAt) { sh.status = 'failed'; renderShip(); return; } sh.step++; if (sh.step >= SHIP_STEPS.length) sh.status = 'done'; renderShip(); if (sh.status === 'running') setTimeout(tick, 350); };
  setTimeout(tick, 350);
};
acts['ship.hide'] = () => { S.ship.open = false; renderShip(); };

/* ───────────────────────── Búsqueda y selección (CT-04..07, CT-33) ───────────────────────── */
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Resalta coincidencias en el cuerpo de los mensajes y actualiza el contador. */
function applySearch(q) {
  S.search = q; let n = 0;
  for (const b of $$('[data-role="msg-body"]')) {
    const t = b.dataset.text; clear(b);
    if (!q) { b.textContent = t; continue; }
    let last = 0; for (const m of t.matchAll(new RegExp(escRe(q), 'gi'))) { b.append(t.slice(last, m.index), h('mark', { 'data-match': '' }, m[0])); last = m.index + m[0].length; n++; }
    b.append(t.slice(last));
  }
  S.matchIdx = n ? 0 : -1; showMatch(); bind('matches', n ? `${S.matchIdx + 1}/${n}` : q ? '0/0' : '');
}
function showMatch() { const ms = $$('mark[data-match]'); ms.forEach((m, i) => { m.setAttribute('aria-current', String(i === S.matchIdx)); if (i === S.matchIdx) m.scrollIntoView({ block: 'center' }); }); }
acts['search.input'] = (v) => applySearch(v);
acts['search.step'] = (d) => { const n = $$('mark[data-match]').length; if (!n) return; S.matchIdx = (S.matchIdx + Number(d) + n) % n; showMatch(); bind('matches', `${S.matchIdx + 1}/${n}`); };
acts['search.open'] = () => { const b = $('[data-role="searchbar"]'); b.hidden = false; $('input', b).focus(); $('input', b).select(); };
acts['search.close'] = () => { $('[data-role="searchbar"]').hidden = true; $('[data-role="searchbar"] input').value = ''; applySearch(''); };
acts['composer.fill'] = (arg) => { const i = input$(); i.value += arg || ''; i.focus(); i.dispatchEvent(new Event('input', { bubbles: true })); };
acts['conn.retry'] = () => { setConn('old'); toast('Servicio local detectado, versión anterior.'); };
acts['conn.recheck'] = () => { setConn('ok'); toast('Servicio local al día.'); };
$('[data-role="searchbar"]').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); acts['search.step'](e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.stopPropagation(); acts['search.close'](); } });

acts['select.toggle'] = () => {
  S.select = !S.select; S.selected.clear(); setA('select', S.select ? 'on' : 'off');
  for (const el of $$('[data-select-only]')) el.hidden = !S.select;
  for (const c of $$('[data-select-only] input')) c.checked = false;
  $('[data-role="selbar"]').hidden = !S.select; bind('selcount', '0');
};
acts['select.mark'] = (v, el) => { const i = Number(el.dataset.arg); if (v) S.selected.add(i); else S.selected.delete(i); bind('selcount', String(S.selected.size)); };
acts['select.copy'] = () => { if (!S.selected.size) { toast('Marca al menos un mensaje'); return; } copyText([...S.selected].sort((a, b) => a - b).map((i) => MSGS[i][1]).join('\n\n')); toast(`${S.selected.size} mensajes copiados`); acts['select.toggle'](); };
acts['select.exit'] = () => { if (S.select) acts['select.toggle'](); };
acts['chat.copy-last'] = () => { const last = [...MSGS].reverse().find((m) => m[0] === 'agent'); copyText(last[1]); toast('Última respuesta copiada'); };

/* ───────────────────────── Acciones de sesión (CH) ───────────────────────── */
acts['chat.interrupt'] = () => { if (!BUSY.includes(S.st)) { toast('No hay nada que interrumpir'); return false; } toast('Agente interrumpido'); setSt('terminada'); };
acts['chat.restart'] = () => { if (BUSY.includes(S.st)) { toast('El agente sigue activo'); return; } toast('Sesión reiniciada y retomada'); setSt('trabajando'); };
acts['chat.compact'] = () => toast('Contexto compactado: 42 % → 11 %');
acts['chat.export'] = () => openDialog('export');
acts['chat.layout'] = (v) => { const L = ['marcos', 'zen', 'original']; S.layout = v || L[(L.indexOf(S.layout) + 1) % 3]; setA('layout', S.layout); for (const b of $$('[data-act="chat.layout"][role="menuitemradio"]')) b.setAttribute('aria-checked', String(b.dataset.arg === S.layout)); };

/* ───────────────────────── Panel lateral (PA) ───────────────────────── */
const meter = (label, pct, note, o) => h('div', { 'data-role': 'meter', ...o }, h('div', null, h('span', { text: label }), h('b', { text: `${pct} %` })), h('progress', { max: 100, value: pct, 'aria-label': label }), note && h('small', { text: note }));
const fileRow = (n, d) => h('div', { 'data-role': 'filerow' }, h('b', { text: n }), h('span', { text: d }));
const kv = (o) => h('dl', { 'data-role': 'kv' }, Object.entries(o).flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })]));
/** Caja plegable del inspector (PA-04). */
function box(id, title, fn, body, extra) {
  return h('section', { 'data-box': id, 'data-role': 'card', 'data-fn': fn },
    h('h5', null, h('button', { type: 'button', 'data-act': 'box.toggle', 'aria-expanded': 'true', 'data-fn': 'PA-04' }, title), extra), h('div', { 'data-role': 'box-body' }, body));
}
function renderSide() {
  const a = $('[data-panel="ahora"]'), t = $('[data-panel="trabajo"]'), r = $('[data-panel="registro"]');
  a.append(
    h('div', { 'data-role': 'banner', 'data-state': 'error', 'data-tone': 'error' }, 'No se pudo cargar el panel. ', btn('Reintentar', 'panel.retry', null, { 'data-fn': 'PA-05' })),
    box('agente', 'Agente', 'PA-06 PA-20', [kv({ Agente: 'Claude', Modelo: 'Opus 5.5', Modo: 'Auto' }), meter('Contexto', 42, '420k de 1000k'), meter('5 h', 31, 'Renueva en 2 h 10 min'), meter('Semana', 42, 'Renueva en 3 d 14 h · bajo ritmo'), btn('Compactar contexto', 'chat.compact', null)]),
    box('actividad', 'Actividad', 'PA-18', [h('p', { text: 'Edit · src/App.svelte' }), fileRow('src/App.svelte', '+18 −4')], chip('Edit')),
    box('plan', 'Plan · 3 / 7', 'PA-07', [h('ul', null, ['✓ Reconocimiento', '✓ Lanzar lentes', '● Mock de distribución', '○ Consolidar informe'].map((x) => h('li', { text: x }))), btn(['Abrir planes ', kbd('F8')], 'bib.plans', null)]),
    box('swarm', 'Subagentes', 'PA-09 PA-10', [...SUBS.map((x) => h('div', { 'data-role': 'row' }, stIcon(x.status), h('span', { 'data-role': 't', text: x.name }), h('small', { text: x.t }), btn('Inspeccionar', 'sub.inspect', x.id, { 'data-fn': 'PA-10', 'data-compact': '' }))), btn(['Historial del swarm ', kbd('F12')], 'swarm.history', null, { 'data-fn': 'PA-09' })]),
    box('said', 'Última respuesta', 'PA-16', h('p', { text: 'Hecho: la terminal queda plegada por defecto y el composer es una sola caja.' })));
  t.append(
    box('diff', 'Diff · última edición', 'PA-12', [fileRow('src/App.svelte', '+18 −4'), fileRow('styles/tokens.css', '+6 −2')]),
    box('codigo', 'Código · último', 'PA-13', h('pre', { text: 'export function go(view) {\n  S.view = view;\n}' })),
    box('worktrees', 'Worktrees · 9 con cambios de 16', 'PA-08', [...WORKTREES.slice(0, 3).map((w) => h('div', { 'data-role': 'row' }, h('span', { 'data-role': 't', text: (w.cur ? '▶ ' : '') + w.name }), h('small', { text: w.note }))), btn('Detalle y limpiar', 'worktrees.open', null, { 'data-fn': 'PA-08' }), kbd('Alt W')]),
    box('flows', 'Workflows', 'PA-17', h('ul', null, ['equipo-mejoras · 2 ejecuciones', 'commit · ayer'].map((x) => h('li', { text: x })))));
  r.append(
    box('log', 'Registro', 'PA-11', ['Read App.svelte', 'Bash rg "Box"', 'Task visual-ux', 'Edit tokens.css'].map((x) => rowOf(h('span', { 'data-role': 't', text: x }), btn('Ir', 'log.goto', null, { 'data-fn': 'PA-11', 'data-compact': '', 'aria-label': `Ir a la acción: ${x}` })))),
    box('recap', 'Recap por turno', 'PA-19', h('ol', null, ['Turno 1 · inventario leído', 'Turno 2 · lentes lanzadas', 'Turno 3 · mock de distribución'].map((x) => h('li', { text: x })))),
    box('origen', 'Origen', 'PA-14', kv({ Cliente: 'CLI', Versión: '2.1.140', Directorio: '~/vacio/agent-team-claude' })),
    box('usuario', 'Usuario', 'PA-15', kv({ Usuario: 'wiwo', Host: 'WSL2', Zona: 'Europe/Madrid' })));
}
acts['panel.retry'] = () => toast('Panel recargado');
acts['log.goto'] = () => { go('chat'); acts['feed.bottom'](); toast('Mostrando la acción en el chat'); };
acts['panel.tab'] = (d) => { const L = ['ahora', 'trabajo', 'registro'], cur$ = $('[data-region="side"] [data-tab][aria-selected="true"]').dataset.tab; tabTo('[data-region="side"]', L[(L.indexOf(cur$) + Number(d) + 3) % 3]); };
acts['worktrees.open'] = () => openDialog('worktrees');

/* ───────────────────────── Diálogos concretos (DI, AN) ───────────────────────── */
const actions = (...kids) => h('footer', { 'data-role': 'actions' }, ...kids);
const projectOpts = () => S.projects.map((p) => p.name);

/* Lanzador de sesión (DI-15..19) */
dialogs.launcher = {
  title: 'Nueva sesión', wide: true,
  build(b) {
    b.append(
      field('Proyecto', select(projectOpts(), null, { 'data-bind-sel': 'project', 'data-fn': 'SH-13' })),
      h('div', { 'data-role': 'field' }, h('span', { 'data-role': 'label', text: 'Agente' }), seg('launcher.agent', [['claude', 'Claude', 'DI-15'], ['codex', 'Codex', 'DI-15'], ['cursor', 'Cursor', 'DI-15']], 'claude', { 'data-bind-sel': 'agent' })),
      h('fieldset', { 'data-fn': 'DI-16' }, h('legend', { text: 'Opciones' }),
        field('Modelo', select([], null, { 'data-bind-sel': 'model' })),
        field('Permisos', select(MODES, 'Auto')),
        field('Sandbox', select(['Solo lectura', 'Escritura en el proyecto', 'Sin restricciones'], 'Escritura en el proyecto'), null, { 'data-agent-only': 'codex' }),
        field('Colaboración', select(['Normal', 'Plan']), null, { 'data-agent-only': 'codex' }),
        field('Razonamiento', select(['Bajo', 'Medio', 'Alto'], 'Medio'), null, { 'data-agent-only': 'claude codex' }),
        h('label', { 'data-role': 'opt' }, h('input', { type: 'checkbox' }), 'Plan previo antes de ejecutar')),
      field('Retomar sesión anterior', select(['Empezar de cero', ...SESSIONS.filter((s) => !s.open).map((s) => s.title)], 'Empezar de cero', { 'data-bind-sel': 'resume', 'data-fn': 'DI-17' })),
      actions(btn('Cancelar', 'dialog.close', null, { 'data-fn': 'DI-19' }), btn('Crear sesión', 'launcher.create', null, { 'data-variant': 'primary', 'data-default': '', 'data-fn': 'DI-18' })));
  },
  open(d, ctx) {
    if (ctx.project) $('[data-bind-sel="project"]', d).value = ctx.project;
    $$('[data-bind-sel="agent"] button', d).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.arg === 'claude'))); acts['launcher.agent']('claude', d);
  },
};
acts['launcher.agent'] = (a, el) => {
  const d = el.closest('dialog') || el; d.dataset.agent = a;
  $('[data-bind-sel="model"]', d).replaceChildren(...MODELS[a].map((m) => h('option', { text: m })));
  for (const f of $$('[data-agent-only]', d)) f.hidden = !f.dataset.agentOnly.split(' ').includes(a);
};
acts['launcher.create'] = (_, el) => {
  const d = el.closest('dialog'), a = d.dataset.agent || 'claude', p = $('[data-bind-sel="project"]', d).value;
  const s = { id: uid(), title: 'Sesión nueva', project: p, agent: a, status: 'idle', st: 'vacio', meta: 'Sin mensajes', open: true, model: $('[data-bind-sel="model"]', d).value, branch: 'main' };
  SESSIONS.unshift(s); d.close(); S.sel = s.id; go('chat'); setSt('vacio'); toast(`Sesión creada en ${p} con ${a}`);
};

/* Selector de proyectos (DI-02..06) */
dialogs.projects = {
  title: 'Proyectos', wide: true,
  build(b, d) {
    b.append(input({ 'data-oninput': 'projects.filter', placeholder: 'Buscar proyecto…  Enter abre el primero', 'aria-label': 'Buscar proyecto', 'data-fn': 'DI-02' }), h('div', { 'data-role': 'list', 'data-slot': 'projects' }),
      h('small', { text: 'Ctrl R renombra · Supr quita · Ctrl G clona · Ctrl A añade carpeta' }),
      actions(btn('Clonar de GitHub', 'dialog.swap', 'github', { 'data-fn': 'DI-05 SH-17' }), kbd('Ctrl G'), btn('Añadir carpeta', 'dialog.swap', 'path', { 'data-fn': 'DI-06 SH-16' }), kbd('Ctrl A')));
    d.addEventListener('keydown', (e) => {
      const first = $('[data-role="row"] [data-act="project.use"]', d)?.dataset.arg;
      if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); if (first) acts['project.use'](first); }
      else if (e.ctrlKey && e.key === 'r' && first) { e.preventDefault(); acts['project.rename'](first); }
      else if (e.key === 'Delete' && !e.target.matches('input') && first) acts['project.remove'](first);
      else if (e.ctrlKey && e.key === 'g') { e.preventDefault(); acts['dialog.swap']('github'); }
      else if (e.ctrlKey && e.key === 'a') { e.preventDefault(); acts['dialog.swap']('path'); }
    });
  },
  open(d) { $('input', d).value = ''; renderProjects(''); },
};
function renderProjects(q) {
  const l = clear($('[data-slot="projects"]')), f = norm(q);
  for (const p of S.projects.filter((x) => !f || norm(x.name + x.path).includes(f))) l.append(h('div', { 'data-role': 'row' },
    h('button', { type: 'button', 'data-role': 'row-main', 'data-act': 'project.use', 'data-arg': p.id, 'data-fn': 'SH-15' }, h('span', { 'data-role': 't', text: p.name }), h('span', { 'data-role': 'm', text: p.path })),
    h('span', { 'data-role': 'row-actions' }, btn('✎', 'project.rename', p.id, { 'data-fn': 'DI-03', 'aria-label': `Renombrar ${p.name}` }), btn('✕', 'project.remove', p.id, { 'data-fn': 'DI-04', 'aria-label': `Quitar ${p.name}` }))));
  if (!l.children.length) l.append(h('p', { 'data-role': 'empty', text: 'Sin resultados' }));
}
acts['projects.filter'] = (v) => renderProjects(v);
acts['dialog.swap'] = (name) => { closeAllDialogs(); openDialog(name); };
acts['project.use'] = (id) => { const p = S.projects.find((x) => x.id === id); closeAllDialogs(); S.fold[id] = false; const s = SESSIONS.find((x) => x.open && x.project === p.name); if (s) acts['session.select'](s.id); else toast(`Proyecto activo: ${p.name} (sin sesiones)`); renderTree(); };
acts['project.rename'] = (id) => { closeAllDialogs(); openDialog('rename', { kind: 'project', id }); };
acts['project.remove'] = (id) => {
  const i = S.projects.findIndex((x) => x.id === id), [p] = S.projects.splice(i, 1); renderProjects($('dialog[data-dialog="projects"] input').value); renderTree();
  toast(`Proyecto «${p.name}» quitado de la lista`, { undo: () => { S.projects.splice(i, 0, p); renderProjects(''); renderTree(); } });
};

/* Ruta (DI-07..09) */
const listDir = (p) => ['proyecto-a', 'proyecto-b', 'notas', 'scripts'].map((n) => n);
dialogs.path = {
  title: 'Añadir carpeta como proyecto',
  build(b) {
    b.append(field('Ruta', input({ 'data-oninput': 'path.type', value: '~/trabajo/', autofocus: true, 'data-fn': 'DI-07', 'data-slot': 'path-input' })), h('div', { 'data-role': 'list', 'data-slot': 'path-list' }),
      actions(btn('Carpeta de Windows', 'path.windows', null, { 'data-fn': 'DI-09' }), h('span', { 'data-spacer': '' }), btn('Cancelar', 'dialog.close'), btn('Añadir', 'path.add', null, { 'data-variant': 'primary', 'data-default': '', 'data-fn': 'DI-08' })));
  },
  open(d) { $('[data-slot="path-input"]', d).value = '~/trabajo/'; renderPath('~/trabajo/'); },
};
function renderPath(p) {
  const l = clear($('[data-slot="path-list"]'));
  l.append(btn('↑ ..', 'path.go', p.replace(/[^/]+\/?$/, '') || '~/', { 'data-role': 'row-main' }));
  for (const n of listDir(p)) l.append(btn(`▸ ${n}/`, 'path.go', p.replace(/\/?$/, '/') + n + '/', { 'data-role': 'row-main', 'data-fn': 'DI-07' }));
}
acts['path.type'] = (v) => renderPath(v);
acts['path.go'] = (p) => { $('[data-slot="path-input"]').value = p; renderPath(p); };
acts['path.windows'] = () => acts['path.go']('/mnt/c/Users/wiwo/Documents/');
acts['path.add'] = () => {
  const v = $('[data-slot="path-input"]').value.trim(); if (!v) { toast('Escribe una ruta', { tone: 'error' }); return; }
  const name = v.replace(/\/$/, '').split('/').pop() || 'carpeta'; S.projects.push({ id: uid(), name, path: v }); closeAllDialogs(); renderTree(); toast(`Proyecto «${name}» añadido`);
};

/* GitHub (DI-10..14) */
dialogs.github = {
  title: 'Clonar repositorio de GitHub',
  build(b) {
    b.append(field('Repositorio o URL', input({ placeholder: 'owner/repo o https://github.com/owner/repo', 'data-slot': 'gh-repo', 'data-fn': 'DI-10', autofocus: true })), field('Destino', input({ value: '~/trabajo', 'data-slot': 'gh-dest', 'data-fn': 'DI-11' })),
      h('p', { 'data-slot': 'gh-result', role: 'status', hidden: true }), h('div', { 'data-slot': 'gh-retry', hidden: true }, btn('Reintentar registro', 'github.retry', null, { 'data-fn': 'DI-13' })),
      actions(btn('Cancelar', 'dialog.close', null, { 'data-fn': 'DI-14' }), btn('Clonar', 'github.clone', null, { 'data-variant': 'primary', 'data-default': '', 'data-fn': 'DI-12' })));
  },
  open(d) { $('[data-slot="gh-repo"]', d).value = ''; $('[data-slot="gh-result"]', d).hidden = true; $('[data-slot="gh-retry"]', d).hidden = true; },
};
acts['github.clone'] = () => {
  const r = $('[data-slot="gh-repo"]').value.trim(), out = $('[data-slot="gh-result"]');
  out.hidden = false;
  if (!/^([\w.-]+\/[\w.-]+|https?:\/\/github\.com\/[\w.-]+\/[\w.-]+)$/.test(r)) { out.textContent = 'Formato no válido. Usa owner/repo o la URL de GitHub.'; return; }
  out.textContent = 'Clonando…'; setTimeout(() => { out.textContent = 'Clonado, pero no se pudo registrar el proyecto.'; $('[data-slot="gh-retry"]').hidden = false; }, 400);
};
acts['github.retry'] = () => { const r = $('[data-slot="gh-repo"]').value.trim().split('/').pop(); S.projects.push({ id: uid(), name: r, path: `${$('[data-slot="gh-dest"]').value}/${r}` }); closeAllDialogs(); renderTree(); toast(`Proyecto «${r}» registrado`); };

/* Renombrar (DI-20) */
dialogs.rename = {
  title: 'Renombrar',
  build(b) { b.append(field('Nombre', input({ 'data-slot': 'rn', autofocus: true, 'data-fn': 'DI-20' })), h('small', { 'data-slot': 'rn-err', role: 'alert' }), actions(btn('Cancelar', 'dialog.close'), btn('Guardar', 'rename.save', null, { 'data-variant': 'primary', 'data-default': '', 'data-fn': 'DI-20' }))); },
  open(d, ctx) { if (!ctx.id) { ctx.kind = 'session'; ctx.id = S.sel; } const o = ctx.kind === 'session' ? sessionOf(ctx.id) : S.projects.find((p) => p.id === ctx.id); setTitle(d, ctx.kind === 'session' ? 'Renombrar sesión' : 'Renombrar proyecto'); const i = $('[data-slot="rn"]', d); i.value = o.title ?? o.name; $('[data-slot="rn-err"]', d).textContent = ''; setTimeout(() => i.select(), 0); },
};
acts['rename.save'] = (_, el) => {
  const d = el.closest('dialog'), v = $('[data-slot="rn"]', d).value.trim(), c = d.ctx;
  if (!v) { $('[data-slot="rn-err"]', d).textContent = 'El nombre no puede estar vacío'; return; }
  if (c.kind === 'session') sessionOf(c.id).title = v; else { const p = S.projects.find((x) => x.id === c.id), old = p.name; p.name = v; SESSIONS.filter((s) => s.project === old).forEach((s) => { s.project = v; }); }
  d.close(); applyState(); toast(`Renombrado a «${v}»`);
};

/* Cierre en 4 niveles (DI-21..25) */
dialogs.close = {
  title: 'Cerrar sesión',
  build(b) {
    const lvl = (act, t, d, fn, o) => h('div', { 'data-role': 'row' }, h('div', null, h('b', { text: t }), h('small', { text: d })), btn(t.split(' ')[0], act.split('|')[0], act.split('|')[1], { 'data-fn': fn, ...o }));
    b.append(h('p', { 'data-bind': 'close-name' }),
      lvl('close.do|hide', 'Ocultar pestaña', 'La sesión sigue viva; solo desaparece de las recientes.', 'DI-22'),
      lvl('close.do|stop', 'Cerrar sesión', 'Detiene el agente y la deja en Archivadas.', 'DI-23'),
      lvl('close.do|forget', 'Eliminar de DeskPilot', 'Quita la sesión de la app; el historial del agente permanece en disco.', 'DI-24', { 'data-variant': 'danger' }),
      h('div', { 'data-role': 'row', 'data-fn': 'DI-25' }, h('div', null, h('b', { text: 'Eliminar definitivamente' }), h('small', { text: 'Borra también el historial del disco. No se puede deshacer. Escribe el nombre de la sesión:' }), input({ 'data-oninput': 'close.type', 'data-slot': 'close-type', 'aria-label': 'Nombre de la sesión para confirmar' })), btn('Eliminar', 'close.do', 'wipe', { 'data-variant': 'danger', disabled: true, 'data-slot': 'close-wipe', 'data-fn': 'DI-25' })),
      actions(btn('Cancelar', 'dialog.close', null, { 'data-fn': 'DI-21', autofocus: true })));
  },
  open(d, ctx) { ctx.id ||= S.sel; const s = sessionOf(ctx.id); $('[data-bind="close-name"]', d).textContent = `«${s.title}» en ${s.project}${s.status === 'busy' ? ' · el agente está trabajando' : ''}`; $('[data-slot="close-type"]', d).value = ''; $('[data-slot="close-wipe"]', d).disabled = true; },
};
acts['close.type'] = (v, el) => { const d = el.closest('dialog'); $('[data-slot="close-wipe"]', d).disabled = v.trim() !== sessionOf(d.ctx.id).title; };
acts['close.do'] = (lvl, el) => {
  const d = el.closest('dialog'), s = sessionOf(d.ctx.id); d.close();
  if (lvl === 'hide') { acts['session.hide'](s.id); toast(`«${s.title}» oculta de las recientes`); return; }
  if (lvl === 'stop') { s.open = false; s.status = 'idle'; s.meta = 'Cerrada · ahora'; } else { SESSIONS.splice(SESSIONS.indexOf(s), 1); }
  if (S.sel === s.id) { S.sel = SESSIONS.find((x) => x.open)?.id ?? S.sel; setSt(cur().st); } else applyState();
  toast(lvl === 'stop' ? `«${s.title}» cerrada` : lvl === 'forget' ? `«${s.title}» eliminada de DeskPilot` : `«${s.title}» eliminada definitivamente`, lvl === 'forget' ? { undo: () => { SESSIONS.push(s); applyState(); } } : {});
};

/* Salir (DI-26/27) */
dialogs.quit = {
  title: '¿Salir de DeskPilot?',
  build(b) { b.append(h('p', { text: 'Hay 3 sesiones trabajando y 1 misión en ejecución. Seguirán en el servicio local.' }), actions(btn('Cancelar', 'dialog.close', null, { 'data-fn': 'DI-27', autofocus: true }), btn('Salir', 'app.quit-now', null, { 'data-variant': 'danger', 'data-fn': 'DI-26' }))); },
};
acts['app.quit-now'] = () => { closeAllDialogs(); toast('Saliendo de la aplicación (simulado)'); };

/* Lanzador de análisis (AN-01..09) */
const LENSES = { Mejoras: ['Visual', 'Funcional', 'Estructural', 'Rendimiento'], 'Auditoría': ['Seguridad', 'Dependencias', 'Permisos'], General: ['Todo el repo'], Funcional: ['Flujos', 'Estados', 'Errores'], Proyecto: ['Arquitectura', 'Deuda técnica'], Sistema: ['Config de agentes', 'Hooks', 'MCP'] };
dialogs.analysis = {
  title: 'Buscar mejoras o auditar', wide: true,
  build(b) {
    b.append(field('Proyecto', select(projectOpts(), null, { 'data-fn': 'AN-01' })), field('Tipo', select(Object.keys(LENSES), 'Mejoras', { 'data-onchange': 'analysis.type', 'data-fn': 'AN-02' })),
      field('Ámbito', select(['Todo el proyecto', 'Carpeta concreta…', 'Cambios sin commitear'], null, { 'data-fn': 'AN-03' })), field('Objetivo', h('textarea', { rows: 3, placeholder: 'Qué quieres que revise el equipo', 'data-fn': 'AN-04' })),
      h('div', { 'data-role': 'field' }, h('span', { 'data-role': 'label', text: 'Profundidad' }), seg('analysis.depth', [['rapida', 'Rápida', 'AN-05'], ['exhaustivo', 'Exhaustivo', 'AN-06']], 'rapida')),
      h('fieldset', { 'data-fn': 'AN-07' }, h('legend', { text: 'Lentes y frentes' }), h('div', { 'data-slot': 'lenses' })),
      actions(btn('Cancelar', 'dialog.close', null, { 'data-fn': 'AN-09' }), btn('Lanzar análisis', 'analysis.go', null, { 'data-variant': 'primary', 'data-fn': 'AN-08' })));
  },
  open(d) { acts['analysis.type']('Mejoras'); },
};
acts['analysis.type'] = (t) => { const s = clear($('[data-slot="lenses"]')); for (const l of LENSES[t]) s.append(h('label', { 'data-role': 'opt' }, h('input', { type: 'checkbox', checked: true }), l)); };
acts['analysis.depth'] = () => {};
acts['analysis.go'] = (_, el) => { const d = el.closest('dialog'); const n = $$('[data-slot="lenses"] input:checked', d).length; if (!n) { toast('Elige al menos una lente', { tone: 'error' }); return; } d.close(); toast(`Análisis lanzado con ${n} lentes`); };

/* Motivo de denegación (CT-32) */
dialogs.deny = {
  title: 'Motivo',
  build(b) {
    b.append(h('p', { 'data-bind': 'deny-sub' }), field('Motivo', h('textarea', { rows: 4, 'data-slot': 'deny-text', autofocus: true, placeholder: 'Se lo diremos al agente' })), h('small', { 'data-slot': 'deny-err', role: 'alert' }),
      actions(btn('Volver', 'dialog.close', null, { 'data-fn': 'CT-32' }), btn('Denegar', 'deny.send', 'perm', { 'data-mode': 'perm', 'data-variant': 'danger', 'data-default': '', 'data-fn': 'CT-32' }), btn('Pedir cambios', 'deny.send', 'plan', { 'data-mode': 'plan', 'data-variant': 'primary', 'data-default': '', 'data-fn': 'CT-32' }), kbd('Ctrl Enter')));
  },
  open(d, ctx) {
    setTitle(d, ctx.mode === 'plan' ? 'Pedir cambios al plan' : 'Denegar con motivo');
    $('[data-bind="deny-sub"]', d).textContent = ctx.mode === 'plan' ? 'El agente replanificará con tus comentarios.' : 'Bash: npm run build --prefix crates/desktop-tauri/ui';
    $$('[data-mode]', d).forEach((x) => { x.hidden = x.dataset.mode !== ctx.mode; }); $('[data-slot="deny-text"]', d).value = ''; $('[data-slot="deny-err"]', d).textContent = '';
  },
};
acts['deny.send'] = (mode, el) => {
  const d = el.closest('dialog'), t = $('[data-slot="deny-text"]', d).value.trim();
  if (mode === 'plan' && !t) { $('[data-slot="deny-err"]', d).textContent = 'Indica qué cambios quieres'; return; }
  if (d.ctx.then) { const then = d.ctx.then; d.close(); then(t); return; }
  d.close(); resolve(mode === 'plan' ? 'Cambios pedidos al plan' : `Denegado${t ? `: ${t}` : ''}`);
};

/* Exportar (CH-09) */
dialogs.export = {
  title: 'Exportar conversación a Markdown',
  build(b) { b.append(field('Destino', input({ value: '~/Descargas/revamp-ui-clasica.md', 'data-fn': 'CH-09' })), h('label', { 'data-role': 'opt' }, h('input', { type: 'checkbox', checked: true }), 'Incluir herramientas'), h('label', { 'data-role': 'opt' }, h('input', { type: 'checkbox' }), 'Incluir pensamiento'), actions(btn('Cancelar', 'dialog.close'), btn('Copiar', 'export.copy'), btn('Exportar', 'export.go', null, { 'data-variant': 'primary', 'data-default': '' }))); },
};
acts['export.go'] = (_, el) => { el.closest('dialog').close(); toast('Conversación exportada a ~/Descargas/revamp-ui-clasica.md'); };
acts['export.copy'] = (_, el) => { copyText(MSGS.map((m) => m[1] || m[2]).join('\n\n')); el.closest('dialog').close(); toast('Markdown copiado'); };

/* Worktrees (PA-08, PA-23, PA-25) */
dialogs.worktrees = {
  title: 'Worktrees', wide: true,
  build(b, d) {
    b.append(h('div', { 'data-role': 'list', 'data-slot': 'wt' }), actions(btn('Releer', 'worktrees.reread', null, { 'data-fn': 'PA-23' }), kbd('r'), h('span', { 'data-spacer': '' }), btn('Cerrar', 'dialog.close')));
    d.addEventListener('keydown', (e) => { if (e.key === 'r' && !e.ctrlKey && !e.target.matches('input')) acts['worktrees.reread'](); });
  },
  open() { renderWorktrees(); },
};
function renderWorktrees() {
  const l = clear($('[data-slot="wt"]'));
  for (const w of WORKTREES) l.append(h('div', { 'data-role': 'row' }, h('span', { 'data-role': 't', text: (w.cur ? '▶ ' : '') + w.name }), h('small', { text: w.note }), !w.cur && btn('Limpiar', 'worktrees.clean', w.name, { 'data-confirm': `¿Limpiar el worktree ${w.name}?`, 'data-body': 'Se eliminarán los cambios sin commitear.', 'data-variant': 'danger', 'data-ok': 'Limpiar', 'data-fn': 'PA-08' })));
}
acts['worktrees.reread'] = () => { renderWorktrees(); toast('Worktrees releídos'); };
acts['worktrees.clean'] = (n) => { WORKTREES.splice(WORKTREES.findIndex((w) => w.name === n), 1); renderWorktrees(); toast(`Worktree ${n} limpiado`); };

/* Historial del swarm (BT-11, PA-21, PA-22, PA-24) e inspector de subagente (CT-11, BT-12, PA-10) */
const ROUNDS = [{ n: 1, agents: ['visual-ux', 'funcional', 'estructural'] }, { n: 2, agents: ['accesibilidad', 'rendimiento'] }, { n: 3, agents: ['consolidador'] }];
dialogs.swarm = {
  title: 'Historial del swarm', wide: true,
  build(b) { b.append(h('div', { 'data-slot': 'sw-rounds', 'data-role': 'list' }), h('div', { 'data-slot': 'sw-round', hidden: true }), actions(btn('Cerrar', 'dialog.close'))); },
  open() { acts['swarm.rounds'](); },
};
acts['swarm.rounds'] = () => {
  $('[data-slot="sw-round"]').hidden = true; const l = $('[data-slot="sw-rounds"]'); l.hidden = false; clear(l);
  for (const r of ROUNDS) l.append(h('div', { 'data-role': 'row' }, h('span', { 'data-role': 't', text: `Ronda ${r.n}` }), h('small', { text: r.agents.join(' · ') }), btn('Ver ronda', 'swarm.round', r.n, { 'data-compact': '' })));
};
acts['swarm.round'] = (n) => {
  $('[data-slot="sw-rounds"]').hidden = true; const r = $('[data-slot="sw-round"]'); r.hidden = false; clear(r);
  r.append(btn('← Volver a rondas', 'swarm.rounds', null, { 'data-fn': 'PA-21' }), h('h3', { text: `Ronda ${n}` }), ...ROUNDS[n - 1].agents.map((a) => h('div', { 'data-role': 'row' }, stIcon('idle'), h('span', { 'data-role': 't', text: a }), btn('Inspeccionar', 'sub.inspect', 'a1', { 'data-fn': 'PA-22', 'data-compact': '' }))));
};
dialogs.subagent = {
  title: 'Subagente', wide: true,
  build(b) { b.append(h('p', { 'data-bind': 'sa-sub' }), card('Encargo', h('p', { text: 'Audita la distribución del árbol y las pestañas; propone mejoras con evidencia archivo:línea.' })), card('Actividad', h('pre', { text: 'Read Tree.svelte\nBash rg -n "Row" Tree.svelte\nRead Tabs.svelte\nResultado: 6 hallazgos' })), actions(btn('Cerrar', 'dialog.close'))); },
  open(d, ctx) { const a = SUBS.find((x) => x.id === ctx.id) || SUBS[0]; setTitle(d, `Subagente · ${a.name}`); $('[data-bind="sa-sub"]', d).textContent = `${a.task} · ${a.t}`; },
};

/* Paleta de comandos (PL-01..04, AV-06) */
const P = { items: [], idx: 0 };
dialogs.palette = {
  title: 'Paleta de comandos', bare: true,
  build(b) {
    b.append(h('input', { type: 'text', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'pal-list', 'aria-label': 'Buscar comando', placeholder: 'Buscar comando…', 'data-oninput': 'pal.filter', 'data-fn': 'PL-01', autofocus: true }),
      h('div', { 'data-role': 'banner', 'data-tone': 'error', 'data-slot': 'pal-err', role: 'alert', hidden: true }, h('span', { 'data-slot': 'pal-err-t' }), btn('✕', 'pal.err-close', null, { 'data-fn': 'AV-06', 'aria-label': 'Cerrar error' })),
      h('div', { id: 'pal-list', role: 'listbox', 'data-role': 'list', 'data-fn': 'PL-02' }), h('small', { 'data-fn': 'PL-04', text: '↑ ↓ navegan · Inicio/Fin · Enter ejecuta · Esc cierra' }));
    b.closest('dialog').addEventListener('keydown', (e) => {
      if (!e.target.matches('input')) return;
      const n = P.items.length; if (!n) return;
      const k = { ArrowDown: () => (P.idx + 1) % n, ArrowUp: () => (P.idx - 1 + n) % n, Home: () => 0, End: () => n - 1 }[e.key];
      if (k) { e.preventDefault(); P.idx = k(); renderPalette(); } else if (e.key === 'Enter') { e.preventDefault(); runCommand(P.items[P.idx]); }
    });
  },
  open(d) { $('input', d).value = ''; $('[data-slot="pal-err"]', d).hidden = true; filterPalette(''); },
};
function filterPalette(q) { const f = norm(q); P.items = commands.filter((c) => !f || norm(c.label + ' ' + c.id).includes(f)); P.idx = 0; renderPalette(); }
function renderPalette() {
  const l = clear($('#pal-list'));
  P.items.forEach((c, i) => l.append(h('button', { type: 'button', role: 'option', 'aria-selected': String(i === P.idx), 'data-act': 'pal.run', 'data-arg': c.id, 'data-fn': `PL-03 ${c.fn || ''}`.trim() }, h('span', { text: c.label }), c.keys && kbd(c.keys.replace(/\+/g, ' ')))));
  $('#pal-list [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  if (!P.items.length) l.append(h('p', { 'data-role': 'empty', text: 'Ningún comando coincide' }));
}
/** Ejecuta un comando; si su precondición falla muestra el error en la paleta (AV-06). */
function runCommand(c, fromKey) {
  if (c.when && !c.when()) {
    if (fromKey) { toast(c.why || 'Comando no disponible ahora'); return; }
    const d = $('dialog[data-dialog="palette"]'); $('[data-slot="pal-err-t"]', d).textContent = c.why || 'Comando no disponible ahora'; $('[data-slot="pal-err"]', d).hidden = false; return;
  }
  closeAllDialogs(); if (c.chat && S.view !== 'chat') go('chat');
  acts[c.act](c.arg);
}
acts['palette.open'] = () => openDialog('palette');
acts['palette.toggle'] = () => { const d = $('dialog[data-dialog="palette"]'); if (d.open) d.close(); else openDialog('palette'); };
acts['pal.filter'] = (v) => filterPalette(v);
acts['pal.run'] = (id) => runCommand(commands.find((c) => c.id === id));
acts['pal.err-close'] = (_, el) => { el.closest('[data-slot="pal-err"]').hidden = true; };

/* Enter / Ctrl+Enter en diálogos activa el botón `data-default` visible */
document.addEventListener('keydown', (e) => {
  const d = e.target.closest?.('dialog'); if (!d || d.dataset.dialog === 'palette' || d.dataset.dialog === 'projects') return;
  const ok = e.target.matches('textarea') ? e.ctrlKey && e.key === 'Enter' : e.key === 'Enter' && e.target.matches('input[type=text]');
  if (!ok) return; const def = $$('[data-default]', d).find((x) => !x.hidden && !x.disabled); if (def) { e.preventDefault(); def.click(); }
});
/* ───────────────────────── Vistas ───────────────────────── */
const viewHead = (title, ...kids) => h('header', { 'data-role': 'viewhead' }, h('h2', { text: title }), h('span', { 'data-spacer': '' }), ...kids);
const viewBody = (...kids) => h('div', { 'data-role': 'viewbody' }, ...kids);
const chk = (label, attrs) => h('label', { 'data-role': 'opt' }, h('input', { type: 'checkbox', ...attrs }), label);
const sw = (label, attrs) => h('label', { 'data-role': 'opt' }, h('input', { type: 'checkbox', role: 'switch', ...attrs }), label);

/* ── Historial (CV-01..06) ── */
const CONV = { q: '', status: 'all', msgs: false };
const OLD = [{ id: 'o1', title: 'Rediseño de la landing', project: 'wiwo.center', agent: 'claude', open: false, meta: 'Cerrada · hace 2 sem', snippet: 'la tipografía del hero' }, { id: 'o2', title: 'Fix timeout de pagos', project: 'chizpa', agent: 'codex', open: false, meta: 'Cerrada · hace 3 sem', snippet: 'timeout de 30 s en el webhook' }];
views.conv = (v) => {
  v.append(viewHead('Historial de conversaciones'), viewBody(
    h('div', { 'data-role': 'toolbar' }, input({ 'data-oninput': 'conv.q', placeholder: 'Buscar por nombre, proyecto o agente', 'aria-label': 'Buscar conversaciones', 'data-fn': 'CV-01' }),
      h('span', { 'data-fn': 'CV-02' }, seg('conv.status', [['all', 'Todas'], ['open', 'Abiertas'], ['closed', 'Cerradas']], 'all')),
      h('span', { 'data-fn': 'CV-03' }, chk('Buscar también en mensajes', { 'data-onchange': 'conv.msgs' }))),
    h('div', { 'data-role': 'list', 'data-slot': 'conv' })));
  renderConv();
};
function renderConv() {
  const l = clear($('[data-slot="conv"]')), f = norm(CONV.q);
  const all = [...SESSIONS, ...OLD].filter((s) => (CONV.status === 'all' || (CONV.status === 'open') === s.open) && (!f || norm(`${s.title} ${s.project} ${s.agent}`).includes(f) || (CONV.msgs && norm(s.snippet || 'arreglar revamp composer').includes(f))));
  for (const s of all) l.append(h('div', { 'data-role': 'row', 'data-status': s.open ? 'busy' : 'idle' }, stIcon(s.open ? 'busy' : 'idle'), h('span', { 'data-role': 't', text: s.title }), chip(s.agent), h('span', { 'data-role': 'm', text: `${s.project} · ${s.meta}` }),
    h('span', { 'data-role': 'row-actions' }, btn('Abrir', 'conv.open', s.id, { 'data-fn': 'CV-04' }), btn('Renombrar', 'conv.rename', s.id, { 'data-fn': 'CV-05' }), btn(s.open ? 'Cerrar' : 'Eliminar', 'conv.close', s.id, { 'data-fn': 'CV-06', 'data-variant': 'danger' }))));
  if (!all.length) l.append(h('p', { 'data-role': 'empty', text: 'Ninguna conversación coincide' }));
}
acts['conv.q'] = (v) => { CONV.q = v; renderConv(); };
acts['conv.status'] = (v) => { CONV.status = v; renderConv(); };
acts['conv.msgs'] = (v) => { CONV.msgs = v; renderConv(); };
acts['conv.open'] = (id) => { const s = sessionOf(id); if (!s) { toast('Conversación archivada abierta (simulado)'); go('chat'); return; } s.open = true; acts['session.select'](id); };
acts['conv.rename'] = (id) => { if (sessionOf(id)) openDialog('rename', { kind: 'session', id }); else toast('Renombrar archivada (simulado)'); };
acts['conv.close'] = (id) => { if (sessionOf(id)) openDialog('close', { id }); else toast('Eliminar archivada (simulado)'); };

/* ── Uso (US-01, US-02) ── */
const USAGE = [['Claude', [['5 h', 31, 40, 'Renueva en 2 h 10 min'], ['Semana', 42, 55, 'Renueva en 3 d 14 h · bajo ritmo']], [3, 5, 4, 8, 7, 9, 12]], ['Codex', [['5 h', 72, 50, 'Renueva en 40 min · sobre ritmo'], ['Semana', 61, 55, 'Renueva en 5 d']], [6, 9, 12, 10, 14, 15, 13]], ['Cursor', null, []]];
const svgEl = (t, a) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
function sparkline(pts) { const s = svgEl('svg', { viewBox: '0 0 100 24', 'data-role': 'spark', role: 'img', 'aria-label': 'Consumo de los últimos 7 días' }); const max = Math.max(...pts); s.append(svgEl('polyline', { points: pts.map((p, i) => `${(i * 100) / (pts.length - 1)},${24 - (p / max) * 22}`).join(' '), fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5 })); return s; }
views.uso = (v) => {
  v.append(viewHead('Uso por agente'), viewBody(h('div', { 'data-role': 'grid' }, USAGE.map(([name, wins, spark]) => h('section', { 'data-role': 'card', 'data-fn': 'US-01' }, h('h5', { text: name }),
    wins ? [...wins.map(([l, pct, pace, note]) => h('div', { 'data-role': 'meter', 'data-over': String(pct > pace) }, h('div', null, h('span', { text: l }), h('b', { text: `${pct} %` })),
      h('div', { 'data-role': 'gauge', 'data-fn': 'US-02' }, h('progress', { max: 100, value: pct, 'aria-label': `${name} ${l}` }), h('i', { 'data-role': 'pace', style: `inset-inline-start:${pace}%`, title: `Ritmo esperado ${pace} %` })), h('small', { text: `${note} · umbral 90 %` }))), h('div', { 'data-fn': 'US-02' }, sparkline(spark))]
      : h('p', { 'data-role': 'note', text: 'Sin ventana configurada (cursor_window = 0): no se muestra porcentaje.' }))))));
};

/* ── Misiones (MI) y Equipos (EQ) ── */
const EVENTS = [['coordinador', 'Plan aprobado'], ['Codex', 'Inicia «Piel CRT»'], ['Codex', 'Bash: npm test', true], ['Claude', 'Inventario de huecos listo'], ['Codex', 'Piel TUI falló: 2 tests', true]];
const M = () => MISSIONS.find((m) => m.id === S.mission), T = () => TASKS.find((t) => t.id === S.task);
const TS = { done: 'Hecha', running: 'En curso', failed: 'Falló', pending: 'Pendiente' };
const tstatus = { done: 'idle', running: 'busy', failed: 'err', pending: 'idle' };
const MS = { running: 'Ejecutando', approval: 'Esperando aprobación del plan', stuck: 'Atascada', done: 'Lista para aceptar', paused: 'Pausada', closed: 'Cerrada', cancelled: 'Cancelada' };
views.mis = (v) => {
  v.append(
    h('section', { 'data-sub': 'overview' }, viewHead('Misiones', btn('Equipos', 'sub.go', 'mis:teams', { 'data-fn': 'MI-04' }), kbd('E'), btn('Nueva misión', 'mission.new', null, { 'data-variant': 'primary', 'data-fn': 'MI-05' }), kbd('N')), viewBody(h('table', { 'data-role': 'table' }, h('thead', null, h('tr', null, ['Misión', 'Equipo', 'Estado', 'Progreso', 'Actividad'].map((c) => h('th', { text: c })))), h('tbody', { 'data-slot': 'mis-rows' })))),
    h('section', { 'data-sub': 'detail', hidden: true }), h('section', { 'data-sub': 'form', hidden: true }), h('section', { 'data-sub': 'teams', hidden: true }), h('section', { 'data-sub': 'team-edit', hidden: true }));
  renderMissionRows(); renderMission(); renderMissionForm(); renderTeams(); renderTeamEdit();
};
function renderMissionRows() {
  const tb = clear($('[data-slot="mis-rows"]'));
  for (const m of MISSIONS) tb.append(h('tr', null, h('td', null, btn(m.title, 'mission.open', m.id, { 'data-fn': 'MI-06', 'data-variant': 'link' })), h('td', { text: m.team }), h('td', null, chip(MS[m.state], ['approval', 'stuck'].includes(m.state) ? 'solid' : '')), h('td', { text: m.progress }), h('td', { text: m.when })));
}
acts['mission.open'] = (id) => { S.mission = id; S.task = TASKS[1].id; S.art = null; S.report = false; renderMission(); go('mis', 'detail'); };
acts['mission.back'] = () => subview('mis', 'overview');
acts['mission.new'] = () => { renderMissionForm(); go('mis', 'form'); };
const setMState = (st, msg) => { M().state = st; renderMission(); renderMissionRows(); renderTree(); if (msg) toast(msg); };
acts['mission.resume'] = () => setMState('running', 'Misión reanudada');
acts['mission.pause'] = () => setMState('paused', 'Misión en pausa');
acts['mission.cancel'] = () => { setMState('cancelled', 'Misión cancelada'); subview('mis', 'overview'); };
acts['mission.plan'] = () => { tabTo('[data-slot="mis-side"]', 'plan'); };
acts['mission.approve'] = () => setMState('running', 'Plan aprobado: la misión arranca');
acts['mission.replan'] = () => openDialog('deny', { mode: 'plan', then: (t) => setMState('approval', `Cambios pedidos al coordinador${t ? `: ${t}` : ''}`) });
acts['mission.accept'] = () => { setMState('closed', 'Misión aceptada y cerrada'); subview('mis', 'overview'); };
acts['mission.coord'] = () => { const t = $('[data-slot="followup"]'); t.focus(); };
acts['mission.followup'] = () => { const t = $('[data-slot="followup"]'); if (!t.value.trim()) { toast('Escribe el texto para el coordinador', { tone: 'error' }); return; } EVENTS.push(['tú', t.value.trim()]); t.value = ''; renderMission(); toast('Mensaje enviado al coordinador'); };
acts['mission.pane'] = (p) => { $('[data-slot="mis-split"]').dataset.pane = p; };
acts['events.tools'] = (v) => { S.showTools = v; $$('[data-tool]', $('[data-slot="mis-side"]')).forEach((e) => { e.hidden = !v; }); };
acts['task.select'] = (id) => { S.task = id; S.art = null; renderMission(); tabTo('[data-slot="mis-side"]', 'tarea'); };
acts['art.open'] = (n) => { S.art = n; renderMission(); tabTo('[data-slot="mis-side"]', 'tarea'); };
acts['art.back'] = () => { S.art = null; renderMission(); tabTo('[data-slot="mis-side"]', 'tarea'); };
acts['report.open'] = () => { S.report = true; renderMission(); };
acts['report.close'] = () => { S.report = false; renderMission(); };
acts['task.act'] = (verb, el) => {
  const t = T(), msg = { retry: 'Reintentando', 'retry-note': 'Reintentando con indicaciones', 'retry-new': 'Reintentando en una sesión nueva', 'change-agent': `Reintentando con ${$('[data-slot="agent-sel"]')?.value ?? 'otro agente'}`, done: 'Marcada como hecha', skip: 'Tarea saltada' }[verb];
  if (verb === 'done') t.status = 'done'; else if (verb === 'skip') t.status = 'done'; else t.status = 'running';
  if (M().state === 'stuck') M().state = 'running';
  renderMission(); renderMissionRows(); toast(`${t.title}: ${msg}`);
};
acts['task.session'] = () => { acts['session.select']('s1'); toast('Sesión de la tarea abierta'); };
acts['pending.answer'] = () => { const i = $('[data-slot="pend-ans"]'); if (!i.value.trim()) { toast('Escribe una respuesta', { tone: 'error' }); return; } M().pend = false; renderMission(); toast('Respuesta enviada a la tarea'); };
acts['pending.perm'] = (v) => { if (v === 'reason') { openDialog('deny', { mode: 'perm', then: (t) => { M().pend = false; renderMission(); toast(`Denegado con motivo: ${t}`); } }); return; } M().pend = false; renderMission(); toast(v === 'allow' ? 'Permitido' : 'Denegado'); };

/** Reconstruye el detalle de la misión activa: cabecera, bandas por estado, carriles y panel lateral. */
function renderMission() {
  const sec = $('[data-sub="detail"]', $('[data-view="mis"]')); if (!sec) return; clear(sec);
  const m = M(), t = T(), st = m.state;
  const bands = [];
  if (st === 'approval') bands.push(h('div', { 'data-role': 'band', 'data-fn': 'MI-11' }, h('b', { text: 'El coordinador propone un plan de 4 tareas.' }), h('span', { 'data-spacer': '' }), btn('Ver plan', 'mission.plan', null, { 'data-fn': 'MI-11' }), btn('Aprobar', 'mission.approve', null, { 'data-variant': 'primary', 'data-fn': 'MI-12' }), btn('Pedir cambios', 'mission.replan', null, { 'data-fn': 'MI-13' })));
  if (st === 'stuck') bands.push(h('div', { 'data-role': 'band', 'data-tone': 'error' }, h('b', { text: `Atascada: «${TASKS[2].title}» falló dos veces.` }), h('span', { 'data-spacer': '' }), btn('Reanudar', 'mission.resume', null, { 'data-fn': 'MI-08' }), btn('Reintentar tarea', 'task.act', 'retry', { 'data-fn': 'MI-32' }), btn('Saltar tarea', 'task.act', 'skip', { 'data-fn': 'MI-32', 'data-confirm': '¿Saltar la tarea atascada?', 'data-ok': 'Saltar' }), btn('Indicar al coordinador', 'mission.coord', null, { 'data-fn': 'MI-32' })));
  if (st === 'paused') bands.push(h('div', { 'data-role': 'band' }, h('b', { text: 'La misión está en pausa.' }), h('span', { 'data-spacer': '' }), btn('Reanudar', 'mission.resume', null, { 'data-variant': 'primary', 'data-fn': 'MI-08' })));
  if (st === 'running' || st === 'done') bands.push(h('div', { 'data-role': 'band' }, h('b', { text: st === 'done' ? 'Todas las tareas terminaron.' : `Ejecutando · ${m.progress} tareas` }), h('span', { 'data-spacer': '' }),
    st === 'done' && btn('Aceptar y cerrar', 'mission.accept', null, { 'data-variant': 'primary', 'data-fn': 'MI-14', 'data-confirm': '¿Aceptar y cerrar la misión?', 'data-body': 'Se archivarán tareas y artefactos.', 'data-ok': 'Aceptar' }), btn('Indicar al coordinador', 'mission.coord', null, { 'data-fn': 'MI-15' })));
  const pending = (m.pend !== false && st === 'running') ? h('div', { 'data-role': 'card', 'data-slot': 'pending' }, h('h5', { text: 'Pendiente de ti · Piel CRT' }), h('p', { text: '¿Uso el sprite grande o el pequeño para la mascota?' }),
    h('div', { 'data-role': 'toolbar' }, input({ 'data-slot': 'pend-ans', placeholder: 'Tu respuesta', 'aria-label': 'Respuesta a la tarea', 'data-fn': 'MI-33' }), btn('Responder', 'pending.answer', null, { 'data-fn': 'MI-33' })),
    h('div', { 'data-role': 'actions' }, h('small', { text: 'Permiso: Bash npm test' }), btn('Permitir', 'pending.perm', 'allow', { 'data-fn': 'MI-34' }), btn('Denegar', 'pending.perm', 'deny', { 'data-fn': 'MI-34' }), btn('Denegar con motivo…', 'pending.perm', 'reason', { 'data-fn': 'MI-34' }))) : null;
  const lanes = h('div', { 'data-role': 'lanes', 'data-fn': 'MI-20', role: 'group', 'aria-label': 'Carriles de tareas' }, ['Claude', 'Codex', 'Cursor'].map((a, ci) => h('div', { 'data-role': 'lane' }, h('h5', { text: a }), TASKS.filter((x) => x.agent === a).map((x, ri) => h('button', { type: 'button', 'data-role': 'taskchip', 'data-act': 'task.select', 'data-arg': x.id, 'data-fn': 'MI-21', 'data-status': tstatus[x.status], 'data-lane': ci, 'data-row': ri, 'aria-pressed': String(x.id === S.task) }, stIcon(tstatus[x.status]), h('span', { text: x.title }), chip(TS[x.status]))))));
  const taskPane = S.art
    ? h('div', null, btn('← Volver a la tarea', 'art.back', null, { 'data-fn': 'MI-24' }), h('h4', { text: S.art }), h('pre', { text: '# Artefacto simulado\n\nContenido del archivo generado por la tarea.' }))
    : h('div', null, h('h4', { text: t.title }), h('p', null, chip(TS[t.status]), ' ', t.agent),
      h('div', null, h('b', { text: 'Depende de: ' }), t.deps.length ? t.deps.map((d) => btn(TASKS.find((x) => x.id === d).title, 'task.select', d, { 'data-fn': 'MI-22', 'data-variant': 'link' })) : '—'),
      h('div', null, h('b', { text: 'Dependientes: ' }), TASKS.filter((x) => x.deps.includes(t.id)).map((d) => btn(d.title, 'task.select', d.id, { 'data-fn': 'MI-22', 'data-variant': 'link' }))),
      h('div', null, h('b', { text: 'Artefactos: ' }), t.arts.length ? t.arts.map((a) => btn(a, 'art.open', a, { 'data-fn': 'MI-23', 'data-variant': 'link' })) : '—'),
      h('div', { 'data-role': 'actions', 'data-fn': 'MI-25' }, btn('Reintentar', 'task.act', 'retry', { 'data-fn': 'MI-25' }), btn('Con indicaciones', 'task.act', 'retry-note', { 'data-fn': 'MI-26' }), btn('En sesión nueva', 'task.act', 'retry-new', { 'data-fn': 'MI-27' }),
        select(['Claude', 'Codex', 'Cursor'], t.agent, { 'data-slot': 'agent-sel', 'aria-label': 'Agente' }), btn('Cambiar agente y reintentar', 'task.act', 'change-agent', { 'data-fn': 'MI-28' }),
        btn('Marcar hecha', 'task.act', 'done', { 'data-fn': 'MI-29', 'data-confirm': '¿Marcar la tarea como hecha?', 'data-ok': 'Marcar' }), btn('Saltar', 'task.act', 'skip', { 'data-fn': 'MI-30', 'data-confirm': '¿Saltar esta tarea?', 'data-ok': 'Saltar' }), btn('Abrir sesión', 'task.session', null, { 'data-fn': 'MI-31' })));
  const side = h('div', { 'data-role': 'sidepane', 'data-slot': 'mis-side', 'data-tabgroup': '' },
    tabs([['eventos', 'Eventos', 'MI-18'], ['tarea', 'Tarea', 'MI-18'], ['plan', 'Plan', 'MI-18']], 'eventos'),
    h('div', { 'data-panel': 'eventos', role: 'tabpanel' }, chk('Mostrar herramientas', { 'data-onchange': 'events.tools', checked: !!S.showTools, 'data-fn': 'MI-19' }), h('ul', null, EVENTS.map(([w, x, tool]) => h('li', { 'data-tool': tool ? '' : null, hidden: tool && !S.showTools, text: `${w}: ${x}` })))),
    h('div', { 'data-panel': 'tarea', role: 'tabpanel', hidden: true }, taskPane),
    h('div', { 'data-panel': 'plan', role: 'tabpanel', hidden: true }, h('ol', null, TASKS.map((x) => h('li', { text: `${x.title} · ${x.agent}` })))));
  sec.append(viewHead(m.title, chip(MS[st], ['approval', 'stuck'].includes(st) ? 'solid' : ''),
    btn('Reanudar', 'mission.resume', null, { 'data-fn': 'MI-08', disabled: !['paused', 'stuck'].includes(st) }), btn('Pausar', 'mission.pause', null, { 'data-fn': 'MI-09', disabled: st !== 'running' }),
    btn('Cancelar', 'mission.cancel', null, { 'data-fn': 'MI-10', 'data-variant': 'danger', 'data-confirm': '¿Cancelar la misión?', 'data-body': 'Se detendrán las tareas en curso.', 'data-ok': 'Cancelar misión', disabled: ['done', 'closed', 'cancelled'].includes(st) })),
    h('div', { 'data-role': 'subbar' }, btn('← Misiones', 'mission.back', null, { 'data-fn': 'MI-07 MI-40' }), h('span', { 'data-spacer': '' }), h('span', { 'data-fn': 'MI-17' }, seg('mission.pane', [['lanes', 'Carriles'], ['side', 'Panel']], 'lanes'))), ...bands, pending,
    S.report ? h('div', { 'data-role': 'card' }, btn('← Volver', 'report.close', null), h('h4', { text: 'Informe completo' }), h('pre', { text: 'Resumen de la misión\n\n• Inventario completo\n• Pieles CRT y TUI en curso\n• Riesgos: 2 tests rotos' })) : h('div', { 'data-role': 'split', 'data-slot': 'mis-split', 'data-pane': 'lanes' }, lanes, side),
    h('div', { 'data-role': 'toolbar' }, btn('Ver informe completo', 'report.open', null, { 'data-fn': 'MI-35' }), h('textarea', { rows: 2, 'data-slot': 'followup', placeholder: 'Indica un cambio o seguimiento al coordinador', 'aria-label': 'Seguimiento', 'data-fn': 'MI-16' }), btn('Enviar', 'mission.followup', null, { 'data-fn': 'MI-16', 'data-variant': 'primary' })));
}
document.addEventListener('keydown', (e) => {
  const l = e.target.closest?.('[data-role="lanes"]'); if (!l || !e.key.startsWith('Arrow')) return;
  const c = e.target.closest('[data-role="taskchip"]'); if (!c) return; e.preventDefault();
  const ln = +c.dataset.lane, r = +c.dataset.row, d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  const at = (L, R) => $(`[data-lane="${L}"][data-row="${R}"]`, l);
  (at(ln + d[0], r + d[1]) || (d[0] && $$(`[data-lane="${ln + d[0]}"]`, l)[0]))?.focus();
});

/** Formulario de misión (MI-36..39). */
function renderMissionForm() {
  const sec = clear($('[data-sub="form"]', $('[data-view="mis"]')));
  sec.append(viewHead('Nueva misión', btn('← Misiones', 'mission.back')), viewBody(h('div', { 'data-role': 'form' },
    field('Equipo', h('span', null, select(TEAMS.map((t) => t.name), S.formTeam, { 'data-fn': 'MI-36' }), btn('Crear equipo…', 'team.new', null, { 'data-fn': 'MI-39' }))),
    field('Backend', select(['Claude', 'Codex', 'Cursor'], 'Claude', { 'data-fn': 'MI-37' })), field('Modelo', select(['Opus 5.5', 'Sonnet 5.5', 'GPT-5.5 Codex'], null, { 'data-fn': 'MI-37' })),
    field('Objetivo', h('textarea', { rows: 5, 'data-slot': 'goal', placeholder: 'Qué debe lograr el equipo', 'data-fn': 'MI-37' })), h('small', { 'data-slot': 'goal-err', role: 'alert' }),
    actions(btn('Cancelar', 'mission.back'), btn('Iniciar misión', 'mission.start', null, { 'data-variant': 'primary', 'data-fn': 'MI-38' })))));
}
acts['mission.start'] = () => {
  const g = $('[data-slot="goal"]').value.trim(); if (!g) { $('[data-slot="goal-err"]').textContent = 'Escribe el objetivo de la misión'; return; }
  MISSIONS.unshift({ id: uid(), title: g.slice(0, 40), state: 'approval', label: '', team: 'Equipo mejoras', progress: '0/3', when: 'ahora' }); renderMissionRows(); renderTree(); acts['mission.open'](MISSIONS[0].id); toast('Misión iniciada: el coordinador prepara el plan');
};

/** Lista de equipos (EQ-01..03) y editor (EQ-04..09). */
function renderTeams() {
  const sec = clear($('[data-sub="teams"]', $('[data-view="mis"]')));
  sec.append(viewHead('Equipos', btn('← Misiones', 'mission.back'), btn('Nuevo equipo', 'team.new', null, { 'data-variant': 'primary', 'data-fn': 'EQ-01' })), viewBody(h('div', { 'data-role': 'list' }, TEAMS.map((t) => h('div', { 'data-role': 'row' }, h('span', { 'data-role': 't', text: t.name }), h('small', { text: `${t.members.length} miembros` }), btn('Editar', 'team.edit', t.id, { 'data-fn': 'EQ-02' }), btn('Iniciar misión', 'team.start', t.id, { 'data-fn': 'EQ-03' }))))));
}
acts['team.new'] = () => { S.team = null; S.draft = { name: '', members: [{ n: '', b: 'Claude', p: '', m: 'Opus 5.5' }] }; renderTeamEdit(); go('mis', 'team-edit'); };
acts['team.edit'] = (id) => { S.team = id; const t = TEAMS.find((x) => x.id === id); S.draft = { name: t.name, members: t.members.map((x) => ({ ...x })) }; renderTeamEdit(); go('mis', 'team-edit'); };
acts['team.start'] = (id) => { S.formTeam = TEAMS.find((x) => x.id === id).name; renderMissionForm(); go('mis', 'form'); };
acts['team.menu'] = () => go('mis', 'teams');
acts['team.send'] = () => toast('Enviar al equipo: en escritorio solo es un aviso');
acts['team.field'] = (v, el) => { const d = S.draft; if (el.dataset.i == null) d.name = v; else d.members[+el.dataset.i][el.dataset.k] = v; };
acts['team.add'] = () => { S.draft.members.push({ n: '', b: 'Claude', p: '', m: 'Opus 5.5' }); renderTeamEdit(); };
acts['team.rm'] = (i) => { S.draft.members.splice(+i, 1); renderTeamEdit(); };
acts['team.save'] = () => {
  const d = S.draft; if (!d.name.trim() || d.members.some((m) => !m.n.trim())) { $('[data-slot="team-err"]').textContent = 'El equipo y cada miembro necesitan nombre'; return; }
  if (S.team) Object.assign(TEAMS.find((x) => x.id === S.team), { name: d.name, members: d.members }); else TEAMS.push({ id: uid(), name: d.name, members: d.members });
  renderTeams(); renderMissionForm(); go('mis', 'teams'); toast(`Equipo «${d.name}» guardado`);
};
function renderTeamEdit() {
  const sec = clear($('[data-sub="team-edit"]', $('[data-view="mis"]'))), d = S.draft || { name: '', members: [] };
  sec.append(viewHead(S.team ? 'Editar equipo' : 'Nuevo equipo'), viewBody(h('div', { 'data-role': 'form' }, field('Nombre del equipo', input({ value: d.name, 'data-oninput': 'team.field', 'data-fn': 'EQ-04' })),
    ...d.members.map((m, i) => h('fieldset', { 'data-fn': 'EQ-05' }, h('legend', { text: `Miembro ${i + 1}` }), field('Nombre', input({ value: m.n, 'data-oninput': 'team.field', 'data-i': i, 'data-k': 'n' })), field('Backend', select(['Claude', 'Codex', 'Cursor'], m.b, { 'data-onchange': 'team.field', 'data-i': i, 'data-k': 'b' })), field('Ruta', input({ value: m.p, 'data-oninput': 'team.field', 'data-i': i, 'data-k': 'p' })), field('Modelo', select(['Opus 5.5', 'Sonnet 5.5', 'GPT-5.5 Codex', 'Composer 2'], m.m, { 'data-onchange': 'team.field', 'data-i': i, 'data-k': 'm' })), btn('Quitar miembro', 'team.rm', i, { 'data-fn': 'EQ-07', 'data-variant': 'danger' }))),
    btn('Añadir miembro', 'team.add', null, { 'data-fn': 'EQ-06' }), h('small', { 'data-slot': 'team-err', role: 'alert' }), actions(btn('Cancelar', 'sub.go', 'mis:teams', { 'data-fn': 'EQ-09' }), btn('Guardar', 'team.save', null, { 'data-variant': 'primary', 'data-fn': 'EQ-08' })))));
}

/* ── Biblioteca (BI-01..14) ── */
const DOCS = [['README.md', 'Visión general del proyecto'], ['docs/arquitectura.md', 'Servicio local, desktop y protocolo'], ['docs/cursor-parity.md', 'Paridad entre Claude, Cursor y Codex'], ['docs/mejoras/ui-shell-2026-11-18.md', 'Mejoras del shell']];
const PLANS = [['reorganizacion-ui.md', 'Reorganización de la UI'], ['revamp-pieles.md', 'Revamp de 16 pieles'], ['perf-backend.md', 'Rendimiento del backend']];
views.bib = (v) => {
  v.append(viewHead('Biblioteca', btn('Recargar', 'bib.reload', null, { 'data-fn': 'BI-13' })), h('div', { 'data-role': 'viewbody', 'data-tabgroup': '', 'data-slot': 'bib' },
    tabs([['docs', 'Documentación', 'BI-04 BI-01'], ['planes', 'Planes', 'BI-04 BI-02'], ['grafo', 'Grafo', 'BI-04 BI-03']], 'docs'),
    h('div', { 'data-panel': 'docs', role: 'tabpanel' }, h('div', { 'data-slot': 'doc-list' }, input({ 'data-oninput': 'bib.q', placeholder: 'Buscar en la lista', 'aria-label': 'Buscar documentos', 'data-fn': 'BI-05' }), h('div', { 'data-role': 'list', 'data-slot': 'docs' })),
      h('article', { 'data-slot': 'doc-view', hidden: true }, btn('← Volver a la lista', 'bib.back', null, { 'data-fn': 'BI-14' }), kbd('Esc'), h('h3', { 'data-slot': 'doc-title' }), h('p', { text: 'Contenido del documento simulado. Aquí se renderiza el Markdown con encabezados, listas y código.' }), h('pre', { text: '## Ejemplo\n- punto uno\n- punto dos' }))),
    h('div', { 'data-panel': 'planes', role: 'tabpanel', hidden: true }, h('div', { 'data-slot': 'plan-list' }, h('div', { 'data-role': 'list', 'data-slot': 'plans' })),
      h('article', { 'data-slot': 'plan-view', hidden: true }, btn('← Volver a la lista', 'bib.back', null, { 'data-fn': 'BI-14' }), h('h3', { 'data-slot': 'plan-title' }), h('ol', null, ['Inventario', 'Contrato', 'Pieles'].map((x) => h('li', { text: x }))),
        h('div', { 'data-role': 'actions' }, btn('Implementar plan', 'plan.implement', null, { 'data-variant': 'primary', 'data-fn': 'BI-09' }), kbd('y / i / Enter'), btn('Pedir cambios', 'plan.ask', null, { 'data-fn': 'BI-10' }), kbd('d')),
        h('div', { 'data-slot': 'plan-changes', hidden: true }, h('textarea', { rows: 3, placeholder: 'Qué cambios pides al plan', 'aria-label': 'Cambios al plan' }), h('div', { 'data-role': 'actions' }, btn('Enviar cambios', 'plan.send', null, { 'data-fn': 'BI-11', 'data-variant': 'primary' }), btn('Cancelar cambios', 'plan.cancel', null, { 'data-fn': 'BI-12' }))))),
    h('div', { 'data-panel': 'grafo', role: 'tabpanel', hidden: true }, card('Grafo de código (graphify)', h('p', { text: 'Relaciones entre módulos, llamadas y dependencias del proyecto.' }), h('div', { 'data-role': 'actions' }, btn('Ver reporte del grafo', 'graph.report', null, { 'data-fn': 'BI-07' }), btn('Generar / abrir grafo', 'graph.open', null, { 'data-fn': 'BI-08', 'data-variant': 'primary' })), h('pre', { 'data-slot': 'graph-out', hidden: true })))));
  renderBib('');
};
function renderBib(q) {
  const f = norm(q), li = (arr, act) => arr.filter(([n, d]) => !f || norm(n + d).includes(f)).map(([n, d]) => h('div', { 'data-role': 'row' }, h('button', { type: 'button', 'data-role': 'row-main', 'data-act': act, 'data-arg': n, 'data-fn': act === 'doc.open' ? 'BI-06' : 'BI-09' }, h('span', { 'data-role': 't', text: n }), h('span', { 'data-role': 'm', text: d }))));
  clear($('[data-slot="docs"]')).append(...li(DOCS, 'doc.open')); clear($('[data-slot="plans"]')).append(...li(PLANS, 'plan.open'));
}
acts['bib.q'] = (v) => renderBib(v);
acts['bib.docs'] = () => { go('bib'); tabTo('[data-slot="bib"]', 'docs'); acts['bib.back'](); };
acts['bib.plans'] = () => { go('bib'); tabTo('[data-slot="bib"]', 'planes'); acts['bib.back'](); };
acts['bib.graph'] = () => { go('bib'); tabTo('[data-slot="bib"]', 'grafo'); };
acts['bib.reload'] = () => toast('Biblioteca recargada');
acts['doc.open'] = (n) => { $('[data-slot="doc-list"]').hidden = true; $('[data-slot="doc-view"]').hidden = false; $('[data-slot="doc-title"]').textContent = n; };
acts['plan.open'] = (n) => { $('[data-slot="plan-list"]').hidden = true; $('[data-slot="plan-view"]').hidden = false; $('[data-slot="plan-title"]').textContent = n; acts['plan.cancel'](); };
acts['bib.back'] = () => { for (const s of ['doc-list', 'plan-list']) $(`[data-slot="${s}"]`).hidden = false; for (const s of ['doc-view', 'plan-view']) $(`[data-slot="${s}"]`).hidden = true; };
acts['plan.implement'] = () => { toast('Plan enviado a implementar en una sesión nueva'); acts['bib.back'](); };
acts['plan.ask'] = () => { $('[data-slot="plan-changes"]').hidden = false; $('[data-slot="plan-changes"] textarea').focus(); };
acts['plan.send'] = () => { const t = $('[data-slot="plan-changes"] textarea'); if (!t.value.trim()) { toast('Describe los cambios', { tone: 'error' }); return; } t.value = ''; acts['plan.cancel'](); toast('Cambios enviados al agente'); };
acts['plan.cancel'] = () => { $('[data-slot="plan-changes"]').hidden = true; };
acts['graph.report'] = () => { const o = $('[data-slot="graph-out"]'); o.hidden = false; o.textContent = 'GRAPH_REPORT\n— 1.240 nodos · 3.802 aristas\n— Comunidades: chat, shell, misiones, ajustes'; };
acts['graph.open'] = () => toast('Grafo generado y abierto (simulado)');
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input,textarea,select') || !$('[data-slot="plan-view"]') || $('[data-slot="plan-view"]').hidden || S.view !== 'bib') return;
  if (['y', 'i', 'Enter'].includes(e.key) && !e.target.matches('button')) acts['plan.implement']();
  else if (e.key === 'd') { e.preventDefault(); acts['plan.ask'](); }
});

/* ── Ajustes (AJ-01..10) ── */
const CAT = {
  Sesiones: [['idleClose', 'Cerrar sesiones inactivas', 'Cierra tras 6 h sin actividad', 'switch', false], ['projDir', 'Directorio de proyectos', 'Raíz por defecto al clonar', 'text', '~/trabajo', { conflict: '~/trabajo-nuevo' }], ['maxSess', 'Sesiones simultáneas', 'Tope de agentes trabajando a la vez', 'select', '8', ['4', '8', '12', '16']], ['ignored', 'Carpetas ignoradas', 'No se ofrecen en el selector de ruta', 'list', ['node_modules', 'target', '.git']]],
  Claude: [['clBin', 'Binario', 'Ruta del CLI de Claude', 'text', 'claude'], ['clModel', 'Modelo por defecto', '', 'select', 'Opus 5.5', ['Opus 5.5', 'Sonnet 5.5', 'Haiku 4.5']], ['clPerm', 'Permisos por defecto', '', 'select', 'Auto', MODES]],
  Codex: [['cxBin', 'Binario', 'Ruta del CLI de Codex', 'text', 'codex'], ['cxSand', 'Sandbox', '', 'select', 'Escritura en el proyecto', ['Solo lectura', 'Escritura en el proyecto', 'Sin restricciones']], ['cxReason', 'Razonamiento', '', 'select', 'Medio', ['Bajo', 'Medio', 'Alto']]],
  Cursor: [['crBin', 'Binario', 'Ruta del agent de Cursor', 'text', 'cursor-agent'], ['crModel', 'Modelo', '', 'select', 'Composer 2', ['Composer 2', 'Auto']], ['crWin', 'Ventana de contexto', '0 = sin ventana: no se calcula %', 'text', '0']],
  Interfaz: [['tabsOn', 'Mostrar recientes', 'Barra de sesiones abiertas recientes', 'switch', true], ['layout', 'Disposición', '', 'select', 'Marcos', ['Marcos', 'Zen', 'Original']], ['confirmClose', 'Confirmar al cerrar', '', 'switch', true], ['lang', 'Idioma', '', 'select', 'Español', ['Español', 'English']]],
  Panel: [['boxes', 'Cajas visibles', 'Qué cajas muestra el inspector', 'checks', ['Agente', 'Plan', 'Swarm'], ['Agente', 'Actividad', 'Plan', 'Swarm', 'Diff', 'Worktrees']], ['sideW', 'Ancho del panel', '', 'select', '320', ['280', '320', '380']]],
  Colores: [['accent', 'Color de acento', 'Valor CSS', 'text', '#1d1d1b'], ['contrast', 'Contraste', '', 'select', 'Normal', ['Normal', 'Alto']]],
  Atajos: [],
};
const CFG = {}; const DRAFT = {};
for (const rows of Object.values(CAT)) for (const r of rows) { CFG[r[0]] = structuredClone(r[4]); DRAFT[r[0]] = structuredClone(r[4]); }
/** Control de un ajuste según su tipo: switch, select, casillas, texto o lista. */
function settingControl(r) {
  const [k, , , type, , opts] = r, v = DRAFT[k], on = 'cfg.change';
  if (type === 'switch') return h('input', { type: 'checkbox', role: 'switch', checked: v, 'data-onchange': on, 'aria-label': r[1] });
  if (type === 'select') return select(opts, v, { 'data-onchange': on, 'aria-label': r[1] });
  if (type === 'text') return input({ value: v, 'data-oninput': on, 'aria-label': r[1] });
  if (type === 'checks') return h('span', null, opts.map((o) => h('label', { 'data-role': 'opt' }, h('input', { type: 'checkbox', checked: v.includes(o), 'data-onchange': on, 'data-opt': o }), o)));
  return h('span', { 'data-slot': 'list' }, v.map((x, i) => h('span', { 'data-role': 'chip' }, x, btn('✕', 'cfg.list-rm', `${k}:${i}`, { 'aria-label': `Quitar ${x}` }))), input({ placeholder: 'Añadir…', 'data-slot': 'list-new', 'aria-label': 'Añadir elemento' }), btn('Añadir', 'cfg.list-add', k));
}
function settingRow(r) {
  const [k, label, desc, , def, extra] = r, conflict = extra?.conflict;
  return h('div', { 'data-role': 'setting', 'data-setting': k, 'data-text': norm(label + desc), 'data-dirty': 'false' },
    h('div', null, h('b', { text: label }), desc && h('small', { text: desc })), h('div', { 'data-slot': 'ctl', 'data-fn': 'AJ-04' }, settingControl(r)),
    conflict && h('div', { 'data-role': 'banner', 'data-tone': 'warn', 'data-fn': 'AJ-07' }, h('span', { text: `El archivo cambió en disco: «${conflict}».` }), btn('Mantener lo mío', 'cfg.conflict', `${k}:keep`, { 'data-fn': 'AJ-07' }), btn('Usar el del disco', 'cfg.conflict', `${k}:${conflict}`, { 'data-fn': 'AJ-07' })),
    h('div', { 'data-slot': 'dirty', hidden: true }, btn('Guardar', 'cfg.save', k, { 'data-variant': 'primary', 'data-fn': 'AJ-05' }), btn('Descartar', 'cfg.discard', k, { 'data-fn': 'AJ-05' })),
    btn('Restaurar por defecto', 'cfg.reset', k, { 'data-fn': 'AJ-06', 'data-variant': 'link', hidden: JSON.stringify(DRAFT[k]) === JSON.stringify(def) }));
}
views.ajustes = (v) => {
  v.append(viewHead('Ajustes', input({ 'data-oninput': 'cfg.search', placeholder: 'Buscar ajuste', 'aria-label': 'Buscar ajuste', 'data-fn': 'AJ-01' }), btn('Recargar', 'cfg.reload', null, { 'data-fn': 'AJ-02' }), btn('Apariencia', 'view.go', 'apariencia', { 'data-fn': 'SH-11' }), btn('Permisos', 'view.go', 'permisos', { 'data-fn': 'AJ-09' }), btn('Instalación', 'view.go', 'instalacion', { 'data-fn': 'AJ-10 SH-12' })),
    h('div', { 'data-role': 'viewbody', 'data-tabgroup': '', 'data-slot': 'cfg', 'data-layout-v': 'side' }, h('div', { 'data-fn': 'AJ-03' }, tabs(Object.keys(CAT).map((s) => [s, s, 'AJ-03']), 'Sesiones', { 'aria-orientation': 'vertical' })),
      h('div', { 'data-slot': 'cfg-panels' }, Object.entries(CAT).map(([s, rows], i) => h('div', { 'data-panel': s, role: 'tabpanel', hidden: i !== 0 }, s === 'Atajos' ? shortcutsTable() : rows.map(settingRow))))));
};
function shortcutsTable() { return h('table', { 'data-role': 'table' }, h('tbody', null, commands.filter((c) => c.keys).map((c) => h('tr', null, h('td', { text: c.label }), h('td', null, kbd(c.keys.replace(/\+/g, ' ')))))), h('caption', { text: 'Atajos por defecto (solo lectura en el prototipo)' })); }
const rowOfEl = (el) => el.closest('[data-setting]');
acts['cfg.change'] = (v, el) => {
  const row = rowOfEl(el), k = row.dataset.setting, type = CAT_ROW(k)[3];
  if (type === 'checks') DRAFT[k] = $$('input:checked', row).map((i) => i.dataset.opt); else DRAFT[k] = type === 'switch' ? !!v : v;
  refreshRow(row);
};
const CAT_ROW = (k) => Object.values(CAT).flat().find((r) => r[0] === k);
function refreshRow(row) {
  const k = row.dataset.setting, r = CAT_ROW(k), dirty = JSON.stringify(DRAFT[k]) !== JSON.stringify(CFG[k]);
  row.dataset.dirty = String(dirty); $('[data-slot="dirty"]', row).hidden = !dirty; $('[data-act="cfg.reset"]', row).hidden = JSON.stringify(DRAFT[k]) === JSON.stringify(r[4]);
}
const reRow = (k) => { const old = $(`[data-setting="${k}"]`); old.replaceWith(settingRow(CAT_ROW(k))); };
acts['cfg.save'] = (k) => confirmDlg({ title: 'Guardar cambios en config.toml', body: `Se aplicará «${CAT_ROW(k)[1]}» y algunos ajustes reinician el servicio.`, ok: 'Guardar', then: () => { CFG[k] = structuredClone(DRAFT[k]); reRow(k); toast('Ajuste guardado'); } });
acts['cfg.discard'] = (k) => { DRAFT[k] = structuredClone(CFG[k]); reRow(k); };
acts['cfg.reset'] = (k) => { DRAFT[k] = structuredClone(CAT_ROW(k)[4]); reRow(k); refreshRow($(`[data-setting="${k}"]`)); };
acts['cfg.conflict'] = (arg) => { const [k, val] = arg.split(':'); const r = CAT_ROW(k); if (val !== 'keep') { DRAFT[k] = val; CFG[k] = val; } delete r[5]; reRow(k); toast('Conflicto resuelto'); };
acts['cfg.list-add'] = (k, el) => { const i = $('[data-slot="list-new"]', rowOfEl(el)); if (!i.value.trim()) return; DRAFT[k].push(i.value.trim()); reRow(k); refreshRow($(`[data-setting="${k}"]`)); };
acts['cfg.list-rm'] = (arg) => { const [k, i] = arg.split(':'); DRAFT[k].splice(+i, 1); reRow(k); refreshRow($(`[data-setting="${k}"]`)); };
acts['cfg.reload'] = () => { for (const k of Object.keys(DRAFT)) DRAFT[k] = structuredClone(CFG[k]); $$('[data-setting]').forEach((r) => r.replaceWith(settingRow(CAT_ROW(r.dataset.setting)))); toast('Ajustes recargados desde el disco'); };
acts['cfg.search'] = (q) => {
  const f = norm(q), g = $('[data-slot="cfg"]');
  for (const p of $$('[data-panel]', g)) { p.hidden = f ? false : p.dataset.panel !== $('[data-tab][aria-selected="true"]', g).dataset.tab; for (const r of $$('[data-setting]', p)) r.hidden = !!f && !r.dataset.text.includes(f); }
};

/* ── Apariencia (AP-01..10) ── */
const AP = { skin: 'unix', motion: 'full', sound: true, mascot: 'robot', size: 'md' }; let APSAVED = { ...AP };
views.apariencia = (v) => {
  v.append(viewHead('Apariencia', btn('← Ajustes', 'view.go', 'ajustes')), viewBody(h('div', { 'data-role': 'form' },
    ...SKINS.map(([fam, list]) => h('fieldset', { 'data-fn': 'AP-01' }, h('legend', { text: `Familia ${fam}` }), h('div', { 'data-role': 'seg', role: 'group' }, list.map((s) => btn(s, 'ap.skin', s, { 'aria-pressed': String(s === AP.skin), 'data-fn': 'AP-01' }))))),
    h('div', { 'data-role': 'actions' }, btn('Siguiente piel', 'ap.next', null, { 'data-fn': 'AP-02' })),
    field('Movimiento', h('span', { 'data-fn': 'AP-03' }, seg('ap.motion', [['full', 'Completo'], ['subtle', 'Sutil'], ['none', 'Ninguno']], AP.motion)), null), btn('Probar movimiento', 'ap.test', null, { 'data-fn': 'AP-04' }),
    sw('Sonido', { checked: true, 'data-onchange': 'ap.sound', 'data-fn': 'AP-05' }), field('Mascota de la piel', select(['robot', 'owl', 'cassette', 'terminal', 'monitor'], AP.mascot, { 'data-onchange': 'ap.mascot', 'data-fn': 'AP-06' })),
    field('Tamaño', h('span', { 'data-fn': 'AP-07' }, seg('ap.size', [['sm', 'S'], ['md', 'M'], ['lg', 'L'], ['xl', 'XL']], AP.size))),
    h('fieldset', { 'data-fn': 'AP-10' }, h('legend', { text: 'Exportar / importar' }), h('textarea', { rows: 4, 'data-slot': 'ap-json', 'aria-label': 'JSON de apariencia' }), h('div', { 'data-role': 'actions' }, btn('Exportar JSON', 'ap.export', null, { 'data-fn': 'AP-10' }), btn('Importar JSON', 'ap.import', null, { 'data-fn': 'AP-10' })), h('small', { 'data-slot': 'ap-err', role: 'alert' })),
    actions(btn('Restaurar', 'ap.reset', null, { 'data-fn': 'AP-08', 'data-confirm': '¿Restaurar la apariencia por defecto?', 'data-ok': 'Restaurar' }), h('span', { 'data-spacer': '' }), btn('Cancelar', 'ap.cancel', null, { 'data-fn': 'AP-09' }), btn('Guardar', 'ap.save', null, { 'data-variant': 'primary', 'data-fn': 'AP-09' })))));
};
function applyAP() { S.skin = AP.skin; app.dataset.size = AP.size; app.dataset.motion = AP.motion; bind('skin', AP.skin); bind('motion', { full: 'Movimiento completo', subtle: 'Movimiento sutil', none: 'Sin movimiento' }[AP.motion]); const v = $('[data-view="apariencia"]'); $$('[data-act="ap.skin"]', v).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.arg === AP.skin))); $$('[data-act="ap.size"]', v).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.arg === AP.size))); $$('[data-act="ap.motion"]', v).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.arg === AP.motion))); }
acts['ap.skin'] = (s) => { AP.skin = s; applyAP(); };
acts['ap.next'] = () => { const all = SKINS.flatMap((f) => f[1]); AP.skin = all[(all.indexOf(AP.skin) + 1) % all.length]; applyAP(); toast(`Piel: ${AP.skin}`); };
acts['ap.motion'] = (m) => { AP.motion = m; applyAP(); };
acts['ap.test'] = () => { app.dataset.motionTest = 'on'; setTimeout(() => { app.dataset.motionTest = 'off'; }, 900); toast(`Probando movimiento: ${AP.motion}`); };
acts['ap.sound'] = (v) => { AP.sound = v; };
acts['ap.mascot'] = (v) => { AP.mascot = v; toast(`Mascota: ${v}`); };
acts['ap.size'] = (s) => { AP.size = s; applyAP(); };
acts['ap.reset'] = () => { Object.assign(AP, { skin: 'unix', motion: 'full', sound: true, mascot: 'robot', size: 'md' }); applyAP(); toast('Apariencia restaurada'); };
acts['ap.save'] = () => { APSAVED = { ...AP }; toast('Apariencia guardada'); };
acts['ap.cancel'] = () => { Object.assign(AP, APSAVED); applyAP(); toast('Cambios descartados'); };
acts['ap.export'] = () => { $('[data-slot="ap-json"]').value = JSON.stringify({ format: 'deskpilot-appearance', version: 1, ...AP }, null, 2); $('[data-slot="ap-err"]').textContent = ''; };
acts['ap.import'] = () => {
  const err = $('[data-slot="ap-err"]');
  try { const j = JSON.parse($('[data-slot="ap-json"]').value); if (j.format !== 'deskpilot-appearance' || !SKINS.flatMap((f) => f[1]).includes(j.skin)) throw new Error(); Object.assign(AP, { skin: j.skin, motion: j.motion ?? AP.motion, size: j.size ?? AP.size }); applyAP(); err.textContent = ''; toast('Apariencia importada'); } catch { err.textContent = 'JSON no válido: revisa formato y piel'; }
};

/* ── Permisos (PE-01..07) ── */
const SCOPES = ['Claude (global)', 'Cursor', 'Proyecto: agent-team-claude'];
const RULES = { 'Claude (global)': [['Read', '*', 'allow'], ['Bash', 'git status', 'allow'], ['Bash', 'npm run build', 'ask'], ['Bash', 'rm -rf *', 'deny']], Cursor: [['Edit', 'src/**', 'ask']], 'Proyecto: agent-team-claude': [['Bash', 'cargo test', 'allow'], ['WebFetch', 'docs.rs', 'ask']] };
const PE = { scope: SCOPES[0], q: '' };
views.permisos = (v) => {
  v.append(viewHead('Permisos', btn('← Ajustes', 'view.go', 'ajustes')), viewBody(h('div', { 'data-role': 'split' },
    h('div', null, tabs(SCOPES.map((s) => [s, s, 'PE-01']), PE.scope, { 'data-slot': 'pe-scopes' }, 'pe.scope'), input({ 'data-oninput': 'pe.q', placeholder: 'Filtrar reglas', 'aria-label': 'Filtrar reglas', 'data-fn': 'PE-05' }), h('div', { 'data-role': 'grid', 'data-slot': 'pe-cols', 'data-fn': 'PE-02' }),
      h('fieldset', { 'data-fn': 'PE-03' }, h('legend', { text: 'Añadir regla' }), select(['Bash', 'Read', 'Edit', 'WebFetch'], null, { 'data-slot': 'pe-tool', 'aria-label': 'Herramienta' }), input({ 'data-slot': 'pe-rule', placeholder: 'Regla, p. ej. npm run *  (vacío = toda la herramienta)', 'aria-label': 'Regla' }), select([['allow', 'Permitir'], ['ask', 'Preguntar'], ['deny', 'Denegar']].map((x) => x[0]), 'allow', { 'data-slot': 'pe-kind', 'aria-label': 'Tipo' }), btn('Añadir regla', 'pe.add', null, { 'data-variant': 'primary', 'data-fn': 'PE-04' }), h('small', { 'data-slot': 'pe-err', role: 'alert' }))),
    card('Reglas por ámbito', h('div', { 'data-slot': 'pe-overview', 'data-fn': 'PE-07' })))));
  renderPerms();
};
const KIND = { allow: 'Permitir', ask: 'Preguntar', deny: 'Denegar' };
function renderPerms() {
  const cols = clear($('[data-slot="pe-cols"]')), f = norm(PE.q);
  for (const k of ['allow', 'ask', 'deny']) cols.append(h('section', { 'data-role': 'card', 'data-kind': k }, h('h5', { text: KIND[k] }), ...RULES[PE.scope].map((r, i) => ({ r, i })).filter(({ r }) => r[2] === k && (!f || norm(r[0] + r[1]).includes(f))).map(({ r, i }) => h('div', { 'data-role': 'row' }, h('code', { text: `${r[0]}(${r[1]})` }), btn('✕', 'pe.rm', i, { 'data-fn': 'PE-06', 'aria-label': `Quitar ${r[0]}(${r[1]})`, 'data-confirm': `¿Quitar la regla ${r[0]}(${r[1]})?`, 'data-variant': 'danger', 'data-ok': 'Quitar' })))));
  const ov = clear($('[data-slot="pe-overview"]')); for (const s of SCOPES) ov.append(btn(`${s} · ${RULES[s].length}`, 'pe.scope', s, { 'data-fn': 'PE-07', 'aria-current': String(s === PE.scope) }));
}
acts['pe.q'] = (v) => { PE.q = v; renderPerms(); };
acts['pe.scope'] = (s) => { PE.scope = s; $$('[data-slot="pe-scopes"] [data-tab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === s))); renderPerms(); };
acts['pe.rm'] = (i) => { RULES[PE.scope].splice(+i, 1); renderPerms(); toast('Regla quitada'); };
acts['pe.add'] = () => {
  const tool = $('[data-slot="pe-tool"]').value, rule = $('[data-slot="pe-rule"]').value.trim(), kind = $('[data-slot="pe-kind"]').value, err = $('[data-slot="pe-err"]');
  const depth = [...rule].reduce((d, c) => d + (c === '(') - (c === ')'), 0);
  if (depth !== 0 || /[\n\r]/.test(rule)) { err.textContent = 'Regla no válida: paréntesis sin cerrar o saltos de línea'; return; }
  err.textContent = '';
  const commit = () => { RULES[PE.scope].push([tool, rule || '*', kind]); $('[data-slot="pe-rule"]').value = ''; renderPerms(); toast(`Regla añadida: ${tool}(${rule || '*'})`); };
  if (rule === '' || rule === '*') confirmDlg({ title: `Esta regla afecta a TODO ${tool}`, body: 'Revisa que realmente quieres cubrir cualquier uso (1 de 2).', ok: 'Continuar', danger: true, then: () => confirmDlg({ title: '¿Seguro? Segunda confirmación', body: `${KIND[kind]} ${tool}(*) en ${PE.scope}.`, ok: 'Añadir regla', danger: true, then: commit }) }); else commit();
};

/* ── Instalación (AR-01..04) y primer arranque (AR-05..07) ── */
const INST = { checks: 0, pending: false };
views.instalacion = (v) => { v.append(viewHead('Instalación', btn('← Ajustes', 'view.go', 'ajustes')), viewBody(h('div', { 'data-slot': 'inst' }))); renderInst(); };
function renderInst() {
  const el = clear($('[data-slot="inst"]')), ok = INST.checks > 0, items = [['Claude CLI', 'ok', '2.1.140'], ['Codex CLI', 'ok', '0.9.2'], ['Cursor agent', ok ? 'ok' : 'missing', ok ? '1.4.0' : 'no encontrado'], ['Servicio local', 'ok', 'v1.3'], ['Hooks de DeskPilot', ok ? 'ok' : 'outdated', ok ? 'al día' : 'desactualizados']];
  el.append(h('ul', { 'data-role': 'list' }, items.map(([n, s, d]) => h('li', { 'data-role': 'row', 'data-status': s }, stIcon(s === 'ok' ? 'idle' : 'err'), h('span', { 'data-role': 't', text: n }), chip(d), chip(s === 'ok' ? 'correcto' : s === 'missing' ? 'falta' : 'actualizar', s === 'ok' ? '' : 'solid')))),
    h('div', { 'data-role': 'actions' }, btn('Volver a verificar', 'inst.check', null, { 'data-fn': 'AR-01' }), btn('Aplicar cambios', 'inst.apply', null, { 'data-variant': 'primary', 'data-fn': 'AR-02', disabled: ok })),
    INST.pending && h('div', { 'data-role': 'banner', role: 'alert' }, h('span', { text: 'Se instalará Cursor agent y se actualizarán los hooks. ¿Continuar?' }), btn('Confirmar', 'inst.confirm', null, { 'data-variant': 'primary', 'data-fn': 'AR-03' }), btn('Cancelar', 'inst.cancel', null, { 'data-fn': 'AR-04' })));
}
acts['inst.check'] = () => { toast('Verificación terminada'); renderInst(); };
acts['inst.apply'] = () => { INST.pending = true; renderInst(); };
acts['inst.confirm'] = () => { INST.pending = false; INST.checks++; renderInst(); toast('Cambios aplicados'); };
acts['inst.cancel'] = () => { INST.pending = false; renderInst(); };
views.firstrun = (v) => v.append(h('div', { 'data-role': 'empty' }, h('h2', { text: 'Bienvenido a DeskPilot' }), h('p', { text: 'Empieza añadiendo un proyecto o lanza tu primera sesión.' }),
  h('div', { 'data-role': 'grid' }, card('1 · Proyecto', h('p', { text: 'Elige una carpeta de código.' }), btn('Añadir proyecto', 'dialog.open', 'path', { 'data-variant': 'primary', 'data-fn': 'AR-05' })), card('2 · Sesión', h('p', { text: 'Habla con un agente.' }), btn('Nueva sesión', 'launcher.open', null, { 'data-fn': 'AR-06' })), card('3 · Misiones', h('p', { text: 'Coordina un equipo de agentes.' }), btn('Ir a misiones', 'view.go', 'mis', { 'data-fn': 'AR-07' }))),
  btn('Salir del primer arranque', 'view.go', 'chat', { 'data-variant': 'link' })));

/* ── Modo Mundo (MU-01..14) ── */
views.mundo = (v) => {
  v.append(h('header', { 'data-role': 'viewhead', 'data-slot': 'world-bar' }, btn('← Modo ligero', 'world.off', null, { 'data-fn': 'MU-02' }),
    h('nav', { 'aria-label': 'Vistas del mundo', 'data-fn': 'MU-03' }, [['chat', 'Chat'], ['conv', 'Historial'], ['mis', 'Misiones'], ['uso', 'Uso'], ['bib', 'Biblioteca'], ['ajustes', 'Ajustes']].map(([k, l]) => btn(l, 'view.go', k, { 'data-compact': '' }))),
    btn('Comandos', 'palette.open', null, { 'data-fn': 'MU-04' }), btn('Proyecto ▾', 'project.pick', null, { 'data-fn': 'MU-05' }), btn('Gestionar proyectos', 'dialog.open', 'projects', { 'data-fn': 'MU-06' }), btn('+ Sesión', 'launcher.open', null, { 'data-fn': 'MU-07' })),
    h('div', { 'data-role': 'world', 'data-slot': 'world', 'data-focus': '', 'data-cam': 'full' },
      h('div', { 'data-role': 'toolbar', 'data-slot': 'cam' }, btn('Ver mundo', 'world.unfocus', null, { 'data-fn': 'MU-09' }), btn('Restablecer cámara', 'world.reset', null, { 'data-fn': 'MU-10' }), h('span', { 'data-fn': 'MU-11' }, seg('world.cam', [['full', 'Full'], ['free', 'Freecam']], 'full')), btn('Mostrar/ocultar chat', 'world.chat', null, { 'data-fn': 'MU-12', 'aria-expanded': 'true' })),
      h('div', { 'data-role': 'stage', role: 'group', 'aria-label': 'Escena del mundo (stub)' }, SESSIONS.filter((s) => s.open).map((s) => h('button', { type: 'button', 'data-role': 'tower', 'data-status': s.status, 'data-act': 'world.tower', 'data-arg': s.id, 'data-fn': 'MU-08', 'aria-pressed': 'false' }, h('b', { text: s.title }), h('small', { text: s.project })))),
      h('aside', { 'data-role': 'world-panel', 'data-slot': 'world-panel', 'aria-label': 'Panel lateral del mundo' }, h('header', null, h('b', { 'data-slot': 'world-title', text: 'Sin torre elegida' }), h('span', { 'data-spacer': '' }), btn('✎', 'world.rename', null, { 'data-fn': 'MU-13', 'aria-label': 'Renombrar sesión' }), btn('✕', 'world.close', null, { 'data-fn': 'MU-13', 'aria-label': 'Cerrar sesión' }), btn('Cerrar panel', 'world.panel', null, { 'data-fn': 'MU-14' })),
        h('p', { text: 'Chat de la sesión elegida (mini). Selecciona una torre para abrirlo.' }), btn('Abrir chat completo', 'world.openchat', null))));
};
acts['world.on'] = () => { go('mundo'); toast('Modo Mundo activado'); };
acts['world.off'] = () => { go('chat'); toast('Modo ligero'); };
acts['world.tower'] = (id) => { S.wsel = id; $$('[data-role="tower"]').forEach((t) => t.setAttribute('aria-pressed', String(t.dataset.arg === id))); $('[data-slot="world"]').dataset.focus = id; $('[data-slot="world-title"]').textContent = sessionOf(id).title; $('[data-slot="world-panel"]').hidden = false; };
acts['world.unfocus'] = () => { S.wsel = null; $$('[data-role="tower"]').forEach((t) => t.setAttribute('aria-pressed', 'false')); $('[data-slot="world"]').dataset.focus = ''; $('[data-slot="world-title"]').textContent = 'Sin torre elegida'; };
acts['world.reset'] = () => { toast('Cámara restablecida'); };
acts['world.cam'] = (m) => { $('[data-slot="world"]').dataset.cam = m; };
acts['world.chat'] = (_, el) => { const p = $('[data-slot="world-panel"]'); p.hidden = !p.hidden; el.setAttribute('aria-expanded', String(!p.hidden)); };
acts['world.panel'] = () => { $('[data-slot="world-panel"]').hidden = true; };
acts['world.rename'] = () => S.wsel ? openDialog('rename', { kind: 'session', id: S.wsel }) : toast('Elige una torre primero');
acts['world.close'] = () => S.wsel ? openDialog('close', { id: S.wsel }) : toast('Elige una torre primero');
acts['world.openchat'] = () => { if (S.wsel) acts['session.select'](S.wsel); else go('chat'); setA('mode', 'ligero'); };
/* ───────────────────────── Comandos, atajos y arranque ───────────────────────── */
const busy = () => BUSY.includes(S.st);
const C = (id, label, act, arg, o = {}) => commands.push({ id, label, act, arg, ...o });
acts['mis.overview'] = () => { renderMissionRows(); go('mis', 'overview'); };
acts['tab.step'] = (d) => { const o = SESSIONS.filter((s) => s.open); const i = o.findIndex((s) => s.id === S.sel); acts['session.select'](o[(i + Number(d) + o.length) % o.length].id); };
acts['tab.nth'] = (n) => { const s = SESSIONS.filter((x) => x.open)[Number(n) - 1]; if (s) acts['session.select'](s.id); else toast(`No hay pestaña ${n}`); };
acts['project.step'] = (d) => {
  const ps = S.projects.filter((p) => SESSIONS.some((s) => s.open && s.project === p.name)), i = ps.findIndex((p) => p.name === cur().project);
  const p = ps[(i + Number(d) + ps.length) % ps.length]; const s = SESSIONS.find((x) => x.open && x.project === p.name); acts['session.select'](s.id); toast(`Proyecto: ${p.name}`);
};
acts['ui.reload'] = () => toast('Interfaz recargada (simulado)');
acts['feed.page'] = (d) => { const f = $('[data-role="feed"]'); f.scrollBy({ top: Number(d) * f.clientHeight * 0.85 }); };
acts['firstrun.show'] = () => go('firstrun');

C('palette.toggle', 'Abrir paleta de comandos', 'palette.toggle', null, { fn: 'SH-01', keys: 'Ctrl+K' });
C('go.chat', 'Ir al chat', 'view.go', 'chat', { fn: 'SH-05' });
C('go.conv', 'Ir a Historial (conversaciones)', 'view.go', 'conv', { fn: 'SH-06' });
C('go.uso', 'Ir a Uso', 'view.go', 'uso', { fn: 'SH-07' });
C('go.mis', 'Ir a Misiones', 'mis.overview', null, { fn: 'SH-08 MI-01', keys: 'Alt+M' });
C('go.bib', 'Abrir documentación (Biblioteca)', 'bib.docs', null, { fn: 'SH-09 BI-01', keys: 'F1' });
C('bib.plans', 'Abrir planes', 'bib.plans', null, { fn: 'BI-02 PA-07', keys: 'F8' });
C('bib.graph', 'Abrir grafo graphify', 'bib.graph', null, { fn: 'BI-03' });
C('go.ajustes', 'Ir a Ajustes', 'view.go', 'ajustes', { fn: 'SH-10', keys: 'Alt+S' });
C('go.apariencia', 'Ir a Apariencia', 'view.go', 'apariencia', { fn: 'SH-11', keys: 'Alt+T' });
C('go.permisos', 'Ir a Permisos', 'view.go', 'permisos', { fn: 'AJ-09' });
C('go.instalacion', 'Ir a Instalación', 'view.go', 'instalacion', { fn: 'SH-12 AJ-10' });
C('tab.new', 'Nueva sesión', 'launcher.open', null, { fn: 'SH-13', keys: 'F2' });
C('analysis.open', 'Buscar mejoras o auditar…', 'dialog.open', 'analysis', { fn: 'SH-14' });
C('project.open', 'Elegir proyecto', 'project.pick', null, { fn: 'SH-15' });
C('project.add', 'Añadir carpeta como proyecto', 'dialog.open', 'path', { fn: 'SH-16' });
C('project.github', 'Clonar repositorio de GitHub', 'dialog.open', 'github', { fn: 'SH-17' });
C('tab.close', 'Cerrar pestaña activa', 'session.close', () => S.sel, { fn: 'SH-18', keys: 'Ctrl+W' });
C('tab.rename', 'Renombrar pestaña activa', 'session.rename-active', null, { fn: 'SH-19 CH-01', keys: 'Ctrl+R' });
C('tab.next', 'Pestaña siguiente', 'tab.step', 1, { fn: 'SH-20', keys: 'F6' });
C('tab.prev', 'Pestaña anterior', 'tab.step', -1, { fn: 'SH-21', keys: 'F5' });
C('project.next', 'Proyecto siguiente', 'project.step', 1, { fn: 'SH-22', keys: 'Shift+F6' });
C('project.prev', 'Proyecto anterior', 'project.step', -1, { fn: 'SH-23', keys: 'Shift+F5' });
C('tree.toggle', 'Mostrar/ocultar árbol de sesiones', 'tree.toggle', null, { fn: 'SH-24', keys: 'Alt+P' });
for (let n = 1; n <= 9; n++) C(`tab.${n}`, `Ir a pestaña ${n}`, 'tab.nth', n, { fn: 'SH-25', keys: `Alt+${n}` });
C('ui.reload', 'Recargar interfaz', 'ui.reload', null, { fn: 'SH-26' });
C('app.quit', 'Salir de la aplicación', 'dialog.open', 'quit', { fn: 'SH-27', keys: 'F10' });
C('mundo.on', 'Pasar a Modo Mundo', 'world.on', null, { fn: 'SH-28 MU-01' });
C('chat.model', 'Cambiar modelo', 'chat.cycle-model', null, { fn: 'CH-02', keys: 'F7', chat: true });
C('chat.perm', 'Cambiar modo de permisos', 'chat.cycle-mode', null, { fn: 'CH-03', keys: 'Shift+Tab', chat: true });
C('chat.interrupt', 'Interrumpir agente', 'chat.interrupt', null, { fn: 'CH-05', keys: 'Ctrl+C', chat: true, when: busy, why: 'El agente no está trabajando' });
C('chat.restart', 'Reiniciar y retomar sesión', 'chat.restart', null, { fn: 'CH-06', keys: 'F4', chat: true, when: () => !busy(), why: 'La sesión sigue activa: interrúmpela antes' });
C('chat.search', 'Buscar en la conversación', 'search.open', null, { fn: 'CH-07 CT-33', keys: 'Ctrl+F', chat: true });
C('chat.terminal', 'Abrir/cerrar terminal', 'term.toggle', null, { fn: 'CH-08 CO-11', chat: true });
C('chat.export', 'Exportar a Markdown', 'chat.export', null, { fn: 'CH-09', chat: true });
C('chat.layout', 'Cambiar disposición (Marcos/Zen/Original)', 'chat.layout', null, { fn: 'CH-10', keys: 'F3', chat: true });
C('chat.compact', 'Compactar contexto', 'chat.compact', null, { fn: 'CH-11 PA-06', chat: true });
C('chat.select', 'Modo selección de mensajes', 'select.toggle', null, { fn: 'CT-04', keys: 'F9', chat: true });
C('chat.copylast', 'Copiar última respuesta', 'chat.copy-last', null, { fn: 'CT-09', keys: 'Alt+C', chat: true });
C('chat.paste', 'Pegar imagen', 'attach.paste', null, { fn: 'CO-08', keys: 'Alt+V', chat: true });
C('chat.shipit', 'Ship it', 'ship.go', null, { fn: 'CO-12', chat: true });
C('chat.pgup', 'Subir en el chat', 'feed.page', -1, { keys: 'PageUp', chat: true });
C('chat.pgdn', 'Bajar en el chat', 'feed.page', 1, { keys: 'PageDown', chat: true });
C('perm.allow', 'Permitir herramienta pedida', 'perm.allow', null, { fn: 'CT-15', keys: 'Alt+Y', when: () => S.st === 'permiso', why: 'No hay permiso pendiente' });
C('perm.deny', 'Denegar herramienta pedida', 'perm.deny', null, { fn: 'CT-18', keys: 'Alt+D', when: () => S.st === 'permiso', why: 'No hay permiso pendiente' });
C('panel.toggle', 'Mostrar/ocultar panel lateral', 'panel.toggle', null, { fn: 'PA-03' });
C('panel.next', 'Panel: pestaña siguiente', 'panel.tab', 1, { fn: 'PA-02', keys: 'Alt+PageDown' });
C('panel.prev', 'Panel: pestaña anterior', 'panel.tab', -1, { fn: 'PA-02', keys: 'Alt+PageUp' });
C('swarm.history', 'Historial del swarm', 'swarm.history', null, { fn: 'PA-24 BT-11 PA-09', keys: 'F12' });
C('worktrees.open', 'Worktrees: detalle y limpieza', 'worktrees.open', null, { fn: 'PA-25 PA-08', keys: 'Alt+W' });
C('team.menu', 'Menú de equipos', 'team.menu', null, { fn: 'MI-02 MI-04', keys: 'Shift+F2' });
C('team.send', 'Enviar al equipo (solo aviso)', 'team.send', null, { fn: 'MI-03', keys: 'Ctrl+Shift+Enter' });
C('mission.new', 'Nueva misión', 'mission.new', null, { fn: 'MI-05' });
C('ap.next', 'Siguiente piel', 'ap.next', null, { fn: 'AP-02' });
C('firstrun', 'Ver primer arranque (demo)', 'firstrun.show', null, { fn: 'AR-05' });
const byKey = Object.fromEntries(commands.filter((c) => c.keys).map((c) => [c.keys, c]));

const comboOf = (e) => [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.key.length === 1 ? e.key.toUpperCase() : e.key].filter(Boolean).join('+');
const PLAIN = { permiso: { y: 'perm.allow', s: 'perm.session', a: 'perm.always', n: 'perm.deny', d: 'perm.deny-reason', e: 'perm.run-myself' }, plan: { e: ['plan.approve', 'edits'], m: ['plan.approve', 'manual'], d: 'plan.changes', n: 'plan.reject' } };
/** Atajos globales: tabla de `commands`, teclas simples de tarjetas, Ctrl+C contextual y Esc contextual. */
document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.defaultPrevented) return;
  const c = comboOf(e), typing = e.target.matches?.('input,textarea,select');
  if (c === 'Ctrl+K') { e.preventDefault(); acts['palette.toggle'](); return; }
  if (openDlgEl()) return;
  if (c === 'Ctrl+C') {
    if (S.select && S.selected.size) { e.preventDefault(); acts['select.copy'](); return; }
    if (window.getSelection().toString() || !busy() || S.view !== 'chat') return;
    e.preventDefault(); acts['chat.interrupt'](); return;
  }
  if (c === 'Escape') {
    if ($$('[data-menu]').some((m) => !m.hidden)) { closeMenus(); return; }
    if (S.select) { acts['select.exit'](); return; }
    if (S.view === 'mis' && $('[data-view="mis"]').dataset.subActive !== 'overview') { acts['mission.back'](); return; }
    if (S.view === 'bib' && (!$('[data-slot="doc-view"]').hidden || !$('[data-slot="plan-view"]').hidden)) { acts['bib.back'](); return; }
    $('[data-region="notices"] [data-role="toast"]:last-child')?.remove(); return;
  }
  const cmd = byKey[c];
  if (cmd && !(typing && e.target.matches('select') && c.length === 1)) { e.preventDefault(); runCommand(cmd, true); return; }
  if (!typing && S.view === 'chat' && !e.ctrlKey && !e.altKey && !e.metaKey) {
    const a = PLAIN[S.st]?.[e.key.toLowerCase()]; if (a) { e.preventDefault(); Array.isArray(a) ? acts[a[0]](a[1]) : acts[a](); }
  }
});
/* Flechas entre pestañas (role=tablist): MI-18, PA-01, BI-04, AJ-03 */
document.addEventListener('keydown', (e) => {
  const t = e.target.closest?.('[role="tab"]'); if (!t || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
  const all = $$('[role="tab"]', t.closest('[role="tablist"]')), i = all.indexOf(t), d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
  e.preventDefault(); const n = all[(i + d + all.length) % all.length]; n.click(); n.focus();
});

/** Barra de control del prototipo (fuera de #app): estados, regiones, ancho, conexión, notas. */
function wireControls() {
  for (const g of $$('[data-ctl]', document)) g.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const k = g.dataset.ctl, v = b.dataset.v;
    if (k === 'st') { go('chat'); setSt(v); return; }
    if (k === 'conn') { setConn(v); return; }
    if (k === 'view') { for (const x of $$('button', g)) x.setAttribute('aria-pressed', String(x === b)); v === 'mundo' ? acts['world.on']() : go(v); return; }
    if (k === 'notes') { document.body.dataset.notes = v; setA('notes', v); return; }
    if (k === 'term') { setTermOpen(v === 'open'); return; }
    setA(k, v); if (k === 'tree' || k === 'side') for (const x of $$(`[data-act="${k === 'tree' ? 'tree' : 'panel'}.toggle"]`)) x.setAttribute('aria-expanded', String(v === 'on'));
    if (k === 'narrow') app.dataset.drawer = '';
  });
}

/** Arranque: construye diálogos, vistas, feed y paneles; aplica estado inicial. */
function init() {
  buildDialogs();
  for (const [name, build] of Object.entries(views)) build($(`[data-view="${name}"]`));
  $('[data-slot="side-head"]').prepend(tabs([['ahora', 'Ahora', 'PA-01'], ['trabajo', 'Trabajo', 'PA-01'], ['registro', 'Registro', 'PA-01']], 'ahora'));
  const mm = $('[data-menu="attach"]'); for (const [n, mb] of SAMPLE_FILES) mm.append(btn(`${n} · ${mb} MiB`, 'attach.add', `${n}|${mb}`, { role: 'menuitem', 'data-fn': /\.(png|pdf)$/.test(n) && mb <= 16 ? 'CO-07' : 'CO-07 CO-16' }));
  mm.append(btn('Pegar imagen del portapapeles', 'attach.paste', null, { role: 'menuitem', 'data-fn': 'CO-08' }));
  renderSide(); renderFeed(); renderSwarm(); renderQuestions(); renderShip(); renderAttach(); setConn('ok'); applyAP();
  wireControls(); go('chat'); applyState();
  $$('[data-menu]').forEach((m) => { m.hidden = true; });
}
/* Ganchos de render/vista/estado: envuelven las funciones sin cambiar su comportamiento. */
const hook = (fn, type, detail) => (...a) => { const r = fn(...a); emit(type, typeof detail === 'function' ? detail(...a) : detail); return r; };
renderTree = hook(renderTree, 'render', { part: 'tree' });
renderTabs = hook(renderTabs, 'render', { part: 'tabs' });
renderHeader = hook(renderHeader, 'render', { part: 'header' });
renderFeed = hook(renderFeed, 'render', { part: 'feed' });
renderQuestions = hook(renderQuestions, 'render', { part: 'questions' });
renderQueue = hook(renderQueue, 'render', { part: 'queue' });
renderSwarm = hook(renderSwarm, 'render', { part: 'swarm' });
renderShip = hook(renderShip, 'render', { part: 'ship' });
renderSide = hook(renderSide, 'render', { part: 'side' });
renderConv = hook(renderConv, 'render', { part: 'conv' });
renderMissionRows = hook(renderMissionRows, 'render', { part: 'mis-rows' });
renderMission = hook(renderMission, 'render', { part: 'mis-detail' });
renderTeams = hook(renderTeams, 'render', { part: 'teams' });
renderBib = hook(renderBib, 'render', { part: 'bib' });
renderPerms = hook(renderPerms, 'render', { part: 'perms' });
renderInst = hook(renderInst, 'render', { part: 'inst' });
renderPalette = hook(renderPalette, 'render', { part: 'palette' });
renderWorktrees = hook(renderWorktrees, 'render', { part: 'worktrees' });
go = hook(go, 'view', (view, sub) => ({ view, sub }));
applyState = hook(applyState, 'state', () => ({ st: S.st, conn: S.conn }));
setConn = hook(setConn, 'conn', (v) => ({ conn: v }));
window.Contrato = { emit, on, h, btn, S, acts, dialogs, views, commands, go, subview, openDialog, closeDialog, setSt, setConn, toast, applyState, runCommand, SESSIONS, MISSIONS };
init();
emit('ready', {});
})();
