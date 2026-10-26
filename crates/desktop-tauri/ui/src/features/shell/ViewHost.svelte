<script lang="ts">
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import type { AnyComponent, Loader } from './registry.ts';

  /** Monta una vista o panel registrado: directo, o cargado bajo demanda con un marcador mientras llega. */
  interface Props { component?: AnyComponent; load?: Loader; title: string; side?: boolean }
  let { component, load, title, side = false }: Props = $props();
</script>

{#if component}
  {@const View = component}
  <View />
{:else if load}
  {#await load()}
    <div class={['host__loading', side && 'side pane']}><Skeleton lines={5} label="Cargando {title}" /></div>
  {:then module}
    {@const View = module.default}
    <View />
  {:catch}
    <p class="host__error" role="alert">No se pudo cargar «{title}».</p>
  {/await}
{/if}

<style>
  @layer components {
    .host__loading { padding: var(--space-5); }
    .host__error { padding: var(--space-5); color: var(--danger); font-size: var(--fs-2); }
  }
</style>
