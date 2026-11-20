/* Capa de la piel Unix (SGI IRIX · Indigo Magic) sobre el contrato funcional. La lógica, el enrutado, la paleta y los atajos son de ../revamp-ui/contrato.js; aquí solo hay lo propio de la piel: mascotas SGI, navegador fsn (Modo Mundo y diagnóstico), core dumped, Ship it con vuelo fsn y cubo, arranque de consola, reloj y animación con anime.js (solo transform/opacity; tiempos en motion.config.js). Se engancha con Contrato.on(...); no toca el estado. */
import { applyCssTokens, calm, motion as M, k } from './motion.config.js';
import { drawMascot, drawFixed, setMood, KINDS } from './mascots.js';
import { loadIn, openWins, rubber, slideSel, pop, permitIn, coreDump, restartPulse, say as bubbleSay, slam, createLaunch, bootIn } from './fx.js';
import { createFsn } from './fsn.js';
import { createShip } from './ship.js';
import { animate, stagger } from 'anime';

const C = window.Contrato;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), desk = $('#win');
const opts = { sound: false };
const BUBBLE = { running: 'compilando…', waiting: '¿puedo seguir?', idle: 'sin procesos', error: 'core dumped' };
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const FSN_ST = { busy: 'trabajando', wait: 'permiso', idle: 'vacio', err: 'error' };
const VIEW_TITLE = { chat: 'Chat', conv: 'Historial', mis: 'Misiones', uso: 'Uso · gr_osview', bib: 'Biblioteca', ajustes: 'Ajustes', apariencia: 'Apariencia', permisos: 'Permisos', instalacion: 'Instalación', firstrun: 'Primer arranque', mundo: 'Modo Mundo · fsn' };
const ERR_LOG = 'migrate[4121]: señal 11 (SIGSEGV)\n  en Result::unwrap() src/migrate.rs:88\n  Exit { code: 1, segment: 0x7F }\n\ncore dumped → /var/adm/crash/core.4121\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: reiniciar el daemon reanuda el último paso.';
let mascotKind = 'cubo';
let curSt = app.dataset.st;
applyCssTokens();

/** Crea una escena three.js sin romper la página si WebGL no está disponible. */
function sceneOk(make) { try { return make(); } catch (err) { console.info('three.js no disponible:', err.message); return null; } }

/** Refleja el nivel de movimiento de la apariencia del contrato en <body>, donde lo leen calm() y k(). */
function mirrorMotion() { document.body.dataset.motion = app.dataset.motion || 'full'; }
new MutationObserver(mirrorMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
mirrorMotion();

/* ── sonido: bip corto de consola ── */
function bell(n = 1) {
  if (!opts.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.09;
    o.type = 'square'; o.frequency.value = 440 + i * 90; v.gain.setValueAtTime(0.03, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.07);
  }
}

/* ── mascotas ── */
const mascotHosts = () => [$('#mascot-cv'), $('#big-mascot'), $('#err-mascot')];
const mood = () => MOOD[app.dataset.st] ?? 'idle';
function paintMascots(enter = false) { for (const h of mascotHosts()) if (h) drawMascot(h, mascotKind, { mood: mood(), enter }); }
function setKind(kind) {
  if (!KINDS.includes(kind)) return;
  mascotKind = kind; paintMascots(true);
  for (const b of $$('.look [data-k]')) b.setAttribute('aria-pressed', String(b.dataset.k === kind));
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = kind;
  bell(1); pop($('#mascot'));
}
$('#mascot').addEventListener('click', () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]));
for (const b of $$('.look [data-k]')) b.addEventListener('click', () => setKind(b.dataset.k));
$('#snd').addEventListener('change', (e) => { opts.sound = e.target.checked; bell(2); });
const drawFixedMascot = (host) => drawFixed(host, mascotKind, 'running');

/** La vista Apariencia del contrato lista mascotas del wireframe: aquí son las figuras SGI. */
function skinMascotSelect() {
  const sel = $('select[data-onchange="ap.mascot"]'); if (!sel || sel.dataset.skinned) return;
  sel.dataset.skinned = '1';
  sel.replaceChildren(...KINDS.map((x) => Object.assign(document.createElement('option'), { value: x, textContent: x })));
  sel.value = mascotKind;
}

/* ── Toolchest y panel de mascota: elementos propios de la piel (data-skin) ── */
function toggleLook(open = $('#look-menu').hidden) {
  const m = $('#look-menu'); m.hidden = !open;
  if (open) openWins(m, { each: 0 });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-skin]'); if (!b) return;
  const what = b.dataset.skin;
  if (what === 'look') toggleLook();
  else if (what === 'retry') { restartPulse($('.panic')); bubbleSay($('#bubble'), 'init: reiniciando daemon'); bell(1); mini?.setState('m0', 'trabajando'); }
  else if (what === 'core') $('[data-region="side"] [data-tab="registro"]')?.click();
});

/* ── escenas fsn: pedestal de diagnóstico (error) y Modo Mundo ── */
let mini = null;
const ensureMini = () => (mini ??= sceneOk(() => createFsn($('#err-cv'), { mini: true })));
function typeErr() {
  const log = $('#err-log'); let i = 0; log.textContent = '';
  clearInterval(typeErr.t);
  if (calm()) { log.textContent = ERR_LOG; return; }
  typeErr.t = setInterval(() => { log.textContent = ERR_LOG.slice(0, (i += 6)); if (i >= ERR_LOG.length) clearInterval(typeErr.t); }, 22);
}
/** Enciende la escena del diagnóstico y deja caer el pedestal de la sesión. */
function showCore() {
  if (!ensureMini()) return;
  mini.reset(); mini.setActive(true);
  setTimeout(() => { if (curSt === 'error') mini.setState('m0', 'error'); }, calm() ? 0 : 420);
}

let fsn = null, fsnCanvas = null;
/** Árbol del navegador fsn a partir de las torres que genera el contrato (id = data-arg, proyecto = small). */
function towerTree(world) {
  const groups = new Map();
  for (const t of $$('[data-role="tower"]', world)) {
    const proj = $('small', t)?.textContent ?? 'sin proyecto';
    const st = FSN_ST[t.dataset.status] ?? 'vacio';
    if (!groups.has(proj)) groups.set(proj, []);
    groups.get(proj).push({ id: t.dataset.arg, title: $('b', t)?.textContent ?? t.dataset.arg, st, load: st === 'trabajando' ? 0.85 : st === 'permiso' ? 0.55 : 0.3 });
  }
  return [...groups].map(([name, sessions]) => ({ name, sessions }));
}
/** Monta (una vez por vista Mundo) el canvas fsn dentro de la ventana del mundo. */
function ensureWorld() {
  const world = $('[data-role="world"]'); if (!world) return null;
  if (fsnCanvas?.isConnected) return fsn;
  fsn?.dispose(); fsn = null;
  fsnCanvas = Object.assign(document.createElement('canvas'), { className: 'fsn', ariaLabel: 'Navegador fsn de sesiones' });
  fsnCanvas.setAttribute('role', 'img');
  $('[data-role="stage"]', world).before(fsnCanvas);
  fsn = sceneOk(() => createFsn(fsnCanvas, { tree: towerTree(world), onSelect: (id) => C.acts['world.tower'](id), onOpen: (id) => { C.acts['world.tower'](id); C.acts['world.openchat'](); } }));
  if (!fsn) fsnCanvas.classList.add('fsn-off');
  return fsn;
}
function syncWorld() {
  if (!fsn) return;
  for (const t of $$('[data-role="tower"]')) fsn.setState(t.dataset.arg, FSN_ST[t.dataset.status] ?? 'vacio');
  fsn.setState(C.S.sel, FSN_ST[{ trabajando: 'busy', permiso: 'wait', plan: 'wait', pregunta: 'wait', vacio: 'idle', terminada: 'idle', error: 'err', desconectado: 'err' }[curSt]] ?? 'vacio');
}

/* ── vistas ── */
function onView({ view }) {
  const title = $('[data-skin-title]'); if (title) title.textContent = view === 'chat' ? 'Chat' : VIEW_TITLE[view] ?? view;
  skinMascotSelect();
  fsn?.setActive(view === 'mundo');
  if (view === 'mundo') { rubber($('#rubber'), () => { if (ensureWorld()) { fsn.setActive(true); fsn.setSelected(C.S.wsel ?? C.S.sel, { fly: false }); syncWorld(); fsn.flyHome(); } }); }
  else if (view !== 'chat') loadIn($$(`[data-view="${view}"] [data-role="card"], [data-view="${view}"] [data-role="setting"]`), { each: 24, ms: 220 });
  bell(1);
}

/* ── estado global ── */
function onState({ st }) {
  const prev = curSt; curSt = st;
  setMood(mood());
  $('#chest-led').style.background = { trabajando: '#7be89a', permiso: '#ffc65c', plan: '#ffc65c', pregunta: '#ffc65c', vacio: '#7be89a', terminada: '#7be89a', error: '#ff5a6b', desconectado: '#ff5a6b' }[st];
  syncWorld();
  if (prev === st) return;
  paintMascots(); pop($('#mascot')); bubbleSay($('#bubble'), BUBBLE[mood()]);
  loadIn('[data-role="col"] > *, [data-role="empty"] > *', { each: 40, ms: 260 });
  if (st === 'permiso') permitIn($('[data-role="perm"]:not([hidden])'));
  if (st === 'error') {
    coreDump(desk, $('.panic')); typeErr(); bell(3); requestAnimationFrame(showCore);
    setTimeout(() => $('.panic')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }), 480);
  }
  else { clearInterval(typeErr.t); setTimeout(() => { if (curSt !== 'error') mini?.setActive(false); }, 400); }
}

/* ── árbol (File Manager): la fila activa se desliza hasta su sitio (FLIP, solo transform) ── */
let lastTop = null;
function onTree() {
  const row = $('[data-slot="tree-body"] [data-role="row"][data-active="true"]');
  const top = row?.offsetTop ?? null;
  if (row && lastTop !== null && top !== lastTop && !calm()) animate(row, { translateY: [lastTop - top, 0], duration: M.slide.ms * k(), ease: 'outCubic' });
  lastTop = top;
}

/* ── diálogos y menús: abrirse como una ventana 4Dwm ── */
function onDialog({ open, dlg }) { if (open) { openWins(dlg, { each: 0 }); bell(1); } }
function onMenu({ open, el }) {
  if (!open || !el || calm()) return;
  animate($$('[role^="menuitem"]', el), { opacity: [0, 1], translateY: [M.toolchest.y, 0], duration: M.toolchest.ms * k(), delay: stagger(M.toolchest.each * k()), ease: 'outCubic' });
}

/* ── Ship it: vuelo fsn sobre el repositorio y despegue del cubo SGI ── */
let ship = null;
const lazyShip = { start: () => (ship ??= sceneOk(() => createShip($('#ship-cv'))))?.start(), go: () => ship?.go(), stop: () => ship?.stop() };
const launch = createLaunch($('#launch'), lazyShip);
const PHASE = [[0, 'sobrevolando el repositorio…'], [1.4, 'compilando build…'], [2.8, 'verificando artefactos…'], [4.2, 'despegue · merge master → main'], [6.2, 'esperando resultado…']];
const COUNT = [[0, '3'], [1.4, '2'], [2.8, '1'], [4.2, '▲']];
const END_TEXT = { done: ['deploy ok · en producción', 'EN PRODUCCIÓN'], failed: ['falló el push · revisa Ship it en el chat', 'FALLÓ · PUSH'] };
let launchRaf = 0, shownPhase = -1, shownCount = -1, shownEnd = '';
function openLaunch() {
  $('#launch').hidden = false; shownPhase = shownCount = -1; shownEnd = ''; drawFixedMascot($('#launch-mascot')); launch.start();
  bell(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
}
function closeLaunch() { $('#launch').hidden = true; launch.stop(); cancelAnimationFrame(launchRaf); }
function launchHud() {
  if ($('#launch').hidden) return;
  const t = launch.time(), status = C.S.ship?.status;
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  const end = pi === PHASE.length - 1 ? END_TEXT[status] : null;
  const key = `${pi}${end ? status : ''}`;
  if (key !== shownEnd) {
    shownEnd = key; shownPhase = pi;
    $('#launch-t').textContent = end ? end[0] : PHASE[pi][1];
    if (end) { $('.l-stamp').textContent = `${end[1]} · uptime 0:00`; bell(status === 'done' ? 4 : 2); }
  }
  launchRaf = requestAnimationFrame(launchHud);
}
$('#launch-x').addEventListener('click', closeLaunch);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#launch').hidden) { e.preventDefault(); closeLaunch(); } });

/* ── acciones del contrato que la piel acompaña ── */
const ACT = {
  'ship.go': () => openLaunch(),
  'ap.mascot': (arg) => setKind(arg),
  'world.tower': (arg) => { fsn?.setSelected(arg); },
  'world.unfocus': () => fsn?.flyHome(),
  'world.reset': () => fsn?.flyHome(),
  'world.off': () => fsn?.setActive(false),
  'session.select': () => bell(1),
  'permiso.allow': () => bell(1),
};
C.on('act', ({ act, arg }) => ACT[act]?.(arg));
C.on('view', onView);
C.on('state', onState);
C.on('render', ({ part }) => { if (part === 'tree') onTree(); if (part === 'side') loadIn($$('[data-role="side-body"] [data-role="card"]'), { each: 18, ms: 220 }); });
C.on('dialog', onDialog);
C.on('menu', onMenu);
C.on('conn', ({ conn }) => { if (conn !== 'ok') bubbleSay($('#bubble'), conn === 'down' ? 'link down' : 'servicio antiguo'); });
document.addEventListener('pointerdown', (e) => { const r = e.target.closest('[data-region]'); if (r && ['tree', 'center', 'side', 'rail'].includes(r.dataset.region)) app.dataset.focus = r.dataset.region; });
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.look, [data-skin="look"]')) $('#look-menu').hidden = true; });

/* ── sparklines, reloj y latencia ── */
const sparkData = Array.from({ length: 12 }, () => Math.random());
const sparkEl = $('#spark-s');
sparkEl.replaceChildren(...sparkData.map(() => document.createElement('i')));
function paintSpark() { $$('i', sparkEl).forEach((el, i) => { el.style.transform = `scaleY(${Math.max(0.08, sparkData[i])})`; }); }
paintSpark();
setInterval(() => {
  const run = app.dataset.st === 'trabajando';
  sparkData.shift(); sparkData.push(run ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); paintSpark();
}, 520);
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); }, 1000);
$('#clock').textContent = new Date().toLocaleTimeString('es-CL');

/* ── arranque: consola IRIX, barra de carga y ventanas que se abren ── */
const BOOT = ['IRIX Release 6.5 IP27 indigo2', 'Copyright 1987-2003 Silicon Graphics, Inc.', 'Mounting /usr/people/sesiones … ok', 'Starting 4Dwm window manager … ok', 'Starting fsn (File System Navigator) … ok', 'Loading Toolchest … ok', 'Indigo Magic Desktop ready.'];
let bootTimer = 0;
function bootSeq() {
  const el = $('#boot'), card = $('.boot-card', el), blog = $('#boot-log'); el.classList.add('on'); el.style.opacity = 1;
  drawFixedMascot($('#boot-mascot')); blog.textContent = '';
  let done = false, n = 0;
  clearInterval(bootTimer);
  bootTimer = setInterval(() => { blog.textContent = BOOT.slice(0, calm() ? BOOT.length : ++n).join('\n'); if (calm() || n >= BOOT.length) clearInterval(bootTimer); }, M.boot.lines * 3);
  const end = () => {
    if (done) return; done = true; removeEventListener('keydown', end); clearInterval(bootTimer);
    const off = () => { el.classList.remove('on'); openWins('[data-region="rail"], [data-region="tree"], [data-region="center"], [data-region="side"]', { each: M.open.each }); bell(1); };
    if (calm()) { off(); return; }
    animate(el, { opacity: [1, 0], duration: 300, ease: 'outQuad', onComplete: () => { off(); el.style.opacity = ''; } });
  };
  bootIn(card, $('#boot-bar'), { onDone: () => setTimeout(end, calm() ? 0 : M.boot.hold) });
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── inicio ── */
paintMascots();
onState({ st: curSt });
onTree();
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !new URLSearchParams(location.search).has('noboot')) bootSeq();
