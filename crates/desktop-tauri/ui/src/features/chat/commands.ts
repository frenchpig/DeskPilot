import type { Command } from '../../lib/keys/registry.ts';
import { chat, interactions, palette, sessions } from '../../lib/stores/index.ts';
import { itemKind } from '../../lib/types.ts';
import { cancelQuestions, compactSession, cycleModel, cyclePermission, interruptSession, resolvePermission, restartSession } from './actions.ts';
import { pasteClipboardImage } from './attach-input.ts';
import { extras } from './extras.svelte.ts';
import { offeredModes, permissionView } from './interactions.ts';
import { search } from './search.svelte.ts';
import { terminal } from './terminal.svelte.ts';
import { chatView } from './view.svelte.ts';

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

async function copyText(text: string, done: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    palette.say(done);
  } catch {
    palette.say('No se pudo copiar al portapapeles.');
  }
}

async function copyLast(): Promise<void> {
  const text = lastAssistantText();
  if (text === null) {
    palette.say('Todavía no hay respuestas que copiar.');
    return;
  }
  await copyText(text, 'Última respuesta copiada.');
}

/** Texto que el usuario tiene seleccionado en la página (también dentro de un campo), si lo hay. */
export function selectedText(): string {
  const field = document.activeElement;
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
    const { selectionStart: a, selectionEnd: b } = field;
    return a !== null && b !== null && a !== b ? field.value.slice(a, b) : '';
  }
  return window.getSelection()?.toString() ?? '';
}

/** Ctrl+C copia si hay texto seleccionado (como en cualquier aplicación); si no, interrumpe al agente (como la TUI). */
function interruptOrCopy(): void {
  if (terminal.consumeInterrupt()) return;
  const text = selectedText();
  if (text) void copyText(text, 'Selección copiada.');
  else void interruptSession();
}

/** Aprueba lo pendiente: un permiso se permite; un plan se aprueba en el modo configurado. */
function allowPending(): boolean {
  const id = sessions.activeId;
  const head = interactions.head(id);
  if (!id || !head || head.kind === 'question') return false;
  const view = permissionView(head);
  if (head.kind === 'plan') {
    const mode = view.approveMode ?? offeredModes(extras.of(id).permissionModes)[0];
    if (!mode || sessions.active?.agent === 'cursor') return false;
    void resolvePermission(head, { kind: 'plan', mode });
  } else {
    void resolvePermission(head, { kind: 'allow' });
  }
  return true;
}

/** Deniega lo pendiente; una pregunta se cancela. */
function denyPending(): boolean {
  const head = interactions.head(sessions.activeId);
  if (!head) return false;
  if (head.kind === 'question') void cancelQuestions(head);
  else void resolvePermission(head, { kind: 'deny' });
  return true;
}

/** Conversación: interrupción, permisos, modo, modelo, búsqueda, selección, adjuntos y copia. */
export function commands(): Command[] {
  return [
    { id: 'chat.interrupt', title: 'Interrumpir al agente (o copiar la selección)', group: 'Chat', key: 'interrupt', run: interruptOrCopy },
    { id: 'chat.allow', title: 'Permitir lo pendiente (herramienta o plan)', group: 'Chat', key: 'perm_allow', run: allowPending },
    { id: 'chat.deny', title: 'Denegar lo pendiente', group: 'Chat', key: 'perm_deny', run: denyPending },
    { id: 'chat.mode', title: 'Cambiar el modo de permisos', group: 'Chat', key: 'perm_mode', run: () => void cyclePermission() },
    { id: 'chat.restart', title: 'Reiniciar la sesión', group: 'Chat', key: 'restart', run: () => void restartSession() },
    { id: 'chat.compact', title: 'Compactar el contexto', group: 'Chat', run: () => void compactSession() },
    { id: 'chat.copy', title: 'Copiar la última respuesta', group: 'Chat', key: 'copy_last', run: () => void copyLast() },
    { id: 'chat.up', title: 'Subir una página en el chat', group: 'Chat', key: 'chat_up', run: () => scrollPage('.vlist', -1) },
    { id: 'chat.down', title: 'Bajar una página en el chat', group: 'Chat', key: 'chat_down', run: () => scrollPage('.vlist', 1) },
    { id: 'chat.layout', title: 'Cambiar la disposición del chat', group: 'Chat', key: 'chat_mode', run: () => chatView.cycleLayout() },
    { id: 'chat.model', title: 'Cambiar de modelo', group: 'Chat', key: 'model', run: () => void cycleModel() },
    { id: 'chat.search', title: 'Buscar en la conversación', group: 'Chat', key: 'search', run: () => {
      if (!sessions.activeId) return false;
      search.toggle();
    } },
    { id: 'chat.select', title: 'Modo de selección de mensajes', group: 'Chat', key: 'select_mode', run: () => {
      if (!sessions.activeId) return false;
      chatView.toggleSelecting();
    } },
    { id: 'chat.paste', title: 'Pegar imagen del portapapeles', group: 'Chat', key: 'paste_image', run: () => void pasteClipboardImage() },
    { id: 'chat.export', title: 'Exportar la conversación a Markdown', group: 'Chat', run: () => {
      if (!sessions.activeId) return false;
      chatView.exportOpen = true;
    } },
    { id: 'chat.terminal', title: 'Abrir o cerrar la terminal', group: 'Chat', run: () => {
      if (!sessions.activeId) return false;
      terminal.toggle();
    } },
  ];
}
