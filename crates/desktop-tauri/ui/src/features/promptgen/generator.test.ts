// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { IpcError, type IpcClient } from '../../lib/ipc/client.ts';
import { MockIpc } from '../../lib/ipc/mock.ts';
import { palette, startRuntime } from '../../lib/stores/index.ts';
import { composeIpc } from '../shell/boot.ts';
import { dialogs } from '../shell/dialogs.svelte.ts';
import { commands } from './commands.ts';
import { PromptGenerator } from './generator.svelte.ts';
import { IDEA_MAX_BYTES, ideaProblem } from './kinds.ts';
import { mockPrompt } from './mock.ts';

let ipc: MockIpc;

beforeAll(async () => {
  ipc = new MockIpc({ stream: 'off', history: 5 });
  await composeIpc(ipc, [], { '/src/features/promptgen/mock.ts': () => import('./mock.ts') });
  await startRuntime(ipc);
});

afterEach(() => vi.restoreAllMocks());

/** Cliente mínimo cuyo `prompt_generate` lo resuelve el test. */
function fake(call: (args: { kind: string; idea: string }) => Promise<string>): () => IpcClient {
  return () => ({ kind: 'mock', start: async () => undefined, call: (_cmd: string, args: { kind: string; idea: string }) => call(args) }) as unknown as IpcClient;
}

describe('validación de la idea', () => {
  it('rechaza vacía, con NUL o demasiado larga y acepta una normal', () => {
    expect(ideaProblem('  \n')).toBeTruthy();
    expect(ideaProblem('a\0b')).toBeTruthy();
    expect(ideaProblem('é'.repeat(IDEA_MAX_BYTES / 2 + 1))).toBeTruthy();
    expect(ideaProblem('é'.repeat(IDEA_MAX_BYTES / 2))).toBeNull();
    expect(ideaProblem('una app de notas')).toBeNull();
  });
});

describe('generador', () => {
  it('envía el tipo y la idea recortada y guarda el resultado', async () => {
    const seen: { kind: string; idea: string }[] = [];
    const gen = new PromptGenerator(fake(async (args) => { seen.push(args); return '## Rol'; }));
    gen.idea = '  una app  ';
    gen.kind = 'analysis';
    expect(await gen.generate()).toBe(true);
    expect(seen).toEqual([{ kind: 'analysis', idea: 'una app' }]);
    expect(gen).toMatchObject({ status: 'done', result: '## Rol', error: null });
  });

  it('con la idea vacía no llama al núcleo y deja el motivo', async () => {
    const call = vi.fn(async () => 'x');
    const gen = new PromptGenerator(fake(call));
    expect(await gen.generate()).toBe(false);
    expect(call).not.toHaveBeenCalled();
    expect(gen.status).toBe('error');
    expect(gen.error).toBeTruthy();
  });

  it('un fallo del núcleo pasa a estado de error con su mensaje', async () => {
    const gen = new PromptGenerator(fake(async () => { throw new IpcError('unavailable', 'Claude falló: sin sesión'); }));
    gen.idea = 'algo';
    expect(await gen.generate()).toBe(false);
    expect(gen).toMatchObject({ status: 'error', error: 'Claude falló: sin sesión' });
  });

  it('mientras genera ignora otra petición y marca cargando', async () => {
    let release: (v: string) => void = () => undefined;
    const call = vi.fn(() => new Promise<string>((r) => { release = r; }));
    const gen = new PromptGenerator(fake(call));
    gen.idea = 'algo';
    const first = gen.generate();
    expect(gen.status).toBe('loading');
    expect(await gen.generate()).toBe(false);
    release('listo');
    expect(await first).toBe(true);
    expect(call).toHaveBeenCalledTimes(1);
    expect(gen.result).toBe('listo');
  });

  it('copia el resultado y avisa; sin resultado no copia', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const gen = new PromptGenerator(fake(async () => 'prompt'));
    expect(await gen.copy()).toBe(false);
    gen.idea = 'algo';
    await gen.generate();
    expect(await gen.copy()).toBe(true);
    expect(writeText).toHaveBeenCalledWith('prompt');
    expect(palette.notice).toContain('copiado');
    vi.unstubAllGlobals();
  });
});

describe('servidor simulado', () => {
  it('devuelve un prompt de ejemplo por tipo con la idea dentro', async () => {
    for (const kind of ['code', 'text', 'image', 'analysis'] as const) {
      const out = await ipc.call('prompt_generate', { kind, idea: 'un portal de reservas' });
      expect(out).toContain('un portal de reservas');
    }
  });

  it('rechaza idea vacía o tipo desconocido como el núcleo', () => {
    expect(() => mockPrompt('code', '  ')).toThrow(IpcError);
    expect(() => mockPrompt('poema', 'algo')).toThrow(/desconocido/);
  });
});

describe('comando de la paleta', () => {
  it('abre el diálogo del generador', () => {
    const [open] = commands();
    expect(open).toMatchObject({ id: 'promptgen.open', title: 'Generador de prompts' });
    open.run();
    expect(dialogs.current?.id).toBe('promptgen');
    dialogs.close();
  });
});
