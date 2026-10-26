import { describe, expect, it } from 'vitest';
import { MD_AST_VERSION, inlineText, isSafeHref, outline, slugify, type Block } from './ast.ts';
import { parseInline, parseMarkdown } from './parse.ts';
import { setMarkdownProvider, toBlocks } from './provider.ts';

describe('parseInline', () => {
  it('reconoce código, negrita, cursiva, tachado, enlaces e imágenes', () => {
    expect(parseInline('a `b` **c** *d* ~~e~~ [f](https://x.io) ![g](h.png)')).toEqual([
      { t: 'text', v: 'a ' },
      { t: 'code', v: 'b' },
      { t: 'text', v: ' ' },
      { t: 'strong', c: [{ t: 'text', v: 'c' }] },
      { t: 'text', v: ' ' },
      { t: 'em', c: [{ t: 'text', v: 'd' }] },
      { t: 'text', v: ' ' },
      { t: 'del', c: [{ t: 'text', v: 'e' }] },
      { t: 'text', v: ' ' },
      { t: 'link', href: 'https://x.io', c: [{ t: 'text', v: 'f' }] },
      { t: 'text', v: ' ' },
      { t: 'img', alt: 'g', src: 'h.png' },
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
  it('párrafos, encabezados h1-h6, reglas y listas', () => {
    const blocks = parseMarkdown('# Título\n\nUna línea\ncontinúa.\n\n###### Seis\n\n- uno\n- dos\n\n3. a\n4. b\n\n---');
    expect(blocks.map((b) => b.t)).toEqual(['h', 'p', 'h', 'list', 'list', 'hr']);
    expect(blocks[4]).toMatchObject({ t: 'list', ordered: true, start: 3 });
    expect(blocks[2]).toMatchObject({ level: 6 });
    expect(blocks[1]).toEqual({ t: 'p', c: [{ t: 'text', v: 'Una línea continúa.' }] });
  });

  it('listas con tareas y sublistas anidadas', () => {
    const [list] = parseMarkdown('- [x] hecho\n- [ ] pendiente\n- padre\n  - hijo\n  - otro\n- fin');
    const items = (list as Extract<Block, { t: 'list' }>).items;
    expect(items.map((i) => i.task)).toEqual([true, false, undefined, undefined]);
    expect(items[2].sub?.[0]).toMatchObject({ t: 'list', ordered: false });
    expect((items[2].sub?.[0] as Extract<Block, { t: 'list' }>).items).toHaveLength(2);
  });

  it('una lista ordenada y otra con viñetas pegadas son bloques distintos', () => {
    expect(parseMarkdown('- a\n1. b').map((b) => b.t)).toEqual(['list', 'list']);
  });

  it('tabla con alineación', () => {
    const [table] = parseMarkdown('| A | B | C |\n|:--|--:|:--:|\n| 1 | 2 | 3 |');
    expect(table).toMatchObject({ t: 'table', align: ['left', 'right', 'center'] });
    expect((table as { rows: unknown[] }).rows).toHaveLength(1);
  });

  it('bloque de código cerrado y sin cerrar (streaming)', () => {
    expect(parseMarkdown('```rust\nfn a() {}\n```')[0]).toEqual({ t: 'code', lang: 'rust', text: 'fn a() {}' });
    expect(parseMarkdown('```rust\nfn a() {')[0]).toMatchObject({ t: 'code', closed: false });
  });

  it('citas con bloques anidados', () => {
    const [quote] = parseMarkdown('> uno\n> - a\n> - b');
    expect(quote).toMatchObject({ t: 'quote' });
    expect((quote as Extract<Block, { t: 'quote' }>).c.map((b) => b.t)).toEqual(['p', 'list']);
  });

  it('una línea que parece apertura rara no se cuelga', () => {
    expect(parseMarkdown('```c++ x\ntexto').map((b) => b.t)).toEqual(['p']);
    expect(parseMarkdown('####### siete').map((b) => b.t)).toEqual(['p']);
  });

  it('entrada vacía no produce bloques', () => {
    expect(parseMarkdown('')).toEqual([]);
    expect(parseMarkdown('\n\n  \n')).toEqual([]);
  });
});

describe('contrato ast.ts', () => {
  it('isSafeHref admite http(s), mailto, rutas y anclas', () => {
    for (const ok of ['https://a.io', 'HTTP://a.io', 'mailto:a@b.c', '/ruta', '#ancla']) expect(isSafeHref(ok), ok).toBe(true);
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'ruta/relativa']) expect(isSafeHref(bad), bad).toBe(false);
  });

  it('inlineText aplana todos los nodos', () => {
    expect(inlineText(parseInline('a **b `c`** ![d](e) *f* [g](/h) ~~i~~'))).toBe('a b c d f g i');
    expect(inlineText([{ t: 'br' }, { t: 'text', v: 'x' }])).toBe(' x');
  });

  it('slugify quita tildes y signos; vacío cae a "seccion"', () => {
    expect(slugify('¿Qué es Agent Team?')).toBe('que-es-agent-team');
    expect(slugify('***')).toBe('seccion');
  });

  it('outline da ids únicos aunque los títulos se repitan', () => {
    const blocks = parseMarkdown('# Uso\n\ntexto\n\n## Uso\n\n## Uso\n\n### Otro');
    expect(outline(blocks).map((h) => h.id)).toEqual(['uso', 'uso-1', 'uso-2', 'otro']);
    expect(outline(blocks)[3]).toMatchObject({ level: 3, text: 'Otro' });
  });

  it('el AST de ejemplo es JSON puro con la versión del contrato', () => {
    const doc = { v: MD_AST_VERSION, blocks: parseMarkdown('# a\n\n- b\n\n```ts\nx\n```') };
    expect(JSON.parse(JSON.stringify(doc))).toEqual(doc);
    expect(doc.v).toBe(1);
  });
});

describe('proveedor de Markdown', () => {
  it('por defecto usa el parser local y se puede sustituir', () => {
    expect(toBlocks('# Hola')[0]).toMatchObject({ t: 'h' });
    setMarkdownProvider(() => [{ t: 'hr' }]);
    expect(toBlocks('# Hola')).toEqual([{ t: 'hr' }]);
    setMarkdownProvider(parseMarkdown);
  });
});
