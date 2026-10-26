<script lang="ts">
  import Box from './Box.svelte';
  import { FRESH_MS } from './calc.ts';
  import KindMark from './KindMark.svelte';
  import { clock } from './feed.svelte.ts';
  import type { LogEntry, PanelData } from './model.ts';

  let { data }: { data: PanelData } = $props();

  /** Eventos que muestra la caja (`LOG_ROWS`). */
  const ROWS = 8;
  const total = $derived(Object.values(data.stats).reduce((a, b) => a + b, 0));
  const recent = $derived(data.log.slice(-ROWS).reverse());
  /** Con marcas absolutas la edad es `ahora − at_ms`; sin ellas, la edad que trajo el servicio al leer. */
  const fresh = (e: LogEntry): boolean => {
    const age = e.atMs !== null ? clock.now - e.atMs : e.ageMs;
    return age !== null && age < FRESH_MS;
  };
  const timed = $derived(recent.some((e) => e.atMs !== null));

  /** El reloj de un segundo solo corre mientras la caja está montada y hay marcas que envejecer. */
  $effect(() => (timed ? clock.watch() : undefined));
</script>

<Box id="log" title="Log" meta="{total} {total === 1 ? 'evento' : 'eventos'}">
  {#if recent.length === 0}
    <p class="box__empty">Sin eventos.</p>
  {:else}
    <ul class="log">
      {#each recent as e}
        <li class="log__row" data-fresh={fresh(e)}>
          <KindMark kind={e.kind} tag />
          <span class="log__scope">{e.sub ? 'sub' : 'root'}</span>
          <span class="log__label" title={e.label}>{e.label}</span>
        </li>
      {/each}
    </ul>
  {/if}
</Box>

<style>
  @layer components {
    .log { display: grid; gap: 3px; }
    .log__row { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: var(--fs-1); color: var(--fg-muted); }
    .log__row :global(.kind) { width: 9ch; }
    .log__scope { flex: none; color: var(--fg-subtle); }
    .log__label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .log__row[data-fresh='true'] .log__label { color: var(--accent-text); font-weight: 600; }
  }
</style>
