/*
 * Entrada del tema «unix»: monta el panel FSN en el lateral, lee el estado de la maqueta (`data-mood`,
 * `data-subagents`, `.reduced-motion` y el árbol de sesiones) con MutationObserver y reparte el trabajo entre
 * tres piezas: paisaje WebGL (scene3d.js, three.js se descarga solo si hace falta), vista plana isométrica
 * (flat.js) y mascota-cubo (mascot.js). Un único bucle de animación a ≤30 fps que se detiene con la pestaña
 * oculta, con el panel fuera de vista o con movimiento reducido.
 *
 * Presupuesto aproximado: heap JS medido en Chromium ≈ 6 MiB con 3D (≈ 1,4 sin él); escena de ≈ 10 geometrías,
 * ≈ 45 llamadas y ≈ 1,3 k triángulos por fotograma; módulo three ≈ 1,3 MB sin comprimir (≈ 160 KB gz, caché HTTP).
 * GPU estimada ≈ 10–12 MiB con canvas ≈ 290×320 a DPR 2 (color + profundidad + MSAA 4×); la vista plana no usa GPU.
 * Sugerencia para el manifest: ramBudgetMiB ≈ 48 con 3D (margen del proceso GPU), ≈ 4 en vista plana.
 */
import { buildLayout } from './geom.js';
import { flatMarkup, FLAT_W, FLAT_H, shorten } from './flat.js';
import { createMascotDriver } from './mascot.js';

const FRAME_MS = 1000 / 30;
const MAX_DT = 0.1;
const TAGLINE = '¡Es un sistema Unix! Sé usarlo.';
const MOOD_NAME = { idle: 'en reposo', running: 'ejecutando', waiting: 'esperando permiso', ok: 'terminada', error: 'sin enlace' };

const root = document.documentElement;
const mascots = createMascotDriver();
const panel = {};
let model = { sessions: [], mood: 'idle', subs: 0, reduced: false };
let userView = 'auto';
let scene = null;
let sceneLoad = 0;
let webglBroken = false;
let inView = true;
let rafId = 0;
let last = 0;
let clock = 0;

/** Comprueba si el navegador puede crear WebGL sin dejar el contexto de prueba vivo. */
function webglAvailable() {
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') || probe.getContext('webgl');
  if (!gl) return false;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return true;
}

/** Lee del DOM de la maqueta las sesiones (proyecto, estado, activa, subagentes). */
function readSessions() {
  const tabs = [...document.querySelectorAll('.tab')].map((t) => ({
    label: t.querySelector('.tab__label')?.textContent ?? '',
    subs: parseInt((t.querySelector('.subs')?.textContent ?? '').replace(/\D/g, ''), 10) || 0,
  }));
  const activeSubs = parseInt(root.dataset.subagents ?? '0', 10) || 0;
  const out = [];
  document.querySelectorAll('#tree-scroll .proj').forEach((proj) => {
    const project = (proj.getAttribute('aria-label') ?? '').replace(/^Proyecto /, '');
    proj.querySelectorAll('.sess').forEach((btn) => {
      const label = btn.querySelector('.sess__label')?.textContent ?? '';
      const active = btn.getAttribute('aria-current') === 'true';
      out.push({
        id: `${project}/${label}`,
        project,
        label,
        status: btn.querySelector('.status')?.dataset.s ?? 'idle',
        active,
        subs: active ? activeSubs : tabs.find((t) => t.label === label)?.subs ?? 0,
      });
    });
  });
  return out;
}

function readState() {
  return {
    mood: root.dataset.mood || 'idle',
    subs: parseInt(root.dataset.subagents ?? '0', 10) || 0,
    reduced: root.classList.contains('reduced-motion') || root.dataset.motion === 'none',
  };
}

/** Vista efectiva: la plana si hay movimiento reducido, WebGL roto o el usuario la eligió. */
function effectiveView() {
  return model.reduced || webglBroken || userView === 'flat' ? 'flat' : '3d';
}

function buildPanel() {
  const side = document.querySelector('.side__body');
  const el = document.createElement('section');
  el.className = 'fsn';
  el.setAttribute('aria-label', 'Navegador de archivos 3D (fsn)');
  el.innerHTML = `
    <header class="fsn__bar"><span class="fsn__title">fsn <span class="fsn__path">/agent-team</span></span>
      <div class="fsn__switch" role="group" aria-label="Tipo de vista">
        <button type="button" data-v="3d" aria-pressed="true">3D</button><button type="button" data-v="flat" aria-pressed="false">Plano</button>
      </div></header>
    <div class="fsn__view" role="img"><div class="fsn__labels" aria-hidden="true"></div>
      <svg class="fsn__flat" viewBox="0 0 ${FLAT_W} ${FLAT_H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"></svg></div>
    <p class="fsn__info"><span class="fsn__sel"></span><span class="fsn__meta num"></span></p>
    <p class="fsn__tagline">${TAGLINE}</p>`;
  side.prepend(el);
  Object.assign(panel, {
    el,
    view: el.querySelector('.fsn__view'),
    flat: el.querySelector('.fsn__flat'),
    sel: el.querySelector('.fsn__sel'),
    meta: el.querySelector('.fsn__meta'),
    btn3d: el.querySelector('[data-v="3d"]'),
    btnFlat: el.querySelector('[data-v="flat"]'),
  });
  el.querySelector('.fsn__switch').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b || b.disabled) return;
    userView = b.dataset.v === 'flat' ? 'flat' : 'auto';
    syncView();
  });
}

/** Texto accesible y barra de información del panel. */
function renderInfo() {
  const active = model.sessions.find((s) => s.active);
  const subsTxt = model.subs > 0 ? `${model.subs} ${model.subs === 1 ? 'subagente' : 'subagentes'}` : 'sin subagentes';
  panel.sel.textContent = active ? `/${active.project}/${shorten(active.label, 24)}` : '/';
  panel.meta.textContent = `${MOOD_NAME[model.mood] ?? model.mood} · ×${model.subs}`;
  panel.view.setAttribute('aria-label', `Árbol de ${model.sessions.length} sesiones; activa: ${active?.label ?? 'ninguna'}, ${MOOD_NAME[model.mood] ?? model.mood}, ${subsTxt}.`);
}

function renderFlat() {
  if (!model.sessions.length) { panel.flat.replaceChildren(); return; }
  panel.flat.innerHTML = flatMarkup(buildLayout(model.sessions), model.mood, Math.min(8, model.subs));
}

/** Destruye el renderer WebGL y deja sólo la vista plana. */
function destroyScene() {
  sceneLoad += 1;
  scene?.dispose();
  scene = null;
}

/** Carga three.js bajo demanda y crea el paisaje; si falla, cae a la vista plana. */
async function ensureScene() {
  if (scene || webglBroken) return;
  const ticket = ++sceneLoad;
  if (!webglAvailable()) { webglBroken = true; syncView(); return; }
  try {
    const mod = await import('./scene3d.js');
    if (ticket !== sceneLoad || effectiveView() !== '3d') return;
    scene = mod.createScene(panel.view, { onLost: () => { webglBroken = true; destroyScene(); syncView(); } });
    scene.setModel(model.sessions);
    scene.setMood(model.mood, model.subs);
    start();
  } catch (err) {
    console.warn('[unix] sin paisaje 3D, se usa la vista plana', err);
    webglBroken = true;
    syncView();
  }
}

/** Alinea panel, botones y renderer con la vista efectiva. */
function syncView() {
  const view = effectiveView();
  panel.el.dataset.view = view;
  panel.el.dataset.why = model.reduced ? 'reduced' : webglBroken ? 'no-webgl' : userView === 'flat' ? 'user' : '';
  panel.btn3d.setAttribute('aria-pressed', String(view === '3d'));
  panel.btnFlat.setAttribute('aria-pressed', String(view === 'flat'));
  panel.btn3d.disabled = model.reduced || webglBroken;
  panel.btn3d.title = model.reduced ? 'Movimiento reducido: vista plana' : webglBroken ? 'WebGL no disponible' : '';
  if (view === 'flat') { destroyScene(); renderFlat(); } else { void ensureScene(); }
  schedule();
}

/** Aplica el estado del <html> y repinta lo que dependa de él. */
function onState() {
  const next = readState();
  const motionChanged = next.reduced !== model.reduced;
  model = { ...model, ...next, sessions: readSessions() };
  renderInfo();
  scene?.setModel(model.sessions);
  scene?.setMood(model.mood, model.subs);
  if (motionChanged) syncView();
  else if (effectiveView() === 'flat') renderFlat();
  schedule();
}

/** Redibuja la mascota estática (movimiento reducido o bucle detenido). */
function poseMascots() {
  mascots.mount();
  mascots.update(0, clock, model.mood, { reduced: true });
}

function shouldAnimate() {
  return !model.reduced && !document.hidden;
}

/** Arranca o detiene el bucle según visibilidad, panel en pantalla y movimiento reducido. */
function schedule() {
  if (shouldAnimate()) { start(); return; }
  stop();
  poseMascots();
}

function start() {
  if (rafId || !shouldAnimate()) return;
  last = performance.now();
  rafId = requestAnimationFrame(loop);
}

function stop() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
}

function loop(now) {
  rafId = requestAnimationFrame(loop);
  if (now - last < FRAME_MS) return;
  const dt = Math.min(MAX_DT, (now - last) / 1000);
  last = now;
  clock += dt;
  mascots.update(dt, clock, model.mood, { reduced: false });
  if (scene && inView) scene.frame(dt, clock);
}

function observe() {
  const queue = () => queueMicrotask(onState);
  new MutationObserver(queue).observe(root, { attributes: true, attributeFilter: ['data-mood', 'data-subagents', 'data-motion', 'class'] });
  const tree = document.getElementById('tree-scroll');
  new MutationObserver(queue).observe(tree, { childList: true, subtree: true });
  new MutationObserver(() => { mascots.mount(); if (!rafId) poseMascots(); }).observe(document.body, { childList: true, subtree: true });
  new ResizeObserver(() => scene?.resize()).observe(panel.view);
  new IntersectionObserver((entries) => { inView = entries[entries.length - 1].isIntersecting; }).observe(panel.view);
  document.addEventListener('visibilitychange', schedule);
  addEventListener('pagehide', destroyScene);
}

/** Mide el coste real del paisaje para dimensionar `ramBudgetMiB` (solo lectura, usado por las pruebas). */
window.TEMA_UNIX = {
  stats: () => ({
    view: panel.el?.dataset.view,
    scene: scene ? scene.stats() : null,
    heapMiB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
  }),
};

buildPanel();
model = { ...model, ...readState(), sessions: readSessions() };
renderInfo();
observe();
syncView();
poseMascots();
