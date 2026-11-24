import type { EffectContext } from '../../lib/theme/types.ts';
import { MOTION as M } from './motion.config.ts';

/** Lado de la perla en píxeles; debe coincidir con `.fx-goo-bead` en effects.css. */
export const BEAD_SIZE = 11;
/** Hueco entre el borde izquierdo de la fila y la perla. */
export const BEAD_INSET = 8;

/** Posición de la perla respecto al panel del árbol. */
export interface BeadPos {
  x: number;
  y: number;
}

/**
 * Posición de la perla para una fila: centrada en vertical y pegada al borde izquierdo, relativa al panel.
 *
 * @param row caja de la fila activa.
 * @param pane caja del panel del árbol (referencia del posicionamiento absoluto).
 * @returns esquina superior izquierda de la perla.
 */
export function beadPos(row: { left: number; top: number; height: number }, pane: { left: number; top: number }): BeadPos {
  return { x: row.left - pane.left + BEAD_INSET, y: row.top - pane.top + (row.height - BEAD_SIZE) / 2 };
}

/**
 * Cuadros WAAPI del viaje de la perla: se estira y se estrecha a mitad de camino según la distancia (solo `transform`).
 *
 * @param from posición de partida.
 * @param to posición de llegada.
 * @returns los cuadros, terminando en reposo sobre `to`.
 */
export function beadFrames(from: BeadPos, to: BeadPos): Keyframe[] {
  const stretch = 1 + Math.min(M.bead.stretch - 1, Math.abs(to.y - from.y) / 90);
  const at = (p: BeadPos, sx = 1, sy = 1): string => `translate(${p.x}px, ${p.y}px) scale(${sx}, ${sy})`;
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  return [
    { offset: 0, transform: at(from) },
    { offset: 0.3, transform: at(mid, M.bead.squeeze, stretch) },
    { offset: 1, transform: at(to) },
  ];
}

/**
 * Perla de mercurio que marca la sesión activa del árbol: una capa decorativa dentro del panel (`.tree`) que viaja de fila
 * en fila con un estiramiento de gelatina. Lee las cajas y luego escribe (sin mezclar lecturas y escrituras de layout), se
 * recoloca al cambiar la selección, al desplazar el árbol o al redimensionar, y se oculta si la fila queda fuera de vista.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que retira la perla y sus observadores.
 */
export function mountBead(ctx: EffectContext): () => void {
  const bead = document.createElement('span');
  bead.className = 'fx-goo-bead';
  bead.setAttribute('aria-hidden', 'true');
  let pane: HTMLElement | null = null;
  let last: BeadPos | null = null;
  let frame = 0;

  const place = (animated: boolean): void => {
    const next = document.querySelector<HTMLElement>('[data-region="tree"]');
    if (next !== pane) {
      pane = next;
      last = null;
      paneObserver.disconnect();
      if (pane) {
        pane.append(bead);
        paneObserver.observe(pane, { childList: true, subtree: true });
      } else bead.remove();
    }
    const scroller = pane?.querySelector<HTMLElement>('[data-slot="tree-body"]') ?? null;
    const row = pane?.querySelector<HTMLElement>('.sess[aria-current="true"]') ?? null;
    if (!pane || !scroller || !row) {
      bead.dataset.on = 'false';
      return;
    }
    const box = row.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    const paneBox = pane.getBoundingClientRect();
    const visible = box.bottom > view.top && box.top < view.bottom && box.height > 0;
    const pos = beadPos(box, paneBox);
    bead.dataset.on = String(visible);
    const from = last;
    last = pos;
    bead.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
    if (animated && from && visible && ctx.motion() === 'full' && ctx.active() && typeof bead.animate === 'function' && (from.y !== pos.y || from.x !== pos.x)) {
      bead.animate(beadFrames(from, pos), { duration: M.bead.ms, easing: 'cubic-bezier(.34, 1.4, .5, 1)' });
    }
  };

  const schedule = (animated: boolean): void => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => place(animated));
  };

  const paneObserver = new MutationObserver((records) => {
    if (records.some((r) => r.target !== bead && !(r.addedNodes.length === 1 && r.addedNodes[0] === bead))) schedule(false);
  });
  const observer = new MutationObserver(() => schedule(true));
  observer.observe(ctx.root, { subtree: true, attributes: true, attributeFilter: ['aria-current'] });
  const onScroll = (): void => schedule(false);
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', onScroll);
  schedule(false);

  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    paneObserver.disconnect();
    document.removeEventListener('scroll', onScroll, { capture: true });
    window.removeEventListener('resize', onScroll);
    bead.remove();
  };
}
