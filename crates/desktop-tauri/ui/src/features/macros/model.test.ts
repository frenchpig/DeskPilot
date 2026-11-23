import { describe, expect, it } from 'vitest';
import { DEFAULT_MACROS, PLAN_PROMPT } from './defaults.ts';
import { isDestructive, needsConfirmation, validateMacro, type Macro } from './model.ts';

const base: Macro = { id: 'm', name: 'M', description: '', mode: 'none', prompt: '', fields: [], steps: [], origin: 'custom' };
const withStep = (step: Macro['steps'][number], origin: Macro['origin'] = 'custom'): Macro => ({ ...base, origin, steps: [step] });

describe('macros predefinidas', () => {
  it('son siete, con ids únicos y todas válidas', () => {
    expect(DEFAULT_MACROS).toHaveLength(7);
    expect(new Set(DEFAULT_MACROS.map((m) => m.id)).size).toBe(7);
    for (const m of DEFAULT_MACROS) expect(validateMacro(m), m.id).toEqual([]);
  });

  it('Planificar pide ui-skills/impeccable para UI y la skill orch-* para ingeniería, sin pstack', () => {
    expect(PLAN_PROMPT).toMatch(/ui-skills/);
    expect(PLAN_PROMPT).toMatch(/impeccable/);
    for (const orch of ['orch-add-feature', 'orch-fix-defect', 'orch-change-feature', 'orch-refine-code']) expect(PLAN_PROMPT).toContain(orch);
    expect(PLAN_PROMPT.toLowerCase()).not.toContain('pstack');
    const plan = DEFAULT_MACROS.find((m) => m.id === 'planificar');
    expect(plan).toMatchObject({ mode: 'composer', steps: [{ kind: 'sesion', effort: 'medium', planPrompt: true }] });
  });

  it('solo «Limpiar ramas fusionadas» es destructiva entre las predefinidas', () => {
    const risky = DEFAULT_MACROS.filter((m) => m.steps.some(isDestructive)).map((m) => m.id);
    expect(risky).toEqual(['limpiar-ramas']);
  });
});

describe('pasos destructivos y confirmación', () => {
  it('detecta comandos que pierden trabajo aunque no estén marcados', () => {
    for (const command of ['rm -rf build', 'git reset --hard HEAD~1', 'git clean -fd', 'git push --force origin x', 'git branch -D x', 'git branch --merged | xargs git branch -d']) {
      expect(isDestructive({ kind: 'shell', command }), command).toBe(true);
    }
    for (const command of ['git status', 'pnpm test', 'git push origin x']) expect(isDestructive({ kind: 'shell', command }), command).toBe(false);
  });

  it('el flag destructive manda aunque el texto parezca inocuo', () => {
    expect(isDestructive({ kind: 'shell', command: 'make clean-all', destructive: true })).toBe(true);
    expect(isDestructive({ kind: 'mision', team: 't', objective: 'o', destructive: true })).toBe(true);
    expect(isDestructive({ kind: 'slash', command: 'compact' })).toBe(false);
  });

  it('un paso destructivo pide confirmación incluso en una macro predefinida', () => {
    expect(needsConfirmation({ origin: 'default' }, { kind: 'shell', command: 'rm -rf x' })).toBe(true);
  });

  it('un shell no destructivo solo pide confirmación en macros propias o editadas', () => {
    const shell = { kind: 'shell', command: 'git status' } as const;
    expect(needsConfirmation({ origin: 'default' }, shell)).toBe(false);
    expect(needsConfirmation({ origin: 'custom' }, shell)).toBe(true);
    expect(needsConfirmation({ origin: 'custom' }, { kind: 'slash', command: 'compact' })).toBe(false);
  });
});

describe('validación', () => {
  it('rechaza una variable desconocida en el prompt y en los pasos', () => {
    const issues = validateMacro({ ...base, mode: 'send', prompt: 'hola {nadie}', steps: [{ kind: 'shell', command: 'echo {otra}' }] });
    expect(issues.map((i) => i.message)).toEqual(['variable desconocida: {nadie}', 'variable desconocida: {otra}']);
    expect(issues.map((i) => i.path)).toEqual(['prompt', 'steps[0]']);
  });

  it('acepta las variables declaradas como datos del formulario', () => {
    const macro: Macro = { ...base, mode: 'form', fields: [{ name: 'tema', label: 'Tema', required: true }], steps: [{ kind: 'slash', command: 'x', arg: '{tema}' }] };
    expect(validateMacro(macro)).toEqual([]);
  });

  it('exige nombre, prompt en composer/send y datos en form', () => {
    expect(validateMacro({ ...base, name: ' ' }).map((i) => i.path)).toEqual(['name']);
    expect(validateMacro({ ...base, mode: 'composer' }).map((i) => i.path)).toEqual(['prompt']);
    expect(validateMacro({ ...base, mode: 'form' }).map((i) => i.path)).toEqual(['fields']);
  });

  it('rechaza datos con nombre reservado o repetido y pasos mal formados', () => {
    const fields = [{ name: 'rama', label: 'x' }, { name: 'a', label: 'a' }, { name: 'a', label: 'b' }];
    expect(validateMacro({ ...base, mode: 'form', fields, prompt: '' })).toHaveLength(2);
    expect(validateMacro(withStep({ kind: 'slash', command: '' }))).toHaveLength(1);
    expect(validateMacro(withStep({ kind: 'shell', command: '  ' }))).toHaveLength(1);
    expect(validateMacro(withStep({ kind: 'mision', team: '', objective: 'x' }))).toHaveLength(1);
  });
});
