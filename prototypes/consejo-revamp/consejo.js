/* Piel Consejo Municipal sobre el contrato funcional: aporta solo lo propio (diario con titular y ticker por estado, ciudad isométrica que crece y se incendia, asesores, Ship it como edición extraordinaria, arranque tipo Windows 3.1). Toda la lógica la hace ../revamp-ui/contrato.js; aquí se escucha con Contrato.on. Animación con anime.js vía fx.js; tiempos en motion.config.js. */
import { applyCssTokens, calm } from './motion.config.js';
import { drawMascot, setMood, react, armMascots, KINDS } from './mascots.js';
import { dropIn, pop, windowIn, setHeadline, quake, mend, say as bubbleSay, slam, bootBar, createLaunch } from './fx.js';
import { createCity } from './city.js';
import { animate } from 'anime';

const C = window.Contrato;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const opts = { sound: false };

/** Ánimo del asesor por estado de sesión. */
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', desconectado: 'idle', error: 'error' };
/** Escena de la ciudad por estado (la ciudad solo conoce cuatro climas). */
const CITY = { trabajando: 'trabajando', permiso: 'permiso', plan: 'permiso', pregunta: 'permiso', vacio: 'vacio', terminada: 'vacio', desconectado: 'vacio', error: 'error' };
const BUBBLE = { running: 'Las obras avanzan, señores.', waiting: 'Falta su firma en la licencia.', idle: 'Ciudad tranquila. Zzz…', error: '¡Fuego en el sector 7!' };
const STATE_LABEL = { trabajando: 'TRABAJANDO', permiso: 'PERMISO', plan: 'PLAN', pregunta: 'PREGUNTA', vacio: 'LISTA', terminada: 'TERMINADA', desconectado: 'SIN SEÑAL', error: 'ERROR' };
const HEAD = {
  trabajando: 'OBRAS EN MARCHA: CUATRO CUADRILLAS AL TAJO',
  permiso: 'EL CONCEJO ESPERA SU FIRMA PARA LA LICENCIA DE OBRA',
  plan: 'PROYECTO DE ORDENANZA SOBRE LA MESA: AGUARDA SU APROBACIÓN',
  pregunta: 'EL ALCALDE ABRE TURNO DE PREGUNTAS AL PÚBLICO',
  vacio: 'CIUDAD EN CALMA: NO HAY OBRAS PENDIENTES',
  terminada: 'OBRA ENTREGADA: EL CONCEJO DA POR CERRADA LA SESIÓN',
  desconectado: 'SIN SEÑAL: EL TELÉGRAFO MUNICIPAL ESTÁ CAÍDO',
  error: '¡DESASTRE! INCENDIO EN EL SECTOR 7',
};
const TICKER = {
  trabajando: 'Cuatro subagentes trabajan en el ensanche · El contexto marca 42 % · Sube la actividad en edición de estilos · Se avista una grúa sobre App.svelte · ',
  permiso: 'Bash pide licencia para ejecutar npm run build · El alcalde no firmará solo · Dos sesiones aguardan en la sala de espera · ',
  plan: 'Siete pasos de obra en el orden del día · El concejo pide revisar la hoja de ruta antes de abrir zanjas · ',
  pregunta: 'Tres preguntas aguardan respuesta del vecino · La sesión queda en pausa hasta que se conteste · ',
  vacio: 'Sin obras en curso · Pronóstico: despejado · Se recomienda abrir una sesión nueva o retomar CONTINUA · ',
  terminada: 'Entrega firmada y archivada · Los operarios regresan a la cuadra · Se felicita a la cuadrilla · ',
  desconectado: 'El servicio local no responde · Se muestra la copia del archivo municipal · Reintente cuando vuelva la línea · ',
  error: 'ÚLTIMA HORA: la migración de pedidos devuelve exit 1 · Los bomberos del reintento están en camino · Se pide calma · ',
};
const VIEW_TITLE = { chat: 'Chat', conv: 'Historial', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca', ajustes: 'Ajustes', apariencia: 'Apariencia', permisos: 'Permisos', instalacion: 'Instalación', firstrun: 'Primer arranque', mundo: 'Modo Mundo' };
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto.\nR reconstruir · L registro · A reiniciar";
let mascotKind = KINDS[0];
let curSt = app.dataset.st;
applyCssTokens();

/** Refleja `data-motion` del contrato en el body (los estilos de reducción cuelgan de ahí). */
function mirrorMotion() { document.body.dataset.motion = app.dataset.motion || 'full'; }
new MutationObserver(mirrorMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
mirrorMotion();

/* ── ciudad del diario ── */
const city = createCity($('#city-cv'), { w: 190, h: 75 });
city.start();

/* ── sonido: campana corta ── */
function bell(n = 1) {
  if (!opts.sound || calm()) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.12;
    o.type = 'triangle'; o.frequency.value = 660; v.gain.setValueAtTime(0.05, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.3);
  }
}

/* ── asesores ── */
const mood = () => MOOD[curSt];
function paintMascots() {
  for (const h of $$('#mascot-cv, .mx')) drawMascot(h, mascotKind, h.id === 'mascot-cv' ? 'sm' : 'lg');
  setMood(mood());
}
/** Cambia la figura del asesor y sincroniza el selector de mascota del contrato. */
function setKind(kd) {
  if (!KINDS.includes(kd)) return;
  mascotKind = kd; paintMascots(); bell(1); react($('#mascot-cv svg'));
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = kd;
}
$('#mascot').addEventListener('click', () => { setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]); });
$('#mascot').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#mascot').click(); } });

/** El selector de mascota del contrato ofrece las figuras de esta piel. */
function skinMascotSelect() {
  const sel = $('select[data-onchange="ap.mascot"]');
  if (!sel || sel.dataset.skinned) return;
  sel.dataset.skinned = '1';
  sel.replaceChildren(...KINDS.map((k) => Object.assign(document.createElement('option'), { value: k, textContent: k[0].toUpperCase() + k.slice(1) })));
  sel.value = mascotKind;
}

/* ── diario: titular y ticker según estado ── */
function paintNews(st, animated) {
  const hl = $('#headline');
  if (animated) setHeadline(hl, HEAD[st]); else hl.textContent = HEAD[st];
  $('#tick-t').textContent = TICKER[st].repeat(2);
}

/* ── pantalla de error: asesor, código y registro dentro del banner del contrato ── */
let errTimer = 0;
function typeErr() {
  clearInterval(errTimer);
  const log = $('.err-log'); if (!log) return;
  let i = 0; log.textContent = '';
  errTimer = setInterval(() => { log.textContent = ERR_LOG.slice(0, calm() ? ERR_LOG.length : (i += 6)); if (calm() || i >= ERR_LOG.length) clearInterval(errTimer); }, 22);
}
/** Adorna lo que el contrato pinta en el feed (permiso como licencia de obra, banner de error como alerta del concejo). Idempotente. */
function decorateFeed() {
  const perm = $('[data-role="perm"] > header b'); if (perm) perm.textContent = 'Licencia de obra';
  const plan = $('[data-role="plan"] > header b'); if (plan) plan.textContent = 'Proyecto de ordenanza';
  const ban = $('[data-role="col"] [data-role="banner"][data-tone="error"]');
  if (ban && !ban.querySelector('.mx')) {
    const mx = Object.assign(document.createElement('div'), { className: 'mx', ariaHidden: 'true' });
    const code = Object.assign(document.createElement('b'), { className: 'code', textContent: 'INCENDIO EN EL SECTOR 7 · exit 1 · 0x7F' });
    const log = Object.assign(document.createElement('pre'), { className: 'err-log' });
    ban.prepend(mx, code); ban.querySelector('[data-role="actions"]')?.before(log);
    drawMascot(mx, mascotKind, 'lg'); setMood(mood());
  }
}

/* ── cambio de estado de la sesión ── */
function onState({ st }) {
  const prev = curSt;
  $('#mode').textContent = STATE_LABEL[st];
  if (prev === st) return;
  curSt = st; setMood(MOOD[st]);
  pop($('#mascot')); bubbleSay($('#bubble'), BUBBLE[MOOD[st]]);
  paintNews(st, true); city.setState(CITY[st]);
  dropIn('[data-role="col"] > *:not([hidden]), [data-role="empty"] > *', { each: 40, ms: 200 });
  if (st === 'permiso') windowIn($('[data-role="perm"]'));
  if (st === 'plan') windowIn($('[data-role="plan"]'));
  if (st === 'error') { quake(win, $('.quake-flash')); typeErr(); bell(3); } else if (prev === 'error') mend($('.quake-flash'));
}

/* ── vistas ── */
function onView({ view }) {
  $('#center-title').textContent = VIEW_TITLE[view] ?? view;
  const body = $(`[data-view="${view}"]`);
  if (body && view !== 'chat') dropIn([...body.children], { each: 40, ms: 220 });
  bell(1);
}
function onDialog({ open, dlg }) { if (open) { windowIn(dlg); bell(1); } }
function onMenu({ open, el }) { if (open) windowIn(el); }

/* ── Ship it: edición extraordinaria ── */
const launch = createLaunch($('#launch'));
const PHASE = [[0, 'preparando la ceremonia…'], [1, 'colocando la cinta…'], [2, 'verificando build…'], [3.2, 'corte de cinta'], [5, 'deploy ok · en producción']];
const COUNT = [[0, '3'], [1, '2'], [2, '1'], [3.2, '¡YA!']];
let launchRaf = 0, shownPhase = -1, shownCount = -1, launchTimer = 0;
function openLaunch() {
  $('#launch').hidden = false; shownPhase = shownCount = -1; launch.start();
  bell(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
  clearTimeout(launchTimer); launchTimer = setTimeout(closeLaunch, calm() ? 4000 : 12000);
}
function closeLaunch() { if ($('#launch').hidden) return; $('#launch').hidden = true; launch.stop(); cancelAnimationFrame(launchRaf); clearTimeout(launchTimer); }
$('#launch-x').addEventListener('click', closeLaunch);
function launchHud() {
  const t = launch.time();
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  if (pi !== shownPhase) { shownPhase = pi; $('#launch-t').textContent = PHASE[pi][1]; if (pi === PHASE.length - 1) bell(4); }
  if (!$('#launch').hidden) launchRaf = requestAnimationFrame(launchHud);
}

/* ── eventos del contrato ── */
const ACT = {
  'ship.go': openLaunch,
  'ap.mascot': (arg) => setKind(arg),
  'ap.sound': (arg) => { opts.sound = !!arg; bell(2); },
  'session.select': () => bell(1),
  'perm.allow': () => bell(1),
  'perm.deny': () => bell(2),
};
C.on('act', ({ act, arg }) => ACT[act]?.(arg));
C.on('view', onView);
C.on('state', onState);
C.on('dialog', onDialog);
C.on('menu', onMenu);
C.on('toast', ({ el }) => { if (el) windowIn(el); });
C.on('conn', ({ conn }) => { if (conn !== 'ok') bubbleSay($('#bubble'), conn === 'down' ? 'Sin conexión: el telégrafo no responde.' : 'Servicio antiguo: faltan funciones.'); });
const rendered = new Set();
C.on('render', ({ part }) => {
  if (part === 'feed') decorateFeed();
  if (part === 'apariencia' || part === 'side') skinMascotSelect();
  if (rendered.has(part)) return;
  rendered.add(part);
  if (part === 'side') dropIn($$('[data-role="side-body"] [data-role="card"]'), { each: 50, ms: 220 });
  if (part === 'tree') dropIn($$('[data-slot="tree-body"] [data-role="row"]').slice(0, 14), { each: 22, ms: 200 });
});
document.addEventListener('pointerdown', (e) => { const r = e.target.closest('[data-region]'); if (r && ['tree', 'center', 'side'].includes(r.dataset.region)) app.dataset.focus = r.dataset.region; });
$('#drawer-bg').addEventListener('click', () => C.acts[app.dataset.drawer === 'side' ? 'panel.toggle' : 'tree.toggle']?.());
new MutationObserver(() => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && app.dataset.drawer); }).observe(app, { attributes: true, attributeFilter: ['data-drawer', 'data-narrow'] });

/* Viewport angosto: el modo estrecho del contrato (paneles como cajón) se activa solo y refleja el selector de ancho. */
const narrowMq = matchMedia('(max-width: 1100px)');
function syncNarrow() {
  const v = narrowMq.matches ? 'on' : 'off';
  if (app.dataset.narrow === v) return;
  app.dataset.narrow = v; app.dataset.drawer = '';
  $$('[data-ctl="narrow"] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
}
narrowMq.addEventListener('change', syncNarrow);
if (narrowMq.matches) syncNarrow();

/* ── teclas propias: solo en error (R reconstruir, L registro, A reiniciar) y Esc para cerrar la edición extraordinaria ── */
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#launch').hidden) { closeLaunch(); return; }
  if (curSt !== 'error' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (k === 'r') C.acts['feed.retry']?.();
  else if (k === 'l') $('[data-tab="registro"]')?.click();
  else if (k === 'a') C.acts['chat.restart']?.();
});

/* ── reloj ── */
const tickClock = () => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); };
tickClock(); setInterval(tickClock, 1000);

/* ── arranque: ventana de carga tipo Windows 3.1 ── */
function bootSeq() {
  const el = $('#boot'); el.classList.add('on'); el.style.opacity = 1;
  let done = false, cancel = () => {};
  const end = () => {
    if (done) return; done = true; cancel(); removeEventListener('keydown', end);
    const off = () => { el.classList.remove('on'); dropIn('[data-region]', { each: 70, ms: 260 }); bell(1); };
    if (calm()) { off(); return; }
    animate(el, { opacity: [1, 0], duration: 260, onComplete: off });
  };
  cancel = bootBar($('#boot-bar'), $('#boot-l'), () => setTimeout(end, calm() ? 0 : 400));
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── arranque de la piel ── */
C.acts['ap.skin']?.('consejo');
decorateFeed(); skinMascotSelect();
paintNews(curSt, false); $('#mode').textContent = STATE_LABEL[curSt]; city.setState(CITY[curSt]);
paintMascots(); armMascots();
if (!calm() && !new URLSearchParams(location.search).has('noboot')) bootSeq();
