<script lang="ts">
  import { percent, usageTone } from '../../lib/format.ts';
  import type { GaugeMark } from './model.ts';
  import PaceMark from './PaceMark.svelte';

  interface Props {
    /** Utilización 0..1. */
    value: number;
    label: string;
    /** Texto secundario, p. ej. cuándo se renueva. */
    detail?: string;
    /** Marcas de umbral y de ritmo sobre la barra (posiciones 0..1). */
    marks?: GaugeMark[];
    /** Barra fina (cabecera del panel lateral). */
    thin?: boolean;
    /** Nivel de aviso; por defecto el de `usageTone` (80 % y 95 %). */
    tone?: 'ok' | 'warn' | 'danger';
  }
  let { value, label, detail, marks = [], thin = false, tone }: Props = $props();

  const pct = $derived(percent(value));
  const level = $derived(tone ?? usageTone(value));
</script>

<div class="gauge" data-role="gauge" role="meter" aria-label={label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={pct} aria-valuetext="{pct}%{detail ? `, ${detail}` : ''}" data-tone={level} data-thin={thin} style:--p={pct / 100}>
  <div class="gauge__row">
    <span class="gauge__label">{label}</span>
    <span class="gauge__num num">{pct}%{#if level !== 'ok'}<span class="gauge__alert">{level === 'danger' ? 'CRÍTICO' : 'ALTO'}</span>{/if}</span>
  </div>
  <div class="gauge__track">
    <div class="gauge__bar bar" aria-hidden="true"><div class="gauge__fill bar__fill"></div></div>
    {#each marks as m}<PaceMark at={m.at} kind={m.kind} label={m.label} />{/each}
  </div>
  {#if detail}<span class="gauge__detail">{detail}</span>{/if}
</div>

<style>
  @layer components {
    .gauge { --gauge-color: var(--accent); --bar-color: var(--gauge-color); display: grid; gap: 4px; min-width: 0; }
    .gauge[data-tone='warn'] { --gauge-color: var(--warn); }
    .gauge[data-tone='danger'] { --gauge-color: var(--danger); }

    .gauge__row { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-2); font-size: var(--fs-1); }
    .gauge__label { color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .gauge__num { color: var(--fg); font-weight: 600; font-size: var(--fs-2); }
    .gauge__track { position: relative; height: var(--gauge-bar-h, 8px); }
    .gauge[data-thin='true'] .gauge__track { height: var(--gauge-thin-h, 4px); }
    .gauge__bar { position: absolute; inset: 0; overflow: hidden; background: var(--gauge-track, var(--surface-3)); border-radius: var(--gauge-bar-radius, 99px); }
    .gauge__fill { position: absolute; inset: 0; background: var(--gauge-color); border-radius: inherit; transform: translateX(calc((var(--p) - 1) * 100%)); transition: transform var(--dur-slow) var(--ease-move); }
    .gauge__alert { margin-left: 6px; color: var(--gauge-color); font-size: var(--fs-1); font-weight: 700; letter-spacing: 0.04em; }
    .gauge__detail { font-size: var(--fs-1); color: var(--fg-muted); }
  }
</style>
