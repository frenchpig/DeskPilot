import { describe, expect, it } from 'vitest';
import { runFromResult, runStatus } from './terminal.svelte.ts';

const base = {
  job: 'j1', stdout: 'ok\n', stderr: '', exit_code: 0, canceled: false, timed_out: false, truncated: false, duration_ms: 12,
};

describe('resultado de la terminal', () => {
  it('copia la salida del núcleo y marca el estado', () => {
    const run = runFromResult('echo ok', '/proj', base);
    expect(run).toMatchObject({ id: 'j1', command: 'echo ok', cwd: '/proj', stdout: 'ok\n', exitCode: 0, durationMs: 12 });
    expect(runStatus(run)).toEqual({ tone: 'ok', label: '0' });
  });

  it('distingue cancelado, tiempo agotado, error y código distinto de cero', () => {
    expect(runStatus(runFromResult('x', '/', { ...base, canceled: true, exit_code: null }))).toEqual({ tone: 'warn', label: 'cancelado' });
    expect(runStatus(runFromResult('x', '/', { ...base, timed_out: true, exit_code: null }))).toEqual({ tone: 'warn', label: 'tiempo agotado' });
    expect(runStatus(runFromResult('x', '/', { ...base, exit_code: 7 }))).toEqual({ tone: 'danger', label: '7' });
    expect(runStatus({
      id: 'e', command: 'x', cwd: '/', stdout: '', stderr: '', exitCode: null, canceled: false, timedOut: false,
      truncated: false, durationMs: 0, at: 0, error: 'cwd no es una carpeta',
    })).toEqual({ tone: 'danger', label: 'cwd no es una carpeta' });
  });
});
