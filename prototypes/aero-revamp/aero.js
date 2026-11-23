/* Capa de la piel Frutiger Aero sobre el contrato funcional. La lógica, el enrutado, la paleta y los atajos son de ../revamp-ui/contrato.js; aquí solo vive lo propio de la piel: cielo y burbujas (three.js), la gota como mascota, el estallido de cristal del error, Ship it en pompa gigante, sonido de gota, arranque Vista y coreografía anime.js (solo transform/opacity; tiempos en motion.config.js). Se engancha con Contrato.on(...); no toca el estado. Teclas propias: Esc cierra Ship it; R/L/A solo en estado error. */
import { createErrorScene, mascotLoop } from './drop.js';
import { createLaunchScene } from './launch.js';
import { createAtmosphere } from './atmosphere.js';
import { animate, stagger } from 'anime';
import { staggerIn, pop, popIn, powerOn, viewSwap, permitIn, errorBurst, say as bubbleSay, slam } from './fx.js';
import { calm, k, motion as M } from './motion.config.js';

const C = window.Contrato;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const opts = { sound: false };

const BUBBLE = { running: 'Trabajando…', waiting: '¿Me das permiso?', idle: 'Aquí estoy', error: '¡Ups!' };
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const KINDS = ['drop', 'bubble'];
const KIND_LABEL = { drop: 'Gota', bubble: 'Pompa' };
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nReintentos 3 de 3 agotados.\nLa sesión conserva su contexto;\nreintentar reanuda desde el último paso.";
let kind = 'drop';
let curSt = app.dataset.st;

/** Crea una escena three.js sin romper la página si WebGL no está disponible. */
function sceneOk(make) { try { return make(); } catch (err) { console.info('three.js no disponible:', err.message); return null; } }

/** Refleja el nivel de movimiento de la apariencia del contrato en <body>, donde lo leen calm() y k(). */
function mirrorMotion() { document.body.dataset.motion = app.dataset.motion || 'full'; }
new MutationObserver(mirrorMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
mirrorMotion();
document.body.dataset.rays = 'on';

/* ── atmósfera: cielo con aurora y cáusticas, burbujas y paralaje de luz con el cursor ── */
sceneOk(() => createAtmosphere({ sky: $('#sky-cv') }));
let parallaxRaf = 0;
addEventListener('pointermove', (e) => {
  if (calm() || parallaxRaf) return;
  parallaxRaf = requestAnimationFrame(() => {
    parallaxRaf = 0;
    document.documentElement.style.setProperty('--px', (e.clientX / innerWidth - 0.5).toFixed(3));
    document.documentElement.style.setProperty('--py', (e.clientY / innerHeight - 0.5).toFixed(3));
  });
});

/* ── rayos de sol: control propio de la piel ── */
$('[data-skin-ctl="rays"]').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  document.body.dataset.rays = b.dataset.v;
  $$('[data-skin-ctl="rays"] button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
});

/* ── sonido: gota de agua (interruptor «Sonido» de Apariencia) ── */
function drip(n = 1) {
  if (!opts.sound) return;
  const ac = (drip.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.13;
    o.type = 'sine'; o.frequency.setValueAtTime(1100, t); o.frequency.exponentialRampToValueAtTime(420, t + 0.16);
    v.gain.setValueAtTime(0.06, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.2);
  }
}

/* ── mascota: rail (pequeña) y estado vacío (grande) ── */
const mood = () => MOOD[app.dataset.st] ?? 'idle';
const level = () => app.dataset.motion || 'full';
const loops = new WeakSet();
/** Arranca un lazo de mascota sobre un canvas una sola vez (el estado vacío se vuelve a pintar con el feed). */
function startLoop(cv, big) { if (!cv || loops.has(cv) || !cv.offsetParent) return; loops.add(cv); sceneOk(() => mascotLoop(cv, mood, () => kind, level, { scale: 1, big })); }
/* la gota (materiales físicos con iridiscencia) compila shaders pesados: se crea tras el primer pintado para no retrasar el arranque */
const afterLoad = (fn) => (document.readyState === 'complete' ? setTimeout(fn, 600) : addEventListener('load', () => setTimeout(fn, 600), { once: true }));
afterLoad(() => startLoop($('#mascot-cv'), false));

/** Cambia la forma de la mascota (gota o pompa) y la refleja en la vista Apariencia. */
function setKind(next) {
  if (!KINDS.includes(next)) return;
  kind = next; pop($('#mascot'));
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = next;
  drip(1);
}
$('#mascot').addEventListener('click', () => setKind(KINDS[(KINDS.indexOf(kind) + 1) % KINDS.length]));

/** La vista Apariencia del contrato lista mascotas del wireframe: aquí son las formas de la gota. */
function skinMascotSelect() {
  const sel = $('select[data-onchange="ap.mascot"]'); if (!sel || sel.dataset.skinned) return;
  sel.dataset.skinned = '1';
  sel.replaceChildren(...KINDS.map((x) => Object.assign(document.createElement('option'), { value: x, textContent: KIND_LABEL[x] })));
  sel.value = kind;
}

/** La mascota grande del estado vacío la crea el contrato; si el canvas existe y no tiene lazo, se le da uno. */
function bigMascot() { startLoop($('#big-mascot'), true); }

/* ── error: la gota estalla en esquirlas y el diagnóstico aparece ── */
let errMade = null;
/** La escena del error se crea la primera vez que hace falta: cada contexto WebGL cuesta arranque. */
const errScene = { setActive: (on) => { if (on || errMade) (errMade ??= sceneOk(() => createErrorScene($('#err-cv'))))?.setActive(on); }, crash: () => errMade?.crash(), repair: () => errMade?.repair() };
function typeErr() { $('#err-code').textContent = '¡Ups! La gota se rompió · exit 1'; $('#err-log').textContent = ERR_LOG; }
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-skin]'); if (!b) return;
  if (b.dataset.skin === 'retry') { errScene?.repair(); bubbleSay($('#bubble'), 'Reintento: reanudando migrate.rs'); drip(1); }
  else if (b.dataset.skin === 'log') $('[data-region="side"] [data-tab="registro"]')?.click();
});

/* ── estado global: gota, globo y entrada de las piezas ── */
function onState({ st }) {
  const prev = curSt; curSt = st;
  errScene?.setActive(st === 'error');
  bigMascot();
  if (prev === st) return;
  pop($('#mascot'));
  bubbleSay($('#bubble'), BUBBLE[mood()]);
  staggerIn('[data-role="col"] > *, [data-role="empty"] > *', { each: 55, ms: 420 });
  if (st === 'permiso') permitIn($('[data-role="perm"]:not([hidden])'));
  if (st === 'error') {
    errorBurst(app, win); typeErr(); drip(3);
    setTimeout(() => { errScene?.crash(); $('.panic')?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); }, 380);
  }
}

/* ── vistas, diálogos y menús ── */
let curView = '';
function onView({ view }) {
  skinMascotSelect(); bigMascot();
  if (view === curView) return;
  curView = view;
  if (view !== 'chat') staggerIn($$(`[data-view="${view}"] [data-role="card"], [data-view="${view}"] [data-role="setting"], [data-view="${view}"] [data-role="row"]`).slice(0, 24), { each: 22, ms: 360, y: 8 });
  else viewSwap();
  drip(1);
}
function onDialog({ open, dlg }) { if (open) { popIn(dlg); drip(1); } }
function onMenu({ open, el }) {
  if (!open || !el || calm()) return;
  animate($$('[role^="menuitem"], button', el), { opacity: [0, 1], translateY: [6, 0], duration: M.view.ms * k() * 0.7, delay: stagger(24 * k()), ease: M.stagger.ease });
}

/* ── Ship it: la pompa gigante se infla y despega ── */
let launchMade = null;
/** La pompa de Ship it se crea al primer lanzamiento. */
const launchScene = { start: () => (launchMade ??= sceneOk(() => createLaunchScene($('#launch-cv'))))?.start(), stop: () => launchMade?.stop(), time: () => launchMade?.time() ?? 0 };
const PHASE = [[0, 'Preparando la pompa…'], [1, 'Verificando build…'], [M.scene.inflate, 'Inflando'], [M.scene.release, 'Despegue'], [M.scene.deploy, 'Deploy ok · en producción']];
const COUNT = [[0, 'T-3'], [1, 'T-2'], [2, 'T-1'], [M.scene.inflate, 'T-0'], [M.scene.release, '↑']];
const END_TEXT = { failed: 'Falló el push · revisa Ship it en el chat' };
let launchRaf = 0, shownPhase = -1, shownCount = -1, launchOpener = null;
function openLaunch() {
  launchOpener = document.activeElement;
  $('#launch').hidden = false; shownPhase = shownCount = -1; launchScene?.start(); popIn($('.launch-stage')); $('#launch-x').focus();
  drip(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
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
    $('#launch-t').textContent = pi === PHASE.length - 1 && END_TEXT[status] ? END_TEXT[status] : PHASE[pi][1];
    if (pi === PHASE.length - 1) drip(4);
  }
  launchRaf = requestAnimationFrame(launchHud);
}
$('#launch-x').addEventListener('click', closeLaunch);

/* ── teclas propias: Esc cierra Ship it; R reintentar, L registro, A ayuda solo con error ── */
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#launch').hidden) { e.preventDefault(); closeLaunch(); return; }
  if (app.dataset.st !== 'error' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
  const key = e.key.toLowerCase();
  if (key === 'r') $('[data-skin="retry"]')?.click();
  else if (key === 'l') $('[data-skin="log"]')?.click();
  else if (key === 'a') C.acts['panel.retry']?.();
});

/* ── acciones del contrato que la piel acompaña ── */
const ACT = {
  'ship.go': () => openLaunch(),
  'ap.mascot': (arg) => setKind(arg),
  'ap.sound': (arg) => { opts.sound = !!arg; drip(2); },
  'session.select': () => drip(1),
  'perm.allow': () => drip(1),
};
C.on('act', ({ act, arg }) => ACT[act]?.(arg));
C.on('view', onView);
C.on('state', onState);
C.on('dialog', onDialog);
C.on('menu', onMenu);
const rendered = new Set();
C.on('render', ({ part }) => {
  if (part === 'feed') bigMascot();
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
C.acts['ap.skin']?.('aero');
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

/* ── arranque: bienvenida con barra de gel y la ventana flota a su sitio ── */
const BOOT_MS = 1700;
function bootSeq() {
  const el = $('#boot'), fill = $('#boot-fill'); el.classList.add('on'); document.body.classList.add('booting'); fill.style.transform = 'scaleX(0)';
  let done = false;
  const end = () => { if (done) return; done = true; el.classList.remove('on'); document.body.classList.remove('booting'); removeEventListener('keydown', end); powerOn(app); drip(1); };
  const o = { v: 0 };
  animate(o, { v: 1, duration: calm() ? 1 : BOOT_MS, ease: 'linear', onUpdate: () => { fill.style.transform = `scaleX(${o.v})`; }, onComplete: () => setTimeout(end, 250) });
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── inicio ── */
onState({ st: curSt });
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.webdriver && !new URLSearchParams(location.search).has('noboot')) bootSeq();
