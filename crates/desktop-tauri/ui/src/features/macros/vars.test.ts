import { describe, expect, it } from 'vitest';
import { formatFiles, interpolate, MacroVarError, mentionsIn, valuesFrom, varsIn } from './vars.ts';

const ctx = { proyecto: 'demo', rama: 'feat/x', seleccion: 'let a = 1;', archivos: ['src/a.ts', 'mi carpeta/b.ts'] };

describe('interpolación de variables', () => {
  it('sustituye las cuatro variables de la app', () => {
    const values = valuesFrom(ctx);
    expect(interpolate('{proyecto} @ {rama}', values)).toBe('demo @ feat/x');
    expect(interpolate('sel: {selección}', values)).toBe('sel: let a = 1;');
    expect(interpolate('ver {archivos@}', values)).toBe('ver @src/a.ts @"mi carpeta/b.ts"');
  });

  it('repite una variable y deja el texto sin variables igual', () => {
    expect(interpolate('{proyecto}/{proyecto}', valuesFrom(ctx))).toBe('demo/demo');
    expect(interpolate('sin variables { con espacios }', valuesFrom(ctx))).toBe('sin variables { con espacios }');
  });

  it('{{ y }} escriben llaves literales', () => {
    expect(interpolate('{{proyecto}} es {proyecto}', valuesFrom(ctx))).toBe('{proyecto} es demo');
  });

  it('una variable desconocida es un error explícito', () => {
    expect(() => interpolate('hola {nombre}', valuesFrom(ctx))).toThrow(MacroVarError);
    try {
      interpolate('hola {nombre}', valuesFrom(ctx));
    } catch (e) {
      expect(e).toMatchObject({ code: 'unknown', variable: 'nombre' });
      expect((e as Error).message).toContain('{nombre}');
    }
  });

  it('una variable sin valor es un error explícito, no una cadena vacía', () => {
    const values = valuesFrom({ ...ctx, seleccion: '  ', archivos: [] });
    expect(() => interpolate('{selección}', values)).toThrow(/no tiene valor/);
    expect(() => interpolate('{archivos@}', values)).toThrow(MacroVarError);
  });

  it('los datos del formulario añaden variables pero no pisan las de la app', () => {
    const values = valuesFrom(ctx, { objetivo: 'migrar', proyecto: 'otro' });
    expect(interpolate('{objetivo} en {proyecto}', values)).toBe('migrar en demo');
  });
});

describe('detección de variables y menciones', () => {
  it('varsIn lista las variables sin repetir y sin contar llaves escapadas', () => {
    expect(varsIn('{a} {b} {a} {{c}} {d e}')).toEqual(['a', 'b']);
  });

  it('formatFiles usa la sintaxis de menciones del compositor', () => {
    expect(formatFiles([])).toBe('');
    expect(formatFiles(['a b.ts'])).toBe('@"a b.ts"');
  });

  it('mentionsIn extrae @archivo y @"con espacios", ignora correos y repetidos', () => {
    expect(mentionsIn('mira @src/a.ts y @"mi carpeta/b.ts", escribe a pepe@mail.com; @src/a.ts')).toEqual(['src/a.ts', 'mi carpeta/b.ts']);
    expect(mentionsIn('nada')).toEqual([]);
  });
});
