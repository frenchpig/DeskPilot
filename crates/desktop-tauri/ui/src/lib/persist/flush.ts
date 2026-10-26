/**
 * Registro de «vaciados»: quien guarda con retraso (un borrador con antirrebote, el estado de la interfaz)
 * se registra aquí para escribir de inmediato justo antes de que la página se recargue o se oculte.
 */

const hooks = new Set<() => void>();

/**
 * Registra una función que escribe lo pendiente.
 *
 * @param flush función idempotente; no debe lanzar (si lo hace, se ignora el error).
 * @returns función que quita el registro.
 */
export function onFlush(flush: () => void): () => void {
  hooks.add(flush);
  return () => hooks.delete(flush);
}

/** Ejecuta todos los vaciados registrados. Un fallo no impide que se ejecuten los demás. */
export function flushAll(): void {
  for (const flush of [...hooks]) {
    try {
      flush();
    } catch {
      // Un vaciado roto no debe impedir recargar ni perder los demás.
    }
  }
}
