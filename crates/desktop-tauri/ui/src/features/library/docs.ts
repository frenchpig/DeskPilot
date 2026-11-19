import { toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import type { LibraryEntry } from '../../lib/ipc/types.ts';

/** Nombre del archivo que encabeza la lista, como en `docs::list_docs`. */
const README = 'README.md';
/** Carpeta de graphify: el servicio lista su reporte con este grupo (`docs::GRAPH_DIR`). */
export const GRAPH_GROUP = 'graphify-out';
/** Reporte de graphify, tal como lo lista el servicio. */
export const GRAPH_REPORT = `${GRAPH_GROUP}/GRAPH_REPORT.md`;

/** Resultado de abrir el grafo interactivo: la ruta del archivo abierto o el motivo del fallo. */
export type GraphOutcome = { ok: true; path: string } | { ok: false; message: string };

/**
 * Indica si el proyecto tiene grafo de graphify, según la lista de documentos.
 *
 * @param entries documentos de `docs_list`.
 * @returns `true` si figura el reporte de graphify.
 */
export function hasGraph(entries: readonly LibraryEntry[]): boolean {
  return entries.some((e) => e.path === GRAPH_REPORT);
}

/**
 * Abre en el navegador del sistema el grafo interactivo (`graphify-out/graph.html`) del proyecto.
 *
 * @param ipc cliente.
 * @param cwd carpeta del proyecto; `null` usa la de la sesión visible.
 * @returns la ruta abierta o el mensaje de error del servicio.
 */
export async function openGraph(ipc: IpcClient, cwd: string | null): Promise<GraphOutcome> {
  try {
    return { ok: true, path: await ipc.call('graph_open', { cwd }) };
  } catch (e) {
    return { ok: false, message: toIpcError(e).message };
  }
}

/** Documentos de una misma carpeta bajo `docs/`; `name` vacío agrupa README y los documentos directos. */
export interface DocGroup {
  name: string;
  entries: LibraryEntry[];
}

/**
 * Quita tildes y mayúsculas para comparar texto.
 *
 * @param text texto cualquiera.
 * @returns el texto en minúsculas y sin diacríticos.
 */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/**
 * Ordena como el servicio: README primero y luego carpeta, `order` (sin valor, al final) y ruta.
 *
 * @param entries documentos de `docs_list`.
 * @returns copia ordenada; no modifica la lista recibida.
 */
export function sortDocs(entries: readonly LibraryEntry[]): LibraryEntry[] {
  const key = (e: LibraryEntry): [number, string, number, string] => [e.path === README ? 0 : 1, e.group ?? '', e.order ?? Number.POSITIVE_INFINITY, e.path];
  return [...entries].sort((a, b) => {
    const [ka, kb] = [key(a), key(b)];
    for (let i = 0; i < ka.length; i += 1) {
      if (ka[i] < kb[i]) return -1;
      if (ka[i] > kb[i]) return 1;
    }
    return 0;
  });
}

/**
 * Agrupa los documentos por su carpeta conservando el orden recibido.
 *
 * @param entries documentos ya ordenados.
 * @returns un grupo por carpeta, en orden de primera aparición.
 */
export function groupDocs(entries: readonly LibraryEntry[]): DocGroup[] {
  const groups = new Map<string, LibraryEntry[]>();
  for (const entry of entries) {
    const name = entry.group ?? '';
    const bucket = groups.get(name);
    if (bucket) bucket.push(entry);
    else groups.set(name, [entry]);
  }
  return [...groups].map(([name, list]) => ({ name, entries: list }));
}

/**
 * Filtra por título, descripción, carpeta y ruta sin distinguir mayúsculas ni tildes.
 * Cada palabra de la consulta debe aparecer; los aciertos en el título van primero.
 *
 * @param entries documentos.
 * @param query texto escrito; vacío devuelve todo en el mismo orden.
 * @returns documentos que coinciden.
 */
export function searchEntries(entries: readonly LibraryEntry[], query: string): LibraryEntry[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...entries];
  const scored = entries.flatMap((entry, index) => {
    const title = fold(entry.title);
    const hay = fold(`${entry.title} ${entry.description ?? ''} ${entry.group ?? ''} ${entry.path}`);
    if (!words.every((w) => hay.includes(w))) return [];
    return [{ entry, index, inTitle: words.every((w) => title.includes(w)) }];
  });
  return scored.sort((a, b) => Number(b.inTitle) - Number(a.inTitle) || a.index - b.index).map((s) => s.entry);
}

/**
 * Nombre legible de una carpeta de documentos.
 *
 * @param group carpeta bajo `docs/` (vacía para README y documentos directos).
 * @returns el nombre a mostrar.
 */
export function groupLabel(group: string): string {
  if (group === GRAPH_GROUP) return 'Grafo de código';
  return group === '' ? 'General' : group;
}

/**
 * Antigüedad de un archivo para la lista.
 *
 * @param modified última modificación (epoch en segundos); 0 si se desconoce.
 * @param now reloj actual (epoch en segundos).
 * @returns por ejemplo `hace 5 min`, `hace 2 h` o `hace 3 d`; vacío si no hay fecha.
 */
export function formatAge(modified: number, now: number): string {
  if (!Number.isFinite(modified) || modified <= 0) return '';
  const s = Math.max(0, Math.floor(now - modified));
  if (s < 60) return 'ahora';
  if (s < 3_600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86_400) return `hace ${Math.floor(s / 3_600)} h`;
  return `hace ${Math.floor(s / 86_400)} d`;
}

/**
 * Primer encabezado de un Markdown, para titular un plan sin archivo.
 *
 * @param markdown texto del plan.
 * @returns el encabezado sin almohadillas, o `null` si no hay ninguno.
 */
export function firstHeading(markdown: string): string | null {
  const line = markdown.split('\n').find((l) => /^\s*#{1,6}\s+\S/.test(l));
  return line ? line.replace(/^\s*#{1,6}\s+/, '').trim() : null;
}
