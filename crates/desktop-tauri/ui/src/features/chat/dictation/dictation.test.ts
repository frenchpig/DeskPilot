import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
let status = 'ready';
let transcript = 'hola mundo';
const say = vi.fn();

vi.mock('../../../lib/stores/index.ts', () => ({
  palette: { say: (message: string) => say(message) },
  rt: () => ({
    ipc: {
      call: async (cmd: string) => {
        calls.push(cmd);
        if (cmd === 'dictation_status') return status;
        if (cmd === 'dictation_transcribe') return transcript;
        return undefined;
      },
    },
  }),
}));

const cancelled: boolean[] = [];
let pending: Promise<void> = Promise.resolve();
vi.mock('./recorder.ts', () => ({
  startRecording: async () => {
    await pending;
    const index = cancelled.push(false) - 1;
    return { stop: async () => new Float32Array([0.1, 0.2]), cancel: () => { cancelled[index] = true; } };
  },
}));

import { dictation } from './dictation.svelte.ts';

describe('dictation', () => {
  beforeEach(() => {
    dictation.cancel();
    calls.length = 0;
    cancelled.length = 0;
    status = 'ready';
    transcript = 'hola mundo';
    pending = Promise.resolve();
    say.mockClear();
  });

  it('graba, transcribe y entrega el texto', async () => {
    const deliver = vi.fn();
    await dictation.toggle(deliver);
    expect(dictation.state).toBe('recording');
    await dictation.toggle(deliver);
    expect(deliver).toHaveBeenCalledWith('hola mundo');
    expect(dictation.state).toBe('idle');
  });

  it('un segundo clic mientras arranca no abre otra grabación', async () => {
    let release!: () => void;
    pending = new Promise<void>((resolve) => { release = resolve; });
    const first = dictation.toggle(vi.fn());
    await dictation.toggle(vi.fn());
    release();
    await first;
    expect(cancelled).toEqual([false]);
    expect(calls.filter((c) => c === 'dictation_status')).toHaveLength(1);
  });

  it('cancelar mientras arranca libera la grabación y no deja el estado activo', async () => {
    let release!: () => void;
    pending = new Promise<void>((resolve) => { release = resolve; });
    const started = dictation.toggle(vi.fn());
    await Promise.resolve();
    dictation.cancel();
    release();
    await started;
    expect(cancelled).toEqual([true]);
    expect(dictation.state).toBe('idle');
  });

  it('cancelar durante la transcripción no entrega el texto', async () => {
    const deliver = vi.fn();
    await dictation.toggle(deliver);
    const finishing = dictation.toggle(deliver);
    dictation.cancel();
    await finishing;
    expect(deliver).not.toHaveBeenCalled();
    expect(dictation.state).toBe('idle');
  });

  it('texto vacío avisa y no entrega nada', async () => {
    transcript = '';
    const deliver = vi.fn();
    await dictation.toggle(deliver);
    await dictation.toggle(deliver);
    expect(deliver).not.toHaveBeenCalled();
    expect(say).toHaveBeenLastCalledWith('No se entendió ninguna palabra.');
  });

  it('sin motor instalado lo descarga y vuelve a reposo', async () => {
    status = 'missing';
    await dictation.toggle(vi.fn());
    expect(calls).toContain('dictation_install');
    expect(dictation.state).toBe('idle');
  });
});
