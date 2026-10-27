import type { SessionStatus, ToolKind } from '../../lib/types.ts';

/** Estados de la mascota (`mascot.rs`): trabajando, espera, inactiva, terminada, error y detenida. */
export type MascotState = 'running' | 'waiting' | 'idle' | 'ok' | 'error' | 'killed';

/**
 * Estado de la mascota a partir de la sesión visible y del enlace con el servicio.
 *
 * @param status estado de la sesión activa, o `undefined` si no hay ninguna.
 * @param online `false` si el enlace con el servicio está caído.
 * @returns el estado que dibuja la mascota.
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

/** Poses según la herramienta en curso (`robots::Pose`): buscar, editar, terminal, delegar, web, pensar y listo. */
export type MascotPose = 'search' | 'edit' | 'shell' | 'spawn' | 'web' | 'think' | 'ready';

/** Pose de cada familia de herramienta (`core/src/model.rs`: `Other` se dibuja como editar). */
export const POSE_OF_TOOL: Readonly<Record<ToolKind, MascotPose>> = {
  Search: 'search', Edit: 'edit', Shell: 'shell', Spawn: 'spawn', Web: 'web', Other: 'edit',
};

/**
 * Tamaños de la mascota: `md` en el pie del árbol, `sm` en la cabecera del panel y `xs` junto al último mensaje del chat
 * (el ASCII pasa a una sola línea).
 */
export type MascotSize = 'md' | 'sm' | 'xs';

/**
 * Figura elegible: ASCII de CRT/TUI (`terminal`, `robot`, `owl`, `cassette`), SVG de Glass (`orb`, `prism`, `lens`) y
 * SVG de Aero (`drop`, `monitor`, `clip`). Cada piel ofrece al menos tres (`mascot-choice.ts`).
 */
export type MascotKind = 'terminal' | 'robot' | 'owl' | 'cassette' | 'drop' | 'orb' | 'prism' | 'lens' | 'monitor' | 'clip';

/** Propiedades comunes de todas las figuras (`kind` solo lo usan las ASCII). */
export interface FigureProps {
  kind?: MascotKind;
  mood: MascotState;
  pose?: MascotPose | null;
  size?: MascotSize;
}
