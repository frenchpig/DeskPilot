/* Capa de la piel Bitácora sobre el contrato funcional. La lógica, el enrutado, la paleta y los atajos son de ../revamp-ui/contrato.js; aquí solo vive lo propio de la piel: cielo three.js, mascotas 2D (malvavisco, sonda, fogata), la supernova del error, Ship it con despegue de la sonda, globo de la mascota, campana, arranque de bitácora y coreografía anime.js (solo transform/opacity; tiempos en motion.config.js). Se engancha con Contrato.on(...); no toca el estado. Tecla propia: Esc cierra Ship it. */
import { createSky } from './sky.js';
import { createErrorScene, createLaunchScene } from './scenes.js';
import { mascotLoop, MASCOT_KINDS } from './mascots.js';
import { calm, motion as M } from './motion.config.js';
import { scramble, deal, discover, pop, powerOn, viewSwap, pageIn, permitIn, errorBurst, alertTo, say as bubbleSay, slam } from './fx.js';

const C = window.Contrato;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const opts = { sound: false };

const BUBBLE = { running: 'tostando…', waiting: '¿me dejas?', idle: 'zzz…', error: '¡supernova!' };
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: reintentar reanuda desde el último paso.";
let mascotKind = 'malvavisco';
let curSt = app.dataset.st;

/** Crea una escena three.js sin romper la página si WebGL no está disponible. */
function sceneOk(make) { try { return make(); } catch (err) { console.info('three.js no disponible:', err.message); return null; } }

/** Refleja en <body> lo que leen calm()/k() y el CSS del cielo: movimiento y cielo on/off del contrato. */
function mirror() { document.body.dataset.motion = app.dataset.motion || 'full'; document.body.dataset.stars = app.dataset.stars || 'on'; }
new MutationObserver(mirror).observe(app, { attributes: true, attributeFilter: ['data-motion', 'data-stars'] });
mirror();

const sky = sceneOk(() => createSky($('#sky')));
const errScene = sceneOk(() => createErrorScene($('#err-cv')));
const launchScene = sceneOk(() => createLaunchScene($('#launch-cv')));

/* ── sonido: campana suave (interruptor «Sonido» de Apariencia) ── */
function bell(n = 1) {
  if (!opts.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.13;
    o.type = 'sine'; o.frequency.value = 660; v.gain.setValueAtTime(0.04, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.35);
  }
}

/* ── mascotas: rail (pequeña) y estado vacío (grande) ── */
const mood = () => MOOD[app.dataset.st] ?? 'idle';
const level = () => app.dataset.motion || 'full';
sceneOk(() => mascotLoop($('#mascot-cv'), mood, () => mascotKind, level));
sceneOk(() => mascotLoop($('#big-mascot'), mood, () => mascotKind, level, { big: true }));

/** Cambia la mascota (malvavisco, sonda, fogata) y lo refleja en la vista Apariencia. */
function setKind(kind) {
  if (!MASCOT_KINDS.includes(kind)) return;
  mascotKind = kind; pop($('#mascot'));
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = kind;
  bell(1);
}
$('#mascot').addEventListener('click', () => setKind(MASCOT_KINDS[(MASCOT_KINDS.indexOf(mascotKind) + 1) % MASCOT_KINDS.length]));

/** La vista Apariencia del contrato lista mascotas del wireframe: aquí son las de la bitácora. */
function skinMascotSelect() {
  const sel = $('select[data-onchange="ap.mascot"]'); if (!sel || sel.dataset.skinned) return;
  sel.dataset.skinned = '1';
  sel.replaceChildren(...MASCOT_KINDS.map((x) => Object.assign(document.createElement('option'), { value: x, textContent: x[0].toUpperCase() + x.slice(1) })));
  sel.value = mascotKind;
}

/* ── error: supernova y diagnóstico escrito ── */
function typeErr() { scramble($('#err-code'), 'exit 1 · 0x7F', 520); scramble($('#err-log'), ERR_LOG, 1200); }
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-skin]'); if (!b) return;
  if (b.dataset.skin === 'retry') { errScene?.repair(); bubbleSay($('#bubble'), 'reintento: migrate.rs'); bell(1); }
  else if (b.dataset.skin === 'log') $('[data-region="side"] [data-tab="registro"]')?.click();
});

/** Añade las ondas de radio a cada tarjeta de permiso (una sola vez); permitIn las anima. */
function ensureRipples() {
  for (const card of $$('[data-role="perm"]')) if (!$('.ripple', card)) for (let i = 0; i < 3; i++) card.append(Object.assign(document.createElement('i'), { className: 'ripple', ariaHidden: 'true' }));
}

/* ── estado global: cielo, mascota, globo y entrada de las piezas ── */
function onState({ st }) {
  const prev = curSt; curSt = st;
  errScene?.setActive(st === 'error'); alertTo(sky, st === 'error' ? 1 : 0);
  if (prev === st) return;
  sky?.pulse(260); pop($('#mascot'));
  bubbleSay($('#bubble'), BUBBLE[mood()]);
  deal('[data-role="col"] > *, [data-role="empty"] > *', { each: 50, ms: 380 });
  if (st === 'permiso') { ensureRipples(); permitIn($('[data-role="perm"]:not([hidden])')); }
  if (st === 'error') {
    errorBurst(win, sky); typeErr(); bell(3);
    setTimeout(() => { errScene?.crash(); $('.panic')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); }, 300);
  }
}

/* ── vistas, diálogos y avisos ── */
let curView = '';
function onView({ view }) {
  skinMascotSelect();
  if (view === curView) return;
  curView = view; viewSwap(view); bell(1);
}
function onDialog({ open, dlg }) { if (open) { pageIn(dlg); bell(1); } }

/* ── Ship it: la sonda despega y el trabajo se dibuja como constelación ── */
const PHASE = [[0, 'preparando…'], [1, 'verificando build…'], [3, 'ignición'], [4.5, 'despegue'], [8, 'deploy ok · en producción']];
const COUNT = [[0, 'T-3'], [1, 'T-2'], [2, 'T-1'], [3, 'T-0'], [4.5, '¡Ya!']];
const END_TEXT = { failed: 'falló el push · revisa Ship it en el chat' };
let launchRaf = 0, shownPhase = -1, shownCount = -1, launchOpener = null;
function openLaunch() {
  launchOpener = document.activeElement;
  $('#launch').hidden = false; shownPhase = shownCount = -1; sky?.pulse(300); launchScene?.start(); discover($('.launch-stage')); $('#launch-x').focus();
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
    scramble($('#launch-t'), pi === PHASE.length - 1 && END_TEXT[status] ? END_TEXT[status] : PHASE[pi][1], M.scramble.say + 120);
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
C.on('toast', ({ el }) => discover(el));
const rendered = new Set();
C.on('render', ({ part }) => {
  if (part === 'feed') ensureRipples();
  if (rendered.has(part)) return;
  rendered.add(part);
  if (part === 'side') deal('[data-role="side-body"] [data-role="card"]', { each: 60, ms: 420 });
  if (part === 'tree') deal($$('[data-slot="tree-body"] [data-role="row"]').slice(0, 14), { each: 22, ms: 320 });
});
C.on('conn', ({ conn }) => { if (conn !== 'ok') bubbleSay($('#bubble'), conn === 'down' ? 'sin conexión' : 'servicio antiguo'); });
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
C.acts['ap.skin']?.('bitacora');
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

/* ── arranque: la bitácora de a bordo se escribe sola ── */
const BOOT = [
  '<span class="ok">Día 1.</span> Encendemos la fogata en el campamento base.', '<span class="ok">Día 1.</span> La sonda responde: lente limpia, antena firme.', 'Los exploradores salen a mapear el cielo.',
  '', 'agentes ....... claude · codex · cursor', 'rumores ....... 7 abiertos', 'cielo ......... despejado, sin tormentas', '',
];
function bootSeq() {
  const el = $('#boot'), pre = $('#boot-text'); el.classList.add('on'); pre.innerHTML = '';
  let i = 0, done = false;
  const end = () => { if (done) return; done = true; clearInterval(iv); el.classList.remove('on'); removeEventListener('keydown', end); powerOn(app); bell(1); };
  const iv = setInterval(() => { pre.innerHTML += (i ? '\n' : '') + (BOOT[i] ?? ''); if (++i > BOOT.length) setTimeout(end, 450); }, 240);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── inicio ── */
ensureRipples();
onState({ st: curSt });
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.webdriver && !new URLSearchParams(location.search).has('noboot')) bootSeq();
