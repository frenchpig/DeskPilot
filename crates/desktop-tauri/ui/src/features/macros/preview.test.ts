import { describe, expect, it } from 'vitest';
import { DEFAULT_MACROS } from './defaults.ts';
import type { Macro } from './model.ts';
import { previewMacro } from './preview.ts';

const CTX = { proyecto: 'demo', rama: 'feat/x', seleccion: '', archivos: [] as string[] };
const byId = (id: string): Macro => DEFAULT_MACROS.find((m) => m.id === id) as Macro;

describe('previewMacro', () => {
  it('resuelve el prompt y marca los pasos que piden confirmación', () => {
    const plan = previewMacro(byId('planificar'), CTX);
    expect(plan.blocked).toBeNull();
    expect(plan.prompt).toContain('proyecto demo');
    expect(plan.steps).toEqual([{ label: expect.stringContaining('sesión nueva'), destructive: false, confirm: false }]);
    const clean = previewMacro(byId('limpiar-ramas'), CTX);
    expect(clean.steps[0]).toMatchObject({ destructive: true, confirm: true });
  });

  it('sin una variable con valor explica el motivo y conserva los pasos', () => {
    const explain = previewMacro(byId('explicar-seleccion'), CTX);
    expect(explain.blocked).toMatch(/selección/);
    expect(explain.prompt).toContain('{selección}');
  });

  it('un formulario sin datos se bloquea y muestra los pasos sin resolver', () => {
    const mission = previewMacro(byId('mision-desde-objetivo'), CTX);
    expect(mission.blocked).toMatch(/Faltan datos/);
    expect(mission.steps[0].label).toContain('{equipo}');
    const ready = previewMacro(byId('mision-desde-objetivo'), CTX, { equipo: 'qa', objetivo: 'revisar' });
    expect(ready.blocked).toBeNull();
    expect(ready.steps[0].label).toContain('qa');
  });
});
