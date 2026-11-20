/* Piel Llama del revamp: todo el comportamiento del wireframe con identidad de reproductor de 1999 (sesiones como pistas, pantalla LCD con espectro y marquesina, disco rayado al fallar, rebobinado al reparar y ENQUEUE → PLAY en Ship it). Animación con anime.js vía fx.js; tiempos en motion.config.js. */
import { applyCssTokens, calm } from './motion.config.js';
import { drawMascot, drawFixed, setMood, KINDS } from './mascots.js';
import { loadIn, slideSel, pop, countUp, fillBar, marquee, trackChange, permitIn, skip, rewind, say as bubbleSay, slam, createLaunch, bootIn } from './fx.js';
import { createViz } from './viz.js';
import { createMilk } from './milk.js';
import { animate, stagger } from 'anime';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const motion = { level: 'full', sound: false };
const BUBBLE = { running: '♪ ¡a todo volumen!', waiting: '¿puedo seguir?', idle: 'zzz…', error: '¡disco rayado!' };
const MOOD = { trabajando: 'running', permiso: 'waiting', vacio: 'idle', error: 'error' };
const STATE_LABEL = { trabajando: '▶ REPRODUCIENDO', permiso: '❚❚ PERMISO', vacio: '■ LISTA', error: '✕ PISTA SALTADA' };
const STATE_ICON = { trabajando: '▶', permiso: '❚❚', vacio: '■', error: '✕' };
let mascotKind = 'llama';
applyCssTokens();

const viz = createViz([$('#spec')], [$('#scope')]);
const milk = createMilk($('#milk'));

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
  if (key === 'tree' || key === 'narrow') requestAnimationFrame(() => { placeSel(false); marquee($('#mq')); });
}
function syncCtl(key, v = app.dataset[key]) {
  for (const g of $$(`[data-ctl="${key}"]`)) for (const x of $$('button', g)) x.setAttribute('aria-pressed', String(x.dataset.v === v));
}
const syncDrawerBg = () => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && (app.dataset.tree === 'on' || app.dataset.side === 'on')); };
$('#drawer-bg').onclick = () => { app.dataset.tree = 'off'; app.dataset.side = 'off'; syncCtl('tree'); syncCtl('side'); syncDrawerBg(); };

/* ── foco de panel: el activo lleva el título ámbar ── */
for (const p of $$('.pane[data-pane]')) p.addEventListener('pointerdown', () => { app.dataset.focus = p.dataset.pane; });

/* ── mascotas ── */
const mascotHosts = () => [$('#mascot-cv'), $('#big-mascot'), $('#err-mascot')];
const mood = () => MOOD[app.dataset.st];
function paintMascots() { for (const h of mascotHosts()) drawMascot(h, mascotKind); setMood(mood()); }
function setKind(k) { mascotKind = k; paintMascots(); for (const b of $$('.look [data-k]')) b.setAttribute('aria-pressed', String(b.dataset.k === k)); bell(1); pop($('#mascot')); }
$('#mascot').onclick = () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]);
for (const b of $$('.look [data-k]')) b.onclick = () => setKind(b.dataset.k);

/* ── tiempo de la pista (pantalla LCD) ── */
let sec = 192;
const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
function showTime() { $('#elapsed').textContent = app.dataset.st === 'error' ? '--:--' : clock(sec); }
function rewindTime() {
  if (calm()) { showTime(); return; }
  const o = { v: sec };
  animate(o, { v: 0, duration: 700, ease: 'inQuad', onUpdate: () => { $('#elapsed').textContent = clock(Math.round(o.v)); }, onComplete: showTime });
}
setInterval(() => { if (app.dataset.st === 'trabajando') { sec++; showTime(); } }, 1000);

/* ── estado global ── */
let curState = app.dataset.st;
function applyState(st) {
  const prev = curState;
  curState = st; app.dataset.st = st;
  $('#mode').textContent = STATE_LABEL[st];
  $('#scr-b').textContent = STATE_LABEL[st];
  $('#tm-ic').textContent = STATE_ICON[st];
  $('.status').classList.toggle('off', st === 'error');
  setMood(MOOD[st]); viz.setMode(MOOD[st]); showTime();
  if (prev === st) return;
  pop($('#mascot')); bubbleSay($('#bubble'), BUBBLE[MOOD[st]]);
  loadIn('.col > *, .empty > *', { each: 44, ms: 300 });
  if (st === 'permiso') { say('permiso pedido · esperando tu decisión', 'k'); permitIn($('#perm')); }
  if (st === 'error') { skip(win, win); typeErr(); bell(3); setTimeout(() => $('#panic').scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }), 480); }
  if (st === 'trabajando') typeFeed(); else clearInterval(typeTimer);
}

/* ── barras y sparklines (todo por transform) ── */
for (const b of $$('.bar[data-fill]')) fillBar(b, +b.dataset.fill);
let edit = 0.4;
setInterval(() => { if (app.dataset.st === 'trabajando') { edit = edit >= 1 ? 0.1 : edit + 0.07; $('#edit-bar').firstElementChild.style.transform = `scaleX(${edit})`; } }, 320);
const sparkData = { 'spark-w': [.2, .35, .5, .3, .62, .8, .42].flatMap((v) => [v, v]), 'spark-s': Array.from({ length: 12 }, () => Math.random()) };
for (const [id, d] of Object.entries(sparkData)) $('#' + id).replaceChildren(...d.map(() => document.createElement('i')));
function spark(id) { $$('i', $('#' + id)).forEach((el, i) => { el.style.transform = `scaleY(${Math.max(0.08, sparkData[id][i])})`; }); }
Object.keys(sparkData).forEach(spark);
setInterval(() => {
  const d = sparkData['spark-s']; d.shift(); d.push(app.dataset.st === 'trabajando' ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); spark('spark-s');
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

/* ── error: disco rayado y registro ── */
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: rebobinar reanuda desde el último paso.";
let errTimer = 0;
function typeErr() {
  clearInterval(errTimer);
  const log = $('#err-log'); let i = 0; log.textContent = '';
  errTimer = setInterval(() => { log.textContent = ERR_LOG.slice(0, calm() ? ERR_LOG.length : (i += 6)); if (calm() || i >= ERR_LOG.length) clearInterval(errTimer); }, 22);
}
function retry() {
  if (app.dataset.st !== 'error') return;
  rewind(win); say('rebobinando: reanudando migrate.rs', 'k'); bell(1);
  viz.setMode('rewind'); rewindTime();
  setTimeout(() => setCtl('st', 'trabajando'), calm() ? 0 : 900);
}
$('#err-retry').onclick = retry;
$('#err-log-btn').onclick = () => itab('registro');
$('#err-help').onclick = () => { setCtl('st', 'trabajando'); say('ayuda pedida al agente', 'k'); };

/* ── sonido: bip corto de reproductor ── */
function bell(n = 1) {
  if (!motion.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.09;
    o.type = 'square'; o.frequency.value = 520 + i * 110; v.gain.setValueAtTime(0.03, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.07);
  }
}

/* ── vistas del rail: cambio de pista ── */
const VIEWS = { chat: 'Chat', hist: 'Conversaciones', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca' };
const stub = document.createElement('div'); stub.className = 'view-stub'; $('#feed').append(stub);
for (const b of $$('.rail .ico[data-view]')) b.onclick = () => showView(b);
function showView(b) {
  if (b.classList.contains('on')) return;
  for (const x of $$('.rail .ico[data-view]')) x.classList.toggle('on', x === b);
  trackChange(win, () => {
    app.dataset.view = b.dataset.view;
    stub.innerHTML = `<b class="ptl">${VIEWS[b.dataset.view]}</b><small>vista en fase siguiente</small>`;
  });
  bell(1);
}

/* ── lista de reproducción: barra de selección que se desliza ── */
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
  marquee($('#mq'));
  setCtl('st', r.dataset.st);
  if (app.dataset.narrow === 'on') { app.dataset.tree = 'off'; syncCtl('tree'); syncDrawerBg(); }
  bell(1);
}
for (const p of $$('.proj')) p.onclick = (e) => {
  if (e.target.closest('.plus')) { say('nueva sesión en ' + p.textContent.replace(/[▾▸+\d]/g, '').trim(), 'k'); return; }
  const g = p.parentElement, open = g.dataset.open !== 'true';
  g.dataset.open = String(open); p.setAttribute('aria-expanded', String(open)); $('b', p).textContent = open ? '▾' : '▸';
  if (open) loadIn($$('.row', g), { each: 30, ms: 240 });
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

/* ── transporte: anterior / reproducir / detener / siguiente ── */
function step(dir) {
  const rows = $$('.row[data-sess]').filter((r) => r.offsetParent !== null), i = rows.findIndex((r) => r.classList.contains('on'));
  if (rows.length) selectSess(rows[(i + dir + rows.length) % rows.length]);
}
$('#tp-prev').onclick = () => (app.dataset.st === 'error' ? retry() : step(-1));
$('#tp-next').onclick = () => step(1);
$('#tp-play').onclick = () => { if (app.dataset.st !== 'trabajando') { setCtl('st', 'trabajando'); say('reproduciendo', 'k'); } };
$('#tp-stop').onclick = () => { if (app.dataset.st !== 'vacio') { setCtl('st', 'vacio'); say('detenido', 'e'); } };

/* ── inspector: pestañas y ecualizador ── */
function itab(name) {
  app.dataset.itab = name;
  for (const t of $$('.stab')) t.classList.toggle('on', t.dataset.itab === name);
  for (const s of $$('section[data-pane]')) s.hidden = s.dataset.pane !== name;
  if (app.dataset.side === 'off') { app.dataset.side = 'on'; syncCtl('side'); }
  loadIn($$(`section[data-pane="${name}"] .card`), { each: 60, ms: 300 });
  if (name === 'estado') {
    for (const m of $$('.meter')) { countUp($('.top b', m), 42); fillBar($('.bar', m), 0.42); }
    eqIn();
  }
}
function eqIn() {
  const knobs = $$('.eqb > span > i');
  if (calm()) { knobs.forEach((i) => { i.style.transform = `scaleY(${i.closest('.eqb').dataset.v})`; }); return; }
  animate(knobs, { scaleY: (el) => [0, +el.closest('.eqb').dataset.v], duration: 700, delay: stagger(60), ease: 'outBack' });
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
  const u = document.createElement('div'); u.className = 'msg-u'; u.innerHTML = '<span class="pr">❯</span> '; u.append(document.createTextNode(v));
  $('#col').insertBefore(u, $('.msg-a')); loadIn([u]);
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
  else { const r = TERM[cmd]; out.append(Object.assign(document.createElement('div'), { textContent: `$ ${cmd}\n${cmd ? (typeof r === 'function' ? r() : r ?? `sh: ${cmd}: no encontrado`) : ''}`, style: 'white-space:pre-wrap' })); }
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
function openPal() { $('#pal').hidden = false; $('#pal-in').value = ''; palSel = 0; palRender(); $('#pal-in').focus(); if (!calm()) animate($('.pal-box'), { translateY: [-22, 0], opacity: [0, 1], duration: 260, ease: 'outExpo' }); }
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
  if (!lookMenu.hidden && !calm()) animate(lookMenu, { translateY: [18, 0], opacity: [0, 1], duration: 260, ease: 'outExpo' });
};
for (const b of $$('[data-m]')) b.onclick = () => {
  document.body.dataset.motion = b.dataset.m; motion.level = b.dataset.m;
  for (const x of $$('[data-m]')) x.setAttribute('aria-pressed', String(x === b));
  $('#look').textContent = `apariencia: LLAMA · movimiento ${LEVEL[b.dataset.m]} ▾`;
  marquee($('#mq')); viz.start();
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

/* ── Ship it: ENQUEUE → PLAY ── */
drawFixed($('#launch-llama'), 'llama');
const launch = createLaunch($('#launch'), milk);
const PHASE = [[0, 'encolando ship-it.mp3…'], [1.2, 'compilando la pista…'], [2.4, 'verificando build…'], [3.6, '♪ reproduciendo'], [5.2, 'deploy ok · en producción']];
const COUNT = [[0, '3'], [1.2, '2'], [2.4, '1'], [3.6, '▶']];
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

/* ── reloj y latencia ── */
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); }, 1000);

/* ── arranque: la tarjeta cae, la barra carga la piel y la ventana se abre ── */
function bootSeq() {
  const el = $('#boot'), card = $('.boot-card', el); el.classList.add('on'); el.style.opacity = 1;
  drawFixed($('#boot-mascot'), 'llama');
  let done = false;
  const end = () => {
    if (done) return; done = true; removeEventListener('keydown', end);
    const off = () => { el.classList.remove('on'); loadIn('.pane', { each: 80, ms: 380 }); bell(1); placeSel(false); marquee($('#mq')); };
    if (calm()) { off(); return; }
    animate(el, { opacity: [1, 0], duration: 360, ease: 'outQuad', onComplete: () => { off(); el.style.opacity = ''; } });
  };
  bootIn(card, $('#boot-bar'), { onDone: () => setTimeout(end, calm() ? 0 : 260) });
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').onclick = bootSeq;

paintMascots();
viz.setMode(MOOD[app.dataset.st]); viz.start();
if (innerWidth < 900) setCtl('narrow', 'on');
requestAnimationFrame(() => { placeSel(false); marquee($('#mq')); });
document.fonts?.ready.then(() => { placeSel(false); marquee($('#mq')); });
new ResizeObserver(() => { placeSel(false); marquee($('#mq')); }).observe(treeBody);
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) bootSeq();
