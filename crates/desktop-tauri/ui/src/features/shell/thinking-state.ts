import type { MascotPose, MascotState } from './mascot.ts';

/**
 * Estados del Thinking Orb en https://neo.wiwo.me (los mismos que usa el login de ops.wiwo).
 */
export type ThinkingState = 'idle' | 'listening' | 'thinking' | 'generating' | 'routing' | 'success' | 'error' | 'retry';

/** Estado Neo que corresponde a cada ánimo de la mascota. */
export const THINKING_OF: Readonly<Record<MascotState, ThinkingState>> = {
  idle: 'idle',
  waiting: 'listening',
  running: 'thinking',
  ok: 'success',
  error: 'error',
  killed: 'retry',
};

/**
 * Con una herramienta en curso el orbe no cambia de silueta: cambia de estado Neo.
 * Buscar y web escuchan; editar y terminal generan; delegar enruta; pensar razona.
 */
export const THINKING_OF_POSE: Readonly<Record<MascotPose, ThinkingState>> = {
  think: 'thinking',
  search: 'listening',
  web: 'listening',
  edit: 'generating',
  shell: 'generating',
  spawn: 'routing',
  ready: 'thinking',
};

/**
 * Estado del Thinking Orb a partir del ánimo de la sesión y, si está trabajando, de la pose.
 *
 * @param mood ánimo de `mascotState`.
 * @param pose herramienta en curso, o `null` si no hay.
 * @returns el `data-thinking-state` que pinta el CSS de neo.wiwo.me.
 */
export function thinkingState(mood: MascotState, pose: MascotPose | null = null): ThinkingState {
  if (mood === 'running' && pose && pose !== 'ready') return THINKING_OF_POSE[pose];
  return THINKING_OF[mood];
}
