export interface VisibleOptions {
  /** Se llama cuando el elemento entra en pantalla (o su margen). */
  onvisible: () => void;
  /** Dejar de observar tras la primera vez (por defecto, sí). */
  once?: boolean;
  /** Margen alrededor del viewport, p. ej. `200px`. */
  rootMargin?: string;
}

type ObserverCtor = new (cb: IntersectionObserverCallback, init?: IntersectionObserverInit) => Pick<IntersectionObserver, 'observe' | 'disconnect'>;

/**
 * Observa un elemento con `IntersectionObserver`. Sin soporte (o en pruebas sin DOM) avisa de inmediato.
 *
 * @param node elemento a observar.
 * @param opts callback y opciones.
 * @param Observer constructor a usar (inyectable en pruebas); `null` si el motor no lo soporta.
 * @returns función que deja de observar.
 */
export function observeVisible(node: Element, opts: VisibleOptions, Observer: ObserverCtor | null = globalThis.IntersectionObserver ?? null): () => void {
  if (!Observer) {
    opts.onvisible();
    return () => undefined;
  }
  const observer = new Observer(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      opts.onvisible();
      if (opts.once ?? true) observer.disconnect();
    },
    { rootMargin: opts.rootMargin ?? '200px' },
  );
  observer.observe(node);
  return () => observer.disconnect();
}

/** Acción de Svelte: `use:visible={{ onvisible }}`. */
export function visible(node: Element, opts: VisibleOptions) {
  let stop = observeVisible(node, opts);
  return {
    update(next: VisibleOptions) {
      stop();
      stop = observeVisible(node, next);
    },
    destroy: () => stop(),
  };
}
