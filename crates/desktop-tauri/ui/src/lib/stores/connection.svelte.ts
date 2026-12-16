import type { ConnectionStatus, ServiceHealth, ServiceNotice } from '../ipc/types.ts';

const INITIAL: ConnectionStatus = { state: 'connecting', transport: 'mock', features: [], latency_ms: null, attempt: 0, message: null };

/** Servicio sano (también lo que ve la UI con un servicio anterior a `status.health`). */
const HEALTHY: ServiceHealth = { safe_mode: false, degraded: false, persistent_failure: false };

/** Avisos de la salud del servicio; todos se resuelven reiniciándolo. */
export const HEALTH_COPY = {
  persistent: {
    text: 'El servicio no logra guardar o procesar sus datos.',
    detail: 'Lleva varios intentos seguidos fallando: los cambios recientes pueden no estar guardados. Reiniciar el servicio suele resolverlo.',
  },
  degraded: {
    text: 'El servicio va en modo degradado: trabaja más despacio a propósito para recuperarse.',
    detail: 'Espacia los guardados y limita las recargas completas por consumo alto o lentitud. Si no se recupera solo, reinícialo.',
  },
  safe: {
    text: 'Servicio en modo seguro: sin paneles restaurados ni sesiones reanudadas.',
    detail: 'Arrancó así para recuperarse de caídas repetidas. Reiniciar el servicio lo devuelve a la normalidad.',
  },
} as const;

/** Sin reinicio del servicio en curso (también lo que ve la UI con un servicio sin `drain_v1`, que nunca emite el mensaje). */
const IDLE_SERVICE: ServiceNotice = { phase: 'normal', busy: null, interrupted: null };

/** Textos del reinicio gracioso del servicio. */
export const SERVICE_COPY = {
  draining: 'Reiniciando el servicio para actualizar…',
  restarting: 'Reconectando… el servicio se está reiniciando.',
  /** Solo tras un reinicio ordenado (`start_cause: graceful_restart`): ahí sí se reanudan solas. */
  updated: 'Servicio reiniciado; reanudando las sesiones que estaban en marcha.',
  /** Tras una caída: nada se reanuda solo. */
  recovered: 'El servicio se reinició tras una caída',
  /** Rechazo de crear o reabrir una sesión mientras el servicio drena. */
  retry: 'El servicio se está reiniciando; reintenta en unos segundos.',
} as const;

/**
 * Aviso tras una caída del servicio.
 *
 * @param interrupted sesiones que quedaron interrumpidas, o `null` si el servicio no lo informa.
 * @returns «El servicio se reinició tras una caída; 2 sesiones quedaron interrumpidas.»
 */
export function recoveredText(interrupted: number | null): string {
  if (!interrupted) return `${SERVICE_COPY.recovered}.`;
  const what = interrupted === 1 ? '1 sesión quedó interrumpida' : `${interrupted} sesiones quedaron interrumpidas`;
  return `${SERVICE_COPY.recovered}; ${what}.`;
}

/** «esperando 1 turno» / «esperando 3 turnos»; vacío si no se sabe o ya no falta ninguno. */
function waitingFor(busy: number | null): string {
  return busy ? ` esperando ${busy} ${busy === 1 ? 'turno' : 'turnos'}` : '';
}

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

  /** Fase del reinicio gracioso del servicio (`normal` si no hay o el servicio no lo soporta). */
  service = $state.raw<ServiceNotice>(IDLE_SERVICE);

  /** Salud del servicio (`status.health`). */
  health = $state.raw<ServiceHealth>(HEALTHY);

  set(status: ConnectionStatus): void {
    this.status = status;
  }

  setHealth(health: ServiceHealth): void {
    this.health = health;
  }

  /** Cursor se ofrece salvo con el servicio nativo de Windows, que no lo soporta. */
  get cursorAvailable(): boolean {
    return this.status.transport !== 'native';
  }

  /** Hay algo que avisar de la salud del servicio. */
  get unhealthy(): boolean {
    return this.health.persistent_failure || this.health.degraded || this.health.safe_mode;
  }

  /** Se ofrece «Reiniciar servicio»: está caído o reconectando, o su salud lo pide; no mientras ya se reinicia. */
  get canRestart(): boolean {
    return !this.restartInProgress && (this.unhealthy || this.status.state === 'offline' || this.status.state === 'reconnecting');
  }

  setService(notice: ServiceNotice): void {
    this.service = notice;
  }

  /** El servicio espera a que terminen los turnos para reiniciarse: lo nuevo se encola y crear sesiones se rechaza. */
  get draining(): boolean {
    return this.service.phase === 'draining';
  }

  /** Hay un reinicio gracioso en curso o recién terminado (el banner lo explica). */
  get restartInProgress(): boolean {
    return this.service.phase !== 'normal';
  }

  /** Hay datos fiables: conectado, aunque sea en modo degradado. */
  get online(): boolean {
    return this.status.state === 'connected' || this.status.state === 'degraded';
  }

  /** El enlace está en `reconnecting` u `offline`: lo último que se vio de las sesiones ya no está confirmado. */
  get linkLost(): boolean {
    return this.status.state === 'reconnecting' || this.status.state === 'offline';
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
    const phase = this.service.phase;
    if (s.state === 'offline') return { tone: 'danger', text: s.message ?? 'Sin conexión con el servicio.' };
    if (phase === 'draining') return { tone: 'info', text: `${SERVICE_COPY.draining}${waitingFor(this.service.busy)}` };
    if (phase === 'restarting') return { tone: 'warn', text: SERVICE_COPY.restarting };
    if (s.state === 'connecting') return { tone: 'info', text: 'Conectando con el servicio...' };
    if (s.state === 'reconnecting') return { tone: 'warn', text: `Reconectando${s.attempt > 0 ? ` (intento ${s.attempt})` : ''}...` };
    if (phase === 'updated') return { tone: 'info', text: SERVICE_COPY.updated };
    if (phase === 'recovered') {
      return { tone: 'warn', text: recoveredText(this.service.interrupted), detail: 'Reanuda cada sesión desde su pestaña cuando quieras.' };
    }
    if (this.health.persistent_failure) return { tone: 'danger', ...HEALTH_COPY.persistent };
    if (this.health.degraded) return { tone: 'warn', ...HEALTH_COPY.degraded };
    if (this.health.safe_mode) return { tone: 'warn', ...HEALTH_COPY.safe };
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
