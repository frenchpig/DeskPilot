<script lang="ts">
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import Check from 'phosphor-svelte/lib/Check';
  import Globe from 'phosphor-svelte/lib/Globe';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
  import TerminalWindow from 'phosphor-svelte/lib/TerminalWindow';
  import TreeStructure from 'phosphor-svelte/lib/TreeStructure';
  import Wrench from 'phosphor-svelte/lib/Wrench';
  import X from 'phosphor-svelte/lib/X';
  import { sessions } from '../../lib/stores/index.ts';
  import type { ToolKind, ToolStatus } from '../../lib/types.ts';
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import { toolPrefixOf } from '../../lib/theme/voice.ts';
  import { clock, feed } from '../panels/feed.svelte.ts';
  import { openAgentInspector, openSwarmHistory } from '../panels/api.ts';
  import SwarmAgent from '../panels/SwarmAgent.svelte';
  import { durationText, observeTool } from './tool-timing.ts';

  interface Props { id?: string; name: string; label: string; kind: ToolKind; status: ToolStatus; detail: string }
  let { id = '', name, label, kind, status, detail }: Props = $props();

  const ICONS = { Search: MagnifyingGlass, Edit: PencilSimple, Shell: TerminalWindow, Spawn: TreeStructure, Web: Globe, Other: Wrench } as const;
  const Icon = $derived(ICONS[kind]);
  const STATUS_LABEL: Record<ToolStatus, string> = { Running: 'en curso', Done: 'listo', Failed: 'falló' };

  /** Lo que el usuario abrió; un fallo con detalle se muestra abierto porque ahí está el motivo. */
  let opened = $state<boolean | null>(null);
  const open = $derived(opened ?? (status === 'Failed' && detail !== ''));
  /** Prefijo de la voz de la piel (vacío en pieles sin voz); decorativo: el `aria-label` del botón ya dice el estado. */
  const prefix = $derived(toolPrefixOf(activeVoice(), status));
  const running = $derived(status === 'Running');
  const timing = $derived(id ? observeTool(id, running) : null);
  const duration = $derived(durationText(timing, clock.now));

  /** Los subagentes en marcha, con su propia acción, salen de la caja del swarm de la sesión. */
  const panel = $derived(feed.entry(sessions.activeId)?.data);
  const subagents = $derived(kind === 'Spawn' && id ? [...(panel?.agents ?? []), ...(panel?.pastRounds.flat() ?? [])].filter((a) => a.toolUseId === id) : []);
  const live = $derived(subagents.filter((a) => a.done === null));
  const spawnSummary = $derived(kind === 'Spawn' && subagents.length > 0 ? `${subagents.length} ${subagents.length === 1 ? 'subagente' : 'subagentes'}${live.length > 0 ? ` · ${live.length} en curso` : ''}` : '');

  /** El reloj de un segundo solo corre mientras hay una herramienta en curso a la vista. */
  $effect(() => (running ? clock.watch() : undefined));
</script>

<div class="tool" data-status={status} data-open={open} data-kind={kind}>
  <button class="tool__line" type="button" aria-expanded={open} aria-label="{name}: {label}, {STATUS_LABEL[status]}{duration ? `, ${duration}` : ''}. {open ? 'Ocultar' : 'Ver'} detalle" onclick={() => (opened = !open)}>
    <span class="tool__kind"><Icon size={15} weight="regular" aria-hidden="true" /></span>
    {#if prefix}<span class="tool__prefix" aria-hidden="true">{prefix}</span>{/if}
    <span class="tool__name">{name}</span>
    <span class="tool__label" title={label}>{label}</span>
    {#if spawnSummary}<span class="tool__sub num">{spawnSummary}</span>{/if}
    {#if duration}<span class="tool__time num">{duration}</span>{/if}
    <span class="tool__state" data-status={status}>
      {#if status === 'Running'}<span class="tool__spin" aria-hidden="true"></span>
      {:else if status === 'Done'}<Check size={14} weight="bold" aria-hidden="true" />
      {:else}<X size={14} weight="bold" aria-hidden="true" />{/if}
      <span class="tool__state-text">{STATUS_LABEL[status]}</span>
    </span>
    <CaretDown size={12} weight="bold" aria-hidden="true" class="tool__caret" />
  </button>
  {#if kind === 'Spawn' && live.length > 0}
    <ul class="tool__live" aria-label="Subagentes trabajando">
      {#each live as a (a.id || a.label)}
        <li><SwarmAgent agent={a} compact /></li>
      {/each}
    </ul>
  {/if}
  {#if open}
    <div class="tool__more">
      <p class="tool__full">{label}</p>
      {#if detail}<pre class="tool__detail">{detail}</pre>{/if}
      {#if kind === 'Spawn' && subagents.length > 0}
        <ul class="tool__agents" aria-label="Subagentes">
          {#each subagents as a (a.id)}
            <li class="tool__agent" data-live={a.done === null}>
              <span class="tool__agent-name">{a.label}</span>
              <span class="tool__agent-act" title={a.lastTool}>{a.done === null ? (a.lastTool || 'trabajando…') : a.done === 'completed' ? 'terminó' : a.done}</span>
              <button class="btn" type="button" aria-label="Inspeccionar {a.label}" onclick={() => openAgentInspector(a)}>Ver actividad</button>
            </li>
          {/each}
        </ul>
        <button class="btn tool__swarm" type="button" onclick={openSwarmHistory}>Ver el historial del swarm</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  @layer components {
    .tool { margin: 0 var(--space-5); padding: 0; background: var(--tool-bg); border: 1px solid var(--line); border-radius: var(--btn-radius); font-size: var(--fs-2); }
    .tool[data-status='Running'] { border-color: var(--accent); }
    .tool[data-status='Failed'] { border-color: var(--danger); }
    .tool__line { display: flex; align-items: center; gap: var(--space-2); min-width: 0; width: 100%; padding: 6px var(--space-3); text-align: left; border-radius: inherit; }
    .tool__kind { display: inline-flex; color: var(--fg-muted); }
    .tool__name { font-weight: 600; color: var(--fg); flex: none; }
    .tool__prefix { flex: none; font-size: var(--fs-1); font-style: italic; color: var(--accent-text); white-space: nowrap; }
    .tool[data-status='Failed'] .tool__prefix { color: var(--danger); }
    .tool__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-muted); font-family: var(--font-mono); font-size: var(--fs-1); }
    .tool__sub, .tool__time { flex: none; font-size: var(--fs-1); color: var(--fg-muted); }
    .tool__state { display: inline-flex; align-items: center; gap: 4px; flex: none; font-size: var(--fs-1); color: var(--fg-muted); }
    .tool__state[data-status='Done'] { color: var(--ok); }
    .tool__state[data-status='Failed'] { color: var(--danger); }
    .tool__state[data-status='Running'] { color: var(--accent-text); }
    .tool__line :global(.tool__caret) { flex: none; color: var(--fg-subtle); transition: transform var(--dur-fast) var(--ease-move); }
    .tool[data-open='true'] .tool__line :global(.tool__caret) { transform: rotate(180deg); }
    .tool__spin { width: 12px; height: 12px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: tool-spin 0.9s linear infinite; }
    @keyframes tool-spin { to { transform: rotate(360deg); } }
    .tool__more { display: grid; gap: var(--space-2); padding: 0 var(--space-3) var(--space-2); }
    .tool__full { font-family: var(--font-mono); font-size: var(--fs-1); color: var(--fg-muted); overflow-wrap: anywhere; }
    .tool__detail { margin: 0; padding: var(--space-2) var(--space-3); overflow-x: auto; font-size: var(--fs-1); line-height: 1.5; color: var(--danger); background: var(--code-bg); border-radius: calc(var(--btn-radius) / 2); white-space: pre-wrap; }
    .tool__live { display: grid; gap: var(--space-1); padding: 4px var(--space-3) var(--space-2); }
    .tool__agents { display: grid; gap: 2px; }
    .tool__agent { display: flex; gap: var(--space-3); min-width: 0; font-size: var(--fs-1); color: var(--fg-muted); }
    .tool__agent[data-live='true'] { color: var(--accent-text); }
    .tool__agent-name { flex: none; font-weight: 600; }
    .tool__agent-act { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); }
    .tool__swarm { justify-self: start; }
  }
</style>
