import type { CmdName } from './config.ts';

/** Comando de la app: lo ejecutan la paleta, el atajo (`key`) o ambos. */
export interface Command {
  id: string;
  title: string;
  group: string;
  /** Atajo configurable (`[keys]`) que lo dispara, si lo tiene. */
  key?: CmdName;
  /** Ejecuta el comando. Devolver `false` indica que no aplica en este momento. */
  run: () => void | boolean | Promise<void>;
}

/**
 * Una feature exporta `commands()` (síncrono, entra en el JS inicial) y/o `lazyCommands()` para los comandos que
 * solo necesita la paleta: cargan sus dependencias bajo demanda y no llevan atajo (`key`).
 */
export type CommandModule = { commands?: () => Command[]; lazyCommands?: () => Promise<Command[]> };

/** Cada `features/<carpeta>/commands.ts` exporta `commands()`; la paleta los reúne todos. */
const modules = import.meta.glob<CommandModule>('/src/features/*/commands.ts', { eager: true });

/**
 * Reúne los comandos diferidos (`lazyCommands`) de todas las features; los que la paleta añade al abrirse.
 *
 * @param source módulos a recorrer (por defecto, los descubiertos con `import.meta.glob`).
 * @returns comandos en el orden de las rutas; vacío si ninguna feature los declara.
 */
export async function collectLazyCommands(source: Record<string, CommandModule> = modules): Promise<Command[]> {
  const lists = await Promise.all(Object.keys(source).sort().map((path) => source[path].lazyCommands?.() ?? []));
  return lists.flat();
}

/**
 * Reúne los comandos de todas las features.
 *
 * @param source módulos a recorrer (por defecto, los descubiertos con `import.meta.glob`).
 * @returns comandos con ids únicos, en el orden de las rutas.
 * @throws Error si dos features declaran el mismo id o el mismo atajo.
 */
export function collectCommands(source: Record<string, CommandModule> = modules): Command[] {
  const all = Object.keys(source).sort().flatMap((path) => source[path].commands?.() ?? []);
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const c of all) {
    if (ids.has(c.id)) throw new Error(`comando duplicado: ${c.id}`);
    ids.add(c.id);
    if (c.key) {
      if (keys.has(c.key)) throw new Error(`el atajo ${c.key} lo declaran dos comandos`);
      keys.add(c.key);
    }
  }
  return all;
}

/**
 * Filtra comandos por texto sin distinguir mayúsculas ni tildes.
 *
 * @param commands lista completa.
 * @param query texto escrito; vacío devuelve todo.
 * @returns comandos cuyo grupo o título contienen cada palabra de la consulta.
 */
export function filterCommands(commands: Command[], query: string): Command[] {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return commands;
  return commands.filter((c) => {
    const hay = fold(`${c.group} ${c.title}`);
    return words.every((w) => hay.includes(w));
  });
}
