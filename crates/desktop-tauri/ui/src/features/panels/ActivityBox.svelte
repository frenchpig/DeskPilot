<script lang="ts">
  import Box from './Box.svelte';
  import { LEVELS, TIMELINE_SECS, baseName, timeline, topFiles } from './calc.ts';
  import { clock } from './feed.svelte.ts';
  import KindMark from './KindMark.svelte';
  import { KINDS, type PanelData } from './model.ts';

  let { data }: { data: PanelData } = $props();

  const CELLS = 30;
  const CELL = 6;
  const HEIGHT = 16;
  const FILES_SHOWN = 5;

  const kinds = $derived(KINDS.filter((k) => (data.stats[k] ?? 0) > 0));
  const max = $derived(Math.max(1, ...kinds.map((k) => data.stats[k] ?? 0)));
  const stamped = $derived(data.log.some((e) => e.atMs !== null));
  const line = $derived(timeline(data.log, CELLS, undefined, stamped ? clock.now : undefined));

  /** El reloj de un segundo solo corre mientras la caja está montada y hay marcas absolutas que envejecer. */
  $effect(() => (stamped ? clock.watch() : undefined));
  const files = $derived(topFiles(data.files, FILES_SHOWN));
</script>

<Box id="activity" title="Actividad">
  {#if data.log.length > 0}
    <div class="tl">
      <svg class="tl__svg" viewBox="0 0 {CELLS * CELL} {HEIGHT}" role="img" aria-label={line.timed ? `Acciones del último minuto` : 'Acciones de los últimos eventos'} preserveAspectRatio="none">
        {#each line.cells as c, i}
          {#if c.count > 0 && c.kind}
            {@const h = Math.max(2, (c.level / (LEVELS - 1)) * HEIGHT)}
            <rect class="tl__bar" data-kind={c.kind} x={i * CELL + 0.5} y={HEIGHT - h} width={CELL - 1} height={h} />
          {:else}
            <rect class="tl__idle" x={i * CELL + 0.5} y={HEIGHT - 1.5} width={CELL - 1} height="1.5" />
          {/if}
        {/each}
      </svg>
      <p class="tl__axis"><span>{line.timed ? `${TIMELINE_SECS} s` : 'antes'}</span><span>ahora</span></p>
    </div>
  {/if}
  {#if kinds.length === 0}
    <p class="box__empty">Sin llamadas aún.</p>
  {:else}
    <ul class="stats">
      {#each kinds as k (k)}
        {@const n = data.stats[k] ?? 0}
        <li class="stat" data-kind={k}>
          <KindMark kind={k} tag />
          <span class="stat__bar" aria-hidden="true" style:--p={n / max}><span class="stat__fill"></span></span>
          <span class="stat__n num">{n}</span>
        </li>
      {/each}
    </ul>
  {/if}
  <p class="code-delta num"><span class="code-delta__label">Δ código</span> <span class="ok">+{data.added}</span> <span class="del">−{data.removed}</span></p>
  {#if files.length > 0}
    <div class="files">
      <p class="files__title">Archivos más tocados</p>
      <ul>
        {#each files as [name, n] (name)}
          <li class="files__item" title={name}><span class="files__n num">{n}×</span> <span class="files__name">{baseName(name)}</span></li>
        {/each}
      </ul>
    </div>
  {/if}
</Box>

<style>
  @layer components {
    .tl__svg { display: block; width: 100%; height: 28px; }
    .tl__idle { fill: var(--line-strong); }
    .tl__bar { fill: var(--fg-muted); }
    .tl__bar[data-kind='Edit'] { fill: var(--warn); }
    .tl__bar[data-kind='Shell'], .tl__bar[data-kind='Web'] { fill: var(--info); }
    .tl__bar[data-kind='Search'] { fill: var(--ok); }
    .tl__bar[data-kind='Spawn'] { fill: var(--accent); }
    .tl__axis { display: flex; justify-content: space-between; font-size: 11px; color: var(--fg-subtle); }
    .stats { display: grid; gap: 4px; }
    .stat { display: grid; grid-template-columns: 10ch minmax(0, 1fr) 4ch; align-items: center; gap: var(--space-2); font-size: var(--fs-1); }
    .stat__bar { position: relative; height: 6px; overflow: hidden; background: var(--gauge-track, var(--surface-3)); border-radius: var(--gauge-bar-radius, 99px); }
    .stat__fill { position: absolute; inset: 0; background: var(--kind-color, var(--fg-muted)); border-radius: inherit; transform-origin: 0 50%; transform: scaleX(var(--p)); transition: transform var(--dur-slow) var(--ease-move); }
    .stat[data-kind='Edit'] { --kind-color: var(--warn); }
    .stat[data-kind='Shell'], .stat[data-kind='Web'] { --kind-color: var(--info); }
    .stat[data-kind='Search'] { --kind-color: var(--ok); }
    .stat[data-kind='Spawn'] { --kind-color: var(--accent); }
    .stat__n { text-align: right; font-weight: 600; }
    .code-delta { font-size: var(--fs-2); }
    .code-delta__label { font-weight: 600; color: var(--warn); }
    .code-delta .ok { color: var(--ok); }
    .code-delta .del { color: var(--danger); }
    .files { display: grid; gap: 2px; font-size: var(--fs-1); }
    .files__title { font-weight: 600; color: var(--warn); }
    .files__item { display: flex; gap: 6px; min-width: 0; }
    .files__n { color: var(--warn); flex: none; }
    .files__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); color: var(--fg-muted); }
  }
</style>
