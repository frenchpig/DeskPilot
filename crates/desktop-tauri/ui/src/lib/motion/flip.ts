/**
 * FLIP con WAAPI: cuando cambian los hijos de una lista, anima solo `transform`
 * desde la posición anterior. Cada hijo animable lleva `data-flip="<clave>"`.
 */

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

function cssMs(name: string): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return raw.endsWith('ms') ? parseFloat(raw) : raw.endsWith('s') ? parseFloat(raw) * 1000 : 0;
}

/**
 * Acción de Svelte. Se vuelve a ejecutar `update` cada vez que cambia `key`.
 *
 * @param node contenedor de los elementos con `data-flip`.
 * @param _key valor que cambia cuando cambia la lista (solo dispara `update`).
 * @returns objeto de acción de Svelte.
 */
export function flip(node: HTMLElement, _key: unknown) {
  let prev = snapshot(node);
  return {
    update(_next: unknown) {
      const next = snapshot(node);
      const duration = cssMs('--dur-base');
      if (duration > 0) {
        const easing = getComputedStyle(document.documentElement).getPropertyValue('--ease-move').trim() || 'ease-out';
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
