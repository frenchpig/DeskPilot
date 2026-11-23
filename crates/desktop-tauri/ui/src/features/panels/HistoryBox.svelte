<script lang="ts">
  import { historyFilter } from './feed.svelte.ts';
  import { HISTORY_FILTERS, type HistoryFilter } from './layout.ts';
  import LogBox from './LogBox.svelte';
  import type { PanelData } from './model.ts';
  import RecapBox from './RecapBox.svelte';
  import SaidBox from './SaidBox.svelte';
  import TextBox from './TextBox.svelte';

  interface Props {
    data: PanelData;
    /** Último Assistant persistido del historial. */
    lastAssistant: string;
    /** Filtros con algo que mostrar (`visibleHistory`), en orden. */
    filters: readonly HistoryFilter[];
  }
  /**
   * Historial de la sesión: un filtro a la vez (origen, preguntado, dicho, resumen o log) que monta la caja
   * existente correspondiente, sin repetir su lógica. El filtro elegido se recuerda; si deja de estar disponible
   * se muestra el primero que lo está.
   */
  let { data, lastAssistant, filters }: Props = $props();

  const current = $derived<HistoryFilter>(filters.includes(historyFilter.id) ? historyFilter.id : (filters[0] ?? 'log'));
  const chips = $derived(HISTORY_FILTERS.filter((f) => filters.includes(f.id)));
</script>

<div class="hist" data-filter={current}>
  <div class="hist__filters" data-role="chips" role="group" aria-label="Filtrar el historial">
    {#each chips as f (f.id)}
      <button class="hist__chip hv" type="button" aria-pressed={current === f.id} onclick={() => (historyFilter.id = f.id)}>{f.label}</button>
    {/each}
  </div>
  {#if current === 'origin'}<TextBox id="origin" title="Origen" text={data.origin} lines={4} />
  {:else if current === 'asked'}<TextBox id="asked" title="Usuario" text={data.asked} lines={6} />
  {:else if current === 'said'}<SaidBox said={data.said} {lastAssistant} />
  {:else if current === 'recap'}<RecapBox {data} />
  {:else}<LogBox {data} />{/if}
</div>

<style>
  @layer components {
    .hist { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
    .hist__filters { flex: none; display: flex; flex-wrap: wrap; gap: var(--space-1); padding: var(--space-2) var(--space-3); }
    .hist__chip {
      min-height: 24px; padding: 0 var(--space-2); border-radius: var(--btn-radius); font-size: var(--fs-1); font-weight: 600; white-space: nowrap;
      color: var(--fg-muted); border: 1px solid var(--line);
    }
    .hist__chip[aria-pressed='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); border-color: transparent; }
  }
</style>
