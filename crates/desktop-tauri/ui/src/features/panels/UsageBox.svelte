<script lang="ts">
  import { formatReset, formatTokens } from '../../lib/format.ts';
  import { library } from '../../lib/stores/index.ts';
  import type { UsagePanel } from '../../lib/types.ts';
  import Gauge from './Gauge.svelte';

  let { usage }: { usage: UsagePanel } = $props();

  const ctx = $derived(usage.context.used / usage.context.window);
</script>

<div class="usage">
  <Gauge
    variant="arc"
    value={usage.five_hour.utilization}
    label="Ventana de 5 horas"
    detail="Se renueva en {formatReset(usage.five_hour.resets_at - library.now)}"
  />
  <Gauge
    value={usage.seven_day.utilization}
    label="Semana"
    detail="Se renueva en {formatReset(usage.seven_day.resets_at - library.now)}"
  />
  <Gauge
    value={ctx}
    label="Contexto"
    detail="{formatTokens(usage.context.used)} de {formatTokens(usage.context.window)} tokens"
  />
</div>

<style>
  @layer components {
    .usage { display: grid; gap: var(--space-3); }
  }
</style>
