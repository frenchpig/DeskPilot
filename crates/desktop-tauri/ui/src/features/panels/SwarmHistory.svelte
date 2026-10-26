<script lang="ts">
  import { elapsed, ganttRows, shortTokens } from './calc.ts';
  import { clock } from './feed.svelte.ts';
  import Gantt from './Gantt.svelte';
  import AgentInspector from './AgentInspector.svelte';
  import { agentKey, type PanelData, type SwarmAgent } from './model.ts';

  let { data, at, selected = $bindable('') }: { data: PanelData; at: number; selected?: string } = $props();

  const STATUS: Record<string, string> = { completed: 'Terminado', killed: 'Detenido', stopped: 'Detenido', interrupted: 'Interrumpido', shutdown: 'Detenido', notFound: 'No disponible', errored: 'Falló', failed: 'Falló' };
  const MARK: Record<string, string> = { running: '◐', completed: '✓', killed: '■', stopped: '■', interrupted: '■', shutdown: '■' };

  interface Round { n: number; agents: SwarmAgent[] }
  /** Rondas de la más reciente a la más antigua: la actual (si tiene agentes) y las pasadas. */
  const rounds = $derived.by((): Round[] => {
    const out = data.pastRounds.map((agents, i) => ({ n: i + 1, agents }));
    if (data.agents.length > 0) out.push({ n: data.pastRounds.length + 1, agents: data.agents });
    return out.reverse();
  });
  const live = $derived(data.agents.some((a) => a.done === null));
  const sinceRead = $derived(live ? Math.max(0, clock.now - at) : 0);
  const state = (a: SwarmAgent): string => a.done ?? 'running';
  const chosen = $derived(rounds.flatMap((r) => r.agents).find((a) => agentKey(a) === selected));
  const events = $derived(chosen ? [...(data.agentActivity?.[chosen.toolUseId ?? ''] ?? []), ...(chosen.id !== chosen.toolUseId ? data.agentActivity?.[chosen.id] ?? [] : [])].filter((e) => !e.agentId || e.agentId === chosen.id).sort((a, b) => a.at - b.at) : []);

  $effect(() => (live ? clock.watch() : undefined));
</script>

{#if selected}
  <button class="btn" type="button" onclick={() => (selected = '')}>← Volver a las rondas</button>
  {#if chosen}{#key selected}<AgentInspector agent={chosen} {events} {at} />{/key}
  {:else}<p class="box__empty">Este subagente ya no está en las rondas disponibles de la conversación.</p>{/if}
{:else if rounds.length === 0}
  <p class="box__empty">Aún no se lanzaron subagentes en esta conversación.</p>
{:else}
  {#each rounds as round (round.n)}
    {@const working = round.agents.filter((a) => a.done === null).length}
    {@const g = ganttRows(round.agents, working > 0 ? sinceRead : 0)}
    <section class="round" aria-labelledby="round-{round.n}">
      <h3 class="round__title" id="round-{round.n}">
        Ronda {round.n}
        <span class="round__state">{working > 0 ? `en curso · ${working} de ${round.agents.length} trabajando` : `${round.agents.length} ${round.agents.length === 1 ? 'agente' : 'agentes'}`}</span>
      </h3>
      <Gantt rows={g.rows} totalMs={g.totalMs} placed={g.placed} label="Diagrama de la ronda {round.n}" />
      <ul class="entries">
        {#each round.agents as a (a.id || a.label)}
          <li class="entry" data-state={state(a)}>
            <h4 class="entry__title"><span aria-hidden="true">{MARK[state(a)] ?? '✗'}</span> {a.kind} · {a.label}</h4>
            <p class="entry__meta num">{a.done === null ? 'Trabajando' : (STATUS[a.done] ?? 'Falló')} · {elapsed((a.elapsedMs + (a.done === null ? sinceRead : 0)) / 1000)} · {a.tools} tools · {shortTokens(a.tokens)} tokens</p>
            {#if a.trace.length > 0}
              <ul class="entry__trace">
                {#each a.trace.slice(-3) as step, i (i)}
                  <li class="entry__detail" data-kind={step.kind}>{step.kind === 'tool' ? '↳ ' : ''}{step.label}{step.detail ? `\n${step.detail}` : ''}</li>
                {/each}
              </ul>
            {:else if a.done === null}
              <p class="entry__detail">↳ {a.lastTool || 'El proveedor todavía no informa actividad detallada.'}</p>
            {:else if a.summary.trim()}
              <blockquote class="entry__detail">{a.summary.trim()}</blockquote>
            {/if}
            {#if a.streaming}<p class="entry__detail" data-kind="text">{a.streaming}</p>{/if}
            <button class="btn inspect" type="button" aria-label="Inspeccionar {a.label}" onclick={() => (selected = agentKey(a))}>Inspeccionar subagente</button>
          </li>
        {/each}
      </ul>
    </section>
  {/each}
{/if}

<style>
  @layer components {
    .round { display: grid; gap: var(--space-3); }
    .round + .round { margin-top: var(--space-5); padding-top: var(--space-4); border-top: 1px solid var(--line); }
    .round__title { display: flex; align-items: baseline; gap: var(--space-3); font-size: var(--fs-3); }
    .round__state { font-size: var(--fs-1); font-weight: 400; color: var(--fg-muted); }
    .entries { display: grid; gap: var(--space-3); }
    .entry { display: grid; gap: 2px; }
    .entry__title { font-size: var(--fs-2); }
    .entry[data-state='running'] .entry__title { color: var(--accent-text); }
    .entry[data-state='failed'] .entry__title { color: var(--danger); }
    .entry__meta { font-size: var(--fs-1); color: var(--fg-muted); }
    .inspect { justify-self: start; margin-top: var(--space-2); }
    .entry__trace { display: grid; gap: 2px; }
    .entry__detail { margin: 0; padding-left: var(--space-3); font-size: var(--fs-2); color: var(--fg-muted); white-space: pre-wrap; overflow-wrap: anywhere; border-left: 1px solid var(--line-strong); }
  }
</style>
