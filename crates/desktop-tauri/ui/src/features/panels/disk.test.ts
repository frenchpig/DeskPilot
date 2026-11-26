import { describe, expect, it } from 'vitest';
import { dirtyCount, dirtyLabel, distanceLabel, flowPhases, flowsFromItems, flowsOf, isCurrent, isRunLive, parseFlows, parseWorktrees, worktreesFromItems, worktreesOf } from './disk.ts';
import { FLOWS_TEXT, WORKTREES_TEXT } from './fixtures.ts';
import { PANELS_FULL } from './fixtures.ts';
import { parsePanelData } from './model.ts';
import { sideTab, stepSideTab } from './feed.svelte.ts';
import { groupBoxes, visibleBoxes, visibleHistory } from './layout.ts';

describe('parseWorktrees', () => {
  const v = parseWorktrees(WORKTREES_TEXT);

  it('lee rama, carpeta, cambios, distancia y asunto; el primero es el principal', () => {
    expect(v.error).toBeNull();
    expect(v.items.map((w) => [w.branch, w.main])).toEqual([['master', true], ['feat/desktop-tauri', false], ['feat/desktop-tauri-f6', false], ['feat/misiones-cierre', false]]);
    expect(v.items[2]).toMatchObject({ staged: 2, modified: 4, untracked: 0, conflicts: 0, ahead: 2, behind: 1, subject: 'feat(panels): cajas del panel lateral' });
    expect(dirtyLabel(v.items[2])).toBe('+2 ~4');
    expect(distanceLabel(v.items[2])).toBe('↑2 ↓1');
    expect(dirtyLabel(v.items[0])).toBe('');
    expect(distanceLabel(v.items[0])).toBe('');
    expect(v.items.map(dirtyCount)).toEqual([0, 4, 6, 1]);
    expect(v.items[3].conflicts).toBe(1);
  });

  it('un texto sin esa forma es el error del servicio; vacío no es error', () => {
    expect(parseWorktrees('fatal: not a git repository')).toEqual({ items: [], error: 'fatal: not a git repository' });
    expect(parseWorktrees('')).toEqual({ items: [], error: null });
  });

  it('isCurrent: la carpeta de la sesión está dentro del worktree', () => {
    expect(isCurrent(v.items[1], '/home/wiwo/vacio/agent-team-claude-wt-desktop-tauri/crates')).toBe(true);
    expect(isCurrent(v.items[1], '/home/wiwo/vacio/agent-team-claude-wt-desktop-tauri')).toBe(true);
    expect(isCurrent(v.items[1], '/home/wiwo/vacio/agent-team-claude-wt-desktop-tauri-f6')).toBe(false);
  });
});

describe('parseFlows', () => {
  const v = parseFlows(FLOWS_TEXT);

  it('lee las ejecuciones con sus agentes y fases', () => {
    expect(v.notice).toBeNull();
    expect(v.runs).toHaveLength(2);
    expect(v.runs[0]).toMatchObject({ name: 'ultracode-auditoria', status: 'running', tools: 14, tokens: 52_300 });
    expect(v.runs[0].agents.map((a) => [a.label, a.state, a.phase])).toEqual([
      ['explorar el repo', 'done', 'Reconocimiento'], ['revisar sockets', 'done', 'Reconocimiento'], ['probar cortes', 'progress', 'Pruebas'],
    ]);
    expect(v.runs[0].agents[2].summary).toBe('cargo test -p desktop-tauri');
    expect(isRunLive(v.runs[0])).toBe(true);
    expect(isRunLive(v.runs[1])).toBe(false);
    expect(flowPhases(v.runs[0]).map((p) => [p.title, p.agents.length])).toEqual([['Reconocimiento', 2], ['Pruebas', 1]]);
  });

  it('los avisos del servicio se devuelven como aviso', () => {
    expect(parseFlows('Sin workflows todavía')).toEqual({ runs: [], notice: 'Sin workflows todavía' });
    expect(parseFlows('')).toEqual({ runs: [], notice: null });
  });

  it('un agente con · en la etiqueta conserva el texto', () => {
    const r = parseFlows('run · running\n1 herramientas · 5 tokens\n  a · b · progress · Fase\n  hace algo').runs[0];
    expect(r.agents[0]).toMatchObject({ label: 'a · b', state: 'progress', phase: 'Fase' });
  });
});

describe('items estructurados (panel_items_v1)', () => {
  const wt = { label: 'feat/x', path: '/p/x', branch: 'feat/x', main: false, staged: 1, modified: 2, untracked: 0, conflicts: 0, ahead: 3, behind: 0, subject: 'asunto' };
  const run = { run_id: 'r1', name: 'auditoría', status: 'running', total_tool_calls: 14, total_tokens: 5200, agents: [
    { index: 0, label: 'explorar', phase_title: 'Reconocimiento', state: 'progress', last_tool: 'Grep', last_summary: '' },
    { index: 1, label: 'revisar', phase_title: 'Reconocimiento', state: 'done', last_tool: 'Read', last_summary: 'Sin hallazgos.' },
  ] };

  it('worktreesOf prefiere los items y usa el texto si no hay o están vacíos', () => {
    const v = worktreesOf({ text: WORKTREES_TEXT, items: [{ ...wt, label: 'master', main: true }, wt] });
    expect(v.error).toBeNull();
    expect(v.items.map((w) => [w.branch, w.main, w.ahead])).toEqual([['master', true, 3], ['feat/x', false, 3]]);
    expect(dirtyLabel(v.items[1])).toBe('+1 ~2');
    expect(worktreesOf({ text: WORKTREES_TEXT }).items).toHaveLength(4);
    expect(worktreesOf({ text: 'fatal: not a git repository', items: [] }).error).toBe('fatal: not a git repository');
    expect(worktreesOf(null)).toEqual({ items: [], error: null });
    expect(worktreesFromItems('x')).toBeNull();
    expect(worktreesFromItems([{ path: 5 }, null])?.[0]).toMatchObject({ branch: '', path: '', staged: 0 });
  });

  it('flowsOf toma las ejecuciones de los items y el resumen cae al último herramienta', () => {
    const v = flowsOf({ text: '', items: [run] });
    expect(v.runs[0]).toMatchObject({ name: 'auditoría', status: 'running', tools: 14, tokens: 5200 });
    expect(v.runs[0].agents.map((a) => [a.label, a.state, a.phase, a.summary])).toEqual([['explorar', 'progress', 'Reconocimiento', 'Grep'], ['revisar', 'done', 'Reconocimiento', 'Sin hallazgos.']]);
    expect(isRunLive(v.runs[0])).toBe(true);
    expect(flowsOf({ text: FLOWS_TEXT }).runs).toHaveLength(2);
    expect(flowsOf({ text: 'Sin workflows todavía', items: [] }).notice).toBe('Sin workflows todavía');
    expect(flowsFromItems(undefined)).toBeNull();
    expect(flowsFromItems([{ agents: 'x' }])?.[0].agents).toEqual([]);
  });
});

describe('visibleBoxes', () => {
  const base = { agent: 'claude', worktrees: null, flows: 0 };

  it('sesión completa: sin caja del agente y con el swarm activo primero', () => {
    const boxes = visibleBoxes({ ...base, data: parsePanelData(PANELS_FULL), worktrees: 4, flows: 2 });
    expect(boxes).toEqual(['swarm', 'plan', 'activity', 'flows', 'diff', 'worktrees', 'code', 'history']);
    expect(boxes).not.toContain('header');
  });

  it('sesión vacía: solo las cajas que siempre están', () => {
    expect(visibleBoxes({ ...base, data: parsePanelData({}) })).toEqual(['activity', 'swarm', 'history']);
  });

  it('plan para Cursor, un solo worktree y plan en markdown', () => {
    const d = parsePanelData({ origin: 'hola', asked: 'hola' });
    expect(visibleBoxes({ ...base, agent: 'cursor', data: d, worktrees: 1 })).toEqual(['plan', 'activity', 'swarm', 'history']);
    expect(visibleBoxes({ ...base, data: parsePanelData({ plan_markdown: '# Plan' }) })).toContain('plan');
  });

  it('el orden no cambia entre turnos: el texto del turno solo vive en el historial', () => {
    const d = parsePanelData({ asked: 'hola' });
    const parked = visibleBoxes({ ...base, data: d });
    expect(visibleBoxes({ ...base, lastAssistant: 'sigo aquí', data: d })).toEqual(parked);
    expect(visibleBoxes({ ...base, lastAssistant: 'otra respuesta', data: parsePanelData({ asked: 'otra', said: 'x' }) })).toEqual(parked);
  });
});

describe('visibleHistory', () => {
  const base = { agent: 'claude', worktrees: null, flows: 0 };

  it('sesión completa: los cinco filtros en orden', () => {
    expect(visibleHistory({ ...base, data: parsePanelData(PANELS_FULL) })).toEqual(['origin', 'asked', 'said', 'recap', 'log']);
  });

  it('sesión vacía: solo resumen y log', () => {
    expect(visibleHistory({ ...base, data: parsePanelData({}) })).toEqual(['recap', 'log']);
  });

  it('origen igual a lo preguntado no se ofrece; lo dicho sale del último mensaje del agente', () => {
    const d = parsePanelData({ origin: 'hola', asked: 'hola' });
    expect(visibleHistory({ ...base, data: d })).toEqual(['asked', 'recap', 'log']);
    expect(visibleHistory({ ...base, lastAssistant: 'sigo aquí', data: d })).toEqual(['asked', 'said', 'recap', 'log']);
  });
});

describe('groupBoxes', () => {
  it('reparte en orden por sección', () => {
    const boxes = visibleBoxes({ agent: 'claude', data: parsePanelData(PANELS_FULL), worktrees: 4, flows: 2 });
    expect(groupBoxes(boxes)).toEqual({
      now: ['swarm', 'plan', 'activity', 'flows'],
      changes: ['diff', 'worktrees', 'code'],
      history: ['history'],
    });
  });

  it('sin cajas: secciones vacías', () => {
    expect(groupBoxes([])).toEqual({ now: [], changes: [], history: [] });
  });
});

describe('stepSideTab', () => {
  it('avanza y retrocede dando la vuelta en los extremos', () => {
    sideTab.id = 'now';
    expect(stepSideTab(-1)).toBe('history');
    expect(stepSideTab(1)).toBe('now');
    expect(stepSideTab(1)).toBe('changes');
  });
});
