<script lang="ts">
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import type { Snippet } from 'svelte';
  import ThemedTitle from '../../lib/theme/ThemedTitle.svelte';
  import { boxState } from './feed.svelte.ts';

  interface Props {
    /** Identificador estable de la caja (`data-box`). */
    id: string;
    title: string;
    /** Resumen a la derecha del título (conteos, estado). */
    meta?: string;
    /** `live` realza el título mientras algo ocurre; `alert` lo pinta de aviso. */
    tone?: 'plain' | 'live' | 'alert';
    children: Snippet;
  }
  let { id, title, meta, tone = 'plain', children }: Props = $props();
  /** Cajas cuyo título puede renombrar la piel (`voice.titles`). */
  const TITLE_KEYS: Record<string, 'agents' | 'swarm'> = { swarm: 'swarm' };
  const open = $derived(boxState.isOpen(id));
</script>

<section class="box" data-role="box" data-box={id} data-open={open} data-tone={tone} aria-labelledby="box-{id}-title">
  <h3 class="box__title" id="box-{id}-title">
    <button class="box__toggle hv" type="button" aria-expanded={open} aria-controls="box-{id}" onclick={() => boxState.toggle(id)}>
      <span class="box__name pane__label"><ThemedTitle text={title} titleKey={TITLE_KEYS[id]} /></span>
      {#if meta}<span class="box__meta num">{meta}</span>{/if}
      <CaretDown size={12} weight="bold" aria-hidden="true" class="box__caret" />
    </button>
  </h3>
  <div class="box__body" data-role="box-body" id="box-{id}" hidden={!open}>{@render children()}</div>
</section>

<style>
  @layer components {
    :global(.box + .box) { border-top: 1px solid var(--line); }
    .box__title { font-size: var(--fs-1); }
    .box__toggle { display: flex; align-items: center; gap: var(--space-2); width: 100%; min-height: 32px; padding: 0 var(--space-3); font-weight: 600; text-align: left; color: var(--title-fg, var(--fg-muted)); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .box[data-tone='live'] .box__toggle { color: var(--accent-text); }
    .box[data-tone='alert'] .box__toggle { color: var(--warn); }
    .box__name { flex: none; }
    .box__meta { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; font-weight: 400; color: var(--fg-muted); text-transform: none; letter-spacing: 0; }
    .box__toggle :global(.box__caret) { flex: none; margin-left: auto; transition: transform var(--dur-fast) var(--ease-move); }
    .box__meta + :global(.box__caret) { margin-left: 0; }
    .box[data-open='false'] .box__toggle :global(.box__caret) { transform: rotate(-90deg); }
    /* `minmax(0, 1fr)`: la columna nunca crece al ancho mínimo del contenido (filas sin salto, código), que lo recorta cada hijo. */
    .box__body { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-2); padding: 0 var(--space-3) var(--space-3); min-width: 0; }
    .box__body[hidden] { display: none; }
    :global(.box__empty) { font-size: var(--fs-2); color: var(--fg-muted); }
  }
</style>
