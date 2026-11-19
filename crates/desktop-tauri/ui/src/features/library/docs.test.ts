import { describe, expect, it, vi } from 'vitest';
import type { LibraryEntry } from '../../lib/ipc/types.ts';
import { IpcError, type IpcClient } from '../../lib/ipc/client.ts';
import { firstHeading, fold, formatAge, GRAPH_GROUP, GRAPH_REPORT, groupDocs, groupLabel, hasGraph, openGraph, searchEntries, sortDocs } from './docs.ts';

const doc = (path: string, title: string, extra: Partial<LibraryEntry> = {}): LibraryEntry => ({ path, title, modified: 0, ...extra });

const DOCS = [
  doc('docs/misiones/flujo.md', 'Flujo de misiones', { group: 'misiones', order: 2, description: 'Cómo avanza una misión' }),
  doc('docs/uso.md', 'Uso', { order: 3 }),
  doc('README.md', 'DeskPilot'),
  doc('docs/misiones/equipos.md', 'Equipos', { group: 'misiones', order: 1 }),
  doc('docs/arquitectura.md', 'Arquitectura', { order: 1, description: 'Servicio, puente y escritorio' }),
  doc('docs/notas.md', 'Notas'),
];

describe('documentos', () => {
  it('ordena README primero y luego carpeta, order y ruta, con los sin order al final', () => {
    expect(sortDocs(DOCS).map((d) => d.path)).toEqual([
      'README.md', 'docs/arquitectura.md', 'docs/uso.md', 'docs/notas.md', 'docs/misiones/equipos.md', 'docs/misiones/flujo.md',
    ]);
  });

  it('no modifica la lista de entrada', () => {
    const copy = [...DOCS];
    sortDocs(DOCS);
    expect(DOCS).toEqual(copy);
  });

  it('agrupa por carpeta en orden de aparición', () => {
    const groups = groupDocs(sortDocs(DOCS));
    expect(groups.map((g) => g.name)).toEqual(['', 'misiones']);
    expect(groups[0].entries).toHaveLength(4);
    expect(groupDocs([])).toEqual([]);
  });

  it('nombra la carpeta raíz como General', () => {
    expect(groupLabel('')).toBe('General');
    expect(groupLabel('misiones')).toBe('misiones');
  });

  it('busca por título, descripción, carpeta y ruta sin tildes ni mayúsculas', () => {
    expect(searchEntries(DOCS, 'MISION').map((d) => d.path)).toEqual(['docs/misiones/flujo.md', 'docs/misiones/equipos.md']);
    expect(searchEntries(DOCS, 'como avanza').map((d) => d.path)).toEqual(['docs/misiones/flujo.md']);
    expect(searchEntries(DOCS, 'puente escritorio').map((d) => d.path)).toEqual(['docs/arquitectura.md']);
    expect(searchEntries(DOCS, 'zzz')).toEqual([]);
  });

  it('pone primero los aciertos en el título', () => {
    const list = [doc('docs/a.md', 'Otra cosa', { description: 'habla de uso' }), doc('docs/b.md', 'Uso')];
    expect(searchEntries(list, 'uso').map((d) => d.path)).toEqual(['docs/b.md', 'docs/a.md']);
  });

  it('una consulta vacía devuelve todo sin reordenar', () => {
    expect(searchEntries(DOCS, '  ')).toEqual(DOCS);
  });

  it('fold quita diacríticos', () => {
    expect(fold('Cómo ÁÉÍÓÚ ñ')).toBe('como aeiou n');
  });

  it('formatAge da la antigüedad en min, h y d, y nada sin fecha', () => {
    expect(formatAge(1_000, 1_030)).toBe('ahora');
    expect(formatAge(1_000, 1_000 + 5 * 60)).toBe('hace 5 min');
    expect(formatAge(1_000, 1_000 + 2 * 3_600 + 10)).toBe('hace 2 h');
    expect(formatAge(1_000, 1_000 + 3 * 86_400)).toBe('hace 3 d');
    expect(formatAge(2_000, 1_000)).toBe('ahora');
    expect(formatAge(0, 1_000)).toBe('');
    expect(formatAge(Number.NaN, 1_000)).toBe('');
  });

  it('firstHeading devuelve el primer encabezado de cualquier nivel', () => {
    expect(firstHeading('texto\n\n## Plan de migración  \n# Otro')).toBe('Plan de migración');
    expect(firstHeading('sin encabezados\n#hashtag')).toBeNull();
    expect(firstHeading('')).toBeNull();
  });

  it('detecta el grafo de graphify por su reporte y le da nombre a su grupo', () => {
    expect(hasGraph(DOCS)).toBe(false);
    expect(hasGraph([...DOCS, doc(GRAPH_REPORT, 'Graph Report', { group: GRAPH_GROUP })])).toBe(true);
    expect(groupLabel(GRAPH_GROUP)).toBe('Grafo de código');
  });

  it('openGraph devuelve la ruta abierta o el mensaje del servicio', async () => {
    const call = vi.fn().mockResolvedValueOnce('/tmp/p-graph.html').mockRejectedValueOnce(new IpcError('not_found', 'archivo no encontrado'));
    const ipc = { call } as unknown as IpcClient;
    await expect(openGraph(ipc, '/w/p')).resolves.toEqual({ ok: true, path: '/tmp/p-graph.html' });
    await expect(openGraph(ipc, null)).resolves.toEqual({ ok: false, message: 'archivo no encontrado' });
    expect(call).toHaveBeenNthCalledWith(1, 'graph_open', { cwd: '/w/p' });
    expect(call).toHaveBeenNthCalledWith(2, 'graph_open', { cwd: null });
  });
});
