/**
 * Guardia de rendimiento: solo se anima `transform` y `opacity` (compositor).
 * Revisa transiciones, @keyframes y `element.animate()` en CSS, Svelte y TS.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');
const ALLOWED = new Set(['transform', 'opacity']);
/** Propiedades que no son de animación y pueden aparecer en un @keyframes sin coste (ninguna por ahora). */
const KEYFRAME_NEUTRAL = new Set<string>();

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return /\.(css|svelte|ts)$/.test(e.name) && !e.name.endsWith('.test.ts') ? [p] : [];
  });
}

const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');

/** Cuerpo entre llaves a partir de la posición de la llave de apertura. */
function block(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
  }
  return src.slice(open + 1);
}

function splitTop(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of value) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  return out.concat(cur.trim()).filter(Boolean);
}

/** Propiedades usadas en `transition` / `transition-property`. */
export function transitionProps(src: string): string[] {
  const props: string[] = [];
  for (const m of src.matchAll(/(?<![\w-])transition(-property)?\s*:\s*([^;}]+)/g)) {
    for (const item of splitTop(m[2])) {
      const first = item.split(/\s+/)[0];
      if (first && first !== 'none' && !first.startsWith('var(')) props.push(first);
    }
  }
  return props;
}

/** Propiedades declaradas dentro de cada `@keyframes`. */
export function keyframeProps(src: string): string[] {
  const props: string[] = [];
  for (const m of src.matchAll(/@keyframes\s+[\w-]+\s*\{/g)) {
    const body = block(src, (m.index ?? 0) + m[0].length - 1);
    for (const d of body.matchAll(/([\w-]+)\s*:\s*[^;{}]+(?=;|\s*\})/g)) {
      if (!d[1].startsWith('--') && d[1] !== 'animation-timing-function') props.push(d[1]);
    }
  }
  return props;
}

/** Claves de fotogramas de `.animate([...])` en TypeScript. */
export function waapiProps(src: string): string[] {
  const props: string[] = [];
  for (const m of src.matchAll(/\.animate\(\s*\[([\s\S]*?)\]\s*,/g)) {
    for (const k of m[1].matchAll(/([a-zA-Z-]+)\s*:/g)) if (!['offset', 'easing', 'composite'].includes(k[1])) props.push(k[1]);
  }
  return props;
}

/** El Thinking Orb de neo.wiwo.me anima filtro, radio y color: es el port oficial, no un loader genérico. */
const SKIP = new Set(['themes/glass/thinking-orb.css']);

const files = walk(ROOT).filter((f) => !f.includes('/node_modules/') && !SKIP.has(relative(ROOT, f)));

describe('solo transform y opacity se animan', () => {
  it('encuentra los archivos esperados', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  for (const file of files) {
    const rel = relative(ROOT, file);
    const src = stripComments(readFileSync(file, 'utf8'));
    it(rel, () => {
      const used = [...transitionProps(src), ...keyframeProps(src), ...waapiProps(src)];
      const bad = used.filter((p) => !ALLOWED.has(p) && !KEYFRAME_NEUTRAL.has(p));
      expect(bad, `propiedades animadas no permitidas en ${rel}`).toEqual([]);
    });
  }

  it('el detector atrapa lo que debe (autotest)', () => {
    expect(transitionProps('a{transition: all 1s, transform 2s}')).toEqual(['all', 'transform']);
    expect(transitionProps('a{transition-property: width, opacity}')).toEqual(['width', 'opacity']);
    expect(keyframeProps('@keyframes x { from { height: 0 } to { opacity: 1; transform: none } }')).toEqual(['height', 'opacity', 'transform']);
    expect(waapiProps('el.animate([{ left: 0 }, { left: 4 }], { duration: 1 })')).toEqual(['left', 'left']);
    expect(transitionProps('a{transition: transform var(--d) ease, opacity 1s}')).toEqual(['transform', 'opacity']);
  });
});
