/* Piel Goo del revamp: todo el comportamiento del wireframe en un taller de mercurio. Fondo de gotas que siguen el cursor, perla de selección, medidores líquidos, mascotas de metaballs, esfera que se oxida en el error y gota que se estira en Ship it. */
import { installStone } from './stone.js';
import { createBackground } from './bg.js';
import { createErrorScene, createLaunchScene } from './scenes.js';
import { mascotLoop, KINDS } from './mascots.js';
import { calm } from './motion.config.js';
import { animate } from 'anime';
import { type, jelly, stamp, pop, countUp, setMeter, fillMeter, moveBead, powerOn, viewSwap, permitIn, errorBurst, say as bubbleSay, slam } from './fx.js';

installStone();

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), win = $('#win');
const motion = { level: 'full', sound: false };

const bg = createBackground($('#bg'));
const errScene = createErrorScene($('#err-cv'));
const launchScene = createLaunchScene($('#launch-cv'));
const BUBBLE = { running: 'fundiendo…', waiting: '¿me dejas?', idle: 'gluglú…', error: '¡me oxidé!' };
const MOOD = { trabajando: 'running', permiso: 'waiting', vacio: 'idle', error: 'error' };
const STATE_LABEL = { trabajando: 'TRABAJANDO', permiso: 'PERMISO', vacio: 'LISTA', error: 'ERROR' };
const KIND_LABEL = { gota: 'gota', perilla: 'perilla', mojon: 'mojón' };
let mascotKind = 'gota';

/* ── luz de lente que sigue al cursor (solo transform) ── */
const lensEl = $('#lens'), lensPos = { x: innerWidth * 0.3, y: innerHeight * 0.25, tx: innerWidth * 0.3, ty: innerHeight * 0.25 };
addEventListener('pointermove', (e) => { lensPos.tx = e.clientX; lensPos.ty = e.clientY; bg.pointer(e.clientX, e.clientY); });
(function lensLoop() {
  requestAnimationFrame(lensLoop);
  if (calm()) { lensPos.x = lensPos.tx; lensPos.y = lensPos.ty; } else { lensPos.x += (lensPos.tx - lensPos.x) * 0.09; lensPos.y += (lensPos.ty - lensPos.y) * 0.09; }
  lensEl.style.transform = `translate3d(${lensPos.x.toFixed(1)}px, ${lensPos.y.toFixed(1)}px, 0)`;
})();

/* ── controles del prototipo ── */
for (const grp of $$('[data-ctl]')) {
  const key = grp.dataset.key ?? grp.dataset.ctl;
  grp.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setCtl(key, b.dataset.v); });
}
function setCtl(key, v) {
  app.dataset[key] = v;
  if (key === 'narrow') { win.dataset.narrow = v; if (v === 'on') { app.dataset.tree = 'off'; app.dataset.side = 'off'; syncCtl('tree'); syncCtl('side'); } }
  if (key === 'st') applyState(v);
  syncCtl(key, v);
  syncDrawerBg();
  requestAnimationFrame(() => { refreshMeters(); placeBead(false); });
}
function syncCtl(key, v = app.dataset[key]) {
  for (const g of $$(`[data-ctl="${key}"]`)) for (const x of $$('button', g)) x.setAttribute('aria-pressed', String(x.dataset.v === v));
}
const syncDrawerBg = () => { $('#drawer-bg').hidden = !(app.dataset.narrow === 'on' && (app.dataset.tree === 'on' || app.dataset.side === 'on')); };
$('#drawer-bg').onclick = () => { app.dataset.tree = 'off'; app.dataset.side = 'off'; syncDrawerBg(); };

if (innerWidth < 1100) setCtl('narrow', 'on');

/* ── foco de panel ── */
for (const p of $$('.pane[data-pane]')) p.addEventListener('pointerdown', () => { app.dataset.focus = p.dataset.pane; });

/* ── mascotas ── */
const mood = () => MOOD[app.dataset.st];
const mascots = [mascotLoop($('#mascot-cv'), mood, () => mascotKind), mascotLoop($('#big-mascot'), mood, () => mascotKind), mascotLoop($('#boot-cv'), () => 'running', () => mascotKind)];
const refreshInks = () => { bg.redraw(); mascots.forEach((m) => m.redraw()); };

/* ── estado global ── */
let curState = app.dataset.st;
function applyState(st) {
  const prev = curState;
  curState = st; app.dataset.st = st;
  $('#mode').textContent = STATE_LABEL[st];
  $('#conn').parentElement.classList.toggle('off', st === 'error');
  errScene.setActive(st === 'error');
  bg.setTone(MOOD[st]);
  if (prev === st) return;
  if (st === 'error') errorBurst(win); else document.body.dataset.mood = 'calm';
  mascots.forEach((m) => m.redraw()); pop($('#mascot'));
  bubbleSay($('#bubble'), BUBBLE[MOOD[st]]);
  jelly('.col > *, .empty > *', { each: 60 });
  if (st === 'permiso') { say('permiso pedido: Bash', 'k'); permitIn($('#perm')); }
  if (st === 'error') { typeErr(); drip(3); setTimeout(() => errScene.crash(), 250); setTimeout(() => $('#panic').scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 400); }
  if (st === 'trabajando') typeFeed();
  else clearInterval(typeTimer);
}

/* ── medidores líquidos y barras ── */
let edit = 0.4;
const ratioOf = (m) => (m.id === 'edit-bar' ? edit : +m.dataset.fill);
function refreshMeters() { for (const m of $$('.mt[data-fill]')) setMeter($('i', m), ratioOf(m)); }
refreshMeters();
setInterval(() => { if (app.dataset.st === 'trabajando' && !calm()) { edit = edit >= 1 ? 0.1 : edit + 0.07; setMeter($('i', $('#edit-bar')), edit); } }, 700);

const sparkData = { 'spark-a': Array.from({ length: 30 }, () => Math.random()), 'spark-w': [.2, .35, .5, .3, .62, .8, .42].flatMap((v) => [v, v]), 'spark-s': Array.from({ length: 14 }, () => Math.random()) };
for (const [id, d] of Object.entries(sparkData)) $('#' + id).innerHTML = d.map(() => '<i></i>').join('');
function spark(id) { $$('i', $('#' + id)).forEach((b, i) => { b.style.transform = `scaleY(${Math.max(0.08, sparkData[id][i]).toFixed(3)})`; }); }
for (const id of Object.keys(sparkData)) spark(id);
setInterval(() => {
  if (calm()) return;
  const busy = app.dataset.st === 'trabajando';
  for (const id of ['spark-a', 'spark-s']) { const d = sparkData[id]; d.shift(); d.push(busy ? 0.25 + Math.random() * 0.75 : Math.random() * 0.12); spark(id); }
}, 700);

/* ── texto que se escribe ── */
const typed = $('#typed'); let typeTimer = 0;
function typeFeed() {
  clearInterval(typeTimer);
  const full = typed.dataset.text; let i = 0;
  typed.textContent = '';
  typeTimer = setInterval(() => {
    if (calm()) i = full.length;
    typed.textContent = full.slice(0, (i += 2));
    if (i >= full.length) clearInterval(typeTimer);
  }, 38);
}
typeFeed();

/* ── error ── */
const ERR_LOG = "thread 'main' panicked at src/migrate.rs:88:17:\ncalled `Result::unwrap()` on an `Err` value:\n  Exit { code: 1, segment: 0x7F }\n\nreintentos ... 3 de 3 agotados\nnota: la sesión conserva su contexto;\nnota: reintentar reanuda desde el último paso.";
function typeErr() { type($('#err-code'), 'exit 1 · 0x7F', 520); type($('#err-log'), ERR_LOG, 1200); }
function retry() {
  if (app.dataset.st !== 'error') return;
  errScene.repair(); say('perlas fundidas: reanudando migrate.rs', 'k'); drip(1);
  setTimeout(() => setCtl('st', 'trabajando'), calm() ? 0 : 2000);
}
$('#err-retry').onclick = retry;
$('#err-log-btn').onclick = () => itab('registro');
$('#err-help').onclick = () => { setCtl('st', 'trabajando'); say('ayuda pedida al agente', 'k'); };

/* ── mascota: figura ── */
$('#mascot').onclick = () => setKind(KINDS[(KINDS.indexOf(mascotKind) + 1) % KINDS.length]);
function setKind(k) { mascotKind = k; for (const b of $$('.look [data-k]')) b.setAttribute('aria-pressed', String(b.dataset.k === k)); mascots.forEach((m) => m.redraw()); pop($('#mascot')); bubbleSay($('#bubble'), `soy ${KIND_LABEL[k]}`); drip(1); }
for (const b of $$('.look [data-k]')) b.onclick = () => setKind(b.dataset.k);

/* ── sonido: gotas de agua ── */
function blip(freq, dur, t0, vol = 0.05) {
  const ac = (blip.ctx ??= new AudioContext());
  const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + t0;
  o.type = 'sine'; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * 0.45, t + dur);
  v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(v).connect(ac.destination); o.start(t); o.stop(t + dur);
}
function drip(n = 1) { if (motion.sound) for (let i = 0; i < n; i++) blip(900 - i * 120, 0.16, i * 0.12); }

/* ── vistas del rail ── */
const VIEWS = { chat: 'Chat', hist: 'Conversaciones', mis: 'Misiones', uso: 'Uso', bib: 'Biblioteca' };
const stub = document.createElement('div'); stub.className = 'view-stub'; $('#feed').append(stub);
for (const b of $$('.rail .ico[data-view]')) b.onclick = () => showView(b);
function showView(b) {
  if (b.classList.contains('on')) return;
  for (const x of $$('.rail .ico[data-view]')) x.classList.toggle('on', x === b);
  app.dataset.view = b.dataset.view; stub.innerHTML = `${VIEWS[b.dataset.view]}<br><small>vista en fase siguiente</small>`;
  viewSwap(); drip(1);
}

/* ── árbol y perla de selección ── */
const bead = $('#bead');
function placeBead(anim = true) {
  const row = $('.row.on[data-sess]');
  if (!row || !row.offsetParent) { bead.style.opacity = 0; return; }
  bead.style.opacity = 1;
  const y = row.offsetTop + row.offsetHeight / 2 - 5.5;
  if (anim) moveBead(bead, y); else { bead.dataset.y = y; bead.dataset.ready = '1'; bead.style.transform = `translateY(${y}px)`; }
}
placeBead(false);
for (const r of $$('.row[data-sess]')) r.onclick = () => selectSess(r);
function selectSess(r) {
  for (const x of $$('.row.on')) x.classList.remove('on');
  r.classList.add('on'); placeBead(true);
  $('#ttl').textContent = $('.t', r).textContent;
  $('#sub').textContent = `${r.closest('.grp-p')?.querySelector('.proj')?.textContent.replace(/[▾▸+\d]/g, '').trim() || 'misiones'} · master`;
  setCtl('st', r.dataset.st);
  if (app.dataset.narrow === 'on') { app.dataset.tree = 'off'; syncDrawerBg(); }
  drip(1);
}
for (const p of $$('.proj')) p.onclick = (e) => {
  if (e.target.closest('.plus')) { say('nueva sesión en ' + p.textContent.replace(/[▾▸+\d]/g, '').trim(), 'k'); return; }
  const g = p.parentElement, open = g.dataset.open !== 'true';
  g.dataset.open = String(open); p.setAttribute('aria-expanded', String(open)); $('b', p).textContent = open ? '▾' : '▸';
  if (open) jelly($$('.row', g), { each: 45, y: 10 });
  placeBead(false);
};
$('#arch').onclick = (e) => { const o = e.currentTarget.getAttribute('aria-expanded') !== 'true'; e.currentTarget.setAttribute('aria-expanded', String(o)); $('.arch').hidden = !o; };
$('#filter').oninput = (e) => {
  const q = e.target.value.toLowerCase();
  for (const g of $$('.grp-p')) {
    const rows = $$('.row', g), hit = rows.filter((r) => r.textContent.toLowerCase().includes(q) || g.textContent.toLowerCase().includes(q));
    if (q) g.dataset.open = String(hit.length > 0);
    for (const r of rows) r.style.display = !q || hit.includes(r) ? '' : 'none';
    g.style.display = !q || hit.length ? '' : 'none';
  }
  placeBead(false);
};
$('#fold-tree').onclick = () => { app.dataset.tree = 'off'; syncCtl('tree'); syncDrawerBg(); };
$('#fold-side').onclick = () => { app.dataset.side = 'off'; syncCtl('side'); syncDrawerBg(); };
$('#new-sess').onclick = () => say('nueva sesión · selecciona proyecto', 'k');

/* ── inspector ── */
function itab(name) {
  app.dataset.itab = name;
  for (const t of $$('.stab')) { t.classList.toggle('on', t.dataset.itab === name); t.setAttribute('aria-selected', String(t.dataset.itab === name)); }
  for (const s of $$('[data-pane]')) if (s.tagName === 'SECTION') s.hidden = s.dataset.pane !== name;
  if (app.dataset.side === 'off') { app.dataset.side = 'on'; syncCtl('side'); }
  jelly($$(`section[data-pane="${name}"] .card`), { each: 80 });
  if (name === 'estado') for (const m of $$('.meter')) { countUp($('.top b', m), 42); fillMeter($('.mt i', m), 0.42); }
}
for (const t of $$('.stab')) t.onclick = () => itab(t.dataset.itab);
for (const b of $$('[data-itab-go]')) b.onclick = () => itab(b.dataset.itabGo);

/* ── registro en vivo ── */
const log = $('#log'); let logN = 0;
const LOG = ['Read App.svelte (193 l)', 'Bash rg -n "Box" SidePanel.svelte', 'Edit styles/tokens.css +6 −2', 'subagente visual-ux: Read Tree.svelte', 'subagente funcional: inventario', 'Bash npm run build (esperando permiso)', 'contexto 42 %'];
function say(msg, cls = '') {
  const d = document.createElement('div'); if (cls) d.className = cls;
  d.textContent = `${new Date().toLocaleTimeString('es-CL')} ${msg}`;
  log.prepend(d); $('#log-n').textContent = ++logN; stamp(d);
}
LOG.forEach((m) => say(m));
setInterval(() => { if (app.dataset.st === 'trabajando') say(LOG[Math.floor(Math.random() * LOG.length)]); }, 3500);

/* ── permiso ── */
function permit(yes) {
  if (app.dataset.st !== 'permiso') return;
  say(yes ? 'permiso concedido: npm run build' : 'permiso denegado', yes ? 'k' : 'e');
  drip(yes ? 1 : 2); setCtl('st', yes ? 'trabajando' : 'vacio');
}
$('#perm-y').onclick = () => permit(true); $('#perm-n').onclick = () => permit(false);

/* ── composer ── */
const input = $('#input');
function send() {
  const v = input.value.trim(); if (!v) return;
  const u = document.createElement('div'); u.className = 'msg-u'; u.innerHTML = '<span class="pr">tú</span> ';
  u.append(document.createTextNode(v));
  $('#col').insertBefore(u, $('.msg-a')); stamp(u);
  input.value = ''; setCtl('st', 'trabajando'); say('enviado: ' + v); drip(1);
  $('#feed').scrollTop = 0;
}
$('#send').onclick = send; $('#stop').onclick = () => { setCtl('st', 'vacio'); say('detenido por el usuario', 'e'); };
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
for (const s of $$('[data-sug]')) s.onclick = () => { input.value = s.dataset.sug; input.focus(); };

/* ── terminal ── */
const TERM = { 'git status': 'On branch master\nChanges not staged: 4 archivos', help: 'git status · ls · date · clear', ls: 'crates  docs  prototypes  reviews', date: () => new Date().toString() };
function toggleTerm() { app.dataset.term = app.dataset.term === 'open' ? 'closed' : 'open'; syncCtl('term'); if (app.dataset.term === 'open') $('#term-in').focus(); }
$('#tgl-term').onclick = toggleTerm;
$('#term-in').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const cmd = e.target.value.trim(), out = $('#term-out');
  if (cmd === 'clear') out.textContent = '';
  else { const r = TERM[cmd]; out.append(Object.assign(document.createElement('div'), { textContent: `$ ${cmd}\n${cmd ? (typeof r === 'function' ? r() : r ?? `sh: ${cmd}: no encontrado`) : ''}`, style: 'white-space:pre-wrap' })); }
  e.target.value = ''; $('#term-body').scrollTop = 1e6;
});

/* ── paleta de comandos ── */
const CMDS = [['Nueva sesión', 'Ctrl N', () => $('#new-sess').click()], ['Alternar terminal', 'Ctrl `', toggleTerm], ['Plegar sesiones', '', () => $('#fold-tree').click()], ['Mostrar inspector', 'Alt I', () => { app.dataset.side = 'on'; syncCtl('side'); }], ['Ship it', '', () => $('#ship').click()], ['Apariencia', '', () => $('#look').click()], ['Vista: Misiones', '', () => $('.ico[data-view=mis]').click()], ['Vista: Uso', '', () => $('.ico[data-view=uso]').click()]];
let palSel = 0, palFrom = null;
function palRender() {
  const q = $('#pal-in').value.toLowerCase(), list = CMDS.filter((c) => c[0].toLowerCase().includes(q));
  palSel = Math.min(palSel, Math.max(list.length - 1, 0));
  $('#pal-list').innerHTML = ''; list.forEach((c, i) => { const li = document.createElement('li'); if (i === palSel) li.className = 'on'; li.innerHTML = `<span>${c[0]}</span><kbd>${c[1] || '↵'}</kbd>`; li.onclick = () => runPal(c); $('#pal-list').append(li); });
  return list;
}
function runPal(c) { closePal(); c[2](); }
function openPal() {
  palFrom = document.activeElement; $('#pal').hidden = false; $('#pal-in').value = ''; palSel = 0; palRender(); $('#pal-in').focus();
  if (!calm()) animate('.pal-box', { translateY: [-26, 0], scaleY: [0.88, 1], opacity: [0, 1], ease: 'outElastic(1, .6)', duration: 700 });
}
function closePal() { $('#pal').hidden = true; palFrom?.focus?.(); }
$('#open-pal').onclick = openPal;
$('#pal').onclick = (e) => { if (e.target === $('#pal')) closePal(); };
$('#pal-in').addEventListener('input', () => { palSel = 0; palRender(); });
$('#pal-in').addEventListener('keydown', (e) => {
  const list = palRender();
  if (e.key === 'ArrowDown') { palSel = (palSel + 1) % list.length; palRender(); e.preventDefault(); }
  if (e.key === 'ArrowUp') { palSel = (palSel + list.length - 1) % list.length; palRender(); e.preventDefault(); }
  if (e.key === 'Enter' && list[palSel]) runPal(list[palSel]);
  if (e.key === 'Tab') e.preventDefault();
});

/* ── apariencia ── */
const lookMenu = $('#look-menu');
const lookText = () => `apariencia: Goo · movimiento ${{ full: 'completo', subtle: 'sutil', none: 'ninguno' }[motion.level]} · clásico/mundo ▾`;
$('#look').onclick = $('#open-look').onclick = () => {
  lookMenu.hidden = !lookMenu.hidden;
  if (!lookMenu.hidden && !calm()) animate(lookMenu, { translateY: [20, 0], scaleY: [0.86, 1], opacity: [0, 1], ease: 'outElastic(1, .6)', duration: 650 });
};
for (const b of $$('[data-m]')) b.onclick = () => {
  document.body.dataset.motion = b.dataset.m; motion.level = b.dataset.m;
  for (const x of $$('[data-m]')) x.setAttribute('aria-pressed', String(x === b));
  $('#look').textContent = lookText();
  refreshInks();
};
$('#snd').onchange = (e) => { motion.sound = e.target.checked; drip(2); };
$('#to-world').onclick = () => say('Modo Mundo: no incluido en este prototipo', 'e');

/* ── teclado global ── */
addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#pal').hidden ? openPal() : closePal(); }
  else if (e.ctrlKey && e.key.toLowerCase() === 'p') { e.preventDefault(); $('#filter').focus(); }
  else if (e.ctrlKey && e.key === '`') { e.preventDefault(); toggleTerm(); }
  else if (e.key === 'Escape') { if (!$('#pal').hidden) closePal(); else if (!lookMenu.hidden) lookMenu.hidden = true; else if (!$('#launch').hidden) closeLaunch(); else if (app.dataset.st === 'trabajando' && !typing) $('#stop').click(); }
  else if (e.key === 'Tab' && !$('#launch').hidden) { e.preventDefault(); $('#launch-x').focus(); }
  else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const k = e.key.toLowerCase();
    if (k === 'y') permit(true); if (k === 'n') permit(false);
    if (k === 'r') retry(); if (k === 'l' && app.dataset.st === 'error') itab('registro'); if (k === 'a' && app.dataset.st === 'error') $('#err-help').click();
    const v = ['1', '2', '3', '4', '5'].indexOf(k); if (v >= 0) $$('.rail .ico[data-view]')[v].click();
  }
});

/* ── Ship it: la gota se hincha, se estira, suelta un hilo de perlas y llueve en producción ── */
const PHASE = [[0, 'llenando el depósito…'], [1, 'verificando build…'], [3, 'tensión crítica: cuello'], [4.5, 'se desprende el hilo'], [6.6, 'llueve en producción'], [8, 'deploy ok · en producción']];
const COUNT = [[0, 'T-3'], [1, 'T-2'], [2, 'T-1'], [3, 'T-0'], [4.5, '¡Ya!']];
let launchRaf = 0, shownPhase = -1, shownCount = -1, shipFrom = null;
$('#ship').onclick = () => {
  shipFrom = document.activeElement; $('#launch').hidden = false; shownPhase = shownCount = -1; launchScene.start();
  drip(3); cancelAnimationFrame(launchRaf); launchRaf = requestAnimationFrame(launchHud); $('#launch-x').focus();
};
function closeLaunch() { $('#launch').hidden = true; launchScene.stop(); cancelAnimationFrame(launchRaf); shipFrom?.focus?.(); }
$('#launch-x').onclick = closeLaunch;
function launchHud() {
  const t = launchScene.time();
  const pi = PHASE.findLastIndex((p) => t >= p[0]), ci = COUNT.findLastIndex((p) => t >= p[0]);
  if (ci !== shownCount) { shownCount = ci; slam($('#launch-n'), COUNT[ci][1]); }
  if (pi !== shownPhase) { shownPhase = pi; type($('#launch-t'), PHASE[pi][1], 500); if (pi === PHASE.length - 1) drip(4); }
  if (!$('#launch').hidden) launchRaf = requestAnimationFrame(launchHud);
}

/* ── reloj, latencia y contadores ── */
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('es-CL'); $('#ping').textContent = 1 + Math.floor(Math.random() * 3); }, 1000);
let sec = 192; setInterval(() => { if (app.dataset.st === 'trabajando') { sec++; $('#elapsed').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; } }, 1000);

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
$('#replay').onclick = bootSeq;
if (!calm()) bootSeq();
