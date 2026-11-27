<script module lang="ts">
  /** Fila de la lista: un documento o un plan. */
  export interface Row {
    path: string;
    title: string;
    /** Línea secundaria (descripción o ruta). */
    note?: string;
    /** Etiqueta corta a la derecha (origen del plan, «Esta sesión»). */
    chip?: string;
    chipTone?: 'accent' | 'info';
  }

  /** Bloque de filas con un encabezado opcional (la carpeta de los documentos). */
  export interface Section {
    label?: string;
    rows: Row[];
  }
</script>

<script lang="ts">
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import Skeleton from '../../lib/ui/Skeleton.svelte';

  interface Props {
    /** Nombre accesible de la lista. */
    label: string;
    sections: Section[];
    current: string | null;
    query: string;
    /** `loading` muestra el esqueleto; `error` el motivo. */
    status: 'idle' | 'loading' | 'ready' | 'error';
    error?: string | null;
    /** Texto cuando no hay nada que listar. */
    empty: string;
    searchLabel: string;
    onquery: (value: string) => void;
    onopen: (path: string) => void;
  }

  let { label, sections, current, query, status, error = null, empty, searchLabel, onquery, onopen }: Props = $props();

  const total = $derived(sections.reduce((n, s) => n + s.rows.length, 0));
  const waiting = $derived(status === 'idle' || status === 'loading');
</script>

<div class="list">
  <label class="list__search" data-role="search">
    <MagnifyingGlass size={14} aria-hidden="true" />
    <input class="field list__input" type="search" value={query} placeholder={searchLabel} aria-label={searchLabel} autocomplete="off" spellcheck="false" oninput={(e) => onquery(e.currentTarget.value)} />
  </label>
  <nav class="list__nav" aria-label={label}>
    {#if status === 'error'}
      <p class="list__note list__note--error" role="alert">No se pudo leer la lista. {error ?? ''}</p>
    {:else if waiting && total === 0}
      <Skeleton lines={4} label="Cargando la lista" />
    {:else if total === 0}
      <p class="list__note">{query.trim() ? 'Nada coincide con la búsqueda.' : empty}</p>
    {:else}
      {#each sections as section}
        <section class="list__section">
          {#if section.label}<h3 class="list__heading">{section.label}</h3>{/if}
          <ul>
            {#each section.rows as row (row.path)}
              <li>
                <button class="item hv" type="button" aria-current={current === row.path ? 'true' : undefined} onclick={() => onopen(row.path)}>
                  <span class="item__head">
                    <span class="item__title">{row.title}</span>
                    {#if row.chip}<span class="chip" data-role="chip" data-tone={row.chipTone}>{row.chip}</span>{/if}
                  </span>
                  {#if row.note}<span class="item__note">{row.note}</span>{/if}
                </button>
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    {/if}
  </nav>
</div>

<style>
  @layer components {
    .list { flex: none; display: flex; flex-direction: column; gap: var(--space-3); width: 280px; min-height: 0; }
    .list__search { position: relative; display: block; }
    .list__search :global(svg) { position: absolute; left: var(--space-3); top: 50%; translate: 0 -50%; color: var(--fg-subtle); pointer-events: none; }
    .list__input { padding-left: calc(var(--space-3) + 22px); }
    .list__nav { flex: 1; min-height: 0; overflow-y: auto; display: grid; align-content: start; gap: var(--space-4); }
    .list__section ul { display: grid; gap: 2px; }
    .list__heading { margin: 0 0 var(--space-1); padding: 0 var(--space-2); font-size: var(--fs-1); font-weight: 600; color: var(--fg-subtle); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .item { display: grid; gap: 2px; width: 100%; padding: 6px var(--space-2); text-align: left; border-radius: var(--btn-radius); }
    .item__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); min-width: 0; }
    .item__title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-2); font-weight: 600; }
    .item__note { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-1); color: var(--fg-muted); }
    .item[aria-current='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); box-shadow: inset 0 0 0 1px var(--accent); }
    .item[aria-current='true'] .item__note { color: inherit; }
    /* Sobre el fondo de selección los chips heredan el color de la fila: el suyo propio podría confundirse con el fondo. */
    .item[aria-current='true'] .chip { color: inherit; border-color: currentColor; background: transparent; }
    .list__note { padding: var(--space-2); font-size: var(--fs-2); color: var(--fg-muted); }
    .list__note--error { color: var(--danger); }
  }
</style>
