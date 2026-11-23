// @vitest-environment happy-dom
/**
 * Las 13 cajas del panel con fixtures de `panel_data` y el servidor simulado: orden, contenido (snapshot de texto),
 * plegado, aperturas de diálogos y diálogos con datos.
 */
import { flushSync, mount, tick, unmount } from 'svelte';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MockIpc } from '../../lib/ipc/mock.ts';
import { rt, sessions, settings, startRuntime } from '../../lib/stores/index.ts';
import { loadDetail } from '../../lib/theme/detail.svelte.ts';
import { DEFAULT_SKIN } from '../../lib/theme/registry.ts';
import { FLOWS_TEXT, PANELS_EMPTY, PANELS_EXTENDED, PANELS_FULL, PANELS_V2, WORKTREES_TEXT } from './fixtures.ts';
import { boxState, dialogs, disk, feed, historyFilter } from './feed.svelte.ts';
import { DEFAULT_HISTORY_FILTER } from './layout.ts';
import SidePanel from './SidePanel.svelte';
import UsageView from './UsageView.svelte';
import ToolRow from '../chat/ToolRow.svelte';
import SwarmHistory from './SwarmHistory.svelte';
import { agentKey, parsePanelData } from './model.ts';
import { openSwarmHistory, openWorktrees } from './api.ts';

/** Reloj fijo: los reinicios de las ventanas de uso y las duraciones de fase salen siempre igual. */
const NOW_MS = 1_792_000_000_000;

interface Patchable { data: Map<string, { panels: unknown; panelsRev: number }>; dispatch: (cmd: string, args: Record<string, unknown>) => unknown }

/** Sustituye los paneles de `s1` y atiende `session_panel` con los textos de fixture. */
function feedMock(mock: MockIpc, panels: unknown, disk: { worktrees: string; flows: string } = { worktrees: WORKTREES_TEXT, flows: FLOWS_TEXT }): void {
  const m = mock as unknown as Patchable;
  const s1 = m.data.get('s1');
  if (!s1) throw new Error('el mock no tiene s1');
  s1.panels = panels;
  s1.panelsRev += 1;
  const dispatch = m.dispatch.bind(m);
  m.dispatch = (cmd, args) => (cmd === 'session_panel' ? { content: disk[args.panel as 'worktrees' | 'flows'] } : dispatch(cmd, args));
}

/** Texto de una caja sin la mascota: se carga bajo demanda (su ASCII aparecería según el momento) y no es contenido. */
function text(el: Element | null): string {
  if (!el) return '';
  const copy = el.cloneNode(true) as Element;
  for (const figure of copy.querySelectorAll('.mascot, .am, .gm, .cm, .ca, .ca-cq')) figure.remove();
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function boxes(root: ParentNode): Record<string, string> {
  return Object.fromEntries([...root.querySelectorAll('[data-box]')].map((el) => [el.getAttribute('data-box') as string, text(el.querySelector('.box__body'))]));
}

async function settle(root: ParentNode, expected: number): Promise<void> {
  await vi.waitFor(() => expect(root.querySelectorAll('[data-box]').length).toBe(expected), { timeout: 3000 });
}

/** Elige un filtro del historial por su rótulo y monta la caja que reutiliza. */
function pick(root: ParentNode, label: string): void {
  const chip = [...root.querySelectorAll<HTMLButtonElement>('.hist__chip')].find((b) => b.textContent === label);
  if (!chip) throw new Error(`el historial no ofrece el filtro «${label}»`);
  chip.click();
  flushSync();
}

/** Texto de las cajas del panel y, recorriendo los filtros del historial, de todas las que ese reutiliza (deja elegido el filtro de partida). */
function allBoxes(root: ParentNode): Record<string, string> {
  const found = boxes(root);
  const start = root.querySelector('.hist__chip[aria-pressed="true"]')?.textContent ?? '';
  for (const chip of [...root.querySelectorAll<HTMLButtonElement>('.hist__chip')]) {
    pick(root, chip.textContent ?? '');
    Object.assign(found, boxes(root));
  }
  pick(root, start);
  return found;
}

let mock: MockIpc;
const mounted: object[] = [];

describe('identidad y actividad de subagentes', () => {
  afterEach(clear);

  it('un encargo muestra sus hijos de la ronda actual y anterior sin mezclar otro encargo', () => {
    sessions.open('s1');
    feed.set('s1', { agents: [
      { id: 'a', tool_use_id: 'call-a', label: 'Hijo correcto', done: null },
      { id: 'b', tool_use_id: 'call-b', label: 'Hijo ajeno', done: null },
    ], past_rounds: [[{ id: 'old', tool_use_id: 'call-a', label: 'Hijo anterior', done: 'completed' }]] });
    const target = document.body.appendChild(document.createElement('div'));
    mounted.push(mount(ToolRow, { target, props: { id: 'call-a', name: 'Agent', label: 'Encargo', kind: 'Spawn', status: 'Running', detail: '' } }));
    flushSync();
    target.querySelector<HTMLButtonElement>('.tool__line')!.click();
    flushSync();
    expect(target.textContent).toContain('Hijo correcto');
    expect(target.textContent).toContain('Hijo anterior');
    expect(target.textContent).not.toContain('Hijo ajeno');
  });

  it('el inspector muestra herramientas, errores y resultado solo del hijo elegido', async () => {
    const data = parsePanelData({ agents: [{ id: 'sibling', tool_use_id: 'call', label: 'Ajeno', done: null }, { id: 'child', tool_use_id: 'call', label: 'Revisar', done: 'errored', summary: 'Falló el comando' }], agent_activity: {
      call: [{ kind: 'tool', text: 'cargo test', at: 1, tool_id: 't1', tool_name: 'Bash', file: '/repo/app.rs' }, { kind: 'error', text: 'test fallido', at: 2, tool_id: 't1' }, { kind: 'message', text: 'Ajeno', at: 3, agent_id: 'sibling' }],
      other: [{ kind: 'message', text: 'Ajeno', at: 3 }],
    } });
    const target = document.body.appendChild(document.createElement('div'));
    mounted.push(mount(SwarmHistory, { target, props: { data, at: NOW_MS, selected: agentKey(data.agents[1]) } }));
    flushSync();
    await tick();
    expect(target.querySelectorAll('.trace')).toHaveLength(2);
    expect(target.querySelector('.trace[data-error="true"]')?.textContent).toContain('test fallido');
    expect(target.textContent).toContain('cargo test');
    expect(target.textContent).not.toContain('Ajeno');
    expect(target.textContent).toContain('Falló el comando');
    expect(target.querySelector('.trace[data-error="true"]')?.textContent).toContain('Bash');
    expect(target.textContent).toContain('/repo/app.rs');
    const search = target.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'no existe';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(target.querySelectorAll('.trace')).toHaveLength(0);
    expect(target.textContent).toContain('No hay eventos que coincidan');
  });
});

beforeAll(async () => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW_MS);
  await loadDetail(DEFAULT_SKIN, true);
  mock = new MockIpc({ stream: 'off', history: 5 });
  feedMock(mock, PANELS_FULL);
  await startRuntime(mock);
  await rt().sync.show('s1');
});

/** Desmonta lo montado y deja el DOM y los paneles de `s1` como al principio. */
function clear(): void {
  for (const app of mounted.splice(0)) void unmount(app);
  document.body.replaceChildren();
  feed.drop('s1');
  disk.clear();
  historyFilter.id = DEFAULT_HISTORY_FILTER;
}

afterAll(() => {
  clear();
  vi.restoreAllMocks();
});

function render(component: typeof SidePanel | typeof UsageView): HTMLElement {
  const target = document.body.appendChild(document.createElement('div'));
  mounted.push(mount(component as typeof SidePanel, { target }));
  return target;
}

describe('SidePanel con la sesión completa', () => {
  let side: HTMLElement;
  beforeAll(async () => {
    side = render(SidePanel);
    await settle(side, 8);
  });
  afterAll(clear);

  it('monta las cajas repartidas en secciones sin caja del agente; el swarm activo encabeza «Ahora» y marca la pestaña', () => {
    expect([...side.querySelectorAll('[data-box]')].map((el) => el.getAttribute('data-box'))).toEqual([
      'swarm', 'plan', 'activity', 'flows', 'diff', 'worktrees', 'code', 'said',
    ]);
    expect(side.querySelector('[data-box="header"]')).toBeNull();
    expect([...side.querySelectorAll('.side__pane')].map((p) => (p as HTMLElement).hidden)).toEqual([false, true, true]);
    expect(side.querySelector('#side-tab-now .side__live')).not.toBeNull();
  });

  it('el historial ofrece los cinco filtros, abre en «Dicho» y cada uno monta la caja existente', () => {
    const chips = [...side.querySelectorAll<HTMLButtonElement>('.hist__chip')];
    expect(chips.map((c) => c.textContent)).toEqual(['Origen', 'Preguntado', 'Dicho', 'Resumen', 'Log']);
    expect(chips.map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false', 'false']);
    const shown: string[] = [];
    for (const [label, id] of [['Origen', 'origin'], ['Preguntado', 'asked'], ['Dicho', 'said'], ['Resumen', 'recap'], ['Log', 'log']] as const) {
      pick(side, label);
      shown.push(side.querySelector('.hist [data-box]')?.getAttribute('data-box') ?? '');
      expect(side.querySelectorAll('.hist [data-box]')).toHaveLength(1);
      expect(shown.at(-1)).toBe(id);
    }
    pick(side, 'Dicho');
  });

  it('contenido de cada caja (snapshot de texto)', () => {
    expect(allBoxes(side)).toMatchSnapshot();
  });

  it('plegar una caja oculta su cuerpo y la recuerda', () => {
    const toggle = side.querySelector<HTMLButtonElement>('[data-box="plan"] .box__toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    toggle.click();
    flushSync();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(side.querySelector('#box-plan')?.hasAttribute('hidden')).toBe(true);
    expect(boxState.isOpen('plan')).toBe(false);
    toggle.click();
    flushSync();
    expect(side.querySelector('#box-plan')?.hasAttribute('hidden')).toBe(false);
  });

  it('los botones de swarm y worktrees abren sus diálogos y api los abre aunque el panel esté oculto', () => {
    side.querySelector<HTMLButtonElement>('[data-box="swarm"] .swarm__history')?.click();
    expect(dialogs.swarm).toBe(true);
    dialogs.swarm = false;
    side.querySelector<HTMLButtonElement>('[data-box="worktrees"] .wt__open')?.click();
    expect(dialogs.worktrees).toBe(true);
    dialogs.worktrees = false;
    settings.sideOpen = false;
    settings.view = 'usage';
    openSwarmHistory();
    expect([settings.sideOpen, settings.view as string, dialogs.swarm]).toEqual([true, 'chat', true]);
    dialogs.swarm = false;
    openWorktrees();
    expect(dialogs.worktrees).toBe(true);
    dialogs.worktrees = false;
  });

  it('los diálogos muestran las rondas del swarm y los worktrees', async () => {
    dialogs.swarm = true;
    dialogs.worktrees = true;
    await vi.waitFor(() => expect(side.ownerDocument.querySelectorAll('dialog[open]').length).toBeGreaterThanOrEqual(0));
    flushSync();
    const swarm = [...document.querySelectorAll('dialog')].find((d) => text(d).startsWith('Historial del swarm'));
    expect(text(swarm ?? null)).toMatchSnapshot('swarm');
    await vi.waitFor(() => expect(text(document.querySelector('.wt__table'))).toContain('feat/misiones-cierre'));
    expect(text(document.querySelector('.wt__table'))).toMatchSnapshot('worktrees');
    dialogs.swarm = false;
    dialogs.worktrees = false;
  });
});

describe('SidePanel en otros estados', () => {
  afterEach(clear);

  it('sesión vacía: solo las cajas que siempre están, con sus mensajes vacíos', async () => {
    feedMock(mock, PANELS_EMPTY, { worktrees: 'fatal: not a git repository', flows: 'Sin workflows todavía' });
    await rt().sync.fetch('s1');
    const side = render(SidePanel);
    await settle(side, 3);
    expect(side.querySelectorAll('.hist__chip')).toHaveLength(3);
    const b = allBoxes(side);
    expect(Object.keys(b).sort()).toEqual(['activity', 'log', 'recap', 'said', 'swarm']);
    expect(b).toMatchSnapshot();
  });

  it('con los campos extendidos: franja con tiempos, tokens y costo en el recap', async () => {
    feedMock(mock, PANELS_EXTENDED);
    await rt().sync.fetch('s1');
    const side = render(SidePanel);
    await vi.waitFor(() => expect(side.querySelector('[data-box="activity"]')).not.toBeNull(), { timeout: 3000 });
    const b = allBoxes(side);
    expect({ activity: b.activity, recap: b.recap, swarm: b.swarm }).toMatchSnapshot();
    expect(side.querySelector('[data-box="activity"] .tl__svg')?.getAttribute('aria-label')).toBe('Acciones del último minuto');
    pick(side, 'Resumen');
    expect(side.querySelectorAll('[data-box="recap"] .trend')).toHaveLength(4);
  });

  it('con panel_data_v2: las edades salen de las marcas absolutas', async () => {
    feedMock(mock, PANELS_V2);
    await rt().sync.fetch('s1');
    const side = render(SidePanel);
    await vi.waitFor(() => expect(side.querySelector('[data-box="activity"]')).not.toBeNull(), { timeout: 3000 });
    const b = allBoxes(side);
    expect({ activity: b.activity, recap: b.recap, swarm: b.swarm, log: b.log }).toMatchSnapshot();
    expect(side.querySelector('[data-box="activity"] .tl__svg')?.getAttribute('aria-label')).toBe('Acciones del último minuto');
  });

  it('sin sesión activa', () => {
    const previous = sessions.activeId;
    sessions.activeId = null;
    const side = render(SidePanel);
    expect(text(side.querySelector('aside'))).toBe('Sin sesión activa.');
    sessions.activeId = previous;
  });
});

describe('UsageView', () => {
  it('medidores por agente con ritmo y contexto', async () => {
    const view = render(UsageView);
    await vi.waitFor(() => expect(view.querySelectorAll('[role="meter"]').length).toBeGreaterThan(0));
    expect(text(view.querySelector('h2'))).toBe('Uso de la cuenta');
    expect(view.querySelectorAll('section.agent')).toHaveLength(3);
    expect([...view.querySelectorAll('[role="meter"]')].map((m) => m.getAttribute('aria-label'))).toContain('Contexto');
  });
});
