import type { IpcClient } from '../lib/ipc/client.ts';
import type { CallableName, SyncMsg } from '../lib/ipc/types.ts';

type Handler = (args: Record<string, unknown>) => unknown;

/**
 * Cliente IPC guionado para las pruebas unitarias: cada comando responde lo que diga su manejador
 * (un valor se devuelve tal cual; una excepción lanzada se propaga) y todas las llamadas quedan en `calls`.
 */
export class FakeIpc implements IpcClient {
  readonly kind = 'mock' as const;
  readonly calls: { cmd: string; args: Record<string, unknown> }[] = [];

  constructor(private readonly handlers: Partial<Record<CallableName, Handler>> = {}) {}

  async start(_onMessage: (msg: SyncMsg) => void): Promise<() => void> {
    return () => undefined;
  }

  async call(cmd: CallableName, ...args: unknown[]): Promise<never> {
    const input = (args[0] ?? {}) as Record<string, unknown>;
    this.calls.push({ cmd, args: input });
    const handler = this.handlers[cmd];
    if (!handler) throw new Error(`FakeIpc: sin manejador para ${cmd}`);
    return handler(input) as never;
  }

  async uploadBytes(): Promise<never> {
    throw new Error('FakeIpc: sin subida de adjuntos');
  }

  /** Argumentos de las llamadas a un comando, en orden. */
  of(cmd: CallableName): Record<string, unknown>[] {
    return this.calls.filter((c) => c.cmd === cmd).map((c) => c.args);
  }
}
