<script lang="ts">
  import Brain from 'phosphor-svelte/lib/Brain';
  import { sessions } from '../../lib/stores/index.ts';
  import { openKey, toolDetails } from './tool-detail.svelte.ts';
  import { linesText, thinkingSummary } from './thinking.ts';

  interface Props {
    /** Razonamiento del agente. */
    text: string;
    /** Secuencia del bloque cerrado y guardado (`ChatItem::Thinking`); sin ella es el razonamiento en vivo (`snapshot.thinking`). */
    sequence?: number;
  }
  let { text, sequence }: Props = $props();

  const done = $derived(sequence !== undefined);
  const lines = $derived(text.trim().split('\n'));
  const last = $derived(lines.at(-1) ?? '');
  const summary = $derived(thinkingSummary(text));
  const stateKey = $derived(done && sessions.activeId ? openKey(sessions.activeId, `think-${sequence}`) : null);
  /** El bloque guardado conserva si se abrió aunque la lista virtual lo desmonte. */
  const open = $derived(stateKey ? (toolDetails.openState(stateKey) ?? false) : undefined);
</script>

<details class="think" data-role="thinking" data-done={done} {open} ontoggle={(e) => stateKey && toolDetails.setOpen(stateKey, e.currentTarget.open)}>
  <summary class="think__sum">
    <Brain size={14} aria-hidden="true" />
    {#if done}
      <span class="think__label">Razonamiento</span><span class="think__count num">{linesText(summary.lines)}</span><span class="think__peek">{summary.first}</span>
    {:else}
      <span class="think__label">Pensando</span><span class="think__peek">{last}</span>
    {/if}
    {#if !done}<span class="caret" aria-hidden="true"></span>{/if}
  </summary>
  <pre class="think__body">{text}</pre>
</details>

<style>
  @layer components {
    .think { margin: 0 var(--space-5); padding: var(--space-1) var(--space-3); color: var(--fg-muted); border-left: 2px solid var(--line-strong); font-size: var(--fs-2); }
    .think__sum { display: flex; align-items: center; gap: var(--space-2); cursor: pointer; list-style: none; min-width: 0; }
    .think__sum::-webkit-details-marker { display: none; }
    .think__label { font-weight: 600; flex: none; text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .think__count { flex: none; font-size: var(--fs-1); color: var(--fg-subtle); }
    .think__peek { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-style: italic; color: var(--fg-subtle); }
    .think[open] .think__peek { display: none; }
    .think__body { margin-top: var(--space-2); max-height: 220px; overflow: auto; white-space: pre-wrap; font-family: var(--font-ui); font-size: var(--fs-2); color: var(--fg-muted); }
    .think[data-done='true'] .think__body { font-style: italic; }
  }
</style>
