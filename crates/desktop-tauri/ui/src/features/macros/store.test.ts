import { describe, expect, it } from 'vitest';
import { DEFAULT_MACROS } from './defaults.ts';
import type { Macro } from './model.ts';
import { loadMacros, MACROS_KEY, MACROS_VERSION, parseMacro, saveMacros } from './storage.ts';
import { MacroStore } from './store.svelte.ts';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

const custom: Macro = { id: 'mia', name: 'Mía', description: '', mode: 'send', prompt: 'hola {proyecto}', fields: [], steps: [], origin: 'custom' };

describe('almacenamiento de macros propias', () => {
  it('guarda y recupera dentro de un sobre con versión', () => {
    const storage = new MemoryStorage();
    expect(saveMacros([custom], storage)).toBe(true);
    expect(JSON.parse(storage.data.get(MACROS_KEY) as string)).toMatchObject({ v: MACROS_VERSION });
    expect(loadMacros(storage)).toEqual([custom]);
  });

  it('descarta JSON roto, otra versión y macros inválidas o repetidas', () => {
    const storage = new MemoryStorage();
    storage.setItem(MACROS_KEY, '{no json');
    expect(loadMacros(storage)).toEqual([]);
    storage.setItem(MACROS_KEY, JSON.stringify({ v: 99, data: [custom] }));
    expect(loadMacros(storage)).toEqual([]);
    const bad = { ...custom, id: 'mala', prompt: 'hola {nadie}' };
    storage.setItem(MACROS_KEY, JSON.stringify({ v: MACROS_VERSION, data: [bad, custom, custom, 5, { ...custom, id: 'x', steps: [{ kind: 'otro' }] }] }));
    expect(loadMacros(storage).map((m) => m.id)).toEqual(['mia']);
  });

  it('fuerza origin custom al leer', () => {
    expect(parseMacro({ ...custom, origin: 'default' })?.origin).toBe('custom');
  });

  it('sin almacenamiento no falla', () => {
    expect(loadMacros(null)).toEqual([]);
    expect(saveMacros([custom], null)).toBe(false);
  });
});

describe('MacroStore', () => {
  it('lista las predefinidas y las propias nuevas después', () => {
    const store = new MacroStore(new MemoryStorage());
    expect(store.list.map((m) => m.id)).toEqual(DEFAULT_MACROS.map((m) => m.id));
    expect(store.save(custom)).toEqual([]);
    expect(store.list.at(-1)?.id).toBe('mia');
  });

  it('editar una predefinida la reemplaza como propia y borrarla restaura la original', () => {
    const storage = new MemoryStorage();
    const store = new MacroStore(storage);
    const original = store.get('compactar') as Macro;
    expect(store.save({ ...original, name: 'Compactar ya' })).toEqual([]);
    expect(store.get('compactar')).toMatchObject({ name: 'Compactar ya', origin: 'custom' });
    expect(store.isEdited('compactar')).toBe(true);
    expect(new MacroStore(storage).get('compactar')?.name).toBe('Compactar ya');
    expect(store.remove('compactar')).toBe(true);
    expect(store.get('compactar')).toEqual(original);
    expect(store.remove('compactar')).toBe(false);
  });

  it('no guarda una macro inválida y devuelve los problemas', () => {
    const store = new MacroStore(new MemoryStorage());
    const issues = store.save({ ...custom, prompt: '{desconocida}' });
    expect(issues[0].message).toContain('{desconocida}');
    expect(store.get('mia')).toBeUndefined();
  });

  it('run ejecuta por id y avisa si no existe', async () => {
    const store = new MacroStore(new MemoryStorage());
    const host = { context: () => ({ session: 's', agent: null, proyecto: 'p', rama: 'r', seleccion: '', archivos: [] }) } as never;
    expect(await store.run('no-existe', host)).toMatchObject({ status: 'failed', error: expect.stringContaining('no-existe') });
  });
});
