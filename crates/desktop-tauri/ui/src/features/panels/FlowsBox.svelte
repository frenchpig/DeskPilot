<script lang="ts">
  import Box from './Box.svelte';
  import { shortTokens } from './calc.ts';
  import { flowPhases, isFlowLive, isRunLive, type FlowRun } from './disk.ts';

  let { runs }: { runs: FlowRun[] } = $props();

  /** Ejecuciones recientes que se muestran (las demás quedan en el disco). */
  const SHOWN = 2;
  const recent = $derived(runs.slice(-SHOWN).reverse());
  const anyLive = $derived(recent.some(isRunLive));
</script>

<Box id="flows" title="Workflows" meta={String(runs.length)} tone={anyLive ? 'live' : 'plain'}>
  {#each recent as run, r (run.name + r)}
    {@const live = isRunLive(run)}
    {@const done = run.agents.filter((a) => !isFlowLive(a)).length}
    <section class="run" data-live={live} aria-label="Workflow {run.name}">
      <p class="run__head">
        <span class="chip" data-tone={live ? 'warn' : 'info'}>{live ? 'En curso' : 'Terminado'}</span>
        <span class="run__name" title={run.name}>{run.name}</span>
      </p>
      <div class="run__bar" role="presentation" style:--p={run.agents.length ? done / run.agents.length : 0}><div class="run__fill"></div></div>
      <p class="run__meta num">{done} de {run.agents.length} agentes · {run.tools} herramientas · {shortTokens(run.tokens)} tokens</p>
      {#each flowPhases(run) as phase, i (phase.title + i)}
        {@const running = phase.agents.some(isFlowLive)}
        <div class="phase" data-running={running}>
          <p class="phase__title"><span aria-hidden="true">{running ? '◐' : '✓'}</span> Fase {i + 1}{phase.title ? ` · ${phase.title}` : ''} <span class="num phase__count">{phase.agents.filter((a) => !isFlowLive(a)).length}/{phase.agents.length}</span></p>
          <ul class="phase__agents">
            {#each phase.agents as a, n (a.label + n)}
              <li class="fa" data-live={isFlowLive(a)}>
                <p class="fa__head"><span class="fa__label">{a.label}</span><span class="chip">{a.state}</span></p>
                {#if isFlowLive(a) && a.summary}<p class="fa__summary">{a.summary}</p>{/if}
              </li>
            {/each}
          </ul>
        </div>
      {/each}
    </section>
  {/each}
</Box>

<style>
  @layer components {
    .run { display: grid; gap: var(--space-2); }
    .run + .run { padding-top: var(--space-2); border-top: 1px dashed var(--line); }
    .run__head { display: flex; align-items: center; gap: var(--space-2); min-width: 0; font-size: var(--fs-2); font-weight: 600; }
    .run__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .run__bar { position: relative; height: 3px; overflow: hidden; background: var(--gauge-track, var(--surface-3)); border-radius: var(--gauge-bar-radius, 99px); }
    .run__fill { position: absolute; inset: 0; background: var(--ok); border-radius: inherit; transform: translateX(calc((var(--p) - 1) * 100%)); transition: transform var(--dur-slow) var(--ease-move); }
    .run__meta { font-size: var(--fs-1); color: var(--fg-muted); }
    .phase { display: grid; gap: 3px; font-size: var(--fs-1); }
    .phase__title { color: var(--fg-muted); }
    .phase[data-running='true'] .phase__title { color: var(--accent-text); }
    .phase__count { color: var(--fg-subtle); }
    .phase__agents { display: grid; gap: 3px; padding-left: 2ch; }
    .fa__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); min-width: 0; }
    .fa__label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-muted); }
    .fa[data-live='true'] .fa__label { color: var(--fg); }
    .fa__summary { font-family: var(--font-mono); color: var(--fg-subtle); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  }
</style>
