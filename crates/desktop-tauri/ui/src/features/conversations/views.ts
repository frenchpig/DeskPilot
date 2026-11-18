/** Registra el catálogo de conversaciones en el shell; no inicia procesos de agentes. */
import Chats from 'phosphor-svelte/lib/Chats';
import type { ViewDef } from '../shell/registry.ts';

export const views: ViewDef[] = [{ id: 'conversations', title: 'Conversaciones', short: 'Historial',order: 15, icon: Chats, load: () => import('./ConversationsView.svelte') }];
