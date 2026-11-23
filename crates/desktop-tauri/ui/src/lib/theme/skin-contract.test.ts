/**
 * Contrato pieles-componentes: toda clase y todo `[data-*]` que use un `themes/<piel>/skin.css` debe existir en algún
 * `.svelte` del src (fuera de sus bloques `<style>`). Así, renombrar o quitar una clase de un componente rompe aquí y no
 * en silencio en la piel. Las huérfanas de hoy van en `EXCEPTIONS`; cada fase del revamp las vacía (la meta es F10: lista vacía).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(import.meta.dirname, '../..');
const THEMES = join(SRC, 'themes');

/**
 * Huérfanas conocidas (clase `.x` o atributo `[data-x]`) que ningún `.svelte` emite todavía. Vaciar, no ampliar:
 * una entrada que deja de ser huérfana hace fallar la prueba para que se borre de aquí.
 */
const EXCEPTIONS: readonly string[] = [
  // Atributos que fija TypeScript sobre la raíz (root-state, prefs, swarm-state, effects.ts), no un componente.
  '[data-skin]', '[data-motion]', '[data-focus]', '[data-variant]', '[data-subagents]', '[data-low-gpu]', '[data-window-fx]',
  '.reduced-motion',
  // Clases que el revamp espera y los componentes aún no emiten (R1: puente de atributos y clases).
  '.agent__act', '.agents__empty', '.dl--add', '.dl--del', '.gauge__arc', '.gauge__big', '.gauge__readout',
  '.head__cwd', '.head__mode', '.head__mood', '.navbtn', '.palette__row', '.qform__head', '.sbar__cwd', '.side__body',
  '.slive__list', '.slive__recent', '.slive__tool', '.tree__foot', '.tree__nav', '.tree__palette', '.tree__tool', '.tree__tools',
  // Clases que genera código TS/CSS y no una plantilla Svelte.
  '.fx-glass-noise', '.rn-0', '.rn-1', '.rn-2', '.rn-3', '.rn-4', '.rn-5',
];

/**
 * Lista recursivamente los archivos de `dir` con la extensión dada.
 *
 * @param dir carpeta raíz.
 * @param ext extensión con punto (`.svelte`).
 * @returns rutas absolutas.
 */
function filesWith(dir: string, ext: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return filesWith(path, ext);
    return e.name.endsWith(ext) ? [path] : [];
  });
}

/**
 * Palabras (`[\w-]+`) de las plantillas Svelte, sin sus bloques `<style>`: un nombre presente aquí lo emite algún componente.
 *
 * @returns conjunto de palabras.
 */
function templateWords(): Set<string> {
  const words = new Set<string>();
  for (const file of filesWith(SRC, '.svelte')) {
    const markup = readFileSync(file, 'utf8').replace(/<style[\s\S]*?<\/style>/g, '');
    for (const w of markup.match(/[\w-]+/g) ?? []) words.add(w);
  }
  return words;
}

/**
 * Preludios de regla (lo que va antes de cada `{`) de un CSS, sin comentarios ni at-rules.
 *
 * @param css texto del CSS.
 * @returns selectores crudos.
 */
function selectorPreludes(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const preludes: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '{') {
      preludes.push(text.slice(start, i));
      start = i + 1;
    } else if (c === '}' || c === ';') {
      start = i + 1;
    }
  }
  return preludes.filter((p) => !p.trim().startsWith('@'));
}

/**
 * Nombres que un CSS exige a los componentes: clases (`.x`) y atributos de datos (`[data-x]`).
 *
 * @param css texto del CSS de una piel.
 * @returns nombres con su marca (`.x`, `[data-x]`).
 */
export function contractNames(css: string): Set<string> {
  const names = new Set<string>();
  for (const prelude of selectorPreludes(css)) {
    for (const m of prelude.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) names.add(`.${m[1]}`);
    for (const m of prelude.matchAll(/\[(data-[\w-]+)/g)) names.add(`[${m[1]}]`);
  }
  return names;
}

/**
 * Indica si algún componente emite el nombre.
 *
 * @param name nombre con marca (`.x` o `[data-x]`).
 * @param words palabras de las plantillas.
 * @returns `true` si aparece.
 */
function isEmitted(name: string, words: Set<string>): boolean {
  return words.has(name.startsWith('.') ? name.slice(1) : name.slice(1, -1));
}

describe('contrato de pieles', () => {
  const words = templateWords();
  const skins = readdirSync(THEMES, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .filter((id) => filesWith(join(THEMES, id), 'skin.css').length > 0);

  it('descubre las 16 pieles', () => {
    expect(skins).toHaveLength(16);
  });

  it('extrae clases y atributos de un CSS', () => {
    const css = '/* .x */ @media (min-width: 1px) { .a > .b:not(.c)[data-d="1"], .e { color: red; } } .f::after { content: ".g"; }';
    expect([...contractNames(css)].sort()).toEqual(['.a', '.b', '.c', '.e', '.f', '[data-d]']);
  });

  it('cada clase y [data-*] de una skin.css existe en algún .svelte, salvo las excepciones', () => {
    const offenders: string[] = [];
    for (const skin of skins) {
      const css = readFileSync(join(THEMES, skin, 'skin.css'), 'utf8');
      for (const name of contractNames(css)) {
        if (!isEmitted(name, words) && !EXCEPTIONS.includes(name)) offenders.push(`${skin}: ${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('las excepciones siguen siendo huérfanas en alguna piel (si no, bórralas)', () => {
    const orphans = new Set<string>();
    for (const skin of skins) {
      for (const name of contractNames(readFileSync(join(THEMES, skin, 'skin.css'), 'utf8'))) {
        if (!isEmitted(name, words)) orphans.add(name);
      }
    }
    expect(EXCEPTIONS.filter((e) => !orphans.has(e))).toEqual([]);
    expect(new Set(EXCEPTIONS).size).toBe(EXCEPTIONS.length);
  });
});
