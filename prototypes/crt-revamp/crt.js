/* Piel CRT del revamp: todo el comportamiento del wireframe, más vida: mascota, spinners, invaders, tipeo, BIOS, degauss, Ship it. */
import { C, motion, setAccents, anim, drawMascot, icon, ICONS, paint, INVADER, beep } from './sprites.js';
import { createScreen } from './screen.js';
import { createErrorScene, createLaunchScene } from './scenes.js';
import { scramble, staggerIn, pop, countUp, fillBlocks, powerOn, viewSwap, permitIn, errorBurst, alertTo, say as bubbleSay, slam } from './fx.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), tube = $('#tube');

/* ── tubo: overlay three.js (si no hay WebGL se queda el de CSS) ── */
const screen = createScreen(tube);
if (screen) document.body.classList.add('gl');
const syncFx = () => { if (screen) { screen.uniforms.scan.value = document.body.dataset.scan === 'on' ? 1 : 0; screen.uniforms.roll.value = document.body.dataset.roll === 'on' ? 1 : 0; } };
const errScene = createErrorScene($('#err-cv'));
const launchScene = createLaunchScene($('#launch-cv'));
const BUBBLE = { running: 'pensando…', waiting: '¿puedo?', idle: 'zzz…', error: '¡ups!' };
const MOOD = { trabajando: 'running', permiso: 'waiting', vacio: 'idle', error: 'error' };
let mascotKind = 'terminal';

/* ── iconos extra de 12×12 para el rail ── */
ICONS.hist = ['............', '....1111....', '..11....11..', '.1...1....1.', '.1...1....1.', '.1...1111.1.', '.1........1.', '.1........1.', '..11....11..', '....1111....', '............', '............'];
ICONS.cmd = ['............', '.11......11.', '.1.1111.1.1.', '..1....1..1.', '..1....1....', '..1....1....', '..1....1....', '.1.1111.1.1.', '.11......11.', '............', '............', '............'];
for (const cv of $$('canvas[data-ic]')) icon(cv, cv.dataset.ic, C.fg);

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
  if (key === 'accents') setAccents(v === 'on');
  if (target === document.body) syncFx();
  if (key === 'narrow') { $('#tube').dataset.narrow = v; if (v === 'on') { app.dataset.tree = 'off'; app.dataset.side = 'off'; syncCtl('tree'); syncCtl('side'); } }
  if (key === 'st') applyState(v);
  syncCtl(key, grp, v);
  syncDrawerBg();
}
function syncCtl(key, grp, v = app.dataset[key]) {
  for (const g of $$(`[data-ctl="${key}"]`)) for (const x of $$('button', g)) x.setAttribute('aria-pressed', String(x.dataset.v === v));
}
const syncDrawerBg = () => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && (app.dataset.tree === 'on' || app.dataset.side === 'on')); };
$('#drawer-bg').onclick = () => { app.dataset.tree = 'off'; app.dataset.side = 'off'; syncDrawerBg(); };

/* ── estado global: mascota, contadores y título ── */
let curState = app.dataset.st;
function applyState(st) {
  const prev = curState;
  curState = st;
  app.dataset.st = st;
  $('#conn').parentElement.classList.toggle('off', st === 'error');
  errScene.setActive(st === 'error'); alertTo(screen, st === 'error' ? 1 : 0);
  if (prev === st) return;
  screen?.pulse(220); pop($('#mascot'));
  bubbleSay($('#bubble'), BUBBLE[MOOD[st]]);
  staggerIn('.col > *, .empty > *', { from: 12, axis: 'translateY', each: 55, ms: 460 });
  if (st === 'permiso') { say('PERMISO PEDIDO · esperando tu decisión', 'k'); permitIn($('#perm')); }
  if (st === 'error') { errorBurst(app, tube, screen); typeErr(); beep([220, 160, 110]); setTimeout(() => errScene.crash(), 420); }
  if (st === 'trabajando') typeFeed();
  else clearInterval(typeTimer);
}

/* ── glifos animados de estado (forma, no solo color) ── */
const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const GL = { busy: null, wait: '◆', ok: '■', err: '✖' };
let spinN = 0;
setInterval(() => {
  if (document.body.dataset.motion === 'none') spinN = 0; else spinN++;
  for (const el of $$('.st')) el.textContent = el.dataset.k === 'busy' ? SPIN[spinN % SPIN.length] : GL[el.dataset.k];
}, 110);

/* ── barras de bloques ── */
function blocks(el, fill, of = 10) { el.innerHTML = '█'.repeat(fill) + `<span class="e">${'░'.repeat(of - fill)}</span>`; }
for (const b of $$('.blocks[data-fill]')) blocks(b, +b.dataset.fill, +(b.dataset.of ?? 10));
blocks($('#ctx-bar'), 4, 10);
let edit = 4;
setInterval(() => { if (app.dataset.st === 'trabajando') { edit = edit >= 10 ? 2 : edit + 1; blocks($('#edit-bar'), edit); } }, 700);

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
  }, 28);
}
typeFeed();

/* ── error: pánico con volcado y glitch RGB ── */
const ERR_LOG = '*** FALLO DE PROTECCIÓN GENERAL ***\nmódulo ...... migrate_pedidos.sql\nsalida ...... exit 1 · segmento 0x7F\nreintentos .. 3 de 3 agotados\n\n> la sesión conserva su contexto;\n> reintentar reanuda desde el último paso.';
function typeErr() {
  scramble($('#err-code'), 'FATAL 0x7F', 600);
  scramble($('#err-log'), ERR_LOG, 1400);
}
function retry() {
  if (app.dataset.st !== 'error') return;
  errScene.repair(); say('reintento: reanudando migrate_pedidos.sql', 'k'); beep([440, 660, 880]);
  setTimeout(() => setCtl('st', 'trabajando'), 1500);
}
$('#err-retry').onclick = retry;
$('#err-log-btn').onclick = () => { itab('registro'); };
$('#err-help').onclick = () => { setCtl('st', 'trabajando'); say('ayuda pedida al agente', 'k'); };

/* ── subagentes: un invader por agente, marchan mientras trabajan ── */
for (const [n, cv] of $$('canvas.inv').entries()) {
  const done = cv.closest('.ag').classList.contains('done');
  anim(cv, (g, t) => {
    if (document.body.dataset.motion === 'none') t = 0;
    paint(g, INVADER[done ? 0 : t % 2], 0, 0, { 1: done ? C.mid : C.fg });
  }, 3 + n % 3);
}

/* ── mascota global (rail) y grande (estado vacío) ── */
function mascotLoop(cv) {
  anim(cv, (g, t) => {
    const mood = MOOD[app.dataset.st];
    drawMascot(g, mascotKind, mood, t);
  }, 8);
}
mascotLoop($('#mascot-cv')); mascotLoop($('#big-mascot'));
const KINDS = ['terminal', 'owl', 'cassette'];
$('#mascot').onclick = () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % 3]);
function setKind(k) { mascotKind = k; for (const b of $$('.look [data-k]')) b.setAttribute('aria-pressed', String(b.dataset.k === k)); beep([660, 880]); }
for (const b of $$('.look [data-k]')) b.onclick = () => setKind(b.dataset.k);

/* ── vistas del rail: degauss y fosforo ── */
const VIEWS = { chat: 'Chat', hist: 'Conversaciones', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca' };
const stub = document.createElement('div'); stub.className = 'view-stub'; $('#feed').append(stub);
for (const b of $$('.rail .ico[data-view]')) b.onclick = () => {
  for (const x of $$('.rail .ico[data-view]')) x.classList.toggle('on', x === b);
  app.dataset.view = b.dataset.view; viewSwap(app, screen); beep([440, 520]);
  stub.innerHTML = `▐ ${VIEWS[b.dataset.view].toUpperCase()} ▌<br><small>vista en fase siguiente</small>`;
};

/* ── árbol: seleccionar sesión, plegar proyectos, filtrar, archivadas ── */
for (const r of $$('.row[data-sess]')) r.onclick = () => selectSess(r);
function selectSess(r) {
  for (const x of $$('.row.on')) x.classList.remove('on');
  r.classList.add('on'); r.classList.remove('ghost-fade'); void r.offsetWidth;
  const st = r.dataset.st; $('#ttl').textContent = $('.t', r).textContent;
  $('#sub').textContent = `${r.closest('.grp-p')?.querySelector('.proj')?.textContent.replace(/[▾▸+\d]/g, '').trim() || 'misiones'} · master`;
  setCtl('st', st);
  if (app.dataset.narrow === 'on') { app.dataset.tree = 'off'; syncDrawerBg(); }
  beep([520]);
}
for (const p of $$('.proj')) p.onclick = (e) => {
  if (e.target.closest('.plus')) { say('nueva sesión en ' + p.textContent.replace(/[▾▸+\d]/g, '').trim(), 'k'); return; }
  const g = p.parentElement, open = g.dataset.open !== 'true';
  g.dataset.open = String(open); p.setAttribute('aria-expanded', String(open)); $('b', p).textContent = open ? '▾' : '▸';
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
  for (const s of $$('[data-pane]')) s.hidden = s.dataset.pane !== name;
  if (app.dataset.side === 'off') { app.dataset.side = 'on'; syncCtl('side'); }
  staggerIn($$(`[data-pane="${name}"] .card`), { from: 16, each: 60 });
  if (name === 'estado') for (const m of $$('.meter')) { countUp($('.top b', m), 42); fillBlocks($('.blocks', m), 8, 20, blocks); }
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
  beep(yes ? [660, 880, 1100] : [220, 160]);
  setCtl('st', yes ? 'trabajando' : 'vacio');
}
$('#perm-y').onclick = () => permit(true); $('#perm-n').onclick = () => permit(false);

/* ── composer: enviar, detener, cola ── */
const input = $('#input');
function send() {
  const v = input.value.trim(); if (!v) return;
  const u = document.createElement('div'); u.className = 'msg-u'; u.innerHTML = '<span class="pr">&gt;</span> '; u.append(document.createTextNode(v));
  $('#col').insertBefore(u, $('.msg-a'));
  input.value = ''; setCtl('st', 'trabajando'); say('enviado: ' + v); beep([880, 1320]);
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
  $('#look').textContent = `Apariencia: CRT · Movimiento ${{ full: 'completo', subtle: 'sutil', none: 'ninguno' }[b.dataset.m]} · Clásico/Mundo ▾`;
};
$('#snd').onchange = (e) => { motion.sound = e.target.checked; beep([440, 660, 880], 0.09, true); };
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
  }
});

/* ── Ship it: lanzamiento pixelart ── */
const PHASE = [[0, 'PREPARANDO…'], [1, 'VERIFICANDO BUILD…'], [3, 'IGNICIÓN'], [4.5, 'DESPEGUE'], [8, 'DEPLOY OK · EN PRODUCCIÓN']];
const COUNT = [[0, 'T-3'], [1, 'T-2'], [2, 'T-1'], [3, 'T-0'], [4.5, '▲']];
let launchRaf = 0, shownPhase = -1, shownCount = -1;
$('#ship').onclick = () => {
  $('#launch').hidden = false; shownPhase = shownCount = -1; screen?.pulse(300); launchScene.start();
  beep([220, 330, 440, 660, 880], 0.14); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
};
function closeLaunch() { $('#launch').hidden = true; launchScene.stop(); cancelAnimationFrame(launchRaf); }
$('#launch-x').onclick = closeLaunch;
function launchHud() {
  const t = launchScene.time();
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  if (pi !== shownPhase) { shownPhase = pi; scramble($('#launch-t'), PHASE[pi][1], 500); if (pi === PHASE.length - 1) beep([660, 880, 1320, 1760], 0.12); }
  if (!$('#launch').hidden) launchRaf = requestAnimationFrame(launchHud);
}

/* ── reloj, latencia y contadores ── */
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); }, 1000);
let sec = 192; setInterval(() => { if (app.dataset.st === 'trabajando') { sec++; $('#elapsed').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; } }, 1000);

/* ── arranque BIOS ── */
const BOOT = ['DESKPILOT BIOS v2.6  (C) 2026', '', 'MEMORIA .......... 640K OK', 'AGENTES ......... claude  codex  cursor', 'SESIONES ........ 7 cargadas', 'FOSFORO ......... P3 ÁMBAR · CALENTANDO', '', 'Cargando shell...'];
function bootSeq() {
  const el = $('#boot'), pre = $('#boot-text'); el.classList.add('on'); pre.textContent = '';
  let i = 0, done = false;
  const end = () => { if (done) return; done = true; clearInterval(iv); el.classList.remove('on'); removeEventListener('keydown', end); powerOn(app, screen); beep([330, 440, 660]); };
  const iv = setInterval(() => { pre.textContent += (i ? '\n' : '') + (BOOT[i] ?? ''); if (++i > BOOT.length) setTimeout(end, 500); }, 260);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').onclick = bootSeq;
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) bootSeq();
