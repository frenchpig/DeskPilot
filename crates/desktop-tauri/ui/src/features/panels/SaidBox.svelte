<script lang="ts">
  import Markdown from '../../lib/md/Markdown.svelte';
  import Box from './Box.svelte';
  import { foldLines } from './calc.ts';

  interface Props {
    /** Respuesta final del último turno. */
    said: string;
    /** Texto del turno que aún llega por streaming. */
    streaming: string;
    busy: boolean;
  }
  let { said, streaming, busy }: Props = $props();

  /** Filas y columnas estimadas del plegado (el panel mide unos 40 caracteres de ancho útil). */
  const FOLDED_ROWS = 14;
  const COLS = 40;
  let expanded = $state(false);

  const live = $derived(said === '' && busy);
  const source = $derived(live ? streaming : said);
  const folded = $derived(foldLines(source, FOLDED_ROWS, COLS));
  const preview = $derived(expanded && !live ? source : folded.visible.join('\n'));
</script>

<Box id="said" title="Orquestador" meta={live ? 'en curso' : ''} tone={live ? 'live' : 'plain'}>
  {#if live && streaming === ''}
    <p class="box__empty">Respondiendo…</p>
  {:else}
    <div class="said" data-live={live}><Markdown source={preview} caret={live} /></div>
    {#if !live && folded.hidden > 0}
      <button class="btn said__toggle" type="button" aria-expanded={expanded} onclick={() => (expanded = !expanded)}>
        {expanded ? 'Contraer' : `Ver completo (+${folded.hidden} líneas)`}
      </button>
    {/if}
  {/if}
</Box>

<style>
  @layer components {
    .said { font-size: var(--fs-2); min-width: 0; overflow-wrap: anywhere; }
    .said__toggle { height: 26px; font-size: var(--fs-1); justify-self: start; }
  }
</style>
