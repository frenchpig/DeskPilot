/* Piel Turbo Azul del revamp: todo el comportamiento del wireframe con identidad de IDE de DOS (barra de menú con atajos, ventanas de marco doble, barra F1–F10, Error 200, recompilar y Ship it como Make → Linking → Run). Animación con anime.js vía fx.js; tiempos en motion.config.js. */
import { applyCssTokens, calm } from './motion.config.js';
import { drawMascot, setMood, KINDS } from './mascots.js';
import { cutIn, slideSel, pop, countUp, fillBar, zoomFrom, openWindow, menuIn, permitIn, errorDrop, say as bubbleSay, slam, recompile, createLaunch } from './fx.js';
import { animate } from 'anime';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const motion = { level: 'full', sound: false };
const BUBBLE = { running: 'compilando…', waiting: '¿permiso?', idle: 'listo', error: 'Error 200' };
const MOOD = { trabajando: 'running', permiso: 'waiting', vacio: 'idle', error: 'error' };
const STATE_LABEL = { trabajando: 'TRABAJANDO', permiso: 'PERMISO', vacio: 'LISTA', error: 'ERROR' };
const FILE_LINES = 1203;
let mascotKind = 'bicho';
applyCssTokens();

/* ── marcos de ventana: [■]═══ título ═══[↑]  y número [n] sobre el borde doble ── */
for (const p of $$('.pane[data-title]')) {
  const t = document.createElement('div'); t.className = 'tb';
  t.innerHTML = '<span class="tb-s" aria-hidden="true">[■]</span><i class="ln"></i><b></b><i class="ln"></i><button class="zm" type="button" tabindex="-1" aria-label="Zoom de la ventana (F5)">[↑]</button><span class="tn" aria-hidden="true"></span>';
  $('b', t).textContent = ` ${p.dataset.title} `; $('.tn', t).textContent = `[${p.dataset.num}]`;
  $('.zm', t).onclick = () => { app.dataset.focus = p.dataset.pane; toggleZoom(); };
  p.prepend(t);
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
}
function syncCtl(key, v = app.dataset[key]) {
  for (const g of $$(`[data-ctl="${key}"]`)) for (const x of $$('button', g)) x.setAttribute('aria-pressed', String(x.dataset.v === v));
}
const syncDrawerBg = () => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && (app.dataset.tree === 'on' || app.dataset.side === 'on')); };
$('#drawer-bg').onclick = () => { app.dataset.tree = 'off'; app.dataset.side = 'off'; syncCtl('tree'); syncCtl('side'); syncDrawerBg(); };

/* ── ventana activa: marco blanco y título amarillo ── */
for (const p of $$('.pane[data-pane]')) p.addEventListener('pointerdown', () => { app.dataset.focus = p.dataset.pane; });
const ORDER = ['tree', 'center', 'side'];
function nextWindow() {
  const open = ORDER.filter((n) => { const el = $(`[data-pane="${n}"].pane`); return el && el.offsetParent !== null; });
  const i = open.indexOf(app.dataset.focus);
  app.dataset.focus = open[(i + 1) % open.length] ?? 'center';
  const el = $(`.pane[data-pane="${app.dataset.focus}"]`); if (el) pop(el.querySelector('.tb'));
}

/* ── zoom F5: la ventana activa ocupa todo el escritorio y vuelve a su sitio ── */
function toggleZoom() {
  const el = $(`.pane[data-pane="${app.dataset.focus}"]`); if (!el) return;
  const from = el.getBoundingClientRect(), on = app.dataset.zoom !== 'on';
  app.dataset.zoom = on ? 'on' : 'off';
  $('[data-fk="F5"]').lastChild.textContent = on ? ' Restaurar' : ' Zoom';
  zoomFrom(el, from); say(on ? `zoom: ${el.dataset.title}` : 'zoom: restaurado', 'k'); bell(1);
  requestAnimationFrame(() => placeSel(false));
}

/* ── mascotas ── */
const mascotHosts = () => [$('#mascot-cv'), $('#big-mascot'), $('#err-mascot'), $('#boot-mascot')];
const mood = () => MOOD[app.dataset.st];
function paintMascots() {
  for (const h of mascotHosts()) drawMascot(h, mascotKind, h.id === 'mascot-cv' ? 'sm' : 'big');
  setMood(mood());
}
function setKind(k) { mascotKind = k; paintMascots(); for (const b of $$('.look [data-k]')) b.setAttribute('aria-pressed', String(b.dataset.k === k)); bell(1); pop($('#mascot')); }
$('#mascot').onclick = () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]);
for (const b of $$('.look [data-k]')) b.onclick = () => setKind(b.dataset.k);

/* ── estado global ── */
let curState = app.dataset.st;
function applyState(st) {
  const prev = curState;
  curState = st; app.dataset.st = st;
  $('#mode').textContent = STATE_LABEL[st];
  $('.fkeys').classList.toggle('off', st === 'error');
  setMood(MOOD[st]);
  if (prev === st) return;
  pop($('#mascot')); bubbleSay($('#bubble'), BUBBLE[MOOD[st]]);
  cutIn('.col > *, .empty > *', { each: 40, ms: 240 });
  if (st === 'permiso') { say('permiso pedido · esperando tu decisión', 'k'); permitIn($('#perm')); }
  if (st === 'error') { errorDrop($('.center'), $('#panic')); typeErr(); bell(3); setTimeout(() => $('#panic').scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }), 360); }
  if (st === 'trabajando') typeFeed(); else clearInterval(typeTimer);
}

/* ── barras y sparklines (todo por transform) ── */
for (const b of $$('.bar[data-fill]')) fillBar(b, +b.dataset.fill);
let edit = 0.4;
setInterval(() => {
  if (app.dataset.st !== 'trabajando') return;
  edit = edit >= 1 ? 0.1 : edit + 0.07;
  $('#edit-bar').firstElementChild.style.transform = `scaleX(${Math.floor(edit * 20) / 20})`;
  $('#edit-ln').textContent = `línea ${Math.round(edit * FILE_LINES)}/${FILE_LINES}`;
}, 320);
const sparkData = { 'spark-a': Array.from({ length: 24 }, () => Math.random()), 'spark-w': [.2, .35, .5, .3, .62, .8, .42].flatMap((v) => [v, v]), 'spark-s': Array.from({ length: 12 }, () => Math.random()) };
for (const [id, d] of Object.entries(sparkData)) $('#' + id).replaceChildren(...d.map(() => document.createElement('i')));
function spark(id) { $$('i', $('#' + id)).forEach((el, i) => { el.style.transform = `scaleY(${Math.max(0.08, sparkData[id][i])})`; }); }
Object.keys(sparkData).forEach(spark);
setInterval(() => {
  const busy = app.dataset.st === 'trabajando';
  for (const id of ['spark-a', 'spark-s']) { const d = sparkData[id]; d.shift(); d.push(busy ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); spark(id); }
}, 520);

/* ── spinner del DOS (| / - \) en la barra de teclas mientras trabaja ── */
const SPIN = ['|', '/', '-', '\\']; let spinI = 0;
setInterval(() => { $('#spin').textContent = app.dataset.st === 'trabajando' && !calm() ? SPIN[spinI++ % 4] : '·'; }, 240);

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

/* ── error: Error 200 con el registro real ── */
const ERR_LOG = "Runtime error 200 at 0000:0A4F\n  thread 'main' panicked at src/migrate.rs:88:17:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: recompilar reanuda desde el último paso.";
let errTimer = 0;
function typeErr() {
  clearInterval(errTimer);
  const log = $('#err-log'); let i = 0; log.textContent = '';
  errTimer = setInterval(() => { log.textContent = ERR_LOG.slice(0, calm() ? ERR_LOG.length : (i += 6)); if (calm() || i >= ERR_LOG.length) clearInterval(errTimer); }, 22);
}
function retry() {
  if (app.dataset.st !== 'error') return;
  say('recompilando MIGRATE.PAS · reanuda desde el último paso', 'k'); bell(1);
  recompile($('#compile'), () => { setCtl('st', 'trabajando'); say('compilación correcta', 'k'); bell(2); });
}
$('#err-retry').onclick = retry;
$('#err-log-btn').onclick = () => itab('registro');
$('#err-help').onclick = () => { setCtl('st', 'trabajando'); say('ayuda pedida al agente', 'k'); };

/* ── sonido: beep corto del altavoz del PC (onda cuadrada) ── */
function bell(n = 1) {
  if (!motion.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.13;
    o.type = 'square'; o.frequency.value = 880; v.gain.setValueAtTime(0.03, t); v.gain.setValueAtTime(0.001, t + 0.09);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.1);
  }
}

/* ── vistas del rail: la ventana nueva crece desde su botón ── */
const VIEWS = { chat: 'Chat', hist: 'Conversaciones', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca' };
const stub = document.createElement('div'); stub.className = 'view-stub'; $('#feed').append(stub);
for (const b of $$('.rail .ico[data-view]')) b.onclick = () => showView(b);
function showView(b) {
  if (b.classList.contains('on')) return;
  for (const x of $$('.rail .ico[data-view]')) x.classList.toggle('on', x === b);
  const center = $('.center');
  openWindow($('#zoombox'), b.getBoundingClientRect(), center.getBoundingClientRect(), () => {
    app.dataset.view = b.dataset.view;
    center.dataset.title = VIEWS[b.dataset.view]; $('.tb b', center).textContent = ` ${VIEWS[b.dataset.view]} `;
    stub.innerHTML = '<b class="ptl"></b><small>vista en fase siguiente</small>';
    $('.ptl', stub).textContent = VIEWS[b.dataset.view];
  });
  app.dataset.focus = 'center';
  bell(1);
}

/* ── árbol: barra de selección cian que se desliza ── */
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
  if (open) cutIn($$('.row', g), { each: 26, ms: 200 });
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

/* ── inspector: pestañas ── */
function itab(name) {
  app.dataset.itab = name;
  for (const t of $$('.stab')) t.classList.toggle('on', t.dataset.itab === name);
  for (const s of $$('section[data-pane]')) s.hidden = s.dataset.pane !== name;
  if (app.dataset.side === 'off') { app.dataset.side = 'on'; syncCtl('side'); }
  cutIn($$(`section[data-pane="${name}"] .card`), { each: 60, ms: 240 });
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
  const u = document.createElement('div'); u.className = 'msg-u'; u.innerHTML = '<span class="pr">»</span> ';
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
  else { const r = TERM[cmd]; out.append(Object.assign(document.createElement('div'), { textContent: `C:\\> ${cmd}\n${cmd ? (typeof r === 'function' ? r() : r ?? `${cmd}: Comando o nombre de archivo incorrecto`) : ''}`, style: 'white-space:pre-wrap' })); }
  e.target.value = ''; $('#term-body').scrollTop = 1e6;
});

/* ── paleta de comandos ── */
const CMDS = [['Nueva sesión', 'Ctrl N', () => $('#new-sess').click()], ['Alternar terminal', 'Ctrl `', toggleTerm], ['Plegar sesiones', '', () => $('#fold-tree').click()], ['Mostrar inspector', 'Alt I', () => { app.dataset.side = 'on'; syncCtl('side'); }], ['Ship it', '', () => $('#ship').click()], ['Apariencia', 'F2', () => $('#look').click()], ['Zoom de la ventana', 'F5', toggleZoom], ['Recompilar', 'F9', () => recompileNow()], ['Vista: Misiones', '', () => $('.ico[data-view=mis]').click()], ['Vista: Uso', '', () => $('.ico[data-view=uso]').click()]];
let palSel = 0;
function palRender() {
  const q = $('#pal-in').value.toLowerCase(), list = CMDS.filter((c) => c[0].toLowerCase().includes(q));
  palSel = Math.min(palSel, Math.max(list.length - 1, 0));
  $('#pal-list').innerHTML = ''; list.forEach((c, i) => { const li = document.createElement('li'); if (i === palSel) li.className = 'on'; li.innerHTML = `<span>${c[0]}</span><span>${c[1]}</span>`; li.onclick = () => runPal(c); $('#pal-list').append(li); });
  return list;
}
function runPal(c) { closePal(); c[2](); }
function openPal() { closeMenu(); $('#pal').hidden = false; $('#pal-in').value = ''; palSel = 0; palRender(); $('#pal-in').focus(); if (!calm()) animate($('.pal-box'), { translateY: [-16, 0], opacity: [0, 1], duration: 200, ease: 'outQuad' }); }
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
function toggleLook() {
  closeMenu(); lookMenu.hidden = !lookMenu.hidden;
  if (!lookMenu.hidden && !calm()) animate(lookMenu, { translateY: [12, 0], opacity: [0, 1], duration: 160, ease: 'outQuad' });
}
$('#look').onclick = $('#open-look').onclick = toggleLook;
for (const b of $$('[data-m]')) b.onclick = () => {
  document.body.dataset.motion = b.dataset.m; motion.level = b.dataset.m;
  for (const x of $$('[data-m]')) x.setAttribute('aria-pressed', String(x === b));
  $('#look').textContent = `apariencia: TURBO · movimiento ${LEVEL[b.dataset.m]} ▾`;
};
$('#snd').onchange = (e) => { motion.sound = e.target.checked; bell(2); };
$('#to-world').onclick = () => say('Modo Mundo: no incluido en este prototipo', 'e');

/* ── barra de menú: menús desplegables con atajos subrayados ── */
const MENUS = {
  sistema: [['Acerca de DeskPilot…', '', () => say('DeskPilot · Turbo Azul · prototipo del revamp', 'k')], ['Modo Mundo', '', () => $('#to-world').click()]],
  archivo: [['Nueva sesión', 'Ctrl N', () => $('#new-sess').click()], ['Abrir proyecto…', '', () => say('abrir proyecto…', 'k')], ['Plegar sesiones', '', () => $('#fold-tree').click()], ['Plegar inspector', '', () => $('#fold-side').click()]],
  editar: [['Filtrar sesiones', 'Ctrl P', () => $('#filter').focus()], ['Adjuntar archivo', '', () => say('adjuntar archivo…', 'k')], ['Limpiar mensaje', '', () => { input.value = ''; input.focus(); }]],
  ejecutar: [['Ship it (Make)', '', () => $('#ship').click()], ['Recompilar', 'F9', () => recompileNow()], ['Detener', 'Esc', () => $('#stop').click()], ['Permitir', 'Y', () => permit(true)], ['Denegar', 'N', () => permit(false)]],
  agentes: [['Mascota: Bicho', '', () => setKind('bicho')], ['Mascota: Diálogo', '', () => setKind('dialogo')], ['Mascota: Cursor', '', () => setKind('cursor')], ['Ver registro', 'L', () => itab('registro')], ['Pedir ayuda al agente', 'A', () => { setCtl('st', 'trabajando'); say('ayuda pedida al agente', 'k'); }]],
  ventana: [['Zoom', 'F5', toggleZoom], ['Siguiente', 'F6', nextWindow], ['Terminal', 'F7', toggleTerm], ['Inspector', 'F8', () => itab(app.dataset.itab)], ['Vista: Chat', '1', () => $('.ico[data-view=chat]').click()], ['Vista: Misiones', '3', () => $('.ico[data-view=mis]').click()], ['Vista: Uso', '4', () => $('.ico[data-view=uso]').click()]],
  ayuda: [['Paleta de comandos', 'Ctrl K', openPal], ['Apariencia', 'F2', toggleLook], ['Atajos de teclado', 'F1', () => say('Y/N permiso · R recompilar · 1-5 vistas · F1-F10', 'k')]],
};
const mdrop = $('#mdrop'); let openMenuKey = null;
function closeMenu() { mdrop.hidden = true; openMenuKey = null; for (const m of $$('.mi')) m.classList.remove('open'); }
function openMenu(key) {
  const btn = $(`.mi[data-menu="${key}"]`); if (!btn) return;
  lookMenu.hidden = true;
  openMenuKey = key;
  for (const m of $$('.mi')) m.classList.toggle('open', m === btn);
  mdrop.replaceChildren(...MENUS[key].map(([label, kb, fn]) => {
    const b = document.createElement('button'); b.className = 'mdi'; b.setAttribute('role', 'menuitem');
    b.innerHTML = '<span></span><kbd></kbd>'; b.firstChild.textContent = label; b.lastChild.textContent = kb;
    b.onclick = () => { closeMenu(); fn(); };
    return b;
  }));
  const a = app.getBoundingClientRect(), r = btn.getBoundingClientRect();
  mdrop.style.left = `${Math.min(r.left - a.left, a.width - 260)}px`; mdrop.style.top = `${r.bottom - a.top}px`;
  mdrop.hidden = false; menuIn(mdrop);
}
for (const m of $$('.mi')) {
  m.onclick = () => (openMenuKey === m.dataset.menu ? closeMenu() : openMenu(m.dataset.menu));
  m.onmouseenter = () => { if (openMenuKey && openMenuKey !== m.dataset.menu) openMenu(m.dataset.menu); };
}
document.addEventListener('pointerdown', (e) => { if (openMenuKey && !e.target.closest('.mi, .mdrop')) closeMenu(); });
mdrop.addEventListener('keydown', (e) => {
  const items = $$('.mdi', mdrop), i = items.indexOf(document.activeElement), keys = Object.keys(MENUS), ki = keys.indexOf(openMenuKey);
  if (e.key === 'ArrowDown') { items[(i + 1) % items.length].focus(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { items[(i - 1 + items.length) % items.length].focus(); e.preventDefault(); }
  else if (e.key === 'ArrowRight') { openMenu(keys[(ki + 1) % keys.length]); $('.mdi', mdrop).focus(); e.preventDefault(); }
  else if (e.key === 'ArrowLeft') { openMenu(keys[(ki - 1 + keys.length) % keys.length]); $('.mdi', mdrop).focus(); e.preventDefault(); }
});
const ALT = { a: 'archivo', e: 'editar', r: 'ejecutar', g: 'agentes', v: 'ventana', y: 'ayuda' };

/* ── barra de teclas F ── */
function recompileNow() {
  if (app.dataset.st === 'error') { retry(); return; }
  say('Make: recompilando', 'k'); bell(1);
  recompile($('#compile'), () => { say('compilación correcta', 'k'); bell(2); }, { file: 'DESKPILOT.PAS', total: FILE_LINES });
}
const FKEYS = {
  F1: () => (openMenu('ayuda'), $('.mdi', mdrop)?.focus()), F2: toggleLook, F4: () => $('#filter').focus(), F5: toggleZoom, F6: nextWindow, F7: toggleTerm, F9: recompileNow,
  F10: () => { if (openMenuKey) closeMenu(); else { openMenu('archivo'); $('.mdi', mdrop)?.focus(); } },
};
for (const b of $$('.fk')) b.onclick = () => FKEYS[b.dataset.fk]();

/* ── teclado global ── */
addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if (FKEYS[e.key]) { e.preventDefault(); FKEYS[e.key](); }
  else if (e.altKey && ALT[e.key.toLowerCase()]) { e.preventDefault(); openMenu(ALT[e.key.toLowerCase()]); $('.mdi', mdrop)?.focus(); }
  else if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#pal').hidden ? openPal() : closePal(); }
  else if (e.ctrlKey && e.key.toLowerCase() === 'p') { e.preventDefault(); $('#filter').focus(); }
  else if (e.ctrlKey && e.key === '`') { e.preventDefault(); toggleTerm(); }
  else if (e.key === 'Escape') {
    if (openMenuKey) closeMenu(); else if (!$('#pal').hidden) closePal(); else if (!lookMenu.hidden) lookMenu.hidden = true; else if (!$('#launch').hidden) closeLaunch(); else if (app.dataset.zoom === 'on') toggleZoom(); else if (app.dataset.st === 'trabajando' && !typing) $('#stop').click();
  } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const k = e.key.toLowerCase();
    if (k === 'y') permit(true); if (k === 'n') permit(false);
    if (k === 'r') retry(); if (k === 'l' && app.dataset.st === 'error') itab('registro'); if (k === 'a' && app.dataset.st === 'error') $('#err-help').click();
    const v = ['1', '2', '3', '4', '5'].indexOf(k); if (v >= 0) $$('.rail .ico[data-view]')[v].click();
  }
});

/* ── Ship it: Make → Linking → Run con pantalla de ejecución ── */
const launch = createLaunch($('#launch'), { onPhase: (_, t) => { $('#launch-t').textContent = t; }, bell });
$('#ship').onclick = () => { closeMenu(); $('#launch').hidden = false; launch.start(); };
function closeLaunch() { $('#launch').hidden = true; launch.stop(); }
$('#launch-x').onclick = closeLaunch;

/* ── reloj, latencia y contador ── */
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); }, 1000);
let sec = 192; setInterval(() => { if (app.dataset.st === 'trabajando') { sec++; $('#elapsed').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; } }, 1000);

/* ── arranque: POST de BIOS con prueba de memoria, pantalla de presentación y escritorio ── */
const POST = ['DeskPilot BIOS v7.0  (C) 1983-1992 Borland Intl.', '', 'CPU: 80486DX  33 MHz', 'Memoria base: {MEM}K  OK', 'Disco C: TURBO.EXE · 2 sesiones · 4 subagentes', '', 'Cargando Turbo Azul...'];
function bootSeq() {
  const el = $('#boot'), post = $('#boot-post'), card = $('#boot-card');
  el.classList.add('on'); el.style.opacity = 1; card.hidden = true; post.hidden = false;
  let done = false; const timers = [];
  const end = () => {
    if (done) return; done = true; removeEventListener('keydown', end); timers.forEach(clearTimeout); clearInterval(tick);
    const off = () => { el.classList.remove('on'); cutIn('.pane', { each: 80, ms: 280 }); bell(1); placeSel(false); };
    if (calm()) { off(); return; }
    animate(el, { opacity: [1, 0], duration: 220, ease: 'linear', onComplete: () => { off(); el.style.opacity = 1; } });
  };
  const full = POST.join('\n').replace('{MEM}', '640');
  let n = calm() ? full.length : 0;
  const tick = setInterval(() => {
    n = Math.min(full.length, n + 5);
    post.textContent = full.slice(0, n).replace('640K', `${Math.min(640, Math.round((n / full.length) * 640 * 2))}K`) + (n < full.length ? '_' : '');
    if (n >= full.length) { clearInterval(tick); timers.push(setTimeout(() => { post.hidden = true; card.hidden = false; bell(1); if (!calm()) animate(card, { opacity: [0, 1], scale: [0.9, 1], duration: 220, ease: 'outQuad' }); timers.push(setTimeout(end, calm() ? 0 : 900)); }, calm() ? 0 : 320)); }
  }, 24);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').onclick = bootSeq;

paintMascots();
if (innerWidth < 900) setCtl('narrow', 'on');
requestAnimationFrame(() => placeSel(false));
document.fonts?.ready.then(() => placeSel(false));
new ResizeObserver(() => placeSel(false)).observe(treeBody);
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) bootSeq();
