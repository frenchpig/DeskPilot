import { toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import type { UpdateInfo } from '../../lib/ipc/types.ts';
import { palette, rt } from '../../lib/stores/index.ts';

const MS_PER_MINUTE = 60_000;

/** Textos del aviso de actualización. */
export const UPDATE_COPY = {
  available: (version: string) => `Hay una versión nueva de DeskPilot (${version}).`,
  action: 'Actualizar y reiniciar',
  later: 'Más tarde',
  retry: 'Reintentar',
  close: 'Cerrar',
  installing: 'Descargando e instalando la actualización… DeskPilot se reiniciará solo.',
  upToDate: 'DeskPilot está al día.',
} as const;

/** Lo que el almacén necesita del exterior: el cliente IPC y el canal de avisos. */
export interface UpdateDeps {
  ipc: () => Pick<IpcClient, 'call'>;
  say: (text: string) => void;
}

/**
 * Intervalo entre comprobaciones en milisegundos.
 *
 * @param minutes minutos configurados (`update_check_minutes`).
 * @returns `null` si no hay comprobación periódica (0, negativo o no finito).
 */
export function checkIntervalMs(minutes: number): number | null {
  return Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes * MS_PER_MINUTE) : null;
}

/** Estado de la auto-actualización: versión nueva, instalación en curso y error visible. */
export class UpdateStore {
  /** Versión nueva ofrecida por el núcleo, o `null`. */
  available = $state.raw<UpdateInfo | null>(null);
  installing = $state(false);
  /** Último fallo (de la búsqueda o de la instalación); persiste hasta que se cierre. */
  error = $state<string | null>(null);
  private dismissed = $state<string | null>(null);
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly deps: UpdateDeps) {}

  /** Hay algo que enseñar: una versión no pospuesta, una instalación en curso o un error. */
  get visible(): boolean {
    return this.installing || this.error !== null || (this.available !== null && this.available.version !== this.dismissed);
  }

  /**
   * Busca una versión nueva ahora y programa las siguientes según `update_check_minutes`. Llamarlo otra vez
   * reinicia el temporizador.
   */
  async start(): Promise<void> {
    this.stop();
    const minutes = await this.configuredMinutes();
    const every = checkIntervalMs(minutes);
    if (every !== null) this.timer = setInterval(() => void this.check(), every);
    await this.check();
  }

  /** Detiene la comprobación periódica. */
  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /**
   * Consulta al núcleo. Una comprobación automática fallida no molesta (sin red, o aún sin versión publicada):
   * solo la búsqueda manual muestra el fallo.
   *
   * @param manual la pidió la persona: avisa también de que ya está al día y muestra el fallo.
   */
  async check(manual = false): Promise<void> {
    if (this.installing) return;
    try {
      this.available = await this.deps.ipc().call('update_check');
      if (manual && this.available === null) this.deps.say(UPDATE_COPY.upToDate);
    } catch (e) {
      if (manual) this.error = toIpcError(e).message;
    }
  }

  /** Descarga e instala la versión ofrecida; en Windows el instalador cierra y reabre la aplicación. */
  async install(): Promise<void> {
    if (this.installing) return;
    this.installing = true;
    this.error = null;
    try {
      await this.deps.ipc().call('update_install');
    } catch (e) {
      this.error = toIpcError(e).message;
    } finally {
      this.installing = false;
    }
  }

  /** Pospone la versión ofrecida (vuelve a salir con una más nueva) y cierra el error. */
  dismiss(): void {
    this.dismissed = this.available?.version ?? null;
    this.error = null;
  }

  private async configuredMinutes(): Promise<number> {
    try {
      return (await this.deps.ipc().call('local_config_get')).update_check_minutes;
    } catch {
      return 0;
    }
  }
}

/** Instancia de la aplicación, sobre el cliente IPC del runtime. */
export const updates = new UpdateStore({ ipc: () => rt().ipc, say: (text) => palette.say(text) });
