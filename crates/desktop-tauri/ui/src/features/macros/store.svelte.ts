/**
 * Catálogo de macros: las predefinidas más las propias, estas últimas guardadas en las preferencias locales.
 * Una propia con el id de una predefinida la sustituye (edición); borrarla restaura la original.
 */
import { DEFAULT_MACROS } from './defaults.ts';
import { validateMacro, type Macro, type MacroIssue } from './model.ts';
import type { MacroHost, RunResult } from './runner.ts';
import { loadMacros, MAX_MACROS, saveMacros } from './storage.ts';
import type { VarValues } from './vars.ts';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export class MacroStore {
  /** Macros propias y ediciones de predefinidas, en orden de creación. */
  custom = $state.raw<Macro[]>([]);
  /** Todas las macros: predefinidas (o su edición) y después las propias nuevas. */
  list = $derived.by(() => {
    const own = new Map(this.custom.map((m) => [m.id, m]));
    const base = DEFAULT_MACROS.map((m) => own.get(m.id) ?? m);
    return [...base, ...this.custom.filter((m) => !DEFAULT_MACROS.some((d) => d.id === m.id))];
  });

  constructor(private readonly storage: Storage | null = typeof localStorage === 'undefined' ? null : localStorage) {
    this.custom = loadMacros(storage);
  }

  /** Macro por id, o `undefined`. */
  get(id: string): Macro | undefined {
    return this.list.find((m) => m.id === id);
  }

  /** Si una predefinida fue editada (o si la macro es propia). */
  isEdited(id: string): boolean {
    return this.custom.some((m) => m.id === id);
  }

  /**
   * Guarda una macro nueva o editada; queda como propia.
   *
   * @param macro macro a guardar (el `origin` se ignora).
   * @returns problemas de validación; vacío si se guardó.
   */
  save(macro: Macro): MacroIssue[] {
    const next: Macro = { ...macro, origin: 'custom' };
    const issues = validateMacro(next);
    if (issues.length > 0) return issues;
    const rest = this.custom.filter((m) => m.id !== next.id);
    if (rest.length >= MAX_MACROS) return [{ path: 'id', message: `Hay demasiadas macros propias (máximo ${MAX_MACROS})` }];
    this.custom = [...rest, next];
    saveMacros(this.custom, this.storage);
    return [];
  }

  /**
   * Borra una macro propia o restaura una predefinida editada.
   *
   * @returns `false` si no había nada que borrar (las predefinidas intactas no se borran).
   */
  remove(id: string): boolean {
    if (!this.isEdited(id)) return false;
    this.custom = this.custom.filter((m) => m.id !== id);
    saveMacros(this.custom, this.storage);
    return true;
  }

  /**
   * Ejecuta una macro del catálogo.
   *
   * @param id id de la macro.
   * @param host efectos de la app.
   * @param inputs datos del formulario.
   */
  async run(id: string, host: MacroHost, inputs: VarValues = {}): Promise<RunResult> {
    const macro = this.get(id);
    if (!macro) return { status: 'failed', completed: 0, total: 0, error: `No existe la macro «${id}».`, session: (await host.context()).session };
    const { runMacro } = await import('./runner.ts');
    return runMacro(macro, host, inputs);
  }
}

/** Catálogo único de la app. */
export const macros = new MacroStore();
