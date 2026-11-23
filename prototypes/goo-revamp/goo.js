/* Capa de la piel Goo sobre el contrato funcional. La lógica, el enrutado, la paleta y los atajos son de ../revamp-ui/contrato.js; aquí solo vive lo propio del taller de mercurio: fondo de gotas que siguen el cursor, luz de lente, perla de selección del árbol, mascotas de metaballs, esfera que se oxida en el error, Ship it (la gota se estira y llueve), globo de la mascota, sonido de gotas, arranque y coreografía gelatinosa con anime.js (solo transform/opacity; tiempos en motion.config.js). Se engancha con Contrato.on(...); no toca el estado. Teclas propias: R/L/A en estado error y Esc en Ship it. */
import { installStone } from './stone.js';
import { createBackground } from './bg.js';
import { createErrorScene, createLaunchScene } from './scenes.js';
import { drawMercury } from './mercury.js';
import { mascotLoop, KINDS } from './mascots.js';
import { calm } from './motion.config.js';
import { animate } from 'anime';
import { type, jelly, stamp, pop, moveBead, powerOn, viewSwap, permitIn, dialogIn, menuIn, errorBurst, say as bubbleSay, slam } from './fx.js';

installStone();
/* Compila el shader de mercurio ahora (antes del evento load): así la primera pintura de las mascotas y del fondo no bloquea la página al interactuar. */
drawMercury(document.createElement('canvas').getContext('2d'), [{ x: 8, y: 8, r: 6 }], { w: 16, h: 16 });

const C = window.Contrato;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const opts = { sound: false };

const BUBBLE = { running: 'fundiendo…', waiting: '¿me dejas?', idle: 'gluglú…', error: '¡me oxidé!' };
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const KIND_LABEL = { gota: 'Gota', perilla: 'Perilla', mojon: 'Mojón' };
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: reintentar reanuda desde el último paso.";
let mascotKind = 'gota';
let curSt = app.dataset.st;

/** Refleja el nivel de movimiento de la apariencia del contrato en <body>, donde lo leen calm() y k(). */
function mirrorMotion() { document.body.dataset.motion = app.dataset.motion || 'full'; }
new MutationObserver(mirrorMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
mirrorMotion();

const bg = createBackground($('#bg'));
const errScene = createErrorScene($('#err-cv'));
const launchScene = createLaunchScene($('#launch-cv'));
const mood = () => MOOD[app.dataset.st] ?? 'idle';
const mascots = [mascotLoop($('#mascot-cv'), mood, () => mascotKind), mascotLoop($('#big-mascot'), mood, () => mascotKind), mascotLoop($('#boot-cv'), () => 'running', () => mascotKind)];
const refreshInks = () => { bg.redraw(); mascots.forEach((m) => m.redraw()); };

/* ── luz de lente que sigue al cursor (solo transform) ── */
const lensEl = $('#lens'), lensPos = { x: innerWidth * 0.3, y: innerHeight * 0.25, tx: innerWidth * 0.3, ty: innerHeight * 0.25 };
addEventListener('pointermove', (e) => { lensPos.tx = e.clientX; lensPos.ty = e.clientY; bg.pointer(e.clientX, e.clientY); });
(function lensLoop() {
  requestAnimationFrame(lensLoop);
  if (calm()) { lensPos.x = lensPos.tx; lensPos.y = lensPos.ty; } else { lensPos.x += (lensPos.tx - lensPos.x) * 0.09; lensPos.y += (lensPos.ty - lensPos.y) * 0.09; }
  lensEl.style.transform = `translate3d(${lensPos.x.toFixed(1)}px, ${lensPos.y.toFixed(1)}px, 0)`;
})();

/* ── sonido: gotas de agua (interruptor «Sonido» de Apariencia) ── */
function blip(freq, dur, t0, vol = 0.05) {
  const ac = (blip.ctx ??= new AudioContext());
  const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + t0;
  o.type = 'sine'; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * 0.45, t + dur);
  v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(v).connect(ac.destination); o.start(t); o.stop(t + dur);
}
function drip(n = 1) { if (opts.sound) for (let i = 0; i < n; i++) blip(900 - i * 120, 0.16, i * 0.12); }

/* ── mascotas: figura (gota, perilla, mojón) ── */
/** Cambia la figura de la mascota y la refleja en la vista Apariencia. */
function setKind(k) {
  if (!KINDS.includes(k)) return;
  mascotKind = k; mascots.forEach((m) => m.redraw()); pop($('#mascot'));
  bubbleSay($('#bubble'), `soy ${KIND_LABEL[k].toLowerCase()}`); drip(1);
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = k;
}
$('#mascot').addEventListener('click', () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]));

/** La vista Apariencia del contrato lista las mascotas del wireframe: aquí son las figuras de mercurio. */
function skinMascotSelect() {
  const sel = $('select[data-onchange="ap.mascot"]'); if (!sel || sel.dataset.skinned) return;
  sel.dataset.skinned = '1';
  sel.replaceChildren(...KINDS.map((x) => Object.assign(document.createElement('option'), { value: x, textContent: KIND_LABEL[x] })));
  sel.value = mascotKind;
}

/* ── error: la esfera se oxida y se dispersa en perlas ── */
function typeErr() { type($('#err-code'), 'exit 1 · 0x7F', 520); type($('#err-log'), ERR_LOG, 1200); }
function retry() {
  if (app.dataset.st !== 'error') return;
  errScene.repair(); bubbleSay($('#bubble'), 'perlas fundidas: reanudando'); drip(1);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-skin]'); if (!b) return;
  if (b.dataset.skin === 'retry') retry();
  else if (b.dataset.skin === 'log') $('[data-region="side"] [data-tab="registro"]')?.click();
});

/* ── estado global: mascota, fondo, globo y entrada de las piezas ── */
function onState({ st }) {
  const prev = curSt; curSt = st;
  errScene.setActive(st === 'error');
  bg.setTone(mood());
  if (prev === st) return;
  if (st === 'error') errorBurst(win); else document.body.dataset.mood = 'calm';
  mascots.forEach((m) => m.redraw()); pop($('#mascot'));
  bubbleSay($('#bubble'), BUBBLE[mood()]);
  jelly('[data-role="col"] > *, [data-role="empty"] > *', { each: 55 });
  const perm = $('[data-role="perm"]:not([hidden])');
  if (st === 'permiso' && perm) permitIn(perm);
  if (st === 'error') {
    typeErr(); drip(3);
    setTimeout(() => { errScene.crash(); $('.panic')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); }, 260);
  }
}

/* ── perla de selección del árbol: viaja estirándose hasta la sesión activa ── */
const bead = $('#bead'), treeScroll = $('#tree-scroll');
function placeBead(anim = true) {
  const row = $('[data-slot="tree-body"] [data-role="row"][data-active="true"]');
  if (!row || !row.offsetParent) { bead.style.opacity = 0; return; }
  bead.style.opacity = 1;
  const r = row.getBoundingClientRect(), s = treeScroll.getBoundingClientRect();
  const y = r.top - s.top + treeScroll.scrollTop + r.height / 2 - 5.5;
  if (anim) moveBead(bead, y); else { bead.dataset.y = y; bead.dataset.ready = '1'; bead.style.transform = `translateY(${y}px)`; }
}
const placeSoon = (anim) => requestAnimationFrame(() => placeBead(anim));

/* ── vistas, diálogos, menús y avisos ── */
let curView = '';
function onView({ view }) {
  skinMascotSelect();
  if (view === curView) return;
  const first = curView === ''; curView = view;
  if (!first) { viewSwap(view); drip(1); }
  placeSoon(false);
}
function onMenu({ open, el }) { if (open && el) menuIn(el); }

/* ── Ship it: la gota se hincha, se estira, suelta un hilo de perlas y llueve en producción ── */
const PHASE = [[0, 'llenando el depósito…'], [1, 'verificando build…'], [3, 'tensión crítica: cuello'], [4.5, 'se desprende el hilo'], [6.6, 'llueve en producción'], [8, 'deploy ok · en producción']];
const COUNT = [[0, 'T-3'], [1, 'T-2'], [2, 'T-1'], [3, 'T-0'], [4.5, '¡Ya!']];
const END_TEXT = { failed: 'falló el push · revisa Ship it en el chat' };
let launchRaf = 0, shownPhase = -1, shownCount = -1, launchOpener = null;
function openLaunch() {
  launchOpener = document.activeElement;
  $('#launch').hidden = false; shownPhase = shownCount = -1; launchScene.start();
  drip(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud); $('#launch-x').focus();
}
function closeLaunch() { $('#launch').hidden = true; launchScene.stop(); cancelAnimationFrame(launchRaf); launchOpener?.focus?.(); }
function launchHud() {
  if ($('#launch').hidden) return;
  const t = launchScene.time(), status = C.S.ship?.status;
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]), last = pi === PHASE.length - 1;
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  const key = last ? `${pi}${status}` : pi;
  if (key !== shownPhase) {
    shownPhase = key;
    type($('#launch-t'), last && END_TEXT[status] ? END_TEXT[status] : PHASE[pi][1], 500);
    if (last) drip(4);
  }
  launchRaf = requestAnimationFrame(launchHud);
}
$('#launch-x').addEventListener('click', closeLaunch);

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
C.on('dialog', ({ open, dlg }) => { if (open) { dialogIn(dlg); drip(1); } });
C.on('menu', onMenu);
C.on('toast', ({ el }) => { if (el) stamp(el); });
C.on('conn', ({ conn }) => { if (conn !== 'ok') bubbleSay($('#bubble'), conn === 'down' ? 'sin conexión' : 'servicio antiguo'); });
const rendered = new Set();
C.on('render', ({ part }) => {
  if (part === 'tree' || part === 'tabs' || part === 'header') placeSoon(rendered.has('tree'));
  if (rendered.has(part)) return;
  rendered.add(part);
  if (part === 'side') jelly($$('[data-role="side-body"] [data-role="card"]'), { each: 70 });
  if (part === 'tree') jelly($$('[data-slot="tree-body"] [data-role="row"]').slice(0, 14), { each: 22, y: 8 });
});
treeScroll.addEventListener('scroll', () => placeBead(false), { passive: true });
addEventListener('resize', () => placeSoon(false));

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
narrowMq.addEventListener('change', syncNarrow);
if (narrowMq.matches) syncNarrow();
new MutationObserver(() => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && app.dataset.drawer); placeSoon(false); }).observe(app, { attributes: true, attributeFilter: ['data-drawer', 'data-narrow', 'data-tree'] });
C.acts['ap.skin']?.('goo');

/* ── teclado: R/L/A en el error y Esc en Ship it ── */
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#launch').hidden) { e.preventDefault(); closeLaunch(); return; }
  if (app.dataset.st !== 'error' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
  const key = e.key.toLowerCase();
  if (key === 'r') $('.panic [data-skin="retry"]')?.click();
  else if (key === 'l') $('.panic [data-skin="log"]')?.click();
  else if (key === 'a') $('.panic [data-act="composer.fill"]')?.click();
});

/* ── sparkline, reloj y latencia ── */
const sparkData = Array.from({ length: 14 }, () => Math.random());
const sparkEl = $('#spark-s');
sparkEl.replaceChildren(...sparkData.map(() => document.createElement('i')));
const paintSpark = () => $$('i', sparkEl).forEach((el, i) => { el.style.transform = `scaleY(${Math.max(0.08, sparkData[i]).toFixed(3)})`; });
paintSpark();
setInterval(() => {
  if (calm()) return;
  const busy = app.dataset.st === 'trabajando';
  sparkData.shift(); sparkData.push(busy ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); paintSpark();
}, 700);
const tick = () => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); };
setInterval(tick, 1000); tick();

/* ── arranque: una gota cae sobre la piedra y el taller escribe su diagnóstico ── */
const BOOT = ['TALLER GOO 1.0', 'fundiendo mercurio ... ok', 'piedra pulida ......... ok', 'lente ................. fría', 'agentes ............... claude · codex · cursor', 'sesiones .............. 7 abiertas'];
function bootSeq() {
  const el = $('#boot'), pre = $('#boot-text'); el.classList.add('on'); pre.textContent = '';
  if (!calm()) animate('#boot-cv', { translateY: [-300, 0], scaleY: [{ to: 1.25, duration: 300 }, { to: 0.7, duration: 90 }, { to: 1.08, duration: 160 }, { to: 1, duration: 320 }], scaleX: [{ to: 0.85, duration: 300 }, { to: 1.2, duration: 90 }, { to: 0.96, duration: 160 }, { to: 1, duration: 320 }], ease: 'inQuad', duration: 870 });
  let i = 0, done = false;
  const end = () => { if (done) return; done = true; clearInterval(iv); el.classList.remove('on'); removeEventListener('keydown', end); powerOn(); drip(1); };
  const iv = setInterval(() => { pre.textContent += (i ? '\n' : '') + (BOOT[i] ?? ''); if (++i > BOOT.length) setTimeout(end, 500); }, 320);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── inicio ── */
onState({ st: curSt });
placeSoon(false);
if (!calm() && !new URLSearchParams(location.search).has('noboot')) bootSeq();
