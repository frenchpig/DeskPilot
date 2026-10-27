// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatEntry } from '../../lib/types.ts';
import { chatMarkdown, downloadText, exportFileName, saveExport } from './export.ts';

describe('guardar la exportación', () => {
  const ipc = (kind: 'tauri' | 'mock', call: (...a: unknown[]) => Promise<unknown>) => ({ kind, start: async () => () => undefined, call }) as never;

  it('en la app de escritorio usa el diálogo nativo y devuelve la ruta elegida', async () => {
    const call = vi.fn(async () => 'C:\\docs\\chat.md');
    expect(await saveExport(ipc('tauri', call), 'chat.md', '# hola')).toEqual({ via: 'native', path: 'C:\\docs\\chat.md' });
    expect(call).toHaveBeenCalledWith('export_save', { suggested_name: 'chat.md', content: '# hola' });
  });

  it('si se cierra el diálogo no se guarda nada y un fallo del núcleo se propaga', async () => {
    expect(await saveExport(ipc('tauri', async () => null), 'chat.md', 'x')).toEqual({ via: 'cancelled' });
    await expect(saveExport(ipc('tauri', async () => { throw new Error('disco lleno'); }), 'chat.md', 'x')).rejects.toThrow('disco lleno');
  });

  it('fuera de la app descarga el archivo', async () => {
    const create = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const call = vi.fn();
    expect(await saveExport(ipc('mock', call), 'chat.md', 'x')).toEqual({ via: 'download' });
    expect(call).not.toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    click.mockRestore();
  });
});

const entries: ChatEntry[] = [
  { sequence: 1, item: { User: 'hola' } },
  { sequence: 2, item: { Assistant: 'Respuesta **fiel**' } },
  { sequence: 3, item: { Tool: { id: 't', name: 'Bash', label: 'cargo test', kind: 'Shell', status: 'Done', detail: 'ok\n\nfin' } } },
  { sequence: 4, item: { Tool: { id: 't2', name: 'Edit', label: 'a.rs', kind: 'Edit', status: 'Failed', detail: '' } } },
  { sequence: 5, item: { Tool: { id: 't3', name: 'Agent', label: 'x', kind: 'Spawn', status: 'Running', detail: '' } } },
  { sequence: 6, item: { Note: 'línea 1\nlínea 2' } },
  { sequence: 7, item: { Error: 'falló\nmal' } },
];

describe('exportar a Markdown', () => {
  const md = chatMarkdown(entries, { title: 'proyecto · sesión', model: 'opus', cwd: '/p', truncated: false });

  it('lleva encabezado, mensajes, herramientas y avisos en orden', () => {
    expect(md.startsWith('# proyecto · sesión\n\n_Modelo: opus · carpeta: `/p`_\n\n')).toBe(true);
    expect(md).toContain('## ❯ Usuario\n\nhola\n\n');
    expect(md).toContain('## ◀ Asistente\n\nRespuesta **fiel**\n\n');
    expect(md).toContain('- `Bash` cargo test ✔\n  > ok\n  > fin\n');
    expect(md).toContain('- `Edit` a.rs ✗\n');
    expect(md).toContain('- `Agent` x …\n');
    expect(md).toContain('\n> línea 1\n> línea 2\n\n');
    expect(md).toContain('\n> **Error:** falló\n> mal\n\n');
    expect(md.indexOf('hola')).toBeLessThan(md.indexOf('Respuesta'));
  });

  it('avisa si faltan mensajes anteriores y omite el modelo si no se conoce', () => {
    const partial = chatMarkdown([], { title: 'T', model: '', cwd: '/p', truncated: true });
    expect(partial).toBe('# T\n\n> Hay mensajes anteriores que no estaban cargados y no se incluyen.\n\n');
  });
});

describe('nombre de archivo', () => {
  it('usa el pedido con extensión o chat-<epoch>.md', () => {
    expect(exportFileName('', 1700)).toBe('chat-1700.md');
    expect(exportFileName('   ', 1700)).toBe('chat-1700.md');
    expect(exportFileName('notas', 1)).toBe('notas.md');
    expect(exportFileName('notas.md', 1)).toBe('notas.md');
    expect(exportFileName('LEEME.TXT', 1)).toBe('LEEME.TXT');
  });

  it('nunca lleva separadores de ruta ni caracteres inválidos', () => {
    expect(exportFileName('../../etc/passwd', 1)).toBe('passwd.md');
    expect(exportFileName('C:\\temp\\a:b.md', 1)).toBe('a_b.md');
    expect(exportFileName('..oculto', 1)).toBe('oculto.md');
    expect(exportFileName('a<b>c|d?.md', 1)).toBe('a_b_c_d_.md');
    expect(exportFileName('...', 5)).toBe('chat-5.md');
  });
});

describe('descarga', () => {
  afterEach(() => vi.restoreAllMocks());

  it('crea un enlace temporal, lo pulsa y libera la URL', () => {
    vi.useFakeTimers();
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    downloadText('a.md', '# hola');
    expect(create).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[download]')).toBeNull();
    vi.advanceTimersByTime(10_000);
    expect(revoke).toHaveBeenCalledWith('blob:x');
    vi.useRealTimers();
  });
});
