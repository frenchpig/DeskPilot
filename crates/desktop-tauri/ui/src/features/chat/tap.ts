import type { IpcTap } from '../shell/boot.ts';
import { extras } from './extras.svelte.ts';

/** Alimenta `extras` con los `panels` sin procesar que pasan por el canal y por `sessions_snapshot`. */
export const tap: IpcTap = {
  message(msg) {
    if (msg.type === 'delta' && msg.data.snapshot.panels !== undefined) extras.ingest(msg.data.session, msg.data.snapshot.panels);
    else if (msg.type === 'panels') extras.ingest(msg.data.session, msg.data.panels);
    else if (msg.type === 'resync') extras.drop(msg.data.session);
  },
  result(cmd, args, result) {
    if (cmd !== 'sessions_snapshot') return;
    const session = (args as { session?: string } | undefined)?.session;
    const panels = (result as { panels?: unknown } | undefined)?.panels;
    if (session && panels !== undefined) extras.ingest(session, panels);
  },
};
