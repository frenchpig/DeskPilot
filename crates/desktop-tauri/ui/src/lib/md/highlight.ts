/**
 * Resaltado ligero por tokens. En producción lo sustituye `highlight.js/lib/core`
 * con lenguajes bajo demanda; aquí basta para ver el contraste de cada piel.
 */

export type TokenClass = 'kw' | 'str' | 'num' | 'com' | 'fn' | 'plain' | 'add' | 'del';
export interface Token { c: TokenClass; v: string }

const KEYWORDS: Record<string, readonly string[]> = {
  rust: ['fn', 'let', 'mut', 'pub', 'struct', 'enum', 'impl', 'match', 'if', 'else', 'for', 'while', 'loop', 'return', 'use', 'mod', 'async', 'await', 'move', 'self', 'Self', 'const', 'static', 'trait', 'where', 'in', 'as', 'ref', 'true', 'false'],
  ts: ['const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'import', 'from', 'export', 'default', 'async', 'await', 'type', 'interface', 'new', 'class', 'extends', 'true', 'false', 'null', 'undefined', 'of', 'in'],
  json: ['true', 'false', 'null'],
  bash: ['if', 'then', 'fi', 'for', 'do', 'done', 'echo', 'cd', 'export', 'set', 'cargo', 'pnpm', 'git', 'sudo'],
};
const ALIAS: Record<string, string> = { rs: 'rust', typescript: 'ts', js: 'ts', javascript: 'ts', sh: 'bash', shell: 'bash', svelte: 'ts' };

const TOKEN_RE = /(\/\/.*|#.*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\b\d[\d_.]*\b)|([A-Za-z_][A-Za-z0-9_]*)(\()?/g;

/**
 * Resalta una línea de código.
 *
 * @param line línea sin salto final.
 * @param lang lenguaje ya normalizado (`rust`, `ts`, `json`, `bash`, `diff` u otro).
 * @returns tokens que concatenados reproducen la línea.
 */
export function highlightLine(line: string, lang: string): Token[] {
  if (lang === 'diff') {
    if (line.startsWith('+')) return [{ c: 'add', v: line }];
    if (line.startsWith('-')) return [{ c: 'del', v: line }];
    if (line.startsWith('@@')) return [{ c: 'com', v: line }];
    return [{ c: 'plain', v: line }];
  }
  const kws = KEYWORDS[lang] ?? [];
  const out: Token[] = [];
  let last = 0;
  for (const m of line.matchAll(TOKEN_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ c: 'plain', v: line.slice(last, at) });
    if (m[1] && (m[1].startsWith('//') || lang === 'bash')) out.push({ c: 'com', v: m[1] });
    else if (m[1]) out.push({ c: 'plain', v: m[1] });
    else if (m[2]) out.push({ c: 'str', v: m[2] });
    else if (m[3]) out.push({ c: 'num', v: m[3] });
    else if (kws.includes(m[4])) out.push({ c: 'kw', v: m[4] });
    else out.push({ c: m[5] ? 'fn' : 'plain', v: m[4] });
    if (m[5]) out.push({ c: 'plain', v: m[5] });
    last = at + m[0].length;
  }
  if (last < line.length) out.push({ c: 'plain', v: line.slice(last) });
  return out;
}

/**
 * Resalta un bloque entero.
 *
 * @param text código fuente.
 * @param lang etiqueta del bloque (admite alias como `rs` o `sh`).
 * @returns una lista de tokens por línea.
 */
export function highlightCode(text: string, lang: string): Token[][] {
  const norm = ALIAS[lang] ?? lang;
  return text.split('\n').map((line) => highlightLine(line, norm));
}
