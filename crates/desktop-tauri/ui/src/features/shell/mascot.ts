import type { SessionStatus } from '../../lib/types.ts';

/** Estados del terminal VT100 del tema ámbar (`src/theme/mascot.rs::TERMINAL`): trabajando, espera, listo, error y detenido. */
export type MascotState = 'running' | 'waiting' | 'idle' | 'ok' | 'error' | 'killed';

/** Dibujo común del terminal (la pantalla cambia según el estado). */
export const TOP = ' ┌───┐ ';
export const BASE = ' └┬─┬┘ ';

/** Pantalla de cada estado en sus dos fotogramas; si coinciden, el estado no parpadea. */
export const SCREENS: Readonly<Record<MascotState, readonly [string, string]>> = {
  running: [' │>_ │ ', ' │>█ │ '],
  waiting: [' │?_ │ ', ' │?_ │ '],
  idle: [' │OK │ ', ' │_  │ '],
  ok: [' │OK │ ', ' │OK │ '],
  error: [' │ERR│ ', ' │ERR│ '],
  killed: [' │---│ ', ' │---│ '],
};

/**
 * Estado de la mascota a partir de la sesión visible y del enlace con el servicio.
 *
 * @param status estado de la sesión activa, o `undefined` si no hay ninguna.
 * @param online `false` si el enlace con el servicio está caído.
 * @returns el estado que dibuja el terminal.
 */
export function mascotState(status: SessionStatus | undefined, online: boolean): MascotState {
  if (!online) return 'error';
  switch (status) {
    case 'busy': return 'running';
    case 'waiting': return 'waiting';
    case 'interrupted': return 'killed';
    case 'ended': return 'ok';
    default: return 'idle';
  }
}

/** `true` si los dos fotogramas del estado son distintos (hay que animar). */
export function animates(state: MascotState): boolean {
  const [a, b] = SCREENS[state];
  return a !== b;
}
