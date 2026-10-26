import { describe, expect, it } from 'vitest';
import type { ViewDef } from './registry.ts';
import { allViews, assertView, collectViews, findView, parseViewId, toViewDef } from './registry.ts';

const stub = (id: string, extra: Partial<ViewDef> = {}): ViewDef => ({ id, title: id.toUpperCase(), load: async () => ({ default: (() => null) as never }), ...extra });

describe('registro de vistas', () => {
  it('incluye las de serie ordenadas', () => {
    // Las de serie más las que aportan las features (misiones, ajustes, instalación), en el orden conocido de la navegación.
    expect(allViews().map((v) => v.id)).toEqual(['chat', 'conversations', 'usage', 'missions', 'docs', 'settings', 'appearance', 'startup']);
    expect(allViews().filter((v) => v.nav === false).map((v) => v.id)).toEqual(['startup']);
    expect(findView('chat')?.sideLoad).toBeTypeOf('function');
    expect(findView('nada')).toBeUndefined();
  });

  it('las features añaden vistas y sustituyen las de serie con el mismo id', () => {
    const feature = { views: () => [stub('misiones', { order: 25 }), stub('usage', { title: 'Mi uso' })] };
    const out = collectViews({ '/src/features/missions/views.ts': feature }, [stub('chat', { order: 10 }), stub('usage', { order: 20 })]);
    // La definición de la feature sustituye entera a la de serie; sin `order` propio rige el orden conocido (usage: 20).
    expect(out.map((v) => v.id)).toEqual(['chat', 'usage', 'misiones']);
    expect(out.find((v) => v.id === 'usage')?.title).toBe('Mi uso');
  });

  it('acepta la forma abreviada (lista con label y key), como la de misiones', () => {
    const entry = { id: 'missions', label: 'Misiones', key: 'missions', component: (() => null) as never };
    const out = collectViews({ '/src/features/missions/views.ts': { views: [entry] } }, [stub('chat', { order: 10 })]);
    expect(out.find((v) => v.id === 'missions')).toMatchObject({ title: 'Misiones', component: entry.component });
    expect(out.find((v) => v.id === 'missions')).not.toHaveProperty('key');
    expect(toViewDef({ id: 'x', title: 'X', load: stub('x').load })).toMatchObject({ title: 'X' });
  });

  it('la forma {id, title, component} de ajustes también vale y la instalación queda fuera de la navegación', () => {
    const c = (() => null) as never;
    const out = collectViews({ '/src/features/settings/views.ts': { views: [{ id: 'settings', title: 'Ajustes', component: c }, { id: 'startup', title: 'Instalación', component: c }] } }, []);
    expect(out.find((v) => v.id === 'settings')?.nav).toBeUndefined();
    expect(out.find((v) => v.id === 'startup')?.nav).toBe(false);
  });

  it('el orden manda y el id desempata', () => {
    const out = collectViews({ '/x/views.ts': { views: () => [stub('b'), stub('a')] } }, [stub('z', { order: 1 })]);
    expect(out.map((v) => v.id)).toEqual(['z', 'a', 'b']);
  });

  it('rechaza ids duplicados entre features y definiciones inválidas', () => {
    const dup = { views: () => [stub('a')] };
    expect(() => collectViews({ '/a/views.ts': dup, '/b/views.ts': dup }, [])).toThrow(/duplicada: a/);
    expect(() => assertView({ id: 'Mal Id', title: 't', load: stub('x').load })).toThrow(/id de vista inválido/);
    expect(() => assertView({ id: 'ok', title: '', load: stub('x').load })).toThrow(/no tiene título/);
    expect(() => assertView({ id: 'ok', title: 't' })).toThrow(/exactamente uno/);
    expect(() => assertView({ id: 'ok', title: 't', load: stub('x').load, component: (() => null) as never })).toThrow(/exactamente uno/);
  });

  it('valida el id de ?view=', () => {
    expect(parseViewId('usage')).toBe('usage');
    expect(parseViewId('nada')).toBe('chat');
    expect(parseViewId(null, 'docs')).toBe('docs');
    expect(parseViewId(42)).toBe('chat');
  });
});
