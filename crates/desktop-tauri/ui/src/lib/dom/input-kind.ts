/**
 * Qué fue lo último que tocó la persona: táctil/lápiz, ratón o teclado. Sirve para no enfocar por código un campo de
 * texto al abrir un diálogo con el dedo: en Windows eso levanta el teclado táctil, que redimensiona la vista y tapa el diálogo.
 */
type Kind = 'touch' | 'pointer' | 'key';

let last: Kind = 'pointer';
let tracking: Document | null = null;

/**
 * Empieza a seguir la última entrada en `doc` (una sola vez por documento).
 *
 * @param doc documento donde escuchar `pointerdown` y `keydown` en captura.
 */
export function trackInputKind(doc: Document = document): void {
  if (tracking === doc) return;
  tracking = doc;
  doc.addEventListener('pointerdown', (e) => { last = e.pointerType === 'touch' || e.pointerType === 'pen' ? 'touch' : 'pointer'; }, true);
  doc.addEventListener('keydown', () => { last = 'key'; }, true);
}

/** `true` si la última entrada fue táctil o de lápiz. */
export function lastInputWasTouch(): boolean {
  return last === 'touch';
}
