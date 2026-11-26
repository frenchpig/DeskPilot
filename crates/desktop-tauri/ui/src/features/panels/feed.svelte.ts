/**
 * Datos vivos del panel lateral: paneles completos de la sesión, paneles de disco, reloj y diálogos.
 *
 * Los paneles completos (`snapshot.panels`) los conserva `PanelsStore.raw`; `SidePanel` los pasa por
 * `parsePanelData` cuando cambia su huella y esta capa guarda el resultado por sesión.
 */
import { toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import type { UsageSnapshot } from '../../lib/ipc/types.ts';
import { DEFAULT_HISTORY_FILTER, SIDE_TABS, type HistoryFilter, type SideTab } from './layout.ts';
import { parsePanelData, type PanelData } from './model.ts';

export interface FeedEntry { data: PanelData; /** Reloj local (ms) de la lectura. */ at: number }

/** Muestras de uso que se conservan por serie. */
export const SAMPLES_MAX = 60;

/** Paneles completos por sesión. */
export class PanelFeed {
  private map = $state.raw(new Map<string, FeedEntry>());

  /**
   * Lectura más reciente de una sesión.
   *
   * @param session sesión, o `null`.
   */
  entry(session: string | null): FeedEntry | null {
    return (session && this.map.get(session)) || null;
  }

  /**
   * Fija los paneles de una sesión.
   *
   * @param session sesión.
   * @param raw `snapshot.panels`.
   * @param at reloj local de la lectura.
   */
  set(session: string, raw: unknown, at = Date.now()): void {
    this.map = new Map(this.map).set(session, { data: parsePanelData(raw, at), at });
  }

  /** Olvida una sesión (se cerró o se reinició el servicio). */
  drop(session: string): void {
    if (!this.map.has(session)) return;
    const next = new Map(this.map);
    next.delete(session);
    this.map = next;
  }
}

export type DiskPanel = 'worktrees' | 'flows';
export interface DiskEntry { status: 'loading' | 'ready' | 'error'; text: string; /** `items` estructurados (`panel_items_v1`). */ items?: unknown; error: string | null; at: number }

/** Paneles que el servicio lee de disco (`session_panel`), con la última lectura buena conservada ante un fallo. */
export class DiskFeed {
  private map = $state.raw(new Map<string, DiskEntry>());
  private inflight = new Set<string>();

  entry(session: string | null, panel: DiskPanel): DiskEntry | null {
    return (session && this.map.get(`${session}\n${panel}`)) || null;
  }

  /**
   * Lee un panel de disco; si ya hay una lectura en curso para esa sesión y panel no lanza otra.
   *
   * @param ipc cliente.
   * @param session sesión.
   * @param panel `worktrees` o `flows`.
   */
  async load(ipc: IpcClient, session: string, panel: DiskPanel): Promise<void> {
    const key = `${session}\n${panel}`;
    if (this.inflight.has(key)) return;
    this.inflight.add(key);
    const prev = this.map.get(key);
    if (!prev) this.put(key, { status: 'loading', text: '', error: null, at: 0 });
    try {
      const reply = await ipc.call('session_panel', { session, panel });
      this.put(key, { status: 'ready', text: typeof reply?.content === 'string' ? reply.content : '', items: reply?.items, error: null, at: Date.now() });
    } catch (e) {
      this.put(key, { status: 'error', text: prev?.text ?? '', items: prev?.items, error: toIpcError(e).message, at: prev?.at ?? 0 });
    } finally {
      this.inflight.delete(key);
    }
  }

  private put(key: string, entry: DiskEntry): void {
    this.map = new Map(this.map).set(key, entry);
  }

  clear(): void {
    this.map = new Map();
  }
}

/** Reloj de un segundo que solo corre mientras alguna caja lo necesita (el reposo no gasta CPU). */
export class Clock {
  now = $state(Date.now());
  private users = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  /**
   * Pide que el reloj corra hasta que se llame a la función devuelta.
   *
   * @returns función que lo libera.
   */
  watch(): () => void {
    this.users += 1;
    this.now = Date.now();
    this.timer ??= setInterval(() => { this.now = Date.now(); }, 1000);
    return () => {
      this.users -= 1;
      if (this.users <= 0 && this.timer) {
        clearInterval(this.timer);
        this.timer = undefined;
        this.users = 0;
      }
    };
  }
}

/** Cajas plegadas por el usuario; sobrevive a que una caja desaparezca y vuelva. */
export class BoxState {
  private closed = $state.raw<ReadonlySet<string>>(new Set());

  isOpen(id: string): boolean {
    return !this.closed.has(id);
  }

  toggle(id: string): void {
    const next = new Set(this.closed);
    if (!next.delete(id)) next.add(id);
    this.closed = next;
  }
}

/** Pestaña elegida del panel lateral; sobrevive a cambiar de vista o de sesión. */
export const sideTab = $state<{ id: SideTab }>({ id: 'now' });

/** Filtro elegido del historial; sobrevive a cambiar de sesión y de turno. */
export const historyFilter = $state<{ id: HistoryFilter }>({ id: DEFAULT_HISTORY_FILTER });

/**
 * Pasa a la pestaña vecina del panel lateral, dando la vuelta en los extremos.
 *
 * @param step `1` la siguiente, `-1` la anterior.
 * @returns la pestaña elegida.
 */
export function stepSideTab(step: 1 | -1): SideTab {
  const at = SIDE_TABS.findIndex((t) => t.id === sideTab.id);
  sideTab.id = SIDE_TABS[(at + step + SIDE_TABS.length) % SIDE_TABS.length].id;
  return sideTab.id;
}

/** Estado de los diálogos del panel (F12 y Alt+W). */
export class PanelDialogs {
  swarm = $state(false);
  /** Clave del subagente abierto en el historial (`agentKey`); vacío ve las rondas. */
  agent = $state('');
  worktrees = $state(false);
}

/** Series de uso de la sesión de la app: una muestra por lectura de `usage_get`, para las sparklines. */
export class UsageSamples {
  private map = $state.raw(new Map<string, number[]>());

  /**
   * Serie de una ventana de un agente.
   *
   * @param key `agente:ventana`.
   */
  series(key: string): readonly number[] {
    return this.map.get(key) ?? [];
  }

  /**
   * Añade una muestra por cada ventana que trae la lectura.
   *
   * @param snapshot respuesta de `usage_get`.
   */
  record(snapshot: UsageSnapshot): void {
    const next = new Map(this.map);
    const push = (key: string, value: number): void => {
      next.set(key, [...(next.get(key) ?? []), value].slice(-SAMPLES_MAX));
    };
    for (const a of snapshot.agents) {
      if (a.five_hour) push(`${a.id}:five`, a.five_hour.utilization);
      if (a.seven_day) push(`${a.id}:week`, a.seven_day.utilization);
      if (a.context && a.context.window > 0) push(`${a.id}:ctx`, a.context.used / a.context.window);
    }
    this.map = next;
  }
}

export const feed = new PanelFeed();
export const disk = new DiskFeed();
export const clock = new Clock();
export const dialogs = new PanelDialogs();
export const boxState = new BoxState();
export const samples = new UsageSamples();
