/** Órdenes de ciclo de vida de sesión: crear/retomar, renombrar, finalizar y salir. Siempre con `request_id` propio. */
import { newRequestId, toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import type { AgentCfg } from '../../lib/ipc/gen/AgentCfg.ts';
import { palette, rt, sessions } from '../../lib/stores/index.ts';
import type { AgentKind } from '../../lib/types.ts';
import { drafts, histories } from '../chat/history.ts';
import { feed } from '../panels/feed.svelte.ts';
import { extras } from '../chat/extras.svelte.ts';
import { attachments } from '../chat/attachments.svelte.ts';
import { allowClose, resetCloseGuard } from './close-guard.ts';

/** Error al crear una sesión: `text` es el mensaje para la persona y `detail` el texto técnico original, si difiere. */
export interface CreateError {
  text: string;
  detail: string | null;
}

export interface CreateOptions {
  /** Id de la sesión anterior del proveedor que se retoma. */
  resume?: string;
  /** Opciones de lanzamiento; los campos vacíos usan los de la configuración del servicio. */
  options?: Partial<AgentCfg>;
  /** Recibe el error en lugar del aviso global (p. ej. para mostrarlo dentro del diálogo modal, que tapa los avisos). */
  onError?: (error: CreateError) => void;
  /** `false` crea la sesión sin abrir su pestaña (quien llama la abre después con `sessions.open`). */
  open?: boolean;
}

/** El sistema no encontró el ejecutable del agente (ENOENT, «program not found», «command not found»). */
const MISSING_BINARY = /no such file or directory|os error 2\b|program not found|command not found|cannot find the (?:file|path)|not found in path/i;

/**
 * Traduce el error técnico de crear una sesión a un mensaje comprensible.
 *
 * @param agent agente que se intentó lanzar.
 * @param message mensaje original del servicio.
 * @returns mensaje para la persona y, si se tradujo, el detalle técnico como texto secundario.
 */
export function describeCreateError(agent: AgentKind, message: string): CreateError {
  const raw = message.trim();
  if (MISSING_BINARY.test(raw)) {
    return { text: `No se encontró el ejecutable de ${agent}; revisa la instalación o la ruta configurada.`, detail: raw };
  }
  return { text: raw || 'No se pudo crear la sesión.', detail: null };
}

const EMPTY_CFG: AgentCfg = {
  bin: '', model: '', permission_mode: '', mode_cycle: [], model_cycle: [], sandbox: '',
  collaboration_mode: '', reasoning_effort: '', plan_prompt: false, extra_args: [],
  relay_at_tokens: null, relay_max_chain: null,
};

/**
 * Opciones de lanzamiento completas a partir de las que eligió el usuario.
 *
 * @param picked campos elegidos; los vacíos se omiten para que el servicio use su configuración.
 * @returns `AgentCfg` o `null` si no se eligió nada.
 */
export function launchOptions(picked: Partial<AgentCfg> | undefined): AgentCfg | null {
  if (!picked) return null;
  const clean = Object.fromEntries(Object.entries(picked).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== '' && v !== false && v !== undefined)));
  return Object.keys(clean).length === 0 ? null : { ...EMPTY_CFG, ...clean };
}

/** Id de la sesión creada que viene en la respuesta de `Create`, si el servicio lo informa. */
function createdId(result: unknown): string | null {
  const id = (result as { session?: unknown } | null)?.session;
  return typeof id === 'string' ? id : null;
}

/**
 * Crea (o retoma) una sesión, la abre como pestaña y la activa.
 *
 * @param agent agente.
 * @param cwd carpeta del proyecto.
 * @param opts retomar una sesión anterior u opciones de lanzamiento.
 * @returns el id de la sesión, o `null` si el servicio la rechazó (el motivo sale como aviso).
 */
export async function createSession(agent: AgentKind, cwd: string, opts: CreateOptions = {}, ipc: IpcClient = rt().ipc): Promise<string | null> {
  const before = new Set(sessions.list.map((s) => s.id));
  try {
    const result = await ipc.call('session_command', {
      request_id: newRequestId(),
      command: { type: 'create', data: { agent, cwd, config: null, resume: opts.resume ?? null, options: launchOptions(opts.options) } },
    });
    const list = await ipc.call('sessions_list');
    sessions.set(list);
    const id = createdId(result) ?? list.find((s) => !before.has(s.id))?.id ?? null;
    if (id && opts.open !== false) sessions.open(id);
    return id;
  } catch (e) {
    const error = describeCreateError(agent, toIpcError(e).message);
    if (opts.onError) opts.onError(error);
    else palette.error(error.detail ? `${error.text} (${error.detail})` : error.text);
    return null;
  }
}

/**
 * Cambia el nombre de una sesión.
 *
 * @returns `false` si está vacío o el servicio lo rechazó.
 */
export async function renameSession(session: string, label: string): Promise<boolean> {
  const clean = label.trim();
  if (!clean) return false;
  return rt().actions.run({ type: 'rename', data: { session, label: clean } });
}

/** Finaliza una sesión en el servicio (distinto de ocultar su pestaña o de salir de la app). */
export async function finishSession(session: string): Promise<boolean> {
  const ok = await rt().actions.run({ type: 'finish', data: { session } });
  if (ok) sessions.close(session);
  return ok;
}

/** Borra una conversación detenida de DeskPilot y limpia sus datos locales tras la confirmación del servicio. */
export async function deleteSession(session: string): Promise<boolean> {
  const ok = await rt().actions.run({ type: 'delete', data: { session, confirmation: session } });
  if (!ok) return false;
  sessions.close(session);
  sessions.set(sessions.list.filter((s) => s.id !== session));
  drafts.drop(session);
  histories.drop(session);
  feed.drop(session);
  extras.drop(session);
  attachments.consumed(session);
  return true;
}

/**
 * Cierra la ventana de la aplicación. Las sesiones siguen vivas en el servicio: salir solo desconecta este cliente.
 * Fuera de Tauri (navegador, pruebas) avisa en lugar de cerrar.
 */
export async function quitApp(): Promise<void> {
  if (!('__TAURI_INTERNALS__' in globalThis)) {
    palette.say('Fuera de la aplicación de escritorio no hay ventana que cerrar.');
    return;
  }
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  allowClose();
  try {
    await getCurrentWindow().close();
  } catch (error) {
    resetCloseGuard();
    throw error;
  }
}
