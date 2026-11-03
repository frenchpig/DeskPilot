// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { IpcClient } from '../../lib/ipc/client.ts';
import { connection, startRuntime } from '../../lib/stores/index.ts';
import { MissionsController } from './controller.svelte.ts';
import { MissionsSim } from './mock-sim.ts';
import MissionView from './MissionView.svelte';

const NOW = 2_000_000_000;
const LONG_REPORT = `Resultado A.\n${'Detalle del trabajo hecho y pendiente. '.repeat(30)}\nFIN-DEL-INFORME`;

/** Cliente que delega las misiones en el simulador y registra las órdenes enviadas. */
function fakeIpc(sim: MissionsSim, calls: string[]): IpcClient {
  return {
    kind: 'mock' as const,
    async start() {
      return () => undefined;
    },
    async call(cmd: string, ...rest: unknown[]) {
      calls.push(cmd);
      const reply = sim.handle(cmd, (rest[0] ?? {}) as Record<string, unknown>);
      if (reply !== undefined || cmd === 'sync_select_mission') return reply;
      return cmd === 'settings_get' ? { keys: {}, fields: [] } : [];
    },
  } as unknown as IpcClient;
}

describe('MissionView: foco, confirmaciones y motivos visibles', () => {
  let sim: MissionsSim;
  let ctl: MissionsController;
  let calls: string[];
  let target: HTMLElement;
  let app: ReturnType<typeof mount> | null;

  beforeAll(() => {
    connection.set({ state: 'connected', transport: 'mock', attempt: 0, message: null, features: ['followup'], latency_ms: 1 });
  });

  beforeEach(async () => {
    sim = new MissionsSim();
    calls = [];
    await startRuntime(fakeIpc(sim, calls));
    calls.length = 0;
    ctl = new MissionsController();
    ctl.absorb(sim.board(null));
    target = document.body.appendChild(document.createElement('div'));
    app = null;
  });
  afterEach(() => {
    if (app) unmount(app);
    target.remove();
  });

  const idOf = (objective: string): string => [...sim.missions.values()].find((m) => m.objective.includes(objective))!.id;
  const button = (name: string): HTMLButtonElement => {
    const found = [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
    if (!found) throw new Error(`no hay botón «${name}»`);
    return found;
  };
  const buttons = (name: string): HTMLButtonElement[] => [...target.querySelectorAll('button')].filter((b) => b.textContent?.trim() === name);

  async function show(objective: string): Promise<void> {
    await ctl.open(idOf(objective));
    app = mount(MissionView, { target, props: { ctl, now: NOW } });
    flushSync();
  }

  async function click(el: HTMLElement): Promise<void> {
    el.click();
    await tick();
    flushSync();
  }

  it('Cancelar enfoca la confirmación, nombra la consecuencia y devuelve el foco al descartar', async () => {
    await show('contrato de pagos');
    await click(button('Cancelar'));
    expect(document.activeElement).toBe(button('Confirmar cancelación'));
    expect(target.querySelector('#mission-head-notes')?.textContent).toContain('interrumpe a los agentes');
    expect(button('Confirmar cancelación').getAttribute('aria-describedby')).toBe('mission-head-notes');
    await click(button('No cancelar'));
    expect(document.activeElement).toBe(button('Cancelar'));
    expect(calls).not.toContain('mission_cancel');
  });

  it('confirmar la cancelación envía la orden y deja el foco en un control visible', async () => {
    await show('contrato de pagos');
    await click(button('Cancelar'));
    await click(button('Confirmar cancelación'));
    expect(calls).toContain('mission_cancel');
    expect(document.activeElement?.tagName).toBe('BUTTON');
  });

  it('en revisión pausada «Reanudar» no se repite, el cierre pide confirmación y el informe se lee completo', async () => {
    await show('Pulir el instalador');
    ctl.detail = { ...ctl.detail!, report: LONG_REPORT };
    flushSync();
    expect(buttons('Reanudar')).toHaveLength(1);
    expect(target.querySelector('details.report .report__text')?.textContent).toContain('FIN-DEL-INFORME');
    expect(target.querySelector('details.report summary')?.textContent).toBe('Ver informe completo');

    await click(button('Aceptar y cerrar'));
    expect(calls).not.toContain('mission_accept');
    expect(document.activeElement).toBe(button('Confirmar cierre'));
    expect(target.querySelector('#status-band-notes')?.textContent).toContain('la misión queda lista');
    await click(button('No cerrar'));
    expect(document.activeElement).toBe(button('Aceptar y cerrar'));
    expect(calls).not.toContain('mission_accept');

    await click(button('Aceptar y cerrar'));
    await click(button('Confirmar cierre'));
    expect(calls).toContain('mission_accept');
  });

  it('los botones bloqueados explican el motivo con texto visible, no solo con title', async () => {
    await show('Documentar la API pública');
    expect(button('Pausar').disabled).toBe(true);
    expect(target.querySelector('#mission-head-notes')?.textContent).toContain('la misión ya terminó');
    expect(target.querySelector('button[title]')).toBeNull();
  });

  it('al pausar una misión en marcha queda un único «Reanudar», el de la franja', async () => {
    await show('contrato de pagos');
    await click(button('Pausar'));
    await vi.waitFor(() => {
      flushSync();
      expect(buttons('Reanudar')).toHaveLength(1);
    });
    expect(target.querySelector('.band')?.contains(button('Reanudar'))).toBe(true);
  });
});
