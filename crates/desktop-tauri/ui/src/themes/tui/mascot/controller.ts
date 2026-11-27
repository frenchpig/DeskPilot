import { animate, spring } from 'animejs';
import type { MotionLevel } from '../../../lib/motion/engine.ts';
import { MOTION } from '../motion.config.ts';
import { REST, SIZES, buildGrid, compose, type ArtKind, type ArtSize, type ArtState, type Grid, type Role, type Sim } from './art.ts';
import { PHRASES, createBubble, type Bubble } from './bubble.ts';

const M = MOTION.mascot;
const FALLBACK_FONT = "'JetBrains Mono Variable', 'Cascadia Mono', Consolas, ui-monospace, monospace";

/** Color y opacidad de cada rol de la rejilla, más el color base del estado (el resplandor de los ojos). */
export type Palette = Record<Role, readonly [string, number]> & { base: string };

/** Variable de color del tema que da el color base de cada estado. */
const BASE_VAR: Readonly<Record<ArtState, string>> = { running: '--accent', waiting: '--warn', idle: '--info', error: '--danger' };

/**
 * Paleta de un estado: los roles siguen la idea de roles semánticos (base, tenue, flotante, ojo, acento, suelo, aviso, info, error).
 *
 * @param mood estado de la mascota.
 * @param css lector de variables CSS (inyectable para las pruebas); devuelve cadena vacía si no existe.
 * @returns color y opacidad por rol.
 */
export function paletteOf(mood: ArtState, css: (name: string) => string): Palette {
  const v = (name: string, fallback = '#fff'): string => css(name) || fallback;
  const base = v(BASE_VAR[mood]);
  return {
    b: [base, 1], d: [base, 0.5], f: [base, 0.85], e: [v('--fg'), 1], a: ['#ffffff', 0.95],
    g: [v('--fg-subtle'), 0.8], w: [v('--warn'), 1], c: [v('--info'), 1], r: [v('--danger'), 1], base,
  };
}

const rootVar = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Opciones de una mascota de celdas. */
export interface MascotOptions {
  size: ArtSize;
  /** Cuerpo de letra en px (el tamaño de la rejilla fija columnas y filas, no la escala). */
  font: number;
  kind: ArtKind;
  state: ArtState;
  /** Nivel de movimiento efectivo en este momento. */
  level: () => MotionLevel;
  /** Elemento del globo de texto; sin él la mascota no habla. */
  bubble?: HTMLElement;
}

/** Mascota sobre un canvas: lo que la interfaz necesita para cambiar su estado, tocarla o soltarla. */
export interface MascotHandle {
  /** Cambia de estado o de mascota con la mezcla por celdas (y la frase del globo); sin movimiento cambia de golpe. */
  setState(state: ArtState, kind?: ArtKind): void;
  /** Reacciona a un toque: agachada, salto y ráfaga de glifos (solo con movimiento completo). */
  poke(): void;
  /** Libera el bucle, los oyentes, las animaciones y el globo. */
  destroy(): void;
}

/* ───────── bucle y puntero compartidos ───────── */

interface Loop { step: (now: number) => void }
const loops = new Set<Loop>();
const pointer = { x: 0, y: 0, on: false };
let frame = 0;

const onPointer = (e: PointerEvent): void => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.on = true;
};

/** Un solo `requestAnimationFrame` sirve a todas las mascotas; se detiene solo cuando no queda ninguna. */
function pump(now: number): void {
  frame = loops.size > 0 ? requestAnimationFrame(pump) : 0;
  if (document.hidden) return;
  for (const l of loops) l.step(now);
}

function addLoop(l: Loop): () => void {
  if (loops.size === 0) addEventListener('pointermove', onPointer, { passive: true });
  loops.add(l);
  if (frame === 0) frame = requestAnimationFrame(pump);
  return () => {
    loops.delete(l);
    if (loops.size === 0) {
      removeEventListener('pointermove', onPointer);
      cancelAnimationFrame(frame);
      frame = 0;
      pointer.on = false;
    }
  };
}

/** Número de bucles vivos (para las pruebas). */
export const liveLoops = (): number => loops.size;

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const between = ([a, b]: readonly number[]): number => a + Math.random() * (b - a);

/**
 * Crea una mascota de celdas sobre un canvas: parpadeo, mirada al cursor, aliento, vistazos de reposo, hover, toque y
 * mezcla por celdas al cambiar de estado. Port del controlador del prototipo `tui-revamp/mascots.js`. Con movimiento
 * «ninguno» (o la ventana sin foco) la pose queda congelada y se pinta una sola vez; con «sutil» va a la mitad de fotogramas.
 *
 * @param cv canvas destino, ya dentro del documento.
 * @param opts tamaño, mascota, estado y lector del nivel de movimiento.
 * @returns manejador para cambiar de estado, tocar y liberar; inerte si el canvas no tiene contexto 2D.
 */
export function createMascot(cv: HTMLCanvasElement, opts: MascotOptions): MascotHandle {
  const ctx = cv.getContext('2d');
  if (!ctx) return { setState: () => undefined, poke: () => undefined, destroy: () => undefined };
  const S = SIZES[opts.size];
  const bubble: Bubble | null = opts.bubble ? createBubble(opts.bubble, opts.level) : null;
  const sim: Sim = { ...REST, mood: opts.state };
  const ptr = { x: 0, y: 0 };
  const pals = new Map<ArtState, Palette>();
  let kind = opts.kind;
  let family = FALLBACK_FONT;
  let cw = 6;
  let ch = 12;
  let dpr = 1;
  let last = 0;
  let t0 = 0;
  let from: Grid | null = null;
  let lastGrid: Grid | null = null;
  let morph = 1;
  let lastKey = '';
  let nextBlink = 1.6;
  let blinkAt = -9;
  let nextPeek = 5;
  let peekAt = -9;
  let visible = true;
  let tween: { cancel(): unknown } | null = null;
  const quiet = (): boolean => opts.level() === 'none' || document.hidden;

  /** Mide la celda con la tipografía real y deja el canvas en `cols × rows` celdas. */
  function measure(): void {
    dpr = window.devicePixelRatio || 1;
    family = rootVar('--font-mono') || FALLBACK_FONT;
    ctx!.font = `${opts.font}px ${family}`;
    cw = Math.max(4, ctx!.measureText('M').width || opts.font * 0.6);
    ch = Math.round(opts.font * 1.32);
    cv.width = Math.ceil(S.cols * cw * dpr);
    cv.height = S.rows * ch * dpr;
    cv.style.width = `${Math.ceil(S.cols * cw)}px`;
    cv.style.height = `${S.rows * ch}px`;
    lastKey = '';
  }

  const palette = (mood: ArtState): Palette => {
    let p = pals.get(mood);
    if (!p) pals.set(mood, (p = paletteOf(mood, rootVar)));
    return p;
  };

  /** Dibuja una rejilla con el color de cada celda; los ojos llevan un resplandor del color base. */
  function paint(g: Grid): void {
    const c = ctx!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, cv.width, cv.height);
    c.font = `${opts.font}px ${family}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let i = 0; i < g.c.length; i++) {
      const glyph = g.c[i];
      if (glyph === ' ') continue;
      const p = palette(g.m[i]);
      const [color, alpha] = p[g.r[i]];
      const glow = g.r[i] === 'e';
      c.globalAlpha = alpha;
      c.fillStyle = color;
      c.shadowColor = glow ? p.base : 'transparent';
      c.shadowBlur = glow ? 5 : 0;
      c.fillText(glyph, ((i % g.w) + 0.5) * cw, (Math.floor(i / g.w) + 0.5) * ch);
    }
    c.globalAlpha = 1;
    c.shadowBlur = 0;
  }

  /** Salto de anticipación: agacharse, subir y caer con muelle. */
  function hop(): void {
    const H = M.hop;
    void animate(sim, { hop: [{ to: H.crouch, duration: H.down }, { to: -H.up, duration: H.rise, ease: 'outQuad' }, { to: 0, duration: H.fall, ease: spring(H.spring) }] });
  }

  function poke(): void {
    if (opts.level() !== 'full') return;
    void animate(sim, { poke: [{ to: 1, duration: 1 }, { to: 0, duration: M.poke, ease: 'linear' }] });
    hop();
  }

  const hover = (v: number): void => {
    if (opts.level() === 'none') sim.hover = v;
    else void animate(sim, { hover: v, duration: v ? M.hover.in : M.hover.out, ease: 'outQuad' });
  };
  const enter = (): void => hover(1);
  const leave = (): void => hover(0);
  const track = (e: PointerEvent): void => {
    ptr.x = e.clientX;
    ptr.y = e.clientY;
  };
  const host = cv.closest('button') ?? cv;
  host.addEventListener('pointerenter', enter);
  host.addEventListener('pointerleave', leave);
  host.addEventListener('focus', enter);
  host.addEventListener('blur', leave);
  host.addEventListener('click', poke);
  window.addEventListener('pointermove', track, { passive: true });

  function setState(mood: ArtState, next: ArtKind = kind): void {
    if (mood === sim.mood && next === kind) return;
    const first = lastGrid === null;
    from = lastGrid;
    const moodChanged = mood !== sim.mood;
    sim.mood = mood;
    kind = next;
    if (moodChanged && !first) bubble?.say(PHRASES[mood]);
    tween?.cancel();
    if (quiet() || !from) {
      morph = 1;
      lastKey = '';
      return;
    }
    morph = 0;
    hop();
    const mo = { p: 0 };
    tween = animate(mo, { p: 1, duration: M.morph.ms, ease: 'linear', onUpdate: () => { morph = mo.p; } });
  }

  /** Avanza la simulación: tiempo, fotograma, aliento, parpadeo, vistazo y mirada. */
  function simulate(now: number, dt: number): void {
    const subtle = opts.level() === 'subtle';
    sim.t = (now - t0) / 1000;
    sim.f = Math.floor(sim.t * (subtle ? M.fpsSubtle : M.fps));
    sim.breath = Math.sin((sim.t * Math.PI * 2) / M.breathe);
    if (sim.t > nextBlink) {
      blinkAt = sim.t;
      nextBlink = sim.t + (Math.random() < 0.2 ? 0.28 : between(M.blinkEvery));
    }
    const bt = (sim.t - blinkAt) / (M.blinkMs / 1000);
    sim.blink = bt >= 0 && bt <= 1 ? 1 - Math.abs(bt * 2 - 1) : 0;
    if (sim.t > nextPeek) {
      peekAt = sim.t;
      nextPeek = sim.t + between(M.peek.every);
    }
    sim.peek = sim.t - peekAt < M.peek.ms / 1000 ? 1 : 0;
    if (pointer.on) {
      const r = cv.getBoundingClientRect();
      const tx = clamp((ptr.x - (r.left + r.width / 2)) / M.gaze.rangeX, -1, 1);
      const ty = clamp((ptr.y - (r.top + r.height / 2)) / M.gaze.rangeY, -1, 1);
      const e = 1 - Math.pow(1 - M.gaze.ease, dt * 60) * (subtle ? 1.4 : 1);
      sim.gx += (tx - sim.gx) * e;
      sim.gy += (ty - sim.gy) * e;
    }
  }

  function step(now: number): void {
    if (!cv.isConnected || !visible) return;
    if (quiet()) {
      const key = `${kind}|${sim.mood}|${dpr}|${cv.width}`;
      if (key === lastKey) return;
      lastKey = key;
      lastGrid = buildGrid(kind, opts.size, { ...sim, ...REST });
      paint(lastGrid);
      return;
    }
    const subtle = opts.level() === 'subtle';
    if (now - last < 1000 / (subtle ? M.fpsSubtle : M.fps)) return;
    const dt = Math.min(0.2, (now - last) / 1000 || 0.08);
    last = now;
    simulate(now, dt);
    lastKey = '';
    const g = buildGrid(kind, opts.size, subtle ? { ...sim, hop: 0, poke: 0 } : sim);
    lastGrid = g;
    paint(morph < 1 && from ? compose(from, g, morph) : g);
  }

  measure();
  void document.fonts?.ready.then(measure);
  const watch = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; }) : null;
  watch?.observe(cv);
  t0 = performance.now();
  const stop = addLoop({ step });
  step(t0 + 1000);

  return {
    setState,
    poke,
    destroy() {
      stop();
      watch?.disconnect();
      tween?.cancel();
      bubble?.dispose();
      window.removeEventListener('pointermove', track);
      host.removeEventListener('pointerenter', enter);
      host.removeEventListener('pointerleave', leave);
      host.removeEventListener('focus', enter);
      host.removeEventListener('blur', leave);
      host.removeEventListener('click', poke);
    },
  };
}
