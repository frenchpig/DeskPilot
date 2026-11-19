import { describe, expect, it } from 'vitest';
import type { ToolDetail } from '../../lib/types.ts';
import { bytesText, detailSections, truncationNote } from './tool-detail-view.ts';

const detail = (input: unknown, output: string, extra: Partial<ToolDetail> = {}): ToolDetail => ({
  id: 'x', name: 'x', input: typeof input === 'string' ? input : JSON.stringify(input), output, input_bytes: 10, output_bytes: 10, truncated: false, ...extra,
});

describe('secciones del detalle', () => {
  it('Bash: comando y salida; la salida solo es error si falló', () => {
    const d = detail({ command: 'cargo test' }, 'ok');
    expect(detailSections('Bash', 'Done', d)).toEqual([
      { type: 'text', title: 'Entrada', text: 'cargo test', empty: false, danger: false },
      { type: 'text', title: 'Salida', text: 'ok', empty: false, danger: false },
    ]);
    expect(detailSections('Bash', 'Failed', d)[1]).toMatchObject({ danger: true });
  });

  it('Edit: diff de la ruta; la salida solo si falló', () => {
    const d = detail({ file_path: 'a.rs', old_string: 'uno', new_string: 'dos' }, 'updated');
    const [section, ...rest] = detailSections('Edit', 'Done', d);
    expect(section).toMatchObject({ type: 'diff', file: 'a.rs', add: 1, del: 1 });
    expect(rest).toEqual([]);
    expect(detailSections('Edit', 'Failed', d)).toHaveLength(2);
  });

  it('Write muestra el contenido como añadido y MultiEdit un diff por edición', () => {
    expect(detailSections('Write', 'Done', detail({ file_path: 'n.txt', content: 'a\nb' }, ''))[0]).toMatchObject({ add: 2, del: 0 });
    expect(detailSections('MultiEdit', 'Done', detail({ file_path: 'm', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'd' }] }, ''))).toHaveLength(2);
  });

  it('AskUserQuestion: pregunta con opciones y respuesta', () => {
    const d = detail({ questions: [{ header: 'Backoff', question: '¿Cuál?', options: [{ label: 'A' }, { label: 'B' }] }] }, 'Elegiste A');
    const [q, a] = detailSections('AskUserQuestion', 'Done', d);
    expect(q).toMatchObject({ title: 'Pregunta', text: 'Backoff: ¿Cuál?\n  · A\n  · B' });
    expect(a).toMatchObject({ title: 'Respuesta', text: 'Elegiste A' });
  });

  it('entrada recortada (JSON inválido) se muestra tal cual; en curso no hay salida', () => {
    const sections = detailSections('Skill', 'Running', detail('{"skill": "comm', ''));
    expect(sections).toEqual([{ type: 'text', title: 'Entrada', text: '{"skill": "comm', empty: false, danger: false }]);
  });

  it('salida vacía de una herramienta terminada se marca vacía', () => {
    expect(detailSections('Bash', 'Done', detail({ command: 'true' }, ''))[1]).toMatchObject({ title: 'Salida', empty: true });
  });
});

describe('recorte', () => {
  it('tamaños legibles y aviso solo si se recortó', () => {
    expect([bytesText(500), bytesText(2048), bytesText(31_744), bytesText(3 * 1024 * 1024)]).toEqual(['500 B', '2,0 KB', '31,0 KB', '3,0 MB']);
    expect(truncationNote(detail({}, ''))).toBeNull();
    expect(truncationNote(detail({}, '', { truncated: true, input_bytes: 5000, output_bytes: 31_744 }))).toBe('recortado · tamaño original: entrada 4,9 KB · salida 31,0 KB');
  });
});
