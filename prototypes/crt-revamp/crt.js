/* Piel CRT del revamp. La lógica funcional vive en ../revamp-ui/contrato.js (se engancha por data-*); aquí solo queda lo propio de la piel:
   iconos de píxel, mascotas, glifos animados de estado, invaders en el swarm, pánico de error, Ship it, arranque BIOS y efectos del tubo.
   Teclas propias (únicas, documentadas aquí): R / L / A en estado «error» (reintentar, ver registro, pedir ayuda; no actúan con diálogo abierto ni escribiendo) y Esc para cerrar Ship it o el menú de mascota. */
import { C, motion, setAccents, anim, icon, ICONS, paint, INVADER, beep } from './sprites.js';
import { createMascot } from './mascots.js';
import { createScreen } from './screen.js';
import { createErrorScene, createLaunchScene } from './scenes.js';
import { calm } from './motion.config.js';
import { scramble, staggerIn, powerOn, viewSwap, permitIn, errorBurst, alertTo, say as bubbleSay, slam } from './fx.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), tube = $('#tube');
const CT = window.Contrato;

/* ── tubo: overlay three.js (si no hay WebGL, o la sesión está automatizada, se queda el de CSS) ── */
const screen = navigator.webdriver ? null : createScreen(tube);
if (screen) document.body.classList.add('gl');
const errScene = createErrorScene($('#err-cv'));
const launchScene = createLaunchScene($('#launch-cv'));
const syncFx = () => {
  if (!screen) return;
  screen.uniforms.scan.value = document.body.dataset.scan === 'on' ? 1 : 0;
  screen.uniforms.roll.value = document.body.dataset.roll === 'on' ? 1 : 0;
};
Object.assign(document.body.dataset, { scan: 'on', roll: 'off', accents: 'on', motion: app.dataset.motion || 'full' });
syncFx();

/* ── iconos de 12×12 del rail que la paleta base no trae ── */
ICONS.hist = ['............', '....1111....', '..11....11..', '.1...1....1.', '.1...1....1.', '.1...1111.1.', '.1........1.', '.1........1.', '..11....11..', '....1111....', '............', '............'];
ICONS.cmd = ['............', '.11......11.', '.1.1111.1.1.', '..1....1..1.', '..1....1....', '..1....1....', '..1....1....', '.1.1111.1.1.', '.11......11.', '............', '............', '............'];
ICONS.ses = ['............', '.11.........', '.11.111111..', '............', '...1111111..', '............', '.11.........', '.11.111111..', '............', '...1111111..', '............', '............'];
for (const cv of $$('canvas[data-ic]')) icon(cv, cv.dataset.ic, C.fg);

/* ── controles propios de la barra del prototipo (scanlines, roll bar, acentos) ── */
for (const grp of $$('[data-skinctl]')) {
  grp.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const key = grp.dataset.skinctl;
    document.body.dataset[key] = b.dataset.v;
    if (key === 'accents') setAccents(b.dataset.v === 'on');
    for (const x of $$('button', grp)) x.setAttribute('aria-pressed', String(x === b));
    syncFx();
  });
}

/* ── piel activa: el contrato arranca en «unix»; esta es la piel crt ── */
CT.acts['ap.skin']('crt');

/* ── movimiento: el contrato lo deja en #app[data-motion]; la piel lo refleja en body y en los sprites ── */
function mirrorMotion() {
  const m = app.dataset.motion || 'full';
  document.body.dataset.motion = m; motion.level = m;
}
new MutationObserver(mirrorMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
mirrorMotion();

/* ── estado global: mascotas, alarma del tubo y pánico ── */
const BUBBLE = { running: 'pensando…', waiting: '¿puedo?', idle: 'zzz…', error: '¡ups!' };
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const KINDS = ['terminal', 'owl', 'cassette'];
let mascotKind = 'terminal', curSt = null;
const mood = () => MOOD[app.dataset.st] ?? 'idle';
const mascots = [createMascot($('#mascot-cv'), { size: 'sm', kind: mascotKind, state: mood() }), createMascot($('#big-mascot'), { size: 'lg', kind: mascotKind, state: mood() })];

const ERR_LOG = '*** FALLO DE PROTECCIÓN GENERAL ***\nmódulo ...... migrate_pedidos.sql\nsalida ...... exit 1 · segmento 0x7F\nreintentos .. 3 de 3 agotados\n\n> la sesión conserva su contexto;\n> reintentar reanuda desde el último paso.';
function onState() {
  const st = app.dataset.st;
  if (st === curSt) return;
  const prev = curSt; curSt = st;
  errScene.setActive(st === 'error'); alertTo(screen, st === 'error' ? 1 : 0);
  mascots.forEach((m) => m.setState(mood()));
  if (prev === null) return;
  screen?.pulse(220);
  bubbleSay($('#bubble'), BUBBLE[mood()]);
  requestAnimationFrame(() => {
    staggerIn('[data-role="col"] > *', { from: 12, axis: 'translateY', each: 55, ms: 460 });
    if (st === 'permiso') permitIn($('[data-role="perm"]'));
  });
  if (st === 'error') {
    $('[data-role="feed"]').scrollTop = 0;
    errorBurst(app, tube, screen); beep([220, 160, 110]);
    scramble($('#err-code'), 'FATAL 0x7F', 600); scramble($('#err-log'), ERR_LOG, 1400);
    setTimeout(() => errScene.crash(), 420);
  }
}
CT.on('state', onState);

/* ── pánico: «ver registro» abre la pestaña Registro del inspector ── */
function showLog() {
  if (app.dataset.side === 'off') CT.acts['panel.toggle']?.();
  $('[data-slot="side-head"] [data-tab="registro"]')?.click();
}
$('[data-skin="log"]').addEventListener('click', showLog);
$('[data-skin="retry"]').addEventListener('click', () => beep([440, 660, 880]));

/* ── glifos de estado animados (forma + movimiento, no solo color) ── */
const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const GLYPH = { wait: '◆', idle: '■', err: '✖' };
let spinN = 0;
setInterval(() => {
  spinN = document.body.dataset.motion === 'none' ? 0 : spinN + 1;
  for (const el of $$('i[data-role="st"]')) {
    if (el.querySelector('canvas')) continue;
    const s = el.dataset.status;
    const g = s === 'busy' ? SPIN[spinN % SPIN.length] : GLYPH[s] ?? '·';
    if (el.textContent !== g) el.textContent = g;
  }
}, 110);

/* ── subagentes: un invader por fila del swarm, marchan mientras trabajan ── */
function decorateSwarm() {
  $$('[data-role="swarm"] i[data-role="st"]').forEach((el, n) => {
    if (el.querySelector('canvas')) return;
    const done = el.dataset.status !== 'busy';
    const cv = Object.assign(document.createElement('canvas'), { width: 8, height: 6, className: 'inv' });
    el.replaceChildren(cv);
    anim(cv, (g, t) => paint(g, INVADER[done ? 0 : t % 2], 0, 0, { 1: done ? C.mid : C.fg }), 3 + (n % 3));
  });
}
CT.on('render', (d) => { if (d.part === 'swarm') decorateSwarm(); });
decorateSwarm();

/* ── mascota: clic en el rail cambia de tipo; el menú «mascota y sonido» lo fija ── */
function setKind(k) {
  mascotKind = k; mascots.forEach((m) => m.setKind(k));
  for (const b of $$('#look-menu [data-k]')) b.setAttribute('aria-pressed', String(b.dataset.k === k));
  beep([660, 880]);
}
$('#mascot').addEventListener('click', () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]));
for (const b of $$('#look-menu [data-k]')) b.addEventListener('click', () => setKind(b.dataset.k));
const lookMenu = $('#look-menu');
$('[data-skin="look"]').addEventListener('click', () => { lookMenu.hidden = !lookMenu.hidden; });
$('#snd').addEventListener('change', (e) => { motion.sound = e.target.checked; beep([440, 660, 880], 0.09, true); });

/* ── degauss al cambiar de vista ── */
let firstView = true;
CT.on('view', () => {
  closeLaunch();
  if (firstView) { firstView = false; return; }
  viewSwap(app, screen);
});

/* ── Ship it: lanzamiento pixelart; el contrato corre el dock y la piel pone el espectáculo ── */
const PHASE = [[0, 'PREPARANDO…'], [1, 'VERIFICANDO BUILD…'], [3, 'IGNICIÓN'], [4.5, 'DESPEGUE'], [8, 'DEPLOY OK · EN PRODUCCIÓN']];
const COUNT = [[0, 'T-3'], [1, 'T-2'], [2, 'T-1'], [3, 'T-0'], [4.5, '▲']];
let launchRaf = 0, shownPhase = -1, shownCount = -1;
function openLaunch() {
  $('#launch').hidden = false; shownPhase = shownCount = -1; screen?.pulse(300); launchScene.start();
  beep([220, 330, 440, 660, 880], 0.14); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
}
function closeLaunch() {
  if ($('#launch').hidden) return;
  $('#launch').hidden = true; launchScene.stop(); cancelAnimationFrame(launchRaf);
}
function launchHud() {
  const t = launchScene.time();
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  if (pi !== shownPhase) { shownPhase = pi; scramble($('#launch-t'), PHASE[pi][1], 500); if (pi === PHASE.length - 1) beep([660, 880, 1320, 1760], 0.12); }
  if (!$('#launch').hidden) launchRaf = requestAnimationFrame(launchHud);
}
CT.on('act', (d) => { if (d.act === 'ship.go') openLaunch(); });
$('#launch-x').addEventListener('click', closeLaunch);

/* ── teclas propias: R / L / A solo en estado «error»; Esc cierra Ship it o el menú de mascota ── */
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('#launch').hidden) closeLaunch(); else if (!lookMenu.hidden) lookMenu.hidden = true;
    return;
  }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]');
  if (typing || e.ctrlKey || e.metaKey || e.altKey || app.dataset.st !== 'error') return;
  const k = e.key.toLowerCase();
  if (k === 'r') $('[data-skin="retry"]').click();
  else if (k === 'l') $('[data-skin="log"]').click();
  else if (k === 'a') $('[data-skin="help"]').click();
});

/* ── reloj y latencia de la barra de estado ── */
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); }, 1000);

/* ── arranque BIOS (omitido con movimiento reducido; no intercepta el puntero) ── */
const BOOT = ['DESKPILOT BIOS v2.6  (C) 2026', '', 'MEMORIA .......... 640K OK', 'AGENTES ......... claude  codex  cursor', 'SESIONES ........ 7 cargadas', 'FOSFORO ......... P3 ÁMBAR · CALENTANDO', '', 'Cargando shell...'];
function bootSeq() {
  const el = $('#boot'), pre = $('#boot-text'); el.classList.add('on'); pre.textContent = '';
  let i = 0, done = false;
  const end = () => { if (done) return; done = true; clearInterval(iv); el.classList.remove('on'); removeEventListener('keydown', end); powerOn(app, screen); beep([330, 440, 660]); };
  const iv = setInterval(() => { pre.textContent += (i ? '\n' : '') + (BOOT[i] ?? ''); if (++i > BOOT.length) setTimeout(end, 500); }, 260);
  addEventListener('keydown', end, { once: true });
}
$('#replay').addEventListener('click', bootSeq);
onState();
if (!calm()) bootSeq();
