import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';

/** Vida de la huella de fósforo; el plan fija ≤90 ms. */
export const GHOST_MS = 90;
/** Huellas simultáneas como máximo, para no acumular capas. */
export const MAX_GHOSTS = 4;
/** Las huellas son de filas y pestañas; paneles enteros no dejan rastro. */
export const MAX_GHOST_HEIGHT = 72;
/** Duración del encendido; debe coincidir con `crt-warm` en effects.css. */
export const WARM_MS = 380;
/** Atributos con los que la interfaz marca el elemento activo. */
export const ACTIVE_ATTRS = ['aria-current', 'data-active', 'aria-selected', 'aria-pressed'] as const;

/**
 * Indica si el valor de un atributo de estado significa «activo».
 *
 * @param value valor del atributo, o `null` si no existe.
 * @returns `true` salvo ausencia o `false` explícito.
 */
export function isOn(value: string | null): boolean {
  return value !== null && value !== 'false';
}

/**
 * Decide si un elemento acaba de dejar de estar activo.
 *
 * @param before valor anterior del atributo.
 * @param after valor actual del atributo.
 * @returns `true` si estaba activo y ya no lo está.
 */
export function lostActive(before: string | null, after: string | null): boolean {
  return isOn(before) && !isOn(after);
}

/**
 * Filtra las cajas que merecen huella: con tamaño y no más altas que una fila.
 *
 * @param rect caja del elemento.
 * @returns `true` si se puede pintar una huella.
 */
export function ghostWorthy(rect: { width: number; height: number }): boolean {
  return rect.width > 0 && rect.height > 0 && rect.height <= MAX_GHOST_HEIGHT;
}

/**
 * Capas del CRT: scanlines con viñeta y esquinas de tubo (estáticas, una sola capa), un parpadeo de
 * fósforo de ≤0,5 Hz, el encendido inicial, la persistencia de fósforo y la coreografía con anime.js
 * (`choreo.ts`, cargada bajo demanda). Todo corre solo con movimiento completo y la ventana con foco;
 * solo se animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita las capas.
 */
export function mount(ctx: EffectContext): () => void {
  const scan = layer('fx-crt-scan');
  const flicker = layer('fx-crt-flicker');
  document.body.append(scan, flicker);

  const ghosts = new Set<HTMLElement>();
  const live = (): boolean => ctx.motion() === 'full' && ctx.active();

  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  const apply = (): void => {
    flicker.dataset.on = String(live());
    choreo?.refresh();
  };
  apply();
  const unsubscribe = ctx.subscribe(apply);

  const warm = live() ? startWarmUp() : null;

  const observer = new MutationObserver((records) => {
    if (live()) leaveTrail(records, ghosts);
  });
  observer.observe(ctx.root, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: [...ACTIVE_ATTRS] });

  return () => {
    observer.disconnect();
    unsubscribe();
    warm?.();
    choreo?.stop();
    ghosts.forEach((g) => g.remove());
    ghosts.clear();
    scan.remove();
    flicker.remove();
  };
}

function layer(className: string): HTMLElement {
  const el = document.createElement('div');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  return el;
}

/**
 * Monta la capa de encendido y la retira al terminar.
 *
 * @returns cancelación que la quita antes de tiempo.
 */
function startWarmUp(): () => void {
  const warm = layer('fx-crt-warm');
  document.body.append(warm);
  const timer = window.setTimeout(() => warm.remove(), WARM_MS + 120);
  return () => {
    window.clearTimeout(timer);
    warm.remove();
  };
}

/**
 * Deja una huella que se desvanece sobre cada elemento que dejó de estar activo.
 * Lee todas las cajas primero y escribe después, para no mezclar lecturas y escrituras de layout.
 *
 * @param records cambios observados en los atributos de estado.
 * @param ghosts huellas vivas (se actualiza).
 */
function leaveTrail(records: MutationRecord[], ghosts: Set<HTMLElement>): void {
  const lost = new Set<HTMLElement>();
  for (const r of records) {
    if (!(r.target instanceof HTMLElement) || !r.attributeName) continue;
    if (lostActive(r.oldValue, r.target.getAttribute(r.attributeName))) lost.add(r.target);
  }
  const room = MAX_GHOSTS - ghosts.size;
  const boxes = [...lost]
    .filter((el) => el.isConnected && !el.closest('dialog, [popover]'))
    .slice(0, Math.max(room, 0))
    .map((el) => el.getBoundingClientRect())
    .filter(ghostWorthy);
  for (const box of boxes) paintGhost(box, ghosts);
}

function paintGhost(box: DOMRect, ghosts: Set<HTMLElement>): void {
  const ghost = layer('fx-crt-ghost');
  Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  document.body.append(ghost);
  ghosts.add(ghost);
  const done = (): void => {
    ghost.remove();
    ghosts.delete(ghost);
  };
  if (typeof ghost.animate !== 'function') return done();
  const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: GHOST_MS, easing: 'linear', fill: 'both' });
  fade.addEventListener('finish', done);
  fade.addEventListener('cancel', done);
}
