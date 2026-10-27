<script lang="ts">
  import Box from './Box.svelte';
  import { longElapsed, shortTokens, usd } from './calc.ts';
  import type { PanelData } from './model.ts';
  import Sparkline from './Sparkline.svelte';

  let { data }: { data: PanelData } = $props();

  /** Turnos que se detallan y caracteres de cada resumen (`RECAP_*` de `boxes.rs`). */
  const SHOWN = 5;
  const ASK_CHARS = 60;
  const SAID_CHARS = 110;

  const clip = (text: string, n: number): string => {
    const flat = text.split(/\s+/).filter(Boolean).join(' ');
    return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat;
  };
  const last = $derived(data.recap.at(-1));

  /** Una tendencia por métrica; solo las que tienen algún valor. */
  const trends = $derived(
    [
      { id: 'time', label: 'Tiempo', values: data.recap.map((r) => r.ms), now: last ? longElapsed(last.ms) : '' },
      { id: 'tokens', label: 'Tokens', values: data.recap.map((r) => r.tokensIn + r.tokensOut), now: last ? shortTokens(last.tokensIn + last.tokensOut) : '' },
      { id: 'tools', label: 'Tools', values: data.recap.map((r) => r.tools), now: last ? String(last.tools) : '' },
      { id: 'cost', label: 'Costo', values: data.recap.map((r) => r.costUsd), now: last && last.costUsd > 0 ? usd(last.costUsd) : '' },
    ].filter((t) => t.values.some((v) => v > 0)),
  );
  const turns = $derived(data.recap.slice(-SHOWN).reverse());
</script>

<Box id="recap" title="Recap" meta="{data.recap.length} {data.recap.length === 1 ? 'turno' : 'turnos'}">
  {#if data.recap.length === 0}
    <p class="box__empty">Aún sin turnos.</p>
  {:else}
    <ul class="trends">
      {#each trends as t (t.id)}
        <li class="trend" data-trend={t.id}>
          <span class="trend__label">{t.label}</span>
          <Sparkline values={t.values} label="{t.label} por turno, último {t.now}" />
          <span class="trend__now num">{t.now}</span>
        </li>
      {/each}
    </ul>
    <ol class="turns">
      {#each turns as r (r.n)}
        <li class="turn" data-failed={r.failed}>
          <p class="turn__ask"><span class="turn__n num">#{r.n}</span>{#if r.failed}<span class="turn__fail">Falló</span>{/if} {clip(r.asked, ASK_CHARS)}</p>
          <p class="turn__said">{clip(r.said, SAID_CHARS)}</p>
          <p class="turn__meta num">{r.tools} tools · {longElapsed(r.ms)}{#if r.tokensIn + r.tokensOut > 0} · ↓{shortTokens(r.tokensIn)} ↑{shortTokens(r.tokensOut)}{/if}{#if r.costUsd > 0} · {usd(r.costUsd)}{/if}</p>
        </li>
      {/each}
    </ol>
  {/if}
</Box>

<style>
  @layer components {
    .trends { display: grid; gap: 4px; }
    .trend { display: grid; grid-template-columns: 8ch auto minmax(0, 1fr); align-items: center; gap: var(--space-2); font-size: var(--fs-1); }
    .trend__label { color: var(--fg-muted); }
    .trend__now { font-weight: 600; text-align: right; }
    .trend[data-trend='time'] { --spark-color: var(--info); }
    .trend[data-trend='tokens'] { --spark-color: var(--accent); }
    .trend[data-trend='tools'] { --spark-color: var(--warn); }
    .trend[data-trend='cost'] { --spark-color: var(--ok); }
    .turns { display: grid; gap: var(--space-2); }
    .turn { display: grid; gap: 1px; font-size: var(--fs-1); min-width: 0; }
    .turn__ask { color: var(--info); overflow-wrap: anywhere; }
    .turn__n { margin-right: 4px; font-weight: 600; }
    .turn__fail { margin-right: 4px; color: var(--danger); font-weight: 700; }
    .turn__said { color: var(--fg-muted); padding-left: 2ch; overflow-wrap: anywhere; }
    .turn__meta { padding-left: 2ch; color: var(--warn); }
  }
</style>
