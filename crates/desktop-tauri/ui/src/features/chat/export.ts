/** Exportar la conversación a Markdown (`src/export.rs::chat_markdown`). */
import { itemKind, type ChatEntry } from '../../lib/types.ts';

export interface ExportMeta {
  title: string;
  model: string;
  cwd: string;
  /** Hay mensajes anteriores que no se cargaron y no se incluyen. */
  truncated: boolean;
}

const quote = (text: string): string => text.replace(/\n/g, '\n> ');

/**
 * La conversación en Markdown: mensajes, respuestas, herramientas y avisos en orden.
 *
 * @param entries entradas del chat.
 * @param meta encabezado del documento.
 */
export function chatMarkdown(entries: readonly ChatEntry[], meta: ExportMeta): string {
  let out = `# ${meta.title}\n\n`;
  if (meta.model) out += `_Modelo: ${meta.model} · carpeta: \`${meta.cwd}\`_\n\n`;
  if (meta.truncated) out += '> Hay mensajes anteriores que no estaban cargados y no se incluyen.\n\n';
  for (const { item } of entries) {
    switch (itemKind(item)) {
      case 'User': out += `## ❯ Usuario\n\n${(item as { User: string }).User}\n\n`; break;
      case 'Assistant': out += `## ◀ Asistente\n\n${(item as { Assistant: string }).Assistant}\n\n`; break;
      case 'Tool': {
        const t = (item as { Tool: { name: string; label: string; status: string; detail: string } }).Tool;
        const mark = t.status === 'Done' ? '✔' : t.status === 'Failed' ? '✗' : '…';
        out += `- \`${t.name}\` ${t.label} ${mark}\n`;
        for (const line of t.detail.split('\n').filter((l) => l !== '')) out += `  > ${line}\n`;
        break;
      }
      case 'Note': out += `\n> ${quote((item as { Note: string }).Note)}\n\n`; break;
      case 'Error': out += `\n> **Error:** ${quote((item as { Error: string }).Error)}\n\n`; break;
    }
  }
  return out;
}

/**
 * Nombre de archivo de la exportación: el pedido (con `.md`) o `chat-<epoch>.md`.
 *
 * @param wanted nombre escrito por el usuario; puede ir vacío.
 * @param nowSecs reloj en segundos desde la época Unix.
 * @returns un nombre sin separadores de ruta ni caracteres de control.
 */
export function exportFileName(wanted: string, nowSecs: number): string {
  const base = wanted.trim().split(/[\\/]/).pop() ?? '';
  // Los caracteres de control no son válidos en nombres de archivo.
  const clean = base.replace(/[\u0000-\u001f<>:"|?*]/g, '_').replace(/^\.+/, '');
  if (!clean) return `chat-${nowSecs}.md`;
  return /\.(md|markdown|txt)$/i.test(clean) ? clean : `${clean}.md`;
}

/**
 * Descarga un texto como archivo. El navegador (o WebView2) pide dónde guardarlo.
 *
 * @param name nombre del archivo.
 * @param text contenido.
 */
export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
