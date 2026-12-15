import { toIpcError } from '../../lib/ipc/client.ts';
import type { IpcClient } from '../../lib/ipc/client.ts';
import { palette, rt } from '../../lib/stores/index.ts';
import { ideaProblem, type PromptKindId } from './kinds.ts';

export type GeneratorStatus = 'idle' | 'loading' | 'done' | 'error';

/**
 * Estado del generador de prompts: una idea, un tipo y un resultado. No guarda historial ni sesión;
 * una generación nueva descarta la anterior y una respuesta tardía de otra anterior se ignora.
 */
export class PromptGenerator {
  idea = $state('');
  kind = $state<PromptKindId>('code');
  status = $state<GeneratorStatus>('idle');
  result = $state('');
  error = $state<string | null>(null);
  #ticket = 0;
  #ipc: () => IpcClient;

  /** @param ipc cliente de IPC (por defecto, el del runtime activo). */
  constructor(ipc: () => IpcClient = () => rt().ipc) {
    this.#ipc = ipc;
  }

  /** Motivo por el que aún no se puede generar, o `null`. */
  get problem(): string | null {
    return ideaProblem(this.idea);
  }

  /**
   * Genera el prompt de la idea actual.
   *
   * @returns `true` si hay un prompt nuevo; `false` si la idea no es válida, hay otra generación en
   * curso o la llamada falló (el motivo queda en `error`).
   */
  async generate(): Promise<boolean> {
    if (this.status === 'loading') return false;
    const problem = this.problem;
    if (problem) {
      this.status = 'error';
      this.error = problem;
      return false;
    }
    const ticket = ++this.#ticket;
    this.status = 'loading';
    this.error = null;
    try {
      const prompt = await this.#ipc().call('prompt_generate', { kind: this.kind, idea: this.idea.trim() });
      if (ticket !== this.#ticket) return false;
      this.result = prompt;
      this.status = 'done';
      return true;
    } catch (e) {
      if (ticket !== this.#ticket) return false;
      this.error = toIpcError(e).message;
      this.status = 'error';
      return false;
    }
  }

  /**
   * Copia el resultado al portapapeles y lo avisa en la paleta.
   *
   * @returns `true` si se copió.
   */
  async copy(): Promise<boolean> {
    if (!this.result) return false;
    try {
      await navigator.clipboard.writeText(this.result);
      palette.say('Prompt copiado.');
      return true;
    } catch {
      palette.say('No se pudo copiar al portapapeles.');
      return false;
    }
  }
}
