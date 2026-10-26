/**
 * Resaltado de código con `highlight.js/lib/core` y lenguajes bajo demanda.
 *
 * `hljs` devuelve HTML escapado; aquí se convierte a tokens planos (sin `{@html}`) para que Svelte
 * los pinte como nodos de texto. Los bloques de más de 20 KB se resaltan en un Worker.
 */
import hljs from 'highlight.js/lib/core';
import type { LanguageFn } from 'highlight.js';

export type TokenClass = 'kw' | 'str' | 'num' | 'com' | 'fn' | 'plain' | 'add' | 'del';
export interface Token { c: TokenClass; v: string }

/** Tamaño (caracteres) a partir del cual se usa el Worker. */
export const WORKER_THRESHOLD = 20_000;
const CACHE_MAX_ENTRIES = 200;
const CACHE_MAX_TEXT = 4_000;

type Loader = () => Promise<{ default: LanguageFn }>;

/** Cada lenguaje es un chunk aparte: solo se descarga al ver el primer bloque de ese lenguaje. */
export const LOADERS: Record<string, Loader> = {
  rust: () => import('highlight.js/lib/languages/rust'),
  typescript: () => import('highlight.js/lib/languages/typescript'),
  javascript: () => import('highlight.js/lib/languages/javascript'),
  json: () => import('highlight.js/lib/languages/json'),
  bash: () => import('highlight.js/lib/languages/bash'),
  diff: () => import('highlight.js/lib/languages/diff'),
  css: () => import('highlight.js/lib/languages/css'),
  xml: () => import('highlight.js/lib/languages/xml'),
  python: () => import('highlight.js/lib/languages/python'),
  ini: () => import('highlight.js/lib/languages/ini'),
  yaml: () => import('highlight.js/lib/languages/yaml'),
  sql: () => import('highlight.js/lib/languages/sql'),
  markdown: () => import('highlight.js/lib/languages/markdown'),
};

const ALIASES: Record<string, string> = {
  rs: 'rust', ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript', mjs: 'javascript',
  sh: 'bash', shell: 'bash', zsh: 'bash', html: 'xml', svelte: 'xml', toml: 'ini', py: 'python', yml: 'yaml',
  md: 'markdown', patch: 'diff',
};

/**
 * Normaliza la etiqueta de un bloque (`Rust`, `rs`, `sh`) al nombre de lenguaje registrado.
 *
 * @param lang etiqueta tal como viene tras los tres acentos graves.
 * @returns nombre en `LOADERS`, o `null` si no se conoce.
 */
export function normalizeLang(lang: string): string | null {
  const key = lang.trim().toLowerCase();
  const name = ALIASES[key] ?? key;
  return name in LOADERS ? name : null;
}

const loading = new Map<string, Promise<void>>();

/** Registra el lenguaje la primera vez; las llamadas concurrentes comparten la misma carga. */
async function ensureLanguage(name: string): Promise<void> {
  if (hljs.getLanguage(name)) return;
  let pending = loading.get(name);
  if (!pending) {
    pending = LOADERS[name]().then((mod) => {
      hljs.registerLanguage(name, mod.default);
    });
    loading.set(name, pending);
  }
  await pending;
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
const decode = (s: string): string => s.replace(/&(?:amp|lt|gt|quot|#x27);/g, (m) => ENTITIES[m]);

/**
 * Clase de token propia a partir de las clases `hljs-*` de un `<span>`.
 *
 * @param classes valor del atributo `class` (`hljs-title function_`).
 */
export function classify(classes: string): TokenClass {
  if (/function_|class_/.test(classes)) return 'fn';
  if (/hljs-addition/.test(classes)) return 'add';
  if (/hljs-deletion/.test(classes)) return 'del';
  if (/hljs-(comment|doctag|quote)/.test(classes)) return 'com';
  if (/hljs-(string|regexp|template-variable|symbol|link|char)/.test(classes)) return 'str';
  if (/hljs-number/.test(classes)) return 'num';
  if (/hljs-(keyword|built_in|type|literal|selector-tag|tag|name|meta|section|bullet)/.test(classes)) return 'kw';
  if (/hljs-(attr|attribute|property|title)/.test(classes)) return 'fn';
  return 'plain';
}

/**
 * Convierte el HTML de `hljs` en tokens por línea. No usa el DOM: recorre las etiquetas `<span>`.
 *
 * @param html salida de `hljs.highlight(...).value` (texto escapado y spans `hljs-*`).
 * @returns una lista de tokens por línea; los tokens que cruzan saltos de línea se parten.
 */
export function htmlToLines(html: string): Token[][] {
  const lines: Token[][] = [[]];
  const stack: TokenClass[] = [];
  const push = (text: string, c: TokenClass): void => {
    text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ c, v: part });
    });
  };
  for (const m of html.matchAll(/<span class="([^"]*)">|<\/span>|([^<]+)/g)) {
    if (m[1] !== undefined) stack.push(classify(m[1]));
    else if (m[2] === undefined) stack.pop();
    else push(decode(m[2]), [...stack].reverse().find((c) => c !== 'plain') ?? 'plain');
  }
  return lines;
}

/** Líneas sin resaltar. */
export function plainLines(text: string): Token[][] {
  return text.split('\n').map((v) => (v ? [{ c: 'plain' as const, v }] : []));
}

/**
 * Resalta en el hilo actual.
 *
 * @param text código fuente.
 * @param lang etiqueta del bloque; si no se conoce, devuelve líneas planas.
 * @returns tokens por línea.
 */
export async function highlightInline(text: string, lang: string): Promise<Token[][]> {
  const name = normalizeLang(lang);
  if (!name) return plainLines(text);
  await ensureLanguage(name);
  return htmlToLines(hljs.highlight(text, { language: name, ignoreIllegals: true }).value);
}

export interface HighlightRequest { id: number; text: string; lang: string }
export type HighlightResponse = { id: number; lines: Token[][] } | { id: number; error: string };

/** Lo mínimo de un `Worker` que usa el cliente (permite sustituirlo en las pruebas). */
export interface WorkerLike {
  postMessage(message: HighlightRequest): void;
  addEventListener(type: 'message', listener: (event: { data: HighlightResponse }) => void): void;
  terminate(): void;
}

/**
 * Atiende una petición del cliente; es el cuerpo del Worker (`highlight.worker.ts`).
 *
 * @param req petición con id, texto y lenguaje.
 * @returns respuesta con las líneas o el error.
 */
export async function handleHighlightRequest(req: HighlightRequest): Promise<HighlightResponse> {
  try {
    return { id: req.id, lines: await highlightInline(req.text, req.lang) };
  } catch (e) {
    return { id: req.id, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Cliente de resaltado con caché pequeña y Worker perezoso para bloques grandes. */
export class HighlightClient {
  private worker: WorkerLike | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (l: Token[][]) => void; reject: (e: Error) => void }>();
  private readonly cache = new Map<string, Token[][]>();

  /** @param createWorker fábrica del Worker; `null` desactiva el Worker (todo en el hilo principal). */
  constructor(private readonly createWorker: (() => WorkerLike) | null) {}

  /**
   * Resalta un bloque. Más de `WORKER_THRESHOLD` caracteres van al Worker.
   *
   * @param text código fuente.
   * @param lang etiqueta del bloque.
   * @returns tokens por línea.
   * @throws Error si el Worker falla.
   */
  async highlight(text: string, lang: string): Promise<Token[][]> {
    if (text.length > WORKER_THRESHOLD && this.createWorker) return this.viaWorker(text, lang);
    const key = text.length <= CACHE_MAX_TEXT ? `${lang}\0${text}` : null;
    const hit = key ? this.cache.get(key) : undefined;
    if (hit) return hit;
    const lines = await highlightInline(text, lang);
    if (key) {
      if (this.cache.size >= CACHE_MAX_ENTRIES) this.cache.delete(this.cache.keys().next().value as string);
      this.cache.set(key, lines);
    }
    return lines;
  }

  /** Cierra el Worker y rechaza lo pendiente. */
  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const p of this.pending.values()) p.reject(new Error('resaltado cancelado'));
    this.pending.clear();
  }

  private viaWorker(text: string, lang: string): Promise<Token[][]> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ id, text, lang });
    });
  }

  private ensureWorker(): WorkerLike {
    if (this.worker) return this.worker;
    const worker = (this.createWorker as () => WorkerLike)();
    worker.addEventListener('message', ({ data }) => {
      const p = this.pending.get(data.id);
      if (!p) return;
      this.pending.delete(data.id);
      if ('error' in data) p.reject(new Error(data.error));
      else p.resolve(data.lines);
    });
    this.worker = worker;
    return worker;
  }
}

function browserWorker(): WorkerLike {
  return new Worker(new URL('./highlight.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
}

/** Cliente compartido de la app: Worker real si el entorno lo soporta. */
export const highlighter = new HighlightClient(typeof Worker === 'undefined' ? null : browserWorker);
