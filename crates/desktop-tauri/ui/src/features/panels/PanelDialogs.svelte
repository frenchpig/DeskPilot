<script lang="ts">
  import { sessions } from '../../lib/stores/index.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs, feed } from './feed.svelte.ts';
  import SwarmHistory from './SwarmHistory.svelte';
  import WorktreesDialog from './WorktreesDialog.svelte';

  const entry = $derived(feed.entry(sessions.activeId));
  const agent = $derived.by(() => {
    const id = dialogs.agent;
    if (!id || !entry) return null;
    return entry.data.agents.find((a) => a.id === id || a.label === id)
      ?? entry.data.pastRounds.flat().find((a) => a.id === id || a.label === id)
      ?? null;
  });
</script>

<Dialog open={dialogs.swarm} title="Historial del swarm" onclose={() => (dialogs.swarm = false)}>
  {#if entry}<SwarmHistory data={entry.data} at={entry.at} />{:else}<p class="box__empty">Abre una sesión para ver sus subagentes.</p>{/if}
</Dialog>
<Dialog open={dialogs.agent !== null} title={agent ? `${agent.kind} · ${agent.label}` : 'Subagente'} onclose={() => (dialogs.agent = null)}>
  {#if agent}
    <p class="box__empty">{agent.done ?? 'en curso'} · {agent.tools} tools · {agent.tokens} tokens</p>
    {#if agent.trace.length === 0 && !agent.streaming && !agent.summary}
      <p class="box__empty">{agent.lastTool || 'Aún no hay actividad.'}</p>
    {/if}
    <ul class="agent-trace">
      {#each agent.trace as step, i (i)}
        <li class="agent-trace__item" data-kind={step.kind} data-status={step.status ?? ''}>
          {step.label}{#if step.detail}<span class="agent-trace__detail">{step.detail}</span>{/if}
        </li>
      {/each}
    </ul>
    {#if agent.streaming}<p class="agent-trace__item" data-kind="text">{agent.streaming}</p>{/if}
    {#if agent.done && agent.summary}<blockquote class="agent-trace__item">{agent.summary}</blockquote>{/if}
  {:else}
    <p class="box__empty">Ese subagente ya no está en la ronda.</p>
  {/if}
</Dialog>
<WorktreesDialog />

<style>
  @layer components {
    .agent-trace { display: grid; gap: var(--space-2); }
    .agent-trace__item { margin: 0; padding-left: var(--space-3); font-size: var(--fs-2); color: var(--fg); border-left: 1px solid var(--line-strong); white-space: pre-wrap; overflow-wrap: anywhere; }
    .agent-trace__item[data-kind='tool'] { font-family: var(--font-mono); color: var(--fg-muted); }
    .agent-trace__item[data-status='failed'] { color: var(--danger); }
    .agent-trace__detail { display: block; color: var(--fg-subtle); }
  }
</style>
