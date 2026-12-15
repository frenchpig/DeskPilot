/** Servidor simulado del generador de prompts: devuelve un prompt de ejemplo según el tipo. Solo se carga con el cliente simulado. */
import { IpcError } from '../../lib/ipc/client.ts';
import type { MockHandler } from '../shell/boot.ts';
import { ideaProblem, PROMPT_KINDS, type PromptKindId } from './kinds.ts';

const SECTIONS: Record<PromptKindId, string> = {
  code: '## Rol\nActúa como ingeniero de software senior.\n\n## Tarea\n{idea}\n\n## Restricciones\n- Sin dependencias nuevas.\n- Código claro y probado.\n\n## Formato de salida\nCódigo completo y una breve nota de pruebas.',
  text: '## Rol\nActúa como redactor profesional.\n\n## Objetivo\n{idea}\n\n## Tono y estilo\nClaro, directo y cercano.\n\n## Formato de salida\nTítulo y tres párrafos breves.',
  image: '{idea}. Plano medio, luz cálida de tarde, paleta suave, atmósfera serena, alta resolución, relación 16:9.\n\n**Excluir:** texto, marcas de agua, manos deformadas.',
  analysis: '## Rol\nActúa como analista.\n\n## Pregunta\n{idea}\n\n## Método\nCompara alternativas con criterios explícitos y declara los supuestos.\n\n## Formato de salida\nResumen ejecutivo, hallazgos con evidencia y recomendaciones priorizadas.',
};

/**
 * Prompt de ejemplo para el servidor simulado.
 *
 * @throws `IpcError` `invalid_request` si el tipo o la idea no son válidos, como el núcleo.
 */
export function mockPrompt(kind: unknown, idea: unknown): string {
  const problem = ideaProblem(String(idea ?? ''));
  if (problem) throw new IpcError('invalid_request', problem);
  if (!PROMPT_KINDS.some((k) => k.id === kind)) throw new IpcError('invalid_request', `tipo de prompt desconocido: ${String(kind)}`);
  return SECTIONS[kind as PromptKindId].replace('{idea}', String(idea).trim());
}

export function mockHandlers(): Record<string, MockHandler> {
  return {
    prompt_generate: (args: { kind?: unknown; idea?: unknown }) => mockPrompt(args.kind, args.idea),
  };
}
