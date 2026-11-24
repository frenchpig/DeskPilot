import type { EffectContext } from '../../lib/theme/types.ts';
import type { Cells } from './cells.ts';
import { startChoreo } from './choreo.ts';
import { mountDeskbar } from './deskbar.ts';
import { MOTION } from './motion.config.ts';

/** Espera antes de cargar three.js tras montar la piel (la interfaz pinta primero). */
const CELLS_IDLE_MS = 400;

/**
 * Indica si el estado de sesión pasó a «error» (el tirón del marco solo salta en la transición, no mientras dura).
 *
 * @param before valor anterior de `data-st` en la raíz, o `null`.
 * @param after valor actual.
 * @returns `true` si acaba de entrar en error.
 */
export function enteredError(before: string | null, after: string | null): boolean {
  return after === 'error' && before !== 'error';
}

/**
 * Indica si el estado de sesión pide el borde de alerta de la capa de celdas (error o sin servicio).
 *
 * @param state valor de `data-st` en la raíz, o `null`.
 * @returns `true` mientras dura el fallo.
 */
export function alertWanted(state: string | null): boolean {
  return state === 'error' || state === 'desconectado';
}

/**
 * Cuadros WAAPI del tirón de error: desplazamientos de celda de la capa del marco (solo `transform`).
 *
 * @returns los cuadros con su `offset`, terminando en reposo.
 */
export function hitFrames(): Keyframe[] {
  return [{ offset: 0, transform: 'none' }, ...MOTION.hit.shake.map((f) => ({ offset: f.at, transform: `translate(${f.x}px, ${f.y}px)` }))];
}

/** Lo que el observador de estado dispara; cada pieza decide por sí misma si hay movimiento. */
interface StateHooks {
  hit(): void;
  changed(): void;
  alert(on: boolean): void;
  glitch(): void;
}

/**
 * Observa `data-st` en la raíz y reparte cada cambio: tirón del marco y de la cabecera, glitch y destello al entrar en
 * error, destello de diff en cualquier otro cambio y borde de alerta mientras dura el fallo. La capa del marco es `fixed`
 * y está aparte de `.shell`, así que el golpe no crea contextos de apilamiento sobre la interfaz.
 *
 * @param frame capa del marco.
 * @param root raíz que publica `data-st`.
 * @param live devuelve `true` si hay movimiento completo y la ventana tiene foco.
 * @param hooks reacciones de las demás capas.
 * @returns función que desconecta el observador.
 */
function watchState(frame: HTMLElement, root: HTMLElement, live: () => boolean, hooks: StateHooks): () => void {
  const observer = new MutationObserver((records) => {
    const state = root.getAttribute('data-st');
    hooks.alert(alertWanted(state));
    if (!live()) return;
    if (records.some((r) => enteredError(r.oldValue, state))) {
      if (typeof frame.animate === 'function') frame.animate(hitFrames(), { duration: MOTION.hit.ms, easing: MOTION.hit.ease });
      hooks.hit();
      hooks.glitch();
    }
    hooks.changed();
  });
  observer.observe(root, { attributes: true, attributeOldValue: true, attributeFilter: ['data-st'] });
  return () => observer.disconnect();
}

function layer(className: string): HTMLElement {
  const el = document.createElement('div');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  return el;
}

/**
 * Monta el velo de arranque y lo retira al terminar.
 *
 * @returns cancelación que lo quita antes de tiempo.
 */
function startBoot(): () => void {
  const boot = layer('fx-tui-boot');
  document.body.append(boot);
  const timer = window.setTimeout(() => boot.remove(), MOTION.boot.ms + 120);
  return () => {
    window.clearTimeout(timer);
    boot.remove();
  };
}

/** Capa de celdas perezosa: la crea cuando hay movimiento y la libera cuando se apaga. */
interface LazyCells {
  wipe(area: 'screen' | 'center', ms: number): void;
  pulse(): void;
  glitch(): void;
  alert(on: boolean): void;
  /** Reacciona a un cambio de movimiento o de foco: la crea, la libera o repinta su estado estático. */
  sync(): void;
  dispose(): void;
}

/**
 * Carga three.js y la capa de celdas bajo demanda. Con movimiento «ninguno» no existe; si no hay WebGL o se pierde el
 * contexto, la piel sigue sin ella. Todo se libera en `dispose` (renderer, geometría, material, contexto y canvas).
 *
 * @param ctx contexto del motor de temas.
 * @returns control de la capa, seguro de llamar aunque aún no haya cargado.
 */
function lazyCells(ctx: EffectContext): LazyCells {
  let cells: Cells | null = null;
  let loading = false;
  let broken = false;
  let dead = false;

  const drop = (): void => {
    cells?.dispose();
    cells = null;
  };

  const create = async (): Promise<void> => {
    if (cells || loading || broken || dead || ctx.motion() === 'none') return;
    loading = true;
    try {
      const [THREE, mod] = await Promise.all([import('three'), import('./cells.ts')]);
      if (dead || ctx.motion() === 'none') return;
      cells = mod.createCells(THREE, {
        motion: ctx.motion,
        active: ctx.active,
        onLost: () => {
          broken = true;
          drop();
        },
      });
      if (!cells) broken = true;
      else if (alertWanted(ctx.root.getAttribute('data-st'))) cells.alert(true);
    } catch {
      broken = true;
    } finally {
      loading = false;
    }
  };

  const run = (fn: (c: Cells) => void): void => {
    if (cells) fn(cells);
  };

  const idle = window.setTimeout(() => void create(), CELLS_IDLE_MS);
  return {
    wipe: (area, ms) => run((c) => c.wipe(area, ms)),
    pulse: () => run((c) => c.pulse(MOTION.cells.pulse)),
    glitch: () => run((c) => c.glitch()),
    alert: (on) => {
      if (on && !cells) void create();
      run((c) => c.alert(on));
    },
    sync: () => {
      if (ctx.motion() === 'none') drop();
      else if (cells) cells.alert(alertWanted(ctx.root.getAttribute('data-st')));
      else void create();
    },
    dispose: () => {
      dead = true;
      window.clearTimeout(idle);
      drop();
    },
  };
}

/**
 * Capas de la TUI: el marco de la ventana (una sola capa `fixed` que se sacude al entrar en error y vira a rojo mientras
 * dura), el chevron de modo, el sparkline, el reloj y el rótulo de apariencia de la barra de estado (`deskbar.ts`), el
 * velo de arranque, la coreografía con anime.js (`choreo.ts`) y la capa de celdas de three.js (`cells.ts`). Todo corre
 * solo con movimiento completo y la ventana con foco, salvo el sparkline y la alerta estática que admiten «sutil»; en
 * el DOM solo se animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita las capas y detiene la coreografía.
 */
export function mount(ctx: EffectContext): () => void {
  const frame = layer('fx-tui-frame');
  document.body.append(frame);
  const live = (): boolean => ctx.motion() === 'full' && ctx.active();

  const boot = live() ? startBoot() : null;
  const cells = lazyCells(ctx);
  const choreo = startChoreo(ctx, { wipe: cells.wipe });
  const unstate = watchState(frame, ctx.root, live, { hit: choreo.hit, changed: cells.pulse, alert: cells.alert, glitch: cells.glitch });
  const undeskbar = mountDeskbar(ctx);
  const unsubscribe = ctx.subscribe(() => {
    choreo.refresh();
    cells.sync();
  });

  return () => {
    unsubscribe();
    unstate();
    undeskbar();
    choreo.stop();
    cells.dispose();
    boot?.();
    frame.remove();
  };
}
