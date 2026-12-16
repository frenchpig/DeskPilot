<script lang="ts">
  import { onMount } from 'svelte';
  import { UPDATE_COPY, updates } from './update-store.svelte.ts';

  let host = $state<HTMLDivElement>();
  const visible = $derived(updates.visible);

  onMount(() => {
    void updates.start();
    return () => updates.stop();
  });

  /** Como los avisos: en la capa superior del documento, para que un diálogo modal no lo tape. */
  $effect(() => {
    if (!host || typeof host.showPopover !== 'function') return;
    if (visible && !host.matches(':popover-open')) host.showPopover();
    else if (!visible && host.matches(':popover-open')) host.hidePopover();
  });
</script>

<div class="update-host" data-region="update" popover="manual" bind:this={host}>
  {#if updates.error !== null}
    <div class="update pop" data-role="update" data-tone="danger" role="alert">
      <span class="update__text">{updates.error}</span>
      {#if updates.available}<button class="btn" type="button" onclick={() => void updates.install()}>{UPDATE_COPY.retry}</button>{/if}
      <button class="btn" type="button" onclick={() => updates.dismiss()}>{UPDATE_COPY.close}</button>
    </div>
  {:else if updates.installing}
    <div class="update pop" data-role="update" data-tone="info" role="status">
      <span class="update__text">{UPDATE_COPY.installing}</span>
    </div>
  {:else if updates.visible && updates.available}
    <div class="update pop" data-role="update" data-tone="info" role="status">
      <span class="update__text">{UPDATE_COPY.available(updates.available.version)}</span>
      <button class="btn" type="button" data-role="update-install" onclick={() => void updates.install()}>{UPDATE_COPY.action}</button>
      <button class="btn" type="button" onclick={() => updates.dismiss()}>{UPDATE_COPY.later}</button>
    </div>
  {/if}
</div>

<style>
  @layer components {
    .update-host { position: fixed; inset: auto var(--space-4) calc(var(--status-h) + var(--space-4)) auto; z-index: var(--z-popover); width: max-content; max-width: min(92vw, 56ch); margin: 0; padding: 0; border: 0; overflow: visible; background: transparent; color: inherit; pointer-events: none; }
    .update { pointer-events: auto; display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-3); padding: var(--space-2) var(--space-3); font-size: var(--fs-2); color: var(--fg); background: var(--popover-bg, var(--surface-2)); border: 1px solid var(--accent); border-radius: var(--pane-radius); }
    .update[data-tone='danger'] { color: var(--danger); border-color: var(--danger); }
    .update__text { min-width: 0; overflow-wrap: anywhere; }
  }
</style>
