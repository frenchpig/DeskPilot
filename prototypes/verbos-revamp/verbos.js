/* Piel Verbos del revamp: todo el comportamiento del wireframe con identidad de aventura gráfica de piratas (SCUMM): nueve verbos que ejecutan acciones reales, línea de frase que se compone al pasar el cursor, permiso como diálogo de colores, mascotas narradoras que hablan letra a letra, naufragio como error y barco que zarpa en Ship it. Animación con anime.js vía fx.js; tiempos en motion.config.js. */
import { applyCssTokens, calm } from './motion.config.js';
import { paintAll, track, talk, refresh, KINDS, VOICE } from './mascots.js';
import { createBackdrop, createLaunch } from './scenes.js';
import { cutIn, slideSel, pop, countUp, fillBar, wipe, say as speakFx, permitIn, overboard, slam, titleIn } from './fx.js';
import { animate } from 'anime';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const motion = { level: 'full', sound: false };
const MOOD = { trabajando: 'running', permiso: 'waiting', vacio: 'idle', error: 'error' };
const SCENE = { trabajando: 'mar', permiso: 'taberna', vacio: 'puerto', error: 'naufragio' };
const STATE_LABEL = { trabajando: 'TRABAJANDO', permiso: 'PERMISO', vacio: 'LISTA', error: 'ERROR' };
/** Frases del narrador: cada mascota habla a su manera en cada estado. */
const LINES = {
  loro: { running: '¡Rawk! Manos a la obra, capitán.', waiting: '¡Rawk! ¿Tenemos permiso, grumete?', idle: 'Mar en calma… ¿zarpamos?', error: '¡Rawk! ¡Hombre al agua!' },
  calavera: { running: 'Trabajando… como en mis mejores años.', waiting: 'Pregunta, vivo: ¿lo dejamos pasar?', idle: 'Nada que hacer. Descanso eterno.', error: 'He visto cosas peores. Pocas.' },
  cangrejo: { running: 'Avanzando de lado, como siempre.', waiting: 'Esto necesita una decisión… ¡pinza arriba!', idle: 'Todo tranquilo en la orilla.', error: '¡Nos hundimos! ...No, es el build.' },
};
/** Reacción al tocar a una mascota (clic o toque). */
const POKE = {
  loro: ['¡Rawk! ¡Eso son cosquillas!', '¡Rawk! ¡Galleta! ¿Traes galleta?', '¡Rawk! Cuidado con el sombrero.'],
  calavera: ['Ay. Eso me ha crujido.', 'Tócame otra vez y te cuento mi muerte.', 'Mis huesos no son juguetes.'],
  cangrejo: ['¡Clic-clac! ¡Pinzas fuera!', 'Eh, de lado, que me desequilibras.', '¡Cosquillas! ¡Cosquillas en el caparazón!'],
};
let mascotKind = 'loro', verb = 'Mirar', pokes = 0;
applyCssTokens();

/* ── barras de título de panel ── */
for (const p of $$('.pane[data-title]')) {
  const t = document.createElement('div'); t.className = 'tb';
  t.innerHTML = '<b></b><span class="sp"></span>'; $('b', t).textContent = p.dataset.title; p.prepend(t);
}

/* ── controles del prototipo ── */
for (const grp of $$('[data-ctl]')) {
  const key = grp.dataset.key ?? grp.dataset.ctl;
  grp.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setCtl(key, b.dataset.v); });
}
function setCtl(key, v) {
  app.dataset[key] = v;
  if (key === 'narrow') { win.dataset.narrow = v; if (v === 'on') { app.dataset.tree = 'off'; app.dataset.side = 'off'; syncCtl('tree'); syncCtl('side'); } }
  if (key === 'st') applyState(v);
  syncCtl(key, v); syncDrawerBg();
  if (key === 'tree' || key === 'narrow') requestAnimationFrame(() => { placeSel(false); backdrop.fit(); });
}
function syncCtl(key, v = app.dataset[key]) {
  for (const g of $$(`[data-ctl="${key}"]`)) for (const x of $$('button', g)) x.setAttribute('aria-pressed', String(x.dataset.v === v));
}
const syncDrawerBg = () => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && (app.dataset.tree === 'on' || app.dataset.side === 'on')); };
$('#drawer-bg').onclick = () => { app.dataset.tree = 'off'; app.dataset.side = 'off'; syncCtl('tree'); syncCtl('side'); syncDrawerBg(); };
for (const p of $$('.pane[data-pane]')) p.addEventListener('pointerdown', () => { app.dataset.focus = p.dataset.pane; });

/* ── escena de fondo y mascotas ── */
const backdrop = createBackdrop($('#backdrop'));
const mood = () => MOOD[app.dataset.st];
track($('#mascot-cv'), $('#big-mascot'), $('#err-mascot'), $('#boot-mascot'));
function paintMascots() { paintAll(mascotKind, mood()); }
function narrate(text = LINES[mascotKind][mood()]) {
  speakFx($('#bubble'), text, { color: VOICE[mascotKind], onTalk: talk });
}
function setKind(k) {
  mascotKind = k; paintMascots(); bell(1); pop($('#mascot'));
  for (const b of $$('.look [data-k]')) b.setAttribute('aria-pressed', String(b.dataset.k === k));
  narrate();
}
document.addEventListener('mascot-poke', (e) => { if (e.detail.el.id !== 'mascot-cv') narrate(POKE[e.detail.kind][pokes++ % 3]); });
$('#mascot').onclick = () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]);
for (const b of $$('.look [data-k]')) b.onclick = () => setKind(b.dataset.k);

/* ── estado global ── */
let curState = app.dataset.st;
function applyState(st) {
  const prev = curState;
  curState = st; app.dataset.st = st;
  $('#mode').textContent = STATE_LABEL[st];
  $('.status').classList.toggle('off', st === 'error');
  backdrop.set(SCENE[st]); paintMascots();
  if (prev === st) return;
  pop($('#mascot')); narrate();
  cutIn('.col > *, .empty > *', { each: 46, ms: 300 });
  if (st === 'permiso') { logLine('permiso pedido · esperando tu decisión', 'k'); permitIn($('#perm')); }
  if (st === 'error') { overboard(win, $('#panic')); typeErr(); bell(3); setTimeout(() => $('#panic').scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }), 900); }
  if (st === 'trabajando') typeFeed(); else clearInterval(typeTimer);
}

/* ── barras y sparklines (todo por transform) ── */
for (const b of $$('.bar[data-fill]')) fillBar(b, +b.dataset.fill);
let edit = 0.4;
setInterval(() => { if (app.dataset.st === 'trabajando') { edit = edit >= 1 ? 0.1 : edit + 0.07; $('#edit-bar').firstElementChild.style.transform = `scaleX(${edit})`; } }, 320);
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
  const full = typed.dataset.text; let i = 0; typed.textContent = '';
  typeTimer = setInterval(() => { if (calm()) i = full.length; typed.textContent = full.slice(0, (i += 2)); if (i >= full.length) clearInterval(typeTimer); }, 26);
}
typeFeed();

/* ── error: naufragio con el registro real ── */
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: reiniciar reanuda desde el último punto.";
let errTimer = 0;
function typeErr() {
  clearInterval(errTimer);
  const log = $('#err-log'); let i = 0; log.textContent = '';
  errTimer = setInterval(() => { log.textContent = ERR_LOG.slice(0, calm() ? ERR_LOG.length : (i += 6)); if (calm() || i >= ERR_LOG.length) clearInterval(errTimer); }, 22);
}
function retry() {
  if (app.dataset.st !== 'error') return;
  logLine('reiniciando desde el último punto: migrate.rs', 'k'); bell(1);
  wipe(win, () => setCtl('st', 'trabajando'), { label: 'Cargando partida…' });
}
$('#err-retry').onclick = retry;
$('#err-log-btn').onclick = () => itab('registro');
$('#err-help').onclick = () => { setCtl('st', 'trabajando'); logLine('ayuda pedida al agente', 'k'); };

/* ── sonido: pitidos de onda cuadrada ── */
function bell(n = 1) {
  if (!motion.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.1;
    o.type = 'square'; o.frequency.value = 330 + i * 110; v.gain.setValueAtTime(0.03, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.09);
  }
}

/* ── vistas del rail: cortina de columnas ── */
const VIEWS = { chat: 'Chat', hist: 'Conversaciones', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca' };
const stub = document.createElement('div'); stub.className = 'view-stub'; $('#feed').append(stub);
for (const b of $$('.rail .ico[data-view]')) b.onclick = () => showView(b);
function showView(b) {
  if (b.classList.contains('on')) return;
  for (const x of $$('.rail .ico[data-view]')) x.classList.toggle('on', x === b);
  wipe(win, () => {
    app.dataset.view = b.dataset.view;
    stub.innerHTML = '<b class="ptl"></b><small>vista en fase siguiente</small>';
    $('.ptl', stub).textContent = VIEWS[b.dataset.view];
  });
  bell(1);
}

/* ── árbol: bloque de selección que se desliza ── */
const sel = $('#sel'), treeBody = $('#tree-body');
function placeSel(animated = true) {
  const r = $('.row.on', treeBody);
  if (!r || r.offsetParent === null) { sel.style.opacity = 0; return; }
  sel.style.opacity = 1;
  const y = r.getBoundingClientRect().top - treeBody.getBoundingClientRect().top + treeBody.scrollTop, h = r.offsetHeight;
  if (animated) slideSel(sel, y, h); else { sel.style.height = `${h}px`; sel.style.transform = `translateY(${y}px)`; }
}
for (const r of $$('.row[data-sess]')) r.onclick = () => { selectSess(r); onObject(r); };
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
  if (e.target.closest('.plus')) { logLine('nueva sesión en ' + p.textContent.replace(/[▾▸+\d]/g, '').trim(), 'k'); return; }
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
$('#new-sess').onclick = () => logLine('nueva sesión · selecciona proyecto', 'k');

/* ── inspector: pestañas ── */
function itab(name) {
  app.dataset.itab = name;
  for (const t of $$('.stab')) t.classList.toggle('on', t.dataset.itab === name);
  for (const s of $$('section[data-pane]')) s.hidden = s.dataset.pane !== name;
  if (app.dataset.side === 'off') { app.dataset.side = 'on'; syncCtl('side'); }
  cutIn($$(`section[data-pane="${name}"] .card`), { each: 70, ms: 300 });
  if (name === 'estado') for (const m of $$('.meter')) { countUp($('.top b', m), 42); fillBar($('.bar', m), 0.42); }
}
for (const t of $$('.stab')) t.onclick = () => itab(t.dataset.itab);
for (const b of $$('[data-itab-go]')) b.onclick = () => itab(b.dataset.itabGo);
$('#see-diff').onclick = () => verbs.Mirar('los cambios');

/* ── registro en vivo ── */
const log = $('#log'); let logN = 0;
const LOG = ['Read App.svelte (193 l)', 'Bash rg -n "Box" SidePanel.svelte', 'Edit styles/tokens.css +6 −2', 'subagente visual-ux: Read Tree.svelte', 'subagente funcional: inventario', 'Bash npm run build (esperando permiso)', 'contexto 42 %'];
function logLine(msg, cls = '') {
  const d = document.createElement('div'); if (cls) d.className = cls;
  d.textContent = `${new Date().toLocaleTimeString('es-CL')} ${msg}`; log.prepend(d); $('#log-n').textContent = ++logN;
}
LOG.forEach((m) => logLine(m));
setInterval(() => { if (app.dataset.st === 'trabajando') logLine(LOG[Math.floor(Math.random() * LOG.length)]); }, 3500);

/* ── permiso: diálogo de opciones ── */
function permit(yes, always = false) {
  if (app.dataset.st !== 'permiso') return;
  logLine(yes ? `permiso concedido${always ? ' (siempre en este proyecto)' : ''}: npm run build` : 'permiso denegado', yes ? 'k' : 'e');
  bell(yes ? 1 : 2); setCtl('st', yes ? 'trabajando' : 'vacio');
}
$('#perm-y').onclick = () => permit(true); $('#perm-always').onclick = () => permit(true, true); $('#perm-n').onclick = () => permit(false);

/* ── composer ── */
const input = $('#input');
function send() {
  const v = input.value.trim(); if (!v) { narrate('Primero dime qué quieres que haga.'); return; }
  const u = document.createElement('div'); u.className = 'msg-u'; u.innerHTML = '<span class="pr">&gt;</span> ';
  u.append(document.createTextNode(v));
  $('#col').insertBefore(u, $('.msg-a')); cutIn([u]);
  input.value = ''; setCtl('st', 'trabajando'); logLine('enviado: ' + v); bell(1); $('#feed').scrollTop = 0;
}
$('#send').onclick = send; $('#stop').onclick = () => verbs.Cerrar();
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
for (const s of $$('[data-sug]')) s.onclick = () => { input.value = s.dataset.sug; input.focus(); };
function addChip(label) {
  const c = document.createElement('span'); c.className = 'chip'; c.textContent = `${label} ×`; $('#strip').append(c); cutIn([c]);
}
$('#strip').onclick = (e) => { const c = e.target.closest('.chip'); if (c) c.remove(); };
$('#attach').onclick = () => verbs.Coger('archivo');

/* ── verbos: acciones reales sobre la sesión o el objeto señalado ── */
const verbs = {
  Usar: (o) => { if (o) { logLine(`usar ${o}: ejecutado por el agente`, 'k'); narrate(`Usando ${o}.`); } else send(); },
  Mirar: (o) => { itab('trabajo'); logLine(`mirar ${o || 'el diff'}`); narrate(`Mirando ${o || 'los cambios'}… 4 archivos, +24 −6.`); },
  Hablar: (o) => { input.value = o ? `Sobre ${o}: ` : input.value; input.focus(); narrate(o ? `Habla con ${o}.` : '¿Qué quieres preguntarle al agente?'); },
  Coger: (o) => { addChip(o || 'captura-2.png'); logLine(`adjuntado: ${o || 'captura-2.png'}`, 'k'); narrate(`Cogido: ${o || 'captura-2.png'}. Va al inventario.`); },
  Abrir: () => { if (app.dataset.term !== 'open') toggleTerm(); narrate('Terminal abierta. Corre con tus permisos.'); },
  Cerrar: () => { if (app.dataset.st === 'trabajando') { setCtl('st', 'vacio'); logLine('detenido por el usuario', 'e'); narrate('Agente detenido.'); } else narrate('No hay nada en marcha que cerrar.'); },
  Dar: (o) => { logLine(`dar ${o || 'la tarea'} a un subagente nuevo`, 'k'); narrate('Tarea entregada a un subagente. ¡A remar!'); },
  Empujar: () => $('#ship').click(),
  Tirar: () => { if (app.dataset.st === 'error') retry(); else { logLine('tirar: traer cambios de origin/master', 'k'); narrate('Tirando del cabo… ya está al día.'); } },
};
function setVerb(v) {
  verb = v; for (const b of $$('.verb')) b.classList.toggle('on', b.dataset.verb === v);
  sentence();
}
for (const b of $$('.verb')) b.onclick = () => { setVerb(b.dataset.verb); verbs[b.dataset.verb](); bell(1); };
/** Aplica el verbo activo al objeto clicado (sesiones, archivos, herramientas); Mirar es el predeterminado y no hace más. */
function onObject(el) {
  if (verb === 'Mirar' || verb === 'Empujar') return;
  verbs[verb](objLabel(el));
}
for (const o of $$('.file[data-obj], .tool[data-obj]')) o.onclick = () => onObject(o);

/* ── línea de frase: verbo + objeto bajo el cursor ── */
const objLabel = (el) => (el.dataset.obj ?? el.querySelector?.('.t')?.textContent ?? el.getAttribute('aria-label') ?? el.title ?? el.textContent).replace(/[▾▸▼]|\s+/g, ' ').replace(/\s\d+$/, '').trim().slice(0, 34);
function sentence(obj = '') {
  const s = $('#sentence'); s.replaceChildren();
  const v = Object.assign(document.createElement('span'), { className: 'v', textContent: verb });
  s.append(v, obj ? ` ${obj}` : '');
}
app.addEventListener('mouseover', (e) => {
  const t = e.target.closest('[data-obj], .row, .tab, .proj, .tool, .file, .btn, .ico, .stab, .opt, .chip');
  if (!t || t.closest('.deck, .pal, .launch')) { sentence(); return; }
  sentence(objLabel(t));
});
app.addEventListener('mouseleave', () => sentence());

/* ── terminal ── */
const TERM = { 'git status': 'On branch master\nChanges not staged: 4 archivos', help: 'git status · ls · date · clear', ls: 'crates  docs  prototypes  reviews', date: () => new Date().toString() };
function toggleTerm() { app.dataset.term = app.dataset.term === 'open' ? 'closed' : 'open'; syncCtl('term'); if (app.dataset.term === 'open') $('#term-in').focus(); }
$('#tgl-term').onclick = toggleTerm;
$('#term-in').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const cmd = e.target.value.trim(), out = $('#term-out');
  if (cmd === 'clear') out.textContent = '';
  else { const r = TERM[cmd]; out.append(Object.assign(document.createElement('div'), { textContent: `> ${cmd}\n${cmd ? (typeof r === 'function' ? r() : r ?? `${cmd}: no existe ese verbo`) : ''}`, style: 'white-space:pre-wrap' })); }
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
function openPal() { $('#pal').hidden = false; $('#pal-in').value = ''; palSel = 0; palRender(); $('#pal-in').focus(); if (!calm()) animate($('.pal-box'), { translateY: [-24, 0], opacity: [0, 1], duration: 260, ease: 'outCubic' }); }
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
  if (!lookMenu.hidden && !calm()) animate(lookMenu, { translateY: [20, 0], opacity: [0, 1], duration: 240, ease: 'outCubic' });
};
for (const b of $$('[data-m]')) b.onclick = () => {
  document.body.dataset.motion = b.dataset.m; motion.level = b.dataset.m;
  for (const x of $$('[data-m]')) x.setAttribute('aria-pressed', String(x === b));
  $('#look').textContent = `apariencia: VERBOS · movimiento ${LEVEL[b.dataset.m]} ▾`;
  backdrop.start(); refresh();
};
$('#snd').onchange = (e) => { motion.sound = e.target.checked; bell(2); };
$('#to-world').onclick = () => logLine('Modo Mundo: no incluido en este prototipo', 'e');

/* ── teclado global ── */
addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#pal').hidden ? openPal() : closePal(); }
  else if (e.ctrlKey && e.key.toLowerCase() === 'p') { e.preventDefault(); $('#filter').focus(); }
  else if (e.ctrlKey && e.key === '`') { e.preventDefault(); toggleTerm(); }
  else if (e.altKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); $$('.verb')[Number(e.key) - 1].click(); }
  else if (e.key === 'Escape') { if (!$('#pal').hidden) closePal(); else if (!lookMenu.hidden) lookMenu.hidden = true; else if (!$('#launch').hidden) closeLaunch(); else if (app.dataset.st === 'trabajando' && !typing) verbs.Cerrar(); }
  else if (!typing && !e.ctrlKey && !e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === 'y') permit(true); if (k === 'n') permit(false);
    if (k === 'r') retry(); if (k === 'l' && app.dataset.st === 'error') itab('registro'); if (k === 'a' && app.dataset.st === 'error') $('#err-help').click();
    const v = ['1', '2', '3', '4', '5'].indexOf(k); if (v >= 0) $$('.rail .ico[data-view]')[v].click();
  }
});

/* ── Ship it: el barco zarpa al atardecer ── */
const launch = createLaunch($('#launch'));
const PHASE = [[0, 'Preparando el barco…'], [1.2, '¡Suelten amarras!'], [3, 'Verificando el build… hay viento a favor.'], [5, 'Rumbo a producción.'], [6.6, 'Deploy ok · en producción']];
const COUNT = [[0, '3'], [0.4, '2'], [0.8, '1'], [1.2, '¡YA!'], [6.6, 'OK']];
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

/* ── arranque: título que cae letra a letra y cortina de columnas ── */
function bootSeq() {
  const el = $('#boot'); el.classList.add('on'); el.style.opacity = 1;
  let done = false;
  const end = () => {
    if (done) return; done = true; removeEventListener('keydown', end);
    const off = () => { el.classList.remove('on'); cutIn('.pane', { each: 90, ms: 380 }); bell(1); placeSel(false); backdrop.fit(); narrate(); };
    if (calm()) { off(); return; }
    animate(el, { opacity: [1, 0], duration: 360, ease: 'linear', onComplete: () => { off(); el.style.opacity = 1; } });
  };
  titleIn($$('#boot-t span'));
  setTimeout(end, calm() ? 0 : 2200);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').onclick = bootSeq;

paintMascots(); sentence();
backdrop.set(SCENE[app.dataset.st]);
if (innerWidth < 900) setCtl('narrow', 'on');
backdrop.fit(); backdrop.start();
requestAnimationFrame(() => placeSel(false));
document.fonts?.ready.then(() => placeSel(false));
new ResizeObserver(() => { placeSel(false); backdrop.fit(); }).observe(treeBody);
new ResizeObserver(() => backdrop.fit()).observe($('.scene'));
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) bootSeq(); else narrate();
