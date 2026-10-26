<script lang="ts">
  import Self from './Inline.svelte';
  import { isSafeHref, type Inline } from './ast.ts';

  let { nodes }: { nodes: Inline[] } = $props();
</script>

{#each nodes as n}
  {#if n.t === 'text'}{n.v}
  {:else if n.t === 'code'}<code class="md-code">{n.v}</code>
  {:else if n.t === 'strong'}<strong><Self nodes={n.c} /></strong>
  {:else if n.t === 'em'}<em><Self nodes={n.c} /></em>
  {:else if n.t === 'del'}<del><Self nodes={n.c} /></del>
  {:else if n.t === 'br'}<br />
  {:else if n.t === 'img'}<span class="md-img" role="img" aria-label={n.alt}>{n.alt || 'imagen'}</span>
  {:else if isSafeHref(n.href)}<a href={n.href} title={n.title} target="_blank" rel="noreferrer noopener"><Self nodes={n.c} /></a>
  {:else}<Self nodes={n.c} />{/if}
{/each}

<style>
  @layer components {
    .md-code { padding: 1px 5px; font-size: 0.92em; color: var(--code-fg, var(--fg)); background: var(--code-bg); border: 1px solid var(--line); border-radius: calc(var(--btn-radius) / 2); }
    .md-img { padding: 0 4px; color: var(--fg-muted); border: 1px dashed var(--line-strong); border-radius: calc(var(--btn-radius) / 2); }
  }
</style>
