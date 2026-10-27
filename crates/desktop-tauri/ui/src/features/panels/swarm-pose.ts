import { POSE_OF_TOOL, type MascotPose, type MascotState } from '../shell/mascot.ts';
import type { ActionKind, SwarmAgent } from './model.ts';

/**
 * Pose de la mascota según la última familia de herramienta del subagente.
 *
 * @param kind familia informada por el servicio, o `null` si aún no usó ninguna.
 */
export function poseOfKind(kind: ActionKind | null): MascotPose {
  return kind ? POSE_OF_TOOL[kind] : 'think';
}

/**
 * Estado de la mascota de un subagente: trabajando, listo, error o detenido.
 *
 * @param agent subagente del swarm.
 */
export function swarmMood(agent: SwarmAgent): MascotState {
  if (agent.done === null) return 'running';
  if (agent.done === 'completed') return 'ok';
  if (agent.done === 'failed') return 'error';
  return 'killed';
}
