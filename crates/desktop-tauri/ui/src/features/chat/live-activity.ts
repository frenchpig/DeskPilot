/** Actividad de una sesión leída de los stores: la comparten el chat, la cabecera del panel y la mascota. */
import { chat, interactions, sessions } from '../../lib/stores/index.ts';
import { currentActivity, type Activity } from './activity.ts';

/**
 * Qué hace ahora el agente de una sesión (lee los stores: reactivo dentro de plantillas y `$derived`).
 *
 * @param id sesión, o `null` si no hay ninguna.
 * @returns la actividad, o `null` si no hay sesión o está inactiva y nadie debe responder.
 */
export function liveActivity(id: string | null): Activity | null {
  if (id === null) return null;
  const status = sessions.list.find((s) => s.id === id)?.status;
  const slice = chat.has(id) ? chat.slice(id) : null;
  const streaming = (slice?.streaming.length ?? 0) > 0;
  return currentActivity({
    entries: slice?.entries ?? [],
    streaming,
    thinking: (slice?.thinking.length ?? 0) > 0 && !streaming,
    status,
    head: interactions.head(id),
  });
}
