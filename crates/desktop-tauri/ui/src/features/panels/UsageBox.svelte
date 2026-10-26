<script lang="ts">
  import { formatReset, formatTokens } from '../../lib/format.ts';
  import { library } from '../../lib/stores/index.ts';
  import type { UsagePanel } from '../../lib/types.ts';
  import Gauge from './Gauge.svelte';

  /** `agent` selecciona las ventanas de la cuenta de ese agente cuando los paneles de la sesión no las traen. */
  let { usage, agent }: { usage: UsagePanel; agent?: string } = $props();

  const account = $derived(library.usage.data?.agents.find((a) => a.id === agent));
  const five = $derived(usage.five_hour ?? account?.five_hour);
  const week = $derived(usage.seven_day ?? account?.seven_day);
  const ctx = $derived(usage.context.window > 0 ? usage.context.used / usage.context.window : 0);
</script>

<div class="usage">
  {#if five}
    <Gauge variant="arc" value={five.utilization} label="Ventana de 5 horas" detail="Se renueva en {formatReset(five.resets_at - library.now)}" />
  {/if}
  {#if week}
    <Gauge value={week.utilization} label="Semana" detail="Se renueva en {formatReset(week.resets_at - library.now)}" />
  {/if}
  {#if usage.context.window > 0}
    <Gauge value={ctx} label="Contexto" detail="{formatTokens(usage.context.used)} de {formatTokens(usage.context.window)} tokens" />
  {/if}
  {#if !five && !week && usage.context.window === 0}
    <p class="usage__none">Todavía no hay datos de uso para esta sesión.</p>
  {/if}
</div>

<style>
  @layer components {
    .usage { display: grid; gap: var(--space-3); }
    .usage__none { font-size: var(--fs-2); color: var(--fg-muted); }
  }
</style>
