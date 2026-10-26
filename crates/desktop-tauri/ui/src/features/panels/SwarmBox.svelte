<script lang="ts">
  import ListBullets from 'phosphor-svelte/lib/ListBullets';
  import { settings } from '../../lib/stores/index.ts';
  import Box from './Box.svelte';
  import { ganttRows } from './calc.ts';
  import { clock, dialogs } from './feed.svelte.ts';
  import Gantt from './Gantt.svelte';
  import { agentKey, type PanelData } from './model.ts';

  let { data, at }: { data: PanelData; /** Reloj local (ms) de la lectura de los paneles. */ at: number } = $props();

  /** Subagentes activos con detalle en el panel; el resto se ve en el historial. */
  const ACTIVE_MAX = 6;
  const working = $derived(data.agents.filter((a) => a.done === null));
  const total = $derived(data.agents.length);
  const rounds = $derived(data.pastRounds.length + (total > 0 ? 1 : 0));
  const sinceRead = $derived(working.length > 0 ? Math.max(0, clock.now - at) : 0);
  const gantt = $derived(ganttRows(data.agents.slice(0, ACTIVE_MAX + 4), sinceRead));
  const finished = $derived(data.agents.filter((a) => a.done === 'completed').length);
  const stopped = $derived(data.agents.filter((a) => ['killed', 'stopped', 'interrupted', 'shutdown'].includes(a.done ?? '')).length);
  const failed = $derived(total - working.length - finished - stopped);

  $effect(() => (working.length > 0 ? clock.watch() : undefined));
</script>

<Box
  id="swarm"
  title="Swarm"
  meta={total > 0 ? `${working.length} de ${total} · ronda ${data.pastRounds.length + 1}` : rounds > 0 ? `ronda ${data.pastRounds.length + 1}` : ''}
  tone={working.length > 0 ? 'live' : 'plain'}
>
  <button class="btn swarm__history" type="button" onclick={() => { dialogs.agent = ''; dialogs.swarm = true; }}>
    <ListBullets size={14} aria-hidden="true" />Historial · rondas: {rounds}
    <span class="kbd">{settings.keymap.label('swarm')}</span>
  </button>
  {#if total === 0}
    <p class="box__empty">Sin nodos activos{rounds > 0 ? ` · ${rounds} en el historial` : ''}.</p>
  {:else}
    <Gantt compact rows={gantt.rows} totalMs={gantt.totalMs} placed={gantt.placed} label="Subagentes de la ronda actual" />
    <ul class="active">
      {#each working.slice(0, ACTIVE_MAX) as a (a.id || a.label)}
        <li class="active__item">
          <p class="active__head"><span aria-hidden="true">◐</span> <span class="active__kind">{a.kind}</span> <span class="active__label">{a.label}</span></p>
          {#each a.trace.slice(-3) as step, i (i)}
            <p class="active__tool" data-kind={step.kind}>{step.label}{step.detail ? ` · ${step.detail}` : ''}</p>
          {/each}
          {#if a.streaming}<p class="active__tool" data-kind="text">{a.streaming}</p>{/if}
          {#if a.trace.length === 0 && !a.streaming}<p class="active__tool">{a.lastTool || (a.tools > 0 ? 'Esperando nueva actividad…' : 'Sin actividad detallada del proveedor todavía')}</p>{/if}
          <button class="btn swarm__ver" type="button" aria-label="Inspeccionar {a.label}" onclick={() => { dialogs.agent = agentKey(a); dialogs.swarm = true; }}>Ver actividad</button>
        </li>
      {/each}
    </ul>
    {#if finished > 0}<p class="swarm__note">✓ {finished} {finished === 1 ? 'terminado' : 'terminados'} en esta ronda.</p>{/if}
    {#if stopped > 0}<p class="swarm__note">■ {stopped} detenidos.</p>{/if}
    {#if failed > 0}<p class="swarm__note" role="status">✗ {failed} con error. Abre el historial para revisar el resultado.</p>{/if}
    {#if working.length > ACTIVE_MAX}<p class="swarm__note">+{working.length - ACTIVE_MAX} nodos más en el historial.</p>{/if}
  {/if}
</Box>

<style>
  @layer components {
    .swarm__history { height: 28px; justify-self: start; font-size: var(--fs-1); }
    .active { display: grid; gap: var(--space-2); }
    .active__item { display: grid; gap: 1px; font-size: var(--fs-1); }
    .active__head { display: flex; gap: 6px; min-width: 0; color: var(--accent-text); }
    .active__kind { font-weight: 600; }
    .active__label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg); }
    .active__tool { padding-left: 2ch; font-family: var(--font-mono); color: var(--fg-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .active__tool[data-kind='text'] { font-family: var(--font-sans); }
    .swarm__ver { height: 26px; justify-self: start; font-size: var(--fs-1); }
    .swarm__note { font-size: var(--fs-1); color: var(--fg-muted); }
  }
</style>
