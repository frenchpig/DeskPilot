<script lang="ts">
  import { clip } from './derive.ts';

  interface Props {
    /** Informe completo del coordinador. */
    report: string;
    /** Largo con el que la franja lo resume; si el informe cabe entero no se ofrece nada más. */
    max: number;
  }
  let { report, max }: Props = $props();

  const truncated = $derived(clip(report, max) !== report);
</script>

{#if truncated}
  <details class="report">
    <summary>Ver informe completo</summary>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="report__text" role="region" aria-label="Informe completo" tabindex="0">{report}</div>
  </details>
{/if}

<style>
  @layer components {
    .report summary { cursor: pointer; color: var(--accent-text); font-size: var(--fs-2); width: fit-content; }
    .report__text { margin-top: var(--space-2); padding: var(--space-2) var(--space-3); max-height: 30vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--fg); background: var(--surface-1, var(--surface-2)); border: 1px solid var(--line); border-radius: var(--pane-radius); }
  }
</style>
