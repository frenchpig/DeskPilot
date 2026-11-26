/**
 * Elementos que otras features muestran bajo cada proyecto del árbol. Una feature exporta
 * `projectMissions` desde `src/features/<carpeta>/tree.svelte.ts` (`load()` y `forProject(path)`) y el árbol
 * lo descubre con `import.meta.glob`, sin que el shell conozca la feature.
 */

export type TreeTone = 'ok' | 'warn' | 'danger' | 'info' | 'accent' | 'muted' | string;

export interface TreeMission {
  id: string;
  title: string;
  /** Símbolo de estado; el texto de `label` acompaña siempre al color. */
  glyph: string;
  tone: TreeTone;
  label: string;
  /** Necesita que la persona haga algo. */
  urgent: boolean;
}

export interface TreeSource {
  load(): Promise<void>;
  forProject(path: string): TreeMission[];
}

type TreeModule = { projectMissions?: TreeSource };

/** Se cargan bajo demanda: las misiones del árbol (y su lógica) no entran en el JS inicial. */
const modules = import.meta.glob<TreeModule>('/src/features/*/tree.svelte.ts');

/**
 * Reúne las fuentes de las features.
 *
 * @param source módulos `tree.svelte.ts` ya cargados.
 * @returns las fuentes válidas, en el orden de las rutas.
 */
export function treeSources(source: Record<string, TreeModule>): TreeSource[] {
  return Object.keys(source).sort().flatMap((path) => {
    const s = source[path].projectMissions;
    return s && typeof s.load === 'function' && typeof s.forProject === 'function' ? [s] : [];
  });
}

/**
 * Descarga los `tree.svelte.ts` de las features y reúne sus fuentes.
 *
 * @param source cargadores de los módulos (por defecto, los descubiertos por glob).
 * @returns las fuentes válidas, en el orden de las rutas.
 */
export async function loadTreeSources(source: Record<string, () => Promise<TreeModule>> = modules): Promise<TreeSource[]> {
  const paths = Object.keys(source);
  const loaded = await Promise.all(paths.map((path) => source[path]()));
  return treeSources(Object.fromEntries(paths.map((path, i) => [path, loaded[i]])));
}

/**
 * Misiones de un proyecto de todas las fuentes, lo urgente primero.
 *
 * @param sources fuentes del árbol.
 * @param path carpeta del proyecto.
 */
export function missionsFor(sources: readonly TreeSource[], path: string): TreeMission[] {
  const all = sources.flatMap((s) => s.forProject(path));
  return [...all.filter((m) => m.urgent), ...all.filter((m) => !m.urgent)];
}
