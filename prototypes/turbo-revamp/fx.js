/* Coreografía de Turbo Azul con anime.js v4: todo a saltos (steps), como un IDE de DOS que no interpola. Zoom F5 y apertura de ventana, diálogo de compilación con contador de líneas, Error 200 y Ship it (Make → Linking → Run). Solo transform y opacity; el canvas del fuego es libre. Tiempos en motion.config.js. */
import { animate, createTimeline, stagger } from 'anime';
import { calm, k, motion as M } from './motion.config.js';
import { createFire } from './scenes.js';

const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Entrada escalonada: cada elemento llega a saltos desde la izquierda con la opacidad. */
export function cutIn(targets, { each = M.cut.each, ms = M.cut.ms } = {}) {
  const els = typeof targets === 'string' ? $$(targets) : targets;
  if (calm() || !els.length) return;
  animate(els, { opacity: [0, 1], translateX: [M.cut.x, 0], duration: ms * k(), delay: stagger(each * k()), ease: M.cut.ease });
}

/** Desliza la barra de selección cian hasta `y` (px dentro del contenedor) con alto `h`. */
export function slideSel(sel, y, h) {
  sel.style.height = `${h}px`;
  if (calm()) { sel.style.transform = `translateY(${y}px)`; return; }
  animate(sel, { translateY: y, duration: M.slide.ms * k(), ease: M.slide.ease });
}

/** Salto breve de mascota y chips al cambiar de estado. */
export function pop(el) {
  if (calm()) return;
  const p = M.pop;
  animate(el, { translateY: [{ to: p.lift, duration: p.up }, { to: 0, duration: p.down, ease: p.ease }] });
}

/** Cuenta animada de 0 a `to` con sufijo. */
export function countUp(el, to, suffix = ' %') {
  if (calm()) { el.textContent = to + suffix; return; }
  const o = { v: 0 };
  animate(o, { v: to, duration: M.count.ms * k(), ease: M.count.ease, onUpdate: () => { el.textContent = Math.round(o.v) + suffix; } });
}

/** Rellena una barra (hijo `i` escalado en X) hasta `ratio` 0..1. */
export function fillBar(el, ratio) {
  const bar = el.firstElementChild;
  if (calm()) { bar.style.transform = `scaleX(${ratio})`; return; }
  animate(bar, { scaleX: [0, ratio], duration: M.fill.ms * k(), ease: M.fill.ease });
}

/**
 * Zoom F5: la ventana parte del rectángulo `from` y crece a su sitio actual en pasos (transform, sin tocar el layout).
 * @param {HTMLElement} el Ventana ya colocada en su destino.
 * @param {DOMRect} from Rectángulo anterior (getBoundingClientRect antes del cambio).
 */
export function zoomFrom(el, from) {
  if (calm()) return;
  const to = el.getBoundingClientRect();
  if (!to.width || !to.height) return;
  const sx = from.width / to.width, sy = from.height / to.height;
  const dx = from.left - to.left, dy = from.top - to.top;
  animate(el, { translateX: [dx, 0], translateY: [dy, 0], scaleX: [sx, 1], scaleY: [sy, 1], duration: M.zoom.ms * k(), ease: M.zoom.ease });
}

/**
 * Apertura de ventana al cambiar de vista: un marco doble nace del botón del rail y crece hasta la ventana activa; `mid` cambia el contenido a mitad.
 * @param {HTMLElement} frame Marco `.zoombox`.
 * @param {DOMRect} a Rectángulo de origen.
 * @param {DOMRect} b Rectángulo de destino.
 * @param {() => void} [mid] Cambio a mitad del trayecto.
 */
export function openWindow(frame, a, b, mid) {
  if (calm()) { mid?.(); return; }
  const ms = M.open.ms * k();
  const place = (r) => { frame.style.left = `${r.left}px`; frame.style.top = `${r.top}px`; frame.style.width = `${r.width}px`; frame.style.height = `${r.height}px`; };
  place(b);
  frame.hidden = false;
  const sx = a.width / b.width, sy = a.height / b.height;
  createTimeline({ defaults: { ease: M.open.ease } })
    .add(frame, { translateX: [a.left - b.left, 0], translateY: [a.top - b.top, 0], scaleX: [sx, 1], scaleY: [sy, 1], opacity: [1, 1], duration: ms }, 0)
    .call(() => mid?.(), ms * 0.55)
    .add(frame, { opacity: [1, 0], duration: ms * 0.4, ease: 'linear' }, ms)
    .call(() => { frame.hidden = true; });
}

/** Menú desplegable: baja a saltos con la sombra dura. */
export function menuIn(el) {
  if (calm()) return;
  animate(el, { opacity: [0, 1], translateY: [-6, 0], duration: M.menu.ms * k(), ease: M.menu.ease });
}

/** Aparición del diálogo de permiso: cae a saltos y se asienta. */
export function permitIn(card) {
  if (calm()) return;
  const P = M.permit;
  animate(card, { translateY: [P.y, 0], opacity: [0, 1], duration: P.ms * k(), ease: P.ease });
}

/**
 * Error 200: la ventana tiembla un instante y el diálogo rojo cae de un golpe.
 * @param {HTMLElement} win Ventana que tiembla.
 * @param {HTMLElement} dlg Diálogo del error.
 */
export function errorDrop(win, dlg) {
  if (calm()) return;
  animate(win, { translateX: M.err.shake });
  animate(dlg, { translateY: [-60, 0], opacity: [0, 1], duration: M.err.drop, ease: M.slide.ease });
}

/** Globo de la mascota: entra de lado a saltos y se retira solo. */
export function say(bubble, text, hold = M.bubble.hold) {
  const B = M.bubble;
  bubble.hidden = false; bubble.style.opacity = 1; bubble.textContent = text;
  if (!calm()) animate(bubble, { translateX: [B.x, 0], duration: B.in, ease: B.ease });
  clearTimeout(say.t);
  say.t = setTimeout(() => { animate(bubble, { opacity: 0, duration: B.out, ease: 'linear', onComplete: () => { bubble.hidden = true; } }); }, hold);
}

/** Dígito grande de la fase: cae con escala y se fija. */
export function slam(el, text) {
  el.textContent = text;
  if (!calm()) animate(el, { scale: [M.slam.from, 1], opacity: [0, 1], duration: M.slam.ms, ease: M.slam.ease });
}

/* ── Diálogo de compilación: archivo, contador de líneas y barra de progreso ── */

/**
 * Construye el diálogo de compilación dentro de `root` y devuelve su control.
 * @param {HTMLElement} root Contenedor `.cdlg`.
 * @returns {{run: (o: {file: string, total: number, ms: number, status: string}) => Promise<void>, set: (p: number, o?: object) => void, reset: () => void}} Control: `run` anima y resuelve al terminar; `set` fija un progreso 0..1.
 */
export function createCompile(root) {
  root.innerHTML = `
    <div class="dtb"><i class="ln"></i><b>Compilar</b><i class="ln"></i></div>
    <dl class="cinfo"><dt>Archivo principal</dt><dd class="cf">—</dd><dt>Línea</dt><dd class="cl">0</dd><dt>Memoria libre</dt><dd>3128K</dd><dt>Estado</dt><dd class="cs">—</dd></dl>
    <div class="cbar" role="progressbar" aria-label="Progreso de compilación"><i></i><u></u></div>
    <div class="cfoot"><span class="ct">Total: 0 líneas</span><span class="cp">0 %</span></div>`;
  const f = (s) => root.querySelector(s), bar = f('.cbar i');
  let total = 1, anim = null;

  const set = (p, o = {}) => {
    if (o.file) f('.cf').textContent = o.file;
    if (o.status) f('.cs').textContent = o.status;
    if (o.total) { total = o.total; f('.ct').textContent = `Total: ${total} líneas`; }
    bar.style.transform = `scaleX(${p})`;
    f('.cl').textContent = Math.round(p * total);
    f('.cp').textContent = `${Math.round(p * 100)} %`;
  };

  return {
    set,
    reset: () => { anim?.pause(); set(0, { status: '—' }); },
    run({ file, total: t, ms, status }) {
      set(0, { file, status, total: t });
      if (calm()) { set(1); return Promise.resolve(); }
      return new Promise((done) => {
        const o = { p: 0 };
        anim = animate(o, { p: 1, duration: ms * k(), ease: 'linear', onUpdate: () => set(Math.floor(o.p * 24) / 24), onComplete: () => { set(1); done(); } });
      });
    },
  };
}

/**
 * Recompilar tras un error: abre el diálogo en `host`, cuenta líneas y ejecuta `mid` al terminar.
 * @param {HTMLElement} host Contenedor `.compile` (overlay con un `.cdlg`).
 * @param {() => void} mid Acción al terminar (volver a trabajando).
 * @param {{file?: string, total?: number}} [o] Archivo y total de líneas.
 */
export async function recompile(host, mid, { file = 'MIGRATE.PAS', total = 1480 } = {}) {
  const dlg = host.querySelector('.cdlg');
  host.hidden = false;
  host.__c ??= createCompile(dlg);
  if (!calm()) animate(dlg, { translateY: [-40, 0], opacity: [0, 1], duration: M.permit.ms * k(), ease: M.permit.ease });
  await host.__c.run({ file, total, ms: M.compile.ms, status: 'Compilando…' });
  host.__c.set(1, { status: 'Compilación correcta' });
  await new Promise((r) => setTimeout(r, calm() ? 0 : M.compile.hold));
  host.hidden = true;
  mid();
}

/* ── Ship it: Make → Linking → Run, con la pantalla de ejecución y el fuego de texto ── */

const RUN_LINES = [
  [0.0, 'C:\\PRODUCCION> turbo make deploy'],
  [0.5, 'Turbo Pascal 7.0  Copyright (c) 1983,92 Borland'],
  [1.1, 'Subiendo build ........ 100 %'],
  [1.8, 'Reiniciando servicio ... OK'],
  [2.5, 'Programa terminado con código 0'],
  [3.1, 'deploy ok · en producción'],
];

/**
 * Prepara Ship it dentro de `root` (.launch).
 * @param {HTMLElement} root Contenedor con `.l-make` (diálogo), `.l-run` (pantalla negra) y `.l-fire` (canvas).
 * @param {{onPhase?: (i: number, text: string) => void, bell?: (n: number) => void}} cb Notificaciones de fase y pitido.
 * @returns {{start: () => void, stop: () => void, time: () => number}} Control; el bucle del fuego se detiene al cerrar.
 */
export function createLaunch(root, { onPhase = () => {}, bell = () => {} } = {}) {
  const S = M.ship, make = root.querySelector('.l-make'), run = root.querySelector('.l-run'), out = root.querySelector('.l-out');
  const cdlg = createCompile(make.querySelector('.cdlg')), fire = createFire(root.querySelector('.l-fire'));
  const T = { make: S.make / 1000, link: S.link / 1000 }, runStart = T.make + T.link + 0.3;
  let t0 = 0, clock = null, phase = -1, lines = 0;

  /** Pinta el estado de la secuencia en el instante `t` (s). */
  const render = (t) => {
    if (t < T.make) { enter(0, 'Make: compilando…'); cdlg.set(t / T.make, { file: 'PRODUCCION.PAS', status: 'Make', total: 1480 }); }
    else if (t < T.make + T.link) { enter(1, 'Linking…'); cdlg.set((t - T.make) / T.link, { status: 'Linking', file: 'PRODUCCION.EXE', total: 96 }); }
    else if (t < runStart) { enter(1, 'Linking…'); cdlg.set(1, { status: 'Listo' }); }
    else {
      if (phase < 2) enter(2, 'Run: PRODUCCION.EXE');
      const r = t - runStart, n = RUN_LINES.filter((l) => l[0] <= r).length;
      if (n !== lines) { lines = n; out.textContent = RUN_LINES.slice(0, n).map((l) => l[1]).join('\n') + (n < RUN_LINES.length ? '\n_' : ''); if (n === RUN_LINES.length) enter(3, 'deploy ok · en producción'); }
    }
  };

  const enter = (i, text) => {
    if (i === phase) return;
    phase = i; onPhase(i, text);
    root.dataset.phase = ['make', 'link', 'run', 'ok'][i];
    if (i === 2) { make.hidden = true; run.hidden = false; fire.start(); bell(2); if (!calm()) animate(run, { opacity: [0, 1], duration: 200, ease: 'linear' }); }
    if (i === 3) bell(4);
  };

  return {
    time: () => (t0 ? (performance.now() - t0) / 1000 : 0),
    start() {
      clock?.pause(); t0 = performance.now(); phase = -1; lines = 0; out.textContent = '';
      make.hidden = false; run.hidden = true; fire.stop(); cdlg.reset(); bell(1);
      const total = runStart + RUN_LINES.at(-1)[0] + 0.6;
      if (calm()) { t0 = performance.now() - total * 1000; render(total); return; }
      animate(make.querySelector('.cdlg'), { translateY: [-60, 0], opacity: [0, 1], duration: S.make * 0.2, ease: M.slide.ease });
      const o = { t: 0 };
      clock = animate(o, { t: total, duration: total * 1000, ease: 'linear', onUpdate: () => render(o.t) });
    },
    stop() { clock?.pause(); fire.stop(); t0 = 0; },
  };
}
