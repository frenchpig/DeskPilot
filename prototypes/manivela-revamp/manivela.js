/* Capa de la piel Manivela sobre el contrato funcional (../revamp-ui/contrato.js). Estado, enrutado, paleta, atajos, diálogos y datos son del contrato; aquí solo hay lo propio de la piel: fondo tramado (shader Bayer), barridos tramados entre vistas, manivela del rail, mascotas de cuerda, engranaje atascado en el error, juguete de cuerda para Ship it, sonido de clics y arranque. Se engancha con Contrato.on(...) y no toca el estado.
   Teclas propias (solo con el engranaje atascado, fuera de campos y diálogos): R reintentar, L ver registro, A pedir ayuda. La manivela del rail responde a Enter, Espacio y flechas cuando tiene el foco. */
import { installMasks } from './px.js';
import { createWallpaper, createWipe } from './dither.js';
import { createErrorScene, createLaunchScene } from './scenes.js';
import { mascotLoop } from './mascots.js';
import { createCrank } from './crank.js';
import { calm, motion as M } from './motion.config.js';
import { type, deal, stamp, pop, sweepIn, powerOn, viewSwap, permitIn, errorBurst, say as bubbleSay, slam, dialogIn } from './fx.js';

const C = window.Contrato;
C.acts['ap.skin']?.('manivela');
installMasks();

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const SOUND = { on: true, unlocked: false };

/* ── movimiento: el contrato escribe data-motion en #app; la piel lo espeja en <body> ── */
const syncMotion = () => { document.body.dataset.motion = app.dataset.motion || 'full'; };
new MutationObserver(syncMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
syncMotion();

const bg = createWallpaper($('#bg'));
const wipe = createWipe($('#wipe'));
const errScene = createErrorScene($('#err-cv'));
const launchScene = createLaunchScene($('#launch-cv'));

const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', desconectado: 'idle', error: 'error' };
const BUBBLE = { running: 'dando cuerda…', waiting: '¿me dejas?', idle: 'zzz…', error: '¡se atascó!' };
const KINDS = ['pato', 'gato', 'robot'];
let mascotKind = 'pato';

/* ── mascotas ── */
const mood = () => MOOD[app.dataset.st] ?? 'idle';
const mascots = [mascotLoop($('#mascot-cv'), mood, () => mascotKind), mascotLoop($('#big-mascot'), mood, () => mascotKind, 'lg'), mascotLoop($('#boot-cv'), () => 'running', () => mascotKind)];
$('#big-mascot').addEventListener('click', () => mascots.forEach((m) => m.poke()));
$('#mascot').addEventListener('click', () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]));
/** Redibuja lo que no se anima solo cuando las tintas cambian de sitio (error). */
const refreshInks = () => { bg.draw(3); mascots.forEach((m) => m.redraw()); };

/** Cambia la figura de la mascota y sincroniza el selector de Apariencia. */
function setKind(kind) {
  if (!KINDS.includes(kind)) return;
  mascotKind = kind;
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = kind;
  mascots.forEach((m) => { m.redraw(); m.poke(); });
  bell(1);
}

/** La mascota de Apariencia ofrece las tres figuras de cuerda (pato, gato, robot) en lugar de las genéricas. */
function skinMascotSelect() {
  const sel = $('select[data-onchange="ap.mascot"]'); if (!sel) return;
  sel.replaceChildren(...KINDS.map((k) => Object.assign(document.createElement('option'), { value: k, textContent: k })));
  sel.value = mascotKind;
  sel.addEventListener('change', () => setKind(sel.value));
}

/* ── sonido: clics de cuerda (solo tras un gesto del usuario) ── */
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { SOUND.unlocked = true; }, { capture: true, once: true });
function beep(freq, dur, t0, vol = 0.03) {
  try {
    const ac = (beep.ctx ??= new AudioContext());
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + t0;
    o.type = 'square'; o.frequency.value = freq; v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + dur);
  } catch { SOUND.on = false; }
}
const bell = (n = 1) => { if (SOUND.on && SOUND.unlocked) for (let i = 0; i < n; i++) beep(520 + i * 120, 0.09, i * 0.11); };
const tickSound = () => { if (SOUND.on && SOUND.unlocked) beep(180, 0.04, 0, 0.04); };
document.addEventListener('change', (e) => { if (e.target.matches?.('[data-onchange="ap.sound"]')) { SOUND.on = e.target.checked; bell(2); } });

/* ── manivela del rail: da cuerda; atascada en el error, tres intentos la repara ── */
let jamTries = 0;
const crank = createCrank($('#crank'), {
  onTick: (n) => { tickSound(); if (n % 4 === 0) mascots.forEach((m) => m.poke()); },
  onJam: () => { tickSound(); if (++jamTries >= 3) retry(); },
});

/* ── estado de la sesión ── */
let curSt = null;
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: reintentar reanuda desde el último paso.";

function onState({ st }) {
  const prev = curSt;
  errScene.setActive(st === 'error'); crank.setAuto(st === 'trabajando');
  if (prev === st) return;
  curSt = st; jamTries = 0; crank.setJam(st === 'error');
  if (prev === null) { refreshInks(); return; }
  if (st === 'error') errorBurst(win); else document.body.dataset.mood = 'calm';
  refreshInks(); pop($('#mascot'));
  bubbleSay($('#bubble'), BUBBLE[MOOD[st] ?? 'idle']);
  if (st === 'permiso') { const card = $('[data-role="perm"]'); if (card) permitIn(card); }
  if (st === 'error') {
    type($('#err-code'), 'exit 1 · 0x7F', 520); type($('#err-log'), ERR_LOG, 1200); bell(3);
    setTimeout(() => { errScene.crash(); $('.panic')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); }, 300);
  } else if (prev === 'error') errScene.repair();
}
C.on('state', onState);

/** Reintento por la manivela o por R: reutiliza la acción del contrato (reiniciar y retomar). */
function retry() {
  if (app.dataset.st !== 'error') return;
  jamTries = 0; bell(1);
  C.acts['chat.restart']?.();
}

/* ── vistas: barrido tramado y entrada a saltos ── */
const VIEW_TITLE = { chat: 'Chat', conv: 'Historial', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca', ajustes: 'Ajustes', apariencia: 'Apariencia', permisos: 'Permisos', instalacion: 'Instalación', firstrun: 'Primer arranque', mundo: 'Mundo' };
let curView = null;
C.on('view', ({ view }) => {
  $('[data-region="center"]').dataset.title = VIEW_TITLE[view] ?? view;
  if (view === curView) return;
  curView = view;
  sweepIn(wipe, $('#wipe'), $('[data-region="center"]').getBoundingClientRect());
  viewSwap(); bell(1);
});

/* ── diálogos, menús y avisos ── */
C.on('dialog', ({ open, dlg }) => { if (open) { dialogIn(dlg); bell(1); } });
C.on('menu', ({ open, el }) => { if (open && el) deal($$('[role^="menuitem"]', el), { each: 24, ms: 200 }); });
C.on('toast', ({ el }) => { if (el) stamp(el); bell(1); });
C.on('conn', ({ conn }) => { if (conn !== 'ok') bubbleSay($('#bubble'), conn === 'down' ? 'sin cuerda…' : 'cuerda vieja'); });

/* ── repintados: lo nuevo del feed se sella; el inspector se reparte ── */
let feedN = 0;
C.on('render', ({ part }) => {
  if (part === 'feed') {
    const kids = $$('[data-role="col"] > *');
    if (feedN && kids.length > feedN) kids.slice(feedN).forEach((el) => stamp(el));
    feedN = kids.length;
  }
  if (part === 'side') deal($$('[data-role="side-body"] [data-role="card"]'), { each: 50, ms: 260 });
});

/* ── acciones del contrato que la piel acompaña ── */
const ACT = {
  'ship.go': () => openLaunch(),
  'session.select': () => bell(1),
  'perm.allow': () => bell(1),
  'perm.deny': () => bell(2),
  'composer.send': () => bell(1),
};
C.on('act', ({ act, arg }) => {
  if (act !== 'ship.go' && !$('#launch').hidden) closeLaunch();
  ACT[act]?.(arg);
});
document.addEventListener('pointerdown', (e) => { const r = e.target.closest('[data-region]'); if (r && ['tree', 'center', 'side'].includes(r.dataset.region)) app.dataset.focus = r.dataset.region; });

/* ── engranaje atascado: el botón de registro abre la pestaña Registro del inspector ── */
$('[data-skin="log"]').addEventListener('click', openLog);
function openLog() {
  if (app.dataset.side === 'off') $('[data-act="panel.toggle"]')?.click();
  $('[data-region="side"] [data-tab="registro"]')?.click();
}

/* ── teclas propias: solo con el engranaje atascado ── */
addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || app.dataset.st !== 'error' || app.dataset.view !== 'chat') return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (k === 'r') retry(); else if (k === 'l') openLog(); else if (k === 'a') $('[data-skin="help"]')?.click();
});

/* ── Ship it: un juguete de cuerda rueda, salta la rampa y planta la bandera ── */
const PHASE = [[0, 'dando cuerda…'], [1, 'verificando build…'], [3, 'suelta la llave'], [4.5, 'salto de rampa'], [8, 'deploy ok · en producción']];
const COUNT = [[0, 'T-3'], [1, 'T-2'], [2, 'T-1'], [3, 'T-0'], [4.5, '¡Ya!']];
let launchRaf = 0, shownPhase = -1, shownCount = -1;
function openLaunch() {
  $('#launch').hidden = false; shownPhase = shownCount = -1; launchScene.start();
  bell(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
}
function closeLaunch() { $('#launch').hidden = true; launchScene.stop(); cancelAnimationFrame(launchRaf); }
$('#launch-x').addEventListener('click', closeLaunch);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#launch').hidden) { e.preventDefault(); closeLaunch(); } });
function launchHud() {
  if ($('#launch').hidden) return;
  const t = launchScene.time();
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  if (pi !== shownPhase) { shownPhase = pi; type($('#launch-t'), PHASE[pi][1], 500); if (pi === PHASE.length - 1) bell(4); }
  launchRaf = requestAnimationFrame(launchHud);
}

/* ── barra de estado: reloj, latencia y pulso de tokens ── */
const sparkData = Array.from({ length: 14 }, () => Math.random());
const sparkEl = $('#spark-s');
sparkEl.replaceChildren(...sparkData.map(() => document.createElement('i')));
const paintSpark = () => $$('i', sparkEl).forEach((b, i) => { b.style.transform = `scaleY(${(Math.round(Math.max(0.08, sparkData[i]) * 8) / 8).toFixed(3)})`; });
paintSpark();
setInterval(() => {
  if (!calm()) { sparkData.shift(); sparkData.push(app.dataset.st === 'trabajando' ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); paintSpark(); }
}, 520);
const tickClock = () => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); };
setInterval(tickClock, 1000); tickClock();

/* ── arranque: la consola se da cuerda y escribe su diagnóstico ── */
const BOOT = ['MANIVELA OS 1.0', 'dando cuerda ........ ok', 'tintas ............... 2', 'agentes .............. claude · codex · cursor', 'sesiones ............. 7 abiertas'];
function bootSeq() {
  const el = $('#boot'), pre = $('#boot-text'); el.classList.add('on'); pre.textContent = '';
  let i = 0, done = false;
  const end = () => { if (done) return; done = true; clearInterval(iv); el.classList.remove('on'); removeEventListener('keydown', end); powerOn(); bell(1); };
  const iv = setInterval(() => { pre.textContent += (i ? '\n' : '') + (BOOT[i] ?? ''); if (++i > BOOT.length) setTimeout(end, 250); }, 170);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── ancho: por debajo de 1100 px la ventana pasa sola a cajones (el mismo control «Ancho» del prototipo) ── */
const narrowMq = matchMedia('(max-width: 1100px)');
const syncNarrow = () => $(`[data-ctl="narrow"] [data-v="${narrowMq.matches ? 'on' : 'off'}"]`)?.click();
narrowMq.addEventListener('change', syncNarrow);

/* ── inicio ── */
if (narrowMq.matches) syncNarrow();
skinMascotSelect();
onState({ st: app.dataset.st });
if (!calm() && !new URLSearchParams(location.search).has('noboot')) bootSeq();
