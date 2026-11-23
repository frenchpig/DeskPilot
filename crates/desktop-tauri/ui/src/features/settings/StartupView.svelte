<script lang="ts">
  import StartupScreen from './StartupScreen.svelte';
</script>

<div class="startup-view" data-view="instalacion">
  <header class="startup-view__head" data-role="viewhead"><h2 class="startup-view__title">Instalación</h2></header>
  <StartupScreen />
</div>

<style>
  @layer components {
    .startup-view { flex: 1; min-height: 0; overflow: auto; display: grid; align-content: start; gap: var(--space-4); padding: var(--space-5); }
    .startup-view__title { font-size: var(--fs-5); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
  }
</style>
