/* Piel TUI del revamp. La lógica funcional vive en ../revamp-ui/contrato.js (se engancha por data-*); aquí solo queda lo propio de la piel:
   capa de celdas (three.js), mascota de celdas, glifos braille de estado, pánico estilo Rust, Ship it en celdas, campana de terminal y arranque.
   Teclas propias (únicas, documentadas aquí): R / L / A en estado «error» (reintentar, ver registro, pedir ayuda; no actúan con diálogo abierto ni escribiendo)
   y Esc para cerrar Ship it o el menú de mascota. Sustituyen a las de la versión anterior (Ctrl N, 1–5, Ctrl `, Y/N, Ctrl P), que el contrato ya cubre. */
import { createScreen } from './screen.js';
import { createErrorScene, createLaunchScene } from './scenes.js';
import { mountMascot, MASCOTS, MOOD_LABEL } from './mascots.js';
import { calm } from './motion.config.js';
import { scramble, staggerIn, pop, powerOn, viewSwap, permitIn, errorBurst, alertTo, say as bubbleSay, slam } from './fx.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const CT = window.Contrato;
const motion = { level: 'full', sound: false };

/* ── capa de celdas (three.js; en sesión automatizada o sin WebGL queda solo el CSS) y escenas ASCII ── */
const screen = navigator.webdriver ? null : createScreen(win);
const errScene = createErrorScene($('#err-cv'));
const launchScene = createLaunchScene($('#launch-cv'));
const BUBBLE = { running: 'compilando…', waiting: '¿permiso?', idle: 'zzz…', error: 'panic!' };
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const STATE_LABEL = { trabajando: 'TRABAJANDO', permiso: 'PERMISO', plan: 'PLAN', pregunta: 'PREGUNTA', vacio: 'LISTA', terminada: 'TERMINADA', error: 'ERROR', desconectado: 'SIN SERVICIO' };
const VIEW_TITLE = { chat: 'Chat', conv: 'Historial', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca', ajustes: 'Ajustes', apariencia: 'Apariencia', permisos: 'Permisos', instalacion: 'Instalación', firstrun: 'Primer arranque', mundo: 'Mundo' };
let mascotKind = 'terminal', curSt = null;

/* ── controles propios de la barra del prototipo (cursor de celda, rejilla) ── */
for (const grp of $$('[data-skinctl]')) {
  grp.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    document.body.dataset[grp.dataset.skinctl] = b.dataset.v;
    for (const x of $$('button', grp)) x.setAttribute('aria-pressed', String(x === b));
  });
}

/* ── piel activa: el contrato arranca en «unix»; esta es la piel tui ── */
CT.acts['ap.skin']('tui');

/* ── movimiento: el contrato lo deja en #app[data-motion]; la piel lo refleja en body y en la mascota ── */
function mirrorMotion() {
  const m = app.dataset.motion || 'full';
  document.body.dataset.motion = m; motion.level = m;
}
new MutationObserver(mirrorMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
mirrorMotion();

/* ── campana de terminal ── */
function bell(n = 1) {
  if (!motion.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.11;
    o.type = 'square'; o.frequency.value = 880; v.gain.setValueAtTime(0.03, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.1);
  }
}

/* ── mascota global (rail) y grande (estado vacío) ── */
const mood = () => MOOD[app.dataset.st] ?? 'idle';
const describe = (m, k) => `Mascota ${MASCOTS[k].label}: ${MOOD_LABEL[m]}`;
const mascotOpts = (size, hit) => ({ size, hit, mood, kind: () => mascotKind, level: () => motion.level, onMood: (m, k) => hit.setAttribute('aria-label', describe(m, k)) });
mountMascot($('#mascot-cv'), mascotOpts('small', $('#mascot')));
mountMascot($('#big-mascot'), mascotOpts('big', $('#big-btn')));
const KINDS = ['terminal', 'owl', 'cassette'];
function setKind(k) {
  mascotKind = k; bell(1);
  for (const b of $$('#look-menu [data-k]')) b.setAttribute('aria-pressed', String(b.dataset.k === k));
}
$('#mascot').addEventListener('dblclick', () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]));
for (const b of $$('#look-menu [data-k]')) b.addEventListener('click', () => setKind(b.dataset.k));
const lookMenu = $('#look-menu');
$('[data-skin="look"]').addEventListener('click', () => { lookMenu.hidden = !lookMenu.hidden; });
$('#snd').addEventListener('change', (e) => { motion.sound = e.target.checked; bell(2); });

/* ── glifos de estado animados (forma + movimiento, no solo color) ── */
const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const GLYPH = { wait: '◆', err: '✖', failed: '✖', pending: '○' };
let spinN = 0;
setInterval(() => {
  spinN = document.body.dataset.motion === 'none' ? 0 : spinN + 1;
  for (const el of $$('i[data-role="st"]')) {
    const s = el.dataset.status;
    const g = s === 'busy' || s === 'running' ? SPIN[spinN % SPIN.length] : GLYPH[s] ?? '●';
    if (el.textContent !== g) el.textContent = g;
  }
}, 100);

/* ── sparkline de la barra de estado (tokens/s) ── */
const TICKS = '▁▂▃▄▅▆▇█';
const sparkData = Array.from({ length: 14 }, () => Math.random());
function paintSpark() { $('#spark-s').textContent = sparkData.map((v) => TICKS[Math.min(7, Math.floor(v * 8))]).join(''); }
paintSpark();
setInterval(() => {
  const busy = app.dataset.st === 'trabajando';
  sparkData.shift(); sparkData.push(busy ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); paintSpark();
}, 420);

/* ── error: pánico al estilo Rust con esquirlas ASCII ── */
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnote: la sesión conserva su contexto;\nnote: reintentar reanuda desde el último paso.";
function showLog() {
  if (app.dataset.side === 'off') CT.acts['panel.toggle']?.();
  $('[data-slot="side-head"] [data-tab="registro"]')?.click();
}
$('[data-skin="log"]').addEventListener('click', showLog);
$('[data-skin="retry"]').addEventListener('click', () => { errScene.repair(); bell(1); });

/* ── estado global: chevron de modo, mascota, alarma de bordes y pánico ── */
function onState() {
  const st = app.dataset.st;
  $('#mode').textContent = STATE_LABEL[st] ?? st.toUpperCase();
  if (st === curSt) return;
  const prev = curSt; curSt = st;
  errScene.setActive(st === 'error'); alertTo(screen, st === 'error' ? 1 : 0);
  if (prev === null) return;
  screen?.pulse(260); screen?.wipe($('[data-region="center"]').getBoundingClientRect(), 380); pop($('#mascot'));
  bubbleSay($('#bubble'), BUBBLE[mood()]);
  requestAnimationFrame(() => {
    staggerIn('[data-role="col"] > *', { each: 50, ms: 320 });
    if (st === 'permiso') permitIn($('[data-role="perm"]'));
  });
  if (st === 'error') {
    $('[data-role="feed"]').scrollTop = 0;
    errorBurst(app, win, screen); bell(3);
    scramble($('#err-code'), 'exit 1 · 0x7F', 520); scramble($('#err-log'), ERR_LOG, 1200);
    setTimeout(() => errScene.crash(), 380);
  }
}
CT.on('state', onState);
CT.on('render', (d) => { if (d.part === 'feed') screen?.pulse(160); });
CT.on('dialog', (d) => { if (d.open) { screen?.pulse(200); bell(1); } });
CT.on('toast', () => bell(1));

/* ── centro: el título del bloque sigue a la vista y el contenido se repinta celda a celda ── */
let firstView = true;
CT.on('view', ({ view }) => {
  closeLaunch();
  $('[data-region="center"]').dataset.title = VIEW_TITLE[view] ?? view;
  if (firstView) { firstView = false; return; }
  viewSwap(screen); bell(1);
});

/* ── Ship it: lanzamiento en celdas; el contrato corre el dock y la piel pone el espectáculo ── */
const PHASE = [[0, 'preparando…'], [1, 'verificando build…'], [3, 'ignición'], [4.5, 'despegue'], [8, 'deploy ok · en producción']];
const COUNT = [[0, 'T-3'], [1, 'T-2'], [2, 'T-1'], [3, 'T-0'], [4.5, '▲']];
let launchRaf = 0, shownPhase = -1, shownCount = -1;
function openLaunch() {
  $('#launch').hidden = false; shownPhase = shownCount = -1; screen?.pulse(300); launchScene.start();
  bell(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
}
function closeLaunch() {
  if ($('#launch').hidden) return;
  $('#launch').hidden = true; launchScene.stop(); cancelAnimationFrame(launchRaf);
}
function launchHud() {
  const t = launchScene.time();
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  if (pi !== shownPhase) { shownPhase = pi; scramble($('#launch-t'), PHASE[pi][1], 500); if (pi === PHASE.length - 1) bell(4); }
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

/* ── arranque: compilación y primer fotograma repintado celda a celda (omitido con movimiento reducido) ── */
const BOOT = [
  '<span class="ok">   Compiling</span> deskpilot-core v0.9.2', '<span class="ok">   Compiling</span> deskpilot-ui v0.9.2', '<span class="ok">   Compiling</span> agent-bridge v0.4.0',
  '<span class="ok">    Finished</span> release [optimized] target(s) in 1.84s', '<span class="hl">     Running</span> `deskpilot-tui`', '',
  'agentes ....... claude  codex  cursor', 'sesiones ...... 7 cargadas', 'terminal ...... truecolor · 8 pasos por celda', '',
];
function bootSeq() {
  const el = $('#boot'), pre = $('#boot-text'); el.classList.add('on'); pre.innerHTML = '';
  let i = 0, done = false;
  const end = () => { if (done) return; done = true; clearInterval(iv); el.classList.remove('on'); removeEventListener('keydown', end); powerOn(app, screen); bell(1); };
  const iv = setInterval(() => { pre.innerHTML += (i ? '\n' : '') + (BOOT[i] ?? ''); if (++i > BOOT.length) setTimeout(end, 350); }, 170);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/** Con una ventana estrecha la rejilla pasa sola al modo de cajones: pulsa el selector de ancho del contrato, no escribe estado propio. */
const NARROW_MQ = matchMedia('(max-width: 1100px)');
const followWidth = () => { const want = NARROW_MQ.matches ? 'on' : 'off'; if (app.dataset.narrow !== want) $(`[data-ctl="narrow"] [data-v="${want}"]`)?.click(); };
NARROW_MQ.addEventListener('change', followWidth);
followWidth();
onState();
$('[data-region="center"]').dataset.title = VIEW_TITLE[app.dataset.view] ?? 'Chat';
if (!calm()) bootSeq();
