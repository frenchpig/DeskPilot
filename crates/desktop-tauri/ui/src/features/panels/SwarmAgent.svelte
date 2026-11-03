<script lang="ts">
  import { shortTitle } from '../chat/swarm-summary.ts';
  import Mascot from '../shell/Mascot.svelte';
  import { dialogs } from './feed.svelte.ts';
  import { agentKey, type SwarmAgent } from './model.ts';
  import { poseOfKind, swarmMood } from './swarm-pose.ts';

  interface Props {
    agent: SwarmAgent;
    /** Una sola fila (tira del chat o herramienta Task). */
    compact?: boolean;
  }
  let { agent, compact = false }: Props = $props();

  const live = $derived(agent.done === null);
  const pose = $derived(poseOfKind(agent.lastKind));
  const mood = $derived(swarmMood(agent));
  const action = $derived(live ? (agent.lastTool || (agent.streaming ? 'escribiendo…' : 'arrancando…')) : agent.done === 'completed' ? 'terminó' : agent.done ?? 'listo');
  /** Título y herramienta en una línea: un comando se reduce a lo que ejecuta y el texto completo queda en el tooltip. */
  const title = $derived(shortTitle(agent.label));
  const act = $derived(shortTitle(action));
</script>

<div class="sa" data-live={live} data-compact={compact}>
  <span class="sa__fig"><Mascot {mood} {pose} size="xs" /></span>
  <p class="sa__head">
    {#if !compact}<span class="sa__kind">{agent.kind || 'agente'}</span>{/if}
    <span class="sa__label" title={title.full}>{title.text}</span>
  </p>
  <p class="sa__act" title={act.full}>{act.text}</p>
  {#if !compact}
    {#each agent.trace.slice(-3) as step, i (i)}
      <p class="sa__tool" data-kind={step.kind}>{step.label}{step.detail ? ` · ${step.detail}` : ''}</p>
    {/each}
    {#if agent.streaming}<p class="sa__tool" data-kind="text">{agent.streaming}</p>{/if}
    <button class="btn sa__ver" type="button" aria-label="Inspeccionar {agent.label}" onclick={() => { dialogs.agent = agentKey(agent); dialogs.swarm = true; }}>Ver</button>
  {/if}
</div>

<style>
  @layer components {
    .sa { display: grid; grid-template-columns: auto 1fr; column-gap: var(--space-2); row-gap: 1px; align-items: center; font-size: var(--fs-1); }
    /* La etiqueta cede (elipsis) antes de pisar la herramienta, aunque la fuente sea grande. */
    .sa[data-compact='true'] { grid-template-columns: auto minmax(0, 1fr) auto; }
    .sa__fig { grid-row: 1 / span 2; align-self: start; }
    .sa[data-compact='true'] .sa__fig { grid-row: 1; }
    .sa__head { display: flex; gap: 6px; min-width: 0; color: var(--accent-text); }
    .sa[data-live='false'] .sa__head { color: var(--fg-muted); }
    .sa__kind { font-weight: 600; flex: none; }
    .sa__label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg); font-weight: 600; }
    .sa__act { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); color: var(--fg-muted); }
    .sa[data-compact='true'] .sa__act { justify-self: end; text-align: right; max-width: 9em; }
    .sa__tool { grid-column: 2; padding-left: 0; font-family: var(--font-mono); color: var(--fg-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sa__tool[data-kind='text'] { font-family: var(--font-sans); }
    .sa__ver { grid-column: 2; height: 26px; justify-self: start; font-size: var(--fs-1); margin-top: 2px; }
  }
</style>
