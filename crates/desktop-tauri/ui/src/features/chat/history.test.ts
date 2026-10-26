import { describe, expect, it } from 'vitest';
import { ComposerHistory, DRAFTS_KEY, DraftStore, HISTORY_LIMIT, HistoryBook } from './history.ts';

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}

describe('historial del compositor', () => {
  it('un borrador eliminado no reaparece al desmontar el compositor', () => {
    const storage = memory();
    const drafts = new DraftStore(storage);
    drafts.set('deleted', 'privado');
    drafts.set('keep', 'otro');
    drafts.drop('deleted');
    drafts.set('deleted', 'guardado tardío');
    expect(drafts.get('deleted')).toBe('');
    expect(new DraftStore(storage).get('deleted')).toBe('');
    expect(new DraftStore(storage).get('keep')).toBe('otro');
  });
  it('retrocede guardando el borrador y lo restaura al terminar', () => {
    const h = new ComposerHistory();
    h.push('uno');
    h.push('dos');
    expect(h.back('borrador')).toBe('dos');
    expect(h.navigating).toBe(true);
    expect(h.back('')).toBe('uno');
    expect(h.back('')).toBeNull();
    expect(h.forward()).toBe('dos');
    expect(h.forward()).toBe('borrador');
    expect(h.navigating).toBe(false);
    expect(h.forward()).toBeNull();
  });

  it('no duplica envíos consecutivos, ignora vacíos y recorta', () => {
    const h = new ComposerHistory();
    h.push('a');
    h.push('a');
    h.push('  ');
    h.push(' b ');
    expect(h.size).toBe(2);
    expect(h.back('')).toBe('b');
    for (let i = 0; i < HISTORY_LIMIT + 10; i++) h.push(`m${i}`);
    expect(h.size).toBe(HISTORY_LIMIT);
  });

  it('enviar o editar sale de la navegación', () => {
    const h = new ComposerHistory();
    h.push('x');
    h.back('');
    h.stop();
    expect(h.navigating).toBe(false);
    h.back('');
    h.push('y');
    expect(h.navigating).toBe(false);
    expect(new ComposerHistory().back('a')).toBeNull();
  });

  it('seed antepone envíos anteriores sin duplicar consecutivos', () => {
    const h = new ComposerHistory();
    h.push('c');
    h.seed(['a', 'a', 'b', ' ', 'c']);
    expect(h.back('')).toBe('c');
    expect(h.back('')).toBe('b');
    expect(h.back('')).toBe('a');
    const big = new ComposerHistory();
    big.seed(Array.from({ length: HISTORY_LIMIT + 5 }, (_, i) => `m${i}`));
    expect(big.size).toBe(HISTORY_LIMIT);
  });

  it('un historial por sesión', () => {
    const book = new HistoryBook();
    book.of('s1').push('hola');
    expect(book.of('s1').size).toBe(1);
    expect(book.of('s2').size).toBe(0);
    book.drop('s1');
    expect(book.of('s1').size).toBe(0);
  });
});

describe('borradores por sesión', () => {
  it('guardan, recuperan y borran al vaciar', () => {
    const s = memory();
    const drafts = new DraftStore(s);
    drafts.set('s1', 'a medias');
    expect(drafts.get('s1')).toBe('a medias');
    expect(JSON.parse(s.data.get(DRAFTS_KEY) as string)).toEqual({ s1: 'a medias' });
    drafts.set('s1', '   ');
    expect(drafts.get('s1')).toBe('');
    expect(JSON.parse(s.data.get(DRAFTS_KEY) as string)).toEqual({});
  });

  it('sobreviven a recargar y se acotan en número y tamaño', () => {
    const s = memory();
    const first = new DraftStore(s);
    for (let i = 0; i < 30; i++) first.set(`s${i}`, 'x'.repeat(30_000));
    const reloaded = new DraftStore(s);
    expect(reloaded.get('s0')).toBe('');
    expect(reloaded.get('s29')).toHaveLength(20_000);
    expect(Object.keys(JSON.parse(s.data.get(DRAFTS_KEY) as string))).toHaveLength(24);
  });

  it('un almacenamiento corrupto o ausente no rompe', () => {
    expect(new DraftStore(memory({ [DRAFTS_KEY]: '{no json' })).get('s1')).toBe('');
    expect(new DraftStore(memory({ [DRAFTS_KEY]: '{"s1": 5, "s2": "ok"}' })).get('s2')).toBe('ok');
    const sinCuota = { getItem: () => null, setItem: () => { throw new Error('cuota'); } };
    const d = new DraftStore(sinCuota);
    d.set('s1', 'texto');
    expect(d.get('s1')).toBe('texto');
    const sin = new DraftStore(null);
    sin.set('s1', 'x');
    expect(sin.get('s1')).toBe('x');
  });
});
