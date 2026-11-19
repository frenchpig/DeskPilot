<script lang="ts">
  import type { ToolStatus } from '../../lib/types.ts';
  import { hunks } from './diff.ts';
  import { detailSections, truncationNote } from './tool-detail-view.ts';
  import type { DetailEntry } from './tool-detail.svelte.ts';

  interface Props {
    name: string;
    status: ToolStatus;
    /** Extracto corto del fallo que ya viaja con la fila (lo único que hay si el servicio no ofrece el detalle). */
    detail: string;
    /** Detalle bajo demanda: ausente si el servicio no lo ofrece. */
    entry?: DetailEntry;
    onretry: () => void;
  }
  let { name, status, detail, entry, onretry }: Props = $props();

  const ready = $derived(entry?.state === 'ready' ? entry.detail : null);
  const sections = $derived(ready ? detailSections(name, status, ready) : []);
  const note = $derived(ready ? truncationNote(ready) : null);
  const context = 2;
</script>

{#if entry?.state === 'loading'}
  <p class="tdet__note" role="status">Cargando el detalle…</p>
{:else if entry?.state === 'error'}
  <p class="tdet__note" data-tone="danger" role="alert">No se pudo cargar el detalle: {entry.message} <button class="btn" type="button" onclick={onretry}>Reintentar</button></p>
{/if}
{#if ready}
  {#each sections as s, i (i)}
    <div class="tdet__sec" role="group" aria-label={s.title} data-title={s.title} data-tone={s.type === 'text' && s.danger ? 'danger' : 'neutral'}>
      <p class="tdet__title">{s.title}{#if s.type === 'diff'}<span class="tdet__file">{s.file}</span><span class="tdet__add num">+{s.add}</span><span class="tdet__del num">−{s.del}</span>{/if}</p>
      {#if s.type === 'diff'}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <pre class="tdet__pre tdet__diff" tabindex="0" aria-label="{s.title}: cambios en {s.file}">{#each hunks(s.lines, context) as line, li (li)}{#if line}<span class="dl dl--{line.op}"><span class="dl__mark" aria-hidden="true">{line.op === 'add' ? '+' : line.op === 'del' ? '−' : ' '}</span>{line.text}</span>{:else}<span class="dl dl--gap" aria-hidden="true">  ⋯</span>{/if}{/each}</pre>
      {:else if s.empty}
        <p class="tdet__empty">Sin contenido</p>
      {:else}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <pre class="tdet__pre" tabindex="0" aria-label={s.title}>{s.text}</pre>
      {/if}
    </div>
  {/each}
  {#if note}<p class="tdet__trunc">{note}</p>{/if}
{:else if detail}
  <div class="tdet__sec" role="group" aria-label="Salida" data-title="Salida" data-tone={status === 'Failed' ? 'danger' : 'neutral'}>
    <p class="tdet__title">Salida</p>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <pre class="tdet__pre" tabindex="0" aria-label="Salida">{detail}</pre>
  </div>
{/if}

<style>
  @layer components {
    .tdet__sec { display: grid; gap: 2px; min-width: 0; }
    .tdet__title { display: flex; align-items: baseline; gap: var(--space-2); min-width: 0; font-size: var(--fs-0, 11px); font-weight: 600; color: var(--fg-subtle); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .tdet__file { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); font-weight: 400; text-transform: none; letter-spacing: 0; color: var(--fg-muted); }
    .tdet__add { color: var(--ok); }
    .tdet__del { color: var(--danger); }
    .tdet__pre { margin: 0; padding: var(--space-2) var(--space-3); max-height: 220px; overflow: auto; font-family: var(--font-mono); font-size: var(--fs-1); line-height: 1.5; color: var(--fg); background: var(--code-bg); border-radius: calc(var(--btn-radius) / 2); white-space: pre-wrap; overflow-wrap: anywhere; }
    .tdet__sec[data-tone='danger'] .tdet__pre { color: var(--danger); }
    .tdet__diff { padding-inline: 0; white-space: pre; overflow-wrap: normal; }
    .dl { display: block; padding: 0 var(--space-3); }
    .dl__mark { display: inline-block; width: 1.5ch; user-select: none; }
    .dl--add { color: var(--ok); background: color-mix(in srgb, var(--ok), transparent 90%); }
    .dl--del { color: var(--danger); background: color-mix(in srgb, var(--danger), transparent 90%); }
    .dl--gap { color: var(--fg-subtle); }
    .tdet__empty, .tdet__note, .tdet__trunc { margin: 0; font-size: var(--fs-1); color: var(--fg-subtle); }
    .tdet__note[data-tone='danger'] { color: var(--danger); }
    .tdet__trunc { font-style: italic; }
  }
</style>
