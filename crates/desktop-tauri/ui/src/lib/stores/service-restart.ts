import { toIpcError } from '../ipc/client.ts';
import type { RestartOutcome } from '../ipc/types.ts';

/** Textos de la acción «Reiniciar servicio». */
export const RESTART_COPY = {
  action: 'Reiniciar servicio',
  /** Lo que se advierte antes de reiniciar: el cierre ordenado espera a los turnos, la fuerza los corta. */
  confirm: 'Reiniciar espera a que terminen los turnos en curso y reanuda las sesiones vivas. Si el servicio no responde, se fuerza y esos turnos se cortan.',
  confirmAction: 'Sí, reiniciar',
  cancel: 'Cancelar',
  working: 'Reiniciando el servicio…',
  graceful: 'Servicio reiniciado; las sesiones vivas se reanudan solas.',
  forced: 'Servicio reiniciado por la fuerza: los turnos que estaban en curso se cortaron.',
} as const;

/** Lo que `restartService` necesita del exterior: la llamada al núcleo y el aviso a la persona. */
export interface RestartDeps {
  call: () => Promise<RestartOutcome>;
  say: (text: string) => void;
}

/**
 * Pide al núcleo reiniciar el servicio y avisa del resultado.
 *
 * @param deps llamada al núcleo y canal de avisos.
 * @returns el modo con el que se reinició, o `null` si falló (ya avisado).
 */
export async function restartService(deps: RestartDeps): Promise<RestartOutcome['mode'] | null> {
  try {
    const outcome = await deps.call();
    deps.say(outcome.mode === 'forced' ? RESTART_COPY.forced : RESTART_COPY.graceful);
    return outcome.mode;
  } catch (e) {
    deps.say(toIpcError(e).message);
    return null;
  }
}
