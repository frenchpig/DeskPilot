<script lang="ts">
  import Self from './Inline.svelte';
  import type { Inline } from './parse.ts';

  let { nodes }: { nodes: Inline[] } = $props();
</script>

{#each nodes as n}
  {#if n.t === 'text'}{n.v}
  {:else if n.t === 'code'}<code class="md-code">{n.v}</code>
  {:else if n.t === 'strong'}<strong><Self nodes={n.c} /></strong>
  {:else if n.t === 'em'}<em><Self nodes={n.c} /></em>
  {:else}<a href={n.href} target="_blank" rel="noreferrer noopener"><Self nodes={n.c} /></a>{/if}
{/each}

<style>
  @layer components {
    .md-code { padding: 1px 5px; font-size: 0.92em; color: var(--code-fg, var(--fg)); background: var(--code-bg); border: 1px solid var(--line); border-radius: calc(var(--btn-radius) / 2); }
  }
</style>
