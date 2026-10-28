<script lang="ts">
  import Markdown from '../../lib/md/Markdown.svelte';
  import Box from './Box.svelte';

  interface Props {
    /** Respuesta final del último turno (panel `said`). */
    said: string;
    /** Último Assistant persistido del historial. */
    lastAssistant: string;
  }
  let { said, lastAssistant }: Props = $props();

  const source = $derived(lastAssistant || said);
</script>

<Box id="said" title="Última respuesta" tone="plain">
  {#if source === ''}
    <p class="box__empty">Aún no hay respuesta.</p>
  {:else}
    <div class="said"><Markdown source={source} /></div>
  {/if}
</Box>

<style>
  @layer components {
    :global(.box[data-box='said']) {
      position: sticky;
      top: 0;
      z-index: 2;
      background: var(--surface-1);
    }
    .said { font-size: var(--fs-3); line-height: 1.55; min-width: 0; overflow-wrap: anywhere; }
  }
</style>
