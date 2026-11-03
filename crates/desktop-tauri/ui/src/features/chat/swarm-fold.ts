/** Estado recordado del bloque Swarm del chat: plegado (una línea) o desplegado (lista de subagentes). */

/** Clave de `localStorage`. */
export const SWARM_FOLD_KEY = 'atc.swarm.open';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

function defaultStorage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

/**
 * Lee si el bloque estaba desplegado; por defecto está plegado.
 *
 * @param storage almacenamiento (por defecto `localStorage`).
 */
export function loadSwarmOpen(storage: Storage | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(SWARM_FOLD_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Guarda si el bloque está desplegado. Sin almacenamiento o si falla, el estado dura lo que la sesión de la app.
 *
 * @param open desplegado.
 * @param storage almacenamiento (por defecto `localStorage`).
 */
export function saveSwarmOpen(open: boolean, storage: Storage | null = defaultStorage()): void {
  try {
    storage?.setItem(SWARM_FOLD_KEY, open ? '1' : '0');
  } catch {
    // Almacenamiento lleno o bloqueado: se pierde solo la preferencia.
  }
}
