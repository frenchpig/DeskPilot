import type { ConnectionStatus } from '../ipc/types.ts';

const INITIAL: ConnectionStatus = { state: 'connecting', transport: 'mock', features: [], latency_ms: null, attempt: 0, message: null };

/** Característica del servicio que permite el modo incremental; sin ella la app sondea con snapshots completos. */
export const DELTA_FEATURE = 'snapshot_delta_v1';

const SESSIONS_FEATURE = 'shared_sessions_v1';

/** Capacidad que falta → qué función se pierde (para explicar el modo degradado). */
const DEGRADED_BY: Readonly<Record<string, string>> = {
  library_v1: 'carpetas del servidor, GitHub, planes, documentos y uso',
  models_v1: 'catálogo de modelos',
  panel_data_v2: 'datos extendidos de los paneles',
  snapshot_delta_v1: 'actualización incremental',
};

const UPDATE = 'Actualiza el servicio cuando no haya misiones activas: detenlo y se arranca solo al abrir la app.';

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

  /** Lo que el servicio conectado no ofrece por ser anterior a esta versión (vacío con un servicio al día). */
  get missing(): string[] {
    if (!this.online) return [];
    const have = this.status.features;
    return Object.entries(DEGRADED_BY).filter(([feature]) => !have.includes(feature)).map(([, what]) => what);
  }

  /** El servicio no aloja chats (anterior a las sesiones compartidas y sin servicio acompañante). */
  get noSessions(): boolean {
    return this.online && this.status.features.length > 0 && !this.status.features.includes(SESSIONS_FEATURE);
  }

  /** Aviso visible para la barra de conexión, o `null` si todo va bien. */
  get banner(): { tone: 'info' | 'warn' | 'danger'; text: string; detail?: string } | null {
    const s = this.status;
    if (s.state === 'connecting') return { tone: 'info', text: 'Conectando con el servicio...' };
    if (s.state === 'reconnecting') return { tone: 'warn', text: `Reconectando${s.attempt > 0 ? ` (intento ${s.attempt})` : ''}...` };
    if (s.state === 'offline') return { tone: 'danger', text: s.message ?? 'Sin conexión con el servicio.' };
    if (this.noSessions) {
      return { tone: 'warn', text: 'Servicio antiguo: no puede alojar chats.', detail: `${UPDATE} Mientras tanto, las misiones siguen funcionando.` };
    }
    if (this.legacy) {
      const what = this.missing.length > 0 ? `Sin ${this.missing.join(', ')}. ` : '';
      return { tone: 'info', text: 'Servicio antiguo: los datos se actualizan cada 500 ms.', detail: `${what}${UPDATE}` };
    }
    return null;
  }
}
