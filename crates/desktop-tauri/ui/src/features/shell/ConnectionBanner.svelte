<script lang="ts">
  import { connection } from '../../lib/stores/index.ts';

  const banner = $derived(connection.banner);
</script>

{#if banner}
  <p class="conn" data-tone={banner.tone} role="status">{banner.text}</p>
{/if}

<style>
  @layer components {
    .conn { flex: none; padding: 6px var(--space-4); font-size: var(--fs-1); color: var(--fg-muted); border-bottom: 1px solid var(--line); }
    .conn[data-tone='warn'] { color: var(--warn); }
    .conn[data-tone='danger'] { color: var(--danger); }
    .conn[data-tone='info'] { color: var(--info); }
  }
</style>
