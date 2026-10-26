/**
 * Contraste AA de Aero contra los fondos reales: las paradas del degradado del cielo y las colinas
 * (leídas de `--page-bg`), con una burbuja azul encima en el peor caso, y la barra de estado.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, over, parseColor, readTokens } from '../../lib/theme/contrast.ts';

const dir = import.meta.dirname;
const tokensCss = readFileSync(resolve(dir, 'tokens.css'), 'utf8');
const skinCss = readFileSync(resolve(dir, 'skin.css'), 'utf8');
const tokens = readTokens(tokensCss);

const AA = 4.5;
const pageBg = /--page-bg:([\s\S]*?);\s*--surface-1/.exec(tokensCss)?.[1] ?? '';
const STOPS = [...new Set([...pageBg.matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0]))];
/** Burbuja más oscura posible detrás de una superficie (borde azul del sprite sobre el cielo). */
const BUBBLE = parseColor('rgba(110, 205, 250, 0.34)');
const SURFACES = ['--surface-1', '--surface-2', '--surface-3', '--code-bg'] as const;
const TEXT = ['--fg', '--fg-muted', '--fg-subtle', '--accent-text', '--ok', '--warn', '--danger', '--info'] as const;
const get = (name: string) => parseColor(tokens.get(name) ?? '');

describe('contrast Aero: fondos reales', () => {
  it('lee las paradas del cielo y las colinas', () => {
    expect(STOPS.length).toBeGreaterThanOrEqual(6);
  });

  for (const stop of STOPS) {
    for (const withBubble of [false, true]) {
      const base = withBubble ? over(BUBBLE, parseColor(stop)) : parseColor(stop);
      for (const surface of SURFACES) {
        for (const text of TEXT) {
          it(`${text} sobre ${surface} en ${stop}${withBubble ? ' con burbuja' : ''} >= ${AA}`, () => {
            const panel = over(get('--surface-1'), base);
            const bg = surface === '--surface-1' ? panel : over(get(surface), panel);
            expect(contrast(get(text), bg)).toBeGreaterThanOrEqual(AA);
          });
        }
      }
    }
  }
});

describe('contraste Aero: barra de estado', () => {
  const statusBg = /--status-bg:([^;]+);/.exec(skinCss)?.[1] ?? '';
  const layers = [...statusBg.matchAll(/rgba\([^)]+\)/g)].map((m) => parseColor(m[0]));

  it('lee el degradado de la barra de estado', () => {
    expect(layers).toHaveLength(2);
  });

  for (const stop of STOPS) {
    for (const layer of layers) {
      for (const text of ['--fg', '--fg-muted'] as const) {
        it(`${text} sobre la barra de estado en ${stop} >= ${AA}`, () => {
          expect(contrast(get(text), over(layer, parseColor(stop)))).toBeGreaterThanOrEqual(AA);
        });
      }
    }
  }
});
