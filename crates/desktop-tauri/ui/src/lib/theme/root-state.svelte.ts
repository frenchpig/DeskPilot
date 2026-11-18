/**
 * Estado global de la sesión visible expuesto en `<html>` (`data-mood`, `data-subagents`) para que las pieles animen
 * decoración de fondo sin conocer los stores. Reutiliza `phaseOf` y `mascotState`: no duplica la lógica de fase.
 */
import { mascotState, type MascotState } from '../../features/shell/mascot.ts';
import { phaseOf, sessionPending } from '../../features/shell/phase.ts';
import { endTone, type EndTone } from '../../features/shell/session-end.ts';
import { connection, sessions } from '../stores/index.ts';
import type { SessionStatus } from '../types.ts';

/** Lo que se publica en la raíz del documento. */
export interface RootState {
  mood: MascotState;
  subagents: number;
}

/** Sesión visible reducida a lo que la deriva. */
export interface VisibleSession {
  status: SessionStatus;
  /** Interacciones pendientes (permiso, plan o pregunta). */
  pending: number;
  /** Subagentes activos (`active_agents`). */
  agents: number;
  /** Gravedad del fin de la sesión; sin dato (servicio antiguo) cuenta como pausa, no como fallo. */
  end?: EndTone;
}

/**
 * Deriva el estado de la raíz: lo pendiente gana a «trabajando»; sin sesión, `idle` y 0 subagentes.
 *
 * @param session sesión activa, o `undefined` si no hay ninguna.
 * @param online `false` si el enlace con el servicio está caído.
 * @returns ánimo de la mascota y número de subagentes (entero >= 0).
 */
export function deriveRootState(session: VisibleSession | undefined, online: boolean): RootState {
  const phase = session ? phaseOf(session.status, session.pending) : undefined;
  const agents = session && Number.isFinite(session.agents) ? Math.max(0, Math.trunc(session.agents)) : 0;
  return { mood: mascotState(phase, online, session?.end), subagents: agents };
}

/**
 * Escribe los atributos solo si cambian (evita invalidar estilos sin necesidad).
 *
 * @param root elemento raíz (normalmente `document.documentElement`).
 * @param state estado a publicar.
 */
export function applyRootState(root: HTMLElement, state: RootState): void {
  const mood = state.mood;
  const subagents = String(state.subagents);
  if (root.dataset.mood !== mood) root.dataset.mood = mood;
  if (root.dataset.subagents !== subagents) root.dataset.subagents = subagents;
}

/** Quita los atributos publicados. */
export function clearRootState(root: HTMLElement): void {
  delete root.dataset.mood;
  delete root.dataset.subagents;
}

/**
 * Mantiene `data-mood` / `data-subagents` de la raíz al ritmo de la sesión activa.
 *
 * @param root elemento raíz donde escribir.
 * @returns función que detiene el seguimiento y limpia los atributos.
 */
export function startRootState(root: HTMLElement): () => void {
  const stop = $effect.root(() => {
    $effect(() => {
      const s = sessions.active;
      const visible = s ? { status: s.status, pending: sessionPending(s.id, s.status), agents: s.active_agents, end: endTone(s.end_reason) } : undefined;
      applyRootState(root, deriveRootState(visible, connection.online));
    });
  });
  return () => {
    stop();
    clearRootState(root);
  };
}
