<script lang="ts">
  import Brain from 'phosphor-svelte/lib/Brain';

  /** Razonamiento parcial del agente mientras responde (`snapshot.thinking`). */
  let { text }: { text: string } = $props();

  const lines = $derived(text.trim().split('\n'));
  const last = $derived(lines.at(-1) ?? '');
</script>

<details class="think">
  <summary class="think__sum"><Brain size={14} aria-hidden="true" /><span class="think__label">Pensando</span><span class="think__peek">{last}</span><span class="caret" aria-hidden="true"></span></summary>
  <pre class="think__body">{text}</pre>
</details>

<style>
  @layer components {
    .think { margin: 0 var(--space-5); padding: var(--space-1) var(--space-3); color: var(--fg-muted); border-left: 2px solid var(--line-strong); font-size: var(--fs-2); }
    .think__sum { display: flex; align-items: center; gap: var(--space-2); cursor: pointer; list-style: none; min-width: 0; }
    .think__sum::-webkit-details-marker { display: none; }
    .think__label { font-weight: 600; flex: none; text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .think__peek { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-style: italic; color: var(--fg-subtle); }
    .think[open] .think__peek { display: none; }
    .think__body { margin-top: var(--space-2); max-height: 220px; overflow: auto; white-space: pre-wrap; font-family: var(--font-ui); font-size: var(--fs-2); color: var(--fg-muted); }
  }
</style>
