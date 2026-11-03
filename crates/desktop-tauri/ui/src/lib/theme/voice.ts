/**
 * Resolución de los textos opcionales de la voz de una piel (`ThemeVoice.toolPrefix`, `moodLabels`, `ticker`).
 * Funciones puras: sin voz propia devuelven cadena vacía, de modo que las pieles sin esos campos no cambian.
 */
import type { MascotState } from '../../features/shell/mascot.ts';
import type { ToolStatus } from '../types.ts';
import type { ThemeVoice } from './types.ts';

/** Resultado de una herramienta en la clave de `ThemeVoice.toolPrefix`. */
const TOOL_KEY = { Running: 'running', Done: 'ok', Failed: 'error' } as const satisfies Record<ToolStatus, 'running' | 'ok' | 'error'>;

/**
 * Prefijo temático de una línea de herramienta.
 *
 * @param voice voz de la piel activa.
 * @param status estado de la herramienta.
 * @returns el prefijo sin espacios sobrantes, o `''` si la piel no lo define.
 */
export function toolPrefixOf(voice: ThemeVoice, status: ToolStatus): string {
  return voice.toolPrefix?.[TOOL_KEY[status]]?.trim() ?? '';
}

/**
 * Etiqueta temática del estado de ánimo de la sesión/mascota.
 *
 * @param voice voz de la piel activa.
 * @param mood estado de la mascota.
 * @returns la etiqueta, o `''` si la piel no define `moodLabels` para ese estado.
 */
export function moodLabelOf(voice: ThemeVoice, mood: MascotState): string {
  return voice.moodLabels?.[mood]?.trim() ?? '';
}

/**
 * Línea de ticker de la piel para un estado.
 *
 * @param voice voz de la piel activa.
 * @param mood estado de la mascota.
 * @returns el texto, o `''` si la piel no define `ticker` para ese estado.
 */
export function tickerOf(voice: ThemeVoice, mood: MascotState): string {
  return voice.ticker?.[mood]?.trim() ?? '';
}
