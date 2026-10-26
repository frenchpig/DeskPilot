import { describe, expect, it } from 'vitest';
import { counts, hunks, lineDiff, MAX_CELLS } from './diff.ts';

const ops = (d: ReturnType<typeof lineDiff>): string => d.map((l) => `${{ same: ' ', add: '+', del: '-' }[l.op]}${l.text}`).join('|');

describe('diff por líneas', () => {
  it('marca lo igual, lo quitado y lo añadido en orden', () => {
    expect(ops(lineDiff('a\nb\nc', 'a\nx\nc'))).toBe(' a|-b|+x| c');
    expect(ops(lineDiff('', 'nuevo\nfichero'))).toBe('+nuevo|+fichero');
    expect(ops(lineDiff('a', ''))).toBe('-a');
    expect(lineDiff('', '')).toEqual([]);
    expect(ops(lineDiff('a\r\nb\r\n', 'a\r\nb\r\n'))).toBe(' a| b');
  });

  it('ante un empate quita antes de añadir, como un diff unificado', () => {
    expect(ops(lineDiff('x', 'y'))).toBe('-x|+y');
  });

  it('cae a todo quitado y todo añadido cuando la tabla sería enorme', () => {
    const n = Math.ceil(Math.sqrt(MAX_CELLS)) + 5;
    const a = Array.from({ length: n }, (_, i) => `a${i}`).join('\n');
    const b = Array.from({ length: n }, (_, i) => `b${i}`).join('\n');
    const d = lineDiff(a, b);
    expect(d).toHaveLength(2 * n);
    expect(d.slice(0, n).every((l) => l.op === 'del')).toBe(true);
    expect(d.slice(n).every((l) => l.op === 'add')).toBe(true);
  });

  it('cuenta líneas añadidas y quitadas', () => {
    expect(counts(lineDiff('a\nb', 'a\nc\nd'))).toEqual({ add: 2, del: 1 });
    expect(counts([])).toEqual({ add: 0, del: 0 });
  });

  it('hunks conserva el contexto alrededor de los cambios y marca los saltos con null', () => {
    const old = Array.from({ length: 12 }, (_, i) => `l${i}`).join('\n');
    const next = old.replace('l1\n', 'L1\n').replace('l10', 'L10');
    const h = hunks(lineDiff(old, next), 1);
    expect(h.map((l) => (l ? `${l.op[0]}${l.text}` : '…'))).toEqual(['sl0', 'dl1', 'aL1', 'sl2', '…', 'sl9', 'dl10', 'aL10', 'sl11']);
    expect(hunks([], 2)).toEqual([]);
    const same = hunks(lineDiff('a\nb', 'a\nb'), 2);
    expect(same).toEqual([]);
  });
});
