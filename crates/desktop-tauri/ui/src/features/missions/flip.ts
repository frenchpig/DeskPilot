/**
 * FLIP de la vista de misiones: al cambiar el orden o el conjunto de elementos con `data-flip`, cada uno
 * se anima solo con `transform` desde su posición anterior (compositor, sin layout).
 *
 * Sustituye a `lib/motion/flip.ts` en esta feature: aquel lee `--dur-base`, que el CSS define con `calc()`
 * y `getComputedStyle` devuelve sin resolver (no hay `@property`), por lo que su duración sale siempre 0.
 */

/** Lectura mínima de variables CSS (permite probar sin DOM). */
export interface StyleReader {
  getPropertyValue(name: string): string;
}

/**
 * Duración efectiva del movimiento: `--dur-base-ms` por el factor `--ms` del nivel de movimiento.
 *
 * @param style estilos del elemento raíz.
 * @returns milisegundos; 0 si el movimiento está desactivado o los valores no son numéricos.
 */
export function baseDurationMs(style: StyleReader): number {
  const base = Number.parseFloat(style.getPropertyValue('--dur-base-ms'));
  const factor = Number.parseFloat(style.getPropertyValue('--ms'));
  if (!Number.isFinite(base) || !Number.isFinite(factor)) return 0;
  return Math.max(0, base * factor);
}

interface Layout {
  rects: Map<string, DOMRect>;
  els: Map<string, HTMLElement>;
}

function snapshot(node: HTMLElement): Layout {
  const rects = new Map<string, DOMRect>();
  const els = new Map<string, HTMLElement>();
  for (const el of node.querySelectorAll<HTMLElement>('[data-flip]')) {
    const key = el.dataset.flip as string;
    rects.set(key, el.getBoundingClientRect());
    els.set(key, el);
  }
  return { rects, els };
}

/**
 * Acción de Svelte: cada vez que cambia `key` anima a los hijos `[data-flip]` que se movieron.
 *
 * @param node contenedor de los elementos.
 * @param _key valor que cambia cuando cambia la lista (solo dispara `update`).
 */
export function flip(node: HTMLElement, _key: unknown) {
  let prev = snapshot(node);
  return {
    update(_next: unknown) {
      const next = snapshot(node);
      const root = getComputedStyle(document.documentElement);
      const duration = baseDurationMs(root);
      if (duration > 0) {
        const easing = root.getPropertyValue('--ease-move').trim() || 'ease-out';
        for (const [key, el] of next.els) {
          const before = prev.rects.get(key);
          const after = next.rects.get(key);
          if (!before || !after) continue;
          const dx = before.left - after.left;
          const dy = before.top - after.top;
          if (dx === 0 && dy === 0) continue;
          el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration, easing });
        }
      }
      prev = next;
    },
  };
}
