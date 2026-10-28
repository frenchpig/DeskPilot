<script lang="ts">
  import { dialogs } from '../panels/feed.svelte.ts';
  import type { SwarmAgent } from '../panels/model.ts';
  import SwarmAgentCard from '../panels/SwarmAgent.svelte';

  let { agents }: { agents: SwarmAgent[] } = $props();
</script>

<section class="slive" aria-label="Subagentes trabajando">
  <header class="slive__head">
    <span class="slive__title">Swarm</span>
    <span class="slive__meta num">{agents.length} {agents.length === 1 ? 'trabajando' : 'trabajando'}</span>
    <button class="btn slive__all" type="button" onclick={() => (dialogs.swarm = true)}>Ver todos</button>
  </header>
  <ul class="slive__list">
    {#each agents as agent (agent.id || agent.label)}
      <li><SwarmAgentCard {agent} compact /></li>
    {/each}
  </ul>
</section>

<style>
  @layer components {
    .slive { flex: none; display: grid; gap: var(--space-2); margin: 0 var(--space-4) var(--space-2); padding: var(--space-2) var(--space-3); background: var(--surface-2); border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--line)); border-radius: var(--pane-radius); }
    .slive__head { display: flex; align-items: center; gap: var(--space-2); font-size: var(--fs-1); }
    .slive__title { font-weight: 700; color: var(--accent-text); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .slive__meta { flex: 1; color: var(--fg-muted); }
    .slive__all { height: 24px; font-size: var(--fs-1); }
    .slive__list { display: grid; gap: var(--space-1); }
  }
</style>
