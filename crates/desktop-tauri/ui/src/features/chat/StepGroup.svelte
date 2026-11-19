<script lang="ts">
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import ListBullets from 'phosphor-svelte/lib/ListBullets';
  import { sessions } from '../../lib/stores/index.ts';
  import { widenItem, type ChatEntry } from '../../lib/types.ts';
  import { clock } from '../panels/feed.svelte.ts';
  import { highlightedSteps, summarizeSteps } from './steps.ts';
  import ThinkingRow from './ThinkingRow.svelte';
  import { openKey, toolDetails } from './tool-detail.svelte.ts';
  import { observeTool, totalDurationText } from './tool-timing.ts';
  import ToolRow from './ToolRow.svelte';

  interface Props {
    /** Clave estable del grupo (`steps-<secuencia del primer paso>`). */
    groupKey: string;
    /** Pasos del tramo, en orden: herramientas y, entre ellas, razonamientos. */
    steps: readonly ChatEntry[];
    /** Secuencia de la coincidencia vigente de la búsqueda; si cae dentro, el grupo se abre. */
    matched?: number | null;
    selecting?: boolean;
    /** Secuencias marcadas en el modo de selección. */
    selected?: ReadonlySet<number>;
    ontoggle?: (sequence: number) => void;
  }
  let { groupKey, steps, matched = null, selecting = false, selected = new Set(), ontoggle }: Props = $props();

  const summary = $derived(summarizeSteps(steps));
  const stateKey = $derived(sessions.activeId ? openKey(sessions.activeId, groupKey) : null);
  const holdsMatch = $derived(matched !== null && steps.some((s) => s.sequence === matched));
  const open = $derived(holdsMatch || (stateKey ? (toolDetails.openState(stateKey) ?? false) : false));
  const shown = $derived(open ? steps.map((_, k) => k) : highlightedSteps(steps));
  const hidden = $derived(steps.filter((s) => 'Tool' in s.item).length - shown.filter((k) => 'Tool' in steps[k].item).length);
  const total = $derived(totalDurationText(steps.flatMap((s) => ('Tool' in s.item ? [observeTool(s.item.Tool.id, s.item.Tool.status === 'Running')] : [])), clock.now));
  const state = $derived(summary.failed > 0 ? 'failed' : summary.running > 0 ? 'running' : 'done');
  const allPicked = $derived(steps.every((s) => selected.has(s.sequence)));

  /** El reloj de un segundo solo corre mientras hay un paso en curso a la vista. */
  $effect(() => (summary.running > 0 ? clock.watch() : undefined));

  function toggle(): void {
    if (stateKey) toolDetails.setOpen(stateKey, !open);
  }

  /** Marca o desmarca todos los pasos del grupo. */
  function pickAll(): void {
    for (const s of steps) if (selected.has(s.sequence) === allPicked) ontoggle?.(s.sequence);
  }
</script>

<div class="stgrow" data-kind="Steps">
  {#if selecting}
    <label class="stgrow__pick"><input type="checkbox" checked={allPicked} onchange={pickAll} aria-label="Seleccionar estos pasos" /></label>
  {/if}
  <div class="stg" data-open={open} data-state={state}>
    <button class="stg__head" type="button" aria-expanded={open} aria-label="Pasos del agente: {summary.tools} {summary.tools === 1 ? 'herramienta' : 'herramientas'}{total ? `, ${total}` : ''}{summary.failed > 0 ? `, ${summary.failed} ${summary.failed === 1 ? 'falló' : 'fallaron'}` : ''}. {open ? 'Plegar' : 'Ver todos los'} pasos" onclick={toggle}>
      <ListBullets size={15} aria-hidden="true" class="stg__icon" />
      <span class="stg__title">Pasos</span>
      <span class="stg__n num">{summary.tools}</span>
      {#if total}<span class="stg__time num">{total}</span>{/if}
      {#if summary.failed > 0}<span class="stg__fail num">{summary.failed} {summary.failed === 1 ? 'fallo' : 'fallos'}</span>{/if}
      {#if summary.running > 0 && !open}<span class="stg__live" aria-hidden="true"></span>{/if}
      <span class="stg__fill"></span>
      <CaretDown size={12} weight="bold" aria-hidden="true" class="stg__caret" />
    </button>
    <ol class="stg__list">
      {#each shown as k (steps[k].sequence)}
        {@const step = steps[k]}
        {@const item = widenItem(step.item)}
        <li class="stg__item" data-seq={step.sequence} data-matched={matched === step.sequence} data-step={'Tool' in item ? 'tool' : 'thinking'}>
          {#if 'Tool' in item}
            <ToolRow nested id={item.Tool.id} name={item.Tool.name} label={item.Tool.label} kind={item.Tool.kind} status={item.Tool.status} detail={item.Tool.detail} />
          {:else if 'Thinking' in item}
            <ThinkingRow text={item.Thinking} sequence={step.sequence} />
          {/if}
        </li>
      {/each}
      {#if !open && hidden > 0}
        <li class="stg__more" aria-hidden="true">{hidden} {hidden === 1 ? 'paso más' : 'pasos más'}</li>
      {/if}
    </ol>
  </div>
</div>

<style>
  @layer components {
    .stgrow { position: relative; padding: 6px 0; }
    .stgrow__pick { position: absolute; left: var(--space-2); top: var(--space-3); display: inline-flex; z-index: 1; }
    .stgrow__pick input { accent-color: var(--accent); color-scheme: inherit; }
    .stg { margin: 0 var(--space-5); background: var(--tool-bg); border: 1px solid var(--line); border-radius: var(--btn-radius); font-size: var(--fs-2); }
    .stg[data-state='running'] { border-color: var(--accent); }
    .stg[data-state='failed'] { border-color: var(--danger); }
    .stg__head { display: flex; align-items: center; gap: var(--space-2); width: 100%; min-width: 0; padding: 6px var(--space-3); text-align: left; border-radius: inherit; color: var(--fg-muted); }
    .stg__head :global(.stg__icon) { flex: none; }
    .stg__title { flex: none; font-weight: 600; font-size: var(--fs-1); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); color: var(--fg); }
    .stg__n, .stg__time { flex: none; font-size: var(--fs-1); color: var(--fg-subtle); }
    .stg__fail { flex: none; font-size: var(--fs-1); color: var(--danger); }
    .stg__live { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--accent); animation: stg-pulse 1.2s ease-in-out infinite; }
    @keyframes stg-pulse { 50% { opacity: 0.35; } }
    @media (prefers-reduced-motion: reduce) {
      .stg__live { animation: none; }
    }
    .stg__fill { flex: 1; }
    .stg__head :global(.stg__caret) { flex: none; color: var(--fg-subtle); transition: transform var(--dur-fast) var(--ease-move); }
    .stg[data-open='true'] .stg__head :global(.stg__caret) { transform: rotate(180deg); }
    .stg__list { margin: 0; padding: 0 0 var(--space-1); list-style: none; display: grid; }
    .stg__item { min-width: 0; }
    .stg__item[data-matched='true'] { outline: 2px solid var(--focus); outline-offset: -2px; background: var(--accent-soft); }
    .stg__item :global(.think) { margin: 0 var(--space-3); }
    .stg__more { padding: 0 var(--space-3) var(--space-1) calc(var(--space-3) + 21px); font-size: var(--fs-1); color: var(--fg-subtle); }
  }
</style>
