import { describe, expect, it } from 'vitest';
import { DEFAULT_MACROS } from './defaults.ts';
import type { Macro } from './model.ts';
import { prepareMacro, MacroPrepareError, runMacro, type MacroHost, type RunContext } from './runner.ts';

const CTX: RunContext = { session: 's1', agent: 'claude', proyecto: 'demo', rama: 'feat/x', seleccion: 'código', archivos: [] };

/** Host de prueba: registra cada efecto en `calls`. */
function fakeHost(over: Partial<MacroHost> = {}, ctx: RunContext = CTX): { host: MacroHost; calls: string[] } {
  const calls: string[] = [];
  const host: MacroHost = {
    context: () => ctx,
    confirm: async (r) => { calls.push(`confirm:${r.steps.map((s) => s.label).join('|')}`); return true; },
    openSession: async (r) => { calls.push(`open:${r.agent}:${r.effort}:${r.planPrompt}`); return 'new'; },
    slash: async (s, c, a) => { calls.push(`slash:${s}:${c}:${a}`); return true; },
    shell: async (s, c) => { calls.push(`shell:${s}:${c}`); return true; },
    mission: async (t, o) => { calls.push(`mission:${t}:${o}`); return true; },
    fill: (s, t) => { calls.push(`fill:${s}:${t}`); },
    send: async (s, t) => { calls.push(`send:${s}:${t}`); return true; },
    reveal: (s) => { calls.push(`reveal:${s}`); },
    ...over,
  };
  return { host, calls };
}

const macro = (over: Partial<Macro>): Macro => ({ id: 'm', name: 'M', description: '', mode: 'none', prompt: '', fields: [], steps: [], origin: 'default', ...over });
const byId = (id: string): Macro => DEFAULT_MACROS.find((m) => m.id === id) as Macro;

describe('prepareMacro', () => {
  it('resuelve prompt y pasos antes de ejecutar nada', () => {
    const p = prepareMacro(macro({ mode: 'send', prompt: 'en {proyecto}', steps: [{ kind: 'slash', command: 'x', arg: '{rama}' }] }), CTX);
    expect(p.prompt).toBe('en demo');
    expect(p.steps[0].step).toEqual({ kind: 'slash', command: 'x', arg: 'feat/x' });
  });

  it('una variable desconocida falla de forma explícita', () => {
    expect(() => prepareMacro(macro({ mode: 'send', prompt: 'hola {nadie}' }), CTX)).toThrow(/variable desconocida: \{nadie\}/);
    expect(() => prepareMacro(macro({ mode: 'send', prompt: 'hola {nadie}' }), CTX)).toThrow(MacroPrepareError);
  });

  it('una variable sin valor (p. ej. sin selección) falla explícitamente', () => {
    expect(() => prepareMacro(byId('explicar-seleccion'), { ...CTX, seleccion: '' })).toThrow(/\{selección\} no tiene valor/);
  });

  it('exige los datos obligatorios del formulario', () => {
    expect(() => prepareMacro(byId('mision-desde-objetivo'), CTX, { equipo: 'dev' })).toThrow(/Faltan datos: Objetivo/);
    const ok = prepareMacro(byId('mision-desde-objetivo'), CTX, { equipo: 'dev', objetivo: 'migrar', extra: 'ignorado' });
    expect(ok.steps[0].step).toEqual({ kind: 'mision', team: 'dev', objective: 'migrar' });
  });
});

describe('runMacro', () => {
  it('Planificar abre una sesión con plan, deja el prompt en su compositor sin enviar y la muestra', async () => {
    const { host, calls } = fakeHost();
    const r = await runMacro(byId('planificar'), host);
    expect(r).toMatchObject({ status: 'done', completed: 1, total: 1, session: 'new' });
    expect(calls[0]).toBe('open:null:medium:true');
    expect(calls[1]).toMatch(/^fill:new:Planifica la tarea siguiente en el proyecto demo/);
    expect(calls.at(-1)).toBe('reveal:new');
    expect(calls.some((c) => c.startsWith('send:'))).toBe(false);
  });

  it('en modo send envía el prompt a la sesión activa', async () => {
    const { host, calls } = fakeHost();
    const r = await runMacro(byId('revisar-rama'), host);
    expect(r.status).toBe('done');
    expect(calls).toEqual([expect.stringMatching(/^send:s1:Revisa los cambios de la rama feat\/x del proyecto demo/)]);
  });

  it('un paso destructivo exige confirmación y, si se niega, no ejecuta nada', async () => {
    const asked: string[] = [];
    const { host, calls } = fakeHost({ confirm: async (r) => { asked.push(`${r.steps.length}:${r.steps[0].destructive}`); return false; } });
    const r = await runMacro(byId('limpiar-ramas'), host);
    expect(r).toMatchObject({ status: 'cancelled', completed: 0 });
    expect(asked).toEqual(['1:true']);
    expect(calls).toEqual([]);
  });

  it('un paso destructivo confirmado se ejecuta', async () => {
    const { host, calls } = fakeHost();
    const r = await runMacro(byId('limpiar-ramas'), host);
    expect(r.status).toBe('done');
    expect(calls[0]).toMatch(/^confirm:Terminal: git branch --merged/);
    expect(calls[1]).toMatch(/^shell:s1:git branch --merged/);
  });

  it('sin forma de confirmar (host que deniega) un paso destructivo nunca corre', async () => {
    const { host, calls } = fakeHost({ confirm: async () => false });
    await runMacro(macro({ steps: [{ kind: 'shell', command: 'rm -rf dist' }] }), host);
    expect(calls).toEqual([]);
  });

  it('un shell inocuo de una macro predefinida no pregunta, pero sí al editarla', async () => {
    const plain = fakeHost();
    await runMacro(byId('estado-repositorio'), plain.host);
    expect(plain.calls).toEqual(['shell:s1:git status --short --branch']);
    const edited = fakeHost();
    await runMacro({ ...byId('estado-repositorio'), origin: 'custom' }, edited.host);
    expect(edited.calls[0]).toMatch(/^confirm:/);
  });

  it('una variable desconocida o vacía devuelve error y no ejecuta ningún paso', async () => {
    const { host, calls } = fakeHost();
    const r = await runMacro(byId('explicar-seleccion'), { ...host, context: () => ({ ...CTX, seleccion: '' }) });
    expect(r).toMatchObject({ status: 'failed', completed: 0 });
    expect(r.error).toContain('{selección}');
    const bad = await runMacro(macro({ mode: 'send', prompt: '{zzz}' }), host);
    expect(bad.error).toContain('{zzz}');
    expect(calls).toEqual([]);
  });

  it('para en el primer paso que falla y no sigue con el prompt', async () => {
    const { host, calls } = fakeHost({ slash: async () => false });
    const r = await runMacro(macro({ mode: 'send', prompt: 'hola', steps: [{ kind: 'slash', command: 'a' }, { kind: 'shell', command: 'echo 1' }] }), host);
    expect(r).toMatchObject({ status: 'failed', completed: 0, error: 'Falló el paso: /a' });
    expect(calls).toEqual([]);
  });

  it('sin sesión activa un paso de sesión falla con mensaje claro', async () => {
    const { host } = fakeHost({}, { ...CTX, session: null, agent: null });
    const r = await runMacro(byId('compactar'), host);
    expect(r.status).toBe('failed');
    expect(r.error).toMatch(/sesión activa/);
  });

  it('si no se puede abrir la sesión nueva falla sin dejar texto', async () => {
    const { host, calls } = fakeHost({ openSession: async () => null });
    const r = await runMacro(byId('planificar'), host);
    expect(r.status).toBe('failed');
    expect(calls).toEqual([]);
  });

  it('el modo form inicia la misión con los datos y no envía prompt', async () => {
    const { host, calls } = fakeHost();
    const r = await runMacro(byId('mision-desde-objetivo'), host, { equipo: 'dev', objetivo: 'migrar a vite' });
    expect(r.status).toBe('done');
    expect(calls).toEqual(['mission:dev:migrar a vite']);
  });
});
