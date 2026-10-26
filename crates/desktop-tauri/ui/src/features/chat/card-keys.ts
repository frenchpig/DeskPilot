/**
 * Decide si una tecla suelta (`y`, `n`, `e`...) debe actuar sobre la tarjeta de permiso o plan.
 * No actúa al escribir en un campo, con modificadores ni con un diálogo modal abierto.
 *
 * @param e evento de teclado.
 * @returns la tecla en minúscula si procede, o `null`.
 */
export function cardKey(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target' | 'isComposing'>, doc: Pick<Document, 'querySelector'> = document): string | null {
  if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return null;
  const target = e.target as HTMLElement | null;
  if (target?.closest?.('input, textarea, select, [contenteditable], [role="combobox"]')) return null;
  if (doc.querySelector('dialog[open]')) return null;
  return e.key.length === 1 ? e.key.toLowerCase() : null;
}
