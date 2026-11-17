import { describe, expect, it } from 'vitest';
import type { SwarmAgent } from '../panels/model.ts';
import { loadSwarmOpen, saveSwarmOpen, SWARM_FOLD_KEY } from './swarm-fold.ts';
import { agentInitials, elapsedText, isFailed, looksLikeCommand, pinnedFailures, recentTools, shortCommand, shortTitle, workingText } from './swarm-summary.ts';

describe('iniciales del avatar', () => {
  it('usa el tipo y, si es genérico o falta, el título', () => {
    expect(agentInitials({ kind: 'Explore', label: 'x' })).toBe('EX');
    expect(agentInitials({ kind: 'code-reviewer', label: 'x' })).toBe('CR');
    expect(agentInitials({ kind: 'general-purpose', label: 'leer logs 5' })).toBe('LL');
    expect(agentInitials({ kind: '', label: '··· 42' })).toBe('?');
  });
});

describe('fallidos fijados y duración', () => {
  const run = (id: string, done: string | null): SwarmAgent => ({ id, label: id, done } as SwarmAgent);

  it('solo fija los que terminaron sin completar y no se quitaron', () => {
    const list = [run('a', null), run('b', 'completed'), run('c', 'failed'), run('d', 'killed')];
    expect(list.map(isFailed)).toEqual([false, false, true, true]);
    expect(pinnedFailures(list, new Set(['d']), (x) => x.id).map((x) => x.id)).toEqual(['c']);
    expect(pinnedFailures([], new Set(), (x) => x.id)).toEqual([]);
  });

  it('formatea segundos y minutos; valores inválidos cuentan como cero', () => {
    expect(elapsedText(8_400)).toBe('8 s');
    expect(elapsedText(125_000)).toBe('2 min 05 s');
    expect(elapsedText(Number.NaN)).toBe('0 s');
    expect(elapsedText(-5)).toBe('0 s');
  });
});

const agent = (lastTool: string): SwarmAgent => ({ id: lastTool, label: 'x', lastTool } as SwarmAgent);
const storage = (initial?: string) => {
  const map = new Map<string, string>(initial === undefined ? [] : [[SWARM_FOLD_KEY, initial]]);
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
};

describe('títulos del swarm', () => {
  it('reduce un comando encadenado a lo que ejecuta', () => {
    const raw = 'cd /home/wiwo/vacio/agent-team-claude ; cargo test -p agent-team-desktop 2>&1 | head -20';
    expect(shortCommand(raw)).toBe('cargo test');
    expect(shortCommand('cd /x && git status --short')).toBe('git status');
    expect(shortCommand('RUST_LOG=debug sudo ls -la /tmp')).toBe('ls');
    expect(shortCommand('/usr/bin/rg -n foo src')).toBe('rg');
    expect(shortCommand('pnpm   check')).toBe('pnpm check');
  });

  it('una descripción no se toca y un comando conserva el texto completo para el tooltip', () => {
    expect(shortTitle('Revisar el módulo de sesiones')).toEqual({ text: 'Revisar el módulo de sesiones', full: 'Revisar el módulo de sesiones' });
    const raw = 'cd /h ; cargo test | head -20';
    expect(shortTitle(raw)).toEqual({ text: 'cargo test', full: raw });
  });

  it('solo la primera línea cuenta como título', () => {
    expect(shortTitle('Explorar\nmás detalle').text).toBe('Explorar');
    expect(shortTitle('cargo build\n--release').text).toBe('cargo build');
  });

  it('distingue comandos de descripciones con barras o punto y coma', () => {
    expect(looksLikeCommand('./scripts/run.sh --all')).toBe(true);
    expect(looksLikeCommand('FOO=1 node a.js')).toBe(true);
    expect(looksLikeCommand('Comparar A | B; elegir')).toBe(false);
    expect(looksLikeCommand('')).toBe(false);
  });
});

describe('resumen del swarm', () => {
  it('toma las últimas herramientas distintas, la más reciente primero, y salta las vacías', () => {
    const agents = [agent('Read a.rs'), agent(''), agent('cd /x ; cargo test | head'), agent('Read a.rs'), agent('cargo test -p b')];
    expect(recentTools(agents).map((t) => t.text)).toEqual(['cargo test', 'Read a.rs']);
    expect(recentTools(agents)[0].full).toBe('cargo test -p b');
  });

  it('respeta el máximo y tolera una lista vacía', () => {
    const agents = ['a', 'b', 'c', 'd', 'e'].map((x) => agent(`Read ${x}`));
    expect(recentTools(agents, 3).map((t) => t.text)).toEqual(['Read e', 'Read d', 'Read c']);
    expect(recentTools([])).toEqual([]);
  });

  it('dice cuántos trabajan', () => {
    expect(workingText(7)).toBe('7 trabajando');
  });
});

describe('estado plegado del swarm', () => {
  it('parte plegado y recuerda lo que se guardó', () => {
    const s = storage();
    expect(loadSwarmOpen(s)).toBe(false);
    saveSwarmOpen(true, s);
    expect(loadSwarmOpen(s)).toBe(true);
    saveSwarmOpen(false, s);
    expect(loadSwarmOpen(s)).toBe(false);
  });

  it('un valor raro, sin almacenamiento o con almacenamiento que falla no rompe', () => {
    expect(loadSwarmOpen(storage('quizá'))).toBe(false);
    expect(loadSwarmOpen(null)).toBe(false);
    expect(() => saveSwarmOpen(true, null)).not.toThrow();
    const broken = { getItem: () => { throw new Error('bloqueado'); }, setItem: () => { throw new Error('lleno'); } };
    expect(loadSwarmOpen(broken)).toBe(false);
    expect(() => saveSwarmOpen(true, broken)).not.toThrow();
  });
});
