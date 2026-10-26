import type { ConnectionStatus } from '../ipc/types.ts';

const INITIAL: ConnectionStatus = { state: 'connecting', transport: 'mock', features: [], latency_ms: null, attempt: 0, message: null };

/** Característica del servicio que permite el modo incremental; sin ella la app sondea con snapshots completos. */
export const DELTA_FEATURE = 'snapshot_delta_v1';

/** Estado del puente con el servicio. */
export class ConnectionStore {
  status = $state.raw<ConnectionStatus>(INITIAL);

  set(status: ConnectionStatus): void {
    this.status = status;
  }

  /** Hay datos fiables: conectado, aunque sea en modo degradado. */
  get online(): boolean {
    return this.status.state === 'connected' || this.status.state === 'degraded';
  }

  /** Servicio antiguo sin `snapshot_delta_v1`: modo degradado con aviso no intrusivo. */
  get legacy(): boolean {
    return this.online && !this.status.features.includes(DELTA_FEATURE);
  }

  /** Aviso visible para la barra de conexión, o `null` si todo va bien. */
  get banner(): { tone: 'info' | 'warn' | 'danger'; text: string } | null {
    const s = this.status;
    if (s.state === 'connecting') return { tone: 'info', text: 'Conectando con el servicio...' };
    if (s.state === 'reconnecting') return { tone: 'warn', text: `Reconectando${s.attempt > 0 ? ` (intento ${s.attempt})` : ''}...` };
    if (s.state === 'offline') return { tone: 'danger', text: s.message ?? 'Sin conexión con el servicio.' };
    if (this.legacy) return { tone: 'info', text: 'Servicio antiguo: se actualiza cada 500 ms. Reinícialo cuando no haya misiones activas.' };
    return null;
  }
}
