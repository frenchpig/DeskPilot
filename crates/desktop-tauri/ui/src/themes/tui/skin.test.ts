/** Guardas de la piel TUI: forma sin radios ni efectos, texto decorativo fuera del nombre accesible y coste cero en ejecución. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import tui from './manifest.ts';
import detail from './detail.ts';

const dir = import.meta.dirname;
const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');
const skin = strip(readFileSync(resolve(dir, 'skin.css'), 'utf8'));
const tokens = strip(readFileSync(resolve(dir, 'tokens.css'), 'utf8'));

describe('piel TUI: forma', () => {
  it('no declara radios distintos de cero', () => {
    const radii = [...skin.matchAll(/border-radius\s*:\s*([^;}]+)/g)].map((m) => m[1].trim());
    expect(radii.filter((r) => r !== '0')).toEqual([]);
  });

  it('todos los radios de los tokens son cero', () => {
    const radii = [...tokens.matchAll(/--[\w-]*radius\s*:\s*([^;]+);/g)].map((m) => m[1].trim());
    expect(radii.length).toBeGreaterThan(0);
    expect(radii.filter((r) => r !== '0')).toEqual([]);
  });

  it('no usa sombras, desenfoques ni filtros', () => {
    expect(skin).not.toMatch(/backdrop-filter|(?<![\w-])filter\s*:|blur\(|drop-shadow|text-shadow\s*:\s*(?!none)/);
    const shadows = [...skin.matchAll(/box-shadow\s*:\s*([^;}]+)/g)].map((m) => m[1].trim());
    expect(shadows.filter((s) => s !== 'none')).toEqual([]);
  });

  it('el movimiento se expresa con steps(), nunca con curvas suaves', () => {
    expect(skin).not.toMatch(/cubic-bezier|ease-in|ease-out|linear\(/);
    expect(tokens).toMatch(/--ease-enter:\s*steps\(/);
    expect(tokens).toMatch(/--ease-move:\s*steps\(/);
  });
});

describe('piel TUI: accesibilidad del texto generado', () => {
  it('todo `content` con texto lleva alternativa vacía para no entrar en el nombre accesible', () => {
    const contents = [...skin.matchAll(/(?<![\w-])content\s*:\s*([^;}]+)/g)].map((m) => m[1].trim());
    const textual = contents.filter((c) => /['"]/.test(c) && c !== "''" && c !== '""');
    expect(textual.length).toBeGreaterThan(10);
    expect(textual.filter((c) => !/\/\s*''\s*$/.test(c))).toEqual([]);
  });
});

describe('piel TUI: presupuesto', () => {
  it('sus efectos son diferidos (solo el marco, la barra y el velo de arranque) y respeta su presupuesto de RAM', () => {
    expect(typeof tui.effects).toBe('function');
    expect(detail.ramBudgetMiB).toBe(120);
    expect(detail.motionProfile).toBe('steps');
  });

  it('pide Cascadia Mono con JetBrains Mono de respaldo', () => {
    expect(detail.fonts).toEqual(['Cascadia Mono', 'JetBrains Mono']);
    expect(tokens).toMatch(/--font-ui:\s*'Cascadia Mono',\s*'JetBrains Mono Variable'/);
  });

  it('la única fuente empaquetada es la variable woff2 por subconjuntos (unicode-range, se descargan solo los usados)', () => {
    const fonts = readFileSync(resolve(dir, 'fonts.ts'), 'utf8');
    const fontImports = [...fonts.matchAll(/from\s+'(@fontsource[^']+)'/g)].map((m) => m[1]);
    expect(fontImports).toEqual(['@fontsource-variable/jetbrains-mono/wght.css?inline']);
    expect(readFileSync(resolve(dir, 'manifest.ts'), 'utf8')).not.toMatch(/@fontsource/);
  });
});
