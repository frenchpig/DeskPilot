/* Piel TUI del revamp: todo el comportamiento del wireframe, más vida de terminal: barras de ocho pasos por celda, sparklines, spinners braille, mascota de celdas, redibujado por diff, pánico estilo Rust y Ship it en celdas. */
import { createScreen } from './screen.js';
import { createErrorScene, createLaunchScene } from './scenes.js';
import { mascotLoop } from './mascots.js';
import { scramble, staggerIn, pop, countUp, fillBlocks, powerOn, viewSwap, permitIn, errorBurst, alertTo, say as bubbleSay, slam } from './fx.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const motion = { level: 'full', sound: false };

/* ── capa de celdas (three.js) y escenas ASCII ── */
const screen = createScreen(win);
const errScene = createErrorScene($('#err-cv'));
const launchScene = createLaunchScene($('#launch-cv'));
const BUBBLE = { running: 'compilando…', waiting: '¿permiso?', idle: 'zzz…', error: 'panic!' };
const MOOD = { trabajando: 'running', permiso: 'waiting', vacio: 'idle', error: 'error' };
const STATE_LABEL = { trabajando: 'TRABAJANDO', permiso: 'PERMISO', vacio: 'LISTA', error: 'ERROR' };
let mascotKind = 'terminal';

/* ── controles del prototipo (mismos grupos del wireframe) ── */
for (const grp of $$('[data-ctl]')) {
  const key = grp.dataset.key ?? grp.dataset.ctl;
  const target = grp.dataset.target === 'body' ? document.body : app;
  grp.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    setCtl(key, b.dataset.v, target, grp);
  });
}
function setCtl(key, v, target = app, grp = $(`[data-ctl="${key}"]`)) {
  target.dataset[key] = v;
  if (key === 'narrow') { win.dataset.narrow = v; if (v === 'on') { app.dataset.tree = 'off'; app.dataset.side = 'off'; syncCtl('tree'); syncCtl('side'); } }
  if (key === 'st') applyState(v);
  syncCtl(key, grp, v);
  syncDrawerBg();
}
function syncCtl(key, grp, v = app.dataset[key]) {
  for (const g of $$(`[data-ctl="${key}"]`)) for (const x of $$('button', g)) x.setAttribute('aria-pressed', String(x.dataset.v === v));
}
const syncDrawerBg = () => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && (app.dataset.tree === 'on' || app.dataset.side === 'on')); };
$('#drawer-bg').onclick = () => { app.dataset.tree = 'off'; app.dataset.side = 'off'; syncDrawerBg(); };

/* ── foco de panel: el activo lleva borde doble ── */
for (const p of $$('.pane[data-pane]')) p.addEventListener('pointerdown', () => { app.dataset.focus = p.dataset.pane; });

/* ── estado global: mascota, contadores, modo y título ── */
let curState = app.dataset.st;
function applyState(st) {
  const prev = curState;
  curState = st;
  app.dataset.st = st;
  $('#mode').textContent = STATE_LABEL[st];
  $('#conn').parentElement.classList.toggle('off', st === 'error');
  errScene.setActive(st === 'error'); alertTo(screen, st === 'error' ? 1 : 0);
  if (prev === st) return;
  screen?.pulse(260); screen?.wipe($('.center').getBoundingClientRect(), 380); pop($('#mascot'));
  bubbleSay($('#bubble'), BUBBLE[MOOD[st]]);
  staggerIn('.col > *, .empty > *', { each: 50, ms: 320 });
  if (st === 'permiso') { say('permiso pedido · esperando tu decisión', 'k'); permitIn($('#perm')); }
  if (st === 'error') { errorBurst(app, win, screen); typeErr(); bell(3); setTimeout(() => { errScene.crash(); $('#panic').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 380); }
  if (st === 'trabajando') typeFeed();
  else clearInterval(typeTimer);
}

/* ── glifos animados de estado (forma, no solo color) ── */
const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const GL = { wait: '◆', ok: '●', err: '✖' };
let spinN = 0;
setInterval(() => {
  if (document.body.dataset.motion === 'none') spinN = 0; else spinN++;
  for (const el of $$('.st')) el.textContent = el.dataset.k === 'busy' ? SPIN[spinN % SPIN.length] : GL[el.dataset.k];
}, 100);

/* ── barras con ocho pasos por celda (▏▎▍▌▋▊▉█) y sparklines ── */
const EIGHTHS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉'];
/** Dibuja `ratio` (0..1) en `of` celdas con resolución de octavo de celda. */
function blocks(el, ratio, of = 10) {
  const v = Math.max(0, Math.min(1, ratio)) * of, full = Math.floor(v), part = EIGHTHS[Math.round((v - full) * 8) % 8] ?? '';
  const used = full + (part ? 1 : 0);
  el.innerHTML = `${'█'.repeat(full)}${part}<span class="e">${'░'.repeat(Math.max(0, of - used))}</span>`;
}
for (const b of $$('.blocks[data-fill]')) blocks(b, +b.dataset.fill, +(b.dataset.of ?? 10));
blocks($('#ctx-bar'), 0.42, 10);
let edit = 0.4;
setInterval(() => { if (app.dataset.st === 'trabajando') { edit = edit >= 1 ? 0.1 : edit + 0.07; blocks($('#edit-bar'), edit); } }, 260);

const TICKS = '▁▂▃▄▅▆▇█';
const sparkData = { 'spark-a': Array.from({ length: 30 }, () => Math.random()), 'spark-w': [.2, .35, .5, .3, .62, .8, .42].flatMap((v) => [v, v]), 'spark-s': Array.from({ length: 14 }, () => Math.random()) };
function spark(id) { $('#' + id).textContent = sparkData[id].map((v) => TICKS[Math.min(7, Math.floor(v * 8))]).join(''); }
for (const id of Object.keys(sparkData)) spark(id);
setInterval(() => {
  const busy = app.dataset.st === 'trabajando';
  for (const id of ['spark-a', 'spark-s']) {
    const d = sparkData[id]; d.shift(); d.push(busy ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); spark(id);
  }
}, 420);

/* ── texto que se escribe ── */
const typed = $('#typed'); let typeTimer = 0;
function typeFeed() {
  clearInterval(typeTimer);
  const full = typed.dataset.text; let i = 0;
  typed.textContent = '';
  typeTimer = setInterval(() => {
    if (document.body.dataset.motion === 'none') i = full.length;
    typed.textContent = full.slice(0, (i += 2));
    if (i >= full.length) clearInterval(typeTimer);
  }, 26);
}
typeFeed();

/* ── error: pánico al estilo Rust con esquirlas ASCII ── */
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnote: la sesión conserva su contexto;\nnote: reintentar reanuda desde el último paso.";
function typeErr() {
  scramble($('#err-code'), 'exit 1 · 0x7F', 520);
  scramble($('#err-log'), ERR_LOG, 1200);
}
function retry() {
  if (app.dataset.st !== 'error') return;
  errScene.repair(); say('reintento: reanudando migrate.rs', 'k'); bell(1);
  setTimeout(() => setCtl('st', 'trabajando'), 1500);
}
$('#err-retry').onclick = retry;
$('#err-log-btn').onclick = () => { itab('registro'); };
$('#err-help').onclick = () => { setCtl('st', 'trabajando'); say('ayuda pedida al agente', 'k'); };

/* ── mascota global (rail) y grande (estado vacío) ── */
const mood = () => MOOD[app.dataset.st];
mascotLoop($('#mascot-cv'), mood, () => mascotKind, () => motion.level);
mascotLoop($('#big-mascot'), mood, () => mascotKind, () => motion.level);
const KINDS = ['terminal', 'owl', 'cassette'];
$('#mascot').onclick = () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % 3]);
function setKind(k) { mascotKind = k; for (const b of $$('.look [data-k]')) b.setAttribute('aria-pressed', String(b.dataset.k === k)); bell(1); }
for (const b of $$('.look [data-k]')) b.onclick = () => setKind(b.dataset.k);

/* ── sonido: campana de terminal ── */
function bell(n = 1) {
  if (!motion.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.11;
    o.type = 'square'; o.frequency.value = 880; v.gain.setValueAtTime(0.03, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.1);
  }
}

/* ── vistas del rail ── */
const VIEWS = { chat: 'Chat', hist: 'Conversaciones', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca' };
const stub = document.createElement('div'); stub.className = 'view-stub'; $('#feed').append(stub);
for (const b of $$('.rail .ico[data-view]')) b.onclick = () => showView(b);
function showView(b) {
  for (const x of $$('.rail .ico[data-view]')) x.classList.toggle('on', x === b);
  app.dataset.view = b.dataset.view; viewSwap(screen); bell(1);
  $('.center').dataset.title = VIEWS[b.dataset.view];
  stub.innerHTML = `┤ ${VIEWS[b.dataset.view]} ├<br><small>vista en fase siguiente</small>`;
}

/* ── árbol: seleccionar sesión, plegar proyectos, filtrar, archivadas ── */
for (const r of $$('.row[data-sess]')) r.onclick = () => selectSess(r);
function selectSess(r) {
  for (const x of $$('.row.on')) x.classList.remove('on');
  r.classList.add('on');
  const st = r.dataset.st; $('#ttl').textContent = $('.t', r).textContent;
  $('#sub').textContent = `${r.closest('.grp-p')?.querySelector('.proj')?.textContent.replace(/[▾▸+\d]/g, '').trim() || 'misiones'} · master`;
  setCtl('st', st);
  if (app.dataset.narrow === 'on') { app.dataset.tree = 'off'; syncDrawerBg(); }
  bell(1);
}
for (const p of $$('.proj')) p.onclick = (e) => {
  if (e.target.closest('.plus')) { say('nueva sesión en ' + p.textContent.replace(/[▾▸+\d]/g, '').trim(), 'k'); return; }
  const g = p.parentElement, open = g.dataset.open !== 'true';
  g.dataset.open = String(open); p.setAttribute('aria-expanded', String(open)); $('b', p).textContent = open ? '▾' : '▸';
  if (open) staggerIn($$('.row', g), { each: 30, ms: 240 });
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
};
$('#fold-tree').onclick = () => { app.dataset.tree = 'off'; syncCtl('tree'); syncDrawerBg(); };
$('#fold-side').onclick = () => { app.dataset.side = 'off'; syncCtl('side'); syncDrawerBg(); };
$('#new-sess').onclick = () => say('nueva sesión · selecciona proyecto', 'k');

/* ── inspector: pestañas ── */
function itab(name) {
  app.dataset.itab = name;
  for (const t of $$('.stab')) t.classList.toggle('on', t.dataset.itab === name);
  for (const s of $$('[data-pane]')) if (s.tagName === 'SECTION') s.hidden = s.dataset.pane !== name;
  if (app.dataset.side === 'off') { app.dataset.side = 'on'; syncCtl('side'); }
  staggerIn($$(`section[data-pane="${name}"] .card`), { each: 70, ms: 320 });
  if (name === 'estado') for (const m of $$('.meter')) { countUp($('.top b', m), 42); fillBlocks($('.blocks', m), 0.42, 24, blocks); }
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

/* ── permiso: Y/N, botones y consecuencia ── */
function permit(yes) {
  if (app.dataset.st !== 'permiso') return;
  say(yes ? 'permiso concedido: npm run build' : 'permiso denegado', yes ? 'k' : 'e');
  bell(yes ? 1 : 2);
  setCtl('st', yes ? 'trabajando' : 'vacio');
}
$('#perm-y').onclick = () => permit(true); $('#perm-n').onclick = () => permit(false);

/* ── composer: enviar, detener, cola ── */
const input = $('#input');
function send() {
  const v = input.value.trim(); if (!v) return;
  const u = document.createElement('div'); u.className = 'msg-u'; u.innerHTML = '<span class="pr">❯</span> '; u.append(document.createTextNode(v));
  $('#col').insertBefore(u, $('.msg-a'));
  input.value = ''; setCtl('st', 'trabajando'); say('enviado: ' + v); bell(1);
  $('#feed').scrollTop = 0;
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
function openPal() { $('#pal').hidden = false; $('#pal-in').value = ''; palSel = 0; palRender(); $('#pal-in').focus(); }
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
$('#look').onclick = $('#open-look').onclick = () => { lookMenu.hidden = !lookMenu.hidden; };
for (const b of $$('[data-m]')) b.onclick = () => {
  document.body.dataset.motion = b.dataset.m; motion.level = b.dataset.m;
  for (const x of $$('[data-m]')) x.setAttribute('aria-pressed', String(x === b));
  $('#look').textContent = `apariencia: TUI · movimiento ${{ full: 'completo', subtle: 'sutil', none: 'ninguno' }[b.dataset.m]} · clásico/mundo ▾`;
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

/* ── Ship it: lanzamiento en celdas ── */
const PHASE = [[0, 'preparando…'], [1, 'verificando build…'], [3, 'ignición'], [4.5, 'despegue'], [8, 'deploy ok · en producción']];
const COUNT = [[0, 'T-3'], [1, 'T-2'], [2, 'T-1'], [3, 'T-0'], [4.5, '▲']];
let launchRaf = 0, shownPhase = -1, shownCount = -1;
$('#ship').onclick = () => {
  $('#launch').hidden = false; shownPhase = shownCount = -1; screen?.pulse(300); launchScene.start();
  bell(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
};
function closeLaunch() { $('#launch').hidden = true; launchScene.stop(); cancelAnimationFrame(launchRaf); }
$('#launch-x').onclick = closeLaunch;
function launchHud() {
  const t = launchScene.time();
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  if (pi !== shownPhase) { shownPhase = pi; scramble($('#launch-t'), PHASE[pi][1], 500); if (pi === PHASE.length - 1) bell(4); }
  if (!$('#launch').hidden) launchRaf = requestAnimationFrame(launchHud);
}

/* ── reloj, latencia y contadores ── */
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); }, 1000);
let sec = 192; setInterval(() => { if (app.dataset.st === 'trabajando') { sec++; $('#elapsed').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; } }, 1000);

/* ── arranque: compilación y primer fotograma repintado celda a celda ── */
const BOOT = [
  '<span class="ok">   Compiling</span> deskpilot-core v0.9.2', '<span class="ok">   Compiling</span> deskpilot-ui v0.9.2', '<span class="ok">   Compiling</span> agent-bridge v0.4.0',
  '<span class="ok">    Finished</span> release [optimized] target(s) in 1.84s', '<span class="hl">     Running</span> `deskpilot-tui`', '',
  'agentes ....... claude  codex  cursor', 'sesiones ...... 7 cargadas', 'terminal ...... truecolor · 8 pasos por celda', '',
];
function bootSeq() {
  const el = $('#boot'), pre = $('#boot-text'); el.classList.add('on'); pre.innerHTML = '';
  let i = 0, done = false;
  const end = () => { if (done) return; done = true; clearInterval(iv); el.classList.remove('on'); removeEventListener('keydown', end); powerOn(app, screen); bell(1); };
  const iv = setInterval(() => { pre.innerHTML += (i ? '\n' : '') + (BOOT[i] ?? ''); if (++i > BOOT.length) setTimeout(end, 350); }, 170);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').onclick = bootSeq;
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) bootSeq();
