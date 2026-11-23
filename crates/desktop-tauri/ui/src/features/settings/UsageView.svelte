<script lang="ts">
  import { untrack } from 'svelte';
  import { formatReset } from '../../lib/format.ts';
  import { library, rt } from '../../lib/stores/index.ts';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import Gauge from '../panels/Gauge.svelte';
  import AgentMark from '../shell/AgentMark.svelte';
  import { isAgentKind } from '../shell/agents.ts';

  $effect(() => {
    untrack(() => void library.loadUsage(rt().ipc));
  });
</script>

<div class="usage" data-view="uso">
  <header class="usage__head" data-role="viewhead"><h2 class="usage__title">Uso de la cuenta</h2></header>
  {#if library.usage.status === 'error'}
    <p class="usage__error" role="alert">No se pudo leer el uso. {library.usage.error}</p>
  {:else if !library.usage.data}
    <Skeleton lines={5} label="Cargando el uso" />
  {:else}
    <div class="usage__grid" data-role="grid">
      {#each library.usage.data.agents as a}
        <section class="agent" data-role="card" aria-labelledby="u-{a.id}">
          <h3 id="u-{a.id}" class="agent__name">{#if isAgentKind(a.id)}<AgentMark agent={a.id} size={14} />{/if}{a.name}</h3>
          {#if a.five_hour}
            <Gauge value={a.five_hour.utilization} label="Ventana de 5 horas" detail="Se renueva en {formatReset(a.five_hour.resets_at - library.now)}" />
          {:else}
            <p class="agent__none">Sin datos de ventana en el CLI de {a.name}.</p>
          {/if}
          {#if a.seven_day}
            <Gauge value={a.seven_day.utilization} label="Semana" detail="Se renueva en {formatReset(a.seven_day.resets_at - library.now)}" />
          {/if}
          {#if a.context}
            <Gauge value={a.context.used / a.context.window} label="Contexto" detail="{a.context.used.toLocaleString('es')} de {a.context.window.toLocaleString('es')} tokens" />
          {/if}
        </section>
      {/each}
    </div>
  {/if}
</div>

<style>
  @layer components {
    .usage { flex: 1; min-height: 0; overflow: auto; padding: var(--space-5); }
    .usage__title { font-size: var(--fs-5); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .usage__error { margin-top: var(--space-4); color: var(--danger); font-size: var(--fs-2); }
    .usage__grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-6); margin-top: var(--space-5); }
    .agent { display: grid; align-content: start; gap: var(--space-4); padding-top: var(--space-3); border-top: 2px solid var(--line-strong); }
    .agent__name { display: inline-flex; align-items: center; gap: var(--space-2); font-size: var(--fs-3); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .agent__none { font-size: var(--fs-2); color: var(--fg-muted); }
  }
</style>
