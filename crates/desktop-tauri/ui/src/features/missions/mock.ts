/**
 * Conecta el servicio de misiones simulado al cliente IPC de la maqueta. Solo se carga con el cliente
 * simulado (import dinámico en la vista), así que no pesa en la app real.
 */
import { IpcError } from '../../lib/ipc/client.ts';
import type { MockIpc } from '../../lib/ipc/mock.ts';
import type { ConnectionStatus } from '../../lib/ipc/types.ts';
import { connection, missions } from '../../lib/stores/index.ts';
import { PROJECTS } from '../../mocks/fixtures.ts';
import { setClock } from './clock.ts';
import { MissionsSim } from './mock-sim.ts';

const FOLLOWUP = 'followup';

type AnyCall = (cmd: string, ...args: unknown[]) => Promise<unknown>;

declare global {
  interface Window {
    __missionsSim?: MissionsSim;
  }
}

/** El servicio simulado sabe aceptar y continuar revisiones: lo anuncia como capacidad `followup`. */
function announceFollowup(ipc: MockIpc): void {
  const target = ipc as unknown as { status: (...args: unknown[]) => ConnectionStatus };
  const status = target.status.bind(ipc);
  const withFollowup = (s: ConnectionStatus): ConnectionStatus => (s.features.includes(FOLLOWUP) ? s : { ...s, features: [...s.features, FOLLOWUP] });
  target.status = (...args) => withFollowup(status(...args));
  connection.set(withFollowup(connection.status));
}

/**
 * Instala el simulador: intercepta los comandos de misiones y equipos y publica cada cambio en el store.
 *
 * @param ipc cliente simulado.
 * @returns el simulador (también queda en `window.__missionsSim` para las pruebas).
 */
export function installMissionsMock(ipc: MockIpc): MissionsSim {
  if (window.__missionsSim) return window.__missionsSim;
  const sim = new MissionsSim();
  const original = ipc.call.bind(ipc) as AnyCall;
  announceFollowup(ipc);
  setClock(() => sim.now);
  sim.onChange = (board) => missions.set(board);
  missions.set(sim.board(null));
  ipc.call = (async (cmd: string, ...args: unknown[]) => {
    const params = (args[0] ?? {}) as Record<string, unknown>;
    if (cmd === 'projects_get') {
      ipc.calls.push({ cmd, args: params });
      return { revision: 'mock', projects: PROJECTS.map((p) => ({ name: p.name, path: p.path, last_used: 0 })) };
    }
    if (cmd.startsWith('mission_') || cmd.startsWith('team_') || cmd === 'sync_select_mission') {
      ipc.calls.push({ cmd, args: params });
      if (ipc.opts.latencyMs > 0) await new Promise((r) => setTimeout(r, ipc.opts.latencyMs));
      try {
        const reply = sim.handle(cmd, params);
        if (reply !== undefined || cmd === 'sync_select_mission') return reply;
      } catch (e) {
        if (e instanceof IpcError) throw e;
        throw new IpcError('unavailable', String(e));
      }
    }
    return original(cmd, ...args);
  }) as typeof ipc.call;
  window.__missionsSim = sim;
  return sim;
}
