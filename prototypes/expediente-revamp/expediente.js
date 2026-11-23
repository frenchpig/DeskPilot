/* Capa de la piel Expediente sobre el contrato funcional. Estado, router, paleta, atajos, diálogos y vistas son de ../revamp-ui/contrato.js; aquí solo vive lo propio del caso: dados (prueba roja, fracaso crítico, Ship it), voces interiores, mascotas, sello, sonido y el despertar. */
import { createDiceScene } from './dice.js';
import { setMascot, KINDS } from './mascots.js';
import { calm, motion as M } from './motion.config.js';
import { scramble, staggerIn, pop, powerOn, pageReveal, permitIn, tintTo, errorBurst, say as bubbleSay, voiceSwap, stampDown, slam } from './fx.js';

const C = window.Contrato;
C.acts['ap.skin']?.('expediente');
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const { h } = C;
const app = $('#app'), win = $('#win');
const opts = { sound: false };

const BUBBLE = { running: 'Tirando los dados…', waiting: '¿Y si digo que sí?', idle: 'Una pausa. Un cigarrillo.', error: 'Ojos de serpiente.' };
const MOOD = { trabajando: 'running', permiso: 'waiting', plan: 'waiting', pregunta: 'waiting', vacio: 'idle', terminada: 'idle', error: 'error', desconectado: 'error' };
const ERR_LOG = 'Tirada: 1 + 1. Ojos de serpiente.\nFracaso crítico en src/migrate.rs:88:17\n  Exit { code: 1, segment: 0x7F }\n\nReintentos ... 3 de 3 agotados.\nLa sesión conserva su contexto;\nreintentar reanuda desde el último paso.';
const PERM_ROLL = { yes: { dice: [5, 4], text: 'Éxito: 9 + 3 = 12 contra 10', cls: 'ok' }, no: { dice: [1, 2], text: 'Fracaso: 3 + 3 = 6 contra 10', cls: 'fail' } };
let mascotKind = 'dado';
let curSt = app.dataset.st;

/** Crea una escena three.js sin romper la página si WebGL no está disponible. */
function sceneOk(make) { try { return make(); } catch (err) { console.info('three.js no disponible:', err.message); return null; } }
const nullScene = { setActive() {}, reset() {}, pose() {}, roll(_, __, done) { done?.(); }, crash(done) { done?.(); }, repair(done) { done?.(); }, restart() {}, time: () => 0 };
const errScene = sceneOk(() => createDiceScene($('#err-cv'))) ?? nullScene;
const shipScene = sceneOk(() => createDiceScene($('#launch-cv'), { ship: true })) ?? nullScene;

/** Refleja el nivel de movimiento de la apariencia del contrato en <body>, donde lo leen calm() y k(). */
function mirrorMotion() { document.body.dataset.motion = app.dataset.motion || 'full'; }
new MutationObserver(mirrorMotion).observe(app, { attributes: true, attributeFilter: ['data-motion'] });
mirrorMotion();

/* ── sonido: dados sobre la mesa ── */
function bell(n = 1) {
  if (!opts.sound) return;
  const ac = (bell.ctx ??= new AudioContext());
  for (let i = 0; i < n; i++) {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.09;
    o.type = 'triangle'; o.frequency.value = 260 + Math.random() * 120; v.gain.setValueAtTime(0.05, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.09);
  }
}

/* ── mascotas ── */
const mood = () => MOOD[app.dataset.st] ?? 'idle';
function paintMascots() { for (const host of [$('#mascot-cv'), $('#big-mascot')]) if (host) setMascot(host, mascotKind, mood()); }
function setKind(kind) {
  if (!KINDS.includes(kind)) return;
  mascotKind = kind; paintMascots();
  for (const b of $$('.look [data-k]')) b.setAttribute('aria-pressed', String(b.dataset.k === kind));
  const sel = $('select[data-onchange="ap.mascot"]'); if (sel) sel.value = kind;
  bell(1); pop($('#mascot'));
}
$('#mascot').addEventListener('click', () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]));
for (const b of $$('.look [data-k]')) b.addEventListener('click', () => setKind(b.dataset.k));
$('#snd').addEventListener('change', (e) => { opts.sound = e.target.checked; bell(2); });

/** La vista Apariencia del contrato lista las mascotas del wireframe: aquí son dado, corbata y placa. */
function skinMascotSelect() {
  const sel = $('select[data-onchange="ap.mascot"]'); if (!sel || sel.dataset.skinned) return;
  sel.dataset.skinned = '1';
  sel.replaceChildren(...KINDS.map((x) => Object.assign(document.createElement('option'), { value: x, textContent: x })));
  sel.value = mascotKind;
}

/* ── elementos propios de la piel (data-skin) ── */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-skin]'); if (!b) return;
  const what = b.dataset.skin;
  if (what === 'look') $('#look-menu').hidden = !$('#look-menu').hidden;
  else if (what === 'log') $('[data-region="side"] [data-tab="registro"]')?.click();
});

/* ── permiso: la prueba roja lleva una mesa de dados y su probabilidad ── */
const permDice = h('div', { class: 'perm-dice' },
  h('canvas', { id: 'perm-cv', width: 464, height: 290, 'aria-label': 'Dos dados sobre la mesa' }),
  h('p', { class: 'odds' }, 'Probabilidad de éxito: ', h('b', { text: '58 %' })),
  h('p', { class: 'verdict', id: 'perm-v', text: 'Una sola tirada: no se puede repetir.' }));
const permScene = sceneOk(() => createDiceScene($('canvas', permDice), { camera: [0, 3.1, 4.1] })) ?? nullScene;
permScene.pose([3, 2]);

/** Coloca la mesa de dados dentro de la tarjeta de permiso que el contrato acaba de dibujar. */
function mountPermDice() {
  const perm = $('[data-role="perm"]'); if (!perm || perm.contains(permDice)) return;
  perm.querySelector('header').after(permDice);
}
function rollVerdict(yes) {
  const r = PERM_ROLL[yes ? 'yes' : 'no'], v = $('#perm-v');
  bell(3); bubbleSay($('#bubble'), r.text);
  if (v) { v.className = `verdict ${r.cls}`; v.textContent = r.text; }
  permScene.pose(r.dice);
}
function enterPermit() {
  const v = $('#perm-v'); v.className = 'verdict'; v.textContent = 'Una sola tirada: no se puede repetir.';
  permScene.reset(); permScene.pose([3, 2]); permScene.setActive(true);
  const perm = $('[data-role="perm"]'); if (perm) permitIn(perm);
}

/* ── voces interiores: comentan lo que hace el agente ── */
const VOICES = { 1: 'Lógica', 2: 'Empatía', 3: 'Percepción visual', 4: 'Perspicacia', 5: 'Enciclopedia', 6: 'Coraje físico', 7: 'Interfaz', 8: 'Autoridad' };
const LINES = [
  [5, 'Dos columnas de rail, una de árbol, otra de inspector. Un edificio con cuatro puertas.'],
  [1, 'Dieciocho coincidencias. Si todas son el mismo borde, alguien lo copió sin mirar.'],
  [3, 'El ocre se ve mejor bajo esa luz. Casi parece una decisión.'],
  [2, 'Alguien tiene que mirar el árbol como lo mira quien lo usa a las tres de la mañana.'],
  [8, 'Pide permiso, como debe ser. Esa es una buena costumbre.'],
  [6, 'Aún hay fuerza. Pero no abuses: el contexto también se cansa.'],
];
let lineN = 0;
const voiceEl = h('div', { class: 'voice', id: 'voice', 'data-state': 'trabajando' }, h('span', { class: 'vn', id: 'voice-n' }), h('span', { id: 'voice-t' }));
function paintVoice([v, text]) { voiceEl.dataset.v = v; $('#voice-n', voiceEl).textContent = VOICES[v]; $('#voice-t', voiceEl).textContent = text; }
paintVoice(LINES[0]);
function speak() {
  if (app.dataset.st !== 'trabajando' || document.hidden) return;
  voiceSwap(voiceEl, () => paintVoice(LINES[++lineN % LINES.length]));
}
setInterval(speak, M.type.voiceEvery);

/** El feed del contrato se repinta entero: la voz vuelve al final de la columna. */
function mountVoice() { $('[data-role="col"]')?.append(voiceEl); }
/** Cada subagente habla con la tinta de una voz distinta. */
function decorateSwarm() { $$('[data-role="swarm"] [data-role="row"]').forEach((r, i) => { r.dataset.v = String((i % 8) + 1); }); }

/* ── error: tirada crítica fallida ── */
function enterError() {
  errScene.reset();
  scramble($('#err-code'), 'exit 1 · 0x7F', 520);
  scramble($('#err-log'), ERR_LOG, 1200);
  bell(3);
  errScene.crash(() => {
    if (curSt !== 'error') return;
    tintTo($('#vig'), 1); errorBurst(win, $('#err-seal'));
    if (calm()) $('#err-seal').style.opacity = '1'; else stampDown($('#err-seal'), -8);
  });
  $('.panic').scrollIntoView({ block: 'nearest' });
}
function leaveError() { tintTo($('#vig'), 0); $('#err-seal').style.opacity = '0'; }

/* ── estado de la sesión ── */
function onState({ st }) {
  const prev = curSt; curSt = st;
  paintMascots();
  permScene.setActive(st === 'permiso'); errScene.setActive(st === 'error');
  if (prev === st) return;
  if (prev === 'error') leaveError();
  pop($('#mascot'));
  bubbleSay($('#bubble'), BUBBLE[mood()]);
  staggerIn('[data-role="col"] > :not([hidden]), [data-role="empty"] > *', { each: 50, ms: 320 });
  if (st === 'permiso') enterPermit();
  if (st === 'error') enterError();
  if (st === 'trabajando') speak();
}

/* ── vistas: la hoja de papel se retira para mostrar la página ── */
function onView({ view }) {
  skinMascotSelect();
  if (onView.seen) pageReveal($('#turn'));
  onView.seen = true;
  if (view !== 'chat') staggerIn($$(`[data-view="${view}"] [data-role="card"], [data-view="${view}"] [data-role="setting"]`).slice(0, 8), { each: 25, ms: 240 });
  bell(1);
}

/* ── acciones del contrato que la piel acompaña ── */
const ACT = {
  'perm.allow': () => rollVerdict(true), 'perm.session': () => rollVerdict(true), 'perm.always': () => rollVerdict(true),
  'perm.deny': () => rollVerdict(false), 'perm.run-myself': () => bell(1),
  'chat.restart': () => { if (curSt === 'error') { leaveError(); errScene.repair(); bubbleSay($('#bubble'), 'Reanudando migrate.rs'); bell(1); } },
  'ship.go': () => openLaunch(),
  'composer.send': () => bell(1), 'session.select': () => bell(1),
};
C.on('act', ({ act, arg }) => ACT[act]?.(arg));
C.on('view', onView);
C.on('state', onState);
C.on('render', ({ part }) => {
  if (part === 'feed') { mountPermDice(); mountVoice(); }
  if (part === 'swarm') decorateSwarm();
  if (part === 'side') staggerIn($$('[data-region="side"] [data-role="card"]').slice(0, 5), { each: 30, ms: 220 });
});
C.on('conn', ({ conn }) => { if (conn !== 'ok') bubbleSay($('#bubble'), conn === 'down' ? 'Sin línea.' : 'Servicio antiguo.'); });
C.on('dialog', ({ open }) => { if (open) bell(1); });
C.on('toast', () => bell(1));

/* ── Ship it: el caso se cierra, los dados caen en seis y seis y el sello baja ── */
const S = M.ship;
const PHASE = [[0, 'Sacando los dados del bolsillo…'], [S.roll, 'Ruedan sobre la mesa…'], [S.land, 'Seis y seis. No hay tirada más alta.'], [S.stamp, 'El sello cae sobre el expediente.'], [S.done, 'Caso resuelto · deploy ok']];
const COUNT = [[0, 'Tirando…'], [S.land, '6 + 6']];
let launchRaf = 0, shownPhase = -1, shownCount = -1, sealed = false;
function openLaunch() {
  $('#launch').hidden = false; shownPhase = shownCount = -1; sealed = false;
  $('#launch-seal').style.opacity = '0';
  shipScene.reset(); shipScene.restart(); shipScene.setActive(true);
  shipScene.roll([6, 6], (S.land - S.prepare) * 1000);
  bell(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud);
}
function closeLaunch() { $('#launch').hidden = true; shipScene.setActive(false); cancelAnimationFrame(launchRaf); }
$('#launch-x').addEventListener('click', closeLaunch);
function launchHud() {
  const t = calm() ? S.done : shipScene.time();
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  if (pi !== shownPhase) { shownPhase = pi; scramble($('#launch-t'), PHASE[pi][1], M.scramble.say + 120); if (pi === PHASE.length - 1) bell(4); }
  if (t >= S.stamp && !sealed) { sealed = true; stampDown($('#launch-seal'), -9); bell(2); }
  if (!$('#launch').hidden && !calm()) launchRaf = requestAnimationFrame(launchHud);
}

/* ── teclas propias de la piel (el resto es del contrato): Esc cierra Ship it y el menú de mascota ── */
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('#launch').hidden) closeLaunch();
  else if (!$('#look-menu').hidden) $('#look-menu').hidden = true;
});

/* ── medidor de tokens por segundo, reloj y latencia ── */
const sparkData = Array.from({ length: 14 }, () => Math.random());
$('#spark-s').replaceChildren(...sparkData.map(() => document.createElement('i')));
function paintSpark() { $$('i', $('#spark-s')).forEach((b, i) => { b.style.transform = `scaleY(${Math.max(0.08, sparkData[i]).toFixed(2)})`; }); }
paintSpark();
setInterval(() => {
  if (document.hidden) return;
  sparkData.shift(); sparkData.push(app.dataset.st === 'trabajando' ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); paintSpark();
  $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3);
}, 700);

/* ── despertar: las voces hablan una a una antes de que llegue el día ── */
const BOOT = [
  [3, 'Percepción visual', 'Hay luz. Demasiada. Algo parpadea al fondo: ¿el cursor o un recuerdo?'],
  [1, 'Lógica', 'Siete sesiones, cuatro proyectos, una taza fría. Los números cuadran, por una vez.'],
  [2, 'Empatía', 'Te dejaron dos permisos esperando. Pobrecillos, llevan horas de pie.'],
  [5, 'Enciclopedia', 'Claude, Codex y Cursor: tres agentes, aunque a estas horas parezcan uno solo.'],
  [8, 'Autoridad', 'Levántate. El caso no se va a cerrar solo.'],
];
function bootSeq() {
  const el = $('#boot'), box = $('#boot-text'); el.classList.add('on'); box.replaceChildren();
  box.append(h('div', { class: 'big', text: 'Despiertas.' }));
  let i = 0, done = false;
  const end = () => { if (done) return; done = true; clearInterval(iv); el.classList.remove('on'); removeEventListener('keydown', end); powerOn(app); bell(1); };
  const iv = setInterval(() => {
    if (i >= BOOT.length) { clearInterval(iv); setTimeout(end, 900); return; }
    const [v, name, text] = BOOT[i++], ln = h('div', { class: 'ln' }, h('b', { style: `color:var(--v${v})`, text: name }), h('span'));
    box.append(ln); scramble($('span', ln), text, M.scramble.ms); bell(1);
  }, 1100);
  addEventListener('keydown', end, { once: true }); el.onclick = end;
}
$('#replay').addEventListener('click', bootSeq);

/* ── ancho estrecho: por debajo del umbral el árbol y el inspector pasan a cajones (control «ancho» del contrato) ── */
const narrowQuery = matchMedia(`(max-width: ${M.narrowPx}px)`);
function syncNarrow() { $(`[data-ctl="narrow"] [data-v="${narrowQuery.matches ? 'on' : 'off'}"]`)?.click(); }
narrowQuery.addEventListener('change', syncNarrow);

/* ── arranque ── */
if (narrowQuery.matches) syncNarrow();
paintMascots(); mountPermDice(); mountVoice(); decorateSwarm(); skinMascotSelect();
const autoBoot = !calm() && !navigator.webdriver && !sessionStorage.getItem('expediente-boot') && !location.search.includes('noboot');
if (autoBoot) { sessionStorage.setItem('expediente-boot', '1'); bootSeq(); }
