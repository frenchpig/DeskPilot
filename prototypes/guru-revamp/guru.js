/* Capa de la piel Gurú (Amiga Workbench 1.3) sobre el contrato funcional. La lógica, el enrutado, la paleta y los atajos son de ../revamp-ui/contrato.js; aquí solo vive lo propio de la piel: mascotas (Boing, disquete, puntero), barras copper entre vistas, el bloque de selección del árbol, el Guru Meditation del error, el reinicio Kickstart, Ship it con la Boing Ball, pitido de onda cuadrada y arranque. Se engancha con Contrato.on(...); no toca el estado. Teclas propias: R/L/A en el estado error y Esc para cerrar Ship it. Animación con anime.js vía fx.js (solo transform/opacity; tiempos en motion.config.js). */
import { animate } from 'anime';
import { applyCssTokens, calm, motion as M } from './motion.config.js';
import { drawMascot, setMood, KINDS } from './mascots.js';
import { cutIn, slideSel, pop, copper, permitIn, dropIn, guruBlink, kickstart, say as bubbleSay, slam, createLaunch } from './fx.js';

const C = window.Contrato;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win'), center = $('[data-region="center"]');
const opts = { sound: false };

const BUBBLE = { running: 'cargando…', waiting: '¿permiso?', idle: 'zzz…', error: 'Guru Meditation' };
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const KIND_LABEL = { boing: 'Boing', disquete: 'Disquete', puntero: 'Puntero' };
const VIEW_TITLE = { chat: 'Chat', conv: 'Historial', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca', ajustes: 'Ajustes', apariencia: 'Apariencia', permisos: 'Permisos', instalacion: 'Instalación', firstrun: 'Primer arranque', mundo: 'Modo Mundo' };
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: reintentar reanuda desde el último paso.";
let mascotKind = 'boing';
let curSt = app.dataset.st;
applyCssTokens();
if (navigator.webdriver) document.documentElement.dataset.wd = '1';

/** Refleja el nivel de movimiento de la apariencia del contrato en <body>, donde lo leen calm() y k(). */
function mirrorMotion() { document.body.dataset.motion = app.dataset.motion || 'full'; }
new MutationObserver(mirrorMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
mirrorMotion();

/* ── sonido: pitido corto de onda cuadrada (interruptor «Sonido» de Apariencia) ── */
function bell(n = 1) {
  if (!opts.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.11;
    o.type = 'square'; o.frequency.value = 440; v.gain.setValueAtTime(0.03, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.1);
  }
}

/* ── mascotas: rail, estado vacío, error y los discos de Kickstart y arranque ── */
const hosts = () => ['#mascot-cv', '#big-mascot', '#err-mascot', '#kick-disk', '#boot-disk'].map((s) => $(s));
const mood = () => MOOD[app.dataset.st] ?? 'idle';
function paintMascots() {
  for (const h of hosts()) {
    const disk = h.id === 'kick-disk' || h.id === 'boot-disk';
    drawMascot(h, disk ? 'disquete' : mascotKind, { size: h.id === 'big-mascot' || h.id === 'err-mascot' ? 'big' : 'small', fixed: disk ? 'running' : null });
  }
  setMood(mood());
}

/** Cambia la figura de la mascota (Boing, disquete, puntero) y la refleja en la vista Apariencia. */
function setKind(kind) {
  if (!KINDS.includes(kind)) return;
  mascotKind = kind; paintMascots(); pop($('#mascot'));
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = kind;
  bell(1);
}
$('#mascot').addEventListener('click', () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]));

/** La vista Apariencia del contrato lista mascotas del wireframe: aquí son las tres figuras del Amiga. */
function skinMascotSelect() {
  const sel = $('select[data-onchange="ap.mascot"]'); if (!sel || sel.dataset.skinned) return;
  sel.dataset.skinned = '1';
  sel.replaceChildren(...KINDS.map((x) => Object.assign(document.createElement('option'), { value: x, textContent: KIND_LABEL[x] })));
  sel.value = mascotKind;
}

/* ── árbol: bloque de selección que se desliza bajo la fila activa ── */
const treeBody = $('[data-slot="tree-body"]');
const sel = Object.assign(document.createElement('div'), { className: 'sel' });
let selPlaced = false;

/** Coloca el bloque bajo la fila activa; con `animated` se desliza con el muelle de la piel. */
function placeSel(animated = true) {
  if (sel.parentElement !== treeBody) treeBody.prepend(sel);
  const r = $('[data-role="row"][data-active="true"]', treeBody);
  if (!r || r.offsetParent === null) { sel.style.opacity = 0; selPlaced = false; return; }
  sel.style.opacity = 1;
  const y = r.getBoundingClientRect().top - treeBody.getBoundingClientRect().top + treeBody.scrollTop, h = r.offsetHeight;
  if (animated && selPlaced) slideSel(sel, y, h); else { sel.style.height = `${h}px`; sel.style.transform = `translateY(${y}px)`; }
  selPlaced = true;
}

/* ── error: Guru Meditation con el registro real ── */
let errTimer = 0;
function typeErr() {
  clearInterval(errTimer);
  const log = $('#err-log'); let i = 0;
  log.textContent = '';
  errTimer = setInterval(() => { log.textContent = ERR_LOG.slice(0, calm() ? ERR_LOG.length : (i += 6)); if (calm() || i >= ERR_LOG.length) clearInterval(errTimer); }, 22);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-skin="log"]');
  if (b) $('[data-region="side"] [data-tab="registro"]')?.click();
});

/* ── estado global: mascota, globo y entrada de las piezas ── */
function onState({ st }) {
  const prev = curSt; curSt = st;
  setMood(mood());
  if (prev === st) return;
  pop($('#mascot')); bubbleSay($('#bubble'), BUBBLE[mood()]);
  cutIn('[data-role="col"] > *, [data-role="empty"] > *', { each: 46, ms: 300 });
  if (st === 'permiso') permitIn($('[data-role="perm"]:not([hidden])'));
  if (st === 'error') {
    guruBlink(win, win); typeErr(); bell(3);
    setTimeout(() => $('.panic')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }), 480);
  }
}

/* ── vistas: barras copper. El centro se oculta antes del primer pintado y reaparece con la pantalla tapada ── */
let curView = app.dataset.view;
function onView({ view }) {
  skinMascotSelect();
  const t = $('#center-title'); if (t) t.textContent = VIEW_TITLE[view] ?? view;
  if (view === curView) return;
  curView = view;
  bell(1);
  if (calm()) return;
  center.style.opacity = 0;
  const reveal = () => { center.style.opacity = ''; };
  copper(win, reveal);
  setTimeout(reveal, 900);
}

function onMenu({ open, el }) { if (open && el) dropIn(el, -10); }
function onDialog({ open, dlg }) { if (open) { dropIn(dlg); bell(1); } }

/* ── Ship it: System Request, Boing Ball y disco insertado ── */
const launch = createLaunch($('#launch'));
const PHASE = [[0, 'insertando el disco…'], [1, 'montando el volumen…'], [2, 'verificando build…'], [3.2, 'disco insertado'], [5, 'deploy ok · en producción']];
const COUNT = [[0, '3'], [1, '2'], [2, '1'], [3.2, 'OK']];
const END_TEXT = { failed: 'falló el push · revisa Ship it en el chat' };
let launchRaf = 0, shownPhase = -1, shownCount = -1, launchOpener = null;
function openLaunch() {
  launchOpener = document.activeElement;
  $('#launch').hidden = false; shownPhase = shownCount = -1; launch.start();
  bell(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
  $('#launch-x').focus({ preventScroll: true });
}
function closeLaunch() {
  $('#launch').hidden = true; launch.stop(); cancelAnimationFrame(launchRaf);
  launchOpener?.focus?.({ preventScroll: true });
}
function launchHud() {
  if ($('#launch').hidden) return;
  const t = launch.time(), status = C.S.ship?.status;
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  const key = pi === PHASE.length - 1 ? `${pi}${status}` : pi;
  if (key !== shownPhase) {
    shownPhase = key;
    $('#launch-t').textContent = pi === PHASE.length - 1 && END_TEXT[status] ? END_TEXT[status] : PHASE[pi][1];
    if (pi === PHASE.length - 1) bell(4);
  }
  launchRaf = requestAnimationFrame(launchHud);
}
$('#launch-x').addEventListener('click', closeLaunch);

/* ── acciones del contrato que la piel acompaña ── */
const ACT = {
  'ship.go': () => openLaunch(),
  'ap.mascot': (arg) => setKind(arg),
  'ap.sound': (arg) => { opts.sound = !!arg; bell(2); },
  'chat.restart': () => { bubbleSay($('#bubble'), 'reintento: reanudando migrate.rs'); bell(1); kickstart(win); },
  'session.select': () => { bell(1); requestAnimationFrame(() => placeSel(true)); },
  'perm.allow': () => bell(1),
};
C.on('act', ({ act, arg }) => ACT[act]?.(arg));
C.on('view', onView);
C.on('state', onState);
C.on('dialog', onDialog);
C.on('menu', onMenu);
C.on('render', ({ part }) => {
  skinMascotSelect();
  if (part === 'tree') placeSel(true);
});
C.on('conn', ({ conn }) => { if (conn !== 'ok') bubbleSay($('#bubble'), conn === 'down' ? 'sin conexión' : 'servicio antiguo'); });

/* ── teclas propias: R/L/A en el estado error (reintentar, registro, pedir ayuda) y Esc para Ship it ── */
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#launch').hidden) { e.preventDefault(); closeLaunch(); return; }
  if (app.dataset.st !== 'error' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
  const key = e.key.toLowerCase(), target = { r: '.panic [data-skin="retry"]', l: '.panic [data-skin="log"]', a: '.panic [data-act="composer.fill"]' }[key];
  if (target) { e.preventDefault(); $(target)?.click(); }
});

/* ── ventana activa, cajones y viewport angosto ── */
document.addEventListener('pointerdown', (e) => { const r = e.target.closest('[data-region]'); if (r && ['tree', 'center', 'side'].includes(r.dataset.region)) app.dataset.focus = r.dataset.region; });
$('#drawer-bg').addEventListener('click', () => C.acts[app.dataset.drawer === 'side' ? 'panel.toggle' : 'tree.toggle']?.());
new MutationObserver(() => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && app.dataset.drawer); requestAnimationFrame(() => placeSel(false)); }).observe(app, { attributes: true, attributeFilter: ['data-drawer', 'data-narrow', 'data-tree'] });
const narrowMq = matchMedia('(max-width: 1100px)');
const syncNarrow = () => {
  const v = narrowMq.matches ? 'on' : 'off';
  if (app.dataset.narrow === v) return;
  app.dataset.narrow = v; app.dataset.drawer = '';
  $$('[data-ctl="narrow"] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
};
C.acts['ap.skin']?.('guru');
narrowMq.addEventListener('change', syncNarrow);
if (narrowMq.matches) syncNarrow();

/* ── sparkline, reloj y latencia ── */
const sparkData = Array.from({ length: 12 }, () => Math.random());
const sparkEl = $('#spark-s');
sparkEl.replaceChildren(...sparkData.map(() => document.createElement('i')));
const paintSpark = () => $$('i', sparkEl).forEach((el, i) => { el.style.transform = `scaleY(${Math.max(0.08, sparkData[i]).toFixed(2)})`; });
paintSpark();
setInterval(() => {
  const busy = app.dataset.st === 'trabajando';
  sparkData.shift(); sparkData.push(busy ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); paintSpark();
}, 520);
const tick = () => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); };
setInterval(tick, 1000); tick();

/* ── arranque: pantalla blanca de Kickstart, el disquete baja y se abre el Workbench ── */
function bootSeq() {
  const el = $('#boot'), disk = $('#boot-disk'); el.classList.add('on'); el.style.opacity = 1;
  let done = false;
  const end = () => {
    if (done) return; done = true; removeEventListener('keydown', end);
    const off = () => { el.classList.remove('on'); cutIn('[data-region="tree"], [data-region="center"], [data-region="side"]', { each: 90, ms: 380 }); bell(1); placeSel(false); };
    if (calm()) { off(); return; }
    animate(el, { opacity: [1, 0], duration: M.boot.out, ease: 'linear', onComplete: () => { off(); el.style.opacity = 1; } });
  };
  if (!calm()) animate(disk, { translateY: [-260, 0], opacity: [0, 1], duration: M.boot.disk, ease: M.boot.ease });
  setTimeout(end, calm() ? 0 : M.boot.hold);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── inicio ── */
paintMascots();
onState({ st: curSt });
$('#center-title').textContent = VIEW_TITLE[curView] ?? curView;
requestAnimationFrame(() => placeSel(false));
document.fonts?.ready.then(() => placeSel(false));
new ResizeObserver(() => placeSel(false)).observe(treeBody);
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.webdriver && !new URLSearchParams(location.search).has('noboot')) bootSeq();
