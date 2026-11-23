<script lang="ts">
  import { untrack } from 'svelte';
  import { chat, connection, library, panels, rt, sessions } from '../../lib/stores/index.ts';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import ActivityBox from './ActivityBox.svelte';
  import CodeBox from './CodeBox.svelte';
  import { lastCommittedAssistant } from '../chat/orchestrator.ts';
  import { flowsOf, isRunLive, worktreesOf } from './disk.ts';
  import DiffBox from './DiffBox.svelte';
  import { disk, feed, sideTab, stepSideTab } from './feed.svelte.ts';
  import FlowsBox from './FlowsBox.svelte';
  import HistoryBox from './HistoryBox.svelte';
  import { groupBoxes, SIDE_TABS, visibleBoxes, visibleHistory, type SideTab } from './layout.ts';
  import PanelDialogs from './PanelDialogs.svelte';
  import PlanBox from './PlanBox.svelte';
  import SwarmBox from './SwarmBox.svelte';
  import WorktreesBox from './WorktreesBox.svelte';

  /** Cada cuánto se vuelven a leer los worktrees y workflows del disco (`ui.worktrees_secs` ronda los 5 s). */
  const DISK_REFRESH_MS = 15_000;

  const id = $derived(sessions.activeId);
  const syncError = $derived(chat.syncError(id));
  const entry = $derived(feed.entry(id));
  const data = $derived(entry?.data ?? null);
  const session = $derived(sessions.active);
  const slice = $derived(id ? chat.slice(id) : null);
  const lastAssistant = $derived(slice ? lastCommittedAssistant(slice.entries) : '');
  const worktrees = $derived(worktreesOf(disk.entry(id, 'worktrees')));
  const flows = $derived(flowsOf(disk.entry(id, 'flows')));
  const hasWorktrees = $derived(disk.entry(id, 'worktrees')?.status === 'ready');
  const layout = $derived(
    data
      ? { data, agent: session?.agent, lastAssistant, worktrees: hasWorktrees ? worktrees.items.length : null, flows: flows.runs.length }
      : null,
  );
  const groups = $derived(groupBoxes(layout ? visibleBoxes(layout) : []));
  const historyFilters = $derived(layout ? visibleHistory(layout) : []);
  /** Punto de actividad en la sección «Ahora»: el turno en curso, subagentes o workflows vivos. */
  const live = $derived<Record<SideTab, boolean>>({
    now: session?.status === 'busy' || (data?.agents.some((a) => a.done === null) ?? false) || flows.runs.some(isRunLive),
    changes: false,
    history: false,
  });
  const EMPTY: Record<SideTab, string> = {
    now: 'Sin plan ni actividad en este turno todavía.',
    changes: 'Sin cambios ni worktrees.',
    history: 'Sin historial todavía.',
  };

  /** Flechas, Inicio y Fin recorren las pestañas (patrón ARIA de pestañas con activación automática). */
  function onkeydown(e: KeyboardEvent): void {
    const keys: Record<string, () => SideTab> = {
      ArrowRight: () => stepSideTab(1),
      ArrowLeft: () => stepSideTab(-1),
      Home: () => (sideTab.id = SIDE_TABS[0].id),
      End: () => (sideTab.id = SIDE_TABS[SIDE_TABS.length - 1].id),
    };
    const go = keys[e.key];
    if (!go) return;
    e.preventDefault();
    document.getElementById(`side-tab-${go()}`)?.focus();
  }

  /** Los paneles completos llegan con el snapshot (`PanelsStore.raw`) cada vez que cambia su huella (`panels_rev`). */
  $effect(() => {
    const sid = sessions.activeId;
    const raw = panels.raw(sid);
    if (sid && raw) untrack(() => feed.set(sid, raw));
  });

  /** Worktrees y workflows viven en disco: se leen al abrir la sesión y luego con calma. */
  $effect(() => {
    const sid = sessions.activeId;
    if (!sid || !connection.online) return;
    const ipc = untrack(() => rt().ipc);
    const read = (): void => untrack(() => {
      void disk.load(ipc, sid, 'worktrees');
      void disk.load(ipc, sid, 'flows');
    });
    read();
    const timer = setInterval(read, DISK_REFRESH_MS);
    return () => clearInterval(timer);
  });

  /** Las ventanas de 5 h y semanal de la cuenta salen de `usage_get` cuando los paneles de la sesión no las traen. */
  $effect(() => {
    untrack(() => void library.loadUsage(rt().ipc));
  });
</script>

<aside class="side pane" id="shell-side" data-region="side" aria-label="Panel lateral" tabindex="-1">
  {#if id === null}
    <p class="side__note box__empty">Sin sesión activa.</p>
  {:else if !data || !entry}
    {#if syncError}
      <div class="side__note side__failure" role="alert">
        <p>No se pudo cargar el panel. {syncError}</p>
        <button class="btn" type="button" onclick={() => void rt().sync.fetch(id)}>Reintentar</button>
      </div>
    {:else}
      <div class="side__note"><Skeleton lines={4} label="Cargando el panel" /></div>
    {/if}
  {:else}
    <div class="side__tabs" data-slot="side-head" data-role="tabs" data-tabgroup="side" role="tablist" aria-label="Secciones del panel">
      {#each SIDE_TABS as t (t.id)}
        {@const on = sideTab.id === t.id}
        <button
          class="side__tab hv"
          data-tab={t.id}
          type="button"
          role="tab"
          id="side-tab-{t.id}"
          aria-selected={on}
          aria-controls="side-pane-{t.id}"
          tabindex={on ? 0 : -1}
          onclick={() => (sideTab.id = t.id)}
          {onkeydown}
        >
          <span class="side__tab-label">{t.label}</span>
          {#if live[t.id]}<span class="side__live" title="Con actividad"></span><span class="sr-only">, con actividad</span>{/if}
        </button>
      {/each}
    </div>
    <!-- Las tres pestañas quedan montadas: cambiar de pestaña no reinicia gráficos, plegados ni el desplazamiento de cada caja. -->
    <div class="side__body" data-role="side-body">
    {#each SIDE_TABS as t (t.id)}
      <div class="side__pane" data-role="sidepane" data-panel={t.id} id="side-pane-{t.id}" role="tabpanel" aria-labelledby="side-tab-{t.id}" hidden={sideTab.id !== t.id}>
        {#if groups[t.id].length === 0}<p class="side__note box__empty">{EMPTY[t.id]}</p>{/if}
        {#each groups[t.id] as box (box)}
          {#if box === 'plan'}<PlanBox {data} at={entry.at} cursor={session?.agent === 'cursor'} />
          {:else if box === 'worktrees'}<WorktreesBox items={worktrees.items} cwd={session?.cwd ?? ''} />
          {:else if box === 'diff' && data.diff}<DiffBox diff={data.diff} />
          {:else if box === 'code' && data.typing}<CodeBox code={data.typing} />
          {:else if box === 'flows'}<FlowsBox runs={flows.runs} />
          {:else if box === 'swarm'}<SwarmBox {data} at={entry.at} />
          {:else if box === 'activity'}<ActivityBox {data} />
          {:else if box === 'history'}<HistoryBox {data} {lastAssistant} filters={historyFilters} />{/if}
        {/each}
      </div>
    {/each}
    </div>
  {/if}
</aside>
<PanelDialogs />

<style>
  @layer components {
    /* Columna sin scroll: pestañas arriba y un área que reparte su alto entre las cajas de la sección. */
    .side { grid-area: side; min-height: 0; overflow: hidden; }
    .side__tabs { flex: none; display: flex; gap: 2px; padding: var(--space-1) var(--space-2); border-block: 1px solid var(--line); }
    .side__tab {
      flex: 1; min-width: 0; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 28px; padding: 0 var(--space-1); white-space: nowrap;
      border-radius: var(--btn-radius); font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted);
      text-transform: var(--label-transform); letter-spacing: var(--label-tracking);
    }
    .side__tab[aria-selected='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); }
    .side__live { flex: none; width: 6px; height: 6px; border-radius: var(--status-radius, 50%); background: var(--accent); }
    .side__tab[aria-selected='true'] .side__live { background: currentColor; }
    /* Las cajas abiertas se encogen a la par para caber; cada una desplaza su propio cuerpo si no le alcanza. El área solo se desplaza como último recurso. */
    .side__body { display: contents; }
    .side__pane[hidden] { display: none; }
    /* `position: relative` hace de la pestaña el bloque contenedor de lo absoluto (`.sr-only` de los pasos): si no, escapa del recorte y alarga el panel. */
    .side__pane { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; }
    /* El mínimo deja siempre a la vista el título y un par de líneas: una caja nunca se encoge hasta solaparse con la siguiente. */
    .side__pane > :global(.box), .side__pane > :global(.hist > .box) { flex: 0 1 auto; min-height: 56px; display: flex; flex-direction: column; }
    .side__pane > :global(.box[data-open='false']), .side__pane > :global(.hist > .box[data-open='false']) { min-height: 0; }
    .side__pane > :global(.hist > .box) { flex: 1 1 auto; }
    .side__pane :global(.box__title) { flex: none; }
    .side__pane :global(.box__body) { position: relative; flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; align-content: start; }
    .side__note { padding: var(--space-3); }
    .side__failure { display: grid; justify-items: start; gap: var(--space-3); color: var(--fg-muted); }
    .side__failure p { margin: 0; }
  }
</style>
