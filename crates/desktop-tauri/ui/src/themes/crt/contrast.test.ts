import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, over, parseColor, readTokens } from '../../lib/theme/contrast.ts';

/**
 * Contraste AA del CRT con las líneas de barrido encima. El contraste general ya lo cubre
 * `lib/theme/contrast.test.ts`; aquí se mide el peor caso: el texto cae justo bajo una línea oscura
 * (alfa leído de `skin.css`) mientras el fondo queda entre líneas.
 */
const dir = import.meta.dirname;
const tokens = readTokens(readFileSync(resolve(dir, 'tokens.css'), 'utf8'));
const skin = readFileSync(resolve(dir, 'skin.css'), 'utf8');
const scanAlpha = Number(/--scanlines:[^;]*rgba\(0, 0, 0, ([\d.]+)\)/.exec(skin)?.[1]);
const AA = 4.5;

const token = (name: string) => {
  const v = tokens.get(name);
  if (!v) throw new Error(`crt: falta ${name}`);
  return parseColor(v);
};
const scanned = (hex: string) => over({ r: 0, g: 0, b: 0, a: scanAlpha }, parseColor(hex));

describe('contraste del CRT bajo las líneas de barrido', () => {
  it('lee el alfa del barrido', () => {
    expect(scanAlpha).toBeGreaterThan(0);
    expect(scanAlpha).toBeLessThanOrEqual(0.2);
  });

  const TEXT = ['--fg', '--fg-muted', '--fg-subtle', '--accent-text', '--ok', '--warn', '--danger', '--info'];
  const SURFACES = ['--bg', '--surface-1', '--surface-2'];
  for (const t of TEXT) {
    for (const s of SURFACES) {
      it(`${t} sobre ${s}`, () => {
        expect(contrast(scanned(tokens.get(t)!), token(s))).toBeGreaterThanOrEqual(AA);
      });
    }
  }

  it('la fila seleccionada (texto oscuro sobre ámbar) con la línea sobre el fondo', () => {
    expect(contrast(token('--accent-fg'), scanned(tokens.get('--accent')!))).toBeGreaterThanOrEqual(AA);
  });

  it('el foco se distingue del fondo con ≥3:1', () => {
    expect(contrast(token('--focus'), token('--bg'))).toBeGreaterThanOrEqual(3);
  });

  it('el flicker no pasa del 0,5 Hz', () => {
    const css = readFileSync(resolve(dir, 'effects.css'), 'utf8');
    const seconds = Number(/animation: crt-flicker ([\d.]+)s/.exec(css)?.[1]);
    expect(1 / seconds).toBeLessThanOrEqual(0.5);
  });
});
