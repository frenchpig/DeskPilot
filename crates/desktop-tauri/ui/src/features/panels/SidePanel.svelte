<script lang="ts">
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import { untrack } from 'svelte';
  import { library, panels, rt, sessions } from '../../lib/stores/index.ts';
  import DiffBox from './DiffBox.svelte';
  import PlanBox from './PlanBox.svelte';
  import UsageBox from './UsageBox.svelte';

  const data = $derived(panels.panels(sessions.activeId));
  /** Las ventanas de 5 h y semanal salen de `usage_get`, no de los paneles de la sesión. */
  $effect(() => {
    untrack(() => void library.loadUsage(rt().ipc));
  });
  let open = $state({ plan: true, diff: true, usage: true });

  const BOXES = [
    { id: 'plan', title: 'Plan' },
    { id: 'diff', title: 'Cambios' },
    { id: 'usage', title: 'Uso' },
  ] as const;
</script>

<aside class="side pane" aria-label="Panel lateral">
  {#each BOXES as box (box.id)}
    <section class="box" data-open={open[box.id]} data-box={box.id}>
      <h3 class="box__title">
        <button class="box__toggle hv" type="button" aria-expanded={open[box.id]} aria-controls="box-{box.id}" onclick={() => (open[box.id] = !open[box.id])}>
          <span class="pane__label">{box.title}</span>
          <CaretDown size={12} weight="bold" aria-hidden="true" class="box__caret" />
        </button>
      </h3>
      {#if open[box.id]}
        <div class="box__body" id="box-{box.id}">
          {#if sessions.activeId === null}<p class="box__empty">Sin sesión activa.</p>
          {:else if !data}<Skeleton lines={3} label="Cargando el panel" />
          {:else if box.id === 'plan'}<PlanBox plan={data.plan} />
          {:else if box.id === 'diff'}<DiffBox diff={data.diff} />
          {:else}<UsageBox usage={data.usage} agent={sessions.active?.agent} />{/if}
        </div>
      {/if}
    </section>
  {/each}
</aside>

<style>
  @layer components {
    .side { grid-area: side; overflow-y: auto; }
    .box + .box { border-top: 1px solid var(--line); }
    .box__title { font-size: var(--fs-1); }
    .box__toggle { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 32px; padding: 0 var(--space-3); font-weight: 600; color: var(--title-fg, var(--fg-muted)); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .box__toggle :global(.box__caret) { transition: transform var(--dur-fast) var(--ease-move); }
    .box[data-open='false'] .box__toggle :global(.box__caret) { transform: rotate(-90deg); }
    .box__empty { font-size: var(--fs-2); color: var(--fg-muted); }
    .box__body { padding: 0 var(--space-3) var(--space-3); }
  }
</style>
