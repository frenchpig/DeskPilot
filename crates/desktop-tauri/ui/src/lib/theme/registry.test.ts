import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SKIN_ORDER, THEMES, parseSkin, themeById } from './registry.ts';

const themesDir = resolve(import.meta.dirname, '../../themes');

describe('registro de pieles', () => {
  it('descubre las cuatro pieles por manifiesto, en orden', () => {
    expect(THEMES.map((t) => t.id)).toEqual([...SKIN_ORDER]);
  });

  it('cada piel trae manifiesto completo y archivos de tokens y skin', () => {
    for (const t of THEMES) {
      expect(t.name).not.toBe('');
      expect(t.fonts.length).toBeGreaterThan(0);
      expect(t.ramBudgetMiB).toBeLessThanOrEqual(150);
      expect(t.swatch).toHaveLength(3);
      for (const v of Object.values(t.voice)) expect(v.length).toBeGreaterThan(0);
      expect(existsSync(resolve(themesDir, t.id, 'tokens.css'))).toBe(true);
      expect(existsSync(resolve(themesDir, t.id, 'skin.css'))).toBe(true);
    }
  });

  it('los presupuestos de RAM coinciden con el plan', () => {
    expect(Object.fromEntries(THEMES.map((t) => [t.id, t.ramBudgetMiB]))).toEqual({ crt: 130, tui: 120, glass: 140, aero: 145 });
  });

  it('los efectos son diferidos: nunca un módulo ya cargado', () => {
    for (const t of THEMES) if (t.effects) expect(typeof t.effects).toBe('function');
    expect(themeById('tui').effects).toBeUndefined();
    expect(themeById('aero').effects).toBeDefined();
  });

  it('parseSkin valida y themeById falla con piel desconocida', () => {
    expect(parseSkin('glass')).toBe('glass');
    expect(parseSkin('neon')).toBe('crt');
    expect(() => themeById('neon' as never)).toThrow(/sin manifiesto/i);
  });
});
