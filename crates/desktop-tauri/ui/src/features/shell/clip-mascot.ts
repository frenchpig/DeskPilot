/** Datos de la pinza asistente de la piel Aero: las frases de la burbuja y la expresión de cada estado. */
import type { MascotPose, MascotState } from './mascot.ts';

/**
 * Frases de la burbuja. Es una tabla para editar sin tocar el dibujo: una por estado y, mientras trabaja con una
 * herramienta en curso, una por pose. Frases cortas (caben en tres líneas de la burbuja del pie del árbol).
 */
export const CLIP_LINES: {
  readonly state: Readonly<Record<MascotState, string>>;
  readonly pose: Readonly<Record<Exclude<MascotPose, 'ready'>, string>>;
} = {
  state: {
    idle: '¿En qué te ayudo?',
    running: 'Dame un momento, estoy en ello…',
    waiting: '¿Te ayudo con el permiso?',
    ok: '¡Listo! Todo salió bien.',
    error: 'Algo falló. ¿Lo revisamos?',
    killed: 'Me detuviste. Aquí sigo.',
  },
  pose: {
    search: 'Parece que estás buscando algo…',
    edit: 'Parece que estás escribiendo código…',
    shell: 'Parece que quieres ejecutar un comando…',
    spawn: 'Parece que necesitas más manos…',
    web: 'Parece que estás navegando…',
    think: 'Déjame pensarlo un poco…',
  },
};

/**
 * Frase que dice la pinza.
 *
 * @param mood estado de la mascota.
 * @param pose pose de la herramienta en curso (solo cuenta mientras trabaja).
 * @returns la frase de la tabla `CLIP_LINES`.
 */
export function clipLine(mood: MascotState, pose: MascotPose | null): string {
  if (mood === 'running' && pose && pose !== 'ready') return CLIP_LINES.pose[pose];
  return CLIP_LINES.state[mood];
}

/** Forma de los ojos: abiertos, felices (arco), tachados, cerrados o entornados. */
export type ClipEyes = 'open' | 'happy' | 'cross' | 'closed' | 'half';
export type ClipMouth = 'smile' | 'flat' | 'open' | 'frown' | 'small';

/** Expresión de un estado: ojos, boca, cejas (trazo de cada una) y hacia dónde miran las pupilas. */
export interface ClipFace {
  eyes: ClipEyes;
  mouth: ClipMouth;
  /** Cejas izquierda y derecha como trazo SVG. */
  brows: readonly [string, string];
  /** Desplazamiento de las pupilas en unidades del dibujo. */
  look: readonly [number, number];
}

/** Cejas: el eje de la expresión. Cada una es un trazo del dibujo de 72x84. */
const BROWS = {
  soft: ['M24 44 Q29 41 34 44', 'M38 44 Q43 41 48 44'],
  focus: ['M24 43 L34 45', 'M38 45 L48 43'],
  ask: ['M24 40 Q29 36.5 34 40', 'M38 45 L48 44'],
  cheer: ['M23.5 42 Q29 36 34.5 42', 'M37.5 42 Q43 36 48.5 42'],
  worry: ['M24 46.5 L34 42', 'M38 42 L48 46.5'],
  low: ['M24 48 L34 48', 'M38 48 L48 48'],
} as const satisfies Record<string, readonly [string, string]>;

export const CLIP_FACES: Readonly<Record<MascotState, ClipFace>> = {
  idle: { eyes: 'open', mouth: 'smile', brows: BROWS.soft, look: [0, 0] },
  running: { eyes: 'open', mouth: 'flat', brows: BROWS.focus, look: [-1.2, 1.4] },
  waiting: { eyes: 'open', mouth: 'small', brows: BROWS.ask, look: [1.6, -1.2] },
  ok: { eyes: 'happy', mouth: 'open', brows: BROWS.cheer, look: [0, 0] },
  error: { eyes: 'cross', mouth: 'frown', brows: BROWS.worry, look: [0, 0] },
  killed: { eyes: 'closed', mouth: 'flat', brows: BROWS.low, look: [0, 0] },
};
