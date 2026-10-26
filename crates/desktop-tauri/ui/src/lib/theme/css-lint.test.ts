import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(import.meta.dirname, '../..');

/** Archivos de estilos (.css y bloques <style> de .svelte) bajo `dir`. */
function styleFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return styleFiles(path);
    return /\.(css|svelte)$/.test(e.name) ? [path] : [];
  });
}

describe('estilos', () => {
  const files = styleFiles(SRC);

  it('backdrop-filter va sin prefijo: lightningcss deja solo el prefijado y Chromium lo ignora', () => {
    const offenders = files.filter((f) => /-webkit-backdrop-filter/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('los botones deshabilitados se distinguen con tokens, no con opacidad', () => {
    const css = readFileSync(join(SRC, 'styles/primitives.css'), 'utf8');
    const rule = /\.btn\[disabled\][^{]*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).not.toBe('');
    expect(rule).not.toMatch(/opacity/);
    expect(rule).toMatch(/color:\s*var\(--fg-subtle\)/);
  });
});
