import type { Command } from '../../lib/keys/registry.ts';
import { chat, palette, rt, sessions } from '../../lib/stores/index.ts';
import { soon } from '../../lib/stores/soon.ts';
import { itemKind } from '../../lib/types.ts';

/** Desplaza una región un 85 % de su alto (equivale a PgUp/PgDn). */
export function scrollPage(selector: string, direction: 1 | -1): void {
  const el = document.querySelector<HTMLElement>(selector);
  el?.scrollBy({ top: direction * el.clientHeight * 0.85 });
}

/** Texto de la última respuesta del agente en la sesión activa, o `null`. */
export function lastAssistantText(): string | null {
  const entries = chat.slice(sessions.activeId).entries;
  for (let i = entries.length - 1; i >= 0; i--) {
    const item = entries[i].item;
    if (itemKind(item) === 'Assistant') return (item as { Assistant: string }).Assistant;
  }
  return null;
}

async function copyLast(): Promise<void> {
  const text = lastAssistantText();
  if (text === null) {
    palette.say('Todavía no hay respuestas que copiar.');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    palette.say('Última respuesta copiada.');
  } catch {
    palette.say('No se pudo copiar al portapapeles.');
  }
}

/** Conversación: interrupción, permisos, modo, desplazamiento y copia. */
export function commands(): Command[] {
  return [
    { id: 'chat.interrupt', title: 'Interrumpir al agente', group: 'Chat', key: 'interrupt', run: () => void rt().actions.interrupt() },
    { id: 'chat.allow', title: 'Permitir la herramienta pendiente', group: 'Chat', key: 'perm_allow', run: () => void rt().actions.resolvePermission('allow') },
    { id: 'chat.deny', title: 'Denegar la herramienta pendiente', group: 'Chat', key: 'perm_deny', run: () => void rt().actions.resolvePermission('deny') },
    { id: 'chat.mode', title: 'Cambiar el modo de permisos', group: 'Chat', key: 'perm_mode', run: () => void rt().actions.cyclePermissionMode() },
    { id: 'chat.restart', title: 'Reiniciar la sesión', group: 'Chat', key: 'restart', run: () => void rt().actions.restart() },
    { id: 'chat.compact', title: 'Compactar el contexto', group: 'Chat', run: () => void rt().actions.compact() },
    { id: 'chat.copy', title: 'Copiar la última respuesta', group: 'Chat', key: 'copy_last', run: () => void copyLast() },
    { id: 'chat.up', title: 'Subir una página en el chat', group: 'Chat', key: 'chat_up', run: () => scrollPage('.vlist', -1) },
    { id: 'chat.down', title: 'Bajar una página en el chat', group: 'Chat', key: 'chat_down', run: () => scrollPage('.vlist', 1) },
    { id: 'chat.layout', title: 'Cambiar la disposición del chat', group: 'Chat', key: 'chat_mode', run: soon('Disposición del chat', '5') },
    { id: 'chat.model', title: 'Cambiar de modelo', group: 'Chat', key: 'model', run: soon('Selector de modelo', '5') },
    { id: 'chat.search', title: 'Buscar en la conversación', group: 'Chat', key: 'search', run: soon('Búsqueda en el chat', '5') },
    { id: 'chat.select', title: 'Modo de selección', group: 'Chat', key: 'select_mode', run: soon('Modo de selección', '5') },
    { id: 'chat.paste', title: 'Pegar imagen del portapapeles', group: 'Chat', key: 'paste_image', run: soon('Adjuntar imágenes', '5') },
    { id: 'chat.rename', title: 'Renombrar la pestaña activa', group: 'Chat', key: 'rename_session', run: soon('Renombrar sesión', '5') },
  ];
}
