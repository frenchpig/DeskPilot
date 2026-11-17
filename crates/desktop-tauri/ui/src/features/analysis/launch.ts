/** Lanza un análisis: sesión Claude nueva en el proyecto con el comando de la skill como primer mensaje. */
import { palette, rt, sessions } from '../../lib/stores/index.ts';
import { drafts } from '../chat/history.ts';
import { createSession, type CreateError } from '../shell/session-actions.ts';

export interface LaunchResult {
  session: string;
  /** `false` si el comando no se pudo enviar y quedó como borrador para mandarlo a mano. */
  sent: boolean;
}

/**
 * Crea la sesión y le envía el comando. Si el envío falla, lo deja como borrador de esa sesión.
 *
 * @param project ruta del proyecto donde se abre la sesión.
 * @param command comando ya construido (`/equipo-mejoras …` o `/auditoria-suite …`).
 * @param opts `onError` recibe el error de creación (p. ej. para mostrarlo dentro del diálogo).
 * @returns la sesión y si se envió, o `null` si el comando está vacío o la sesión no se pudo crear.
 */
export async function launchAnalysis(project: string, command: string, opts: { onError?: (error: CreateError) => void } = {}): Promise<LaunchResult | null> {
  const text = command.trim();
  if (!text) return null;
  // La pestaña se abre al final: el compositor lee el borrador al montarse y lo pisaría si ya estuviera abierto.
  const session = await createSession('claude', project, { onError: opts.onError, open: false });
  if (!session) return null;
  const sent = await rt().actions.run({ type: 'send', data: { session, text, attachments: [] } });
  if (!sent) {
    drafts.set(session, text);
    palette.say('No se pudo enviar el análisis: quedó como borrador en la sesión nueva, pulsa Enter para lanzarlo.');
  }
  sessions.open(session);
  return { session, sent };
}
