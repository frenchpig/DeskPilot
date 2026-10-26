/** Reloj de la vista de misiones, sustituible para que las capturas y las pruebas sean deterministas. */

let source: () => number = () => Math.floor(Date.now() / 1000);

/** Segundos desde epoch. */
export function nowSecs(): number {
  return source();
}

/**
 * Sustituye el reloj.
 *
 * @param fn función que devuelve segundos desde epoch, o `null` para volver al reloj del sistema.
 */
export function setClock(fn: (() => number) | null): void {
  source = fn ?? (() => Math.floor(Date.now() / 1000));
}
