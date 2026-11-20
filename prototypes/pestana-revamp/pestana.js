/* Piel Pestaña Amarilla del revamp: todo el comportamiento del wireframe con identidad BeOS (cada sesión es una ventana con su pestaña amarilla, Deskbar, ProcessController por hilo, error que desprende la ventana, Ship it que lanza la pila al Deskbar). Animación con anime.js vía fx.js; tiempos en motion.config.js. */
import { applyCssTokens, calm } from './motion.config.js';
import { drawMascot, setMood, KINDS } from './mascots.js';
import { cutIn, zoomIn, slideSel, pop, countUp, fillBar, permitIn, detach, snapBack, swapView, say as bubbleSay, slam, createLaunch } from './fx.js';
import { animate } from 'anime';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const motion = { level: 'full', sound: false };
const BUBBLE = { running: 'hilos en marcha…', waiting: '¿me das permiso?', idle: 'zzz…', error: 'se desprendió un hilo' };
const MOOD = { trabajando: 'running', permiso: 'waiting', vacio: 'idle', error: 'error' };
const STATE_LABEL = { trabajando: 'TRABAJANDO', permiso: 'PERMISO', vacio: 'LISTA', error: 'ERROR' };
let mascotKind = 'ventana';
applyCssTokens();

/* ── pestañas amarillas de cada ventana: casilla de cierre y título ── */
for (const p of $$('.pane[data-title]')) {
  const t = document.createElement('div'); t.className = 'wtab';
  t.innerHTML = '<i class="box"></i><b></b>';
  $('b', t).textContent = p.dataset.title; p.prepend(t);
}

/* ── controles del prototipo (mismos grupos del wireframe) ── */
for (const grp of $$('[data-ctl]')) {
  const key = grp.dataset.key ?? grp.dataset.ctl;
  grp.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setCtl(key, b.dataset.v); });
}
function setCtl(key, v) {
  app.dataset[key] = v;
  if (key === 'narrow') { win.dataset.narrow = v; if (v === 'on') { app.dataset.tree = 'off'; app.dataset.side = 'off'; syncCtl('tree'); syncCtl('side'); } }
  if (key === 'st') applyState(v);
  syncCtl(key, v);
  syncDrawerBg();
  if (key === 'tree' || key === 'narrow') requestAnimationFrame(() => placeSel(false));
  if ((key === 'tree' || key === 'side') && v === 'on') zoomIn(`.${key === 'tree' ? 'tree' : 'side'}.pane`, { each: 0 });
}
function syncCtl(key, v = app.dataset[key]) {
  for (const g of $$(`[data-ctl="${key}"]`)) for (const x of $$('button', g)) x.setAttribute('aria-pressed', String(x.dataset.v === v));
}
const syncDrawerBg = () => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && (app.dataset.tree === 'on' || app.dataset.side === 'on')); };
$('#drawer-bg').onclick = () => { app.dataset.tree = 'off'; app.dataset.side = 'off'; syncCtl('tree'); syncCtl('side'); syncDrawerBg(); };

/* ── foco de ventana: la activa lleva la pestaña amarilla y se asienta ── */
for (const p of $$('.pane[data-pane]')) p.addEventListener('pointerdown', () => {
  if (app.dataset.focus === p.dataset.pane) return;
  app.dataset.focus = p.dataset.pane;
  if (!calm()) animate($('.wtab', p), { translateY: [3, 0], duration: 240, ease: 'outBack' });
});

/* ── mascotas ── */
const mascotHosts = () => [$('#mascot-cv'), $('#big-mascot'), $('#err-mascot')];
const mood = () => MOOD[app.dataset.st];
function paintMascots() {
  for (const h of mascotHosts()) drawMascot(h, mascotKind, h.id === 'mascot-cv' ? 'sm' : 'lg');
  setMood(mood());
}
function setKind(kind) { mascotKind = kind; paintMascots(); for (const b of $$('.look [data-k]')) b.setAttribute('aria-pressed', String(b.dataset.k === kind)); bell(1); pop($('#mascot')); }
$('#mascot').onclick = () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]);
for (const b of $$('.look [data-k]')) b.onclick = () => setKind(b.dataset.k);

/* ── estado global ── */
let curState = app.dataset.st;
function applyState(st) {
  const prev = curState;
  curState = st; app.dataset.st = st;
  $('#mode').textContent = STATE_LABEL[st];
  setMood(MOOD[st]);
  if (prev === st) return;
  pop($('#mascot')); bubbleSay($('#bubble'), BUBBLE[MOOD[st]]);
  cutIn('.col > *, .empty > *', { each: 46, ms: 300 });
  if (prev === 'error') $('#panic').style.transform = '';
  if (st === 'permiso') { say('permiso pedido · esperando tu decisión', 'k'); permitIn($('#perm')); }
  if (st === 'error') { detach($('#panic')); typeErr(); bell(3); setTimeout(() => $('#panic').scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }), 480); }
  if (st === 'trabajando') typeFeed(); else clearInterval(typeTimer);
}

/* ── barras, ProcessController y sparklines (todo por transform) ── */
for (const b of $$('.bar[data-fill]')) fillBar(b, +b.dataset.fill);
let edit = 0.4;
setInterval(() => { if (app.dataset.st === 'trabajando') { edit = edit >= 1 ? 0.1 : edit + 0.07; $('#edit-bar').firstElementChild.style.transform = `scaleX(${edit})`; } }, 320);

const AGENTS = [['visual-ux', 1], ['funcional', 1], ['estructural', 0], ['accesibilidad', 1]];
const pcLoad = AGENTS.map(([, on]) => (on ? 0.5 : 0.04));
$('#pc').replaceChildren(...AGENTS.map(([n]) => {
  const r = document.createElement('div'); r.className = 'pc-r';
  r.innerHTML = '<span class="pc-n"></span><span class="pc-led"></span><span class="pc-b"><i></i></span>';
  $('.pc-n', r).textContent = n; return r;
}));
function pcPaint() { $$('.pc-r').forEach((r, i) => { r.dataset.on = String(AGENTS[i][1] === 1 && app.dataset.st === 'trabajando'); $('.pc-b i', r).style.transform = `scaleX(${Math.max(0.03, pcLoad[i])})`; }); }
setInterval(() => {
  const busy = app.dataset.st === 'trabajando';
  AGENTS.forEach(([, on], i) => { pcLoad[i] = on && busy ? 0.25 + Math.random() * 0.7 : on ? 0.06 : 0.04; });
  pcPaint();
}, 700);
pcPaint();

const sparkData = { 'spark-a': Array.from({ length: 24 }, () => Math.random()), 'spark-w': [.2, .35, .5, .3, .62, .8, .42].flatMap((v) => [v, v]), 'spark-s': Array.from({ length: 12 }, () => Math.random()) };
for (const [id, d] of Object.entries(sparkData)) $('#' + id).replaceChildren(...d.map(() => document.createElement('i')));
function spark(id) { $$('i', $('#' + id)).forEach((el, i) => { el.style.transform = `scaleY(${Math.max(0.08, sparkData[id][i])})`; }); }
Object.keys(sparkData).forEach(spark);
setInterval(() => {
  const busy = app.dataset.st === 'trabajando';
  for (const id of ['spark-a', 'spark-s']) { const d = sparkData[id]; d.shift(); d.push(busy ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); spark(id); }
}, 520);

/* ── texto que se escribe ── */
const typed = $('#typed'); let typeTimer = 0;
function typeFeed() {
  clearInterval(typeTimer);
  const full = typed.dataset.text; let i = 0;
  typed.textContent = '';
  typeTimer = setInterval(() => {
    if (calm()) i = full.length;
    typed.textContent = full.slice(0, (i += 2));
    if (i >= full.length) clearInterval(typeTimer);
  }, 26);
}
typeFeed();

/* ── error: hilo desprendido con el registro real ── */
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1 }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: reintentar reanuda desde el último paso.";
let errTimer = 0;
function typeErr() {
  clearInterval(errTimer);
  const log = $('#err-log'); let i = 0; log.textContent = '';
  errTimer = setInterval(() => { log.textContent = ERR_LOG.slice(0, calm() ? ERR_LOG.length : (i += 6)); if (calm() || i >= ERR_LOG.length) clearInterval(errTimer); }, 22);
}
function retry() {
  if (app.dataset.st !== 'error') return;
  say('reintento: reanudando migrate.rs', 'k'); bell(1);
  snapBack($('#panic'), () => setCtl('st', 'trabajando'));
}
$('#err-retry').onclick = retry;
$('#err-log-btn').onclick = () => itab('registro');
$('#err-help').onclick = () => { snapBack($('#panic'), () => setCtl('st', 'trabajando')); say('ayuda pedida al agente', 'k'); };

/* ── sonido: campanilla corta de onda senoidal ── */
function bell(n = 1) {
  if (!motion.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.13;
    o.type = 'sine'; o.frequency.value = 660; v.gain.setValueAtTime(0.04, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.22);
  }
}

/* ── vistas del Deskbar ── */
const VIEWS = { chat: 'Chat', hist: 'Conversaciones', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca' };
const stub = document.createElement('div'); stub.className = 'view-stub'; $('#feed').append(stub);
for (const b of $$('.rail .ico[data-view]')) b.onclick = () => showView(b);
function showView(b) {
  if (b.classList.contains('on')) return;
  for (const x of $$('.rail .ico[data-view]')) x.classList.toggle('on', x === b);
  swapView($('#feed'), () => {
    app.dataset.view = b.dataset.view;
    stub.innerHTML = '<b class="ptl"></b><small>vista en fase siguiente</small>';
    $('.ptl', stub).textContent = VIEWS[b.dataset.view];
  });
  bell(1);
}

/* ── Tracker: bloque de selección que se desliza ── */
const sel = $('#sel'), treeBody = $('#tree-body');
function placeSel(animated = true) {
  const r = $('.row.on', treeBody);
  if (!r || r.offsetParent === null) { sel.style.opacity = 0; return; }
  sel.style.opacity = 1;
  const y = r.getBoundingClientRect().top - treeBody.getBoundingClientRect().top + treeBody.scrollTop, h = r.offsetHeight;
  if (animated) slideSel(sel, y, h); else { sel.style.height = `${h}px`; sel.style.transform = `translateY(${y}px)`; }
}
for (const r of $$('.row[data-sess]')) r.onclick = () => selectSess(r);
function selectSess(r) {
  for (const x of $$('.row.on')) x.classList.remove('on');
  r.classList.add('on'); placeSel();
  $('#ttl').textContent = $('.t', r).textContent;
  $('#sub').textContent = `${r.closest('.grp-p')?.querySelector('.proj')?.textContent.replace(/[▾▸+\d]/g, '').trim() || 'misiones'} · master`;
  setCtl('st', r.dataset.st);
  if (app.dataset.narrow === 'on') { app.dataset.tree = 'off'; syncCtl('tree'); syncDrawerBg(); }
  bell(1);
}
for (const p of $$('.proj')) p.onclick = (e) => {
  if (e.target.closest('.plus')) { say('nueva sesión en ' + p.textContent.replace(/[▾▸+\d]/g, '').trim(), 'k'); return; }
  const g = p.parentElement, open = g.dataset.open !== 'true';
  g.dataset.open = String(open); p.setAttribute('aria-expanded', String(open)); $('b', p).textContent = open ? '▾' : '▸';
  if (open) cutIn($$('.row', g), { each: 30, ms: 240 });
  placeSel(false);
};
$('#arch').onclick = (e) => { const o = e.currentTarget.getAttribute('aria-expanded') !== 'true'; e.currentTarget.setAttribute('aria-expanded', String(o)); $('.arch').hidden = !o; };
$('#filter').oninput = (e) => {
  const q = e.target.value.toLowerCase();
  for (const g of $$('.grp-p')) {
    const rows = $$('.row', g), hit = rows.filter((r) => r.textContent.toLowerCase().includes(q) || g.textContent.toLowerCase().includes(q));
    if (q) g.dataset.open = String(hit.length > 0);
    for (const r of rows) r.style.display = !q || hit.includes(r) ? '' : 'none';
    g.style.display = !q || hit.length ? '' : 'none';
  }
  placeSel(false);
};
$('#fold-tree').onclick = () => { app.dataset.tree = 'off'; syncCtl('tree'); syncDrawerBg(); };
$('#fold-side').onclick = () => { app.dataset.side = 'off'; syncCtl('side'); syncDrawerBg(); };
$('#new-sess').onclick = () => say('nueva sesión · selecciona proyecto', 'k');

/* ── sesiones recientes: pestañas sobre la ventana ── */
for (const t of $$('.recent .tab')) t.onclick = () => {
  for (const x of $$('.recent .tab')) x.classList.toggle('on', x === t);
  if (!calm()) animate(t, { translateY: [3, 0], duration: 240, ease: 'outBack' });
};

/* ── inspector: pestañas ── */
function itab(name) {
  app.dataset.itab = name;
  for (const t of $$('.stab')) { t.classList.toggle('on', t.dataset.itab === name); t.setAttribute('aria-selected', String(t.dataset.itab === name)); }
  for (const s of $$('section[data-pane]')) s.hidden = s.dataset.pane !== name;
  if (app.dataset.side === 'off') { app.dataset.side = 'on'; syncCtl('side'); }
  cutIn($$(`section[data-pane="${name}"] .card`), { each: 70, ms: 300 });
  if (name === 'estado') for (const m of $$('.meter')) { countUp($('.top b', m), 42); fillBar($('.bar', m), 0.42); }
}
for (const t of $$('.stab')) t.onclick = () => itab(t.dataset.itab);
for (const b of $$('[data-itab-go]')) b.onclick = () => itab(b.dataset.itabGo);

/* ── registro en vivo ── */
const log = $('#log'); let logN = 0;
const LOG = ['Read App.svelte (193 l)', 'Bash rg -n "Box" SidePanel.svelte', 'Edit styles/tokens.css +6 −2', 'subagente visual-ux: Read Tree.svelte', 'subagente funcional: inventario', 'Bash npm run build (esperando permiso)', 'contexto 42 %'];
function say(msg, cls = '') {
  const d = document.createElement('div'); if (cls) d.className = cls;
  d.textContent = `${new Date().toLocaleTimeString('es-CL')} ${msg}`; log.prepend(d); $('#log-n').textContent = ++logN;
}
LOG.forEach((m) => say(m));
setInterval(() => { if (app.dataset.st === 'trabajando') say(LOG[Math.floor(Math.random() * LOG.length)]); }, 3500);

/* ── permiso: Y/N ── */
function permit(yes) {
  if (app.dataset.st !== 'permiso') return;
  say(yes ? 'permiso concedido: npm run build' : 'permiso denegado', yes ? 'k' : 'e');
  bell(yes ? 1 : 2); setCtl('st', yes ? 'trabajando' : 'vacio');
}
$('#perm-y').onclick = () => permit(true); $('#perm-n').onclick = () => permit(false);

/* ── composer ── */
const input = $('#input');
function send() {
  const v = input.value.trim(); if (!v) return;
  const u = document.createElement('div'); u.className = 'msg-u'; u.innerHTML = '<b class="pr">tú</b> ';
  u.append(document.createTextNode(v));
  $('#col').insertBefore(u, $('.msg-a')); cutIn([u]);
  input.value = ''; setCtl('st', 'trabajando'); say('enviado: ' + v); bell(1); $('#feed').scrollTop = 0;
}
$('#send').onclick = send; $('#stop').onclick = () => { setCtl('st', 'vacio'); say('detenido por el usuario', 'e'); };
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
for (const s of $$('[data-sug]')) s.onclick = () => { input.value = s.dataset.sug; input.focus(); };

/* ── terminal ── */
const TERM = { 'git status': 'On branch master\nChanges not staged: 4 archivos', help: 'git status · ls · date · clear', ls: 'crates  docs  prototypes  reviews', date: () => new Date().toString() };
function toggleTerm() { app.dataset.term = app.dataset.term === 'open' ? 'closed' : 'open'; syncCtl('term'); if (app.dataset.term === 'open') $('#term-in').focus(); }
$('#tgl-term').onclick = toggleTerm;
$('#term-in').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const cmd = e.target.value.trim(), out = $('#term-out');
  if (cmd === 'clear') out.textContent = '';
  else { const r = TERM[cmd]; out.append(Object.assign(document.createElement('div'), { textContent: `$ ${cmd}\n${cmd ? (typeof r === 'function' ? r() : r ?? `${cmd}: orden no encontrada`) : ''}`, style: 'white-space:pre-wrap' })); }
  e.target.value = ''; $('#term-body').scrollTop = 1e6;
});

/* ── paleta de comandos ── */
const CMDS = [['Nueva sesión', 'Ctrl N', () => $('#new-sess').click()], ['Alternar terminal', 'Ctrl `', toggleTerm], ['Plegar sesiones', '', () => $('#fold-tree').click()], ['Mostrar inspector', 'Alt I', () => { app.dataset.side = 'on'; syncCtl('side'); }], ['Ship it', '', () => $('#ship').click()], ['Apariencia', '', () => $('#look').click()], ['Vista: Misiones', '', () => $('.ico[data-view=mis]').click()], ['Vista: Uso', '', () => $('.ico[data-view=uso]').click()]];
let palSel = 0;
function palRender() {
  const q = $('#pal-in').value.toLowerCase(), list = CMDS.filter((c) => c[0].toLowerCase().includes(q));
  palSel = Math.min(palSel, Math.max(list.length - 1, 0));
  $('#pal-list').innerHTML = ''; list.forEach((c, i) => { const li = document.createElement('li'); if (i === palSel) li.className = 'on'; li.innerHTML = `<span>${c[0]}</span><span>${c[1]}</span>`; li.onclick = () => runPal(c); $('#pal-list').append(li); });
  return list;
}
function runPal(c) { closePal(); c[2](); }
function openPal() { $('#pal').hidden = false; $('#pal-in').value = ''; palSel = 0; palRender(); $('#pal-in').focus(); if (!calm()) { const b = $('.pal-box'); b.style.transformOrigin = '0 0'; animate(b, { scale: [0.94, 1], opacity: [0, 1], duration: 240, ease: 'outCubic' }); } }
function closePal() { $('#pal').hidden = true; }
$('#open-pal').onclick = openPal;
$('#pal').onclick = (e) => { if (e.target === $('#pal')) closePal(); };
$('#pal-in').addEventListener('input', () => { palSel = 0; palRender(); });
$('#pal-in').addEventListener('keydown', (e) => {
  const list = palRender();
  if (e.key === 'ArrowDown') { palSel = (palSel + 1) % list.length; palRender(); e.preventDefault(); }
  if (e.key === 'ArrowUp') { palSel = (palSel + list.length - 1) % list.length; palRender(); e.preventDefault(); }
  if (e.key === 'Enter' && list[palSel]) runPal(list[palSel]);
});

/* ── apariencia ── */
const lookMenu = $('#look-menu');
const LEVEL = { full: 'completo', subtle: 'sutil', none: 'ninguno' };
$('#look').onclick = $('#open-look').onclick = () => {
  lookMenu.hidden = !lookMenu.hidden;
  if (!lookMenu.hidden && !calm()) { lookMenu.style.transformOrigin = '100% 100%'; animate(lookMenu, { scale: [0.94, 1], opacity: [0, 1], duration: 240, ease: 'outCubic' }); }
};
for (const b of $$('[data-m]')) b.onclick = () => {
  document.body.dataset.motion = b.dataset.m; motion.level = b.dataset.m;
  for (const x of $$('[data-m]')) x.setAttribute('aria-pressed', String(x === b));
  $('#look').textContent = `apariencia: PESTAÑA · movimiento ${LEVEL[b.dataset.m]} ▾`;
};
$('#snd').onchange = (e) => { motion.sound = e.target.checked; bell(2); };
$('#to-world').onclick = () => say('Modo Mundo: no incluido en este prototipo', 'e');

/* ── teclado global ── */
addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#pal').hidden ? openPal() : closePal(); }
  else if (e.ctrlKey && e.key.toLowerCase() === 'p') { e.preventDefault(); $('#filter').focus(); }
  else if (e.ctrlKey && e.key === '`') { e.preventDefault(); toggleTerm(); }
  else if (e.key === 'Escape') { if (!$('#pal').hidden) closePal(); else if (!lookMenu.hidden) lookMenu.hidden = true; else if (!$('#launch').hidden) closeLaunch(); else if (app.dataset.st === 'trabajando' && !typing) $('#stop').click(); }
  else if (!typing && !e.ctrlKey && !e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === 'y') permit(true); if (k === 'n') permit(false);
    if (k === 'r') retry(); if (k === 'l' && app.dataset.st === 'error') itab('registro'); if (k === 'a' && app.dataset.st === 'error') $('#err-help').click();
    const v = ['1', '2', '3', '4', '5'].indexOf(k); if (v >= 0) $$('.rail .ico[data-view]')[v].click();
  }
});

/* ── Ship it: la pila de ventanas se alinea y vuela al Deskbar ── */
const launch = createLaunch($('#launch'));
const PHASE = [[0, 'apilando las ventanas…'], [1, 'alineando los hilos…'], [2, 'verificando build…'], [3.2, 'lanzando al Deskbar…'], [4.6, 'deploy ok · en producción']];
const COUNT = [[0, '3'], [1, '2'], [2, '1'], [3.2, 'OK']];
let launchRaf = 0, shownPhase = -1, shownCount = -1;
$('#ship').onclick = () => {
  $('#launch').hidden = false; shownPhase = shownCount = -1; launch.start();
  bell(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
};
function closeLaunch() { $('#launch').hidden = true; launch.stop(); cancelAnimationFrame(launchRaf); }
$('#launch-x').onclick = closeLaunch;
function launchHud() {
  const t = launch.time();
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  if (pi !== shownPhase) { shownPhase = pi; $('#launch-t').textContent = PHASE[pi][1]; if (pi === PHASE.length - 1) bell(4); }
  if (!$('#launch').hidden) launchRaf = requestAnimationFrame(launchHud);
}

/* ── reloj, latencia y contador ── */
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); }, 1000);
let sec = 192; setInterval(() => { if (app.dataset.st === 'trabajando') { sec++; $('#elapsed').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; } }, 1000);

/* ── arranque: la hoja Be se despliega, barra de carga y las ventanas hacen zoom ── */
function bootSeq() {
  const el = $('#boot'), bar = $('#boot-bar'); el.classList.add('on'); el.style.opacity = 1;
  let done = false;
  const end = () => {
    if (done) return; done = true; removeEventListener('keydown', end);
    const off = () => { el.classList.remove('on'); zoomIn('.pane', { each: 90 }); bell(1); placeSel(false); };
    if (calm()) { off(); return; }
    animate(el, { opacity: [1, 0], duration: 340, ease: 'linear', onComplete: () => { off(); el.style.opacity = 1; } });
  };
  if (!calm()) { animate($$('.boot-logo i', el), { scale: [0.2, 1], opacity: [0, 1], duration: 560, delay: (_, i) => i * 140, ease: 'outBack' }); animate(bar, { scaleX: [0, 1], duration: 1100, ease: 'inOutQuad' }); }
  else bar.style.transform = 'scaleX(1)';
  setTimeout(end, calm() ? 0 : 1500);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').onclick = bootSeq;

paintMascots();
if (innerWidth < 900) setCtl('narrow', 'on');
requestAnimationFrame(() => placeSel(false));
document.fonts?.ready.then(() => placeSel(false));
new ResizeObserver(() => placeSel(false)).observe(treeBody);
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) bootSeq();
