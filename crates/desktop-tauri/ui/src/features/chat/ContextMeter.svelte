<script lang="ts">
  import { formatTokens } from '../../lib/format.ts';
  import { CONTEXT_HOT_PCT, CONTEXT_WARN_PCT, contextTone } from '../panels/calc.ts';
  import Gauge from '../panels/Gauge.svelte';
  import { type AccountLimits, contextPct, limitRows, limitsNote } from '../panels/limits.ts';
  import type { GaugeMark } from '../panels/model.ts';
  import type { RelayInfo } from '../../lib/ipc/gen/index.ts';
  import { relayMark } from './relay.ts';

  /**
   * Medidor de contexto de la sesión con un menú de los límites de la cuenta (5 h y semana).
   * Sin ventana informada por el agente no hay porcentaje ni barra: muestra «—» y lo dice.
   */
  interface Props {
    /** Tokens en contexto. */
    contextTokens: number;
    /** Ventana del modelo; 0 = el agente no la informa. */
    contextWindow: number;
    /** Ventanas de uso de la cuenta (ver `resolveLimits`). */
    limits: AccountLimits;
    /** Epoch actual en segundos (ver `minuteSecs`), para los reinicios. */
    now: number;
    /** Relevo automático de la sesión: su umbral se marca sobre la barra. */
    relay?: RelayInfo | null;
  }
  let { contextTokens, contextWindow, limits, now, relay = null }: Props = $props();

  let open = $state(false);
  let root = $state<HTMLDivElement>();
  const id = `ctxmeter-${Math.random().toString(36).slice(2, 8)}`;

  const pct = $derived(contextPct(contextTokens, contextWindow));
  const tone = $derived(pct === null ? 'ok' : contextTone(pct));
  const rows = $derived(limitRows(limits, now));
  const note = $derived(limitsNote(limits, rows));
  const text = $derived(pct === null ? '—' : `${Math.round(pct)} %`);
  const detail = $derived(pct === null ? 'Contexto sin dato: este agente no informa la ventana.' : `${formatTokens(contextTokens)} de ${formatTokens(contextWindow)} tokens`);
  /** Avisos de contexto y, si la sesión releva sola, la marca de su umbral. */
  const marks = $derived<GaugeMark[]>(
    [
      { at: CONTEXT_WARN_PCT / 100, kind: 'threshold', label: `Aviso al ${CONTEXT_WARN_PCT} %` },
      { at: CONTEXT_HOT_PCT / 100, kind: 'threshold', label: `Crítico al ${CONTEXT_HOT_PCT} %` },
      relayMark(relay, contextWindow),
    ].filter((m): m is GaugeMark => m !== null),
  );

  /**
   * Cierra el menú y, si se pide, devuelve el foco al botón.
   *
   * @param focusButton `true` para devolver el foco (Escape); `false` al salir con Tab o clic fuera.
   */
  function close(focusButton = true): void {
    open = false;
    if (focusButton) root?.querySelector<HTMLElement>('.ctxmeter__btn')?.focus();
  }

  /** Escape cierra el menú sin que el evento llegue a otros atajos. */
  function onkeydown(e: KeyboardEvent): void {
    if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  }

  /** Cierra al perder el foco hacia fuera del medidor. */
  function onfocusout(e: FocusEvent): void {
    if (open && !root?.contains(e.relatedTarget as Node | null)) open = false;
  }
</script>

<!-- El teclado se gestiona en el contenedor; los elementos interactivos son el botón y los medidores. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="ctxmeter" data-role="ctx" bind:this={root} data-tone={tone} {onkeydown} {onfocusout}>
  <button
    class="btn ctxmeter__btn"
    type="button"
    aria-expanded={open}
    aria-controls={id}
    aria-label="Contexto {pct === null ? 'sin dato' : text} y límites de uso"
    title={detail}
    onclick={() => (open ? close() : (open = true))}
  >
    <span class="ctxmeter__name">Ctx</span>
    {#if pct !== null}
      <span class="ctxmeter__bar" data-role="meter" aria-hidden="true" style:--p={pct / 100}><span class="ctxmeter__fill"></span></span>
    {/if}
    <span class="ctxmeter__num num">{text}</span>
  </button>
  {#if open}
    <div class="ctxmeter__pop pop" {id} role="group" aria-label="Contexto y límites de uso">
      {#if pct !== null}
        <Gauge thin label="Contexto" value={pct / 100} tone={tone} {marks} {detail} />
      {:else}
        <p class="ctxmeter__note">{detail}</p>
      {/if}
      {#each rows as row (row.key)}
        <Gauge thin label={row.label} value={row.value} marks={row.marks} detail={row.detail} />
      {/each}
      {#if note}<p class="ctxmeter__note">{note}</p>{/if}
    </div>
  {/if}
</div>

<style>
  @layer components {
    .ctxmeter { position: relative; display: inline-flex; --ctxmeter-color: var(--accent); }
    .ctxmeter[data-tone='warn'] { --ctxmeter-color: var(--warn); }
    .ctxmeter[data-tone='danger'] { --ctxmeter-color: var(--danger); }
    .ctxmeter__btn { display: inline-flex; align-items: center; gap: var(--space-2); font-size: var(--fs-1); }
    .ctxmeter__name { color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .ctxmeter__bar { position: relative; width: 40px; height: var(--gauge-thin-h, 4px); overflow: hidden; background: var(--gauge-track, var(--surface-3)); border-radius: var(--gauge-bar-radius, 99px); }
    .ctxmeter__fill { position: absolute; inset: 0; background: var(--ctxmeter-color); border-radius: inherit; transform: translateX(calc((var(--p) - 1) * 100%)); transition: transform var(--dur-slow) var(--ease-move); }
    .ctxmeter__num { color: var(--fg); font-weight: 600; }
    .ctxmeter[data-tone='warn'] .ctxmeter__num, .ctxmeter[data-tone='danger'] .ctxmeter__num { color: var(--ctxmeter-color); }
    .ctxmeter__pop { position: absolute; top: calc(100% + 4px); right: 0; z-index: var(--z-popover); display: grid; gap: var(--space-3); width: 260px; max-width: 80vw; padding: var(--space-3); background: var(--popover-bg, var(--surface-2)); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: 0 18px 50px -16px rgba(0, 0, 0, 0.6); }
    .ctxmeter__note { font-size: var(--fs-1); color: var(--fg-muted); }
    /* Chat estrecho (misma consulta que la barra del agente): sin la etiqueta «Ctx» (el aria-label la conserva) y con la barra más corta, para que la cabecera siga en una fila. */
    @container chat (max-width: 900px) {
      .ctxmeter__name { display: none; }
      .ctxmeter__bar { width: 28px; }
    }
  }
</style>
