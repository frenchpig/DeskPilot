<script lang="ts">
  import Box from './Box.svelte';

  interface Props {
    id: string;
    title: string;
    text: string;
    /** Líneas visibles antes de recortar con puntos suspensivos. */
    lines?: number;
  }
  let { id, title, text, lines = 4 }: Props = $props();
</script>

<Box {id} {title}>
  <p class="text" style:--lines={lines} title={text.length > 160 ? text : undefined}>{text}</p>
</Box>

<style>
  @layer components {
    .text { font-size: var(--fs-2); color: var(--fg-muted); white-space: pre-wrap; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: var(--lines); line-clamp: var(--lines); -webkit-box-orient: vertical; overflow: hidden; }
  }
</style>
