/**
 * Robustez ante servicios antiguos: cada comando que depende de una capacidad (`FEATURES`) se corta en el cliente
 * si el servicio no la anuncia, y los rechazos crudos del protocolo (p. ej. «falta mission_id», que es como un servicio
 * anterior contesta a un método que no conoce) se traducen a un mensaje que dice qué hacer. La UI nunca enseña
 * errores de protocolo.
 */
import { IpcError, toIpcError, type IpcClient } from './client.ts';
import type { CallableName } from './types.ts';

/** Capacidades que anuncia el servicio actual. */
export const FEATURES = {
  sessions: 'shared_sessions_v1',
  library: 'library_v1',
  models: 'models_v1',
  panelData: 'panel_data_v2',
  panelItems: 'panel_items_v1',
  delta: 'snapshot_delta_v1',
  permissions: 'permissions_v1',
  toolDetail: 'tool_detail_v1',
  worktreesCleanup: 'worktrees_cleanup_v1',
  /** El comando `compact` admite `instructions` (indicaciones para el resumen). */
  compactInstructions: 'compact_instructions_v1',
} as const;

/** Qué capacidad exige cada comando; los que no figuran los atiende cualquier servicio. */
export const REQUIRES: Readonly<Partial<Record<CallableName, string>>> = {
  fs_dirs: FEATURES.library,
  github_repos: FEATURES.library,
  github_clone: FEATURES.library,
  github_clone_status: FEATURES.library,
  plans_list: FEATURES.library,
  plans_read: FEATURES.library,
  docs_list: FEATURES.library,
  docs_read: FEATURES.library,
  graph_open: FEATURES.library,
  usage_get: FEATURES.library,
  startup_check: FEATURES.library,
  models_list: FEATURES.models,
  permissions_get: FEATURES.permissions,
  permissions_update: FEATURES.permissions,
  worktrees_cleanup: FEATURES.worktreesCleanup,
};

const UPDATE_HINT = 'Actualiza el servicio cuando no haya misiones activas.';

/** Mensaje para cada comando que el servicio no admite. */
const UNSUPPORTED: Readonly<Partial<Record<CallableName, string>>> = {
  fs_dirs: 'Este servicio no puede listar carpetas: escribe la ruta completa y se comprobará al añadirla, o elige una carpeta de Windows.',
  github_repos: `Este servicio no puede clonar desde GitHub. ${UPDATE_HINT}`,
  github_clone: `Este servicio no puede clonar desde GitHub. ${UPDATE_HINT}`,
  github_clone_status: `Este servicio no puede clonar desde GitHub. ${UPDATE_HINT}`,
  plans_list: `Este servicio no ofrece los planes todavía. ${UPDATE_HINT}`,
  plans_read: `Este servicio no ofrece los planes todavía. ${UPDATE_HINT}`,
  docs_list: `Este servicio no ofrece la documentación todavía. ${UPDATE_HINT}`,
  docs_read: `Este servicio no ofrece la documentación todavía. ${UPDATE_HINT}`,
  graph_open: `Este servicio no ofrece el grafo de código todavía. ${UPDATE_HINT}`,
  usage_get: `Este servicio no informa del uso todavía. ${UPDATE_HINT}`,
  startup_check: `Este servicio no puede revisar la instalación todavía. ${UPDATE_HINT}`,
  models_list: 'Este servicio no publica el catálogo de modelos: se ofrecen los habituales.',
  permissions_get: `Este servicio no gestiona los permisos todavía. ${UPDATE_HINT}`,
  permissions_update: `Este servicio no gestiona los permisos todavía. ${UPDATE_HINT}`,
  worktrees_cleanup: `Este servicio no puede limpiar worktrees todavía. ${UPDATE_HINT}`,
};

const GENERIC = `El servicio es anterior a esta función. ${UPDATE_HINT}`;

/** Códigos y textos con los que un servicio antiguo (o el núcleo) rechaza un método que no conoce. */
const RAW_PROTOCOL = /^(falta \w+|método desconocido|unknown method|unsupported|no implementado|petición inválida: falta)/i;

/** `true` si el texto es un rechazo de protocolo y no un motivo pensado para la persona. */
export function isRawProtocolError(message: string): boolean {
  return RAW_PROTOCOL.test(message.trim());
}

/**
 * Mensaje humano de un comando no admitido.
 *
 * @param cmd comando rechazado.
 */
export function unsupportedMessage(cmd: string): string {
  return UNSUPPORTED[cmd as CallableName] ?? GENERIC;
}

/**
 * Traduce un fallo de `cmd` si es un rechazo de protocolo; si no, lo deja como está.
 *
 * @param cmd comando que falló.
 * @param error fallo recibido.
 * @returns el mismo error o uno `unsupported` con texto humano.
 */
export function humanize(cmd: string, error: IpcError): IpcError {
  if (error.code === 'unsupported' || isRawProtocolError(error.message)) return new IpcError('unsupported', unsupportedMessage(cmd));
  return error;
}

/**
 * Envuelve `ipc.call` con la comprobación de capacidades y la traducción de errores.
 *
 * Mientras no se conocen las capacidades (aún sin estado) se deja pasar la llamada; el rechazo, si llega, se traduce igual.
 *
 * @param ipc cliente que se modifica en el sitio.
 * @param features capacidades vigentes del servicio (vacío si aún no se sabe).
 * @returns el mismo cliente.
 */
export function gateFeatures(ipc: IpcClient, features: () => readonly string[]): IpcClient {
  const inner = ipc.call.bind(ipc) as (cmd: string, ...args: unknown[]) => Promise<unknown>;
  (ipc as { call: unknown }).call = async (cmd: CallableName, ...args: unknown[]) => {
    const needs = REQUIRES[cmd];
    const known = features();
    if (needs && known.length > 0 && !known.includes(needs)) throw new IpcError('unsupported', unsupportedMessage(cmd));
    try {
      return await inner(cmd, ...args);
    } catch (e) {
      throw humanize(cmd, toIpcError(e));
    }
  };
  return ipc;
}
