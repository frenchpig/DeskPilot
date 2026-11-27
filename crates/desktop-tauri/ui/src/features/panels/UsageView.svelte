<script lang="ts">
  import { untrack } from 'svelte';
  import { formatTokens } from '../../lib/format.ts';
  import type { UsageAgent } from '../../lib/ipc/types.ts';
  import { library, rt } from '../../lib/stores/index.ts';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import { CONTEXT_HOT_PCT, CONTEXT_WARN_PCT, contextTone, windowRow } from './calc.ts';
  import { clock, samples } from './feed.svelte.ts';
  import Gauge from './Gauge.svelte';
  import type { GaugeMark } from './model.ts';
  import Sparkline from './Sparkline.svelte';

  /** Cada cuánto se vuelve a leer el uso mientras la vista está abierta. */
  const REFRESH_MS = 60_000;
  const CTX_MARKS: GaugeMark[] = [
    { at: CONTEXT_WARN_PCT / 100, kind: 'threshold', label: `Aviso al ${CONTEXT_WARN_PCT} %` },
    { at: CONTEXT_HOT_PCT / 100, kind: 'threshold', label: `Crítico al ${CONTEXT_HOT_PCT} %` },
  ];

  /** Al minuto: los reinicios se muestran en minutos. */
  const now = $derived(Math.floor(clock.now / 60_000) * 60);

  $effect(() => {
    const ipc = untrack(() => rt().ipc);
    void library.loadUsage(ipc, true);
    const timer = setInterval(() => void library.loadUsage(ipc, true), REFRESH_MS);
    return () => clearInterval(timer);
  });

  $effect(() => {
    const snapshot = library.usage.data;
    if (snapshot) untrack(() => samples.record(snapshot));
  });

  $effect(() => clock.watch());

  const windows = (a: UsageAgent) =>
    [
      a.five_hour ? { w: windowRow('five', a.five_hour, now), key: 'five' as const, raw: a.five_hour } : null,
      a.seven_day ? { w: windowRow('week', a.seven_day, now), key: 'week' as const, raw: a.seven_day } : null,
    ].filter((r) => r !== null);
</script>

<div class="usage" data-view="uso">
  <header class="usage__head" data-role="viewhead"><h2 class="usage__title">Uso de la cuenta</h2></header>
  {#if library.usage.status === 'error' && !library.usage.data}
    <p class="usage__error" role="alert">No se pudo leer el uso. {library.usage.error}</p>
  {:else if !library.usage.data}
    <Skeleton lines={5} label="Cargando el uso" />
  {:else}
    {#if library.usage.status === 'error'}<p class="usage__error" role="alert">No se pudo actualizar: {library.usage.error}. Se muestra la última lectura.</p>{/if}
    <div class="usage__grid" data-role="grid">
      {#each library.usage.data.agents as a (a.id)}
        {@const rows = windows(a)}
        <section class="agent" data-role="card" aria-labelledby="u-{a.id}">
          <h3 id="u-{a.id}" class="agent__name">{a.name}</h3>
          {#each rows as { w, key, raw } (key)}
            {#if w}
              {@const series = samples.series(`${a.id}:${key}`)}
              <div class="win">
                <Gauge label={w.label} value={w.value} marks={w.marks} detail={w.detail} />
                {#if series.length >= 2}
                  <p class="win__trend"><Sparkline values={series} label="{w.label}: tendencia desde que abriste la app, último {Math.round(raw.utilization * 100)} %" /> <span>desde que abriste la app</span></p>
                {/if}
              </div>
            {:else}
              <p class="agent__none">{key === 'five' ? 'Ventana de 5 horas' : 'Semana'}: se reinició, llega con el próximo mensaje.</p>
            {/if}
          {/each}
          {#if rows.length === 0}<p class="agent__none">Sin datos de ventana en el CLI de {a.name}.</p>{/if}
          {#if a.context && a.context.window > 0}
            {@const pct = (a.context.used / a.context.window) * 100}
            <Gauge label="Contexto" value={pct / 100} tone={contextTone(pct)} marks={CTX_MARKS} detail="{formatTokens(a.context.used)} de {formatTokens(a.context.window)} tokens" />
          {/if}
        </section>
      {/each}
    </div>
    <p class="usage__legend"><span class="usage__pace" aria-hidden="true"></span> Marca de ritmo: cuánto tocaría haber usado si el consumo fuera parejo hasta el reinicio. Las líneas punteadas del contexto son los umbrales de aviso.</p>
  {/if}
</div>

<style>
  @layer components {
    .usage { flex: 1; min-height: 0; overflow: auto; padding: var(--space-5); display: grid; align-content: start; gap: var(--space-5); }
    .usage__title { font-size: var(--fs-5); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .usage__error { color: var(--danger); font-size: var(--fs-2); }
    .usage__grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: var(--space-6); }
    .agent { display: grid; align-content: start; gap: var(--space-4); padding-top: var(--space-3); border-top: 2px solid var(--line-strong); min-width: 0; }
    .agent__name { font-size: var(--fs-3); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .agent__none { font-size: var(--fs-2); color: var(--fg-muted); }
    .win { display: grid; gap: 6px; }
    .win__trend { display: flex; align-items: center; gap: var(--space-2); font-size: var(--fs-1); color: var(--fg-subtle); }
    .usage__legend { display: flex; align-items: center; gap: var(--space-2); font-size: var(--fs-1); color: var(--fg-muted); max-width: 72ch; }
    .usage__pace { flex: none; width: 2px; height: 14px; background: var(--fg); }
  }
</style>
