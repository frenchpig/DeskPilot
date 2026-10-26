<script lang="ts">
  import { untrack } from 'svelte';
  import { chat, connection, library, palette, panels, rt, sessions } from '../../lib/stores/index.ts';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import ActivityBox from './ActivityBox.svelte';
  import CodeBox from './CodeBox.svelte';
  import { parseFlows, parseWorktrees } from './disk.ts';
  import DiffBox from './DiffBox.svelte';
  import { disk, feed } from './feed.svelte.ts';
  import FlowsBox from './FlowsBox.svelte';
  import HeaderBox from './HeaderBox.svelte';
  import { visibleBoxes } from './layout.ts';
  import LogBox from './LogBox.svelte';
  import PanelDialogs from './PanelDialogs.svelte';
  import PlanBox from './PlanBox.svelte';
  import RecapBox from './RecapBox.svelte';
  import SaidBox from './SaidBox.svelte';
  import SwarmBox from './SwarmBox.svelte';
  import TeamBox from './TeamBox.svelte';
  import TextBox from './TextBox.svelte';
  import WorktreesBox from './WorktreesBox.svelte';

  /** Cada cuánto se vuelven a leer los worktrees y workflows del disco (`ui.worktrees_secs` ronda los 5 s). */
  const DISK_REFRESH_MS = 15_000;

  const id = $derived(sessions.activeId);
  const entry = $derived(feed.entry(id));
  const data = $derived(entry?.data ?? null);
  const session = $derived(sessions.active);
  const slice = $derived(id ? chat.slice(id) : null);
  const worktrees = $derived(parseWorktrees(disk.entry(id, 'worktrees')?.text ?? ''));
  const flows = $derived(parseFlows(disk.entry(id, 'flows')?.text ?? ''));
  const hasWorktrees = $derived(disk.entry(id, 'worktrees')?.status === 'ready');
  const visible = $derived(
    data
      ? visibleBoxes({
          data, agent: session?.agent, busy: session?.status === 'busy', streaming: slice?.streaming ?? '',
          worktrees: hasWorktrees ? worktrees.items.length : null, flows: flows.runs.length,
        })
      : [],
  );

  /** Los paneles completos se piden cada vez que cambia su huella (`panels_rev`), que es cuando `PanelsStore` se renueva. */
  $effect(() => {
    const sid = sessions.activeId;
    void panels.panels(sid);
    if (!sid) return;
    untrack(() => feed.refresh(rt().ipc, sid, () => (connection.legacy ? {} : chat.syncParams(sid)), (m) => palette.say(m)));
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

<aside class="side pane" aria-label="Panel lateral">
  {#if id === null}
    <p class="side__note box__empty">Sin sesión activa.</p>
  {:else if !data || !entry}
    <div class="side__note"><Skeleton lines={4} label="Cargando el panel" /></div>
  {:else}
    {#each visible as box (box)}
      {#if box === 'header'}<HeaderBox {data} />
      {:else if box === 'plan'}<PlanBox {data} at={entry.at} cursor={session?.agent === 'cursor'} />
      {:else if box === 'team'}<TeamBox team={data.team} />
      {:else if box === 'worktrees'}<WorktreesBox items={worktrees.items} cwd={session?.cwd ?? ''} />
      {:else if box === 'diff' && data.diff}<DiffBox diff={data.diff} />
      {:else if box === 'code' && data.typing}<CodeBox code={data.typing} />
      {:else if box === 'origin'}<TextBox id="origin" title="Origen" text={data.origin} lines={4} />
      {:else if box === 'asked'}<TextBox id="asked" title="Usuario" text={data.asked} lines={6} />
      {:else if box === 'said'}<SaidBox said={data.said} streaming={slice?.streaming ?? ''} busy={session?.status === 'busy'} />
      {:else if box === 'flows'}<FlowsBox runs={flows.runs} />
      {:else if box === 'swarm'}<SwarmBox {data} at={entry.at} />
      {:else if box === 'activity'}<ActivityBox {data} />
      {:else if box === 'recap'}<RecapBox {data} />
      {:else if box === 'log'}<LogBox {data} />{/if}
    {/each}
  {/if}
</aside>
<PanelDialogs />

<style>
  @layer components {
    .side { grid-area: side; overflow-y: auto; }
    .side > :global(.box) { flex: none; }
    .side__note { padding: var(--space-3); }
  }
</style>
