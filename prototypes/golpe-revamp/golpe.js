/* Capa de la piel Golpe de Teatro sobre el contrato funcional. La lógica, el enrutado, la paleta y los atajos son de ../revamp-ui/contrato.js; aquí solo vive lo propio de la piel: títulos de nota de rescate, mascotas (máscara, tarjeta y cuervo), cortinas diagonales entre vistas, golpe del error, Ship it con sello y confeti, globo de la mascota, sonido de gong y arranque. Se engancha con Contrato.on(...) y no toca el estado. Teclas propias: R (reintentar), L (registro) y A (pedir ayuda) solo en estado error, y Esc para cerrar Ship it. Animación con anime.js vía fx.js; tiempos en motion.config.js. */
import { animate } from 'anime';
import { applyCssTokens, calm, k, motion as M } from './motion.config.js';
import { drawMascot, setMood, KINDS } from './mascots.js';
import { ransom, cutIn, pop, wipe, permitIn, shatter, mend, say as bubbleSay, slam, dialogIn, menuIn, createLaunch } from './fx.js';

const C = window.Contrato;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const opts = { sound: false };

const BUBBLE = { running: '¡en escena!', waiting: '¿permiso?', idle: 'zzz…', error: '¡golpe!' };
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const KIND_LABEL = { mascara: 'Máscara', tarjeta: 'Tarjeta', cuervo: 'Cuervo' };
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: reintentar reanuda desde el último paso.";
const RANSOM_TARGETS = '[data-role="viewhead"] > h2, [data-role="dialog-head"] > h2';
let mascotKind = KINDS[0];
let curSt = app.dataset.st;
let errTimer = 0;
applyCssTokens();

/** Refleja el nivel de movimiento de la apariencia del contrato en <body>, donde lo leen calm() y k(). */
function mirrorMotion() { document.body.dataset.motion = app.dataset.motion || 'full'; }
new MutationObserver(mirrorMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
mirrorMotion();

/* ── sonido: golpe de gong corto (interruptor «Sonido» de Apariencia) ── */
function bell(n = 1) {
  if (!opts.sound || calm()) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.11;
    o.type = 'sawtooth'; o.frequency.value = 330; v.gain.setValueAtTime(0.04, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.16);
  }
}

/* ── títulos de nota de rescate: fijos del HTML y encabezados que el contrato genera (vistas y diálogos) ── */
for (const el of $$('[data-ransom]')) ransom(el, el.dataset.ransom);
/** Convierte en nota de rescate los encabezados de vistas y diálogos aún sin tratar; conserva el texto para lectores de pantalla. */
function ransomHeads() {
  for (const h of $$(RANSOM_TARGETS)) {
    const text = h.textContent.trim();
    if (!text || h.querySelector('.rn')) continue;
    h.setAttribute('aria-label', text);
    ransom(h, text.toUpperCase());
  }
}

/* ── mascotas: rail (pequeña), estado vacío (grande) y error ── */
const mood = () => MOOD[app.dataset.st] ?? 'idle';
const hosts = () => [$('#mascot-cv'), $('#big-mascot'), $('#err-mascot')];
function paintMascots(enter = false) { for (const h of hosts()) drawMascot(h, mascotKind, { big: h.id === 'big-mascot', enter }); setMood(mood()); }

/** Cambia la figura de la mascota (máscara, tarjeta, cuervo) y la refleja en la vista Apariencia. */
function setKind(kind) {
  if (!KINDS.includes(kind)) return;
  mascotKind = kind; paintMascots(true); pop($('#mascot'));
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = kind;
  bell(1);
}
$('#mascot').addEventListener('click', () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]));

/** La vista Apariencia del contrato lista mascotas del wireframe: aquí son las figuras de la piel. */
function skinMascotSelect() {
  const sel = $('select[data-onchange="ap.mascot"]'); if (!sel || sel.dataset.skinned) return;
  sel.dataset.skinned = '1';
  sel.replaceChildren(...KINDS.map((x) => Object.assign(document.createElement('option'), { value: x, textContent: KIND_LABEL[x] })));
  sel.value = mascotKind;
}

/* ── error: el registro se escribe y la pantalla se parte ── */
function typeErr() {
  clearInterval(errTimer);
  const log = $('#err-log'); let i = 0; log.textContent = '';
  errTimer = setInterval(() => { log.textContent = ERR_LOG.slice(0, calm() ? ERR_LOG.length : (i += 6)); if (calm() || i >= ERR_LOG.length) clearInterval(errTimer); }, 22);
}
/** Abre la pestaña Registro del inspector (la muestra si estaba plegado). */
function openLog() { $('[data-region="side"] [data-tab="registro"]')?.click(); }
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-skin]'); if (!b) return;
  if (b.dataset.skin === 'retry') { mend(win); bubbleSay($('#bubble'), 'reintento: reanudando migrate.rs'); bell(1); }
  else if (b.dataset.skin === 'log') openLog();
  else if (b.dataset.skin === 'help') bubbleSay($('#bubble'), 'ayuda pedida al agente');
});

/* ── estado global: mascotas, globo y entrada de las piezas ── */
function onState({ st }) {
  const prev = curSt; curSt = st;
  setMood(mood());
  if (prev === st) return;
  pop($('#mascot')); bubbleSay($('#bubble'), BUBBLE[mood()]);
  cutIn('[data-role="col"] > *, [data-role="empty"] > *', { each: 46, ms: 320 });
  if (st === 'permiso') permitIn($('[data-role="perm"]:not([hidden])'));
  if (st === 'error') {
    shatter(win, win); typeErr(); bell(3);
    setTimeout(() => $('.panic')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }), 480);
  } else clearInterval(errTimer);
}

/* ── vistas, diálogos, menús y piezas que el contrato repinta ── */
let curView = '';
function onView({ view }) {
  skinMascotSelect(); ransomHeads();
  if (view === curView) return;
  curView = view;
  wipe(win);
  if (view !== 'chat') cutIn($$(`[data-view="${view}"] [data-role="card"], [data-view="${view}"] [data-role="setting"], [data-view="${view}"] [data-role="row"]`).slice(0, 24), { each: M.view.each, ms: M.view.ms });
  bell(1);
}
function onDialog({ open, dlg }) { if (open) { ransomHeads(); dialogIn(dlg); bell(1); } }
function onMenu({ open, el }) { if (open && el) menuIn($$('[role^="menuitem"]', el)); }
const rendered = new Set();
C.on('render', ({ part }) => {
  ransomHeads(); skinMascotSelect();
  if (rendered.has(part)) return;
  rendered.add(part);
  if (part === 'side') cutIn($$('[data-role="side-body"] [data-role="card"]'), { each: 60, ms: 320 });
  if (part === 'tree') cutIn($$('[data-slot="tree-body"] [data-role="row"]').slice(0, 14), { each: 26, ms: 260 });
});

/* ── Ship it: tarjeta de aviso, cortes y sello ── */
const launch = createLaunch($('#launch'));
const PHASE = [[0, 'preparando el aviso…'], [1, 'cortando la cinta…'], [2, 'verificando build…'], [3.2, 'golpe de teatro'], [5, 'deploy ok · en producción']];
const COUNT = [[0, '3'], [1, '2'], [2, '1'], [3.2, '¡YA!']];
const END_TEXT = { failed: 'falló el push · revisa Ship it en el chat' };
let launchRaf = 0, shownPhase = -1, shownCount = -1, launchOpener = null;
function openLaunch() {
  launchOpener = document.activeElement;
  $('#launch').hidden = false; shownPhase = shownCount = -1; launch.start(); $('#launch-x').focus();
  bell(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
}
function closeLaunch() { $('#launch').hidden = true; launch.stop(); cancelAnimationFrame(launchRaf); launchOpener?.focus?.(); }
function launchHud() {
  if ($('#launch').hidden) return;
  const t = launch.time(), status = C.S.ship?.status;
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  const last = pi === PHASE.length - 1, key = last ? `${pi}${status}` : pi;
  if (key !== shownPhase) {
    shownPhase = key;
    $('#launch-t').textContent = last && END_TEXT[status] ? END_TEXT[status] : PHASE[pi][1];
    if (last) bell(4);
  }
  launchRaf = requestAnimationFrame(launchHud);
}
$('#launch-x').addEventListener('click', closeLaunch);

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
C.on('conn', ({ conn }) => { if (conn !== 'ok') bubbleSay($('#bubble'), conn === 'down' ? '¡sin señal!' : 'servicio antiguo'); });

/* ── teclas propias: Esc cierra Ship it; R, L y A solo con la pantalla de error ── */
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#launch').hidden) { e.preventDefault(); closeLaunch(); return; }
  if (app.dataset.st !== 'error' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  const key = e.key.toLowerCase();
  const target = { r: '.panic [data-skin="retry"]', l: '.panic [data-skin="log"]', a: '.panic [data-skin="help"]' }[key];
  if (target) { e.preventDefault(); $(target)?.click(); }
});

/* ── foco de panel, cajones y ancho estrecho ── */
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
C.acts['ap.skin']?.('golpe');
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
}, 520);
const tick = () => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); };
setInterval(tick, 1000); tick();

/* ── arranque: la tarjeta cae y el telón sube ── */
function bootSeq() {
  const el = $('#boot'), card = $('.boot-card', el); el.classList.add('on'); el.style.opacity = 1;
  let done = false;
  const end = () => {
    if (done) return; done = true; removeEventListener('keydown', end);
    const off = () => { el.classList.remove('on'); el.style.transform = ''; cutIn('[data-region="rail"], [data-region="tree"], [data-region="center"], [data-region="side"]', { each: 90, ms: 420 }); bell(1); };
    if (calm()) { off(); return; }
    animate(el, { translateY: [0, '-110%'], duration: M.boot.out * k(), ease: M.boot.ease, onComplete: off });
  };
  if (!calm()) animate(card, { translateY: [-380, 0], rotate: [-18, -3], scale: [1.4, 1], duration: M.boot.card * k(), ease: M.boot.ease });
  setTimeout(end, calm() ? 0 : M.boot.hold);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── inicio ── */
paintMascots();
onState({ st: curSt });
ransomHeads();
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.webdriver && !new URLSearchParams(location.search).has('noboot')) bootSeq();
