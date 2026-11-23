/* Capa de la piel Turbo Azul (IDE de DOS de Borland) sobre el contrato funcional. La lógica, el enrutado, la paleta y los atajos son de ../revamp-ui/contrato.js; aquí solo vive lo propio de la piel: barra de menú con desplegables armados desde la tabla de comandos del contrato, mascotas, selección que se desliza en el árbol, zoom [↑] de ventana, Error 200 con su código fuente, diálogo de compilación al reiniciar, Ship it como Make → Linking → Run, pitido del altavoz y el POST de arranque. Se engancha con Contrato.on(...); no toca el estado. Teclas propias: R/L/A en el estado error y Esc (cerrar menú, Ship it o zoom). Animación con anime.js vía fx.js (solo transform/opacity; tiempos en motion.config.js). */
import { animate } from 'anime';
import { applyCssTokens, calm, motion as M } from './motion.config.js';
import { drawMascot, setMood, KINDS } from './mascots.js';
import { cutIn, slideSel, pop, zoomFrom, openWindow, menuIn, permitIn, errorDrop, say as bubbleSay, recompile, createLaunch } from './fx.js';

const C = window.Contrato;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), mdrop = $('#mdrop'), treeBody = $('[data-slot="tree-body"]');
const opts = { sound: false };

const BUBBLE = { running: 'compilando…', waiting: '¿permiso?', idle: 'listo', error: 'Error 200' };
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const KIND_LABEL = { bicho: 'Bicho', dialogo: 'Diálogo', cursor: 'Cursor' };
const VIEW_TITLE = { chat: 'Chat', conv: 'Historial', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca', ajustes: 'Ajustes', apariencia: 'Apariencia', permisos: 'Permisos', instalacion: 'Instalación', firstrun: 'Primer arranque', mundo: 'Modo Mundo' };
const LAYOUT_LABEL = { marcos: 'Marcos', zen: 'Zen', original: 'Original' };
const ERR_LOG = "Runtime error 200 at 0000:0A4F\n  thread 'main' panicked at src/migrate.rs:88:17:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: recompilar reanuda desde el último paso.";
const FILE_LINES = 1203;
let mascotKind = 'bicho';
let curSt = app.dataset.st, prevSt = curSt, curView = app.dataset.view;
applyCssTokens();
if (navigator.webdriver) document.documentElement.dataset.wd = '1';

/** Refleja el nivel de movimiento de la apariencia del contrato en <body>, donde lo leen calm() y k(). */
function mirrorMotion() { document.body.dataset.motion = app.dataset.motion || 'full'; }
new MutationObserver(mirrorMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
mirrorMotion();

/* ── sonido: beep corto del altavoz del PC (onda cuadrada, interruptor «Sonido» de Apariencia) ── */
function bell(n = 1) {
  if (!opts.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.13;
    o.type = 'square'; o.frequency.value = 880; v.gain.setValueAtTime(0.03, t); v.gain.setValueAtTime(0.001, t + 0.09);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.1);
  }
}

/* ── mascotas: rail, estado vacío, Error 200 y tarjeta de arranque ── */
const hosts = () => ['#mascot-cv', '#big-mascot', '#err-mascot', '#boot-mascot'].map((s) => $(s)).filter(Boolean);
const mood = () => MOOD[app.dataset.st] ?? 'idle';
function paintMascots() {
  for (const h of hosts()) drawMascot(h, mascotKind, h.id === 'mascot-cv' ? 'sm' : 'big');
  setMood(mood());
}

/** Cambia la figura de la mascota (bicho, diálogo, cursor) y la refleja en la vista Apariencia. */
function setKind(kind) {
  if (!KINDS.includes(kind)) return;
  mascotKind = kind; paintMascots(); pop($('#mascot'));
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = kind;
  bell(1);
}
$('#mascot').addEventListener('click', () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]));

/** Las opciones del selector de mascota y el interruptor de sonido de Apariencia se ajustan a esta piel. */
function skinAppearance() {
  const sel = $('select[data-onchange="ap.mascot"]');
  if (sel && !sel.dataset.skinned) {
    sel.dataset.skinned = '1';
    sel.replaceChildren(...KINDS.map((x) => Object.assign(document.createElement('option'), { value: x, textContent: KIND_LABEL[x] })));
    sel.value = mascotKind;
  }
  const snd = $('input[data-onchange="ap.sound"]'); if (snd && !snd.dataset.skinned) { snd.dataset.skinned = '1'; snd.checked = opts.sound; }
}

/* ── árbol: barra de selección cian que se desliza bajo la fila activa ── */
const sel = Object.assign(document.createElement('div'), { className: 'sel' });
let selPlaced = false;

/** Coloca la barra bajo la fila activa; con `animated` se desliza a saltos. */
function placeSel(animated = true) {
  if (sel.parentElement !== treeBody) treeBody.prepend(sel);
  const r = $('[data-role="row"][data-active="true"]', treeBody);
  if (!r || r.offsetParent === null) { sel.style.opacity = 0; selPlaced = false; return; }
  sel.style.opacity = 1;
  const y = r.getBoundingClientRect().top - treeBody.getBoundingClientRect().top + treeBody.scrollTop, h = r.offsetHeight;
  if (animated && selPlaced) slideSel(sel, y, h); else { sel.style.height = `${h}px`; sel.style.transform = `translateY(${y}px)`; }
  selPlaced = true;
}

/* ── zoom [↑]: la ventana activa ocupa todo el escritorio y vuelve a su sitio ── */
const WINDOWS = ['tree', 'center', 'side'];
const winEl = (n) => $(`[data-region="${n}"]`);
function toggleZoom(name) {
  const el = winEl(name); if (!el) return;
  const on = app.dataset.zoom !== 'on';
  if (on && el.offsetParent === null) return;
  const from = el.getBoundingClientRect();
  for (const n of WINDOWS) winEl(n).classList.toggle('zoomed', on && n === name);
  app.dataset.zoom = on ? 'on' : 'off'; app.dataset.focus = name;
  zoomFrom(el, from); bell(1);
  requestAnimationFrame(() => placeSel(false));
}
document.addEventListener('click', (e) => { const z = e.target.closest('[data-zoom-for]'); if (z) toggleZoom(z.dataset.zoomFor); });
document.addEventListener('pointerdown', (e) => { const r = e.target.closest('[data-region]'); if (r && WINDOWS.includes(r.dataset.region) && app.dataset.zoom !== 'on') app.dataset.focus = r.dataset.region; });

/* ── Error 200: el registro real se escribe como en la consola ── */
let errTimer = 0;
function typeErr() {
  clearInterval(errTimer);
  const log = $('#err-log'); let i = 0;
  log.textContent = '';
  errTimer = setInterval(() => { log.textContent = ERR_LOG.slice(0, calm() ? ERR_LOG.length : (i += 6)); if (calm() || i >= ERR_LOG.length) clearInterval(errTimer); }, 22);
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-skin="log"]')) return;
  if (app.dataset.side === 'off' || (app.dataset.narrow === 'on' && app.dataset.drawer !== 'side')) C.acts['panel.toggle']?.();
  $('[data-region="side"] [data-tab="registro"]')?.click();
});

/* ── estado global: mascota, globo y entrada de las piezas ── */
function onState({ st }) {
  prevSt = curSt; curSt = st;
  setMood(mood());
  if (prevSt === st) return;
  pop($('#mascot')); bubbleSay($('#bubble'), BUBBLE[mood()]);
  cutIn('[data-role="col"] > *, [data-role="empty"] > *', { each: 40, ms: 240 });
  if (st === 'permiso') permitIn($('[data-role="perm"]:not([hidden])'));
  if (st === 'error') {
    errorDrop(winEl('center'), $('.panic')); typeErr(); bell(3);
    setTimeout(() => $('.panic')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }), 360);
  }
}

/* ── vistas: la ventana nueva crece desde el botón del rail hasta el marco central ── */
function onView({ view }) {
  skinAppearance();
  const t = $('#center-title'); if (t) t.textContent = ` ${VIEW_TITLE[view] ?? view} `;
  if (view === curView) return;
  curView = view; bell(1);
  const from = $(`[data-region="rail"] [data-act="view.go"][data-arg="${view}"]`) ?? $('[data-region="rail"]');
  openWindow($('#zoombox'), from.getBoundingClientRect(), winEl('center').getBoundingClientRect());
}

/* ── barra de menú: los desplegables salen de la tabla de comandos del contrato (misma etiqueta, mismo atajo, misma precondición) ── */
const cmd = (id) => { const c = C.commands.find((x) => x.id === id); return c && { label: c.label, kb: (c.keys ?? '').replace(/\+/g, ' '), run: () => C.runCommand(c) }; };
const own = (label, kb, run) => ({ label, kb, run });
const MENUS = {
  sistema: [own('Acerca de DeskPilot…', '', () => C.toast('DeskPilot · Turbo Azul · prototipo del revamp')), cmd('mundo.on'), cmd('go.apariencia'), cmd('ui.reload'), cmd('app.quit')],
  archivo: [cmd('tab.new'), cmd('project.open'), cmd('project.add'), cmd('project.github'), null, cmd('tab.rename'), cmd('tab.close'), cmd('chat.export'), null, cmd('app.quit')],
  editar: [cmd('chat.search'), cmd('chat.select'), cmd('chat.copylast'), cmd('chat.paste'), cmd('chat.compact')],
  ejecutar: [cmd('chat.shipit'), cmd('chat.restart'), cmd('chat.interrupt'), null, cmd('perm.allow'), cmd('perm.deny'), null, cmd('chat.model'), cmd('chat.perm')],
  agentes: [cmd('go.mis'), cmd('mission.new'), cmd('team.menu'), cmd('swarm.history'), cmd('worktrees.open'), cmd('analysis.open'), null, ...KINDS.map((k) => own(`Mascota: ${KIND_LABEL[k]}`, '', () => setKind(k)))],
  ventana: [cmd('tree.toggle'), cmd('panel.toggle'), cmd('chat.layout'), own('Zoom de la ventana activa', '[↑]', () => toggleZoom(['tree', 'side'].includes(app.dataset.focus) ? app.dataset.focus : 'center')), null, cmd('tab.prev'), cmd('tab.next'), cmd('project.next'), cmd('project.prev'), null, cmd('go.chat'), cmd('go.conv'), cmd('go.uso')],
  ayuda: [cmd('palette.toggle'), cmd('go.bib'), cmd('bib.plans'), cmd('go.ajustes'), cmd('go.permisos'), cmd('go.instalacion'), cmd('firstrun')],
};
let openKey = null;
function closeMenu() { mdrop.hidden = true; openKey = null; for (const m of $$('[data-mb]')) m.setAttribute('aria-expanded', 'false'); }
function openMenu(key) {
  const btn = $(`[data-mb="${key}"]`); if (!btn) return;
  openKey = key;
  for (const m of $$('[data-mb]')) m.setAttribute('aria-expanded', String(m === btn));
  mdrop.replaceChildren(...MENUS[key].map((it) => {
    if (!it) return document.createElement('hr');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'mdi'; b.setAttribute('role', 'menuitem');
    b.append(Object.assign(document.createElement('span'), { textContent: it.label }), Object.assign(document.createElement('kbd'), { textContent: it.kb }));
    b.addEventListener('click', () => { closeMenu(); it.run(); });
    return b;
  }));
  const a = app.getBoundingClientRect(), r = btn.getBoundingClientRect();
  mdrop.style.left = `${Math.max(0, Math.min(r.left - a.left, a.width - 330))}px`; mdrop.style.top = `${r.bottom - a.top}px`;
  mdrop.hidden = false; menuIn(mdrop);
}
for (const m of $$('[data-mb]')) {
  m.addEventListener('click', () => (openKey === m.dataset.mb ? closeMenu() : openMenu(m.dataset.mb)));
  m.addEventListener('mouseenter', () => { if (openKey && openKey !== m.dataset.mb) openMenu(m.dataset.mb); });
}
document.addEventListener('pointerdown', (e) => { if (openKey && !e.target.closest('[data-mb], #mdrop')) closeMenu(); });
mdrop.addEventListener('keydown', (e) => {
  const items = $$('.mdi', mdrop), i = items.indexOf(document.activeElement), keys = Object.keys(MENUS), ki = keys.indexOf(openKey);
  const to = { ArrowDown: () => items[(i + 1) % items.length].focus(), ArrowUp: () => items[(i - 1 + items.length) % items.length].focus(), ArrowRight: () => { openMenu(keys[(ki + 1) % keys.length]); $('.mdi', mdrop).focus(); }, ArrowLeft: () => { openMenu(keys[(ki - 1 + keys.length) % keys.length]); $('.mdi', mdrop).focus(); } }[e.key];
  if (to) { e.preventDefault(); to(); }
});

/* ── Ship it: Make → Linking → Run con pantalla de ejecución y el fuego de texto ── */
const launch = createLaunch($('#launch'), { onPhase: (_, t) => { $('#launch-t').textContent = t; }, bell });
let launchOpener = null;
function openLaunch() { launchOpener = document.activeElement; closeMenu(); $('#launch').hidden = false; launch.start(); $('#launch-x').focus({ preventScroll: true }); }
function closeLaunch() { if ($('#launch').hidden) return; $('#launch').hidden = true; launch.stop(); launchOpener?.focus?.({ preventScroll: true }); }
$('#launch-x').addEventListener('click', closeLaunch);

/* ── reiniciar y retomar: el diálogo de compilación cuenta las líneas ── */
function recompileNow() {
  const fromErr = prevSt === 'error' || curSt === 'error';
  bubbleSay($('#bubble'), fromErr ? 'recompilando MIGRATE.PAS' : 'Make: recompilando'); bell(1);
  recompile($('#compile'), () => { bubbleSay($('#bubble'), 'compilación correcta'); bell(2); }, fromErr ? { file: 'MIGRATE.PAS', total: 1480 } : { file: 'DESKPILOT.PAS', total: FILE_LINES });
}

/* ── acciones del contrato que la piel acompaña ── */
const ACT = {
  'ship.go': openLaunch,
  'ap.mascot': (arg) => setKind(arg),
  'ap.sound': (arg) => { opts.sound = !!arg; bell(2); },
  'chat.restart': recompileNow,
  'session.select': () => { bell(1); requestAnimationFrame(() => placeSel(true)); },
  'perm.allow': () => bell(1),
};
C.on('act', ({ act, arg }) => ACT[act]?.(arg));
C.on('view', onView);
C.on('state', onState);
C.on('dialog', ({ open, dlg }) => { if (open) { permitIn(dlg); bell(1); } });
C.on('menu', ({ open, el }) => { if (open && el) menuIn(el); });
C.on('toast', ({ el }) => { if (el) cutIn([el], { ms: 160 }); });
C.on('conn', ({ conn }) => { if (conn !== 'ok') bubbleSay($('#bubble'), conn === 'down' ? 'sin conexión' : 'servicio antiguo'); });
C.on('render', ({ part }) => { skinAppearance(); if (part === 'tree') placeSel(true); });

/* ── teclas propias: R/L/A en el estado error (recompilar, registro, pedir ayuda) y Esc ── */
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (openKey) { closeMenu(); return; }
    if (!$('#launch').hidden) { e.preventDefault(); closeLaunch(); return; }
    if (app.dataset.zoom === 'on' && !$('dialog[open]')) toggleZoom(app.dataset.focus);
    return;
  }
  if (app.dataset.st !== 'error' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || $('dialog[open]')) return;
  const target = { r: '.panic [data-skin="retry"]', l: '.panic [data-skin="log"]', a: '.panic [data-act="composer.fill"]' }[e.key.toLowerCase()];
  if (target) { e.preventDefault(); $(target)?.click(); }
});

/* ── cajones y viewport angosto ── */
const drawerBg = $('#drawer-bg');
drawerBg.addEventListener('click', () => C.acts[app.dataset.drawer === 'side' ? 'panel.toggle' : 'tree.toggle']?.());
new MutationObserver(() => {
  drawerBg.hidden = !(app.dataset.narrow === 'on' && app.dataset.drawer);
  const lay = $('.fk[data-act="chat.layout"]'); if (lay) lay.lastChild.textContent = ` ${LAYOUT_LABEL[app.dataset.layout] ?? 'Marcos'}`;
  requestAnimationFrame(() => placeSel(false));
}).observe(app, { attributes: true, attributeFilter: ['data-drawer', 'data-narrow', 'data-tree', 'data-layout'] });
const narrowMq = matchMedia('(max-width: 1100px)');
const syncNarrow = () => {
  const v = narrowMq.matches ? 'on' : 'off';
  if (app.dataset.narrow === v) return;
  app.dataset.narrow = v; app.dataset.drawer = '';
  $$('[data-ctl="narrow"] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
};
C.acts['ap.skin']?.('turbo');
narrowMq.addEventListener('change', syncNarrow);
if (narrowMq.matches) syncNarrow();

/* ── sparkline, spinner del DOS, reloj y latencia ── */
const sparkData = Array.from({ length: 12 }, () => Math.random());
const sparkEl = $('#spark-s');
sparkEl.replaceChildren(...sparkData.map(() => document.createElement('i')));
const paintSpark = () => $$('i', sparkEl).forEach((el, i) => { el.style.transform = `scaleY(${Math.max(0.08, sparkData[i]).toFixed(2)})`; });
paintSpark();
setInterval(() => {
  const busy = app.dataset.st === 'trabajando';
  sparkData.shift(); sparkData.push(busy ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); paintSpark();
}, 520);
const SPIN = ['|', '/', '-', '\\']; let spinI = 0;
setInterval(() => { $('#spin').textContent = app.dataset.st === 'trabajando' && !calm() ? SPIN[spinI++ % 4] : '·'; }, 240);
const tick = () => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); };
setInterval(tick, 1000); tick();

/* ── arranque: POST de BIOS con prueba de memoria, tarjeta de presentación y escritorio ── */
const POST = ['DeskPilot BIOS v7.0  (C) 1983-1992 Borland Intl.', '', 'CPU: 80486DX  33 MHz', 'Memoria base: {MEM}K  OK', 'Disco C: TURBO.EXE · 2 sesiones · 4 subagentes', '', 'Cargando Turbo Azul...'];
function bootSeq() {
  const el = $('#boot'), post = $('#boot-post'), card = $('#boot-card');
  el.classList.add('on'); el.style.opacity = 1; card.hidden = true; post.hidden = false;
  let done = false; const timers = [];
  const end = () => {
    if (done) return; done = true; removeEventListener('keydown', end); timers.forEach(clearTimeout); clearInterval(tickPost);
    const off = () => { el.classList.remove('on'); cutIn('[data-region="rail"], [data-region="tree"], [data-region="center"], [data-region="side"]', { each: 80, ms: 280 }); bell(1); placeSel(false); };
    if (calm()) { off(); return; }
    animate(el, { opacity: [1, 0], duration: M.boot.out, ease: 'linear', onComplete: () => { off(); el.style.opacity = 1; } });
  };
  const full = POST.join('\n').replace('{MEM}', '640');
  let n = calm() ? full.length : 0;
  const tickPost = setInterval(() => {
    n = Math.min(full.length, n + 5);
    post.textContent = full.slice(0, n).replace('640K', `${Math.min(640, Math.round((n / full.length) * 640 * 2))}K`) + (n < full.length ? '_' : '');
    if (n < full.length) return;
    clearInterval(tickPost);
    timers.push(setTimeout(() => {
      post.hidden = true; card.hidden = false; bell(1);
      if (!calm()) animate(card, { opacity: [0, 1], translateY: [-12, 0], duration: M.permit.ms, ease: M.permit.ease });
      timers.push(setTimeout(end, calm() ? 0 : M.boot.hold));
    }, calm() ? 0 : 320));
  }, 24);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── inicio ── */
paintMascots();
onState({ st: curSt });
$('#center-title').textContent = ` ${VIEW_TITLE[curView] ?? curView} `;
requestAnimationFrame(() => placeSel(false));
document.fonts?.ready.then(() => placeSel(false));
new ResizeObserver(() => placeSel(false)).observe(treeBody);
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.webdriver && !new URLSearchParams(location.search).has('noboot')) bootSeq();
