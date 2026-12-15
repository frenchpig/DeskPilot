/** Tipos de prompt del generador y validación de la idea (los límites reflejan los del núcleo en `prompt_spec.rs`). */

export type PromptKindId = 'code' | 'text' | 'image' | 'analysis';

export interface PromptKindChoice {
  id: PromptKindId;
  name: string;
  description: string;
}

export const PROMPT_KINDS: readonly PromptKindChoice[] = [
  { id: 'code', name: 'Código', description: 'Construir, cambiar o depurar software.' },
  { id: 'text', name: 'Texto', description: 'Redactar, resumir o reescribir.' },
  { id: 'image', name: 'Imagen', description: 'Descripción para un generador de imágenes.' },
  { id: 'analysis', name: 'Análisis', description: 'Investigar, comparar o evaluar datos.' },
];

/** Tamaño máximo de la idea en bytes UTF-8 (igual que `IDEA_MAX` en el núcleo). */
export const IDEA_MAX_BYTES = 8_000;

const encoder = new TextEncoder();

/**
 * Comprueba la idea antes de enviarla.
 *
 * @param idea texto escrito por la persona.
 * @returns `null` si es válida; si no, el motivo para mostrarlo.
 */
export function ideaProblem(idea: string): string | null {
  if (idea.trim() === '') return 'Escribe primero la idea.';
  if (idea.includes('\0')) return 'La idea contiene un carácter no válido.';
  if (encoder.encode(idea).length > IDEA_MAX_BYTES) return 'La idea es demasiado larga.';
  return null;
}
