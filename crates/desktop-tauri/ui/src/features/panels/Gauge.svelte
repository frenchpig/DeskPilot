<script lang="ts">
  import { percent, usageTone } from '../../lib/format.ts';

  interface Props {
    /** Utilización 0..1. */
    value: number;
    label: string;
    /** Texto secundario, p. ej. cuándo se renueva. */
    detail?: string;
    /** `arc` es el medidor principal; `bar` la fila compacta. Las pieles de texto muestran siempre la barra. */
    variant?: 'arc' | 'bar';
  }
  let { value, label, detail, variant = 'bar' }: Props = $props();

  const pct = $derived(percent(value));
  const tone = $derived(usageTone(value));
</script>

<div class="gauge" role="meter" aria-label={label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={pct} aria-valuetext="{pct}%{detail ? `, ${detail}` : ''}" data-variant={variant} data-tone={tone} style:--p={pct / 100}>
  {#if variant === 'arc'}
    <div class="gauge__arc" aria-hidden="true">
      <div class="gauge__track"></div>
      <div class="gauge__fill"></div>
    </div>
    <div class="gauge__readout" aria-hidden="true">
      <span class="gauge__big num">{pct}<span class="gauge__unit">%</span></span>
      <span class="gauge__cap">{label}</span>
    </div>
  {/if}
  <div class="gauge__row">
    <span class="gauge__label">{label}</span>
    <span class="gauge__num num">{pct}%{#if tone !== 'ok'}<span class="gauge__alert">{tone === 'danger' ? 'CRÍTICO' : 'ALTO'}</span>{/if}</span>
  </div>
  <div class="gauge__bar" aria-hidden="true">
    <div class="gauge__bar-fill"></div>
  </div>
  {#if detail}<span class="gauge__detail">{detail}</span>{/if}
</div>

<style>
  @layer components {
    .gauge { --gauge-color: var(--accent); display: grid; gap: 4px; }
    .gauge[data-tone='warn'] { --gauge-color: var(--warn); }
    .gauge[data-tone='danger'] { --gauge-color: var(--danger); }

    /* Medidor en arco: solo en pieles gráficas. Las pieles de texto lo ocultan y usan la barra. */
    .gauge[data-variant='arc'] { justify-items: center; gap: 0; }
    .gauge[data-variant='arc'] .gauge__row, .gauge[data-variant='arc'] .gauge__bar { display: none; }
    .gauge__arc {
      position: relative; width: 168px; height: 84px; overflow: hidden;
      /* Semianillo recortado con clip-path. El valor va debajo: así ningún texto se apoya sobre el relleno. */
      clip-path: path('M0 84 A84 84 0 0 1 168 84 L140 84 A56 56 0 0 0 28 84 Z');
    }
    .gauge__track, .gauge__fill { position: absolute; inset: 0; border-radius: 84px 84px 0 0; transform-origin: 50% 100%; }
    .gauge__track { background: var(--gauge-track, var(--surface-3)); }
    .gauge__fill { background: var(--gauge-color); transform: rotate(calc(-180deg + var(--p) * 180deg)); transition: transform var(--dur-slow) var(--ease-move); }
    .gauge__readout { display: grid; justify-items: center; margin-top: 6px; }
    .gauge__big { font-size: var(--fs-5); font-weight: 700; line-height: 1; }
    .gauge__unit { font-size: var(--fs-2); font-weight: 500; color: var(--fg-muted); }
    .gauge__cap { margin-top: 2px; font-size: var(--fs-1); color: var(--fg-muted); text-transform: var(--label-transform); }
    .gauge[data-variant='arc'] .gauge__detail { margin-top: 2px; }

    .gauge__row { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-2); font-size: var(--fs-1); }
    .gauge__row .gauge__label { color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .gauge__row .gauge__num { color: var(--fg); font-weight: 600; font-size: var(--fs-2); }
    .gauge__bar { position: relative; height: var(--gauge-bar-h, 8px); overflow: hidden; background: var(--gauge-track, var(--surface-3)); border-radius: var(--gauge-bar-radius, 99px); }
    .gauge__bar-fill { position: absolute; inset: 0; background: var(--gauge-color); border-radius: inherit; transform: translateX(calc((var(--p) - 1) * 100%)); transition: transform var(--dur-slow) var(--ease-move); }
    .gauge__alert { margin-left: 6px; color: var(--gauge-color); font-size: var(--fs-1); font-weight: 700; letter-spacing: 0.04em; }
    .gauge__detail { font-size: var(--fs-1); color: var(--fg-muted); }
  }
</style>
