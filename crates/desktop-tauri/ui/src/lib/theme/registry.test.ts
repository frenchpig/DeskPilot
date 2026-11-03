import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadDetails } from './detail.svelte.ts';
import { SKIN_ORDER, THEMES, isSkinId, parseSkin, themeById } from './registry.ts';

const DETAILS = await loadDetails(SKIN_ORDER);

const themesDir = resolve(import.meta.dirname, '../../themes');

describe('registro de pieles', () => {
  it('descubre las pieles por manifiesto, en orden', () => {
    expect(THEMES.map((t) => t.id)).toEqual([...SKIN_ORDER]);
  });

  it('SKIN_ORDER se deriva de `order`: crecientes y únicos, las cuatro clásicas primero', () => {
    const orders = THEMES.map((t) => t.order);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
    expect(new Set(orders).size).toBe(orders.length);
    expect([...SKIN_ORDER].slice(0, 4)).toEqual(['crt', 'tui', 'glass', 'aero']);
    for (const id of ['crt', 'tui', 'glass', 'aero']) expect(themeById(id).family).toBe('clasica');
  });

  it('isSkinId acepta solo ids registrados', () => {
    expect(isSkinId('aero')).toBe(true);
    expect(isSkinId('neon')).toBe(false);
    expect(isSkinId(3)).toBe(false);
    expect(isSkinId(undefined)).toBe(false);
  });

  it('cada piel trae manifiesto completo y archivos de tokens y skin', () => {
    for (const t of THEMES) {
      expect(t.name).not.toBe('');
      const d = DETAILS[t.id];
      expect(d, `${t.id}: falta detail.ts`).toBeDefined();
      expect(d.fonts.length).toBeGreaterThan(0);
      expect(d.ramBudgetMiB).toBeLessThanOrEqual(150);
      expect(t.swatch).toHaveLength(3);
      for (const v of Object.values(d.voice)) if (typeof v === 'string') expect(v.length).toBeGreaterThan(0);
      expect(existsSync(resolve(themesDir, t.id, 'tokens.css'))).toBe(true);
      expect(existsSync(resolve(themesDir, t.id, 'skin.css'))).toBe(true);
    }
  });

  it('los presupuestos de RAM coinciden con el plan', () => {
    expect(Object.fromEntries(THEMES.map((t) => [t.id, DETAILS[t.id].ramBudgetMiB]))).toEqual({
      crt: 130,
      tui: 120,
      glass: 140,
      aero: 145,
      expediente: 150,
      bitacora: 140,
      manivela: 110,
      golpe: 130,
    });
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
