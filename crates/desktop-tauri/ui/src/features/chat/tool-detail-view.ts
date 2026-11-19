/** Del detalle bruto de una herramienta (`ToolDetail`) a las secciones que pinta la fila expandida. */
import type { ToolDetail, ToolStatus } from '../../lib/types.ts';
import { counts, lineDiff, type DiffLine } from './diff.ts';

export type SectionTitle = 'Entrada' | 'Salida' | 'Pregunta' | 'Respuesta';

/** Sección de texto (comando, JSON, salida) o de diff. */
export type Section =
  | { type: 'text'; title: SectionTitle; text: string; /** Sin contenido: se pinta «Sin salida». */ empty: boolean; /** Es un error de la herramienta. */ danger: boolean }
  | { type: 'diff'; title: SectionTitle; file: string; lines: DiffLine[]; add: number; del: number };

const EDITS = new Set(['Edit', 'MultiEdit', 'Write']);
const KB = 1024;

/**
 * Tamaño legible de un recorte («812 B», «12,4 KB», «1,2 MB»).
 *
 * @param bytes tamaño en bytes.
 */
export function bytesText(bytes: number): string {
  if (bytes < KB) return `${bytes} B`;
  const scaled = bytes < KB * KB ? bytes / KB : bytes / (KB * KB);
  return `${scaled.toFixed(1).replace('.', ',')} ${bytes < KB * KB ? 'KB' : 'MB'}`;
}

/** Aviso de recorte («recortado · tamaño original: entrada 5,1 KB · salida 31,0 KB»), o `null` si no se recortó nada. */
export function truncationNote(d: ToolDetail): string | null {
  if (!d.truncated) return null;
  return `recortado · tamaño original: entrada ${bytesText(d.input_bytes)} · salida ${bytesText(d.output_bytes)}`;
}

/** JSON del `input`; si está recortado (JSON inválido) o no es un objeto, `null`. */
function parseInput(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

function text(title: SectionTitle, body: string, danger = false): Section {
  return { type: 'text', title, text: body, empty: body.trim() === '', danger };
}

function diffSection(file: string, old: string, next: string): Section {
  const lines = lineDiff(old, next);
  return { type: 'diff', title: 'Entrada', file, lines, ...counts(lines) };
}

/** Ediciones del `input` de Edit, MultiEdit o Write como diffs; `null` si el input no se pudo leer. */
function editSections(input: Record<string, unknown> | null): Section[] | null {
  if (!input) return null;
  const file = str(input.file_path);
  if (typeof input.content === 'string') return [diffSection(file, '', input.content)];
  const edits = Array.isArray(input.edits) ? (input.edits as Record<string, unknown>[]) : [input];
  const found = edits.filter((e) => typeof e.new_string === 'string' || typeof e.old_string === 'string');
  return found.length > 0 ? found.map((e) => diffSection(file, str(e.old_string), str(e.new_string))) : null;
}

/** Pregunta(s) de AskUserQuestion como texto: «Encabezado: pregunta» y sus opciones. */
function questionText(input: Record<string, unknown> | null): string {
  const list = Array.isArray(input?.questions) ? (input.questions as Record<string, unknown>[]) : [];
  return list
    .map((q) => {
      const options = Array.isArray(q.options) ? (q.options as Record<string, unknown>[]).map((o) => `  · ${str(o.label)}`) : [];
      const head = str(q.header);
      return [`${head ? `${head}: ` : ''}${str(q.question)}`, ...options].join('\n');
    })
    .join('\n\n');
}

/** Entrada en texto: el comando de Bash, o el JSON tal cual. */
function inputText(name: string, input: Record<string, unknown> | null, raw: string): string {
  if (name === 'Bash' && input && typeof input.command === 'string') return input.command;
  return raw;
}

/**
 * Secciones de la fila expandida de una herramienta.
 *
 * Bash = comando + salida; Edit/MultiEdit/Write = diff; AskUserQuestion = pregunta + respuesta; el resto, entrada + salida.
 * La salida solo se marca como error si la herramienta falló.
 *
 * @param name nombre de la herramienta.
 * @param status estado de la herramienta.
 * @param d detalle recibido del servicio.
 */
export function detailSections(name: string, status: ToolStatus, d: ToolDetail): Section[] {
  const failed = status === 'Failed';
  const input = parseInput(d.input);
  if (name === 'AskUserQuestion') {
    const asked = questionText(input);
    return [text('Pregunta', asked === '' ? d.input : asked), ...(status === 'Running' ? [] : [text('Respuesta', d.output, failed)])];
  }
  const edits = EDITS.has(name) ? editSections(input) : null;
  if (edits) return failed ? [...edits, text('Salida', d.output, true)] : edits;
  const sections = [text('Entrada', inputText(name, input, d.input))];
  if (status !== 'Running') sections.push(text('Salida', d.output, failed));
  return sections.filter((s) => s.type !== 'text' || !s.empty || s.title === 'Salida');
}
