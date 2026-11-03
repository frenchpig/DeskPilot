<script lang="ts">
  import Skeleton from '../ui/Skeleton.svelte';
  import { outline, type Block } from './ast.ts';
  import Markdown from './Markdown.svelte';
  import { toBlocks } from './provider.ts';

  interface Props {
    title?: string;
    source?: string;
    status?: 'idle' | 'loading' | 'ready' | 'error';
    error?: string | null;
    /** Muestra el índice de encabezados (si hay al menos dos). */
    toc?: boolean;
  }

  let { title, source = '', status = 'ready', error = null, toc = true }: Props = $props();

  const blocks = $derived<Block[]>(status === 'ready' ? toBlocks(source) : []);
  const headings = $derived(outline(blocks).filter((h) => h.level <= 3));
  let body = $state<HTMLElement>();

  function jump(id: string): void {
    body?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ block: 'start' });
  }
</script>

<section class="mdv" aria-label={title ?? 'Documento'}>
  {#if toc && headings.length > 1}
    <nav class="mdv__toc" aria-label="Índice del documento">
      <ul>
        {#each headings as h}
          <li style:padding-left="{(h.level - 1) * 12}px"><button type="button" class="mdv__jump hv" onclick={() => jump(h.id)}>{h.text}</button></li>
        {/each}
      </ul>
    </nav>
  {/if}
  <!-- Región con scroll: debe poder enfocarse para desplazarla con el teclado (WCAG 2.1.1). -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="mdv__body" role="region" aria-label="Contenido de {title ?? 'documento'}" tabindex="0" bind:this={body}>
    {#if status === 'loading' || status === 'idle'}
      <Skeleton lines={6} label="Cargando el documento" />
    {:else if status === 'error'}
      <p class="mdv__error" role="alert">No se pudo abrir el documento. {error ?? ''}</p>
    {:else if blocks.length === 0}
      <p class="mdv__empty">El documento está vacío.</p>
    {:else}
      <Markdown {blocks} anchors />
    {/if}
  </div>
</section>

<style>
  @layer components {
    .mdv { display: flex; gap: var(--space-5); flex: 1; min-height: 0; }
    .mdv__toc { flex: none; width: 200px; overflow-y: auto; padding-right: var(--space-3); border-right: 1px solid var(--line); font-size: var(--fs-2); }
    .mdv__toc ul { display: grid; gap: 2px; }
    .mdv__jump { display: block; width: 100%; padding: 4px var(--space-2); text-align: left; color: var(--fg-muted); border-radius: var(--btn-radius); }
    .mdv__jump:hover { color: var(--fg); }
    .mdv__body { flex: 1; min-width: 0; overflow-y: auto; padding-right: var(--space-3); }
    .mdv__error { color: var(--danger); font-size: var(--fs-2); }
    .mdv__empty { color: var(--fg-muted); font-size: var(--fs-2); }
  }
</style>
