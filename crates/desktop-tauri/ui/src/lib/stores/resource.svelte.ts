import { toIpcError } from '../ipc/client.ts';

export type ResourceStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Dato que se carga bajo demanda: `idle` → `loading` → `ready` o `error`.
 * Una carga en curso se comparte (no se lanzan dos a la vez) y un fallo conserva el último dato bueno.
 */
export class Resource<T> {
  status = $state<ResourceStatus>('idle');
  data = $state.raw<T | null>(null);
  error = $state<string | null>(null);
  private inflight: Promise<void> | null = null;

  /**
   * Carga el dato.
   *
   * @param fetcher función que lo pide (normalmente una llamada IPC).
   * @param force si es `true`, recarga aunque ya esté `ready`.
   */
  load(fetcher: () => Promise<T>, force = false): Promise<void> {
    if (this.inflight) return this.inflight;
    if (this.status === 'ready' && !force) return Promise.resolve();
    this.status = 'loading';
    this.error = null;
    this.inflight = fetcher()
      .then((value) => {
        this.data = value;
        this.status = 'ready';
      })
      .catch((e: unknown) => {
        this.error = toIpcError(e).message;
        this.status = 'error';
      })
      .finally(() => {
        this.inflight = null;
      });
    return this.inflight;
  }

  reset(): void {
    this.status = 'idle';
    this.data = null;
    this.error = null;
  }
}
