/* Capa de la piel Neo Wiwo (Thinking Orb) sobre el contrato funcional. La lógica, el enrutado, la paleta y los atajos son de ../revamp-ui/contrato.js; aquí solo vive lo propio de la piel: el orbe como mascota (rail, estado vacío, arranque), el orbe fracturado del error, Ship it con ascenso del orbe, globo de la mascota, sonido de campanita, arranque y coreografía anime.js (solo transform/opacity; tiempos en motion.config.js). Se engancha con Contrato.on(...); no toca el estado. Tecla propia: Esc cierra Ship it. */
import { animate, stagger } from 'anime';
import { createLaunchScene } from './orb.js';
import { createMascot } from './mascot.js';
import { calm, k, motion as M } from './motion.config.js';
import { write, staggerIn, pop, popIn, intro, viewSwap, permitIn, errorBurst, say as bubbleSay, slam } from './fx.js';

const C = window.Contrato;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const opts = { sound: false };

const BUBBLE = { running: 'Pensando…', waiting: '¿Me das permiso?', idle: 'Aquí estoy', error: 'Se me rompió algo' };
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const KINDS = ['orb', 'prism', 'lens'];
const KIND_LABEL = { orb: 'Orbe', prism: 'Prisma', lens: 'Lente' };
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nReintentos 3 de 3 agotados.\nLa sesión conserva su contexto;\nreintentar reanuda desde el último paso.";
let orbKind = 'orb';
let curSt = app.dataset.st;

/** Crea una escena three.js sin romper la página si WebGL no está disponible. */
function sceneOk(make) { try { return make(); } catch (err) { console.info('three.js no disponible:', err.message); return null; } }

/** Refleja el nivel de movimiento de la apariencia del contrato en <body>, donde lo leen calm() y k(). */
function mirrorMotion() { document.body.dataset.motion = app.dataset.motion || 'full'; }
new MutationObserver(mirrorMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
mirrorMotion();

/* ── sonido: campanita suave (interruptor «Sonido» de Apariencia) ── */
function bell(n = 1) {
  if (!opts.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.12;
    o.type = 'sine'; o.frequency.value = 660 + i * 110; v.gain.setValueAtTime(0.04, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.3);
  }
}

/* ── mascotas: rail (pequeña), estado vacío (grande y rica), error y arranque ── */
const orbs = { rail: sceneOk(() => createMascot($('#mascot-cv'), { mood: 'running', cam: 5.3 })), big: sceneOk(() => createMascot($('#big-mascot'), { mood: 'idle', rich: true })), boot: sceneOk(() => createMascot($('#boot-orb'), { mood: 'running', rich: true })) };
const errOrb = sceneOk(() => createMascot($('#err-cv'), { mood: 'running', cam: 5.6 }));
const launchScene = sceneOk(() => createLaunchScene($('#launch-cv')));
orbs.boot?.setActive(false);
const mood = () => MOOD[app.dataset.st] ?? 'idle';
const syncOrbs = () => { for (const o of [orbs.rail, orbs.big]) { o?.setKind(orbKind); o?.setMood(mood()); } };

/** Cambia la presencia del orbe (orbe, prisma, lente) y lo refleja en la vista Apariencia. */
function setKind(kind) {
  if (!KINDS.includes(kind)) return;
  orbKind = kind; syncOrbs(); orbs.rail?.pulse(); pop($('#mascot'));
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = kind;
  bell(1);
}
$('#mascot').addEventListener('click', () => setKind(KINDS[(KINDS.indexOf(orbKind) + 1) % KINDS.length]));

/** La vista Apariencia del contrato lista mascotas del wireframe: aquí son las presencias del orbe. */
function skinMascotSelect() {
  const sel = $('select[data-onchange="ap.mascot"]'); if (!sel || sel.dataset.skinned) return;
  sel.dataset.skinned = '1';
  sel.replaceChildren(...KINDS.map((x) => Object.assign(document.createElement('option'), { value: x, textContent: KIND_LABEL[x] })));
  sel.value = orbKind;
}

/* ── error: el orbe se fractura y el diagnóstico se escribe ── */
function typeErr() {
  write($('#err-code'), 'Algo se rompió · exit 1', 420);
  write($('#err-log'), ERR_LOG, 1100);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-skin]'); if (!b) return;
  if (b.dataset.skin === 'retry') { errOrb?.repair(); bubbleSay($('#bubble'), 'Reintento: reanudando migrate.rs'); bell(1); }
  else if (b.dataset.skin === 'log') $('[data-region="side"] [data-tab="registro"]')?.click();
});

/* ── estado global: orbe, globo y entrada de las piezas ── */
function onState({ st }) {
  const prev = curSt; curSt = st;
  syncOrbs();
  if (prev === st) return;
  pop($('#mascot')); orbs.rail?.pulse();
  bubbleSay($('#bubble'), BUBBLE[mood()]);
  staggerIn('[data-role="col"] > *, [data-role="empty"] > *', { each: 55, ms: 420 });
  if (prev === 'error') errOrb?.setMood('running', {}, 1);
  if (st === 'permiso') permitIn($('[data-role="perm"]:not([hidden])'));
  if (st === 'error') {
    errorBurst(win); typeErr(); bell(3);
    setTimeout(() => { errOrb?.crash(); $('.panic')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); }, 260);
  }
}

/* ── vistas, árbol, diálogos y menús ── */
let curView = '';
function onView({ view }) {
  skinMascotSelect();
  if (view === curView) return;
  curView = view;
  if (view !== 'chat') staggerIn($$(`[data-view="${view}"] [data-role="card"], [data-view="${view}"] [data-role="setting"], [data-view="${view}"] [data-role="row"]`).slice(0, 24), { each: 22, ms: 360, y: 8 });
  else viewSwap();
  bell(1);
}
function onDialog({ open, dlg }) { if (open) { popIn(dlg); bell(1); } }
function onMenu({ open, el }) {
  if (!open || !el || calm()) return;
  animate($$('[role^="menuitem"]', el), { opacity: [0, 1], translateY: [6, 0], duration: M.view.ms * k() * 0.7, delay: stagger(24 * k()), ease: M.stagger.ease });
}

/* ── Ship it: el orbe carga, se eleva y deja su estela lima a azul ── */
const L = M.launch;
const PHASE = [[0, 'Preparando…'], [1, 'Verificando build…'], [L.charge, 'El orbe despega'], [L.lift, 'Ascenso'], [L.end, 'Deploy ok · en producción']];
const COUNT = [[0, '3'], [1, '2'], [2, '1'], [L.charge, '0'], [L.lift, '↑']];
const END_TEXT = { failed: 'Falló el push · revisa Ship it en el chat' };
let launchRaf = 0, shownPhase = -1, shownCount = -1, launchOpener = null;
function openLaunch() {
  launchOpener = document.activeElement;
  $('#launch').hidden = false; shownPhase = shownCount = -1; launchScene?.start(); popIn($('.launch-stage')); $('#launch-x').focus();
  bell(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
}
function closeLaunch() { $('#launch').hidden = true; launchScene?.stop(); cancelAnimationFrame(launchRaf); launchOpener?.focus?.(); }
function launchHud() {
  if ($('#launch').hidden) return;
  const t = launchScene?.time() ?? 0, status = C.S.ship?.status;
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  const key = pi === PHASE.length - 1 ? `${pi}${status}` : pi;
  if (key !== shownPhase) {
    shownPhase = key;
    write($('#launch-t'), pi === PHASE.length - 1 && END_TEXT[status] ? END_TEXT[status] : PHASE[pi][1], 420);
    if (pi === PHASE.length - 1) bell(4);
  }
  launchRaf = requestAnimationFrame(launchHud);
}
$('#launch-x').addEventListener('click', closeLaunch);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#launch').hidden) { e.preventDefault(); closeLaunch(); } });

/* ── acciones del contrato que la piel acompaña ── */
const ACT = {
  'ship.go': () => openLaunch(),
  'ap.mascot': (arg) => setKind(arg),
  'ap.sound': (arg) => { opts.sound = !!arg; bell(2); },
  'session.select': () => bell(1),
  'perm.allow': () => bell(1),
};
C.on('act', ({ act, arg }) => ACT[act]?.(arg));
C.on('view', onView);
C.on('state', onState);
C.on('dialog', onDialog);
C.on('menu', onMenu);
const rendered = new Set();
C.on('render', ({ part }) => {
  if (rendered.has(part)) return;
  rendered.add(part);
  if (part === 'side') staggerIn($$('[data-role="side-body"] [data-role="card"]'), { each: 50, ms: 380, y: 8 });
  if (part === 'tree') staggerIn($$('[data-slot="tree-body"] [data-role="row"]').slice(0, 14), { each: 18, ms: 280, y: 4 });
});
C.on('conn', ({ conn }) => { if (conn !== 'ok') bubbleSay($('#bubble'), conn === 'down' ? 'Sin conexión' : 'Servicio antiguo'); });
document.addEventListener('pointerdown', (e) => { const r = e.target.closest('[data-region]'); if (r && ['tree', 'center', 'side'].includes(r.dataset.region)) app.dataset.focus = r.dataset.region; });
$('#drawer-bg').addEventListener('click', () => C.acts[app.dataset.drawer === 'side' ? 'panel.toggle' : 'tree.toggle']?.());
/* Viewport angosto: el modo estrecho del contrato (paneles como cajón) se activa solo y refleja el selector de ancho. */
const narrowMq = matchMedia('(max-width: 1100px)');
const syncNarrow = () => {
  const v = narrowMq.matches ? 'on' : 'off';
  if (app.dataset.narrow === v) return;
  app.dataset.narrow = v; app.dataset.drawer = '';
  $$('[data-ctl="narrow"] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
};
C.acts['ap.skin']?.('neo');
narrowMq.addEventListener('change', syncNarrow);
if (narrowMq.matches) syncNarrow();
new MutationObserver(() => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && app.dataset.drawer); }).observe(app, { attributes: true, attributeFilter: ['data-drawer', 'data-narrow'] });

/* ── sparkline, reloj y latencia ── */
const sparkData = Array.from({ length: 14 }, () => Math.random());
const sparkEl = $('#spark-s');
sparkEl.replaceChildren(...sparkData.map(() => document.createElement('i')));
const paintSpark = () => $$('i', sparkEl).forEach((el, i) => { el.style.transform = `scaleY(${(0.1 + sparkData[i] * 0.9).toFixed(2)})`; });
paintSpark();
setInterval(() => {
  const busy = app.dataset.st === 'trabajando';
  sparkData.shift(); sparkData.push(busy ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); paintSpark();
}, 420);
const tick = () => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); };
setInterval(tick, 1000); tick();

/* ── arranque: el orbe despierta y el shell se asienta ── */
const BOOT_MS = 1700;
function bootSeq() {
  const el = $('#boot'); el.classList.add('on'); orbs.boot?.setActive(true); orbs.boot?.setMood('idle', {}, 1);
  orbs.boot?.setMood('running', {}, 1200);
  let done = false;
  const end = () => { if (done) return; done = true; el.classList.remove('on'); orbs.boot?.setActive(false); removeEventListener('keydown', end); intro(app); bell(1); };
  const o = { v: 0 };
  animate(o, { v: 1, duration: calm() ? 1 : BOOT_MS, ease: 'linear', onUpdate: () => { $('#boot-fill').style.transform = `scaleX(${o.v})`; }, onComplete: () => setTimeout(end, 250) });
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── inicio ── */
syncOrbs();
onState({ st: curSt });
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.webdriver && !new URLSearchParams(location.search).has('noboot')) bootSeq();
