/* Capa de la piel Verbos (aventura gráfica de piratas, SCUMM) sobre el contrato funcional. La lógica, el enrutado, la paleta y los atajos son de ../revamp-ui/contrato.js; aquí solo vive lo propio de la piel: mascotas narradoras que hablan letra a letra, escena pintada de la cabecera según el estado, línea de frase que compone «verbo + objeto», panel de nueve verbos (cada uno dispara una acción real del contrato), bloque de selección del mapa de islas, cortina de columnas entre vistas, naufragio como error, barco de Ship it, pitidos de onda cuadrada y arranque. Se engancha con Contrato.on(...); no toca el estado. Teclas propias: R/L/A en el estado error y Esc para cerrar Ship it. Animación con anime.js vía fx.js (solo transform/opacity; tiempos en motion.config.js). */
import { animate } from 'anime';
import { applyCssTokens, calm, motion as M } from './motion.config.js';
import { paintAll, track, talk, refresh, KINDS, NAMES, VOICE } from './mascots.js';
import { createBackdrop, createLaunch } from './scenes.js';
import { cutIn, slideSel, pop, wipe, say as speakFx, permitIn, dropIn, overboard, slam, titleIn } from './fx.js';

const C = window.Contrato;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win'), center = $('[data-region="center"]');
const opts = { sound: false };

const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const SCENE = { trabajando: 'mar', permiso: 'taberna', plan: 'taberna', pregunta: 'taberna', vacio: 'puerto', terminada: 'puerto', error: 'naufragio', desconectado: 'naufragio' };
const VIEW_TITLE = { chat: 'Chat', conv: 'Historial', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca', ajustes: 'Ajustes', apariencia: 'Apariencia', permisos: 'Permisos', instalacion: 'Instalación', firstrun: 'Primer arranque', mundo: 'Modo Mundo' };
/** Frases del narrador: cada mascota habla a su manera en cada estado. */
const LINES = {
  loro: { running: '¡Rawk! Manos a la obra, capitán.', waiting: '¡Rawk! ¿Tenemos permiso, grumete?', idle: 'Mar en calma… ¿zarpamos?', error: '¡Rawk! ¡Hombre al agua!' },
  calavera: { running: 'Trabajando… como en mis mejores años.', waiting: 'Pregunta, vivo: ¿lo dejamos pasar?', idle: 'Nada que hacer. Descanso eterno.', error: 'He visto cosas peores. Pocas.' },
  cangrejo: { running: 'Avanzando de lado, como siempre.', waiting: 'Esto necesita una decisión… ¡pinza arriba!', idle: 'Todo tranquilo en la orilla.', error: '¡Nos hundimos! ...No, es el build.' },
};
/** Reacción al tocar a una mascota (clic o toque). */
const POKE = {
  loro: ['¡Rawk! ¡Eso son cosquillas!', '¡Rawk! ¡Galleta! ¿Traes galleta?', '¡Rawk! Cuidado con el sombrero.'],
  calavera: ['Ay. Eso me ha crujido.', 'Tócame otra vez y te cuento mi muerte.', 'Mis huesos no son juguetes.'],
  cangrejo: ['¡Clic-clac! ¡Pinzas fuera!', 'Eh, de lado, que me desequilibras.', '¡Cosquillas! ¡Cosquillas en el caparazón!'],
};
/** Lo que dice el narrador al ejecutar cada verbo del panel. */
const VERB_LINE = {
  Dar: 'Tarea entregada al swarm. ¡A remar!', Abrir: 'Terminal a mano. Corre con tus permisos.', Cerrar: 'Cerrando lo que esté en marcha…',
  Coger: 'Cogido: captura-2.png. Va al inventario.', Mirar: 'Mirando el inventario… 4 archivos, +24 −6.', Hablar: '¿Qué quieres preguntarle al agente?',
  Usar: 'Usando la orden escrita.', Empujar: 'Empujando el barco al agua.', Tirar: 'Tirando del cabo… reanudando desde el último punto.',
};
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: reiniciar reanuda desde el último punto.";
let mascotKind = 'loro', verb = 'Mirar', pokes = 0, curSt = app.dataset.st;
applyCssTokens();
if (navigator.webdriver) document.documentElement.dataset.wd = '1';

/** Refleja el nivel de movimiento de la apariencia del contrato en <body>, donde lo leen calm() y k(). */
function mirrorMotion() { document.body.dataset.motion = app.dataset.motion || 'full'; }
new MutationObserver(() => { mirrorMotion(); backdrop.start(); refresh(); }).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
mirrorMotion();

/* ── sonido: pitidos de onda cuadrada (interruptor «Sonido» de Apariencia) ── */
function bell(n = 1) {
  if (!opts.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.1;
    o.type = 'square'; o.frequency.value = 330 + i * 110; v.gain.setValueAtTime(0.03, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.09);
  }
}

/* ── escena pintada y mascotas ── */
const backdrop = createBackdrop($('#backdrop'));
const mood = () => MOOD[app.dataset.st] ?? 'idle';
track($('#mascot-cv'), $('#big-mascot'), $('#err-mascot'), $('#boot-mascot'));
const paintMascots = () => paintAll(mascotKind, mood());

/** El narrador dice una frase: su color de voz y mandíbulas animadas. */
function narrate(text = LINES[mascotKind][mood()]) {
  speakFx($('#bubble'), text, { color: VOICE[mascotKind], onTalk: talk });
}

/** Cambia la figura del narrador (loro, calavera, cangrejo) y la refleja en la vista Apariencia. */
function setKind(kind) {
  if (!KINDS.includes(kind)) return;
  mascotKind = kind; paintMascots(); bell(1); pop($('#mascot'));
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = kind;
  narrate();
}
$('#mascot').addEventListener('click', () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]));
document.addEventListener('mascot-poke', (e) => { if (e.detail.el.id !== 'mascot-cv') narrate(POKE[e.detail.kind][pokes++ % 3]); });

/** La vista Apariencia del contrato lista mascotas del wireframe: aquí son los tres narradores de la isla. */
function skinMascotSelect() {
  const sel = $('select[data-onchange="ap.mascot"]'); if (!sel || sel.dataset.skinned) return;
  sel.dataset.skinned = '1';
  sel.replaceChildren(...KINDS.map((x) => Object.assign(document.createElement('option'), { value: x, textContent: NAMES[x] })));
  sel.value = mascotKind;
}

/* ── árbol: bloque de selección que se desliza bajo la fila activa ── */
const treeBody = $('[data-slot="tree-body"]');
const sel = Object.assign(document.createElement('div'), { className: 'sel' });
let selPlaced = false;

/** Coloca el bloque bajo la fila activa; con `animated` se desliza con el muelle de la piel. */
function placeSel(animated = true) {
  if (sel.parentElement !== treeBody) treeBody.prepend(sel);
  const r = $('[data-role="row"][data-active="true"]', treeBody);
  if (!r || r.offsetParent === null) { sel.style.opacity = 0; selPlaced = false; return; }
  sel.style.opacity = 1;
  const y = r.getBoundingClientRect().top - treeBody.getBoundingClientRect().top + treeBody.scrollTop, h = r.offsetHeight;
  if (animated && selPlaced) slideSel(sel, y, h); else { sel.style.height = `${h}px`; sel.style.transform = `translateY(${y}px)`; }
  selPlaced = true;
}

/* ── error: naufragio con el registro real ── */
let errTimer = 0;
function typeErr() {
  clearInterval(errTimer);
  const log = $('#err-log'); let i = 0;
  log.textContent = '';
  errTimer = setInterval(() => { log.textContent = ERR_LOG.slice(0, calm() ? ERR_LOG.length : (i += 6)); if (calm() || i >= ERR_LOG.length) clearInterval(errTimer); }, 22);
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-skin="log"]')) $('[data-region="side"] [data-tab="registro"]')?.click();
});

/* ── estado global: escena, narrador y entrada de las piezas ── */
function onState({ st }) {
  const prev = curSt; curSt = st;
  backdrop.set(SCENE[st] ?? 'mar'); paintMascots();
  if (prev === st) return;
  pop($('#mascot')); narrate();
  cutIn('[data-role="col"] > *, [data-role="empty"] > *', { each: 46, ms: 300 });
  if (st === 'permiso') permitIn($('[data-role="perm"]:not([hidden])'));
  if (st === 'error') {
    overboard(win, $('.panic')); typeErr(); bell(3);
    setTimeout(() => $('.panic')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }), 900);
  }
}

/* ── vistas: cortina de columnas. El centro se oculta antes del primer pintado y reaparece con la pantalla tapada ── */
let curView = app.dataset.view;
function onView({ view }) {
  skinMascotSelect();
  const t = $('#center-title'); if (t) t.textContent = VIEW_TITLE[view] ?? view;
  if (view === curView) return;
  curView = view; bell(1);
  if (calm()) return;
  center.style.opacity = 0;
  const reveal = () => { center.style.opacity = ''; };
  wipe(win, reveal);
  setTimeout(reveal, 900);
}

const onMenu = ({ open, el }) => { if (open && el) dropIn(el, -10); };
const onDialog = ({ open, dlg }) => { if (open) { dropIn(dlg); bell(1); } };

/* ── panel de verbos y línea de frase ── */
const sentenceEl = $('#sentence');
function setVerb(v) {
  verb = v;
  for (const b of $$('.verb')) b.classList.toggle('on', b.dataset.verb === v);
  sentence();
}
/** Etiqueta corta del objeto señalado: su título, su nombre accesible o su texto sin teclas ni iconos. */
function objLabel(el) {
  const named = el.dataset.obj ?? el.querySelector?.('[data-role="t"], h5')?.textContent ?? el.getAttribute('aria-label') ?? el.title;
  const flat = () => { const c = el.cloneNode(true); c.querySelectorAll('kbd,i,svg,b[data-role="dot"]').forEach((x) => x.remove()); return c.textContent; };
  const text = named || (el.matches('button, input, textarea, [role="tab"]') ? flat() : '');
  return text.replace(/[▾▸▼]|\s+/g, ' ').replace(/\s\d+$/, '').trim().slice(0, 34);
}
/** Compone «Verbo objeto» en la línea de frase. */
function sentence(obj = '') {
  const v = Object.assign(document.createElement('span'), { className: 'v', textContent: verb });
  sentenceEl.replaceChildren(v, obj ? ` ${obj}` : '');
}
app.addEventListener('mouseover', (e) => {
  const t = e.target.closest('[data-role="row"], [data-role="tab"], [data-role="proj"], [data-role="tool"], [data-role="filerow"], [data-role="card"], [role="tab"], button, input, textarea');
  if (!t || t.closest('.deck .verbs, .launch, dialog, [data-role="avatar"]')) { sentence(); return; }
  sentence(objLabel(t));
});
app.addEventListener('mouseleave', () => sentence());

document.addEventListener('click', (e) => {
  const b = e.target.closest('.verb'); if (!b) return;
  setVerb(b.dataset.verb); narrate(VERB_LINE[b.dataset.verb]); bell(1);
  if (b.dataset.skin === 'mirar') {
    if (app.dataset.narrow === 'on' ? app.dataset.drawer !== 'side' : app.dataset.side === 'off') C.acts['panel.toggle']?.();
    $('[data-region="side"] [data-tab="trabajo"]')?.click();
  }
});

/* ── Ship it: el barco zarpa al atardecer ── */
const launch = createLaunch($('#launch'));
const PHASE = [[0, 'Preparando el barco…'], [1.2, '¡Suelten amarras!'], [3, 'Verificando el build… hay viento a favor.'], [5, 'Rumbo a producción.'], [6.6, 'Deploy ok · en producción']];
const COUNT = [[0, '3'], [0.4, '2'], [0.8, '1'], [1.2, '¡YA!'], [6.6, 'OK']];
const END_TEXT = { failed: 'Falló el push · revisa Ship it en el chat' };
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
  'chat.restart': () => { narrate('Reiniciando desde el último punto: migrate.rs'); bell(1); wipe(win, null, { label: 'Cargando partida…' }); },
  'session.select': () => { bell(1); requestAnimationFrame(() => placeSel(true)); },
  'perm.allow': () => bell(1),
  'perm.deny': () => bell(2),
};
C.on('act', ({ act, arg }) => ACT[act]?.(arg));
C.on('view', onView);
C.on('state', onState);
C.on('dialog', onDialog);
C.on('menu', onMenu);
C.on('render', ({ part }) => {
  skinMascotSelect();
  if (part === 'tree') placeSel(true);
});
C.on('conn', ({ conn }) => { if (conn !== 'ok') narrate(conn === 'down' ? '¡Marea baja! Sin conexión.' : 'El servicio es de otra época…'); });

/* ── teclas propias: R/L/A en el estado error (reiniciar, registro, pedir ayuda) y Esc para Ship it ── */
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#launch').hidden) { e.preventDefault(); closeLaunch(); return; }
  if (app.dataset.st !== 'error' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
  const target = { r: '.panic [data-skin="retry"]', l: '.panic [data-skin="log"]', a: '.panic [data-act="composer.fill"]' }[e.key.toLowerCase()];
  if (target) { e.preventDefault(); $(target)?.click(); }
});

/* ── ventana activa, cajones y viewport angosto ── */
document.addEventListener('pointerdown', (e) => { const r = e.target.closest('[data-region]'); if (r && ['tree', 'center', 'side'].includes(r.dataset.region)) app.dataset.focus = r.dataset.region; });
$('#drawer-bg').addEventListener('click', () => C.acts[app.dataset.drawer === 'side' ? 'panel.toggle' : 'tree.toggle']?.());
new MutationObserver(() => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && app.dataset.drawer); requestAnimationFrame(() => { placeSel(false); backdrop.fit(); }); }).observe(app, { attributes: true, attributeFilter: ['data-drawer', 'data-narrow', 'data-tree'] });
const narrowMq = matchMedia('(max-width: 1100px)');
const syncNarrow = () => {
  const v = narrowMq.matches ? 'on' : 'off';
  if (app.dataset.narrow === v) return;
  app.dataset.narrow = v; app.dataset.drawer = '';
  $$('[data-ctl="narrow"] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
};
C.acts['ap.skin']?.('verbos');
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

/* ── arranque: título que cae letra a letra y cortina de columnas ── */
function bootSeq() {
  const el = $('#boot'); el.classList.add('on'); el.style.opacity = 1;
  let done = false;
  const end = () => {
    if (done) return; done = true; removeEventListener('keydown', end);
    const off = () => { el.classList.remove('on'); cutIn('[data-region="tree"], [data-region="center"], [data-region="side"]', { each: 90, ms: 380 }); bell(1); placeSel(false); backdrop.fit(); narrate(); };
    if (calm()) { off(); return; }
    animate(el, { opacity: [1, 0], duration: M.boot.out, ease: 'linear', onComplete: () => { off(); el.style.opacity = 1; } });
  };
  titleIn($$('#boot-t span'));
  setTimeout(end, calm() ? 0 : M.boot.hold);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── inicio ── */
paintMascots(); sentence();
backdrop.set(SCENE[curSt]); backdrop.fit(); backdrop.start();
$('#center-title').textContent = VIEW_TITLE[curView] ?? curView;
requestAnimationFrame(() => placeSel(false));
document.fonts?.ready.then(() => { placeSel(false); backdrop.fit(); });
new ResizeObserver(() => placeSel(false)).observe(treeBody);
new ResizeObserver(() => backdrop.fit()).observe($('.scene'));
if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.webdriver && !new URLSearchParams(location.search).has('noboot')) bootSeq(); else narrate();
