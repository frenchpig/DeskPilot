import { describe, expect, it } from 'vitest';
import { asJson, type Interaction } from '../../lib/types.ts';
import {
  allow, answers, answerText, collectAnswers, deny, isComplete, offeredModes, permissionView, planText, questionViews, rulesFor,
  setModeUpdate, togglePick, typeOther, type QuestionState,
} from './interactions.ts';

const interaction = (kind: Interaction['kind'], payload: unknown): Interaction => ({ id: 'i1', revision: 3, kind, payload: asJson(payload) });

describe('permisos y planes', () => {
  it('lee la carga del servicio y tolera campos ausentes', () => {
    const view = permissionView(interaction('permission', { tool: 'Bash', input: { command: 'ls' }, suggestions: [{ type: 'addRules' }, 5], description: 'd', approve_mode: 'auto' }));
    expect(view).toMatchObject({ tool: 'Bash', description: 'd', approveMode: 'auto', isPlan: false });
    expect(view.suggestions).toEqual([{ type: 'addRules' }]);
    const empty = permissionView(interaction('permission', null));
    expect(empty).toMatchObject({ tool: '', input: {}, suggestions: [], approveMode: null });
    expect(permissionView(interaction('permission', { tool: 'ExitPlanMode' })).isPlan).toBe(true);
    expect(permissionView(interaction('plan', {})).isPlan).toBe(true);
  });

  it('separa las reglas de sesión de las que se guardan y descarta los cambios de modo', () => {
    const sug = [
      { type: 'addRules', destination: 'session', rules: [1] },
      { type: 'addRules', destination: 'projectSettings', rules: [2] },
      { type: 'setMode', mode: 'plan', destination: 'session' },
      { type: 'addDirectories' },
    ];
    expect(rulesFor(sug, true)).toEqual([sug[0]]);
    expect(rulesFor(sug, false)).toEqual([sug[1], sug[3]]);
  });

  it('el plan y los modos con que se aprueba', () => {
    expect(planText(permissionView(interaction('plan', { tool: 'ExitPlanMode', input: { plan: '# Plan' } })))).toBe('# Plan');
    expect(planText(permissionView(interaction('plan', { tool: 'CreatePlan', input: { plan: '## Borrador' } })))).toBe('## Borrador');
    expect(planText(permissionView(interaction('plan', {})))).toBe('');
    expect(offeredModes([])).toEqual(['default', 'acceptEdits', 'auto']);
    expect(offeredModes(['plan', 'acceptEdits'])).toEqual(['acceptEdits']);
    expect(offeredModes(['plan'])).toEqual([]);
    expect(setModeUpdate('auto')).toEqual({ type: 'setMode', mode: 'auto', destination: 'session' });
  });

  it('construye las respuestas del protocolo', () => {
    expect(allow()).toEqual({ type: 'allow', data: { updates: [] } });
    expect(allow([{ a: 1 }])).toEqual({ type: 'allow', data: { updates: [{ a: 1 }] } });
    expect(deny('no')).toEqual({ type: 'deny', data: { reason: 'no' } });
    expect(deny()).toEqual({ type: 'deny', data: { reason: '' } });
    expect(answers({ p: 'x' })).toEqual({ type: 'answers', data: { answers: { p: 'x' } } });
  });
});

describe('preguntas', () => {
  const form = interaction('question', {
    questions: [
      { id: 'color', question: '¿Color?', header: 'Color', multi: false, secret: false, options: [{ label: 'Rojo', description: 'cálido' }, 'Azul', { label: '' }] },
      { question: '¿Cuáles?', multiSelect: true, isSecret: true, options: [{ label: 'a' }, { label: 'b' }] },
      { prompt: 'Sin pregunta', options: [] },
      'basura',
    ],
  });

  it('lee los nombres del servicio y los de la herramienta original', () => {
    const qs = questionViews(form);
    expect(qs).toHaveLength(3);
    expect(qs[0]).toMatchObject({ key: 'color', header: 'Color', multi: false, secret: false });
    expect(qs[0].options).toEqual([{ label: 'Rojo', description: 'cálido', preview: '' }, { label: 'Azul', description: '', preview: '' }]);
    expect(qs[1]).toMatchObject({ key: '¿Cuáles?', multi: true, secret: true });
    expect(qs[2].question).toBe('Sin pregunta');
    expect(questionViews(interaction('question', null))).toEqual([]);
  });

  it('una opción alterna en múltiple y sustituye en simple (borrando el texto libre)', () => {
    let s: QuestionState = { picks: [], other: '' };
    s = togglePick(s, 'a', true);
    s = togglePick(s, 'b', true);
    expect(s.picks).toEqual(['a', 'b']);
    s = togglePick(s, 'a', true);
    expect(s.picks).toEqual(['b']);
    const single = togglePick({ picks: ['x'], other: 'texto' }, 'y', false);
    expect(single).toEqual({ picks: ['y'], other: '' });
  });

  it('escribir texto libre quita la opción en simple y la conserva en múltiple', () => {
    expect(typeOther({ picks: ['x'], other: '' }, 'mi respuesta', false)).toEqual({ picks: [], other: 'mi respuesta' });
    expect(typeOther({ picks: ['x'], other: 'a' }, '', false)).toEqual({ picks: ['x'], other: '' });
    expect(typeOther({ picks: ['x'], other: '' }, 'más', true)).toEqual({ picks: ['x'], other: 'más' });
  });

  it('la respuesta une etiquetas y texto con coma y exige todas las preguntas', () => {
    expect(answerText({ picks: ['a', 'b'], other: ' c ' })).toBe('a, b, c');
    expect(answerText({ picks: [], other: '  ' })).toBe('');
    expect(isComplete([])).toBe(false);
    expect(isComplete([{ picks: ['a'], other: '' }, { picks: [], other: ' x' }])).toBe(true);
    expect(isComplete([{ picks: ['a'], other: '' }, { picks: [], other: '  ' }])).toBe(false);
    const qs = questionViews(form).slice(0, 2);
    expect(collectAnswers(qs, [{ picks: ['Rojo'], other: '' }, { picks: ['a', 'b'], other: 'z' }])).toEqual({ color: 'Rojo', '¿Cuáles?': 'a, b, z' });
  });
});
