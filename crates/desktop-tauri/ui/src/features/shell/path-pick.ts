/** Lógica del selector de carpetas (port de `src/pathpick.rs`): la ruta escrita es a la vez la ruta y el buscador. */
import type { DirListing } from '../../lib/ipc/gen/index.ts';
import { filterBy } from './fuzzy.ts';

/** Respuesta de `fs_dirs` (tipo generado por el núcleo). */
export type { DirListing };

/**
 * Parte la ruta en carpeta base (hasta la última `/`, incluida) y filtro (lo que sigue). `~` solo es `~/`.
 *
 * @param input ruta escrita.
 */
export function splitInput(input: string): { base: string; filter: string } {
  if (input === '~') return { base: '~/', filter: '' };
  const at = input.lastIndexOf('/');
  return at < 0 ? { base: '', filter: input } : { base: input.slice(0, at + 1), filter: input.slice(at + 1) };
}

/** Añade la `/` final si falta. */
export function withSlash(path: string): string {
  return path.endsWith('/') ? path : `${path}/`;
}

/**
 * Carpeta base un nivel por encima.
 *
 * @param input ruta escrita.
 * @param parentOfHome carpeta superior de la personal, si se conoce (para salir de `~/`).
 * @returns la nueva ruta, o `null` si hay filtro escrito o ya se está en la raíz.
 */
export function parentPath(input: string, parentOfHome: string | null = null): string | null {
  const { base, filter } = splitInput(input);
  if (filter !== '' || base === '' || base === '/') return null;
  if (base === '~/') return parentOfHome ? withSlash(parentOfHome) : null;
  return splitInput(base.replace(/\/+$/, '')).base || '/';
}

/**
 * Subcarpetas que coinciden con el filtro, de mejor a peor; las ocultas solo si el filtro empieza por `.`.
 *
 * @param dirs nombres de las subcarpetas de la base.
 * @param filter lo escrito tras la última `/`.
 */
export function matchDirs(dirs: readonly string[], filter: string): string[] {
  const visible = dirs.filter((d) => !d.startsWith('.') || filter.startsWith('.'));
  return filterBy(filter, visible, (d) => d);
}

/**
 * Ruta Windows (`C:\…`, `\\wsl$\…`) o con barras invertidas: necesita `wslpath` para el servicio.
 *
 * @param path ruta pegada o elegida con el diálogo del sistema.
 */
export function looksWindows(path: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith('\\\\') || (path.includes('\\') && !path.startsWith('/'));
}
