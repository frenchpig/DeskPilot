/** Acciones del usuario sobre la sesión activa. Todas son `session_command` con `request_id`; los errores salen como aviso. */
import { sound } from '../../lib/sound/engine.ts';
import { FEATURES } from '../../lib/ipc/gate.ts';
import { connection, interactions, palette, rt, sessions } from '../../lib/stores/index.ts';
import type { Interaction } from '../../lib/types.ts';
import { attachments } from './attachments.svelte.ts';
import { extras } from './extras.svelte.ts';
import { allow, deny, answers, setModeUpdate } from './interactions.ts';
import { mergeModels, models as catalog } from '../shell/models.svelte.ts';
import type { InteractionReply } from '../../lib/ipc/types.ts';
import { chatView } from './view.svelte.ts';

/** Modos de permisos por los que cicla `perm_mode` si el servicio no informa los suyos. */
export const FALLBACK_MODES = ['default', 'plan', 'force'] as const;

/**
 * Siguiente elemento de una lista circular.
 *
 * @param list valores.
 * @param current valor actual (si no está en la lista, el siguiente es el primero).
 * @returns el siguiente, o `null` si la lista está vacía.
 */
export function nextIn(list: readonly string[], current: string): string | null {
  if (list.length === 0) return null;
  const at = list.indexOf(current);
  return list[(at + 1) % list.length];
}

function active(): { id: string } | null {
  const id = sessions.activeId;
  return id ? { id } : null;
}

/**
 * Envía el mensaje con los adjuntos ya subidos.
 *
 * @param text texto (puede ir vacío si hay adjuntos).
 * @returns `false` si no hay sesión, hay una subida en curso o el servicio lo rechazó (el texto se conserva).
 */
export async function sendMessage(text: string): Promise<boolean> {
  const s = active();
  if (!s) return false;
  const clean = text.trim();
  const files = attachments.ready(s.id);
  if (!clean && files.length === 0) return false;
  if (attachments.uploading(s.id)) {
    palette.say('Espera a que terminen de subirse los adjuntos.');
    return false;
  }
  const ok = await rt().actions.run({ type: 'send', data: { session: s.id, text: clean, attachments: files } });
  if (ok) {
    attachments.consumed(s.id);
    sound.play('send');
  }
  return ok;
}

/** Pide interrumpir al agente; mientras el estado no cambie el botón muestra «Interrumpiendo…». */
export async function interruptSession(): Promise<boolean> {
  const s = active();
  if (s) chatView.setInterrupting(s.id, true);
  const ok = await rt().actions.interrupt();
  if (!ok && s) chatView.setInterrupting(s.id, false);
  return ok;
}

export async function restartSession(): Promise<boolean> {
  return rt().actions.restart();
}

/**
 * Compacta el contexto si el agente lo admite.
 *
 * @param instructions indicaciones para el resumen (`/compact texto`); el menú ⋯ compacta sin ellas. Si el servicio
 *   no anuncia `compact_instructions_v1` se compacta igual, sin ellas, y se avisa.
 * @returns `false` si no hay sesión, el agente no tiene la capacidad o el servicio lo rechazó.
 */
export async function compactSession(instructions?: string): Promise<boolean> {
  const summary = sessions.active;
  if (!summary) return false;
  if (!summary.capabilities.compact) {
    palette.say('Este agente gestiona su contexto por su cuenta: no admite compactar.');
    return false;
  }
  const ok = await rt().actions.compact(instructions);
  if (ok && instructions?.trim() && !connection.status.features.includes(FEATURES.compactInstructions)) {
    palette.say('Compactado sin instrucciones: el servicio no admite instrucciones; reinícialo.');
  }
  return ok;
}

/** Pide relevar la sesión activa a una sesión nueva sin esperar al umbral. */
export async function relaySession(): Promise<boolean> {
  const s = active();
  return s ? rt().actions.run({ type: 'relay', data: { session: s.id } }) : false;
}

/** Cancela el relevo automático que está en su gracia. */
export async function cancelRelay(): Promise<boolean> {
  const s = active();
  return s ? rt().actions.run({ type: 'relay_cancel', data: { session: s.id } }) : false;
}

/** Cambia el modelo (se aplica desde el próximo turno). */
export async function setModel(model: string): Promise<boolean> {
  const s = active();
  if (!s || !model) return false;
  return rt().actions.run({ type: 'set_model', data: { session: s.id, model } });
}

/** Pasa al siguiente modelo del catálogo (F7). Sin catálogo avisa en lugar de adivinar. */
export async function cycleModel(): Promise<boolean> {
  const s = active();
  const agent = sessions.active?.agent;
  if (!s || !agent) return false;
  // Catálogo de `panels.available_models` y, con `models_v1`, el de `models_list` (se lee si aún no se hizo).
  await catalog.load(rt().ipc, agent);
  const models = mergeModels(extras.of(s.id).models, catalog.of(agent)?.models ?? []);
  const next = nextIn(models, sessions.meta[s.id]?.model ?? '');
  if (!next) {
    palette.say('El catálogo de modelos aún no está disponible: elige uno en el menú del modelo cuando cargue.');
    return false;
  }
  return setModel(next);
}

/** Cambia el modo de permisos. */
export async function setPermissionMode(mode: string): Promise<boolean> {
  const s = active();
  if (!s || !mode) return false;
  return rt().actions.run({ type: 'set_permission_mode', data: { session: s.id, mode } });
}

/** Pasa al siguiente modo de permisos de la sesión (Shift+Tab). */
export async function cyclePermission(): Promise<boolean> {
  const s = active();
  if (!s) return false;
  const modes = extras.of(s.id).permissionModes;
  const next = nextIn(modes.length > 0 ? modes : FALLBACK_MODES, sessions.meta[s.id]?.permissionMode ?? '');
  return next ? setPermissionMode(next) : false;
}

/** Colaboración de Codex (`default` o `plan`); otros agentes no la admiten. */
export async function setCollaboration(mode: string): Promise<boolean> {
  const summary = sessions.active;
  if (!summary) return false;
  if (!summary.capabilities.collaboration_mode) {
    palette.say('El modo de colaboración solo existe en Codex.');
    return false;
  }
  return rt().actions.run({ type: 'set_collaboration_mode', data: { session: summary.id, mode } });
}

export async function pauseQueue(): Promise<boolean> {
  const s = active();
  return s ? rt().actions.run({ type: 'pause_queue', data: { session: s.id } }) : false;
}

export async function resumeQueue(): Promise<boolean> {
  const s = active();
  return s ? rt().actions.run({ type: 'resume_queue', data: { session: s.id } }) : false;
}

export async function discardQueued(entry: string): Promise<boolean> {
  const s = active();
  return s ? rt().actions.run({ type: 'discard_queued', data: { session: s.id, entry } }) : false;
}

/**
 * Responde una interacción con su revisión esperada. Se retira de inmediato de la lista y, si el servicio la
 * rechaza (otro cliente respondió antes, la revisión cambió), se pide el estado real.
 *
 * @param head interacción visible.
 * @param reply respuesta.
 * @returns `true` si el servicio la aceptó.
 */
export async function resolveInteraction(head: Interaction, reply: InteractionReply): Promise<boolean> {
  const s = active();
  if (!s) return false;
  // La tarjeta no desaparece hasta que el servicio confirma: si falla, la persona sigue viéndola y puede reintentar.
  const ok = await rt().actions.run({ type: 'resolve', data: { session: s.id, interaction_id: head.id, expected_revision: head.revision, reply } });
  if (ok) {
    interactions.set(s.id, interactions.list(s.id).filter((i) => i.id !== head.id));
    sound.play('ok');
  } else await rt().sync.fetch(s.id);
  return ok;
}

export type PermissionChoice = { kind: 'allow' } | { kind: 'rules'; rules: readonly unknown[] } | { kind: 'deny'; reason?: string } | { kind: 'plan'; mode: string };

/**
 * Atajo para resolver permisos y planes.
 *
 * @param head interacción de tipo `permission` o `plan`.
 * @param choice permitir, permitir recordando reglas, denegar (con motivo) o aprobar un plan en un modo.
 */
export function resolvePermission(head: Interaction, choice: PermissionChoice): Promise<boolean> {
  switch (choice.kind) {
    case 'allow': return resolveInteraction(head, allow());
    case 'rules': return resolveInteraction(head, allow(choice.rules));
    case 'plan': return resolveInteraction(head, allow([setModeUpdate(choice.mode)]));
    case 'deny': return resolveInteraction(head, deny(choice.reason ?? ''));
  }
}

/** Responde el formulario de preguntas. */
export function answerQuestions(head: Interaction, values: Record<string, string>): Promise<boolean> {
  return resolveInteraction(head, answers(values));
}

/** Cierra el formulario sin responder (el agente recibe la cancelación). */
export function cancelQuestions(head: Interaction): Promise<boolean> {
  return resolveInteraction(head, deny('Pregunta cancelada'));
}
