import { describe, expect, it } from 'vitest';
import { highlightCode } from './highlight.ts';
import { parseInline, parseMarkdown } from './parse.ts';

describe('parseInline', () => {
  it('reconoce código, negrita, cursiva y enlaces', () => {
    expect(parseInline('a `b` **c** *d* [e](https://x.io)')).toEqual([
      { t: 'text', v: 'a ' },
      { t: 'code', v: 'b' },
      { t: 'text', v: ' ' },
      { t: 'strong', c: [{ t: 'text', v: 'c' }] },
      { t: 'text', v: ' ' },
      { t: 'em', c: [{ t: 'text', v: 'd' }] },
      { t: 'text', v: ' ' },
      { t: 'link', href: 'https://x.io', c: [{ t: 'text', v: 'e' }] },
    ]);
  });

  it('descarta esquemas peligrosos y deja solo la etiqueta', () => {
    expect(parseInline('[clic](javascript:void)')).toEqual([{ t: 'text', v: 'clic' }]);
  });

  it('el HTML crudo queda como texto, nunca como nodo', () => {
    expect(parseInline('<img src=x onerror=1>')).toEqual([{ t: 'text', v: '<img src=x onerror=1>' }]);
  });
});

describe('parseMarkdown', () => {
  it('párrafos, encabezados, listas y reglas', () => {
    const blocks = parseMarkdown('# Título\n\nUna línea\ncontinúa.\n\n- uno\n- dos\n\n1. a\n2. b\n\n---');
    expect(blocks.map((b) => b.t)).toEqual(['h', 'p', 'list', 'list', 'hr']);
    expect(blocks[3]).toMatchObject({ t: 'list', ordered: true });
  });

  it('tabla con alineación', () => {
    const [table] = parseMarkdown('| A | B |\n|:--|--:|\n| 1 | 2 |');
    expect(table).toMatchObject({ t: 'table', align: ['left', 'right'] });
    expect((table as { rows: unknown[] }).rows).toHaveLength(1);
  });

  it('bloque de código cerrado y sin cerrar (streaming)', () => {
    expect(parseMarkdown('```rust\nfn a() {}\n```')[0]).toMatchObject({ t: 'code', lang: 'rust', closed: true });
    expect(parseMarkdown('```rust\nfn a() {')[0]).toMatchObject({ t: 'code', closed: false });
  });

  it('entrada vacía no produce bloques', () => {
    expect(parseMarkdown('')).toEqual([]);
    expect(parseMarkdown('\n\n  \n')).toEqual([]);
  });
});

describe('highlightCode', () => {
  it('los tokens concatenados reproducen el código', () => {
    const src = 'let x = "a"; // nota\nfn f(1)';
    const joined = highlightCode(src, 'rust').map((l) => l.map((t) => t.v).join('')).join('\n');
    expect(joined).toBe(src);
  });

  it('clasifica palabras clave, cadenas, números y comentarios', () => {
    const [line] = highlightCode('let n = 42; // hola', 'rust');
    const kinds = Object.fromEntries(line.map((t) => [t.v.trim(), t.c]));
    expect(kinds).toMatchObject({ let: 'kw', '42': 'num', '// hola': 'com' });
    expect(highlightCode('"a"', 'ts')[0][0].c).toBe('str');
  });

  it('diff marca altas y bajas', () => {
    const lines = highlightCode('+a\n-b\n@@ c', 'diff');
    expect(lines.map((l) => l[0].c)).toEqual(['add', 'del', 'com']);
  });
});
