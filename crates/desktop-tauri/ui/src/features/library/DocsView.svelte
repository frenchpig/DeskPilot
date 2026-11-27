<script lang="ts">
  import { library } from '../../lib/stores/index.ts';
  import DocsPane from './DocsPane.svelte';
  import PlansPane from './PlansPane.svelte';

  const KINDS = [
    { id: 'docs', label: 'Documentación' },
    { id: 'plans', label: 'Planes' },
  ] as const;
</script>

<div class="library" data-view="bib">
  <header class="library__head" data-role="viewhead">
    <h2 class="library__title">Biblioteca</h2>
    <div class="library__kinds" data-role="seg" role="group" aria-label="Tipo de archivo">
      {#each KINDS as k}
        <button class="btn" type="button" aria-pressed={library.openKind === k.id} onclick={() => { library.openKind = k.id; library.openPath = null; }}>{k.label}</button>
      {/each}
    </div>
  </header>
  {#if library.openKind === 'docs'}
    <DocsPane />
  {:else}
    <PlansPane />
  {/if}
</div>

<style>
  @layer components {
    .library { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: var(--space-5); gap: var(--space-4); }
    .library__head { display: flex; justify-content: space-between; align-items: center; gap: var(--space-3); }
    .library__title { font-size: var(--fs-5); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .library__kinds { display: flex; gap: var(--space-2); }
    .library__kinds .btn[aria-pressed='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); font-weight: 700; }
  }
</style>
