/**
 * Interfaz de las macros: conecta el catálogo y el ejecutor con los diálogos. Aporta al `MacroHost` el callback
 * de confirmación (un diálogo real) y avisa del resultado. Solo corre una macro a la vez.
 */
import { palette } from '../../lib/stores/index.ts';
import { dialogs } from '../shell/dialogs.svelte.ts';
import { createMacroHost } from './host.ts';
import type { ConfirmRequest, RunContext } from './runner.ts';
import { macros } from './store.svelte.ts';
import type { VarValues } from './vars.ts';

/** Petición de confirmación a la espera de la respuesta de la persona. */
export interface PendingConfirm {
  request: ConfirmRequest;
  /** Descripción de la macro, para explicar qué hace. */
  description: string;
  resolve: (ok: boolean) => void;
}

export class MacrosUi {
  /** Confirmación abierta, o `null`. */
  pending = $state.raw<PendingConfirm | null>(null);
  /** Hay una macro ejecutándose. */
  running = $state(false);
  private current = '';
  private readonly host = createMacroHost((request) => this.ask(request));

  /** Contexto actual de la sesión activa (para la vista previa). */
  context(): Promise<RunContext> {
    return Promise.resolve(this.host.context());
  }

  /**
   * Abre el diálogo de confirmación y espera la respuesta.
   *
   * @param request pasos que piden confirmación.
   * @returns `true` si la persona confirma; `false` si cancela o cierra el diálogo.
   */
  ask(request: ConfirmRequest): Promise<boolean> {
    return new Promise((resolve) => {
      this.pending = { request, description: macros.get(this.current)?.description ?? '', resolve };
      dialogs.open('macro-confirm');
    });
  }

  /**
   * Responde a la confirmación abierta; no hace nada si no hay ninguna.
   *
   * @param ok `true` confirma, `false` cancela.
   */
  settle(ok: boolean): void {
    const pending = this.pending;
    this.pending = null;
    pending?.resolve(ok);
  }

  /**
   * Lanza una macro desde la barra, la paleta o la vista previa. Una macro de formulario abre antes su vista previa
   * para pedir los datos; las demás corren directamente.
   *
   * @param id id de la macro.
   */
  async start(id: string): Promise<void> {
    const macro = macros.get(id);
    if (!macro) {
      palette.error(`No existe la macro «${id}».`);
      return;
    }
    if (macro.mode === 'form') dialogs.open('macro-preview', { id });
    else await this.run(id);
  }

  /**
   * Ejecuta una macro y avisa de cómo terminó. Una macro en marcha rechaza otra.
   *
   * @param id id de la macro.
   * @param inputs datos del formulario.
   */
  async run(id: string, inputs: VarValues = {}): Promise<void> {
    if (this.running) {
      palette.say('Ya hay una macro en marcha.');
      return;
    }
    this.running = true;
    this.current = id;
    try {
      const name = macros.get(id)?.name ?? id;
      const result = await macros.run(id, this.host, inputs);
      if (result.status === 'failed') palette.error(`Macro «${name}»: ${result.error ?? 'falló.'}`);
      else if (result.status === 'cancelled') palette.say(`Macro «${name}» cancelada.`);
      else if (macros.get(id)?.mode === 'none') palette.say(`Macro «${name}» ejecutada.`);
    } finally {
      this.running = false;
    }
  }

  /** Abre el gestor de macros. */
  openEditor(): void {
    dialogs.open('macro-editor');
  }
}

export const macrosUi = new MacrosUi();
