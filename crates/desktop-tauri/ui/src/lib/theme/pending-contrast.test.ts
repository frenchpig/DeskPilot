import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, parseColor, readTokens } from './contrast.ts';
import { SKIN_ORDER } from './registry.ts';

const themesDir = resolve(import.meta.dirname, '../../themes');
const AA = 4.5;

describe('contador de pendientes (pestañas y árbol)', () => {
  for (const skin of SKIN_ORDER) {
    it(`${skin}: el texto del contador cumple AA sobre su fondo`, () => {
      const tokens = readTokens(readFileSync(resolve(themesDir, skin, 'tokens.css'), 'utf8'));
      const bg = tokens.get('--pending-bg');
      const fg = tokens.get('--pending-fg');
      expect(bg, `${skin}: falta --pending-bg`).toBeTruthy();
      expect(fg, `${skin}: falta --pending-fg`).toBeTruthy();
      expect(contrast(parseColor(fg!), parseColor(bg!))).toBeGreaterThanOrEqual(AA);
    });
  }
});
