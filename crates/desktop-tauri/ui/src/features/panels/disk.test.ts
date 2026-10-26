import { describe, expect, it } from 'vitest';
import { dirtyCount, dirtyLabel, distanceLabel, flowPhases, isCurrent, isRunLive, parseFlows, parseWorktrees } from './disk.ts';
import { FLOWS_TEXT, WORKTREES_TEXT } from './fixtures.ts';
import { PANELS_FULL } from './fixtures.ts';
import { parsePanelData } from './model.ts';
import { visibleBoxes } from './layout.ts';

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

describe('visibleBoxes', () => {
  const base = { agent: 'claude', busy: false, streaming: '', worktrees: null, flows: 0 };

  it('sesión completa: las 14 cajas en el orden de config::MODULES', () => {
    const boxes = visibleBoxes({ ...base, data: parsePanelData(PANELS_FULL), worktrees: 4, flows: 2 });
    expect(boxes).toEqual(['header', 'plan', 'team', 'worktrees', 'diff', 'code', 'origin', 'asked', 'said', 'flows', 'swarm', 'activity', 'recap', 'log']);
  });

  it('sesión vacía: solo las cajas que siempre están', () => {
    expect(visibleBoxes({ ...base, data: parsePanelData({}) })).toEqual(['header', 'team', 'swarm', 'activity', 'recap', 'log']);
  });

  it('plan para Cursor, un solo worktree, origen igual al último mensaje y orquestador en curso', () => {
    const d = parsePanelData({ origin: 'hola', asked: 'hola' });
    expect(visibleBoxes({ ...base, agent: 'cursor', data: d, worktrees: 1 })).toEqual(['header', 'plan', 'team', 'asked', 'swarm', 'activity', 'recap', 'log']);
    expect(visibleBoxes({ ...base, busy: true, data: d })).toContain('said');
    expect(visibleBoxes({ ...base, busy: true, streaming: 'x', data: parsePanelData({}) })).toContain('said');
    expect(visibleBoxes({ ...base, busy: false, data: d })).not.toContain('said');
  });
});
