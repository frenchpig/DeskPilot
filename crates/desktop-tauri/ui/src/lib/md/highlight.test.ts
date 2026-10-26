import { describe, expect, it, vi } from 'vitest';
import {
  HighlightClient, WORKER_THRESHOLD, classify, handleHighlightRequest, highlightInline, htmlToLines, normalizeLang, plainLines,
  type HighlightRequest, type HighlightResponse, type WorkerLike,
} from './highlight.ts';

const flat = (lines: { v: string }[][]): string => lines.map((l) => l.map((t) => t.v).join('')).join('\n');

describe('normalizeLang', () => {
  it('resuelve alias y rechaza lo desconocido', () => {
    expect(normalizeLang('Rust')).toBe('rust');
    expect(normalizeLang('rs')).toBe('rust');
    expect(normalizeLang(' sh ')).toBe('bash');
    expect(normalizeLang('toml')).toBe('ini');
    expect(normalizeLang('klingon')).toBeNull();
    expect(normalizeLang('')).toBeNull();
  });
});

describe('classify', () => {
  it('traduce las clases de hljs a las propias', () => {
    expect(classify('hljs-keyword')).toBe('kw');
    expect(classify('hljs-title function_')).toBe('fn');
    expect(classify('hljs-title class_')).toBe('fn');
    expect(classify('hljs-string')).toBe('str');
    expect(classify('hljs-number')).toBe('num');
    expect(classify('hljs-comment')).toBe('com');
    expect(classify('hljs-addition')).toBe('add');
    expect(classify('hljs-deletion')).toBe('del');
    expect(classify('hljs-attr')).toBe('fn');
    expect(classify('hljs-params')).toBe('plain');
  });
});

describe('htmlToLines', () => {
  it('decodifica entidades y reparte tokens por línea', () => {
    const lines = htmlToLines('<span class="hljs-keyword">let</span> a &lt; b &amp;&amp; &quot;x&quot; &#x27;y&#x27; &gt;\nfin');
    expect(flat(lines)).toBe('let a < b && "x" \'y\' >\nfin');
    expect(lines[0][0]).toEqual({ c: 'kw', v: 'let' });
    expect(lines).toHaveLength(2);
  });

  it('un token que cruza saltos de línea se parte y los anidados toman la clase más interna con color', () => {
    const lines = htmlToLines('<span class="hljs-comment">/* a\nb */</span>\n<span class="hljs-string"><span class="hljs-subst">x</span>y</span>');
    expect(lines.map((l) => l.map((t) => t.c))).toEqual([['com'], ['com'], ['str', 'str']]);
    expect(flat(lines)).toBe('/* a\nb */\nxy');
  });

  it('las líneas vacías quedan vacías', () => {
    expect(htmlToLines('a\n\nb').map((l) => l.length)).toEqual([1, 0, 1]);
    expect(plainLines('a\n\nb').map((l) => l.length)).toEqual([1, 0, 1]);
  });
});

describe('highlightInline', () => {
  it('resalta Rust y conserva el texto', async () => {
    const src = 'fn main() {\n    let x = 42; // nota\n    println!("hola");\n}';
    const lines = await highlightInline(src, 'rs');
    expect(flat(lines)).toBe(src);
    const kinds = new Set(lines.flat().map((t) => t.c));
    expect(kinds.has('kw')).toBe(true);
    expect(kinds.has('num')).toBe(true);
    expect(kinds.has('com')).toBe(true);
    expect(kinds.has('str')).toBe(true);
  });

  it('diff marca altas y bajas', async () => {
    const lines = await highlightInline('+a\n-b\n c', 'diff');
    expect(lines[0][0].c).toBe('add');
    expect(lines[1][0].c).toBe('del');
  });

  it('carga concurrente del mismo lenguaje y lenguaje desconocido', async () => {
    const [a, b] = await Promise.all([highlightInline('{"a":1}', 'json'), highlightInline('{"a":2}', 'json')]);
    expect(flat(a)).toBe('{"a":1}');
    expect(flat(b)).toBe('{"a":2}');
    expect(flat(await highlightInline('x y', 'desconocido'))).toBe('x y');
  });

  it('carga cada lenguaje registrado sin error', async () => {
    for (const lang of ['typescript', 'javascript', 'bash', 'css', 'xml', 'python', 'ini', 'yaml', 'sql', 'markdown']) {
      expect(flat(await highlightInline('x', lang)), lang).toBe('x');
    }
  });
});

describe('HighlightClient', () => {
  it('sin Worker resuelve en el hilo actual y cachea los bloques pequeños', async () => {
    const client = new HighlightClient(null);
    const first = await client.highlight('let a = 1;', 'rust');
    expect(await client.highlight('let a = 1;', 'rust')).toBe(first);
    const big = 'a'.repeat(WORKER_THRESHOLD + 1);
    expect(flat(await client.highlight(big, 'rust'))).toBe(big);
  });

  it('la caché expulsa las más antiguas', async () => {
    const client = new HighlightClient(null);
    const first = await client.highlight('x0', 'json');
    for (let i = 1; i <= 205; i++) await client.highlight(`x${i}`, 'json');
    expect(await client.highlight('x0', 'json')).not.toBe(first);
  });

  /** Worker de mentira que contesta con el mismo código que usa el real. */
  function fakeWorker(mode: 'ok' | 'error' | 'silent' = 'ok') {
    const listeners: ((e: { data: HighlightResponse }) => void)[] = [];
    const worker: WorkerLike & { posted: HighlightRequest[]; terminated: boolean } = {
      posted: [], terminated: false,
      postMessage(req) {
        worker.posted.push(req);
        if (mode === 'silent') return;
        const reply: Promise<HighlightResponse> = mode === 'ok' ? handleHighlightRequest(req) : Promise.resolve({ id: req.id, error: 'falló' });
        void reply.then((data) => {
          for (const l of listeners) l({ data });
          for (const l of listeners) l({ data: { id: 9999, lines: [] } });
        });
      },
      addEventListener: (_t, l) => void listeners.push(l),
      terminate() { worker.terminated = true; },
    };
    return worker;
  }

  it('los bloques de más de 20 KB van al Worker, que se crea una sola vez', async () => {
    const worker = fakeWorker();
    const create = vi.fn(() => worker);
    const client = new HighlightClient(create);
    const big = `let x = 1;\n${'// relleno\n'.repeat(WORKER_THRESHOLD / 10)}`;
    const lines = await client.highlight(big, 'rust');
    await client.highlight(big, 'rust');
    expect(flat(lines)).toBe(big);
    expect(create).toHaveBeenCalledTimes(1);
    expect(worker.posted).toHaveLength(2);
    client.dispose();
    expect(worker.terminated).toBe(true);
  });

  it('un error del Worker rechaza la promesa y dispose cancela lo pendiente', async () => {
    const failing = new HighlightClient(() => fakeWorker('error'));
    await expect(failing.highlight('x'.repeat(WORKER_THRESHOLD + 1), 'rust')).rejects.toThrow('falló');

    const silent = new HighlightClient(() => fakeWorker('silent'));
    const pending = silent.highlight('x'.repeat(WORKER_THRESHOLD + 1), 'rust');
    silent.dispose();
    await expect(pending).rejects.toThrow('cancelado');
  });

  it('handleHighlightRequest devuelve el error como dato', async () => {
    const res = await handleHighlightRequest({ id: 1, text: 'x', lang: 'rust' });
    expect('lines' in res).toBe(true);
    const bad = await handleHighlightRequest({ id: 2, text: undefined as unknown as string, lang: 'rust' });
    expect('error' in bad).toBe(true);
  });
});
