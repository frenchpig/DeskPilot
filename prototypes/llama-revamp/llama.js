/* Capa de la piel Llama (reproductor de 1999) sobre el contrato funcional. La lógica, el enrutado, la paleta y los atajos son de ../revamp-ui/contrato.js; aquí solo vive lo propio de la piel: mascotas (Llama, Disco, Auriculares), pantalla LCD con espectro, tiempo y marquesina, barra de selección de la playlist, osciloscopio y ecualizador del inspector, disco rayado y rebobinado (error y reintento), cambio de pista entre vistas, Ship it con ENQUEUE → PLAY, bip de reproductor y arranque. Se engancha con Contrato.on(...); no toca el estado. Teclas propias: R/L/A en el estado error y Esc para cerrar Ship it. Animación con anime.js vía fx.js (solo transform/opacity; tiempos en motion.config.js). */
import { animate } from 'anime';
import { applyCssTokens, calm, motion as M } from './motion.config.js';
import { drawMascot, drawFixed, setMood, KINDS } from './mascots.js';
import { loadIn, slideSel, pop, countUp, fillBar, marquee, trackChange, permitIn, skip, rewind, say as bubbleSay, slam, createLaunch, bootIn, dropIn, eqIn } from './fx.js';
import { createViz } from './viz.js';

const C = window.Contrato;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win'), center = $('[data-region="center"]');
const opts = { sound: false };

const BUBBLE = { running: '♪ ¡a todo volumen!', waiting: '¿puedo seguir?', idle: 'zzz…', error: '¡disco rayado!' };
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const STATE_LABEL = { trabajando: '▶ REPRODUCIENDO', permiso: '❚❚ PERMISO', plan: '❚❚ PLAN', pregunta: '❚❚ PREGUNTA', vacio: '■ LISTA', terminada: '■ TERMINADA', error: '✕ PISTA SALTADA', desconectado: '✕ SIN SEÑAL' };
const STATE_ICON = { trabajando: '▶', permiso: '❚❚', plan: '❚❚', pregunta: '❚❚', vacio: '■', terminada: '■', error: '✕', desconectado: '✕' };
const KIND_LABEL = { llama: 'Llama', disco: 'Disco', auriculares: 'Auriculares' };
const VIEW_TITLE = { chat: 'Llama · reproductor', conv: 'Historial', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca', ajustes: 'Ajustes', apariencia: 'Apariencia', permisos: 'Permisos', instalacion: 'Instalación', firstrun: 'Primer arranque', mundo: 'Modo Mundo' };
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: rebobinar reanuda desde el último paso.";
const EQ_BANDS = [['CTX', 0.42], ['SEM', 0.42], ['IN', 0.64], ['OUT', 0.31], ['CCH', 0.78], ['TOOL', 0.55], ['SUB', 0.48], ['RED', 0.22]];
let mascotKind = 'llama';
let curSt = app.dataset.st;
const scopes = [];
const viz = createViz([$('#spec')], scopes);
applyCssTokens();
if (navigator.webdriver) document.documentElement.dataset.wd = '1';

/** Refleja el nivel de movimiento de la apariencia del contrato en <body>, donde lo leen calm() y k(). */
function mirrorMotion() { document.body.dataset.motion = app.dataset.motion || 'full'; viz.start(); marquee($('#mq')); }
new MutationObserver(mirrorMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
document.body.dataset.motion = app.dataset.motion || 'full';

/* ── sonido: bip corto de reproductor (interruptor «Sonido» de Apariencia) ── */
function bell(n = 1) {
  if (!opts.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.09;
    o.type = 'square'; o.frequency.value = 520 + i * 110; v.gain.setValueAtTime(0.03, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.07);
  }
}

/* ── mascotas: rail, estado vacío, error y los discos de arranque y Ship it ── */
const hosts = () => ['#mascot-cv', '#big-mascot', '#err-mascot'].map((s) => $(s));
const mood = () => MOOD[app.dataset.st] ?? 'idle';
function paintMascots() { for (const h of hosts()) drawMascot(h, mascotKind); setMood(mood()); }

/** Cambia la figura de la mascota (Llama, Disco, Auriculares) y la refleja en la vista Apariencia. */
function setKind(kind) {
  if (!KINDS.includes(kind)) return;
  mascotKind = kind; paintMascots(); pop($('#mascot'));
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = kind;
  bell(1);
}
$('#mascot').addEventListener('click', () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]));

/** La vista Apariencia lista las mascotas del wireframe: aquí son las tres figuras de la piel. */
function skinMascotSelect() {
  const sel = $('select[data-onchange="ap.mascot"]'); if (!sel || sel.dataset.skinned) return;
  sel.dataset.skinned = '1';
  sel.replaceChildren(...KINDS.map((x) => Object.assign(document.createElement('option'), { value: x, textContent: KIND_LABEL[x] })));
  sel.value = mascotKind;
}

/* ── tiempo de la pista (pantalla LCD) ── */
let sec = 192;
const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
function showTime() { $('#elapsed').textContent = app.dataset.st === 'error' ? '--:--' : clock(sec); }
function rewindTime() {
  if (calm()) { showTime(); return; }
  const o = { v: sec };
  animate(o, { v: 0, duration: M.rewind.time, ease: 'inQuad', onUpdate: () => { $('#elapsed').textContent = clock(Math.round(o.v)); }, onComplete: showTime });
}
setInterval(() => { if (app.dataset.st === 'trabajando') { sec++; showTime(); } }, 1000);

/* ── lista de reproducción: barra de selección azul que se desliza bajo la fila activa ── */
const treeBody = $('[data-slot="tree-body"]');
const sel = Object.assign(document.createElement('i'), { className: 'sel', ariaHidden: 'true' });
let selPlaced = false;

/** Coloca la barra bajo la fila activa; con `animated` se desliza con el muelle de la piel. */
function placeSel(animated = true) {
  if (sel.parentElement !== treeBody) treeBody.prepend(sel);
  const r = $('[data-role="row"][data-active="true"]', treeBody);
  if (!r || r.offsetParent === null) { sel.style.opacity = 0; selPlaced = false; return; }
  sel.style.opacity = 1;
  const y = r.getBoundingClientRect().top - treeBody.getBoundingClientRect().top + treeBody.scrollTop, h = r.offsetHeight;
  if (animated && selPlaced) slideSel(sel, y, h); else { sel.style.height = `${h}px`; sel.style.transform = `translateY(${y}px)`; }
  selPlaced = true;
}

/* ── inspector: osciloscopio y ecualizador de consumo sobre el panel «Ahora» ── */
let eqTimer = 0;

/** Añade al panel «Ahora» el osciloscopio y el ecualizador de consumo (decoración propia, idempotente). */
function decorateSide() {
  const panel = $('[data-panel="ahora"]'); if (!panel || $('.llama-scope', panel)) return;
  const scope = document.createElement('div');
  scope.className = 'llama-scope'; scope.dataset.role = 'card';
  scope.innerHTML = '<h5>Osciloscopio</h5><div class="lcd scope"><canvas width="260" height="56" role="img" aria-label="Osciloscopio de actividad"></canvas></div>';
  const eq = document.createElement('div');
  eq.className = 'llama-eq'; eq.dataset.role = 'card';
  eq.innerHTML = `<h5>Ecualizador de consumo</h5><div class="eq" role="img" aria-label="Consumo por canal: ${EQ_BANDS.map(([n, v]) => `${n} ${Math.round(v * 100)}`).join(', ')}">${EQ_BANDS.map(([n, v]) => `<div class="eqb" data-v="${v}"><span><i></i></span><small>${n}</small></div>`).join('')}</div>`;
  panel.prepend(scope); panel.append(eq);
  const cv = $('canvas', scope); scopes.length = 0; scopes.push(cv); viz.start();
  eqIn($$('.eqb > span > i', eq));
}

/** Los canales de red y herramientas oscilan despacio mientras la sesión trabaja. */
function jitterEq() {
  clearInterval(eqTimer);
  eqTimer = setInterval(() => {
    if (app.dataset.st !== 'trabajando' || calm()) return;
    for (const b of $$('.llama-eq .eqb')) { const v = Math.min(1, Math.max(0.08, +b.dataset.v + (Math.random() - 0.5) * 0.28)); $('i', b).style.transform = `scaleY(${v.toFixed(2)})`; }
  }, M.eq.jitter);
}

/* ── error: disco rayado con el registro real ── */
let errTimer = 0;
function typeErr() {
  clearInterval(errTimer);
  const log = $('#err-log'); let i = 0; log.textContent = '';
  errTimer = setInterval(() => { log.textContent = ERR_LOG.slice(0, calm() ? ERR_LOG.length : (i += 6)); if (calm() || i >= ERR_LOG.length) clearInterval(errTimer); }, 22);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-skin="log"]');
  if (b) $('[data-region="side"] [data-tab="registro"]')?.click();
});

/* ── estado global: pantalla LCD, mascota, globo y entrada de las piezas ── */
function onState({ st }) {
  const prev = curSt; curSt = st;
  $('#mode').textContent = STATE_LABEL[st]; $('#scr-b').textContent = STATE_LABEL[st]; $('#tm-ic').textContent = STATE_ICON[st];
  setMood(mood()); viz.setMode(MOOD[st]); showTime();
  if (prev === st) return;
  pop($('#mascot')); bubbleSay($('#bubble'), BUBBLE[MOOD[st]]);
  loadIn('[data-role="col"] > *, [data-role="empty"] > *', { each: 44, ms: 300 });
  if (st === 'permiso') permitIn($('[data-role="perm"]:not([hidden])'));
  if (st === 'error') {
    skip(win, win); typeErr(); bell(3);
    setTimeout(() => $('.panic')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }), 480);
  }
}

/* ── vistas: cambio de pista. El centro se oculta antes del primer pintado y reaparece con la barra encima ── */
let curView = app.dataset.view;
function onView({ view }) {
  skinMascotSelect();
  center.dataset.title = VIEW_TITLE[view] ?? view;
  if (view === curView) return;
  curView = view;
  bell(1);
  requestAnimationFrame(() => marquee($('#mq')));
  if (calm()) return;
  center.style.opacity = 0;
  const reveal = () => { center.style.opacity = ''; };
  trackChange(win, reveal);
  setTimeout(reveal, 900);
}

function onMenu({ open, el }) { if (open && el) dropIn(el, -10); }
function onDialog({ open, dlg }) { if (open) { dropIn(dlg); bell(1); } }

/* ── Ship it: ENQUEUE → PLAY (el shader de fondo se carga al abrir y no corre en navegadores automatizados) ── */
let milkMod = null;
const milk = {
  async start() { if (navigator.webdriver) return; milkMod ??= (await import('./milk.js')).createMilk($('#milk')); milkMod?.start(); },
  stop() { milkMod?.stop(); },
  burst() { milkMod?.burst(); },
};
drawFixed($('#launch-llama'), 'llama');
const launch = createLaunch($('#launch'), milk);
const PHASE = [[0, 'encolando ship-it.mp3…'], [1.2, 'compilando la pista…'], [2.4, 'verificando build…'], [3.6, '♪ reproduciendo'], [5.2, 'deploy ok · en producción']];
const COUNT = [[0, '3'], [1.2, '2'], [2.4, '1'], [3.6, '▶']];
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
  'chat.restart': () => { bubbleSay($('#bubble'), 'rebobinando: reanudando migrate.rs'); bell(1); rewind(win); viz.setMode('rewind'); rewindTime(); setTimeout(() => viz.setMode(MOOD[app.dataset.st]), 900); },
  'session.select': () => { bell(1); requestAnimationFrame(() => { placeSel(true); marquee($('#mq')); }); },
  'perm.allow': () => bell(1),
  'tab.step': () => bell(1),
};
C.on('act', ({ act, arg }) => ACT[act]?.(arg));
C.on('view', onView);
C.on('state', onState);
C.on('dialog', onDialog);
C.on('menu', onMenu);
C.on('render', ({ part }) => {
  skinMascotSelect();
  if (part === 'tree') placeSel(true);
  if (part === 'side') decorateSide();
  if (part === 'header' || part === 'tabs') requestAnimationFrame(() => marquee($('#mq')));
});
C.on('conn', ({ conn }) => { if (conn !== 'ok') bubbleSay($('#bubble'), conn === 'down' ? 'sin señal' : 'servicio antiguo'); });

/* ── teclas propias: R/L/A en el estado error (rebobinar, registro, pedir ayuda) y Esc para Ship it ── */
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#launch').hidden) { e.preventDefault(); closeLaunch(); return; }
  if (app.dataset.st !== 'error' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
  const key = e.key.toLowerCase(), target = { r: '.panic [data-skin="retry"]', l: '.panic [data-skin="log"]', a: '.panic [data-act="composer.fill"]' }[key];
  if (target) { e.preventDefault(); $(target)?.click(); }
});

/* ── panel activo, cajones y viewport angosto ── */
document.addEventListener('pointerdown', (e) => { const r = e.target.closest('[data-region]'); if (r && ['tree', 'center', 'side'].includes(r.dataset.region)) app.dataset.focus = r.dataset.region; });
$('#drawer-bg').addEventListener('click', () => C.acts[app.dataset.drawer === 'side' ? 'panel.toggle' : 'tree.toggle']?.());
new MutationObserver(() => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && app.dataset.drawer); requestAnimationFrame(() => { placeSel(false); marquee($('#mq')); }); }).observe(app, { attributes: true, attributeFilter: ['data-drawer', 'data-narrow', 'data-tree'] });
const narrowMq = matchMedia('(max-width: 1100px)');
const syncNarrow = () => {
  const v = narrowMq.matches ? 'on' : 'off';
  if (app.dataset.narrow === v) return;
  app.dataset.narrow = v; app.dataset.drawer = '';
  $$('[data-ctl="narrow"] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
};
C.acts['ap.skin']?.('llama');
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

/* ── arranque: la tarjeta cae, la barra carga la piel y la ventana se abre ── */
function bootSeq() {
  const el = $('#boot'), card = $('.boot-card', el); el.classList.add('on'); el.style.opacity = 1;
  drawFixed($('#boot-mascot'), 'llama');
  let done = false;
  const end = () => {
    if (done) return; done = true; removeEventListener('keydown', end);
    const off = () => { el.classList.remove('on'); loadIn('[data-region="rail"], [data-region="tree"], [data-region="center"], [data-region="side"]', { each: 80, ms: 380 }); bell(1); placeSel(false); marquee($('#mq')); };
    if (calm()) { off(); return; }
    animate(el, { opacity: [1, 0], duration: M.boot.out, ease: 'outQuad', onComplete: () => { off(); el.style.opacity = ''; } });
  };
  bootIn(card, $('#boot-bar'), { onDone: () => setTimeout(end, calm() ? 0 : 260) });
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── inicio ── */
paintMascots();
onState({ st: curSt });
center.dataset.title = VIEW_TITLE[curView] ?? curView;
viz.setMode(MOOD[curSt]); viz.start(); jitterEq();
requestAnimationFrame(() => { placeSel(false); marquee($('#mq')); });
document.fonts?.ready.then(() => { placeSel(false); marquee($('#mq')); });
new ResizeObserver(() => { placeSel(false); marquee($('#mq')); }).observe(treeBody);
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.webdriver && !new URLSearchParams(location.search).has('noboot')) bootSeq();
