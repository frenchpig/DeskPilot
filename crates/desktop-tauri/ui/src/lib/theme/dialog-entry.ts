/** Diálogos cuya entrada ya se animó en el lote de mutaciones en curso. */
const entered = new WeakSet<HTMLElement>();

/**
 * Deduplica la animación de entrada de un `<dialog>`: al montarse ya abierto, el observador recibe en el mismo lote
 * un registro `childList` y otro de `open`. Dos animaciones sobre el mismo elemento dejaban al revertir la opacidad a medias.
 *
 * @param dialog diálogo que se va a animar.
 * @returns `true` solo la primera vez dentro del lote; `false` si ya se animó y hay que ignorarlo.
 */
export function enterOnce(dialog: HTMLElement): boolean {
  if (entered.has(dialog)) return false;
  entered.add(dialog);
  queueMicrotask(() => entered.delete(dialog));
  return true;
}
