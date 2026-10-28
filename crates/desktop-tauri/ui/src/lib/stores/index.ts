/** Instancias únicas de los stores de la app y el cliente IPC activo. */
import type { IpcClient } from '../ipc/client.ts';
import { Actions } from './actions.ts';
import { ChatStore } from './chat.svelte.ts';
import { InteractionsStore, MissionsStore, PanelsStore } from './collections.svelte.ts';
import { ConnectionStore } from './connection.svelte.ts';
import { LibraryStore } from './library.svelte.ts';
import { PaletteStore } from './palette.svelte.ts';
import { prefs } from './prefs.svelte.ts';
import { unseen } from '../unseen.svelte.ts';
import { SessionsStore } from './sessions.svelte.ts';
import { SettingsStore } from './settings.svelte.ts';
import { setRemoteMarkdown } from '../md/provider.ts';
import { SyncController } from './sync.ts';

export const connection = new ConnectionStore();
export const sessions = new SessionsStore();
export const chat = new ChatStore();
export const interactions = new InteractionsStore();
export const panels = new PanelsStore();
export const missions = new MissionsStore();
export const library = new LibraryStore();
export const settings = new SettingsStore();
export const palette = new PaletteStore();
export { prefs, unseen };

export interface Runtime {
  ipc: IpcClient;
  sync: SyncController;
  actions: Actions;
}

let runtime: Runtime | null = null;

/**
 * Conecta los stores con un cliente IPC y abre el canal de sincronización.
 *
 * @param ipc cliente (real o simulado).
 * @returns el runtime con el controlador de sincronización y las acciones.
 */
export async function startRuntime(ipc: IpcClient): Promise<Runtime> {
  const stores = { connection, sessions, chat, interactions, panels, missions };
  const sync = new SyncController(ipc, stores);
  sync.onError = (e) => palette.say(e.message);
  setRemoteMarkdown(ipc.kind === 'tauri' ? async (text) => (await ipc.call('markdown_render', { text })).blocks : null);
  runtime = { ipc, sync, actions: new Actions(ipc, stores, sync, palette) };
  await sync.start();
  await settings.load(ipc);
  return runtime;
}

/**
 * El runtime activo.
 *
 * @throws Error si todavía no se llamó a `startRuntime`.
 */
export function rt(): Runtime {
  if (!runtime) throw new Error('el runtime aún no se inició');
  return runtime;
}
