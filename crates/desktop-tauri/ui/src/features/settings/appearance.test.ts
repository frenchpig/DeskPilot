import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APPEARANCE_DEFAULTS, APPEARANCE_FORMAT, APPEARANCE_KEY, MAX_IMPORT_BYTES, SIZES, exportAppearance, importAppearance, parseSize, sameAppearance, type Appearance,
} from './appearance.ts';
import { SizePref } from './appearance.svelte.ts';

const CURRENT: Appearance = { skin: 'tui', motion: 'subtle', size: 'lg', mascot: 'robot' };

describe('exportar e importar la apariencia', () => {
  it('lo exportado se importa igual (ida y vuelta)', () => {
    const text = exportAppearance(CURRENT);
    expect(text.endsWith('\n')).toBe(true);
    expect(JSON.parse(text)).toEqual({ format: APPEARANCE_FORMAT, version: 1, ...CURRENT });
    expect(importAppearance(text, APPEARANCE_DEFAULTS)).toEqual({ ok: true, value: CURRENT, changed: ['skin', 'motion', 'size', 'mascot'] });
  });

  it('los campos ausentes conservan lo vigente y solo se listan los que cambian', () => {
    const text = JSON.stringify({ format: APPEARANCE_FORMAT, version: 1, skin: 'aero' });
    expect(importAppearance(text, CURRENT)).toEqual({ ok: true, value: { ...CURRENT, skin: 'aero', mascot: 'drop' }, changed: ['skin', 'mascot'] });
    const same = JSON.stringify({ format: APPEARANCE_FORMAT, version: 1, skin: 'tui' });
    expect(importAppearance(same, CURRENT)).toMatchObject({ ok: true, changed: [] });
  });

  it('un mascot de otra piel (JSON v1) se ignora; uno desconocido se rechaza', () => {
    expect(importAppearance(JSON.stringify({ format: APPEARANCE_FORMAT, version: 1, mascot: 'drop' }), CURRENT)).toEqual({
      ok: true, value: CURRENT, changed: [],
    });
    expect(importAppearance(JSON.stringify({ format: APPEARANCE_FORMAT, version: 1, skin: 'aero', mascot: 'clip' }), CURRENT)).toEqual({
      ok: true, value: { ...CURRENT, skin: 'aero', mascot: 'clip' }, changed: ['skin', 'mascot'],
    });
  });

  it('rechaza lo que no es JSON, no es objeto o no es de esta app', () => {
    expect(importAppearance('no json', CURRENT)).toEqual({ ok: false, error: 'No es un JSON válido.' });
    expect(importAppearance('[]', CURRENT)).toEqual({ ok: false, error: 'El JSON debe ser un objeto.' });
    expect(importAppearance('null', CURRENT)).toEqual({ ok: false, error: 'El JSON debe ser un objeto.' });
    expect(importAppearance('{"skin":"crt"}', CURRENT)).toMatchObject({ ok: false, error: expect.stringContaining('No es un archivo de apariencia') });
    expect(importAppearance(JSON.stringify({ format: APPEARANCE_FORMAT, version: 2 }), CURRENT)).toEqual({ ok: false, error: 'Versión no compatible: 2.' });
  });

  it('un valor inválido rechaza todo sin aplicar nada a medias', () => {
    const text = JSON.stringify({ format: APPEARANCE_FORMAT, version: 1, skin: 'aero', motion: 'turbo' });
    const result = importAppearance(text, CURRENT);
    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.error).toContain('«motion»');
    expect(importAppearance(JSON.stringify({ format: APPEARANCE_FORMAT, version: 1, size: 3 }), CURRENT)).toMatchObject({ ok: false });
    expect(importAppearance(JSON.stringify({ format: APPEARANCE_FORMAT, version: 1, mascot: 'dragon' }), CURRENT)).toMatchObject({ ok: false, error: expect.stringContaining('«mascot»') });
  });

  it('rechaza un archivo demasiado grande', () => {
    const big = JSON.stringify({ format: APPEARANCE_FORMAT, version: 1, nota: 'x'.repeat(MAX_IMPORT_BYTES) });
    expect(importAppearance(big, CURRENT)).toMatchObject({ ok: false, error: expect.stringContaining('KiB') });
  });

  it('compara preferencias y valida tamaños', () => {
    expect(sameAppearance(CURRENT, { ...CURRENT })).toBe(true);
    expect(sameAppearance(CURRENT, { ...CURRENT, size: 'xl' })).toBe(false);
    expect(sameAppearance(CURRENT, { ...CURRENT, mascot: 'owl' })).toBe(false);
    expect(parseSize('lg')).toBe('lg');
    expect(parseSize('enorme')).toBe('md');
    expect(parseSize(undefined, 'sm')).toBe('sm');
    expect(SIZES).toEqual(['sm', 'md', 'lg', 'xl']);
  });
});

describe('SizePref', () => {
  const dataset: Record<string, string> = {};

  afterEach(() => vi.unstubAllGlobals());

  function memory(initial: Record<string, string> = {}) {
    const data = { ...initial };
    return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
  }

  it('lee el tamaño guardado, lo aplica a <html> y lo guarda al cambiar', () => {
    vi.stubGlobal('document', { documentElement: { dataset } });
    const storage = memory({ [APPEARANCE_KEY]: JSON.stringify({ size: 'xl' }) });
    const pref = new SizePref();
    pref.init('', storage);
    expect(pref.size).toBe('xl');
    expect(dataset.size).toBe('xl');
    pref.set('sm');
    expect(dataset.size).toBe('sm');
    expect(JSON.parse(storage.data[APPEARANCE_KEY])).toEqual({ size: 'sm' });
  });

  it('?size= manda sobre lo guardado y no se persiste', () => {
    vi.stubGlobal('document', { documentElement: { dataset } });
    const storage = memory({ [APPEARANCE_KEY]: JSON.stringify({ size: 'sm' }) });
    const pref = new SizePref();
    pref.init('?size=lg', storage);
    expect(pref.size).toBe('lg');
    pref.set('xl');
    expect(storage.data[APPEARANCE_KEY]).toBe(JSON.stringify({ size: 'sm' }));
  });

  it('un valor guardado corrupto o un almacenamiento que falla no rompen', () => {
    vi.stubGlobal('document', { documentElement: { dataset } });
    const pref = new SizePref();
    pref.init('', memory({ [APPEARANCE_KEY]: '{no json' }));
    expect(pref.size).toBe('md');
    const failing = { getItem: () => null, setItem: () => { throw new Error('lleno'); } };
    pref.init('', failing);
    expect(() => pref.set('lg')).not.toThrow();
    expect(pref.size).toBe('lg');
  });

  it('sin almacenamiento ni documento funciona con el valor por defecto', () => {
    const pref = new SizePref();
    pref.init('', undefined);
    expect(pref.size).toBe('md');
    expect(() => pref.set('lg')).not.toThrow();
  });
});
